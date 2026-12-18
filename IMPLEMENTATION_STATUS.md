# Atlas × SIFTLINE 产品化执行记录

基线 d803a54，独立分支 codex/atlas-productization。审计依据 ../atlas-siftline-audit-1219。新题验收授权上限 12 题、30 元，两版共用 DeepSeek Flash 限额，归档窗口最多 710 字符，禁邮件。

|任务编号|状态|实际实现|验收证据|剩余事项|下一步|
|---|---|---|---|---|---|
|T1 独立交付|已验收|a65ade5 主研究独立保存，R4 按需附加|offline2-off-read 与 on-read，恢复 R4 返回 72 篇，主报告不变|长期容量监测|回归核对|
|T2 智能研究|已实现|b7dfb55 先范围后抽样、签名与预算锁|I1–5、B1/B3，正式网页封存题运行，负控无正文外发|与原版对照|核验两版费用和语义|
|T3 语义核验|已实现|e7ddc43，新增分组条件消歧和排除相邻品类|首轮 I3/I4 误将分组当同时要求，B3 支持 50，B1 支持 17，复测结果保留|完整四场景定性检查|逐项复核引用|
|T4 工作台与报告|已实现|App、AtlasPage、ReportWizard、atlas-charts、report 和兼容旧稿的读取修复|output/product/screens/01-entry、I2-chart、I2-evidence、I2-report；首轮 IR1–5.html|移动端、导出交互复核|逐屏复核并调整|
|T5 多入口|开发中|personal-mcp、passages、recurring、AutomationCenter、ProjectsPage 共用快照|待联调|权限、时槽及增量实跑|用隔离库实测|
|T1 A01 取证结束后成文超时|已验收|a65ade5 主研究独立保存，R4 按需附加|offline2-off-read 与 on-read，恢复 R4 返回 72 篇，主报告不变|长期容量监测|回归核对|
|T1 A02 归档错误使计划和历史一起不可用|已验收|a65ade5 主研究独立保存，R4 按需附加|offline2-off-read 与 on-read，恢复 R4 返回 72 篇，主报告不变|长期容量监测|回归核对|
|T2 A03 先抽整月再按日过滤|已实现|b7dfb55 先范围后抽样、签名与预算锁|I1–5、B1/B3，正式网页封存题运行，负控无正文外发|与原版对照|核验两版费用和语义|
|T3 A04 否定证据未排除目标主体|已实现|e7ddc43，新增分组条件消歧和排除相邻品类|首轮 I3/I4 误将分组当同时要求，B3 支持 50，B1 支持 17，复测结果保留|完整四场景定性检查|逐项复核引用|
|T3 A05 计划条件在抽取后失守|已实现|e7ddc43，新增分组条件消歧和排除相邻品类|首轮 I3/I4 误将分组当同时要求，B3 支持 50，B1 支持 17，复测结果保留|完整四场景定性检查|逐项复核引用|
|T3 A06 标题越界与同源拆人|已实现|e7ddc43，新增分组条件消歧和排除相邻品类|首轮 I3/I4 误将分组当同时要求，B3 支持 50，B1 支持 17，复测结果保留|完整四场景定性检查|逐项复核引用|
|T3/T5 A07 警告和批准状态脱节|已实现|e7ddc43，新增分组条件消歧和排除相邻品类|首轮 I3/I4 误将分组当同时要求，B3 支持 50，B1 支持 17，复测结果保留|完整四场景定性检查|逐项复核引用|
|T3 A08 旧品类规则污染跨渠道建议|已实现|e7ddc43，新增分组条件消歧和排除相邻品类|首轮 I3/I4 误将分组当同时要求，B3 支持 50，B1 支持 17，复测结果保留|完整四场景定性检查|逐项复核引用|
|T2/T5 A09 真实任意新题模型授权未产品化|已实现|b7dfb55 先范围后抽样、签名与预算锁|I1–5、B1/B3，正式网页封存题运行，负控无正文外发|与原版对照|核验两版费用和语义|
|T4 A10 双入口丢问题和模板|已实现|App、AtlasPage、ReportWizard、atlas-charts、report 和兼容旧稿的读取修复|output/product/screens/01-entry、I2-chart、I2-evidence、I2-report；首轮 IR1–5.html|移动端、导出交互复核|逐屏复核并调整|
|T2 A11 主题截断与中文补词负担|已实现|b7dfb55 先范围后抽样、签名与预算锁|I1–5、B1/B3，正式网页封存题运行，负控无正文外发|与原版对照|核验两版费用和语义|
|T2 A12 无对象仍消耗通用词材料|已实现|b7dfb55 先范围后抽样、签名与预算锁|I1–5、B1/B3，正式网页封存题运行，负控无正文外发|与原版对照|核验两版费用和语义|
|T4 A13 建议在原生筛选中消失|已实现|App、AtlasPage、ReportWizard、atlas-charts、report 和兼容旧稿的读取修复|output/product/screens/01-entry、I2-chart、I2-evidence、I2-report；首轮 IR1–5.html|移动端、导出交互复核|逐屏复核并调整|
|T5 A14 助手和 MCP 引文不能落到原句|开发中|personal-mcp、passages、recurring、AutomationCenter、ProjectsPage 共用快照|待联调|权限、时槽及增量实跑|用隔离库实测|
|T1/T5 A15 研究身份和样本数分裂|已验收|a65ade5 主研究独立保存，R4 按需附加|offline2-off-read 与 on-read，恢复 R4 返回 72 篇，主报告不变|长期容量监测|回归核对|
|T5 A16 追问仅查少量摘录|开发中|personal-mcp、passages、recurring、AutomationCenter、ProjectsPage 共用快照|待联调|权限、时槽及增量实跑|用隔离库实测|
|T4 A17 路径网络图与报告的语义不同|已实现|App、AtlasPage、ReportWizard、atlas-charts、report 和兼容旧稿的读取修复|output/product/screens/01-entry、I2-chart、I2-evidence、I2-report；首轮 IR1–5.html|移动端、导出交互复核|逐屏复核并调整|
|T4 A18 筛选和视觉可达性不完整|已实现|App、AtlasPage、ReportWizard、atlas-charts、report 和兼容旧稿的读取修复|output/product/screens/01-entry、I2-chart、I2-evidence、I2-report；首轮 IR1–5.html|移动端、导出交互复核|逐屏复核并调整|
|T5 A19 周计划重排旧快照且模板固定|开发中|personal-mcp、passages、recurring、AutomationCenter、ProjectsPage 共用快照|待联调|权限、时槽及增量实跑|用隔离库实测|
|T5 A20 灰度和回滚缺混版验证|开发中|personal-mcp、passages、recurring、AutomationCenter、ProjectsPage 共用快照|待联调|权限、时槽及增量实跑|用隔离库实测|
|T1 A21 快照及失败载荷治理不清|已验收|a65ade5 主研究独立保存，R4 按需附加|offline2-off-read 与 on-read，恢复 R4 返回 72 篇，主报告不变|长期容量监测|回归核对|
|T4 A22 指标有数量，决策内容少|已实现|App、AtlasPage、ReportWizard、atlas-charts、report 和兼容旧稿的读取修复|output/product/screens/01-entry、I2-chart、I2-evidence、I2-report；首轮 IR1–5.html|移动端、导出交互复核|逐屏复核并调整|
