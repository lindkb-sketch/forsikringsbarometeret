#!/usr/bin/env python3
"""Verify the actual public Pages deployment, not only generated local files."""
import json, os, time, urllib.request
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
BASE='https://lindkb-sketch.github.io/forsikringsbarometeret/data/'
FILES=['investment_portfolios.json','market_shares.json','frende_skade_financials.json','frende_skade_reports.json','verified_financial_feed.json','stock_prices.json','broker_commentary.json','broker_admin_config.json','official_news.json','quarterly_editorial.json','investor_readiness.json','publication_provenance.json','nine_insurer_comparison.json','quarterly_kpi_completeness.json','market_overview_fx.json','market_overview_segments.json','market_overview_context.json','market_overview_archive.json']
COMPANIES={'Fremtind','Gjensidige','Tryg','Sampo','Frende','Protector','Storebrand'}
PAGE='https://lindkb-sketch.github.io/forsikringsbarometeret/'

def klp_metrics_match(public_metrics, source_metrics):
    """Source values must match exactly; absent optional fields may only be null."""
    expected={'insurance_revenue','insurance_service_result','combined_ratio',
              'loss_ratio','expense_ratio','insurance_revenue_growth',
              'solvency_ratio','profit_before_tax'}
    return (set(source_metrics)==expected
            and isinstance(public_metrics,dict)
            and all(public_metrics.get(k)==v for k,v in source_metrics.items())
            and all(v is None for k,v in public_metrics.items() if k not in source_metrics))

def check_seven(feed,html):
    rows=feed.get('observations',[])
    if not isinstance(rows,list):raise ValueError('Public financial observations must be a list')
    for company in sorted(COMPANIES):
        verified=[r for r in rows if r.get('company')==company and
                  r.get('scope')=='group' and r.get('period_type')=='quarter' and
                  r.get('status','reported') in ('reported','calculated')]
        if not verified:raise ValueError(company+': no published group-quarter observations')
        if company not in html:raise ValueError(company+': not found in published HTML')
        latest=max((r['year'],r['quarter']) for r in verified)
        print('PUBLIC_COMPANY_VERIFIED',company,'latest',latest,'observations',len(verified),flush=True)
    if 'data/verified_financial_feed.json' not in html:
        raise ValueError('Published dashboard does not load the verified financial feed')
    return True

def load_html():
    req=urllib.request.Request(PAGE+'?check='+str(time.time_ns()),headers={'Cache-Control':'no-cache'})
    with urllib.request.urlopen(req,timeout=25) as response:
        if response.status!=200:raise ValueError('Dashboard HTTP '+str(response.status))
        return response.read(2_000_000).decode('utf-8')
def load_public(name):
    req=urllib.request.Request(BASE+name+'?check='+str(int(time.time())),headers={'Cache-Control':'no-cache'})
    with urllib.request.urlopen(req,timeout=25) as response:
        if response.status!=200:raise ValueError(f'{name}: HTTP {response.status}')
        return json.load(response)
def check():
    local={n:json.loads((ROOT/'data'/n).read_text(encoding='utf-8')) for n in FILES}
    attempts=int(os.environ.get('PAGES_VERIFY_ATTEMPTS','15'))
    for attempt in range(attempts):
        try:
            public={n:load_public(n) for n in FILES}
            for n in FILES:
                if public[n]!=local[n]:raise ValueError(f'{n}: public copy differs from committed artifact')
            html=load_html()
            local_html=(ROOT/'index.html').read_text(encoding='utf-8')
            if html!=local_html:raise ValueError('Published dashboard HTML differs from deployed artifact')
            # The rolling financial bridge is an external script. Verify the
            # actual deployed bytes rather than an obsolete inline Q3 marker.
            runtime_req=urllib.request.Request(
                'https://lindkb-sketch.github.io/forsikringsbarometeret/scripts/quarterly_runtime.js'
                + '?check=' + str(time.time_ns()),
                headers={'Cache-Control':'no-cache'})
            with urllib.request.urlopen(runtime_req,timeout=25) as runtime_response:
                public_runtime=runtime_response.read(250_000).decode('utf-8')
            local_runtime=(ROOT/'scripts'/'quarterly_runtime.js').read_text(encoding='utf-8')
            if public_runtime != local_runtime:
                raise ValueError('Rolling quarterly runtime differs from deployed artifact')
            if 'periodList=calcPeriods()' not in public_runtime:
                raise ValueError('Published rolling quarterly model is missing period auto-selection')
            for asset in ('market_overview.js','market_overview.css','investment_portfolios.js','investment_portfolios.css'):
                req=urllib.request.Request(PAGE+'scripts/'+asset+'?check='+str(time.time_ns()),headers={'Cache-Control':'no-cache'})
                with urllib.request.urlopen(req,timeout=25) as response:
                    actual=response.read(250000).decode('utf-8')
                if actual!=(ROOT/'scripts'/asset).read_text(encoding='utf-8'):
                    raise ValueError('Market overview asset differs from deployed artifact: '+asset)
            provenance=public['publication_provenance.json']
            if len(provenance.get('companies', [])) != len(COMPANIES):
                raise ValueError('Public provenance must cover all seven insurers')
            from publication_provenance import build as build_provenance
            verified_source=json.loads((ROOT/'data/financial_observations.json').read_text(encoding='utf-8'))['observations']
            if provenance != build_provenance(verified_source, public['verified_financial_feed.json']['observations']):
                raise ValueError('Public provenance differs from audited source and published feed')
            for company in provenance['companies']:
                print('PUBLIC_SOURCE_CHAIN_VERIFIED', company['company'], company['latest_verified_period'], company['observation_sha256'])
            from build_nine_insurer_comparison import build as build_nine
            comparison=public['nine_insurer_comparison.json']
            expected_nine=build_nine(public['verified_financial_feed.json'],
                                json.loads((ROOT/'data/extended_insurer_financials.json').read_text(encoding='utf-8')))
            if comparison != expected_nine or comparison.get('count') != 9:
                raise ValueError('Public nine-insurer comparison differs from verified sources')
            from quarterly_kpi_completeness import build as build_completeness
            if public['quarterly_kpi_completeness.json'] != build_completeness(comparison):
                raise ValueError('Public nine-company KPI completeness does not match deployed comparison')
            print('PUBLIC_NINE_KPI_COVERAGE',public['quarterly_kpi_completeness.json']['present_metric_count'],public['quarterly_kpi_completeness.json']['expected_metric_count'],flush=True)
            print('PUBLIC_NINE_YTD_COVERAGE',public['quarterly_kpi_completeness.json']['ytd']['present_metric_count'],public['quarterly_kpi_completeness.json']['ytd']['expected_metric_count'],flush=True)
            if comparison.get('investor_use_approved') is not False:
                raise ValueError('Nine-insurer comparison must not claim investor approval')
            klp=next((x for x in comparison['companies'] if x['company']=='KLP Skadeforsikring'),None)
            if not klp:
                raise ValueError('Public nine-insurer comparison missing KLP')
            if klp['status']=='unverified_missing':
                if any(v is not None for v in klp['metrics'].values()):
                    raise ValueError('Unverified KLP metrics must remain missing on public Pages')
            elif klp['status']=='verified_official_pdf_reconciled':
                from check_extended_insurer_evidence import REQUIRED
                original=json.loads((ROOT/'data/extended_insurer_financials.json').read_text(encoding='utf-8'))
                source=original['insurers']['KLP Skadeforsikring']
                if (source.get('status')!='verified_official_pdf_reconciled'
                    or klp.get('period')!=f"Q{source.get('quarter')} {source.get('year')}"
                    or not klp_metrics_match(klp.get('metrics',{}),source.get('metrics',{}))):
                    raise ValueError('KLP public PDF metrics differ from reconciled source')
            else:
                raise ValueError('KLP public comparison claimed unsupported evidence')
            feed=public['verified_financial_feed.json']
            check_seven(feed,html)
            for marker in ('id="verified-q3-dashboard-bridge"',
                           'id="live-editorial-market-updates"',
                           'id="live-report-calendar"',
                           'src="scripts/quarterly_runtime.js"',
                           'quarterly_editorial.json',
                           'official_news.json',
                           'stock_prices.json',
                           'mon-cal-countdown'):
                if marker not in html:raise ValueError('Public dashboard missing live component: '+marker)
            for company in ('Protector','Storebrand'):
                q3={r['metric'] for r in feed['observations']
                    if r.get('company')==company and r.get('year')==2026
                    and r.get('quarter')==3 and r.get('scope')=='group'
                    and r.get('period_type')=='quarter' and r.get('status')=='reported'}
                missing={'combined_ratio','loss_ratio','expense_ratio'}-q3
                if missing:raise ValueError(company+' Q3 missing dashboard KPIs: '+str(missing))
            rows=[r for r in feed['observations'] if r.get('company')=='Protector']
            if not rows:print('WARNING: Protector has no PDF-verified published financial observations')
            stock=public['stock_prices.json']['prices'].get('Protector')
            if not stock or stock.get('symbol')!='PROT.OL' or not stock.get('trading_date'):
                raise ValueError('Protector delayed stock quote missing')
            skade=public['frende_skade_financials.json']
            if skade.get('entity')!='Frende Skadeforsikring AS':
                raise ValueError('Public Frende Skade entity identification missing')
            skade_rows=skade.get('observations',[])
            required={'insurance_revenue','insurance_service_result','combined_ratio','loss_ratio','expense_ratio'}
            pdf_reports=[r for r in public['frende_skade_reports.json'].get('reports',[])
                         if r.get('year',0)>=2026 and r.get('pdf_url')]
            if not {(2026,1),(2026,2),(2026,3)} <= {
                    (r['year'],r['quarter']) for r in pdf_reports}:
                raise ValueError('Frende Skade 2026 Q1-Q3 official PDF registry missing')
            registered_pdfs={(r['year'],r['quarter']):r['pdf_url'] for r in pdf_reports}
            # Each new official report must automatically supply its own period
            # AND same-period prior-year comparators, for both quarter and YTD.
            for report in pdf_reports:
                year,q=report['year'],report['quarter']
                for observed_year in (year,year-1):
                    for kind in ('quarter','ytd'):
                        rows=[r for r in skade_rows if
                              (r.get('year'),r.get('quarter'),r.get('period_type'))==
                              (observed_year,q,kind)]
                        if {r.get('metric') for r in rows}!=required:
                            raise ValueError(f'Frende Skade Q{q} {year} {kind} '
                                             f'{observed_year} comparable metrics incomplete')
                        # On a future Q3 2027 report, the same Q3 2026
                        # observation may be corroborated/replaced by its
                        # comparative column. Both registered PDF vintages
                        # are valid: year Y and year Y+1, same quarter.
                        for row in rows:
                            valid_sources={(f'Q{q} {doc_year}',url)
                                for doc_year in (observed_year,observed_year+1)
                                for url in [registered_pdfs.get((doc_year,q))]
                                if url}
                            if (row.get('source_entity')!='Frende Skadeforsikring AS' or
                                row.get('source_type')!='official_quarterly_report' or
                                len(str(row.get('source_sha256','')))!=64 or
                                (row.get('source_document_period'),row.get('source_url'))
                                not in valid_sources):
                                raise ValueError('Frende Skade public PDF comparative provenance invalid')
            print('PUBLIC_FRENDE_SKADE_PDF_CURRENT_AND_PRIOR_VERIFIED',
                  len(skade_rows),'reports',len(pdf_reports),flush=True)
            readiness=public['investor_readiness.json']
            if readiness.get('schema_version')!=1 or len(readiness.get('companies',[]))!=7:
                raise ValueError('Investor readiness manifest missing or structurally invalid')
            if readiness.get('investor_ready') is not True and readiness.get('status')!='NOT_APPROVED_FOR_INVESTOR_USE':
                raise ValueError('Incomplete investor audit must be marked NOT APPROVED')
            editorial=public['quarterly_editorial.json']
            if not isinstance(editorial.get('brief'),list) or not isinstance(editorial.get('news'),list):
                raise ValueError('Editorial schema missing')
            if not isinstance(public['official_news.json'].get('items'),list):
                raise ValueError('News schema missing')
            print('LIVE PAGES VERIFIED: all seven insurer group quarters, published HTML, financial feed, stock, news, editorial')
            print('Protector PDF-verified financial observations:',len(rows))
            return
        except Exception as exc:
            print(f'Attempt {attempt+1}/{attempts}: {exc}',flush=True)
            if attempt==attempts-1:raise
            time.sleep(12)
if __name__=='__main__':check()
