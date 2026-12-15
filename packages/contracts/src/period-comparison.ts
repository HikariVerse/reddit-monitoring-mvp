import { Type } from '@sinclair/typebox';
import type { ExploreAnalyzeResponse } from './explore';

export const PeriodComparisonQuery = Type.Object({
  studyId:Type.String({minLength:1,maxLength:128}),end:Type.String({format:'date'}),
  days:Type.Union([Type.Literal(1),Type.Literal(3),Type.Literal(7)]),
},{additionalProperties:false});

export type ComparisonDay = {
  date:string; count:number|null; coverage:'complete'|'partial'|'missing';
  sample:number|null; evidenceId?:string; reviewed:number;
};
export type ComparisonSide = {
  days:ComparisonDay[]; total:number|null; complete:number; missing:number; reviewed:number;
  observed:number|null; sources:number; unassigned:number;
};
export type ChangeRow = {
  label:string; before:number; after:number;
  beforeDate?:string; afterDate?:string;
};
export type PeriodComparison = {
  basis:'archive'|'sample'; sampled:boolean; before:ComparisonSide; after:ComparisonSide;
  sources:ChangeRow[]; commonSources:number; terms:ChangeRow[];
  peak?:string; termLimit:number; sourceMixChanged:boolean;
};

export function seriesForComparison(study:ExploreAnalyzeResponse) {
  const metric=study.panels.flatMap(p=>p.metrics).find(m=>m.metric_id==='SL01');
  if(!metric)return;
  const rows=(value:unknown)=>Array.isArray(value)?value.filter((row):row is Record<string,unknown>=>!!row&&typeof row==='object'):[];
  const sample=rows(metric.data.days);
  const archive=metric.data.basis==='archive_matches';
  const main=archive?rows((metric.data.archive as {days?:unknown}|undefined)?.days):sample;
  const dates=main.map(row=>String(row.period??row.date??'')).filter(date=>/^\d{4}-\d{2}-\d{2}$/.test(date)&&
    Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date).sort();
  if(!dates.length)return;
  return {sample,archive,main,dates};
}
