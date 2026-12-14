"""Exercise the complete guarded timer -> dispatch -> admission chain."""
import datetime as dt
import os
import sys
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'scripts'))
import market_schedule as m
REPO = 'owner/repo'
NOW = dt.datetime(2026, 12, 14, 10, 0, tzinfo=m.UTC)


def row(i, age, *, status='completed', conclusion='success', event='schedule',
        title=m.PUBLISH_TITLE, path='.github/workflows/'+m.WORKFLOW, branch='main'):
    stamp=(NOW-dt.timedelta(minutes=age)).isoformat()
    return {'id':i, 'created_at':stamp, 'run_started_at':stamp, 'status':status,
            'conclusion':conclusion, 'event':event, 'display_title':title,
            'head_branch':branch, 'path':path, 'repository':{'full_name':REPO}}


class FakeAPI:
    def __init__(self, rows=(), sources=(), skipped=()):
        self.rows=list(rows); self.sources={r['id']:r for r in sources}
        self.skipped=set(skipped); self.posts=[]; self.now=NOW; self.waits=[]
        self.after_sleep=None; self.dispatch_error=False
    def clock(self): return self.now
    def sleep(self, seconds):
        self.waits.append(seconds); self.now+=dt.timedelta(seconds=seconds)
        if self.after_sleep: self.after_sleep()
    def __call__(self, url, token, data=None):
        assert token=='test'
        if data is not None:
            self.posts.append((url,data))
            if self.dispatch_error:
                self.dispatch_error=False
                raise urllib.error.HTTPError(url,503,'transient',None,None)
            return None
        if '/runs?branch=main' in url: return {'workflow_runs':self.rows}
        if '/jobs?per_page=' in url:
            i=int(url.split('/runs/')[1].split('/')[0])
            return {'jobs':[{'name':'audit','conclusion':'success','steps':[
                {'name':m.AUDIT_STEP,'conclusion':'skipped' if i in self.skipped else 'success'}]}]}
        i=int(url.rsplit('/',1)[1])
        return self.sources[i]


class MarketTimerTests(unittest.TestCase):
    def wait(self, api, run=1, origin=m.MARKET_EVENT):
        return m.wait_next(REPO,str(run),origin,'test',fetch=api,clock=api.clock,sleeper=api.sleep)

    def test_arm_and_30_minute_automatic_dispatch_with_publication(self):
        src=row(1,4)
        api=FakeAPI([src],[src])
        m.arm(REPO,'1','test',api)
        self.assertEqual(api.posts.pop()[1],{'event_type':m.MARKET_EVENT,'client_payload':{'source_run_id':'1'}})
        self.assertEqual(self.wait(api),'dispatched')
        self.assertEqual(api.waits,[26*60])
        self.assertEqual(api.posts,[(m.api_root(REPO)+'/actions/workflows/'+m.WORKFLOW+'/dispatches',
            {'ref':'main','inputs':{'publish':'true','recovery':'true'}})])
        new=row(2,-26,event='workflow_dispatch',status='in_progress',conclusion=None)
        api.rows=[new,src]
        self.assertTrue(m.admit(REPO,'2','test',api.clock(),api))

    def test_queued_or_running_import_prevents_duplicate(self):
        for status in m.ACTIVE:
            src=row(1,35); active=row(2,1,status=status,conclusion=None)
            api=FakeAPI([src,active],[src])
            self.assertEqual(self.wait(api),'active')
            self.assertEqual(api.posts,[])

    def test_racing_schedule_and_recovery_are_deduplicated_under_import_lock(self):
        src=row(1,1)
        duplicate=row(2,0,status='in_progress',conclusion=None,event='workflow_dispatch')
        api=FakeAPI([src,duplicate],[src])
        self.assertFalse(m.admit(REPO,'2','test',NOW,api))
        self.assertEqual(api.posts,[])

    def test_noop_admission_does_not_reset_timer(self):
        src=row(1,20); duplicate=row(2,1)
        api=FakeAPI([duplicate,src],[duplicate],skipped=[2])
        self.assertEqual(self.wait(api,2),'dispatched')
        self.assertEqual(api.waits,[600])

    def test_manual_readonly_and_pr_do_not_mask_missing_production_run(self):
        src=row(1,35)
        read=row(2,1,event='workflow_dispatch',title='Finans Norge | revisjon')
        pr=row(3,2,event='pull_request')
        api=FakeAPI([src,read,pr],[src])
        self.assertEqual(self.wait(api),'dispatched')
        self.assertEqual(len(api.posts),1)

    def test_failed_source_attempt_retries_next_slot(self):
        src=row(1,28,conclusion='failure')
        api=FakeAPI([src],[src])
        self.assertEqual(self.wait(api),'dispatched')
        self.assertEqual(api.waits,[120])

    def test_finance_kick_recovers_missing_market_timer_without_resetting_deadline(self):
        finance=row(1,2,path='.github/workflows/update.yml')
        old=row(2,90)
        api=FakeAPI([old],[finance])
        self.assertEqual(self.wait(api,origin=m.FINANCE_EVENT),'dispatched')
        self.assertEqual(api.waits,[])
        self.assertEqual(api.posts[0][1]['inputs']['publish'],'true')
        recent=row(3,10)
        api=FakeAPI([recent],[finance])
        self.assertEqual(self.wait(api,origin=m.FINANCE_EVENT),'dispatched')
        self.assertEqual(api.waits,[1200])

    def test_finance_kick_respects_active_market_run(self):
        finance=row(1,1,path='.github/workflows/update.yml')
        active=row(2,1,status='in_progress')
        api=FakeAPI([active],[finance])
        self.assertEqual(self.wait(api,origin=m.FINANCE_EVENT),'active')
        self.assertEqual(api.posts,[])

    def test_ambiguous_dispatch_rechecks_history_before_retry(self):
        src=row(1,40)
        api=FakeAPI([src],[src]);api.dispatch_error=True
        def accepted():
            api.rows.insert(0,row(2,-0.1,status='queued',conclusion=None,event='workflow_dispatch'))
            api.after_sleep=None
        api.after_sleep=accepted
        self.assertEqual(self.wait(api),'active')
        self.assertEqual(len(api.posts),1)

    def test_no_duplicate_after_transient_503_not_accepted(self):
        src=row(1,40)
        api=FakeAPI([src],[src]);api.dispatch_error=True
        self.assertEqual(self.wait(api),'dispatched')
        self.assertEqual(len(api.posts),2)
        self.assertEqual(api.waits,[15])

    def test_fail_closed_if_history_untrusted(self):
        src=row(1,40)
        api=FakeAPI([{'id':1,'head_branch':'not-main','status':'completed'}],[src])
        with self.assertRaises(ValueError): self.wait(api)
        self.assertEqual(api.posts,[])

    def test_reject_invalid_run_origin_and_timestamp(self):
        for src in (row(1,0,branch='other'),row(1,0,path='.github/workflows/news-refresh.yml'),
                    row(1,-5),row(1,0,event='workflow_dispatch',title='Finans Norge | revisjon')):
            api=FakeAPI([src],[src])
            with self.assertRaises(ValueError): self.wait(api)
            self.assertEqual(api.posts,[])

    def test_stale_active_is_visible_error_not_parallel_import(self):
        src=row(1,80,status='in_progress')
        api=FakeAPI([src],[src])
        with self.assertRaisesRegex(RuntimeError,'over 60 minutes'): self.wait(api)
        self.assertEqual(api.posts,[])

    def test_disabled_publication_stops_arming_and_dispatch(self):
        self.assertTrue(m.enabled('')); self.assertTrue(m.enabled('true'))
        for flag in ('false','TRUE','0'):
            self.assertFalse(m.enabled(flag))
            for mode in ('arm','wait','admit'):
                with tempfile.TemporaryDirectory() as folder:
                    target=Path(folder)/'out'
                    with patch.dict(os.environ,{'GITHUB_REPOSITORY':REPO,'MARKET_AUTO_PUBLISH':flag,'GITHUB_OUTPUT':str(target)},clear=True), \
                         patch.object(sys,'argv',['market_schedule.py',mode]):
                        m.main()
                    if mode=='admit':self.assertEqual(target.read_text(),'admitted=false\n')

    def test_workflows_preserve_readonly_pr_and_existing_publication_gates(self):
        source=(ROOT/'.github/workflows/finans-norge-market.yml').read_text()
        timer=(ROOT/'.github/workflows/market-recurring.yml').read_text()
        finance=(ROOT/'scripts/finance_interval.py').read_text()
        self.assertIn("types: [market_next_check, finance_next_check]",timer)
        self.assertIn("group: forsikringsbarometeret-market-timer",timer)
        self.assertNotIn("forsikringsbarometeret-publish",timer)
        self.assertNotIn('actions/deploy-pages@',timer)
        self.assertIn('finance_next_check',finance)
        self.assertIn('python scripts/market_schedule.py admit',source)
        self.assertIn('python scripts/market_schedule.py arm',source)
        self.assertIn("group: forsikringsbarometeret-market-import-",source)
        self.assertIn("needs.audit.outputs.admitted == 'true' && github.ref == 'refs/heads/main'",source)
        self.assertIn('Test candidate history and company cards before any publication',source)
        self.assertIn("sha(candidate)==e['candidate_sha256']",source)
        self.assertIn("assert sha(old)==e['base_sha256']",source)
        self.assertIn("FINANS_NORGE_PUBLIC_MARKET_PASS",source)
        self.assertIn("BAROMETER_URL=http://127.0.0.1:8769/ node tests/market_analysis_browser.cjs",source)
        self.assertIn("BAROMETER_URL=http://127.0.0.1:8769/ node tests/market_share_admin_browser.cjs",source)


if __name__ == '__main__':
    unittest.main()
