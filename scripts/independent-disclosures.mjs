// Collect and audit reporting periods independently of the dashboard snapshot.
// This module never reads data.js, local overrides, or a prior dashboard date.
import { readFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import registry from "../company-registry.js";
import { secAmounts, quarterRate } from "./independent-facts.mjs";
import { validDate } from "./refresh-validation.mjs";

const { COMPANY_SOURCES, tickerKey, toQuarterLabel } = registry;
const pinned = new URL("../data/independent-disclosures.json", import.meta.url);
const DAY = 86_400_000;
const curl = promisify(execFile);
const finite = Number.isFinite;
const dateOf = now => now.toISOString().slice(0, 10);
const old = (date, now, days) => now.getTime() - Date.parse(date) > days * DAY;
const secUrl = cik => "https://data.sec.gov/submissions/CIK" + String(cik).padStart(10, "0") + ".json";
const statementUrl = company => "https://stockanalysis.com/stocks/" + company.slug + "/financials/income-statement/?p=quarterly";
const fields = ["revenue", "earnings"];

export const readIndependent = async (path = pinned) => JSON.parse(await readFile(path, "utf8"));

function publicUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password &&
      ![...url.searchParams.keys()].some(key => /token|secret|password|auth|api[_-]?key/i.test(key));
  } catch { return false; }
}

export function latestFiling(payload, cik, now) {
  if (Number(payload?.cik) !== cik) return null;
  const recent = payload?.filings?.recent;
  if (!Array.isArray(recent?.form)) return null;
  const rows = [];
  for (const [index, form] of recent.form.entries()) {
    // An announcement date on a 6-K/8-K is not the end of a fiscal period.
    if (!/^10-[KQ](?:\/A)?$/.test(form)) continue;
    const periodEnd = recent.reportDate?.[index], filed = recent.filingDate?.[index];
    const accession = recent.accessionNumber?.[index];
    if (!validDate(periodEnd) || !validDate(filed) || filed < periodEnd ||
        filed > dateOf(now) || !/^\d{10}-\d{2}-\d{6}$/.test(accession)) continue;
    const source = "https://www.sec.gov/Archives/edgar/data/" + cik + "/" +
      accession.replaceAll("-", "") + "/" + accession + "-index.htm";
    rows.push({ source, accession, periodEnd, filed, quarter: toQuarterLabel(periodEnd) });
  }
  return rows.sort((a, b) => b.periodEnd.localeCompare(a.periodEnd) || b.filed.localeCompare(a.filed))[0] ?? null;
}

function publisherRow(company, issuer, now) {
  for (const quarter of [...(issuer?.quarters ?? [])].sort().reverse()) {
    const r = issuer.financials?.[quarter];
    if (!r || r.forecast || r.isForecast || r.isEstimate || r.statementSpanQuarters > 1 ||
        r.statementValueMode === "cumulative" || !publicUrl(r.statementSourceUrl) ||
        !validDate(r.periodEnd) || toQuarterLabel(r.periodEnd) !== quarter ||
        !validDate(r.statementFilingDate) || r.statementFilingDate < r.periodEnd || r.statementFilingDate > dateOf(now)) continue;
    return { ticker: company.ticker, quarter, periodEnd: r.periodEnd, filed: r.statementFilingDate,
      source: r.statementSourceUrl, currency: r.statementCurrency,
      displayRate: r.displayCurrency === "USD" ? r.displayScaleFactor : null,
      revenue: finite(r.revenueBn) ? Math.round(r.revenueBn * 1e9) : null,
      earnings: finite(r.netIncomeBn) ? Math.round(r.netIncomeBn * 1e9) : null };
  }
  return null;
}

export function statementRow(html, company, cik, now) {
  const ticker = html.match(/\bticker:"([^"]+)"/)?.[1];
  const issuer = html.match(/\bcik:"(\d+)"/)?.[1];
  if (tickerKey(ticker) !== tickerKey(company.ticker) || (issuer && Number(issuer) !== cik)) return null;
  // Read only the newest standalone statement column. Do not reuse the
  // dashboard's parser or substitute the prior quarter for a partial release.
  const block = html.match(/financialData:\{([^}]*)\},map:\[/)?.[1];
  if (!block) return null;
  const values = field => block.match(new RegExp("\\b" + field + ":\\[([^\\]]*)\\]"))?.[1].split(",");
  const [dates, fiscal, revenues, incomes] = ["datekey", "fiscalQuarter", "revenue", "netinc"].map(values);
  if (!dates?.length || fiscal?.length !== dates.length) return null;
  const periodEnd = dates[0].replaceAll('"', "");
  if (!validDate(periodEnd) || !/^"Q[1-4]"$/.test(fiscal[0]) ||
      dates.slice(1).some(d => d.replaceAll('"', "") >= periodEnd)) return null;
  const amount = series => series?.length === dates.length && series[0].trim() &&
    Number.isSafeInteger(Number(series[0])) ? Number(series[0]) : null;
  const revenue = amount(revenues), earnings = amount(incomes);
  const currency = html.match(/curr:\{[^}]*financial:"([A-Z]{3})"/)?.[1];
  const observed = html.match(/\blastUpdated:"([\d-]+)"/)?.[1];
  if (!currency || !validDate(observed) || observed < periodEnd || observed > dateOf(now)) return null;
  return { ticker: company.ticker, quarter: toQuarterLabel(periodEnd), periodEnd,
    filed: observed, source: statementUrl(company), currency, revenue, earnings };
}

async function getText(url) {
  const ua = (new URL(url).hostname === "data.sec.gov" && process.env.SEC_USER_AGENT?.trim())
    || "Tech-Analysis/1.0 (+https://github.com/coattail/tech-analysis)";
  const { stdout } = await curl("curl", ["--proto", "=https", "--location", "--fail", "--silent", "--show-error", "--compressed",
    "--max-time", "14", "--connect-timeout", "5", "--user-agent", ua, url], { maxBuffer: 12 * 1024 * 1024 });
  return stdout;
}

// The two feeds have separate rate limits. Sequential requests within each
// feed avoid bursts. A denial or rate limit stops further calls to that feed.
async function observe(companies, url, parse, request, sleep) {
  const rows = new Map();
  let unavailable = 0;
  for (const company of companies) {
    try {
      const row = parse(await request(url(company)), company);
      unavailable = 0;
      if (row) rows.set(company.id, row);
    } catch (error) {
      if (/\b(403|429)\b/.test(error.stderr ?? "") || ++unavailable >= 3) {
        rows.unavailable = error.stderr?.match(/\b(403|429)\b/)?.[1] || "request failures";
        break;
      }
    }
    await sleep(650);
  }
  return rows;
}

// A shared publication is usable for a new quarter only if its primary
// document identifies this issuer. The provider alone cannot confirm a release.
function issuerDocument(row, prior) {
  if (!row || !publicUrl(row.source) || !publicUrl(prior.source)) return false;
  const url = new URL(row.source);
  if (url.hostname === "www.sec.gov" || url.hostname === "sec.gov") {
    return Number(/^\/Archives\/edgar\/data\/(\d+)\//i.exec(url.pathname)?.[1]) === prior.cik;
  }
  return !["files.quartr.com", "www.prnewswire.com", "stockanalysis.com", "data.sec.gov"].includes(url.hostname) &&
    url.hostname === new URL(prior.source).hostname;
}

function corroborated(id, official, provider) {
  if (!official || !provider || provider.currency !== official.currency) return null;
  if (!fields.every(key => finite(official[key]) && finite(provider[key]))) return null;
  const margin = id === "asml" ? 500000 : id === "skhynix" ? 50000000 : 0;
  if (Math.abs(official.revenue - provider.revenue) > margin) return null;
  if (id === "skhynix") {
    // The issuer publishes consolidated profit. The vendor uses parent income.
    return { ...official, revenue: provider.revenue, earningsPrecision: 1e8 };
  }
  // A consolidated TSMC profit including minority interests cannot verify
  // the vendor's parent-only profit. Require agreement or use SEC evidence.
  if (Math.abs(official.earnings - provider.earnings) > margin) return null;
  return { ...official, revenue: provider.revenue, earnings: provider.earnings };
}

async function convertEvidence(row, id, official, request) {
  if (row.currency === "USD") return true;
  if (id === "tsmc" && row.currency === "TWD" && finite(official?.displayRate) && official.displayRate > 0) {
    row.fx = { source: official.source, rate: official.displayRate, precisionUSD: 1e6, basis: "USD per TWD" };
    return true;
  }
  if (!["EUR", "KRW"].includes(row.currency)) return false;
  const source = "https://fred.stlouisfed.org/graph/fredgraph.csv?id=" + (row.currency === "EUR" ? "DEXUSEU" : "DEXKOUS");
  try {
    const rate = quarterRate(await request(source), row.currency, row.quarter);
    if (!rate) return false;
    row.fx = { ...rate, source };
    return true;
  } catch { return false; }
}

export async function refreshIndependent(shared, {
  now = new Date(), baseline, request = getText, sleep = delay, companies = COMPANY_SOURCES,
} = {}) {
  const base = baseline ?? await readIndependent();
  const result = { checkedAt: now.toISOString(), companies: {}, warnings: [], issues: [] };
  const eligible = companies.filter(c => Number.isSafeInteger(base.companies?.[c.id]?.cik));
  const cik = c => base.companies[c.id].cik;
  const [filings, statements] = await Promise.all([
    observe(eligible, c => secUrl(cik(c)), (text, c) => latestFiling(JSON.parse(text), cik(c), now), request, sleep),
    observe(eligible, statementUrl, (text, c) => statementRow(text, c, cik(c), now), request, sleep),
  ]);
  const published = new Map((shared?.companies ?? []).map(c => [tickerKey(c.ticker), c]));
  result.unavailable = { sec: filings.unavailable ?? null, statements: statements.unavailable ?? null };
  let blocked = filings.unavailable;
  for (const company of companies) {
    const { id, ticker } = company;
    const warn = message => result.warnings.push({ companyId: id, message: ticker + " " + message });
    const fail = message => result.issues.push({ companyId: id, message: ticker + " " + message });
    const prior = base.companies?.[id];
    if (!Number.isSafeInteger(prior?.cik) || prior.ticker !== ticker) { fail("missing issuer identity"); continue; }
    const filing = filings.get(id), statement = statements.get(id);
    const issuer = publisherRow(company, published.get(tickerKey(ticker)), now);
    const observations = [filing, issuer, statement].filter(Boolean);
    const quarter = [prior.quarter, ...observations.map(row => row.quarter)].sort().at(-1);
    const current = observations.filter(row => row.quarter === quarter);
    const end = current[0]?.periodEnd ?? prior.periodEnd;
    if (!current.length) {
      warn("no live confirmation, using dated disclosure " + prior.quarter);
      if (!Number.isFinite(Date.parse(base.checkedAt)) || old(base.checkedAt, now, 7)) fail("last independent check expired");
    } else if (!current.includes(filing) && !current.includes(issuer)) {
      warn("using the quarterly statement and archived issuer evidence without a current SEC filing");
    }
    if (current.some(row => row.periodEnd !== end) || (prior.quarter === quarter && prior.periodEnd !== end)) {
      fail("conflicting independently reported period ends for " + quarter);
    }
    const official = issuer?.quarter === quarter ? issuer : null;
    const provider = statement?.quarter === quarter ? statement : null;
    const sec = filing?.quarter === quarter ? filing : null;
    // Keep the verified accounting basis while live observations confirm
    // this period. Never let a static record validate a subsequent quarter.
    let row = prior.quarter === quarter ? { ...prior } : null;
    if (!row) {
      const verified = issuerDocument(official, prior) ? official : null;
      const matched = corroborated(id, verified, provider);
      let facts;
      if (!blocked && (!matched || sec)) {
        await sleep(650);
        try {
          const url = "https://data.sec.gov/api/xbrl/companyfacts/CIK" + String(prior.cik).padStart(10, "0") + ".json";
          facts = secAmounts(JSON.parse(await request(url)), {
            id, cik: prior.cik, periodEnd: end, filing: sec, now, currency: prior.currency,
          });
        } catch (error) { blocked = /\b(403|429)\b/.test(error.stderr ?? ""); }
      }
      if (!facts && !matched) fail("new release requires independently verified amounts for " + quarter);
      row = { ...(facts ?? matched ?? sec), quarter, periodEnd: end, ticker, cik: prior.cik };
      if (provider) row.statement = provider.source;
      if ((facts || matched) && !await convertEvidence(row, id, verified, request)) {
        fail("missing independent FX evidence for " + quarter);
      }
    }
    if (official && official.currency === "USD" && row.currency === "USD" &&
        fields.some(key => finite(official[key]) && row[key] !== official[key])) fail("issuer amounts changed for " + quarter);
    // Do not let a provider overwrite a reviewed amount on its own. Known
    // differences in revenue definitions were checked against issuer PDFs.
    if (provider && row.currency === "USD" && provider.currency === "USD" && !row.facts &&
        fields.some(key => {
          if (key === "revenue" && ["bankofamerica", "jpmorgan", "chevron"].includes(id)) return false;
          if (key === "earnings" && id === "caterpillar") return false;
          return finite(row[key]) && finite(provider[key]) && row[key] !== provider[key];
        })) fail("secondary statement differs from reviewed amounts for " + quarter);
    row.confirmations = current.map(r => r.source);
    result.companies[id] = row;
  }
  return result;
}

export function independentPeriods(snapshot) {
  return new Map(Object.entries(snapshot?.companies ?? {}).map(([id, row]) => [id, row?.quarter]));
}

export function independentIssues(data, snapshot, { now = new Date(), companies = COMPANY_SOURCES } = {}) {
  const issues = [...(snapshot?.issues ?? [])];
  const checked = Date.parse(snapshot?.checkedAt);
  for (const { id, ticker } of companies) {
    const r = snapshot?.companies?.[id];
    const flag = message => issues.push({ companyId: id, message: ticker + " " + message });
    if (!finite(checked) || checked > now.getTime() || now.getTime() - checked > DAY) {
      flag("stale verification run, collect fresh disclosure evidence");
      continue;
    }
    if (!r || r.ticker !== ticker || !Number.isSafeInteger(r.cik) || !publicUrl(r.source) ||
        !validDate(r.periodEnd) || toQuarterLabel(r.periodEnd) !== r.quarter ||
        !validDate(r.filed) || r.filed < r.periodEnd || r.filed > dateOf(now) || old(r.filed, now, 120)) {
      flag("missing, invalid or stale independent disclosure");
      continue;
    }
    const c = data.companies?.[id], q = r.quarter;
    const latest = Object.keys(c?.revenue ?? {}).filter(p => finite(c.revenue[p]) &&
      !c.forecastFlags?.revenue?.includes(p)).sort().at(-1);
    if (latest !== q || c?.periodEndDates?.[q] !== r.periodEnd) flag(q + " does not match the latest disclosed period");
    let scale = 1;
    if (r.currency !== "USD") {
      if (!publicUrl(r.fx?.source) || !finite(r.fx?.rate) || r.fx.rate <= 0 || !["TWD", "KRW", "EUR"].includes(r.currency)) {
        flag(q + " missing independent FX evidence");
        continue;
      }
      scale = r.currency === "KRW" ? 1 / r.fx.rate : r.fx.rate;
    }
    for (const key of fields) {
      const amount = c?.[key]?.[q], native = r[key];
      const expected = Math.round(native * scale);
      // TSMC publishes USD millions. SK hynix reports consolidated quarterly
      // profit to 0.1 billion KRW. Do not apply a generic percentage tolerance.
      const tolerance = id === "tsmc" && r.fx?.precisionUSD === 1e6 ? 500000 :
        id === "skhynix" && key === "earnings" && r.earningsPrecision === 1e8 ? Math.ceil(5e7 * scale) : 0;
      if (!finite(native) || !finite(amount) || (key === "revenue" && native <= 0) ||
          c?.forecastFlags?.[key === "earnings" ? "netIncome" : key]?.includes(q) ||
          Math.abs(amount - expected) > tolerance) flag(q + " " + key + " differs from independent disclosure");
    }
  }
  return issues;
}
