import { readFileSync } from "node:fs";

const history = JSON.parse(readFileSync(new URL("../data/verified-history.json", import.meta.url), "utf8"));
const covered = (ranges, p) => ranges?.some(([start, end]) => p >= start && p <= end) ?? false;

// Coverage is specific to each field. Keep issuer releases and regulator
// receipt dates separate. Absence in the reviewed scope must survive provider re-imports.
export function historicalValues(id, period) {
  const record = history.companies[id];
  if (!record) return {};
  const row = record.quarters[period];
  const values = {};
  if (row?.end) values.periodEndDates = row.end;
  if (covered(record.operatingScope, period)) values.operatingIncome = row?.operatingIncome ?? null;
  if (covered(record.filingScope, period)) values.reportDates = row?.filingDate ?? null;
  if (row?.releaseDate) values.releaseDates = row.releaseDate;
  const statement = row?.statement;
  if (statement) {
    const { usdPerUnit, revenue, earnings, grossProfit } = statement;
    if (!Number.isFinite(usdPerUnit) || usdPerUnit <= 0) throw Error("Missing exchange rate " + id + " " + period);
    if (Number.isFinite(revenue)) values.revenue = Math.round(revenue * usdPerUnit);
    if (Number.isFinite(earnings)) values.earnings = Math.round(earnings * usdPerUnit);
    if (Number.isFinite(grossProfit) && revenue > 0) values.grossMargin = grossProfit / revenue * 100;
  }
  return values;
}

export function restoreNativeStatement(id, backfill) {
  if (!backfill?.rows) return;
  const existing = new Set(backfill.rows.map(row => row.period));
  for (const [period, row] of Object.entries(history.companies[id]?.quarters ?? {})) {
    if (row.statement && !existing.has(period)) backfill.rows.push({ period });
  }
  if (backfill.rows.length > existing.size) backfill.rows.sort((a, b) => a.period.localeCompare(b.period));
  for (const row of backfill.rows) {
    const verified = history.companies[id]?.quarters[row.period];
    if (!verified) continue;
    if (verified.end) row.dateKey = verified.end;
    const s = verified.statement;
    if (!s) continue;
    if (backfill.reportingCurrency !== s.currency) throw Error("Unexpected reporting currency for " + id);
    if (Number.isFinite(s.revenue)) row.revenue = s.revenue;
    if (Number.isFinite(s.earnings)) row.netIncome = s.earnings;
    if (Number.isFinite(s.grossProfit)) row.grossProfit = s.grossProfit;
    if (row.revenue > 0 && Number.isFinite(row.grossProfit)) row.grossMarginPct = row.grossProfit / row.revenue * 100;
  }
}

function visit(id, company, handle) {
  if (!history.companies[id]) return;
  const periods = new Set(["revenue", "operatingIncome", "reportDates"].flatMap(k => Object.keys(company[k] ?? {})));
  for (const p of periods) {
    for (const [field, value] of Object.entries(historicalValues(id, p))) {
      if (field === "reportDates" && value === null && company[field]?.[p] == null) continue;
      if (company[field]?.[p] !== value) handle(field, p, value);
    }
  }
}

export function applyVerifiedHistory(id, company) {
  let changed = false;
  if (Object.hasOwn(company, "operatingIncomeReconstructed")) {
    delete company.operatingIncomeReconstructed;
    changed = true;
  }
  visit(id, company, (field, p, value) => {
    if (field === "reportDates" && value === null) delete company[field][p];
    else (company[field] ??= {})[p] = value;
    changed = true;
  });
  return changed;
}

export function historyIssues(id, company, previous) {
  const issues = [];
  if ("operatingIncomeReconstructed" in company) issues.push("Legacy operating-income estimate");
  visit(id, company, (field, p) => issues.push(p + " " + field + " conflicts with primary statement"));
  if (previous) {
    for (const p of Object.keys(previous.revenue ?? {})) {
      if (!Object.hasOwn(company.revenue ?? {}, p) && Object.keys(historicalValues(id, p)).length) {
        issues.push(p + " audited quarter removed");
      }
    }
  }
  return issues;
}
