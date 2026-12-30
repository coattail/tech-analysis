const test = require("node:test");
const assert = require("node:assert/strict");
const registry = require("../company-registry.js");
const guards = import("../scripts/independent-disclosures.mjs");
const companies = registry.COMPANY_SOURCES;
const apple = companies.find(c => c.id === "apple");
const checked = new Date("2026-12-30T12:00:00Z");
const noWait = async () => {};
const earnings = {
  ticker: "AAPL", cik: 320193, quarter: "2026Q3", periodEnd: "2026-09-26",
  filed: "2026-11-03", source: "https://www.sec.gov/Archives/edgar/data/320193/",
  currency: "USD", revenue: 120, earnings: 12,
};
const baseline = { checkedAt: checked.toISOString(), companies: { apple: earnings } };
const company = { revenue: { "2026Q3": 120 }, earnings: { "2026Q3": 12 }, periodEndDates: { "2026Q3": "2026-09-26" } };
const local = { companies: { apple: company } };
const options = { baseline, now: checked, companies: [apple], sleep: noWait };
const next = new Date("2027-02-01T00:00Z");
function filing() {
  return { cik: "0000320193", filings: { recent: {
    form: ["8-K", "10-Q", "10-K"], reportDate: ["2027-01-30", "2026-12-26", "2026-09-26"],
    filingDate: ["2027-01-30", "2027-01-29", "2026-11-03"],
    accessionNumber: ["0000320193-27-000003", "0000320193-27-000002", "0000320193-26-000001"],
  } } };
}
const html = 'ticker:"AAPL",cik:"0000320193",lastUpdated:"2027-01-29",curr:{financial:"USD"},' +
  'financialData:{datekey:["2026-12-26"],fiscalQuarter:["Q1"],revenue:[121],netinc:[14],netinccmn:[13],adjustedNetIncome:[88],ebitda:[53]},map:[';
function companyFacts() {
  const concept = val => ({units:{USD:[{ start:"2026-09-27", end:"2026-12-26", form:"10-Q",
    filed:"2027-01-29", val, accn:"0000320193-27-000002" }]}});
  return {cik:320193, facts:{"us-gaap":{ Revenues:concept(121), NetIncomeLoss:concept(14) }}};
}

test("dated evidence identifies each issuer, two statement amounts and a verifiable period", async () => {
  const { readIndependent, independentIssues } = await guards;
  const evidence = await readIndependent();
  assert.deepEqual(Object.keys(evidence.companies).sort(), companies.map(c => c.id).sort());
  const preview = { companies: {} };
  for (const [id, row] of Object.entries(evidence.companies)) {
    assert.match(row.source, /^https:\/\//);
    assert.match(row.statement, /^https:\/\/stockanalysis\.com\//);
    assert.ok(row.pdfSha256 || row.xbrl || row.htmlTable, id);
    if (row.htmlTable) {
      assert.equal(row.htmlTable.currency, row.currency, id);
      for (const key of ["revenue", "earnings"]) {
        assert.equal(Math.round(row.htmlTable[key] * row.htmlTable.unit), row[key], id);
      }
    }
    if (row.pdfSha256) {
      assert.match(row.pdfSha256, /^[a-f0-9]{64}$/);
      assert.ok(row.pages.every(x => Number.isInteger(x) && x > 0));
    }
    const factor = row.currency === "KRW" ? 1 / row.fx.rate : row.fx?.rate ?? 1;
    preview.companies[id] = {
      revenue: { [row.quarter]: Math.round(row.revenue * factor) },
      earnings: { [row.quarter]: Math.round(row.earnings * factor) },
      periodEndDates: { [row.quarter]: row.periodEnd },
    };
  }
  assert.deepEqual(independentIssues(preview, evidence, { now: new Date(evidence.checkedAt) }), []);
  delete evidence.companies.sharonai;
  assert.deepEqual(independentIssues(preview, evidence, { now: new Date(evidence.checkedAt) }).map(x => x.companyId), ["sharonai"]);
});

test("missing, forecast, changed and unexplained new periods trigger an issuer hold", async () => {
  const { independentIssues } = await guards;
  assert.deepEqual(independentIssues(local, baseline, options), []);
  for (const change of [
    { revenue: {} }, { earnings: { "2026Q3": 13 } }, { periodEndDates: { "2026Q3": "2026-09-30" } },
    { forecastFlags: { netIncome: ["2026Q3"] } }, { revenue: { "2026Q3":120, "2026Q4":125 } },
  ]) {
    const issues = independentIssues({ companies: { apple: { ...company, ...change } } }, baseline, options);
    assert.ok(issues.some(x => x.companyId === "apple"));
  }
  const noFx = { ...baseline, companies: { apple: { ...earnings, currency: "EUR" } } };
  assert.match(independentIssues(local, noFx, options)[0].message, /FX/);
});

test("a new SEC quarter beats the stored quarter and triggers verification outside release windows", async () => {
  const { refreshIndependent, independentIssues, latestFiling, independentPeriods } = await guards;
  const { synchronize } = await import("../scripts/earnings-watch.mjs");
  assert.equal(latestFiling(filing(), 320193, next).periodEnd, "2026-12-26");
  assert.equal(latestFiling(filing(), 1, next), null);
  const snapshot = await refreshIndependent({ companies: [] }, { ...options, now: next,
    request: async url => url.includes("companyfacts") ? JSON.stringify(companyFacts()) :
      url.startsWith("https://data.sec.gov") ? JSON.stringify(filing()) : html });
  assert.equal(snapshot.companies.apple.quarter, "2026Q4");
  assert.equal(snapshot.companies.apple.earnings, 14);
  assert.match(snapshot.companies.apple.source, /0000320193-27-000002-index.htm/);
  assert.ok(independentIssues(local, snapshot, { ...options, now: next }).length);
  const updated = { companies: { apple: { revenue:{"2026Q4":121}, earnings:{"2026Q4":14},
    periodEndDates:{"2026Q4":"2026-12-26"} } } };
  assert.deepEqual(independentIssues(updated, snapshot, { ...options, now: next }), []);
  const releases = { report:[{ companyId: "apple", reason:"outside-company-earnings-window" }] };
  const sync = synchronize(structuredClone(local), { companies: [] }, releases, next, {}, independentPeriods(snapshot));
  assert.deepEqual(sync.fallbacks, ["apple"]);
});

test("a dated fallback is visible, expires, and cannot validate a newer period", async () => {
  const { refreshIndependent, independentIssues } = await guards;
  const offline = async () => { throw Object.assign(Error("sensitive header"), { stderr: "HTTP 403" }); };
  const current = await refreshIndependent({}, { ...options, request: offline });
  assert.equal(current.warnings.length, 1);
  assert.doesNotMatch(JSON.stringify(current), /sensitive header/);
  assert.deepEqual(independentIssues(local, current, options), []);
  const expired = await refreshIndependent({}, { ...options, now: next, request: offline });
  assert.ok(expired.issues.some(x => x.message.includes("expired")));
  const newer = await refreshIndependent({}, { ...options, now: next,
    request: url => url.startsWith("https://data.sec.gov") ? JSON.stringify(filing()) : offline() });
  assert.ok(newer.issues.some(x => x.message.includes("verified amounts")));
});

test("issuer GAAP amounts take precedence over standardized or adjusted columns", async () => {
  const { statementRow } = await guards;
  const { preferIssuerAmounts } = await import("../scripts/auto-refresh-data.mjs");
  const parsed = statementRow(html, apple, 320193, next);
  assert.equal(parsed.earnings, 14);
  assert.equal(statementRow(html.replace('ticker:"AAPL"', 'ticker:"MSFT"'), apple, 320193, next), null);
  for (const id of ["bankofamerica", "jpmorgan", "chevron", "caterpillar"]) {
    const [row] = preferIssuerAmounts({ id }, [{ period: "2026Q3", revenue: 123, netIncome: 9 }],
      [{ period: "2026Q3", revenue: 125, netIncome: 10 }]);
    assert.equal(row.revenue, id === "caterpillar" ? 123 : 125);
    assert.equal(row.netIncome, id === "caterpillar" ? 10 : 9);
  }
});

test("a provider alone or a mismatched issuer cannot establish a new release", async () => {
  const { refreshIndependent } = await guards;
  const release = { quarter:"2026Q4", statementFilingDate:"2027-01-29", periodEnd:"2026-12-26",
    statementSourceUrl:"https://www.sec.gov/Archives/edgar/data/320193/000032019327000002/aapl-20261226.htm",
    statementCurrency:"USD", revenueBn:121e-9, netIncomeBn:14e-9 };
  const run = entry => refreshIndependent({ companies: entry ? [{ticker:"AAPL",quarters:["2026Q4"],
    financials:{"2026Q4":entry}}] : [] }, { ...options, now:next, request:async url => {
    if (url.startsWith("https://data.sec.gov")) throw Object.assign(Error("offline"), { stderr:"403" });
    return html;
  }});
  for (const entry of [null, {...release,statementSourceUrl:"https://example.org/release"},
    {...release,statementSourceUrl:release.statementSourceUrl.replace("/320193/","/1234/")},
    {...release,revenueBn:122e-9}, {...release,isEstimate:true}]) {
    const result = await run(entry);
    assert.ok(result.issues.some(x => x.message.includes("verified amounts")));
  }
  const trusted = await run(release);
  assert.deepEqual(trusted.issues, []);
  assert.equal(trusted.companies.apple.revenue, 121);
});

test("SEC annual earnings need an aligned nine-month value from the same currency and fiscal start", async () => {
  const { secAmounts } = await import("../scripts/independent-facts.mjs");
  const facts = companyFacts();
  const args = { id:"apple", cik:320193, periodEnd:"2026-12-26", now:next, currency:"USD" };
  for (const concept of Object.values(facts.facts["us-gaap"])) {
    const row = concept.units.USD[0];
    Object.assign(row,{ form:"10-K", start:"2025-12-28" });
    concept.units.USD.push({ ...row, form:"10-Q", filed:"2026-10-15", end:"2026-09-26",
      accn:"0000320193-26-000001", val:10 });
  }
  const q4 = secAmounts(facts, args);
  assert.equal(q4.earnings, 4);
  assert.equal(q4.revenue, 111);
  assert.equal(q4.facts.revenue.method, "annual-minus-nine-months");
  assert.equal(secAmounts(facts,{...args,currency:"EUR"}), null);
  assert.equal(secAmounts(facts,{...args,filing:{accession:"0000320193-27-000099"}}), null);
  facts.facts["us-gaap"].NetIncomeLoss.units.USD[1].start="2025-12-29";
  assert.equal(secAmounts(facts,args), null);
});

test("the total includes non-contract revenue for Walmart and Berkshire", async () => {
  const { secAmounts } = await import("../scripts/independent-facts.mjs");
  const facts = companyFacts();
  const group = facts.facts["us-gaap"];
  group.RevenueFromContractWithCustomerExcludingAssessedTax = structuredClone(group.Revenues);
  group.RevenueFromContractWithCustomerExcludingAssessedTax.units.USD[0].val = 90;
  for (const id of ["walmart","berkshire"]) {
    const row = secAmounts(facts, {id,cik:320193,periodEnd:"2026-12-26",currency:"USD",now:next});
    assert.equal(row.revenue,121);
  }
});

test("only a complete in-quarter FX series with a matching FRED identifier may convert flows", async () => {
  const { quarterRate } = await import("../scripts/independent-facts.mjs");
  const csv = ["observation_date,DEXUSEU"];
  for (let i = 0; i < 92; i++) csv.push(new Date(Date.UTC(2026,6,1+i)).toISOString().slice(0,10)+",1.25");
  assert.equal(quarterRate(csv.join("\n"),"EUR","2026Q3").rate,1.25);
  assert.equal(quarterRate(csv.join("\n"),"KRW","2026Q3"),null);
  assert.equal(quarterRate(csv.slice(0,-10).join("\n"),"EUR","2026Q3"),null);
  assert.equal(quarterRate(csv.join("\n"),"EUR","2026Q4"),null);
});

test("a partial newest column is a new period alert, and an old run cannot be reused online", async () => {
  const { refreshIndependent, independentIssues } = await guards;
  const newer = await refreshIndependent({}, { ...options, now:next, request:async url => {
    if (url.startsWith("https://data.sec.gov")) throw Object.assign(Error("offline"), {stderr:"403"});
    return html.replace('netinc:[14]', 'netinc:[null]');
  }});
  assert.equal(newer.unavailable.sec,"403");
  assert.equal(newer.companies.apple.quarter,"2026Q4");
  assert.ok(newer.issues.some(item => item.message.includes("verified amounts")));
  const old = independentIssues(local,baseline,{ ...options, now:new Date("2027-01-02") });
  assert.match(old[0].message,/stale verification run/);
});

test("all 94 archived amounts reconcile against the corresponding published quarters", async () => {
  const { readIndependent, independentIssues } = await guards;
  const { readFileSync } = require("node:fs");
  const { parseDataJs } = await import("../scripts/auto-refresh-data.mjs");
  const data = parseDataJs(readFileSync(require("node:path").join(__dirname, "../data.js"), "utf8"));
  const evidence = await readIndependent();
  // Future releases may extend the series. Replay the archive at its own date.
  for (const [id, row] of Object.entries(evidence.companies)) {
    const company = data.companies[id];
    for (const q of Object.keys(company.revenue)) if (q > row.quarter) delete company.revenue[q];
    if (row.pdfTable) {
      for (const field of ["revenue", "earnings"]) {
        assert.equal(company[field][row.quarter], row.pdfTable[field] * row.pdfTable.unit, id);
      }
    }
  }
  const now = new Date(evidence.checkedAt);
  assert.deepEqual(independentIssues(data, evidence, { now }), []);
  delete data.companies.apple.revenue[evidence.companies.apple.quarter];
  assert.deepEqual([...new Set(independentIssues(data, evidence, { now }).map(issue => issue.companyId))], ["apple"]);
});
