import {useState} from 'react';
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query';
import {liveFetch} from '../api/client';
import {formatApiError,isMfaRequiredError} from '../api/hooks';
import type {UserAccountDto} from '../contracts/api';
import {InlineMfaStepUp} from './InlineMfaStepUp';
import {Subscription} from './Subscription';
import {date,describe,fields,keys,type Limits} from '../lib/subscription';

type Template={name:string;limits:Partial<Limits>;revision:number};
type Change={id:string;actor:string;createdAt:string;action:string;target:string;type:string;meta:{
  action:string;note?:string;limits?:Partial<Limits>;previousLimits?:Partial<Limits>;groups?:string[];
  group?:string;expiry?:string;days?:number;previousExpiry?:string;
}};
interface AdminData {
  groups:(Template & {ids:string[]})[];
  plans:Template[];
  pending:{id:string;requestedAt:string}[];
  history:Change[];
}
const actions:Record<string,string>={
  renew:'续期 Pro',activate:'开通 Pro',trial:'赠送 Pro 试用',end:'标记到期结束',cancel:'立即转 Free',
  dismiss:'关闭申请',join:'加入用户组',leave:'移出用户组',exception:'设置限时例外',clear:'清除例外',
};
const preferences:Record<string,string>={request:'提交 Pro 申请',withdraw:'撤回申请',end:'标记到期结束'};
const toggle=(ids:string[],id:string)=>ids.includes(id)?ids.filter(v=>v!==id):[...ids,id];

function LimitsEditor({limits,required=false}:{limits?:Partial<Limits>;required?:boolean}) {
  return <div className="plan-editor">{keys.map(key=>{
    const [name,min,max]=fields[key];
    return <label key={key}>{name}<input name={key} type="number" min={min} max={max}
      required={required} defaultValue={limits?.[key]} placeholder={required?'必填':'继承'}/></label>;
  })}</div>;
}

function getLimits(data:FormData) {
  const entries=keys.filter(k=>data.get(k)).map(k=>[k,Number(data.get(k))]);
  return entries.length?Object.fromEntries(entries):undefined;
}

function TemplateEditor({data}:{data:AdminData}) {
  const templates=[...data.plans.map(p=>({...p,target:'plan'})),...data.groups.map(g=>({...g,target:'group'}))];
  const [selected,setSelected]=useState('plan/free');
  const current=templates.find(t=>t.target+'/'+t.name===selected);
  const cache=useQueryClient();
  const change=useMutation({
    mutationFn:(body:string)=>liveFetch('/access/subscription-template',{method:'PATCH',body}),
    onSuccess:()=>cache.invalidateQueries(),
  });
  return <details className="plan-compare">
    <summary>调整套餐与用户组额度</summary>
    <form onSubmit={event=>{
      event.preventDefault();
      if (!current) return;
      const form=new FormData(event.currentTarget);
      const limits=getLimits(form);
      if(!limits) return window.alert('请至少填写一项额度');
      if(!window.confirm('修改 '+current.name+' 将影响所有使用该模板的账户，确认保存？')) return;
      change.mutate(JSON.stringify({target:current.target,name:current.name,revision:current.revision,limits,note:form.get('note')}));
    }}>
      <select aria-label="额度模板" value={selected} onChange={e=>{setSelected(e.target.value);change.reset()}}>
        {templates.map(t=><option key={t.target+'/'+t.name} value={t.target+'/'+t.name}>{t.target==='plan'?'套餐':'组'} · {t.name}</option>)}
      </select>
      {current&&<>
        <small>{current.target==='plan'?'基础套餐填 0 将停用对应功能，生效中的组仍可提高额度。':'留空即移除该项组额度，按套餐和其他组计算。'} 来源、权限和预算不变。</small>
        <LimitsEditor key={selected+'/'+current.revision} limits={current.limits} required={current.target==='plan'}/>
        <input name="note" required maxLength={300} aria-label="变更原因" placeholder="变更原因（必填）"/>
        <button className="ds-btn" disabled={change.isPending}>保存模板</button>
      </>}
    </form>
    {change.isSuccess && <p role="status">已保存模板</p>}
    {change.isError && (isMfaRequiredError(change.error)?<InlineMfaStepUp onVerified={()=>change.mutate(change.variables)}/>:<p role="alert">{formatApiError(change.error)}</p>)}
  </details>;
}

function History({history,users}:{history:Change[];users:UserAccountDto[]}) {
  return <details className="plan-compare"><summary>最近变更记录 · {history.length}</summary>
    <div className="plan-list">{history.map(({id,actor,target,createdAt,type,meta:m,action})=>{
      const name=type==='app_user'?users.find(u=>u.id===target)?.email??target:target;
      const verb=action==='subscription.template'?'修改模板':action==='subscription.preference'?preferences[m.action]:actions[m.action];
      return <div key={id}><b>{verb} · {name}</b> {m.days&&m.days+' 天'} {m.groups?.join('、')??m.group}
        {m.previousLimits&&<div>原额度 · {describe(m.previousLimits)}</div>}
        {m.limits&&<div>新额度 · {describe(m.limits)}</div>}
        {m.previousExpiry&&<div>原期限 · {date(m.previousExpiry)}</div>}
        {m.expiry&&<div>变更后期限 · {date(m.expiry)}</div>}
        <small>{date(createdAt)} · {actor??'已删除账号'} {m.note&&' · '+m.note}</small>
      </div>;
    })}</div>
  </details>;
}

export function SubscriptionAdmin({users,owner}:{users:UserAccountDto[];owner:boolean}) {
  const [open,setOpen]=useState(false);
  const [ids,setIds]=useState<string[]>([]);
  const [action,setAction]=useState(owner?'renew':'join');
  const [names,setNames]=useState<string[]>([]);
  const [search,setSearch]=useState('');
  const [filter,setFilter]=useState('');
  const [create,setCreate]=useState(false);
  const cache=useQueryClient();
  const change=useMutation({
    mutationFn:(body:string)=>liveFetch<{changed:number}>('/access/subscriptions',{method:'POST',body}),
    onSuccess:()=>cache.invalidateQueries(),
  });
  const query=useQuery({queryKey:['subscription-admin',owner],queryFn:()=>liveFetch<AdminData>('/access/subscription-admin')});
  const data=query.data;
  const grouping=['join','leave'].includes(action);
  const creating=create && action==='join';
  const candidates=users.filter(u=>u.status==='active' && (owner || u.role==='viewer'));
  const visible=candidates.filter(u=>u.email.toLowerCase().includes(search.toLowerCase()) &&
    (!filter || data?.groups.find(g=>g.name===filter)?.ids.includes(u.id)));
  const setSelection=(next:string[])=>{setIds(next);change.reset()};
  return <div className="subscription-admin">
    <details onToggle={e=>setOpen(e.currentTarget.open)}>
      <summary>订阅与分组 · 已选 {ids.length} 人 {!!data?.pending.length&&' · 待处理申请 '+data.pending.length}</summary>
      {query.error&&<p role="alert">{formatApiError(query.error)}</p>}
      {open && <>
        {data?.pending.map(r=><button type="button" className="ds-btn" key={r.id} onClick={()=>{
          setSelection([r.id]);setAction('renew');setFilter('');setSearch('');
        }}>处理申请 · {users.find(u=>u.id===r.id)?.email} · {date(r.requestedAt)}</button>)}
        <form onSubmit={event=>{
          event.preventDefault();
          const form=new FormData(event.currentTarget);
          const limits=getLimits(form);
          if((creating||action==='exception')&&!limits) return window.alert('请至少填写一项额度');
          if(!window.confirm('为 '+ids.length+' 人'+actions[action]+(grouping&&!creating?' · '+names.join('、'):'')+'？修改后按新权益执行任务。')) return;
          change.mutate(JSON.stringify({ids,action,days:Number(form.get('days'))||undefined,
            group:form.get('group')||undefined,groups:grouping&&!creating?names:undefined,limits,note:form.get('note')}));
        }}>
          <div className="plan-editor">
            <input type="search" aria-label="按邮箱查找" placeholder="按邮箱查找" value={search} onChange={e=>setSearch(e.target.value)}/>
            <select aria-label="按用户组筛选" value={filter} onChange={e=>setFilter(e.target.value)}>
              <option value="">所有用户组</option>
              {data?.groups.map(g=><option key={g.name} value={g.name}>{g.name} · {g.ids.length} 人</option>)}
            </select>
          </div>
          <div className="plan-actions">
            <button type="button" className="ds-btn" disabled={!visible.length||visible.length>100} onClick={()=>setSelection(visible.map(u=>u.id))}>选择筛选结果（{visible.length}）</button>
            <button type="button" className="ds-btn ds-btn--ghost" onClick={()=>setSelection([])}>清空选择</button>
          </div>
          <div className="plan-list">{visible.map(u=><label key={u.id}>
            <input type="checkbox" checked={ids.includes(u.id)} disabled={ids.length>=100 && !ids.includes(u.id)}
              onChange={()=>setSelection(toggle(ids,u.id))}/> {u.email} · {u.planTier.toUpperCase()}
            <small> {data?.groups.filter(g=>g.ids.includes(u.id)).map(g=>g.name).join('、')}</small>
          </label>)}</div>
          {!!ids.length&&<small>已选 · {users.filter(u=>ids.includes(u.id)).map(u=>u.email).join('、')}</small>}
          {ids.length===1&&<Subscription admin userId={ids[0]}/>}
          <select aria-label="管理方式" value={action} onChange={e=>{setAction(e.target.value);change.reset();setNames([]);setCreate(false)}}>
            {Object.entries(actions).filter(([key])=>owner || ['join','leave','exception','clear'].includes(key))
              .map(([value,label])=><option key={value} value={value}>{label}</option>)}
          </select>
          {['renew','trial','activate','join','exception'].includes(action)&&<label>有效天数 <input name="days" type="number" required min={1} max={3650} defaultValue={30}/></label>}
          {action==='renew'&&<small>未到期从当前截止日期顺延，已到期或 Free 从现在起算。</small>}
          {['trial','activate'].includes(action)&&<small>从现在起计算，替换当前期限，包括长期套餐。</small>}
          {action==='dismiss'&&<small>仅关闭待处理申请，保留现有套餐与期限。</small>}
          {action==='join'&&<label><input type="checkbox" checked={create} onChange={e=>setCreate(e.target.checked)}/> 创建新组并加入</label>}
          {creating&&<input name="group" aria-label="用户组名称" placeholder="输入新组名" required maxLength={64}/>}
          {grouping&&!creating&&<>
            <small>最多选择 20 个组。加入时保留已有的较长期限。</small>
            <div className="plan-list">{data?.groups.map(g=><label key={g.name}>
              <input type="checkbox" checked={names.includes(g.name)} disabled={names.length>=20&&!names.includes(g.name)}
                onChange={()=>setNames(toggle(names,g.name))}/> {g.name} · {g.ids.length} 人<br/><small>{describe(g.limits)}</small>
            </label>)}
            {!data?.groups.length&&'暂无用户组'}</div>
          </>}
          {(creating||action==='exception')&&<>
            <small>{creating?'组只提高额度、缩短间隔。':'将替换原有个人例外，留空项继承。填 0 可停用对应功能。'} 权限与系统预算不变。</small>
            <LimitsEditor key={action}/>
          </>}
          <input name="note" maxLength={300} aria-label="管理备注" placeholder="管理备注（可选）"/>
          <button type="submit" className="ds-btn" disabled={!ids.length||change.isPending||(grouping&&!creating&&!names.length)}>
            为 {ids.length} 人{actions[action]}
          </button>
        </form>
        {change.isSuccess&&<p role="status">已更新 {change.data.changed} 人</p>}
        {change.isError&&(isMfaRequiredError(change.error)?<InlineMfaStepUp onVerified={()=>change.mutate(change.variables)}/>:<p role="alert">{formatApiError(change.error)}</p>)}
        {owner&&data&&<TemplateEditor data={data}/>}
        {data&&<History history={data.history} users={users}/>}
      </>}
    </details>
  </div>;
}
