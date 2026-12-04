---
version: alpha
name: SIFTLINE — Signal & Structure
description: "V3.2 implementation baseline · Mineral & Citron research workspace, evidence-led publishing and a unified motion system"
colors:
  primary: '#20271F'
  on-primary: '#FFFFFF'
  signal: '#1F7471'
  signal-strong: '#175754'
  brand-accent: '#DBF477'
  on-brand-accent: '#20271F'
  brand-atmosphere: '#D4E9E5'
  canvas: '#F4F6F4'
  surface: '#FFFFFF'
  surface-subtle: '#F8F9F7'
  selected: '#E6F3F2'
  text: '#20271F'
  text-secondary: '#59645C'
  text-muted: '#66716A'
  border: '#DCE2DD'
  control-border: '#87928A'
  focus: '#1F7471'
  success: '#176B50'
  success-surface: '#E3F5EE'
  warning: '#9A5B10'
  warning-surface: '#FDF3E1'
  danger: '#A43837'
  danger-surface: '#FDEBEC'
  info: '#2859A0'
  info-surface: '#EBF1FC'
  chart-1: '#1F7471'
  chart-2: '#527BC5'
  chart-3: '#D68245'
  chart-4: '#7667B0'
  chart-5: '#788838'
  chart-6: '#B45D8E'
typography:
  page-title:
    fontFamily: "Inter Tight, Inter, Noto Sans SC, Microsoft YaHei, sans-serif"
    fontSize: 24px
    fontWeight: 650
    lineHeight: 1.3
  section-title:
    fontFamily: "Inter, Noto Sans SC, Microsoft YaHei, sans-serif"
    fontSize: 18px
    fontWeight: 650
    lineHeight: 1.45
  body:
    fontFamily: "Inter, Noto Sans SC, Microsoft YaHei, sans-serif"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.6
  small:
    fontFamily: "Inter, Noto Sans SC, Microsoft YaHei, sans-serif"
    fontSize: 13px
    lineHeight: 1.5
  metadata:
    fontFamily: "Inter, Noto Sans SC, Microsoft YaHei, sans-serif"
    fontSize: 12px
    lineHeight: 1.5
  report-title:
    fontFamily: "Inter Tight, Inter, Noto Sans SC, Microsoft YaHei, sans-serif"
    fontSize: 32px
    fontWeight: 700
    lineHeight: 1.35
  report-body:
    fontFamily: "Inter, Noto Sans SC, Microsoft YaHei, sans-serif"
    fontSize: 16px
    lineHeight: 1.8
  mono:
    fontFamily: "JetBrains Mono, ui-monospace, Consolas, monospace"
    fontSize: 12px
    lineHeight: 1.5
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  xxl: 32px
  section: 40px
rounded:
  sm: 4px
  md: 6px
  lg: 8px
  pill: 100px
motion:
  instant:
    duration: 80ms
    easing: cubic-bezier(0.2, 0, 0, 1)
    usage: 按压、即时反馈
  fast:
    duration: 120ms
    easing: cubic-bezier(0.2, 0, 0, 1)
    usage: Hover、焦点、颜色变化
  normal:
    duration: 180ms
    easing: cubic-bezier(0.2, 0, 0, 1)
    usage: Tab、菜单、导航选中、状态切换
  slow:
    duration: 250ms
    easing: cubic-bezier(0.16, 1, 0.3, 1)
    usage: 抽屉、折叠、布局变化、侧栏收起
  chart:
    duration: 350ms
    easing: cubic-bezier(0.2, 0, 0, 1)
    usage: 图表初次呈现与数据更新
  easing:
    standard: cubic-bezier(0.2, 0, 0, 1)
    enter: cubic-bezier(0.16, 1, 0.3, 1)
    exit: cubic-bezier(0.4, 0, 1, 1)
components:
  button-primary:
    backgroundColor: '{colors.primary}'
    textColor: '{colors.on-primary}'
    rounded: '{rounded.md}'
    height: 36px
  button-brand:
    backgroundColor: '{colors.brand-accent}'
    textColor: '{colors.on-brand-accent}'
    rounded: '{rounded.md}'
    height: 36px
  button-secondary:
    backgroundColor: '{colors.surface}'
    textColor: '{colors.text}'
    rounded: '{rounded.md}'
    height: 36px
  button-danger:
    backgroundColor: '{colors.danger-surface}'
    textColor: '{colors.danger}'
    rounded: '{rounded.md}'
    height: 36px
  input:
    backgroundColor: '{colors.surface}'
    textColor: '{colors.text}'
    rounded: '{rounded.md}'
    height: 36px
  card:
    backgroundColor: '{colors.surface}'
    textColor: '{colors.text}'
    rounded: '{rounded.lg}'
    padding: 16px
  nav-selected:
    backgroundColor: '{colors.selected}'
    textColor: '{colors.signal-strong}'
    rounded: '{rounded.md}'
  status-success:
    backgroundColor: '{colors.success-surface}'
    textColor: '{colors.success}'
  status-warning:
    backgroundColor: '{colors.warning-surface}'
    textColor: '{colors.warning}'
  status-danger:
    backgroundColor: '{colors.danger-surface}'
    textColor: '{colors.danger}'
---

## Overview

**设计状态：V3.2 实施基线（2026-12-04）。方向 B 已由用户确认。** 基于 HikariVerse/reddit-monitoring-mvp `feat/r4-duckdb-explore` 的提交 `0ac0e80d7c1842c206b84038cab5bd7282379a73`，以及用户提供的 17 张现状截图。V3.2 在 V3.1 基础上完成全工作台 UI/UX 系统性升级与统一动效体系：语义令牌、Motion Tokens、共享组件治理、六种页面布局模式落地、业务页面专项改造、图表专项治理与浏览器实测验收。默认参数已按真实页面效果校准，代表页面使用真实脱敏数据与明确标识的实验室合成边界样本验证。Playground 仅为极简参考，复杂页面应完整设计。现有正确的权限、功能、数据契约与业务行为保持；本轮发现的契约不一致与前端缺陷按开发清单修复，新结果版本与历史结果保持兼容。

SIFTLINE 是面向跨境电商的多源数据研究与智能报告平台。它帮助用户找到资料、开展研究、核查证据、交付报告并持续跟踪变化。核心用户是商业研究、选品、品牌与运营人员；管理员是独立的高密度运维场景。用户打开页面后应知道当前任务是什么、信息来自哪里、下一步该做什么。

**Signal & Structure（信号与秩序）**：像一个精心编排的研究编辑部与数据工作台。借鉴研究出版物的连续阅读、专业生产力工具的稳定操作、研究终端的证据透明。矿物青负责引导视线与选择，酸性柠檬黄负责少量重要启动动作，深墨负责文字与确认。视觉中心始终是任务、数据及结论。公共站点保留现有品牌图形、渐变与星标，工作台使用平静、近中性的底色和更轻的边界，报告以连续文档呈现。三者共享语义、字体和组件几何，同时按场景调整密度。

产品设计的成功指标：同一任务跨页面可预测；普通业务用户能理解指标和研究范围；原文可回溯；同一组件在所有工作台模块中呈现一致；重要操作在键盘与窄屏下可完成。

现有导航、主题切换与品牌皮肤能力须保留。已有 17 套主题仍是主题引擎的资产；本文令牌值描述默认 Mineral & Citron 的目标外观，其他皮肤通过角色映射适配。沿用 `docs/design.md` 的导航与交互契约；根目录 `DESIGN.md` 专注视觉与体验标准，二者配套阅读。

## Colors

默认品牌核心沿用 `#20271F`、`#1F7471`、`#DBF477` 和 `#D4E9E5`。工作台背景建议由运行时的偏绿底调整为 `#F4F6F4`，表面为白色；浅色选中面板仍保留矿物青提示。色彩按角色使用，不按历史变量名称猜测颜色。

- **深墨**：页面核心文字、一般提交/确认/执行按钮。禁用、悬停和焦点分别具有状态差异。
- **柠檬黄**：全局新建、公开站点关键 CTA、工作台入口中一个有明确价值的启动动作。页面同时出现全局与局部入口时，局部普通确认使用深墨。默认主题的黄色文字为深墨，避免白字。
- **矿物青**：链接、选中、可点击的数据与证据、高亮焦点。成功状态另用 success，避免把品牌色自动理解成成功。
- **语义色**：成功、警告、错误、提示固定语义，与皮肤切换解耦。状态必须带文字或符号；禁止仅依赖红绿判断。
- **图表**：分类色序列使用 chart-1 至 chart-6，第四色由现有重复蓝色改为紫色候选。跨图的同一平台/比较对象保持同一映射；正负、缺失和警告使用独立语义。品牌柠檬黄不作为白底小号文字或细折线。
- `border` 适用于弱分隔线；需要通过边框辨识输入控件时使用 `control-border`，焦点使用 `focus` 和清晰外轮廓。正文和交互文本按 WCAG 2.2 AA 目标核查（普通文字 4.5:1，必要控件边界和图形 3:1）。
- 公共站点渐变、品牌插画只出现在宣传/品牌场景；工作台和报告优先平面色。报告保留浅色、纸感、深色阅读模式及打印适配，逐主题核对对比度。

工程：`apps/web/src/styles/tokens.css` 为静态基础，`themes.ts` 的 `computeThemeVariables` 为运行时映射。改动必须覆盖两处并考虑 `syncWorkbench` 的两条分支；`workbench-ui.css` 的 Tailwind inline theme 消费同一角色。逐步将 `--wb-purple`、`--wisteria` 等历史命名通过语义别名接入新角色，保持旧选择器可用。不得全站硬编码本主题色值，不要全量覆盖用户皮肤。导出报告使用独立生成的安全静态 CSS 角色快照，默认与在线报告同语言，不依赖网络资源。

**语义令牌层（V3.2）**：`tokens.css` 末尾的 V3.2 区提供排版、间距、圆角、控件尺寸、页面宽度与语义颜色角色；`workbench-ui.css` 的 `@theme inline` 将其映射为 Tailwind 角色（`--color-*`、`--radius-*`、`--text-*`、`--ease-*`）。页面与组件应消费这些角色，不新增页面级 CSS 变量。原始值使用 `--ds-` 前缀，避免与 Tailwind 命名空间自引用。

## Typography

沿用 Inter / Inter Tight / Noto Sans SC / JetBrains Mono 字体族，补充 Microsoft YaHei 作为 Windows 中文后备。所有字体以实际可用资源为准，离线报告具备系统字体降级；无需为规范安装外部字体。

| 角色 | 大小 / 字重 / 行高 | 应用 |
|---|---|---|
| 公开站点主标题 | 40–56 / 700–800 / 1.15–1.25 | 按视口响应，允许品牌表现 |
| 工作台一级标题 | 24 / 650 / 1.3 | 每页一个 |
| 区域标题 | 18 / 650 / 1.45 | 业务模块、报告小节 |
| 行标题与字段标签 | 14 / 500–600 / 1.5 | 列表项、表单、按钮 |
| 正文 | 14 / 400 / 1.6 | 工作台正文 |
| 辅助信息 | 13 / 400 / 1.5 | 说明、表格次要字段 |
| 元数据 | 12 / 400 / 1.5 | 时间、来源、样本信息 |
| 报告标题 / 正文 | 32 / 700 / 1.35；16 / 400 / 1.8 | 在线、离线报告阅读 |

数字采用 `font-variant-numeric: tabular-nums`，数值列右对齐。等宽字体限于技术 ID、代码、日志及必要诊断；普通时间、计数和业务指标采用正文字体。中文不使用大写英文标签或人为加大字间距制造层次；标题可换行，文本截断应提供完整内容可访问途径。工作台辅助文字最低 12 CSS px，长文信息通过段落、标题、图注和间距组织。不同标题角色使用有限字号，不为每个组件创建字号。

## Layout

保留现有 `WorkbenchShell` 双层导航与顶部栏。现有 rail/side 宽度 76/254px，作为首轮兼容基线；默认不重构导航逻辑。保持侧栏收起、权限菜单、深链接、搜索与皮肤切换。内容区建立统一起点、间距与响应式容器；宽度为主内容区域的 CSS px，含义须在组件 API 中注明。

| 页面容器 | 建议宽度 | 使用方法 |
|---|---|---|
| Standard | max 1480px | 报告工作台、研究与运维列表；沿用 `.ds-page` 基线 |
| Reading | max 960px，正文 65–80 个英文字符或约 30–45 个中文字符 | 资讯、文档、报告正文；正文与图表可采用不同宽度 |
| Analysis | 可用宽度，图表自适应 | 探索结果、多维对照；避免普通表单铺满全屏 |
| Form | max 800px | 单列配置；复合运维仍可用双栏 |
| Master-detail | minmax(280px, 360px) + minmax(0, 1fr) | 采集源、证据详情；窄屏切换为单栏/详情视图 |

页面内边距桌面 24–32px，窄屏 16px；标题后 16–24px，区块间 24–32px；同类行间距 8–12px，表单字段间 16px。表格默认 44–52px 行高，紧凑运维 36–40px，内容换行时自动增长。禁止通过固定高度裁剪业务内容。工作台正文最小列宽、长词折行、空状态占用应合理。1280/1440/1920 CSS px 验证桌面，768 和 390 验证窄屏；允许必要数据表格局部水平滚动并保留关键列。

页面头：面包屑（需要定位层级时）、唯一 H1、短业务说明、主要动作、次级动作。页面级动作位于头部，筛选与批量动作跟随列表或图表，危险动作与普通操作分隔。禁止在同一页面重复标题或重复同等主动作。导航选中、过滤器选中、操作成功使用各自语义。

**页面模式（组件与实际入口映射见配套审计）：**

- 工作台 / `/reports`：明确一个研究启动入口，四类业务模板可保留独立卡片（统一高度、图示仅服务识别）；最近报告/研究采用紧凑可扫描列表；保留使用模板与最近成稿两种动作，避免与全局新建冲突。
- 管理 / `/projects?view=list`、任务记录、资料、收藏：页头 + 可点击的单一类型导航/统计栏 + 工具栏 + 表格或列表 + 分页。相同类别的计数和 tabs 合并为一个筛选控件；若统计承担不同决策意义才分开。收藏与查询采用同一表单和列表，独立收藏/移动/删除操作清晰；空态提供下一步。
- 阅读 / `/app/feed`、`/focus`、`/docs`：来源、发布时间、标题、摘要、阅读/收藏/原文顺序稳定。连续资讯使用行间分隔，不为每条文章套多个面板；频道洞察收敛为有实际分析意义的区块，趋势缺失时明确提示。
- 分析 / `/explore`、研究项目洞察：首屏从关键词、研究目的、平台、时间范围开始；高级设置折叠且可见当前生效条件；保存查询与启动分析区分。结果顺序：研究范围与实际覆盖、核心发现、业务主题、图表、原文证据。卡片仅用于独立可交互图表或业务模块，避免用 UI 组件数量表达算法数量。保留现有模型扩词、范围、进度、快照和研究资产能力。
- 设置与运维 / `/sources`、`/admin/queue`、`/settings`：单列配置表单或主从列表；状态、名称、时间、失败原因与操作有稳定位置；技术诊断与普通配置分层，凭证始终遮蔽。管理员可查看必要内部字段、原始错误与日志。
- 报告详情与独立 HTML：报告标题、研究问题、范围/样本/时间、核心结论、证据支持、分章节分析、研究局限、建议、方法/证据索引。连续文章、标题、段落、表格和图注主导，卡片只用于独立交互和需要明确边界的提示。侧边目录和证据抽屉服务长文阅读；打印模式去掉操作栏并保留证据编号与可追溯来源。

## Elevation & Depth

内容层次依靠留白、排版和细分隔线。普通表格、列表、表单无投影或仅 1px 轻边界；弹出菜单与对话框可以使用现有 `--shadow-md`/`--shadow-lg`。主从布局可用一条分隔线替代两个等大的白盒。只有独立交互对象、弹层和需要明确范围的分析区使用表面层。控制叠层顺序，弹层支持键盘操作、焦点约束和关闭后归还焦点。

## Shapes

工作台按钮、输入、选择器采用 6px 圆角，功能面板 8px，紧凑状态/小标签 4px。圆形仅限头像、图标按钮等形状语义明确场景；胶囊保留给品牌宣传 CTA、少量标签或明确的筛选组。普通保存、查看、编辑、刷新统一为矩形控件，避免同一行出现多种几何体系。图标采用现有 lucide-react 线性图标，常规 16–18px，标题有必要时才用；图标操作需要可访问名称和提示。

## Motion & Micro-interaction

动效服务于操作反馈、空间连续性与状态理解，不承担装饰。专业数据研究工作台应自然、轻快、克制；禁止弹跳式、大幅度、长时间或持续循环的装饰性动画。

**Motion Tokens**（`tokens.css`，通过 `@theme` 映射为 Tailwind 角色）：

| 令牌 | 时长 | 缓动 | 使用场景 |
|---|---:|---|---|
| `--motion-instant` | 80ms | standard | 按压、即时反馈 |
| `--motion-fast` | 120ms | standard | Hover、焦点、颜色变化 |
| `--motion-normal` | 180ms | standard | Tab、菜单、导航选中、状态切换 |
| `--motion-slow` | 250ms | enter | 抽屉、折叠、布局变化、侧栏收起 |
| `--motion-chart` | 350ms | standard | 图表初次呈现与数据更新 |

统一缓动曲线：`--ds-ease-standard: cubic-bezier(0.2, 0, 0, 1)`（标准过渡）、`--ds-ease-enter: cubic-bezier(0.16, 1, 0.3, 1)`（进入）、`--ds-ease-exit: cubic-bezier(0.4, 0, 1, 1)`（退出）。

**实现要求**：

- 只过渡 `transform`、`opacity`、`color`、`background-color`、`border-color`、`box-shadow`。禁止 `transition: all`；主题切换尤其不得触发全局过渡。
- 展开/折叠使用 `grid-template-rows` 过渡（`.wb-collapse`），避免 `height` 动画触发布局抖动。
- 共享动效原语由 `workbench-ui.css` 提供：`.wb-page-enter`、`.wb-panel-enter`、`.wb-popup-enter`、`.wb-drawer-enter-*`、`.wb-overlay-enter`、`.wb-collapse`、`.wb-skeleton`、`.wb-success-flash`。页面与组件复用这些原语，不各自定义动画。
- 弹层进入使用淡入 + 轻微缩放（96% → 100%）；抽屉使用方向明确的滑入滑出并配合遮罩透明度过渡。Dialog 专用关键帧保留 `-translate-x/y-1/2` 居中位移。
- 页面切换在滚动容器上播放轻微淡入 + 小幅位移，**不重新挂载子树**，保持滚动位置、返回操作与深链接稳定；动画结束后立即移除 class，避免残留 `transform` 影响内部 fixed/sticky 定位。
- 按钮按压使用极轻微缩放（0.985）+ 1px 下沉，可被连续快速点击平滑中断；可交互卡片使用边框、背景与轻微阴影变化，静态信息卡片保持稳定。
- 图表：首次渲染播放入场动画，之后的筛选与数据变化只播放数据过渡（`replaceMerge` 增量更新），避免整图反复重播入场。热力图、关系网络、大规模散点等计算量较大的图表可关闭动画。缩放条配色跟随图表语义色，不使用 ECharts 默认蓝紫。
- 加载骨架匹配最终内容结构；已缓存数据即时呈现。异步任务显示可理解的阶段与已知进度，无真实分母时显示不确定进度。
- 品牌微交互保持克制：星标首次进入的轻量呈现、柠檬黄核心按钮的交互反馈、矿物青选中态平滑变化、研究完成后的一次性成功反馈。不使用持续循环动画。
- `prefers-reduced-motion: reduce` 下所有 motion token 归零，动画与过渡即时完成，功能保持完整；骨架屏停止闪烁。
- 动效期间用户仍可及时执行下一步操作；避免布局抖动、图表闪烁、重复挂载与滚动位置丢失。

## Voice & Content Strategy

主要用户文案以中文业务语言组织，现有中英文切换继续保留。短标题描述任务或内容，按钮使用明确动词+对象。用户能理解当前资料来自何处、数据覆盖多少、结论如何产生，以及下一步行动。营销术语与后端代号仅在需要时展示。

| 现有术语示例 | 默认展示 | 技术详情 |
|---|---|---|
| P01–P12 | 多维研究分析 / 对应业务分析名称 | 面板编号 |
| 站内批次 | 已收集资料（注明范围） | 批次 ID |
| 快照 | 已保存的研究结果 | snapshot 标识 |
| monitor_only | 仅持续监测 | 原始状态码 |
| Worker active | 采集服务运行中 | Worker 状态 |
| summary / full | 摘要 / 全文 | 原始内容类型 |
| 核心有效样本 | 实际纳入分析的样本 | 具体筛选规则、计数定义 |

术语替换须核对数据契约，区分检索命中、已收集、去重后、实际分析、已保存证据，保留不同口径的独立含义。时间显示用户可理解的时区，UTC 范围明确标注；不要把未采集、无权限、零样本、加载失败都写成“0”。错误告知发生了什么、影响范围、可采取的操作，并保留可复制诊断详情（管理员适用）。删除、撤销、收费和权限变更明确对象与后果。

报告区分观察事实、分析解读、待验证假设与业务建议；使用证据编号及自然语言链接，不把模型推测包装成实证结论。示例、占位符与真实数据清楚区分；禁止为展示效果编造产品数据或证据。

## Components

优先演进 `apps/web/src/components/ui/` 的 Base UI/CVA 组件，同时维护现有 `ds-*`、`sr-btn*`、`explore-*` 的兼容层；先统一尺寸和角色，再分批替换调用。现有 UI 组件包括 Button、Input、Select、Checkbox、Dialog、Table、Tabs、Badge、Alert、Empty、Popover、Tooltip 等。首批新增共享 `PageHeader`、`PageContainer`、`Field`、`ListToolbar`、`Status`、`EvidenceLink` 适配层（候选名称，检查已有等价实现后再新增）。同一组件只维护一套状态语义。以下为实施契约：

| 组件 | 规则 |
|---|---|
| Button | 默认 36px；紧凑 32px；大号 40px；品牌、主要、次要、文本、危险五类；hover/focus/disabled/loading 全覆盖；按压使用极轻微缩放；长中文允许合理换行或增宽 |
| Input / Select / Checkbox | 36px 高度基准；字段标签、说明、错误、必填提示、焦点一致；选择器保留原生可访问能力；日期/搜索/密码变体共享边界和高度；日期输入保持紧凑宽度，不随表单拉伸 |
| PageHeader / Container | 共享标题层级、动作、页面容器与内联元数据槽；提供 `SectionHeader` 统一 18px 区域标题；禁止各页面重新定义同角色样式 |
| Tabs / Filter | 选中清晰，计数可选；分类计数与分类切换合并为**一个**带计数的筛选控件；指示线平滑移动；筛选与页面路由导航分离；当前过滤条件可清除，键盘可达 |
| Table / List | 头部对齐、数字右对齐、重复行用分隔线；排序、分页、筛选、行操作、空态、加载和失败统一；行内重复操作采用次要或文本样式；窄屏使用局部横向滚动并保留全部列，不挤压文字 |
| Badge / Status | 只用于状态、类别确有区分价值时；同状态同文字与色彩，零值与未知分开；状态变化可被辅助技术感知；内容类型标签使用矩形几何，胶囊仅保留给品牌 CTA 与明确的筛选组 |
| Dialog / Drawer | 清晰标题、关闭、焦点管理、可滚动区域；破坏性操作确认；证据侧栏在窄屏使用全屏详情；Drawer 提供方向明确的滑入滑出与遮罩过渡 |
| Alert / Empty / Progress | 区分信息、警告、错误、成功；空态有原因及下一步；长任务仅显示有依据的进度 |
| Card | 仅用于独立功能模块或可交互对象；功能面板 8px 圆角 + 语义边框；`interactive` 变体提供边框/背景/阴影过渡，静态卡片保持稳定 |
| EvidenceLink / EvidenceDrawer | 证据编号稳定；从结论/图表点击打开对应证据集合，支持关键词、原文、来源、时间、上下文和关闭返回；代表性证据数量与总体样本分别展示 |

**图表契约**：复用 `EChartCanvas` / `EChartBox` / `ResearchChartViewport`，收敛 `useChartColors` 和图表各自的颜色配置。标题先解释业务问题，副标题或图注给出时间、来源、分析样本、分母、单位及必要计算方法。柱图默认从零开始；时间趋势展示缺失区间、避免补零；现有 `createHatchPattern` 的未采集标识应保留并提供图例。对比维度一致；百分比有分母；空数据、零数据、部分覆盖明确区分。高密度图表支持适当放大、筛选和可读的替代文本/数据表。工具提示说明点击行为、数据单位与证据范围；只有真实关联的证据可点击。分类色与平台色按角色映射；跨主题和色觉差异验证标签、线型与形状。禁止装饰性微型图表冒充真实趋势。面板可用性状态使用中文业务文案（可分析 / 探索性 / 样本不足 / 来源不支持 / 字段缺失 / 依赖不可用），原始状态码作为技术详情保留。

**在线/离线报告**：`ReportDetailView.tsx`、`ReportChartRenderer.tsx` 和 `src/modules/reports/html-export.ts` 应共享报告排版参数和证据交互规则，同时保持离线独立、自包含、打印可读、CSP/转义机制及已有导出能力。证据抽屉列出实际保存原文，区分保存样本与总体数量；原文仅打开经现有安全校验的链接。报告模式切换时，同一研究的统计、文字、证据编号及关系保持一致。

**实施要求**：先读 `AGENTS.md`、`docs/design.md`、本规范及审计计划。按 V3.1 已确认的两阶段开发清单迁移；新功能先选择页面模式、共享组件和语义令牌。对已存在的未提交工作、角色权限、MFA、授权资料、费用确认、证据与安全契约保持保护。每个 PR 记录实际截图/运行命令、受影响入口、旧样式清除范围、交互验证及尚未验收项。

## Do's and Don'ts

- Do 保留矿物青 × 酸性柠檬黄品牌、星标、现有主题切换与双层导航；公开站点允许有节制的品牌表现。
- Do 优先修公共组件、令牌和页面骨架，再改具体页面；保留已有业务操作、权限和深链接。
- Do 用表格呈现同构数据，用连续文档呈现研究论证，用卡片呈现独立选择或交互对象。
- Do 在每张图和每项研究结论附近说明数据口径、证据及实际覆盖；保持研究与报告上下文。
- Do 实际测试键盘、焦点、长文本、空态、加载、失败、窄屏、主题切换与离线导出；截图仅用于视觉验证的一部分。
- Do 让动效只服务于操作反馈、空间连续性与状态理解；统一使用 Motion Tokens 与共享动效原语。
- Don't 默认添加 eyebrow 英文小标题、无意义的图标、徽章、装饰性趋势、满屏卡片、层层圆角、阴影和渐变。
- Don't 按每页独立创造 CSS 变量、字号、控件外形或复制既有公共组件；避免用 `!important` 作为日常治理方式。
- Don't 在工作台中使用公开营销页的巨大标题、装饰性品牌背景或高亮色作为通用表面。
- Don't 隐藏任务失败、权限限制、研究缺失、分母差异或原始证据；不要虚构可视化与结论。
- Don't 借纯视觉迁移扩大无关业务改造；已列入本轮任务的分析、证据及报告内容修复应实际完成，并保护费用限制、授权、密钥、历史研究结果与导出安全机制。
- Don't 使用 `transition: all`、持续循环的装饰性动画或会重播整图入场动画的图表更新方式。
- Don't 在同一页面重复同等主动作，或让分类计数与分类切换各自成为独立控件。

本轮方向与开工授权已确认；Agent 自主实施、真实浏览器复验并记录代表页面效果。涉及品牌方向或核心产品目标的重大变更先反馈用户，常规参数和布局调整无需单独等待审批。格式沿用 Google DESIGN.md alpha；令牌用于描述默认目标设计，现有运行时主题引擎仍是实现入口。新设计资产变更需同步维护本文及测试证据。

## 设计验证环境（Design Lab）

`npm run design-lab` 提供纯前端沙盒，直接复用 `apps/web/src` 正式源码。V3.2 起沙盒要求：

- 模拟层严格对齐正式契约：内容检索解析 `query` / `anyTerms` / `allTerms` / `exclusions` / `searchScope` / `platform(s)` / `kind(s)` / `sourceId(s)` / `community` / `tier` / `language(s)` / `from` / `to` / `sort` / `limit` / `cursor`；详情返回 `{ content }`，讨论树返回 `{ root, nodes, contextMissing, capped }`；`totalMatching` 按契约保持 `null`。
- 不存在的原文返回 404 明确缺失状态，禁止回退到任意一条内容。
- 实验室合成内容一律带 `__lab.synthetic` 标记，并在沙盒顶部显示横幅；合成证据与合成归纳必须自我标明。
- 未实现的模拟 API 返回 501 `lab_unimplemented` 并在工具栏列出，不再静默返回 `{}`。
- 角色差异真实生效（guest 401、viewer 只读 403）；任务覆盖等待 / 运行 / 完成 / 失败四态；每个项目具有可区分的资料子集。
- 边界样本：真实脱敏样本、多平台、长标题与长文本、部分字段缺失、低样本量、空数据。
- 视口预设覆盖 1920 / 1440 / 1280 / 1024 / 768 / 390；主题切换在完整工作台模式下真实生效。
