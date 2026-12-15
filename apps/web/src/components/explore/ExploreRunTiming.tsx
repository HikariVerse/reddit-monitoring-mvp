import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ExploreProgressResponse, ExploreSourceProgress } from '../../../../../packages/contracts/src/explore';
import { liveFetch } from '@/api/client';
import { useI18n } from '@/i18n/translations';
import { EXPLORE_PLATFORMS } from './exploreSources';

function Lane({data}:{data:ExploreSourceProgress|ExploreProgressResponse}){
  const {t}=useI18n();
  const time=data.timing;
  const label='platform' in data ? t(EXPLORE_PLATFORMS[data.platform][0],EXPLORE_PLATFORMS[data.platform][1]) : t('Analysis request','分析请求');
  const stages:[string,number|undefined][]=[
    [t('Read online','读取站内资料'),time?.onlineMs],
    [t('Worker including queue','分析服务含等待'),time?.workerMs],
    [t('Busy retry delay','其中排队重试等待'),time?.busyWaitMs],
    [t('Built-in analysis','本地基础计算'),time?.builtinMs],
    [t('Save','保存'),time?.saveMs],
  ];
  return <div>
    <strong>{label}</strong> · {data.elapsedMs.toLocaleString()} ms
    {data.cached && t(' · Cached',' · 读取缓存')}
    {stages.map(([name,value])=>value!==undefined?<span key={name}> · {name} {value.toLocaleString()} ms</span>:null)}
  </div>;
}

export function ExploreRunTiming({runId,studyId,firstFrameMs}:{runId:string;studyId:string;firstFrameMs?:number}){
  const [open,setOpen]=useState(false);
  const {t}=useI18n();
  const query=useQuery({
    queryKey:['explore-finished-progress',runId],
    queryFn:({signal})=>liveFetch<ExploreProgressResponse>('/explore/progress/'+encodeURIComponent(runId),{signal}),
    enabled:open,retry:false,staleTime:60_000,
  });
  const data=query.data;
  return <details onToggle={event=>setOpen(event.currentTarget.open)} className="w-full text-xs text-text-secondary">
    <summary className="cursor-pointer">{t('Run time','分析耗时')}
      {firstFrameMs!==undefined && <span> · {t('Submit to first result frame','提交到结果首帧')} {firstFrameMs.toLocaleString()} ms</span>}
    </summary>
    {open && (query.isPending?t('Loading…','正在读取…'): data?.studyId===studyId ? <>
      <Lane data={data}/>
      {data.sources?.map(source=><Lane data={source} key={source.platform}/>)}
      <span>{t('Source times overlap. Only measured stages are listed.','各来源可并行执行，耗时不可相加。这里只列出已测量的环节。')}</span>
    </> : t('This run is no longer tracked.','本次任务的进度记录已不可用。'))}
  </details>;
}
