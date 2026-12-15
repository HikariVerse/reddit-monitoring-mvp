import type { ReportRunDto } from '../api/reports';
import type { RecentJobDto } from '../contracts/api';

export type WorkKind = 'report' | 'collection' | 'analysis' | 'restricted';
export type WorkState = 'active' | 'done' | 'attention' | 'canceled';
type Translate = (en:string,zh:string)=>string;
export interface Activity {
  id:string;
  kind:WorkKind;
  state:WorkState;
  label:string;
  title:string;
  projectId?:string;
  at:string;
  created:string;
  detail:string;
  error?:string;
  stage?:[number,number];
  href?:string;
  action?:string;
  log?:string;
  studyId?:string;
}

export function projectPath(view:string, id:string) {
  return '/projects?view='+view+'&projectId='+encodeURIComponent(id);
}

export function utcLabel(iso:string) {
  const date=new Date(iso);
  return Number.isFinite(date.valueOf()) ? date.toISOString().slice(0,16).replace('T',' ') : '—';
}

export function workLabels(t:Translate) {
  return {
    report:t('Reports','报告生成'), analysis:t('Analysis','后台分析'),
    collection:t('Collection','数据采集'), restricted:t('Restricted','资料不可用'),
    active:t('In progress','进行中'), done:t('Completed','已完成'), attention:t('Needs attention','需处理'), canceled:t('Canceled','已取消'),
  };
}

const realCount=(value:unknown):value is number=>typeof value==='number' && Number.isSafeInteger(value) && value>=0;

export function researchActivity(runs:ReportRunDto[],jobs:RecentJobDto[],t:Translate,allowOperations=false):Activity[] {
  const names=workLabels(t);
  const stages:Record<string,string>={
    draft:t('Draft','草稿'),review:t('Review','待核对'),discovering:t('Checking scope','核对范围'),
    preparing:t('Preparing','准备中'),collecting:t('Collecting','采集中'),analyzing:t('Analyzing','分析中'),
    writing:t('Writing','撰写中'),pure_data_ready:t('Data ready','纯数据已就绪'),
    cancel_requested:t('Canceling','取消中'),needs_action:t('Action required','待处理'),failed:t('Failed','失败'),
    queued:t('Queued','已排队'),retrying:t('Retrying','重试中'),running:t('Collecting','采集中'),
  };
  const related=new Set<string>();
  const result=runs.map((run):Activity=>{
    const sp=run.stepProgress;
    const log='/reports/runs/'+encodeURIComponent(run.id);
    const restricted=run.dataAccess && run.dataAccess!=='available';
    const kind:WorkKind=restricted?'restricted':run.executionKind ?? (sp.analysisOnly?'analysis':'report');
    const state:WorkState=['canceled','cancelled'].includes(run.state)?'canceled'
      :['pure_data_ready','ready'].includes(run.state)?'done'
      :['failed','needs_action','review','draft'].includes(run.state)?'attention':'active';
    const base={id:'run:'+run.id,kind,state,at:run.finishedAt ?? run.updatedAt ?? run.createdAt,
      created:run.createdAt,title:run.title,label:stages[run.state] ?? names[state],href:log,
      action:state==='active'?t('Progress','查看进度'):state==='attention'?t('Review options','查看处理方式'):t('Task details','任务详情')};
    if(restricted) return {...base,kind:'restricted',title:names.restricted,detail:t('Check data access.','请核对资料权限，历史统计已隐藏。')};
    if(typeof sp.collectionJobId==='string')related.add(sp.collectionJobId);
    if(Array.isArray(sp.collectionItems))for(const item of sp.collectionItems){
      if(typeof item?.jobId==='string')related.add(item.jobId);
    }
    const detail=[run.scheduleId?t('Scheduled','定时执行'):'',run.stageLabel!==base.label?run.stageLabel:'',
      realCount(sp.analyzedScopeCount) && sp.analyzedScopeCount>1?t(sp.analyzedScopeCount+' scopes',sp.analyzedScopeCount+' 个独立范围'):
        realCount(sp.analyzedDocuments)?t(sp.analyzedDocuments+' analyzed','分析 '+sp.analyzedDocuments+' 条'):'',
      realCount(sp.evidenceCount)?t(sp.evidenceCount+' evidence items',sp.evidenceCount+' 条证据'):''].filter(Boolean).join(' · ');
    const item:Activity={...base,projectId:run.projectId ?? undefined,detail,
      error:state==='attention' && run.errorMessage!==run.stageLabel ? run.errorMessage ?? undefined:undefined};
    if(state==='active' && realCount(sp.stageIndex) && realCount(sp.totalStages) && sp.totalStages>0 && sp.stageIndex>0 && sp.stageIndex<=sp.totalStages){
      item.stage=[sp.stageIndex,sp.totalStages];
    }
    if(state!=='done')return item;
    if(run.reportId)return {...item,log,href:'/reports/'+encodeURIComponent(run.reportId),action:t('Open report','查看报告')};
    if(typeof sp.studyId==='string' && sp.studyId)return {...item,log,studyId:sp.studyId,
      href:'/explore?studyId='+encodeURIComponent(sp.studyId),action:t('Open results','打开研究结果')};
    if(kind==='collection' && run.projectId)return {...item,log,href:projectPath('batches',run.projectId),action:t('Materials','查看资料')};
    return item;
  });
  for(const job of jobs){
    if(related.has(job.id))continue;
    const state:WorkState=job.status==='cancelled'?'canceled':job.status==='failed'?'attention'
      :['succeeded','completed'].includes(job.status)?'done':'active';
    const label=stages[job.status] ?? names[state];
    const platform=job.platform.toUpperCase();
    const title=job.sourceLabel.startsWith(platform+': ')?job.sourceLabel.slice(platform.length+2):job.sourceLabel;
    const detail=[platform,t('Processed '+job.recordsProcessed,'处理 '+job.recordsProcessed),
      t('Added '+job.recordsInserted,'新增 '+job.recordsInserted),t('Updated '+job.recordsUpdated,'更新 '+job.recordsUpdated)].join(' · ');
    const log=job.projectId?projectPath('jobs',job.projectId)+'&jobId='+encodeURIComponent(job.id):
      allowOperations?'/sources?tab=jobs&jobId='+encodeURIComponent(job.id):undefined;
    const batch=job.projectId && job.batchId?projectPath('batches',job.projectId)+'&batchId='+encodeURIComponent(job.batchId):undefined;
    result.push({id:'job:'+job.id,kind:'collection',state,title,label,detail,projectId:job.projectId ?? undefined,
      created:job.createdAt,at:job.finishedAt ?? job.createdAt,error:state==='attention'?job.error ?? undefined:undefined,
      href:batch ?? log,log:batch?log:undefined,action:batch?t('View batch','查看批次'):t('Job details','采集详情')});
  }
  return result.sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
}
