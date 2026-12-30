# 财报自动更新

`Watch All Company Earnings` 按每小时第 4 分钟配置计划任务。实际启动时间由 GitHub 调度。每次巡检对照[公司主表](../company-registry.js)核验全部公司的最新季度，并在财报窗口内检查官方附件。窗口外出现已披露但尚未入库的季度，也会触发定向补抓。

同步只更新新季度或新披露的当前季度，保留历史数值。美元以外的报表必须完成汇率转换才能写入；累计数据不能当成单季度。无法解析的公告会转向其他财务来源，仅刷新当前及新季度，再核对最新财报是否确实写入。现金流按更新公司增量补齐，未披露值不估算。

AMD 的 SEC 8-K 被检测到但附件未解析时，会直接读取 AMD Newsroom 的 HTML 合并报表；核对公告日期、报告期、百万美元单位和三个月列后，提取 GAAP 利润、净资产及单季现金流，不等待数据商或 CompanyFacts 更新。解析失败仍保留备用来源，并由最终检查报告财报滞后。

## 采集、验证与发布

定时范围见 [README](../README.md#更新日程与范围)。每日与小时更新共用 `auto-refresh-data` 并发组。采集仅有仓库读取权限，第三方解析代码固定在 [4677293](https://github.com/coattail/Earnings-Image-Studio/commit/46772933901d67364a2959b60bc88160a1d9eace)，依赖锁定在 [requirements.txt](../.github/actions/sync-earnings/requirements.txt)。共享披露快照仍从实时发布源读取。升级时同时变更解析器提交和依赖，复跑全部测试并在工作流摘要确认提交号，回退时将这两者恢复到已验证版本。通过 Actions 仓库变量 `SEC_USER_AGENT` 设置组织名和有效的维护联系方式。未配置时使用本项目网址标识来源。

每次采集输出数据、阶段结果和逐公司诊断。独立验证作业从采集时的同一提交检出干净工作区，仅将候选数据解析为 JSON。检查失败时恢复原值、日期、现金流来源与市值。行情单独校验。无法归属的错误或缺少报告会保留对应整组旧数据。`heldByStage` 按阶段保存未通过记录，`heldCompanies` 为其并集。通过的公司可单独发布，待核验收盘在允许窗口内延后重试，其他失败会在摘要中报告并使运行失败。

写入作业仅复制已通过回归测试的六个文件，普通快进推送至 main，随后派发 Pages。远端已前进时推送会拒绝覆盖。Pages 再次运行测试，按内容更新资源版本，发布后核对线上三份数据脚本及所有非默认公司行情分片。行情分片按公司核对 SHA-256、首末交易日、条数、正数金额及已验证收盘日期，异常时回退到完整文件。

## 逐家公司核验最新财报

在仓库根目录执行以下任一命令。在线检查会生成 `output/independent-disclosures.json`，不改写财务或行情文件。离线命令按清单的核验日期重放，不能证明当日之后没有新的披露。

```bash
# 在线核验全部公司
node scripts/earnings-watch.mjs --verify-coverage

# 对照已归档的财报证据离线复核
node scripts/earnings-watch.mjs --verify-coverage --independent data/independent-disclosures.json

# 只运行核验模块的离线测试
node --test tests/independent-disclosures.test.cjs
```

### 如何读取证据

[离线清单](../data/independent-disclosures.json)记录 2026 年 12 月 30 日逐一核对的 47 家公司。每家列出 CIK、日历季度、实际期末、来源日期、原币营收与净利润、申报或公告链接及季度利润表链接。部分公告由 Quartr 存档。43 家有原文 PDF 的页码和 SHA-256 摘要，优先使用 `release` 指向的文件，其余使用 `source`。例如埃克森美孚的[三季报第 3 页](https://files.quartr.com/reports/b94855690db79933a4b39b4ad5ed8d63-2026-11-16-07-58-53.pdf?ref=U0E=#page=3)列有销售及其他经营收入、归属母公司的净利润。清单中的 `filed` 对应所引记录，不一定是该季最早公告日。核验基准不从本站 `data.js` 反推。

其中 20 家另有同期 SEC CompanyFacts 原始记录可供交叉核对。`xbrl` 记录申报编号、文件链接、报告起点及两项财务字段对应的概念名。沃尔玛和伯克希尔取合并总营收，单独的客户合同收入只覆盖一部分业务。

美元单位按整美元核对。欧元和韩元流量分别采用 FRED 的 [DEXUSEU](https://fred.stlouisfed.org/series/DEXUSEU) 和 [DEXKOUS](https://fred.stlouisfed.org/series/DEXKOUS) 季均值，汇率方向和有效观测数随记录保存。台积电采用公司原报第 2 页脚注的 31.983 新台币兑 1 美元，按归母口径及美元百万位核对，允许半个最小单位的舍入差。海力士合并净利润按独立英文公告数据的 1 亿韩元精度核对。其余数字没有统一的百分比容差。

### 在线核验如何处理新季度

1. `--prepare` 并行检查 SEC 申报目录和 StockAnalysis 的季度利润表，并读取 Earnings-Image-Studio 的公开快照。每个来源内部依次请求，请求间至少留出 650 毫秒。出现 403、429 或连续三次请求失败时，停止继续请求该来源。8-K 和 6-K 的事件日期不能直接作为报表期末。
2. 对已归档季度，现场查询要能解释最近报告期，本站的期末、营收、净利必须通过独立记录比对。数据商单独返回同一期时仍核对归档金额，并在诊断中注明。若没有当期在线印证，只在距离独立清单核验时间不超过 7 天时允许带警告使用归档值。披露日期超过 120 天仍无新的可核对季度时会报错。
3. 对新季度，优先用 SEC CompanyFacts 中同一申报的单季金额。年报缺单季流量时，只有同币种、同概念、同财年起点的九个月累计项可用于相减。另一条验证路径要求可核实的发行人公告数据和相同报告期的第二份季度利润表相符。单一数据商、只有申报日期、币种或期间不明、汇率缺失都不能确认新一季。新的美元以外报表还需完成汇率核验。
4. `--verify` 在同步和回退完成后再比对候选数据。在线核验文件超过 24 小时必须重新采集。公司缺失、错季、仍带预测标记、金额无法对账都会写入 `earnings-verify` 的逐公司失败列表，发布时保留该公司的已验证版本。每日的 `--verify-coverage` 发现缺项后会先尝试执行完整的财报同步。

在对应 Actions 运行的诊断附件中查看 `output/independent-disclosures.json`。先看 `issues` 中的公司和原因，再看 `warnings` 中的来源降级提示以及公司记录的 `confirmations`。存档到期、出现更正公告或确需调整会计口径时，逐项检查链接和原件，更新独立证据、币种、精度及核验日期，再分别运行在线与离线检查。请勿用本站当前数值替代上游证据。

## 调度检查与恢复

`python3 scripts/check_earnings_scheduler.py --check-only` 可从 GitHub Actions 以外的监测主机运行。默认读取本公开仓库，可指定 `--repo owner/repo`、`--workflow earnings-watch.yml` 和环境变量 `GH_TOKEN`。可由独立监控每 15 分钟执行并对非零退出告警。0 表示健康，1 表示巡检异常，2 表示监测接口或派发失败。命令本身不创建定时器。

看门狗按最近 100 次 main 运行中最后成功完成的时间判断。超过 90 分钟、最近完成失败、排队或执行超过 30 分钟时发出告警。仅 `--recover` 允许补派，有在途任务或 90 分钟内已手动触发时抑制重复派发。派发本身不会清除告警，直到巡检成功。仓库内任务仍依赖 GitHub 调度，外部监测需另有运行环境。邮件通知由 GitHub 账户设置决定。

## 复测

使用 Node.js 22、Python 3.11 和可运行的无头 Chromium。站点无打包步骤。以下命令在仓库根目录执行，浏览器测试仅访问临时本地站点。自动化使用 Ubuntu 上预装的 Chrome。

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r .github/actions/sync-earnings/requirements.txt
node scripts/version-pages-data.mjs .
node --test tests/*.test.cjs
.venv/bin/python -m unittest discover -s tests -p 'test_*.py'
npm install --prefix .venv/browser --ignore-scripts playwright@1.58.2
.venv/browser/node_modules/.bin/playwright install chromium --only-shell
NODE_PATH="$PWD/.venv/browser/node_modules" node scripts/browser-regression.cjs
```

已安装浏览器时可省略安装 Chromium 的一行，运行测试时设置 `CHROMIUM_PATH`。首屏脚本总量上限为 2,600,000 字节，逐文件 gzip 合计上限为 625,000 字节。两者均为构建预算。运行时流量还受缓存、字体、图标与网络压缩影响。

## 历史排障记录

2026-11-04 排障：11 月 3 日 21:39 UTC 的巡检已发现 AMD 新 8-K，但附件没有解析出季度值，备用来源仍止于 2026Q2，最终检查报 `AMD: release detected but financial data still lags`。当天每日刷新还因 SharonAI 的金额校验失败退出，导致其他公司的有效变化没有走到提交步骤。以上两条路径已修复；AMD 2026Q3 官方数值与现金流来源同时保存，后续刷新会重新应用。

2026-11-18 排障：英伟达 FY2027 Q3 在本站记为 2026Q4。巡检识别了 SEC 8-K Exhibit 99.3，并写入利润表数据，但解析结果漏掉同一附件中的期末净资产及单季现金流。现金流刷新只确认取到历史数据，最终检查只确认营收、净利润和披露日期，因此任务显示成功。已按官方附件回填，站内自由现金流按「经营现金流减现金资本开支」计算。[当时的 Actions 运行](https://github.com/coattail/tech-analysis/actions/runs/44187350376) · [SEC 官方附件](https://www.sec.gov/Archives/edgar/data/1045810/000104581026000088/supplementalfinancialinfor.htm)

小时巡检会在美元 HTML 财报及同一 SEC 申报的其他 HTML 附件中查找期末净资产和单季现金流，并保留现金流的来源。小时巡检和每日完整刷新都会检查每家公司的近期财报。已经抓取到的字段以及此前连续两个实际季度披露的字段有缺项时，任务会列出公司、季度和指标。披露日起约三周内，小时巡检会重试同一份财报。已核实的部分数据可以先发布。Pages 部署完成后，会按公开 HTML 引用的版本读取完整数据文件，与部署内容逐字节比对。
