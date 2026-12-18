# Atlas × SIFTLINE 产品化执行记录

2026-12-19 本地验收。已验收表示该项机制在注明的范围内有运行证据。自动稿仍可能需要业务复核。目录中的早期报告保留当时结论，阅读请以本页指明的版本为准。

## 版本和复现

- 0be8fd8 建立台账，a65ade5 完成独立交付，b7dfb55 接入新题、检索和计费，e7ddc43 核验语义，b4a9c5f 改造工作台与报告，4ed8b35 打通各入口。f33d5cd 进一步修正动作对象、意向错配、复核提示、项目权限和跨语言检索。
- 本机运行目录下的 `output/product/start.ps1` 只启动本地模式。验收专用启动器沿用原开发账号，在独立验收库读取快照，使用回环端口 15993 和 31993。该脚本及验收数据不进入 Git。无邮件，不留启用的测试计划。
- 生产代码使用 ATLAS_ENABLED、ATLAS_WRITE、ATLAS_SCHEDULE 分别控制入口、写入和计划。归档与模型路径使用 ATLAS_DATA、ATLAS_MODEL、ATLAS_PYTHON。正式付费新题还需启用 ATLAS_MODEL_ENABLED、设置独立的正整数累计预算 ATLAS_BUDGET_MICRO_CNY、服务端密钥和可用的报告模型环境配置。一次性验收许可不用于日常运行。关闭模型不影响已保存成果。
- 回退时先暂停计划与新写入，核对运行中任务和模型预留，保留新表和数据，切回 d803a54 只读服务。两版分别对同一验收库实测过登录、读写隔离和来源授权。未演练双版本同时写入。
- `output/product/evidence` 内的 FS1、FS2、FS3、GS4 是最终研究，FR1、FR2、FR3、GR4 是对应原生 JSON 及离线 HTML。I5 是负控。B1–4、C4 是正式网页提交记录。I1–4 和早期 P、V 版本保留用于追查修正过程。原版在 `output/product/original`，截图在 `output/product/screens`。
- 全量 PG16 回归 114 项，后续再跑 Atlas 权限和预算集成 2 项，最终单测 301 项，Python 关系核验 6 项。构建、类型、架构与文档校验通过。API 和网页 lint 共 36 项警告，另有大包提示。详见本机日志 postgres-final.log、pg-final-claims.log、unit-final-claims.log、claims.log 和构建日志。

## 验收范围

基线 d803a54，独立分支 codex/atlas-productization。审计依据 ../atlas-siftline-audit-1219。新题验收授权上限 12 题、30 元，两版共用 DeepSeek Flash 限额，归档窗口最多 710 字符，禁邮件。

|任务编号|状态|实际实现|验收证据|剩余事项|下一步|
|---|---|---|---|---|---|
|T1 独立交付|已验收|a65ade5 主研究独立保存，R4 按需附加|offline2-off-read.json、offline2-on-read.json、rollback.json|容量趋势待长期监测|上线后按周检查|
|T2 智能研究|已验收|b7dfb55，b4a9c5f 开放规划与范围修复|I1–I5，B1–B4 与 original/O1–O4 同题对照|小样本，不推断普遍优势|按场景扩充独立盲评|
|T3 语义核验|已验收|e7ddc43、b4a9c5f 和动作宾语二次核对|CS4、GS4 与 BS4 对照，claims.log，delivery-verified.json|自动审阅不能替代人工判断|复核条件、动机和相邻产品|
|T4 工作台与报告|已验收|b4a9c5f、4ed8b35，统一入口、共享图表与证据|screens、delivery-verified.json，筛选复核和离线打开|小屏表格可横滚，英文未全覆盖|按使用频率完善多语种文案|
|T5 多入口|已验收|4ed8b35 研究对象与助手、MCP、研究空间、计划共用|channels.json、scheduled.json、rollback.json 和 screens/assistant-hit|同版本、按未覆盖日期追加，站内交付|监测追问零命中和计划跳过|
|T1 A01 取证结束后成文超时|已验收|a65ade5 独立事务，R4 另行排队|offline2.json 6.16 秒，R4 不可用仍可阅读和导出|纯数据小样本|持续观测长任务|
|T1 A02 归档错误使计划和历史一起不可用|已验收|归档清单失效不影响历史读取，来源变化拒绝访问|rollback.json 归档不可用读 200、撤权 403|新题仍需归档|恢复归档重试新题|
|T2 A03 先抽整月再按日过滤|已验收|b7dfb55 查询先按日和社区约束|scope-test.json 单日 119，整月 4007 取 180|有界样本|保留日期回归|
|T3 A04 否定证据未排除目标主体|已验收|e7ddc43 加同一发言目标否认复核|claims.log 不同版本否定，动作对象回归|代词、双重否定仍需人工复核|抽查待核分组|
|T3 A05 计划条件在抽取后失守|已验收|b4a9c5f 区分对象边界、分组与必要条件|I3/I4 同时约束导致零保留，B3/B4 重试，claims.log 逐项缺失|必要条件由模型归纳|复核漏条件样本|
|T3 A06 标题越界与同源拆人|已验收|review.ts、claims.py 按发言与串去重，历史含歧义数量在阅读时收敛|atlas-product.test.ts 同源两事实，B4 动作对象复查|历史已签发报告保留原文|使用新版快照重成文|
|T3/T5 A07 警告和批准状态脱节|已验收|review 统一判断与复核提示，未通过不得固定推送|FS2、GS4 partial，G4-report 封面提示，BS4 兼容检查|审批仅自动门槛|重大结论人工复核|
|T3 A08 旧品类规则污染跨渠道建议|已验收|consumer.ts 按产品语境限定旧规则，Atlas 不混用 R4 建议|atlas-product.test.ts，B1–B4 四类输出|旧分析保留独立口径|扩充跨品类反例|
|T2/T5 A09 真实任意新题模型授权未产品化|已验收|b7dfb55 签名计划、单题与部署额度、owner 授权|ui.ndjson、receipts.ndjson，5 个不同新题，349 次集成模型调用|当前关闭外发|按部署授权启用|
|T4 A10 双入口丢问题和模板|已验收|报告向导传问题、对象、模板、日期、评论，按账号存草稿|wizard-brief、wizard-plan 与 ui.ndjson|草稿仅本次会话|继续测试不同模板|
|T2 A11 主题截断与中文补词负担|已验收|完整问题 600 字符与别名拆分，自动英文规划|B1 纯中文生成 travel stroller 等词组，B3 双对象|免费模式依赖英文对象词|提示未命中时检查别名|
|T2 A12 无对象仍消耗通用词材料|已验收|无对象停止抽取|IS5.json，2 次规划，0 证据窗口|对象别名漏检风险|零结果建议补别名|
|T4 A13 建议在原生筛选中消失|已验收|4ed8b35 建议与假设分型，反例单独取证|reader-filter 可见 5 条，delivery-verified.json 引文对照|原始快照保留历史分类|用现版重成文|
|T5 A14 助手和 MCP 引文不能落到原句|已验收|原文窗口与偏移深链，研究空间与助手联动|channels.json、screens/raw、window、assistant-hit|证据过期后链接失效|观察定位失败率|
|T1/T5 A15 研究身份和样本数分裂|已验收|a65ade5 快照 ID 唯一，R4 附加 ID 独立|F1–3、G4 同 ID，channels、scheduled.json 复用验证|不同口径不得合计|表头保留口径说明|
|T5 A16 追问仅查少量摘录|已验收|passages 对归档窗口跨语言排序，MCP follow_up 与助手共用|channels.json，80 窗口内中英文检索，撤销后 401|非全语种翻译|补充真实未命中词汇|
|T4 A17 路径网络图与报告的语义不同|已验收|atlas-charts.ts 按原成员生成在线图及明细表|delivery-verified.json 372 点，F3-chart、offline-chart|交互关系图导出为同成员表，首屏 24 组|重点抽查大表|
|T4 A18 筛选和视觉可达性不完整|已验收|真实筛选重算，按钮和弹窗焦点，窄屏折行|filtered、filtered-point、key-390/768/1440，Esc 恢复焦点|不等同于完整无障碍认证|读屏器人工巡检|
|T5 A19 周计划重排旧快照且模板固定|已验收|recurring 以已提交的增量快照作为水位，模板随研究|scheduled.json，9+80 窗口、无新增跳过、固定复用，邮件关闭|限同版归档免费研究|版本切换须新建基线|
|T5 A20 灰度和回滚缺混版验证|已验收|原分支与新分支同库只读演练|rollback.json，读 200、写 403、费用挂账 0|不做逆向删表|按只读流程回退|
|T1 A21 快照及失败载荷治理不清|已验收|快照依赖保护与失败载荷清理，集成库测试|tests/integration/atlas-postgres.test.ts，focused.log|待长期容量趋势|持续监测保留量|
|T4 A22 指标有数量，决策内容少|已验收|对照条件、反例、建议与验证动作成组呈现|finding、FR1–3、GR4，17 条发现|意向与讨论量不能估销量|以实测或付费试用验证|
