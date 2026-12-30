const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const gate = path.resolve(__dirname, "../scripts/prepare-publication.mjs");
const ids = ["apple", "microsoft"];
const byCompany = factory => Object.fromEntries(ids.map(id => [id, factory(id)]));
const quarter = value => ({ "2025Q1": value });
const daily = { financials: "success", cashflow: "success", marketcaps: "success", prices: "success" };
const hourly = { "earnings-sync": "success", "earnings-verify": "success" };
const report = (stage, extra = {}) => ({ stage, checkedCompanies: ids, failedCompanies: [], ...extra });

function sample() {
  return {
    data: {
      meta: { marketCaps: byCompany(() => ({ value: 1000, currency: "USD" })), periodRange: "2025Q1-2025Q1" },
      periods: ["2025Q1"],
      companies: byCompany(() => ({
        revenue: quarter(1e9), earnings: quarter(2e8), grossMargin: quarter(60), operatingIncome: quarter(3e8),
        operatingCashFlow: quarter(2e8), capex: quarter(1e8), freeCashFlow: quarter(1e8),
        periodEndDates: quarter("2025-03-31"), reportDates: quarter("2025-04-01"),
      })),
    },
    prices: {
      meta: { latestCompletedSession: "2025-04-02" },
      companies: byCompany(() => ({ verifiedCloseDate: "2025-04-02", daily: { "2025-04-01": 10, "2025-04-02": 11 } })),
    },
    history: { companies: byCompany(() => ({ coverage: {}, source: "original" })) },
  };
}

function writeSnapshot(base, value) {
  fs.mkdirSync(path.join(base, "data"), { recursive: true });
  fs.writeFileSync(path.join(base, "data.js"), `window.FINANCIAL_SOURCE_DATA = ${JSON.stringify(value.data)};\n`);
  fs.writeFileSync(path.join(base, "price-data.js"), `window.STOCK_PRICE_SOURCE_DATA = ${JSON.stringify(value.prices)};\n`);
  fs.writeFileSync(path.join(base, "data/cash-flow-history.json"), JSON.stringify(value.history));
}

// Run the real CLI with the same separation between checkout and artifacts as
// publish-data.yml. A test must not append outcomes to the enclosing CI step.
async function runGate(t, base, next, outcomes, reports, earnings) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "publication-gate-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const candidate = path.join(dir, "output/incoming");
  writeSnapshot(dir, base);
  writeSnapshot(candidate, next);
  const folder = path.join(candidate, "output/refresh-reports");
  fs.mkdirSync(folder, { recursive: true });
  const write = (name, value) => fs.writeFileSync(path.join(folder, name + ".json"), JSON.stringify(value));
  write("workflow.steps", outcomes);
  if (earnings) write("earnings.steps", earnings);
  reports.forEach((entry, i) => write(entry.stage + "-" + i, entry));
  execFileSync(process.execPath, [gate, "output/incoming"], {
    cwd: dir,
    env: { ...process.env, GITHUB_OUTPUT: path.join(dir, "result"), GITHUB_STEP_SUMMARY: path.join(dir, "summary") },
    stdio: "pipe",
  });
  const { dataset } = await import("../scripts/prepare-publication.mjs");
  const read = file => fs.readFileSync(path.join(dir, file), "utf8");
  return {
    data: dataset(read("data.js"), "FINANCIAL_SOURCE_DATA"),
    prices: dataset(read("price-data.js"), "STOCK_PRICE_SOURCE_DATA"),
    history: JSON.parse(read("data/cash-flow-history.json")),
    coverage: JSON.parse(read("data/cash-flow-coverage.json")),
    summary: read("summary"),
    incomplete: read("result").trim(),
  };
}

test("normal daily, price-only, hourly and recovery reports do not invent holds", async t => {
  const base = sample();
  for (const [stages, steps, names] of [
    [daily, undefined, ["financials", "cashflow", "marketcaps", "prices"]],
    [{ financials: "skipped", cashflow: "skipped", marketcaps: "skipped", prices: "success" }, undefined, ["prices"]],
    [{ earnings: "success" }, hourly, ["earnings-sync", "earnings-verify"]],
    [{ ...daily, earnings: "success" }, { ...hourly, "earnings-fallback": "success", "earnings-cashflow": "success" },
      ["financials", "cashflow", "marketcaps", "prices", "earnings-sync", "earnings-verify", "financials", "cashflow"]],
  ]) {
    const result = await runGate(t, base, base, stages, names.map(name => report(name)), steps);
    assert.equal(result.incomplete, "incomplete=false", result.summary);
    assert.deepEqual(result.data, base.data);
    assert.deepEqual(result.prices, base.prices);
    assert.equal(result.coverage.companies.microsoft.metrics.capex.present, 1);
  }
});

test("a failed company rolls back amounts, provenance and capitalization while valid updates proceed", async t => {
  const base = sample(), candidate = sample();
  candidate.data.companies.apple.grossMargin = quarter(120);
  candidate.data.companies.microsoft.grossMargin = quarter(67.41);
  candidate.history.companies.apple.source = "unvalidated";
  candidate.data.meta.marketCaps.apple.value = 2000;
  const result = await runGate(t, base, candidate, { financials: "success" }, [report("financials")]);
  assert.equal(result.incomplete, "incomplete=true");
  assert.deepEqual(result.data.meta.heldCompanies, ["apple"]);
  assert.deepEqual(result.data.companies.apple, base.data.companies.apple);
  assert.deepEqual(result.data.meta.marketCaps.apple, base.data.meta.marketCaps.apple);
  assert.equal(result.history.companies.apple.source, "original");
  assert.deepEqual(result.data.companies.microsoft, candidate.data.companies.microsoft);
  const retry = await runGate(t, result, result, { financials: "success" }, [report("financials")]);
  assert.equal(retry.data.meta.heldCompanies, undefined);
  assert.equal(retry.incomplete, "incomplete=false");
});

test("a failed earnings verification holds only the identified issuer", async t => {
  const base = sample(), next = sample();
  for (const id of ids) next.data.companies[id].grossMargin = quarter(62);
  const result = await runGate(t, base, next, { earnings: "failure" },
    [report("earnings-sync"), report("earnings-verify", { failedCompanies: ["microsoft"] })],
    { ...hourly, "earnings-verify": "failure" });
  assert.equal(result.incomplete, "incomplete=true");
  assert.deepEqual(result.data.meta.heldCompanies, ["microsoft"]);
  assert.deepEqual(result.data.companies.apple, next.data.companies.apple);
  assert.deepEqual(result.data.companies.microsoft, base.data.companies.microsoft);
});

test("missing reports or unattributed failures keep all related financials unchanged", async t => {
  const base = sample(), next = sample();
  next.data.companies.apple.grossMargin = quarter(61);
  for (const reports of [[], [report("financials")], [report("financials", { failedCompanies: ["unknown"] })]]) {
    const result = await runGate(t, base, next, { financials: "failure" }, reports);
    assert.equal(result.incomplete, "incomplete=true");
    assert.deepEqual(result.data.companies, base.data.companies);
    assert.deepEqual(result.data.meta.heldCompanies, ids);
    assert.deepEqual(result.prices, base.prices);
  }
});

test("a truncated daily series cannot replace verified history or advance its date", async t => {
  const base = sample(), next = sample();
  const day = "2025-04-03";
  next.prices.meta.latestCompletedSession = day;
  for (const quote of Object.values(next.prices.companies)) {
    quote.verifiedCloseDate = day;
    quote.daily[day] = 12;
  }
  delete next.prices.companies.apple.daily["2025-04-01"];
  const result = await runGate(t, base, next, { prices: "success" },
    [report("prices", { expectedDate: day, updatedCompanies: ids })]);
  assert.equal(result.incomplete, "incomplete=true");
  assert.deepEqual(result.prices.companies.apple, base.prices.companies.apple);
  assert.deepEqual(result.prices.companies.microsoft, next.prices.companies.microsoft);
  assert.deepEqual(result.prices.meta.heldCompanies, ["apple"]);
  assert.deepEqual(result.prices.meta.latestDateRange, { earliest: "2025-04-02", latest: day });
  assert.deepEqual(result.data, base.data);
});

test("deferred closes retain a visible hold without blocking subsequent price verification", async t => {
  const base = sample();
  const pending = await runGate(t, base, base, { prices: "success" },
    [report("prices", { expectedDate: "2025-04-03", deferred: true, failedCompanies: ["apple"], updatedCompanies: [] })]);
  assert.equal(pending.incomplete, "incomplete=false");
  assert.deepEqual(pending.prices.meta.heldCompanies, ["apple"]);
  assert.deepEqual(pending.prices.companies.apple, base.prices.companies.apple);
  const next = structuredClone(pending);
  next.prices.meta.latestCompletedSession = "2025-04-03";
  next.prices.companies.apple.verifiedCloseDate = "2025-04-03";
  next.prices.companies.apple.daily["2025-04-03"] = 12;
  const retry = await runGate(t, pending, next, { prices: "success" },
    [report("prices", { expectedDate: "2025-04-03", updatedCompanies: ["apple"] })]);
  assert.equal(retry.incomplete, "incomplete=false");
  assert.equal(retry.prices.meta.heldCompanies, undefined);
  assert.deepEqual(retry.prices.companies.apple, next.prices.companies.apple);
});

test("each financial hold needs a successful check of the same stage and company", async t => {
  const base = sample();
  const held = await runGate(t, base, base, { financials: "failure", cashflow: "failure" },
    [report("financials", { failedCompanies: ["apple"] }), report("cashflow", { failedCompanies: ["microsoft"] })]);
  assert.deepEqual(held.data.meta.heldCompanies, ids);
  const unrelated = await runGate(t, held, held, { marketcaps: "success", financials: "success" },
    [report("marketcaps"), report("financials", { checkedCompanies: ["microsoft"] })]);
  assert.deepEqual(unrelated.data.meta.heldCompanies, ids);
  const partial = await runGate(t, unrelated, unrelated, { financials: "success" },
    [report("financials", { checkedCompanies: ["apple"] })]);
  assert.deepEqual(partial.data.meta.heldCompanies, ["microsoft"]);
  const clear = await runGate(t, partial, partial, { cashflow: "success" },
    [report("cashflow", { checkedCompanies: ["microsoft"] })]);
  assert.equal(clear.data.meta.heldCompanies, undefined);
});
