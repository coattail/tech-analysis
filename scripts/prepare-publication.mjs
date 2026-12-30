import { historyIssues } from "./verified-history.mjs";
/** Merge only validated company snapshots. Candidate files are data, never imports. */
import { readFile, writeFile, readdir, appendFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual as same } from "node:util";
import { validateCompanyUpdates, formatDataJs } from "./auto-refresh-data.mjs";
import { buildCoverage } from "./cash-flow-history.mjs";
import { validDate } from "./refresh-validation.mjs";
import prices from "../price-refresh-helpers.cjs";

function json(raw) {
  return JSON.parse(raw, (key, value) => {
    if (key === "__proto__" || (typeof value === "number" && !Number.isFinite(value))) throw Error("Invalid data field");
    return value;
  });
}

export function dataset(raw, name) {
  const prefix = "window." + name + " =";
  if (!raw.startsWith(prefix)) throw Error("Unexpected dataset wrapper");
  return json(raw.slice(prefix.length).trim().replace(/;$/, ""));
}

async function load(dir) {
  const read = file => readFile(join(dir, file), "utf8");
  return {
    data: dataset(await read("data.js"), "FINANCIAL_SOURCE_DATA"),
    prices: dataset(await read("price-data.js"), "STOCK_PRICE_SOURCE_DATA"),
    history: json(await read("data/cash-flow-history.json")),
  };
}

export function assessReports(reports, outcomes, ids) {
  const financial = new Set(), price = new Set(), notes = [];
  let incomplete = false;
  const held = new Map();
  const fail = (stage, companies, deferred = false) => {
    const bucket = stage === "prices" ? price : financial;
    if (!deferred) incomplete = true;
    const known = companies?.length && companies.every(id => ids.includes(id));
    const canonical = ({ "earnings-fallback": "financials", "earnings-cashflow": "cashflow",
      earnings: "earnings-verify", collect: "earnings-verify" })[stage] ?? stage;
    if (!held.has(canonical)) held.set(canonical, new Set());
    for (const id of known ? companies : ids) {
      bucket.add(id);
      held.get(canonical).add(id);
    }
    notes.push(stage + " held: " + (known ? companies.join(", ") : "entire dataset (unattributed failure)"));
  };
  for (const [stage, outcome] of Object.entries(outcomes)) {
    if (outcome === "skipped") continue;
    if (stage === "earnings") {
      if (!outcomes["earnings-verify"] || !outcomes["earnings-sync"] ||
          (outcome === "failure" && !Object.entries(outcomes).some(([key,v]) => key.startsWith("earnings-") && v === "failure"))) fail(stage);
      continue;
    }
    const key = ({"earnings-fallback":"financials","earnings-cashflow":"cashflow"})[stage] ?? stage;
    const entries = reports.filter(r => r.stage === key);
    const required = Object.entries(outcomes).filter(([k,v]) => v !== "skipped" && (k === key || k === "earnings-" + key ||
      (k === "earnings-fallback" && key === "financials"))).length;
    if (entries.length < required) { fail(stage); continue; }
    if (!entries.length || !["success","failure"].includes(outcome)) fail(stage);
    else if (outcome === "failure" && !entries.some(r => r.failedCompanies?.length)) fail(stage);
  }
  for (const report of reports) {
    if (!Array.isArray(report.failedCompanies)) fail(report.stage);
    else if (report.failedCompanies.length) fail(report.stage, report.failedCompanies,
      report.stage === "prices" && report.deferred === true && outcomes.prices === "success");
  }
  return { financial, price, notes, incomplete, held };
}

function restore(after, before, id) {
  if (Object.hasOwn(before, id)) after[id] = before[id];
  else delete after[id];
}

function trackHolds(metadata, prior, reports, held, pricesOnly) {
  const relevant = stage => (stage === "prices") === pricesOnly;
  const pending = new Map(Object.entries(prior.heldByStage ?? {}).map(([k,v]) => [k, new Set(v)]));
  for (const report of reports) {
    if (!relevant(report.stage)) continue;
    for (const id of report.checkedCompanies ?? report.updatedCompanies ?? []) {
      pending.get(report.stage)?.delete(id);
    }
  }
  for (const [stage, ids] of held) {
    if (relevant(stage)) pending.set(stage, new Set([...(pending.get(stage) ?? []), ...ids]));
  }
  const stages = [...pending].filter(([,ids]) => ids.size).map(([k,ids]) => [k,[...ids].sort()]).sort();
  if (stages.length) {
    metadata.heldByStage = Object.fromEntries(stages);
    metadata.heldCompanies = [...new Set(stages.flatMap(([,ids]) => ids))].sort();
  } else {
    delete metadata.heldByStage;
    delete metadata.heldCompanies;
  }
}

export function mergeSnapshots(base, next, reports, outcomes) {
  const ids = Object.keys(base.data.companies);
  const { data, prices: market, history } = next;
  for (const source of [data, market, history]) {
    if (!same(Object.keys(source.companies).sort(), [...ids].sort())) throw Error("Company universe changed");
  }
  const status = assessReports(reports, outcomes, ids);
  const { financial, price, notes } = status;
  const priceReport = reports.find(r => r.stage === "prices");
  const financialChanges = [], priceChanges = [];
  for (const id of ids) {
    const before = base.data.companies[id], after = data.companies[id];
    const prior = base.prices.companies[id], quote = market.companies[id];
    const cap = data.meta.marketCaps?.[id];
    const invalidCap = !same(cap, base.data.meta.marketCaps?.[id]) &&
      (!Number.isFinite(cap?.value) || cap.value <= 0 || cap.currency !== "USD");
    if (invalidCap) {
      notes.push(id + ": invalid market capitalization");
      financial.add(id);
      if (!status.held.has("marketcaps")) status.held.set("marketcaps", new Set());
      status.held.get("marketcaps").add(id);
      status.incomplete = true;
    }
    if (!same(after, before) && !financial.has(id)) {
      const issues = [...validateCompanyUpdates(after, before), ...historyIssues(id, after, before)];
      if (issues.length) {
        notes.push(id + ": " + issues.join(", "));
        financial.add(id);
        const stage = outcomes.financials && outcomes.financials !== "skipped" ? "financials" : "earnings-verify";
        if (!status.held.has(stage)) status.held.set(stage, new Set());
        status.held.get(stage).add(id);
        status.incomplete = true;
      } else financialChanges.push(id);
    }
    if (financial.has(id)) {
      data.companies[id] = before;
      history.companies[id] = base.history.companies[id];
      restore(data.meta.marketCaps, base.data.meta.marketCaps, id);
    }
    if (!same(quote, prior) && !price.has(id)) {
      try {
        const day = priceReport?.expectedDate;
        if (!validDate(day) || quote.verifiedCloseDate !== day || market.meta.latestCompletedSession !== day ||
            day < prior.verifiedCloseDate || !priceReport.updatedCompanies.includes(id)) throw Error("Unverified close");
        prices.assertPriceHistory(quote.daily, prior.daily, day);
        priceChanges.push(id);
      } catch (error) {
        notes.push(id + ": " + error.message);
        price.add(id);
        status.held.set("prices", price);
        status.incomplete = true;
      }
    }
    if (price.has(id)) market.companies[id] = prior;
  }
  if (!financialChanges.length && same(data.meta.marketCaps, base.data.meta.marketCaps)) data.meta = base.data.meta;
  if (!financialChanges.length) data.periods = base.data.periods;
  else {
    const actual = new Set(Object.values(data.companies).flatMap(c => Object.keys(c.revenue).filter(q => Number.isFinite(c.revenue[q]))));
    data.periods = [...new Set([...base.data.periods, ...actual])].sort();
    data.meta.periodRange = data.periods[0] + "-" + data.periods.at(-1);
    for (const [name, key] of [["autoRefresh","updatedCompanies"], ["earningsWatch","companies"]]) {
      const entry = data.meta[name];
      if (!entry || same(entry, base.data.meta[name])) continue;
      entry[key] = entry[key].filter(id => financialChanges.includes(id));
      if (financial.size) { delete entry.changedPoints; delete entry.changedPeriods; }
    }
  }
  trackHolds(data.meta, base.data.meta, reports, status.held, false);
  if (!priceChanges.length) market.meta = structuredClone(base.prices.meta);
  else {
    const dates = Object.values(market.companies).map(c => c.verifiedCloseDate).sort();
    market.meta.latestDateRange = { earliest: dates[0], latest: dates.at(-1) };
    market.meta.updatedCompanies = priceChanges;
    market.meta.failedCompanies = [...price];
  }
  trackHolds(market.meta, base.prices.meta, reports, status.held, true);
  if (priceReport && market.meta.failedCompanies?.length) {
    const retried = new Set(priceReport.checkedCompanies ?? priceReport.updatedCompanies ?? []);
    market.meta.failedCompanies = market.meta.failedCompanies.filter(id => price.has(id) || !retried.has(id));
  }
  return status;
}

async function main(dir) {
  const reportsDir = join(dir, "output/refresh-reports");
  const reports = [], outcomes = {};
  for (const name of await readdir(reportsDir)) {
    const value = json(await readFile(join(reportsDir, name), "utf8"));
    if (name.endsWith(".steps.json")) Object.assign(outcomes, value);
    else reports.push(value);
  }
  if (!Object.keys(outcomes).length) throw Error("Missing collection outcomes");
  const next = await load(dir);
  const result = mergeSnapshots(await load("."), next, reports, outcomes);
  const { data, prices: market, history } = next;
  const financials = formatDataJs(data);
  const coverage = buildCoverage(data, history);
  const serialize = value => JSON.stringify(value, null, 2) + "\n";
  await writeFile("data.js", financials);
  await writeFile("price-data.js", "window.STOCK_PRICE_SOURCE_DATA = " + JSON.stringify(market, null, 2) + ";\n");
  await writeFile("data/cash-flow-history.json", serialize(history));
  await writeFile("data/cash-flow-coverage.json", serialize(coverage));
  const summary = result.notes.join("\n") || "No companies held";
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary + "\n");
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, "incomplete=" + result.incomplete + "\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv[2]);
