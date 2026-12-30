# 财报自动更新

`Watch All Company Earnings` 全年全天按小时触发（每小时第 4 分钟），检查处于财报窗口的公司。它一次读取 Earnings-Image-Studio 已发布的数据，按股票代码匹配公司，并用相同的官方附件解析器独立检查本平台自己的公司列表，覆盖仅在本平台跟踪的公司。

同步只更新新季度或新披露的当前季度，保留历史数值。美元以外的报表必须完成汇率转换才能写入；累计数据不能当成单季度。无法解析的公告会转向其他财务来源，仅刷新当前及新季度，再核对最新财报是否确实写入。现金流按更新公司增量补齐，未披露值不估算。

AMD 的 SEC 8-K 被检测到但附件未解析时，会直接读取 AMD Newsroom 的 HTML 合并报表；核对公告日期、报告期、百万美元单位和三个月列后，提取 GAAP 利润、净资产及单季现金流，不等待数据商或 CompanyFacts 更新。解析失败仍保留备用来源，并由最终检查报告财报滞后。

## 采集、验证与发布

定时范围见 [README](../README.md#更新日程与范围)。每日与小时更新共用 `auto-refresh-data` 并发组。采集仅有仓库读取权限，第三方解析代码固定在 [4677293](https://github.com/coattail/Earnings-Image-Studio/commit/46772933901d67364a2959b60bc88160a1d9eace)，依赖锁定在 [requirements.txt](../.github/actions/sync-earnings/requirements.txt)。共享披露快照仍从实时发布源读取。升级时同时变更解析器提交和依赖，复跑全部测试并在工作流摘要确认提交号，回退时将这两者恢复到已验证版本。通过 Actions 仓库变量 `SEC_USER_AGENT` 设置组织名和有效的维护联系方式。未配置时使用本项目网址标识来源。

每次采集输出数据、阶段结果和逐公司诊断。独立验证作业从采集时的同一提交检出干净工作区，仅将候选数据解析为 JSON。检查失败时恢复原值、日期、现金流来源与市值。行情单独校验。无法归属的错误或缺少报告会保留对应整组旧数据。`heldByStage` 按阶段保存未通过记录，`heldCompanies` 为其并集。通过的公司可单独发布，待核验收盘在允许窗口内延后重试，其他失败会在摘要中报告并使运行失败。

写入作业仅复制已通过回归测试的六个文件，普通快进推送至 main，随后派发 Pages。远端已前进时推送会拒绝覆盖。Pages 再次运行测试，按内容更新资源版本，发布后核对线上三份数据脚本及所有非默认公司行情分片。行情分片按公司核对 SHA-256、首末交易日、条数、正数金额及已验证收盘日期，异常时回退到完整文件。

## 独立检查与恢复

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
