"""Regression and rollover tests for explicit portfolio source layouts.
Fixtures transcribe relevant table rows from issuer disclosures, not new
live observations. Storebrand additionally uses original committed PDF bytes.
"""
import hashlib,json,sys,tempfile,unittest
from datetime import date
from pathlib import Path
from unittest.mock import patch
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
from import_investment_portfolios import extract_pages, extract, run, Unverified, SCOPE
SHA='a'*64
URLS={'Gjensidige':'https://www.gjensidige.com/report.pdf','Tryg':'https://tryg.com/report.pdf','Alm. Brand':'https://s29.q4cdn.com/report.pdf','Protector':'https://storage.mfn.se/report.pdf','Fremtind':'https://cdn.sanity.io/report.pdf','Frende':'https://www.frende.no/report.pdf','KLP Skadeforsikring':'https://www.klp.no/report.pdf','Sampo':'https://www.sampo.com/report.pdf','Storebrand':'https://www.storebrand.com/report.pdf'}
GJ="""Gjensidige Forsikring Group Q3 2026
Closing balance
NOK millions Q3 2026 Q3 2025 YTD 2026 YTD 2025 30.9.2026 30.9.2025
Fixed-income NOK 82.8 163.7 485.4 935.4 24,233.2 22,336.9
Fixed-income DKK -228.0 98.0 -20.6 141.1 13,788.6 14,111.3
Fixed-income SEK -37.8 -5.8 19.4 67.4 2,673.5 2,697.6
Match portfolio -183.0 255.9 484.1 1,143.9 40,695.3 39,145.8
Fixed income - short duration 104.6 105.1 321.9 337.1 13,508.2 12,665.1
Global investment grade bonds -38.9 92.3 84.5 366.5 8,710.2 8,540.6
Global high yield bonds -8.8 21.0 36.5 46.9 343.0 319.0
Other bonds -5.4 5.3 17.5 40.0 731.0 778.6
Listed equities¹ -9.8 9.7 -10.1 60.6 645.5 678.1
PE funds -29.0 9.6 -35.5 24.3 690.7 879.5
Property 3.2 44.8 -26.4 226.3 2,693.2 2,495.6
Other² -25.9 -9.8 -53.2 -97.0 321.2 401.4
Free portfolio -9.9 278.1 335.2 1,004.6 27,643.0 26,758.0
Investment portfolio³ -192.9 534.0 819.3 2,148.6 68,338.4 65,903.8
Net financial result investment portfolio -24.6 440.8 547.3 1,581.5"""
GJ_RET="""Return per asset class
Per cent Q3 2026 Q3 2025 YTD 2026 YTD 2025 FY 2025
Match portfolio -0.4 0.6 1.2 2.9 3.6
Free portfolio 0.0 1.1 1.2 4.1 4.8
Investment portfolio³ -0.3 0.8 1.2 3.4 4.1
Investment portfolio net of insurance finance 0.0 0.7 0.8 2.5 3.0"""
TRYG="""Tryg Q3 2026
The match portfolio of DKK 45bn is made up of low-risk fixed income securities.
Return - Investments
DKKm Q3 2026 Q3 2025 Q1-Q3 2026 Q1-Q3 2025 Full Year 2025 Market value
30.09.2026 31.12.2025
Free portfolio, gross return -59 87 94 289 320 13,690 14,714
Match portfolio 124 177 362 537 724 44,802 44,550
Net investment result 42 177 306 607 778 58,492 59,264
Return - free portfolio
DKKm Q3 2026 Q3 2026 (%) Q3 2025 Q3 2025 (%) Q1-Q3 2026 Q1-Q3 2026 (%) Q1-Q3 2025 Q1-Q3 2025 (%) Market value
30.09.2026 31.12.2025
Covered Bonds -74 -0.7 62 0.6 40 0.4 246 2.5 11,054 11,519
Government Bonds 2 0.3 6 0.7 9 1.2 22 2.6 749 854
Real Estate 12 0.7 19 0.7 45 2.5 22 0.8 1,887 2,342
Total -59 -0.4 87 0.6 94 0.7 289 2.1 13,690 14,714"""
ALM="""Alm. Brand Group Q3 2026
Total investment assets were DKK 20.4 billion as of 30 September 2026.
Investment return
DKKm Q3 2026 Q3 2025
Market value Return Market value Return
Bonds etc. 4,809 -54 -1.1% 4,925 50 1.0%
Other fixed income 950 18 1.9% 745 -11 -1.5%
Equity investments 793 1 0.1% 601 36 5.9%
Real estate 365 1 0.4% 360 3 1.0%
Total (free portfolio) 6,917 -34 -0.5% 6,631 78 1.2%
Hedge portfolio 13,509 -20 13,366 13
Total 20,426 -76 19,997 66"""
PROT="""Protector Q3 2026
Statement of financial position
NOKm 30.09.2026 30.09.2025 31.12.2025
Loans at amortized cost 896 745 364
Shares 4,100 3,904 4,370
Securities, bonds etc 21,593 21,441 20,594
Financial derivatives 312 183 269
Bank deposits 611 520 563
Total financial assets in investment portfolio 27,512 26,794 26,160
Cash and bank deposits 250 61 360
Financial derivatives 359 173 53"""
PROT_RET="""Protector Q3 2026
NOKm Q3 2026 Q3 2025 Q1-Q3 2026 Q1-Q3 2025 FY 2025
Net income from investments 378 117 593 1,336 1,890
In Q3, the investment activities yielded a positive return of NOK 378 m (117 ), or 1.4 % (0.4 %).
In Q1-Q3 2026, the investment activities yielded a positive return of NOK 593 m (1,336), or 2.3 % (5.2 %)."""
SAMPO="""Sampo Group Interim Statement January-September 2026
Key figures 7-9/2026 7-9/2025 Change 1-9/2026 1-9/2025 Change
Investment return, % -0.4 3.5 -3.9 0.1 5.9 -5.8
The Group’s investment portfolio amounted to EUR 18.4 billion at the end of September 2026. Of this, 89 per cent was allocated to fixed income, 10 per cent to equities, and 1 per cent to alternative investments."""
KLP="""KLP Skadeforsikring AS 3. kvartal 2026
Note 6 Virkelig verdi hierarki
MILLIONER KRONER 30.09.2026 30.09.2025 31.12.2025
Nivå 1 Nivå 2 Nivå 3 Virkelig verdi Bokført verdi Virkelig verdi Bokført verdi Virkelig verdi Bokført verdi
Obligasjoner 0,0  2 719,8  0,0  2 719,8  2 852,6  2 306,3  2 391,2  2 306,1  2 379,2
Sum finansielle eiendeler som måles til amortisert kost 0,0  2 719,8  0,0  2 719,8  2 852,6  2 306,3  2 391,2  2 306,1  2 379,2
MILLIONER KRONER 30.09.2026 30.09.2025 31.12.2025
ANS andeler investeringseiendom 0,0  0,0  798,0  798,0  739,8  757,5
Andeler i aksjefond 875,2  0,0  0,0  875,2  795,4  788,1
Andeler i rentefond 3 918,2  0,0  0,0  3 918,2  3 235,6  3 182,5
Andre finansielle eiendeler 8,7  19,9  0,0  28,7  7,1  41,1
Sum finansielle eiendeler som måles til virkelig verdi 4 802,1  19,9  798,0  5 620,1  4 777,9  4 769,2
Finansavkastningen for tredje kvartal isolert var 0,6 prosent."""
FREM_BAL="""Fremtind Holding AS       Fremtind Holding konsern Q3 2026
Balanse
30.09.2026 30.09.2025 31.12.2025 NOK 1 000 30.09.2026 30.09.2025 31.12.2025
9 817  3 737  3 776 Kasse, bank 725 042  814 031  941 947
30 30 3 756 943 Finansielle eiendeler til virkelig verdi 33 787 828  30 450 435  31 792 752
14 659 266 14 659 266 14 659 266 Investeringer i felleskontrollert virksomhet og tilknyttede foretak 237 185  233 293  257 063
Investeringseiendommer 2 002 893  1 872 340  1 978 356"""
FREM_NOTE="""Note 6 Finansielle eiendeler til virkelig verdi
NOK 1 000 Q3 2026 2025
Sum aksjer og andeler til virkelig verdi 3 095 336  3 037 425
Sum obligasjoner og sertifikater til virkelig verdi 30 003 979  28 054 435
Eiendomsfond 204 230  199 257
Private Equity fond 319 959  274 069
Infrastruktur 27 829  0
Andre finansielle eiendeler 114 284  209 239
Sum andre finansielle verdipapirer til virkelig verdi 666 302  682 565
Sum finansielle eiendeler til virkelig verdi 33 765 616  31 774 425"""
FREM_DER="""Note 7 Derivater
NOK 1 000 Q3 2026 Q3 2026 2025
Sum finansielle derivater 22 211  39 395  18 327
Netto inntekt fra investeringer i tredje kvartal ble 113 millioner kroner (341).
Samlet resulterte dette i en avkastning på 0,3 prosent for investeringsporteføljen i tredje kvartal isolert sett."""
FRENDE="""Frende Skadeforsikring AS 3. kvartal 2026
Balanse 30.09.2026 30.09.2025 31.12.2025
I tusen kroner
Finansielle eiendeler 4 721 329  4 196 954  4 493 386"""
FRENDE_RET="""Resultatregnskap 3.kv.2026 3.kv.2025 01.01-30.09.26 01-01-30.09.25 31.12.2025
I tusen kroner
Netto inntekter fra investeringer 26 701  45 333  119 847  174 931  237 232"""
STORE="""Storebrand Forsikring AS 3. kvartal 2026
Balanse
NOK mill. 30.09.26 31.12.25
Investering i tilknyttet selskap 18,3 18,3
Finansielle eiendeler til virkelig verdi 4 847,4 3 906,2
Bankinnskudd 177,9 195,4
Netto inntekter fra investeringer ble 48,8 millioner kroner (37,8 millioner) i 3. kvartal."""
CASES={'Gjensidige':([GJ,GJ_RET],68338.4,-.3,.8),'Tryg':([TRYG],58492,-.4,.6),'Alm. Brand':([ALM],20426,-.5,1.2),'Protector':([PROT,PROT_RET],27512,1.4,.4),'Sampo':([SAMPO],18400,-.4,3.5),'KLP Skadeforsikring':([KLP],8472.7,.6,None),'Fremtind':([FREM_BAL,FREM_NOTE,FREM_DER],36752.948,.3,None),'Frende':([FRENDE,FRENDE_RET],4721.329,26.701,45.333),'Storebrand':([STORE],5043.6,48.8,37.8)}
class InvestmentImportTest(unittest.TestCase):
 def test_all_nine_known_layouts(self):
  for c,(pages,total,ret,prior) in CASES.items():
   with self.subTest(company=c):
    d=extract_pages(c,2026,3,URLS[c],SHA,pages)
    self.assertAlmostEqual(d.get('allocation',{}).get('total',d.get('reported_total',{}).get('value')),total)
    self.assertAlmostEqual(d['returns'][0]['value'],ret)
    if prior is not None:self.assertAlmostEqual(d['returns'][0]['prior_value'],prior)
    self.assertEqual(d['scope'],SCOPE[c][0])
    self.assertTrue(d.get('allocation',d.get('reported_total'))['source']['sha256']==SHA)
 def test_missing_asset_or_wrong_period_fails_closed(self):
  with self.assertRaises(Unverified):extract_pages('Tryg',2026,3,URLS['Tryg'],SHA,[TRYG.replace('1,887','1,888')])
  with self.assertRaises(Unverified):extract_pages('Tryg',2026,4,URLS['Tryg'],SHA,[TRYG])
  with self.assertRaises(Unverified):extract_pages('Tryg',2026,3,'https://example.com/report.pdf',SHA,[TRYG])
  with self.assertRaises(Unverified):extract_pages('Alm. Brand',2026,3,URLS['Alm. Brand'],SHA,[ALM.replace('6,917','7,000')])
 def test_tryg_two_line_actual_header(self):
  t=TRYG.replace('DKKm Q3 2026 Q3 2025 Q1-Q3 2026 Q1-Q3 2025 Full Year 2025 Market value\n30.09.2026 31.12.2025','Q3 Q3 Q1-Q3 Q1-Q3 Full Year Market value\nDKKm 2026 2025 2026 2025 2025 30.09.2026 31.12.2025')
  t=t.replace('DKKm Q3 2026 Q3 2026 (%) Q3 2025 Q3 2025 (%) Q1-Q3 2026 Q1-Q3 2026 (%) Q1-Q3 2025 Q1-Q3 2025 (%) Market value\n30.09.2026 31.12.2025','Q3 Q3 Q3 Q3 Q1-Q3 Q1-Q3 Q1-Q3 Q1-Q3 Market value\nDKKm 2026 2026 (%) 2025 2025 (%) 2026 2026 (%) 2025 2025 (%) 30.09.2026 31.12.2025')
  d=extract_pages('Tryg',2026,3,URLS['Tryg'],SHA,[t])
  self.assertEqual(d['split']['match'],44802)
  self.assertEqual(d['returns'][0]['prior_value'],.6)
  with self.assertRaises(Unverified):extract_pages('Tryg',2026,3,URLS['Tryg'],SHA,[t.replace('DKKm 2026 2025 2026 2025 2025','DKKm 2025 2026 2026 2025 2025')])
 def test_alm_hedge_not_reclassified(self):
  d=extract_pages('Alm. Brand',2026,3,URLS['Alm. Brand'],SHA,[ALM])
  self.assertEqual(d['allocation']['coverage'],'partial')
  self.assertEqual(next(x['value'] for x in d['allocation']['items'] if x['asset']=='unallocated_hedge'),13509)
 def test_real_storebrand_pdf(self):
  fixture=ROOT/'tests/fixtures/storebrand_forsikring_q3_2026.pdf'
  if not fixture.exists():self.skipTest('original PDF fixture not available in reduced workspace')
  blob=fixture.read_bytes();d=extract('Storebrand',2026,3,URLS['Storebrand'],blob)
  self.assertEqual(d['reported_total']['value'],5043.6)
  self.assertEqual(d['returns'][0]['value'],48.8)
  self.assertEqual(d['returns'][0]['prior_value'],37.8)
  self.assertEqual(d['reported_total']['source']['sha256'],hashlib.sha256(blob).hexdigest())
 def test_rollover_updates_only_verified_period(self):
  class Later(date):
   @classmethod
   def today(cls):return cls(2027,2,1)
  baseline=json.loads((ROOT/'data/investment_portfolios.json').read_text())
  baseline['records']=[r for r in baseline['records'] if r['period']<='2026-Q3']
  with tempfile.TemporaryDirectory() as tmp:
   root=Path(tmp);(root/'data').mkdir()
   path=root/'data/investment_portfolios.json';path.write_text(json.dumps(baseline))
   p=TRYG.replace('Q3','Q4').replace('30.09.2026','31.12.2026').replace('31.12.2025','31.12.2025')
   def fake(c,y,q,u,blob,sha):return extract_pages(c,y,q,u,SHA,[p])
   sources={('Tryg',2026,4):[(URLS['Tryg'],SHA)],('Alm. Brand',2026,4):[(URLS['Alm. Brand'],SHA)],('Tryg',2027,1):[(URLS['Tryg'],SHA)]}
   with patch('import_investment_portfolios.date',Later):
    result=run(root,fetch=lambda c,u:b'pdf',extractor=fake,source_rows=sources)
   now=json.loads(path.read_text())['records']
   self.assertEqual(now[:-1],baseline['records'])
   self.assertEqual(now[-1]['period'],'2026-Q4')
   self.assertEqual(now[-1]['company'],'Tryg')
   self.assertEqual(now[-1]['returns'][0]['prior_period'],'2025-Q4')
   self.assertEqual({r['status'] for r in result},{'verified','unverified'})
 def test_same_finance_publication_wiring(self):
  wf=(ROOT/'.github/workflows/update.yml').read_text()
  self.assertIn('python scripts/import_investment_portfolios.py',wf)
  self.assertIn("'data/investment_portfolios.json'",(ROOT/'scripts/publish_prepared_financial.py').read_text())
  self.assertIn("'investment_portfolios.json'",(ROOT/'scripts/verify_public_pages.py').read_text())
if __name__=='__main__':unittest.main()
