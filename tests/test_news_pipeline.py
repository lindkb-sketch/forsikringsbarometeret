"""News refresh, rotation, timestamp and concurrent publication contracts."""
import datetime as dt
import email.utils
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from xml.sax.saxutils import escape

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
from ingest_media_news import company_names, feed_urls, parse_rss, run, merge
from news_pipeline import choose, prepare, publish, validate
from news_schedule import arm, guard, continue_interval, NAME

NOW=dt.datetime(2026,12,10,10,0,tzinfo=dt.timezone.utc)
EMPTY=b'<rss><channel></channel></rss>'
def rss(title='Fremtind ansetter ny forsikringsdirektør',domain='finanswatch.no',when=NOW-dt.timedelta(hours=1),identifier='news1'):
    return ('<rss><channel><item><title>'+escape(title)+'</title>'
            '<link>https://news.google.com/rss/articles/'+identifier+'</link>'
            '<pubDate>'+email.utils.format_datetime(when)+'</pubDate>'
            '<source url="https://'+domain+'">Utgiver</source>'
            '</item></channel></rss>').encode()

def git(root,*args):
    p=subprocess.run(['git',*args],cwd=root,text=True,capture_output=True)
    if p.returncode:
        raise AssertionError(p.stderr)
    return p.stdout.strip()

class NewsImport(unittest.TestCase):
    def test_finanswatch_source_and_queries(self):
        self.assertTrue(any('site:finanswatch.no' in parse_qs(urlsplit(u).query)['q'][0] for u in feed_urls()))
        row=parse_rss(rss(),NOW)[0]
        self.assertEqual(row['publisher'],'FinansWatch')
        self.assertEqual(row['publisher_domain'],'finanswatch.no')
        self.assertEqual(row['companies'],['Fremtind'])
        self.assertEqual(row['source_type'],'editorial_media')
        self.assertEqual(parse_rss(rss(domain='unknown.invalid'),NOW),[])
        self.assertEqual(parse_rss(rss().replace(b'news.google.com',b'unknown.invalid'),NOW),[])
    def test_company_aliases_and_press_releases(self):
        for title,name in [
            ('If forsikring varsler premieøkning','Sampo'),
            ('Sampo kjøper forsikringsportefølje','Sampo'),
            ('KLP Skadeforsikring ansetter direktør','KLP Skadeforsikring'),
            ('Alm Brand inngår distribusjonsavtale','Alm. Brand'),
            ('Gjensidiges premieøkning','Gjensidige'),
            ('Eika forsikring får ny direktør','Fremtind')]:
            self.assertIn(name,company_names(title))
        self.assertEqual(company_names('What happens if prices rise?'),[])
        row=parse_rss(rss('Tryg varsler om skader',domain='kommunikasjon.ntb.no'),NOW)[0]
        self.assertEqual(row['source_type'],'press_release_channel')
    def test_partial_failure_retains_previous_and_accepts_new(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'news.json'
            old=parse_rss(rss('Tryg varsler om naturskader',identifier='old'),NOW)
            p.write_text(json.dumps(merge({'items':[]},old,NOW)))
            urls=feed_urls()
            def fetch(url):
                if url==urls[0]:raise TimeoutError('source timeout')
                if url==urls[1]:return rss()
                return EMPTY
            result=validate(run(fetcher=fetch,out=p,now=NOW+dt.timedelta(minutes=15)))
            self.assertEqual(result['source_status']['failed_queries'],[1])
            self.assertEqual(len(result['items']),2)
            before=p.read_bytes()
            def broken(_):raise TimeoutError('all sources unavailable')
            with self.assertRaisesRegex(RuntimeError,'All news RSS queries failed'):
                run(fetcher=broken,out=p,now=NOW+dt.timedelta(minutes=30))
            self.assertEqual(before,p.read_bytes())
    def test_old_and_duplicate_articles_are_rolled_out(self):
        old=parse_rss(rss('Tryg varsler om skader',when=NOW-dt.timedelta(days=21),identifier='old'),NOW)
        a=parse_rss(rss(),NOW)
        fresh=parse_rss(rss('Frende varsler om flom',identifier='fresh',when=NOW),NOW)
        result=merge({'items':old+a},a+fresh,NOW+dt.timedelta(minutes=15))
        self.assertEqual([x['headline'] for x in result['items']],
                         ['Frende varsler om flom','Fremtind ansetter ny forsikringsdirektør'])
        self.assertEqual(result['latest_headline_at'],NOW.isoformat())
        self.assertEqual(parse_rss(rss(when=NOW+dt.timedelta(seconds=1)),NOW),[])
    def test_newer_candidate_and_hourly_heartbeat(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'news.json'
            a=validate(run(fetcher=lambda _:rss(),out=p,now=NOW))
            b=validate(run(fetcher=lambda _:rss(),out=p,now=NOW+dt.timedelta(minutes=15)))
            self.assertIsNone(choose(a,b))
            c=validate(run(fetcher=lambda _:rss(),out=p,now=NOW+dt.timedelta(hours=1)))
            self.assertEqual(choose(a,c)['last_checked_at'],c['last_checked_at'])
            self.assertIsNone(choose(c,a))

class NewsPublication(unittest.TestCase):
    def test_financial_and_stock_files_survive_news_publication(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)/'repo';root.mkdir()
            stage=Path(d)/'stage'
            git(root,'init','--initial-branch=main')
            git(root,'config','user.name','test')
            git(root,'config','user.email','test@example.invalid')
            data=root/'data';data.mkdir()
            old=merge({'items':[]},[],NOW-dt.timedelta(hours=2))
            (data/'official_news.json').write_text(json.dumps(old))
            for name in ('stock_prices','market_shares','verified_financial_feed','quarterly_editorial'):
                (data/(name+'.json')).write_text('{"unchanged":true}')
            git(root,'add','.');git(root,'commit','-m','initial')
            result=prepare(stage,root,fetcher=lambda _:rss(),now=NOW)
            self.assertEqual(json.loads((data/'official_news.json').read_text()),old)
            (data/'stock_prices.json').write_text('{"newer_quote":123}')
            (data/'market_shares.json').write_text('{"newer_finans_norge":true}')
            git(root,'add','data');git(root,'commit','-m','new data')
            before={p.name:p.read_bytes() for p in data.glob('*.json') if p.name!='official_news.json'}
            self.assertTrue(publish(stage,root))
            self.assertEqual(json.loads((data/'official_news.json').read_text()),result)
            self.assertEqual({p.name:p.read_bytes() for p in data.glob('*.json') if p.name!='official_news.json'},before)
            self.assertIsNone(choose(result,result))
            (stage/'candidate.json').write_text('{"tampered":true}')
            with self.assertRaisesRegex(ValueError,'integrity mismatch'):
                publish(stage,root)
            self.assertEqual(json.loads((data/'official_news.json').read_text()),result)
    def test_financial_manifest_excludes_news(self):
        from publish_prepared_financial import FILES,ALLOWED_INTERVENING
        self.assertNotIn('data/official_news.json',FILES)
        self.assertIn('data/official_news.json',ALLOWED_INTERVENING)

class NewsSchedule(unittest.TestCase):
    def test_guard_prevents_duplicate_runs_and_recovers_missing_slot(self):
        calls=[]
        repo='owner/repo'
        runs=[{'head_branch':'main','status':'in_progress','created_at':NOW.isoformat()}]
        def fetch(url,token,data=None):
            calls.append((url,data))
            return {'workflow_runs':runs} if data is None else None
        self.assertEqual(guard(repo,'token',NOW,fetch),'active')
        runs[0]['status']='completed'
        self.assertEqual(guard(repo,'token',NOW,fetch),'recent')
        self.assertEqual(guard(repo,'token',NOW+dt.timedelta(minutes=15),fetch),'dispatched')
        self.assertEqual(calls[-1][1],{'ref':'main'})
        arm(repo,'123','token',fetch)
        self.assertEqual(calls[-1][1],{'event_type':'news_next_check','client_payload':{'source_run_id':'123'}})
    def test_watchdog_waits_without_holding_pages_lock(self):
        repo='owner/repo';clock=[NOW];calls=[]
        def fetch(url,token,data=None):
            if url.endswith('/runs/123'):
                return {'id':123,'name':NAME,'head_branch':'main','repository':{'full_name':repo},'created_at':NOW.isoformat()}
            if data is not None:
                calls.append(data);return None
            return {'workflow_runs':[{'head_branch':'main','status':'completed','created_at':NOW.isoformat()}]}
        def sleep(seconds):clock[0]+=dt.timedelta(seconds=seconds)
        self.assertEqual(continue_interval(repo,'123','token',fetch,lambda:clock[0],sleep),'dispatched')
        self.assertEqual(clock[0],NOW+dt.timedelta(minutes=15))
        self.assertEqual(calls,[{'ref':'main'}])

if __name__=='__main__':unittest.main()
