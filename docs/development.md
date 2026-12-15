# 开发、验证与运行

## 工作区与运行版本

按当前任务选择工作区和目标分支。并行开发时留意既有改动、共享端口和数据卷。安装依赖会替换本地依赖目录，`build:api` 会清空根 `dist`。需要隔离时可用独立工作区或实例。切换分支不会备份未提交改动。

## 本机完整开发与验收

Docker/WSL 的资源配额独立，按实际可见资源与输入规模调整。重分析默认以可见逻辑线程减一分配共享预算，`BI_CPU_CORES` 可覆盖。采集 Worker 的 `WORKER_CONCURRENCY`、报告模型并发、DuckDB 查询和分析任务有各自预算，调优时一并观察主业务延迟、RAM 和显存。

准备仓外私有环境文件。设置 `POSTGRES_PASSWORD`（URL 安全字符）、`SESSION_SECRET`（至少 32 字符，独立于归档凭证）、`APP_ORIGIN=https://localhost:8443`、`SITE_ADDRESS=https://localhost`、`HTTPS_PORT=8443`、`TLS_CONFIG=tls internal`。完整配置还需设置 `ARCHIVE_ROOT_HOST`（已有合规归档目录）和 `ARCHIVE_SERVICE_TOKEN`（至少 32 个可打印 ASCII 字符）。默认挂载本机 `output/` 的已有模型，也可用 `POTION_MODEL_HOST` 和 `ANALYTICS_MODEL_HOST` 指向别处。配置仅挂载目录，数据库使用对应 Compose 项目的卷。

```powershell
$localEnv = Read-Host '输入仓外本机环境配置文件路径'
docker compose --env-file $localEnv -p siftline-local -f docker-compose.yml -f deploy/local.compose.yml up --build -d --wait
curl.exe -kfsS https://localhost:8443/readyz
```

上面使用 CPU 配置。NVIDIA 容器可用时，将 `-f deploy/local-gpu.compose.yml` 附在 CPU overlay 后，安装 GPU 推理后端并启用探测。使用相同项目名会更新该开发栈，调整环境前核对目标及其数据库卷。代理端口默认根据环境文件设置，完整配置另将 PG 绑定为 `127.0.0.1:55440`，可用 `LOCAL_POSTGRES_PORT` 调整。网页 API 使用 `/api/v1/*`，代理到 Fastify 的 `/v1/*`。

归档来源注册、权限、模型、CPU/GPU 配置和回退见 [R4 操作](r4-archive.md)。智能报告 LLM 支持管理员在「运维管理 → AI 模型服务」（`/sources?tab=models`）中加密配置并即时生效（优先级：已启用数据库配置 → 完整部署环境变量 `REPORT_LLM_*` → 纯数据模式；停用后强制纯数据模式，不回退环境变量）。外部采集需要显式启用、受限配额与来源授权。

### 源码开发

Node 24+、PostgreSQL 16；R4 插件需要 Python 3.11+，构建镜像使用 3.12。连接明确的开发数据库，以[环境变量示例](../deploy/env/app.env.example)准备配置。

```powershell
npm ci --ignore-scripts
npm --prefix apps/web ci --ignore-scripts
npm run db:migrate
npm run app:api
# 在另一终端启动 Web
npm --prefix apps/web run dev
```

宿主 Vite 联调使用其实际 origin 作为 `APP_ORIGIN`，确需 HTTP 时仅在本地设置 `ALLOW_HTTP_DEV=true`。编译运行可使用 `npm run build:api` 后 `npm run start:api`。

## 可选验证入口

按实际影响选择或组合，低风险改动可直接检查。命令见 [package.json](../package.json)。

- `lint:policy` 检查私密文件、链接与迁移，`lint:arch` 检查浏览器与服务端隔离及敏感数据访问。`typecheck`、`lint:api`、`lint:web` 和 `check:openapi` 可分别使用。
- 单个用例文件可用 `node --import tsx --test <文件>`。涉及持久化的 `test:postgres` 或 `smoke:compiled` 使用一次性 PG16，`TEST_SOURCE_DATABASE_URL` 指向回环地址上的 `source_validation_*` 测试库。
- 前端可检查实际页面、`build:web` 与 `check:web-bundle`，或选用[面板样例](../tests/browser/explore-panels/README.md)。`test:browser` 用于跨端流程。R4 可用 `python -m pytest -p no:cacheprovider <测试路径>`，分析依赖见 [R4 手册](r4-archive.md)。

[CI](../.github/workflows/verify.yml)按[路径](../scripts/ci-scope.mjs)选择任务。需要完整浏览器流程时可在 PR 下一次更新前加 `run-e2e` 标签，或手动触发完整工作流。

## 轻量部署与运维

### 研究助手、自动化与个人接入

升级应用和调度进程前，先备份并按现有迁移流程应用当前版本的全部迁移。077 新增个人凭据摘要，078 新增期限、分组及研究配额，079 新增投递记录。原有套餐持续有效，默认 Free / Pro 每日研究任务为 10 / 100、启用计划为 3 / 20、自定义最短间隔为 1440 / 60 分钟。升级前核对存量计划，超出权益的计划触发时可能暂停。调整后由用户恢复。角色及采集预算独立生效。

研究助手按需使用既有报告模型。未启用模型时仍可读简报、查进度和搜索使用指南。外部 MCP 客户端通过 HTTPS 代理接入时需保留 Authorization 请求头，请勿将其写入日志。接入工具和范围见[业务契约](contracts.md)。

报告邮件默认仅本地预览。真实投递需要显式配置 `REPORT_EMAIL_ENABLED=true`、`AUTH_EMAIL_FROM` 和 `RESEND_API_KEY`，并由用户在运行历史中确认本人已验证邮箱。仅有近期证据的结果可发送。服务商受理不等同于收件箱送达，结果未知时不要重复投递。自动发送还需本人在启用中的计划上预览当前版本并单独授权。修改配置、暂停或撤回都会停止后续自动邮件。手动执行不会产生自动投递。最近七天内没有新引用的结果不会自动提交，超过 24 小时仍未处理的投递会过期。

### 周期报告与后台运行

在目标环境核对数据库、迁移权限、API 会话配置、模型预算、来源采集与邮件开关。生产环境先备份，使用同一版本依次执行 `npm run build`、`npm run db:migrate:compiled`、`npm run start:api`。最后一步会同时启动 API、采集、AI 同步、报告和邮件检查。先在隔离环境验证，避免启动指向真实服务的副本。用部署平台保持 API 进程常驻、异常重启并保留日志。静态 Web、单独调用 buildApp 或按需休眠的 API 无法保证准时执行。

调度与投递分别在启动时立即检查，之后默认每 30 秒轮询，可用 `REPORT_SCHEDULER_TICK_MS` 调整，最低 5 秒。登录后在设置中的自动化中心或 `GET /v1/reports/schedules/health` 查看两个通道最近一次成功时间。超过三个轮询周期且超过 90 秒无成功检查就会提示延迟。邮件检查在线只表示后台在运行，真实投递还依赖配置、授权和额度。若检查持续延迟，核对进程、迁移版本、数据库连接、长时间采集等待和服务端错误日志。

自动化中心的「接下来执行」列出本人的前三个启用计划，按实际应执行或重试的时间排序。用 `GET /v1/reports/schedules/watch?planId=<计划 ID>` 可核对计划、启用总数和当前到期数。诊断区的时间是当前浏览器本地时间，排期列表按每条计划的时区显示，编辑器可对照两地时间和未来三次取样范围。多个实例共用数据库时，检查记录反映各通道最近一次成功轮询；排查单实例故障仍需看该实例日志。

启动时检查未完任务，此后每轮扫描结束至少一分钟再由下一次轮询重新检查。存活实例通过 PostgreSQL 会话锁避开正在执行的任务，失去连接后可由其他实例接管。部署的连接代理须保留会话锁语义。邮件提交前会先保存投递记录。提交后未能保存回执的记录在十分钟后标记为结果未知，先向邮件服务核对，系统不会自动再次提交。

恢复服务后每轮最多取五条已到期计划。每个到期计划使用数据库中原定时段执行一次，再从当前时间安排下一次，不逐条补齐停机期间的所有周期。调度异常会保留原时段并在 15 分钟后重试。暂停后恢复会重新排期。可新建暂停的纯数据计划，预览下次时间和样本，手动执行一次检查结果，再按需恢复。

新建隔离栈与维护现有实例使用各自的环境。维护前核实实际镜像、网络、卷、挂载和凭据加密材料。`output/docker-v2/` 和 V3 固定镜像恢复记录仅对应历史实例，直接重放可能覆盖新版本。旧库的迁移校验按原始字节计算，构建前留意 LF 与 CRLF 差异，保留原始文件与台账。私有备份只在受限位置保存。

基础 [Compose](../docker-compose.yml)描述在线 PostgreSQL、API 和 Caddy。资源受限时另叠加 [lightweight overlay](../deploy/lightweight.compose.yml)，通过 `DB_MEMORY_LIMIT`、`APP_MEMORY_LIMIT` 和 `PROXY_MEMORY_LIMIT` 调整。选用历史限额的环境使用该 overlay 继续部署。轻量栈保留原有 PostgreSQL 调参、代理内网和日志轮转。独立 R4 的部署和资源由[归档手册](r4-archive.md)管理。

```powershell
$deployEnv = Read-Host '输入该部署的仓外环境配置文件路径'
docker compose --env-file $deployEnv -p siftline-light -f docker-compose.yml -f deploy/lightweight.compose.yml up --build -d --wait
```

- 生产密钥通过权限受限的仓外文件或秘密管理配置。保持 HTTPS、代理信任边界、外部 URL/SSRF 防护、管理员 MFA 和最小权限。MFA 及加密主密钥的变更需要先确认已有账户、凭证和恢复路径。
- 镜像按 `--target runtime` 与 `--target proxy` 构建，保留同一提交标签与 `org.opencontainers.image.revision`。部署后检查健康、权限及该次发布涉及的真实业务。
- 涉及数据库状态的发布先备份并在隔离库验证回滚/恢复，核对实际 `schema_migration` 的文件名和哈希。可用 `npm run db:backup -- --file <受限路径>`、`npm run db:restore -- --file <备份文件> --target <隔离库>`。旧 PR #32 试验迁移曾复用 059–062，对保留数据的实例单独确认台账，不改写或清空历史迁移。
- 离线数据和 CLI 见 [AI 历史数据](../data/ai/history/README.md)。采集批处理命令为 `npm run collect:batch -- <文件>`，实际提交需审核预算、适用范围和限定来源的权限。
