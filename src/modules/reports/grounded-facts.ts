import type { ReportScopeSummary, ReportSectionData } from './types';

export type ReportFactBindings = Record<string, string>;

/** Keep quantities, dates, units and population names together when the model cites a fact. */
export function buildReportFactBindings(scopes: ReportScopeSummary[], sections: ReportSectionData[], global = false): ReportFactBindings {
  const facts: ReportFactBindings = {};
  for (const scope of scopes) {
    facts[`scope:${scope.id}:sample`] = `${scope.sourceLabel}：${scope.analyzedCount.toLocaleString()} ${scope.analyzedUnit}`;
    facts[`scope:${scope.id}:window`] = `${scope.sourceLabel}实际内容日期：${scope.range.from ?? '起点未知'} 至 ${scope.range.to ?? '终点未知'}，${scope.range.activeDays} 个活跃日（不代表连续观测）`;
    if (scope.requestedWindow) facts[`scope:${scope.id}:research_window`] = `${scope.sourceLabel}研究窗口（UTC，截止不含）：${scope.requestedWindow.from ?? '起点未限定'} 至 ${scope.requestedWindow.to ?? '终点未限定'}`;
  }
  for (const section of sections) for (const metric of section.metrics) {
    const scopeId = section.scopeBreakdown?.find((group) => group.metricIds.includes(metric.id))?.scopeId ?? section.scopeId;
    const source = scopes.find((scope) => scope.id === scopeId)?.sourceLabel ?? scopeId;
    const label = metric.label.replace(/\s*[（(](?:SL|SR|PR|OD|MI)\d+[）)]/g, '');
    facts[global ? `${section.id}:${metric.id}` : metric.id] = `${scopes.length > 1 ? `${source} · ` : ''}${label}：${metric.value === null ? '暂无适用数据' : metric.formatted}${metric.unit ? ` ${metric.unit}` : ''}${metric.denominator ? `（分母：${metric.denominator}）` : ''}${metric.note ? `；${metric.note}` : ''}`;
  }
  return facts;
}

/** Exact quantitative prose comes from measured bindings, never a free numeric whitelist. */
export function resolveReportFactText(text: string, bindings: ReportFactBindings, references?: unknown): { ok: true; text: string } | { ok: false; reason: string } {
  if (references !== undefined && (!Array.isArray(references) || references.length > 16 || references.some((id) => typeof id !== 'string' || !Object.hasOwn(bindings, id)))) {
    return { ok: false, reason: 'Invalid fact reference list' };
  }
  const withoutSlots = text.replace(/\{\{fact:([A-Za-z0-9_:.-]+)\}\}/g, '');
  if (/\{\{|\}\}/.test(withoutSlots)) return { ok: false, reason: 'Malformed fact reference' };
  if (/(?:本次|本节|系统|数据|报告).{0,12}(?:未做|未披露|未提供|未单独统计)|(?:未做|未披露).{0,20}(?:评估|条数|口径|去重)/u.test(withoutSlots)) {
    return { ok: false, reason: 'Execution-method availability must come from measured context' };
  }
  // Product names and physical/technical specs (12V, 2.4GHz, 24小时, IPX7, 1000Wh) may contain digits;
  // standalone counts, dates, percentages and currency amounts must use a supplied fact binding.
  const withoutModelNames = withoutSlots
    .replace(/\b[A-Za-z][A-Za-z0-9]*[-_]?\d+(?:\.\d+)*[A-Za-z0-9-]*\b/g,
      (name) => /^(?:USD|EUR|GBP|CNY|JPY|AUD|CAD|HKD|NZD|RMB|N)\d/i.test(name) ? name : '')
    .replace(/\b\d+(?:\.\d+)?\s*(?:v|mv|kv|w|kw|wh|kwh|mah|ah|hz|khz|mhz|ghz|mm|cm|m|inch|in|oz|g|kg|lb|lbs|db|ms|fps|gb|tb|mb|kb|nm|dpi)\b/gi, '')
    .replace(/\d+(?:\.\d+)?\s*(?:小时|分钟|秒|瓦|千瓦|瓦时|伏|毫安|毫米|厘米|克|千克|分贝|赫兹)/gu, '');
  if (/\d|[零一二三四五六七八九十百千万两]+(?:条|篇|个活跃|个样本|天|倍|万元|美元|英镑)/u.test(withoutModelNames)) {
    return { ok: false, reason: 'Quantities and dates must use supplied fact references' };
  }
  let unknown = false;
  const used = new Set<string>();
  let rendered = text.replace(/\{\{fact:([A-Za-z0-9_:.-]+)\}\}/g, (_, id: string) => {
    if (!Object.hasOwn(bindings, id)) { unknown = true; return ''; }
    used.add(id);
    return bindings[id];
  });
  if (unknown) return { ok: false, reason: 'Unknown fact reference' };
  // Four is a reading limit, not a reason to discard otherwise valid writing.
  // Validate every supplied reference above, including those beyond this limit.
  const selected = [...new Set(Array.isArray(references) ? references : [])].filter((id) => !used.has(id)).slice(0, 4).map((id) => bindings[id]);
  if (selected.length) rendered = `${rendered.replace(/[。.]$/, '')}（${selected.join('；')}）。`;
  return rendered.length > 6000 ? { ok: false, reason: 'Rendered fact claim exceeds budget' } : { ok: true, text: rendered };
}

/** Method/coverage limitations are facts of execution, not model guesses about unavailable data. */
export function reportScopeLimitations(scopes: ReportScopeSummary[], sections: ReportSectionData[], language: 'zh' | 'en'): string[] {
  const common = language === 'zh' ? '结论仅适用于本次已授权研究样本，不能外推为平台总体、市场份额或销量。'
    : 'Conclusions apply only to the authorized research sample, not population coverage, market share or sales.';
  const detection = language === 'zh' ? '语义分类和规则检出可能误判或漏判；零检出只表示本次方法未识别到，不证明原文中不存在相应表达。'
    : 'Semantic classification and detectors can miss or misclassify expressions; zero detections do not prove their absence from the source text.';
  return [...new Set([common, detection,
    ...scopes.map((scope) => `${scope.sourceLabel}：${scope.analyzedCount.toLocaleString()} ${scope.analyzedUnit}；${scope.range.activeDays} 个活跃日，活跃日期数不代表连续观测窗口。${scope.samplingNote}`),
    ...sections.flatMap((section) => section.warnings)])].slice(0, 8);
}

/** An absent binding is legacy/unknown. An explicitly empty set means no saved member exists. */
export function measureMembers(sections: ReportSectionData[]) {
  const bindings = new Map<string, Set<string>>();
  for (const section of sections) for (const m of section.metrics) {
    if (m.evidenceIds || m.population || m.supporting || m.observation) {
      bindings.set(m.id, new Set(m.evidenceIds ?? []));
    }
  }
  return bindings;
}

export function unsupportedCommercialClaim(asserted: string) {
  return /(?:预算|询价|报价|标价|促销价|原价|价差|建议零售价).{0,14}(?:等于|即为|就是|说明|反映|证明|代表|表明|确认).{0,12}(?:实付|成交|到手价|支付意愿)/iu.test(asserted)
    || /(?:提及|讨论|声量|搜索|互动|热度).{0,14}(?:等于|说明|证明|代表|表明|反映|确认).{0,10}(?:市场份额|销量|品牌偏好|转化率|市占率|销售额)/iu.test(asserted)
    || /(?:计划|考虑|打算|准备|倾向).{0,16}(?:说明|证明|表明|意味着|等于).{0,10}(?:已经|完成|实际)(?:转向|换牌|切换|购买|买了|迁移)/iu.test(asserted)
    || /(?:budgets?|quotes?|list(?:ed)? prices?|mentions?|discussion volume|plans? to switch).{0,14}(?:show|prove|confirm|demonstrate|represent|indicate)s?.{0,18}(?:sales|market (?:leadership|share)|prices? paid|selling price|conversion|purchase|switched)/iu.test(asserted);
}
