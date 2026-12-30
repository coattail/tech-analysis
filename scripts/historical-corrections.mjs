import { historicalValues, applyVerifiedHistory, restoreNativeStatement } from "./verified-history.mjs";
import { readFileSync } from "node:fs";

// Apply primary statements after provider imports. Raw backfills keep their
// original reporting currency. Browser data is USD, rounded only after FX.
const corrections = JSON.parse(readFileSync(new URL("../data/historical-corrections.json", import.meta.url), "utf8"));
const finite = Number.isFinite;
const metrics = ["revenue", "earnings", "operatingIncome"];
const entries = Object.entries;

export function reportedQuarter(id, period) {
  const row = corrections.companies[id]?.[period];
  if (!row) return;
  const source = corrections.sources[row.source];
  const rate = source.currency === "USD" ? 1 : row.usdPerUnit;
  if (!finite(rate) || rate <= 0) throw Error("Missing historical FX for " + id + " " + period);
  const result = { periodEndDates: row.end };
  if (row.filed) result.reportDates = row.filed;
  for (const field of metrics) {
    if (finite(row[field])) result[field] = Math.round(row[field] * rate);
  }
  if (finite(row.grossProfit) && row.revenue > 0) result.grossMargin = row.grossProfit / row.revenue * 100;
  if (row.grossProfit === null) result.grossMargin = null;
  return result;
}

export function applyHistoricalCorrections(data, companyIds = Object.keys(data.companies)) {
  let changed = false;
  for (const id of companyIds) {
    const company = data.companies[id];
    if (!company) continue;
    const set = (key, period, value) => {
      if (company[key]?.[period] === value) return;
      (company[key] ??= {})[period] = value;
      changed = true;
    };
    for (const [period, row] of entries(corrections.companies[id] ?? {})) {
      if (!Object.hasOwn(company.revenue ?? {}, period)) continue;
      for (const [key, value] of entries(reportedQuarter(id, period))) set(key, period, value);
      // A later comparative filing is not evidence of the original filing date.
      const filed = company.reportDates?.[period];
      if (!row.filed && filed && !historicalValues(id, period).reportDates && (filed < row.end || Date.parse(filed) - Date.parse(row.end) > 180 * 86400000)) {
        delete company.reportDates[period];
        changed = true;
      }
      // Only replace P/E series known to be computed from year-end market cap.
      if (row.marketCapUsd) {
        const quarters = [1, 2, 3, 4].map(q => company.earnings?.[period.slice(0, 4) + "Q" + q]);
        if (!quarters.every(finite)) continue;
        const income = quarters.reduce((a, b) => a + b, 0);
        set("pe", period, income > 0 ? row.marketCapUsd / income : null);
      }
    }
    if (applyVerifiedHistory(id, company)) changed = true;
  }
  return changed;
}

export function correctNativeBackfill(id, backfill) {
  for (const row of backfill?.rows ?? []) {
    const source = corrections.companies[id]?.[row.period];
    if (!source) continue;
    if (backfill.reportingCurrency !== corrections.sources[source.source].currency) {
      throw Error("Unexpected historical currency for " + id);
    }
    row.dateKey = source.end;
    if (finite(source.revenue)) row.revenue = source.revenue;
    if (finite(source.earnings)) row.netIncome = source.earnings;
    if (source.grossProfit === null) row.grossProfit = row.grossMarginPct = null;
    if (finite(source.grossProfit)) row.grossProfit = source.grossProfit;
    if (row.revenue > 0 && finite(source.grossProfit)) row.grossMarginPct = row.grossProfit / row.revenue * 100;
  }
  restoreNativeStatement(id, backfill);
}
