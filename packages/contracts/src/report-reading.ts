import type { ReportEvidencePopulation, ReportEvidenceUse, ReportObservation } from "./reports";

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
  const notes = (executive?.narrative?.findings ?? []).flatMap(f => {
    const members = f.evidenceIds.filter(id => available.has(id));
    const pairs = f.metricIds.flatMap(id => metrics.get(id) ?? []);
    const related = pairs.find(pair => pair.metric.observation) ?? pairs[0];
    const action = actions.find(a =>
      a.metricIds.some(id => f.metricIds.includes(id)) &&
      a.evidenceIds.some(id => members.includes(id)) &&
      a.scopeIds.every(id => f.scopeIds.includes(id)));
    if (!members.length || !related) return [];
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
    const key = title + "\n" + u.passage;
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
  const normalize = (s: string) => s.replace(/[。.!！\s]+/gu,"");
  return items.length > 0 && normalize(summary) === normalize(items.map(f => f.text).join(""));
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
