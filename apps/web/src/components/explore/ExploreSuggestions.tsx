import {useEffect,useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {ArrowUpRight,BookOpen} from 'lucide-react';
import type {MeaningSuggestions,QuickSearchRequest,QuickSubject} from '../../../../../packages/contracts/src/quick-search';
import type {SelectedReportScope} from '../../../../../packages/contracts/src/report-selection';
import {hasMeanings} from '../../../../../packages/contracts/src/search-meanings';
import {useSessionQuery} from '@/api/hooks';
import {liveFetch} from '@/api/client';
import {useI18n} from '@/i18n/translations';
import {QuickExplore} from './QuickExplore';
import {Button} from '../ui/button';

type Props={
  request:QuickSearchRequest;
  onNavigate:(path:string)=>void;
  restore?:SelectedReportScope;
  onSubmit:(subject:QuickSubject['id'])=>void;
  initialSubject?:QuickSubject['id'];
  onSubject?:(value:QuickSubject['id'])=>void;
};

export function ExploreSuggestions(props:Props){
  // Never show the previous request's buttons or mounted reader while a new query settles.
  return <Suggestions key={JSON.stringify(props.request)} {...props}/>;
}

function Suggestions({request,restore,onSubmit,onNavigate,onSubject,initialSubject}:Props){
  const {t}=useI18n();
  const user=useSessionQuery().data?.user?.userId;
  const matching=restore && restore.request.query===request.query &&
    restore.request.platforms?.join()===request.platforms?.join() &&
    restore.request.fromDate===request.fromDate && restore.request.toDate===request.toDate ? restore:undefined;
  const [preview,showPreview]=useState(Boolean(matching));
  const [ready,setReady]=useState(false);
  const ambiguous=hasMeanings(request.query);
  useEffect(()=>{
    if(!ambiguous)return;
    const timer=setTimeout(()=>setReady(true),120);
    return ()=>clearTimeout(timer);
  },[ambiguous]);
  const result=useQuery({
    queryKey:['explore-suggestions',user,request],
    enabled:Boolean(ready && user),retry:false,gcTime:0,refetchOnWindowFocus:false,
    queryFn:({signal})=>liveFetch<MeaningSuggestions>('/explore/suggestions',{
      method:'POST',signal,cache:'no-store',body:JSON.stringify(request),
    }),
  });
  return <>
    <div className="flex min-h-7 flex-wrap items-center gap-2 text-xs text-text-secondary">
      {!!result.data?.choices.length && <div className="flex flex-wrap items-center gap-1.5" role="group"
        aria-label={t('Search by meaning','按含义搜索')}>
        {result.data.choices.map(({id,label})=><Button type="button" variant="outline" size="xs"
          className="border-primary/20 bg-primary/5 text-primary hover:bg-primary/10"
          key={id} onClick={()=>{onSubject?.(id);onSubmit(id);}}>
          {label}<ArrowUpRight aria-hidden="true" size={13}/>
        </Button>)}
      </div>}
      <span>{t('Press Enter to search all','回车搜全部')}</span>
      {!preview && <Button type="button" size="xs" variant="ghost" className="ml-auto" onClick={()=>showPreview(true)}>
        <BookOpen aria-hidden="true" size={14}/>{t('Preview sources','预览原文')}
      </Button>}
    </div>
    {preview && <QuickExplore request={request} restore={matching} onNavigate={onNavigate}
      initialSubject={initialSubject} onSubject={onSubject}/>}
  </>;
}
