(function attachPriceComparison(globalScope) {
  const ALLOWED_PRICE_COMPARISON_METRICS = new Set(["revenue", "operatingIncome", "netIncome", "operatingCashFlow", "freeCashFlow"]);
  const PRICE_OVERLAY_DATASET_ORDER = 0;
  const FINANCIAL_BAR_DATASET_ORDER = 1;
  const DEFAULT_DATE_AXIS_DAY_MS = 24 * 60 * 60 * 1000;
  const DATE_AXIS_FALLBACK_PADDING_RATIO = 0.018;
  const DATE_AXIS_BAR_SLOT_PADDING_RATIO = 0.31;
  const DATE_AXIS_MIN_PADDING_DAYS = 12;
  const SINGLE_COMPANY_PRIMARY_AXIS_RESERVED_WIDTH = 104;
  const SINGLE_COMPANY_PRICE_AXIS_RESERVED_WIDTH = 76;
  const COMPACT_PRIMARY_AXIS_RESERVED_WIDTH = 58;
  const COMPACT_PRICE_AXIS_RESERVED_WIDTH = 52;

  function getChartAxisReservations({ visibleCompanyCount, measuredPrimaryWidth, compact = false } = {}) {
    if (Number(visibleCompanyCount) === 1) {
      return {
        primaryWidth: compact ? COMPACT_PRIMARY_AXIS_RESERVED_WIDTH : SINGLE_COMPANY_PRIMARY_AXIS_RESERVED_WIDTH,
        priceWidth: compact ? COMPACT_PRICE_AXIS_RESERVED_WIDTH : SINGLE_COMPANY_PRICE_AXIS_RESERVED_WIDTH,
      };
    }

    const safePrimaryWidth = Number(measuredPrimaryWidth);
    return {
      primaryWidth: Number.isFinite(safePrimaryWidth) ? Math.max(0, safePrimaryWidth) : 0,
      priceWidth: 0,
    };
  }

  function resolveYAxisBoundsMode({ visibleCompanyCount, chartMode } = {}) {
    return Number(visibleCompanyCount) === 1 ? "bar" : chartMode;
  }

  function shouldPlaceCompanyBadgeAtBottom({ chartMode, values } = {}) {
    if (chartMode !== "bar" || !Array.isArray(values)) return false;

    const nonZeroValues = values
      .map(Number)
      .filter((value) => Number.isFinite(value) && value !== 0);
    if (nonZeroValues.length === 0) return false;

    const negativeCount = nonZeroValues.filter((value) => value < 0).length;
    return negativeCount / nonZeroValues.length >= 0.6;
  }

  function canShowPriceComparison({ visibleCompanyCount, chartMode, metric }) {
    return visibleCompanyCount === 1
      && chartMode === "bar"
      && ALLOWED_PRICE_COMPARISON_METRICS.has(metric);
  }

  function normalizePriceComparisonEnabled({
    enabled,
    visibleCompanyCount,
    chartMode,
    metric,
    hasDailyPrices,
  }) {
    return Boolean(enabled)
      && Boolean(hasDailyPrices)
      && canShowPriceComparison({ visibleCompanyCount, chartMode, metric });
  }

  function shouldResetPriceComparison({
    enabled,
    visibleCompanyCount,
    chartMode,
    metric,
  }) {
    return Boolean(enabled)
      && !canShowPriceComparison({ visibleCompanyCount, chartMode, metric });
  }

  function quarterToDateRange(label) {
    const match = /^(\d{4})Q([1-4])$/.exec(label);
    if (!match) return null;

    const year = Number(match[1]);
    const quarter = Number(match[2]);
    const quarterRanges = [
      ["01-01", "03-31"],
      ["04-01", "06-30"],
      ["07-01", "09-30"],
      ["10-01", "12-31"],
    ];
    const [start, end] = quarterRanges[quarter - 1];
    return {
      startDate: `${year}-${start}`,
      endDate: `${year}-${end}`,
    };
  }

  function annualToDateRange(label) {
    if (!/^\d{4}$/.test(label)) return null;
    return {
      startDate: `${label}-01-01`,
      endDate: `${label}-12-31`,
    };
  }

  function getVisiblePeriodDateRange(visibleLabels, frequency) {
    if (!Array.isArray(visibleLabels) || visibleLabels.length === 0) return null;

    const firstLabel = visibleLabels[0];
    const lastLabel = visibleLabels.at(-1);
    const resolver = frequency === "annual" ? annualToDateRange : quarterToDateRange;
    const firstRange = resolver(firstLabel);
    const lastRange = resolver(lastLabel);
    if (!firstRange || !lastRange) return null;

    return {
      startDate: firstRange.startDate,
      endDate: lastRange.endDate,
    };
  }

  function dateToUtcMs(dateKey) {
    const ms = Date.parse(`${dateKey}T00:00:00Z`);
    return Number.isFinite(ms) ? ms : null;
  }

  function uniqueSortedFiniteValues(values) {
    if (!Array.isArray(values)) return [];
    return [...new Set(values.map(Number).filter(Number.isFinite))]
      .sort((left, right) => left - right);
  }

  function median(values) {
    if (!Array.isArray(values) || values.length === 0) return null;
    const sorted = [...values].sort((left, right) => left - right);
    const middle = Math.floor(sorted.length / 2);
    if (sorted.length % 2 === 1) return sorted[middle];
    return (sorted[middle - 1] + sorted[middle]) / 2;
  }

  function computeDateAxisPadding({ values, barValues, dayMs = DEFAULT_DATE_AXIS_DAY_MS } = {}) {
    const sortedValues = uniqueSortedFiniteValues(values);
    if (sortedValues.length === 0) return 0;

    const min = sortedValues[0];
    const max = sortedValues.at(-1);
    const span = Math.max(max - min, dayMs);
    const minPadding = dayMs * DATE_AXIS_MIN_PADDING_DAYS;
    const fallbackPadding = Math.max(minPadding, span * DATE_AXIS_FALLBACK_PADDING_RATIO);

    const sortedBarValues = uniqueSortedFiniteValues(barValues);
    if (sortedBarValues.length < 2) return fallbackPadding;

    const barGaps = sortedBarValues
      .slice(1)
      .map((value, index) => value - sortedBarValues[index])
      .filter((gap) => Number.isFinite(gap) && gap > 0);
    const typicalBarGap = median(barGaps);
    if (!Number.isFinite(typicalBarGap)) return fallbackPadding;

    const barPadding = Math.max(minPadding, typicalBarGap * DATE_AXIS_BAR_SLOT_PADDING_RATIO);
    return Math.min(fallbackPadding, barPadding);
  }

  function formatUtcDateKey(ms) {
    if (!Number.isFinite(ms)) return null;
    const date = new Date(ms);
    const year = date.getUTCFullYear();
    const month = String(date.getUTCMonth() + 1).padStart(2, "0");
    const day = String(date.getUTCDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function parseQuarterLabel(label) {
    const match = /^(\d{4})Q([1-4])$/.exec(label);
    if (!match) return null;
    return {
      year: Number(match[1]),
      quarter: Number(match[2]),
    };
  }

  function parseDateParts(dateKey) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey ?? "");
    if (!match) return null;
    return {
      year: Number(match[1]),
      month: Number(match[2]),
      day: Number(match[3]),
    };
  }

  function daysInUtcMonth(year, month) {
    return new Date(Date.UTC(year, month, 0)).getUTCDate();
  }

  function copyMonthDayToYear(dateKey, targetYear) {
    const parts = parseDateParts(dateKey);
    if (!parts || !Number.isFinite(targetYear)) return null;

    const day = Math.min(parts.day, daysInUtcMonth(targetYear, parts.month));
    return formatUtcDateKey(Date.UTC(targetYear, parts.month - 1, day));
  }

  function inferDateFromCompanyPattern(label, frequency, dateMap) {
    if (frequency === "annual" || !dateMap || typeof dateMap !== "object") return null;

    const target = parseQuarterLabel(label);
    if (!target) return null;

    const candidates = Object.entries(dateMap)
      .map(([candidateLabel, dateKey]) => {
        const parsedLabel = parseQuarterLabel(candidateLabel);
        const dateParts = parseDateParts(dateKey);
        if (!parsedLabel || !dateParts || parsedLabel.quarter !== target.quarter) return null;
        if (dateToUtcMs(dateKey) == null) return null;

        return {
          labelYear: parsedLabel.year,
          yearOffset: dateParts.year - parsedLabel.year,
          dateKey,
        };
      })
      .filter(Boolean)
      .sort((left, right) => (
        Math.abs(left.labelYear - target.year) - Math.abs(right.labelYear - target.year)
      ) || (right.labelYear - left.labelYear));

    const nearest = candidates[0];
    if (!nearest) return null;

    return copyMonthDayToYear(nearest.dateKey, target.year + nearest.yearOffset);
  }

  function resolveFinancialPointDate({ label, frequency, reportDates, periodEndDates }) {
    const range = frequency === "annual" ? annualToDateRange(label) : quarterToDateRange(label);
    if (!range) return null;

    const reportDate = reportDates?.[label];
    if (dateToUtcMs(reportDate) != null) return reportDate;

    const inferredReportDate = inferDateFromCompanyPattern(label, frequency, reportDates);
    if (dateToUtcMs(inferredReportDate) != null) return inferredReportDate;

    const periodEndDate = periodEndDates?.[label];
    if (dateToUtcMs(periodEndDate) != null) return periodEndDate;

    return inferDateFromCompanyPattern(label, frequency, periodEndDates) ?? range.endDate;
  }

  function resolveFinancialPeriodEndDate({ label, frequency, periodEndDates }) {
    const range = frequency === "annual" ? annualToDateRange(label) : quarterToDateRange(label);
    if (!range) return null;

    const periodEndDate = periodEndDates?.[label];
    if (dateToUtcMs(periodEndDate) != null) return periodEndDate;

    return inferDateFromCompanyPattern(label, frequency, periodEndDates) ?? range.endDate;
  }

  function buildVisiblePeriodSlots(visibleLabels, frequency) {
    if (!Array.isArray(visibleLabels)) return [];

    const resolver = frequency === "annual" ? annualToDateRange : quarterToDateRange;
    return visibleLabels
      .map((label, index) => {
        const range = resolver(label);
        if (!range) return null;

        const startMs = dateToUtcMs(range.startDate);
        const endMs = dateToUtcMs(range.endDate);
        if (startMs == null || endMs == null || endMs <= startMs) return null;

        return {
          index,
          startMs,
          endMs,
        };
      })
      .filter(Boolean);
  }

  function buildFinancialPeriodEndSeries({
    values,
    visibleLabels,
    frequency,
    reportDates,
    periodEndDates,
    useDateXAxis = false,
  }) {
    if (!Array.isArray(values) || !Array.isArray(visibleLabels)) return [];

    return values.map((rawValue, index) => {
      const label = visibleLabels[index];
      if (!label) return null;

      const reportDate = resolveFinancialPointDate({ label, frequency, reportDates, periodEndDates });
      const reportMs = dateToUtcMs(reportDate);
      if (reportMs == null) return null;
      const periodEndDate = resolveFinancialPeriodEndDate({ label, frequency, periodEndDates });

      const value = rawValue == null || rawValue === "" ? null : Number(rawValue);
      const y = Number.isFinite(value) ? value : null;

      return {
        x: useDateXAxis ? reportMs : index,
        y,
        periodLabel: label,
        reportDate,
        periodEndDate,
      };
    });
  }

  function findPeriodLabelForDate(dateKey, allLabels, frequency) {
    const dateMs = dateToUtcMs(dateKey);
    if (dateMs == null) return null;

    if (frequency === "annual") {
      return dateKey.slice(0, 4);
    }

    const month = Number(dateKey.slice(5, 7));
    if (!Number.isFinite(month)) return null;
    const quarter = Math.floor((month - 1) / 3) + 1;
    return `${dateKey.slice(0, 4)}Q${quarter}`;
  }

  function comparePeriodLabels(left, right, frequency) {
    if (frequency === "annual") return Number(left) - Number(right);

    const leftMatch = /^(\d{4})Q([1-4])$/.exec(left);
    const rightMatch = /^(\d{4})Q([1-4])$/.exec(right);
    if (!leftMatch || !rightMatch) return 0;
    return (Number(leftMatch[1]) * 4 + Number(leftMatch[2]))
      - (Number(rightMatch[1]) * 4 + Number(rightMatch[2]));
  }

  function nextPeriodLabel(label, frequency) {
    if (frequency === "annual") return String(Number(label) + 1);

    const match = /^(\d{4})Q([1-4])$/.exec(label);
    if (!match) return null;
    const year = Number(match[1]);
    const quarter = Number(match[2]);
    return quarter === 4 ? `${year + 1}Q1` : `${year}Q${quarter + 1}`;
  }

  function extendVisibleLabelsThroughLatestPrice({
    visibleLabels,
    allLabels,
    dailyPrices,
    priceDates = Object.keys(dailyPrices ?? {}),
    frequency,
    allowExtension = true,
  }) {
    if (!Array.isArray(visibleLabels) || visibleLabels.length === 0) return [];
    if (!Array.isArray(allLabels) || allLabels.length === 0) return [...visibleLabels];
    if (!priceDates.length) return [...visibleLabels];
    if (!allowExtension) return [...visibleLabels];

    const latestPriceDate = priceDates
      .filter((date) => dateToUtcMs(date) != null)
      .sort()
      .at(-1);
    const latestPriceLabel = latestPriceDate ? findPeriodLabelForDate(latestPriceDate, allLabels, frequency) : null;
    if (!latestPriceLabel) return [...visibleLabels];

    const firstVisibleIndex = allLabels.indexOf(visibleLabels[0]);
    const lastVisibleIndex = allLabels.indexOf(visibleLabels.at(-1));
    if (firstVisibleIndex < 0 || lastVisibleIndex < 0) {
      return [...visibleLabels];
    }
    if (comparePeriodLabels(latestPriceLabel, visibleLabels.at(-1), frequency) <= 0) {
      return [...visibleLabels];
    }

    const labels = [...visibleLabels];
    while (comparePeriodLabels(labels.at(-1), latestPriceLabel, frequency) < 0) {
      const nextLabel = nextPeriodLabel(labels.at(-1), frequency);
      if (!nextLabel) break;
      labels.push(nextLabel);
    }
    return labels;
  }

  function extendRangeEndThroughLatestPrice({
    rangeStart,
    rangeEnd,
    allLabels,
    dailyPrices,
    frequency,
    allowExtension = true,
  }) {
    const normalizedStart = Number(rangeStart);
    const normalizedEnd = Number(rangeEnd);

    if (!Number.isInteger(normalizedStart) || !Number.isInteger(normalizedEnd)) return rangeEnd;
    if (!Array.isArray(allLabels) || allLabels.length === 0) return normalizedEnd;
    if (!allowExtension || !dailyPrices || typeof dailyPrices !== "object") return normalizedEnd;

    const boundedStart = Math.max(0, Math.min(normalizedStart, allLabels.length - 1));
    const boundedEnd = Math.max(boundedStart, Math.min(normalizedEnd, allLabels.length - 1));
    const visibleLabels = allLabels.slice(boundedStart, boundedEnd + 1);
    const extendedLabels = extendVisibleLabelsThroughLatestPrice({
      visibleLabels,
      allLabels,
      dailyPrices,
      frequency,
      allowExtension,
    });
    const extendedEnd = allLabels.indexOf(extendedLabels.at(-1));

    return extendedEnd > boundedEnd ? extendedEnd : boundedEnd;
  }

  function shouldExtendPriceComparisonLabels({
    rangeEnd,
    latestVisibleFinancialIndex,
    allLabelsLength,
  }) {
    const normalizedRangeEnd = Number(rangeEnd);
    const normalizedLatestFinancialIndex = Number(latestVisibleFinancialIndex);
    const normalizedAllLabelsLength = Number(allLabelsLength);

    if (!Number.isFinite(normalizedRangeEnd) || normalizedRangeEnd < 0) return false;
    if (!Number.isFinite(normalizedAllLabelsLength) || normalizedAllLabelsLength <= 0) return false;
    if (!Number.isFinite(normalizedLatestFinancialIndex) || normalizedLatestFinancialIndex < 0) {
      return normalizedRangeEnd >= normalizedAllLabelsLength - 1;
    }

    return normalizedRangeEnd >= Math.min(
      normalizedLatestFinancialIndex,
      normalizedAllLabelsLength - 1,
    );
  }

  function aggregateFlowRollingAnnualEntries(entries) {
    if (!Array.isArray(entries)) return [];

    return entries.map(([label], index) => {
      const windowStart = index - 3;
      if (windowStart < 0) {
        return [label, null];
      }
      const windowEntries = entries.slice(windowStart, index + 1);
      const values = windowEntries
        .map(([, value]) => (value == null || value === "" ? null : Number(value)))
        .filter((value) => Number.isFinite(value));

      if (windowEntries.length !== 4 || values.length !== windowEntries.length) {
        return [label, null];
      }

      const sum = values.reduce((total, value) => total + value, 0);
      return [label, sum];
    });
  }

  function aggregatePointRollingAverageEntries(entries) {
    if (!Array.isArray(entries)) return [];

    return entries.map(([label], index) => {
      const windowStart = index - 3;
      if (windowStart < 0) {
        return [label, null];
      }
      const windowEntries = entries.slice(windowStart, index + 1);
      const values = windowEntries
        .map(([, value]) => (value == null || value === "" ? null : Number(value)))
        .filter((value) => Number.isFinite(value));

      if (windowEntries.length !== 4 || values.length !== windowEntries.length) {
        return [label, null];
      }

      const sum = values.reduce((total, value) => total + value, 0);
      return [label, sum / values.length];
    });
  }

  function aggregateMarginRollingAnnualEntries(entries) {
    if (!Array.isArray(entries)) return [];

    return entries.map(([label], index) => {
      const windowStart = index - 3;
      if (windowStart < 0) {
        return [label, null];
      }
      const windowEntries = entries.slice(windowStart, index + 1);
      const pairs = windowEntries.map(([, pair]) => ({
        margin: pair?.margin == null || pair?.margin === "" ? null : Number(pair.margin),
        revenue: pair?.revenue == null || pair?.revenue === "" ? null : Number(pair.revenue),
      }));

      if (
        windowEntries.length !== 4 ||
        !pairs.every((pair) => Number.isFinite(pair.margin) && Number.isFinite(pair.revenue))
      ) {
        return [label, null];
      }

      const revenueSum = pairs.reduce((sum, pair) => sum + pair.revenue, 0);
      if (!Number.isFinite(revenueSum) || revenueSum === 0) {
        return [label, null];
      }

      const grossProfitSum = pairs.reduce((sum, pair) => sum + (pair.margin / 100) * pair.revenue, 0);
      return [label, (grossProfitSum / revenueSum) * 100];
    });
  }

  function buildProjectedPriceSeries({ dailyPrices, visibleLabels, frequency, useDateXAxis = false }) {
    const slots = buildVisiblePeriodSlots(visibleLabels, frequency);
    if (slots.length === 0 || !dailyPrices || typeof dailyPrices !== "object") return [];

    return Object.entries(dailyPrices)
      .map(([date, value]) => ({ date, value: Number(value), ms: dateToUtcMs(date) }))
      .filter((item) => item.ms != null && Number.isFinite(item.value))
      .sort((left, right) => left.ms - right.ms)
      .map((item) => {
        const slot = slots.find((candidate) => item.ms >= candidate.startMs && item.ms <= candidate.endMs);
        if (!slot) return null;

        const ratio = (item.ms - slot.startMs) / (slot.endMs - slot.startMs);
        return {
          x: useDateXAxis ? item.ms : (slot.index - 0.5) + ratio,
          y: item.value,
          date: item.date,
        };
      })
      .filter(Boolean);
  }

  function getPriceOverlayDatasetOrder() {
    return PRICE_OVERLAY_DATASET_ORDER;
  }

  function getFinancialBarDatasetOrder() {
    return FINANCIAL_BAR_DATASET_ORDER;
  }

  function alignSecondaryAxisZero({ primaryBounds, secondaryBounds }) {
    const primaryMin = Number(primaryBounds?.min);
    const primaryMax = Number(primaryBounds?.max);
    const secondaryMin = Number(secondaryBounds?.min);
    const secondaryMax = Number(secondaryBounds?.max);
    if (![primaryMin, primaryMax, secondaryMin, secondaryMax].every(Number.isFinite)) {
      return secondaryBounds;
    }
    if (primaryMin >= 0 || secondaryMin < 0 || primaryMax <= 0 || secondaryMax <= 0) {
      return secondaryBounds;
    }

    const zeroRatio = (0 - primaryMin) / (primaryMax - primaryMin);
    if (!(zeroRatio > 0 && zeroRatio < 1)) return secondaryBounds;

    return {
      min: -((zeroRatio / (1 - zeroRatio)) * secondaryMax),
      max: secondaryMax,
    };
  }

  // Profit metrics can contain a few early, immaterial losses beside much
  // larger later profits. Keep those real losses visible without letting a
  // rounded negative tick band consume a disproportionate part of the plot.
  const COMPACT_ZERO_BASELINE_METRICS = new Set(["netIncome", "operatingIncome"]);
  const COMPACT_ZERO_BASELINE_RATIO = 0.025;
  const COMPACT_NEGATIVE_VALUE_PADDING_RATIO = 0.15;
  const COMPACT_NEGATIVE_MAX_SHARE = 0.12;

  function computeCompactBarZeroBaselineMin({ metricKey, chartMode, min, max }) {
    const numericMin = Number(min);
    const numericMax = Number(max);
    if (chartMode !== "bar") return null;
    if (!COMPACT_ZERO_BASELINE_METRICS.has(metricKey)) return null;
    if (!Number.isFinite(numericMin) || !Number.isFinite(numericMax) || numericMax <= 0) return null;

    if (numericMin >= 0) {
      return -(numericMax * COMPACT_ZERO_BASELINE_RATIO);
    }

    const negativeMagnitude = Math.abs(numericMin);
    if (negativeMagnitude / numericMax > COMPACT_NEGATIVE_MAX_SHARE) {
      return null;
    }

    return -Math.max(
      numericMax * COMPACT_ZERO_BASELINE_RATIO,
      negativeMagnitude * (1 + COMPACT_NEGATIVE_VALUE_PADDING_RATIO),
    );
  }

  function shouldHidePrimaryYAxisTickLabel({
    metricKey,
    chartMode,
    value,
    axisMin,
    axisMax,
  }) {
    const numericValue = Number(value);
    const numericAxisMin = Number(axisMin);
    const numericAxisMax = Number(axisMax);
    if (!COMPACT_ZERO_BASELINE_METRICS.has(metricKey) || chartMode !== "bar") return false;
    if (!Number.isFinite(numericValue) || numericValue >= 0) return false;
    if (!Number.isFinite(numericAxisMin) || !Number.isFinite(numericAxisMax)) return false;
    if (numericAxisMin >= 0 || numericAxisMax <= 0) return false;

    return Math.abs(numericAxisMin) / numericAxisMax <= COMPACT_NEGATIVE_MAX_SHARE;
  }

  const api = {
    canShowPriceComparison,
    shouldResetPriceComparison,
    normalizePriceComparisonEnabled,
    dateToUtcMs,
    getVisiblePeriodDateRange,
    extendVisibleLabelsThroughLatestPrice,
    extendRangeEndThroughLatestPrice,
    shouldExtendPriceComparisonLabels,
    buildFinancialPeriodEndSeries,
    buildProjectedPriceSeries,
    computeDateAxisPadding,
    getPriceOverlayDatasetOrder,
    getFinancialBarDatasetOrder,
    getChartAxisReservations,
    resolveYAxisBoundsMode,
    shouldPlaceCompanyBadgeAtBottom,
    alignSecondaryAxisZero,
    computeCompactBarZeroBaselineMin,
    shouldHidePrimaryYAxisTickLabel,
    aggregateFlowRollingAnnualEntries,
    aggregatePointRollingAverageEntries,
    aggregateMarginRollingAnnualEntries,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }

  globalScope.PriceComparisonUtils = api;
})(typeof window !== "undefined" ? window : globalThis);
