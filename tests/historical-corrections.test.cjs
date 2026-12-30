const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const registry = require("../company-registry.js");
const source = require("../data/historical-corrections.json");
const raw = require("../data/historical-sec-backfill.json");
const cash = require("../data/cash-flow-history.json");
const operating = require("../data/operating-income-history.json");
const text = readFileSync(path.join(__dirname, "../data.js"), "utf8");
const data = JSON.parse(text.replace(/^window\.FINANCIAL_SOURCE_DATA\s*=\s*/, "").replace(/;\s*$/, ""));
const companies = data.companies;
const year = (id, field, y) => [1, 2, 3, 4].map(q => companies[id][field][y + "Q" + q]);
const sum = values => values.reduce((a, b) => a + b, 0);

test("annual dollar net income and year-end P/E reconcile to primary statements", () => {
  for (const [id, y, last, total, marketCap] of [
    ["chevron", 2007, 4875e6, 18688e6, 195100.2e6],
    ["lilly", 2005, 700.6e6, 1979.6e6, 63954.5e6],
    ["lilly", 2006, 132.3e6, 2662.7e6, 58959.9e6],
  ]) {
    const earnings = year(id, "earnings", y);
    assert.equal(earnings[3], last);
    assert.equal(sum(earnings), total);
    assert.equal(companies[id].pe[y + "Q4"], marketCap / total);
    assert.equal(raw.companies[id].rows.find(r => r.period === y + "Q4").netIncome, last);
  }
});

test("issuer quarters replace flat annual averages and segment-only amounts", () => {
  assert.deepEqual(year("apple", "revenue", 2005), [3243e6, 3520e6, 3678e6, 5749e6]);
  assert.deepEqual(year("apple", "earnings", 2005), [290e6, 320e6, 430e6, 565e6]);
  assert.equal(sum(year("amazon", "revenue", 2007)), 14836e6);
  assert.equal(sum(year("meta", "revenue", 2010)), 1974e6);
  assert.equal(companies.microsoft.earnings["2005Q1"], 2563e6);
  assert.equal(sum(year("berkshire", "revenue", 2006)), 98539e6);
  assert.equal(sum(year("berkshire", "earnings", 2006)), 11015e6);
  assert.equal(companies.berkshire.grossMargin["2006Q1"], null);
  assert.equal(companies.amd.operatingIncome["2009Q4"], 1288e6); // includes Intel settlement
});

test("reported EUR values use one rate for all income statement amounts", () => {
  for (const [id, period, revenue, op, gross] of [
    ["asml", "2007Q2", 930222e3, 206560e3, 383266e3],
    ["asml", "2007Q3", 934374e3, 208841e3, 384963e3],
    ["asml", "2007Q4", 954920e3, 203404e3, 389614e3],
    ["sap", "2009Q2", 2576e6, 647e6, 1706e6],
    ["sap", "2011Q3", 3409e6, 1759e6, 2359e6],
    ["sap", "2012Q4", 5022e6, 1591e6, 3655e6],
  ]) {
    const c = companies[id], row = source.companies[id][period];
    assert.ok(row.fxDays > 55 && row.usdPerUnit > 1);
    assert.equal(c.revenue[period], Math.round(row.usdPerUnit * revenue));
    assert.equal(c.operatingIncome[period], Math.round(row.usdPerUnit * op));
    assert.equal(c.grossMargin[period], gross / revenue * 100);
    assert.ok(!c.operatingIncomeReconstructed.includes(period));
  }
});

test("calendar labels, reconstructed quarters, cash dates and derived flags agree", async () => {
  const { derivedIssues } = await import("../scripts/refresh-validation.mjs");
  for (const [id, c] of Object.entries(companies)) {
    assert.deepEqual(c.operatingIncomeReconstructed, operating.companies[id]?.reconstructedPeriods ?? [], id);
    for (const p of data.periods) {
      assert.deepEqual(derivedIssues(c, p), [], id + " " + p);
      const end = c.periodEndDates?.[p];
      if (end) assert.equal(registry.toQuarterLabel(end), p, id + " " + end);
      for (const key of ["operatingCashFlow", "capex"]) {
        const date = cash.companies[id].points[p]?.[key]?.periodEnd;
        if (!date || !end || !Number.isFinite(c[key][p])) continue;
        assert.ok(Math.abs(Date.parse(date) - Date.parse(end)) <= 45 * 86400000, id + " " + p);
      }
      if (c.operatingIncomeReconstructed.includes(p) && c.revenue[p] > 0) {
        assert.ok(c.operatingIncome[p] <= c.revenue[p], id + " " + p);
      }
    }
  }
  assert.ok(!companies.nvidia.forecastFlags.roe.includes("2025Q4"));
});

test("cash outflow signs are normalized before YTD differences; net disposals stay signed", async () => {
  const { buildCashFlowFacts } = await import("../scripts/cash-flow-history.mjs");
  const USD = [["2008-03-31", -4452e6], ["2008-06-30", 8971e6]].map(([end, val]) =>
    ({ start: "2008-01-01", end, val, form: "10-Q" }));
  const payload = { cik: 93410, facts: { "us-gaap": { PaymentsToAcquireProductiveAssets: { units: { USD } } } } };
  const { capex } = buildCashFlowFacts(payload, "USD");
  for (const [period, amount, fcf] of [["2008Q1", 4452e6, 3655e6], ["2008Q2", 4519e6, 2685e6]]) {
    assert.equal(capex.get(period).value, amount);
    assert.equal(companies.chevron.capex[period], amount);
    assert.equal(companies.chevron.freeCashFlow[period], fcf);
  }
  assert.equal(companies.bankofamerica.capex["2006Q1"], -140e6);
  assert.equal(companies.abbvie.capex["2012Q3"], null);
  assert.equal(companies.abbvie.freeCashFlow["2012Q3"], null);
  assert.equal(companies.abbvie.operatingCashFlow["2012Q3"], 2249e6);
});

test("corrections are scoped, idempotent and restore native data after provider refresh", async () => {
  const { applyHistoricalCorrections, correctNativeBackfill } = await import("../scripts/historical-corrections.mjs");
  const d = structuredClone(data);
  assert.equal(applyHistoricalCorrections(d), false);
  d.companies.nvidia.periodEndDates["2008Q2"] = "2008-07-27";
  d.companies.apple.revenue["2005Q1"] = 4047.5e6;
  assert.equal(applyHistoricalCorrections(d, ["nvidia"]), true);
  assert.equal(d.companies.apple.revenue["2005Q1"], 4047.5e6);
  assert.equal(applyHistoricalCorrections(d), true);
  assert.equal(applyHistoricalCorrections(d), false);
  assert.deepEqual(d, data);
  const before = structuredClone(raw);
  before.companies.lilly.rows.find(r => r.period === "2005Q4").netIncome = -1;
  for (const [id, rows] of Object.entries(before.companies)) correctNativeBackfill(id, rows);
  assert.deepEqual(before, raw);
});

test("new annual averages in refresh results trigger a review", async () => {
  const { validateCompanyUpdates } = await import("../scripts/auto-refresh-data.mjs");
  const c = structuredClone(companies.apple);
  for (const field of ["revenue", "earnings"]) {
    for (const q of [1, 2, 3, 4]) c[field]["2005Q" + q] = 1000e6;
    assert.ok(validateCompanyUpdates(c, companies.apple).includes("2005 " + field + " repeats across four quarters"));
  }
});

test("SAP group gross profit survives provider and native backfill refreshes", async () => {
  const { applyHistoricalCorrections, correctNativeBackfill } = await import("../scripts/historical-corrections.mjs");
  const copy = structuredClone(companies.sap);
  const native = structuredClone(raw.companies.sap);
  for (const [period, revenue, gross] of [
    ["2013Q2", 4062, 2822], ["2013Q4", 5106, 3765], ["2014Q2", 4151, 2862],
    ["2014Q3", 4254, 2970], ["2015Q1", 4497, 2908], ["2018Q2", 5999, 4114],
    ["2018Q3", 6020, 4112],
  ]) {
    assert.equal(copy.grossMargin[period], gross / revenue * 100);
    copy.grossMargin[period] = 3;
    native.rows.find(r => r.period === period).grossProfit = 0;
  }
  correctNativeBackfill("sap", native);
  applyHistoricalCorrections({ companies: { sap: copy } });
  assert.deepEqual(native, raw.companies.sap);
  assert.deepEqual(copy, companies.sap);
  for (const [period, row] of Object.entries(source.companies.sap)) {
    if (row.costOfRevenueMillions) assert.equal(row.revenue - sum(row.costOfRevenueMillions) * 1e6, row.grossProfit);
    assert.ok(copy.grossMargin[period] > copy.operatingIncome[period] / copy.revenue[period] * 100, period);
  }
});
