# SIFTLINE × AtlasLab 2.1

本机集成分支 `codex/atlas-siftline-integration`。原工程 44a421a，含在研业务文件的隔离快照 0f3b176。独立数据库、账号、报告、作业与两个开发端口均在本机。运行证据在 `output/atlas`，不提交凭据、数据或归档。

## 体验与重启

打开 [研究工作台](http://127.0.0.1:15989/explore?view=atlas)。测试账号保存在 `output/atlas/login.txt`，仅用于本机。可从已完成研究点“图表与分析算子”，选择条件对比、属性网络或实际行为，使用“逐组核对原声”键盘下钻。报告可从工作台、报告库双向进入。支持本机导出。关闭投递的周计划只复用固定快照，不会滚动扩样。手动追加日期创建子研究。

在 PowerShell 7 的仓库根目录执行。已运行时无需重复启动。

```powershell
./scripts/atlas-local.ps1 init
# 两个终端分别运行
./scripts/atlas-local.ps1 api
./scripts/atlas-local.ps1 web
```

依赖为 Docker Desktop、Node 24、根目录与 apps/web 的 npm 依赖、现有 Python 环境及 E5 权重。开发脚本默认取 `D:\reddit-data\open-packages`、`D:\reddit-data\AtlasLab\v2.1` 及其 .venv。分别由 ATLAS_DATA、ATLAS_MODEL、ATLAS_PYTHON 指定。PG16 仅监听回环 55528，R4 仅监听 19788，归档只读挂载，主机候选读取使用 SQLite immutable 和 DuckDB，未改写源文件。API 31989，Vite 15989。保留 development.json 与命名卷 atlasint-data 配对。禁止发布 output 目录。现有 SIFTLINE 的数据库和容器均不参与这些命令。

### 计算和访问

宿主负责账户、来源、检索、幂等、收支、持久化。研究进程只拿受限环境变量，通过标准流申请候选或已获许可的逐步推理。默认 CPU 子进程，临时目录按调用隔离。可用 `./scripts/atlas-local.ps1 image` 复用本机 R4 镜像离线构建 `siftline-atlas:2.1-local`，再设置 ATLAS_ISOLATE=1 启动 API 使用容器依次加载仅两个只读模型文件。计算容器禁网、无数据库凭据、只读根文件系统、4 核、4 GiB、临时文件系统 512 MiB。Docker 启动器仅用于受控宿主，不向 Web 容器授予 Docker socket。归档读取进程独立，必须和 R4 指向同版数据。ATLAS_CONCURRENCY 控制计算并发，默认 3。

新题默认本地检索，中文问句请补英文主题词。英文词项为待核检索线索，不能读成已行动或用户比例。平台已存的核验成果可筛选、复用、追问。外部模型仅供这次受限验收，按授权白名单、角色、次数、窗口长度、单题及累计金额约束。识别不到费用时保留预留并停止。冻结题不可作为开放商业调用的配置。自动稿未通过独立双评，禁止无人值守发布。

## 合约与生命周期

浏览器取登录会话，路径均以 /v1 为前缀。见 packages/contracts/src/research-engine.ts。沿用同源、访问控制、授权来源、历史快照和请求频限。

|请求|行为|
|---|---|
|POST /research/plans|传 ResearchIntent。返回归档范围、选项、按档位的候选/精读/轮数上限及十分钟有效的签名。无任务、无模型调用。|
|POST /research/runs|传 intent、planToken，附 Idempotency-Key。同一账号同键同输入只建一个 report_run，改输入冲突。返回 202 及 runId、pollUrl。|
|GET /reports/runs/:id 及 POST /reports/runs/:id/action|查看进度、取消、重试、基于原快照重新整理章节。依据 stepProgress.studyId 打开快照。已有章节的子报告保留父 ID，当前支持按已存统计重述，不开放模型重写。|
|GET /research/studies 和 /research/studies/:id|列表只含当前归档、本人有权查看的最近 50 项。详情提供 manifest、coverage、quality、review、report、analysis、charts、usage。fields 以逗号选取字段，outputs 决定默认投影。|
|GET /research/studies/:id/knowledge|按 fact 或 text 检索有效事实，offset 分页，每页 40 条，返回事实与对应窗口。|
|GET /research/studies/:id/windows|按 text 和 month 核查本人发言，含未采信记录，每页 8 条。未计入材料不可用作结论。|
|POST /research/studies/:id/analysis/:op|传 filters，十个枚举见契约。复用现有结果或独立计算，不创建收费任务。支持原文直提、亲历、对象、主题、场景、立场、社区、日期和最低串数。|
|POST /explore/evidence|传 studyId、evidenceId、可选 intersectEvidenceIds、offset、limit。按来源求交。n 是讨论串，point.total 是发言，factCount 是事实数，原话为 Unicode 码点半开区间。|
|GET /research/studies/:id/delivery-preview|返回模拟主题和正文，无收件人、无传输。自动稿禁止进入邮件授权和发送流程。|

```json
{"question":"Shokz 跑步佩戴有哪些舒适度反馈？","topic":"Shokz","depth":"quick","objective":"analysis","strategy":"fresh","modelPolicy":"off","scope":{"sourceMode":"archive","includeComments":true,"fromUtc":"2026-08-01T00:00:00Z","toExclusiveUtc":"2026-09-01T00:00:00Z"}}
```

quick、standard、deep 上限分别为 180/80/1、520/300/2、1400/1350/3。本地模式一次检索。reuse 固定 baseStudyId 和原问题，extend 保持来源、问题、起点、主题、社区及深度不变，向后追加整 UTC 日。新归档版本拒绝旧版混算。统计仅覆盖取样发言，未观测到不能推断事件不存在。

助手与 MCP 复用 readBrief、evidencePage 和 research-actions。MCP 的 study、evidence、create_report、report_run 受原 scope 和业务写入额度限制。定时器沿用 SIFTLINE 的 revision、时槽、授权及取消校验。报告来自同一快照，原生静态表图取每节前十组，完整明细保存在研究面板。

## 停用与恢复

部署环境缺少 ATLAS_ENABLED=1 时关闭研究 API。开发脚本默认启用读写和固定计划。设置 ATLAS_SCHEDULE=0 阻止计划执行，ATLAS_WRITE=0 切到只读，ATLAS_ENABLED=0 停用新研究接口。模型默认禁用，投递被独立拦截。切换前停止提交，等待执行中任务完成或取消后再重启 API。未知支出先对账，禁止删除账本后重试。

完全退出本机试点时，停止上述两个终端并用 `docker stop atlasint-r4 atlasint-pg` 停止独立容器。保留卷和两份迁移，继续使用原 SIFTLINE 工作区。不要将未验证的库降级或删除已有用户数据。独立工作树不需要回写原分支。
