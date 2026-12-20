import './styles/management.css';
import { PageHeader } from '@/components/ui/page-layout';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { readBulletinPath,describeBulletin } from '../../../packages/contracts/src/feed-scope';
import type { ReportFeedSelection } from '../../../packages/contracts/src/reports';
import { liveFetch } from './api/client';
import { formatApiError, useSavedQueriesQuery } from './api/hooks';
import { useExploreStudy } from './api/exploreStudy';
import { researchPlanSeed, type ResearchSeed } from './lib/automationScope';
import type { ResourceDiscoverRequestType, ScheduledAiFilters } from '../../../packages/contracts/src/reports';
import { reportsApi, useReportSchedulesQuery, useReportRunsQuery, useCreateReportScheduleMutation,
  useUpdateReportScheduleMutation, useDeleteReportScheduleMutation, useTriggerReportScheduleMutation,
  type ScheduleStatus, type ReportScheduleDto as Plan } from './api/reports';

import { WatchBoard, StartPlans } from './components/AutomationWatch';
import { UpgradeNudgeBanner } from './components/UpgradeNudgeBanner';
import { useSubscriptionQuery } from './api/subscription';
import { useSessionQuery } from './api/hooks';
import { automationPath, useWatch, browserZone, shortClock } from './lib/automationWatch';
import './styles/service-tools.css'
import './styles/automation.css';
import { Check, ChevronLeft, ChevronRight, Clock3, Mail, MailCheck, Pencil, Plus, Search, Trash2 } from 'lucide-react';
type Props = { search?: string; onNavigate: (path: string) => void };
const row = {display:'flex', flexWrap:'wrap', alignItems:'center', gap:10} as const;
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

type EditorProps={plan?:Plan;params:URLSearchParams;close:()=>void;saved:(p:Plan)=>void;onNavigate:(path:string)=>void};
function Editor(props:EditorProps) {
  const studyId=props.plan?null:props.params.get('studyId');
  const savedId=props.plan||studyId?null:props.params.get('savedQuery');
  const study=useExploreStudy(studyId);
  const queries=useSavedQueriesQuery(!!savedId);
  if(!studyId&&!savedId) return <PlanForm {...props}/>;
  if((studyId && study.isPending) || (savedId && queries.isPending)) return <p role="status">正在读取研究条件…</p>;
  const saved=queries.data?.queries.find(entry=>entry.id===savedId)?.query;
  const seed=studyId && study.data && !study.isError ? researchPlanSeed({
    request:study.data.request,projectId:study.data.projectId,studyId,count:study.data.response.sourceProfile.analyzedDocuments,
  }) : savedId && saved?.kind==='research' && !queries.isError ? researchPlanSeed({saved}):null;
  if(!seed || (seed.blocked && !studyId)) return <section className="service-form">
    <p role="alert">{seed?'此查询包含暂不支持的来源、样本量、补充材料或单边日期，请先在探索中调整。':'研究条件已失效或不可见，请核对权限。'}</p>
    <button className={button} onClick={props.close}>返回计划</button>
  </section>;
  return <PlanForm {...props} seed={seed}/>;
}
type AiPreview = {count:number;note:string;samples:{documentId:string;title:string;reason:string;sourceLabel:string}[]};
function PlanForm({plan,params,close,saved,onNavigate,seed}:EditorProps & {seed?:ResearchSeed}) {
  const cfg:Record<string,unknown> = plan?.config ?? seed?.config ?? {};
  const param = (key:string)=>plan?'':params.get(key) || '';
  const projectId = seed ? seed.projectId : plan?.projectId || param('projectId') || undefined;
  const monitorId = seed?undefined:plan?.monitorId || param('monitorId') || undefined;
  const source = String(cfg.primarySource ?? (monitorId?'monitor':projectId && plan?.template!=='industry'?'project':'stories'));
  const atlasSource=String(seed?.studyId??cfg.reuseStudyId??'').startsWith('atlas_')
  const [atlasMode,setAtlasMode]=useState(String(cfg.atlasMode??'snapshot'))
  const [pinned,setPinned] = useState(source==='explore_study'||!!seed?.blocked);
  const aiFilters = (cfg.aiFilters ?? (!seed && !projectId && !monitorId && param('source')==='ai_events'?{
    precision:param('precision')==='day'?'day':undefined,vendor:param('vendor')||undefined,eventType:param('eventType')||undefined,eventStatus:param('eventStatus')||undefined,
  }:undefined)) as ScheduledAiFilters|undefined;
  const [template,setTemplate]=useState<Plan['template']>(plan?.template??(source==='stories'?'industry':'social'));
  const [topic,setTopic] = useState(String(cfg.topic ?? (plan?.name || param('topic'))));
  const scenario=param('scenario');
  const presetName=scenario==='weekly'?'一周热点回顾':scenario==='calendar'?'AI 发布日历':scenario==='digest'?'每日行业简报':'';
  const [name,setName] = useState(plan?.name || presetName || (topic || (aiFilters?'AI 发布日历':source==='stories'?'行业资讯':'研究资料')).slice(0,150)+' · 定期报告');
  const [group,setGroup] = useState(String(cfg.sourceGroup ?? param('sourceGroup')));
  const [hot,setHot] = useState((cfg.storyView ?? param('storyView'))==='hot');
  const [zone,setZone] = useState(plan?.timezone || 'Asia/Shanghai');
  const [freq,setFreq] = useState<Plan['cadence']>(plan?.cadence || (scenario==='weekly'?'weekly':'daily'));
  const [interval,setIntervalMinutes]=useState(plan?.intervalMinutes??1440);
  const [selection,setSelection] = useState<ReportFeedSelection|undefined>(()=>
    plan ? cfg.feedSelection as ReportFeedSelection|undefined : readBulletinPath(params).feedSelection);
  const [hours,setHours] = useState(plan?.windowHours ?? (Number(param('hours')) || 24));
  const [mode,setMode] = useState(String(cfg.windowMode ?? (scenario==='weekly'?'period':scenario==='calendar'?'recent_days':source!=='monitor' && param('from') && param('to')?'fixed':'rolling')));
  const [from,setFrom] = useState(String(cfg.windowStart ?? param('from')));
  const [to,setTo] = useState(String(cfg.windowEnd ?? param('to')));
  const [days,setDays] = useState(Number(cfg.windowDays??7));
  const bounds = {windowMode:pinned?'rolling':mode,windowHours:hours,windowDays:mode==='recent_days'?days:undefined,
    windowStart:mode==='fixed'?from:mode==='cumulative' && cfg.windowMode==='cumulative'?cfg.windowStart:undefined,
    windowEnd:mode==='fixed'?to:undefined};
  const [timingCheckedAt, setTimingCheckedAt] = useState(0);
  const timing = useMutation({
    mutationFn: () => liveFetch<{ times: string[]; windows: { from: string; to: string }[]; preserved: boolean }>('/reports/schedules/preview', {
      method: 'POST', body: JSON.stringify({ scheduleId: plan?.id, ...bounds, timezone: zone, cadence: freq, intervalMinutes: freq === 'custom_interval' ? interval : undefined }),
    }),
    onSuccess: () => setTimingCheckedAt(Date.now()),
  });
  const create = useCreateReportScheduleMutation();
  const update = useUpdateReportScheduleMutation();
  const busy = create.isPending || update.isPending;
  const range = () => ({from:mode==='fixed'?from:new Date(Date.now()-hours*3600000).toISOString(),to:mode==='fixed'?to:new Date().toISOString()});
  const aiPreview = useMutation({mutationFn:(window?:{from:string;to:string})=>liveFetch<AiPreview>('/reports/schedules/ai-preview',{
    method:'POST',body:JSON.stringify({aiFilters,topic:topic.trim(),...(window??range())}),
  })});
  const scope=cfg as Partial<ResourceDiscoverRequestType>;
  const preview = useMutation({mutationFn:(window?:{from:string;to:string})=>reportsApi.discoverResources({
    platforms:scope.platforms,batchIds:scope.batchIds,sourceIds:scope.sourceIds,subreddits:scope.subreddits,
    archiveRefId:scope.archiveRefId,retrievalPlan:scope.retrievalPlan,retrievalWidth:scope.retrievalWidth,question:scope.question,
    topic,projectId,template,useModelTerms:false,includeSamples:true,
    ...(source==='stories'?{feedSelection:selection??{},storyView:hot?'hot':'latest',sourceGroup:group || undefined}:{}),
    ...(window??range()),
  })});
  const samples = aiFilters?aiPreview:preview;
  const previewRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(timing.data || samples.data)previewRef.current?.scrollIntoView({block:'nearest'});
  },[timing.data,samples.data]);
  const stories = preview.data?.storiesChannel;
  const pg = preview.data?.pgChannel;
  const collection = cfg.kind==='collection';
  return <form className="service-form auto-editor" onChange={()=>{preview.reset();aiPreview.reset();timing.reset()}} onSubmit={e=>{
    e.preventDefault();
    if (plan?.enabled && !window.confirm(plan.mailAuthorizedAt
      ? '修改计划会停止自动邮件。保存后，请在新报告中重新授权。确认保存？'
      : '此计划正在运行，修改将影响后续执行，可能消耗额度。保存？')) return;
    const body = {name:name.trim(),windowHours:hours,
      ...(freq==='custom_interval'&&interval!==plan?.intervalMinutes?{intervalMinutes:interval}:{}),
      ...(freq!==plan?.cadence?{cadence:freq}:{}),...(zone!==plan?.timezone?{timezone:zone}:{}),
      config:pinned?{...(!plan?{}:cfg),kind:'report',primarySource:'explore_study',reuseStudyId:seed?.studyId??cfg.reuseStudyId,
        topic,skipLlm:true,useModelTerms:false,...(atlasSource?{atlasMode}:{})}: {...cfg,...(!plan?{kind:'report',primarySource:source,skipLlm:true,useModelTerms:false}:{}),
        ...(!collection?{topic:topic.trim(),windowMode:mode,windowDays:bounds.windowDays,windowStart:bounds.windowStart,windowEnd:bounds.windowEnd,
          ...(aiFilters?{aiFilters}:source==='stories'?{feedSelection:selection,sourceGroup:group.trim(),storyView:hot?'hot':'latest'}:{})}:{})}};
    if(plan) update.mutate({id:plan.id,body:{...body,ifRevision:plan.revision}},{onSuccess:r=>saved(r.schedule)});
    else create.mutate({...body,cadence:freq,template,projectId,monitorId,enabled:false},
      {onSuccess:r=>saved(r.schedule)});
  }}>
    <header><h3>{plan?'编辑计划':presetName || '新建周期报告'}</h3>
      <span className="auto-state">{plan?'版本 '+plan.revision:'暂停草稿 · 默认关闭模型写作'}</span></header>
    {plan && <p>{plan.enabled?'修改后按新设置执行':'修改后保持暂停'}
      {plan.mailAuthorizedAt && ' · 修改计划会撤回邮件授权'}</p>}
    <div className="auto-group-title">01 资料与内容 · {aiFilters?'AI 发布日历':pinned?'研究快照':sourceNames[source] || source} {projectId} {monitorId}</div>
    {aiFilters && <div className="service-config">
      <strong>{aiFilters.vendor || '全部厂商'} · {aiFilters.eventType || '全部类型'} · {aiFilters.eventStatus || '全部状态'}{aiFilters.precision==='day'?' · 仅精确到日':''}</strong>
      <p>按时间范围覆盖的 UTC 日历日查询已公开事件，最多取最新 100 项。只带入日历条件，不含榜单、官方动态或单个事件详情。</p>
    </div>}
    {seed?.studyId && !seed.blocked && <label className="wb-field">研究成员
      <select className="wb-select" value={pinned?'fixed':'refresh'} onChange={e=>setPinned(e.target.value==='fixed')}>
        <option value="refresh">按原条件重新取样</option>
        <option value="fixed">固定原研究成员（{seed.count} 条）</option>
      </select>
    </label>}
    {pinned&&atlasSource&&<label className="wb-field">研究更新方式<select className="wb-select" value={atlasMode} onChange={e=>setAtlasMode(e.target.value)}><option value="snapshot">固定快照重复成文</option><option value="incremental">追加新日期 · 本地检索</option></select></label>}
    {pinned&&atlasSource&&atlasMode==='incremental'?<p>只检索快照结束日之后的归档材料。没有新日期就跳过，不自动投递。版本变化需要复核。</p>:pinned?<p>仅复用原研究快照，每次核验访问权限。资料不会更新，快照过期后无法生成。{seed?.blocked && '这项研究包含无法完整迁移的条件，仅可固定成员。'}</p>:
      source!=='monitor'&&source!=='stories'&&<div className="service-config">
        <strong>每次重新取样 · {scope.platforms?.join(' / ')||sourceNames[source]||source}</strong>
        <p>{cfg.analysisFocus==='price'?'价格专题 · ':cfg.analysisFocus==='events'?'事件专题 · ':cfg.analysisFocus==='feedback'?'反馈专题 · ':''}{scope.question} {scope.subreddits?.join(' / ')}</p>
        <p>{scope.sourceIds?.length||0} 个指定来源 · {scope.batchIds?.length||0} 个指定批次 · {scope.retrievalPlan?'保留检索方案':'按关键词检索'}。固定日期内也可能出现迟到、下架或权限变化的资料。</p>
      </div>}

    {source==='stories' && !aiFilters && selection && <div className="service-config">
      <strong>沿用来源筛选</strong> · {describeBulletin({storyView:hot?'hot':'latest',feedSelection:selection},true)}
      {selection.sourceId && <p>来源 ID {selection.sourceId}</p>}
      {param('rollingScope') && <p>按所选来源生成事件简报。每次重新取样，不保留当前页条目、个性化顺序、临时主题组或图表时间段。</p>}
      <button type="button" className="auth-link" onClick={()=>{setSelection(undefined);preview.reset();}}>清除继承筛选</button>
    </div>}
    {source==='monitor' && <div>按现有监测器的目标筛选，从执行时刻按整天向上取整回溯。</div>}
    <div className="wb-grid-2">
      <label className="wb-field">计划名称<input className="wb-input" required pattern=".*\S.*" maxLength={160} value={name} onChange={e=>setName(e.target.value)}/></label>
      {!plan&&!aiFilters&&<label className="wb-field">报告模板<select className="wb-select" value={template} onChange={e=>setTemplate(e.target.value as Plan['template'])}>
        <option value="industry">行业情报简报</option><option value="social">社媒舆情洞察</option>
        <option value="commerce">电商市场研究</option><option value="custom">自定义研究报告</option>
      </select></label>}
      {!collection && source!=='monitor' && <label className="wb-field">关键词<input className="wb-input" readOnly={pinned||!!scope.retrievalPlan} maxLength={aiFilters?120:300} value={topic} onChange={e=>setTopic(e.target.value)}/></label>}
      {!collection && source==='stories' && !aiFilters && <>
        <label className="wb-field">来源组<input className="wb-input" placeholder="留空不限，AI 一手资讯填 ai-firsthand" maxLength={64} value={group} onChange={e=>setGroup(e.target.value)}/></label>
        <label className="wb-field">资讯排序<select className="wb-select" value={hot?'hot':'latest'} onChange={e=>setHot(e.target.value==='hot')}><option value="latest">最新</option><option value="hot">热点</option></select></label>
      </>}
    </div>
    <div className="auto-group-title">02 执行与取样</div>
    <div className="wb-grid-2">
      <label className="wb-field">运行频率<select className="wb-select" value={freq} onChange={e=>setFreq(e.target.value as Plan['cadence'])}>
        {Object.entries(cadence).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
      {freq==='custom_interval'&&<label className="wb-field">间隔分钟（启用时校验账户权益）
        <input type="number" className="wb-input" required min={60} max={43200} value={interval} onChange={e=>setIntervalMinutes(Number(e.target.value))}/></label>}
      <label className="wb-field">时区<input className="wb-input" list="schedule-zones" required value={zone} onChange={e=>setZone(e.target.value)}/></label>
      <datalist id="schedule-zones">{[...new Set([browserZone,'Asia/Shanghai','Asia/Tokyo','Asia/Singapore','America/New_York','America/Los_Angeles','Europe/London','Europe/Berlin','UTC'])].map(z=><option key={z} value={z}/>)}</datalist>
      {!collection && !pinned && <label className="wb-field">时间范围<select className="wb-select" value={mode} onChange={e=>setMode(e.target.value)}>
        <option value="rolling">滚动</option>{source!=='monitor' && <option value="fixed">固定</option>}<option value="period">上一周期</option>
        {source!=='monitor' && <><option value="recent_days">最近若干日（含当日，UTC）</option><option value="cumulative">从创建起累计</option></>}</select></label>}
      {mode==='recent_days' && !pinned && <label className="wb-field">天数<input type="number" required className="wb-input" min={1} max={3650} value={days} onChange={e=>setDays(Number(e.target.value))}/></label>}
      {mode==='rolling' && !pinned && !collection && <label className="wb-field">回溯小时<input type="number" className="wb-input" required min={1} max={8760} value={hours} onChange={e=>setHours(Number(e.target.value))}/></label>}
      {mode==='fixed' && !pinned && <>
        <label className="wb-field">起始（含时区）<input className="wb-input" required placeholder="2026-12-01T00:00:00+08:00" value={from} onChange={e=>setFrom(e.target.value)}/></label>
        <label className="wb-field">截止（含时区）<input className="wb-input" required placeholder="2026-12-08T00:00:00+08:00" value={to} onChange={e=>setTo(e.target.value)}/></label>
      </>}
    </div>
    <p>{freq==='daily'?'每天当地时间 08:00 执行。':freq==='custom_interval'?'按固定分钟间隔执行。':'按启用时的当地时间推算下一次。'}
      {zone!==browserZone && <button type="button" className="auth-link" onClick={()=>{setZone(browserZone);timing.reset();samples.reset();}}>使用本机时区 · {browserZone}</button>}</p>
    <div className="auto-group-title">03 预览与保存</div>
    <div style={row}>
      <button type="button" className={button} disabled={timing.isPending} onClick={()=>timing.mutate()}>预览执行时间</button>
      {!collection && !pinned && source!=='monitor' && ['rolling','fixed'].includes(mode) &&
        <button type="button" className={button} disabled={samples.isPending} onClick={()=>samples.mutate(undefined)}>预览当前资料</button>}
      <button className="ds-btn" disabled={busy}>{plan?'保存修改':'保存为暂停计划'}</button>
      <button type="button" className={button} disabled={busy} onClick={close}>取消</button>
    </div>
    <div ref={previewRef} className="auto-result">
    {timing.data&&<div className="service-config" role="status">
      <strong>{timing.data.preserved?'沿用当前排期':'假设现在启用'} · {zone}</strong>
      <ol className="auto-slots">{timing.data.times.map((time,i)=>{
        const window = timing.data!.windows[i];
        return <li key={time}><strong>{shortClock(time,zone)}</strong>
          {browserZone!==zone && <div>本机 · {shortClock(time,browserZone)}</div>}
          {timingCheckedAt > 0 && new Date(time).getTime() <= timingCheckedAt && <div>已到期，等待后台处理</div>}
          {!collection && !pinned && source!=='monitor' && <div>资料范围 · {local(window.from,zone)} 至 {local(window.to,zone)}</div>}
        </li>;
      })}</ol>
      <p>按准时触发估算。暂停期间不会执行。{!collection && !pinned && (mode==='fixed'?'固定起止时间，每次重新检索。迟到、下架或权限变化会改变结果。':'每次按当期时间范围重新检索。')}</p>
      {!collection && !pinned && source!=='monitor' &&
        <button type="button" className={button} disabled={samples.isPending} onClick={()=>samples.mutate(timing.data.windows[0])}>查看下次范围内已有资料</button>}
    </div>}
    {timing.error&&<div role="alert">{formatApiError(timing.error)}</div>}
    {samples.data && samples.variables && <p>下次范围内当前已收录的样本，执行前仍可能有新内容。</p>}
    {samples.isPending && '正在查找样本…'}
    {aiPreview.error && <p role="alert">{formatApiError(aiPreview.error)}</p>}
    {aiPreview.data && <div className="service-config"><strong>{aiPreview.data.count} 项 AI 事件</strong>
      <p>{aiPreview.data.note}</p>
      {aiPreview.data.samples.map(s=><p key={s.documentId}><a href={'/ai?event='+encodeURIComponent(s.documentId)} onClick={(e)=>{ if(!e.metaKey&&!e.ctrlKey&&!e.shiftKey){ e.preventDefault(); onNavigate('/ai?event='+encodeURIComponent(s.documentId)); } }}>{s.title}</a> · {s.sourceLabel} · {s.reason}</p>)}
    </div>}
    {preview.data && ['platforms','archive','reddit_pool'].includes(source) && <p>归档候选 {preview.data.archiveChannel.matchedThreads} 条 · {preview.data.archiveChannel.message || preview.data.archiveChannel.status}</p>}
    {stories && source==='stories' && <div>{stories.status==='unavailable'?'资料不可用':stories.eventCount+' 个事件 · '+stories.independentSourceCount+' 个来源'}
      {stories.samples.map(s=><p key={s.storyKey}>{s.title} · {s.sourceLabel} {s.publishedAt}</p>)}</div>}
    {pg && !['stories','archive'].includes(source) && <div>在线候选 {pg.matchedContentCount} 条{projectId?' · 其中项目匹配 '+(pg.projects.find(p=>p.projectId===projectId)?.matchedCount??0)+' 条':''}。最终结果以运行时权限和检索范围为准。
      {!projectId && pg.samples.map(s=><p key={s.id}>{s.title} · {s.sourceLabel}</p>)}</div>}
    </div>
    {(preview.error||create.error||update.error) && <div role="alert">{formatApiError(preview.error||create.error||update.error)}</div>}
  </form>;
}


const sourceNames: Record<string,string> = {
  stories:'资讯', project:'项目资料', monitor:'持续监测', platforms:'多平台', archive:'归档', pg_content:'在线资料',
};
const statusNames: Record<ScheduleStatus,string> = {
  all:'全部计划', running:'运行中', paused:'已暂停', mail:'自动邮件', attention:'需要检查',
};
const deliveryNames: Record<string,string> = {
  pending:'等待结果与权限检查', sending:'正在提交', accepted:'邮件服务已受理，送达待确认',
  revoked:'授权已撤回，未发送', address_changed:'邮箱验证已变更，请重新授权',
  template_changed:'邮件模板已更新，请重新预览并授权', expired:'任务已超过 24 小时，未发送',
  empty:'没有可用资料，未发送', stale:'最新引用超过 7 天，未发送', undated:'无法核实引用日期，未发送',
  unchanged:'没有新增引用，已跳过', duplicate:'已处理，未重复提交', canceled:'任务已取消',
  quota:'今日邮件额度已用完', plan_blocked:'当前权益不支持投递', disabled:'邮件服务未开启',
  access_denied:'报告不可用或无权导出', check_failed:'多次核查未通过，未发送',
  generation_failed:'报告未生成，未发送', failed:'邮件服务拒绝了本次投递',
  unknown:'投递结果未知，已停止自动重发',
};
const pageSize = 8;

function Center({search,onNavigate}:Props) {
  const params = new URLSearchParams(search);
  const sessionQ = useSessionQuery();
  const subQ = useSubscriptionQuery(sessionQ.data?.user?.userId);
  const planData = subQ.data;
  const [status,setStatus] = useState<ScheduleStatus>('all');
  const [query,setQuery] = useState('');
  const [q,setQ] = useState('');
  const [offset,setOffset] = useState(0);
  const list = useReportSchedulesQuery(undefined,true,{status,q,offset,limit:pageSize});
  const remove = useDeleteReportScheduleMutation();
  const run = useTriggerReportScheduleMutation();
  const update = useUpdateReportScheduleMutation();
  const [edit,setEdit] = useState<Plan|'new'|null>(['topic','source','monitorId','projectId','sourceGroup','savedQuery','studyId'].some(k=>params.has(k)) && !params.has('filterProjectId') ? 'new' : null);
  const focusId=params.get('planId') || params.get('editPlan') || '';
  const watch=useWatch(focusId);
  const [history,setHistory] = useState(focusId);
  const [editLinkDismissed,setEditLinkDismissed]=useState(!params.has('editPlan'));
  const resolvedEdit = edit ?? (!editLinkDismissed && watch.data?.focus && watch.data.focus.lastStatus !== 'project_removed' ? watch.data.focus : null);
  const [notice,setNotice] = useState('');
  const client = useQueryClient();
  const revoke = useMutation({
    mutationFn:(id:string)=>liveFetch('/reports/schedules/'+id+'/mail',{method:'DELETE'}),
    onSuccess:()=>{
      setNotice('已撤回自动邮件授权。已提交至邮件服务的邮件无法撤回。');
      setHistory('');
      void client.invalidateQueries({queryKey:['reportSchedules']});
    },
  });
  const filterProjectId = params.get('filterProjectId') || '';
  const allRows = focusId ? watch.data?.focus && !watch.error ? [watch.data.focus] : [] : list.data?.schedules ?? [];
  const rows = filterProjectId ? allRows.filter((p) => p.projectId === filterProjectId) : allRows;
  const empty = !focusId && !query && !q && !list.error && list.data?.counts.all===0;
  const focusPlan=(id:string)=>onNavigate(automationPath+'&planId='+encodeURIComponent(id));
  const total = list.data?.total ?? 0;
  const busy = revoke.isPending || update.isPending || remove.isPending || run.isPending;
  const error = list.error || update.error || run.error || revoke.error || remove.error;
  useEffect(()=>{
    const timer = window.setTimeout(()=>{
      setQ(query.trim());
      setOffset(0);
    },250);
    return ()=>window.clearTimeout(timer);
  },[query]);
  const clampedOffset = list.data && offset > 0 && offset >= list.data.total
    ? Math.max(0, Math.ceil(list.data.total / pageSize) - 1) * pageSize
    : offset;
  useEffect(() => {
    if (clampedOffset !== offset) setOffset(clampedOffset);
  }, [clampedOffset, offset]);
  function openEditor(value:Plan|'new') {
    setEditLinkDismissed(true);
    setEdit(value);
    setNotice('');
    window.scrollTo({top:0});
  }
  function toggle(plan:Plan) {
    if (!plan.enabled && !window.confirm('恢复后将按原配置执行，可能消耗额度。确认恢复？')) return;
    if (plan.enabled && plan.mailAuthorizedAt && !window.confirm('暂停会同时撤回自动邮件授权。确认暂停？')) return;
    update.mutate({id:plan.id,body:{enabled:!plan.enabled,ifRevision:plan.revision}},
      {onSuccess:()=>{setHistory('');setNotice(plan.name+(plan.enabled?' 已暂停':' 已恢复'));}});
  }
  function trigger(plan:Plan) {
    if (!window.confirm('立即执行「'+plan.name+'」一次？可能消耗采集或模型额度。本次不会自动发信。')) return;
    run.mutate(plan.id,{onSuccess:r=>{
      setHistory(plan.id);
      setNotice(r.runId?'已创建一次性运行，可在下方查看进度。':'本次未执行，请检查计划状态。');
    }});
  }
  function saved(p:Plan) {
    if(focusId && focusId!==p.id){focusPlan(p.id);return;}
    setNotice(p.name+' 已保存'+(!p.enabled?'，目前已暂停。':'。'));
    setEditLinkDismissed(true);
    setEdit(null);
    if (resolvedEdit==='new') {setQuery('');setQ('');setOffset(0);setStatus('all');}
    setHistory(p.id);
  }
  return <main className="ds-page management-page service-tools automation-page">
    <PageHeader
      title="自动化中心"
      description={<>安排报告、分析与采集，查看每次运行和邮件结果。<a href="/docs?guide=automation" onClick={(e)=>{ if(!e.metaKey&&!e.ctrlKey&&!e.shiftKey){ e.preventDefault(); onNavigate('/docs?guide=automation'); } }}>使用指南 ↗</a></>}
      actions={!resolvedEdit && <button disabled={busy} className="ds-btn" onClick={()=>openEditor('new')}><Plus size={15}/>新建周期报告</button>}
    />

    {planData && (planData.enabled.length >= planData.maxSchedules || Boolean(planData.features.email.reason)) && (
      <UpgradeNudgeBanner
        title={planData.enabled.length >= planData.maxSchedules ? `启用定时计划已达上限（${planData.enabled.length} / ${planData.maxSchedules}）` : '自动邮件配额已受限'}
        description={`当前方案为 ${planData.tier.toUpperCase()}（最短间隔 ${planData.minMinutes >= 60 ? `${Math.round(planData.minMinutes / 60)} 小时` : `${planData.minMinutes} 分钟`}）；升级 Pro 可扩展至 20 个并发计划、1 小时最短频率与每日 30 封自动邮件。`}
        onNavigate={onNavigate}
      />
    )}

    {resolvedEdit?<Editor key={resolvedEdit==='new'?'new':resolvedEdit.id} plan={resolvedEdit==='new'?undefined:resolvedEdit} params={params} onNavigate={onNavigate}
      close={()=>{setEditLinkDismissed(true); if(resolvedEdit==='new' && !focusId && params.toString()!=='tab=automation') onNavigate(automationPath); else setEdit(null);}} saved={saved}/>:<>
      {focusId ? <div className="auto-toolbar">
        <button className={button} onClick={()=>onNavigate(automationPath)}><ChevronLeft size={14}/>全部计划</button>
        {watch.isLoading?'正在读取计划…':watch.error?'计划不可见或已删除，请返回全部计划。':'计划追踪'}
      </div>:!empty && <>
      <WatchBoard watch={watch} open={focusPlan} mail={!!list.data?.counts.mail}/>
      <div className="auto-toolbar">
        <nav aria-label="按计划状态筛选">
          {(Object.keys(statusNames) as ScheduleStatus[]).map(key=>
            <button key={key} aria-pressed={key===status} onClick={()=>{setStatus(key);setOffset(0);setHistory('');}}>
              {statusNames[key]} <span>{list.data?.counts[key] ?? '–'}</span>
            </button>)}
        </nav>
        <label className="auto-search"><Search size={16}/><input type="search" aria-label="搜索计划"
          value={query} maxLength={300} placeholder="计划、主题或来源组" onChange={e=>setQuery(e.target.value)}/></label>
      </div>
      </>}
      {notice && <div role="status">{notice}</div>}
      {error && <div role="alert">{formatApiError(error)}</div>}
      {!focusId && (list.isLoading?'正在加载计划…':!list.error&&!rows.length&&<div className="service-form">
        {!empty ? <>
          <strong>没有符合条件的计划</strong>
          <button className={button} onClick={()=>{setQuery('');setQ('');setStatus('all');setOffset(0);}}>清除筛选</button>
        </>:<StartPlans navigate={onNavigate}/>}
      </div>)}
      <div className="auto-list">
        {rows.map(p=>{
          const report = !p.config.kind || p.config.kind==='report';
          const open = p.id===history;
          const detached = p.lastStatus==='project_removed';
          return <section className="auto-item" key={p.id} aria-label={p.name}>
            <div className="auto-head">
              <div>
                <h3>{p.name}<span className={p.enabled?'auto-state active':'auto-state'}>{p.enabled?'运行中':'已暂停'}</span></h3>
                <p>{report?'报告':p.config.kind==='collection'?'采集':'分析'} · {cadence[p.cadence]}
                  {p.cadence==='custom_interval' && ' '+p.intervalMinutes+' 分钟'} · {p.timezone}</p>
              </div>
              <div>
                <strong><Clock3 size={14}/>{p.enabled?p.retryAfter?'重试 '+local(p.retryAfter,p.timezone):'下次 '+local(p.nextRunAt,p.timezone):'已停止调度'}</strong>
                <p>{p.lastRunAt?'上次 '+local(p.lastRunAt,p.timezone):'尚未执行'} {p.lastStatus&&states[p.lastStatus]}</p>
              </div>
            </div>
            <div className="auto-scope">{p.config.aiFilters?'AI 发布日历':sourceNames[String(p.config.primarySource)] || (p.config.reuseStudyId?'研究快照':p.projectId?'项目资料':'资讯')}
              {p.config.topic?' · '+String(p.config.topic):''} · {p.config.atlasMode==='incremental'?'按新日期追加 · 仅站内':p.config.reuseStudyId?'固定快照 · 重复成文':p.config.windowMode==='fixed'?'固定日期':p.config.windowMode==='recent_days'?'最近 '+String(p.config.windowDays)+' 日':p.config.windowMode==='period'?'上一周期':p.config.windowMode==='cumulative'?'累计资料':'回溯 '+p.windowHours+' 小时'}</div>
            {p.lastError && <div role="alert">{p.lastError}
              {p.retryAfter && p.enabled && <p>原排期保留，系统将在 {local(p.retryAfter,p.timezone)} 后重试。可先核对来源与日期。</p>}
              {detached && <p>关联项目已移除，请重新选择资料创建计划。</p>}
            </div>}
            <div className="auto-actions">
              <button className={button} aria-expanded={open} onClick={()=>setHistory(open?'':p.id)}>
                {open?'收起历史':report?'运行与邮件':'运行历史'}</button>
              {!focusId && <button className={button} onClick={()=>focusPlan(p.id)}>追踪计划</button>}
              <button className={button} disabled={busy||detached} onClick={()=>openEditor(p)}><Pencil size={13}/>编辑与预览</button>
              <button className={button} disabled={busy||detached} onClick={()=>trigger(p)}>执行一次</button>
              <button className={button} disabled={busy||detached} onClick={()=>toggle(p)}>{p.enabled?'暂停':'恢复'}</button>
              <button className="ds-btn ds-btn--quiet" aria-label={'删除 '+p.name} disabled={busy} onClick={()=>{
                if(window.confirm('确定删除周期计划「'+p.name+'」？此操作无法撤销。'))
                  remove.mutate(p.id,{onSuccess:()=>focusId?onNavigate(automationPath):setNotice('已删除「'+p.name+'」')});
              }}><Trash2 size={15}/></button>
            </div>
            {report && <div className="auto-mail-state">
              {p.mailAuthorizedAt?<><MailCheck size={15}/>已授权自动邮件
                <button disabled={busy} onClick={()=>revoke.mutate(p.id)}>撤回授权</button></>:<><Mail size={15}/>未授权自动邮件</>}
              {p.lastDelivery && <span>最近运行 · {deliveryNames[p.lastDelivery]}</span>}
            </div>}
            {open && <History plan={p} onNavigate={onNavigate}/>}
          </section>;
        })}
      </div>
      {!focusId && total>pageSize && <nav className="auto-pagination" aria-label="计划分页">
        <button className={button} disabled={!clampedOffset} onClick={()=>setOffset(Math.max(0, clampedOffset-pageSize))}><ChevronLeft size={15}/>上一页</button>
        <span>{clampedOffset+1}–{Math.min(total,clampedOffset+pageSize)} / {total}</span>
        <button className={button} disabled={clampedOffset+pageSize>=total} onClick={()=>setOffset(clampedOffset+pageSize)}>下一页<ChevronRight size={15}/></button>
      </nav>}
    </>}
  </main>;
}


function History({plan,onNavigate}:Props & {plan:Plan}) {
  const runs = useReportRunsQuery({scheduleId:plan.id,limit:50});
  if (runs.error) return <div role="alert">{formatApiError(runs.error)}</div>;
  const canMail = !plan.config.kind || plan.config.kind==='report';
  return <div className="auto-history">
    <strong>运行时间线 · {plan.timezone}</strong>
    {!plan.enabled && <p>暂停期间不会定时执行。恢复后按新排期运行，自动邮件须单独授权。</p>}
    {canMail && !plan.mailAuthorizedAt && <p>如需自动投递，先启用计划，再打开当前版本报告的邮件预览。可以先执行一次获取样本。</p>}
    {runs.isLoading?'正在读取…':!runs.data?.runs.length?'暂无运行记录，可先执行一次检查资料范围。':null}
    {runs.data?.runs.map(r=><div key={r.id} className="auto-run" data-state={r.state}>
      <div style={row}>
        <strong>{local(r.createdAt,plan.timezone)}</strong>
        <span>{r.scheduleSlot?.includes(':manual:')?'手动':'定时'} · {r.errorCode==='research_no_usable_material'?'无可用资料':r.state==='failed'?'生成失败':r.stageLabel}</span>
        <button className={button} onClick={()=>onNavigate('/reports/runs/'+r.id)}>运行详情</button>
        {r.reportId && r.dataAccess==='available' && <button className={button} onClick={()=>onNavigate('/reports/'+r.reportId)}>阅读报告</button>}
      </div>
      {r.state==='failed' && <p>{r.errorCode==='research_no_usable_material'?'核对关键词和取样时间，预览当前资料后再试。':'请在运行详情检查失败阶段，修正后可执行一次验证。'}</p>}
      {r.deliveryStatus && <p>邮件 · {deliveryNames[r.deliveryStatus]}</p>}
      {r.reportId && r.dataAccess==='available' && canMail && <MailPreview key={r.id+plan.revision+plan.mailAuthorizedAt+plan.enabled}
        runId={r.id} plan={plan}/>}
    </div>)}
  </div>;
}

type Preview = {
  subject:string; text:string; to:string|null; quality:'ready'|'stale'|'empty'|'undated'; token:string; enabled:boolean;
  consentToken:string|null; authorized:boolean; currentRevision:boolean; templateVersion:number;
  quota:{remaining:number;limit:number;available:boolean;reason:string|null};
  record:null|{status:string;receipt:string|null;report_version:number;template_version:number;updated_at:string};
};
function MailPreview({runId,plan}:{runId:string;plan:Plan}) {
  const client = useQueryClient();
  const [confirmed,setConfirmed] = useState(false);
  const path = '/reports/runs/'+runId+'/mail';
  const preview = useMutation({mutationFn:()=>liveFetch<Preview>(path)});
  const data = preview.data;
  const action = useMutation({
    mutationFn:(kind:'once'|'future')=>kind==='once'
      ?liveFetch(path,{method:'POST',body:JSON.stringify({confirm:data?.token})})
      :liveFetch('/reports/schedules/'+plan.id+'/mail',{method:'POST',body:JSON.stringify({runId,confirm:data?.consentToken})}),
    onSuccess:(_,kind)=>{
      setConfirmed(false);
      if(kind==='once') preview.mutate(undefined);
      void client.invalidateQueries({queryKey:['reportSchedules']});
      void client.invalidateQueries({queryKey:['reportRuns']});
      void client.invalidateQueries({queryKey:['subscription']});
    },
  });
  return <div className="auto-mail">
    <button className={button} disabled={preview.isPending || action.isPending} onClick={()=>{
      action.reset();
      setConfirmed(false);
      if(data)preview.reset();else preview.mutate(undefined);
    }}><Mail size={14}/>{data?'关闭邮件预览':'邮件预览与授权'}</button>
    {preview.isPending && <p>正在核对报告和收件地址…</p>}
    {(preview.error || action.error) && <div role="alert">{formatApiError(preview.error||action.error)}</div>}
    {data && <div className="auto-envelope">
      <article>
        <p>本地预览 · 模板 v{data.templateVersion}</p>
        <h3>{data.subject}</h3>
        <div style={{whiteSpace:'pre-wrap'}}>{data.text}</div>
      </article>
      <aside>
        <strong>{data.to?'本人已验证邮箱':'未验证邮箱'}</strong>
        {data.to && <div>{data.to}</div>}
        <p>{data.quality==='ready'?'最近 7 天内有引用':deliveryNames[data.quality]}</p>
        <p>今日邮件剩余 {data.quota.remaining} / {data.quota.limit} 次，按提交次数计。</p>
        {data.record && <div role="status">报告 v{data.record.report_version} · 模板 v{data.record.template_version}
          <br/>{deliveryNames[data.record.status]}<br/>{local(data.record.updated_at,plan.timezone)}
          {data.record.receipt && <div>回执 {data.record.receipt}</div>}</div>}
        {!data.enabled?<p>未开启邮件服务，仅可预览。</p>:!data.to?<p>请先验证本人邮箱。</p>:<>
          {data.quota.reason && <p>{data.quota.reason}</p>}
          {!data.record && data.quality==='ready' && <button className={button} disabled={action.isPending || !data.quota.available}
            onClick={()=>{if(window.confirm('仅将本次摘要发送至 '+data.to+'？')) action.mutate('once');}}>仅发送本次</button>}
          {data.authorized?<p><Check size={14}/> 后续定时运行已授权，可在计划上撤回。</p>:
            !data.currentRevision?<p>请用当前版本计划生成的报告授权。</p>:
            !plan.enabled?<p>启用计划后可授权自动邮件。</p>:
            data.consentToken && !!data.quota.limit && <div className="auto-consent">
              <strong>后续定时邮件</strong>
              <p>只发送有新增引用且资料未过期的摘要。手动运行和本次预览不会自动发送。可随时撤回，暂停或修改计划也会撤回授权。</p>
              <label><input type="checkbox" checked={confirmed} disabled={action.isPending}
                onChange={e=>setConfirmed(e.target.checked)}/> 我同意「{plan.name}」将后续摘要发送至 {data.to}</label>
              <button className="ds-btn" disabled={!confirmed || action.isPending}
                onClick={()=>action.mutate('future')}>授权自动邮件</button>
            </div>}
        </>}
      </aside>
    </div>}
  </div>;
}
