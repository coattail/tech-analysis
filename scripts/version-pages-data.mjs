import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import selection from "../company-selection.js";

const directory = process.argv[2] ?? "_site";
const hash = content => createHash("sha256").update(content).digest("hex").slice(0, 16);
const [html, financials, prices] = await Promise.all(
  ["index.html", "data.js", "price-data.js"].map(file => readFile(`${directory}/${file}`, "utf8")),
);
const { companies, meta } = JSON.parse(prices.replace(/^window\.STOCK_PRICE_SOURCE_DATA\s*=\s*/, "").replace(/;\s*$/, ""));
const initial = {
  companies: {}, quarterEnds: {}, manifest: {},
  meta,
};
const split = process.argv.includes("--split-prices");
if (split) await mkdir(`${directory}/prices`, { recursive: true });

for (const [id, company] of Object.entries(companies)) {
  const days = Object.keys(company.daily ?? {}).sort();
  if (!days.length || days.at(-1) !== company.verifiedCloseDate ||
    days.some(day => !Number.isFinite(company.daily[day]) || company.daily[day] <= 0)) {
    throw Error("Missing or invalid history for " + id);
  }
  initial.manifest[id] = {
    count: days.length, first: days[0], last: days.at(-1), verifiedCloseDate: company.verifiedCloseDate,
    sha256: createHash("sha256").update(JSON.stringify(company)).digest("hex"),
  };
  // Keep the last trading date of each available quarter for range/axis calculations.
  const dates = new Map();
  for (const date of days) {
    const quarter = Math.ceil(Number(date.slice(5, 7)) / 3);
    dates.set(`${date.slice(0, 4)}Q${quarter}`, date);
  }
  initial.quarterEnds[id] = [...dates.values()];
  if (selection.DEFAULT_INITIAL_COMPANIES.includes(id)) {
    initial.companies[id] = company;
  } else if (split) {
    if (!/^[a-z0-9_-]+$/i.test(id)) throw new Error(`Invalid company ID: ${id}`);
    await writeFile(`${directory}/prices/${id}.json`, JSON.stringify(company));
  }
}

const startup = `window.STOCK_PRICE_SOURCE_DATA = ${JSON.stringify(initial, null, 2)};\n`;
await writeFile(`${directory}/price-start.js`, startup);
let versioned = html
  .replace(/src="data\.js\?v=[^"]+"/, `src="data.js?v=${hash(financials)}"`)
  .replace(/src="price-start\.js\?v=[^"]+"/, `src="price-start.js?v=${hash(startup)}"`)
  .replace(/data-src="price-data\.js\?v=[^"]+"( data-split)?/,
    `data-src="price-data.js?v=${hash(prices)}"${split ? " data-split" : ""}`);
// Derive the local source asset keys in both development and Pages builds.
for (const [, file] of html.matchAll(/(?:href|src)="(?:\.\/)?([a-z-]+\.(?:css|js))\?v=/g)) {
  if (["data.js", "price-start.js", "price-data.js"].includes(file)) continue;
  const key = hash(await readFile(new URL("../" + file, import.meta.url)));
  versioned = versioned.replace(new RegExp(file.replace(".", "\\.") + "\\?v=[^\"]+"), file + "?v=" + key);
}
await writeFile(`${directory}/index.html`, versioned);
