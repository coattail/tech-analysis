const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const context = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(root, 'data.js'), 'utf8'), context);
const c = context.window.FINANCIAL_SOURCE_DATA.companies.micron;
const p = '2026Q3';

test('Micron FY2026 Q4 uses GAAP quarterly amounts and September period end', () => {
  assert.equal(c.revenue[p], 54_229_000_000);
  assert.equal(c.earnings[p], 37_701_000_000);
  assert.equal(c.operatingIncome[p], 43_751_000_000);
  assert.equal(c.netAssets[p], 138_378_000_000);
  assert.equal(c.periodEndDates[p], '2026-09-03');
  assert.equal(c.reportDates[p], '2026-09-30');
  assert.ok(Math.abs(c.grossMargin[p] - 47_047 / 54_229 * 100) < 1e-12);
  assert.ok(Math.abs(c.revenueGrowth[p] - (54_229 / 11_315 - 1) * 100) < 1e-12);
  assert.ok(Math.abs(c.roe[p] - 37_701 / 138_378 * 100) < 1e-12);
  for (const key of ['revenue', 'netIncome', 'operatingIncome', 'grossMargin']) {
    assert.ok(!c.forecastFlags[key].includes(p));
  }
});

test('Micron FY2027 Q1 uses GAAP results and gross capital spending in calendar Q4', () => {
  const q = '2026Q4';
  assert.equal(c.periodEndDates[q], '2026-12-03');
  assert.equal(c.reportDates[q], '2026-12-17');
  assert.equal(c.revenue[q], 63_613_000_000);
  assert.equal(c.earnings[q], 47_211_000_000);
  assert.equal(c.operatingIncome[q], 52_763_000_000);
  assert.equal(c.netAssets[q], 184_197_000_000);
  assert.ok(Math.abs(c.grossMargin[q] - 55_165 / 63_613 * 100) < 1e-12);
  assert.ok(Math.abs(c.revenueGrowth[q] - (63_613 / 13_643 - 1) * 100) < 1e-12);
  assert.ok(Math.abs(c.roe[q] - 47_211 / 184_197 * 100) < 1e-12);
  assert.equal(c.operatingCashFlow[q], 48_248_000_000);
  assert.equal(c.capex[q], 13_210_000_000);
  assert.equal(c.freeCashFlow[q], 35_038_000_000);
  for (const key of ['revenue', 'netIncome', 'operatingIncome', 'grossMargin', 'roe', 'operatingCashFlow', 'capex', 'freeCashFlow']) {
    assert.ok(!c.forecastFlags[key].includes(q), key);
  }
});

test('Micron FY2026 totals reconcile and both recent releases persist on refresh', () => {
  const periods = ['2025Q4', '2026Q1', '2026Q2', p];
  for (const [metric, total] of Object.entries({ revenue: 133_188_000_000, earnings: 84_969_000_000, operatingIncome: 99_340_000_000 })) {
    assert.equal(periods.reduce((sum, period) => sum + c[metric][period], 0), total, metric);
  }
  const updater = fs.readFileSync(path.join(root, 'scripts/auto-refresh-data.mjs'), 'utf8');
  const start = updater.indexOf('const COMPANY_OFFICIAL_QUARTERLY_OVERRIDES =');
  const end = updater.indexOf('\nconst ', start + 1);
  const official = vm.runInNewContext(updater.slice(start, end) + '\nCOMPANY_OFFICIAL_QUARTERLY_OVERRIDES;');
  const audit = JSON.parse(fs.readFileSync(path.join(root, 'data/operating-income-history.json'))).companies.micron;
  for (const quarter of [p, '2026Q4']) {
    for (const metric of ['revenue', 'earnings', 'operatingIncome', 'grossMargin', 'netAssets']) {
      assert.equal(official.micron[quarter][metric], c[metric][quarter]);
    }
    assert.ok(audit.directPeriods.includes(quarter));
  }
  assert.ok(audit.latestFinancialPeriod >= '2026Q4');
});
