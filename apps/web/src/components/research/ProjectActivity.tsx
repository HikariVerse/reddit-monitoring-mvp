import { ProjectArrivals, ProjectHistory } from './ProjectChanges';
import { useMemo, useState } from 'react';
import { Activity as Pulse, ArrowUpRight, CircleAlert, Compass, Database, FileText, RefreshCw, Search } from 'lucide-react';
import { formatApiError, useProjectBatchesQuery, useRecentJobsQuery } from '../../api/hooks';
import { useReportRunsQuery, useReportsListQuery } from '../../api/reports';
import type { Actor, IntelMonitorDto, Project } from '../../contracts/api';
import { useI18n } from '../../i18n/translations';
import { projectPath, researchActivity, utcLabel, workLabels, type Activity, type WorkKind, type WorkState } from '../../lib/researchActivity';
import { formatProjectStudySamples } from '../../../../../packages/contracts/src/projects';
import '../../styles/research-activity.css';

type Go = (path:string)=>void;
type Translate = (en:string,zh:string)=>string;

function useActivity(projectId?:string,limit=30,allowOperations=false) {
  const { t }=useI18n();
  const runs=useReportRunsQuery({projectId,limit});
  const jobs=useRecentJobsQuery({projectId,limit});
  const tasks=useMemo(()=>researchActivity(runs.isError?[]:runs.data?.runs ?? [],jobs.isError?[]:jobs.data?.jobs ?? [],t,allowOperations),
    [allowOperations,jobs.data,jobs.isError,runs.data,runs.isError,t]);
  return {
    tasks,pending:runs.isPending || jobs.isPending,busy:runs.isFetching || jobs.isFetching,
    error:runs.error ?? jobs.error,allJobs:jobs.data?.scope==='all',
    refresh:()=>{void jobs.refetch();void runs.refetch();},
    at:Math.max(runs.dataUpdatedAt,jobs.dataUpdatedAt),
    more:(runs.data?.runs.length ?? 0)>=limit || (jobs.data?.jobs.length ?? 0)>=limit,
  };
}

function reportPath(studyId:string,projectId?:string) {
  const query=new URLSearchParams({studyId});
  if(projectId)query.set('projectId',projectId);
  return '/reports/new?'+query;
}

function Timeline({items,go,projects,compact=false}:{items:Activity[];go:Go;projects?:Project[];compact?:boolean}){
  const { t }=useI18n();
  const names=workLabels(t);
  return <ol className={'ra-timeline'+(compact?' ra-compact':'')}>
    {items.map((item,index)=>{
      const Icon=item.state==='attention'?CircleAlert:item.kind==='analysis'?Compass:item.kind==='collection'?Database:FileText;
      const project=projects?.find(p=>p.id===item.projectId);
      const when=utcLabel(item.at);
      const day=when.slice(0,10);
      return <li key={item.id} data-state={item.state}>
        {(index===0 || day!==utcLabel(items[index-1].at).slice(0,10)) &&
          <div className="ra-day">{day} <span>UTC</span></div>}
        <div className="ra-event">
          <time dateTime={item.at} title={t('Created ','创建于 ')+utcLabel(item.created)+' UTC'}>{when.slice(11)}</time>
          <div className="ra-pin"><Icon size={15} aria-hidden="true"/></div>
          <div className="ra-content">
            <div className="ra-line"><span className="ra-label">{item.label}</span>
              <span>{names[item.kind]}</span>
              {project && <button className="ra-link" type="button" onClick={()=>go(projectPath('summary',project.id))}>{project.name}</button>}
            </div>
            <strong>{item.title}</strong>
            {item.detail && <p>{item.detail}</p>}
            {item.error && <p className="ra-error">{item.error}</p>}
            {item.stage && <div className="ra-stage"><progress aria-label={t('Current stage','当前阶段')} max={item.stage[1]} value={item.stage[0]}/>
              <span>{t('Stage ','当前阶段 ')}{item.stage[0]} / {item.stage[1]}</span></div>}
          </div>
          <div className="ra-actions">
            {item.href && <button className="ds-btn ds-btn--ghost" type="button" onClick={()=>go(item.href!)}>{item.action}<ArrowUpRight size={12}/></button>}
            {item.studyId && <button type="button" className="ra-link" onClick={()=>go(reportPath(item.studyId!,item.projectId))}>{t('Report from results','复用结果生成报告')}</button>}
            {item.log && !compact && <button type="button" className="ra-link" onClick={()=>go(item.log!)}>{t('Task details','任务详情')}</button>}
          </div>
        </div>
      </li>;
    })}
  </ol>;
}

function workError(error:unknown,refresh:()=>void,t:Translate) {
  return <div role="alert" className="wb-alert wb-alert--error">{t('Some records could not load.','部分记录未能读取。')}{formatApiError(error)}
    <button className="ds-btn ds-btn--ghost" type="button" onClick={refresh}>{t('Retry','重试')}</button></div>;
}

const states:WorkState[]=['active','attention','done','canceled'];
const categories:WorkKind[]=['collection','analysis','report'];

export function ResearchTasksView({actor,projects,search,onNavigate:go}:{actor:Actor;projects:Project[];search:string;onNavigate:Go}) {
  const { t }=useI18n();
  const params=new URLSearchParams(search);
  const scope=params.get('projectId') ?? '';
  const project=projects.find(p=>p.id===scope);
  const state=states.find(s=>s===params.get('status'));
  const kind=categories.find(k=>k===params.get('kind'));
  const [query,setQuery]=useState('');
  const [limit,setLimit]=useState(30);
  const work=useActivity(scope || undefined,limit,actor.role!=='viewer');
  const names=workLabels(t);
  const needle=query.trim().toLocaleLowerCase();
  const tasks=work.tasks.filter(item=>!scope || item.projectId===scope || item.kind==='restricted').filter(item=>
    !needle || [item.title,item.detail,item.error,item.label,projects.find(p=>p.id===item.projectId)?.name]
      .join(' ').toLocaleLowerCase().includes(needle));
  const selected=tasks.filter(item=>!kind || item.kind===kind);
  const filtered=selected.filter(item=>!state || item.state===state);
  function change(key:string,value?:string) {
    if(value)params.set(key,value);else params.delete(key);
    go('/projects?'+params);
  }
  return <div className="ra-page">
    <div className="ra-top"><div><h1 className="rs-list-title">{t('Task records','任务记录')}</h1>
      <p>{work.allJobs && actor.role!=='viewer'?t('Your analysis and reports, plus collections you can access.','个人分析和报告，以及有权查看的采集任务。'):t('Your latest collection, analysis and report tasks.','个人采集、后台分析与报告任务。')}
      {work.at>0 && ' '+t('Updated ','更新于 ')+utcLabel(new Date(work.at).toISOString()).slice(11)+' UTC'}</p></div>
      <button type="button" className="ds-btn ds-btn--ghost" disabled={work.busy} onClick={work.refresh}><RefreshCw size={14}/>{t('Refresh','刷新任务')}</button></div>
    <div className="ra-card">
      <div className="ra-filters">
        <div role="tablist" className="ra-tabs" aria-label={t('Task categories','任务分类')}>
          {([undefined,...categories]).map(k=><button key={k ?? 'all'} role="tab" type="button" aria-selected={k===kind} onClick={()=>change('kind',k)}>
            {k?names[k]:t('All tasks','全部任务')} <span>{k?tasks.filter(i=>i.kind===k).length:tasks.length}</span></button>)}
        </div>
        <div className="ra-controls">
          <label className="ra-search"><Search size={14}/><input type="search" aria-label={t('Search tasks','搜索任务')} placeholder={t('Title, project, reason…','标题、项目或原因')} value={query} onChange={e=>setQuery(e.target.value)}/></label>
          <select className="wb-input" aria-label={t('Filter by project','筛选研究项目')} value={scope} onChange={e=>change('projectId',e.target.value)}>
            <option value="">{t('All projects','全部项目')}</option>
            {scope && !project && <option value={scope}>{t('Selected project','所选项目')}</option>}
            {projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
      </div>
      <div className="ra-pills" role="group" aria-label={t('Task status','任务状态')}>
        {states.map(s=><button type="button" key={s} data-state={s} aria-pressed={state===s} onClick={()=>change('status',state===s?undefined:s)}>
          <span className="ra-dot"/>{names[s]} <b>{selected.filter(i=>i.state===s).length}</b>
        </button>)}
        {(needle || kind || state || scope) && <button type="button" className="ra-link" onClick={()=>{setQuery('');go('/projects?view=my-jobs');}}>{t('Clear filters','清除筛选')}</button>}
      </div>
      {work.error && workError(work.error,work.refresh,t)}
      {work.pending && <p className="ra-empty" role="status">{t('Loading…','正在读取任务…')}</p>}
      {filtered.length>0?<Timeline items={filtered} go={go} projects={scope?undefined:projects}/>:
        !work.pending && !work.error && <div className="ra-empty" role="status">
          {kind==='collection' && !needle && !state?t('No collection tasks yet.','暂无数据采集任务记录。'):t('No tasks match these filters.','当前范围内没有匹配的任务。')}
        </div>}
      <div className="ra-foot"><span>{t('Counts reflect loaded tasks only, ordered by latest activity.','仅统计已加载任务，按最近动态排序。')}</span>
        {work.more && limit<100 && <button type="button" className="ra-link" onClick={()=>setLimit(100)}>{t('Load more','加载更多')}</button>}
        {project && <button type="button" className="ra-link" onClick={()=>go(projectPath('summary',project.id))}>{t('Return to project','返回项目概览')}</button>}</div>
    </div>
  </div>;
}

export function ProjectSummaryView({project,monitors,onNavigate:go,actorId,onOpen}:{actorId:string;onOpen:(id:string)=>void;project:Project;monitors:IntelMonitorDto[];onNavigate:Go}){
  const { t }=useI18n();
  const path=(view:string)=>projectPath(view,project.id);
  const work=useActivity(project.id,8);
  const reports=useReportsListQuery({projectId:project.id,limit:4});
  const batches=useProjectBatchesQuery(project.id,project.dataset_mode==='batch');
  const docs=reports.isError?[]:reports.data?.reports ?? [];
  const material=batches.isError?[]:batches.data?.batches ?? [];
  const tracking=monitors.filter(m=>(m.projectId===project.id || project.linked_monitor_id===m.id) && m.enabled);
  const snap=project.study_snapshot;
  const ds=project.data_summary;
  const batchMode=project.dataset_mode==='batch';
  const hasData=batchMode?(ds?.item_count ?? 0)>0:project.source_ids.length>0;
  const ready=Boolean(snap || hasData || ds?.archive_ref_count);
  const [state,setState]=useState<WorkState>();
  const items=work.tasks.filter(i=>!state || i.state===state);
  const newer=material.filter(b=>b.status==='enabled' && snap && Date.parse(b.addedAt)>Date.parse(snap.generatedAt));
  const counts=work.tasks.filter(i=>i.state==='attention').length;
  const active=work.tasks.filter(i=>i.state==='active').length;
  return <div className="ra-summary">
    <section className="ra-summary-main">
      <div className="ra-lead">
        <div className="ra-line"><Compass size={15}/>{snap?t('Saved analysis','已保存的分析'):t('Current scope','当前研究范围')}
          {snap && <time dateTime={snap.generatedAt}>{utcLabel(snap.generatedAt)} UTC</time>}</div>
        <h2>{snap?t(formatProjectStudySamples(snap,'en'),formatProjectStudySamples(snap,'zh')):
          batchMode?t((project.enabled_batch_count ?? 0)+' enabled batches · '+(ds?.item_count ?? 0)+' batch entries',(project.enabled_batch_count ?? 0)+' 份启用批次 · '+(ds?.item_count ?? 0)+' 条批次记录'):
          t(project.source_ids.length+' bound sources',project.source_ids.length+' 个绑定来源')}</h2>
        {newer.length>0 && <p>{t(newer.length+' batches added since this snapshot. Update the analysis to include changes.', '快照保存后新增 '+newer.length+' 份启用批次。要纳入新资料，请在洞察探索中更新分析。')}</p>}
        {!ready && <p>{t('Attach an existing batch or collect materials before analyzing.','当前范围暂无可分析的样本。可引入已有资料，或核对采集范围。')}</p>}
        <div className="ra-buttons">
          <button className="ds-btn" type="button" onClick={()=>go(path(ready?'overview':'batches'))}>{snap?t('Open saved analysis','打开已保存分析'):ready?t('Explore this project','分析项目资料'):t('Review materials','查看研究资料')}<ArrowUpRight size={14}/></button>
          <button className="ds-btn ds-btn--ghost" type="button" onClick={()=>go(path('overview')+'&legacy=1')}>{t('Dashboard & export','数据看板与导出')}</button>
          {snap && <ProjectHistory actorId={actorId} project={project} go={go} onOpen={onOpen}/>}
        </div>
      </div>
      {hasData && <ProjectArrivals key={actorId+project.revision} project={project} actorId={actorId} go={go} onOpen={onOpen}/>}
      <section className="ra-card" aria-label={t('Recent activity','近期动态')}>
        <div className="ra-top"><h2><Pulse size={16}/>{t('Recent activity','近期动态')}</h2>
          <button type="button" className="ra-link" onClick={()=>go(path('my-jobs'))}>{t('All tasks','全部任务')} <ArrowUpRight size={13}/></button></div>
        {work.error && workError(work.error,work.refresh,t)}
        {(active>0 || counts>0 || state) && <div className="ra-pills">
          {(['active','attention'] as const).map(k=><button type="button" key={k} data-state={k} aria-pressed={state===k} onClick={()=>setState(state===k?undefined:k)}>
            <span className="ra-dot"/>{workLabels(t)[k]} {k==='active'?active:counts}</button>)}
        </div>}
        {items.length>0?<Timeline items={items.slice(0,5)} compact go={go}/>:<p className="ra-empty">
          {work.pending?t('Loading tasks…','正在读取任务…'):t('No tasks in this view.','当前范围暂无任务。')}</p>}
      </section>
    </section>
    <aside className="ra-aside">
      <section className="ra-card">
        <div className="ra-top"><h2><Database size={16}/>{t('Materials','研究资料')}</h2>
          <button className="ra-link" type="button" onClick={()=>go(path('batches'))}>{t('View all','查看全部')}</button></div>
        {batches.error && workError(batches.error,()=>void batches.refetch(),t)}
        {material.slice().sort((a,b)=>Date.parse(b.addedAt)-Date.parse(a.addedAt)).slice(0,3).map(b=>
          <button className="ra-entry" type="button" key={b.batchId} onClick={()=>go(path('batches')+'&batchId='+encodeURIComponent(b.batchId))}>
            <strong>{b.label}</strong><span>{b.platform.toUpperCase()} · {b.itemCount} {t('items','条')} · {b.status==='enabled'?t('Enabled','已启用'):t('Disabled','已禁用')}</span>
          </button>)}
        {!material.length && !batches.error && <p className="ra-placeholder">{ds?.source_labels.join(' · ') || (batches.isLoading?t('Loading…','正在读取资料…'):t('No batches linked','尚未关联批次'))}</p>}
        {Boolean(ds?.archive_ref_count) && <p className="ra-placeholder">{ds?.archive_ref_count} {t('archive references','份归档引用')}</p>}
        <button className="ra-entry ra-route" type="button" onClick={()=>go(path('jobs'))}>{t('Collection & monitoring','采集与监测')}<span>{tracking.length} {t('active','项启用')} ↗</span></button>
      </section>
      <section className="ra-card">
        <div className="ra-top"><h2><FileText size={16}/>{t('Latest reports','近期报告')}</h2>
          <button type="button" className="ra-link" onClick={()=>go(path('reports'))}>{t('All reports','全部报告')}</button></div>
        {reports.error && workError(reports.error,()=>void reports.refetch(),t)}
        {docs.map(d=><button type="button" className="ra-entry" key={d.id} onClick={()=>go('/reports/'+encodeURIComponent(d.id))}>
          <strong>{d.title}</strong><span>{utcLabel(d.createdAt).slice(0,10)} · {d.evidenceCount} {t('evidence items','条证据')}</span>
        </button>)}
        {!docs.length && !reports.error && <p className="ra-placeholder">{reports.isPending?t('Loading…','正在读取报告…'):
          snap?t('Generate a report using the saved analysis.','可在生成报告时直接复用已保存的分析。'):t('Reports linked to the project will appear here.','关联本项目的报告将显示在这里。')}</p>}
      </section>
    </aside>
  </div>;
}
