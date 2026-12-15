import {useState} from 'react';
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query';
import {liveFetch} from '../api/client';
import {formatApiError,isMfaRequiredError} from '../api/hooks';
import {InlineMfaStepUp} from './InlineMfaStepUp';
import type {UserAccountDto} from '../contracts/api';

interface Plan {
  tier:string; status:string; expiresAt:string|null; endRequested:boolean;
  reportsUsed:number; dailyReports:number; resetsAt:string; enabled:string[]; maxSchedules:number; minMinutes:number;
  sources:Record<string,string>; groups:{name:string;expiresAt:string}[]; exception:{expiresAt:string}|null;
}
const date=(value:string)=>new Date(value).toLocaleString();
const labels:Record<string,string>={active:'生效中',trialing:'试用中',expired:'已到期',canceled:'已终止'};
export function Subscription({userId,admin=false}:{userId:string;admin?:boolean}){
  const query=useQuery({queryKey:['subscription',userId,admin],queryFn:()=>liveFetch<Plan>(admin?'/access/subscriptions/'+userId:'/access/subscription'),refetchInterval:60000});
  const p=query.data;
  if(query.error) return <div role="alert">{formatApiError(query.error)}</div>;
  if(!p) return <span>读取订阅中…</span>;
  const source=(key:string)=>p.sources[key]==='plan'?p.tier:p.sources[key]==='exception'?'个人例外':p.sources[key].replace('group/','组 · ');
  return <section className="ds-card" style={{marginBottom:12}}>
    <div className="ds-card-bd" style={{display:'grid',gap:9,fontSize:12}}>
      <strong>{admin?'成员订阅':'我的订阅'} · {p.tier.toUpperCase()}　{labels[p.status]} {p.endRequested?' · 到期结束':''}</strong>
      <div>{p.expiresAt?'期限至 '+date(p.expiresAt):'长期有效'} · 手工管理，无自动扣款</div>
      <div>今日研究任务 {p.reportsUsed} / {p.dailyReports}（{source('dailyReports')}） · 剩余 {Math.max(0,p.dailyReports-p.reportsUsed)} · {date(p.resetsAt)} 重置</div>
      <div>启用计划 {p.enabled.length} / {p.maxSchedules}（{source('maxSchedules')}） · 最短间隔 {p.minMinutes} 分钟（{source('minMinutes')}）</div>
      {p.groups.map(g=><span key={g.name}>组 · {g.name} 有效至 {date(g.expiresAt)}</span>)}
      {p.exception && <span>个人例外有效至 {date(p.exception.expiresAt)}</span>}
    </div>
  </section>;
}

const actions={renew:'续期 Pro',activate:'重新开通 Pro',trial:'赠送 Pro 试用',end:'标记到期结束',cancel:'立即转 Free',join:'加入或创建组',leave:'移出组',exception:'设置限时例外',clear:'清除例外'};
export function SubscriptionAdmin({users,owner}:{users:UserAccountDto[];owner:boolean}){
  const [ids,setIds]=useState<string[]>([]);
  const [action,setAction]=useState(owner?'renew':'join');
  const cache=useQueryClient();
  const change=useMutation({
    mutationFn:(body:string)=>liveFetch<{changed:number}>('/access/subscriptions',{method:'POST',body}),
    onSuccess:()=>cache.invalidateQueries(),
  });
  const grouping=['join','leave'].includes(action);
  return <div style={{marginBottom:12}}>
    <details>
      <summary style={{cursor:'pointer'}}>订阅与分组 · 已选 {ids.length} 人</summary>
      <form style={{display:'grid',gap:9,marginTop:12,fontSize:12}} onSubmit={e=>{
        e.preventDefault();
        const data=new FormData(e.currentTarget);
        const limits=Object.fromEntries(['dailyReports','maxSchedules','minMinutes'].filter(k=>data.get(k)).map(k=>[k,Number(data.get(k))]));
        change.mutate(JSON.stringify({ids,action,days:Number(data.get('days'))||undefined,group:data.get('group')||undefined,
          limits:Object.keys(limits).length?limits:undefined,note:data.get('note')}));
      }}>
        <div style={{maxHeight:145,overflow:'auto'}}>
          {users.filter(u=>u.status==='active' && (owner || u.role==='viewer')).map(u=><label key={u.id} style={{display:'block',overflowWrap:'anywhere'}}>
            <input type="checkbox" checked={ids.includes(u.id)} onChange={e=>setIds(e.target.checked?[...ids,u.id]:ids.filter(id=>id!==u.id))}/> {u.email}
          </label>)}
        </div>
        {ids.length===1 && <Subscription admin userId={ids[0]}/>}
        <select className="wb-select" aria-label="管理方式" value={action} onChange={e=>{setAction(e.target.value);change.reset()}}>
          {Object.entries(actions).filter(([key])=>owner || ['join','leave','exception','clear'].includes(key)).map(([value,label])=><option key={value} value={value}>{label}</option>)}
        </select>
        {['renew','trial','activate','join','exception'].includes(action) && <label>有效天数 <input name="days" type="number" required min={1} max={3650} defaultValue={30}/></label>}
        {['trial','activate'].includes(action) && <span>从现在起计算，替换当前期限，包括长期套餐。</span>}
        {grouping && <input name="group" placeholder="用户组名称" required maxLength={64}/>}
        {['join','exception'].includes(action) && <>
          <span>{grouping?'已有组留空沿用原额度，新组至少填写一项。多组取最高额度、最短间隔。':'填写项覆盖套餐与用户组，留空项继承。'}</span>
          <label>每日研究任务 <input name="dailyReports" type="number" min={0} max={5000}/></label>
          <label>启用计划上限 <input name="maxSchedules" type="number" min={0} max={500}/></label>
          <label>最短间隔（分钟） <input name="minMinutes" type="number" min={60} max={1440}/></label>
        </>}
        <input name="note" maxLength={300} placeholder="管理备注（可选）"/>
        <button type="submit" className="ds-btn" disabled={!ids.length||change.isPending}>为 {ids.length} 人{actions[action as keyof typeof actions]}</button>
      </form>
      {change.isSuccess && <p role="status">已更新 {change.data.changed} 人</p>}
      {change.isError && (isMfaRequiredError(change.error)?<InlineMfaStepUp onVerified={()=>change.mutate(change.variables)}/>:<p role="alert">{formatApiError(change.error)}</p>)}
    </details>
  </div>;
}
