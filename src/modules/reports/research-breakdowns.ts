import type { ExploreAnalyzeResponse } from "../../../packages/contracts/src/explore";
import type { ReportEvidencePopulation } from "../../../packages/contracts/src/reports";
import { researchReadings } from "../../../packages/contracts/src/research-readings";
import type { ReportSectionData } from "./types";

type Row = Record<string, unknown>;
type Item = {label: string; values: Array<string | number>; evidence_ref?: unknown};
interface Breakdown { section: string; id: string; title: string; columns: string[]; items: Item[] }
const list = (value: unknown): Row[] => Array.isArray(value) ? value : [];
const n = (value: unknown) => typeof value === "number" ? value : 0;
const roleLabels: Record<string, string> = {
  core: "核心样本", adjacent: "相邻使用场景", promotion: "促销", channel: "渠道与交付", incidental: "偶然提及",
  related: "关联线索", background: "背景材料", rejected: "排除或重复", unknown: "未判定",
};
const names: Record<string,string> = {positive:"正面",negative:"负面", mixed:"正负并存",
  planned:"计划中",negated:"已否认",unspecified:"未确认", unknown:"币种未标注", unknown_dollar:"美元符号，地区未明",
  unknown_yen_yuan:"日元或人民币未明",unknown_rupee:"卢比地区未明",unknown_mixed:"币种冲突"};

/** Create display rows and request their own members before persisting the snapshot. */
export function prepareBreakdowns(study: ExploreAnalyzeResponse) {
  const metric = new Map(study.panels.flatMap(p => p.metrics.map(m => [m.metric_id, m.data] as const)));
  const readings = researchReadings(study.panels, study.retrieval?.purpose ?? "", study.sourceProfile.analyzedDocuments);
  const tables: Breakdown[] = [];
  const roles = study.semanticContext?.roles;
  if (roles) tables.push({
    section:"scope_overview", id:"C_SCOPE_ROLES", title:"候选材料去了哪里", columns:["资料归类","篇数","计入核心指标"],
    items:Object.entries(roleLabels).flatMap(([key,label]) => roles[key]?.member_count ? [{
      label, values:[label,roles[key].member_count,key === "core" ? "是" : "否"], evidence_ref:roles[key],
    }] : []),
  });

  const modelFeedback = list(metric.get("MI19")?.feedback);
  if (modelFeedback.length) tables.push({
    section:"brand_attribute_matrix", id:"C_MODEL_FEEDBACK", title:"逐款核对体验反馈", columns:["品牌与型号","属性","方向","原文","讨论串"],
    items:modelFeedback.map(row => {
      const model = [row.brand, row.model].filter(Boolean).join(" ");
      const direction = names[String(row.polarity)] ?? "待核实";
      return {label: [model,row.attribute,direction].join(" · "), values:[model,String(row.attribute),direction,n(row.documents),n(row.threads)],
        evidence_ref: row.evidence_ref};
    }),
  });
  const brands = list(metric.get("MI05")?.brands).filter(row => row.roles);
  if (brands.length) tables.push({
    section:"brand_competition",id:"C_BRAND_ROLES",title:"品牌出现在哪些讨论中",columns:["品牌","提及","使用或购买","考虑中","主动推荐","识别到的型号"],
    items:brands.map(row => {
      const role = row.roles as Record<string, Row>;
      const models = list(row.models).slice(0, 4).map(m => String(m.model)).join("、");
      return {label:String(row.brand), values:[String(row.brand), n(row.documents), n(role.used?.documents), n(role.considered?.documents),
        n(role.recommended?.documents), models || "—"], evidence_ref:row.evidence_ref};
    }),
  });
  const tentative = list(metric.get("MI14")?.unconfirmed);
  if (tentative.length) tables.push({
    section:"brand_competition",id:"C_TENTATIVE",title:"未确认的比较与换牌线索",columns:["涉及品牌","状态","原文"],
    items:tentative.map(row => {
      const label = [row.brand_a,row.brand_b].join(row.relation_type === "switch" ? " → " : " / ");
      return {label, values:[label,names[String(row.state)] ?? "未确认",n(row.documents)],evidence_ref:row.evidence_ref};
    }),
  });
  const prices = metric.get("MI24");
  const amounts = [...list(prices?.price_groups), ...list(prices?.context_amounts)];
  if (amounts.length) tables.push({
    section:"price_purchase",id:"C_PRICE_ROLES",title:"按金额用途核对原文",columns:["样本范围","金额用途","币种","篇数","原文金额示例"],
    items:amounts.map(row => {
      const role = roleLabels[String(row.scope_role)] ?? "原文";
      const label = [role,row.kind,names[String(row.currency)] ?? row.currency].join(" · ");
      return {label, values:[role, String(row.kind), names[String(row.currency)] ?? String(row.currency),
        n(row.documents), [...new Set(list(row.examples).map(x => String(x.raw)))].join("、")], evidence_ref:row.evidence_ref};
    }),
  });
  return {readings, tables};
}

export function applyBreakdowns(
  sections: Map<string,ReportSectionData>,
  data: ReturnType<typeof prepareBreakdowns>,
  population: (section: string, row: {label:string; evidence_ref?:unknown}) => ReportEvidencePopulation | null,
) {
  for (const table of data.tables) {
    const section = sections.get(table.section);
    if (!section || !table.items.length) continue;
    const points = table.items.map(row => population(section.id,row));
    section.charts.unshift({id:table.id, title:table.title, kind:"table", unit:"篇", xLabels:[], series:[],
      table:{columns:table.columns, rows:table.items.map(row => row.values)},pointEvidence:points,
      evidenceIds:[...new Set(points.flatMap(p => p?.savedEvidenceIds ?? []))]});
  }
  for (const reading of data.readings) {
    const section = sections.get(reading.section);
    if (!section) continue;
    const point = population(section.id, reading) ?? undefined;
    const supporting = (reading.supporting ?? []).flatMap(item => {
      const ref = population(section.id, item);
      return ref?.total ? [ref] : [];
    });
    const saved = [point, ...supporting].flatMap(ref => ref?.savedEvidenceIds ?? []);
    section.metrics.unshift({id:reading.id,label:reading.label,value:reading.value,unit:reading.unit,
      formatted:reading.value.toLocaleString("en-US"),denominator:reading.denominator,observation:reading.observation,
      population:point,supporting,evidenceIds:[...new Set(saved)]});
    // Keep low-support diagnostics visible in the data table, out of the findings.
    for (const metric of section.metrics) {
      if (/^M_(?:TOP_NEG_ATTR|OVERALL_NSI|MATRIX_CELLS|NET_SENTIMENT|NEG_RATE|TOP_BRAND_SOV|PRICE_COHORT_\d+|SENT_.*)$/.test(metric.id)) {
        metric.detailOnly = true;
      }
    }
  }
}
