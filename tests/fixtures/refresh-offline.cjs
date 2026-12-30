// No real subprocesses or network access. Exercise the CLI's complete merge,
// conversion, serialization and per-company failure reporting with fixtures.
const cp = require("node:child_process");
const { promisify } = require("node:util");
const { syncBuiltinESMExports } = require("node:module");
const scenario = process.env.SCENARIO;
cp.execFile = () => { throw Error("Offline test"); };
cp.execFile[promisify.custom] = async (program, args) => {
  if (program !== "curl") throw Error("Unexpected subprocess");
  const url = args.at(-1);
  if (scenario === "stale" && url.includes("fred.stlouisfed.org")) {
    return { stdout: "observation_date,DEXUSEU\n2025-09-30,1.1\n2026-07-10,1.2\n" };
  }
  if (url.endsWith("company_tickers.json")) return { stdout: JSON.stringify([
    { ticker: "SAP", cik_str: 1 }, { ticker: "DDOG", cik_str: 2 }
  ]) };
  if (scenario === "mixed" && url.endsWith("/companyfacts/CIK0000000002.json")) {
    const fact = val => ({ units: { USD: [{ val, form: "10-Q", start: "2026-07-01", end: "2026-09-30",
      filed: "2026-10-26", fy: 2026, fp: "Q3", accn: "fixture" }] } });
    return { stdout: JSON.stringify({ cik: 2, facts: { "us-gaap": {
      Revenues: fact(1.5e9), NetIncomeLoss: fact(0.2e9)
    } } }) };
  }
  if (scenario === "sec" && url.includes("/companyfacts/")) {
    const fact = val => ({ units: { EUR: [{ val, form: "6-K", start: "2026-07-01", end: "2026-09-30",
      filed: "2026-10-26", fy: 2026, fp: "Q3", accn: "fixture" }] } });
    return { stdout: JSON.stringify({ cik: 1, facts: { "ifrs-full": {
      Revenue: fact(9.6e9), ProfitLoss: fact(1.71e9), StockholdersEquity: fact(45e9)
    } } }) };
  }
  if (scenario === "balance" && url.endsWith("/sap/financials/balance-sheet/?p=quarterly")) {
    return { stdout: 'curr:{financial:"EUR"},financialData:{datekey:["2026-09-30"],equity:[45000000000]},map:[' };
  }
  if (scenario !== "mixed" && url.endsWith("/sap/financials/income-statement/?p=quarterly")) {
    const currency = ["income", "stale"].includes(scenario) ? "EUR" : "USD";
    return { stdout: 'curr:{financial:"' + currency + '"},financialData:{datekey:["2025-09-30","2026-09-30"],' +
      'fiscalQuarter:["Q3","Q3"],revenue:[9000000000,12000000000],netIncome:[1200000000,1900000000]},map:[' };
  }
  throw Error("Offline fixture: " + url);
};
syncBuiltinESMExports();
global.fetch = async () => { throw Error("Offline fixture"); };
