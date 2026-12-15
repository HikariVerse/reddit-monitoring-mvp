import type { ReportDetailDto, ReportMetricDatum, ReportScopeSummary } from '../api/reports';

type Point = {
  scope: ReportScopeSummary;
  section: string;
  sectionId: string;
  metric: ReportMetricDatum;
  value: number;
  count: number;
  basis: string;
  unit: string;
  evidenceId?: string;
};
const sorted = (ids?: string[]) => [...new Set(ids ?? [])].sort();
const source = (s: ReportScopeSummary) => [
  s.sourceKind, s.sourceLabel, s.analyzedUnit, s.archiveRefId, s.monitorId, sorted(s.sourceIds), sorted(s.batchIds),
];
const scopeKey = (s: ReportScopeSummary) => JSON.stringify([
  source(s), s.query, s.samplingNote, s.engineLabel, s.range?.from, s.range?.to, s.requestedWindow,
]);
const windowBounds = (s: ReportScopeSummary) => s.requestedWindow ?? s.range;

// Only use a repeated metric when the saved source breakdown tells us which population it measures.
// Do not silently choose the first of duplicate labels, mix price units or turn missing data into 0.
function points(r: ReportDetailDto) {
  const values = new Map<string,Point|null>();
  const refs = new Set(r.evidence.map(item => item.id));
  for (const section of r.sections) {
    for (const m of section.metrics ?? []) {
      if (m.detailOnly || typeof m.value !== 'number' || !Number.isFinite(m.value)) continue;
      const matches = section.scopeBreakdown?.filter(g => g.metricIds.includes(m.id)) ?? [];
      if (matches.length > 1 || (!matches.length && section.scopeBreakdown?.length)) continue;
      const group = matches[0];
      if (!['ready','exploratory'].includes(group?.state ?? section.state)) continue;
      const s = r.scopes.find(s => s.id === (group?.scopeId ?? section.scopeId)) ??
        (!group && r.scopes.length === 1 ? r.scopes[0] : undefined);
      if (!s?.sourceKind || !s.analyzedUnit) continue;
      const metricId = group && m.id.startsWith(s.id+'-') ? m.id.slice(s.id.length+1) : m.id;
      const basis = m.denominator || group?.denominatorLabel || section.denominatorLabel;
      const unit = m.unit || (m.formatted?.includes('%') ? '%' : '');
      const method = group?.method || section.method;
      if (!metricId || !basis || !method || !m.label || (!unit && /[$€£¥￥]/.test(m.formatted))) continue;
      const key = JSON.stringify([source(s), group?.target, group?.sampleUnit, group?.engineLabel || s.engineLabel,
        section.moduleId, section.id, metricId, m.label, unit, basis, method]);
      const evidenceId = [...(m.evidenceIds ?? []), ...(m.population?.savedEvidenceIds ?? [])].find(id=>refs.has(id));
      values.set(key,values.has(key) ? null : {
        scope:s, section:section.title, sectionId:section.id, metric:m, value:m.value,
        count:group?.sampleCount ?? section.sampleCount, basis, unit, evidenceId,
      });
    }
  }
  return values;
}

export function compareReports(a: ReportDetailDto,b: ReportDetailDto) {
  const left=points(a);
  const right=points(b);
  const keys=(report:ReportDetailDto)=>JSON.stringify(report.scopes.map(scopeKey).sort());
  const sameScope=a.scopes.length>0 && keys(a)===keys(b);
  const pairs=[];
  for(const [key,first] of left) {
    const second=right.get(key);
    if(!first||!second) continue;
    const [one,two]=[first.scope,second.scope];
    const sameQuestion=one.query===two.query && one.samplingNote===two.samplingNote;
    const start=windowBounds(one),end=windowBounds(two);
    const dates=[start?.from,start?.to,end?.from,end?.to].map(date=>Date.parse(date??''));
    const [x,y,u,v]=dates;
    const equalWindows=dates.every(Number.isFinite)&&y>x&&y-x===v-u;
    const aligned=sameQuestion && equalWindows;
    // The bars share a scale only for comparable magnitudes. Never derive a growth rate
    // from unrelated cohorts or label two saved versions as consecutive time periods.
    const scale=aligned && first.value>=0 && second.value>=0 ? Math.max(first.value,second.value) : 0;
    pairs.push({key,first,second,aligned,scale});
  }
  return {sameScope,pairs};
}
export type Comparison = ReturnType<typeof compareReports>;
