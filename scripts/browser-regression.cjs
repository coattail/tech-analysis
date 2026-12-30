// Run with Node.js and Playwright's Chromium (optional CHROMIUM_PATH override).
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "..");
const desktop = { width: 1440, height: 1050 };
const phone = { width: 390, height: 844 };

function serveSite(dir) {
  const types = {
    ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript",
    ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2",
  };
  return http.createServer((req, res) => {
    const pathname = new URL(req.url, "http://localhost").pathname;
    const file = path.resolve(dir, pathname === "/" ? "index.html" : "." + pathname);
    if (!file.startsWith(dir + path.sep) || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "Content-Type": types[path.extname(file)] ?? "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
}

async function checkCharts(page, url) {
  const click = selector => page.locator(selector).first().click();
  const choose = (name, value) => click(`label:has(input[name="${name}"][value="${value}"]) span`);
  const company = id => click(`label:has(input[data-company-id="${id}"]) .company-option-name`);
  const single = async id => {
    await click("#hideAllBtn");
    await company(id);
    await click("#generateBtn");
  };
  const ready = () => page.waitForFunction(() => window.Chart?.getChart("financeChart")?.chartArea?.width > 0);
  const priceReady = () => page.waitForFunction(() => Chart.getChart("financeChart").data.datasets.some(d => d.priceOverlay));
  const resize = async size => {
    await page.setViewportSize(size);
    await page.waitForFunction(isPhone => (Chart.getChart("financeChart").width < 500) === isPhone, size === phone);
  };
  const hitCounts = () => page.evaluate(() => {
    const chart = Chart.getChart("financeChart");
    const { interaction } = chart.options;
    return chart.data.datasets.map((dataset, datasetIndex) => {
      const points = chart.getDatasetMeta(datasetIndex).data;
      let hits = 0, valid = 0;
      points.forEach((point, index) => {
        const raw = dataset.data[index];
        if (point.skip || !Number.isFinite(raw?.y ?? raw)) return;
        valid++;
        const { x, y } = point;
        const items = chart.getElementsAtEventForMode({ x, y, native: {} }, interaction.mode, interaction, true);
        if (items.some(item => item.datasetIndex === datasetIndex && item.index === index)) hits++;
      });
      return { hits, valid };
    });
  });
  const pointer = async (dataset, position, touch = false) => {
    await page.locator("#financeChart").scrollIntoViewIfNeeded();
    const [x, y] = await page.evaluate(([dataset, position]) => {
      const chart = Chart.getChart("financeChart");
      const bounds = chart.canvas.getBoundingClientRect();
      const points = chart.getDatasetMeta(dataset).data;
      const p = typeof position === "string" ? points[chart.data.labels.indexOf(position)] : points.at(position);
      return [bounds.left + p.x, bounds.top + (p.base == null ? p.y : (p.base + p.y) / 2)];
    }, [dataset, position]);
    if (touch) await page.touchscreen.tap(x, y);
    else await page.mouse.move(x, y);
    await page.waitForFunction(dataset => Chart.getChart("financeChart").tooltip.getActiveElements()
      .some(item => item.datasetIndex === dataset), dataset);
    return page.evaluate(() => Chart.getChart("financeChart").tooltip.title.join(" "));
  };
  const checkBars = async () => {
    const { gap, width } = await page.evaluate(() => {
      const points = Chart.getChart("financeChart").getDatasetMeta(0).data;
      return { gap: points[1].x - points[0].x, width: points[0].width };
    });
    assert.ok(width > 0 && width < gap, `bar width ${width} vs slot ${gap}`);
  };
  const checkTickers = async () => {
    const { count, outside } = await page.evaluate(() => {
      const chart = Chart.getChart("financeChart");
      const { ctx, chartArea } = chart;
      const original = ctx.fillText, labels = [];
      ctx.fillText = function (text, x, y, maxWidth) {
        if (x > chartArea.right) labels.push({ x, y, width: Math.min(maxWidth, ctx.measureText(text).width) });
        return original.apply(ctx, arguments);
      };
      try { chart.draw(); } finally { ctx.fillText = original; }
      return { count: labels.length, outside: labels.filter(p =>
        p.y < chartArea.top || p.y > chartArea.bottom || p.x + p.width > chart.width) };
    });
    assert.ok(count > 0);
    assert.deepEqual(outside, []);
  };

  await page.goto(url);
  await ready();
  await priceReady();
  const timing = await page.evaluate(() => ({
    domMs: Math.round(performance.getEntriesByType("navigation")[0].domContentLoadedEventEnd),
    chartReadyMs: Math.round(performance.now()),
  }));
  console.log("Local startup", timing);
  const initial = await hitCounts();
  assert.equal(initial.length, 2);
  for (const { hits, valid } of initial) {
    assert.ok(valid > 0);
    assert.equal(hits, valid);
  }
  assert.match(await pointer(1, -3), /交易日|Trading day/);
  await page.mouse.move(0, 0);
  await page.waitForFunction(() => !Chart.getChart("financeChart").tooltip.getActiveElements().length);
  assert.match(await pointer(1, -3, true), /交易日|Trading day/);
  // A tap dispatches compatibility mouse events on subsequent frames.
  // Let Chart.js consume them before checking the independent keyboard path.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.locator("#financeChart").focus();
  await page.keyboard.press("Home");
  await page.waitForFunction(() => Chart.getChart("financeChart").tooltip.getActiveElements()[0]?.index === 0);
  assert.ok((await page.locator("#chartReading").textContent()).length > 0);
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.evaluate(() => Chart.getChart("financeChart").tooltip.getActiveElements()[0].index), 1);
  const beforeSwitch = await page.evaluate(() => Chart.getChart("financeChart").tooltip.getActiveElements()[0].datasetIndex);
  await page.keyboard.press("ArrowDown");
  assert.notEqual(await page.evaluate(() => Chart.getChart("financeChart").tooltip.getActiveElements()[0].datasetIndex), beforeSwitch);
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => Chart.getChart("financeChart").tooltip.getActiveElements().length), 0);
  await choose("chartMode", "line");
  const [line] = await hitCounts();
  assert.ok(line.valid > 0);
  assert.equal(line.hits, line.valid);
  await pointer(0, -3);
  await page.reload();
  await ready();
  await choose("metric", "revenue");
  await single("micron");
  await choose("frequency", "annual");
  const annual = await pointer(0, "2026");
  assert.match(annual, /自然季度|Calendar quarters/);
  assert.match(annual, /2025-11-28.*2026-12-03/);
  assert.doesNotMatch(annual, /FY|2026-12-31/);
  await choose("frequency", "quarterly");
  await single("apple");
  await priceReady();
  for (const [frequency, period, limit] of [
    ["quarterly", "2026Q3", "2026-09-30"], ["annual", "2025", "2025-12-31"],
    ["rollingAnnual", "2026Q3", "2026-09-30"],
  ]) {
    await choose("frequency", frequency);
    await page.evaluate(period => {
      const start = document.getElementById("rangeStart");
      const end = document.getElementById("rangeEnd");
      const value = Number(start.min) + (Number(period.slice(0, 4)) - 2005) * (period.includes("Q") ? 4 : 1)
        + (period.includes("Q") ? Number(period.at(-1)) - 1 : 0);
      for (const input of [start, end]) {
        input.value = value;
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }
    }, period);
    const { labels, last } = await page.evaluate(() => {
      const { data } = Chart.getChart("financeChart");
      return { labels: data.labels.slice(), last: data.datasets.find(d => d.priceOverlay)?.data.at(-1)?.date };
    });
    assert.deepEqual(labels, [period]);
    assert.ok(last && last <= limit && last.slice(0, 4) === limit.slice(0, 4), `${period} last date ${last}`);
  }
  await choose("frequency", "quarterly");
  await choose("metric", "pe");
  assert.match(await pointer(0, "2026Q4"), /估值观察日|P\/E observation/);
  await choose("metric", "revenue");
  await company("nvidia");
  await click("#sumCompaniesBtn");
  const sum = await page.evaluate(() => {
    const { labels, datasets } = Chart.getChart("financeChart").data;
    return { start: labels[0], end: labels.at(-1), range: document.getElementById("rangeLabel").textContent,
      total: datasets[0].data[labels.indexOf("2026Q3")].sumTotal };
  });
  assert.equal(sum.range, `${sum.start} - ${sum.end}`);
  assert.equal(sum.total, 210_698_000_000);
  await click("#sumCompaniesBtn");
  await click("#showAllBtn");
  await click("#generateBtn");
  await checkTickers();
  await resize(phone);
  await checkTickers();
  await page.reload();
  await ready();
  await checkBars();
  await resize(desktop);
  await checkBars();
  await resize(phone);
  await checkBars();
  await resize(desktop);
  console.log("Chart regressions passed", { initial, line, sum });
}

async function checkRecovery(page, url) {
  const ready = () => page.waitForFunction(() => document.querySelector("#statusText").dataset.initialized === "true");
  const click = selector => page.locator(selector).first().click();
  const choose = (name, value) => click(`label:has(input[name="${name}"][value="${value}"]) span`);
  const single = async id => {
    await click("#hideAllBtn");
    await click(`label:has(input[data-company-id="${id}"]) .company-option-name`);
    await click("#generateBtn");
  };
  const text = selector => page.locator(selector).innerText();
  for (const [pattern, handler, expected] of [
    ["**/data.js?*", route => route.fulfill({contentType:"text/javascript", body:'window.FINANCIAL_SOURCE_DATA = { companies: {}, periods: [null] };'}), "data.js"],
    ["**/chart.umd.js", route => route.abort(), "chart.umd.js"],
  ]) {
    await page.route(pattern, handler);
    await page.goto(url);
    await page.locator("#retryData").waitFor({ state: "visible" });
    assert.ok((await text("#statusText")).includes(expected), expected + " · " + await text("#statusText"));
    await page.unroute(pattern);
  }
  await page.route("**/data.js?*", route => route.abort());
  await page.goto(url);
  await page.locator("#retryData").waitFor({ state: "visible" });
  assert.match(await text("#statusText"), /加载失败|找不到|未找到/);
  await page.unroute("**/data.js?*");
  await click("#retryData");
  await ready();
  assert.ok(await page.locator("#rangeEnd").getAttribute("aria-valuetext"));
  assert.match(await text("#chartNote"), /已核收盘/);
  assert.doesNotMatch(await text("#statusText"), /预测/);
  await click("#hideAllBtn");
  await click("#generateBtn");
  assert.match(await text("#statusText"), /尚未选择/);
  await single("jpmorgan");
  await choose("metric","freeCashFlow");
  assert.match(await text("#statusText"), /未披露/);
  await single("micron");
  await choose("metric","profitGrowth");
  await click("#readingSummary");
  await page.locator("#readingTable tbody tr").first().waitFor();
  assert.match(await text("#chartNote"), /未绘制增速/);
  assert.match(await text("#readingTable"), /超出绘图范围/);
  await single("skhynix");
  await choose("metric","operatingIncome");
  const filing = await text("#readingTable");
  assert.match(filing, /2018-05-15/);
  assert.match(filing, /公司公告日 2018-04-24/);
  assert.doesNotMatch(filing, /反推/);
  await single("berkshire");
  const years = await page.evaluate(() => Chart.getChart("financeChart").data.labels);
  assert.ok(years[0] >= "2012Q2");
  await single("tsla");
  await choose("metric","roe");
  await choose("frequency","annual");
  assert.match(await text("#chartNote"), /Q4 单季 ROE/);
  await choose("frequency","rollingAnnual");
  assert.match(await text("#chartNote"), /四季算术平均 ROE/);
  await choose("frequency","quarterly");
  assert.match(await text("#readingTable"), /净资产为负/);
  await click("#languageToggle");
  assert.match(await text("#chartNote"), /Quarterly ROE/);
  await click("#languageToggle");
  await page.reload();
  await ready();
  let fallbacks = 0;
  await page.route("**/prices/apple.json?*", route => route.fulfill({ json: {daily:{}} }));
  await page.route("**/price-data.js?*", route => { fallbacks++; return route.continue(); });
  await single("apple");
  await page.waitForFunction(() => Object.keys(window.STOCK_PRICE_SOURCE_DATA.companies.apple?.daily ?? {}).length > 1000);
  assert.equal(fallbacks, 1);
  await page.unroute("**/price-data.js?*");
  await page.unroute("**/prices/apple.json?*");
  for (const [size, quality, forceRetry] of [[desktop,"standard",false],[phone,"hd",true]]) {
    await page.setViewportSize(size);
    await page.waitForFunction(small => (Chart.getChart("financeChart").width < 500) === small, size === phone);
    await page.selectOption("#exportQuality", quality);
    if (forceRetry) await page.evaluate(() => {
      const toBlob = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function(callback) {
        HTMLCanvasElement.prototype.toBlob = toBlob;
        callback(null);
      };
    });
    const [download] = await Promise.all([page.waitForEvent("download"), click("#downloadBtn")]);
    const png = fs.readFileSync(await download.path());
    const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
    assert.equal(png.subarray(1,4).toString(), "PNG");
    assert.ok(width > 200 && height > 200);
    assert.ok(width * height <= (size === phone ? 4_000_000 : 12_000_000));
    assert.equal(await page.locator("#downloadBtn").isDisabled(), false);
    console.log("PNG", quality, width, height, { forceRetry });
  }
  console.log("Startup recovery, empty states, measurement notes, price fallback and PNG checks passed");
}

async function main() {
  const site = fs.mkdtempSync(path.join(os.tmpdir(), "tech-analysis-browser-"));
  const server = serveSite(site);
  let browser;
  try {
    for (const file of fs.readdirSync(root).filter(name => name === "assets" || /\.(js|html|css)$/.test(name))) {
      fs.cpSync(path.join(root, file), path.join(site, file), { recursive: true });
    }
    execFileSync(process.execPath, [path.join(root, "scripts/version-pages-data.mjs"), site, "--split-prices"]);
    await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${server.address().port}/`;
    browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
    const page = await browser.newPage({ viewport: desktop, hasTouch: true, locale: "zh-CN" });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await checkCharts(page, url);
    await checkRecovery(page, url);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    server.close();
    fs.rmSync(site, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
