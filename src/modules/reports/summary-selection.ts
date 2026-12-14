import { purposeOrder } from "../../../packages/contracts/src/research-readings";
import { reportSourceName } from "../../../packages/contracts/src/report-presentation";
import type { ReportTemplateType } from "../../../packages/contracts/src/reports";
import type { ReportFinding, ReportScopeSummary, ReportSectionData } from "./types";

// Prefer something the reader can investigate over counts of clusters or chart categories.
function priority(id: string) {
  if (/M_(?:ISSUE_CHECK|OFFER_MENTIONS|COMPARED_MODELS|TOPIC_EXPRESSION)$/.test(id)) return -1;
  if (/M_(TOP_PAIN|PRICE_COHORT_\d+|NEG_RATE|TOP_BRAND_SOV|TOP_GROUP)$/.test(id)) return 0;
  return /M_PRICE_UNGROUPED$/.test(id) ? 1 : 2;
}

export function headlineMetrics(section: ReportSectionData) {
  const groups = section.scopeBreakdown;
  const candidates = section.metrics.flatMap(metric => {
    const scope = groups?.find(group => group.metricIds.includes(metric.id));
    if (groups?.length && !scope || metric.detailOnly || (scope?.state && !["ready","exploratory"].includes(scope.state))) return [];
    if (metric.value === 0 && /M_(?:PAIN_CLUSTERS|NEED_CLUSTERS|TOP_PAIN|ANOMALIES|DIRECT_COMP_EDGES|MATRIX_CELLS|WORKAROUND_DOCS|TOP_NEG_ATTR)$/.test(metric.id)) return [];
    if ((scope?.sampleCount ?? section.sampleCount) <= 0 || metric.value === null ||
        !metric.formatted.trim() || metric.formatted === "—" || /\bn\s*=\s*0\b/i.test(metric.denominator ?? "")) return [];
    return [{ metric, scope, name: scope ? `${reportSourceName(scope.sourceLabel)} · ${metric.label}` : metric.label }];
  }).sort((a, b) => Number(!!b.metric.observation) - Number(!!a.metric.observation) || priority(a.metric.id) - priority(b.metric.id));
  const firstBySource = candidates.filter((c, i) => candidates.findIndex(item => item.scope === c.scope) === i);
  return [...firstBySource, ...candidates.filter(item =>
    !firstBySource.some(first => item === first || first.scope === item.scope && first.metric.observation))].slice(0, 4);
}

const businessOrder = ["pain_points", "price_purchase", "sentiment_reputation", "active_demand", "brand_attribute_matrix",
  "brand_competition", "scenario_workaround", "topic_clusters", "discussion_trend"];
const socialOrder = ["discussion_trend", "sentiment_reputation", "topic_clusters", "community_audience", "anomaly_events"];

export function selectExecutiveFindings(template: ReportTemplateType, sections: ReportSectionData[], scopes: ReportScopeSummary[], purpose = "") {
  const focus = purposeOrder(purpose);
  const readings = ["brand_attribute_matrix", "price_purchase", "sentiment_reputation", "brand_competition", "active_demand"];
  const order = template === "commerce" ? businessOrder : template === "social" ? socialOrder : [];
  const eligible = new Set(scopes.filter(s => s.analyzedCount > 0).map(s => s.id));
  const items = sections.flatMap(section => {
    if (["executive_summary", "scope_overview", "business_actions", "sources_appendix"].includes(section.id) ||
        !["ready", "exploratory"].includes(section.state)) return [];
    const findings = (section.narrative?.findings ?? []).filter(f =>
      f.scopeIds.length && f.scopeIds.every(id => eligible.has(id)) &&
      (f.metricIds.length || f.evidenceIds.length) && f.kind !== "recommendation");
    const candidates = findings.flatMap(finding => {
      const measures = section.metrics.filter(m => finding.metricIds.includes(m.id));
      if (measures.some(m => m.value === null || /\bn\s*=\s*0\b/i.test(m.denominator ?? ""))) return [];
      const metric = measures.find(m => m.observation);
      const members = new Set(measures.flatMap(m => m.evidenceIds ?? []));
      if (members.size && finding.evidenceIds.some(id => !members.has(id))) return [];
      const supported = measures.length > 0 && finding.evidenceIds.length > 0;
      const index = order.indexOf(section.id);
      const intent = focus.indexOf(section.id);
      const rank = intent >= 0 ? intent : focus.length + (metric && readings.includes(section.id) ? readings.indexOf(section.id) :
        readings.length + (index < 0 ? order.length : index));
      return [{ section: section.id, finding, order: rank, observation: metric?.observation,
        support: supported ? (members.size ? 2 : 1) : 0 }];
    }).sort((a,b) => b.support - a.support || Number(!!b.observation) - Number(!!a.observation) || a.order - b.order);
    // A metric-only finding must not consume a scope before a verifiable one.
    const seen = new Set<string>();
    return candidates.filter(({finding}) => {
      if (finding.scopeIds.every(id => seen.has(id))) return false;
      for (const id of finding.scopeIds) seen.add(id);
      return true;
    });
  }).sort((a, b) => Number(b.order<focus.length) - Number(a.order<focus.length) ||
    Number(!!b.support) - Number(!!a.support) || a.order - b.order);
  // Include well-grounded findings from more than one source, when available.
  const first = items.filter((item, i) => items.findIndex(f => f.finding.scopeIds[0] === item.finding.scopeIds[0]) === i);
  return [...first, ...items.filter(f => !first.includes(f))].slice(0, 5);
}

const checks: Record<string, [string, string]> = {
  pain_points: ["对照退货原因和售后工单，核实该问题在哪些型号与使用条件下重复出现，再决定改进顺序。", "Compare returns and support tickets by model and use case before prioritizing fixes."],
  price_purchase: ["区分实际购买、标价和预算，再与同规格商品的成交记录对照。不要直接用提及价格定价。", "Separate paid prices, offers and budgets. Compare like-for-like orders before pricing."],
  sentiment_reputation: ["抽查评价原文，区分产品体验和配送、售后问题，再与同期评价对照。", "Review comments for product versus delivery and support issues. Compare with reviews from the same period."],
  active_demand: ["核查提问者是否明确描述了使用障碍，再用访谈验证需求。", "Check what prevented use and validate the need in interviews."],
  discussion_trend: ["核对活跃日期的原文与采集覆盖，排除单次事件或数据缺口后再判断趋势。", "Review active dates and collection gaps before inferring a trend."],
};

export function followUpChecks(items: ReturnType<typeof selectExecutiveFindings>, scopes: ReportScopeSummary[], lang: "zh" | "en", individual: boolean): ReportFinding[] {
  const zh = lang === "zh";
  if (!individual) {
    const actions = items.flatMap(({ section, finding, observation }) => {
      if (!finding.evidenceIds.length && !(section==="discussion_trend" && observation)) return [];
      const check = (zh ? observation?.checkZh : observation?.checkEn) ?? checks[section]?.[zh ? 0 : 1];
      if (!check) return [];
      return [{
        ...finding, kind: "recommendation" as const, title: (zh ? "复核 · " : "Verify · ") + finding.title,
        text: check.replace(/([^.。])$/, zh ? "$1。" : "$1."),
      }];
    });
    if (actions.length) return actions.slice(0, 2);
  }
  return [{
    title: zh ? "补充独立样本" : "Collect independent observations",
    text: zh ? "在相同条件下补充不同日期和不同作者的原文，确认观察能否重复，再决定是否采取行动。" :
      "Check independent authors and dates under comparable conditions before acting.",
    kind: "recommendation", scopeIds: scopes.filter(s => s.analyzedCount > 0).map(s => s.id),
    metricIds: [], evidenceIds: [],
  }];
}
