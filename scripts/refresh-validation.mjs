// Conversion must succeed before native amounts can enter a USD series.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import registry from "../company-registry.js";

export async function writeRefreshReport(stage, issues = [], extra = {}) {
  const directory = process.env.REFRESH_REPORT_DIR;
  if (!directory) return;
  await mkdir(directory, { recursive: true });
  const failedCompanies = [...new Set(issues.map(issue => issue.companyId))];
  const report = { stage, failedCompanies, issues, ...extra };
  await writeFile(join(directory, stage + "-" + randomUUID() + ".json"), JSON.stringify(report, null, 2) + "\n");
}

export class ConversionError extends Error {}

export function validDate(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

export async function usdRows(rows, currency, convert) {
  if (currency === "USD" || !rows.length) return rows;
  try {
    if (!currency || currency === "UNKNOWN") throw Error("missing statement currency");
    if (rows.some(row => !validDate(row.dateKey) || registry.toQuarterLabel(row.dateKey) !== row.period)) {
      throw Error("invalid reporting date or quarter");
    }
    const result = await convert(rows, currency);
    if (!result?.rows || result.rows.length !== rows.length) throw Error("missing conversion");
    for (const [index, row] of result.rows.entries()) {
      const native = rows[index];
      if (row.period !== native.period || row.dateKey !== native.dateKey) throw Error("conversion period mismatch");
      for (const field of ["revenue", "netIncome", "operatingIncome", "netAssets", "equity", "operatingCashFlow", "capex"]) {
        if (Number.isFinite(native[field]) && !Number.isFinite(row[field])) throw Error("missing converted " + field);
      }
    }
    return result.rows;
  } catch (error) {
    throw new ConversionError(currency + " → USD: " + error.message, { cause: error });
  }
}

export function releaseScale(entry) {
  if (!entry || entry.forecast || entry.isForecast || entry.isEstimate ||
      entry.statementSpanQuarters > 1 || entry.statementValueMode === "cumulative") return null;
  if (entry?.statementCurrency === "USD") return 1;
  if (/^[A-Z]{3}$/.test(entry?.statementCurrency) && entry.displayCurrency === "USD" &&
      Number.isFinite(entry.displayScaleFactor) && entry.displayScaleFactor > 0) return entry.displayScaleFactor;
  return null;
}

const finite = Number.isFinite;
const keys = series => Object.keys(series ?? {});
const priorYear = p => (Number(p.slice(0, 4)) - 1) + p.slice(4);

function derived(company, quarter) {
  const previous = priorYear(quarter);
  const current = company.revenue?.[quarter], base = company.revenue?.[previous];
  const income = company.earnings?.[quarter], assets = company.netAssets?.[quarter];
  const flag = (key, p) => company.forecastFlags?.[key]?.includes(p);
  const growth = finite(current) && finite(base) && base !== 0 ? (current - base) / Math.abs(base) * 100 : null;
  const roe = finite(income) && finite(assets) && assets !== 0 ? income / assets * 100 : null;
  return {
    revenueGrowth: [growth, finite(growth) && Boolean(flag("revenue", quarter) || flag("revenue", previous))],
    roe: [roe, finite(roe) && Boolean(flag("netIncome", quarter) || flag("netAssets", quarter))],
  };
}

// Work from final, retained amounts (including the prior-year comparison base).
export function recomputeDerivedMetrics(company, selected = null) {
  const periods = selected ?? new Set(["revenue", "earnings", "netAssets", "roe", "revenueGrowth"].flatMap(key => keys(company[key])));
  const flags = company.forecastFlags ??= {};
  const next = { roe: new Set(flags.roe), revenueGrowth: new Set(flags.revenueGrowth) };
  for (const period of periods) {
    for (const [key, [value, forecast]] of Object.entries(derived(company, period))) {
      if (value !== null || Object.hasOwn(company[key] ?? {}, period)) (company[key] ??= {})[period] = value;
      if (forecast) next[key].add(period);
      else next[key].delete(period);
    }
  }
  for (const [key, set] of Object.entries(next)) {
    if (flags[key] || set.size) flags[key] = [...set].sort();
  }
}

export function derivedIssues(company, quarter) {
  const issues = [];
  for (const [key, [expected, forecast]] of Object.entries(derived(company, quarter))) {
    const value = company[key]?.[quarter] ?? null;
    if (value !== expected && !(finite(expected) && finite(value) && Math.abs(value - expected) < 1e-6)) {
      issues.push(quarter + " " + key + " does not reconcile");
    }
    if (Boolean(company.forecastFlags?.[key]?.includes(quarter)) !== forecast) {
      issues.push(quarter + " " + key + " forecast does not match its inputs");
    }
  }
  return issues;
}
