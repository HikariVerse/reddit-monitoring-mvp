# Atlas × SIFTLINE 产品化执行记录

基线 d803a54，独立分支 codex/atlas-productization。审计依据 ../atlas-siftline-audit-1219。新题验收授权上限 12 题、30 元，两版共用 DeepSeek Flash 限额，归档窗口最多 710 字符，禁邮件。

|任务编号|状态|实际实现|验收证据|剩余事项|下一步|
|---|---|---|---|---|---|
|T1 独立交付|已验收|a65ade5 主研究独立保存，R4 按需附加|offline2-off-read 与 on-read，恢复 R4 返回 72 篇，主报告不变|长期容量监测|回归核对|
|T2 智能研究|已实现|b7dfb55 先范围后抽样、签名与预算锁|I1–5、B1/B3，正式网页封存题运行，负控无正文外发|与原版对照|核验两版费用和语义|
|T3 语义核验|已实现|e7ddc43，新增分组条件消歧和排除相邻品类|首轮 I3/I4 误将分组当同时要求，B3 支持 50，B1 支持 17，复测结果保留|完整四场景定性检查|逐项复核引用|
|T4 工作台与报告|已实现|App、AtlasPage、ReportWizard、atlas-charts、report 和兼容旧稿的读取修复|output/product/screens/01-entry、I2-chart、I2-evidence、I2-report；首轮 IR1–5.html|移动端、导出交互复核|逐屏复核并调整|
|T5 多入口|已验收|personal-mcp、passages、recurring、AutomationCenter、ProjectsPage 共用快照|channels.json、scheduled.json、rollback.json 和 screens/assistant-hit|双语词表覆盖有限，增量限同版本|跟踪新语种与跨版重新建基线|
|T1 A01 取证结束后成文超时|已验收|a65ade5 主研究独立保存，R4 按需附加|offline2-off-read 与 on-read，恢复 R4 返回 72 篇，主报告不变|长期容量监测|回归核对|
|T1 A02 归档错误使计划和历史一起不可用|已验收|归档清单失效不影响历史读取，来源变化拒绝访问|rollback.json 归档不可用读 200、撤权 403|新题仍需归档|恢复归档重试新题|
|T2 A03 先抽整月再按日过滤|已验收|b7dfb55 查询先按日和社区约束|scope-test.json 单日 119，整月 4007 取 180|有界样本|保留日期回归|
|T3 A04 否定证据未排除目标主体|已实现|e7ddc43，新增分组条件消歧和排除相邻品类|首轮 I3/I4 误将分组当同时要求，B3 支持 50，B1 支持 17，复测结果保留|完整四场景定性检查|逐项复核引用|
|T3 A05 计划条件在抽取后失守|已实现|e7ddc43，新增分组条件消歧和排除相邻品类|首轮 I3/I4 误将分组当同时要求，B3 支持 50，B1 支持 17，复测结果保留|完整四场景定性检查|逐项复核引用|
|T3 A06 标题越界与同源拆人|已实现|e7ddc43，新增分组条件消歧和排除相邻品类|首轮 I3/I4 误将分组当同时要求，B3 支持 50，B1 支持 17，复测结果保留|完整四场景定性检查|逐项复核引用|
|T3/T5 A07 警告和批准状态脱节|已实现|e7ddc43，新增分组条件消歧和排除相邻品类|首轮 I3/I4 误将分组当同时要求，B3 支持 50，B1 支持 17，复测结果保留|完整四场景定性检查|逐项复核引用|
|T3 A08 旧品类规则污染跨渠道建议|已实现|e7ddc43，新增分组条件消歧和排除相邻品类|首轮 I3/I4 误将分组当同时要求，B3 支持 50，B1 支持 17，复测结果保留|完整四场景定性检查|逐项复核引用|
|T2/T5 A09 真实任意新题模型授权未产品化|已验收|b7dfb55 签名计划、单题与部署额度、owner 授权|ui.ndjson、receipts.ndjson，5 个新问题，335 次集成调用|当前关闭外发|按部署授权启用|
|T4 A10 双入口丢问题和模板|已实现|App、AtlasPage、ReportWizard、atlas-charts、report 和兼容旧稿的读取修复|output/product/screens/01-entry、I2-chart、I2-evidence、I2-report；首轮 IR1–5.html|移动端、导出交互复核|逐屏复核并调整|
|T2 A11 主题截断与中文补词负担|已实现|b7dfb55 先范围后抽样、签名与预算锁|I1–5、B1/B3，正式网页封存题运行，负控无正文外发|与原版对照|核验两版费用和语义|
|T2 A12 无对象仍消耗通用词材料|已验收|无对象停止抽取|IS5.json，2 次规划，0 证据窗口|对象别名漏检风险|零结果建议补别名|
|T4 A13 建议在原生筛选中消失|已实现|App、AtlasPage、ReportWizard、atlas-charts、report 和兼容旧稿的读取修复|output/product/screens/01-entry、I2-chart、I2-evidence、I2-report；首轮 IR1–5.html|移动端、导出交互复核|逐屏复核并调整|
|T5 A14 助手和 MCP 引文不能落到原句|已验收|原文窗口与偏移深链，研究空间与助手联动|channels.json、screens/raw、window、assistant-hit|证据过期后链接失效|观察定位失败率|
|T1/T5 A15 研究身份和样本数分裂|已验收|a65ade5 主研究独立保存，R4 按需附加|offline2-off-read 与 on-read，恢复 R4 返回 72 篇，主报告不变|长期容量监测|回归核对|
|T5 A16 追问仅查少量摘录|已验收|passages 对归档窗口跨语言排序，MCP follow_up 与助手共用|channels.json，80 窗口内中英文检索，撤销后 401|非全语种翻译|补充真实未命中词汇|
|T4 A17 路径网络图与报告的语义不同|已实现|App、AtlasPage、ReportWizard、atlas-charts、report 和兼容旧稿的读取修复|output/product/screens/01-entry、I2-chart、I2-evidence、I2-report；首轮 IR1–5.html|移动端、导出交互复核|逐屏复核并调整|
|T4 A18 筛选和视觉可达性不完整|已实现|App、AtlasPage、ReportWizard、atlas-charts、report 和兼容旧稿的读取修复|output/product/screens/01-entry、I2-chart、I2-evidence、I2-report；首轮 IR1–5.html|移动端、导出交互复核|逐屏复核并调整|
|T5 A19 周计划重排旧快照且模板固定|已验收|recurring 以已提交的增量快照作为水位，模板随研究|scheduled.json，9+80 窗口、无新增跳过、固定复用，邮件关闭|限同版归档免费研究|版本切换须新建基线|
|T5 A20 灰度和回滚缺混版验证|已验收|原分支与新分支同库只读演练|rollback.json，读 200、写 403、费用挂账 0|不做逆向删表|按只读流程回退|
|T1 A21 快照及失败载荷治理不清|已验收|快照依赖保护与失败载荷清理，集成库测试|tests/integration/atlas-postgres.test.ts，focused.log|待长期容量趋势|持续监测保留量|
|T4 A22 指标有数量，决策内容少|已实现|App、AtlasPage、ReportWizard、atlas-charts、report 和兼容旧稿的读取修复|output/product/screens/01-entry、I2-chart、I2-evidence、I2-report；首轮 IR1–5.html|移动端、导出交互复核|逐屏复核并调整|
