const assert = require("node:assert/strict");
const { test } = require("node:test");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { toQuarterLabel } = require("../company-registry.js");
const { financialPointMetadata, aggregateFlowRollingAnnualEntries } = require("../price-comparison.js");
const history = require("../data/verified-history.json");
const review = require("../data/operating-income-review.json");
const data = JSON.parse(readFileSync(path.join(__dirname, "../data.js"), "utf8")
  .replace(/^window\.FINANCIAL_SOURCE_DATA\s*=\s*/, "").replace(/;\s*$/, ""));
const { companies } = data;

test("the full reviewed set reconciles to source documents and fiscal periods", async () => {
  const { historyIssues } = await import("../scripts/verified-history.mjs");
  const { validDate } = await import("../scripts/refresh-validation.mjs");
  let operating = 0, filings = 0, releases = 0;
  for (const [id, scope] of Object.entries(history.companies)) {
    const c = companies[id];
    assert.deepEqual(historyIssues(id, c), [], id);
    for (const [p, row] of Object.entries(scope.quarters)) {
      const who = id + " " + p;
      assert.ok(validDate(row.end), who);
      assert.equal(toQuarterLabel(row.end), p, who);
      assert.equal(c.periodEndDates[p], row.end, who);
      if (row.filingDate) {
        filings++;
        assert.ok(validDate(row.filingDate) && row.filingDate >= row.end, who);
        assert.equal(c.reportDates[p], row.filingDate, who);
        if (id === "skhynix") {
          assert.equal(new URL(row.dateSource).hostname, "dart.fss.or.kr");
          assert.match(row.dateForm, /^DART /);
          assert.ok(row.releaseDate <= row.filingDate);
          assert.equal(new URL(row.releaseSource).hostname, "news.skhynix.com");
        } else {
          assert.ok(row.dateSource.startsWith("https://www.sec.gov/Archives/edgar/data/"));
          assert.match(row.dateForm, /^(10-Q|10-K|6-K)$/);
        }
        assert.ok(row.dateSource.includes(row.accession.replaceAll("-", "")), who);
      }
      if (row.releaseDate) {
        releases++;
        assert.ok(validDate(row.releaseDate) && row.releaseDate >= row.end, who);
        assert.equal(c.releaseDates[p], row.releaseDate, who);
        assert.ok(row.dateSource.startsWith("https://"), who);
      }
      if (row.operatingIncome != null) {
        if (p >= "2005Q1" && p <= "2012Q1") operating++;
        assert.ok(Number.isSafeInteger(row.operatingIncome), who);
        assert.equal(c.operatingIncome[p], row.operatingIncome, who);
        assert.match(row.opMethod, /^(quarter|annual-minus-ytd|statement-subtotal)$/);
        assert.ok(row.opDetail.length > 20);
        for (const source of [row.opSource, ...(row.opOtherSources ?? [])]) {
          assert.equal(new URL(source).protocol, "https:", who);
        }
      }
      const s = row.statement;
      if (s) {
        assert.equal(c.revenue[p], Math.round(s.revenue * s.usdPerUnit), who);
        assert.equal(c.earnings[p], Math.round(s.earnings * s.usdPerUnit), who);
        assert.equal(c.grossMargin[p], s.grossProfit / s.revenue * 100, who);
        assert.equal(c.operatingIncome[p], Math.round(s.operatingIncome * s.usdPerUnit), who);
        assert.ok(s.fxDays > 40 && s.fxSource.startsWith("https://fred.stlouisfed.org/"), who);
      }
    }
  }
  assert.equal(operating, 657);
  assert.equal(filings, 750);
  assert.equal(releases, 32);
});

test("unsupported consolidated subtotals stay empty even in rolling windows and after a provider refresh", async () => {
  const { applyHistoricalCorrections } = await import("../scripts/historical-corrections.mjs");
  const { historyIssues } = await import("../scripts/verified-history.mjs");
  let count = 0;
  for (const [id, company] of Object.entries(review)) {
    const c = companies[id];
    assert.equal(new Set(company.filings.map(r => r.period)).size, 29);
    for (const { period, url, end } of company.filings) {
      assert.equal(toQuarterLabel(end), period);
      assert.match(url, /^https:\/\/www\.sec\.gov\//);
      assert.equal(c.operatingIncome[period], null);
      count++;
    }
    const values = aggregateFlowRollingAnnualEntries(data.periods.map(p => [p, c.operatingIncome[p]]));
    assert.equal(new Map(values).get("2012Q4"), null);
    const changed = structuredClone(c);
    changed.operatingIncome["2009Q2"] = 123;
    assert.equal(historyIssues(id, changed, c).length, 1);
    assert.ok(applyHistoricalCorrections({ companies: { [id]: changed } }));
    assert.deepEqual(changed, c);
  }
  assert.equal(count, 145);
});

test("direct, cumulative and operating subtotal methods retain statement precision", () => {
  assert.equal(companies.apple.operatingIncome["2005Q1"], 402e6);
  assert.equal(companies.costco.operatingIncome["2005Q3"], (1474303 - 1006679) * 1000);
  assert.equal(companies.jnj.operatingIncome["2010Q2"], (10700 - 4756 - 1648) * 1e6);
  assert.equal(companies.ibm.operatingIncome["2005Q1"], (8254 - 4933 - 1459) * 1e6);
  assert.equal(companies.lilly.operatingIncome["2005Q4"], 809.5e6);
  assert.equal(history.companies.tsmc.quarters["2009Q1"].statement.revenue, 39500e6);
  assert.equal(history.companies.asml.quarters["2008Q2"].statement.revenue, 844157e3);
});

test("SEC index anomalies, late original filings and separate publisher dates are handled explicitly", () => {
  assert.equal(companies.apple.reportDates["2006Q2"], "2006-12-29");
  assert.equal(companies.nvidia.periodEndDates["2007Q3"], "2007-07-29");
  assert.equal(companies.nvidia.reportDates["2007Q3"], "2007-08-22");
  assert.equal(companies.micron.reportDates["2007Q3"], "2007-10-26");
  assert.equal(companies.tsmc.reportDates["2009Q3"], "2009-10-30");
  assert.ok(!companies.meta.reportDates["2010Q1"]);
  assert.ok(!companies.meta.reportDates["2011Q2"]);
  const input = { ...companies.skhynix, label: "2018Q1", frequency: "quarterly", asOf: "2018-04-25" };
  const result = financialPointMetadata(input);
  assert.equal(financialPointMetadata({ ...input, asOf: "2018-05-15" }).reportDate, "2018-05-15");
  assert.equal(result.releaseDate, "2018-04-24");
  assert.equal(result.reportDate, null);
  assert.ok(!financialPointMetadata({ ...input, asOf: "2018-04-23" }).releaseDate);
});
