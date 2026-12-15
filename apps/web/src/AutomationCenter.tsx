import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { liveFetch } from './api/client';
import { formatApiError } from './api/hooks';
import { reportsApi, useReportSchedulesQuery, useReportRunsQuery, useCreateReportScheduleMutation,
  useUpdateReportScheduleMutation, useDeleteReportScheduleMutation, useTriggerReportScheduleMutation,
  type ReportScheduleDto as Plan } from './api/reports';

import './styles/service-tools.css'
import { CalendarClock } from 'lucide-react'
type Props = { search?: string; onNavigate: (path: string) => void };
const row = {display:'flex', flexWrap:'wrap', alignItems:'center', gap:10} as const;
const grid = {display:'grid', gap:14, padding:18} as const;
const button = 'ds-btn ds-btn--ghost';
const cadence = {daily:'每日 08:00', weekly:'每周', monthly:'每月', custom_interval:'自定义间隔'};
const states:Record<string,string>={triggered:'已触发',revoked:'权限变更',plan_paused:'权益限制，已暂停',
  project_removed:'项目已删除',token_budget_exceeded:'模型预算不足',error:'触发失败'};
function local(date:string, timeZone:string) {
  try { return new Date(date).toLocaleString('zh-CN',{timeZone,hour12:false}); }
  catch { return date; }
}

export default function AutomationCenter({search=window.location.search,onNavigate}: Props) {
  return <Center key={search} search={search} onNavigate={onNavigate}/>;
}

function Center({search,onNavigate}:Props) {
  const params = new URLSearchParams(search);
  const list = useReportSchedulesQuery();
  const remove = useDeleteReportScheduleMutation();
  const run = useTriggerReportScheduleMutation();
  const update = useUpdateReportScheduleMutation();
  const [edit,setEdit] = useState<Plan|'new'|null>(['topic','source','monitorId','projectId','sourceGroup'].some(k=>params.has(k))?'new':null);
  const [history,setHistory] = useState('');
  const [notice,setNotice] = useState('');
  return <main className="ds-page service-tools">
    <header style={{...row,justifyContent:'space-between'}}>
      <div><h2><CalendarClock size={23}/>自动化中心</h2><p>管理周期报告、分析和采集。<a href="/docs?guide=automation">了解运行与投递 ↗</a></p></div>
      {!edit&&<button className="ds-btn ds-btn--primary" onClick={()=>setEdit('new')}>新建周期报告</button>}
    </header>
    {!edit && list.data && <div className="service-metrics">
      <span>运行中<b>{list.data.schedules.filter(p=>p.enabled).length}</b></span>
      <span>已暂停<b>{list.data.schedules.filter(p=>!p.enabled).length}</b></span>
      <span>需要检查<b>{list.data.schedules.filter(p=>p.lastError||p.lastStatus==='project_removed').length}</b></span>
    </div>}
    {edit && <Editor key={edit==='new'?'new':edit.id} plan={edit==='new'?undefined:edit} params={params}
      close={()=>setEdit(null)} saved={p=>{setNotice(p.name+' 已保存');setEdit(null);setHistory(p.id);}}/>}
    {notice && <div role="status">{notice}</div>}
    {(list.error || update.error) && <div role="alert">{formatApiError(list.error || update.error)}</div>}
    {(remove.error || run.error) && <div role="alert">{formatApiError(remove.error || run.error)}</div>}
    {list.isLoading?'正在加载计划…':!edit&&list.data?.schedules.length===0?<div className="service-form"><strong>先从一份每日简报开始</strong><p>选择资讯主题和时区，预览近期样本。新计划默认暂停，确认时间后再恢复。</p>
        <div style={row}><button className={button} onClick={()=>onNavigate('/settings?tab=automation&source=ai_events')}>AI 一手资讯</button><button className={button} onClick={()=>onNavigate('/settings?tab=automation&source=stories&storyView=hot')}>资讯热点</button></div></div>:null}
    {list.data?.schedules.map(p=><section key={p.id} className="ds-card" style={grid}>
      <div style={{...row,justifyContent:'space-between'}}>
        <div style={row}><strong>{p.name}</strong><span className="tag">{p.enabled?'运行中':'已暂停'}</span>
          {p.config.kind==='collection'?'采集':p.config.kind==='analysis'?'分析':'报告'} · {cadence[p.cadence]}
          {p.cadence==='custom_interval' && ' '+p.intervalMinutes+' 分钟'}</div>
        <div style={row}>
          <button className={button} onClick={()=>setHistory(history===p.id?'':p.id)}>{history===p.id?'收起':'运行历史'}</button>
          <button className={button} disabled={p.lastStatus==='project_removed'} onClick={()=>setEdit(p)}>编辑与预览</button>
          <button className={button} disabled={run.isPending || p.lastStatus==='project_removed'}
            onClick={()=>{
              if(window.confirm('立即执行「'+p.name+'」一次？将按原有配置运行，可能消耗采集或模型额度。'))
                run.mutate(p.id,{onSuccess:r=>{if(r.runId)onNavigate('/reports/runs/'+r.runId);else setHistory(p.id)}});
            }}>执行一次</button>
          <button className={button} disabled={update.isPending || p.lastStatus==='project_removed'}
            onClick={()=>{if(p.enabled || window.confirm('恢复后将按原有配置执行，可能消耗额度。确认恢复？')) update.mutate({id:p.id,body:{enabled:!p.enabled}});}}>
            {p.enabled?'暂停':'恢复'}</button>
          <button className={button} disabled={remove.isPending} onClick={()=>{
            if(window.confirm('确定删除周期计划「'+p.name+'」？此操作无法撤销。'))
              remove.mutate(p.id,{onSuccess:()=>{if(edit&&edit!=='new'&&edit.id===p.id)setEdit(null);setNotice('已删除「'+p.name+'」')}});
          }}>删除</button>
        </div>
      </div>
      <div style={{color:'var(--muted)'}}>{p.enabled?'下次 '+local(p.nextRunAt,p.timezone)+' · ':''}{p.timezone}
        {p.lastRunAt?'　上次 '+local(p.lastRunAt,p.timezone):'　尚未执行'} {p.lastStatus&&states[p.lastStatus]} {p.lastError}</div>
      {history===p.id && <History plan={p} onNavigate={onNavigate}/>}
    </section>)}
  </main>;
}

function Editor({plan,params,close,saved}:{plan?:Plan;params:URLSearchParams;close:()=>void;saved:(p:Plan)=>void}) {
  const cfg = plan?.config ?? {};
  const param = (key:string)=>plan?'':params.get(key) || '';
  const projectId = plan?.projectId || param('projectId') || undefined;
  const monitorId = plan?.monitorId || param('monitorId') || undefined;
  const source = String(cfg.primarySource ?? (monitorId?'monitor':projectId && plan?.template!=='industry'?'project':'stories'));
  const [template,setTemplate]=useState<Plan['template']>(plan?.template??(source==='stories'?'industry':'social'));
  const [topic,setTopic] = useState(String(cfg.topic ?? (plan?.name || param('topic'))));
  const [name,setName] = useState(plan?.name || (topic || '行业资讯')+' · 定期报告');
  const [group,setGroup] = useState(String(cfg.sourceGroup ?? (param('sourceGroup') || (param('source')==='ai_events'?'ai-firsthand':''))));
  const [hot,setHot] = useState((cfg.storyView ?? param('storyView'))==='hot');
  const [zone,setZone] = useState(plan?.timezone || 'Asia/Shanghai');
  const [freq,setFreq] = useState<Plan['cadence']>(plan?.cadence || 'daily');
  const [interval,setIntervalMinutes]=useState(plan?.intervalMinutes??1440);
  const timing = useMutation({mutationFn:()=>liveFetch<{times:string[]}>('/reports/schedules/preview',{
    method:'POST',body:JSON.stringify({timezone:zone,cadence:freq,intervalMinutes:freq==='custom_interval'?interval:undefined})
  })});
  const [hours,setHours] = useState(plan?.windowHours ?? 24);
  const [mode,setMode] = useState(String(cfg.windowMode ?? (source!=='monitor' && param('from') && param('to')?'fixed':'rolling')));
  const [from,setFrom] = useState(String(cfg.windowStart ?? param('from')));
  const [to,setTo] = useState(String(cfg.windowEnd ?? param('to')));
  const create = useCreateReportScheduleMutation();
  const update = useUpdateReportScheduleMutation();
  const busy = create.isPending || update.isPending;
  const preview = useMutation({mutationFn:()=>reportsApi.discoverResources({
    topic,projectId,template,useModelTerms:false,includeSamples:true,
    ...(source==='stories'?{feedSelection:{},storyView:hot?'hot':'latest',sourceGroup:group || undefined}:{}),
    from:mode==='fixed'?from:new Date(Date.now()-hours*3600000).toISOString(),
    to:mode==='fixed'?to:new Date().toISOString(),
  })});
  const stories = preview.data?.storiesChannel;
  const pg = preview.data?.pgChannel;
  const collection = cfg.kind==='collection';
  return <form className="service-form" onChange={()=>{preview.reset();timing.reset()}} onSubmit={e=>{
    e.preventDefault();
    if (plan?.enabled && !window.confirm('此计划正在运行，修改将影响后续执行，可能消耗额度。保存？')) return;
    const body = {name:name.trim(),windowHours:hours,
      ...(freq==='custom_interval'&&interval!==plan?.intervalMinutes?{intervalMinutes:interval}:{}),
      ...(freq!==plan?.cadence?{cadence:freq}:{}),...(zone!==plan?.timezone?{timezone:zone}:{}),
      config:{...cfg,...(!plan?{kind:'report',primarySource:source,skipLlm:true,useModelTerms:false}:{}),
        ...(!collection?{topic:topic.trim(),windowMode:mode,...(mode==='fixed'?{windowStart:from,windowEnd:to}:{}),
          ...(source==='stories'?{sourceGroup:group.trim(),storyView:hot?'hot':'latest'}:{})}:{})}};
    if(plan) update.mutate({id:plan.id,body},{onSuccess:r=>saved(r.schedule)});
    else create.mutate({...body,cadence:freq,template,projectId,monitorId,enabled:false},
      {onSuccess:r=>saved(r.schedule)});
  }}>
    <h3>{plan?'编辑计划':'新建周期报告'}</h3>{!plan&&<p>保存后暂停，恢复后生效。默认不调用模型写作。</p>}
    <div>来源 · {source==='stories'?'资讯':source} {projectId} {monitorId}</div>
    {source==='monitor' && <div>按现有监测器的目标筛选，从执行时刻按整天向上取整回溯。</div>}
    <div className="wb-grid-2">
      <label className="wb-field">计划名称<input className="wb-input" required pattern=".*\S.*" maxLength={160} value={name} onChange={e=>setName(e.target.value)}/></label>
      {!plan&&<label className="wb-field">报告模板<select className="wb-select" value={template} onChange={e=>setTemplate(e.target.value as Plan['template'])}>
        <option value="industry">行业情报简报</option><option value="social">社媒舆情洞察</option>
        <option value="commerce">电商市场研究</option><option value="custom">自定义研究报告</option>
      </select></label>}
      {!collection && source!=='monitor' && <label className="wb-field">关键词<input className="wb-input" maxLength={300} value={topic} onChange={e=>setTopic(e.target.value)}/></label>}
      {!collection && source==='stories' && <>
        <label className="wb-field">来源组<input className="wb-input" placeholder="留空不限，AI 一手资讯填 ai-firsthand" maxLength={64} value={group} onChange={e=>setGroup(e.target.value)}/></label>
        <label className="wb-field">资讯排序<select className="wb-select" value={hot?'hot':'latest'} onChange={e=>setHot(e.target.value==='hot')}><option value="latest">最新</option><option value="hot">热点</option></select></label>
      </>}
      <label className="wb-field">运行频率<select className="wb-select" value={freq} onChange={e=>setFreq(e.target.value as Plan['cadence'])}>
        {Object.entries(cadence).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
      {freq==='custom_interval'&&<label className="wb-field">间隔分钟（启用时校验账户权益）
        <input type="number" required min={60} max={43200} value={interval} onChange={e=>setIntervalMinutes(Number(e.target.value))}/></label>}
      <label className="wb-field">时区<input className="wb-input" required value={zone} onChange={e=>setZone(e.target.value)}/></label>
      {!collection && <label className="wb-field">时间范围<select className="wb-select" value={mode} onChange={e=>setMode(e.target.value)}>
        <option value="rolling">滚动</option>{source!=='monitor' && <option value="fixed">固定</option>}<option value="period">上一周期</option>
        {source!=='monitor' && <option value="cumulative">从创建起累计</option>}</select></label>}
      {mode==='rolling' && !collection && <label className="wb-field">回溯小时<input type="number" className="wb-input" required min={1} max={8760} value={hours} onChange={e=>setHours(Number(e.target.value))}/></label>}
      {mode==='fixed' && <>
        <label className="wb-field">起始（含时区）<input className="wb-input" required placeholder="2026-12-01T00:00:00+08:00" value={from} onChange={e=>setFrom(e.target.value)}/></label>
        <label className="wb-field">截止（含时区）<input className="wb-input" required placeholder="2026-12-08T00:00:00+08:00" value={to} onChange={e=>setTo(e.target.value)}/></label>
      </>}
    </div>
    <div style={row}>
      <button type="button" className={button} disabled={timing.isPending} onClick={()=>timing.mutate()}>预览执行时间</button>
      {!collection && ['stories','project'].includes(source) && ['rolling','fixed'].includes(mode) &&
        <button type="button" className={button} disabled={preview.isPending} onClick={()=>preview.mutate()}>预览当前资料</button>}
      <button className="ds-btn ds-btn--primary" disabled={busy}>{plan?'保存修改':'保存为暂停计划'}</button>
      <button type="button" className={button} onClick={close}>取消</button>
    </div>
    {timing.data&&<div className="service-config" role="status">
      <strong>假设现在启用 · {zone}</strong>
      <ol>{timing.data.times.map(time=><li key={time}>{local(time,zone)}</li>)}</ol>
      <p>按准时触发估算。暂停期间不会执行，已运行计划未调整频率或时区时沿用原定时间。</p>
    </div>}
    {timing.error&&<div role="alert">{formatApiError(timing.error)}</div>}
    {preview.isPending && '正在查找样本…'}
    {stories && source==='stories' && <div>{stories.status==='unavailable'?'资料不可用':stories.eventCount+' 个事件 · '+stories.independentSourceCount+' 个来源'}
      {stories.samples.map(s=><p key={s.storyKey}>{s.title} · {s.sourceLabel} {s.publishedAt}</p>)}</div>}
    {pg && source!=='stories' && <div>资料库候选 {pg.matchedContentCount} 条，最终结果以项目权限和运行时范围为准。
      {pg.samples.map(s=><p key={s.id}>{s.title} · {s.sourceLabel}</p>)}</div>}
    {(preview.error||create.error||update.error) && <div role="alert">{formatApiError(preview.error||create.error||update.error)}</div>}
  </form>;
}

function History({plan,onNavigate}:Props & {plan:Plan}) {
  const runs = useReportRunsQuery({scheduleId:plan.id,limit:50});
  if (runs.error) return <div role="alert">{formatApiError(runs.error)}</div>;
  return <div style={{display:'grid',gap:10}}>
    {runs.isLoading?'正在读取…':!runs.data?.runs.length?'暂无运行记录':null}
    {runs.data?.runs.map(r=><div key={r.id}>
      <div style={row}>
        <span>{local(r.createdAt,plan.timezone)} · {r.errorCode==='research_no_usable_material'?'无可用资料':r.state==='failed'?'生成失败':r.stageLabel}</span>
        <button className={button} onClick={()=>onNavigate('/reports/runs/'+r.id)}>运行详情</button>
        {r.reportId && r.dataAccess==='available' && <button className={button} onClick={()=>onNavigate('/reports/'+r.reportId)}>阅读报告</button>}
      </div>
      {r.reportId && r.dataAccess==='available' && <Mail runId={r.id}/>}
    </div>)}
  </div>;
}

type Preview = {subject:string;text:string;to:string|null;quality:'ready'|'stale'|'empty'|'undated';token:string;enabled:boolean;
  record:null|{status:'sending'|'failed'|'unknown'|'accepted';receipt:string|null;report_version:number}};
function Mail({runId}:{runId:string}) {
  const mail = useMutation({mutationFn:(confirm?:string)=>liveFetch<Preview>('/reports/runs/'+runId+'/mail',
    confirm?{method:'POST',body:JSON.stringify({confirm})}:{})});
  const data = mail.data;
  return <div>
    <button className={button} disabled={mail.isPending} onClick={()=>data?mail.reset():mail.mutate(undefined)}>{data?'关闭预览':'本地邮件预览与回执'}</button>
    {mail.error && <div role="alert">{formatApiError(mail.error)}</div>}
    {data && <article style={{...grid,overflowWrap:'anywhere'}}>
      <strong>{data.subject}</strong>
      <div style={{whiteSpace:'pre-wrap'}}>{data.text}</div>
      <div>{{ready:'资料日期在近七天内',stale:'资料超过七天，已阻止投递',empty:'无可用内容',undated:'资料日期不明'}[data.quality]}</div>
      {data.record?<div>v{data.record.report_version} · {{accepted:'邮件服务已受理，送达待确认',sending:'提交中',failed:'投递失败',unknown:'投递结果未知，请勿重复提交'}[data.record.status]} {data.record.receipt}</div>:
        !data.enabled?'未开启邮件投递，仅本地预览':!data.to?'请先验证账户邮箱':data.quality==='ready' &&
        <button className={button} onClick={()=>{if(window.confirm('确认将本次摘要发送到 '+data.to+'？'))mail.mutate(data.token);}}>发送至 {data.to}</button>}
    </article>}
  </div>;
}
