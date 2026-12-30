#!/usr/bin/env node

import { readFile, writeFile } from "node:fs/promises";
import process from "node:process";
import registry from "../company-registry.js";
import { TSMC_OFFICIAL_QUARTERLY_OVERRIDES, COMPANY_OFFICIAL_QUARTERLY_OVERRIDES, COMPANY_OFFICIAL_HISTORICAL_BACKFILL_PERIODS } from "./official-statements.mjs";
import { applyHistoricalCorrections } from "./historical-corrections.mjs";
import { ConversionError, derivedIssues, recomputeDerivedMetrics, releaseScale, usdRows, validDate, writeRefreshReport } from "./refresh-validation.mjs";
import { pathToFileURL } from "node:url";
import { buildCashFlowFacts } from "./cash-flow-history.mjs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { inEarningsWindow } from './earnings-windows.mjs';

const DATA_JS_PATH = new URL("../data.js", import.meta.url);
const CURATED_EARNINGS_DATASET_PATH = new URL("../../earnings-image-studio/data/earnings-dataset.json", import.meta.url);
const HISTORICAL_SEC_BACKFILL_PATH = new URL("../data/historical-sec-backfill.json", import.meta.url);
const STOCK_ANALYSIS_BASE = "https://stockanalysis.com/stocks";
const COMPANIES_MARKET_CAP_BASE = "https://companiesmarketcap.com";
const SEC_COMPANY_TICKERS_URL = "https://www.sec.gov/files/company_tickers.json";
const SEC_COMPANYFACTS_BASE = "https://data.sec.gov/api/xbrl/companyfacts";
const execFileAsync = promisify(execFile);
const REQUEST_HEADERS = {
  "user-agent": "Tech-Analysis-AutoUpdater/1.0 (+https://github.com/coattail/tech-analysis)",
  accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "accept-language": "en-US,en;q=0.9",
  "cache-control": "no-cache",
};
const SEC_REQUEST_HEADERS = {
  "user-agent": process.env.SEC_USER_AGENT?.trim() || "Tech-Analysis/1.0 (+https://github.com/coattail/tech-analysis)",
  accept: "application/json,text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "accept-language": "en-US,en;q=0.9",
  "cache-control": "no-cache",
};

export const { COMPANY_SOURCES } = registry;
const { COMPANIES_MARKET_CAP_SLUGS, toQuarterLabel, toQuarterLabel: calendarQuarterFromDate } = registry;

const FORECAST_KEYS = ["revenue", "netIncome", "operatingIncome", "grossMargin", "pe", "roe", "revenueGrowth"];
const SEC_ALLOWED_FORMS = new Set(["10-Q", "10-K", "20-F", "6-K"]);
const SEC_FIELD_CONCEPTS = {
  operatingCashFlow: ["NetCashProvidedByUsedInOperatingActivities", "CashFlowsFromUsedInOperatingActivities"],
  capex: ["PaymentsToAcquirePropertyPlantAndEquipment", "PurchaseOfPropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets"],
  revenue: [
    "RevenueFromContractWithCustomerExcludingAssessedTax",
    "RevenueFromContractWithCustomerIncludingAssessedTax",
    "RevenueFromContractsWithCustomers",
    "TotalRevenue",
    "Revenues",
    "Revenue",
    "NetRevenues",
    "NetSales",
    "SalesRevenueNet",
    "OperatingRevenue",
    "OperatingRevenueNet",
    "RevenuesNetOfInterestExpense",
    "RevenuesNetOfInterestExpenseFullTaxEquivalentBasis",
    "SalesRevenueGoodsNet",
    "SalesRevenueServicesNet",
    "InterestRevenueExpenseNet",
  ],
  grossProfit: [
    "GrossProfit",
  ],
  costOfRevenue: [
    "CostOfRevenue",
    "CostOfGoodsAndServicesSold",
    "CostOfGoodsSold",
    "CostOfGoodsAndServiceExcludingDepreciationDepletionAndAmortization",
    "CostOfProducts",
    "CostOfSales",
    "CostOfRevenues",
    "CostOfProductsAndServices",
  ],
  netIncome: [
    "NetIncomeLoss",
    "ProfitLoss",
    "ProfitLossAttributableToOwnersOfParent",
    "NetIncomeLossAvailableToCommonStockholdersBasic",
  ],
  operatingIncome: [
    "OperatingIncomeLoss",
    "ProfitLossFromOperatingActivities",
  ],
  netAssets: [
    "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest",
    "StockholdersEquity",
    "PartnersCapitalIncludingPortionAttributableToNoncontrollingInterest",
    "PartnersCapital",
  ],
};
const FX_SERIES_CONFIG = {
  KRW: { seriesId: "DEXKOUS", quoteMode: "local_per_usd", label: "FRED DEXKOUS (KRW per USD)" },
  EUR: {
    seriesId: "DEXUSEU",
    quoteMode: "usd_per_local",
    label: "FRED DEXUSEU (USD per EUR)",
  },
  TWD: {
    seriesId: "DEXTAUS",
    quoteMode: "local_per_usd",
    label: "FRED DEXTAUS (TWD per USD)",
  },
};
const fxSeriesCache = new Map();
let secTickerMapCache = null;
let curatedQuarterlyDatasetCache = null;
let historicalSecBackfillCache = null;

function resolveCompanyId(token) {
  const normalized = String(token || "").trim().toLowerCase();
  if (!normalized) return null;

  for (const company of COMPANY_SOURCES) {
    if (normalized === company.id) return company.id;
    if (normalized === company.slug) return company.id;
    if (normalized === company.ticker.toLowerCase()) return company.id;
  }

  return null;
}

function normalizeTickerForSec(ticker) {
  return String(ticker || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

function parseArgs(argv) {
  const options = {
    dryRun: false,
    companyIds: null,
    operatingIncomeOnly: false,
    latestOnly: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === "--latest-only") {
      options.latestOnly = true;
      continue;
    }
    if (token === "--dry-run") {
      options.dryRun = true;
      continue;
    }

    if (token === "--operating-income-only") {
      options.operatingIncomeOnly = true;
      continue;
    }

    if (token === "--company") {
      const value = argv[index + 1];
      if (!value) {
        throw new Error("--company 需要传入公司 id，例如 --company nvidia");
      }
      index += 1;
      const ids = value
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
      if (!options.companyIds) options.companyIds = new Set();
      ids.forEach((id) => {
        const resolved = resolveCompanyId(id);
        if (!resolved) {
          throw new Error(`--company 参数无效：${id}`);
        }
        options.companyIds.add(resolved);
      });
      continue;
    }

    if (token === "--help" || token === "-h") {
      printHelp();
      process.exit(0);
    }

    throw new Error(`未知参数：${token}`);
  }

  return options;
}

function printHelp() {
  console.log(`用法：\n  node scripts/auto-refresh-data.mjs [--dry-run] [--operating-income-only] [--company nvidia,apple]\n\n参数：\n  --dry-run               仅输出更新结果，不写入 data.js\n  --operating-income-only 仅补齐营业利润，保持其他财务指标不变\n  --company               仅更新指定公司（可逗号分隔多个，支持 id/ticker/slug）\n  --help, -h              显示帮助`);
}

function parseDataJs(rawText) {
  const prefix = "window.FINANCIAL_SOURCE_DATA =";
  const start = rawText.indexOf(prefix);
  if (start < 0) {
    throw new Error("data.js 格式异常：未找到 window.FINANCIAL_SOURCE_DATA");
  }

  const jsonText = rawText.slice(start + prefix.length).trim().replace(/;\s*$/, "");
  return JSON.parse(jsonText);
}

async function fetchJsonWithCurl(url, headers = REQUEST_HEADERS, maxBuffer = 20 * 1024 * 1024) {
  const args = [
    "-L",
    "-sS",
    "--fail",
    "--compressed",
    "--retry",
    "3",
    "--retry-delay",
    "1",
    "--connect-timeout",
    "15",
    "--max-time",
    "45",
  ];

  Object.entries(headers || {}).forEach(([key, value]) => {
    args.push("-H", `${key.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`)}: ${value}`);
  });

  args.push(url);

  const { stdout } = await execFileAsync("curl", args, { maxBuffer });
  return JSON.parse(stdout);
}

async function loadCuratedQuarterlyDataset() {
  if (curatedQuarterlyDatasetCache) return curatedQuarterlyDatasetCache;

  const byTicker = new Map();

  let parsed;
  try {
    const raw = await readFile(CURATED_EARNINGS_DATASET_PATH, "utf8");
    parsed = JSON.parse(raw);
  } catch (error) {
    try {
      parsed = await fetchJsonWithCurl("https://raw.githubusercontent.com/coattail/Earnings-Image-Studio/main/data/earnings-dataset.json", undefined, 60 * 1024 * 1024);
    } catch (remoteError) {
      console.warn(`本地及已发布季度校验数据均不可用：${remoteError.message}`);
      curatedQuarterlyDatasetCache = byTicker;
      return byTicker;
    }
  }

  (parsed?.companies || []).forEach((company) => {
    const ticker = normalizeTickerForSec(company?.ticker);
    if (!ticker || !company?.financials || !Array.isArray(company?.quarters)) return;
    byTicker.set(ticker, company);
  });

  curatedQuarterlyDatasetCache = byTicker;
  return byTicker;
}

async function loadPublishedCompanyQuarters(companyData, companyId = "asml") {
  try {
    const payload = await fetchJsonWithCurl(
      `https://raw.githubusercontent.com/coattail/Earnings-Image-Studio/main/data/cache/${companyId}.json`,
    );
    if (payload?.id !== companyId || !payload.financials || !Array.isArray(payload.quarters)) return null;
    const quarters = payload.quarters.filter((period) => {
      const financial = payload.financials[period];
      const missing = !["revenue", "earnings", "operatingIncome", "grossMargin"]
        .every((key) => Number.isFinite(companyData[key]?.[period]));
      const authoritativeLatest = companyId === "palantir" && period === payload.quarters.at(-1);
      return (missing || authoritativeLatest) && ["revenueBn", "grossProfitBn", "operatingIncomeBn", "netIncomeBn"]
        .every((key) => Number.isFinite(financial?.[key]));
    });
    return { ...payload, quarters };
  } catch (error) {
    console.warn(`  ${companyId} 官方财报跨平台回退失败：${error.message}`);
    return null;
  }
}

async function loadHistoricalSecBackfill() {
  if (historicalSecBackfillCache) return historicalSecBackfillCache;

  try {
    const raw = await readFile(HISTORICAL_SEC_BACKFILL_PATH, "utf8");
    const parsed = JSON.parse(raw);
    historicalSecBackfillCache = parsed?.companies && typeof parsed.companies === "object" ? parsed.companies : {};
  } catch (error) {
    if (error?.code !== "ENOENT") {
      console.warn(`读取历史 SEC 回填缓存失败：${error.message}`);
    }
    historicalSecBackfillCache = {};
  }

  return historicalSecBackfillCache;
}

function sanitizeHistoricalBackfillRows(companyId, rows) {
  if (companyId !== "sap") return rows;

  const earlyOfficial = {
    "2004Q3": { revenue: 1_776_000_000, netIncome: 291_000_000 },
    "2005Q1": { revenue: 1_729_000_000, netIncome: 254_000_000 },
    "2005Q2": { revenue: 2_016_000_000, netIncome: 289_000_000 },
    "2005Q3": { revenue: 2_014_000_000, netIncome: 334_000_000 },
    "2006Q4": { revenue: 2_921_000_000, netIncome: 786_000_000 },
    "2007Q1": { revenue: 2_166_000_000, netIncome: 310_000_000 },
    "2007Q2": { revenue: 2_424_000_000, netIncome: 449_000_000 },
    "2018Q1": { revenue: 5_261_000_000, netIncome: 708_000_000 },
    "2019Q1": { netIncome: -108_000_000 },
  };

  return rows.map((row) => {
    const official = earlyOfficial[row.period] || {};
    const candidateRevenue = Number.isFinite(official.revenue) ? official.revenue : row.revenue;
    const candidateNetIncome = Number.isFinite(official.netIncome) ? official.netIncome : row.netIncome;
    const revenue = Number.isFinite(candidateRevenue) && candidateRevenue >= 1_000_000_000 ? candidateRevenue : null;
    const netIncome = Number.isFinite(candidateNetIncome) && Math.abs(candidateNetIncome) <= 10_000_000_000
      ? candidateNetIncome
      : null;
    const grossMarginPct = Number.isFinite(row.grossMarginPct) && row.grossMarginPct >= 0 && row.grossMarginPct <= 100
      ? row.grossMarginPct
      : null;
    return { ...row, revenue, netIncome, grossMarginPct };
  });
}

function formatDataJs(data) {
  // A targeted earnings refresh can extend the shared quarter calendar before
  // other issuers report. Keep their cash-flow series aligned with that calendar.
  for (const company of Object.values(data.companies)) {
    for (const metric of ["operatingCashFlow", "capex", "freeCashFlow"]) {
      const series = company[metric] ?? {};
      company[metric] = Object.fromEntries(data.periods.map(period => [period, series[period] ?? null]));
    }
  }
  return `window.FINANCIAL_SOURCE_DATA = ${JSON.stringify(data, null, 2)};\n`;
}

function parsePeriod(period) {
  const match = /^(\d{4})Q([1-4])$/.exec(period);
  if (!match) return null;
  return {
    year: Number(match[1]),
    quarter: Number(match[2]),
  };
}

function isPeriodLabel(period) {
  return parsePeriod(period) !== null;
}

function comparePeriods(a, b) {
  const pa = parsePeriod(a);
  const pb = parsePeriod(b);
  if (!pa && !pb) return String(a).localeCompare(String(b));
  if (!pa) return 1;
  if (!pb) return -1;
  if (pa.year !== pb.year) return pa.year - pb.year;
  return pa.quarter - pb.quarter;
}

function daySpanInclusive(startDate, endDate) {
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 0;
  return Math.round((end - start) / 86400000) + 1;
}

function daysBetween(startDate, endDate) {
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 9999;
  return Math.round((end - start) / 86400000);
}

function addDays(dateKey, days) {
  const base = new Date(`${dateKey}T00:00:00Z`);
  if (Number.isNaN(base.getTime())) return dateKey;
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

function isIsoDateKey(dateKey) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || ""));
}

function isMoneyUnit(unit) {
  return /^[A-Z]{3}$/.test(String(unit || "").trim());
}

function secFactRank(fact) {
  const gap = daysBetween(fact.endDate, fact.filed);
  const timely = gap >= 0 && gap <= 210 ? 1 : 0;
  return [
    timely,
    -Math.max(gap, 0),
    fact.namespacePriority,
    fact.conceptPriority,
    fact.filed,
    fact.accession,
  ];
}

function compareRankArrays(a, b) {
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    const left = a[index];
    const right = b[index];
    if (left === right) continue;
    return left > right ? 1 : -1;
  }
  return 0;
}

function betterSecFact(nextFact, currentFact) {
  if (!currentFact) return true;
  return compareRankArrays(secFactRank(nextFact), secFactRank(currentFact)) > 0;
}

function normalizeForecastList(list) {
  const seen = new Set();
  const valid = [];
  const invalid = [];

  list.forEach((entry) => {
    if (seen.has(entry)) return;
    seen.add(entry);
    if (isPeriodLabel(entry)) {
      valid.push(entry);
    } else {
      invalid.push(entry);
    }
  });

  valid.sort(comparePeriods);
  return [...valid, ...invalid];
}

function cloneSecFact(baseFact, overrides = {}) {
  return {
    ...baseFact,
    ...overrides,
  };
}

function dedupeExactSecFacts(facts) {
  const best = new Map();
  facts.forEach((fact) => {
    const key = `${fact.namespace}|${fact.concept}|${fact.startDate}|${fact.endDate}`;
    const current = best.get(key);
    if (!current || betterSecFact(fact, current)) {
      best.set(key, fact);
    }
  });
  return [...best.values()];
}

function classifySecFactQuarterType(fact) {
  const fiscalPeriod = String(fact.fiscalPeriod || "").toUpperCase();

  if (fiscalPeriod === "FY") {
    // Some first-quarter 10-Q facts are tagged FY in companyfacts. Their
    // duration still identifies them as a single quarter; treating them as an
    // annual fact makes the following year's comparative filing win instead.
    if (fact.daySpan >= 45 && fact.daySpan <= 120) return "direct";
    return fact.daySpan >= 300 && fact.daySpan <= 390 ? "cumulative" : null;
  }

  if (/^Q[1-4]$/.test(fiscalPeriod)) {
    if (fact.daySpan >= 45 && fact.daySpan <= 120) return "direct";
    if (fiscalPeriod !== "Q4" && fact.daySpan >= 121 && fact.daySpan <= 300) return "cumulative";
    return null;
  }

  if (fact.daySpan >= 45 && fact.daySpan <= 120) return "direct";
  if (fact.daySpan >= 121 && fact.daySpan <= 390) return "cumulative";
  return null;
}

function findBestSecCoverageChain(targetFact, facts) {
  const eligibleFacts = facts
    .filter((fact) => fact.endDate < targetFact.endDate && fact.startDate >= targetFact.startDate)
    .sort((left, right) => {
      if (left.startDate !== right.startDate) return left.startDate.localeCompare(right.startDate);
      if (left.endDate !== right.endDate) return right.endDate.localeCompare(left.endDate);
      return compareRankArrays(secFactRank(right), secFactRank(left));
    });

  const factsByStart = new Map();
  eligibleFacts.forEach((fact) => {
    if (!factsByStart.has(fact.startDate)) factsByStart.set(fact.startDate, []);
    factsByStart.get(fact.startDate).push(fact);
  });

  const memo = new Map();

  function pickBestChain(startDate) {
    if (memo.has(startDate)) return memo.get(startDate);

    const candidates = factsByStart.get(startDate) || [];
    let bestChain = null;

    candidates.forEach((fact) => {
      const nextStartDate = addDays(fact.endDate, 1);
      const tailChain = nextStartDate < targetFact.endDate ? pickBestChain(nextStartDate) : [];
      const nextChain = tailChain === null ? [fact] : [fact, ...tailChain];

      if (!bestChain) {
        bestChain = nextChain;
        return;
      }

      const bestLastEnd = bestChain.at(-1)?.endDate || "";
      const nextLastEnd = nextChain.at(-1)?.endDate || "";
      if (nextLastEnd > bestLastEnd) {
        bestChain = nextChain;
      }
    });

    memo.set(startDate, bestChain);
    return bestChain;
  }

  return pickBestChain(targetFact.startDate);
}

function buildSecFieldQuarterSeries(facts) {
  const deduped = dedupeExactSecFacts(facts);
  const direct = new Map();
  const cumulative = new Map();

  deduped
    .slice()
    .sort((left, right) => {
      if (left.endDate !== right.endDate) return left.endDate.localeCompare(right.endDate);
      const spanDiff = left.daySpan - right.daySpan;
      if (spanDiff !== 0) return spanDiff;
      if (left.filed !== right.filed) return left.filed.localeCompare(right.filed);
      return left.conceptPriority - right.conceptPriority;
    })
    .forEach((fact) => {
      const quarterType = classifySecFactQuarterType(fact);
      const target = quarterType === "direct" ? direct : quarterType === "cumulative" ? cumulative : null;
      if (!target) return;
      const current = target.get(fact.endDate);
      if (!current || betterSecFact(fact, current)) {
        target.set(fact.endDate, fact);
      }
    });

  const derived = new Map(direct);
  let changed = true;
  while (changed) {
    changed = false;
    [...cumulative.values()]
      .sort((left, right) => {
        if (left.endDate !== right.endDate) return left.endDate.localeCompare(right.endDate);
        return left.daySpan - right.daySpan;
      })
      .forEach((fact) => {
        const coverageChain = findBestSecCoverageChain(fact, [...derived.values(), ...cumulative.values()]);
        if (!coverageChain || coverageChain.length === 0) return;

        const coveredSorted = coverageChain.slice().sort((left, right) => left.endDate.localeCompare(right.endDate));
        const firstStartDate = coveredSorted[0]?.startDate;
        const lastEndDate = coveredSorted.at(-1)?.endDate;
        if (!firstStartDate || firstStartDate !== fact.startDate || !lastEndDate) return;

        const tailStartDate = addDays(lastEndDate, 1);
        const tailDaySpan = daySpanInclusive(tailStartDate, fact.endDate);
        if (tailDaySpan < 45 || tailDaySpan > 120) return;

        const coveredValue = coveredSorted.reduce((sum, entry) => sum + entry.value, 0);
        const derivedValue = fact.value - coveredValue;
        if (!Number.isFinite(derivedValue)) return;

        if (!lastEndDate) return;

        const derivedFact = cloneSecFact(fact, {
          concept: `${fact.concept}:derived`,
          conceptPriority: Math.max(fact.conceptPriority - 1, 1),
          startDate: tailStartDate,
          daySpan: tailDaySpan,
          value: derivedValue,
        });
        const current = derived.get(fact.endDate);
        if (!current || betterSecFact(derivedFact, current)) {
          derived.set(fact.endDate, derivedFact);
          changed = true;
        }
      });
  }

  const quarterRows = new Map();
  [...derived.values()].forEach((fact) => {
    // Financial data from the other providers is keyed by the fiscal period's
    // end date.  Using the midpoint here moves fiscal quarters that straddle a
    // calendar boundary back one slot, which in turn attaches the next
    // quarter's filing date to the wrong bar.
    const quarter = calendarQuarterFromDate(fact.endDate);
    if (!quarter) return;
    const current = quarterRows.get(quarter);
    if (!current || betterSecFact(fact, current)) {
      quarterRows.set(quarter, fact);
    }
  });

  return quarterRows;
}

function buildSecInstantQuarterSeries(facts) {
  const quarterRows = new Map();

  dedupeExactSecFacts(facts)
    .slice()
    .sort((left, right) => {
      if (left.endDate !== right.endDate) return left.endDate.localeCompare(right.endDate);
      if (left.filed !== right.filed) return left.filed.localeCompare(right.filed);
      return left.conceptPriority - right.conceptPriority;
    })
    .forEach((fact) => {
      const quarter = toQuarterLabel(fact.endDate);
      if (!quarter) return;
      const current = quarterRows.get(quarter);
      if (!current || betterSecFact(fact, current)) {
        quarterRows.set(quarter, fact);
      }
    });

  return quarterRows;
}

function parseDateKey(dateKey) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null;
  return { year, month, day };
}

function pad2(value) {
  return String(value).padStart(2, "0");
}

function getQuarterWindowFromDate(dateKey) {
  const parsed = parseDateKey(dateKey);
  if (!parsed) return null;

  let startYear = parsed.year;
  let startMonth = parsed.month - 2;
  while (startMonth <= 0) {
    startMonth += 12;
    startYear -= 1;
  }

  return {
    start: `${startYear}-${pad2(startMonth)}-01`,
    end: `${parsed.year}-${pad2(parsed.month)}-${pad2(parsed.day)}`,
  };
}

function extractFinancialBlock(html) {
  const match = html.match(/financialData:\{([\s\S]*?)\},map:\[/);
  if (match) return match[1];

  const operatingIncomeIndex = html.indexOf("opinc:[");
  const dataStartIndex = html.lastIndexOf("data:{", operatingIncomeIndex);
  const dataEndIndex = html.indexOf("}", operatingIncomeIndex);
  if (operatingIncomeIndex >= 0 && dataStartIndex >= 0 && dataEndIndex > operatingIncomeIndex) {
    return html.slice(dataStartIndex + "data:{".length, dataEndIndex);
  }

  throw new Error("页面结构变化：未找到季度财务数据块");
}

function extractArrayRaw(block, key) {
  const regex = new RegExp(`${key}:\\[([^\\]]*)\\]`);
  const match = block.match(regex);
  if (!match) {
    throw new Error(`缺少字段：${key}`);
  }
  return match[1].trim();
}

function extractArrayRawWithFallback(block, keys) {
  for (const key of keys) {
    const regex = new RegExp(`${key}:\\[([^\\]]*)\\]`);
    const match = block.match(regex);
    if (match) {
      return match[1].trim();
    }
  }

  throw new Error(`缺少字段：${keys.join(" / ")}`);
}

function extractOptionalArrayRaw(block, key) {
  const regex = new RegExp(`${key}:\\[([^\\]]*)\\]`);
  const match = block.match(regex);
  return match ? match[1].trim() : null;
}

function extractOptionalArrayRawWithFallback(block, keys) {
  for (const key of keys) {
    const raw = extractOptionalArrayRaw(block, key);
    if (raw != null) return raw;
  }
  return null;
}

function parseStringArray(raw) {
  if (!raw) return [];
  return JSON.parse(`[${raw}]`);
}

function parseNumberArray(raw) {
  if (!raw) return [];

  return raw
    .split(",")
    .map((token) => token.trim())
    .filter((token) => token.length > 0)
    .map((token) => {
      if (token === "null" || token === "undefined" || token === "void 0") {
        return null;
      }
      const value = Number(token);
      return Number.isFinite(value) ? value : null;
    });
}

export function extractFinancialSeries(html) {
  const block = extractFinancialBlock(html);
  const dateKeys = parseStringArray(extractArrayRaw(block, "datekey"));
  const fiscalQuarter = parseStringArray(extractArrayRaw(block, "fiscalQuarter"));
  const revenue = parseNumberArray(extractArrayRaw(block, "revenue"));
  const netIncome = parseNumberArray(
    extractArrayRawWithFallback(block, ["netIncome", "netinc", "netinccmn"]),
  );
  const operatingIncome = parseNumberArray(
    extractOptionalArrayRawWithFallback(block, ["operatingIncome", "opinc"]) || "",
  );
  const grossMarginRatio = parseNumberArray(extractOptionalArrayRaw(block, "grossMargin") || "");
  const grossProfit = parseNumberArray(extractOptionalArrayRaw(block, "gp") || "");

  const maxLength = Math.min(dateKeys.length, fiscalQuarter.length, revenue.length, netIncome.length);
  const rows = [];

  for (let index = 0; index < maxLength; index += 1) {
    const dateKey = dateKeys[index];
    const period = toQuarterLabel(dateKey);
    if (!period) continue;

    rows.push({
      period,
      dateKey,
      fiscalQuarter: fiscalQuarter[index],
      revenue: revenue[index],
      netIncome: netIncome[index],
      operatingIncome: operatingIncome[index] ?? null,
      grossMarginPct: Number.isFinite(grossMarginRatio[index]) ? grossMarginRatio[index] * 100
        : Number.isFinite(grossProfit[index]) && revenue[index] > 0 ? grossProfit[index] / revenue[index] * 100 : null,
    });
  }

  return rows;
}

// S&P standardizes some line items. Use reported revenue (before provisions
// for banks and including other income for Chevron) and issuer-attributable
// earnings where the standardized value is known to use a different basis.
export function preferIssuerAmounts(company, rows, primaryRows) {
  const keys = company.preferSecFundamentals ? ["revenue", "netIncome", "operatingIncome", "grossMarginPct"] :
    ["jpmorgan", "bankofamerica", "chevron"].includes(company.id) ? ["revenue"] :
    company.id === "caterpillar" ? ["netIncome"] : [];
  if (!keys.length) return rows;
  const byPeriod = new Map(primaryRows.map(row => [row.period, row]));
  return rows.map(row => {
    const primary = byPeriod.get(row.period);
    if (!primary) return row;
    const combined = { ...row };
    for (const key of keys) {
      if (Number.isFinite(primary[key])) combined[key] = primary[key];
    }
    return combined;
  });
}

function extractRatioSeries(html) {
  const block = extractFinancialBlock(html);
  const dateKeys = parseStringArray(extractArrayRaw(block, "datekey"));
  const peValues = parseNumberArray(extractOptionalArrayRaw(block, "pe") || "");

  const maxLength = Math.min(dateKeys.length, peValues.length);
  const rows = [];

  for (let index = 0; index < maxLength; index += 1) {
    const period = toQuarterLabel(dateKeys[index]);
    if (!period) continue;

    rows.push({
      period,
      pe: peValues[index],
    });
  }

  return rows;
}

function extractBalanceSheetSeries(html) {
  const block = extractFinancialBlock(html);
  const dateKeys = parseStringArray(extractArrayRaw(block, "datekey"));
  const equity = parseNumberArray(
    extractOptionalArrayRawWithFallback(block, [
      "equity",
      "bookValue",
      "balance_sheet_total_common_shareholders_equity",
    ]) || "",
  );

  const maxLength = Math.min(dateKeys.length, equity.length);
  const rows = [];

  for (let index = 0; index < maxLength; index += 1) {
    const period = toQuarterLabel(dateKeys[index]);
    if (!period) continue;

    rows.push({
      period,
      dateKey: dateKeys[index],
      equity: equity[index],
    });
  }

  return rows;
}

function extractFinancialCurrency(html) {
  const match = html.match(/curr:\{[^}]*financial:"([A-Z]{3})"/);
  return match ? match[1] : "UNKNOWN";
}

function parseFredDailyCsv(csvText) {
  const lines = csvText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length === 0) return [];

  const rows = [];
  for (let index = 1; index < lines.length; index += 1) {
    const line = lines[index];
    const commaIndex = line.indexOf(",");
    if (commaIndex < 0) continue;
    const date = line.slice(0, commaIndex).trim();
    const rawValue = line.slice(commaIndex + 1).trim();
    if (!validDate(date)) continue;
    if (rawValue === "." || rawValue === "") continue;
    const value = Number(rawValue);
    if (!Number.isFinite(value)) continue;
    rows.push({ date, value });
  }

  rows.sort((a, b) => a.date.localeCompare(b.date));
  return rows;
}

async function getSecTickerMap() {
  if (secTickerMapCache) return secTickerMapCache;

  const payload = await fetchJsonWithCurl(SEC_COMPANY_TICKERS_URL, SEC_REQUEST_HEADERS, 10 * 1024 * 1024);
  const map = new Map();

  Object.values(payload || {}).forEach((entry) => {
    if (!entry || typeof entry !== "object") return;
    const normalizedTicker = normalizeTickerForSec(entry.ticker);
    const cik = Number(entry.cik_str);
    if (!normalizedTicker || !Number.isFinite(cik)) return;
    map.set(normalizedTicker, cik);
  });

  secTickerMapCache = map;
  return map;
}

function selectSecReportingCurrency(companyfacts) {
  const factsPayload = companyfacts?.facts;
  if (!factsPayload || typeof factsPayload !== "object") return null;

  const scoreByUnit = new Map();
  const currencyFields = ["revenue", "netIncome", "operatingIncome", "netAssets", "grossProfit"];
  currencyFields.forEach((fieldKey, fieldIndex) => {
    const concepts = SEC_FIELD_CONCEPTS[fieldKey] || [];
    const fieldWeight = concepts.length + 2;

    concepts.forEach((concept, conceptIndex) => {
      const conceptWeight = fieldWeight - conceptIndex;

      Object.values(factsPayload).forEach((namespaceFacts) => {
        if (!namespaceFacts || typeof namespaceFacts !== "object") return;
        const conceptPayload = namespaceFacts[concept];
        if (!conceptPayload || typeof conceptPayload !== "object") return;

        Object.entries(conceptPayload.units || {}).forEach(([unit, values]) => {
          if (!isMoneyUnit(unit) || !Array.isArray(values)) return;

          const validCount = values.filter((item) => {
            if (!item || typeof item !== "object") return false;
            if (!SEC_ALLOWED_FORMS.has(String(item.form || ""))) return false;
            return Boolean(item.start && item.end);
          }).length;

          if (!validCount) return;
          const previousScore = scoreByUnit.get(unit) || 0;
          scoreByUnit.set(
            unit,
            previousScore + validCount * conceptWeight * (currencyFields.length - fieldIndex),
          );
        });
      });
    });
  });

  if (scoreByUnit.size === 0) return null;
  return [...scoreByUnit.entries()].sort((left, right) => {
    if (left[1] !== right[1]) return right[1] - left[1];
    if (left[0] === "USD" && right[0] !== "USD") return -1;
    if (right[0] === "USD" && left[0] !== "USD") return 1;
    return left[0].localeCompare(right[0]);
  })[0][0];
}

function collectSecFieldSeries(companyfacts, reportingCurrency, cashFlowOptions = {}) {
  const factsPayload = companyfacts?.facts;
  if (!factsPayload || typeof factsPayload !== "object") return {};

  const namespacePriority = new Map([
    ["us-gaap", 20],
    ["ifrs-full", 18],
    ["dei", 8],
  ]);

  const fieldSeries = {};

  Object.entries({ ...SEC_FIELD_CONCEPTS, ...cashFlowOptions.fieldConcepts }).forEach(([fieldKey, concepts]) => {
    const collectedFacts = [];
    const totalConcepts = concepts.length;

    concepts.forEach((concept, conceptIndex) => {
      const conceptPriority = totalConcepts - conceptIndex;

      Object.entries(factsPayload).forEach(([namespace, namespaceFacts]) => {
        if (!namespaceFacts || typeof namespaceFacts !== "object") return;
        const conceptPayload = namespaceFacts[concept];
        if (!conceptPayload || typeof conceptPayload !== "object") return;
        const values = conceptPayload.units?.[reportingCurrency];
        if (!Array.isArray(values)) return;

        values.forEach((raw) => {
          if (!raw || typeof raw !== "object") return;
          if (!SEC_ALLOWED_FORMS.has(String(raw.form || ""))) return;
          if (!raw.end) return;
          if (fieldKey !== "netAssets" && !raw.start) return;
          const value = Number(raw.val);
          if (!Number.isFinite(value)) return;
          const nsPriority = namespacePriority.get(namespace) || 0;
          if (nsPriority <= 0) return;

          collectedFacts.push({
            namespace,
            namespacePriority: nsPriority,
            concept,
            conceptPriority,
            fiscalYear: String(raw.fy || ""),
            fiscalPeriod: String(raw.fp || "").toUpperCase(),
            accession: String(raw.accn || ""),
            filed: String(raw.filed || ""),
            startDate: String(raw.start || raw.end || ""),
            endDate: String(raw.end || ""),
            value,
            daySpan: raw.start
              ? daySpanInclusive(String(raw.start), String(raw.end))
              : 1,
          });
        });
      });
    });

    if (collectedFacts.length > 0) {
      fieldSeries[fieldKey] = fieldKey === "netAssets"
        ? buildSecInstantQuarterSeries(collectedFacts)
        : buildSecFieldQuarterSeries(collectedFacts);
    }
  });

  const cashFlows = buildCashFlowFacts(companyfacts, reportingCurrency, { allowNetCapex: [70858, 59478].includes(Number(companyfacts.cik)), normalizeNetCapexSign: Number(companyfacts.cik) === 59478, ...cashFlowOptions });
  Object.assign(fieldSeries, cashFlows);
  return fieldSeries;
}

export function firstTimelySecFilings(companyfacts, currency, companyId) {
  const dates = new Map();
  // Select the original disclosure independently of the fact used for amounts.
  // Comparative columns can refresh amounts without moving their chart date.
  const incomeConcepts = new Set([
    ...SEC_FIELD_CONCEPTS.revenue, ...SEC_FIELD_CONCEPTS.netIncome, ...SEC_FIELD_CONCEPTS.operatingIncome,
  ]);
  for (const fields of Object.values(companyfacts.facts ?? {})) {
    const concepts = companyId === "iren" ? Object.keys(fields) : incomeConcepts;
    for (const concept of concepts) {
      for (const row of fields[concept]?.units?.[currency] ?? []) {
        if (!SEC_ALLOWED_FORMS.has(row.form) || !isIsoDateKey(row.end) || !isIsoDateKey(row.filed)) continue;
        const lag = (Date.parse(row.filed) - Date.parse(row.end)) / 86_400_000;
        if (!(lag > 0 && lag <= 90)) continue;
        if (!dates.has(row.end) || row.filed < dates.get(row.end)) dates.set(row.end, row.filed);
      }
    }
  }
  if (companyId === "iren") {
    // The original releases predate the USD comparative CompanyFacts tags.
    dates.set("2021-12-31", "2022-02-09");
    dates.set("2022-03-31", "2022-05-11");
  }
  return dates;
}

async function fetchSecQuarterlyHistory(companySource) {
  const secTickerMap = companySource.cik ? null : await getSecTickerMap();
  const cik = companySource.cik ?? secTickerMap.get(normalizeTickerForSec(companySource.ticker));
  if (!Number.isFinite(cik)) {
    return null;
  }

  const companyfacts = await fetchJsonWithCurl(
    `${SEC_COMPANYFACTS_BASE}/CIK${String(cik).padStart(10, "0")}.json`,
    SEC_REQUEST_HEADERS,
    40 * 1024 * 1024,
  );
  const reportingCurrency = selectSecReportingCurrency(companyfacts);
  if (!reportingCurrency) {
    return null;
  }

  const fieldSeries = collectSecFieldSeries(companyfacts, reportingCurrency, { periodEndDates: companySource.cashFlowPeriodEndDates ?? {},
    // IREN reports mining/lease revenue outside customer-contract revenue.
    fieldConcepts: companySource.id === "iren" ? { revenue: ["Revenues", ...SEC_FIELD_CONCEPTS.revenue], netAssets: ["StockholdersEquity", "Equity"] } : undefined,
  });
  const quarterSet = new Set();
  Object.values(fieldSeries).forEach((series) => {
    if (!(series instanceof Map)) return;
    [...series.keys()].forEach((quarter) => quarterSet.add(quarter));
  });

  const firstFiledByEndDate = firstTimelySecFilings(companyfacts, reportingCurrency, companySource.id);

  const rows = [...quarterSet]
    .sort(comparePeriods)
    .map((period) => {
      const revenueFact = fieldSeries.revenue?.get(period) || null;
      const grossProfitFact = fieldSeries.grossProfit?.get(period) || null;
      const costOfRevenueFact = fieldSeries.costOfRevenue?.get(period) || null;
      const netIncomeFact = fieldSeries.netIncome?.get(period) || null;
      const operatingIncomeFact = fieldSeries.operatingIncome?.get(period) || null;
      const netAssetsFact = fieldSeries.netAssets?.get(period) || null;
      const endDate =
        revenueFact?.endDate ||
        netIncomeFact?.endDate ||
        operatingIncomeFact?.endDate ||
        grossProfitFact?.endDate ||
        netAssetsFact?.endDate ||
        fieldSeries.operatingCashFlow?.get(period)?.endDate ||
        fieldSeries.capex?.get(period)?.endDate ||
        null;
      const reportDate = firstFiledByEndDate.get(endDate) ?? null;
      const grossProfitValue = grossProfitFact?.value ?? (
        Number.isFinite(revenueFact?.value) && Number.isFinite(costOfRevenueFact?.value)
          ? revenueFact.value - costOfRevenueFact.value
          : null
      );

      return {
        period,
        dateKey: endDate,
        reportDate,
        revenue: revenueFact?.value ?? null,
        netIncome: netIncomeFact?.value ?? null,
        operatingIncome: operatingIncomeFact?.value ?? null,
        operatingCashFlow: fieldSeries.operatingCashFlow?.get(period)?.value ?? null,
        capex: fieldSeries.capex?.get(period)?.value ?? null,
        cashFlowEndDate: fieldSeries.operatingCashFlow?.get(period)?.endDate ?? null,
        cashFlowDetails: { operatingCashFlow: fieldSeries.operatingCashFlow?.get(period), capex: fieldSeries.capex?.get(period) },
        capexEndDate: fieldSeries.capex?.get(period)?.endDate ?? null,
        grossProfit: grossProfitValue,
        netAssets: netAssetsFact?.value ?? null,
        grossMarginPct:
          Number.isFinite(revenueFact?.value) && Number.isFinite(grossProfitValue) && revenueFact.value !== 0
            ? (grossProfitValue / revenueFact.value) * 100
            : null,
      };
    });

  return {
    cik,
    reportingCurrency,
    rows,
  };
}

async function fetchFxSeries(currency) {
  const code = String(currency || "").toUpperCase();
  if (fxSeriesCache.has(code)) return fxSeriesCache.get(code);

  const config = FX_SERIES_CONFIG[code];
  if (!config) return null;

  const url = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${config.seriesId}`;
  const args = [
    "-L",
    "-sS",
    "--fail",
    "--compressed",
    "--retry",
    "3",
    "--retry-delay",
    "1",
    "--connect-timeout",
    "15",
    "--max-time",
    "45",
    "-H",
    `User-Agent: ${REQUEST_HEADERS["user-agent"]}`,
    "-H",
    `Accept: ${REQUEST_HEADERS.accept}`,
    url,
  ];
  const { stdout } = await execFileAsync("curl", args, { maxBuffer: 10 * 1024 * 1024 });
  const dailyRows = parseFredDailyCsv(stdout);
  if (dailyRows.length === 0) {
    throw new Error(`${code} 汇率数据为空`);
  }

  const series = {
    ...config,
    currency: code,
    dailyRows,
  };
  fxSeriesCache.set(code, series);
  return series;
}

function getQuarterAverageRate(series, dateStart, dateEnd) {
  let sum = 0;
  let count = 0;

  series.dailyRows.forEach((row) => {
    if (row.date < dateStart || row.date > dateEnd || !Number.isFinite(row.value) || row.value <= 0) return;
    sum += row.value;
    count += 1;
  });

  // Missing or stale rates must not turn a prior period into this quarter's average.
  if (count === 0 || !findLatestRateOnOrBefore(series, dateEnd)) return null;
  return sum / count;
}

function findLatestRateOnOrBefore(series, targetDate) {
  for (let index = series.dailyRows.length - 1; index >= 0; index -= 1) {
    const row = series.dailyRows[index];
    if (row.date <= targetDate) return daysBetween(row.date, targetDate) <= 7 ? row.value : null;
  }
  return null;
}

function convertAmountToUsd(amount, rate, quoteMode) {
  if (!Number.isFinite(amount) || !Number.isFinite(rate) || rate <= 0) return null;
  if (quoteMode === "local_per_usd") {
    return Math.round(amount / rate);
  }
  if (quoteMode === "usd_per_local") {
    return Math.round(amount * rate);
  }
  return null;
}

async function convertRowsToUsd(rows, currencyCode) {
  const series = await fetchFxSeries(currencyCode);
  if (!series) return null;

  const convertedRows = rows.map((row) => {
    const window = getQuarterWindowFromDate(row.dateKey);
    if (!window) {
      throw new Error(`无法解析季度日期：${row.dateKey}`);
    }

    const avgRate = getQuarterAverageRate(series, window.start, window.end);
    if (!Number.isFinite(avgRate) || avgRate <= 0) {
      throw new Error(`缺少 ${currencyCode}/USD 汇率：${row.period}`);
    }

    const revenueUsd = Number.isFinite(row.revenue)
      ? convertAmountToUsd(row.revenue, avgRate, series.quoteMode)
      : row.revenue;
    const netIncomeUsd = Number.isFinite(row.netIncome)
      ? convertAmountToUsd(row.netIncome, avgRate, series.quoteMode)
      : row.netIncome;
    const operatingIncomeUsd = Number.isFinite(row.operatingIncome)
      ? convertAmountToUsd(row.operatingIncome, avgRate, series.quoteMode)
      : row.operatingIncome;

    return {
      ...row,
      revenue: revenueUsd,
      netIncome: netIncomeUsd,
      operatingIncome: operatingIncomeUsd,
    };
  });

  return {
    rows: convertedRows,
    fxLabel: series.label,
  };
}

async function convertBalanceSheetRowsToUsd(rows, currencyCode) {
  const series = await fetchFxSeries(currencyCode);
  if (!series) return null;

  const convertedRows = rows.map((row) => {
    const rate = findLatestRateOnOrBefore(series, row.dateKey);
    if (!Number.isFinite(rate) || rate <= 0) {
      throw new Error(`缺少 ${currencyCode}/USD 汇率：${row.period}`);
    }

    return {
      ...row,
      equity: Number.isFinite(row.equity)
        ? convertAmountToUsd(row.equity, rate, series.quoteMode)
        : row.equity,
    };
  });

  return {
    rows: convertedRows,
    fxLabel: series.label,
  };
}

async function convertSecHistoryRowsToUsd(rows, currencyCode) {
  const series = await fetchFxSeries(currencyCode);
  if (!series) return null;

  const convertedRows = rows.map((row) => {
    if (!row?.dateKey) {
      throw new Error(`缺少 SEC 历史日期：${row?.period || "unknown"}`);
    }

    const window = getQuarterWindowFromDate(row.dateKey);
    if (!window) {
      throw new Error(`无法解析 SEC 历史季度日期：${row.dateKey}`);
    }

    const avgRate = getQuarterAverageRate(series, window.start, window.end);
    const spotRate = findLatestRateOnOrBefore(series, row.dateKey);

    if (!Number.isFinite(avgRate) || avgRate <= 0) {
      throw new Error(`缺少 ${currencyCode}/USD 流量汇率：${row.period}`);
    }
    if (!Number.isFinite(spotRate) || spotRate <= 0) {
      throw new Error(`缺少 ${currencyCode}/USD 资产汇率：${row.period}`);
    }

    return {
      ...row,
      revenue: Number.isFinite(row.revenue) ? convertAmountToUsd(row.revenue, avgRate, series.quoteMode) : row.revenue,
      netIncome: Number.isFinite(row.netIncome) ? convertAmountToUsd(row.netIncome, avgRate, series.quoteMode) : row.netIncome,
      operatingIncome: Number.isFinite(row.operatingIncome) ? convertAmountToUsd(row.operatingIncome, avgRate, series.quoteMode) : row.operatingIncome,
      operatingCashFlow: Number.isFinite(row.operatingCashFlow) ? convertAmountToUsd(row.operatingCashFlow, avgRate, series.quoteMode) : row.operatingCashFlow,
      capex: Number.isFinite(row.capex) ? convertAmountToUsd(row.capex, avgRate, series.quoteMode) : row.capex,
      grossProfit: Number.isFinite(row.grossProfit) ? convertAmountToUsd(row.grossProfit, avgRate, series.quoteMode) : row.grossProfit,
      netAssets: Number.isFinite(row.netAssets) ? convertAmountToUsd(row.netAssets, spotRate, series.quoteMode) : row.netAssets,
      grossMarginPct:
        Number.isFinite(row.revenue) && Number.isFinite(row.grossProfit) && row.revenue !== 0
          ? (row.grossProfit / row.revenue) * 100
          : row.grossMarginPct,
    };
  });

  return {
    rows: convertedRows,
    fxLabel: series.label,
  };
}

function applyTsmcOfficialOverrides(rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return { rows: rows || [], appliedPeriods: [] };
  }

  const appliedPeriods = [];
  const nextRows = rows.map((row) => {
    const override = TSMC_OFFICIAL_QUARTERLY_OVERRIDES[row.period];
    if (!override) return row;

    const impliedRate = override.revenueTwdBillions / override.revenueUsdBillions;
    if (!Number.isFinite(impliedRate) || impliedRate <= 0) return row;

    appliedPeriods.push(row.period);
    const nextRow = {
      ...row,
      revenue: Math.round(override.revenueUsdBillions * 1e9),
      netIncome: Math.round((override.netIncomeTwdBillions / impliedRate) * 1e9),
    };

    if (Number.isFinite(override.grossMarginPct)) {
      nextRow.grossMarginPct = override.grossMarginPct;
    }

    return nextRow;
  });

  return { rows: nextRows, appliedPeriods };
}

function ensureCompanyShape(company) {
  if (!company.revenue || typeof company.revenue !== "object") company.revenue = {};
  if (!company.earnings || typeof company.earnings !== "object") company.earnings = {};
  if (!company.operatingIncome || typeof company.operatingIncome !== "object") company.operatingIncome = {};
  if (!company.pe || typeof company.pe !== "object") company.pe = {};
  if (!company.netAssets || typeof company.netAssets !== "object") company.netAssets = {};
  if (!company.roe || typeof company.roe !== "object") company.roe = {};
  if (!company.grossMargin || typeof company.grossMargin !== "object") company.grossMargin = {};
  if (!company.revenueGrowth || typeof company.revenueGrowth !== "object") company.revenueGrowth = {};
  if (!company.periodEndDates || typeof company.periodEndDates !== "object") company.periodEndDates = {};
  if (!company.reportDates || typeof company.reportDates !== "object") company.reportDates = {};

  if (!company.forecastFlags || typeof company.forecastFlags !== "object") {
    company.forecastFlags = {};
  }

  FORECAST_KEYS.forEach((key) => {
    if (!Array.isArray(company.forecastFlags[key])) {
      company.forecastFlags[key] = [];
    }
  });
}

function pruneCompanyDataBeforePeriod(company, minPeriod) {
  if (!minPeriod) return;
  const seriesKeys = [
    "revenue",
    "earnings",
    "operatingIncome",
    "pe",
    "netAssets",
    "roe",
    "grossMargin",
    "revenueGrowth",
    "periodEndDates",
    "reportDates",
  ];

  seriesKeys.forEach((key) => {
    Object.keys(company[key] || {}).forEach((period) => {
      if (comparePeriods(period, minPeriod) < 0) delete company[key][period];
    });
  });

  FORECAST_KEYS.forEach((key) => {
    company.forecastFlags[key] = (company.forecastFlags[key] || [])
      .filter((period) => comparePeriods(period, minPeriod) >= 0);
  });
}

function clearCompanyDataThroughPeriod(company, maxPeriod) {
  if (!maxPeriod) return;

  [
    "revenue",
    "earnings",
    "operatingIncome",
    "pe",
    "netAssets",
    "roe",
    "grossMargin",
    "revenueGrowth",
    "periodEndDates",
    "reportDates",
  ].forEach((key) => {
    if (!company[key] || typeof company[key] !== "object") return;
    Object.keys(company[key]).forEach((period) => {
      if (isPeriodLabel(period) && comparePeriods(period, maxPeriod) <= 0) delete company[key][period];
    });
  });

  FORECAST_KEYS.forEach((key) => {
    company.forecastFlags[key] = (company.forecastFlags[key] || [])
      .filter((period) => comparePeriods(period, maxPeriod) > 0);
  });
}

function setSeriesValue(series, key, value) {
  if (!Number.isFinite(value)) return false;
  const previous = series[key];
  if (typeof previous === "number" && Number.isFinite(previous) && previous === value) {
    return false;
  }
  series[key] = value;
  return true;
}

function setSeriesValueIfMissing(series, key, value) {
  if (!Number.isFinite(value)) return false;
  const previous = series[key];
  if (typeof previous === "number" && Number.isFinite(previous)) {
    return false;
  }
  series[key] = value;
  return true;
}

function setPeriodEndDate(companyData, period, dateKey) {
  if (!isPeriodLabel(period)) return false;
  if (!isIsoDateKey(dateKey)) return false;
  if (companyData.periodEndDates[period] === dateKey) return false;
  companyData.periodEndDates[period] = dateKey;
  return true;
}

function setReportDate(companyData, period, dateKey) {
  if (!isPeriodLabel(period)) return false;
  if (!isIsoDateKey(dateKey)) return false;
  if (companyData.reportDates[period] === dateKey) return false;
  companyData.reportDates[period] = dateKey;
  return true;
}

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function fetchCompanyRows(slug) {
  // The overview now mixes unrelated chart series. Read the quarterly
  // income statement's reported amounts, never adjusted EPS or EBITDA.
  const url = `${STOCK_ANALYSIS_BASE}/${slug}/financials/income-statement/?p=quarterly`;
  const args = [
    "-L",
    "-sS",
    "--fail",
    "--compressed",
    "--retry",
    "3",
    "--retry-delay",
    "1",
    "--connect-timeout",
    "15",
    "--max-time",
    "45",
    "-H",
    `User-Agent: ${REQUEST_HEADERS["user-agent"]}`,
    "-H",
    `Accept: ${REQUEST_HEADERS.accept}`,
    "-H",
    `Accept-Language: ${REQUEST_HEADERS["accept-language"]}`,
    "-H",
    `Cache-Control: ${REQUEST_HEADERS["cache-control"]}`,
    url,
  ];
  const { stdout } = await execFileAsync("curl", args, { maxBuffer: 20 * 1024 * 1024 });
  const html = stdout;
  const rows = extractFinancialSeries(html);
  const financialCurrency = extractFinancialCurrency(html);
  return { rows, financialCurrency };
}

async function fetchCompanyRatios(slug) {
  const url = `${STOCK_ANALYSIS_BASE}/${slug}/financials/ratios/?p=quarterly`;
  const args = [
    "-L",
    "-sS",
    "--fail",
    "--compressed",
    "--retry",
    "3",
    "--retry-delay",
    "1",
    "--connect-timeout",
    "15",
    "--max-time",
    "45",
    "-H",
    `User-Agent: ${REQUEST_HEADERS["user-agent"]}`,
    "-H",
    `Accept: ${REQUEST_HEADERS.accept}`,
    "-H",
    `Accept-Language: ${REQUEST_HEADERS["accept-language"]}`,
    "-H",
    `Cache-Control: ${REQUEST_HEADERS["cache-control"]}`,
    url,
  ];
  const { stdout } = await execFileAsync("curl", args, { maxBuffer: 20 * 1024 * 1024 });
  return extractRatioSeries(stdout);
}

function extractCompaniesMarketCapPeSeries(html) {
  const match = html.match(/\bdata\s*=\s*(\[[\s\S]*?\]);/);
  if (!match) return [];

  let rawRows;
  try {
    rawRows = JSON.parse(match[1]);
  } catch {
    return [];
  }

  const byPeriod = new Map();
  rawRows.forEach((row) => {
    const timestamp = Number(row?.d);
    const pe = Number(row?.v);
    if (!Number.isFinite(timestamp) || !Number.isFinite(pe)) return;
    const dateKey = new Date(timestamp * 1000).toISOString().slice(0, 10);
    const period = toQuarterLabel(dateKey);
    if (!period) return;
    byPeriod.set(period, { period, pe, dateKey });
  });

  const annualRowPattern = /<tr><td>(\d{4})<\/td><td>([^<]*)<\/td>/g;
  let annualMatch;
  while ((annualMatch = annualRowPattern.exec(html)) !== null) {
    const year = Number(annualMatch[1]);
    const pe = Number(
      annualMatch[2]
        .replace(/&gt;|>/g, "")
        .replace(/,/g, "")
        .trim(),
    );
    if (!Number.isFinite(year) || !Number.isFinite(pe)) continue;
    const period = `${year}Q4`;
    if (!byPeriod.has(period)) {
      byPeriod.set(period, { period, pe, dateKey: `${year}-12-31` });
    }
  }

  return [...byPeriod.values()].sort((left, right) => comparePeriods(left.period, right.period));
}

async function fetchCompaniesMarketCapPeSeries(companySource) {
  const slug = COMPANIES_MARKET_CAP_SLUGS[companySource.id] || companySource.id;
  const url = `${COMPANIES_MARKET_CAP_BASE}/${slug}/pe-ratio/`;
  const args = [
    "-L",
    "-sS",
    "--fail",
    "--compressed",
    "--retry",
    "3",
    "--retry-delay",
    "1",
    "--connect-timeout",
    "15",
    "--max-time",
    "45",
    "-H",
    `User-Agent: ${REQUEST_HEADERS["user-agent"]}`,
    "-H",
    `Accept: ${REQUEST_HEADERS.accept}`,
    "-H",
    `Accept-Language: ${REQUEST_HEADERS["accept-language"]}`,
    url,
  ];
  const { stdout } = await execFileAsync("curl", args, { maxBuffer: 20 * 1024 * 1024 });
  return extractCompaniesMarketCapPeSeries(stdout);
}

function extractCompaniesMarketCapMarketCapSeries(html) {
  const match = html.match(/\bdata\s*=\s*(\[[\s\S]*?\]);/);
  if (!match) return [];

  let rawRows;
  try {
    rawRows = JSON.parse(match[1]);
  } catch {
    return [];
  }

  return rawRows
    .map((row) => {
      const timestamp = Number(row?.d);
      const marketCapUnits = Number(row?.m);
      if (!Number.isFinite(timestamp) || !Number.isFinite(marketCapUnits)) return null;
      return {
        dateKey: new Date(timestamp * 1000).toISOString().slice(0, 10),
        marketCapUsd: marketCapUnits * 100_000,
      };
    })
    .filter(Boolean)
    .sort((left, right) => left.dateKey.localeCompare(right.dateKey));
}

async function fetchCompaniesMarketCapMarketCapSeries(companySource) {
  const slug = COMPANIES_MARKET_CAP_SLUGS[companySource.id] || companySource.id;
  const url = `${COMPANIES_MARKET_CAP_BASE}/${slug}/marketcap/`;
  const args = [
    "-L",
    "-sS",
    "--fail",
    "--compressed",
    "--retry",
    "3",
    "--retry-delay",
    "1",
    "--connect-timeout",
    "15",
    "--max-time",
    "45",
    "-H",
    `User-Agent: ${REQUEST_HEADERS["user-agent"]}`,
    "-H",
    `Accept: ${REQUEST_HEADERS.accept}`,
    "-H",
    `Accept-Language: ${REQUEST_HEADERS["accept-language"]}`,
    url,
  ];
  const { stdout } = await execFileAsync("curl", args, { maxBuffer: 30 * 1024 * 1024 });
  return extractCompaniesMarketCapMarketCapSeries(stdout);
}

function extractCompaniesMarketCapNetAssetsSeries(html) {
  const match = html.match(/\bdata\s*=\s*(\[[\s\S]*?\]);/);
  if (!match) return [];

  let rawRows;
  try {
    rawRows = JSON.parse(match[1]);
  } catch {
    return [];
  }

  const byPeriod = new Map();
  rawRows.forEach((row) => {
    const timestamp = Number(row?.d);
    const equity = Number(row?.v);
    if (!Number.isFinite(timestamp) || !Number.isFinite(equity)) return;
    const dateKey = new Date(timestamp * 1000).toISOString().slice(0, 10);
    const period = toQuarterLabel(dateKey);
    if (!period) return;
    byPeriod.set(period, { period, equity, dateKey });
  });

  return [...byPeriod.values()].sort((left, right) => comparePeriods(left.period, right.period));
}

async function fetchCompaniesMarketCapNetAssetsSeries(companySource) {
  const slug = COMPANIES_MARKET_CAP_SLUGS[companySource.id] || companySource.id;
  const url = `${COMPANIES_MARKET_CAP_BASE}/${slug}/net-assets/`;
  const args = [
    "-L",
    "-sS",
    "--fail",
    "--compressed",
    "--retry",
    "3",
    "--retry-delay",
    "1",
    "--connect-timeout",
    "15",
    "--max-time",
    "45",
    "-H",
    `User-Agent: ${REQUEST_HEADERS["user-agent"]}`,
    "-H",
    `Accept: ${REQUEST_HEADERS.accept}`,
    "-H",
    `Accept-Language: ${REQUEST_HEADERS["accept-language"]}`,
    url,
  ];
  const { stdout } = await execFileAsync("curl", args, { maxBuffer: 20 * 1024 * 1024 });
  return extractCompaniesMarketCapNetAssetsSeries(stdout);
}

function calendarQuarterEndDate(period) {
  const parsed = parsePeriod(period);
  if (!parsed) return null;
  const month = parsed.quarter * 3;
  const day = new Date(Date.UTC(parsed.year, month, 0)).getUTCDate();
  return `${parsed.year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function findLatestMarketCapOnOrBefore(rows, targetDate, maxAgeDays = 45) {
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index];
    if (row.dateKey > targetDate) continue;
    const ageDays = Math.round((Date.parse(targetDate) - Date.parse(row.dateKey)) / 86400000);
    if (ageDays < 0 || ageDays > maxAgeDays) return null;
    return row.marketCapUsd;
  }
  return null;
}

function deriveMissingPeFromMarketCap(companyData, periods, marketCapRows) {
  const changedPeriods = new Set();
  let changedPoints = 0;

  periods.forEach((period, index) => {
    if (Number.isFinite(companyData.pe?.[period]) || index < 3) return;
    const windowPeriods = periods.slice(index - 3, index + 1);
    const earnings = windowPeriods.map((windowPeriod) => companyData.earnings?.[windowPeriod]);
    if (!earnings.every(Number.isFinite)) return;
    const ttmEarnings = earnings.reduce((sum, value) => sum + value, 0);
    if (!Number.isFinite(ttmEarnings) || ttmEarnings <= 0) return;

    const targetDate = companyData.periodEndDates?.[period] || calendarQuarterEndDate(period);
    if (!targetDate) return;
    const marketCapUsd = findLatestMarketCapOnOrBefore(marketCapRows, targetDate);
    if (!Number.isFinite(marketCapUsd) || marketCapUsd <= 0) return;

    const pe = marketCapUsd / ttmEarnings;
    if (!Number.isFinite(pe) || pe <= 0) return;
    if (setSeriesValueIfMissing(companyData.pe, period, pe)) {
      changedPoints += 1;
      changedPeriods.add(period);
    }
  });

  return { changedPoints, changedPeriods };
}

async function fetchCompanyBalanceSheetRows(slug) {
  const url = `${STOCK_ANALYSIS_BASE}/${slug}/financials/balance-sheet/?p=quarterly`;
  const args = [
    "-L",
    "-sS",
    "--fail",
    "--compressed",
    "--retry",
    "3",
    "--retry-delay",
    "1",
    "--connect-timeout",
    "15",
    "--max-time",
    "45",
    "-H",
    `User-Agent: ${REQUEST_HEADERS["user-agent"]}`,
    "-H",
    `Accept: ${REQUEST_HEADERS.accept}`,
    "-H",
    `Accept-Language: ${REQUEST_HEADERS["accept-language"]}`,
    "-H",
    `Cache-Control: ${REQUEST_HEADERS["cache-control"]}`,
    url,
  ];
  const { stdout } = await execFileAsync("curl", args, { maxBuffer: 20 * 1024 * 1024 });
  const html = stdout;
  const rows = extractBalanceSheetSeries(html);
  const financialCurrency = extractFinancialCurrency(html);
  return { rows, financialCurrency };
}

function clearForecastFlags(company, metricKey, actualPeriods) {
  const set = new Set(company.forecastFlags[metricKey] || []);
  actualPeriods.forEach((period) => set.delete(period));
  company.forecastFlags[metricKey] = normalizeForecastList([...set]);
}

function sortObjectByPeriodKeys(series, validPeriods = null) {
  const entries = Object.entries(series || {})
    .filter(([period]) => !validPeriods || validPeriods.has(period));
  entries.sort((a, b) => comparePeriods(a[0], b[0]));
  const next = {};
  entries.forEach(([key, value]) => {
    next[key] = value;
  });
  return next;
}

function findQuarterlyRevenueAnomalies(series) {
  const anomalies = new Set();
  const entries = Object.entries(series || {})
    .filter(([, value]) => Number.isFinite(value))
    .sort((left, right) => comparePeriods(left[0], right[0]));

  entries.forEach(([period, value], index) => {
    if (value <= 0) {
      anomalies.add(period);
      return;
    }

    const previous = entries[index - 1]?.[1];
    const next = entries[index + 1]?.[1];
    if (!Number.isFinite(previous) || !Number.isFinite(next) || previous <= 0 || next <= 0) return;

    const upperNeighbor = Math.max(previous, next);
    const lowerNeighbor = Math.min(previous, next);
    if (value > upperNeighbor * 2.5 || value < lowerNeighbor * 0.4) {
      anomalies.add(period);
    }
  });

  return anomalies;
}

function isConflictingActualValue(existingValue, nextValue, upperRatio = 2.5, lowerRatio = 0.4) {
  if (!Number.isFinite(existingValue) || !Number.isFinite(nextValue)) return false;
  if (existingValue <= 0 || nextValue <= 0) return false;
  return nextValue > existingValue * upperRatio || nextValue < existingValue * lowerRatio;
}

function findNearestFiniteSeriesValue(series, periods, targetPeriod) {
  const sortedPeriods = [...new Set([...periods, targetPeriod])]
    .filter(isPeriodLabel)
    .sort(comparePeriods);
  const targetIndex = sortedPeriods.indexOf(targetPeriod);
  if (targetIndex < 0) return null;

  for (let offset = 1; offset < sortedPeriods.length; offset += 1) {
    const after = sortedPeriods[targetIndex + offset];
    if (after && Number.isFinite(series?.[after])) return series[after];

    const before = sortedPeriods[targetIndex - offset];
    if (before && Number.isFinite(series?.[before])) return series[before];
  }

  return null;
}

function isCompatibleHistoricalBackfillValue(series, periods, period, value, upperRatio = 4, lowerRatio = 0.25) {
  if (!Number.isFinite(value)) return false;
  const referenceValue = findNearestFiniteSeriesValue(series, periods, period);
  if (!Number.isFinite(referenceValue)) return true;
  if (value === 0 || referenceValue === 0) return true;

  const absValue = Math.abs(value);
  const absReference = Math.abs(referenceValue);
  if (absValue < 1 || absReference < 1) return true;

  return absValue <= absReference * upperRatio && absValue >= absReference * lowerRatio;
}

function sanitizeSeriesQuality(companyData) {
  const changedPeriods = new Set();
  const revenuePeriods = new Set();
  let changedPoints = 0;

  Object.entries(companyData.grossMargin || {}).forEach(([period, value]) => {
    if (!Number.isFinite(value)) return;
    if (Math.abs(value) < 0.000001 || value > 100 || value < -100) {
      if (companyData.grossMargin[period] === null) return;
      companyData.grossMargin[period] = null;
      changedPoints += 1;
      changedPeriods.add(period);
    }
  });

  findQuarterlyRevenueAnomalies(companyData.revenue).forEach((period) => {
    if (companyData.revenue[period] !== null) {
      companyData.revenue[period] = null;
      changedPoints += 1;
      changedPeriods.add(period);
      revenuePeriods.add(period);
    }
    if (companyData.revenueGrowth[period] !== null) {
      companyData.revenueGrowth[period] = null;
      changedPoints += 1;
      changedPeriods.add(period);
    }
  });

  Object.entries(companyData.netAssets || {}).forEach(([period, value]) => {
    if (!Number.isFinite(value)) return;
    if (Math.abs(value) < 1) {
      if (companyData.netAssets[period] !== null) {
        companyData.netAssets[period] = null;
        changedPoints += 1;
        changedPeriods.add(period);
      }
      if (companyData.roe[period] !== null) {
        companyData.roe[period] = null;
        changedPoints += 1;
        changedPeriods.add(period);
      }
    }
  });

  return { changedPoints, changedPeriods, revenuePeriods };
}

function trimLeadingDisconnectedPeriods(series, periods, minimumContinuousLength = 4) {
  const trimmedPeriods = new Set();
  let currentRun = [];
  let firstContinuousStart = null;
  let firstFinitePeriod = null;
  let leadingFinitePeriods = [];

  periods.forEach((period) => {
    const value = series?.[period];
    if (Number.isFinite(value)) {
      if (!firstFinitePeriod) firstFinitePeriod = period;
      if (!firstContinuousStart) {
        leadingFinitePeriods.push(period);
      }
      currentRun.push(period);
      return;
    }

    if (currentRun.length >= minimumContinuousLength && !firstContinuousStart) {
      firstContinuousStart = currentRun[0];
    }
    currentRun = [];
  });

  if (!firstContinuousStart && currentRun.length >= minimumContinuousLength) {
    firstContinuousStart = currentRun[0];
  }

  if (!firstContinuousStart) {
    return trimmedPeriods;
  }

  if (!firstFinitePeriod || comparePeriods(firstFinitePeriod, firstContinuousStart) >= 0) {
    return trimmedPeriods;
  }

  const hasGapBeforeContinuousStart = periods.some(
    (period) =>
      comparePeriods(period, firstFinitePeriod) > 0 &&
      comparePeriods(period, firstContinuousStart) < 0 &&
      !Number.isFinite(series?.[period]),
  );

  if (!hasGapBeforeContinuousStart) {
    return trimmedPeriods;
  }

  // Keep substantial early history even if it contains a few gaps. The trim is meant
  // for isolated front fragments, not multi-year historical backfills.
  if (leadingFinitePeriods.length >= 6) {
    return trimmedPeriods;
  }

  for (const period of periods) {
    if (comparePeriods(period, firstContinuousStart) >= 0) break;
    if (Number.isFinite(series?.[period])) {
      series[period] = null;
      trimmedPeriods.add(period);
    }
  }

  return trimmedPeriods;
}

function trimLeadingDisconnectedSeries(companyData, periods) {
  const changedPeriods = new Set();
  let changedPoints = 0;

  const revenueTrimmed = trimLeadingDisconnectedPeriods(companyData.revenue, periods);
  revenueTrimmed.forEach((period) => {
    changedPeriods.add(period);
    changedPoints += 1;
    if (companyData.revenueGrowth[period] !== null) {
      companyData.revenueGrowth[period] = null;
      changedPoints += 1;
    }
  });

  const earningsTrimmed = trimLeadingDisconnectedPeriods(companyData.earnings, periods);
  earningsTrimmed.forEach((period) => {
    changedPeriods.add(period);
    changedPoints += 1;
    if (companyData.roe[period] !== null) {
      companyData.roe[period] = null;
      changedPoints += 1;
    }
  });

  const netAssetsTrimmed = trimLeadingDisconnectedPeriods(companyData.netAssets, periods);
  netAssetsTrimmed.forEach((period) => {
    changedPeriods.add(period);
    changedPoints += 1;
    if (companyData.roe[period] !== null) {
      companyData.roe[period] = null;
      changedPoints += 1;
    }
  });

  [
    companyData.operatingIncome,
    companyData.grossMargin,
    companyData.pe,
    companyData.roe,
    companyData.revenueGrowth,
  ].forEach((series) => {
    trimLeadingDisconnectedPeriods(series, periods).forEach((period) => {
      changedPeriods.add(period);
      changedPoints += 1;
    });
  });

  return { changedPoints, changedPeriods, revenuePeriods: revenueTrimmed };
}

function isCuratedRevenueLikelyReliable(financial) {
  const revenueBn = Number(financial?.revenueBn);
  if (!Number.isFinite(revenueBn) || revenueBn <= 0) return false;

  const grossMarginPct = Number(financial?.grossMarginPct);
  if (Number.isFinite(grossMarginPct) && (grossMarginPct < -100 || grossMarginPct > 100)) {
    return false;
  }

  const grossProfitBn = Number(financial?.grossProfitBn);
  if (Number.isFinite(grossProfitBn) && grossProfitBn > revenueBn * 1.05) {
    return false;
  }

  const costOfRevenueBn = Number(financial?.costOfRevenueBn);
  if (Number.isFinite(costOfRevenueBn) && costOfRevenueBn > revenueBn * 1.1) {
    return false;
  }

  if (Number.isFinite(grossProfitBn) && Number.isFinite(costOfRevenueBn)) {
    const reconstructedRevenueBn = grossProfitBn + costOfRevenueBn;
    const toleranceBn = Math.max(0.25, Math.abs(reconstructedRevenueBn) * 0.1);
    if (Math.abs(reconstructedRevenueBn - revenueBn) > toleranceBn) {
      return false;
    }
  }

  return true;
}

function isCuratedOperatingIncomeLikelyReliable(financial) {
  if (!Number.isFinite(financial?.operatingIncomeBn)) return false;
  if (financial?.parserFinancialFieldSources?.operatingIncomeBn !== "official") return false;
  if (financial?.parserFinancialValidation?.status !== "high") return false;

  const revenueBn = Number(financial.revenueBn);
  const grossProfitBn = Number(financial.grossProfitBn);
  const operatingExpensesBn = Number(financial.operatingExpensesBn);
  const operatingIncomeBn = Number(financial.operatingIncomeBn);
  if (
    !Number.isFinite(revenueBn) ||
    revenueBn <= 0 ||
    !Number.isFinite(grossProfitBn) ||
    !Number.isFinite(operatingExpensesBn)
  ) {
    return false;
  }

  // Guard against providers mapping total costs and expenses to operating
  // expenses (notably oil majors), which can produce a plausible-looking but
  // economically incorrect negative operating income.
  if (grossProfitBn > 0 && operatingExpensesBn > grossProfitBn * 1.5) return false;

  const reconstructedOperatingIncomeBn = grossProfitBn - operatingExpensesBn;
  const toleranceBn = Math.max(0.01, Math.abs(operatingIncomeBn) * 0.02);
  return Math.abs(reconstructedOperatingIncomeBn - operatingIncomeBn) <= toleranceBn;
}

function collectCuratedReportDateCandidates(value, candidates = []) {
  if (!value || typeof value !== "object") return candidates;

  Object.entries(value).forEach(([key, item]) => {
    if (
      /^(?:statementFilingDate|filingDate|reportDate|releaseDate|publishedDate)$/.test(key) &&
      typeof item === "string" &&
      isIsoDateKey(item)
    ) {
      candidates.push(item);
      return;
    }

    if (item && typeof item === "object") {
      collectCuratedReportDateCandidates(item, candidates);
    }
  });

  return candidates;
}

function getCuratedReportDate(financial) {
  const periodEnd = String(financial?.periodEnd || "");
  const periodEndMs = Date.parse(`${periodEnd}T00:00:00Z`);
  const candidates = [...new Set(collectCuratedReportDateCandidates(financial))]
    .map((dateKey) => ({ dateKey, ms: Date.parse(`${dateKey}T00:00:00Z`) }))
    .filter((candidate) => Number.isFinite(candidate.ms));

  if (Number.isFinite(periodEndMs)) {
    const afterPeriodEnd = candidates
      .filter((candidate) => {
        const daysAfterEnd = Math.round((candidate.ms - periodEndMs) / 86400000);
        return daysAfterEnd > 0 && daysAfterEnd <= 220;
      })
      .sort((left, right) => left.ms - right.ms);

    if (afterPeriodEnd[0]) return afterPeriodEnd[0].dateKey;
    return null;
  }

  return candidates.sort((left, right) => left.ms - right.ms)[0]?.dateKey ?? null;
}

function applyCuratedQuarterlyOverrides(companyData, curatedCompany) {
  if (!curatedCompany?.financials || !Array.isArray(curatedCompany?.quarters)) {
    return {
      changedPoints: 0,
      changedPeriods: new Set(),
      revenuePeriods: new Set(),
      netIncomePeriods: new Set(),
      operatingIncomePeriods: new Set(),
      grossMarginPeriods: new Set(),
      reportDatePeriods: new Set(),
    };
  }

  const changedPeriods = new Set();
  const revenuePeriods = new Set();
  const netIncomePeriods = new Set();
  const operatingIncomePeriods = new Set();
  const grossMarginPeriods = new Set();
  const reportDatePeriods = new Set();
  let changedPoints = 0;

  curatedCompany.quarters.forEach((period) => {
    const financial = curatedCompany.financials[period];
    if (!financial || typeof financial !== "object") return;

    const usdScaleFactor = releaseScale(financial);
    if (!usdScaleFactor) return;
    if (financial.periodEnd && toQuarterLabel(financial.periodEnd) !== period) return;
    const reportDate = getCuratedReportDate(financial);
    // SEC companyfacts supplies the primary, period-specific filing date. The
    // curated dataset remains a fallback for issuers without an SEC quarter.
    if (!companyData.reportDates[period] && setReportDate(companyData, period, reportDate)) {
      reportDatePeriods.add(period);
      changedPeriods.add(period);
      changedPoints += 1;
    }

    const revenueLooksReliable = isCuratedRevenueLikelyReliable(financial);
    const revenue = Number(financial.revenueBn) * usdScaleFactor * 1e9;
    if (revenueLooksReliable && Number.isFinite(revenue)) {
      revenuePeriods.add(period);
      if (setSeriesValue(companyData.revenue, period, Math.round(revenue))) {
        changedPoints += 1;
        changedPeriods.add(period);
      }
    }

    const netIncome = Number.isFinite(financial.netIncomeBn) ? financial.netIncomeBn * usdScaleFactor * 1e9 : NaN;
    if (Number.isFinite(netIncome)) {
      netIncomePeriods.add(period);
      if (setSeriesValue(companyData.earnings, period, Math.round(netIncome))) {
        changedPoints += 1;
        changedPeriods.add(period);
      }
    }

    if (Number.isFinite(financial.netAssetsBn)
      && setSeriesValue(companyData.netAssets, period, Math.round(financial.netAssetsBn * usdScaleFactor * 1e9))) {
      changedPoints += 1;
      changedPeriods.add(period);
    }
    if (financial.periodEnd && setPeriodEndDate(companyData, period, financial.periodEnd)) {
      changedPoints += 1;
      changedPeriods.add(period);
    }

    const operatingIncome = Number(financial.operatingIncomeBn) * usdScaleFactor * 1e9;
    if (
      isCuratedOperatingIncomeLikelyReliable(financial) &&
      Number.isFinite(operatingIncome)
    ) {
      operatingIncomePeriods.add(period);
      const writeOperating = financial.statementSource === "palantir-sec-earnings-release"
        ? setSeriesValue : setSeriesValueIfMissing;
      if (writeOperating(companyData.operatingIncome, period, Math.round(operatingIncome))) {
        changedPoints += 1;
        changedPeriods.add(period);
      }
    }

    const grossMargin = financial.statementSource === "palantir-sec-earnings-release"
      && Number.isFinite(financial.grossProfitBn) && financial.revenueBn > 0
      ? (financial.grossProfitBn / financial.revenueBn) * 100
      : Number.isFinite(financial.grossMarginPct)
      ? financial.grossMarginPct
      : Number.isFinite(financial.grossProfitBn) && financial.revenueBn > 0
        ? (financial.grossProfitBn / financial.revenueBn) * 100
        : NaN;
    if (revenueLooksReliable && Number.isFinite(grossMargin)) {
      grossMarginPeriods.add(period);
      if (setSeriesValue(companyData.grossMargin, period, grossMargin)) {
        changedPoints += 1;
        changedPeriods.add(period);
      }
    }
  });

  return {
    changedPoints,
    changedPeriods,
    revenuePeriods,
    netIncomePeriods,
    operatingIncomePeriods,
    grossMarginPeriods,
    reportDatePeriods,
  };
}

function applyOfficialHistoricalBackfillOverrides(companyId, companyData, rows) {
  const officialPeriods = COMPANY_OFFICIAL_HISTORICAL_BACKFILL_PERIODS[companyId];
  const changedPeriods = new Set();
  const revenuePeriods = new Set();
  const netIncomePeriods = new Set();
  const grossMarginPeriods = new Set();
  let changedPoints = 0;

  if (!officialPeriods || !Array.isArray(rows)) {
    return { changedPoints, changedPeriods, revenuePeriods, netIncomePeriods, grossMarginPeriods };
  }

  rows.forEach((row) => {
    if (!officialPeriods.has(row.period)) return;
    let rowChanged = false;

    if (Number.isFinite(row.revenue)) {
      revenuePeriods.add(row.period);
      if (setSeriesValue(companyData.revenue, row.period, row.revenue)) {
        changedPoints += 1;
        rowChanged = true;
      }
    }
    if (Number.isFinite(row.netIncome)) {
      netIncomePeriods.add(row.period);
      if (setSeriesValue(companyData.earnings, row.period, row.netIncome)) {
        changedPoints += 1;
        rowChanged = true;
      }
    }
    if (Number.isFinite(row.grossMarginPct)) {
      grossMarginPeriods.add(row.period);
      if (setSeriesValue(companyData.grossMargin, row.period, row.grossMarginPct)) {
        changedPoints += 1;
        rowChanged = true;
      }
    }
    if (rowChanged) changedPeriods.add(row.period);
  });

  return { changedPoints, changedPeriods, revenuePeriods, netIncomePeriods, grossMarginPeriods };
}

function applyOfficialQuarterlyOverrides(companyId, companyData) {
  const overrides = COMPANY_OFFICIAL_QUARTERLY_OVERRIDES[companyId];
  if (!overrides) {
    return {
      changedPoints: 0,
      changedPeriods: new Set(),
      revenuePeriods: new Set(),
      netIncomePeriods: new Set(),
      operatingIncomePeriods: new Set(),
      grossMarginPeriods: new Set(),
      netAssetPeriods: new Set(),
      reportDatePeriods: new Set(),
    };
  }

  const changedPeriods = new Set();
  const revenuePeriods = new Set();
  const netIncomePeriods = new Set();
  const operatingIncomePeriods = new Set();
  const grossMarginPeriods = new Set();
  const netAssetPeriods = new Set();
  const reportDatePeriods = new Set();
  let changedPoints = 0;

  Object.entries(overrides).forEach(([period, values]) => {
    if (Number.isFinite(values.revenue)) {
      revenuePeriods.add(period);
      if (setSeriesValue(companyData.revenue, period, values.revenue)) {
        changedPoints += 1;
        changedPeriods.add(period);
      }
    }

    if (Number.isFinite(values.earnings)) {
      netIncomePeriods.add(period);
      if (setSeriesValue(companyData.earnings, period, values.earnings)) {
        changedPoints += 1;
        changedPeriods.add(period);
      }
    }

    if (Number.isFinite(values.operatingIncome)) {
      operatingIncomePeriods.add(period);
      if (setSeriesValue(companyData.operatingIncome, period, values.operatingIncome)) {
        changedPoints += 1;
        changedPeriods.add(period);
      }
    }

    if (Number.isFinite(values.grossMargin)) {
      grossMarginPeriods.add(period);
      if (setSeriesValue(companyData.grossMargin, period, values.grossMargin)) {
        changedPoints += 1;
        changedPeriods.add(period);
      }
    }

    if (Number.isFinite(values.netAssets)) {
      netAssetPeriods.add(period);
      if (setSeriesValue(companyData.netAssets, period, values.netAssets)) {
        changedPoints += 1;
        changedPeriods.add(period);
      }
    }

    if (setReportDate(companyData, period, values.reportDate)) {
      reportDatePeriods.add(period);
      changedPoints += 1;
      changedPeriods.add(period);
    }

    if (setPeriodEndDate(companyData, period, values.periodEndDate)) {
      changedPoints += 1;
      changedPeriods.add(period);
    }
  });

  return {
    changedPoints,
    changedPeriods,
    revenuePeriods,
    netIncomePeriods,
    operatingIncomePeriods,
    grossMarginPeriods,
    netAssetPeriods,
    reportDatePeriods,
  };
}

async function refreshOperatingIncomeOnly(companySource, companyData, validPeriods, curatedCompany) {
  const changedPeriods = new Set();
  let changedPoints = 0;
  let secPointCount = 0;
  let supplementalPointCount = 0;
  let secHistoryRows = [];
  let supplementalRows = [];

  try {
    const secHistory = await fetchSecQuarterlyHistory(companySource);
    if (secHistory?.rows?.length) {
      secHistoryRows = await usdRows(secHistory.rows, secHistory.reportingCurrency, convertSecHistoryRowsToUsd);
    }
  } catch (error) {
    if (error instanceof ConversionError) throw error;
    console.warn(`  SEC 营业利润补齐失败：${error.message}`);
  }

  try {
    const result = await fetchCompanyRows(companySource.slug);
    supplementalRows = await usdRows(result.rows, result.financialCurrency, convertRowsToUsd);
  } catch (error) {
    if (error instanceof ConversionError) throw error;
    console.warn(`  营业利润补充抓取失败：${error.message}`);
  }

  secHistoryRows.forEach((row) => {
    if (!validPeriods.has(row.period) || !Number.isFinite(row.operatingIncome)) return;
    secPointCount += 1;
    if (setSeriesValue(companyData.operatingIncome, row.period, row.operatingIncome)) {
      changedPoints += 1;
      changedPeriods.add(row.period);
    }
  });

  supplementalRows.forEach((row) => {
    if (!validPeriods.has(row.period) || !Number.isFinite(row.operatingIncome)) return;
    supplementalPointCount += 1;
    if (setSeriesValueIfMissing(companyData.operatingIncome, row.period, row.operatingIncome)) {
      changedPoints += 1;
      changedPeriods.add(row.period);
    }
  });

  let curatedPointCount = 0;
  if (curatedCompany?.financials && Array.isArray(curatedCompany.quarters)) {
    curatedCompany.quarters.forEach((period) => {
      if (!validPeriods.has(period)) return;
      const financial = curatedCompany.financials[period];
      if (!isCuratedOperatingIncomeLikelyReliable(financial)) return;

      const usdScaleFactor = releaseScale(financial);
      if (!usdScaleFactor || (financial.periodEnd && toQuarterLabel(financial.periodEnd) !== period)) return;
      const operatingIncome = Number(financial.operatingIncomeBn) * usdScaleFactor * 1e9;
      if (!Number.isFinite(operatingIncome)) return;

      curatedPointCount += 1;
      if (setSeriesValueIfMissing(companyData.operatingIncome, period, Math.round(operatingIncome))) {
        changedPoints += 1;
        changedPeriods.add(period);
      }
    });
  }

  companyData.operatingIncome = sortObjectByPeriodKeys(companyData.operatingIncome, validPeriods);
  companyData.forecastFlags.operatingIncome = [];

  return {
    changedPoints,
    changedPeriods: [...changedPeriods].sort(comparePeriods),
    secPointCount,
    supplementalPointCount,
    curatedPointCount,
    totalPointCount: Object.values(companyData.operatingIncome).filter(Number.isFinite).length,
  };
}

function updateMeta(data, summary, refreshedAtIso, options = {}) {
  if (!data.meta || typeof data.meta !== "object") {
    data.meta = {};
  }

  data.meta.generatedAt = refreshedAtIso;

  if (Array.isArray(data.periods) && data.periods.length > 0) {
    data.meta.periodRange = `${data.periods[0]}-${data.periods[data.periods.length - 1]}`;
  }

  data.meta.autoRefresh = {
    source: options.operatingIncomeOnly
      ? "SEC CompanyFacts operating income history + StockAnalysis quarterly supplemental data"
      : "StockAnalysis quarterly financials / ratios / balance sheet + CompaniesMarketCap quarterly P/E",
    refreshedAt: refreshedAtIso,
    updatedCompanies: summary.updatedCompanyIds,
    changedPoints: summary.changedPoints,
    changedPeriods: summary.changedPeriods,
  };
}

function summarizeCompanyStats(companyStats) {
  return {
    changedPoints:
      companyStats.revenueChanges +
      companyStats.netIncomeChanges +
      companyStats.operatingIncomeChanges +
      companyStats.peChanges +
      companyStats.netAssetChanges +
      companyStats.grossMarginChanges +
      companyStats.periodEndDateChanges +
      companyStats.qualityFixChanges,
    changedPeriods: [...companyStats.changedPeriods].sort(comparePeriods),
  };
}

export function preserveHistoricalPeriods(current, original) {
  const latest = Object.keys(original.revenue ?? {}).filter(p => Number.isFinite(original.revenue[p])).sort().at(-1);
  if (!latest) return;
  for (const [key, series] of Object.entries(current)) {
    if (!series || Array.isArray(series) || typeof series !== "object") continue;
    if (key === "forecastFlags") {
      for (const flag of new Set([...Object.keys(series), ...Object.keys(original.forecastFlags ?? {})])) {
        series[flag] = [...(original.forecastFlags?.[flag] ?? []).filter(q => q < latest), ...(series[flag] ?? []).filter(q => q >= latest)];
      }
      continue;
    }
    for (const p of new Set([...Object.keys(series), ...Object.keys(original[key] ?? {})])) {
      if (!/^\d{4}Q[1-4]$/.test(p) || p >= latest) continue;
      if (Object.hasOwn(original[key] ?? {}, p)) series[p] = original[key][p];
      else delete series[p];
    }
  }
}

export function validLatestAmounts(current, original, officialRows = []) {
  const latest = Object.keys(current.revenue ?? {}).filter(p => Number.isFinite(current.revenue[p])).sort().at(-1);
  const previous = Object.keys(original.revenue ?? {}).filter(p => p < latest && Number.isFinite(original.revenue[p])).sort().at(-1);
  if (!latest) return true;
  const revenue = current.revenue[latest], income = current.earnings?.[latest];
  if (!(revenue > 0) || !Number.isFinite(income)) return false;
  // Large GAAP losses can be real (e.g. SHAZ acquisition/accounting charges).
  // Require an exact same-period SEC corroboration for newly introduced outliers;
  // an unchanged last-good value must not fail every subsequent refresh.
  const unchanged = revenue === original.revenue?.[latest] && income === original.earnings?.[latest];
  const corroborated = officialRows.some(row => row.period === latest
    && Number.isFinite(row.revenue) && Number.isFinite(row.netIncome)
    && Math.round(row.revenue) === revenue && Math.round(row.netIncome) === income);
  if (Math.abs(income) > revenue * 20 && !unchanged && !corroborated) return false;
  return !previous || !(original.revenue[previous] > 0)
    || revenue / original.revenue[previous] >= .02 && revenue / original.revenue[previous] <= 50;
}

// Compare each changed quarter with the published company, so a malformed
// filing cannot hide behind a more recent, valid quarter or a restatement.
export function validateCompanyUpdates(company, previous = {}, officialRows = []) {
  if (!company || !company.revenue || !company.earnings) return ["missing financial statements"];
  const issues = [];
  const finite = Number.isFinite;
  const amounts = ["revenue", "earnings", "operatingIncome", "netAssets", "capex", "operatingCashFlow", "freeCashFlow"];
  const fields = [...amounts, "periodEndDates", "reportDates", "grossMargin", "revenueGrowth", "roe"];
  const quarters = new Set(fields.flatMap(key => [...Object.keys(company[key] ?? {}), ...Object.keys(previous[key] ?? {})]));
  for (const source of [company, previous]) {
    for (const list of Object.values(source.forecastFlags ?? {})) {
      if (!Array.isArray(list) || list.some(q => typeof q !== "string")) return ["invalid forecast flags"];
      for (const q of list) quarters.add(q);
    }
  }
  if (!validLatestAmounts(company, previous, officialRows)) issues.push("invalid latest revenue or earnings");
  for (const q of quarters) {
    const changed = key => (company[key]?.[q] ?? null) !== (previous[key]?.[q] ?? null);
    const changedFlag = key => Boolean(company.forecastFlags?.[key]?.includes(q)) !== Boolean(previous.forecastFlags?.[key]?.includes(q));
    if (!fields.some(changed) && ![...FORECAST_KEYS, "netAssets"].some(changedFlag)) continue;
    if (!isPeriodLabel(q)) { issues.push("invalid quarter " + q); continue; }
    const revenue = company.revenue[q], income = company.earnings[q];
    const end = company.periodEndDates?.[q], filed = company.reportDates?.[q];
    const gross = company.grossMargin?.[q];
    for (const key of amounts) {
      const amount = company[key]?.[q];
      if (changed(key) && amount != null && (!finite(amount) || Math.abs(amount) > Number.MAX_SAFE_INTEGER)) {
        issues.push(q + " invalid USD amount: " + key);
      }
    }
    if (changed("revenue") || changed("earnings")) {
      if (finite(previous.revenue?.[q]) && finite(previous.earnings?.[q]) &&
          !(finite(revenue) && finite(income))) issues.push(q + " published financials lost");
      if (finite(revenue)) {
        const baseline = previous.revenue?.[q];
        if (revenue <= 0 || (baseline > 0 && (revenue / baseline < .02 || revenue / baseline > 50))) {
          issues.push(q + " invalid revenue scale");
        }
        if (Math.abs(income) > revenue * 20 && !officialRows.some(row => row.period === q &&
          Math.round(row.revenue) === revenue && Math.round(row.netIncome) === income)) {
          issues.push(q + " unconfirmed income outlier");
        }
      }
    }
    if (finite(revenue) && (changed("periodEndDates") || changed("revenue") || changed("earnings"))) {
      if (!validDate(end) || toQuarterLabel(end) !== q) issues.push(q + " misaligned period end");
      else if (Object.entries(company.periodEndDates ?? {}).some(([other, date]) =>
        other !== q && date === end && finite(company.revenue[other]))) issues.push(q + " duplicate period end");
    }
    if (filed && (changed("reportDates") || changed("periodEndDates")) &&
        (!validDate(filed) || (end && filed < end) || filed > new Date().toISOString().slice(0, 10))) {
      issues.push(q + " invalid filing date");
    }
    if (changed("grossMargin") && gross != null && (!finite(gross) || Math.abs(gross) > 100)) {
      issues.push(q + " invalid gross margin");
    }
    if (changed("capex") && company.capex?.[q] < 0) issues.push(q + " negative capital spending needs source review");
    const fcf = company.freeCashFlow?.[q];
    if (fcf != null && ["freeCashFlow", "operatingCashFlow", "capex"].some(changed) &&
        (!finite(company.operatingCashFlow?.[q]) || !finite(company.capex?.[q]) ||
          fcf !== company.operatingCashFlow[q] - company.capex[q])) issues.push(q + " invalid free cash flow");
    issues.push(...derivedIssues(company, q));
    if (changed("revenue")) {
      const next = (Number(q.slice(0, 4)) + 1) + q.slice(4);
      if (finite(company.revenue[next]) || finite(company.revenueGrowth?.[next])) issues.push(...derivedIssues(company, next));
    }
  }
  for (const year of new Set([...quarters].filter(isPeriodLabel).map(q => q.slice(0, 4)))) {
    const periods = [1, 2, 3, 4].map(n => year + "Q" + n);
    for (const metric of ["revenue", "earnings"]) {
      const value = company[metric][periods[0]];
      if (finite(value) && value !== 0 && periods.every(q => company[metric][q] === value) &&
          periods.some(q => previous[metric]?.[q] !== value)) {
        issues.push(year + " " + metric + " repeats across four quarters");
      }
    }
  }
  return [...new Set(issues)];
}

async function run() {
  const options = parseArgs(process.argv.slice(2));
  const curatedQuarterlyDataset = await loadCuratedQuarterlyDataset();
  const historicalSecBackfill = options.operatingIncomeOnly || options.latestOnly
    ? {}
    : await loadHistoricalSecBackfill();

  let selectedCompanies = options.companyIds
    ? COMPANY_SOURCES.filter((company) => options.companyIds.has(company.id))
    : COMPANY_SOURCES;

  if (selectedCompanies.length === 0) {
    throw new Error("未匹配到任何公司，请检查 --company 参数。");
  }

  const rawData = await readFile(DATA_JS_PATH, "utf8");
  const data = parseDataJs(rawData);
  if(!options.companyIds) {
    selectedCompanies=selectedCompanies.filter(c=>inEarningsWindow(data.companies?.[c.id]));
    if (!selectedCompanies.length) {
      await writeRefreshReport("financials", [], { checkedCompanies: [] });
      console.log("Outside all company release windows; no financial refresh.");
      return;
    }
  }

  if (!data.companies || typeof data.companies !== "object") {
    throw new Error("data.js 缺少 companies 对象。");
  }

  const periodSet = new Set((Array.isArray(data.periods) ? data.periods : []).filter(isPeriodLabel));
  const original = parseDataJs(rawData);
  const issues = [];
  const reject = (companyId, message) => {
    issues.push({ companyId, message });
    console.error(companyId + ": " + message);
  };
  const officialValidationRows = new Map();

  for (let index = 0; index < selectedCompanies.length; index += 1) {
    const companySource = selectedCompanies[index];
    const companyData = data.companies[companySource.id] || (data.companies[companySource.id] = {});

    ensureCompanyShape(companyData);
    console.log(`抓取 ${companySource.ticker} (${companySource.name})...`);

    if (options.operatingIncomeOnly) {
      let operatingIncomeResult;
      try {
        operatingIncomeResult = await refreshOperatingIncomeOnly(
          companySource, companyData, periodSet,
          curatedQuarterlyDataset.get(normalizeTickerForSec(companySource.ticker)),
        );
      } catch (error) {
        if (!(error instanceof ConversionError)) throw error;
        reject(companySource.id, error.message);
        continue;
      }
      console.log(
        `  营业利润：SEC ${operatingIncomeResult.secPointCount} 点，补充 ${operatingIncomeResult.supplementalPointCount} 点，本地官方季度 ${operatingIncomeResult.curatedPointCount} 点，当前共 ${operatingIncomeResult.totalPointCount} 个季度，新增/修正 ${operatingIncomeResult.changedPoints} 点`,
      );
      if (index < selectedCompanies.length - 1) await sleep(250);
      continue;
    }

    let rows;
    let financialCurrency;
    let ratioRows = [];
    let marketCapRows = [];
    let historicalNetAssetRows = [];
    let balanceRows = [];
    let secHistoryRows = [];
    let historicalBackfillRows = [];

    try {
      const secHistory = await fetchSecQuarterlyHistory(companySource);
      if (secHistory?.rows?.length) {
        secHistoryRows = await usdRows(secHistory.rows, secHistory.reportingCurrency, convertSecHistoryRowsToUsd);
        if (secHistoryRows.length > 0) {
          console.log(`  已载入 SEC 完整历史：${secHistoryRows[0].period} -> ${secHistoryRows.at(-1).period}`);
        }
      }
    } catch (error) {
      if (error instanceof ConversionError) {
        reject(companySource.id, error.message);
        continue;
      }
      console.warn(`  SEC 历史补齐失败：${error.message}`);
    }

    const historicalBackfill = historicalSecBackfill[companySource.id];
    if (historicalBackfill?.rows?.length) {
      try {
        const native = sanitizeHistoricalBackfillRows(companySource.id, historicalBackfill.rows);
        historicalBackfillRows = await usdRows(native, historicalBackfill.reportingCurrency, convertSecHistoryRowsToUsd);
        if (historicalBackfillRows.length > 0) {
          console.log(`  已载入历史 SEC 回填：${historicalBackfillRows[0].period} -> ${historicalBackfillRows.at(-1).period}`);
        }
      } catch (error) {
        if (error instanceof ConversionError) {
          reject(companySource.id, error.message);
          continue;
        }
        console.warn(`  历史 SEC 回填载入失败：${error.message}`);
        historicalBackfillRows = [];
      }
    }

    try {
      const result = await fetchCompanyRows(companySource.slug);
      rows = result.rows;
      financialCurrency = result.financialCurrency;
    } catch (error) {
      console.warn(`  抓取失败：${error.message}`);
      rows = [];
      financialCurrency = "USD";
      console.log("  尝试使用其它季度来源");
    }

    if (!options.latestOnly) {
      try {
        ratioRows = await fetchCompanyRatios(companySource.slug);
      } catch (error) {
        console.warn(`  P/E 抓取失败：${error.message}`);
      }

      try {
        const historicalPeRows = await fetchCompaniesMarketCapPeSeries(companySource);
        if (historicalPeRows.length > 0) {
          ratioRows = [...ratioRows, ...historicalPeRows];
        }
      } catch (error) {
        console.warn(`  CompaniesMarketCap P/E 抓取失败：${error.message}`);
      }

      try {
        marketCapRows = await fetchCompaniesMarketCapMarketCapSeries(companySource);
      } catch (error) {
        console.warn(`  CompaniesMarketCap 市值抓取失败：${error.message}`);
      }

      try {
        historicalNetAssetRows = await fetchCompaniesMarketCapNetAssetsSeries(companySource);
      } catch (error) {
        console.warn(`  CompaniesMarketCap 净资产抓取失败：${error.message}`);
      }

      try {
        const result = await fetchCompanyBalanceSheetRows(companySource.slug);
        balanceRows = await usdRows(result.rows, result.financialCurrency, convertBalanceSheetRowsToUsd);
      } catch (error) {
        if (error instanceof ConversionError) {
          reject(companySource.id, error.message);
          continue;
        }
        console.warn(`  净资产抓取失败：${error.message}`);
      }
    }

    try {
      rows = await usdRows(rows, financialCurrency, convertRowsToUsd);
    } catch (error) {
      reject(companySource.id, error.message);
      continue;
    }

    rows = preferIssuerAmounts(companySource, rows, secHistoryRows);

    if (companySource.id === "tsmc") {
      const overridden = applyTsmcOfficialOverrides(rows);
      rows = overridden.rows;
      if (overridden.appliedPeriods.length > 0) {
        console.log(`  已应用台积电官方口径修正：${overridden.appliedPeriods.join(", ")}`);
      }
    }

    const companyStats = {
      revenueChanges: 0,
      netIncomeChanges: 0,
      operatingIncomeChanges: 0,
      peChanges: 0,
      netAssetChanges: 0,
      grossMarginChanges: 0,
      qualityFixChanges: 0,
      periodEndDateChanges: 0,
      changedPeriods: new Set(),
    };

    const revenueActual = new Set();
    const netIncomeActual = new Set();
    const operatingIncomeActual = new Set();
    const grossMarginActual = new Set();
    const qualityReferencePeriods = [...periodSet].sort(comparePeriods);

    historicalBackfillRows.forEach((row) => {
      periodSet.add(row.period);

      if (!companyData.periodEndDates[row.period] && setPeriodEndDate(companyData, row.period, row.dateKey)) {
        companyStats.periodEndDateChanges += 1;
        companyStats.changedPeriods.add(row.period);
      }
      if (setReportDate(companyData, row.period, row.reportDate)) {
        companyStats.periodEndDateChanges += 1;
        companyStats.changedPeriods.add(row.period);
      }

      const useRevenue = isCompatibleHistoricalBackfillValue(
        companyData.revenue,
        qualityReferencePeriods,
        row.period,
        row.revenue,
      );
      const useNetIncome = isCompatibleHistoricalBackfillValue(
        companyData.earnings,
        qualityReferencePeriods,
        row.period,
        row.netIncome,
        6,
        0.15,
      );

      if (useRevenue && Number.isFinite(row.revenue)) {
        revenueActual.add(row.period);
        const changed = setSeriesValue(companyData.revenue, row.period, row.revenue);
        if (changed) {
          companyStats.revenueChanges += 1;
          companyStats.changedPeriods.add(row.period);
        }
      }

      if (useNetIncome && Number.isFinite(row.netIncome)) {
        netIncomeActual.add(row.period);
        const changed = setSeriesValue(companyData.earnings, row.period, row.netIncome);
        if (changed) {
          companyStats.netIncomeChanges += 1;
          companyStats.changedPeriods.add(row.period);
        }
      }

      if (useRevenue && Number.isFinite(row.grossMarginPct)) {
        grossMarginActual.add(row.period);
        const changed = setSeriesValue(companyData.grossMargin, row.period, row.grossMarginPct);
        if (changed) {
          companyStats.grossMarginChanges += 1;
          companyStats.changedPeriods.add(row.period);
        }
      }
    });

    secHistoryRows.forEach((row) => {
      periodSet.add(row.period);

      if (setPeriodEndDate(companyData, row.period, row.dateKey)) {
        companyStats.periodEndDateChanges += 1;
        companyStats.changedPeriods.add(row.period);
      }

      if (Number.isFinite(row.revenue)) {
        revenueActual.add(row.period);
        const changed = setSeriesValue(companyData.revenue, row.period, row.revenue);
        if (changed) {
          companyStats.revenueChanges += 1;
          companyStats.changedPeriods.add(row.period);
        }
      }

      if (Number.isFinite(row.netIncome)) {
        netIncomeActual.add(row.period);
        const changed = setSeriesValue(companyData.earnings, row.period, row.netIncome);
        if (changed) {
          companyStats.netIncomeChanges += 1;
          companyStats.changedPeriods.add(row.period);
        }
      }

      if (Number.isFinite(row.operatingIncome)) {
        operatingIncomeActual.add(row.period);
        const changed = setSeriesValue(companyData.operatingIncome, row.period, row.operatingIncome);
        if (changed) {
          companyStats.operatingIncomeChanges += 1;
          companyStats.changedPeriods.add(row.period);
        }
      }

      if (Number.isFinite(row.grossMarginPct)) {
        grossMarginActual.add(row.period);
        const changed = setSeriesValue(companyData.grossMargin, row.period, row.grossMarginPct);
        if (changed) {
          companyStats.grossMarginChanges += 1;
          companyStats.changedPeriods.add(row.period);
        }
      }

      if (Number.isFinite(row.netAssets)) {
        const changed = setSeriesValue(companyData.netAssets, row.period, row.netAssets);
        if (changed) {
          companyStats.netAssetChanges += 1;
          companyStats.changedPeriods.add(row.period);
        }
      }

      const previousReportDate = companyData.reportDates[row.period];
      if ((!previousReportDate || row.reportDate < previousReportDate || previousReportDate <= row.dateKey)
        && setReportDate(companyData, row.period, row.reportDate)) {
        companyStats.periodEndDateChanges += 1;
        companyStats.changedPeriods.add(row.period);
      }
    });

    rows.forEach((row) => {
      periodSet.add(row.period);
      // SEC supplies the actual fiscal end. A provider may normalize it to
      // a month boundary or attach the earlier quarter's date.
      if (!companyData.periodEndDates[row.period] && setPeriodEndDate(companyData, row.period, row.dateKey)) {
        companyStats.periodEndDateChanges += 1;
        companyStats.changedPeriods.add(row.period);
      }
      if (!companyData.reportDates[row.period] && setReportDate(companyData, row.period, row.reportDate)) {
        companyStats.periodEndDateChanges += 1;
        companyStats.changedPeriods.add(row.period);
      }

      if (Number.isFinite(row.revenue)) {
        const currentRevenue = companyData.revenue[row.period];
        const keepPreferredActual =
          revenueActual.has(row.period) &&
          isConflictingActualValue(currentRevenue, row.revenue);
        if (!keepPreferredActual) {
          revenueActual.add(row.period);
          const changed = setSeriesValue(companyData.revenue, row.period, row.revenue);
          if (changed) {
            companyStats.revenueChanges += 1;
            companyStats.changedPeriods.add(row.period);
          }
        }
      }

      if (Number.isFinite(row.netIncome)) {
        const currentEarnings = companyData.earnings[row.period];
        const keepPreferredActual =
          netIncomeActual.has(row.period) &&
          isConflictingActualValue(Math.abs(currentEarnings), Math.abs(row.netIncome), 4, 0.25);
        if (!keepPreferredActual) {
          netIncomeActual.add(row.period);
          const changed = setSeriesValue(companyData.earnings, row.period, row.netIncome);
          if (changed) {
            companyStats.netIncomeChanges += 1;
            companyStats.changedPeriods.add(row.period);
          }
        }
      }

      if (Number.isFinite(row.operatingIncome)) {
        const currentOperatingIncome = companyData.operatingIncome[row.period];
        const keepPreferredActual =
          operatingIncomeActual.has(row.period) &&
          isConflictingActualValue(
            Math.abs(currentOperatingIncome),
            Math.abs(row.operatingIncome),
            4,
            0.25,
          );
        if (!keepPreferredActual) {
          operatingIncomeActual.add(row.period);
          const changed = setSeriesValue(
            companyData.operatingIncome,
            row.period,
            row.operatingIncome,
          );
          if (changed) {
            companyStats.operatingIncomeChanges += 1;
            companyStats.changedPeriods.add(row.period);
          }
        }
      }

      if (Number.isFinite(row.grossMarginPct)) {
        const currentGrossMargin = companyData.grossMargin[row.period];
        const revenueConflict =
          revenueActual.has(row.period) &&
          isConflictingActualValue(companyData.revenue[row.period], row.revenue);
        const keepPreferredActual =
          grossMarginActual.has(row.period) &&
          Number.isFinite(currentGrossMargin) &&
          Math.abs(row.grossMarginPct - currentGrossMargin) > 25;
        if (!revenueConflict && !keepPreferredActual) {
          grossMarginActual.add(row.period);
          const changed = setSeriesValue(companyData.grossMargin, row.period, row.grossMarginPct);
          if (changed) {
            companyStats.grossMarginChanges += 1;
            companyStats.changedPeriods.add(row.period);
          }
        }
      }
    });

    ratioRows.forEach((row) => {
      if (!periodSet.has(row.period)) return;
      const changed = setSeriesValueIfMissing(companyData.pe, row.period, row.pe);
      if (changed) {
        companyStats.peChanges += 1;
        companyStats.changedPeriods.add(row.period);
      }
    });

    balanceRows.forEach((row) => {
      const changed = setSeriesValueIfMissing(companyData.netAssets, row.period, row.equity);
      if (changed) {
        companyStats.netAssetChanges += 1;
        companyStats.changedPeriods.add(row.period);
      }
    });

    historicalNetAssetRows.forEach((row) => {
      if (!periodSet.has(row.period)) return;
      const changed = setSeriesValueIfMissing(companyData.netAssets, row.period, row.equity);
      if (changed) {
        companyStats.netAssetChanges += 1;
        companyStats.changedPeriods.add(row.period);
      }
      if (!companyData.periodEndDates[row.period] && setPeriodEndDate(companyData, row.period, row.dateKey)) {
        companyStats.periodEndDateChanges += 1;
        companyStats.changedPeriods.add(row.period);
      }
    });

    const publishedCompany = ["asml", "palantir"].includes(companySource.id)
      ? await loadPublishedCompanyQuarters(companyData, companySource.id) : null;
    officialValidationRows.set(companySource.id, secHistoryRows);
    const localCurated = curatedQuarterlyDataset.get(normalizeTickerForSec(companySource.ticker));
    const curatedCompany = publishedCompany?.quarters.length ? publishedCompany : localCurated;
    if (curatedCompany) {
      const curatedResult = applyCuratedQuarterlyOverrides(companyData, curatedCompany);

      curatedResult.changedPeriods.forEach((period) => {
        periodSet.add(period);
        companyStats.changedPeriods.add(period);
      });

      curatedResult.revenuePeriods.forEach((period) => revenueActual.add(period));
      curatedResult.netIncomePeriods.forEach((period) => netIncomeActual.add(period));
      curatedResult.grossMarginPeriods.forEach((period) => grossMarginActual.add(period));

      companyStats.qualityFixChanges += curatedResult.changedPoints;

      if (curatedResult.changedPoints > 0) {
        console.log(
          `  已应用本地季度校验数据：${curatedResult.changedPoints} 个修正点，涉及 ${curatedResult.changedPeriods.size} 个季度`,
        );
      }
    }

    // A static override is not evidence of a successful live check. Still
    // accept complete SEC or published quarters when the HTML provider fails.
    if (!rows.length && !secHistoryRows.length && !curatedCompany?.quarters?.some(period =>
      releaseScale(curatedCompany.financials?.[period]) &&
      Number.isFinite(curatedCompany.financials[period].revenueBn) &&
      Number.isFinite(curatedCompany.financials[period].netIncomeBn))) {
      reject(companySource.id, "No quarterly financial source available");
      continue;
    }

    const officialHistoricalResult = applyOfficialHistoricalBackfillOverrides(
      companySource.id,
      companyData,
      historicalBackfillRows,
    );
    officialHistoricalResult.changedPeriods.forEach((period) => {
      periodSet.add(period);
      companyStats.changedPeriods.add(period);
    });
    officialHistoricalResult.revenuePeriods.forEach((period) => revenueActual.add(period));
    officialHistoricalResult.netIncomePeriods.forEach((period) => netIncomeActual.add(period));
    officialHistoricalResult.grossMarginPeriods.forEach((period) => grossMarginActual.add(period));
    companyStats.qualityFixChanges += officialHistoricalResult.changedPoints;

    if (officialHistoricalResult.changedPoints > 0) {
      console.log(
        `  已应用官方历史季度修正：${officialHistoricalResult.changedPoints} 个修正点，涉及 ${officialHistoricalResult.changedPeriods.size} 个季度`,
      );
    }

    clearCompanyDataThroughPeriod(companyData, companySource.replaceThroughPeriod);

    const officialOverrideResult = applyOfficialQuarterlyOverrides(companySource.id, companyData);
    officialOverrideResult.changedPeriods.forEach((period) => {
      periodSet.add(period);
      companyStats.changedPeriods.add(period);
    });
    officialOverrideResult.revenuePeriods.forEach((period) => revenueActual.add(period));
    officialOverrideResult.netIncomePeriods.forEach((period) => netIncomeActual.add(period));
    officialOverrideResult.operatingIncomePeriods.forEach((period) => operatingIncomeActual.add(period));
    officialOverrideResult.grossMarginPeriods.forEach((period) => grossMarginActual.add(period));
    companyStats.qualityFixChanges += officialOverrideResult.changedPoints;

    if (officialOverrideResult.changedPoints > 0) {
      console.log(
        `  已应用官方季度修正：${officialOverrideResult.changedPoints} 个修正点，涉及 ${officialOverrideResult.changedPeriods.size} 个季度`,
      );
    }

    const derivedPeResult = deriveMissingPeFromMarketCap(
      companyData,
      [...periodSet].sort(comparePeriods),
      marketCapRows,
    );
    derivedPeResult.changedPeriods.forEach((period) => companyStats.changedPeriods.add(period));
    companyStats.peChanges += derivedPeResult.changedPoints;

    if (derivedPeResult.changedPoints > 0) {
      console.log(`  已按历史市值 / TTM 净利润补齐 P/E：${derivedPeResult.changedPoints} 个季度`);
    }

    clearForecastFlags(companyData, "revenue", revenueActual);
    clearForecastFlags(companyData, "netIncome", netIncomeActual);
    clearForecastFlags(companyData, "operatingIncome", operatingIncomeActual);
    clearForecastFlags(companyData, "grossMargin", grossMarginActual);

    const sanitized = sanitizeSeriesQuality(companyData);
    sanitized.changedPeriods.forEach((period) => companyStats.changedPeriods.add(period));
    companyStats.qualityFixChanges += sanitized.changedPoints;

    if (sanitized.changedPoints > 0) {
      console.log(
        `  已清洗异常值：${sanitized.changedPoints} 个修正点，涉及 ${sanitized.changedPeriods.size} 个季度`,
      );
    }

    const trimmed = trimLeadingDisconnectedSeries(companyData, [...periodSet].sort(comparePeriods));
    trimmed.changedPeriods.forEach((period) => companyStats.changedPeriods.add(period));
    companyStats.qualityFixChanges += trimmed.changedPoints;

    if (trimmed.changedPoints > 0) {
      console.log(
        `  已移除前段孤立点：${trimmed.changedPoints} 个修正点，涉及 ${trimmed.changedPeriods.size} 个季度`,
      );
    }

    companyData.revenue = sortObjectByPeriodKeys(companyData.revenue, periodSet);
    companyData.earnings = sortObjectByPeriodKeys(companyData.earnings, periodSet);
    companyData.operatingIncome = sortObjectByPeriodKeys(companyData.operatingIncome, periodSet);
    companyData.pe = sortObjectByPeriodKeys(companyData.pe, periodSet);
    companyData.netAssets = sortObjectByPeriodKeys(companyData.netAssets, periodSet);
    companyData.roe = sortObjectByPeriodKeys(companyData.roe, periodSet);
    companyData.grossMargin = sortObjectByPeriodKeys(companyData.grossMargin, periodSet);
    companyData.periodEndDates = sortObjectByPeriodKeys(companyData.periodEndDates, periodSet);
    companyData.reportDates = sortObjectByPeriodKeys(companyData.reportDates, periodSet);

    const detail = summarizeCompanyStats(companyStats);
    if (detail.changedPoints > 0) {
      console.log(
        `  已更新：${detail.changedPoints} 个数据点，涉及 ${detail.changedPeriods.length} 个季度（${detail.changedPeriods.at(0)} -> ${detail.changedPeriods.at(-1)}）`,
      );
    } else {
      console.log("  无变更");
    }

    if (index < selectedCompanies.length - 1) {
      await sleep(500);
    }
  }

  const sortedPeriods = [...periodSet].sort(comparePeriods);
  data.periods = sortedPeriods;

  selectedCompanies.forEach((companySource) => {
    if (!companySource.minPeriod) return;
    const companyData = data.companies[companySource.id];
    if (!companyData) return;
    ensureCompanyShape(companyData);
    pruneCompanyDataBeforePeriod(companyData, companySource.minPeriod);
  });

  for (const { id } of selectedCompanies) {
    if (issues.some(issue => issue.companyId === id)) continue;
    const company = data.companies[id];
    const before = original.companies[id] ?? {};
    if (options.latestOnly) preserveHistoricalPeriods(company, before);
    applyHistoricalCorrections(data, [id]);
    recomputeDerivedMetrics(company);
    company.revenueGrowth = sortObjectByPeriodKeys(company.revenueGrowth);
    company.roe = sortObjectByPeriodKeys(company.roe);
    for (const message of validateCompanyUpdates(company, before, officialValidationRows.get(id))) reject(id, message);
  }
  const rejected = new Set(issues.map(issue => issue.companyId));
  for (const id of rejected) data.companies[id] = original.companies[id];
  await writeRefreshReport("financials", issues, { checkedCompanies: selectedCompanies.map(c => c.id) });
  if (rejected.size) process.exitCode = 1;
  data.periods = data.periods.filter(period => original.periods.includes(period)
    || selectedCompanies.some(({ id }) => !rejected.has(id) && Number.isFinite(data.companies[id]?.revenue?.[period])));
  // Count retained changes, excluding rejected issuers and intermediate values
  // overwritten later by a preferred source.
  const summary = { updatedCompanyIds: [], changedPoints: 0 };
  const changedPeriods = new Set();
  for (const { id } of selectedCompanies) {
    if (rejected.has(id)) continue;
    const before = original.companies[id] ?? {};
    const company = data.companies[id];
    const initialCount = summary.changedPoints;
    for (const metric of Object.keys(company)) {
      if (metric === "forecastFlags" || !company[metric] || typeof company[metric] !== "object") continue;
      for (const period of new Set([...Object.keys(company[metric]), ...Object.keys(before[metric] ?? {})])) {
        if (!isPeriodLabel(period) || (company[metric][period] ?? null) === (before[metric]?.[period] ?? null)) continue;
        summary.changedPoints++;
        changedPeriods.add(period);
      }
    }
    if (initialCount !== summary.changedPoints || JSON.stringify(company.forecastFlags) !== JSON.stringify(before.forecastFlags)) {
      summary.updatedCompanyIds.push(id);
    }
  }
  summary.changedPeriods = [...changedPeriods].sort(comparePeriods);
  const nextDataContent = formatDataJs(data);
  const hasDataChanges = nextDataContent !== rawData;

  if (options.dryRun) {
    console.log("\nDry run 模式：未写入 data.js");
    console.log(
      `汇总：更新公司 ${summary.updatedCompanyIds.length} 家，变更点 ${summary.changedPoints} 个，季度 ${summary.changedPeriods.length} 个`,
    );
    return;
  }

  if (!hasDataChanges) {
    console.log("\n未检测到可写入的数据变化，已跳过写入。");
    return;
  }

  const refreshedAtIso = new Date().toISOString();
  updateMeta(data, summary, refreshedAtIso, options);
  await writeFile(DATA_JS_PATH, formatDataJs(data), "utf8");
  console.log(
    `\n完成写入 data.js：更新公司 ${summary.updatedCompanyIds.length} 家，变更点 ${summary.changedPoints} 个，季度 ${summary.changedPeriods.length} 个`,
  );
}

export { COMPANY_OFFICIAL_QUARTERLY_OVERRIDES, parseDataJs, formatDataJs, fetchSecQuarterlyHistory, convertSecHistoryRowsToUsd,
  extractFinancialCurrency, parseStringArray, parseNumberArray, extractArrayRaw, toQuarterLabel,
  buildSecFieldQuarterSeries, loadPublishedCompanyQuarters, loadCuratedQuarterlyDataset, fetchJsonWithCurl };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) run().catch((error) => {
  console.error(`自动更新失败：${error.message}`);
  process.exit(1);
});
