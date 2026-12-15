import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {CalendarDays,ChevronDown} from 'lucide-react';
import {liveFetch} from '@/api/client';
import {useSessionQuery} from '@/api/hooks';
import {useI18n} from '@/i18n/translations';
import type {QuickSubject,StudySearchResponse} from '../../../../../packages/contracts/src/quick-search';
import {Button} from '../ui/button';
import {Popover,PopoverContent,PopoverTrigger} from '../ui/popover';
import {Matches} from './QuickExplore';

type StudyProps={
  studyId:string;
  analyzed:number;
  subject:QuickSubject['id'];
  onSubject:(value:QuickSubject['id'])=>void;
};

/** A study id names an immutable result. Never reuse preview snippets while
 * fetching it, including during rapid platform or date changes. */
export function StudyLeads({studyId,analyzed,subject,onSubject}:StudyProps) {
  const {t}=useI18n();
  const user=useSessionQuery().data?.user?.userId;
  const search=useQuery({
    queryKey:['study-leads',user,studyId],enabled:!!user && analyzed>0,
    gcTime:0,retry:false,refetchOnWindowFocus:false,
    queryFn:async ({signal})=>{
      const result=await liveFetch<StudySearchResponse>('/explore/study-search',{
        signal,method:'POST',cache:'no-store',body:JSON.stringify({studyId}),
      });
      if(result.studyId!==studyId || result.analyzedCount!==analyzed)throw new Error('study_search_mismatch');
      return result;
    },
  });
  const data=search.data;
  if(!analyzed)return <p role="status" className="study-no-matches">
    {t('No results from this source in the current period. Try another source or change the dates.',
      '当前时段在这个来源中没有可用结果。可以切换来源或更改日期。')}
  </p>;
  if(!user)return null;
  if(search.isError)return <p role="alert" className="study-no-matches">
    {t('Could not check the sources for this result.','暂时无法核对本次结果的原文。')}
    <Button type="button" size="xs" variant="ghost" onClick={()=>void search.refetch()}>{t('Retry','重新读取')}</Button>
  </p>;
  if(!data || data.studyId!==studyId)return <p role="status" className="study-no-matches">{t('Checking these sources…','正在核对本次结果的原文…')}</p>;
  if(!data.documents.length)return null;
  return <section className="qx study-leads" key={studyId} aria-label={t('Explore this result','本次结果与原文')} data-study-id={studyId}>
    {data.coverage!=='full' && <p className="qx-scope-note" role="status">
      {data.coverage==='sample'?t('Sampled sources','分段取样'):t('Available evidence','可回查的证据')}
      {' · '}{t('Checked','核对了')} {data.examinedCount} / {data.analyzedCount} {t('items. Leads cover this subset only.','条，线索仅覆盖这部分材料。')}
    </p>}
    <Matches user={user} data={data} initialSubject={subject} onSubject={onSubject}/>
  </section>;
}

export function StudyDates({from,to,apply}:{from:string;to:string;apply:(from:string,to:string)=>void}) {
  const {t}=useI18n();
  const [open,setOpen]=useState(false);
  const [start,setStart]=useState(from);
  const [end,setEnd]=useState(to);
  const invalid=!!(start && end && start>end);
  const identical=start===from && end===to;
  const current=from||to?(from||'…')+' – '+(to||'…'):t('All dates','全部日期');
  return <Popover open={open} onOpenChange={next=>{setOpen(next);if(next){setStart(from);setEnd(to);}}}>
    <PopoverTrigger render={<Button type="button" size="xs" variant="outline" className="study-date-trigger"
      aria-label={t('Change result dates','更改结果日期')+' · '+current}/>}>
      <CalendarDays size={14}/>{current}<ChevronDown size={13}/>
    </PopoverTrigger>
    <PopoverContent align="end" className="study-date-popover w-80 max-w-[92vw] p-4">
      <form onSubmit={e=>{e.preventDefault();if(!invalid&&!identical){setOpen(false);apply(start,end);}}}>
        <strong>{t('Research window · UTC','研究日期 · UTC')}</strong>
        <p>{t('Rerun the same query and sources with these dates.','保留关键词和来源，用新日期重新检索原文和分析结果。')}</p>
        <label>{t('From','开始日期')}<input type="date" value={start} max="9999-12-31" min="0001-01-01"
          onChange={e=>setStart(e.target.value)}/></label>
        <label>{t('Through','结束日期')}<input type="date" value={end} max="9999-12-31" min="0001-01-01"
          onChange={e=>setEnd(e.target.value)}/></label>
        {invalid && <span role="alert" className="text-danger">{t('End date must follow the start date.','结束日期不能早于开始日期。')}</span>}
        <div className="flex justify-between gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={()=>{setStart('');setEnd('');}}>{t('Clear dates','清除日期')}</Button>
          <Button type="submit" size="sm" disabled={invalid||identical}>{t('Update results','更新结果')}</Button>
        </div>
      </form>
    </PopoverContent>
  </Popover>;
}
