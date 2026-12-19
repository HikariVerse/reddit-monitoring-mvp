import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from '../ui/button';
import { Check, CircleAlert, Clock3, LoaderCircle, Minus } from 'lucide-react';
import type { ExplorePanelId, ExploreProgressResponse, ExploreSourceProgress } from '../../../../../packages/contracts/src/explore';
import {explorePanels,type ExploreFocus} from '../../../../../packages/contracts/src/explore';
import { liveFetch } from '@/api/client';
import { useI18n } from '@/i18n/translations';
import { EXPLORE_PANEL_META, EXPLORE_SHORT_NAMES } from './explorePanelMeta';
import { EXPLORE_PLATFORMS, type ExploreResearchPlatform, type ExploreTranslate } from './exploreSources';
import { ExploreWalkthrough } from './ExploreWalkthrough';
import './explore-progress.css';

type Snapshot = ExploreProgressResponse | ExploreSourceProgress;
const panelIds = Object.keys(EXPLORE_PANEL_META) as ExplorePanelId[];
const steps = ['retrieving','ingesting','computing_panels','finalizing','completed'];
const phase = (p: Snapshot | undefined) => Math.max(0,steps.indexOf(p?.stage ?? 'retrieving'));
const ended = (p: Snapshot) => p.stage==='completed' || p.stage==='unavailable';
const panelTitle = (id:string,t:ExploreTranslate) => {
  const meta = EXPLORE_PANEL_META[id as ExplorePanelId];
  return meta ? t(meta.titleEn,EXPLORE_SHORT_NAMES[meta.id]) : id;
};

function Elapsed() {
  const [seconds,setSeconds] = useState(0);
  useEffect(()=>{
    const start = Date.now();
    const timer = window.setInterval(()=>setSeconds(Math.floor((Date.now()-start)/1000)),1000);
    return ()=>window.clearInterval(timer);
  },[]);
  return <span className="xp-elapsed"><Clock3 size={14} aria-hidden="true"/>
    {String(Math.floor(seconds/60)).padStart(2,'0')}:{String(seconds%60).padStart(2,'0')}</span>;
}

function activity(p: Snapshot | undefined, t:ExploreTranslate) {
  if (!p) return t('Connecting…','正在连接分析服务');
  if (p.stage==='unavailable') return p.activity==='cancelled'?t('Cancelled','已取消'):t('Unavailable','此来源暂不可用');
  if (p.stage==='completed') {
    if (p.analyzedDocuments===0) return t('No items qualified','没有入选样本');
    return p.cached ? t('Saved analysis loaded','已读取已有分析') : t('Complete','已完成');
  }
  if (p.stage==='computing_panels' && p.currentPanel)
    return t('Analyzing ','正在分析')+panelTitle(p.currentPanel,t);
  const names:Record<string,[string,string]> = {
    preparing:['Preparing scope','准备资料范围'],planning:['Preparing query','整理检索条件'],
    access:['Checking access and existing studies','核对权限与已有研究'],scope:['Checking available sources','核对可用范围'],
    online:['Searching stored records','检索站内资料'], queued:['Waiting for analysis capacity','等待分析服务空闲'],
    recall:['Searching the index','检索归档索引'],recalled:['Candidates found','已取得候选'],
    verify:['Verifying phrases and exclusions','核对原文短语与排除条件'],daily:['Counting by day','统计每日命中'],
    sample:['Sampling across days','按日期抽样'], posts:['Loading selected posts','读取抽样原文'],
    comments:['Loading comments','读取关联评论'],selected:['Primary samples loaded','已读取主检索样本'],
    related:['Checking related records','核对关联资料'],normalizing:['Preparing samples','整理样本与日期'],
    admission:['Checking subject and context','核对研究对象与语境'],dedupe:['Checking for duplicates','识别重复原文'],
    computing_panels:['Analyzing evidence','分析样本'],finalizing:['Linking evidence','关联原文与发现'],
    synthesizing:['Cross-checking sources','核对来源与证据'], saving:['Saving results','保存分析与证据'],cached:['Loading saved study','读取已有研究'],
  };
  const label=names[p.activity ?? p.stage];
  return label ? t(...label) : t('Processing', p.stageLabel);
}

function SourceRow({p,name,planned}:{p:Snapshot;name:string;planned?:ExplorePanelId[]}) {
  const {t}=useI18n();
  const missing=p.stage==='unavailable';
  const status = missing?'missing':p.stage==='completed'?'done':'busy';
  const unit = 'platform' in p && p.platform==='web' ? t('events','事件') : t('core','核心样本');
  const metrics:[string,number|null|undefined][] = [
    [t('Index candidates','索引候选'),p.archiveCandidates], [t('Archive hits','归档命中'),p.archiveMatches],
    [t('Posts selected','抽样主帖'),p.selectedPosts],
    [t('Input records','初选资料'),p.rawDocuments===p.selectedPosts ? null : p.rawDocuments],
    [unit,p.analyzedDocuments],
  ];
  return <li className="xp-source" data-status={status}>
    <div className="xp-source-head">
      <b>{name}</b>
      <span>{activity(p,t)}</span>
      {missing?<CircleAlert size={15}/>:<strong>{p.percent}%</strong>}
    </div>
    <div className={`xp-track${status==='busy'?' is-animated':''}`} aria-hidden="true"><i style={{width:p.percent+'%'}}/></div>
    {!missing && <div className="xp-counts">
      {metrics.map(([k,n])=>n==null?null:<span key={k}>{k} <b>{n.toLocaleString()}</b></span>)}
    </div>}
    {!missing && p.analyzedDocuments!==0 && (phase(p)===2 || p.completedPanels.length>0) && <details className="xp-details">
      <summary>{t('Analysis details','分析项明细')} · {p.completedPanels.length}/{p.totalPanels}</summary>
      <ul>{(planned ?? panelIds).filter(id=>!ended(p)||p.completedPanels.includes(id)).map(id=>{
        const done=p.completedPanels.includes(id);
        const active=p.currentPanel===id;
        return <li key={id} data-active={active}>
          {done?<Check size={14}/>:active?<LoaderCircle size={14} className="xp-spin"/>:<Minus size={14}/>}
          <span className="sr-only">{done?t('Done','已完成'):active?t('In progress','进行中'):t('Waiting','等待中')}</span>
          {panelTitle(id,t)}
        </li>;
      })}</ul>
    </details>}
  </li>;
}

interface Props {
  runId:string;
  query:string;
  sourceLabel:string;
  platforms?:ExploreResearchPlatform[];
  analysisFocus?:ExploreFocus;
  eventsOnly?:boolean;
  resume?: (studyId?: string)=>void;
}

export function ExploreProgressPanel({runId, query, sourceLabel, platforms, analysisFocus, eventsOnly,resume}:Props) {
  const {t}=useI18n();
  const progress=useQuery({
    queryKey:['explore-progress',runId],
    queryFn:({signal})=>liveFetch<ExploreProgressResponse>('/explore/progress/'+encodeURIComponent(runId),{signal}),
    refetchInterval:state=>state.state.data && ended(state.state.data) ? false : state.state.data?.activity==='queued'?2000:1000,
    refetchIntervalInBackground:false, retry:false, gcTime:0,
  });
  const p=progress.data;
  const cancel=useMutation({
    mutationFn:()=>liveFetch<{cancelled:boolean}>('/explore/progress/'+encodeURIComponent(runId)+'/cancel',{method:'POST'}),
    retry:false,onSuccess:()=>void progress.refetch(),
  });
  if(resume && p && (ended(p)||p.tracked===false)) return <div className="space-y-3" role="status">
    <p>{p.studyId ? t('Analysis complete. Open the saved result.','分析已完成，可直接读取已保存的结果。'):
      p.activity==='cancelled'?t('Cancelled','已取消'):p.tracked===false?
        t('This server no longer has progress for this run. Check saved work before retrying.','当前服务没有这次任务的进度，请先核对已保存的研究再重试。'):
        t('Analysis could not finish. Check the original scope and try again.','本次分析未完成，请核对条件后再试。')}</p>
    {p.studyId && <Button onClick={()=>resume(p.studyId)}>{t('Open result','查看研究结果')}</Button>}
    {p.tracked===false && <Button variant="outline" onClick={()=>void progress.refetch()}>{t('Check again','重新查询')}</Button>}
    <Button variant="outline" onClick={()=>resume()}>{t('Back to Explore','返回探索')}</Button>
  </div>;
  const rows:Snapshot[] = p?.sources?.length ? p.sources : p ? [p] : [];
  const usable=rows.filter(r=>r.stage!=='unavailable');
  const multiple=Boolean(p?.sources?.length);
  const percent=p?.percent ?? 0;
  const title=activity(p,t);
  const labels=[t('Retrieve','检索资料'),t('Qualify','筛选去重'),t('Analyze','内容分析'),t('Cross-check','整理证据')];
  const scope=platforms?.map(k=>t(EXPLORE_PLATFORMS[k][0],EXPLORE_PLATFORMS[k][1])).join(' / ')||sourceLabel;
  return <div className="xp-container">
    <div className="xp-layout">
      <section className="xp-monitor" aria-label={t('Analysis progress','分析进度')}>
        <header>
          <div>
            <small>{t('Research in progress','正在研究')} · {scope}</small>
            <h2>{query||t('All available material','全部可用资料')}</h2>
          </div>
          <Elapsed/>
        </header>
        <div className="xp-headline">
          <strong role="status"><LoaderCircle size={17} className="xp-spin" aria-hidden="true"/>{title}</strong>
          <b>{percent}%</b>
        </div>
        <div role="progressbar" aria-label={t('Overall milestones','总体阶段进度')}
          aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-valuetext={percent+'% · '+title} className={`xp-track xp-main-track${!p||!ended(p)?' is-animated':''}`}>
          <i style={{width:percent+'%'}}/>
        </div>
        <ol className="xp-steps">
          {labels.map((name,i)=>{
            const done = usable.filter(r=>phase(r)>i).length;
            const complete = i===3 ? p?.stage==='completed' : !!usable.length && done===usable.length;
            const active = !complete && (i===3 ? p?.stage==='finalizing' : usable.some(r=>phase(r)===i));
            const status = complete ? t('Done','已完成') : active ? t('In progress','进行中') : t('Pending','等待中');
            const only=usable.length===1 ? usable[0] : undefined;
            const count=i===0 ? only?.rawDocuments : i===1 ? only?.analyzedDocuments : null;
            let detail=status;
            if(multiple && i<3 && usable.length>1)detail=t(done+'/'+usable.length+' sources',done+'/'+usable.length+' 个来源完成');
            else if(complete && count!=null)detail=i===0 ? t(count.toLocaleString()+' input records','初选 '+count.toLocaleString()+' 条') :
              t(count.toLocaleString()+' retained','入选 '+count.toLocaleString()+' 条');
            else if(i===2 && (active||complete) && only && only.analyzedDocuments!==0) {
              const ratio=only.completedPanels.length+'/'+only.totalPanels;
              detail=t(ratio+' done',ratio+' 项完成');
            }
            return <li key={name} data-state={complete?'done':active?'active':'waiting'}>
              <span>{complete?<Check aria-hidden="true" size={14}/>:i+1}</span>
              <div><b>{name}</b><small>{detail}</small></div>
            </li>;
          })}
        </ol>
        {progress.isError && <p role="status">{t('Progress temporarily unavailable. Retrying status only.','暂时无法刷新进度，正在重试查询状态。')}</p>}
        {resume && progress.isError && <Button variant="outline" onClick={()=>resume()}>{t('Back to Explore','返回探索')}</Button>}
        {!!rows.length && <ul className="xp-sources">{rows.map(row=>{
          const label='platform' in row ? t(EXPLORE_PLATFORMS[row.platform][0],EXPLORE_PLATFORMS[row.platform][1]) : scope;
          const planned=explorePanels(analysisFocus)?.filter(id=>!((('platform' in row && row.platform==='web')||eventsOnly)&&id>'P08'));
          return <SourceRow key={label} p={row} name={label} planned={planned}/>;
        })}</ul>}
        <small className="xp-caption">{t('Milestones reflect completed work, not time remaining.','进度按实际处理环节更新，耗时取决于检索范围。')}</small>
        {p?.tracked && !ended(p) && p.stage!=='finalizing' && <div className="flex flex-wrap items-center gap-2 text-xs">
          <Button type="button" variant="outline" size="sm" disabled={cancel.isPending||cancel.isSuccess} onClick={()=>cancel.mutate()}>
            {t('Cancel analysis','取消分析')}
          </Button>
          <span>{cancel.isError?t('Could not cancel. Retry or check progress.','取消失败，请重试或查询进度。'):
            cancel.data?.cancelled?t('Cancellation requested','已请求取消'):
            cancel.isSuccess?t('Status changed. Checking progress.','状态已变化，正在查询进度。'):
            t('Work stops at the next checkpoint. Completed steps are retained.','当前步骤结束后停止，已完成的步骤会保留。')}</span>
        </div>}
      </section>
      <ExploreWalkthrough/>
    </div>
  </div>;
}
