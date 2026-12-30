const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");
const registry = require("../company-registry.js");
const { assertPriceHistory } = require("../price-refresh-helpers.cjs");
const root = path.resolve(__dirname, "..");
const quarter = "2026Q3";

test("one issuer registry covers published financials, price series and fiscal boundaries", async () => {
  const { COMPANY_SOURCES, toQuarterLabel, parseDataJs } = await import("../scripts/auto-refresh-data.mjs");
  const { cashFlowPeriod } = await import("../scripts/cash-flow-history.mjs");
  const { tickerKey } = await import("../scripts/earnings-watch.mjs");
  const data = parseDataJs(fs.readFileSync(path.join(root, "data.js"), "utf8"));
  const ids = Object.keys(data.companies).sort();
  for (const source of [COMPANY_SOURCES, registry.PRICE_SOURCES]) {
    assert.deepEqual(source.map(c => c.id).sort(), ids);
  }
  assert.equal(registry.PRICE_SOURCES.find(c => c.id === "berkshire").ticker, "BRK-B");
  assert.equal(tickerKey("BRK.B"), tickerKey("BRK-B"));
  assert.equal(tickerKey("SKHY"), tickerKey("000660"));
  assert.equal(toQuarterLabel, cashFlowPeriod);
  assert.equal(toQuarterLabel("2026-01-07"), "2025Q4");
  assert.equal(toQuarterLabel("2026-01-08"), "2026Q1");
  assert.equal(toQuarterLabel("2026-02-29"), null);
});

function isolated(t) {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "refresh-guards-")));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const dir = path.join(tmp, "repo");
  fs.mkdirSync(path.join(dir, "data"), { recursive: true });
  fs.cpSync(path.join(root, "scripts"), path.join(dir, "scripts"), {recursive: true});
  for (const file of ["company-registry.js", "data/historical-corrections.json", "data/verified-history.json"]) {
    fs.copyFileSync(path.join(root, file), path.join(dir, file));
  }
  const write = (file, content) => fs.writeFileSync(path.join(dir, file), content);
  const read = file => fs.readFileSync(path.join(dir, file), "utf8");
  function execute(scenario, ...args) {
    const reports = path.join(tmp, scenario);
    const companies = scenario === "mixed" ? ["sap", "datadog"] : ["sap"];
    const result = spawnSync(process.execPath, ["--require", path.join(__dirname, "fixtures/refresh-offline.cjs"),
      path.join(dir, "scripts/auto-refresh-data.mjs"), "--company", companies.join(","), ...args], {
      cwd: dir, encoding: "utf8", env: {SCENARIO: scenario, REFRESH_REPORT_DIR: reports}, timeout: 15000,
    });
    assert.ifError(result.error);
    assert.equal(result.status, scenario.startsWith("growth") ? 0 : 1, result.stderr);
    const files = fs.readdirSync(reports);
    assert.equal(files.length, 1);
    const report = JSON.parse(fs.readFileSync(path.join(reports, files[0])));
    assert.equal(report.stage, "financials");
    assert.deepEqual(report.checkedCompanies, companies);
    return report;
  }
  return {read, write, execute};
}

test("missing FX isolates SEC, income, balance sheet and historical amounts before writes", async t => {
  const { formatDataJs } = await import("../scripts/auto-refresh-data.mjs");
  const { read, write, execute } = isolated(t);
  const original = formatDataJs({periods:[quarter], companies:{sap:{
    revenue:{[quarter]:11816389203}, earnings:{[quarter]:2587639661}, netAssets:{[quarter]:null},
    periodEndDates:{[quarter]:"2026-09-30"},
  }}});
  write("data.js", original);
  for (const scenario of ["sec", "income", "balance", "historical", "stale"]) {
    const companies = scenario === "historical" ? {sap:{reportingCurrency:"EUR",
      rows:[{ period:quarter, dateKey:"2026-09-30", revenue:9.6e9, netIncome:1.71e9 }]}} : {};
    write("data/historical-sec-backfill.json", JSON.stringify({companies}));
    const result = execute(scenario, ...(scenario === "sec" ? ["--latest-only"] : []));
    assert.deepEqual(result.failedCompanies, ["sap"]);
    assert.match(result.issues[0].message, scenario === "stale" ? /EUR.*USD.*汇率.*2026Q3/ : /EUR.*USD.*fred/);
    assert.equal(read("data.js"), original);
  }
});

test("an SEC-only sibling refreshes while a source outage retains and flags the failed issuer", async t => {
  const { parseDataJs, formatDataJs } = await import("../scripts/auto-refresh-data.mjs");
  const { read, write, execute } = isolated(t);
  const sap = { revenue:{[quarter]:11816389203}, earnings:{[quarter]:2587639661}, periodEndDates:{[quarter]:"2026-09-30"} };
  const datadog = { revenue:{[quarter]:1.2e9}, earnings:{[quarter]:1e8}, periodEndDates:{[quarter]:"2026-09-30"} };
  const original = formatDataJs({ periods:[quarter], companies:{ sap, datadog } });
  write("data.js", original);
  const report = execute("mixed", "--latest-only");
  assert.deepEqual(report.failedCompanies, ["sap"], JSON.stringify(report.issues));
  const after = parseDataJs(read("data.js"));
  assert.deepEqual(after.companies.sap, parseDataJs(original).companies.sap);
  assert.equal(after.companies.datadog.revenue[quarter], 1.5e9);
  assert.deepEqual(after.meta.autoRefresh.updatedCompanies, ["datadog"]);
});

test("ASML backfills retain native EUR amounts and use the same quarters for the USD refresh", async () => {
  const { EUR_HISTORICAL_OVERRIDES, COMPANY_OFFICIAL_HISTORICAL_BACKFILL_PERIODS } = await import("../scripts/official-statements.mjs");
  const { asml } = JSON.parse(fs.readFileSync(path.join(root, "data/historical-sec-backfill.json"), "utf8")).companies;
  assert.equal(asml.reportingCurrency, "EUR");
  assert.equal(COMPANY_OFFICIAL_HISTORICAL_BACKFILL_PERIODS.asml.size, 17);
  for (const period of COMPANY_OFFICIAL_HISTORICAL_BACKFILL_PERIODS.asml) {
    const { revenue, netIncome, grossProfit } = asml.rows.find(row => row.period === period);
    assert.deepEqual(EUR_HISTORICAL_OVERRIDES.asml[period], { revenue, netIncome, grossProfit });
  }
});

test("missing dates, period swaps and partial conversions cannot enter the USD series", async () => {
  const { usdRows, ConversionError } = await import("../scripts/refresh-validation.mjs");
  const native = {period:quarter, dateKey:"2026-09-30", revenue:1e9, netIncome:1e8};
  for (const invalid of [{dateKey:null}, {period:"2026Q1"}, {dateKey:"2026-09-31"}]) {
    await assert.rejects(usdRows([{...native, ...invalid}], "EUR", async rows => ({rows})), /invalid reporting date/);
  }
  for (const rows of [[], [{...native, dateKey:"2026-09-29"}], [{...native, netIncome:null}]]) {
    await assert.rejects(usdRows([native], "EUR", async () => ({rows})), ConversionError);
  }
});

test("latest-only serializes growth from the retained base, and a second identical run is a no-op", async t => {
  const { parseDataJs, formatDataJs } = await import("../scripts/auto-refresh-data.mjs");
  const { read, write, execute } = isolated(t);
  const periods = ["2025Q3","2025Q4","2026Q1","2026Q2",quarter];
  const revenue = { "2025Q3":10605703075, [quarter]:11816389203 };
  write("data.js", formatDataJs({ periods, companies: { sap: { revenue,
    earnings: { "2025Q3":1250000000, [quarter]:2587639661 },
    periodEndDates: { "2025Q3":"2025-09-30", [quarter]:"2026-09-30" },
    netAssets: { [quarter]: 50000000000 }, forecastFlags: {roe:[quarter]}
  }}}));
  assert.deepEqual(execute("growth", "--latest-only").failedCompanies, []);
  const first = read("data.js");
  const company = parseDataJs(first).companies.sap;
  assert.equal(company.revenue["2025Q3"], 10605703075);
  assert.equal(company.revenue[quarter], 12e9);
  assert.ok(Math.abs(company.revenueGrowth[quarter] - 13.14667132522942) < 1e-8);
  assert.equal(company.roe[quarter], 1.9e9 / 50e9 * 100);
  assert.deepEqual(company.forecastFlags.roe, []);
  execute("growth-repeat", "--latest-only");
  assert.equal(read("data.js"), first);
});

test("both price paths reject truncation, holes and isolated bad adjustments but allow a coherent rebase", () => {
  const old = {"2026-12-23":100, "2026-12-24":112, "2026-12-28":110};
  const day = "2026-12-29";
  const next = {"2026-12-23":50, "2026-12-24":56, "2026-12-28":55, [day]:57};
  assert.equal(assertPriceHistory(next, old, day), next);
  for (const key of Object.keys(next)) {
    const omitted = {...next};
    delete omitted[key];
    assert.throws(() => assertPriceHistory(omitted, old, day));
  }
  for (const bad of [0, -1, NaN, Infinity, 9999]) {
    assert.throws(() => assertPriceHistory({...next, "2026-12-24":bad}, old, day));
  }
  assert.throws(() => assertPriceHistory({[day]:57}, old, day));
  assert.throws(() => assertPriceHistory({...next,"2026-12-31":58}, old, "2026-12-31"), /Missing new trading day/);
});

test("rejects bad disclosure dates, amounts and currencies atomically and verifies the independent release list", async () => {
  const { applyQuarter, expectedDisclosures, coverageReport } = await import("../scripts/earnings-watch.mjs");
  const data = { periods: ["2026Q2"], companies: { apple: {
    revenue: {"2026Q2":1e10}, earnings: {"2026Q2":1e9}, periodEndDates: {"2026Q2":"2026-06-30"}
  }}};
  const entry = { revenueBn:11, netIncomeBn:1.2, grossProfitBn:5, statementCurrency:"USD",
    periodEnd:"2026-09-30", statementFilingDate:"2026-11-02" };
  const original = structuredClone(data);
  for (const change of [{periodEnd:"2026-06-30"},{periodEnd:"2026-09-31"},{grossProfitBn:13.75},
    {grossMarginPct:125},{capexBn:-.1},{revenueBn:11000},{statementCurrency:null},{statementCurrency:"EUR"}]) {
    assert.equal(applyQuarter(data,"apple",quarter,{...entry,...change}),false);
    assert.deepEqual(data,original);
  }
  const now = new Date("2026-12-30");
  const shared = {companies:[{ticker:"AAPL", quarters:[quarter], financials:{[quarter]:entry}}]};
  const expected = expectedDisclosures(shared, now);
  const issues = () => coverageReport(data, { report:[] }, [], now, {}, expected);
  assert.deepEqual(issues().map(r => r.companyId), ["apple"]);
  assert.equal(applyQuarter(data,"apple",quarter,entry),true);
  assert.deepEqual(issues(), []);
});

test("forecast propagation uses both input amounts and a same-quarter prior-year comparison", async () => {
  const { recomputeDerivedMetrics, derivedIssues } = await import("../scripts/refresh-validation.mjs");
  const c = { revenue: { "2025Q3":100, [quarter]:125 }, earnings: { [quarter]:10 }, netAssets: { [quarter]:40 },
    forecastFlags: { revenue:["2025Q3"], netAssets:[quarter] } };
  recomputeDerivedMetrics(c);
  assert.deepEqual(c.forecastFlags.roe, [quarter]);
  assert.deepEqual(c.forecastFlags.revenueGrowth, [quarter]);
  c.forecastFlags.netAssets = [];
  c.forecastFlags.revenue = [];
  assert.equal(derivedIssues(c, quarter).length, 2);
  recomputeDerivedMetrics(c);
  assert.deepEqual(derivedIssues(c, quarter), []);
  assert.deepEqual(c.forecastFlags.roe, []);
  assert.deepEqual(c.forecastFlags.revenueGrowth, []);
});

test("an independent disclosure bypasses a closed watch window and requests fallback if it cannot be converted", async () => {
  const { synchronize } = await import("../scripts/earnings-watch.mjs");
  const data = { periods: ["2026Q2"], companies: { apple: {
    revenue: {"2026Q2":1e10}, earnings: {"2026Q2":1e9}, periodEndDates: {"2026Q2":"2026-06-30"}
  }}};
  const entry = { revenueBn:11, netIncomeBn:1.2, statementCurrency:"EUR",
    periodEnd:"2026-09-30", statementFilingDate:"2026-11-02" };
  const shared = {companies:[{ticker:"AAPL", quarters:[quarter], financials:{[quarter]:entry}}]};
  const checks = {report:[{companyId:"apple", reason:"outside-company-earnings-window"}]};
  const sync = () => synchronize(data, shared, checks, new Date("2026-12-30"));
  assert.deepEqual(sync().fallbacks, ["apple"]);
  assert.equal(data.companies.apple.revenue[quarter], undefined);
  entry.statementCurrency = "USD";
  assert.deepEqual(sync().companies, ["apple"]);
  assert.equal(data.companies.apple.revenue[quarter], 11e9);
  assert.deepEqual(sync().companies, []);
});
