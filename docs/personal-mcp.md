# 个人 MCP 接入

用户在 `/settings?tab=mcp` 管理连接。每个服务或设备请使用独立凭据，应用管理员的 Machine Key 不能用于此接口。

## 地址与部署

使用 Streamable HTTP 连接 `{APP_ORIGIN}/api/v1/mcp`。服务无状态，接受 JSON-RPC POST，仅返回 JSON。GET 返回 405，客户端无需保持 SSE。支持 `initialize`、`notifications/initialized`、`ping`、`tools/list` 和 `tools/call`。

生产环境需配置匹配浏览器访问地址的 HTTPS `APP_ORIGIN` 和有效证书。主机必须能从客户端访问。在非生产环境中，HTTP 回环地址用于本机联调，不能作为云端客户端的接入地址。站点启用 OAuth 前应应用 `084_personal_mcp_oauth.sql` 及此前的迁移。代理应保留 Authorization 请求头，禁止记录认证头、授权码及表单正文。Vite 开发代理与部署 Caddyfile 包含以下转发规则。

| 外部路径 | API 处理 |
| --- | --- |
| `/api/v1/mcp` 与 `/api/v1/mcp/oauth/*` | 去掉 `/api` 前缀 |
| `/.well-known/oauth-protected-resource/api/v1/mcp` | 保持原路径 |
| `/.well-known/oauth-authorization-server` | 保持原路径 |

原生客户端可以省略 Origin。携带 Origin 的 MCP 请求、换码和撤销请求只接受当前站点来源。浏览器中的跨域应用应通过自己的后端调用。服务不使用 SIFTLINE 网页会话 Cookie 代替访问令牌。

## 手动 Bearer 凭据

选择读取范围和有效期（1 至 90 天）。如需写入，单独选择并确认。页面仅展示一次令牌。使用客户端的密钥存储提供 `Authorization: Bearer <令牌>`。在页面点击「连接自检」只会握手及发现工具，不执行写入。

## OAuth 授权码与 PKCE

支持能预先配置客户端 ID、固定回调和授权范围的公共客户端。暂不提供动态注册、客户端密码或刷新令牌。

1. 在「OAuth 授权码接入」登记客户端和最大权限范围。注册仅对当前用户有效。回调应为完整 HTTPS 地址或带固定端口的本机回环地址，例如 `http://127.0.0.1:4321/callback`。使用包含非根路径的标准化地址，不含查询参数、凭据或片段。
2. 使用注册返回的客户端 ID 和空格分隔的 scope。匿名 MCP POST 返回 401，客户端通过 `WWW-Authenticate` 中的 `resource_metadata` 获取受保护资源元数据和授权服务器。资源标识必须精确等于 `{APP_ORIGIN}/api/v1/mcp`，不带末尾斜杠。
3. 为每次授权生成随机 state 和 PKCE verifier。通过浏览器打开授权端点，携带 `response_type=code`、`client_id`、`redirect_uri`、`resource`、`scope`、`state`、`code_challenge_method=S256` 和 `code_challenge`。省略 scope 时默认请求 feed。用户登录注册账户，确认回调、请求范围和写入权限。待确认请求 10 分钟后失效。
4. 客户端核验回调中的 state 和 iss。拒绝时返回 `error=access_denied`。同意后在 90 秒内将授权码兑换为访问令牌。向发现文档指明的 token 端点提交 `application/x-www-form-urlencoded` 表单，包括 `grant_type=authorization_code`、`client_id`、`redirect_uri`、`resource`、`code`、`code_verifier`。授权码只能兑换一次。
5. 用返回的 Bearer 令牌连接。令牌有效期 1 小时，过期后重新授权。客户端可向 revocation 端点提交同样编码的 `client_id` 和 `token`。用户可在「我的连接」吊销单个令牌，或移除整个 OAuth 客户端，后者同时作废关联令牌、待确认请求和未兑换的授权码。

参考 [MCP 授权规范](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)、[PKCE](https://www.rfc-editor.org/rfc/rfc7636.html) 和 [OAuth 安全实践](https://www.rfc-editor.org/rfc/rfc9700.html)。

## 范围与工具

| scope | 可用工具 | 参数和限制 |
| --- | --- | --- |
| `feed` | `news`、`news_item` | news 可选 topic。news_item 传单篇资讯 id，返回来源、发布时间和摘录 |
| `study` | `studies`、`study`、`evidence` | studies 返回近期可读快照，study 传 id。evidence 传引用中的 studyId 作为 id，并传引用 id 作为 evidenceId |
| `report` | `reports`、`report_runs`、`report_run`、`report` | report_run 使用 runId，report 使用 id |
| `project.save` | `save_study` | 另需 study。传 studyId，可传 projectId 指定自己的私有项目，或提供 name。已绑定的研究不能借此移动或重命名 |
| `report.create` | `create_report` | 另需 study 和 report。传 studyId、requestId 和可选 title。仅复用现有快照，不采集、不调用模型 |
| `schedule.read` | `schedules`、`schedule` | 分页列出本人计划，或传 id 查看版本、可执行操作和最近五次执行中仍可读取的记录 |
| `schedule.draft` | `create_schedule`、`edit_schedule` | 另需 schedule.read。只创建或调整暂停中的纯数据资讯报告计划 |
| `schedule.control` | `pause_schedule`、`resume_schedule` | 另需 schedule.read。需确认、当前版本及唯一 requestId。不能首次启用 |

以下为 `tools/call` 的 params 示例，研究 ID 可从探索网址获取。

```json
{
  "name": "create_report",
  "arguments": {
    "studyId": "<studyId>",
    "requestId": "<本次创建的唯一 UUID>",
    "title": "耳机佩戴舒适度"
  }
}
```

超时后用相同凭据和相同参数重试。按返回的 runId 调用 report_run，在 reportId 可用后调用 report。结果可从 structuredContent 读取，也可解析 content 中的 JSON 文本。若返回 isError，请重新核对授权与可用额度。

每次实际新写入计一次 MCP 写入，报告任务还计一次报告额度。重复提交不重复扣减。调用时会复核账户、来源和项目权限。吊销连接不会取消已提交的任务，也不能收回客户端保存的数据。

## 自动化计划

部署自动化工具前先应用 `089_mcp_schedules.sql` 及此前的迁移。旧凭据不会自动增加权限。来源受限时，请直接在网页「自动化中心」管理。MCP 不提供触发、删除、抓取、付费模型或邮件授权功能。已有邮件授权、项目绑定、监测绑定或无法确认执行范围的计划只能在网页变更。

先选择读取计划和新建暂停计划范围，确认写入，再用下面的参数创建草稿。

```json
{
  "name": "create_schedule",
  "arguments": {
    "name": "耳机资讯周报",
    "topic": "耳机",
    "cadence": "weekly",
    "timezone": "Asia/Shanghai",
    "windowHours": 168,
    "requestId": "<本次创建的唯一 UUID>"
  }
}
```

1. 在返回的网页地址核对并启用。周期可选 daily、weekly 或 monthly。编辑时用 `edit_schedule` 传 id、version、新 requestId，另传需要变更的字段。调整后仍为暂停状态。
2. 调用 `schedule` 传 id，核对名称、周期、最近执行及 actions。授权 report 后，最近执行还会返回可用的 reportId。列表 `schedules` 使用 offset 和 limit 翻页，默认每页 10 条，最多 20 条。
3. 仅在用户确认暂停后调用 `pause_schedule`，传 id、最新 version、新 requestId 和 `confirmPause: true`。已开始的任务会继续执行。
4. 只有此前通过 MCP 暂停且记录未改变的版本可以恢复。用户确认后，向 `resume_schedule` 传 id、暂停后的 version、新 requestId 和 `confirmResume: true`。恢复时检查启用数量和周期限制，后续执行消耗报告额度。吊销凭据后计划仍会运行。

version 包含启停和邮件状态，不能用配置修订号 revision 代替。原参数重试不会再次扣减。若版本冲突，先重新读取。未确认用户意图前，请勿换请求标识重复执行。

## 引用简报

AI 事件、网页资讯、探索快照和报告页面提供「引用简报」。可复制 Markdown 或下载 Markdown、JSON。以下 GET 接口使用站点原有登录方式，个人 MCP 令牌只用于 MCP 工具。

| 网页接口 | 可见范围 |
| --- | --- |
| `/api/v1/content/brief/ai/{id}` | 已发布、有可核查链接的事件，关联资讯也需可见 |
| `/api/v1/content/brief/news/{id}` | 公开、有效的网页文章，排除仅监测来源和私有批次 |
| `/api/v1/research/brief/study/{id}` | 本人的有效快照，读取时重新检查项目和来源 |
| `/api/v1/research/brief/report/{id}` | 本人的有效报告，读取时重新核查资料权限 |

前两项仅在部署允许公开读取时支持匿名访问。默认返回 JSON。下载时加 `?format=markdown` 或 `?format=json`，登录用户的导出还会检查导出权限。链接中的 ID 用于定位记录，不授予权限。已导出文件无法远程撤回。

研究的 windows 按来源分别记录时间、样本量和限制。同一研究中的不同平台可能使用不同 studyId，请用每个引用自身的 studyId 核查。evidence 支持整数 offset 和 limit（默认 0 和 5，每页最多 20 条）。total 是整个证据集合的规模，nextOffset 是下一页起点。报告的 references 是保存的原文摘录，populations 记录指标实际覆盖的集合。snapshotOnly 表示只留存报告快照，不应推断所有原文均可回放。

## 隔离验证

在仓库根目录使用 [开发验证文档](development.md) 指定的本机 PG16 隔离测试环境。以下用例通过官方 TypeScript SDK 执行本地 HTTP 请求，覆盖授权、重试、撤权和报告读取，不访问真实账户或外部模型。

```powershell
node --import tsx --test --test-concurrency=1 tests/integration/mcp-client-postgres.test.ts tests/integration/mcp-oauth-postgres.test.ts tests/integration/mcp-schedules-postgres.test.ts tests/integration/personal-mcp-postgres.test.ts tests/unit/personal-mcp.test.ts
```
