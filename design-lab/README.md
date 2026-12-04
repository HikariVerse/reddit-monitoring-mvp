# SIFTLINE Design Lab

独立运行的纯前端设计实验环境（脱离 PostgreSQL、DuckDB、Python、LLM 与外部采集服务），用于快速迭代页面信息架构、自适应布局与 P01–P14 图表设计。

## 启动命令

```bash
npm run design-lab
```

默认运行在 `http://localhost:5178`，支持 Vite 热更新（HMR）。正式生产构建 `npm run build:web` 不会打包 `design-lab/`。

## 目录结构

- `design-lab/vite.config.ts`：独立 Vite 配置，通过 `@` 别名直接复用 `apps/web/src/` 与 `apps/web/node_modules`。
- `design-lab/src/App.tsx`：实验室顶栏（切换工作台预览 / Chart Lab、真实与模拟数据集、17 套主题、视口尺寸、中英文）。
- `design-lab/src/views/WorkbenchPreview.tsx`：智能探索工作台预览，支持多套布局方案（`LAB_LAYOUT_SCHEMES`）与交互模式切换。
- `design-lab/src/views/ChartLabView.tsx`：P01–P14 图表实验室，支持单面板筛选、容器宽度切换与证据抽屉下钻。
- `design-lab/src/adapters/mockFetch.ts`：拦截 `/v1/*` 请求，使用本地快照离线模拟分析、能力检测与证据抽屉。
- `design-lab/src/data/snapshots/*.json`：从本机已有运行快照提取并脱敏的真实研究数据。
- `design-lab/src/data/edgeCases.ts`：明确标记为模拟数据的边界样本（零命中、部分指标缺失、超长标签）。

## 如何新增设计方案

1. 在 `design-lab/src/views/` 下新建或复制方案组件，或在 `WorkbenchPreview.tsx` 的 `LAB_LAYOUT_SCHEMES` 中注册新方案。
2. 直接导入 `@/components/ui/*`、`@/components/explore/*` 与 `packages/contracts/src/explore` 类型。
3. 保存文件即可通过 Vite HMR 实时对照不同方案、主题和视口尺寸。

## 如何迁移回正式系统

- Design Lab 与正式系统共用同一套 `packages/contracts/src/explore.ts` 类型、`tokens.css` / `themes.ts` 主题变量、`@/components/ui/*` 及 `EChartCanvas`。
- 在实验环境中验证成熟的纯展示组件（如新版 `ExplorePanelCard`、布局容器或图表构建函数），可直接移入 `apps/web/src/components/explore/`，无需重写数据契约或样式系统。
