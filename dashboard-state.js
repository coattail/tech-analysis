// View state, lazy financial series and derived windows. This layer never draws a chart.
function createDashboardState() {
  const byFrequency = () => Object.fromEntries(["quarterly", "annual", "rollingAnnual"].map(key =>
    [key, Object.fromEntries(Object.keys(METRICS).map(metric => [metric, new Map()]))]));
  return {
    chart: null,
    metric: DEFAULT_INITIAL_VIEW.metric,
    frequency: DEFAULT_INITIAL_VIEW.frequency,
    chartMode: DEFAULT_INITIAL_VIEW.chartMode,
    priceComparisonEnabled: DEFAULT_INITIAL_VIEW.priceComparisonEnabled,
    growthOverlayEnabled: false,
    companySumEnabled: false,
    growthChartExtraHeight: 0,
    baseChartPlotHeight: null,
    chartWrapperVerticalInset: null,
    chartPlotVerticalInset: null,
    baseWatermarkLayout: null,
    pendingGrowthOverlayLayout: null,
    lastPriceOverlayPointCount: 0,
    visibleCompanies: new Set(DEFAULT_VISIBLE_COMPANIES),
    pendingCompanies: new Set(DEFAULT_VISIBLE_COMPANIES),
    rangeStart: 0,
    rangeEnd: 0,
    rangeManual: false,
    generatedAtIso: null,
    generatedAtLabel: "-",
    loadSummary: null,
    loadedStatusText: "",
    loadedStatusIsError: false,
    pendingVisibilityRefreshId: null,
    dataByFrequency: byFrequency(),
    forecastFlagsByFrequency: byFrequency(),
    periodEndDatesByCompany: new Map(),
    reportDatesByCompany: new Map(),
  };
}

function emptySeries(labels) {
  const map = new Map();
  labels.forEach((label) => map.set(label, null));
  return map;
}

function objectToSeries(labels, sourceObj) {
  const series = emptySeries(labels);
  if (!sourceObj || typeof sourceObj !== "object") return series;

  labels.forEach((label) => {
    const raw = sourceObj[label];
    if (raw == null || raw === "") {
      series.set(label, null);
      return;
    }

    const value = typeof raw === "number" ? raw : Number(raw);
    series.set(label, Number.isFinite(value) ? value : null);
  });

  return series;
}

function aggregateFlowAnnual(quarterSeries) {
  const annual = emptySeries(ANNUAL_LABELS);

  ANNUAL_LABELS.forEach((year) => {
    const keys = [`${year}Q1`, `${year}Q2`, `${year}Q3`, `${year}Q4`];
    const values = keys.map((k) => quarterSeries.get(k));
    if (values.every((v) => isFiniteNumber(v))) {
      annual.set(year, values.reduce((sum, v) => sum + v, 0));
    } else {
      annual.set(year, null);
    }
  });

  return annual;
}

function aggregatePointAnnual(quarterSeries) {
  const annual = emptySeries(ANNUAL_LABELS);

  ANNUAL_LABELS.forEach((year) => {
    const q4 = quarterSeries.get(`${year}Q4`);
    annual.set(year, isFiniteNumber(q4) ? q4 : null);
  });

  return annual;
}

function aggregateFlowRollingAnnual(quarterSeries) {
  const rolling = emptySeries(QUARTER_LABELS);
  const entries = QUARTER_LABELS.map((label) => [label, quarterSeries.get(label)]);

  PriceComparisonUtils.aggregateFlowRollingAnnualEntries(entries).forEach(([label, value]) => {
    rolling.set(label, isFiniteNumber(value) ? value : null);
  });

  return rolling;
}

function aggregatePointRollingAverage(quarterSeries) {
  const rolling = emptySeries(QUARTER_LABELS);
  const entries = QUARTER_LABELS.map((label) => [label, quarterSeries.get(label)]);

  PriceComparisonUtils.aggregatePointRollingAverageEntries(entries).forEach(([label, value]) => {
    rolling.set(label, isFiniteNumber(value) ? value : null);
  });

  return rolling;
}

function aggregateMarginAnnual(quarterMarginSeries, quarterRevenueSeries) {
  const annual = emptySeries(ANNUAL_LABELS);

  ANNUAL_LABELS.forEach((year) => {
    const keys = [`${year}Q1`, `${year}Q2`, `${year}Q3`, `${year}Q4`];
    const pairs = keys.map((key) => ({
      margin: quarterMarginSeries.get(key),
      revenue: quarterRevenueSeries.get(key),
    }));

    if (!pairs.every((pair) => isFiniteNumber(pair.margin) && isFiniteNumber(pair.revenue))) {
      annual.set(year, null);
      return;
    }

    const revenueSum = pairs.reduce((sum, pair) => sum + pair.revenue, 0);
    if (!isFiniteNumber(revenueSum) || revenueSum === 0) {
      annual.set(year, null);
      return;
    }

    const grossProfitSum = pairs.reduce((sum, pair) => sum + (pair.margin / 100) * pair.revenue, 0);
    annual.set(year, (grossProfitSum / revenueSum) * 100);
  });

  return annual;
}

function aggregateMarginRollingAnnual(quarterMarginSeries, quarterRevenueSeries) {
  const rolling = emptySeries(QUARTER_LABELS);
  const entries = QUARTER_LABELS.map((label) => [
    label,
    {
      margin: quarterMarginSeries.get(label),
      revenue: quarterRevenueSeries.get(label),
    },
  ]);

  PriceComparisonUtils.aggregateMarginRollingAnnualEntries(entries).forEach(([label, value]) => {
    rolling.set(label, isFiniteNumber(value) ? value : null);
  });

  return rolling;
}

function computeAnnualGrowth(annualFlowSeries) {
  return FinancialMetricsUtils.computeYearOverYearGrowth(ANNUAL_LABELS, annualFlowSeries, 1);
}

function computeQuarterlyGrowth(quarterFlowSeries) {
  return FinancialMetricsUtils.computeYearOverYearGrowth(QUARTER_LABELS, quarterFlowSeries, 4);
}

function computeRollingAnnualGrowth(rollingFlowSeries) {
  return FinancialMetricsUtils.computeYearOverYearGrowth(QUARTER_LABELS, rollingFlowSeries, 4);
}

function annualizeForecastFlags(quarterFlagsSet) {
  const years = new Set();
  quarterFlagsSet.forEach((period) => {
    if (typeof period === "string" && period.length >= 4) years.add(period.slice(0, 4));
  });
  return years;
}

function rollingForecastFlags(quarterFlagsSet) {
  const rollingFlags = new Set();

  QUARTER_LABELS.forEach((period, index) => {
    const start = Math.max(0, index - 3);
    const windowKeys = QUARTER_LABELS.slice(start, index + 1);
    if (windowKeys.some((key) => quarterFlagsSet.has(key))) {
      rollingFlags.add(period);
    }
  });

  return rollingFlags;
}

// Compute the three frequencies once per company, on first selection.
function prepareVisibleFinancials() {
  COMPANIES.forEach((company) => {
    if (!state.visibleCompanies.has(company.id) || state.dataByFrequency.quarterly.revenue.has(company.id)) return;
    const rawCompany = sourceData.companies[company.id];
    for (const metricKey of ["operatingCashFlow", "capex", "freeCashFlow"]) {
      const quarterly = objectToSeries(QUARTER_LABELS, rawCompany[metricKey]);
      state.dataByFrequency.quarterly[metricKey].set(company.id, quarterly);
      state.dataByFrequency.annual[metricKey].set(company.id, aggregateFlowAnnual(quarterly));
      state.dataByFrequency.rollingAnnual[metricKey].set(company.id, aggregateFlowRollingAnnual(quarterly));
    }

    const quarterRevenue = objectToSeries(QUARTER_LABELS, rawCompany.revenue);
    const quarterNetIncome = objectToSeries(QUARTER_LABELS, rawCompany.earnings);
    const quarterOperatingIncome = objectToSeries(QUARTER_LABELS, rawCompany.operatingIncome);
    const quarterGrossMargin = objectToSeries(QUARTER_LABELS, rawCompany.grossMargin);
    const quarterPe = objectToSeries(QUARTER_LABELS, rawCompany.pe);
    const quarterRoe = objectToSeries(QUARTER_LABELS, rawCompany.roe);
    const quarterGrowth = computeQuarterlyGrowth(quarterRevenue);
    const quarterProfitGrowth = computeQuarterlyGrowth(quarterNetIncome);

    state.dataByFrequency.quarterly.revenue.set(company.id, quarterRevenue);
    state.dataByFrequency.quarterly.netIncome.set(company.id, quarterNetIncome);
    state.dataByFrequency.quarterly.operatingIncome.set(company.id, quarterOperatingIncome);
    state.dataByFrequency.quarterly.grossMargin.set(company.id, quarterGrossMargin);
    state.dataByFrequency.quarterly.pe.set(company.id, quarterPe);
    state.dataByFrequency.quarterly.roe.set(company.id, quarterRoe);
    state.dataByFrequency.quarterly.revenueGrowth.set(company.id, quarterGrowth);
    state.dataByFrequency.quarterly.profitGrowth.set(company.id, quarterProfitGrowth);

    const annualRevenue = aggregateFlowAnnual(quarterRevenue);
    const annualNetIncome = aggregateFlowAnnual(quarterNetIncome);
    const annualOperatingIncome = aggregateFlowAnnual(quarterOperatingIncome);
    const annualGrossMargin = aggregateMarginAnnual(quarterGrossMargin, quarterRevenue);
    const annualPe = aggregatePointAnnual(quarterPe);
    const annualRoe = aggregatePointAnnual(quarterRoe);
    const annualGrowth = computeAnnualGrowth(annualRevenue);
    const annualProfitGrowth = computeAnnualGrowth(annualNetIncome);

    const rollingRevenue = aggregateFlowRollingAnnual(quarterRevenue);
    const rollingNetIncome = aggregateFlowRollingAnnual(quarterNetIncome);
    const rollingOperatingIncome = aggregateFlowRollingAnnual(quarterOperatingIncome);
    const rollingGrossMargin = aggregateMarginRollingAnnual(quarterGrossMargin, quarterRevenue);
    const rollingPe = aggregatePointRollingAverage(quarterPe);
    const rollingRoe = aggregatePointRollingAverage(quarterRoe);
    const rollingGrowth = computeRollingAnnualGrowth(rollingRevenue);
    const rollingProfitGrowth = computeRollingAnnualGrowth(rollingNetIncome);

    state.dataByFrequency.annual.revenue.set(company.id, annualRevenue);
    state.dataByFrequency.annual.netIncome.set(company.id, annualNetIncome);
    state.dataByFrequency.annual.operatingIncome.set(company.id, annualOperatingIncome);
    state.dataByFrequency.annual.grossMargin.set(company.id, annualGrossMargin);
    state.dataByFrequency.annual.pe.set(company.id, annualPe);
    state.dataByFrequency.annual.roe.set(company.id, annualRoe);
    state.dataByFrequency.annual.revenueGrowth.set(company.id, annualGrowth);
    state.dataByFrequency.annual.profitGrowth.set(company.id, annualProfitGrowth);

    state.dataByFrequency.rollingAnnual.revenue.set(company.id, rollingRevenue);
    state.dataByFrequency.rollingAnnual.netIncome.set(company.id, rollingNetIncome);
    state.dataByFrequency.rollingAnnual.operatingIncome.set(company.id, rollingOperatingIncome);
    state.dataByFrequency.rollingAnnual.grossMargin.set(company.id, rollingGrossMargin);
    state.dataByFrequency.rollingAnnual.pe.set(company.id, rollingPe);
    state.dataByFrequency.rollingAnnual.roe.set(company.id, rollingRoe);
    state.dataByFrequency.rollingAnnual.revenueGrowth.set(company.id, rollingGrowth);
    state.dataByFrequency.rollingAnnual.profitGrowth.set(company.id, rollingProfitGrowth);
  });
}

function loadFromLocalData() {
  if (!sourceData || !sourceData.companies) {
    throw new Error(t("localDataMissing"));
  }

  const warnings = [];
  let loadedCount = 0;

  COMPANIES.forEach((company) => {
    const rawCompany = sourceData.companies[company.id];
    if (!rawCompany?.revenue || !rawCompany?.earnings) {
      warnings.push(t("companyDataMissing", { company: getCompanyName(company) }));
      Object.keys(METRICS).forEach((metricKey) => {
        state.dataByFrequency.quarterly[metricKey].set(company.id, emptySeries(QUARTER_LABELS));
        state.dataByFrequency.annual[metricKey].set(company.id, emptySeries(ANNUAL_LABELS));
        state.dataByFrequency.rollingAnnual[metricKey].set(company.id, emptySeries(QUARTER_LABELS));
        state.forecastFlagsByFrequency.quarterly[metricKey].set(company.id, new Set());
        state.forecastFlagsByFrequency.annual[metricKey].set(company.id, new Set());
        state.forecastFlagsByFrequency.rollingAnnual[metricKey].set(company.id, new Set());
      });
      return;
    }

    loadedCount += 1;
    state.periodEndDatesByCompany.set(company.id, rawCompany.periodEndDates ?? {});
    state.reportDatesByCompany.set(company.id, rawCompany.reportDates ?? {});

    Object.keys(METRICS).forEach((metricKey) => {
      const sourceKey = { profitGrowth: "netIncome", revenueGrowth: "revenue" }[metricKey] ?? metricKey;
      const qFlags = new Set(rawCompany.forecastFlags?.[sourceKey] ?? []);
      const aFlags = ["pe","roe"].includes(metricKey)
        ? new Set([...qFlags].filter(p => p.endsWith("Q4")).map(p => p.slice(0, 4))) : annualizeForecastFlags(qFlags);
      const rFlags = rollingForecastFlags(qFlags);
      if (sourceKey !== metricKey) {
        // The year-over-year comparison also depends on the prior period.
        for (const flags of [qFlags, aFlags, rFlags]) {
          for (const p of [...flags]) flags.add(String(Number(p.slice(0, 4)) + 1) + p.slice(4));
        }
      }

      state.forecastFlagsByFrequency.quarterly[metricKey].set(company.id, qFlags);
      state.forecastFlagsByFrequency.annual[metricKey].set(company.id, aFlags);
      state.forecastFlagsByFrequency.rollingAnnual[metricKey].set(company.id, rFlags);

    });
  });

  return {
    warnings,
    loadedCount,
    generatedAt: sourceData.meta?.generatedAt,
  };
}
