const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const vm = require("node:vm");
const { execFileSync } = require("node:child_process");
const { DEFAULT_INITIAL_COMPANIES } = require("../company-selection.js");
const { extendVisibleLabelsThroughLatestPrice } = require("../price-comparison.js");

const root = path.join(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");

function prices(file) {
  const window = {};
  vm.runInNewContext(read(file), { window });
  return JSON.parse(JSON.stringify(window.STOCK_PRICE_SOURCE_DATA));
}

test("cold start uses local fonts and only the default company's daily history", () => {
  const html = read("index.html");
  assert.doesNotMatch(html, /fonts\.googleapis|fonts\.gstatic|\ssrc="price-data\.js/);
  assert.match(html, /\ssrc="price-start\.js\?v=/);
  assert.match(html, /data-src="price-data\.js\?v=/);
  const startup = prices("price-start.js");
  assert.deepEqual(Object.keys(startup.companies), DEFAULT_INITIAL_COMPANIES);
  for (const [, font] of read("style.css").matchAll(/url\("([^"]+\.woff2)"\)/g)) {
    assert.ok(fs.existsSync(path.join(root, font)), font);
  }
});

test("Pages builds a lossless price history and exact quarter coverage for every company", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dashboard-site-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const file of ["index.html", "data.js", "price-data.js"]) {
    fs.copyFileSync(path.join(root, file), path.join(dir, file));
  }
  execFileSync(process.execPath, [path.join(root, "scripts/version-pages-data.mjs"), dir, "--split-prices"]);
  assert.equal(fs.readFileSync(path.join(dir, "price-start.js"), "utf8"), read("price-start.js"));
  assert.match(fs.readFileSync(path.join(dir, "index.html"), "utf8"), /data-split/);
  const startup = prices("price-start.js");
  const source = prices("price-data.js");
  for (const [id, company] of Object.entries(source.companies)) {
    const data = startup.companies[id] ?? JSON.parse(fs.readFileSync(path.join(dir, "prices", id + ".json")));
    assert.deepEqual(data, company, id);
    const dates = Object.keys(company.daily).sort();
    const quarters = values => new Set(values.map(date => date.slice(0, 4) + "Q" + Math.ceil(Number(date.slice(5, 7)) / 3)));
    assert.deepEqual(quarters(startup.quarterEnds[id]), quarters(dates), id);
    assert.equal(startup.quarterEnds[id].at(-1), dates.at(-1), id);
  }
});

test("the price axis reserves the same periods before and after a company loads", () => {
  const options = { visibleLabels: ["2025Q1"], allLabels: ["2025Q1", "2025Q2", "2025Q3"], frequency: "quarterly" };
  assert.deepEqual(extendVisibleLabelsThroughLatestPrice({ ...options, priceDates: ["2025-03-28", "2025-06-30"] }),
    extendVisibleLabelsThroughLatestPrice({ ...options, dailyPrices: { "2025-03-28": 1, "2025-04-02": 2, "2025-06-30": 3 } }));
});
