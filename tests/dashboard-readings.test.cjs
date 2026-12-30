const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const crypto = require("node:crypto");
const zlib = require("node:zlib");
const readings = require("../dashboard-readings.js");
const { verifyPrice } = require("../price-integrity.js");

test("excluded growth values remain distinguishable and include the comparison amounts", () => {
  for (const [a,b,reason] of [[-1,2,"扭亏"],[2,-1,"转亏"],[0,1,"为零"],[2,25,"1,150%"],[-2,0,"平衡"]]) {
    const item = readings.growthReading(a,b,false);
    assert.equal(item.omitted, true);
    assert.ok(item.note.includes(reason));
    assert.ok(item.note.includes("→"));
  }
  assert.equal(readings.growthReading(1,11,false).omitted, false);
  assert.match(readings.growthReading(null,2,false).note, /缺失/);
  assert.match(readings.growthReading(1,null,true).note, /unavailable/);
});

test("Q4 ratios and rolling averages explain negative equity and reconstructed periods", () => {
  const quarters = ["2025Q1","2025Q2","2025Q3","2025Q4"];
  const raw = { earnings: { "2025Q1": -1000, "2025Q4": 10 },
    netAssets: { "2025Q1": -50, "2025Q4": 100 }, operatingIncomeReconstructed: ["2025Q2"] };
  const args = { raw, quarters, label:"2025", frequency:"annual", metric:"roe" };
  assert.equal(readings.reading(args).caution, false);
  assert.match(readings.reading(args).note, /2025Q4/);
  assert.equal(readings.reading({...args,frequency:"rollingAnnual",label:"2025Q4"}).caution, true);
  assert.match(readings.reading({...args,metric:"operatingIncome"}).note, /反推/);
});

test("shards must match the expected company, dates, values, count and version", async () => {
  const company = { daily: {"2026-01-02": 3, "2026-01-05": 4}, verifiedCloseDate:"2026-01-05" };
  const manifest = { count:2, first:"2026-01-02", last:"2026-01-05", verifiedCloseDate:"2026-01-05",
    sha256: crypto.createHash("sha256").update(JSON.stringify(company)).digest("hex") };
  await verifyPrice(company, manifest);
  for (const other of [null, {daily:{}}, {...company, verifiedCloseDate:"2026-01-02"},
    {...company, daily: {"2026-01-05":4}}, {...company, daily:{...company.daily, "2026-01-02":0}},
    {...company, daily:{...company.daily, "2026-01-02":5}}]) {
    await assert.rejects(verifyPrice(other, manifest));
  }
});

test("deployment checks the production URL of every non-default shard and rejects an empty 200", async () => {
  const { verifyPriceShards } = await import("../scripts/verify-earnings-deployment.mjs");
  const full = fs.readFileSync("price-data.js");
  const initial = fs.readFileSync("price-start.js");
  const companies = JSON.parse(full.toString().slice(full.indexOf("=") + 1).trim().slice(0,-1)).companies;
  const key = crypto.createHash("sha256").update(full).digest("hex").slice(0,16);
  const html = '<script data-src="price-data.js?v=' + key + '" data-split></script>';
  const base = "https://example.org/dashboard/";
  const load = async url => {
    const id = url.pathname.split("/").at(-1).split(".")[0];
    assert.equal(url.href, base + "prices/" + id + ".json?v=" + key);
    return Response.json(companies[id]);
  };
  assert.equal(await verifyPriceShards(base,html,full,initial,load),Object.keys(companies).length - 1);
  await assert.rejects(verifyPriceShards(base,html,full,initial,async () => Response.json({daily:{}})), /Invalid public shard/);
  await assert.rejects(verifyPriceShards(base,html.replace(" data-split",""),full,initial,load), /disabled/);
});

test("startup and standard/HD exports stay within their resource budgets", t => {
  const html = fs.readFileSync("index.html","utf8");
  const scripts = [...html.matchAll(/<script\b[^>]*?\ssrc="([^"?]+).*?"/g)].map(m => m[1]);
  assert.ok(scripts.includes("data.js") && scripts.includes("price-start.js") && !scripts.includes("price-data.js"));
  const bytes = scripts.map(file => fs.readFileSync(file));
  const raw = bytes.reduce((total, buffer) => total + buffer.length, 0);
  const gzip = bytes.reduce((total, buffer) => total + zlib.gzipSync(buffer).length, 0);
  t.diagnostic(JSON.stringify({raw,gzip}));
  assert.ok(raw <= 2_600_000 && gzip <= 625_000);
  for (const mobile of [false,true]) for (const [w,h] of [[390,420],[1920,1080],[10240,8000]]) {
    const scale = readings.exportScale(w,h,true,mobile);
    assert.ok(Math.floor(w*scale) * Math.floor(h*scale) <= (mobile ? 4_000_000 : 12_000_000));
    assert.ok(Math.max(w,h)*scale <= (mobile ? 3072 : 5120));
    assert.ok(scale >= readings.exportScale(w,h,false,mobile));
  }
});

test("all published ratios, growth, forecast flags, observation dates and price shards reconcile", async () => {
  const { dataset } = await import("../scripts/prepare-publication.mjs");
  const { derivedIssues } = await import("../scripts/refresh-validation.mjs");
  const { financialPointMetadata } = require("../price-comparison.js");
  const data = dataset(fs.readFileSync("data.js","utf8"), "FINANCIAL_SOURCE_DATA");
  const full = dataset(fs.readFileSync("price-data.js","utf8"), "STOCK_PRICE_SOURCE_DATA");
  const startup = dataset(fs.readFileSync("price-start.js","utf8"), "STOCK_PRICE_SOURCE_DATA");
  assert.deepEqual(Object.keys(data.companies).sort(), Object.keys(full.companies).sort());
  for (const [id, raw] of Object.entries(data.companies)) {
    await verifyPrice(full.companies[id], startup.manifest[id]);
    for (const label of data.periods) {
      assert.deepEqual(derivedIssues(raw, label), [], id + " " + label);
      const point = financialPointMetadata({label, metric:"revenue", frequency:"quarterly",
        reportDates:raw.reportDates, periodEndDates:raw.periodEndDates, asOf:data.meta.generatedAt.slice(0,10)});
      if (!raw.reportDates?.[label]) assert.equal(point.reportDate, null, id + " " + label);
      if (point.reportDate) assert.ok(point.reportDate <= data.meta.generatedAt.slice(0,10));
    }
  }
});
