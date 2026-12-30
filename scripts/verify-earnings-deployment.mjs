import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

async function fetchPublic(url, fetcher) {
  const response = await fetcher(url, { signal: AbortSignal.timeout(20_000), cache: "no-store" });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response;
}

async function verifyAsset(base, html, file, expected, fetcher) {
  const version = createHash("sha256").update(expected).digest("hex").slice(0, 16);
  const escaped = file.replace(".", "\\.");
  const asset = html.match(new RegExp(`<script\\b[^>]*\\s(?:data-)?src="(${escaped}\\?v=[^"]+)"`))?.[1];
  if (asset !== `${file}?v=${version}`) {
    throw new Error(`Public HTML references the wrong ${file} version: ${asset ?? "missing"}`);
  }
  const actual = await fetchPublic(new URL(asset, base), fetcher);
  if (!Buffer.from(await actual.arrayBuffer()).equals(expected)) {
    throw new Error(`Public ${file} does not match the deployed dataset`);
  }
}

async function verifyPublicAssets(base, assets, fetcher) {
  const html = await (await fetchPublic(new URL(`?verify=${Date.now()}`, base), fetcher)).text();
  await Promise.all(Object.entries(assets).map(([file, expected]) => verifyAsset(base, html, file, expected, fetcher)));
  return html;
}

export async function verifyPriceShards(base, html, prices, startup, fetcher = fetch) {
  if (!/<script[^>]+data-src="price-data\.js[^"]+"[^>]* data-split\b/.test(html)) throw Error("Public split prices disabled");
  const decode = file => JSON.parse(file.toString().replace(/^window\.STOCK_PRICE_SOURCE_DATA\s*=\s*/, "").replace(/;\s*$/, ""));
  const { companies } = decode(prices);
  const initial = decode(startup);
  const version = createHash("sha256").update(prices).digest("hex").slice(0, 16);
  const queue = Object.keys(companies).filter(id => !initial.companies[id]);
  const total = queue.length;
  async function worker() {
    while (queue.length) {
      const id = queue.shift();
      const url = new URL(`prices/${id}.json?v=${version}`, base);
      const response = await fetchPublic(url, fetcher);
      if (await response.text() !== JSON.stringify(companies[id])) throw Error("Invalid public shard " + id);
    }
  }
  await Promise.all(Array.from({length: 5}, worker));
  return total;
}

export function verifyPublicPriceAsset(base, expected, fetcher = fetch) {
  return verifyPublicAssets(base, { "price-data.js": expected }, fetcher);
}

export function verifyPublicEarningsAsset(base, expected, fetcher = fetch) {
  return verifyPublicAssets(base, { "data.js": expected }, fetcher);
}

async function main(url) {
  const base = `${url.replace(/\/$/, "")}/`;
  const [earnings, prices, startup] = await Promise.all([readFile("data.js"), readFile("price-data.js"), readFile("price-start.js")]);
  for (let attempt = 1; attempt <= 6; attempt++) {
    try {
      const html = await verifyPublicAssets(base, { "data.js": earnings, "price-data.js": prices, "price-start.js": startup }, fetch);
      const count = await verifyPriceShards(base, html, prices, startup);
      console.log("Verified all public data assets and " + count + " price shards");
      return;
    } catch (error) {
      if (attempt === 6) throw error;
      await new Promise(resolve => setTimeout(resolve, 10_000));
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv[2]);
}
