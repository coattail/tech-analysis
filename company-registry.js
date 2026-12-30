// Issuer identity and fiscal-period keys shared by the site and all refresh jobs.
(function attachRegistry(root) {
  "use strict";
  const COMPANY_SOURCES = [
    { id: "iren", ticker: "IREN", minDate: "2021-11-17", slug: "iren", name: "IREN", cik: 1878848, minPeriod: "2021Q4", preferSecFundamentals: true },
    { id: "spacex", ticker: "SPCX", slug: "spcx", name: "SpaceX" },
    { id: "nvidia", ticker: "NVDA", slug: "nvda", name: "英伟达" },
    { id: "alphabet", ticker: "GOOGL", slug: "googl", name: "谷歌" },
    { id: "apple", ticker: "AAPL", slug: "aapl", name: "苹果" },
    { id: "microsoft", ticker: "MSFT", slug: "msft", name: "微软" },
    { id: "amazon", ticker: "AMZN", slug: "amzn", name: "亚马逊" },
    { id: "avgo", ticker: "AVGO", slug: "avgo", name: "博通" },
    { id: "meta", ticker: "META", slug: "meta", name: "Meta" },
    { id: "tsmc", ticker: "TSM", slug: "tsm", name: "台积电" },
    { id: "tsla", ticker: "TSLA", slug: "tsla", name: "特斯拉" },
    { id: "walmart", ticker: "WMT", slug: "wmt", name: "沃尔玛" },
    { id: "berkshire", ticker: "BRK.B", priceTicker: "BRK-B", nasdaqTicker: "BRK.B", slug: "brk.b", name: "伯克希尔" },
    { id: "jpmorgan", ticker: "JPM", slug: "jpm", name: "摩根大通" },
    { id: "lilly", ticker: "LLY", slug: "lly", name: "礼来" },
    { id: "exxon", ticker: "XOM", slug: "xom", name: "埃克森美孚" },
    { id: "visa", ticker: "V", slug: "v", name: "Visa" },
    { id: "asml", ticker: "ASML", slug: "asml", name: "阿斯麦" },
    { id: "skhynix", ticker: "SKHY", minDate: "2026-07-13", slug: "skhy", name: "SK海力士" },
    { id: "micron", ticker: "MU", slug: "mu", name: "美光" },
    { id: "jnj", ticker: "JNJ", slug: "jnj", name: "强生" },
    { id: "oracle", ticker: "ORCL", slug: "orcl", name: "甲骨文" },
    { id: "amd", ticker: "AMD", slug: "amd", name: "AMD" },
    { id: "mastercard", ticker: "MA", slug: "ma", name: "万事达" },
    { id: "costco", ticker: "COST", slug: "cost", name: "好市多" },
    { id: "netflix", ticker: "NFLX", slug: "nflx", name: "奈飞" },
    { id: "bankofamerica", ticker: "BAC", slug: "bac", name: "美国银行" },
    { id: "caterpillar", ticker: "CAT", slug: "cat", name: "卡特彼勒" },
    { id: "chevron", ticker: "CVX", slug: "cvx", name: "雪佛龙" },
    { id: "palantir", ticker: "PLTR", slug: "pltr", name: "Palantir" },
    { id: "cisco", ticker: "CSCO", slug: "csco", name: "思科" },
    { id: "abbvie", ticker: "ABBV", slug: "abbv", name: "艾伯维" },
    { id: "homedepot", ticker: "HD", slug: "hd", name: "家得宝" },
    { id: "ibm", ticker: "IBM", slug: "ibm", name: "IBM" },
    { id: "sap", ticker: "SAP", slug: "sap", name: "SAP", reportingCurrency: "EUR" },
    { id: "crowdstrike", ticker: "CRWD", slug: "crwd", name: "CrowdStrike" },
    { id: "salesforce", ticker: "CRM", slug: "crm", name: "Salesforce" },
    { id: "servicenow", ticker: "NOW", slug: "now", name: "ServiceNow" },
    { id: "datadog", ticker: "DDOG", slug: "ddog", name: "Datadog" },
    { id: "snowflake", ticker: "SNOW", slug: "snow", name: "Snowflake" },
    { id: "cloudflare", ticker: "NET", slug: "net", name: "Cloudflare" },
    { id: "adobe", ticker: "ADBE", slug: "adbe", name: "Adobe" },
    { id: "zoom", ticker: "ZM", slug: "zm", name: "Zoom" },
    { id: "coreweave", ticker: "CRWV", slug: "crwv", name: "CoreWeave" },
    { id: "nebius", ticker: "NBIS", minDate: "2024-04-01", slug: "nbis", name: "Nebius", minPeriod: "2024Q2" },
    {
      id: "chronoscale",
      ticker: "CHRN",
      slug: "chrn",
      name: "ChronoScale",
      minPeriod: "2024Q3",
      replaceThroughPeriod: "2026Q1",
    },
    // The first SHAZ Nasdaq session is documented in its FY2025 10-K, Item 5.
    { id: "sharonai", ticker: "SHAZ", minDate: "2026-02-18", slug: "shaz", name: "SharonAI" },
  ];

  const COMPANIES_MARKET_CAP_SLUGS = {
    iren: "iris-energy", // /iren/ is the unrelated Italian utility.
    alphabet: "alphabet-google",
    avgo: "broadcom",
    meta: "meta-platforms",
    tsla: "tesla",
    berkshire: "berkshire-hathaway",
    jpmorgan: "jp-morgan-chase",
    lilly: "eli-lilly",
    exxon: "exxon-mobil",
    micron: "micron-technology",
    skhynix: "sk-hynix",
    jnj: "johnson-and-johnson",
    bankofamerica: "bank-of-america",
    homedepot: "home-depot",
  };

  const PRICE_SOURCES = COMPANY_SOURCES.map(({ id, ticker, priceTicker, nasdaqTicker, minDate }) =>
    ({ id, ticker: priceTicker ?? ticker, nasdaqTicker, minDate }));

  function tickerKey(ticker) {
    const symbol = String(ticker ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    return ({ SKHY: "000660", TSMC: "TSM" })[symbol] ?? symbol;
  }

  // Only fiscal reporting dates use the boundary-week rule. Trading days
  // and price ranges continue to use their actual calendar dates.
  function toQuarterLabel(date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date))
      || new Date(date).toISOString().slice(0, 10) !== date) return null;
    let [year, month, day] = date.split("-").map(Number);
    if ([1, 4, 7, 10].includes(month) && day <= 7) {
      month -= 1;
      if (!month) { month = 12; year -= 1; }
    }
    return year + "Q" + Math.ceil(month / 3);
  }

  for (const rows of [COMPANY_SOURCES, PRICE_SOURCES]) {
    rows.forEach(Object.freeze);
    Object.freeze(rows);
  }
  const registry = Object.freeze({
    COMPANY_SOURCES, PRICE_SOURCES, toQuarterLabel, tickerKey,
    COMPANIES_MARKET_CAP_SLUGS: Object.freeze(COMPANIES_MARKET_CAP_SLUGS),
  });
  if (typeof module === "object" && module.exports) module.exports = registry;
  else root.CompanyRegistry = registry;
})(typeof window !== "undefined" ? window : globalThis);
