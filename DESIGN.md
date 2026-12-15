---
version: alpha
name: SIFTLINE
description: "Reference values for existing theme tokens and components"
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

## 使用范围

前端以美观、可读和易用为先。首屏要让人看清关键信息与可执行的下一步，常用动作尽量少绕路。比较、变化、分布和操作流程优先用图示或直接标注的数值表达，保留必要的短说明、单位、分母与可访问的文字替代。阅读原文时保留完整内容，图示只辅助理解。

本文记录已有实现与验收方法。文件头是现有主题和组件的参数示例，实际取值以运行时主题和组件代码为准。具体页面的视觉风格、信息组织、容器形态、数量、布局和密度由当前任务及实际内容决定。历史方案和实验室示例不构成后续设计要求。

导航与权限场景见 [导航与交互](docs/design.md)。开发时确认页面服务的任务、当前资料范围、可执行操作及返回路径。

## 可用性与数据核验

- 检查键盘操作、可见焦点、关闭弹层后的焦点恢复、触屏操作和系统减少动态效果设置。
- 在所支持的主题和视口下检查文字与控件对比度。普通文字以 4.5:1 为目标，必要控件边界和图形以 3:1 为目标。状态应能在不区分颜色时识别。
- 用实际长文、长链接、多语言、缺失字段、加载与失败状态检查内容可读性和操作可达性。保留查询范围、深链接、权限和来源。
- 图表和结论可追溯至实际样本、分母、时间范围与证据。涉及报告时核对在线、独立 HTML 和打印输出。异步进度按真实状态呈现。

## 现有动效参数

**Motion Tokens**（`tokens.css`，通过 `@theme` 映射为 Tailwind 角色）：

| 令牌 | 时长 | 缓动 | 使用场景 |
|---|---:|---|---|
| `--motion-instant` | 80ms | standard | 按压、即时反馈 |
| `--motion-fast` | 120ms | standard | Hover、焦点、颜色变化 |
| `--motion-normal` | 180ms | standard | Tab、菜单、导航选中、状态切换 |
| `--motion-slow` | 250ms | enter | 抽屉、折叠、布局变化、侧栏收起 |
| `--motion-chart` | 350ms | standard | 图表初次呈现与数据更新 |

统一缓动曲线：`--ds-ease-standard: cubic-bezier(0.2, 0, 0, 1)`（标准过渡）、`--ds-ease-enter: cubic-bezier(0.16, 1, 0.3, 1)`（进入）、`--ds-ease-exit: cubic-bezier(0.4, 0, 1, 1)`（退出）。

## 业务术语与口径

主要用户文案以中文业务语言组织，现有中英文切换继续保留。短标题描述任务或内容，按钮使用明确动词+对象。用户能理解当前资料来自何处、数据覆盖多少、结论如何产生，以及下一步行动。营销术语与后端代号仅在需要时展示。

| 现有术语示例 | 默认展示 | 技术详情 |
|---|---|---|
| P01–P14 | 多维研究分析 / 对应业务分析名称 | 面板编号 |
| 站内批次 | 已收集资料（注明范围） | 批次 ID |
| 快照 | 已保存的研究结果 | snapshot 标识 |
| monitor_only | 仅持续监测 | 原始状态码 |
| Worker active | 采集服务运行中 | Worker 状态 |
| summary / full | 摘要 / 全文 | 原始内容类型 |
| 核心有效样本 | 实际纳入分析的样本 | 具体筛选规则、计数定义 |

术语替换须核对数据契约，区分检索命中、已收集、去重后、实际分析、已保存证据，保留不同口径的独立含义。时间显示用户可理解的时区，UTC 范围明确标注；不要把未采集、无权限、零样本、加载失败都写成“0”。错误告知发生了什么、影响范围、可采取的操作，并保留可复制诊断详情（管理员适用）。删除、撤销、收费和权限变更明确对象与后果。

报告区分观察事实、分析解读、待验证假设与业务建议；使用证据编号及自然语言链接，不把模型推测包装成实证结论。示例、占位符与真实数据清楚区分；禁止为展示效果编造产品数据或证据。

## 设计验证环境（Design Lab）

`npm run design-lab` 提供纯前端沙盒，直接复用 `apps/web/src` 正式源码。V3.2 起沙盒要求：

- 模拟层严格对齐正式契约：内容检索解析 `query` / `anyTerms` / `allTerms` / `exclusions` / `searchScope` / `platform(s)` / `kind(s)` / `sourceId(s)` / `community` / `tier` / `language(s)` / `from` / `to` / `sort` / `limit` / `cursor`；详情返回 `{ content }`，讨论树返回 `{ root, nodes, contextMissing, capped }`；`totalMatching` 按契约保持 `null`。
- 不存在的原文返回 404 明确缺失状态，禁止回退到任意一条内容。
- 实验室合成内容一律带 `__lab.synthetic` 标记，并在沙盒顶部显示横幅；合成证据与合成归纳必须自我标明。
- 未实现的模拟 API 返回 501 `lab_unimplemented` 并在工具栏列出，不再静默返回 `{}`。
- 角色差异真实生效（guest 401、viewer 只读 403）；任务覆盖等待 / 运行 / 完成 / 失败四态；每个项目具有可区分的资料子集。
- 边界样本：真实脱敏样本、多平台、长标题与长文本、部分字段缺失、低样本量、空数据。
- 视口预设覆盖 1920 / 1440 / 1280 / 1024 / 768 / 390；主题切换在完整工作台模式下真实生效。
