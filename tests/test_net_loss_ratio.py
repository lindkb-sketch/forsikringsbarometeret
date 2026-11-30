"""Reject gross or adjusted KPIs from the ordinary net loss field."""
import sys
import unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
from audit_financials import audit,non_net_loss_label
from reconcile_nine_pdf_metrics import extract_unambiguous,extract_explicit_quarter_column
from import_storebrand_reports import validate_net_claims_ratio

class NetLossRatioTests(unittest.TestCase):
    def test_explicit_wrong_basis_is_rejected(self):
        row=dict(company='Tryg',year=2026,quarter=3,scope='group',period_type='quarter',
                 metric='loss_ratio',value=63.6,unit='percent',status='reported',
                 source_url='https://issuer.invalid/report.pdf',source_type='official_quarterly_report',source_page=4)
        for label in ('Gross claims ratio','Loss ratio, gross','Underlying frequency loss ratio, net of reinsurance',
                      'Adjusted risk ratio','Skadeprosent brutto','Brutto skadeprosent','Underliggende skadeprosent'):
            with self.subTest(label=label):
                self.assertTrue(non_net_loss_label(label))
                for key in ('source_label','source_definition'):
                    self.assertFalse(audit({'observations':[dict(row,**{key:label})]})['ok'])
        for label in ('Claims ratio, net of reinsurance','Loss ratio, net of reinsurance',
                      'Risk ratio','Skadeprosent f.e.r.','Netto skadeprosent inkludert reassuranse'):
            self.assertTrue(audit({'observations':[dict(row,source_definition=label)]})['ok'],label)

    def test_diagnostic_extraction_never_uses_gross_or_underlying(self):
        lines=['Loss ratio, gross 59.1%','Underlying loss ratio, net of reinsurance 57.2%',
               'Loss ratio, net of reinsurance 62.3%']
        self.assertEqual(extract_unambiguous(lines,'loss_ratio'),62.3)
        self.assertIsNone(extract_unambiguous(lines[:2],'loss_ratio'))
        rows=['Metric   Q3 2026   Q3 2025','Loss ratio, gross   59.1%   60.2%',
              'Loss ratio, net of reinsurance   62.3%   64.0%']
        self.assertEqual(extract_explicit_quarter_column(rows,'loss_ratio',2026,3),62.3)

    def test_storebrand_for_own_account_reconciliation(self):
        validate_net_claims_ratio([2896,2799,2684],[-2001,-1910,-2019],[69,68,75])
        with self.assertRaisesRegex(ValueError,'f.o.a.'):
            validate_net_claims_ratio([2896],[-2001],[64])
        with self.assertRaises(ValueError):
            validate_net_claims_ratio([2896],[2001],[69])

if __name__=='__main__':unittest.main()
