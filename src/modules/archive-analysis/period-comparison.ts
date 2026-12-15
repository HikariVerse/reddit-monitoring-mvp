import type { ExploreAnalyzeResponse,ExploreEvidenceItem,ExploreEvidenceResponse } from '../../../packages/contracts/src/explore';
import { seriesForComparison, type PeriodComparison, type ChangeRow, type ComparisonDay, type ComparisonSide } from '../../../packages/contracts/src/period-comparison';
import { fail } from '../../shared/errors';
import { cleanTextForAnalysis, tokenizeText } from '../../shared/text/analysis';

const dayMs=86400000;
const termLimit=25;
const day=(ms:number)=>new Date(ms).toISOString().slice(0,10);
function count(n:unknown){return typeof n==='number'&&Number.isSafeInteger(n)&&n>=0?n:null;}

function source(item:ExploreEvidenceItem){
  if(item.group && !/^(web|reddit|x|bluesky|unknown|all)$/i.test(item.group)) return item.group.slice(0,100);
  if(!item.url) return;
  try {
    const host=new URL(item.url).hostname.toLowerCase().replace(/^www\./,'');
    if(host && !/^(?:[a-z]+\.)?(?:x\.com|reddit\.com|redd\.it|twitter\.com|bsky\.app)$/.test(host))return host;
  } catch { return; }
}

type ReadDay=(evidenceId:string,limit:number)=>Promise<ExploreEvidenceResponse>;
type Row=Record<string,unknown>;
function indexed(rows:Row[]){
  const index=new Map<string,Row|null>();
  for(const row of rows){
    const key=String(row.period??row.date);
    index.set(key,index.has(key)?null:row);
  }
  return index;
}

export async function comparePeriods(
  study:ExploreAnalyzeResponse,days:number,end:string,read:ReadDay,
  bounds?:{from?:string|null;to?:string|null;cutoff?:string},
):Promise<PeriodComparison> {
  const series=seriesForComparison(study);
  if(!series) fail(422,'该研究没有可用于对照的逐日统计。');
  const endTime=Date.parse(end);
  if(![1,3,7].includes(days)||!Number.isFinite(endTime)||day(endTime)!==end||
    end<series.dates[0]||end>series.dates.at(-1)!) fail(422,'请选择研究时间范围内的截止日期。');
  const main=indexed(series.main), sample=indexed(series.sample);
  const sources=new Map<string,ChangeRow>(),terms=new Map<string,ChangeRow>();
  const ignored=new Set([...tokenizeText(study.query),'https','http','www','com','reddit','amp','post','news','update']);
  const earliest=bounds?.from?Date.parse(bounds.from):-Infinity;
  const latest=Math.min(bounds?.to?Date.parse(bounds.to):Infinity, bounds?.cutoff?Date.parse(bounds.cutoff):Infinity,Date.parse(study.generatedAt));

  async function side(key:'before'|'after'):Promise<ComparisonSide> {
    const window:ComparisonDay[]=[];
    let unassigned=0;
    for(let i=days-1;i>=0;i--) {
      const time=endTime-(i+(key==='before'?days:0))*dayMs;
      const date=day(time);
      const current=main.get(date),row=sample.get(date);
      const n=count(current?.documents),sampleN=count(row?.documents);
      const available=n!==null && current?.collection!=='missing';
      // A full calendar bucket can still be clipped by a filter or the collection cutoff.
      const complete=available && current?.collection==='complete' && time>=earliest && time+dayMs<=latest;
      const record:ComparisonDay={date,count:available?n:null,coverage:!available?'missing':complete?'complete':'partial',sample:sampleN,reviewed:0};
      window.push(record);
      const ref=row?.evidence_ref as {id?:unknown;member_count?:unknown}|undefined;
      if(!sampleN || typeof ref?.id!=='string' || ref.member_count!==sampleN)continue;
      const evidence=await read(ref.id,termLimit);
      if(evidence.id!==ref.id || evidence.total!==sampleN || evidence.offset!==0 ||
        evidence.items.length!==Math.min(sampleN,termLimit)) fail(409,'逐日证据数量已变化，请重新打开研究。');
      record.evidenceId=ref.id;
      record.reviewed=evidence.items.length;
      const add=(table:Map<string,ChangeRow>,label:string)=>{
        const change=table.get(label)??{label,before:0,after:0};
        change[key]++;
        if(key==='before')change.beforeDate=date;else change.afterDate=date;
        table.set(label,change);
      };
      for(const item of evidence.items){
        if((item.day && item.day!==date) || (item.created_utc!=null && day(item.created_utc*1000)!==date))
          fail(409,'日期与证据不一致，已停止比较。');
        const label=source(item);
        if(label)add(sources,label);else unassigned++;
        const text=cleanTextForAnalysis([item.title,item.focus||item.text].filter(Boolean).join(' ').slice(0,1600),true);
        const tokens=tokenizeText(text,{preserveTechPhrases:true,maxTokensPerDoc:40});
        for(const term of new Set(tokens)){
          if(!ignored.has(term)&&term.length>=2&&term.length<=42&&/\p{L}/u.test(term)&&!/[/:@]/.test(term)) add(terms,term);
        }
      }
    }
    const complete=window.filter(d=>d.coverage==='complete').length;
    const missing=window.filter(d=>d.coverage==='missing').length;
    const observed=missing===days?null:window.reduce((sum,row)=>sum+(row.count??0),0);
    return {days:window,total:complete===days?observed:null,observed,complete,missing,unassigned,
      reviewed:window.reduce((sum,d)=>sum+d.reviewed,0),sources:[...sources.values()].filter(row=>row[key]).length};
  }

  const before=await side('before'),after=await side('after');
  const mix=[...sources.values()];
  const commonSources=mix.filter(s=>s.before && s.after).length;
  const changed=(r:ChangeRow)=>before.reviewed&&after.reviewed?r.after/after.reviewed-r.before/before.reviewed:0;
  const order=(a:ChangeRow,b:ChangeRow)=>Math.abs(changed(b))-Math.abs(changed(a))||b.after+b.before-a.after-a.before||a.label.localeCompare(b.label);
  const known=[...before.days,...after.days].filter(d=>d.count!=null).sort((a,b)=>b.count!-a.count!);
  const peak=known.length>1 && known[0].count!>known[1].count!?known[0].date:undefined;
  return {basis:series.archive?'archive':'sample',sampled:study.sourceProfile.isSampled,before,after,termLimit,
    sources:mix.sort(order).slice(0,5),commonSources,
    sourceMixChanged:!!before.reviewed && !!after.reviewed && mix.some(r=>!r.before||!r.after),
    terms:[...terms.values()].filter(row=>Math.abs(changed(row))>1e-9&&Math.max(row.before,row.after)>=2).sort(order).slice(0,5),peak};
}
