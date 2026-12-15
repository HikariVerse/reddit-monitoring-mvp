import {useState} from 'react';
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query';
import {liveFetch} from '../api/client';
import {formatApiError,isMfaRequiredError} from '../api/hooks';
import {InlineMfaStepUp} from './InlineMfaStepUp';
import type {UserAccountDto} from '../contracts/api';
import '../styles/service-tools.css';

type Limits = {dailyReports:number;maxSchedules:number;minMinutes:number}
function duration(minutes:number){
  return minutes%60===0?minutes/60+' 小时':minutes+' 分钟'
}
interface Plan {
  catalog?:{tier:string;limits:Limits}[];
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
  const source=(key:string)=>p.sources[key]==='plan'?p.tier.toUpperCase():p.sources[key]==='exception'?'个人例外':p.sources[key].replace('group/','组 · ');
  return <section className="ds-card account-usage">
    <header><strong>{admin?'成员订阅':'我的订阅'} · {p.tier.toUpperCase()}</strong>
      <span>{labels[p.status]} {p.endRequested&&p.status!=='expired'?' · 到期结束':''}</span>
      {!admin&&<a href="/docs?guide=quota">权益说明 ↗</a>}</header>
    <p>{p.status==='expired'?'原套餐已于 '+date(p.expiresAt!)+' 到期，当前使用免费权益':p.expiresAt?'期限至 '+date(p.expiresAt):'长期有效'} · 手工管理，无自动扣款</p>
    <div className="account-meters">
      {([['今日研究任务',p.reportsUsed,p.dailyReports,'dailyReports',date(p.resetsAt)+' 重置'],
        ['启用计划',p.enabled.length,p.maxSchedules,'maxSchedules','最短间隔 '+duration(p.minMinutes)+' · '+source('minMinutes')]] as const)
        .map(([label,used,limit,key,note])=><div key={key}>
          <div>{label}<b>{used} / {limit}</b></div>
          <meter aria-label={label} min={0} max={Math.max(1,limit)} value={Math.min(used,limit)}/>
          <small>{used>limit?'超出 '+(used-limit):'剩余 '+(limit-used)} · {source(key)} {note}</small>
        </div>)}
    </div>
    <div>
      {p.groups.map(g=><span key={g.name}>组 · {g.name} 有效至 {date(g.expiresAt)}</span>)}
      {p.exception && <span>个人例外有效至 {date(p.exception.expiresAt)}</span>}
    </div>
    {p.catalog&&<details className="plan-compare"><summary>比较套餐基础权益</summary>
      <table><thead><tr><th>套餐</th><th>每日任务</th><th>启用计划</th><th>最短间隔</th></tr></thead>
      <tbody>{p.catalog.map(({tier,limits})=><tr key={tier}><th>{tier.toUpperCase()}</th>
        <td>{limits.dailyReports}</td><td>{limits.maxSchedules}</td><td>{duration(limits.minMinutes)}</td></tr>)}</tbody></table>
      <p>有效用户组按较高额度、较短间隔合并，个人例外优先。调整请联系管理员。采集和来源权限单独计算。</p>
    </details>}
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
  const groups=useQuery({queryKey:['subscription-groups'],enabled:grouping,
    queryFn:()=>liveFetch<{groups:{name:string;members:number;limits:Partial<Limits>}[]}>('/access/subscription-groups')});
  return <div className="subscription-admin" style={{marginBottom:12}}>
    <details>
      <summary style={{cursor:'pointer'}}>订阅与分组 · 已选 {ids.length} 人</summary>
      <form style={{display:'grid',gap:9,marginTop:12,fontSize:12}} onSubmit={e=>{
        e.preventDefault();
        if ((ids.length>1 || ['cancel','activate','trial','clear','leave'].includes(action)) &&
          !window.confirm('确认为 '+ids.length+' 人'+actions[action as keyof typeof actions]+'？修改后将按新权益执行任务。')) return;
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
        {grouping && <>
          <input name="group" aria-label="用户组名称" list="existing-groups" placeholder="选择现有组或输入组名" required maxLength={64}/>
          <datalist id="existing-groups">{groups.data?.groups.map(g=><option key={g.name} value={g.name}>{g.members} 人</option>)}</datalist>
          {groups.isError&&<span role="alert">{formatApiError(groups.error)}</span>}
          {!!groups.data?.groups.length&&<details><summary>已有用户组与有效成员数</summary>
            {groups.data.groups.map(({name,members,limits})=><p key={name}>{name} · {members} 人
              {limits.dailyReports!==undefined&&' · 每日任务 '+limits.dailyReports}
              {limits.maxSchedules!==undefined&&' · 启用计划 '+limits.maxSchedules}
              {limits.minMinutes!==undefined&&' · 间隔 '+duration(limits.minMinutes)}</p>)}
          </details>}
        </>}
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
