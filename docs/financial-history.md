# 历史财报核验口径

本次以 [151deb2](https://github.com/coattail/tech-analysis/commit/151deb2c18f0331d454df76262f4352e52bd3e77) 为基准，核对当时的 802 个营业利润估算值和 601 个缺失申报日。后者限 2005Q1 起有营收的季度。另有[全公司最新一期核验](earnings-automation.md)，与这次历史追溯分开执行。

## 营业利润

| 取数方法 | 季度数 | 核验依据 |
| --- | ---: | --- |
| 财报列示的单季值 | 477 | 原表或同一申报的 SEC XBRL 单季事实，含财报列示的同期比较数 |
| 同一财年累计值相减 | 100 | 年报减去同起点的前三个财季累计数，保留两份来源 |
| 经营科目小计 | 80 | IBM、强生及礼来单季合并报表中可核对的科目之和或差 |
| 无可比合并金额 | 145 | 5 家公司各 29 个季度，数据为空，四季合计缺一季就留空 |

[逐季证据](../data/verified-history.json)的 `opMethod` 区分单季值、累计差额和科目小计，`opDetail` 说明原表科目、精度或计算步骤。美元金额按整美元保存，显示精度受原报表限制。礼来使用扣除经营成本、研发、营销、收购研发及重组费用之后的小计，剔除单列的其他净损益。IBM 和强生按毛利减报表所列经营费用，分别排除单列的知识产权收益、其他收支和利息等。部分财年末差额也以这些小计为基础。科目小计是计算值。

[五家公司的原表及原因](../data/operating-income-review.json)涉及 110 份 10-Q 和 35 份 10-K。银行利息收支属于核心业务。石油企业的合并税前利润包括投资等收益。伯克希尔的分部小计与合并报表有调节项。以上情况均不采用税前利润、分部合计或管理层调整盈利补缺。核对历史范围以外的数据时也应留意供应商和分部口径，尤其是强生与伯克希尔。此次没有逐期重审所有公司的全部历史科目。

ASML 的 25 期与台积电的 55 期同步核对营收、毛利、营业利润、净利、原币及季度汇率。ASML 采用总销售额，包含服务收入。台积电早期按原报告列示范围保留，2005 年为母公司单体口径，另含 2004Q2 至 Q4 三期供滚动计算使用。汇率见 [DEXUSEU](https://fred.stlouisfed.org/series/DEXUSEU) 和 [DEXTAUS](https://fred.stlouisfed.org/series/DEXTAUS)，按季度日均报价方向换算。

## 申报日期

按发行主体、报告期、申报编号核对原始文件。SEC 历史索引使用[申报数据归档](https://github.com/iangow/sec_submissions_data/releases/tag/2026-09-30)的 `filingDate`。如索引报告期与原件冲突，以原件封面为准。美国本土公司采用原始 10-Q 或 10-K。境外公司核对披露当季业绩的 6-K。IREN 2022Q3 仅有[初步业绩申报](https://www.sec.gov/Archives/edgar/data/1878848/000114036122042419/ny20005141x6_6k.htm)，日期采用该次 6-K，未以初步收入替换最终金额。SK 海力士采用韩国 DART 定期报告的首次收件日，官网业绩公告另存 `releaseDates`。

| 原 601 个日期的核验结果 | 数量 |
| --- | ---: |
| SEC 10-Q | 292 |
| SEC 10-K | 63 |
| SEC 6-K | 189 |
| 韩国 DART | 32 |
| 无当季申报证据 | 25 |

25 个空白包括 Meta、特斯拉、Visa、Palantir、ServiceNow、Datadog、Snowflake、Cloudflare 和 SharonAI 的 23 个早期季度，以及 IREN 的 2023Q1 和 2023Q3。招股书和后来引用同期数的申报不作为该季定期申报。额外复核已有日期后，更正 171 个日期，移除 71 个无同期申报依据的后期日期。因此原清单余数与当前全库空白数不同。

## 重放与更新

`operatingScope` 和 `filingScope` 以闭区间分别限定两个字段的复核范围。在范围内增加历史数据时，先将原表链接、期末、金额或日期写入对应公司的 `quarters`。无证据的金额为 null，未核实的日期不展示。刷新与发布均检查此约束。季度范围外的最新数据由[独立核验清单](../data/independent-disclosures.json)和在线采集比对。

```bash
node scripts/backfill-operating-income-history.mjs --dry-run
node scripts/backfill-operating-income-history.mjs
node --test tests/verified-history.test.cjs tests/independent-disclosures.test.cjs
node scripts/earnings-watch.mjs --verify-coverage
```
