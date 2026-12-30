#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";
import { inEarningsWindow } from './earnings-windows.mjs';
import { ConversionError, releaseScale, usdRows, validDate, writeRefreshReport } from "./refresh-validation.mjs";
import { HISTORICAL_CIKS, buildCoverage } from "./cash-flow-history.mjs";
import {
  COMPANY_SOURCES, parseDataJs, formatDataJs, fetchSecQuarterlyHistory, validateCompanyUpdates,
  convertSecHistoryRowsToUsd, extractFinancialCurrency, parseStringArray,
  parseNumberArray, extractArrayRaw, toQuarterLabel,
  loadPublishedCompanyQuarters, loadCuratedQuarterlyDataset,
} from "./auto-refresh-data.mjs";

const execFileAsync = promisify(execFile);
const DATA_PATH = new URL("../data.js", import.meta.url);
const HISTORY_PATH = new URL("../data/cash-flow-history.json", import.meta.url);
const METRICS = ["operatingCashFlow", "capex", "freeCashFlow"];

export function extractCashFlowRows(html) {
  // Read only the cash-flow statement's data block, never table formatting or TTM.
  const marker = html.indexOf("ncfo:[");
  const start = html.lastIndexOf("data:{", marker);
  const end = html.indexOf("}", marker);
  const block = html.match(/financialData:\{([\s\S]*?)\},map:\[/)?.[1]
    ?? (marker >= 0 && start >= 0 && end > marker ? html.slice(start + 6, end) : null);
  if (!block) throw new Error("Cash-flow statement data block is missing");
  const dates = parseStringArray(extractArrayRaw(block, "datekey"));
  const ocf = parseNumberArray(extractArrayRaw(block, "ncfo"));
  const capex = /\bcapex:\[/.test(block) ? parseNumberArray(extractArrayRaw(block, "capex")) : [];
  return dates.flatMap((dateKey, index) => {
    const period = toQuarterLabel(dateKey);
    if (!period) return [];
    return [{ period, dateKey,
      operatingCashFlow: ocf[index] ?? null,
      // Provider uses signed cash outflows; the dashboard displays positive spend.
      capex: Number.isFinite(capex[index]) ? -capex[index] : null,
    }];
  });
}

export function applyCashFlowRows(company, rows, { source, minPeriod, periods, provenance = {}, fillMissing = false }) {
  for (const metric of METRICS) company[metric] ??= {};
  company.forecastFlags ??= {};
  for (const row of rows) {
    if (row.quarantineCapex && periods.has(row.period)) {
      company.capex[row.period] = null;
      (provenance[row.period] ??= {}).capex = {
        source: row.source ?? source, periodEnd: row.dateKey, method: row.method,
        basis: row.basis, reconciliation: row.reconciliation?.capex, supportingSources: row.supportingSources,
      };
      continue;
    }
    if (row.exclude) {
      for (const metric of METRICS) company[metric][row.period] = null;
      delete provenance[row.period];
      continue;
    }
    if (!periods.has(row.period) || (minPeriod && row.period < minPeriod)) continue;
    // SEC fields must describe the same reporting period before deriving FCF.
    for (const metric of ["operatingCashFlow", "capex"]) {
      const value = row[metric];
      if (!Number.isFinite(value) || (fillMissing && Number.isFinite(company[metric][row.period]))) continue;
      company[metric][row.period] = value;
      provenance[row.period] ??= {};
      const detail = row.cashFlowDetails?.[metric];
      provenance[row.period][metric] = { source, periodEnd: detail?.endDate ?? row.dateKey,
        method: detail?.method ?? row.method ?? "reported-quarter",
        ...(detail ? { concept: detail.concept, startDate: detail.startDate, filed: detail.filed,
          accession: detail.accession, nativeCurrency: detail.currency, nativeValue: detail.value, basis: detail.basis } : {}),
        ...(row.precision != null ? { precision: row.precision, periodEndPrecision: 'month' } : {}),
        ...(row.bases?.[metric] ? { basis: row.bases[metric] } : row.basis ? { basis: row.basis } : {}),
        ...(row.reconciliation?.[metric] ? { reconciliation: row.reconciliation[metric] } : {}),
        ...(row.supportingSources ? { supportingSources: row.supportingSources } : {}),
      };
    }
  }
  for (const period of periods) {
    const ocf = company.operatingCashFlow[period];
    const capex = company.capex[period];
    const dates = provenance[period];
    const samePeriod = !dates?.operatingCashFlow || !dates?.capex
      || dates.operatingCashFlow.periodEnd === dates.capex.periodEnd
      || ((dates.operatingCashFlow.periodEndPrecision === 'month' || dates.capex.periodEndPrecision === 'month')
        && Math.abs(Date.parse(dates.operatingCashFlow.periodEnd) - Date.parse(dates.capex.periodEnd)) <= 7 * 86400000);
    company.freeCashFlow[period] = Number.isFinite(ocf) && Number.isFinite(capex) && samePeriod ? ocf - capex : null;
    for (const metric of METRICS) company[metric][period] ??= null;
  }
  for (const metric of METRICS) {
    company[metric] = Object.fromEntries(Object.entries(company[metric]).sort(([a], [b]) => a.localeCompare(b)));
    company.forecastFlags[metric] = [];
  }
  return provenance;
}

async function fetchCashFlow(company) {
  const url = `https://stockanalysis.com/stocks/${company.slug}/financials/cash-flow-statement/?p=quarterly`;
  const { stdout } = await execFileAsync("curl", ["-L", "-sS", "--fail", "--compressed",
    "--connect-timeout", "10", "--max-time", "30", "--retry", "1",
    "-A", "Tech-Analysis/1.0 (+https://github.com/coattail/tech-analysis)", url], { maxBuffer: 5 * 1024 * 1024 });
  const currency = extractFinancialCurrency(stdout);
  const rows = await usdRows(extractCashFlowRows(stdout), currency, convertSecHistoryRowsToUsd);
  return { rows, source: url, currency };
}

export function applyReleaseCashFlow(company, release, periods, provenance) {
  const entry = release?.entry;
  const period = release?.quarter;
  if (!entry || !validDate(entry.periodEnd) || toQuarterLabel(entry.periodEnd) !== period || company.periodEndDates?.[period] !== entry.periodEnd
    || !entry.statementFilingDate || entry.statementFilingDate !== company.reportDates?.[period]
    || entry.statementSpanQuarters > 1 || entry.statementValueMode === "cumulative") return 0;
  const scale = releaseScale(entry);
  if (!Number.isFinite(scale) || scale <= 0) return 0;

  let written = 0;
  for (const [metric, field] of [["operatingCashFlow", "operatingCashFlowBn"], ["capex", "capexBn"]]) {
    const value = entry[field];
    const source = entry.supplementalFieldSources?.[field] ?? entry.statementSourceUrl;
    if (!source || !Number.isFinite(value) || (metric === "capex" && value < 0)
      || (provenance[period]?.[metric]?.filed ?? "") > entry.statementFilingDate) continue;
    applyCashFlowRows(company, [{
      period, dateKey: entry.periodEnd, [metric]: Math.round(value * scale * 1e9),
      method: "earnings-release", basis: "reported-quarter",
    }], { source, periods, provenance });
    if (provenance[period]?.[metric]?.source === source) {
      provenance[period][metric].filed = entry.statementFilingDate;
      written += 1;
    }
  }
  return written;
}

export async function refreshCashFlow(data, {
  companyIds = null, stockAnalysisOnly = false, secOnly = false, releases = new Map(),
} = {}) {
  let history;
  try { history = JSON.parse(await readFile(HISTORY_PATH, "utf8")); }
  catch (error) { if (error.code !== "ENOENT") throw error; history = { companies: {} }; }
  let supplemental;
  try { supplemental = JSON.parse(await readFile(new URL("../data/cash-flow-supplemental.json", import.meta.url), "utf8")); }
  catch (error) { if (error.code !== 'ENOENT') throw error; supplemental = { companies: {} }; }
  const overrides = JSON.parse(await readFile(new URL("../data/cash-flow-overrides.json", import.meta.url), "utf8"));
  const periods = new Set(data.periods);
  const selected = COMPANY_SOURCES.filter(c => companyIds ? companyIds.has(c.id) : inEarningsWindow(data.companies?.[c.id]));
  const failures = [];
  const issues = [];
  for (const company of selected) {
    const before = data.companies[company.id] ?? {};
    const target = structuredClone(before);
    const record = structuredClone(history.companies[company.id] ?? { points: {} });
    const invalid = [];
    for (const row of supplemental.companies[company.id]?.rows ?? []) {
      applyCashFlowRows(target, [row], { source: row.source, periods, minPeriod: company.minPeriod, provenance: record.points, fillMissing: true });
    }
    const errors = [];
    let fetched = 0;
    // Provider backfills recent quarters; SEC replaces them with primary facts where available.
    if (!secOnly) try {
      const result = await fetchCashFlow(company);
      const rows = result.rows.map(row => ({ ...row, ...Object.fromEntries(
        ["operatingCashFlow", "capex"].filter(metric => record.points[row.period]?.[metric]?.method === "earnings-release"
          && Number.isFinite(target[metric]?.[row.period])).map(metric => [metric, null]),
      ) }));
      applyCashFlowRows(target, rows, { source: result.source, periods, minPeriod: company.minPeriod, provenance: record.points });
      record.reportingCurrency = result.currency;
      fetched += result.rows.filter(r => Number.isFinite(r.operatingCashFlow)).length;
    } catch (error) {
      (error instanceof ConversionError ? invalid : errors).push(`StockAnalysis: ${error.message}`);
    }
    if (!stockAnalysisOnly) {
      try {
        for (const cik of [...(HISTORICAL_CIKS[company.id] ?? []), null]) {
        const sec = await fetchSecQuarterlyHistory({ ...company, ...(cik ? { cik } : {}), ...(company.id === "chronoscale" ? { cashFlowPeriodEndDates: target.periodEndDates } : {}) });
        if (sec?.rows?.length) {
          const rows = await usdRows(sec.rows, sec.reportingCurrency, convertSecHistoryRowsToUsd);
          applyCashFlowRows(target, rows, { source: `https://data.sec.gov/api/xbrl/companyfacts/CIK${String(sec.cik).padStart(10, "0")}.json`, periods, minPeriod: company.minPeriod, provenance: record.points });
          fetched += rows.filter(r => Number.isFinite(r.operatingCashFlow)).length;
        }
        }
      } catch (error) {
        (error instanceof ConversionError ? invalid : errors).push(`SEC: ${error.message}`);
      }
    }
    for (const row of overrides.companies[company.id] ?? []) {
      applyCashFlowRows(target, [row], { source: row.source, periods, minPeriod: company.minPeriod, provenance: record.points });
    }
    if (company.id === "palantir") {
      const published = await loadPublishedCompanyQuarters({}, "palantir");
      const local = (await loadCuratedQuarterlyDataset()).get("PLTR");
      for (const official of [local, published]) {
        for (const period of official?.quarters ?? []) {
          const entry = official.financials[period];
          const scale = releaseScale(entry);
          if (!scale || ![entry?.operatingCashFlowBn, entry?.capexBn].every(Number.isFinite) || entry.capexBn < 0
              || !validDate(entry.periodEnd) || toQuarterLabel(entry.periodEnd) !== period
              || entry.statementSpanQuarters > 1 || entry.statementValueMode === "cumulative") continue;
          applyCashFlowRows(target, [{ period, dateKey: entry.periodEnd,
            operatingCashFlow: Math.round(entry.operatingCashFlowBn * scale * 1e9), capex: Math.round(entry.capexBn * scale * 1e9),
          }], { source: entry.statementSourceUrl, periods, provenance: record.points });
          fetched += 1;
        }
      }
    }
    fetched += applyReleaseCashFlow(target, releases.get(company.id), periods, record.points);
    applyCashFlowRows(target, [], { source: "", periods, provenance: record.points });
    record.coverage = Object.fromEntries(METRICS.map(metric => {
      const keys = Object.keys(target[metric]).filter(p => Number.isFinite(target[metric][p])).sort();
      return [metric, { count: keys.length, first: keys[0] ?? null, last: keys.at(-1) ?? null }];
    }));
    if (!fetched && (!secOnly || !Object.values(record.coverage).some(c => c.count > 0))) {
      invalid.push(errors.join("; ") || "No fresh cash-flow data");
    }
    invalid.push(...validateCompanyUpdates(target, before));
    if (invalid.length) {
      failures.push(company.id);
      issues.push({ companyId: company.id, message: invalid.join("; ") });
      console.error(company.ticker + ": " + invalid.join("; "));
      continue;
    }
    data.companies[company.id] = target;
    history.companies[company.id] = record;
    console.log(`${company.ticker}: OCF ${record.coverage.operatingCashFlow.count}, CapEx ${record.coverage.capex.count}, FCF ${record.coverage.freeCashFlow.count}${errors.length ? ` (${errors.join("; ")})` : ""}`);
  }
  history.definition = { secQuarterMethod: "Direct quarterly facts or differences of cumulative facts with the same fiscal start; zero differences retained", fxMethod: "Primary non-USD facts use quarterly average FX; published historical supplements retain source USD conversion", currency: "USD", periodicity: "quarterly", capex: "Cash capital spending on property, plant, equipment and disclosed capitalized software/intangibles; positive spending; excludes business acquisitions and noncash financing leases; provider classifications may differ", freeCashFlow: "operatingCashFlow - capex", missing: "null; annual and TTM require four complete quarters" };
  return { history, failures, issues, accepted: selected.length - failures.length, checkedCompanies: selected.map(c => c.id) };
}

async function run() {
  const args = process.argv.slice(2);
  if (args.includes("--help")) { console.log("node scripts/auto-refresh-cash-flow.mjs [--dry-run] [--company id,ticker] [--stockanalysis-only] [--sec-only]"); return; }
  const index = args.indexOf("--company");
  const tokens = index >= 0 ? new Set((args[index + 1] ?? "").toLowerCase().split(",")) : null;
  const companyIds = tokens ? new Set(COMPANY_SOURCES.filter(c => [c.id, c.ticker.toLowerCase(), c.slug].some(v => tokens.has(v))).map(c => c.id)) : null;
  if (companyIds?.size === 0) throw new Error("No companies matched --company");
  const data = parseDataJs(await readFile(DATA_PATH, "utf8"));
  const reportIndex = args.indexOf("--earnings-report");
  const report = reportIndex < 0 ? null : JSON.parse(await readFile(args[reportIndex + 1], "utf8"));
  const releases = new Map(report?.report.map(check => [check.companyId, check.release]));
  const result = await refreshCashFlow(data, {
    companyIds, stockAnalysisOnly: args.includes("--stockanalysis-only"), secOnly: args.includes("--sec-only"), releases,
  });
  await writeRefreshReport("cashflow", result.issues, { checkedCompanies: result.checkedCompanies });
  if (result.failures.length) process.exitCode = 1;
  if (!result.accepted) return;
  if (args.includes("--dry-run")) return;
  const content = formatDataJs(data);
  if (content !== await readFile(DATA_PATH, "utf8")) {
    data.meta.generatedAt = new Date().toISOString();
    await writeFile(DATA_PATH, formatDataJs(data));
  }
  const coverage = buildCoverage(data, result.history);
  await writeFile(HISTORY_PATH, `${JSON.stringify(result.history, null, 2)}\n`);
  await writeFile(new URL("../data/cash-flow-coverage.json", import.meta.url), `${JSON.stringify(coverage, null, 2)}\n`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) run().catch(error => {
  console.error(error.message); process.exitCode = 1;
});
