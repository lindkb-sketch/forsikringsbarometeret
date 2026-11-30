import hashlib
import sys
import unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from build_market_overview_segments import parse_tryg,parse_gjensidige,parse_alm,build
URL='https://tryg.com/report.pdf'
SHA=hashlib.sha256(b'%PDF-test').hexdigest()

def tryg_block(name,revenue,cr):
    return f'{name}\nInsurance revenue {revenue} 1000 1000 1000 1000\nClaims ratio, net of reinsurance {cr-12} 68 68 68 68\nExpense ratio 12 12 12 12 12\nCombined ratio {cr} 80 80 80 80\n'

def gj_table(revenue,cr):
    return f'NOK millions Q3 2026 Q3 2025 YTD 2026 YTD 2025 FY 2025\nInsurance revenue {revenue} 1000.0 2000.0 2000.0 3000.0\nLoss ratio, net of reinsurance¹ {cr-12}.0 68.0 68.0 68.0 68.0\nCost ratio¹ 12.0 12.0 12.0 12.0 12.0\nCombined ratio¹ {cr}.0 80.0 80.0 80.0 80.0\n'

class MarketSegmentTests(unittest.TestCase):
    def test_tryg_exact_quarter_and_segment(self):
        text='Quarterly outline - Segments\nDKKm Q3 Q2 Q1 Q4 Q3\n2026 2026 2026 2025 2025\n'+tryg_block('Private',2000,75)+tryg_block('Commercial',3000,80)
        rows=parse_tryg([(34,text)],2026,3,URL,SHA)
        self.assertEqual(len(rows),16)
        self.assertEqual({r['segment'] for r in rows},{'Private','Commercial'})
        self.assertEqual(next(r['value'] for r in rows if r['segment']=='Private' and r['year']==2026 and r['metric']=='insurance_revenue'),2000)
        with self.assertRaises(ValueError):parse_tryg([(34,text.replace('Quarterly outline - Segments','Quarterly outline - Geography'))],2026,3,URL,SHA)
        with self.assertRaises(ValueError):parse_tryg([(34,text)],2027,3,URL,SHA)
    def test_gjensidige_group_is_not_norway(self):
        pages=[(9,'General Insurance Private'),(10,gj_table(2000,75)),
               (11,'General Insurance Private Norway\n'+gj_table(1000,70)),
               (13,'General Insurance Commercial'),(14,gj_table(3000,80)),
               (15,'General Insurance Commercial Norway\n'+gj_table(2000,77))]
        rows=parse_gjensidige(pages,2026,3,'https://mb.cision.com/report.pdf',SHA)
        self.assertEqual({r['source_page'] for r in rows},{10,14})
        self.assertEqual(len(rows),16)
        with self.assertRaises(ValueError):parse_gjensidige(pages[2:],2026,3,'https://mb.cision.com/report.pdf',SHA)
    def test_alm_personal_commercial_and_excludes_gross_claims(self):
        def page(label,rev,prior,loss,cost,cr):
            return (label+'\nQ3 Q3\nDKKm 2026 2025 Change\n'
                +f'Insurance revenue {rev} {prior} 10\n'
                +'Gross claims ratio 60.2 64.4 -4.2\n'
                +f'Claims ratio {loss} 66.3 -5.0\nGross expense ratio {cost} 16.7 0.3\nCombined ratio {cr} 83.0 -4.7\n'
                +f'Claims ratio {loss} 66.3 -5.0\n')
        rows=parse_alm([(8,page('Personal Lines',1658,1584,61.3,17.0,78.3)),
                        (9,page('Commercial Lines',1396,1422,56.7,15.0,71.7))],
                       2026,3,'https://almbrand.dk/report.pdf',SHA)
        self.assertEqual(len(rows),16)
        self.assertEqual(next(r['value'] for r in rows if r['segment']=='Private' and r['metric']=='loss_ratio' and r['year']==2026),61.3)
    def test_interleaved_report_columns(self):
        p=gj_table(4964.4,69.7).replace('69.7.0','69.7').replace('57.7.0','57.7')
        p=p.replace('Insurance revenue','the loss and cost ratios. Insurance revenue').replace('Combined ratio¹','than in the previous quarter. Combined ratio¹')+'\nUnderlying frequency loss ratio, net of reinsurance¹ 58.6 % 63.1 % 60.3 % 64.4 % 63.8 %'
        rows=parse_gjensidige([(10,'General Insurance Private (change in local currency)'),(11,p),(14,'General Insurance Commercial'),(15,p)],2026,3,'https://mb.cision.com/report.pdf',SHA)
        self.assertEqual({r['source_page'] for r in rows},{11,15})
    def test_bad_hash_excluded_and_no_stale_segment(self):
        row=dict(company='Tryg',year=2026,quarter=3,scope='group',period_type='quarter',metric='insurance_revenue',source_type='official_quarterly_report',status='reported',source_url=URL,source_sha256='a'*64)
        out=build({'observations':[row]},{'observations':[]},lambda _:b'%PDF-test')
        self.assertEqual(out['observations'],[])
        self.assertEqual(out['status']['Tryg']['status'],'not_verified')

    def test_alm_q1_market_validation_independent_of_group_pbt(self):
        from build_market_overview_context import verify_alm_market_quarter, weighted
        # Isolated segment-table fixture; never used as published data.
        cover='ALM. BRAND GROUP\nInterim report Q1\n2026'
        pm=('Personal Lines\nQ1 Q1\nDKKm 2026 2025 Change\n'
            'Insurance revenue 1,591 1,496 95\n'
            'Claims expenses -1,006 -970 -36\n'
            'Insurance operating expenses -319 -305 -14\n'
            'Profit/loss on reinsurance -20 -30 10\n'
            'Insurance service result 246 191 55\n'
            'Claims ratio 64.5 66.8 -2.3\n'
            'Gross expense ratio 20.0 20.3 -0.3\n'
            'Combined ratio 84.5 87.1 -2.6\n')
        bm=('Commercial Lines\nQ1 Q1\nDKKm 2026 2025 Change\n'
            'Insurance revenue 1,338 1,362 -24\n'
            'Claims expenses -792 -891 99\n'
            'Insurance operating expenses -216 -227 11\n'
            'Profit/loss on reinsurance -80 -98 18\n'
            'Insurance service result 250 146 104\n'
            'Claims ratio 65.1 72.6 -7.5\n'
            'Gross expense ratio 16.2 16.7 -0.5\n'
            'Combined ratio 81.3 89.3 -8.0\n')
        pages=[(1,cover),(7,pm),(8,bm)]
        url='https://attachment.news.eu.nasdaq.com/a8aef29e05c3998da5abf849fa270f731'
        rows=verify_alm_market_quarter(pages,2026,1,url,SHA)
        self.assertEqual(len(rows),16)
        self.assertEqual({(r['segment'],r['source_page']) for r in rows},{('Private',7),('Commercial',8)})
        self.assertEqual(next(r['value'] for r in rows if r['year']==2026 and r['segment']=='Commercial' and r['metric']=='combined_ratio'),81.3)
        anchor=dict(company='Alm. Brand',year=2026,quarter=2,source_url=url,source_sha256=SHA)
        self.assertEqual(weighted(anchor,'reported_segment','Private',rows),[])
        second=[{**r,'quarter':2,'source_document_period':'Q2 2026'} for r in rows]
        ytd=weighted(anchor,'reported_segment','Private',rows+second)
        self.assertEqual(len(ytd),8)
        self.assertEqual(next(r['value'] for r in ytd if r['year']==2026 and r['metric']=='insurance_revenue'),3182)
        for bad in ([(1,cover.replace('2026','2025')),(7,pm),(8,bm)],
                    pages[:2],[(1,cover),(7,pm.replace('246 191 55','346 191 155')),(8,bm)],
                    [(1,cover),(7,pm.replace('64.5 66.8 -2.3','65.5 66.8 -1.3').replace('84.5 87.1 -2.6','85.5 87.1 -1.6')),(8,bm)]):
            with self.assertRaises(ValueError):verify_alm_market_quarter(bad,2026,1,url,SHA)
        with self.assertRaises(ValueError):verify_alm_market_quarter(pages,2026,1,'https://example.com/report.pdf',SHA)

        # A future year has no bootstrap link. Discover the historical report
        # once, then reuse its exact URL/fingerprint on subsequent updates.
        from unittest.mock import patch
        from build_market_overview_context import alm_ytd
        def future_pages(q):
            return [(n,t.replace('Q1',f'Q{q}').replace('2026','2027').replace('2025','2026')) for n,t in pages]
        blobs={1:b'%PDF-fixture-q1',2:b'%PDF-fixture-q2'}
        urls={1:'https://almbrand.dk/q1-fixture.pdf',2:'https://almbrand.dk/q2-fixture.pdf',3:'https://almbrand.dk/q3-fixture.pdf'}
        def anchor(q):
            return dict(company='Alm. Brand',year=2027,quarter=q,source_url=urls[q],source_sha256=hashlib.sha256(blobs.get(q,b'%PDF-fixture-q3')).hexdigest())
        registry={}
        with patch('alm_brand_report_discovery.discover',return_value=[dict(url=urls[1],document_type='quarterly_report')]) as discover, \
             patch('alm_brand_live_pdf.download_report',side_effect=lambda u:blobs[1] if u==urls[1] else blobs[2]), \
             patch('build_market_overview_context.read_pages',side_effect=lambda raw:future_pages(1 if raw==blobs[1] else 2)):
            q2=alm_ytd(anchor(2),future_pages(2),registry)
            self.assertEqual(len(q2),16)
            discover.assert_called_once_with(2027,1)
            self.assertEqual(registry['Q1 2027']['source_sha256'],anchor(1)['source_sha256'])
            self.assertEqual(registry['Q2 2027']['source_url'],urls[2])
            q3=alm_ytd(anchor(3),future_pages(3),registry)
            self.assertEqual(len(q3),16)
            self.assertEqual(discover.call_count,1)
            self.assertEqual(next(r['value'] for r in q3 if r['year']==2027 and r['segment']=='Private' and r['metric']=='insurance_revenue'),4773)
            self.assertEqual({d['quarter'] for d in q3[0]['source_documents']},{1,2,3})
            registry['Q1 2027']['source_sha256']='f'*64
            with self.assertRaisesRegex(ValueError,'fingerprint changed'):
                alm_ytd(anchor(3),future_pages(3),registry)


    def test_market_growth_drivers_are_scoped_and_period_specific(self):
        from build_market_overview_context import growth_drivers
        a=dict(company='Fremtind',year=2026,quarter=3,source_url='https://issuer.invalid/report.pdf',source_sha256=SHA)
        q='Styrets beretning\nResultatutvikling i kvartalet\nprivatmarkedet har en økning og bedriftsmarkedet har en økning. Veksten er hovedsakelig drevet av premiejusteringer.'
        y=q.replace('Resultatutvikling i kvartalet','Resultatutvikling hittil i år')
        out=growth_drivers(a,[(9,q+'\n'+y)])
        self.assertEqual({r['period_type'] for r in out},{'quarter','ytd'})
        self.assertTrue(all(r['driver']=='price' and 'norway/pm' in r['views'] and r['source_page']==9 for r in out))
        self.assertEqual({r['period_type'] for r in growth_drivers(a,[(9,q)])},{'quarter'})
        self.assertEqual(growth_drivers(a,[(9,q.replace('Veksten er hovedsakelig drevet av premiejusteringer.','Ingen forklaring.'))]),[])
        a['company']='Tryg'
        out=growth_drivers(a,[(9,'Key figures - Private\nResults Q3 2026\nGrowth was positively impacted by portfolio growth in selected segments. Retention rates improved slightly.')])
        self.assertEqual({r['driver'] for r in out},{'portfolio_growth','retention_up'})
        self.assertTrue(all(r['period_type']=='quarter' and 'norway/pm' not in r['views'] for r in out))
        # Reproduce the original Q3 report's interleaved columns/ratio row.
        raw=('Key figures - Private\nResults Q3 2026 Claims\n'
             'growth was positively impacted by portfolio to note that minor fluctuations within a quarter\n'
             'Run-off, net of reinsurance (%) -3.1 -2.2 -2.8 -2.1 -2.1\n'
             'growth in selected segments and further are considered normal. The current expense\n'
             'geographies, retention rates improved slightly development of 0.6% (0.2%). The expense ratio')
        result=growth_drivers(a,[(9,raw)])
        self.assertEqual({r['driver'] for r in result},{'portfolio_growth','retention_up'})
        self.assertTrue(all(r['views']==['group/pm','group/all'] and r['period_type']=='quarter' for r in result))
        self.assertIn('Run-off',next(r['evidence'] for r in result if r['driver']=='portfolio_growth'))
        self.assertNotIn('portfolio_growth',{r['driver'] for r in growth_drivers(a,[(9,raw.replace('growth in selected segments','claims in selected segments'))])})
        self.assertEqual(growth_drivers(a,[(9,raw.replace('Results Q3 2026','Results Q2 2026'))]),[])

    def test_commentary_original_deck_scope_period_and_source_gate(self):
        from market_commentary_documents import document_insights
        doc=dict(document_type='results_presentation',format='pdf',status='verified_document',issuer_verified=True,period_verified=True,source_sha256=SHA,url='https://tryg.com/deck.pdf')
        text=('Private\nQ3 2026\nRevenue growth driven by price increases and higher volumes\n'
              'The underlying claims ratio improved\nLower weather claims\n'
              'Expected growth driven by volume growth\n')
        result=document_insights('Tryg',2026,3,doc,[text])
        self.assertEqual({r['driver'] for r in result},{'price','volume_up','underlying_loss_improved','weather_lower'})
        self.assertTrue(all(r['source_type']=='official_results_presentation' and r['source_document_period']=='Q3 2026' and r['source_page']==1 and r['period_type']=='quarter' and r['views']==['group/pm','group/all'] for r in result))
        for bad in [dict(doc,status='unverified'),dict(doc,document_type='press_release'),dict(doc,period_verified=False),dict(doc,source_sha256='bad')]:
            self.assertEqual(document_insights('Tryg',2026,3,bad,[text]),[])
        self.assertEqual(document_insights('Tryg',2026,3,doc,[text.replace('Q3 2026','Q2 2026')]),[])
        self.assertEqual(document_insights('Storebrand',2026,3,doc,[text.replace('Private','Group')]),[])
        self.assertEqual(document_insights('Tryg',2026,3,doc,[text.replace('Q3 2026','Q3 2026 Q1-Q3 2026')]),[])
        cumulative=document_insights('Tryg',2026,3,doc,[text.replace('Q3 2026','Q1-Q3 2026')])
        self.assertEqual({r['driver'] for r in cumulative},{'price','volume_up','underlying_loss_improved','weather_lower'})
        self.assertEqual({r['period_type'] for r in cumulative},{'ytd'})
        self.assertEqual(document_insights('Tryg',2026,3,doc,[text.replace('Private\n','Private\nCommercial\n')]),[])
        self.assertEqual(document_insights('Tryg',2026,3,doc,[text.replace('Private\n','')]),[])
        counts='Private\nQ3 2026\nNumber of active policies increased by 5%\nNumber of customers increased by 2%'
        self.assertEqual({r['driver'] for r in document_insights('Tryg',2026,3,doc,[counts])},{'policy_count_growth','customer_growth'})


    def test_observed_deck_layouts_contribute_scoped_current_evidence(self):
        from market_commentary_documents import document_insights
        doc=dict(document_type='results_presentation',format='pdf',status='verified_document',issuer_verified=True,period_verified=True,source_sha256=SHA,url='https://issuer.invalid/deck.pdf')
        gj=('Quarterly update\nInsurance revenue increased by 3.7 per cent in local currency\n'
            'Pricing measures continued to support growth\nHigher volumes in Private Norway and Sweden\nLower volumes in Commercial, reflecting')
        result=document_insights('Gjensidige',2026,3,doc,[gj])
        self.assertEqual({r['driver'] for r in result},{'price','volume_up','volume_down'})
        self.assertEqual(next(r['views'] for r in result if r['driver']=='price'),['group/all'])
        self.assertIn('norway/pm',next(r['views'] for r in result if r['driver']=='volume_up'))
        self.assertNotIn('norway/bm',next(r['views'] for r in result if r['driver']=='volume_down'))
        sam=('Palette\nPrivate UK: Capturing growth with disciplined underwriting\n'
             'LCP growth of 3% quarter-on-quarter and 13% year-on-year')
        result=document_insights('Sampo',2026,3,doc,[sam])
        self.assertEqual([(r['driver'],r['reported_change_pct'],r['views']) for r in result],[('uk_lcp_growth',13.0,['group/all'])])
        self.assertEqual(document_insights('Sampo',2026,3,doc,[sam.replace('quarter-on-quarter','over three years')]),[])
        alm=('Personal lines\nImproved performance driven by lower claims levels\nCombined ratio\n'
             'Claims ratio improved by 5 percentage points year-on-year\n'
             'Underlying claims ratio improved by 0.8 percentage points\n'
             'Premium growth of 4.7%, driven by premium adjustments and growth with')
        result=document_insights('Alm. Brand',2026,3,doc,[alm])
        self.assertEqual({r['driver'] for r in result},{'price','underlying_loss_improved'})
        self.assertTrue(all(r['views']==['group/pm','group/all'] and r['period_type']=='quarter' for r in result))
        self.assertEqual(document_insights('Alm. Brand',2026,3,doc,[alm.replace('year-on-year','expected next year')]),[])
        self.assertEqual(document_insights('Gjensidige',2026,3,doc,[gj.replace('Quarterly update','Quarterly update Q2 2026')]),[])

    def test_protector_and_storebrand_decks_use_the_correct_market_and_metric(self):
        from market_commentary_documents import document_insights
        doc=dict(document_type='results_presentation',format='pdf',status='verified_document',issuer_verified=True,period_verified=True,source_sha256=SHA,url='https://issuer.invalid/deck.pdf')
        protector='Volume update\nQ3: GWP growth at 29% | 41% in local currencies (LCY)'
        r=document_insights('Protector',2026,3,doc,[protector])
        self.assertEqual([(x['driver'],x['reported_change_pct'],x['views']) for x in r],[('gwp_lcy_higher',41.0,['group/all','group/bm'])])
        self.assertEqual(document_insights('Protector',2026,3,doc,[protector.replace('Q3:','Q2:')]),[])
        storebrand='Graph colors: template text\nInsurance\nPortfolio premiums Key takeaways\nStrong growth and result development within Retail. Satisfactory'
        r=document_insights('Storebrand',2026,3,doc,[storebrand])
        self.assertEqual([(x['driver'],x['views']) for x in r],[('retail_growth',['group/all','norway/all'])])
        self.assertEqual(document_insights('Storebrand',2026,3,doc,[storebrand.replace('Insurance','Savings')]),[])

    def test_commentary_updates_one_issuer_and_retries_a_late_presentation(self):
        from unittest.mock import patch
        from market_commentary_documents import enrich,SCHEMA
        def compare(a,b):
            return {'companies':[{'company':'Tryg','period':a,'source_url':'https://tryg.com/'+a.replace(' ','')+'.pdf','status':'verified_quarterly_feed'},
                                  {'company':'Sampo','period':b,'source_url':'https://www.sampo.com/'+b.replace(' ','')+'.pdf','status':'verified_quarterly_feed'}]}
        def run(comparison,previous,ready):
            result={'status':{},'insights':[]}
            with patch('market_commentary_documents.collect') as collect,patch('market_commentary_documents.commentary_signature',side_effect=lambda c,y,q,*args:f'{c}-{y}-{q}'):
                def collect_one(c,y,q,feed,extended,candidates,anchor,existing):
                    period=f'Q{q} {y}';verified=c=='Tryg' or ready
                    return dict(period=period,anchor=anchor,report_verified=True,presentation_status='verified' if verified else 'not_verified',documents=[],errors=[],insights=[{'company':c,'period':period,'marker':'deck' if verified else 'report'}])
                collect.side_effect=collect_one
                enrich(result,{},comparison,{}, {},previous)
                return result,[c.args[0] for c in collect.call_args_list]
        first,calls=run(compare('Q4 2026','Q3 2026'),{},False)
        self.assertEqual(set(calls),{'Tryg','Sampo'})
        self.assertEqual(first['commentary_documents']['Tryg']['period'],'Q4 2026')
        second,calls=run(compare('Q4 2026','Q4 2026'),first,False)
        self.assertEqual(calls,['Sampo'])
        self.assertEqual({r['period'] for r in second['insights']},{'Q4 2026'})
        third,calls=run(compare('Q4 2026','Q4 2026'),second,True)
        self.assertEqual(calls,['Sampo'])
        self.assertEqual(third['commentary_documents']['Sampo']['presentation_status'],'verified')
        self.assertTrue(all(r['marker']=='deck' for r in third['insights']))
        fourth,calls=run(compare('Q4 2026','Q4 2026'),third,True)
        self.assertEqual(calls,[])
        self.assertEqual(fourth['insights'],third['insights'])


    def test_causal_explanations_keep_period_scope_and_original_fragments(self):
        from market_commentary_explanations import explain
        doc=dict(document_type='quarterly_report',status='verified_document',issuer_verified=True,period_verified=True,source_sha256=SHA,url='https://issuer.invalid/report.pdf')
        text=('Styrets beretning\nResultatutvikling i kvartalet\nVeksten er hovedsakelig drevet av premiejusteringer.\n'
              'økte premieinntekter og lavere skadefrekvenser på bil og næringsbygg.\n'
              'omklassifisering av rentekostnader lån fra forsikringsrelaterte kostnader til andre kostnader, samt høyere inntekter.\n'
              'Brannen i Testbyen utgjorde 185 millioner kroner av kvartalets netto storskader.')
        rows=explain('Fremtind',2027,2,doc,[text])
        self.assertTrue(any(r['theme']=='cost_explanation' and r['period_type']=='quarter' for r in rows))
        self.assertTrue(any(r['theme']=='loss_explanation' and r['topic']=='motor_property_frequency' and r['period_type']=='quarter' for r in rows))
        self.assertTrue(any(r['theme']=='event_explanation' and 'Testbyen' in r['text'] and '185 mill.' in r['text'] for r in rows))
        self.assertTrue(all(r['source_document_period']=='Q2 2027' and r['source_page']==1 and r['evidence'] for r in rows))
        self.assertFalse(any(r['period_type']=='ytd' and r['theme']=='growth_explanation' for r in rows))
        self.assertEqual(explain('Fremtind',2027,2,dict(doc,document_type='press_release'),[text]),[])
        self.assertFalse(any(r['theme']=='cost_explanation' for r in explain('Fremtind',2027,2,doc,[text.replace('omklassifisering av rentekostnader lån fra','andre forhold')])))
        tryg=("Commercial\nKey figures - Commercial\nResults Q3 2026 Claims\n"
              "Figures for Q1-Q3 2026 are impacted by the Supreme Court ruling on Danish workers' compensation insurance. "
              "The impact is a one-off provision of DKK 1.2bn pre-tax.")
        events=explain('Tryg',2026,3,doc,[tryg])
        self.assertEqual([(r['topic'],r['period_type'],r['views']) for r in events],[('workers_comp_provision','ytd',['group/bm','group/all'])])
        self.assertIn('1,2 mrd. DKK',events[0]['text'])
        self.assertEqual(explain('Tryg',2026,3,doc,[tryg.replace("workers' compensation","workers’ compensation")])[0]['text'],events[0]['text'])
        self.assertEqual(explain('Tryg',2026,3,doc,[tryg.replace('Results Q3 2026','Results Q2 2026')]),[])

    def test_company_report_explanations_require_current_source_and_period(self):
        from market_commentary_explanations import explain
        doc=dict(document_type='results_presentation',status='verified_document',issuer_verified=True,period_verified=True,source_sha256=SHA,url='https://issuer.invalid/sampo.pdf')
        page='Q4/2027: continued growth\nTop-line growth supported by broad-based and improved momentum across the private and SME lines.\nConsistently strong UW margins across all segments, supported by favourable claims development and disciplined underwriting.'
        rows=explain('Sampo',2027,4,doc,[page])
        self.assertEqual({r['topic'] for r in rows},{'sampo_private_sme','sampo_claims_discipline'})
        self.assertTrue(all(r['period']=='Q4 2027' and r['period_type']=='quarter' and r['source_page']==1 for r in rows))
        self.assertEqual(explain('Sampo',2027,3,doc,[page]),[])
        self.assertEqual(explain('Sampo',2027,4,dict(doc,issuer_verified=False),[page]),[])
        klp='KLP Skadeforsikring AS\nForsikringsresultatet er godt, men tidligere års reserver utvikler seg fortsatt negativt. I dette kvartalet har dette vært knyttet til yrkesskaderelaterte kontrakter.\nBestandsøkningen skyldes i første rekke overtakelsen av de kollektive forsikringene knyttet til Norsk Sykepleierforbund.'
        k=explain('KLP Skadeforsikring',2027,3,dict(doc,document_type='quarterly_report'),[klp])
        self.assertTrue(any(r['topic']=='klp_reserve_pressure' and r['period_type']=='quarter' for r in k))
        self.assertTrue(any(r['topic']=='klp_portfolio_transfer_ytd' and r['period_type']=='ytd' for r in k))
        self.assertFalse(any(r['topic']=='klp_portfolio_transfer_ytd' and r['period_type']=='quarter' for r in k))

    def test_alm_history_accepts_explicit_half_year_header_only(self):
        from market_profitability_history import alm_isolated_layout
        text='Q2 Q2 H1 H1 FY\nDKKm 2026 2025 2026 2025 2025\nINCOME Insurance revenue 3000 2900 5900 5700 11700'
        self.assertEqual(alm_isolated_layout(text,text,2026,2),(5,2,3))
        inline='DKKm Q2 2026 Q2 2025 Half year 2026 Half year 2025\nINCOME Insurance revenue 3000 2900 5900 5700'
        self.assertEqual(alm_isolated_layout(inline,inline,2026,2),(4,2,3))
        with self.assertRaises(ValueError):
            alm_isolated_layout(text.replace('Q2 Q2','Q1 Q1'),text.replace('Q2 Q2','Q1 Q1'),2026,2)

    def test_alm_2025_nine_month_header(self):
        from market_profitability_history import alm_isolated_layout
        text='Q3 Q3 9M 9M FY\nDKKm 2025 2024 2025 2024 2024\nINCOME Insurance revenue 3006 2796 8814 8238 11083'
        self.assertEqual(alm_isolated_layout(text,text,2025,3),(5,2,3))
        with self.assertRaises(ValueError):
            alm_isolated_layout(text.replace('Q3 Q3','Q2 Q2'),text.replace('Q3 Q3','Q2 Q2'),2025,3)

    def test_independent_original_historical_revenue(self):
        from market_profitability_history import historical_revenue,apply_historical_growth
        klp='KLP Skadeforsikring AS\nResultatregnskap\nKLP Skadeforsikring AS\n3. kvartal 3. kvartal 01.01.2025 01.01.2024 01.01.2024\nNOTE MILLIONER KRONER 2025 2024 -30.09.2025 -30.09.2024 -31.12.2024\n3 Forsikringsinntekter 783,7 687,9 2316,1 2052,8 2758,4'
        alm='Financial highlights and key ratios\nAlm. Brand Group\nQ3 Q3 9M 9M FY\nDKKm 2025 2024 2025 2024 2024\nINCOME Insurance revenue 3,006 2,796 8,814 8,238 11,083'
        a=historical_revenue('Alm. Brand',2025,3,'https://attachment.news.eu.nasdaq.com/a952a2752b5b371fe77e815f5af75ada6',SHA,[(3,[alm])])
        k=historical_revenue('KLP Skadeforsikring',2025,3,'https://www.klp.no/report.pdf',SHA,[(6,[klp])])
        self.assertAlmostEqual(a['quarter']['growth'],(3006/2796-1)*100)
        self.assertAlmostEqual(k['ytd']['growth'],(2316.1/2052.8-1)*100)
        with self.assertRaises(ValueError):
            historical_revenue('KLP Skadeforsikring',2025,3,'https://www.klp.no/report.pdf',SHA,[(6,[klp.replace('01.01.2024','01.01.2023')])])
        point=dict(company='Alm. Brand',period='Q3 2025',metrics={'insurance_revenue':3006},ytd_metrics={'insurance_revenue':8814})
        self.assertTrue(apply_historical_growth(point,a))
        self.assertEqual(point['growth_evidence']['source_page'],3)
        point['metrics']['insurance_revenue']=3200
        self.assertFalse(apply_historical_growth(point,a))

    def test_historical_solvency_uses_exact_period_and_not_comparative(self):
        from market_profitability_history import historical_solvency
        k='KLP Skadeforsikring AS\nNote 11 Nøkkeltall - akkumulert\n3. kvartal 2. kvartal 1. kvartal 4. kvartal 3. kvartal\nMILLIONER KRONER 2025 2025 2025 2024 2024\nSolvenskapitaldekning 261 % 242 % 246 % 256 % 238 %'
        a='At 30 September 2025, Alm. Brand Group thus had an SCR ratio of 254%.'
        self.assertEqual(historical_solvency('KLP Skadeforsikring',2025,3,[(18,[k])]),(18,261))
        self.assertEqual(historical_solvency('Alm. Brand',2025,3,[(5,[a])]),(5,254))
        for c,t in [('KLP Skadeforsikring',k),('Alm. Brand',a)]:
            with self.assertRaises(ValueError):historical_solvency(c,2025,2,[(1,[t])])

    def test_explicit_hiå_return_comparatives(self):
        from company_comparison_history import return_comparatives
        anchor=dict(company='Fremtind',year=2026,quarter=3,source_url='https://cdn.sanity.io/report.pdf',source_sha256=SHA,unit='NOKm')
        t='Resultatutvikling og nøkkeltall\nMNOK Q3 2026 Q3 2025 30.09.2026 30.09.2025 31.12.2025\nAnnualisert egenkapitalavkastning justert for\ntransaksjonen med Eika Forsikring AS 40,2 % 41,4 % 41,7 % 34,5 % 40,5 %'
        rows=return_comparatives([(3,t)],anchor,{'return_on_equity':40.2})
        self.assertEqual([(r['year'],r['period_type'],r['value']) for r in rows],[(2026,'ytd',41.7),(2025,'ytd',34.5)])
        g='Other alternative performance measures and key figures\nNOK millions Q3 2025 Q3 2024 YTD 2025 YTD 2024 FY 2024\nGjensidige Forsikring Group\nReturn on equity, annualised ¹ % 29.6 23.5 22.7\nGjensidige Forsikring ASA'
        rows=return_comparatives([(56,g)],dict(anchor,company='Gjensidige',year=2025),{})
        self.assertEqual([(r['year'],r['period_type'],r['value']) for r in rows],[(2025,'ytd',29.6),(2024,'ytd',23.5)])
        with self.assertRaises(ValueError):return_comparatives([(56,g.replace('YTD 2025','Q2 2025'))],dict(anchor,company='Gjensidige',year=2025),{})

if __name__=='__main__':unittest.main()
