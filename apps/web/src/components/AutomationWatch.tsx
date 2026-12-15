import {Activity, ArrowUpRight, CalendarClock, CalendarDays, CircleCheck, Clock3, Globe2, Newspaper, Radio, RefreshCw} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { liveFetch } from '../api/client';
import type { ReportScheduleDto } from '../api/reports';

export const automationPath='/settings?tab=automation';
const scenarios=[
  {title:'每日行业简报',hint:'跟进指定主题的最新资讯，按新近程度排列。',clock:'每天 08:00',window:'近 24 小时',icon:Newspaper,path:'source=stories&scenario=digest'},
  {title:'一周热点回顾',hint:'汇总一周内的热门报道，回看集中讨论的事件。',clock:'每周',window:'上一周期',icon:Globe2,path:'source=stories&scenario=weekly&storyView=hot'},
  {title:'AI 发布日历',hint:'跟踪模型发布与弃用消息，核对事件日期和来源。',clock:'每天 08:00',window:'近 7 个日历日',icon:CalendarDays,path:'source=ai_events&scenario=calendar'},
];
export function StartPlans({navigate}:{navigate:(path:string)=>void}) {
  return <section className="auto-start">
    <h3>选择一份简报作为起点</h3>
    <p>先预览时间与已有资料。新计划保存为暂停状态，启用后才会执行。</p>
    <div className="auto-scenarios">{scenarios.map(({title,hint,clock,window,icon:Icon,path})=>
      <button key={title} type="button" onClick={()=>navigate(automationPath+'&'+path)}>
        <span><Icon size={21}/><ArrowUpRight size={17}/></span>
        <strong>{title}</strong><span>{hint}</span><small><Clock3 size={13}/>{clock} · {window}</small>
      </button>)}</div>
    <div className="auto-how"><span><CircleCheck size={16}/>选资料和频率</span><span><CalendarClock size={16}/>核对未来三次排期</span>
      <span><Radio size={16}/>启用后追踪运行</span></div>
    <p>已有研究？在研究详情选择周期报告，可以固定原样本，或按原条件重新取样。</p>
  </section>;
}

type Upcoming={id:string;name:string;timezone:string;due:string;retry:boolean;late:boolean};
type Watch={upcoming:Upcoming[];running:number;waiting:number;focus:ReportScheduleDto|null};
type Pulse={lastSuccess:string|null;fresh:boolean};
export function useWatch(id:string) {
  return useQuery({queryKey:['reportSchedules','watch',id],refetchInterval:30_000,retry:false,gcTime:0,
    queryFn:()=>liveFetch<Watch>('/reports/schedules/watch'+(id?'?planId='+encodeURIComponent(id):''))});
}

export const browserZone=Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
export function shortClock(date:string,timeZone:string) {
  try {
    return new Intl.DateTimeFormat('zh-CN',{timeZone,month:'short',day:'numeric',weekday:'short',hour:'2-digit',minute:'2-digit',
      hourCycle:'h23',timeZoneName:'shortOffset'}).format(new Date(date));
  } catch {return date;}
}
export function WatchBoard({watch,open,mail}:{watch:ReturnType<typeof useWatch>; open:(id:string)=>void;mail:boolean}){
  const health=useQuery({queryKey:['reportSchedulerHealth'],refetchInterval:30_000,
    queryFn:()=>liveFetch<{schedules:Pulse;delivery:Pulse}>('/reports/schedules/health')});
  const {schedules,delivery}=health.data??{};
  const active=!!watch.data?.running;
  const alert=(active && !schedules?.fresh) || (mail && !delivery?.fresh);
  const pulse=(entry?:Pulse)=>entry?.lastSuccess?new Date(entry.lastSuccess).toLocaleString('zh-CN'):'尚无检查记录';
  return <section className="auto-board">
    <header><h3><Activity size={17}/>{active?'接下来执行':'后台调度'}</h3>
      <button className="auth-link" disabled={watch.isFetching || health.isFetching} onClick={()=>{void watch.refetch();void health.refetch();}}>
        <RefreshCw size={13}/>刷新状态</button></header>
    {watch.error ? <p>暂时无法读取排期，请刷新后重试。</p> : active && <div className="auto-upcoming">
      {watch.data?.upcoming.map(p=><button key={p.id} onClick={()=>open(p.id)}>
        <span data-waiting={p.late||p.retry}>{p.retry?'重试':p.late?'等待执行':'定时'} · {shortClock(p.due,p.timezone)}</span>
        <strong>{p.name}</strong><small>{p.timezone}</small>
      </button>)}
    </div>}
    <details className="auto-health" data-alert={!!alert}>
      <summary>{health.error?'无法确认后台状态':!health.data?'正在检查后台':alert?'后台检查可能延迟':active?'调度在线':'暂无启用的计划'}
        {watch.data?.waiting?' · '+watch.data.waiting+' 项已到时间':''} <span>查看诊断</span></summary>
      <p>调度检查 · {pulse(schedules)}　邮件检查 · {pulse(delivery)}（本机时间）</p>
      <p>自动化由 API 后台运行，关闭浏览器也可执行。检查延迟时，请联系管理员确认服务持续运行。恢复后会处理保留的到期任务，不逐次补跑停机期间的所有周期。</p>
      <p>邮件检查仅代表后台扫描，实际投递结果在每次运行的邮件记录中。</p>
    </details>
  </section>;
}
