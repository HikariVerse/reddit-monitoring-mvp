---
version: alpha
name: SIFTLINE Design Lab
description: "Historical sandbox token reference"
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
  feedback:
    duration: 140ms
    timingFunction: ease-out
  transition:
    duration: 200ms
    timingFunction: ease-out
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

## 实验室参考

文件头保留实验室历史样例的参数，便于复现实验。页面选择与布局按当前任务决定，样例不设定产品风格或组件使用限制。

核验时关注美观、可读性和操作是否一目了然。比较与流程优先用易读图示表达，检查用户能否直接看懂数据与下一步。

实验室复用正式前端源码，当前可用性、数据口径和模拟契约的核验方法见 [仓库设计参考](../DESIGN.md)。记录结果时区分真实脱敏资料与合成样本。
