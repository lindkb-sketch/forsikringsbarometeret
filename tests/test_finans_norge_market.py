import sys
import unittest
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import fetch_finans_norge_market as f


def link(q, year, label=None, host="www.finansnorge.no"):
    url = f"https://{host}/siteassets/statistikk-og-analyse/skadeforsikring---statistikk/premiestatistikk/{q}.-kvartal/premiestatistikken_{year}q{q}.xlsx"
    return f'<a href="{url}">{label or f"premiestatistikken_{year}q{q}"}</a>'


class DiscoveryTests(unittest.TestCase):
    def test_official_catalog_and_future_quarter(self):
        html = "".join(link(k % 4 + 1, k // 4) for k in range(f.MIN_PERIOD, 2026 * 4 + 4))
        html += '<a href="/skadestatistikken_2026q4.xlsx">skadestatistikken_2026q4</a>'
        html += '<a href="/siteassets/statistikk-og-analyse/skadeforsikring---statistikk/premiestatistikk/3.-kvartal/premiestatistikken_2016q32.xlsx">premiestatistikken_2016q3</a>'
        html += '<a href="/old/premiestatistikken_2013q1.xls">premiestatistikken_2013q1</a>'
        result = f.discover(html)
        self.assertEqual(len(result), 13)
        self.assertIn("Q4 2026", result)
        f.check_coverage(result, "Q3 2026", date(2027, 1, 20))

    def test_stale_and_missing(self):
        result = f.discover("".join(link(k % 4 + 1, k // 4) for k in range(f.MIN_PERIOD, f.BASELINE + 1)))
        f.check_coverage(result, "Q3 2026", date(2026, 12, 7))
        del result["Q2 2025"]
        with self.assertRaisesRegex(ValueError, "Missing source quarters"):
            f.check_coverage(result, "Q3 2026", date(2026, 12, 7))
        del result["Q3 2026"]
        with self.assertRaisesRegex(ValueError, "stale"):
            f.check_coverage(result, "Q3 2026", date(2026, 12, 7))

    def test_reject_wrong_domain_or_label(self):
        with self.assertRaisesRegex(ValueError, "Non-official"):
            f.discover(link(3, 2026, host="example.com"))
        with self.assertRaisesRegex(ValueError, "disagree"):
            f.discover(link(3, 2026, "premiestatistikken_2026q2"))

    def test_duplicate_revision_is_not_guessed(self):
        a = link(2, 2026)
        b = a.replace(".xlsx", "_revised.xlsx")
        with self.assertRaisesRegex(ValueError, "Multiple official links"):
            f.discover(a + b)


if __name__ == "__main__":
    unittest.main()
