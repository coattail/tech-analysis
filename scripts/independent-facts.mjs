// Standalone XBRL reconciliation for a newly filed quarter. The dashboard
// updater's concept selection, overrides and stored amounts are not inputs.
import { validDate } from "./refresh-validation.mjs";

const DAY = 86_400_000;
const length = row => (Date.parse(row.end) - Date.parse(row.start)) / DAY + 1;
const quarterly = row => length(row) >= 70 && length(row) <= 110;
const annual = row => length(row) >= 350 && length(row) <= 380;
const accession = value => /^\d{10}-\d{2}-\d{6}$/.test(value);

function standalone(rows, end, filing, today) {
  const valid = rows.filter(r => validDate(r.start) && validDate(r.end) &&
    validDate(r.filed) && r.filed >= r.end && r.filed <= today &&
    Number.isSafeInteger(r.val) && accession(r.accn) && /^(?:10-Q|10-K|6-K|20-F)(?:\/A)?$/.test(r.form))
    .sort((a, b) => b.filed.localeCompare(a.filed));
  const current = valid.filter(r => r.end === end && (!filing || r.accn === filing.accession));
  const direct = current.find(quarterly);
  if (direct) return { ...direct, method: "quarter" };
  // Use a cumulative nine-month fact only with the same concept, currency,
  // fiscal start and an appropriate interval to the end of the annual fact.
  for (const year of current.filter(annual)) {
    const ytd = valid.find(r => r.start === year.start && r.filed <= year.filed &&
      length(r) >= 250 && length(r) <= 290 && length(year) - length(r) >= 70 && length(year) - length(r) <= 110);
    if (ytd) return {
      ...year, val: year.val - ytd.val, method: "annual-minus-nine-months", ytdAccession: ytd.accn,
      start: new Date(Date.parse(ytd.end) + DAY).toISOString().slice(0, 10),
    };
  }
  return null;
}

export function secAmounts(payload, { id, cik, periodEnd, filing, now, currency }) {
  if (Number(payload?.cik) !== cik || !validDate(periodEnd)) return null;
  const today = now.toISOString().slice(0, 10);
  const concepts = {
    revenue: ["jpmorgan", "bankofamerica"].includes(id) ? ["RevenuesNetOfInterestExpense"] :
      // Customer contracts omit Walmart memberships and some of Berkshire's
      // insurance revenue. Their consolidated total is tagged Revenues.
      ["chevron", "walmart", "berkshire"].includes(id) ? ["Revenues"] :
        ["RevenueFromContractWithCustomerExcludingAssessedTax", "Revenues", "Revenue", "SalesRevenueNet"],
    earnings: id === "skhynix" ? ["ProfitLoss"] : ["NetIncomeLoss", "ProfitLossAttributableToOwnersOfParent", "ProfitLoss"],
  };
  for (const namespace of ["us-gaap", "ifrs-full"]) {
    const group = payload.facts?.[namespace];
    if (!group) continue;
    const found = {};
    for (const [metric, names] of Object.entries(concepts)) {
      for (const name of names) {
        const facts = group[name]?.units?.[currency];
        if (!Array.isArray(facts)) continue;
        const amount = standalone(facts, periodEnd, filing, today);
        if (!amount) continue;
        found[metric] = { ...amount, concept: namespace + ":" + name };
        break;
      }
    }
    const { revenue, earnings } = found;
    if (!revenue || !earnings || revenue.val <= 0 || revenue.accn !== earnings.accn || revenue.start !== earnings.start) continue;
    const source = "https://www.sec.gov/Archives/edgar/data/" + cik + "/" +
      revenue.accn.replaceAll("-", "") + "/" + revenue.accn + "-index.htm";
    return {
      currency, periodEnd, revenue: revenue.val, earnings: earnings.val,
      filed: revenue.filed, source, facts: found,
    };
  }
  return null;
}

export function quarterRate(csv, currency, quarter) {
  const match = /^(\d{4})Q([1-4])$/.exec(quarter);
  if (!match || !["EUR", "KRW"].includes(currency)) return null;
  const start = Date.UTC(+match[1], (+match[2] - 1) * 3, 1);
  const end = Date.UTC(+match[1], +match[2] * 3, 0);
  const rows = csv.trim().split(/\r?\n/);
  if (rows.shift()?.split(",")[1] !== (currency === "EUR" ? "DEXUSEU" : "DEXKOUS")) return null;
  const rates = new Map();
  for (const line of rows) {
    const [date, value] = line.split(",");
    if (!validDate(date)) continue;
    const day = Date.parse(date);
    if (day >= start && day <= end && Number.isFinite(+value) && +value > 0) rates.set(day, +value);
  }
  const dates = [...rates.keys()];
  if (rates.size < 50 || Math.min(...dates) - start > 7 * DAY || end - Math.max(...dates) > 7 * DAY) return null;
  return { observations: rates.size, rate: [...rates.values()].reduce((a, b) => a + b, 0) / rates.size,
    basis: currency === "EUR" ? "USD per EUR" : "KRW per USD" };
}
