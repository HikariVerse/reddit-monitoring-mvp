import type { ExplorePanelId } from '../../../../../packages/contracts/src/explore.js';
import { timeline } from '../../../../../packages/contracts/src/explore-intent.js';

type Row = Record<string, unknown>;
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const count = (value: unknown): value is number => finite(value) && value >= 0 && Number.isInteger(value);

// The ledger covers every admitted thread, including those excluded from the
// semantic sample. Keep missing and undefined days distinct from a genuine zero.
export function ledgerPerMillion(matched: unknown, admitted: unknown) {
  return count(matched) && count(admitted) && admitted>0 && matched<=admitted
    ? Number((1e6 * matched/admitted).toFixed(2)) : null;
}

// Amount observations are not distinct documents. Only the evidence group
// knows how many documents account for a bucket's observations.
export function bucketDocuments(bucket: {mentions:number; evidence_ref?:{member_count?:number}}) {
  const n=bucket.evidence_ref?.member_count;
  if (bucket.mentions===0 && (n===0 || n===undefined)) return 0;
  return count(n) && n>0 && n<=bucket.mentions ? n : null;
}

export function explicitOpinion(positive: unknown, negative: unknown, denominator: unknown) {
  if (!count(positive) || !count(negative) || !count(denominator) ||
    denominator===0 || positive+negative!==denominator) return null;
  return {negativePct:Number((100*negative/denominator).toFixed(1)),net:Number(((positive-negative)/denominator).toFixed(2))};
}
// Older snapshots may not have member_count. If present it must match the same
// document population, never occurrences, amount mentions or a computed rate.
export function panelEvidence(obj:unknown):string|undefined {
  if (!obj || typeof obj!=='object') return;
  const row=obj as Row;
  const ref=row.evidence_ref as {id?:unknown;member_count?:unknown} | undefined;
  const docs=row.documents ?? row.co_documents ?? row.df;
  if (typeof ref?.id!=='string' || !ref.id || docs===0 || row.documents===null) return;
  if (ref.member_count!==undefined && (!count(ref.member_count) || ref.member_count===0 ||
      (finite(docs) && ref.member_count!==docs))) return;
  return ref.id;
}

// Bind before sorting, filtering or zooming. A missing binding cannot inherit a
// different series' member list just because it has the same dataIndex.
export function boundPoint(value:number|null,source:unknown) {
  return {value,evidenceId:finite(value)?panelEvidence(source):undefined};
}

export function clickedEvidence(event:unknown):string|undefined {
  const point=event as {componentType?:string;data?:{evidenceId?:unknown;value?:unknown}};
  if (point?.componentType!=='series' || point.data?.value==null) return;
  return typeof point.data.evidenceId==='string'?point.data.evidenceId:undefined;
}
export { topicContributions, rankedTerms, observedAlerts } from '../../../../../packages/contracts/src/panel-comparisons.js';

// Natural weeks can start before the requested interval. Only full periods
// compete for a peak when available. The moving 7 + 7 comparison uses days.
export function volumePeriods<T extends {period:string; documents:number|null; collection?:string}>(
  rows:T[], grain:'days'|'weeks'|'months',
){
  const daily=grain==='days'?timeline(new Map([['SL01',{days:rows}]])):undefined;
  const windows=daily?.latestWeeks();
  const measured=rows.filter(r=>count(r.documents));
  const complete=measured.filter(r=>daily?daily.calendar.has(r.period):r.collection==='complete');
  const comparable=complete.length?complete:measured;
  const peak=comparable.reduce<T|undefined>((best,row)=>!best||row.documents!>best.documents!?row:best,undefined);
  const tied=peak?comparable.filter(r=>r.documents===peak.documents).length:0;
  return {peak,tied,measured,complete,windows:windows && (windows.before || windows.after)?windows:undefined};
}

// Columns in each group have the same unit and share a scale. Never compare prices across cohorts.
const measures: Record<ExplorePanelId,string[][]> = {
  P01:[['documents'],['delta'],['matched']], P02:[['removed']], P03:[['documents'],['zeros','observations']],
  P04:[['documents','docs'],['count','otherCount'],['score']], P05:[['documents']],
  P06:[['before','after'],['delta'],['documents']], P07:[['deviation'],['documents']],
  P08:[['peak_documents']], P09:[['documents']], P10:[['documents']], P11:[['documents']],
  P12:[['documents'],['mentions']], P13:[['documents','co_documents']], P14:[['documents'],['pain']],
};
export function panelMeters(panel:ExplorePanelId,rows:Row[]) {
  const scales: Record<string,number> = {};
  for (const keys of measures[panel]) {
    const values=rows.flatMap(r=>keys.map(k=>r[k])).filter(finite);
    if (values.length<2) continue;
    const max=values.reduce((m,v)=>Math.max(m,Math.abs(v)),0);
    if (max) for (const key of keys) scales[key]=max;
  }
  return scales;
}

export function panelView(panel:ExplorePanelId,rows:Row[],hasChart:boolean,points?:number) {
  const temporal=panel==='P01'||panel==='P07'||panel==='P06';
  const n=points ?? (temporal && rows.some(r=>'documents' in r)
    ? rows.filter(r=>finite(r.documents)).length : rows.length);
  if (!hasChart || n<2) return 'rows';
  if (temporal) return n<3 ? 'compare' : 'plot';
  // Prefer visual charts first for sentiment, topics, needs, pain points, brands and pricing
  // whenever an ECharts option is available and the row count fits a clean chart.
  if (n > 18) return 'compare';
  return 'plot';
}
