"""Check deployed portfolio dependencies and the quarter-aware rendering contract."""
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class InvestmentPortfolioTest(unittest.TestCase):
    def test_node_renderer_and_data(self):
        subprocess.run(
            ['node', '--test', 'tests/test_investment_portfolios.cjs'],
            cwd=ROOT, check=True,
        )

    def test_website_wiring(self):
        index = (ROOT / 'index.html').read_text()
        runtime = (ROOT / 'scripts/quarterly_runtime.js').read_text()
        self.assertIn('href="scripts/investment_portfolios.css"', index)
        self.assertLess(index.index('src="scripts/investment_portfolios.js"'),
                        index.index('src="scripts/quarterly_runtime.js"'))
        self.assertIn("FBInvestmentPortfolios?.html(c,p)||'')+stockMarketSection(c)", runtime)
        self.assertIn("FBInvestmentPortfolios?.html(c,selection)", runtime)
        self.assertIn("investmentAnchor.insertAdjacentHTML('beforebegin',investment)", runtime)


if __name__ == '__main__':
    unittest.main()
