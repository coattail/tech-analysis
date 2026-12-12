# Tech-Analysis · 科技公司财务可视化仪表盘

[English](./README.en.md) | 简体中文

[![Auto Refresh Financial Data](https://github.com/coattail/tech-analysis/actions/workflows/data-auto-refresh.yml/badge.svg)](https://github.com/coattail/tech-analysis/actions/workflows/data-auto-refresh.yml)
[![Deploy GitHub Pages](https://github.com/coattail/tech-analysis/actions/workflows/pages.yml/badge.svg)](https://github.com/coattail/tech-analysis/actions/workflows/pages.yml)
[![Live Demo](https://img.shields.io/badge/Live-GitHub%20Pages-2ea44f?logo=github)](https://coattail.github.io/tech-analysis/)

一个基于原生前端与 Chart.js 的静态财务分析看板，用来对比美股头部市值公司的核心财务指标，并支持季度、年度、滚动年度（TTM）三种时间粒度。

项目强调三件事：

- 数据阅读效率：同一套视图内切换指标、公司与时间区间
- 面向长期分析：默认展示完整历史，再通过底部滑块聚焦局部周期
- 可直接发布：无打包依赖，可本地运行，也可直接部署到 GitHub Pages

## 在线体验

- [GitHub Pages 演示](https://coattail.github.io/tech-analysis/)

## 功能特性

- 指标按钮保持单行，窄屏支持横向滚动；各分类公司按最新美元市值降序排列，市值随每日任务更新
- 多指标切换：营收、营业利润、净利润、经营现金流、CapEx、自由现金流、毛利率、P/E、ROE、营收同比增速、利润同比增速
- 多时间粒度：季度、年度、滚动年度（TTM）
- 多公司对比：支持单独显隐、全部显示、全部隐藏
- 混合对比配色：MAG7 保留固定代表色，其他公司在聚焦对比时动态避让当前颜色
- 1–3 公司增强视图：选中一至三家公司时可切换折线图与柱状图；多公司柱形按同一报告期等宽并列，随绘图区自动缩放，避免窗口缩小时重叠
- 公司求和：选中至少两家公司后点击“求和”，金额指标按报告期合计；柱状图分公司颜色堆叠（正负分别堆叠），折线图显示净合计。任一公司缺失的期间留空；比率与增速不求和
- 图表水印：单公司显示股票代码，多公司折线或柱形显示指标简写（如 REV、OCF、FCF），求和显示 Σ 标识；随主题、窗口尺寸和 PNG 导出同步呈现
- 单公司股价对比：在营收/营业利润/净利润/经营现金流/自由现金流柱状图中叠加每日复权股价曲线
- 单公司增速叠加：在营收/净利润柱状图中以白色曲线和右侧百分比轴叠加同比增速，并与股价对比互斥
- 时间区间过滤：底部双端滑块快速聚焦任意时间窗
- 自适应纵轴：根据当前可见数据动态计算上下界
- 尾部空区间裁剪：当当前样本公司在末尾年份或季度无数据时，横轴会自动裁掉尾部空标签
- 高清导出：一键导出当前图表为高分辨率 PNG
- 深色质感界面：面向数据产品场景优化的深色视觉与对比层级

## 覆盖公司

截至 2026-11-06，样本覆盖 47 家美股头部市值、企业软件与云计算公司（新增 CoreWeave、Nebius、ChronoScale、SharonAI、IREN 等 Neocloud 公司）：

- NVIDIA、Alphabet、Apple、Microsoft、Amazon、Broadcom、Meta、TSMC、Tesla、Walmart
- Berkshire Hathaway、JPMorgan Chase、Eli Lilly、Exxon Mobil、Visa、ASML、Micron、Johnson & Johnson、Oracle、AMD
- Mastercard、Costco、Netflix、Bank of America、Caterpillar、Chevron、Palantir、Cisco、AbbVie、Home Depot
- IBM、SAP、CrowdStrike、Salesforce、ServiceNow、Datadog、Snowflake、Cloudflare、Adobe、Zoom
- CoreWeave、Nebius、ChronoScale、SharonAI、IREN、SK 海力士（SKHY）、SpaceX（SPCX，归入云服务）

IREN 归入云服务，财务指标采用公司合并口径（包含 AI Cloud 和比特币挖矿业务），季度标签按自然季度末日期对齐，营业利润采用含减值损失的 SEC 报告口径。

Nebius 为避免混入分拆前母公司口径，基本面仅展示 2024Q2 及之后数据，股价仅保留 2024-04-01 及之后数据。

SK 海力士归入半导体，财务历史覆盖 2018Q1–2026Q3；韩元流量按 FRED DEXKOUS 季度平均汇率换算为美元，原始金额、汇率与来源保存在 `data/sk-hynix-history.json`。美股 ADR 股价从 2026-07-13 上市开始（1 ADR 对应 0.1 股韩股普通股），不拼接韩股价格；Yahoo 暂不可用时使用 StockAnalysis 复权价格。2026Q3 官方初步公告未披露的毛利率、净资产与 ROE 保持为空。

## 指标说明

| 指标 | 数据键 | 季度口径 | 年度口径 | 滚动年度（TTM）口径 |
| --- | --- | --- | --- | --- |
| 营收 | `revenue` | 原始季度值 | 四季度求和 | 完整近四季度求和，不足四季度则为空 |
| 营业利润 | `operatingIncome` | 原始季度值 | 四季度求和 | 完整近四季度求和，不足四季度则为空 |
| 净利润 | `earnings` | 原始季度值 | 四季度求和 | 完整近四季度求和，不足四季度则为空 |
| 经营现金流 | `operatingCashFlow` | 单季经营活动现金净额 | 四个完整季度求和 | 完整近四季度求和 |
| CapEx | `capex` | 单季资本开支，正数表示现金支出 | 四个完整季度求和 | 完整近四季度求和 |
| 自由现金流 | `freeCashFlow` | 经营现金流减 CapEx | 四个完整季度求和 | 完整近四季度求和 |
| 毛利率 | `grossMargin` | 原始季度值 | 以营收加权重算 | 完整近四季度营收加权重算，不足四季度则为空 |
| 市盈率 | `pe` | 原始季度值 | 取 Q4 | 完整近四季度均值，不足四季度则为空 |
| ROE | `roe` | 原始季度值 | 取 Q4 | 完整近四季度均值，不足四季度则为空 |
| 营收同比增速 | `revenueGrowth` | 原始季度值 | 基于年度营收同比计算 | 基于完整 TTM 营收同比计算，不足四季度则为空 |
| 利润同比增速 | 前端基于 `earnings` 派生 | 与上年同季度净利润比较 | 基于年度净利润同比计算 | 基于完整 TTM 净利润同比计算，不足四季度则为空 |

营业利润自公司上市季度开始连续覆盖，最早追溯至 2005Q1。2012 年前后缺少直接单季值的区间，使用相邻 TTM 营业利润与已知单季值按
`Q[t-4] = Q[t] - (TTM[t] - TTM[t-1])` 反推；由于历史 TTM 来源以十亿美元、两位小数发布，早期反推值精确到百万美元。银行采用数据源统一展示的营业利润口径，以保证 JPMorgan Chase 与 Bank of America 也能连续比较。

现金流历史优先采用 SEC CompanyFacts 与公司财报，年内累计值按同一财年相邻累计期差分为单季，StockAnalysis 季度表与经重叠季度校验的 WallStreetNumbers 历史表补充缺口。主要来源的非美元金额按季度平均汇率换算；补充历史保留数据商的美元换算与公布精度。CapEx 包含现金购建固定资产及单独披露的资本化软件、无形资产支出，不包含企业收购和非现金融资租赁；来源分类仍可能存在差异。

逐点来源保存在 `data/cash-flow-history.json`，经验证的补充历史在 `data/cash-flow-supplemental.json`，每家公司的逐季度缺口和原因在 `data/cash-flow-coverage.json`。本次历史回补新增 2,518 个季度指标值（经营现金流 876、CapEx 743、自由现金流 899）。未披露可比 CapEx 的银行、无法核实的早期季度及尚未披露的最新季度继续保留空值，不以零或年均值填充。ChronoScale 仅采用云业务拆分财报，排除同一 CIK 下旧 Ekso 业务的数据。

2026-11-02 进一步从原始财报、IPO 招股书与公开申报草稿补入 214 个缺失指标值，详见[补录对账及剩余缺口清单](data/cash-flow-audit.md)。折线纵轴按可见区间收紧，柱形保留零基线，求和柱形按正负堆叠总高度计算边界。

SpaceX 使用合并口径，包含 Space、Connectivity 和 AI/SI 业务，官方 SEC 披露优先于数据商的调整值。

## 技术栈

- `index.html`：页面结构
- `style.css`：布局、配色与视觉样式
- `script.js`：数据聚合、交互逻辑、图表渲染
- `financial-metrics.js`：同比增速等可复用财务指标计算
- `data.js`：浏览器直接加载的数据源
- `price-data.js` 保存完整复权股价历史。单家公司数据请求失败时，浏览器会加载这个文件
- `price-start.js` 由 `node scripts/version-pages-data.mjs .` 生成，包含默认公司的日线和所有公司每季最后一个交易日。手动更新股价后请运行该命令，并一同提交生成文件和 `index.html`
- `assets/logos/`：单公司视图使用的透明底公司 Logo
- `assets/vendor/chartjs-4.4.1/`：随站点部署的 Chart.js 4.4.1 图表引擎（含 MIT 许可证），避免手机 App 内置浏览器无法访问外部 CDN 时图表加载失败

这是一个无构建步骤的静态站点，不需要安装前端依赖即可运行。

新增或替换 Logo 时，明亮模式默认保留 SVG 原色。只有确实需要着色的单色模板才在 `script.js` 中设置 `logoIsMask: true`。若公司选择器使用独立素材，则用 `optionLogoIsMask: true` 单独标记。

## 快速开始

### 1. 克隆仓库

```bash
git clone https://github.com/coattail/tech-analysis.git
cd tech-analysis
```

### 2. 启动静态服务器

任选一种方式：

```bash
python3 -m http.server 8110
```

或

```bash
npx serve .
```

浏览器打开本地静态服务地址即可。

## 数据文件结构

`data.js` 以 `window.FINANCIAL_SOURCE_DATA` 的形式暴露数据，大致结构如下：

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

## 数据更新

更新脚本位于 `scripts/auto-refresh-data.mjs`。

常用命令：

```bash
# 正式更新 data.js
node scripts/auto-refresh-data.mjs

# 更新所有公司的现金流（自动工作流也会执行）
node scripts/auto-refresh-cash-flow.mjs
node scripts/auto-refresh-cash-flow.mjs --dry-run --company spcx

# 更新各公司美元市值，用于分类内排序
node scripts/auto-refresh-market-caps.mjs

# 重新应用已验证的补充历史与官方修正，并输出覆盖检查
node scripts/backfill-cash-flow-history.mjs

# 仅预览，不写回文件
node scripts/auto-refresh-data.mjs --dry-run

# 仅补齐营业利润，不改动其他财务指标
node scripts/auto-refresh-data.mjs --operating-income-only

# 从本地历史快照重建上市后、且不早于 2005Q1 的连续营业利润序列
node scripts/backfill-operating-income-history.mjs

# 检查营业利润连续性，但不写回
node scripts/backfill-operating-income-history.mjs --dry-run

# 只更新指定公司
node scripts/auto-refresh-data.mjs --company nvidia
node scripts/auto-refresh-data.mjs --company msft,tsm
```

脚本当前会处理：

- 财务数据抓取
- SEC Company Facts、StockAnalysis 与本地官方季度报表的营业利润补齐；本地回填仅采用通过一致性校验的官方季度值
- Macrotrends 单季与 TTM 历史快照的长期营业利润重建；写入 `data/operating-income-history.json` 逐公司记录直接值、反推值与缺口
- StockAnalysis 与 CompaniesMarketCap 季度 P/E 抓取，缺失点可按历史市值 / TTM 净利润推导
- SEC 时点型净资产与 CompaniesMarketCap 历史净资产回填，并自动重算 ROE
- SEC 毛利润直接值或“营收－营业成本”毛利率推导
- 部分非美元口径的汇率换算
- 台积电关键季度覆盖修正
- 公司年报、SEC 6-K/10-K 中可审计的早期季度缺口修正
- `forecastFlags` 清理
- `revenueGrowth` 受影响区间重算

股价数据使用独立刷新脚本：

```bash
node scripts/auto-refresh-price-data.mjs
node scripts/version-pages-data.mjs .
```

脚本会从 Yahoo Finance chart 端点拉取每日复权收盘价并写入 `price-data.js`，供单公司营收/营业利润/净利润/经营现金流/自由现金流柱状图的“股价对比”功能使用。刷新时会以行情响应中的最近常规交易时段为基准检查末日期，并自动重试；任一公司仍滞后时默认拒绝写入，避免自动任务把“请求成功但少一个交易日”的数据静默发布。仅在人工确认需要部分刷新时可使用 `--allow-partial`。

## 自动化与部署

### 自动刷新数据

仓库内置工作流：`.github/workflows/data-auto-refresh.yml`

- 支持手动触发
- 支持定时更新；每日任务安排在美股收盘后的次日早晨（10:15 UTC），为复权日线生成预留足够时间
- 股价数据提交前校验每家公司的最新交易日，过期或部分失败会使任务明确失败而不是提交陈旧数据
- 当 `data.js` 或 `price-data.js` 发生变化时自动提交到 `main`

### GitHub Pages 发布

仓库内置工作流：`.github/workflows/pages.yml`

- `main` 分支有新提交时自动触发
- 将静态文件发布到 GitHub Pages
- 默认发布文件：`index.html`、`style.css`、`script.js`、`data.js`
- Pages 运行 `node scripts/version-pages-data.mjs _site --split-prices`，在发布目录生成 `prices/<公司 ID>.json`。切换公司并启用股价对比时按需读取，当前页面内复用。直接从源代码目录启动时，首次对比其他公司会加载完整股价文件
- 英文和数字字体随站点发布，中文使用系统字体。字体许可证位于 `assets/vendor/` 的对应目录

如果你 fork 本项目，请同步调整 README 中的徽章链接与 Pages 地址。

## 项目结构

```text
.
├── .github/workflows/
│   ├── data-auto-refresh.yml
│   └── pages.yml
├── assets/logos/
├── data/
│   ├── operating-income-history.json
│   └── operating-income-source.json
├── data.js
├── price-data.js
├── index.html
├── script.js
├── style.css
├── scripts/
│   ├── auto-refresh-data.mjs
│   ├── backfill-operating-income-history.mjs
│   └── auto-refresh-price-data.mjs
├── README.md
└── README.en.md
```

## 常见问题

### 页面打开后空白或无图表

- 确认 `data.js` 已被正确加载
- 确认使用的是静态服务器，而不是直接双击本地文件
- 检查浏览器控制台是否有资源加载错误

### 横轴末尾出现空年份或空季度

- 当前版本会自动裁掉尾部全空标签
- 如仍出现异常，请检查对应公司的末尾数据是否为 `null` 或被误写入

### 导出 PNG 不够清晰

- 当前导出为高分辨率重绘
- 若仍不满足需求，可继续上调导出倍率

## 免责声明

本项目仅用于数据可视化、产品演示与技术研究，不构成任何投资建议。
