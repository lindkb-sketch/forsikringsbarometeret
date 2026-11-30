"""Nine-issuer future-quarter integration test: isolated fixtures, never publication.

Keep the ordinary seven-issuer financial audit and separate KLP/Alm report
adapters intact. This exercises their common projection and release gates.
Synthetic report bytes and extracted page text are injected; no live PDF
download or real future issuer disclosure is certified.
"""
import argparse
import copy
import datetime as dt
import hashlib
import json
import shutil
import subprocess
import sys
import unittest
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
from audit_financials import audit
from build_verified_feed import build as verified_feed
from build_editorial import build as build_editorial
from build_nine_insurer_comparison import build, COMPANIES
from check_nine_insurer_e2e import check, SEVEN
from check_extended_insurer_evidence import validate
from check_nine_report_primary import check as report_primary
from check_nine_release import assess, OSLO
from quarterly_kpi_completeness import build as coverage, NOT_REPORTED
from market_profitability_history import checked_point
from test_extended_rolling_periods import (
    KLP, ALM, KLPU4, KLPU1, ALMU4, ALMU1, PRES4, PRES1,
    base_alm, klp_fixture, alm_fixture, presentation,
    advance_klp, advance_alm, build_snapshot, reconciled,
)

def load(name):
    return json.loads((ROOT/'data'/name).read_text(encoding='utf-8'))

def dump(root,name,value):
    (root/'data'/name).write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')

def require(condition,message):
    if not condition:
        raise AssertionError(message)

def group_rows(year,q):
    rows=[]
    for i,c in enumerate(SEVEN):
        revenue=1000+110*i+(year-2026)*50
        unit={'Tryg':'MDKK','Sampo':'MEUR'}.get(c,'MNOK')
        for mode in ('quarter','ytd'):
            factor=q if mode=='ytd' else 1
            values={'insurance_revenue':revenue*factor,
                    'insurance_service_result':(200+20*i)*factor,
                    'combined_ratio':80+i,'loss_ratio':67+i,'expense_ratio':13,
                    'insurance_revenue_growth':25,'profit_before_tax':(150+10*i)*factor,
                    'solvency_ratio':200+i,'return_on_equity':20+i}
            source='https://simulation.invalid/'+c.lower()+'/q'+str(q)+'-'+str(year)+'.pdf'
            sha=hashlib.sha256(source.encode()).hexdigest()
            for key,value in values.items():
                if key in NOT_REPORTED.get(c,set()) or (c=='Sampo' and key=='return_on_equity' and mode=='quarter'):
                    continue
                definition=('Return on equity own funds (RoEOF; issuer definition)' if c=='Sampo' and key=='return_on_equity'
                            else 'Storebrand ASA / Insurance segment' if c=='Storebrand' and key=='insurance_revenue'
                            else 'Synthetic regression fixture')
                rows.append(dict(company=c,year=year,quarter=q,scope='group',source_scope='group',
                    period_type=mode,metric=key,value=value,
                    unit=unit if key in ('insurance_revenue','insurance_service_result','profit_before_tax') else 'percent',
                    status='reported',source_type='official_quarterly_report',source_url=source,
                    source_sha256=sha,source_page=1,source_definition=definition,
                    test_only_synthetic=True,
                    **({'source_entity':'Storebrand ASA / Insurance segment'} if c=='Storebrand' else {})))
    return rows

def extended_adapters():
    """The existing regression fixtures run through the actual rolling parsers."""
    klp_html=f'<h2>KLP Skadeforsikring</h2><h3>2026</h3><a href="{KLPU4}">Kvartalsrapport 4. kvartal</a><h3>2027</h3><a href="{KLPU1}">Kvartalsrapport 1. kvartal</a>'
    k_raw={KLPU4:b'%PDF-Q4',KLPU1:b'%PDF-Q1'}
    k_text={k_raw[KLPU4]:klp_fixture(2026,4),k_raw[KLPU1]:klp_fixture(2027,1)}
    alm_html=''.join(f'<a href="{u}">{u.rsplit("/",1)[-1]}</a>' for u in (ALMU4,ALMU1,PRES4,PRES1))
    a_raw={u:('%PDF-'+str(i)).encode() for i,u in enumerate((ALMU4,ALMU1,PRES4,PRES1))}
    a_text={a_raw[ALMU4]:alm_fixture(2026,4),a_raw[ALMU1]:alm_fixture(2027,1),
            a_raw[PRES4]:presentation(2026,4),a_raw[PRES1]:presentation(2027,1)}
    def klp(old,today):
        return advance_klp(old,today=today,fetcher=lambda:klp_html,
            downloader=lambda url,c:k_raw[url],extractor=lambda raw:k_text[raw])
    def alm(old,today):
        return advance_alm(old,today=today,fetcher=lambda _:alm_html,
            downloader=lambda url:a_raw[url],reader=lambda raw:(a_text[raw],{}))
    return klp,alm

def exercise():
    klp,alm=extended_adapters()
    old_klp=build_snapshot(*[reconciled(q) for q in (1,2,3)])
    old_alm=base_alm()
    registry={'sources':[{'company':c} for c in COMPANIES]}
    calendar={c:{} for c in COMPANIES}
    gaps={'all_seven_dual_document_verified':False,'companies':[{'company':c} for c in SEVEN]}
    rows=[]; scenarios=[]
    for year,q,today in [(2026,4,dt.date(2027,2,1)),(2027,1,dt.date(2027,5,1))]:
        label=f'Q{q} {year}'
        next_klp,next_alm=klp(old_klp,today),alm(old_alm,today)
        for issuer,old,new,advance in [(KLP,old_klp,next_klp,klp),(ALM,old_alm,next_alm,alm)]:
            require((new['year'],new['quarter'])==(year,q),issuer+' did not advance '+label)
            require(advance(new,today)==new,issuer+' replay is not idempotent')
            require(new['source_type']=='official_quarterly_report',issuer+' original report missing')
            previous=old.get('periods',[old])
            require(new['periods'][:len(previous)]==previous,issuer+' history rewritten')
        current=group_rows(year,q)
        rows.extend(current)
        require(audit({'observations':rows})['ok'],'ordinary financial audit failed')
        feed=verified_feed({'observations':rows})
        ext={'insurers':{KLP:next_klp,ALM:next_alm}}
        require(not validate(ext,registry,calendar),'extended PDF evidence gate failed')
        comp=build(feed,ext)
        require(not check(feed,ext,comp,gaps),'nine-source comparison parity failed')
        require(not report_primary(feed,ext,comp),'original report primary gate failed')
        kpis=coverage(comp)
        for mode in (kpis,kpis['ytd']):
            require(mode['common_period']==label and mode['all_nine_same_period'],label+' mixed periods')
            require(mode['all_nine_metrics_present'] and mode['present_metric_count']==mode['expected_metric_count']==78,
                    label+' incomplete nine-issuer KPI matrix')
        require(comp['investor_use_approved'] is False and kpis['all_nine_unattended_extraction_verified'] is False,
                'synthetic tests must not certify investor use or unattended ingestion')
        now=dt.datetime.combine(today,dt.time(12),OSLO)
        states=assess(comp,calendar,now)
        require(not any(x['status'] in ('incomplete','overdue') for x in states.values()),'valid data failed release gate')
        for item in comp['companies']:
            c=item['company']
            for view in ('metrics','ytd_metrics'):
                damaged=copy.deepcopy(comp)
                next(r for r in damaged['companies'] if r['company']==c)[view]['insurance_revenue']=None
                require(assess(damaged,calendar,now)[c]['status']=='incomplete',c+' missing '+view+' accepted')
            if q==1:
                for metric,value in item['metrics'].items():
                    ytd_value=item['ytd_metrics'][metric]
                    if c==KLP and metric in ('combined_ratio','loss_ratio','expense_ratio'):
                        # Isolated Q1 ratios are calculated from precise report
                        # amounts; the cumulative note reports rounded ratios.
                        require(abs(value-ytd_value)<=0.11,c+' Q1 ratio/HIÅ rounding mismatch '+metric)
                    else:
                        require(value==ytd_value,c+' Q1 and HIÅ differ '+metric)
        # Every ordinary issuer must reject invalid original-report metadata.
        for c in SEVEN:
            for field,bad_value in [('source_sha256','not-a-digest'),('source_page',0),
                                    ('source_type','official_results_presentation')]:
                damaged=copy.deepcopy(feed)
                for row in damaged['observations']:
                    if row['company']==c and (row['year'],row['quarter'])==(year,q):
                        row[field]=bad_value
                require(any(c in error for error in report_primary(damaged,ext,build(damaged,ext))),
                        c+' invalid '+field+' accepted')
        # Extended issuers retain their distinct report, hash and ratio checks.
        for c in (KLP,ALM):
            damaged=copy.deepcopy(ext)
            damaged['insurers'][c]['source_sha256']='bad'
            require(bool(validate(damaged,registry,calendar)),c+' broken report fingerprint accepted')
            damaged=copy.deepcopy(ext)
            damaged['insurers'][c]['source_type']='official_results_presentation'
            require(bool(validate(damaged,registry,calendar)),c+' deck-only source accepted')
        if scenarios:
            previous=scenarios[-1]['comparison']
            release_date='2027-04-27'
            release_calendar={('Sampo / If' if c=='Sampo' else c):
                {'events':[{'period':label,'date':release_date}]} for c in COMPANIES}
            for c in COMPANIES:
                # Rebuild the real projection with exactly one new report and
                # eight previous verified periods; no stale values are relabelled.
                subset=[r for r in rows if (r['year'],r['quarter'])!=(year,q) or r['company']==c]
                partial_ext={'insurers':{KLP:next_klp if c==KLP else old_klp,ALM:next_alm if c==ALM else old_alm}}
                partial=build(verified_feed({'observations':subset}),partial_ext)
                for item in partial['companies']:
                    require(item['period']==(label if item['company']==c else previous['companies'][0]['period']),
                            c+' staggered arrival changed an unrelated issuer')
                status=assess(partial,release_calendar,now)
                require(status[c]['status']!='overdue' and sum(r['status']=='overdue' for r in status.values())==8,
                        c+' staggered release gate lost overdue issuers')
        scenarios.append(dict(label=label,year=year,quarter=q,feed=feed,extended=ext,
                              comparison=comp,coverage=kpis))
        old_klp,old_alm=next_klp,next_alm
    return scenarios

def stage_sites(output,scenarios):
    output=output.resolve()
    if output==ROOT or ROOT in output.parents or not output.is_dir() or any(output.iterdir()):
        raise ValueError('Use a new empty directory outside the repository')
    baseline=[r for r in load('financial_observations.json')['observations'] if (r['year'],r['quarter'])<=(2026,3)]
    base_context=load('market_overview_context.json')
    archive=None
    for s in scenarios:
        stage=output/('q'+str(s['quarter'])+'-'+str(s['year']))
        stage.mkdir()
        shutil.copy2(ROOT/'index.html',stage/'index.html')
        shutil.copytree(ROOT/'scripts',stage/'scripts',ignore=shutil.ignore_patterns('__pycache__'))
        shutil.copytree(ROOT/'data',stage/'data')
        feed=verified_feed({'observations':baseline+s['feed']['observations']})
        ext=s['extended']; comparison=build(feed,ext)
        context=copy.deepcopy(base_context)
        history=context.setdefault('profitability_history',{})
        points=[r for r in history.get('points',[]) if (r['year'],r['quarter'])<=(2026,3)]
        for c,item in ext['insurers'].items():
            for record in item['periods']:
                y,q=record['year'],record['quarter']
                if (y,q)<=(2026,3):continue
                m=record['metrics']
                p=record['source_pages']['combined_ratio'] if c==ALM else record['source_pages']['quarter'][0]
                points.append(checked_point(c,y,q,m,record['source_url'],record['source_sha256'],p,
                    'synthetic_report_replay',f'Q{q} {y}',m.get('return_on_equity'),record.get('ytd_metrics')))
        history['points']=points
        context['insights']=[r for r in context.get('insights',[]) if r.get('period') not in ('Q4 2026','Q1 2027')]
        fx=load('market_overview_fx.json')
        fx.setdefault('periods',{})[s['label']]={'rates':{'EUR':10,'DKK':1.5,'SEK':1},'ytd_rates':{'EUR':10,'DKK':1.5,'SEK':1}}
        dump(stage,'verified_financial_feed.json',feed)
        dump(stage,'extended_insurer_financials.json',ext)
        dump(stage,'nine_insurer_comparison.json',comparison)
        dump(stage,'quarterly_kpi_completeness.json',coverage(comparison))
        dump(stage,'quarterly_editorial.json',build_editorial(feed,{'items':[]}))
        dump(stage,'market_overview_context.json',context)
        dump(stage,'market_overview_fx.json',fx)
        dump(stage,'market_overview_archive.json',archive or {'schema_version':1,'active_period':None,'periods':{}})
        subprocess.run(['node',str(stage/'scripts/build_market_overview_archive.cjs')],cwd=stage,check=True)
        archive=json.loads((stage/'data/market_overview_archive.json').read_text(encoding='utf-8'))
        require(archive['active_period']==s['label'],'wrong synthetic archive period')
        for mode in ('quarter','ytd'):
            view=archive['periods'][s['label']]['views']['group/all/'+mode]
            require(len(view['model']['eligible'])==9 and len(view['comments'])==3,
                    s['label']+' '+mode+' market model missing issuers or comments')
        if s['quarter']==1:
            require(archive['periods']['Q4 2026']['locked'],'previous reporting quarter not locked')
    report={'simulation':True,'real_future_pdfs_verified':False,'production_data_modified':False,
            'companies':list(COMPANIES),'periods':[s['label'] for s in scenarios],
            'quarter_and_ytd_expected_kpis_each':78,'staggered_arrivals_checked':9}
    (output/'nine-future-drill.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print('NINE_FUTURE_DRILL',json.dumps(report,ensure_ascii=False),flush=True)

class NineFutureQuarterTests(unittest.TestCase):
    def test_two_periods_nine_issuers_source_and_release_gates(self):
        self.assertEqual(len(exercise()),2)

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--stage-root',type=Path,required=True)
    stage_sites(parser.parse_args().stage_root,exercise())
