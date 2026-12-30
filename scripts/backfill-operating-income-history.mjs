#!/usr/bin/env node

import { readFile, writeFile } from "node:fs/promises";
import { COMPANY_OFFICIAL_QUARTERLY_OVERRIDES } from "./auto-refresh-data.mjs";
import process from "node:process";
import { historicalValues } from "./verified-history.mjs";
import { recomputeDerivedMetrics } from "./refresh-validation.mjs";
import { applyHistoricalCorrections, correctNativeBackfill, reportedQuarter } from "./historical-corrections.mjs";
import registry from "../company-registry.js";

const DATA_JS_PATH = new URL("../data.js", import.meta.url);
const PRICE_DATA_JS_PATH = new URL("../price-data.js", import.meta.url);
const AUDIT_PATH = new URL("../data/operating-income-history.json", import.meta.url);
const SOURCE_CACHE_PATH = new URL("../data/operating-income-source.json", import.meta.url);
const EARLIEST_PERIOD = "2005Q1";
const COMPANY_SOURCES = registry.COMPANY_SOURCES;
const NATIVE_PATH = new URL("../data/historical-sec-backfill.json", import.meta.url);

function parseArgs(argv) {
  const options = { dryRun: false, companyIds: null, importBrowserCache: false };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === "--dry-run") {
      options.dryRun = true;
      continue;
    }
    if (token === "--company") {
      const value = argv[index + 1];
      if (!value) throw new Error("--company 需要公司 id 或 ticker");
      index += 1;
      options.companyIds = new Set(
        value.split(",").map((item) => item.trim().toLowerCase()).filter(Boolean),
      );
      continue;
    }
    if (token === "--import-browser-cache") {
      options.importBrowserCache = true;
      continue;
    }
    if (token === "--help" || token === "-h") {
      console.log(
        "用法：node scripts/backfill-operating-income-history.mjs [--dry-run] [--company apple,msft] [--import-browser-cache]",
      );
      process.exit(0);
    }
    throw new Error(`未知参数：${token}`);
  }
  return options;
}

function parseAssignedJson(rawText, prefix) {
  const start = rawText.indexOf(prefix);
  if (start < 0) throw new Error(`未找到 ${prefix}`);
  return JSON.parse(rawText.slice(start + prefix.length).trim().replace(/;\s*$/, ""));
}

function formatDataJs(data) {
  return `window.FINANCIAL_SOURCE_DATA = ${JSON.stringify(data, null, 2)};\n`;
}

function parsePeriod(period) {
  const match = /^(\d{4})Q([1-4])$/.exec(String(period || ""));
  if (!match) return null;
  return { year: Number(match[1]), quarter: Number(match[2]) };
}

function comparePeriods(left, right) {
  const a = parsePeriod(left);
  const b = parsePeriod(right);
  if (!a || !b) return String(left).localeCompare(String(right));
  return a.year === b.year ? a.quarter - b.quarter : a.year - b.year;
}

function shiftPeriod(period, quarterDelta) {
  const parsed = parsePeriod(period);
  if (!parsed) return null;
  const ordinal = parsed.year * 4 + parsed.quarter - 1 + quarterDelta;
  return `${Math.floor(ordinal / 4)}Q${(ordinal % 4) + 1}`;
}

function periodsBetween(startPeriod, endPeriod) {
  const periods = [];
  for (let period = startPeriod; comparePeriods(period, endPeriod) <= 0; period = shiftPeriod(period, 1)) {
    periods.push(period);
  }
  return periods;
}

function calendarQuarterFromDate(dateKey) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ""));
  if (!match) return null;
  let year = Number(match[1]);
  let month = Number(match[2]);
  const day = Number(match[3]);
  if ([1, 4, 7, 10].includes(month) && day >= 1 && day <= 7) {
    month -= 1;
    if (month === 0) {
      month = 12;
      year -= 1;
    }
  }
  return `${year}Q${Math.floor((month - 1) / 3) + 1}`;
}

function laterPeriod(...periods) {
  return periods
    .filter((period) => parsePeriod(period))
    .sort(comparePeriods)
    .at(-1) || null;
}

function lastFinitePeriod(series) {
  return Object.entries(series || {})
    .filter(([, value]) => Number.isFinite(value))
    .map(([period]) => period)
    .sort(comparePeriods)
    .at(-1) || null;
}

function parseCachedQuarterly(rows) {
  const quarterly = new Map();
  (rows || []).forEach((row) => {
    const period = calendarQuarterFromDate(row?.date);
    const value = row?.v2;
    if (!period || !Number.isFinite(value)) return;
    quarterly.set(period, Math.round(value * 1e9));
  });
  return quarterly;
}

async function loadSourceCache() {
  try {
    return JSON.parse(await readFile(SOURCE_CACHE_PATH, "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
}

async function importBrowserSourceCache(dryRun) {
  const [quarterlyRaw, ttmRaw] = await Promise.all([
    readFile("/tmp/macro-quarterly-browser.json", "utf8"),
    readFile("/tmp/macro-ttm-browser.json", "utf8"),
  ]);
  const quarterly = JSON.parse(quarterlyRaw);
  const ttm = JSON.parse(ttmRaw);
  const companies = {};
  COMPANY_SOURCES.forEach((company) => {
    companies[company.id] = {
      ticker: company.ticker,
      quarterly: quarterly[company.id] || [],
      ttm: ttm[company.id] || [],
    };
  });
  const sourceCache = {
    generatedAt: new Date().toISOString(),
    source: "Macrotrends operating-income quarterly chart and operating-margin historical table",
    units: "USD; quarterly chart values are USD billions; TTM table values retain their published unit suffix",
    companies,
  };
  if (!dryRun) await writeFile(SOURCE_CACHE_PATH, `${JSON.stringify(sourceCache, null, 2)}\n`, "utf8");
  return sourceCache;
}

function getListingPeriod(priceCompany, minPeriod) {
  const firstDate = Object.keys(priceCompany?.daily || {}).sort()[0];
  const pricePeriod = calendarQuarterFromDate(firstDate);
  return laterPeriod(EARLIEST_PERIOD, pricePeriod, minPeriod);
}

function selectCompanies(options) {
  if (!options.companyIds) return COMPANY_SOURCES;
  const selected = COMPANY_SOURCES.filter((company) => (
    options.companyIds.has(company.id) ||
    options.companyIds.has(company.ticker.toLowerCase())
  ));
  if (selected.length === 0) throw new Error("没有匹配到公司");
  return selected;
}

async function run() {
  const options = parseArgs(process.argv.slice(2));
  const [dataRaw, priceRaw] = await Promise.all([
    readFile(DATA_JS_PATH, "utf8"),
    readFile(PRICE_DATA_JS_PATH, "utf8"),
  ]);
  const data = parseAssignedJson(dataRaw, "window.FINANCIAL_SOURCE_DATA =");
  const priceData = parseAssignedJson(priceRaw, "window.STOCK_PRICE_SOURCE_DATA =");
  const selectedCompanies = selectCompanies(options);
  const sourceCache = options.importBrowserCache
    ? await importBrowserSourceCache(options.dryRun)
    : await loadSourceCache();
  const previous = await readFile(AUDIT_PATH, "utf8").then(JSON.parse).catch(error => {
    if (error.code === "ENOENT") return {};
    throw error;
  });
  const audit = {
    generatedAt: previous.generatedAt,
    source: "Issuer financial statements, SEC filings, and archived direct quarterly observations",
    methodology: "Use quarterly amounts, explicit statement subtotals or fiscal-year amounts less matching year-to-date results. Unverified quarters stay empty. See data/verified-history.json for the original statements, amounts and dates.",
    earliestRequiredPeriod: EARLIEST_PERIOD,
    companies: options.companyIds ? structuredClone(previous.companies ?? {}) : {},
  };
  const nativeRaw = await readFile(NATIVE_PATH, "utf8");
  const native = JSON.parse(nativeRaw);
  let remainingGaps = 0;
  for (const company of selectedCompanies) {
    const { id, ticker } = company;
    const c = data.companies[id];
    if (!c) throw Error("Missing company " + id);
    const listingPeriod = getListingPeriod(priceData.companies?.[id], company.minPeriod);
    const latestFinancialPeriod = laterPeriod(lastFinitePeriod(c.revenue), lastFinitePeriod(c.earnings));
    if (!listingPeriod || !latestFinancialPeriod) throw Error("Missing financial range " + id);

    applyHistoricalCorrections(data, [id]);
    correctNativeBackfill(id, native.companies[id]);
    recomputeDerivedMetrics(c);
    const directPeriods = [], preservedPeriods = [], missingPeriods = [], officialQuarterlySources = {};
    const archived = ["iren", "chronoscale", "spacex"].includes(id)
      ? new Map() : parseCachedQuarterly(sourceCache?.companies?.[id]?.quarterly);
    c.operatingIncome ??= {};
    for (const p of periodsBetween(listingPeriod, latestFinancialPeriod)) {
      const verified = historicalValues(id, p);
      const manual = reportedQuarter(id, p)?.operatingIncome;
      const official = COMPANY_OFFICIAL_QUARTERLY_OVERRIDES[id]?.[p]?.operatingIncome;
      const locked = Object.hasOwn(verified, "operatingIncome");
      const primary = locked ? verified.operatingIncome : Number.isFinite(manual) ? manual : official;
      if (Number.isFinite(primary)) {
        c.operatingIncome[p] = primary;
        directPeriods.push(p);
        officialQuarterlySources[p] = { operatingIncome: primary };
        if (locked || Number.isFinite(manual)) {
          officialQuarterlySources[p].source = locked ? "data/verified-history.json" : "data/historical-corrections.json";
        }
      } else if (Number.isFinite(c.operatingIncome[p])) {
        (archived.get(p) === c.operatingIncome[p] ? directPeriods : preservedPeriods).push(p);
      } else if (!locked && archived.has(p)) {
        c.operatingIncome[p] = archived.get(p);
        directPeriods.push(p);
      } else {
        missingPeriods.push(p);
      }
    }
    for (const field of ["reportDates", "releaseDates", "periodEndDates"]) {
      if (c[field]) c[field] = Object.fromEntries(Object.entries(c[field]).sort(([a], [b]) => a.localeCompare(b)));
    }
    remainingGaps += missingPeriods.length;
    audit.companies[id] = {
      ticker, listingPeriod, latestFinancialPeriod, directPeriods, preservedPeriods, missingPeriods,
      ...(Object.keys(officialQuarterlySources).length ? { officialQuarterlySources } : {}),
    };
  }
  data.meta.source = "SEC Company Facts + issuer statements and earnings releases + StockAnalysis + Macrotrends direct quarters + FRED";
  data.meta.operatingIncomeHistory = {
    earliestRequiredPeriod: EARLIEST_PERIOD, methodology: audit.methodology,
    auditFile: "data/operating-income-history.json", sources: "data/verified-history.json",
  };
  const nativeText = JSON.stringify(native, null, 2) + "\n";
  const modified = JSON.stringify(audit) !== JSON.stringify(previous) ||
    dataRaw !== formatDataJs(data) || nativeRaw !== nativeText;
  console.log("核对 " + selectedCompanies.length + " 家公司，留空 " + remainingGaps + " 季，" +
    (modified ? "存在变更" : "没有变更"));
  if (options.dryRun || !modified) return;
  audit.generatedAt = data.meta.generatedAt = new Date().toISOString();
  await Promise.all([
    writeFile(DATA_JS_PATH, formatDataJs(data), "utf8"),
    writeFile(AUDIT_PATH, JSON.stringify(audit, null, 2) + "\n", "utf8"),
    ...(nativeRaw === nativeText ? [] : [writeFile(NATIVE_PATH, nativeText, "utf8")]),
  ]);
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
