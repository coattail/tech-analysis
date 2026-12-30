const TSMC_OFFICIAL_QUARTERLY_OVERRIDES = {
  // Source: TSMC Quarterly Results / Management Report (official IR pages).
  // Values are reported in NT$ billions and US$ billions.
  // 2004Q4 USD conversion uses the FRED DEXTAUS quarter-average rate (31.378 TWD/USD).
  "2004Q4": {
    revenueUsdBillions: 63.87 / 31.378,
    revenueTwdBillions: 63.87,
    netIncomeTwdBillions: 22.18,
    grossMarginPct: 42.5,
  },
  "2024Q4": { revenueUsdBillions: 26.88, revenueTwdBillions: 868.46, netIncomeTwdBillions: 374.68, grossMarginPct: 59.0 },
  "2025Q1": { revenueUsdBillions: 25.53, revenueTwdBillions: 839.25, netIncomeTwdBillions: 361.56, grossMarginPct: 58.8 },
  "2025Q2": { revenueUsdBillions: 30.07, revenueTwdBillions: 933.79, netIncomeTwdBillions: 398.27, grossMarginPct: 58.6 },
  "2025Q3": { revenueUsdBillions: 33.1, revenueTwdBillions: 989.92, netIncomeTwdBillions: 452.3, grossMarginPct: 59.5 },
  "2025Q4": { revenueUsdBillions: 33.73, revenueTwdBillions: 1046.09, netIncomeTwdBillions: 505.74, grossMarginPct: 62.3 },
  "2026Q2": { revenueUsdBillions: 40.201, revenueTwdBillions: 1270.381, netIncomeTwdBillions: 706.562, grossMarginPct: 67.7 },
  "2026Q3": { revenueUsdBillions: 46.720, revenueTwdBillions: 1494.243, netIncomeTwdBillions: 763.064, grossMarginPct: 66.4 },
};
const COMPANY_OFFICIAL_QUARTERLY_OVERRIDES = {
  iren: {
    // Original release: irisenergy.gcs-web.com/news-releases/news-release-details/iris-energy-reports-third-quarter-fy22-results
    "2022Q1": { reportDate: "2022-05-11" },
    // Q1 FY27 10-Q, accession 0001878848-26-000066 (USD millions).
    "2026Q3": {
      revenue: 228_000_000,
      earnings: -263_000_000,
      operatingIncome: -186_000_000,
      grossMargin: (182 / 228) * 100,
      netAssets: 5_116_000_000,
      periodEndDate: "2026-09-30",
      reportDate: "2026-11-05",
    },
  },
  spacex: {
    // Prospectus quarterly facts; Q4 2025 = audited FY 2025 less nine-month 10-Q.
    // https://www.sec.gov/Archives/edgar/data/1181412/000162828026042639/spaceexplorationtechnologi.htm
    "2025Q1": {"revenue": 4067000000, "earnings": -528000000, "operatingIncome": 27000000, "grossMargin": 51.75805261863782},
    "2025Q4": {"revenue": 4960000000, "earnings": -2347000000, "operatingIncome": -1373000000, "grossMargin": 49.556451612903224, "periodEndDate": "2025-12-31", "reportDate": "2026-06-12"},
    "2026Q1": {"revenue": 4694000000, "earnings": -4276000000, "operatingIncome": -1943000000, "grossMargin": 49.126544524925436},
    // Official SEC 10-Q facts, latest comparative periods as filed 2026-10-22.
    // https://www.sec.gov/Archives/edgar/data/1181412/000162828026066880/spcx-20260930.htm
    "2025Q2": {"revenue": 4071000000, "operatingIncome": -970000000, "earnings": -1008000000},
    "2025Q3": {"revenue": 5576000000, "operatingIncome": -273000000, "earnings": -1054000000},
    "2026Q2": {"revenue": 7814000000, "operatingIncome": -143000000, "earnings": -541000000},
    "2026Q3": {"revenue": 14575000000, "operatingIncome": 2791000000, "earnings": 4404000000},
  },

  microsoft: {
    // Official FY2027 Q1 release: https://www.microsoft.com/en-us/Investor/earnings/FY-2027-Q1/press-release-webcast
    "2026Q3": {
      revenue: 92279000000,
      earnings: 36629000000,
      operatingIncome: 45915000000,
      grossMargin: (62559 / 92279) * 100,
      netAssets: 470509000000,
      periodEndDate: "2026-09-30",
      reportDate: "2026-10-28",
    },
  },
  // Reported KRW statements and quarter-average FRED FX: data/sk-hynix-history.json.
  skhynix: {
  "2018Q1": {
    "revenue": 8141163290,
    "earnings": 2913826907,
    "operatingIncome": 4077116983,
    "periodEndDate": "2018-03-31",
    "grossMargin": 61.193
  },
  "2018Q2": {
    "revenue": 9605985332,
    "earnings": 4009672211,
    "operatingIncome": 5162835044,
    "periodEndDate": "2018-06-30",
    "grossMargin": 63.716
  },
  "2018Q3": {
    "revenue": 10186147923,
    "earnings": 4186161518,
    "operatingIncome": 5774262009,
    "periodEndDate": "2018-09-30",
    "grossMargin": 66.086
  },
  "2018Q4": {
    "revenue": 8819918093,
    "earnings": 3015705542,
    "operatingIncome": 3931599633,
    "periodEndDate": "2018-12-31",
    "grossMargin": 58.1
  },
  "2019Q1": {
    "revenue": 6021514029,
    "earnings": 979729582,
    "operatingIncome": 1214437939,
    "periodEndDate": "2019-03-31",
    "grossMargin": 39.569
  },
  "2019Q2": {
    "revenue": 5533130336,
    "earnings": 460522472,
    "operatingIncome": 547138431,
    "periodEndDate": "2019-06-30",
    "grossMargin": 31.262
  },
  "2019Q3": {
    "revenue": 5728272706,
    "earnings": 414606666,
    "operatingIncome": 396179703,
    "periodEndDate": "2019-09-30",
    "grossMargin": 26.554
  },
  "2019Q4": {
    "revenue": 5892623183,
    "earnings": -100379607,
    "operatingIncome": 200759213,
    "periodEndDate": "2019-12-31",
    "grossMargin": 23.863
  },
  "2020Q1": {
    "revenue": 6029283098,
    "earnings": 543548372,
    "operatingIncome": 670013402,
    "periodEndDate": "2020-03-31",
    "grossMargin": 30.449
  },
  "2020Q2": {
    "revenue": 7059948065,
    "earnings": 1036804270,
    "operatingIncome": 1597039489,
    "periodEndDate": "2020-06-30",
    "grossMargin": 38.852
  },
  "2020Q3": {
    "revenue": 6844781100,
    "earnings": 907697629,
    "operatingIncome": 1094626083,
    "periodEndDate": "2020-09-30",
    "grossMargin": 34.974
  },
  "2020Q4": {
    "revenue": 7125390383,
    "earnings": 1581432362,
    "operatingIncome": 864063157,
    "periodEndDate": "2020-12-31",
    "grossMargin": 30.517
  },
  "2021Q1": {
    "revenue": 7619238982,
    "earnings": 890735144,
    "operatingIncome": 1187646858,
    "periodEndDate": "2021-03-31",
    "grossMargin": 32.129
  },
  "2021Q2": {
    "revenue": 9205079086,
    "earnings": 1769830516,
    "operatingIncome": 2403076670,
    "periodEndDate": "2021-06-30",
    "grossMargin": 42.04
  },
  "2021Q3": {
    "revenue": 10176267369,
    "earnings": 2853951324,
    "operatingIncome": 3596137294,
    "periodEndDate": "2021-09-30",
    "grossMargin": 49.39
  },
  "2021Q4": {
    "revenue": 10459497915,
    "earnings": 2802808066,
    "operatingIncome": 3565928477,
    "periodEndDate": "2021-12-31",
    "grossMargin": 48.908
  },
  "2022Q1": {
    "revenue": 10077783159,
    "earnings": 1644132465,
    "operatingIncome": 2374346566,
    "periodEndDate": "2022-03-31",
    "grossMargin": 44.43
  },
  "2022Q2": {
    "revenue": 10957148945,
    "earnings": 2281831854,
    "operatingIncome": 3329927385,
    "periodEndDate": "2022-06-30",
    "grossMargin": 45.89
  },
  "2022Q3": {
    "revenue": 8189410946,
    "earnings": 828945287,
    "operatingIncome": 1238172639,
    "periodEndDate": "2022-09-30",
    "grossMargin": 35.2
  },
  "2022Q4": {
    "revenue": 5643789857,
    "earnings": -2752306001,
    "operatingIncome": -1406696432,
    "periodEndDate": "2022-12-31",
    "grossMargin": 0.305
  },
  "2023Q1": {
    "revenue": 3986501193,
    "earnings": -2021733322,
    "operatingIncome": -2665681032,
    "periodEndDate": "2023-03-31",
    "grossMargin": -32.34
  },
  "2023Q2": {
    "revenue": 5552960948,
    "earnings": -2273482874,
    "operatingIncome": -2190562395,
    "periodEndDate": "2023-06-30",
    "grossMargin": -16.12
  },
  "2023Q3": {
    "revenue": 6903943549,
    "earnings": -1662925766,
    "operatingIncome": -1364589041,
    "periodEndDate": "2023-09-30",
    "grossMargin": 0.71
  },
  "2023Q4": {
    "revenue": 8552814047,
    "earnings": -1026673882,
    "operatingIncome": 261780828,
    "periodEndDate": "2023-12-31",
    "grossMargin": 19.686
  },
  "2024Q1": {
    "revenue": 9348280958,
    "earnings": 1443465636,
    "operatingIncome": 2170577837,
    "periodEndDate": "2024-03-31",
    "grossMargin": 38.57
  },
  "2024Q2": {
    "revenue": 11986564379,
    "earnings": 3007198054,
    "operatingIncome": 3991227491,
    "periodEndDate": "2024-06-30",
    "grossMargin": 45.65
  },
  "2024Q3": {
    "revenue": 12964454563,
    "earnings": 4241060500,
    "operatingIncome": 5186320675,
    "periodEndDate": "2024-09-30",
    "grossMargin": 52.19
  },
  "2024Q4": {
    "revenue": 14132754741,
    "earnings": 5720066312,
    "operatingIncome": 5778923015,
    "periodEndDate": "2024-12-31",
    "grossMargin": 52.44
  },
  "2025Q1": {
    "revenue": 12148120728,
    "earnings": 5583367055,
    "operatingIncome": 5124293800,
    "periodEndDate": "2025-03-31",
    "grossMargin": 57.27
  },
  "2025Q2": {
    "revenue": 15881973469,
    "earnings": 4998651916,
    "operatingIncome": 6581439865,
    "periodEndDate": "2025-06-30",
    "grossMargin": 53.9
  },
  "2025Q3": {
    "revenue": 17627896918,
    "earnings": 9081248472,
    "operatingIncome": 8207526207,
    "periodEndDate": "2025-09-30",
    "grossMargin": 57.38
  },
  "2025Q4": {
    "revenue": 22658382328,
    "earnings": 10523451689,
    "operatingIncome": 13231672956,
    "periodEndDate": "2025-12-31",
    "grossMargin": 68.77
  },
  "2026Q1": {
    "revenue": 35874304634,
    "earnings": 27529161718,
    "operatingIncome": 25662571983,
    "periodEndDate": "2026-03-31",
    "grossMargin": 79.27,
    "reportDate": "2026-04-22"
  },
  "2026Q2": {
    "revenue": 52862256568,
    "earnings": 62595082607,
    "operatingIncome": 40348851589,
    "periodEndDate": "2026-06-30",
    "grossMargin": 83.197,
    "reportDate": "2026-07-29"
  },
  "2026Q3": {
    "revenue": 73816422627,
    "earnings": 28065558739,
    "operatingIncome": 58800133137,
    "grossMargin": 85.69757881823287,
    "netAssets": 227955823764,
    "periodEndDate": "2026-09-30",
    "reportDate": "2026-10-28"
  }
},
  meta: {
    // GAAP operating income includes litigation charges.
    // https://investor.atmeta.com/investor-news/press-release-details/2026/Meta-Reports-Second-Quarter-2026-Results/
    "2026Q2": { operatingIncome: 18_775_000_000, periodEndDate: "2026-06-30", reportDate: "2026-07-29" },
    // Meta Q3 2026 official results, released on 2026-10-21.
    // https://www.prnewswire.com/news-releases/meta-reports-third-quarter-2026-results-302915964.html
    "2026Q3": {
      revenue: 64_601_000_000,
      earnings: 9_860_000_000,
      operatingIncome: 12_988_000_000,
      grossMargin: (51_232 / 64_601) * 100,
      netAssets: 272_386_000_000,
      periodEndDate: "2026-09-30",
      reportDate: "2026-10-21",
    },
  },
  asml: {
    // Actual fiscal quarter ends from ASML US GAAP quarterly statements.
    // https://investor.asml.com/quarterly-results
    "2021Q1": { periodEndDate: "2021-04-04" },
    "2021Q2": { periodEndDate: "2021-07-04" },
    "2021Q3": { periodEndDate: "2021-10-03" },
    "2021Q4": { periodEndDate: "2021-12-31" },
    "2022Q1": { periodEndDate: "2022-04-03" },
    "2022Q2": { periodEndDate: "2022-07-03" },
    "2022Q3": { periodEndDate: "2022-10-02" },
    "2022Q4": { periodEndDate: "2022-12-31" },
    "2023Q1": { periodEndDate: "2023-04-02" },
    "2023Q2": { periodEndDate: "2023-07-02" },
    "2023Q3": { periodEndDate: "2023-10-01" },
    "2023Q4": { periodEndDate: "2023-12-31" },
    // ASML Q3 2026 US GAAP statements, pages 2 and 4, released 2026-10-14.
    // https://investor.asml.com/static-files/d310262b-d037-485d-83b5-92c93cc462f0
    // Income uses FRED DEXUSEU Q3 average 1.1505734375; equity uses 9/25 close 1.1400.
    "2026Q3": {
      revenue: 13_417_987_428,
      earnings: 5_707_304_479,
      operatingIncome: 5_951_686_278,
      grossMargin: (6_699.8 / 11_662) * 100,
      netAssets: 25_152_846_000,
      periodEndDate: "2026-09-27",
      reportDate: "2026-10-14",
    },
  },
  bankofamerica: {
    // 10-Q consolidated balance sheet, USD millions. Use period-end total equity.
    // https://investor.bankofamerica.com/regulatory-and-other-filings/select-sec-filings/content/0000070858-26-000548/0000070858-26-000548.pdf
    "2026Q3": { netAssets: 296_749_000_000 },
  },
  nvidia: {
    // FY2027 Q3 supplemental consolidated statements, SEC 8-K Exhibit 99.3.
    // https://www.sec.gov/Archives/edgar/data/1045810/000104581026000088/supplementalfinancialinfor.htm
    "2026Q4": {
      revenue: 115_844_000_000,
      earnings: 65_287_000_000,
      operatingIncome: 77_520_000_000,
      grossMargin: (86_676 / 115_844) * 100,
      netAssets: 266_666_000_000,
      periodEndDate: "2026-10-25",
      reportDate: "2026-11-17",
    },
    // Earlier NVDA quarters use actual fiscal ends in historical-corrections.json.
  },
  alphabet: {
    // Official FY2026 Q3 release: https://www.sec.gov/Archives/edgar/data/1652044/000165204426000080/googexhibit991q32026.htm
    "2026Q3": {
      revenue: 127577000000,
      earnings: 26468000000,
      operatingIncome: 40576000000,
      grossMargin: (76158 / 127577) * 100,
      netAssets: 677549000000,
      periodEndDate: "2026-09-30",
      reportDate: "2026-10-28",
    },
    // Google 2005-2014 Forms 10-Q/10-K and quarterly earnings tables.
    // These are reported quarterly values, replacing the former annual-total / 4 placeholders.
    "2005Q1": { revenue: 1_256_516_000, earnings: 369_193_000 },
    "2005Q2": { revenue: 1_384_495_000, earnings: 342_814_000 },
    "2005Q3": { revenue: 1_578_456_000, earnings: 381_182_000 },
    "2005Q4": { revenue: 1_919_093_000, earnings: 372_208_000 },
    "2006Q1": { revenue: 2_253_755_000, earnings: 592_291_000 },
    "2006Q2": { revenue: 2_455_991_000, earnings: 721_077_000 },
    "2006Q3": { revenue: 2_689_673_000, earnings: 733_361_000 },
    "2006Q4": { revenue: 3_205_498_000, earnings: 1_030_717_000 },
    "2007Q1": { revenue: 3_663_971_000, earnings: 1_002_162_000 },
    "2007Q2": { revenue: 3_871_985_000, earnings: 925_120_000 },
    "2007Q3": { revenue: 4_231_351_000, earnings: 1_069_989_000 },
    "2007Q4": { revenue: 4_826_679_000, earnings: 1_206_449_000 },
    "2008Q1": { revenue: 5_186_043_000, earnings: 1_307_086_000 },
    "2008Q2": { revenue: 5_367_212_000, earnings: 1_247_391_000 },
    "2008Q3": { revenue: 5_541_391_000, earnings: 1_289_938_000 },
    "2008Q4": { revenue: 5_700_904_000, earnings: 382_443_000 },
    "2009Q1": { revenue: 5_508_990_000, earnings: 1_422_828_000 },
    "2009Q2": { revenue: 5_522_897_000, earnings: 1_484_545_000 },
    "2009Q3": { revenue: 5_944_851_000, earnings: 1_638_975_000 },
    "2009Q4": { revenue: 6_673_825_000, earnings: 1_974_100_000 },
    "2010Q1": { revenue: 6_775_000_000, earnings: 1_955_000_000 },
    "2010Q2": { revenue: 6_820_000_000, earnings: 1_840_000_000 },
    "2010Q3": { revenue: 7_286_000_000, earnings: 2_167_000_000 },
    "2010Q4": { revenue: 8_440_000_000, earnings: 2_543_000_000 },
    "2011Q1": { revenue: 8_575_000_000, earnings: 1_798_000_000 },
    "2011Q2": { revenue: 9_026_000_000, earnings: 2_505_000_000 },
    "2011Q3": { revenue: 9_720_000_000, earnings: 2_729_000_000 },
    "2011Q4": { revenue: 10_584_000_000, earnings: 2_705_000_000 },
    "2012Q1": { revenue: 10_645_000_000, earnings: 2_890_000_000 },
    // Revenue follows the later SEC recast that excludes discontinued Motorola Home operations.
    "2012Q2": { revenue: 10_964_000_000, earnings: 2_785_000_000 },
    "2012Q3": { revenue: 11_525_000_000, earnings: 2_176_000_000 },
    "2012Q4": { revenue: 12_905_000_000, earnings: 2_886_000_000 },
    "2013Q1": { revenue: 12_951_000_000, earnings: 3_346_000_000 },
    "2013Q2": { revenue: 13_107_000_000, earnings: 3_228_000_000 },
    "2013Q3": { revenue: 13_754_000_000, earnings: 2_970_000_000 },
    "2013Q4": { revenue: 15_707_000_000, earnings: 3_376_000_000 },
    "2014Q1": { revenue: 15_420_000_000, earnings: 3_452_000_000 },
    "2014Q2": { revenue: 15_955_000_000, earnings: 3_422_000_000 },
    // Alphabet Q2 2026 EX-99.1 earnings release, filed 2026-07-22.
    "2026Q2": {
      revenue: 119_796_000_000,
      earnings: 112_193_000_000,
      grossMargin: (73_853 / 119_796) * 100,
      netAssets: 640_480_000_000,
      periodEndDate: "2026-06-30",
      reportDate: "2026-07-22",
    },
  },
  tsla: {
    // Tesla Q3 2026 official results, released on 2026-10-21.
    // https://assets-ir.tesla.com/tesla-contents/IR/TSLA-Q3-2026-Update.pdf
    "2026Q3": {
      revenue: 28_046_000_000,
      earnings: 787_000_000,
      operatingIncome: 718_000_000,
      grossMargin: (5_494 / 28_046) * 100,
      netAssets: 89_835_000_000,
      periodEndDate: "2026-09-30",
      reportDate: "2026-10-21",
    },
    // Tesla Q2 2026 shareholder update, released 2026-07-22.
    "2026Q2": {
      revenue: 28_236_000_000,
      earnings: 1_114_000_000,
      grossMargin: (4_751 / 28_236) * 100,
      netAssets: 87_465_000_000,
      periodEndDate: "2026-06-30",
      reportDate: "2026-07-22",
    },
  },
  visa: {
    // Visa FY2026 Q3 earnings release, furnished on Form 8-K on 2026-07-28.
    "2026Q2": {
      revenue: 11_633_000_000,
      earnings: 5_628_000_000,
      grossMargin: (11_353 / 11_633) * 100,
      netAssets: 35_178_000_000,
      periodEndDate: "2026-06-30",
      reportDate: "2026-07-28",
    },
  },
  palantir: {
    // The Q3 earnings release was furnished on November 2.
    // https://www.sec.gov/Archives/edgar/data/1321655/000132165526000045/pltr-20261102.htm
    "2026Q3": { periodEndDate: "2026-09-30", reportDate: "2026-11-02" },
    // Palantir Q2 2026 earnings release, furnished on Form 8-K on 2026-08-03.
    "2026Q2": {
      revenue: 1_935_464_000,
      earnings: 1_061_890_000,
      operatingIncome: 912_004_000,
      grossMargin: (1_638_594 / 1_935_464) * 100,
      netAssets: 9_774_194_000,
      periodEndDate: "2026-06-30",
      reportDate: "2026-08-03",
    },
  },
  coreweave: {
    // CoreWeave Q2 2026 earnings release, published on 2026-08-11.
    "2026Q2": {
      revenue: 2_575_000_000,
      earnings: -626_000_000,
      operatingIncome: -49_000_000,
      grossMargin: ((2_575 - 879) / 2_575) * 100,
      netAssets: 5_024_000_000,
      periodEndDate: "2026-06-30",
      reportDate: "2026-08-11",
    },
  },
  nebius: {
    // Nebius Q3 2026 earnings release, published on 2026-11-12.
    // https://nebius.com/newsroom/nebius-reports-third-quarter-2026-financial-results
    "2026Q3": {
      revenue: 980_800_000,
      earnings: -37_500_000,
      operatingIncome: 50_400_000,
      grossMargin: ((980.8 - 219.7) / 980.8) * 100,
      netAssets: 12_299_200_000,
      periodEndDate: "2026-09-30",
      reportDate: "2026-11-12",
    },
    // Nebius Q2 2026 earnings release, published on 2026-08-12.
    "2026Q2": {
      revenue: 582_300_000,
      earnings: -190_400_000,
      operatingIncome: -175_900_000,
      grossMargin: ((582.3 - 133.6) / 582.3) * 100,
      netAssets: 10_340_500_000,
      periodEndDate: "2026-06-30",
      reportDate: "2026-08-12",
    },
  },
  chronoscale: {
    // Applied Digital Cloud (ChronoScale predecessor) quarterly results.
    // Sources: APLD FY2025 10-K, FY2025/FY2026 10-Q segment and discontinued-operation tables,
    // plus the ChronoScale DEF 14C carve-out financial statements.
    // APLD comparative Aug./Nov. 2025 and Feb. 2026 Cloud Services operating results:
    // https://www.sec.gov/Archives/edgar/data/1144879/000114487926000006/apld-20251130.htm
    // https://www.sec.gov/Archives/edgar/data/1144879/000114487926000030/apld-20260228.htm
    "2024Q3": {
      revenue: 25_855_000,
      earnings: -20_159_000,
      grossMargin: ((25_855 - 38_317) / 25_855) * 100,
      periodEndDate: "2024-08-31",
      reportDate: "2024-10-09",
      operatingIncome: -15_810_000,
    },
    "2024Q4": {
      revenue: 27_705_000,
      earnings: -10_363_000,
      grossMargin: ((27_705 - 29_700) / 27_705) * 100,
      periodEndDate: "2024-11-30",
      reportDate: "2025-01-14",
      operatingIncome: -5_810_000,
    },
    "2025Q1": {
      revenue: 17_754_000,
      earnings: -14_849_000,
      grossMargin: ((17_754 - 23_342) / 17_754) * 100,
      periodEndDate: "2025-02-28",
      reportDate: "2025-04-14",
      operatingIncome: -10_308_000,
    },
    "2025Q2": {
      revenue: 13_063_000,
      earnings: -27_358_000,
      grossMargin: ((13_063 - 23_949) / 13_063) * 100,
      netAssets: 76_152_000,
      periodEndDate: "2025-05-31",
      reportDate: "2025-07-30",
      operatingIncome: -23_402_000,
    },
    "2025Q3": {
      revenue: 16_718_000,
      earnings: 9_321_000,
      grossMargin: ((16_718 - 3_365) / 16_718) * 100,
      periodEndDate: "2025-08-31",
      reportDate: "2025-10-09",
      operatingIncome: 12_531_000,
    },
    "2025Q4": {
      revenue: 18_402_000,
      earnings: 12_113_000,
      grossMargin: ((18_402 - 3_044) / 18_402) * 100,
      netAssets: 98_481_000,
      periodEndDate: "2025-11-30",
      reportDate: "2026-01-08",
      operatingIncome: 14_742_000,
    },
    "2026Q1": {
      revenue: 18_087_000,
      earnings: -54_252_000,
      grossMargin: ((18_087 - 6_282) / 18_087) * 100,
      periodEndDate: "2026-02-28",
      reportDate: "2026-04-08",
      operatingIncome: -52_194_000,
    },
    // APLD discloses the May 2026 quarter's Cloud revenue and operating loss.
    // https://www.sec.gov/Archives/edgar/data/1144879/000114487926000044/apldq426earningsreleaseasf.htm
    // Continuing net loss bridges the CHRN audited FY2026 total less the first three periods.
    // https://www.sec.gov/Archives/edgar/data/1549084/000162828026058018/chrn-20260531.htm
    "2026Q2": {
      revenue: 18_396_000,
      earnings: (-49_300 - (9_321 + 12_113 - 54_252)) * 1000,
      operatingIncome: -12_118_000,
      netAssets: 180_025_000,
      periodEndDate: "2026-05-31",
      reportDate: "2026-08-19",
    },
    // https://www.sec.gov/Archives/edgar/data/1549084/000162828026065876/chrn-20260831.htm
    "2026Q3": { operatingIncome: -24_887_000, periodEndDate: "2026-08-31", reportDate: "2026-10-15" },
  },
  sharonai: {
    // SHAZ FY2025 Form 10-K and Q1 2026 Form 10-Q. Q2 is the annual total less
    // the three other disclosed quarters; gross profit follows the same reconciliation.
    "2025Q1": {
      revenue: 325_092,
      earnings: -1_432_580,
      grossMargin: (11_710 / 325_092) * 100,
      netAssets: 28_831_564,
      periodEndDate: "2025-03-31",
      reportDate: "2026-03-31",
    },
    "2025Q2": {
      revenue: 376_985,
      earnings: -2_576_369,
      grossMargin: (-21_281 / 376_985) * 100,
      periodEndDate: "2025-06-30",
      reportDate: "2026-03-31",
    },
    "2025Q3": {
      revenue: 506_747,
      earnings: -1_627_660,
      grossMargin: (134_969 / 506_747) * 100,
      netAssets: -73_407,
      periodEndDate: "2025-09-30",
      reportDate: "2026-03-31",
    },
    "2025Q4": {
      revenue: 357_807,
      earnings: -33_987_300,
      grossMargin: (-24_591 / 357_807) * 100,
      netAssets: -10_148_257,
      periodEndDate: "2025-12-31",
      reportDate: "2026-03-31",
    },
    "2026Q1": {
      revenue: 294_014,
      earnings: -19_915_764,
      grossMargin: (-231_802 / 294_014) * 100,
      netAssets: 88_630_821,
      periodEndDate: "2026-03-31",
      reportDate: "2026-05-15",
    },
  },
  apple: {
    // Fiscal 2023 Q3 and Q4 were shifted by the provider's first-of-month dates.
    // https://www.apple.com/newsroom/pdfs/fy2023-q3/FY23_Q3_Consolidated_Financial_Statements.pdf
    // https://www.apple.com/newsroom/pdfs/fy2023-q4/FY23_Q4_Consolidated_Financial_Statements.pdf
    "2023Q2": {
      revenue: 81_797_000_000, earnings: 19_881_000_000, operatingIncome: 22_998_000_000,
      grossMargin: (36_413 / 81_797) * 100, netAssets: 60_274_000_000,
      periodEndDate: "2023-07-01", reportDate: "2023-08-04",
    },
    "2023Q3": {
      revenue: 89_498_000_000, earnings: 22_956_000_000, operatingIncome: 26_969_000_000,
      grossMargin: (40_427 / 89_498) * 100, netAssets: 62_146_000_000,
      periodEndDate: "2023-09-30", reportDate: "2023-11-03",
    },
    // FY2004 Form 10-K, Note 13 selected quarterly financial information.
    "2004Q3": { earnings: 106_000_000, grossMargin: (634 / 2_350) * 100 },
    // Apple FY2026 Q3 earnings release, furnished on Form 8-K on 2026-07-30.
    "2026Q2": {
      revenue: 109_417_000_000,
      earnings: 29_789_000_000,
      operatingIncome: 35_695_000_000,
      grossMargin: (54_770 / 109_417) * 100,
      netAssets: 107_520_000_000,
      periodEndDate: "2026-06-27",
      reportDate: "2026-07-30",
    },
  },
  amazon: {
    // FY2004 Form 10-K, Note 14 quarterly results.
    "2004Q4": {
      revenue: 2_540_959_000,
      earnings: 346_688_000,
      grossMargin: (544_466 / 2_540_959) * 100,
    },
    // Reported comparative operating income in the Q3 2026 release.
    // https://ir.aboutamazon.com/news-release/news-release-details/2026/Amazon-com-Announces-Third-Quarter-Results/default.aspx
    "2025Q3": { operatingIncome: 17_422_000_000 },
    "2025Q4": { operatingIncome: 24_977_000_000 },
    // Amazon Q2 2026 earnings release, furnished on Form 8-K on 2026-07-30.
    "2026Q2": {
      revenue: 200_606_000_000,
      earnings: 62_647_000_000,
      operatingIncome: 27_461_000_000,
      grossMargin: ((200_606 - 95_778) / 200_606) * 100,
      netAssets: 551_620_000_000,
      periodEndDate: "2026-06-30",
      reportDate: "2026-07-30",
    },
    // Amazon Q3 2026 official earnings release, published on 2026-10-29.
    // https://ir.aboutamazon.com/news-release/news-release-details/2026/Amazon-com-Announces-Third-Quarter-Results/default.aspx
    "2026Q3": {
      revenue: 201_944_000_000,
      earnings: 20_685_000_000,
      operatingIncome: 28_076_000_000,
      grossMargin: ((201_944 - 94_573) / 201_944) * 100,
      netAssets: 613_601_000_000,
      periodEndDate: "2026-09-30",
      reportDate: "2026-10-29",
    },
  },
  tsmc: {
    // TSMC 3Q26 statements, released 2026-10-15. USD income uses the quarterly
    // average rate; equity uses the closing rate. Net income is attributable to the parent.
    // https://investor.tsmc.com/english/encrypt/files/encrypt_file/qr/phase4_reports/2026-10/e18db1d00f041c8d37a90dedbcb150518d8277d9/FS.pdf
    "2026Q3": {
      revenue: 46_720_000_000,
      earnings: 23_858_000_000,
      operatingIncome: 27_403_000_000,
      grossMargin: 66.4,
      netAssets: 219_507_000_000,
      periodEndDate: "2026-09-30",
      reportDate: "2026-10-15",
    },
    // TSMC 2004Q4 Form 6-K; TWD values converted at the FRED quarter-average rate.
    "2004Q4": {
      revenue: Math.round((63.87 / 31.378) * 1e9),
      earnings: Math.round((22.18 / 31.378) * 1e9),
      grossMargin: 42.5,
    },
    // TSMC 2Q26 consolidated financial statements, released 2026-07-16.
    "2026Q2": {
      revenue: 40_201_000_000,
      earnings: 22_359_000_000,
      grossMargin: 67.7,
      netAssets: 201_533_000_000,
      periodEndDate: "2026-06-30",
      reportDate: "2026-07-16",
    },
  },
  walmart: {
    // FY2005 Form 10-K exhibit 13, quarter ended January 31, 2005.
    "2005Q1": {
      earnings: 3_164_000_000,
      grossMargin: ((82_216 - 63_723) / 82_216) * 100,
    },
  },
  jpmorgan: {
    // FY2004 Form 10-K selected quarterly financial data.
    "2004Q2": { earnings: -548_000_000 },
    "2004Q3": { earnings: 1_418_000_000 },
    "2004Q4": { earnings: 1_666_000_000 },
  },
  lilly: {
    // FY2004 annual report selected quarterly data.
    "2004Q4": { earnings: -2_400_000, grossMargin: ((3_644.3 - 865.7) / 3_644.3) * 100 },
  },
  ibm: {
    // IBM 2004-2007 annual reports, Selected Quarterly Data (USD millions).
    "2004Q2": { earnings: 1_988_000_000, grossMargin: (8_525 / 23_098) * 100 },
    "2004Q3": { earnings: 1_800_000_000, grossMargin: (8_646 / 23_349) * 100 },
    "2004Q4": { earnings: 3_040_000_000, grossMargin: (10_852 / 27_671) * 100 },
    "2005Q1": { earnings: 1_402_000_000, grossMargin: (8_254 / 22_908) * 100 },
    "2005Q2": { earnings: 1_829_000_000, grossMargin: (8_775 / 22_270) * 100 },
    "2005Q3": { earnings: 1_516_000_000, grossMargin: (8_738 / 21_529) * 100 },
    "2005Q4": { earnings: 3_187_000_000, grossMargin: (10_765 / 24_427) * 100 },
    "2006Q1": { earnings: 1_708_000_000, grossMargin: (8_088 / 20_659) * 100 },
    "2006Q2": { earnings: 2_022_000_000, grossMargin: (9_014 / 21_890) * 100 },
    "2006Q3": { earnings: 2_222_000_000, grossMargin: (9_492 / 22_617) * 100 },
    "2006Q4": { earnings: 3_541_000_000, grossMargin: (11_701 / 26_257) * 100 },
    "2007Q1": { earnings: 1_844_000_000, grossMargin: (8_866 / 22_029) * 100 },
    "2007Q2": { earnings: 2_260_000_000, grossMargin: (9_938 / 23_772) * 100 },
    "2007Q3": { earnings: 2_361_000_000, grossMargin: (9_956 / 24_119) * 100 },
    "2007Q4": { earnings: 3_952_000_000, grossMargin: (12_970 / 28_866) * 100 },
    // IBM 2010/2011 annual reports and fourth-quarter earnings releases (USD).
    // These quarter values bridge SEC CompanyFacts gaps in the fiscal Q4 facts.
    "2010Q4": { revenue: 29_018_000_000, earnings: 5_257_000_000, grossMargin: 49.0 },
    "2011Q4": { revenue: 29_486_000_000, earnings: 5_489_000_000, grossMargin: 49.9 },
    // IBM fourth-quarter 2021 earnings release, continuing-operations basis.
    "2021Q4": { revenue: 16_695_000_000, grossMargin: 56.9 },
  },
  servicenow: {
    // ServiceNow Q3 2026 GAAP earnings release, released 2026-10-28.
    // https://investor.servicenow.com/news/news-details/2026/ServiceNow-Reports-Third-Quarter-2026-Financial-Results/default.aspx
    "2026Q3": {
      revenue: 4_106_000_000,
      earnings: 277_000_000,
      operatingIncome: 385_000_000,
      grossMargin: (2_895 / 4_106) * 100,
      netAssets: 13_096_000_000,
      periodEndDate: "2026-09-30",
      reportDate: "2026-10-28",
    },
    // ServiceNow FY2012 Form 10-K quarterly results table (USD thousands).
    "2011Q1": { revenue: 25_212_000, earnings: 2_991_000, grossMargin: (15_998 / 25_212) * 100 },
    "2011Q4": { revenue: 39_178_000, earnings: -6_805_000, grossMargin: (23_187 / 39_178) * 100 },
    // ServiceNow Q2 2026 earnings release, released 2026-07-22.
    "2026Q2": {
      revenue: 3_987_000_000,
      earnings: 298_000_000,
      grossMargin: (2_818 / 3_987) * 100,
      netAssets: 12_516_000_000,
      periodEndDate: "2026-06-30",
      reportDate: "2026-07-22",
    },
  },
  salesforce: {
    // Salesforce FY2005-FY2008 Forms 10-K, selected quarterly data (USD thousands).
    "2004Q2": { revenue: 34_839_000, earnings: 437_000, grossMargin: (28_476 / 34_839) * 100 },
    "2004Q3": { revenue: 40_581_000, earnings: 1_170_000, grossMargin: (32_399 / 40_581) * 100 },
    "2004Q4": { revenue: 46_361_000, earnings: 2_153_000, grossMargin: (37_456 / 46_361) * 100 },
    "2005Q1": { revenue: 54_594_000, earnings: 3_586_000, grossMargin: (44_590 / 54_594) * 100 },
    "2005Q2": { revenue: 64_177_000, earnings: 4_380_000, grossMargin: (52_212 / 64_177) * 100 },
    "2005Q3": { revenue: 71_943_000, earnings: 5_040_000, grossMargin: (55_706 / 71_943) * 100 },
    "2005Q4": { revenue: 82_673_000, earnings: 13_097_000, grossMargin: (63_089 / 82_673) * 100 },
    "2006Q1": { revenue: 91_064_000, earnings: 5_957_000, grossMargin: (69_724 / 91_064) * 100 },
    "2006Q2": { revenue: 104_686_000, earnings: -229_000, grossMargin: (80_126 / 104_686) * 100 },
    "2006Q3": { revenue: 118_137_000, earnings: -145_000, grossMargin: (89_006 / 118_137) * 100 },
    "2006Q4": { revenue: 130_053_000, earnings: 339_000, grossMargin: (98_693 / 130_053) * 100 },
    "2007Q1": { revenue: 144_222_000, earnings: 516_000, grossMargin: (110_383 / 144_222) * 100 },
    "2007Q2": { revenue: 162_412_000, earnings: 730_000, grossMargin: (123_245 / 162_412) * 100 },
    "2007Q3": { revenue: 176_579_000, earnings: 3_735_000, grossMargin: (135_167 / 176_579) * 100 },
    "2007Q4": { revenue: 192_803_000, earnings: 6_512_000, grossMargin: (148_522 / 192_803) * 100 },
    "2008Q1": { revenue: 216_906_000, earnings: 7_379_000, grossMargin: (170_175 / 216_906) * 100 },
  },
  sap: {
    // SAP Q2 2009 interim report: IFRS equity attributable to shareholders
    // was EUR 7.269bn; converted at the FRED Q2 2009 average EUR/USD rate.
    "2009Q2": { netAssets: 9_747_292_860 },
  },
  adobe: {
    // Adobe official Q4 releases and annual statements (USD thousands).
    "2004Q4": { revenue: 429_502_000, earnings: 113_501_000, grossMargin: (400_130 / 429_502) * 100 },
    "2005Q4": { revenue: 510_371_000, earnings: 156_251_000, grossMargin: (479_676 / 510_371) * 100 },
    "2006Q4": { revenue: 682_175_000, earnings: 181_855_000, grossMargin: (602_550 / 682_175) * 100 },
    "2007Q4": { revenue: 911_211_000, earnings: 222_208_000, grossMargin: (812_615 / 911_211) * 100 },
  },
  avgo: {
    // Broadcom FY2026 Q3 earnings release, published on 2026-09-02.
    "2026Q3": {
      revenue: 29_591_000_000,
      earnings: 13_088_000_000,
      operatingIncome: 15_955_000_000,
      grossMargin: (20_456 / 29_591) * 100,
      netAssets: 99_690_000_000,
      periodEndDate: "2026-08-02",
      reportDate: "2026-09-02",
    },
    // Avago FY2009 Q4 official results: GAAP net income was $72 million for
    // the quarter ended Nov. 1, 2009 (reported Dec. 3, 2009).
    "2009Q4": {
      earnings: 72_000_000,
      periodEndDate: "2009-11-01",
      reportDate: "2009-12-03",
    },
    "2014Q3": { revenue: 1_269_000_000 },
    "2015Q2": { revenue: 1_614_000_000 },
    "2015Q3": { revenue: 1_735_000_000 },
  },
  exxon: {
    // Original Forms 10-K/10-Q. Subsequent comparative filings postdate these releases.
    // https://investor.exxonmobil.com/earnings/financial-results
    "2024Q4": { reportDate: "2025-02-19" },
    "2025Q1": { reportDate: "2025-05-05" },
    "2025Q2": { reportDate: "2025-08-04" },
    "2025Q3": { reportDate: "2025-11-03" },
    "2025Q4": { reportDate: "2026-02-18" },
    "2026Q1": { reportDate: "2026-05-04" },
    "2005Q1": { revenue: 79_475_000_000 },
    "2005Q2": { revenue: 86_622_000_000 },
    "2005Q3": { revenue: 96_731_000_000 },
    "2005Q4": { revenue: 96_127_000_000 },
    "2006Q1": { revenue: 86_317_000_000 },
    "2006Q2": { revenue: 96_024_000_000 },
    "2006Q3": { revenue: 96_268_000_000 },
    "2006Q4": { revenue: 86_858_000_000 },
    "2007Q1": { revenue: 84_174_000_000 },
    "2007Q2": { revenue: 95_059_000_000 },
    "2007Q3": { revenue: 99_130_000_000 },
    "2007Q4": { revenue: 111_965_000_000 },
    "2008Q1": { revenue: 113_223_000_000 },
  },
  jnj: {
    // Actual fiscal quarter ends from the corresponding Forms 10-Q and 10-K.
    // https://www.sec.gov/edgar/browse/?CIK=200406
    "2021Q1": { periodEndDate: "2021-04-04" },
    "2021Q2": { periodEndDate: "2021-07-04" },
    "2021Q3": { periodEndDate: "2021-10-03" },
    "2021Q4": { periodEndDate: "2022-01-02" },
    "2022Q1": { periodEndDate: "2022-04-03" },
    "2022Q2": { periodEndDate: "2022-07-03" },
    "2022Q3": { periodEndDate: "2022-10-02" },
    "2022Q4": { periodEndDate: "2023-01-01" },
    "2023Q1": { periodEndDate: "2023-04-02" },
    "2023Q2": { periodEndDate: "2023-07-02" },
    "2023Q3": { periodEndDate: "2023-10-01" },
    "2023Q4": { periodEndDate: "2023-12-31" },
    // FY2004 annual report selected quarterly financial data.
    "2004Q4": { revenue: 12_752_000_000, earnings: 1_217_000_000, grossMargin: (9_046 / 12_752) * 100 },
    "2005Q4": { revenue: 12_610_000_000, earnings: 2_183_000_000 },
  },
  // Historical net-income backfills below are sourced from company SEC annual-report
  // "Selected/Supplementary/Quarterly Financial Data" tables. Values are reported
  // in millions unless Costco reports in thousands; all values here are USD.
  micron: {
    // Micron FY2027 Q1, USD, quarter ended December 3 (calendar 2026Q4).
    // https://www.sec.gov/Archives/edgar/data/723125/000072312526000042/a2027q1ex991-pressrelease.htm
    "2026Q4": {
      revenue: 63_613_000_000,
      earnings: 47_211_000_000,
      operatingIncome: 52_763_000_000,
      grossMargin: (55_165 / 63_613) * 100,
      netAssets: 184_197_000_000,
      periodEndDate: "2026-12-03",
      reportDate: "2026-12-17",
    },
    // FY2026 Q4 official earnings release, published 2026-09-30; calendar 2026Q3.
    // https://investors.micron.com/news/press-release/2026/Micron-Technology-Inc--Reports-Record-Fiscal-Fourth-Quarter-and-Full-Year-2026-Results/default.aspx
    // GAAP amounts in USD; gross margin uses reported gross profit, not rounded 86.8%.
    "2026Q3": {
      revenue: 54_229_000_000,
      earnings: 37_701_000_000,
      operatingIncome: 43_751_000_000,
      grossMargin: (47_047 / 54_229) * 100,
      netAssets: 138_378_000_000,
      periodEndDate: "2026-09-03",
      reportDate: "2026-09-30",
    },
    // FY2005/FY2007-FY2009 Form 10-K quarterly financial information.
    "2004Q3": { revenue: 1_189_200_000, earnings: 93_500_000, grossMargin: (392.6 / 1_189.2) * 100 },
    "2005Q3": { earnings: 43_100_000 },
    "2007Q3": { earnings: -158_000_000 },
    "2007Q4": { earnings: -262_000_000 },
    "2008Q3": { earnings: -344_000_000 },
    "2009Q3": { earnings: -88_000_000 },
  },
  oracle: {
    // FY2027 Q1 earnings release, published 2026-09-10; calendar 2026Q3.
    // https://investor.oracle.com/investor-news/news-details/2026/Oracle-Announces-Q1-Results-Driven-by-Triple-Digit-Growth-in-Cloud-Infrastructure-Revenues/default.aspx
    // GAAP net income before $81m preferred dividends (common-shareholder income: $4.679bn).
    // Gross profit deducts cloud/software, hardware and services costs of $7.733bn.
    "2026Q3": {
      revenue: 19_345_000_000,
      earnings: 4_760_000_000,
      operatingIncome: 6_728_000_000,
      grossMargin: (11_612 / 19_345) * 100,
      netAssets: 67_196_000_000,
      periodEndDate: "2026-08-31",
      reportDate: "2026-09-10",
    },
    // FY2026 Q4 earnings release, three months ended May 31, 2026.
    "2026Q2": {
      revenue: 19_184_000_000,
      earnings: 4_304_000_000,
      grossMargin: 65.22623019182652,
      netAssets: 43_056_000_000,
      reportDate: "2026-06-10",
    },
    // FY2009-FY2011 Form 10-K selected quarterly financial data.
    "2008Q3": { earnings: 1_077_000_000 },
    "2008Q4": { earnings: 1_296_000_000 },
    "2009Q1": { earnings: 1_329_000_000 },
    "2009Q2": { earnings: 1_891_000_000 },
    "2009Q3": { earnings: 1_124_000_000 },
    "2009Q4": { earnings: 1_458_000_000 },
    "2010Q1": { earnings: 1_189_000_000 },
    "2010Q2": { earnings: 2_364_000_000 },
    "2010Q3": { earnings: 1_352_000_000 },
    "2010Q4": { earnings: 1_870_000_000 },
    "2011Q1": { earnings: 2_116_000_000 },
    "2011Q2": { earnings: 3_209_000_000 },
  },
  amd: {
    // GAAP consolidated statements; USD, published 2026-11-03.
    // https://newsroom.amd.com/news/amd-reports-third-quarter-2026-earnings/
    "2026Q3": {
      revenue: 13_377_000_000,
      earnings: 2_428_000_000,
      operatingIncome: 2_832_000_000,
      grossMargin: (7_210 / 13_377) * 100,
      netAssets: 68_389_000_000,
      periodEndDate: "2026-09-26",
      reportDate: "2026-11-03",
    },
    // AMD Q2 2026 earnings release, published on 2026-08-04.
    "2026Q2": {
      revenue: 11_536_000_000,
      earnings: 2_297_000_000,
      operatingIncome: 1_990_000_000,
      grossMargin: (6_203 / 11_536) * 100,
      netAssets: 67_224_000_000,
      periodEndDate: "2026-06-27",
      reportDate: "2026-08-04",
    },
    // FY2005/FY2007 Form 10-K selected quarterly financial data.
    "2004Q4": { earnings: -30_000_000, grossMargin: 41.0 },
    "2005Q4": { earnings: 95_588_000 },
    "2007Q4": { earnings: -1_772_000_000 },
  },
  costco: {
    // FY2005/FY2007 Form 10-K quarterly financial data.
    "2004Q2": { grossMargin: ((10_897_239 - 9_540_312) / 10_897_239) * 100 },
    "2004Q3": { earnings: 296_768_000, grossMargin: ((15_139_301 - 13_229_605) / 15_139_301) * 100 },
    "2005Q3": { earnings: 354_699_000 },
    "2007Q3": { earnings: 372_422_000 },
  },
  caterpillar: {
    // FY2005 Form 10-K annual-report quarterly profit table.
    "2004Q2": { revenue: 7_564_000_000, earnings: 566_000_000, grossMargin: (1_559 / 7_564) * 100 },
    "2004Q3": { revenue: 7_649_000_000, earnings: 498_000_000, grossMargin: (1_447 / 7_649) * 100 },
    "2004Q4": { revenue: 8_571_000_000, earnings: 551_000_000, grossMargin: (1_591 / 8_571) * 100 },
    "2005Q4": { earnings: 846_000_000 },
  },
  cisco: {
    // FY2005-FY2007 Form 10-K exhibit 13 supplementary financial data.
    "2004Q3": { earnings: 1_380_000_000, grossMargin: (4_055 / 5_926) * 100 },
    "2005Q3": { earnings: 1_540_000_000 },
    "2006Q3": { earnings: 1_544_000_000 },
    "2007Q3": { earnings: 1_930_000_000 },
  },
  netflix: {
    // FY2004 Form 10-K selected quarterly financial data.
    "2004Q3": { earnings: 18_925_000 },
    "2004Q4": { revenue: 143_893_000, earnings: 5_569_000, grossMargin: (65_451 / 143_893) * 100 },
    "2005Q1": { revenue: 152_446_000 },
    "2005Q2": { revenue: 164_027_000 },
    "2005Q3": { revenue: 172_740_000 },
    "2005Q4": { revenue: 193_000_000 },
    "2007Q1": { revenue: 305_320_000 },
    "2007Q2": { revenue: 303_693_000 },
    "2007Q3": { revenue: 293_972_000 },
    "2007Q4": { revenue: 302_355_000 },
  },
};
// ASML's older 6-K packages contain several tables with labels that normalize to
// "net income".  The generic historical parser can therefore select an equity-
// method or other auxiliary row instead of the consolidated statement.  Keep the
// affected period on ASML's official US GAAP quarterly-summary basis (EUR).
// Sources: ASML quarterly press releases for Q4 2016 through Q4 2020.
// Keep 2018Q4 and 2019Q2 gross profit at the precision already published in
// data/historical-sec-backfill.json instead of rounding to whole EUR millions.
export const EUR_HISTORICAL_OVERRIDES = {
  asml: {
    "2016Q4": { revenue: 1_907_000_000, grossProfit: 901_000_000, netIncome: 524_000_000 },
    "2017Q1": { revenue: 1_944_000_000, grossProfit: 925_000_000, netIncome: 452_000_000 },
    "2017Q2": { revenue: 2_101_000_000, grossProfit: 946_000_000, netIncome: 466_000_000 },
    "2017Q3": { revenue: 2_447_000_000, grossProfit: 1_050_000_000, netIncome: 557_000_000 },
    "2017Q4": { revenue: 2_561_000_000, grossProfit: 1_156_000_000, netIncome: 644_000_000 },
    "2018Q1": { revenue: 2_285_000_000, grossProfit: 1_113_000_000, netIncome: 540_000_000 },
    "2018Q2": { revenue: 2_740_000_000, grossProfit: 1_187_000_000, netIncome: 584_000_000 },
    "2018Q3": { revenue: 2_776_000_000, grossProfit: 1_336_000_000, netIncome: 680_000_000 },
    "2018Q4": { revenue: 3_143_000_000, grossProfit: 1_392_900_000, netIncome: 788_000_000 },
    "2019Q1": { revenue: 2_229_000_000, grossProfit: 928_000_000, netIncome: 355_000_000 },
    "2019Q2": { revenue: 2_568_000_000, grossProfit: 1_105_200_000, netIncome: 476_000_000 },
    "2019Q3": { revenue: 2_987_000_000, grossProfit: 1_307_000_000, netIncome: 627_000_000 },
    "2019Q4": { revenue: 4_036_000_000, grossProfit: 1_940_000_000, netIncome: 1_134_000_000 },
    "2020Q1": { revenue: 2_441_000_000, grossProfit: 1_101_000_000, netIncome: 391_000_000 },
    "2020Q2": { revenue: 3_326_000_000, grossProfit: 1_603_000_000, netIncome: 751_000_000 },
    "2020Q3": { revenue: 3_958_000_000, grossProfit: 1_881_000_000, netIncome: 1_062_000_000 },
    "2020Q4": { revenue: 4_254_000_000, grossProfit: 2_212_000_000, netIncome: 1_351_000_000 },
  },
};

const COMPANY_OFFICIAL_HISTORICAL_BACKFILL_PERIODS = {
  // These ASML rows are pinned to the official quarterly US GAAP summaries in
  // data/historical-sec-backfill.json. Reapply them after live SEC/HTML sources
  // so ambiguous auxiliary "net income" rows cannot overwrite the correction.
  asml: new Set(Object.keys(EUR_HISTORICAL_OVERRIDES.asml)),
  // Mastercard's 2004 Form 10-K has the only audited quarterly summary for
  // the pre-IPO 2004Q2/Q4 periods, which are needed for 2005 year-over-year growth.
  mastercard: new Set(["2004Q2", "2004Q4"]),
  // Quarterly summaries in the issuers' SEC annual filings provide the missing
  // prior-year observations required to calculate the first displayed 2005 YoY points.
  microsoft: new Set(["2004Q2"]),
  alphabet: new Set(["2004Q2", "2004Q3", "2004Q4"]),
  nvidia: new Set(["2004Q2", "2004Q3", "2004Q4"]),
  exxon: new Set(["2004Q2", "2004Q3", "2004Q4"]),
};

export { TSMC_OFFICIAL_QUARTERLY_OVERRIDES, COMPANY_OFFICIAL_QUARTERLY_OVERRIDES, COMPANY_OFFICIAL_HISTORICAL_BACKFILL_PERIODS };
