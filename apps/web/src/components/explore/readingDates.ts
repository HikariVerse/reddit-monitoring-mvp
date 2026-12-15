import type {ExploreAnalyzeRequest} from '../../../../../packages/contracts/src/explore.js';
import {matchingReference} from '../../../../../packages/contracts/src/explore-plan.js';

const DAY=86_400_000;
const iso=(ms:number)=>new Date(ms).toISOString().slice(0,10);

export function expandSingleDay(scope?:ExploreAnalyzeRequest,now=Date.now()){
  if(scope?.sourceMode!=='platforms' || !scope.from || !scope.to || scope.archiveRefId || scope.projectId ||
    scope.supplementalMaterial || scope.batchIds?.length || scope.sourceIds?.length)return;
  const anchor=Date.parse(scope.from);
  const today=Math.floor(now/DAY)*DAY;
  if(!Number.isFinite(anchor) || anchor%DAY || anchor>today || Date.parse(scope.to)-anchor!==DAY)return;
  const end=Math.min(today,anchor+7*DAY);
  return {from:iso(anchor-7*DAY),to:iso(end),complete:end===anchor+7*DAY};
}

export function readingDates(days:unknown){
  const seen=new Set<string>();
  const duplicates=new Set<string>();
  const rows:Array<{date:string;count:number;id?:string}>=[];
  if(!Array.isArray(days))return rows;
  for(const day of days){
    const date=day?.period ?? day?.date;
    if(typeof date!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || iso(Date.parse(date))!==date)continue;
    if(seen.has(date))duplicates.add(date);
    seen.add(date);
    if(!Number.isSafeInteger(day.documents) || day.documents<0 || (!day.documents && day.collection!=='complete'))continue;
    rows.push({date,count:day.documents,id:matchingReference(day)});
  }
  return rows.filter(row=>!duplicates.has(row.date)).sort((a,b)=>a.date.localeCompare(b.date));
}
