// Pure financial reading rules and a lazy, keyboard-accessible alternative to canvas.
(function attachReadings(root) {
  const metrics = typeof module !== "undefined" ? require("./financial-metrics.js") : root.FinancialMetricsUtils;
  const usd = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
  const amount = value => Number.isFinite(value) ? "$" + usd.format(value) : "—";
  const previousYear = label => String(Number(label.slice(0, 4)) - 1) + label.slice(4);

  function growthReading(previous, current, en) {
    const pair = amount(previous) + " → " + amount(current);
    if (!Number.isFinite(current)) return { note: en ? "Current period unavailable" : "本期未披露或窗口不完整" };
    if (!Number.isFinite(previous)) return { note: (en ? "Missing base" : "同期基数缺失") + " · " + pair };
    const change = (current - previous) / Math.abs(previous) * 100;
    let reason;
    if (!previous) reason = en ? "Zero base" : "同期基数为零";
    else if (previous < 0 && current > 0) reason = en ? "Returned to profit" : "扭亏为盈";
    else if (previous < 0 && current === 0) reason = en ? "Break-even" : "由亏损转为盈亏平衡";
    else if (previous > 0 && current < 0) reason = en ? "Turned to loss" : "由盈转亏";
    else if (Math.abs(change) > metrics.MAX_COMPARABLE_GROWTH_PERCENT) {
      reason = (en ? "Outside scale " : "超出绘图范围 ") + usd.format(change) + "%";
    }
    return { omitted: Boolean(reason), note: [reason, pair].filter(Boolean).join(" · ") };
  }

  function windowKeys(label, frequency, metric, quarters) {
    const index = quarters.indexOf(label);
    if (frequency === "rollingAnnual") return quarters.slice(Math.max(0, index - 3), index + 1);
    if (frequency === "annual") return ["roe","pe"].includes(metric) ? [label + "Q4"] :
      [1,2,3,4].map(q => label + "Q" + q);
    return [label];
  }

  function basis(metric, frequency, en) {
    const name = metric === "roe" ? "ROE" : "P/E";
    if (!["pe","roe"].includes(metric)) return "";
    if (frequency === "rollingAnnual") return en ? "Four-quarter average " + name : "四季算术平均 " + name;
    if (frequency === "annual") return en ? "Q4 only · " + name : "Q4 单季 " + name;
    return metric === "roe" ? (en ? "Quarterly ROE · net income / ending equity" : "单季 ROE · 净利润 ÷ 期末净资产")
      : (en ? "Period P/E" : "报告期 P/E");
  }

  function reading({ companyId, raw, series, metric, frequency, label, quarters, en }) {
    if (!raw) return { note: en ? "Source unavailable" : "公司数据未载入" };
    if (["revenueGrowth","profitGrowth"].includes(metric)) {
      return growthReading(series?.get(previousYear(label)), series?.get(label), en);
    }
    const notes = [], keys = windowKeys(label, frequency, metric, quarters);
    let caution = false, reconstructed = false, aboveGross = false;
    if (metric === "operatingIncome" && keys.some(key => raw.operatingIncomeReconstructed?.includes(key))) {
      reconstructed = true;
      notes.push(en ? "Includes a quarter reconstructed from TTM" : "含由连续四季合计反推的季度");
    }
    if (metric === "operatingIncome") {
      for (const key of keys) {
        const op = raw.operatingIncome?.[key], revenue = raw.revenue?.[key], gross = raw.grossMargin?.[key];
        if (!Number.isFinite(op) || !(revenue > 0)) continue;
        if (op > revenue || (Number.isFinite(gross) && op > revenue * gross / 100 + 1e6)) {
          aboveGross = true;
          const margin = usd.format(100 * op / revenue) + "%";
          notes.push(key + " " + (en ? "Operating margin " : "营业利润率 ") + margin +
            (Number.isFinite(gross) ? (en ? " vs gross " : " · 毛利率 ") + usd.format(gross) + "%" : ""));
          if (companyId === "amd" && key === "2009Q4") {
            notes.push(en ? "Includes the Intel settlement" : "含英特尔和解款");
          } else notes.push(en ? "Review source definitions and other income" : "需结合业务分类与其他收益核对口径");
        }
      }
    }
    if (metric === "roe") {
      for (const key of keys) {
        const income = raw.earnings?.[key], equity = raw.netAssets?.[key];
        if (!Number.isFinite(income) || !Number.isFinite(equity)) continue;
        const small = Math.abs(equity) < Math.abs(income) * .1;
        if (equity <= 0 || small) {
          caution = true;
          notes.push(equity < 0 ? (en ? "Negative equity" : "净资产为负，正 ROE 也可能亏损")
            : (en ? "Small or zero denominator" : "权益为零或低于净利润绝对值的 10%"));
        }
        notes.push(key + " " + amount(income) + " / " + amount(equity));
      }
    }
    return { note: notes.join(" · "), caution, reconstructed, aboveGross };
  }

  function exportScale(width, height, hd, mobile) {
    const pixels = mobile ? 4_000_000 : 12_000_000;
    const edge = mobile ? 3072 : 5120;
    return Math.min(hd ? 4 : 2, edge / Math.max(width, height), Math.sqrt(pixels / (width * height)));
  }

  function renderTable(container, columns, rows, en) {
    const element = (tag, text) => {
      const node = document.createElement(tag);
      node.textContent = text;
      return node;
    };
    const table = document.createElement("table");
    table.createCaption().textContent = en ? "Current selection · USD" : "当前选择 · 金额以美元计";
    const head = table.createTHead().insertRow();
    columns.forEach(title => head.append(element("th", title)));
    const body = table.createTBody();
    const more = element("button", en ? "Show next 100" : "继续显示 100 行");
    more.type = "button";
    let offset = 0;
    function append() {
      for (const values of rows.slice(offset, offset + 100)) {
        const row = body.insertRow();
        for (const value of values) row.insertCell().textContent = value || "—";
      }
      offset += 100;
      more.hidden = offset >= rows.length;
    }
    more.onclick = append;
    append();
    container.replaceChildren(table, more);
  }

  const api = { basis, reading, growthReading, renderTable, exportScale, windowKeys, previousYear, amount };
  if (typeof module !== "undefined") module.exports = api;
  else root.DashboardReadings = api;
})(globalThis);

// The view is rebuilt only on selection/range changes. No table DOM is created
// during chart drawing or hover, and only the first page is rendered on expand.
function describeMetricPoint(companyId, label, metric, frequency) {
  const base = metric === "profitGrowth" ? "netIncome" : "revenue";
  return DashboardReadings.reading({
    companyId, raw: sourceData.companies[companyId], series: state.dataByFrequency[frequency][base].get(companyId),
    metric, frequency, label, quarters: QUARTER_LABELS, en: currentLanguage === "en",
  });
}

function metricReadingNote(companyId, label, metric = state.metric, frequency = state.frequency) {
  if (!companyId || typeof label !== "string") return "";
  return describeMetricPoint(companyId, label, metric, frequency).note;
}

function refreshReadings() {
  const en = currentLanguage === "en";
  const { metric, frequency, visibleCompanies } = state;
  const labels = getLabelsForFrequency(frequency).slice(state.rangeStart, state.rangeEnd + 1);
  const financials = state.dataByFrequency[frequency];
  const forecasts = state.forecastFlagsByFrequency[frequency];
  const prices = window.STOCK_PRICE_SOURCE_DATA;
  const byId = id => document.getElementById(id);
  const details = byId("readingDetails");
  const tips = [], exceptions = [], warnings = [], rows = [], held = [];
  const points = [], omissions = [], reviews = [];
  const overlay = state.growthOverlayEnabled && FinancialMetricsUtils.getGrowthOverlayMetric(metric);
  const basis = DashboardReadings.basis(metric, frequency, en);
  if (frequency === "annual") tips.push(en ? "Grouped by calendar quarter" : "按自然季度归组");
  if (basis) tips.push(basis);
  if (metric === "pe") tips.push(en ? "Exact observation dates may be unavailable" : "估值观测日以已核实记录为准");
  const totals = isCompanySumEnabled() ? FinancialMetricsUtils.sumCompanySeries(labels,
    [...visibleCompanies].map(id => financials[metric].get(id))) : null;
  let count = 0, anywhere = false, missing = 0;
  const showTable = details.open;
  for (const id of visibleCompanies) {
    const ticker = COMPANY_META.get(id).ticker;
    const series = financials[metric].get(id);
    const raw = sourceData.companies[id];
    const latest = QUARTER_LABELS.findLast(q => Number.isFinite(raw?.revenue?.[q]) && !raw.forecastFlags?.revenue?.includes(q));
    const priceDay = prices?.manifest?.[id]?.verifiedCloseDate ?? prices?.companies?.[id]?.verifiedCloseDate;
    const companyStamp = [
      latest && (en ? "Reported through " : "已披露至 ") + latest,
      priceDay && (en ? "Verified close " : "已核收盘 ") + priceDay,
    ].filter(Boolean).join(" · ");
    if (visibleCompanies.size === 1) tips.push(companyStamp);
    if (sourceData.meta?.heldCompanies?.includes(id)) held.push(ticker + (en ? " financials" : " 财务"));
    if (prices?.meta?.heldCompanies?.includes(id) || prices?.meta?.failedCompanies?.includes(id) ||
        (priceDay && priceDay < prices?.meta?.latestCompletedSession)) held.push(ticker + (en ? " price" : " 行情"));
    if ([...series.values()].some(Number.isFinite)) anywhere = true;
    if (!raw?.revenue || !raw?.earnings) missing++;
    for (const label of labels) {
      const value = series.get(label);
      const real = Number.isFinite(value);
      if (real) count++;
      const flag = real && forecasts[metric].get(id)?.has(label);
      if (flag) points.push(label);
      if (overlay && Number.isFinite(financials[overlay].get(id)?.get(label)) &&
          forecasts[overlay].get(id)?.has(label)) points.push(label);
      if (!showTable && !overlay && !["roe","profitGrowth","revenueGrowth","operatingIncome"].includes(metric)) continue;
      const reading = describeMetricPoint(id, label, metric, frequency);
      const growth = overlay && describeMetricPoint(id, label, overlay, frequency);
      const issue = reading.omitted ? reading : growth?.omitted ? growth : null;
      if (issue) {
        omissions.push(label);
        exceptions.push(ticker + " " + label + " " + issue.note.split(" · ")[0]);
      }
      if (reading.caution && real) warnings.push(ticker + " " + label);
      if (reading.reconstructed && real) warnings.push(ticker + " " + label);
      if (reading.aboveGross && real) reviews.push(ticker + " " + label);
      if (!showTable) continue;
      const dates = financialPointMetadata(id, label);
      const date = metric === "pe" ? dates.observationDate : dates.periodEndDate;
      const shown = METRICS[metric].annualMode === "sum" ? DashboardReadings.amount(value) : formatMetricValue(metric, value);
      const notes = [flag && t("forecastSuffix"), reading.note, growth && growth.note,
        metric === "capex" && real && value < 0 && (en ? "Net disposals" : "净处置，非购置支出"),
        overlay && forecasts[overlay].get(id)?.has(label) && (en ? "Forecast growth" : "预测增速"),
        !real && !reading.note && (en ? "Unavailable or incomplete" : "未披露或窗口不完整")].filter(Boolean);
      rows.push([ticker, label, shown, date, dates.reportDate, notes.join(" · "), companyStamp]);
    }
  }
  if (showTable && totals) {
    for (const [label, value] of totals) rows.push([t("sumTotal"),label,DashboardReadings.amount(value),"","","",""]);
  }
  if (points.length) tips.push(en ? points.length + " forecasts in view" : "当前可见预测 " + points.length + " 个");
  if (exceptions.length) tips.push(exceptions.slice(0, 2).join(" / ") +
    (en ? " · Unplotted changes in table: " : " · 未绘制增速共 ") + omissions.length + (en ? "" : " 个，详见逐期数据"));
  if (warnings.length) tips.push((metric === "roe" ? (en ? "Check negative or small equity" : "负权益或分母过小，谨慎比较")
    : (en ? "Includes TTM reconstructions" : "含反推营业利润")) + " · " + warnings[0] + " (" + warnings.length + ")");
  if (reviews.length) tips.push((en ? "Review operating vs gross margin" : "营业利润率高于毛利率，请核对口径") +
    " · " + reviews[0] + " (" + reviews.length + ")");
  if (held.length) tips.push((en ? "Previous snapshot retained · " : "部分数据沿用上次核验值 · ") + held.slice(0, 3).join(", ") +
    (held.length > 3 ? " … (" + held.length + ")" : ""));
  byId("chartNote").textContent = visibleCompanies.size ? tips.filter(Boolean).join("  ·  ") : "";
  byId("chartNote").classList.toggle("has-warning", Boolean(exceptions.length + warnings.length + reviews.length + held.length));
  byId("readingSummary").textContent = en ? "Data by period and calculation notes" : "查看逐期数据及计算口径";
  byId("chartHelp").textContent = en ? "Focus chart. ← → change point, ↑ ↓ change series, Esc clears. A dash means unavailable."
    : "聚焦图表后，← → 切换数据点，↑ ↓ 切换序列，Esc 清除。横线表示缺少可核实的记录。";
  byId("exportLabel").textContent = en ? "Export size" : "导出尺寸";
  byId("exportQuality").options[0].textContent = en ? "Standard" : "常规";
  byId("exportQuality").options[1].textContent = en ? "High" : "高清";
  if (showTable) {
    rows.sort((a,b) => b[1].localeCompare(a[1]));
    DashboardReadings.renderTable(byId("readingTable"),
      [en ? "Ticker" : "代码", en ? "Period" : "期间", getMetricLabel(metric),
       metric === "pe" ? (en ? "Observed" : "观测日") : (en ? "Period end" : "期末日"),
       en ? "Reported" : "披露日", en ? "Basis / prior → current" : "口径 / 同期 → 本期", en ? "Latest" : "最新核验"], rows, en);
  } else byId("readingTable").replaceChildren();
  if (!visibleCompanies.size) return en ? "No company selected. Choose a company and generate the chart." : "尚未选择公司。请勾选公司后点击生成。";
  if (missing === visibleCompanies.size) return en ? "Company data failed to load." : "所选公司数据未能载入。";
  if (!count && !isCompanySumEnabled()) {
    if (omissions.length) return en ? "Changes excluded from scale. See table for values." : "增速不适合按比例绘制，请在逐期数据中查看原始值。";
    if (!anywhere) return en ? "No comparable data disclosed for this metric." : "所选公司未披露此指标的可比数据。";
    return en ? "No comparable observations in this range. Adjust the dates." : "当前区间内没有可比数据，请调整时间范围。";
  }
  return "";
}
