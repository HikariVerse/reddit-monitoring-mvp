# SIFTLINE 全工作台纯前端设计沙盒（Design Lab）

独立运行的纯前端设计沙盒，直接复用正式系统 `@/App`、`WorkbenchShell`、页面组件、共享 UI、主题系统与 `packages/contracts/` 数据契约，脱离 PostgreSQL、DuckDB、Python、LLM 与采集服务即可启动并支持 Vite 热更新（HMR）。

## 启动与开发

```bash
npm run design-lab
```

- 默认访问：`http://localhost:5178`
- 设计规范与令牌基准：[DESIGN.md](./DESIGN.md)
- 正式生产构建 `npm run build:web` 不会打包 `design-lab/`。

## 分支与 Design Lab 快速迭代工作流

1. **建立隔离实验分支（保留回滚基线）**：从当前目标主线切出独立设计分支（如 `git checkout -b feat/ui-<topic>`）并记录基线提交 SHA，确保主线随时可回滚。
2. **启动 Design Lab 并快速迭代**：运行 `npm run design-lab`，直接修改 `apps/web/src/` 中的公共组件、页面布局、样式或图表；利用 Vite HMR 与右下角 **Design Lab 工具栏**切换角色（`owner`/`admin`/`viewer`/`guest`）、数据样本、边界预设（如 `?labQuota=zero_cap|unlimited|disabled|error|empty`）、主题与视口尺寸即时预览。
3. **契约对齐与静态/单测验证**：迭代定稿后，若涉及接口字段消费，先与真实后端 DTO 对齐并同步更新 `design-lab/src/adapters/mockFetch.ts`；随后执行 `npm run typecheck && npm run build && npm run lint:web && npm run test:unit`。
4. **合并回主线或安全回滚**：
   - **合并**：确认验收无误后，将实验分支合并回目标主线并按需重建部署镜像（如 Docker `app`/`proxy`）。
   - **回滚**：若方案需放弃或重来，直接切回第 1 步记录的基线分支/SHA 即可无损恢复。

## 三种实验模式

1. **完整工作台（默认）**：挂载正式 `@/App` 与 `WorkbenchShell` 双层导航，配合本地离线适配器与角色切换器（`owner` / `admin` / `viewer` / `guest`）预览全站页面与权限表现。
2. **探索对比（Workbench Preview）**：专门对照智能探索的不同布局方案（`LAB_LAYOUT_SCHEMES`），支持完整输入流程与直出结果快照切换。
3. **Chart Lab (P01–P14)**：集中预览 P01–P14 面板及其子图，支持单面板筛选、多平台切换、容器宽度模拟（`100%` / `960px` / `620px` / `420px`）与证据抽屉下钻。

## 页面覆盖清单

| 功能区 | 路由 | 覆盖情况 | 数据与交互说明 |
| :--- | :--- | :--- | :--- |
| 全局壳层与主题 | `*` | 已覆盖 | 复用 `WorkbenchShell`、`ThemeProvider`（17 套主题）、`Ctrl+K` 命令面板 |
| 资讯与频道洞察 | `/app/feed` | 已覆盖 | 复用 `StoriesPage`，本地快照生成 12 条资讯/社媒卡片，支持密度与筛选项 |
| 研究项目与工作区 | `/projects` | 已覆盖 | 复用 `ProjectsPage` 与 33 个脱敏项目快照，支持内存态新建/删除与研究概览 |
| 原文检索与查证 | `/content` | 已覆盖 | 复用 `ContentExplorerPage` 与 25 条脱敏讨论样本，支持关键词检索与筛选 |
| 收藏与查询 | `/workspace` | 已覆盖 | 复用 `WorkspacePage`，支持查询列表与内存态保存/删除 |
| 智能洞察探索 | `/explore` | 已覆盖 | 复用 `ExploreInsightsWorkspace`，内置 4 套真实脱敏快照 + 3 套边界模拟样本 |
| 运维与采集源 | `/sources` | 已覆盖 | 复用 `SourcesPage` 与 16 个脱敏来源，支持 `owner`/`admin` 与 `viewer` 权限切换验证 |
| AI 审核队列 | `/admin/queue` | 已覆盖 | 复用 `AiReviewQueuePage`，离线模拟运维摘要与审核视图 |
| 账户、配额与设置 | `/settings` | 已覆盖 | 复用 `SettingsPage`、`BrowserSessionsCard`、`QuotasManagementView` |
| AI 助手 | `/assistant` | 已覆盖 | 复用 `AssistantPage` |
| 报告工作台（占位） | `/reports` | 仅导航占位 | 按边界跳过报告创建、进度与阅读模拟；保留导航入口及空列表占位 |

## 暂未覆盖的交互

- 报告新建向导、运行进度轮询、在线/离线 HTML 报告阅读与导出。
- 真实采集任务执行、外部 LLM 调用与真实后端持久化写入（所有写入均在 `design-lab/src/adapters/mockFetch.ts` 内存中模拟，刷新页面即重置）。

## 共享组件复用与合入正式系统说明

- **零重复源码**：`design-lab/` 不复制业务页面与 UI 组件，而是通过 `design-lab/vite.config.ts` 的 `@` 别名直接引用 `apps/web/src/`；仅 `design-lab/src/adapters/mockFetch.ts` 与 `design-lab/src/data/` 属于沙盒专用模拟层。
- **可迁移性实测**：已验证修改共享组件 `apps/web/src/components/ui/page-layout.tsx`（`PageContainer`）后，无需刷新页面即可通过 Vite HMR 同步反映在 `/workspace` 与 `/reports` 等多个沙盒页面。
- **合入方式**：在沙盒中打磨确认后的 `apps/web/src/` 修改本身即处于正式前端源码目录，确认无误后通过 `npm run typecheck && npm run build:web` 验证，直接向主干提交或 cherry-pick 对应前端变更即可，无需任何代码转译。
