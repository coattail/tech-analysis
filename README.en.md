# Tech-Analysis · Big Tech Financial Dashboard

English | [简体中文](./README.md)

[![Auto Refresh Financial Data](https://github.com/coattail/tech-analysis/actions/workflows/data-auto-refresh.yml/badge.svg)](https://github.com/coattail/tech-analysis/actions/workflows/data-auto-refresh.yml)
[![Deploy GitHub Pages](https://github.com/coattail/tech-analysis/actions/workflows/pages.yml/badge.svg)](https://github.com/coattail/tech-analysis/actions/workflows/pages.yml)
[![Live Demo](https://img.shields.io/badge/Live-GitHub%20Pages-2ea44f?logo=github)](https://coattail.github.io/tech-analysis/)

A static financial analytics dashboard built with plain frontend technologies and Chart.js. It is designed for comparing key metrics across the largest U.S.-listed companies over quarterly, annual, and rolling annual (TTM) views.

The project focuses on three things:

- fast analytical reading across companies, metrics, and time ranges
- long-horizon trend analysis with full-history default views
- simple deployment as a no-build static site

## Live Demo

- [GitHub Pages demo](https://coattail.github.io/tech-analysis/)

## Features

- Single-row metric toolbar with horizontal scrolling on narrow screens; companies in each category sorted by latest USD market capitalization, refreshed daily
- Metric switching: Revenue, Operating Income, Net Income, Operating Cash Flow, CapEx, Free Cash Flow, Gross Margin, P/E, ROE, Revenue YoY Growth, Profit YoY Growth
- Multi-frequency views: Quarterly, Annual, Rolling Annual (TTM)
- Multi-company comparison: per-company visibility toggles, Show All, Hide All
- Hybrid comparison colors: MAG7 keeps representative fixed colors while focused peers dynamically avoid the active comparison colors
- Enhanced one-to-three-company mode: switch between line and bar charts; grouped bars have equal widths and adapt to the actual plot width, avoiding overlaps after resizing
- Company totals: select at least two companies and click Sum for monetary metrics. Bars stack each company’s contribution with positive/negative stacks; lines show the net total. Periods missing any selected company stay empty; ratios and growth rates cannot be summed
- Chart watermarks: a ticker for a single company, metric abbreviations such as REV, OCF, and FCF for comparison lines or bars, and a Σ prefix for totals; adapts to themes, viewport sizes, and PNG exports
- Single-company stock-price comparison for revenue, operating income, net income, operating cash flow, and free cash flow bar charts
- Single-company growth overlay: add a white year-over-year growth line with a right-side percentage axis to revenue/net-income bars; mutually exclusive with the price overlay
- Time-range filtering via dual-handle slider
- Adaptive y-axis bounds based on the currently visible data
- Trailing empty-period trimming: if the selected companies do not have data for the latest year or quarter, empty labels at the end are removed automatically
- High-resolution PNG export
- Refined dark UI tailored for data-product style presentation

## Covered Companies

The [issuer registry](company-registry.js) covers 47 leading U.S.-listed companies across mega-cap, enterprise software, and cloud computing:

- NVIDIA, Alphabet, Apple, Microsoft, Amazon, Broadcom, Meta, TSMC, Tesla, Walmart
- Berkshire Hathaway, JPMorgan Chase, Eli Lilly, Exxon Mobil, Visa, ASML, Micron, Johnson & Johnson, Oracle, AMD
- Mastercard, Costco, Netflix, Bank of America, Caterpillar, Chevron, Palantir, Cisco, AbbVie, Home Depot
- IBM, SAP, CrowdStrike, Salesforce, ServiceNow, Datadog, Snowflake, Cloudflare, Adobe, Zoom
- CoreWeave, Nebius, ChronoScale, SharonAI, IREN, SK hynix, SpaceX (SPCX, Cloud)

IREN is included in Cloud. Its financial metrics use consolidated company results, including AI Cloud and Bitcoin mining, mapped to calendar quarter-end dates. SEC-reported operating income includes impairment charges.

## Metric Definitions

Calendar labels can differ from issuer fiscal years. Periods ending in the first seven days of January, April, July or October roll back one quarter. Missing reporting and valuation dates stay blank. ROE divides quarterly income by ending equity. Negative or very small equity is flagged. Growth uses the absolute year-ago value as denominator. Zero bases, sign changes and moves beyond ±1,000% are explained in the table. Use arrow keys to change points and series, Esc to clear.

SK hynix 2026Q3 includes gross margin, net assets and ROE. See [historical corrections](data/historical-corrections.json) and [evidence by quarter](data/verified-history.json) for document links, units and currency conversions. The [independent disclosure check](docs/earnings-automation.md) covers the latest reported quarter, revenue and net income for all 47 issuers.

| Metric | Data Key | Quarterly | Annual | Rolling Annual (TTM) |
| --- | --- | --- | --- | --- |
| Revenue | `revenue` | Raw quarterly value | Sum of four quarters | Sum of the latest complete four quarters; null until four quarters are present |
| Operating Income | `operatingIncome` | Raw quarterly value | Sum of four quarters | Sum of the latest complete four quarters; null until four quarters are present |
| Net Income | `earnings` | Raw quarterly value | Sum of four quarters | Sum of the latest complete four quarters; null until four quarters are present |
| Operating Cash Flow | `operatingCashFlow` | Quarterly cash from operations | Four complete quarters | Latest four complete quarters |
| CapEx | `capex` | Positive cash capital spending | Four complete quarters | Latest four complete quarters |
| Free Cash Flow | `freeCashFlow` | Operating cash flow minus CapEx | Four complete quarters | Latest four complete quarters |
| Gross Margin | `grossMargin` | Raw quarterly value | Revenue-weighted recomputation | Revenue-weighted recomputation over the latest complete four quarters; null until four quarters are present |
| P/E | `pe` | Raw quarterly value | Q4 snapshot | Complete four-quarter average; null until four quarters are present |
| ROE | `roe` | Raw quarterly value | Q4 snapshot | Complete four-quarter average; null until four quarters are present |
| Revenue YoY Growth | `revenueGrowth` | Recomputed from quarterly revenue in the browser | Calculated from annual revenue | Calculated from complete TTM revenue; null until four quarters are present |
| Profit YoY Growth | Derived in the browser from `earnings` | Compared with the same quarter one year earlier | Calculated from annual net income | Calculated from complete TTM net income; null until four quarters are present |

For the 802 quarters previously estimated from rounded totals, the review recovered 477 quarterly figures, 100 fiscal-year amounts less year-to-date results, and 80 subtotals from operating line items. The [145 remaining quarters](data/operating-income-review.json) for Berkshire Hathaway, JPMorgan Chase, Bank of America, Chevron and ExxonMobil have no comparable consolidated subtotal. These quarters and incomplete four-quarter sums are blank.

Of 601 previously missing filing dates, 544 were verified against SEC reports and 32 against original Korean DART filings. The remaining 25 stay blank. The project keeps issuer announcements separate from regulatory filings and excludes comparative disclosures released in later years. See [the review notes](docs/financial-history.md) for reporting bases and limits.

## Cash-flow metrics and SpaceX

SpaceX (SPCX) is included in Cloud. All 47 companies have `operatingCashFlow`, `capex`, and `freeCashFlow` series. Quarterly amounts are in USD; CapEx is positive cash spending, and free cash flow equals operating cash flow minus CapEx. Annual and TTM views require all four quarters. Missing values remain null, including bank CapEx that is not separately disclosed.

Run `node scripts/auto-refresh-cash-flow.mjs` to refresh SEC CompanyFacts history and StockAnalysis quarterly supplements. Cumulative flows with the same fiscal start are differenced into individual quarters. Primary non-USD facts use quarter-average FX; validated WallStreetNumbers historical supplements retain the vendor’s USD conversion and published precision. Cash CapEx includes property/equipment and separately disclosed capitalized software/intangibles, excludes business acquisitions and noncash finance leases, and may vary with source classifications.

This backfill adds 2,518 quarterly metric values (876 operating cash flow, 743 CapEx, 899 free cash flow). Point sources are in `data/cash-flow-history.json`, validated supplements in `data/cash-flow-supplemental.json`, and all remaining quarter-level gaps with reasons in `data/cash-flow-coverage.json`. Undisclosed bank CapEx and unverifiable early or newly reported quarters remain null. ChronoScale uses the cloud-business carve-out statements and excludes legacy Ekso data under the same CIK. Reapply verified history with `node scripts/backfill-cash-flow-history.mjs`; refresh sorting inputs with `node scripts/auto-refresh-market-caps.mjs`. The scheduled workflow refreshes cash flows and market capitalizations daily.

## Stack

- `index.html`: page structure
- `style.css`: layout, colors, and visual system
- `script.js` handles chart rendering and interactions.
- `dashboard-state.js` maintains view state and aggregates financial series.
- `dashboard-readings.js` supplies warnings, calculation notes and an accessible table.
- `company-registry.js` centralizes issuer identity, aliases and quarter mapping.
- `scripts/official-statements.mjs` keeps EUR and USD overrides separate.
- `price-integrity.js` verifies on-demand price histories.
- `financial-metrics.js`: reusable financial-metric calculations such as year-over-year growth
- `data.js`: browser-loaded data source
- `price-data.js` stores the complete adjusted-close history and serves as a fallback if a company request fails.
- `price-start.js` contains daily prices for the default selection and the last trading date of each available quarter for every company. After manual price updates, run `node scripts/version-pages-data.mjs .` and commit the generated file and `index.html` together.
- `assets/logos/`: transparent company logos used in single-company views
- `assets/vendor/chartjs-4.4.1/`: self-hosted Chart.js 4.4.1 charting engine (with its MIT license), avoiding chart failures when mobile in-app browsers cannot reach an external CDN

This is a no-build static site. No frontend dependency installation is required for local preview.

Light mode preserves the colors in each logo SVG by default. When adding or replacing a logo, set `logoIsMask: true` in `script.js` only for a monochrome template that needs a tint. If the company picker uses its own asset, mark that asset separately with `optionLogoIsMask: true`.

## Quick Start

### 1. Clone the repository

```bash
git clone https://github.com/coattail/tech-analysis.git
cd tech-analysis
```

### 2. Start a static server

Use any static server you prefer, for example:

```bash
python3 -m http.server 8110
```

or

```bash
npx serve .
```

Then open the local server URL in your browser.

## Data Shape

`data.js` exposes data through `window.FINANCIAL_SOURCE_DATA`:

```js
window.FINANCIAL_SOURCE_DATA = {
  meta: {
    generatedAt: "2026-04-22T06:43:00.000Z",
    periodRange: "2004Q2-2026Q2"
  },
  periods: ["2004Q2", "2004Q3", "..."],
  companies: {
    microsoft: {
      revenue: { "2025Q4": 81273000000 },
      operatingIncome: { "2025Q4": 32458000000 },
      earnings: { "2025Q4": 25824000000 },
      grossMargin: { "2025Q4": 69.4 },
      pe: { "2025Q4": 34.1 },
      roe: { "2025Q4": 31.2 },
      revenueGrowth: { "2025Q4": 15.7 },
      forecastFlags: {
        revenue: [],
        netIncome: [],
        grossMargin: [],
        pe: [],
        roe: [],
        revenueGrowth: []
      }
    }
  }
};
```

## Data Refresh

The updater script lives at `scripts/auto-refresh-data.mjs`.

Common commands:

```bash
# Update data.js
node scripts/auto-refresh-data.mjs

# Dry run only
node scripts/auto-refresh-data.mjs --dry-run

# Backfill operating income only, without changing other financial metrics
node scripts/auto-refresh-data.mjs --operating-income-only

# Apply reviewed history, recompute derived metrics and audit operating income
node scripts/backfill-operating-income-history.mjs

# Audit coverage without writing files
node scripts/backfill-operating-income-history.mjs --dry-run

# Refresh selected companies only
node scripts/auto-refresh-data.mjs --company nvidia
node scripts/auto-refresh-data.mjs --company msft,tsm
```

The script currently handles:

- financial data fetching
- operating-income backfills from SEC Company Facts, StockAnalysis, and locally curated official quarterly filings; local values must pass consistency checks
- Issuer statements and archived direct quarterly observations, with coverage in `data/operating-income-history.json`
- quarterly P/E from StockAnalysis and CompaniesMarketCap, with auditable gaps derived from historical market cap / TTM earnings
- SEC instant net-assets facts plus CompaniesMarketCap historical net-assets backfills and automatic ROE recalculation
- gross margin from direct SEC gross-profit facts or revenue minus cost of revenue
- selected FX conversion for non-USD reporting
- TSMC override corrections for key periods
- auditable early-quarter corrections from company annual reports and SEC 6-K/10-K filings
- `forecastFlags` cleanup
- recomputation of impacted `revenueGrowth` ranges

Stock-price data uses a standalone refresh script:

```bash
node scripts/auto-refresh-price-data.mjs
node scripts/version-pages-data.mjs .
```

Prices from Yahoo Finance or StockAnalysis are checked against the Nasdaq close, session calendar, prior history and adjustment consistency. Manual runs reject partial results by default. Scheduled runs use `--allow-partial --defer-pending-close` and retain verified history for pending companies. Unverified closes outside the publication window raise an alert.

## Automation and Deployment

### Refresh schedule (UTC)

| Trigger | Scope |
| --- | --- |
| Monday–Friday 22:25 | Price refresh |
| Tuesday–Saturday 01:15 | Retry unverified closes only |
| Daily 10:15 | In-window financials and cash flows, all market caps, disclosure checks and prices |
| Minute 04 of each hour | Compare published earnings and check recent releases |
| Minutes 19 and 49, and after related workflows | Monitor time since the last successful earnings check |

GitHub scheduling can be delayed. By default, financial and cash-flow runs use [company-specific disclosure windows](scripts/earnings-windows.mjs). Use `--company` to select an issuer explicitly. The site distinguishes file generation, the latest reported quarter and the verified close date.

The [publication gate](.github/workflows/publish-data.yml) checks candidate data in a clean job, restores rejected companies with their sources and runs regression tests before a separate writer promotes approved files. Only a successful check of the relevant stage can clear a hold. See [operations](docs/earnings-automation.md) for pinned parser dependencies, SEC configuration and test commands.

### GitHub Pages Deployment

Workflow: `.github/workflows/pages.yml`

- runs on pushes to `main`
- publishes the static site to GitHub Pages
- runs `node scripts/version-pages-data.mjs _site --split-prices` to generate `prices/<company ID>.json`. The overlay loads each additional company on demand and caches it for the page session. Serving the repository root directly uses the full history for additional companies.
- serves Latin fonts locally and uses system fonts for Chinese. Each font directory in `assets/vendor/` includes its license.

If you fork this repository, update the badge links and demo URL in the README files accordingly.

## Project Structure

```text
.
├── .github/workflows/
│   ├── data-auto-refresh.yml
│   └── pages.yml
├── assets/logos/
├── data/
│   ├── independent-disclosures.json
│   ├── verified-history.json
│   ├── operating-income-review.json
│   ├── operating-income-history.json
│   └── operating-income-source.json
├── data.js
├── price-data.js
├── index.html
├── script.js
├── style.css
├── scripts/
│   ├── auto-refresh-data.mjs
│   ├── independent-disclosures.mjs
│   ├── independent-facts.mjs
│   ├── verified-history.mjs
│   ├── backfill-operating-income-history.mjs
│   └── auto-refresh-price-data.mjs
├── README.md
└── README.en.md
```

## Troubleshooting

### Blank page or missing chart

- make sure `data.js` is loaded correctly
- run the project from a static server instead of opening files directly
- inspect the browser console for asset loading errors

### Empty year or quarter at the end of the x-axis

- the current version trims trailing empty labels automatically
- if it still happens, inspect the last data points for the selected company set

### PNG export

Choose Standard or High below the chart. Limits are 4 megapixels and 3,072 pixels per edge in compact layouts, 12 megapixels and 5,120 pixels per edge on desktop. Encoding retries once at half scale.

## Disclaimer

This project is for visualization, product demonstration, and technical research only. It is not investment advice.
