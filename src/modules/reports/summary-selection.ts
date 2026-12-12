import { reportSourceName } from "../../../packages/contracts/src/report-presentation";
import type { ReportTemplateType } from "../../../packages/contracts/src/reports";
import type { ReportFinding, ReportScopeSummary, ReportSectionData } from "./types";

// Prefer something the reader can investigate over counts of clusters or chart categories.
function priority(id: string) {
  if (/M_(TOP_PAIN|PRICE_COHORT_\d+|NEG_RATE|TOP_BRAND_SOV|TOP_GROUP)$/.test(id)) return 0;
  return /M_PRICE_UNGROUPED$/.test(id) ? 1 : 2;
}

export function headlineMetrics(section: ReportSectionData) {
  const groups = section.scopeBreakdown;
  const candidates = section.metrics.flatMap(metric => {
    const scope = groups?.find(group => group.metricIds.includes(metric.id));
    if (groups?.length && !scope) return [];
    if ((scope?.sampleCount ?? section.sampleCount) <= 0 || metric.value === null ||
        !metric.formatted.trim() || metric.formatted === "—" || /\bn\s*=\s*0\b/i.test(metric.denominator ?? "")) return [];
    return [{ metric, scope, name: scope ? `${reportSourceName(scope.sourceLabel)} · ${metric.label}` : metric.label }];
  }).sort((a, b) => priority(a.metric.id) - priority(b.metric.id));
  const firstBySource = candidates.filter((c, i) => candidates.findIndex(item => item.scope === c.scope) === i);
  return [...firstBySource, ...candidates.filter(item => !firstBySource.includes(item))].slice(0, 4);
}

const businessOrder = ["pain_points", "price_purchase", "sentiment_reputation", "active_demand", "brand_attribute_matrix",
  "brand_competition", "scenario_workaround", "topic_clusters", "discussion_trend"];
const socialOrder = ["discussion_trend", "sentiment_reputation", "topic_clusters", "community_audience", "anomaly_events"];

export function selectExecutiveFindings(template: ReportTemplateType, sections: ReportSectionData[], scopes: ReportScopeSummary[]) {
  const order = template === "commerce" ? businessOrder : template === "social" ? socialOrder : [];
  const eligible = new Set(scopes.filter(s => s.analyzedCount > 0).map(s => s.id));
  const items = sections.flatMap(section => {
    if (["executive_summary", "scope_overview", "business_actions", "sources_appendix"].includes(section.id) ||
        !["ready", "exploratory"].includes(section.state)) return [];
    const finding = section.narrative?.findings.find(f => f.scopeIds.length && f.scopeIds.every(id => eligible.has(id))
      && (f.metricIds.length || f.evidenceIds.length) && f.kind !== "recommendation");
    if (!finding) return [];
    const index = order.indexOf(section.id);
    return [{ section: section.id, finding, order: index < 0 ? order.length : index }];
  });
  return items.sort((a, b) => a.order - b.order).slice(0, 5);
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
    const actions = items.filter(item => checks[item.section] && item.finding.evidenceIds.length).slice(0, 2);
    if (actions.length) return actions.map(({ section, finding }) => ({
      ...finding, kind: "recommendation", title: (zh ? "复核 · " : "Verify · ") + finding.title,
      text: checks[section][zh ? 0 : 1],
    }));
  }
  return [{
    title: zh ? "补充独立样本" : "Collect independent observations",
    text: zh ? "在相同条件下补充不同日期和不同作者的原文，确认观察能否重复，再决定是否采取行动。" :
      "Check independent authors and dates under comparable conditions before acting.",
    kind: "recommendation", scopeIds: scopes.filter(s => s.analyzedCount > 0).map(s => s.id),
    metricIds: [], evidenceIds: [],
  }];
}
