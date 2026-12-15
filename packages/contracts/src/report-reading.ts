import type { ReportEvidencePopulation, ReportEvidenceUse, ReportObservation, ReportSectionScope } from "./reports";
import { purposeOrder } from "./research-readings";

interface Metric {
  id: string;
  label: string;
  denominator?: string;
  observation?: ReportObservation;
  population?: ReportEvidencePopulation;
  supporting?: ReportEvidencePopulation[];
  evidenceIds?: string[];
}
interface Finding {
  title: string;
  text: string;
  kind: string;
  evidenceIds: string[];
  metricIds: string[];
  scopeIds: string[];
}
interface Section {
  id: string;
  state: string;
  sampleCount: number;
  metrics: Metric[];
  narrative?: { findings: Finding[]; summary: string } | null;
}
interface Reading {
  sections: Section[];
  provenance: Record<string, unknown>;
  evidence: Array<{id: string}>;
}

/** Apply only when recommending chapters for a new commerce report. Saved order is authoritative. */
export function commerceSectionOrder(ids: string[], purpose: string) {
  const requested=purposeOrder(purpose);
  if (!requested.length) return ids;
  if(requested[0]!=="active_demand"){
    const leading=["executive_summary","scope_overview",...requested];
    return [...new Set([...leading.filter(id=>ids.includes(id)),...ids])];
  }
  const priority = ["executive_summary", "scope_overview", "active_demand", "pain_points",
    "scenario_workaround", "brand_attribute_matrix", "price_purchase", "brand_competition"];
  return [...priority.filter(id => ids.includes(id)), ...ids.filter(id => !priority.includes(id))];
}

/** Both readers render the question and its table before the remaining statistics.
 * Use the stored table and measurement together, never re-derive rows from excerpts. */
const chapterProofs:Record<string,[metric:string,chart:string][]>={
  active_demand:[["M_NEED_CONDITIONS","C_NEED_CONDITIONS"]],
  brand_competition:[["M_COMPARED_MODELS","C_MODEL_PAIRS"],["M_BRAND_USAGE","C_BRAND_ROLES"]],
  brand_attribute_matrix:[["M_MODEL_FEEDBACK","C_MODEL_FEEDBACK"]],
  topic_clusters:[["M_TOPIC_EXPRESSION","C_TOPIC_EXPRESSIONS"]],
  pain_points:[["M_ISSUE_CHECK","C_ISSUE_CHECKS"]],
  price_purchase:[["M_OFFER_MENTIONS","C_OFFER_MENTIONS"],["M_PAID_SUPPORT","C_PRICE_ROLES"]],
};
export function chapterGroups<M extends Metric & {detailOnly?:boolean}, C extends {id:string}>(
  section: {id:string; scopeId:string; state:string; metrics:M[]; charts:C[]; scopeBreakdown?:ReportSectionScope[]},
  evidence: Array<{id:string; scopeId:string; uses?:ReportEvidenceUse[]}>, en:boolean,
) {
  return (section.scopeBreakdown ?? [null]).filter(group => !group || group.sampleCount > 0 || section.id === "scope_overview").map(group => {
    const metrics = section.metrics.filter(m => (!group || group.metricIds.includes(m.id)) && (!m.detailOnly || !m.id.includes("M_PRICE_COHORT_")));
    const charts = section.charts.filter(c => !group || group.chartIds.includes(c.id));
    const pair=chapterProofs[section.id]?.find(([measure,chart])=>
      metrics.some(m=>m.id.endsWith(measure) && m.observation) && charts.some(c=>c.id.endsWith(chart)));
    const metric = pair && metrics.find(m => m.id.endsWith(pair[0]));
    const table = pair && charts.find(c => c.id.endsWith(pair[1]));
    if (!["ready","exploratory"].includes(group?.state ?? section.state) || !metric?.observation || !table) {
      return {group, metrics, charts};
    }
    const examples: Array<{id:string; ref:string; label:string; passage:string}> = [];
    const proofs = [metric.population,...(metric.supporting ?? [])].filter((p):p is ReportEvidencePopulation => !!p)
      .map(p => ({...p,savedEvidenceIds:p.savedEvidenceIds.filter(id => evidence.some(item =>
        item.id === id && item.scopeId === (group?.scopeId ?? section.scopeId)))}));
    for (const point of proofs) {
      for (const id of point.savedEvidenceIds) {
        if (examples.some(item => item.id === id)) continue;
        const item = evidence.find(e => e.id === id && e.scopeId === (group?.scopeId ?? section.scopeId));
        const use = item?.uses?.find(u => u.moduleId === section.id && u.evidenceId === point.evidenceId && u.passage);
        if (!use?.passage) continue;
        examples.push({id,ref:point.evidenceId,label:use.label || point.label,passage:use.passage});
        break;
      }
      if (examples.length === 2) break;
    }
    const observation = metric.observation;
    const supplement=section.id==="active_demand" ?
      (en?"Supporting statistics · active intents may cover different items":"补充统计 · 按主动需求意图分类，范围可能与选购咨询不同"):
      (en?"Other evidence and measures":"其他证据与统计");
    const decision = {metric, table, examples, proofs, supplement, text:en ? observation.en : observation.zh,
      check:en ? observation.checkEn : observation.checkZh};
    return {group, decision, metrics:metrics.filter(m => m !== metric), charts:charts.filter(c => c !== table)};
  });
}

export function repeatsDecision(finding: Finding, groups: ReturnType<typeof chapterGroups>) {
  return finding.kind === "observation" && finding.metricIds.length === 1 && groups.some(({decision}) =>
    decision && decision.metric.id === finding.metricIds[0] && finding.text.endsWith(decision.text));
}

export function readingPurpose(provenance: Record<string, unknown>, title: string) {
  const values = [provenance.question, provenance.focus].filter(
    (text): text is string => typeof text === "string" && !!text.trim() && text.trim() !== title.trim());
  return [...new Set(values.map(s => s.trim()))].join(" · ");
}

export function readingBrief(doc: Reading) {
  const executive = doc.sections.find(s => s.id === "executive_summary");
  const actions = doc.sections.find(s => s.id === "business_actions")?.narrative?.findings ?? [];
  const available = new Set(doc.evidence.map(e => e.id));
  const en = doc.provenance.language === "en";
  const metrics = new Map(doc.sections.flatMap(section =>
    section.metrics.map(metric => [metric.id, {section, metric}] as const)));
  const notes = distinctFindings(executive?.narrative?.findings ?? []).flatMap(f => {
    const members = [...new Set(f.evidenceIds.filter(id => available.has(id)))];
    const pairs = f.metricIds.flatMap(id => metrics.get(id) ?? []);
    const related = pairs.find(pair => pair.metric.observation) ?? pairs[0];
    const action = actions.find(a =>
      a.metricIds.some(id => f.metricIds.includes(id)) &&
      a.evidenceIds.some(id => members.includes(id)) &&
      a.scopeIds.every(id => f.scopeIds.includes(id)));
    // A verified daily series supports a count without a sample-member list.
    const dayCount=related?.section.id==="discussion_trend" && /M_P01_(?:PEAK|WEEK_CHANGE)$/.test(related.metric.id) &&
      related.metric.observation && f.kind==="observation" && !f.evidenceIds.length;
    if (!related || (!members.length && !dayCount)) return [];
    const {section, metric} = related;
    const populations = [metric.population, ...(metric.supporting ?? [])].flatMap(p => !p ? [] :
      [{...p, savedEvidenceIds:p.savedEvidenceIds.filter(id => available.has(id))}]);
    // Never upgrade an old chapter-level reference into an exact measurement.
    const bound = populations.length && members.every(id => populations.some(p => p.savedEvidenceIds.includes(id)));
    const next = action?.text || (en ? metric.observation?.checkEn : metric.observation?.checkZh);
    const prefix = f.title.split(" · ")[0] + " · ";
    const text = f.text.startsWith(prefix) && f.title.includes(" · ") ? f.text.slice(prefix.length) : f.text;
    const title = metric.id.endsWith("M_PRODUCT_OPINIONS") && metric.observation && !en ?
      f.title.replace(metric.label,"产品评价与覆盖") : f.title;
    return [{finding:{...f,text,title}, sectionId:section.id, denominator:metric.denominator, next, members,
      populations: bound ? populations : []}];
  });
  return {executive, notes: notes.slice(0, 3), en};
}

export function evidenceContexts(uses?: ReportEvidenceUse[], refIds?: string[], moduleId?: string) {
  const few = uses?.filter(u => refIds?.length ? refIds.includes(u.evidenceId) : !moduleId || u.moduleId === moduleId) ?? [];
  const seen = new Set<string>();
  return few.flatMap(u => {
    const title = u.label || u.reason;
    const key = JSON.stringify([title,u.reason,u.passage]);
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ title, passage:u.passage, reason:u.reason, evidenceId:u.evidenceId }];
  });
}

export function shouldCollapse(section: Section, compact = false) {
  if (["executive_summary", "business_actions"].includes(section.id)) return false;
  if (compact || !["ready", "exploratory"].includes(section.state)) return true;
  if (section.metrics.some(m => m.observation)) return false;
  return !section.narrative?.findings.some(f => f.evidenceIds.length) ||
    ["scope_overview", "lexical_features", "temporal_rhythm", "sources_appendix"].includes(section.id);
}

export function sameObservations(summary: string, items: Finding[]) {
  // Preserve decimal points, version numbers and word boundaries.
  const normalize = (s: string) => s.trim().replace(/\s+/gu," ").replace(/[。.!！]+$/u,"");
  const texts = items.map(f=>normalize(f.text));
  return items.length>0 && ["。","。 ",". "," "].some(glue=>normalize(summary)===texts.join(glue));
}

/** Keep separate claims when references, populations or certainty differ. */
export function distinctFindings<T extends Finding>(items:T[]) {
  const seen = new Set<string>();
  return items.filter(item=>{
    const key=JSON.stringify([item.kind,item.title.trim(),item.text.trim(),
      [...(item.metricIds??[])].sort(),[...(item.scopeIds??[])].sort(),[...(item.evidenceIds??[])].sort()]);
    if(seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function chapterLimitations(warnings:string[],limitations:string[] = []) {
  return [...new Set([...limitations,...warnings].map(s=>s.trim().replace(/[；。]+$/u,"")).filter(Boolean))];
}

export function findingContext(sections:Section[],finding:Finding,evidenceId:string,fallback:string) {
  const linked=sections.flatMap(s=>s.metrics.filter(m=>finding.metricIds?.includes(m.id))
    .flatMap(m=>[m.population,...(m.supporting??[])])
    .flatMap(p=>p?.savedEvidenceIds.includes(evidenceId)?[{sectionId:s.id,ref:p.evidenceId}]:[]));
  return {sectionId:linked[0]?.sectionId??fallback,refs:[...new Set(linked.map(l=>l.ref))]};
}

export function sortValue(input: string | number) {
  const text = String(input).trim();
  if (!text || /^(?:—|–|-|n\/?a|未知|暂无数据)$/i.test(text)) return {group:"missing", key:""};
  if (/^\d{4}-\d\d-\d\d(?:$|[T ])/u.test(text)) {
    const timestamp = Date.parse(text.replace(" UTC", "Z"));
    if (Number.isFinite(timestamp)) return {group:"date",key:timestamp};
  }
  const match = /^([A-Z]{3}|[$€£₹¥￥])?\s*([+−-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*(%|％|[A-Z]{3}|条|次|篇|个|元)?$/u.exec(text);
  if (match) return {group:"number/" + (match[1] || match[3] || "").replace("％","%"),
    key:Number(match[2].replaceAll(",","").replace("−","-"))};
  return {group:"label", key:text};
}

export function compareRows(a: ReturnType<typeof sortValue>, b: ReturnType<typeof sortValue>, direction: 1 | -1) {
  if (a.group !== b.group) {
    if (a.group === "missing" || b.group === "missing") return a.group === "missing" ? 1 : -1;
    return a.group.localeCompare(b.group);
  }
  return direction * (typeof a.key === "number" && typeof b.key === "number" ? a.key - b.key :
    String(a.key).localeCompare(String(b.key), "zh-CN", {numeric:true, sensitivity:"base"}));
}
