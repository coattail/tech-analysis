const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

function getCompanyEntries() {
  const script = fs.readFileSync(path.join(__dirname, "..", "script.js"), "utf8");
  const companiesBlock = script.match(/const COMPANY_STYLES = \[([\s\S]*?)\];/)?.[1] ?? "";
  return [...companiesBlock.matchAll(/\{ id: "([^"]+)", color: "([^"]+)"([^}]*)\}/g)]
    .map((match) => ({
      id: match[1],
      ...require("../company-registry.js").COMPANY_SOURCES.find(c => c.id === match[1]),
      extra: match[3],
      logoPath: match[3].match(/logoPath: "([^"]+)"/)?.[1] ?? null,
      optionLogoPath: match[3].match(/optionLogoPath: "([^"]+)"/)?.[1] ?? null,
      optionLogoColor: match[3].match(/optionLogoColor: "([^"]+)"/)?.[1] ?? null,
      optionLogoFit: match[3].match(/optionLogoFit: "([^"]+)"/)?.[1] ?? null,
      logoColor: match[3].match(/logoColor: "([^"]+)"/)?.[1] ?? null,
      logoIsMask: /\blogoIsMask: true/.test(match[3]),
      optionLogoIsMask: /\boptionLogoIsMask: true/.test(match[3]),
      preserveOptionLogoColors: /preserveOptionLogoColors: true/.test(match[3]),
    }));
}

function readLogo(logoPath) {
  return fs.readFileSync(path.join(__dirname, "..", logoPath.split(/[?#]/)[0]), "utf8");
}

function getLogoPalette(svg) {
  return [...new Set([...svg.matchAll(/#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/gi)].map(([hex]) => {
    const normalized = hex.toLowerCase();
    return normalized.length === 4
      ? `#${[...normalized.slice(1)].map((digit) => digit.repeat(2)).join("")}`
      : normalized;
  }))].sort();
}

test("compact option-logo assets are local transparent SVG symbols", () => {
  const companies = getCompanyEntries().filter((company) => company.optionLogoPath &&
    company.optionLogoPath.split(/[?#]/)[0] !== company.logoPath.split(/[?#]/)[0]);
  assert.ok(companies.length >= 14, "the small company picker should use compact marks where available");

  companies.forEach((company) => {
    const relativePath = company.optionLogoPath.split("?")[0];
    assert.match(relativePath, /^assets\/logos\/options\/[^/]+\.svg$/);
    const svg = fs.readFileSync(path.join(__dirname, "..", relativePath), "utf8");
    assert.match(svg, /<svg\b/);
    assert.doesNotMatch(svg, /<rect\b[^>]*(?:width="100%"|height="100%")/i);
  });
});

test("picker applies bounded size classes to pictorial marks", () => {
  const companies = getCompanyEntries();
  const fitted = companies.filter((company) => company.optionLogoFit);
  assert.ok(fitted.length >= 25, "pictorial marks should be normalized instead of filling the entire logo slot");
  fitted.forEach((company) => {
    assert.match(company.optionLogoFit, /^(?:symbol|wide-symbol)$/);
  });

  const byId = new Map(companies.map((company) => [company.id, company]));
  assert.equal(byId.get("alphabet").optionLogoFit, "symbol");
  assert.equal(byId.get("microsoft").optionLogoFit, "symbol");
  assert.equal(byId.get("mastercard").optionLogoFit, "wide-symbol");
  assert.equal(byId.get("jpmorgan").optionLogoFit, "symbol");
});

test("picker retains audited multicolor brand marks and the Chase symbol", () => {
  const companies = getCompanyEntries();
  const byId = new Map(companies.map((company) => [company.id, company]));
  const expectedPalettes = {
    alphabet: ["#34a853", "#4285f4", "#ea4335", "#fbbc05"],
    microsoft: ["#00a4ef", "#7fba00", "#f25022", "#ffb900"],
    tsmc: ["#000000", "#7c848c", "#e60012"],
    mastercard: ["#eb001b", "#f79e1b", "#ff5f00"],
  };

  for (const [companyId, expectedPalette] of Object.entries(expectedPalettes)) {
    const company = byId.get(companyId);
    assert.equal(company.preserveOptionLogoColors, true, `${companyId} should keep its full-color picker mark`);
    const svg = readLogo(company.optionLogoPath || company.logoPath);
    assert.deepEqual(getLogoPalette(svg), expectedPalette, `${companyId} picker palette should stay brand-accurate`);
  }

  const jpmorgan = byId.get("jpmorgan");
  assert.match(jpmorgan.optionLogoPath, /^assets\/logos\/options\/chase\.svg\?/);
  assert.equal(jpmorgan.optionLogoColor, "#117aca");
});

function parseViewBox(svg, companyId) {
  const [, rawViewBox = ""] = svg.match(/<svg\b[^>]*\bviewBox="([^"]+)"/i) ?? [];
  assert.ok(rawViewBox, `${companyId} logo should declare a viewBox`);

  const values = rawViewBox.trim().split(/[\s,]+/).map(Number);
  assert.equal(values.length, 4, `${companyId} logo viewBox should have four numeric values`);
  assert.ok(values.every(Number.isFinite), `${companyId} logo viewBox should be numeric`);
  assert.ok(values[2] > 0 && values[3] > 0, `${companyId} logo viewBox should have positive size`);

  return {
    minX: values[0],
    minY: values[1],
    width: values[2],
    height: values[3],
  };
}

function readAttribute(tag, name) {
  return tag.match(new RegExp(`\\b${name}="([^"]+)"`, "i"))?.[1] ?? null;
}

function nearlyEqual(actual, expected) {
  return Math.abs(actual - expected) <= Math.max(0.01, Math.abs(expected) * 0.001);
}

function hasFullCanvasPath(tag, viewBox) {
  const d = readAttribute(tag, "d")?.replace(/,/g, " ").replace(/\s+/g, " ").trim();
  if (!d) return false;

  const relativeBox = d.match(/^M\s*0\s+0\s*h\s*([-+]?\d*\.?\d+)\s*v\s*([-+]?\d*\.?\d+)\s*H\s*0\s*V\s*0\s*z$/i);
  if (relativeBox) {
    return nearlyEqual(Number(relativeBox[1]), viewBox.width)
      && nearlyEqual(Number(relativeBox[2]), viewBox.height)
      && nearlyEqual(viewBox.minX, 0)
      && nearlyEqual(viewBox.minY, 0);
  }

  const absoluteBox = d.match(/^M\s*0\s+0\s*H\s*([-+]?\d*\.?\d+)\s*V\s*([-+]?\d*\.?\d+)\s*H\s*0\s*Z$/i);
  if (absoluteBox) {
    return nearlyEqual(Number(absoluteBox[1]), viewBox.width)
      && nearlyEqual(Number(absoluteBox[2]), viewBox.height)
      && nearlyEqual(viewBox.minX, 0)
      && nearlyEqual(viewBox.minY, 0);
  }

  return false;
}

function hasStandaloneBoxPath(tag) {
  const d = readAttribute(tag, "d")?.replace(/,/g, " ").replace(/\s+/g, " ").trim();
  if (!d) return false;

  const number = "([-+]?\\d*\\.?\\d+)";
  const box = d.match(new RegExp(
    `^M\\s*${number}\\s+${number}\\s*h\\s*${number}\\s*v\\s*${number}\\s*H\\s*${number}\\s*V\\s*${number}\\s*z$`,
    "i",
  ));
  if (!box) return false;

  const [, startX, startY, width, height, endX, endY] = box.map(Number);
  return width !== 0
    && height !== 0
    && nearlyEqual(endX, startX)
    && nearlyEqual(endY, startY);
}

function hasFullCanvasRect(tag, viewBox) {
  const width = readAttribute(tag, "width");
  const height = readAttribute(tag, "height");
  if (width === "100%" && height === "100%") return true;

  const x = Number(readAttribute(tag, "x") ?? 0);
  const y = Number(readAttribute(tag, "y") ?? 0);
  const numericWidth = Number(width);
  const numericHeight = Number(height);
  if (![x, y, numericWidth, numericHeight].every(Number.isFinite)) return false;

  return nearlyEqual(x, viewBox.minX)
    && nearlyEqual(y, viewBox.minY)
    && nearlyEqual(numericWidth, viewBox.width)
    && nearlyEqual(numericHeight, viewBox.height);
}

test("every company uses a local SVG logo asset with a transparent canvas", async (t) => {
  const companies = getCompanyEntries();

  assert.equal(companies.length, 47);
  for (const company of companies) {
    await t.test(company.id, () => {
      assert.ok(company.logoPath, `${company.id} should declare logoPath`);
      assert.match(company.logoPath, /^assets\/logos\/[a-z0-9-]+\.svg(?:\?v=[a-z0-9-]+)?$/);
      assert.match(company.logoPath, /\?v=(?:20260629-visible-area-v4|20260717-brand-colors-v5|20261028-sk-hynix|20261101-cash-flow|20261106-iren-monochrome|20261121-brand-colors)$/);
      assert.match(company.logoColor, /^#[0-9a-f]{6}$/i, `${company.id} should declare an audited light-theme brand color`);

      const assetPath = company.logoPath.split("?")[0];
      const svg = fs.readFileSync(path.join(__dirname, "..", assetPath), "utf8");
      assert.match(svg, /<svg\b/);
      assert.doesNotMatch(svg, /^\s+<\?xml/);
      const viewBox = parseViewBox(svg, company.id);
      assert.doesNotMatch(svg, /preserveAspectRatio="none"/);

      for (const pathTag of svg.match(/<path\b[^>]*>/gi) ?? []) {
        assert.equal(hasFullCanvasPath(pathTag, viewBox), false, `${company.id} logo should not include a full-canvas path`);
        assert.equal(hasStandaloneBoxPath(pathTag), false, `${company.id} logo should not include a standalone box path`);
      }

      for (const rectTag of svg.match(/<rect\b[^>]*>/gi) ?? []) {
        assert.equal(hasFullCanvasRect(rectTag, viewBox), false, `${company.id} logo should not include a full-canvas rect`);
      }
    });
  }
});

test("light mode only tints explicit monochrome masks across all chart and picker logos", () => {
  for (const company of getCompanyEntries()) {
    const assets = [
      ["chart", company.logoPath, company.logoIsMask],
      ["picker", company.optionLogoPath || company.logoPath,
        company.optionLogoPath ? company.optionLogoIsMask : company.logoIsMask],
    ];
    for (const [surface, assetPath, isMask] of assets) {
      const svg = readLogo(assetPath);
      const palette = getLogoPalette(svg);
      const label = `${company.id} ${surface} logo`;
      if (isMask) {
        assert.ok(palette.length <= 1 && palette.every((hex) => ["#ffffff", "#000000"].includes(hex)),
          `${label}: colored art must not be used as a tint mask`);
      } else {
        assert.doesNotMatch(svg, /\bcurrentColor\b/i, `${label}: a currentColor mask needs an explicit tint`);
        assert.notDeepEqual(palette, ["#ffffff"], `${label}: a white-only mask needs a visible light-theme tint`);
      }
    }
  }
});

test("light mode retains the audited chart logo palettes", () => {
  const expectedPalettes = {
    alphabet: ["#34a853", "#4285f4", "#ea4335", "#fbbc05"],
    microsoft: ["#00a4ef", "#737373", "#7fba00", "#f25022", "#ffb900"],
    amazon: ["#221f1f", "#ff9900"],
    tsmc: ["#000000", "#e60012"],
    skhynix: ["#e31837", "#f58025"],
    walmart: ["#0071ce", "#ffc220"],
    mastercard: ["#eb001b", "#f79e1b", "#ff5f00"],
    costco: ["#005daa", "#e31837"],
    bankofamerica: ["#012169", "#e31837"],
    caterpillar: ["#000000", "#ffcd11"],
    chevron: ["#0054a6", "#e21836"],
    cloudflare: ["#f48120", "#faad3d"],
    adobe: ["#eb1000"],
  };
  const byId = new Map(getCompanyEntries().map((company) => [company.id, company]));

  for (const [companyId, expectedPalette] of Object.entries(expectedPalettes)) {
    const company = byId.get(companyId);
    assert.equal(company.logoIsMask, false, `${companyId} chart logo should not be tinted in light mode`);
    const svg = readLogo(company.logoPath).split("@media (prefers-color-scheme: dark)")[0];
    assert.deepEqual(getLogoPalette(svg), expectedPalette, `${companyId} should retain its audited original palette`);
  }
});
