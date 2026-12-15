import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import type { ScheduledAiFilters } from '../../../packages/contracts/src/reports';
import { fail } from '../../shared/errors';
import { listAiEvents } from '../ai/index';
import { activityRange, savedPoint } from './bulletin-page';
import type { AdaptedAnalysisBundle, ReportEvidenceItem, ReportSectionData } from './types';

type Selection = {topic:string; aiFilters:ScheduledAiFilters; from?:string|null; to?:string|null};
const cap = 100;

// The public release calendar has civil dates, not timestamps. Include all UTC
// calendar dates touched by the half-open report interval; don't infer a time.
export async function aiBulletin(pool:Pool, selection:Selection):Promise<AdaptedAnalysisBundle> {
  const start = Date.parse(selection.from ?? ''), end = Date.parse(selection.to ?? '');
  if (!Number.isFinite(start) || !Number.isFinite(end) || start>=end) fail(422,'invalid_ai_window');
  const from = new Date(start).toISOString().slice(0,10);
  const to = new Date(end-1).toISOString().slice(0,10);
  const {vendor,eventType,eventStatus} = selection.aiFilters;
  const result = await listAiEvents(pool,{vendor,eventType,status:eventStatus,precision:selection.aiFilters.precision,q:selection.topic,from,to,limit:cap+1});
  const rows = result.slice(0,cap);
  const n = rows.length;
  const dates = rows.map(row=>row.eventDate as string);
  const label = ['AI 发布日历',vendor,eventType,eventStatus].filter(Boolean).join(' · ');
  const method = '按事件日期筛选 '+from+' 至 '+to+'（UTC，含首尾日）。仅统计日历中已公开的事件，按日期倒序，最多取 '+cap+' 条。'+
    (result.length>cap?'还有更早的匹配事件。':'')+'预告日期可能变化，日期精度见证据。';
  const dataVersion = createHash('sha256').update(JSON.stringify([label,selection.topic,from,to,rows])).digest('hex');
  const evidence: ReportEvidenceItem[] = rows.map((row,i)=>{
    const url = row.references.find((ref:{url?:string})=>/^https?:\/\//i.test(ref.url ?? ''))?.url ?? null;
    return {
      id:'E-'+String(i+1).padStart(3,'0'),scopeId:'S1',moduleId:'industry_events',
      groupLabel:row.vendorName,sourceLabel:row.vendorName+' · '+row.eventType,
      title:row.title,excerpt:(row.summaryZh || row.summaryEn || row.title).slice(0,640),
      documentId:row.id,platform:'ai_events',url,...(!url?{urlReason:'来源未提供可核验的原文链接'}:{}),publishedAt:row.datePrecision==='day'?row.eventDate:null,
      reason:'日历事件 · '+row.eventDate+' · '+row.eventStatus+' · 日期精度 '+row.datePrecision,
    };
  });
  const ids = evidence.map(item=>item.id);
  const common = {
    scopeId:'S1',state:n?'ready' as const:'insufficient_data' as const,
    stateMessage:n?'本期纳入 '+n+' 项日历事件。':'此范围暂无已公开的匹配事件。',
    sampleCount:n,unit:'项',denominatorLabel:'匹配的公开日历事件',engineSource:label,
    warnings:result.length>cap?['仅展示最新 '+cap+' 项。']:[],evidenceIds:ids,method,
  };
  const summary: ReportSectionData = {
    ...common,id:'scope_overview',moduleId:'scope_overview',title:'本期发布范围',description:label,pinned:true,
    metrics:[{id:'M_RELEASES',label:'日历事件',value:n,formatted:String(n),unit:'项'},
      {id:'M_VENDORS',label:'厂商',value:new Set(rows.map(r=>r.vendorId)).size,formatted:String(new Set(rows.map(r=>r.vendorId)).size),unit:'家'}],
    charts:[],
  };
  const items: ReportSectionData = {
    ...common,id:'industry_events',moduleId:'industry_events',title:'AI 事件明细',description:label,metrics:[],
    charts:[{id:'C_RELEASES',title:'按事件日期排列',kind:'table',unit:'项',xLabels:[],series:[],evidenceIds:ids,
      table:{columns:['事件日期','厂商','标题','类型','状态'],rows:rows.map(r=>[r.eventDate,r.vendorName,r.title,r.eventType,r.eventStatus])},
      pointEvidence:evidence.map(e=>savedPoint(dataVersion,e.documentId,e.title,1,[e.id]))}],
  };
  return {dataVersion,evidence,sectionsById:new Map([[summary.id,summary],[items.id,items]]),
    scopes:[{id:'S1',sourceKind:'ai_events',sourceLabel:label,query:selection.topic || '全部公开事件',
      range:activityRange(dates),requestedWindow:{from:selection.from!,to:selection.to!},
      dataVersion,matchedCount:n,matchedUnit:'项',matchedStatus:result.length>cap?'truncated':'exact',
      analyzedCount:n,analyzedUnit:'项',engineLabel:'AI 发布日历',samplingNote:method,aiEventIds:evidence.map(e=>e.documentId)}]};
}
