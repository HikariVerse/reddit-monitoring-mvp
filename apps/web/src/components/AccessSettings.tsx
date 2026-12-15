import {useEffect, useRef, useState} from 'react';
import {useQuery, useQueryClient} from '@tanstack/react-query';
import {Check, Copy, Key, Mail, Trash2} from 'lucide-react';
import {apiClient} from '../api/client';
import {formatApiError, useSourcesQuery} from '../api/hooks';
import type {Actor, MachineScope, UserAccountDto} from '../contracts/api';
import {useI18n} from '../i18n/translations';
import {isRedditArchiveSource} from '../lib/collectionLimits';
import {useAccessAction} from './useAccessAction';
import './access-settings.css';

function Secret({value,hide}:{value:string;hide:()=>void}) {
  const {t}=useI18n();
  const el=useRef<HTMLElement>(null);
  const [state,setState]=useState<'copying'|'copied'|'failed'>();
  useEffect(()=>{
    el.current?.scrollIntoView({block:'nearest'});
    window.addEventListener('pagehide',hide);
    return ()=>window.removeEventListener('pagehide',hide);
  },[hide]);
  async function copy() {
    setState('copying');
    try {
      await navigator.clipboard.writeText(value);
      setState('copied');
    } catch {
      setState('failed');
      if (el.current) window.getSelection()?.selectAllChildren(el.current);
    }
  }
  return <div className="wb-alert wb-alert--warn access-secret">
    <b>{t('Save now. This value disappears when you leave or refresh.','仅展示一次。请立即保存，离开或刷新页面后无法找回。')}</b>
    <code ref={el} tabIndex={0}>{value}</code>
    <div className="access-row">
      <button type="button" className="ds-btn" disabled={state==='copying'} onClick={()=>void copy()}>
        {state==='copied'?<Check size={14}/>:<Copy size={14}/>}{state==='copied'?t('Copied','已复制'):t('Copy','复制')}
      </button>
      <button type="button" className="ds-btn ds-btn--ghost" onClick={hide}>{t('Saved, hide','已保存，隐藏明文')}</button>
    </div>
    {state==='failed' && <span role="alert">{t('Clipboard unavailable. Select and copy the value manually.','复制失败，请选中上方明文手动复制。')}</span>}
  </div>;
}

export function Invitations({actor,emailRequired}:{actor:Actor;emailRequired:boolean}) {
  const {t,lang}=useI18n();
  const cache=useQueryClient();
  const invites=useQuery({queryKey:['accessInvites',actor.sessionId,actor.role],queryFn:apiClient.listInvites});
  const [role,setRole]=useState<'viewer'|'admin'>('viewer');
  const [email,setEmail]=useState('');
  const [secret,setSecret]=useState<{id:string;code:string}>();
  const {blocked,run,feedback}=useAccessAction();
  async function refresh() {
    await Promise.all([invites.refetch(),cache.invalidateQueries({queryKey:['accessAudit']})]);
  }
  return <section className="ds-card access-settings">
    <div className="ds-card-hd"><h2 className="ds-card-title"><Mail size={14}/>{t('Invite a member','邀请成员')}</h2></div>
    <div className="ds-card-bd">
      <p>{t('Share the code securely. Each code can be used once within seven days.','邀请码仅可使用一次，7 天内有效。请通过安全渠道交给受邀人。')}</p>
      {feedback}
      {secret ? <Secret value={secret.code} hide={()=>setSecret(undefined)}/> :
        <form onSubmit={e=>{
          e.preventDefault();
          void run({label:t('Issue invite','生成邀请码')+' · '+role+(email?' · '+email:''),submit:async()=>{
            setSecret(await apiClient.createInvite(role,emailRequired?email.trim():undefined));
            setEmail('');
            await refresh();
          }});
        }}>
          <fieldset disabled={blocked}>
            <label>{t('Role','受邀角色')}
              <select className="wb-select" value={role} onChange={e=>setRole(e.target.value as typeof role)}>
                <option value="viewer">viewer</option>
                {actor.role==='owner'&&<option value="admin">admin</option>}
              </select>
            </label>
            {emailRequired && <label>{t('Recipient email','受邀邮箱')}
              <input className="wb-input" type="email" required value={email} maxLength={254} onChange={e=>setEmail(e.target.value)}/>
            </label>}
            <button className="ds-btn">{t('Generate '+role+' invite','生成 '+role+' 邀请码')}</button>
          </fieldset>
        </form>}
      <h3>{t('Recent invites','最近邀请')}</h3>
      {invites.isPending && <p>{t('Loading…','加载中…')}</p>}
      {invites.error && <p role="alert">{formatApiError(invites.error)}</p>}
      {invites.data?.invites.length===0 && <p>{t('No invites yet','还没有邀请记录。')}</p>}
      {invites.data?.invites.map(entry=>{
        const label=entry.role+' · '+entry.id.slice(0,8);
        return <div className="access-record" key={entry.id}>
          <div><b>{label}</b><p>{({active:t('Active','有效'),disabled:t('Revoked','已撤销'),used:t('Used','已使用'),
            expired:t('Expired','已过期')})[entry.status]}{entry.emailBound?' · '+t('Email-bound','已绑定邮箱'):''}
            {entry.expiresAt?' · '+new Date(entry.expiresAt).toLocaleString(lang):''}</p></div>
          {entry.status==='active' && <button type="button" className="ds-btn ds-btn--ghost" disabled={blocked} onClick={()=>{
            if (window.confirm(t('Revoke this invitation?','撤销此邀请码？')+' '+label))
              void run({label:t('Revoke','撤销邀请')+' · '+label,submit:async()=>{
                await apiClient.revokeInvite(entry.id);
                if (secret?.id===entry.id) setSecret(undefined);
                await refresh();
              }});
          }}>{t('Revoke','撤销')}</button>}
        </div>;
      })}
    </div>
  </section>;
}

export function MemberRoles({actor,users,onNavigate}:{actor:Actor;users:UserAccountDto[];onNavigate?:(path:string)=>void}) {
  const {t}=useI18n();
  const cache=useQueryClient();
  const {blocked,run,feedback}=useAccessAction();
  const [query,setQuery]=useState('');
  const visible=users.filter(u=>u.email.toLowerCase().includes(query.trim().toLowerCase()));
  function update(user:UserAccountDto,patch:{role?:'viewer'|'admin';status?:'active'|'disabled'}) {
    const label=user.email+' · '+(patch.role ? user.role+' → '+patch.role : user.status+' → '+patch.status);
    if (!window.confirm(label+'\n'+t('This invalidates existing sessions and keys. Continue?','原有登录会话和密钥将失效。确认更改？'))) return;
    void run({label,submit:async()=>{
      try {
        await apiClient.updateUserAccess(user.id,{...patch,ifUpdatedAt:user.updatedAt});
      } finally {
        await Promise.all(['accessUsers','accessAudit'].map(k=>cache.invalidateQueries({queryKey:[k]})));
      }
    }});
  }
  return <section className="access-settings">
    <h3>{t('Roles and account status','角色与账户状态')}</h3>
    <input className="wb-input" type="search" aria-label={t('Find member','查找成员')} placeholder={t('Search by email','按邮箱查找成员')}
      value={query} onChange={e=>setQuery(e.target.value)}/>
    {feedback}
    {!visible.length && <p>{t('No members found','没有匹配的成员。')}</p>}
    {visible.map(user=>{
      const editable=user.id!==actor.userId && user.role!=='owner' && (actor.role==='owner'||user.role==='viewer');
      return <div key={user.id} className="access-record">
        <div><b>{user.email}</b><p>{user.role} · {user.status} · {user.planTier.toUpperCase()}</p></div>
        {editable && <div className="access-row">
          {actor.role==='owner' && <select className="wb-select" aria-label={t('Role','角色')+' · '+user.email}
            value={user.role} disabled={blocked} onChange={e=>update(user,{role:e.target.value as 'viewer'|'admin'})}>
            <option value="viewer">viewer</option><option value="admin">admin</option>
          </select>}
          <button type="button" className="ds-btn ds-btn--ghost" onClick={()=>onNavigate?.('/sources?tab=budgets&section=users&userId='+encodeURIComponent(user.id))}>
            {t('Collection limits','采集配额')}
          </button>
          <button type="button" disabled={blocked} className={'ds-btn '+(user.status==='active'?'ds-btn--danger':'')}
            onClick={()=>update(user,{status:user.status==='active'?'disabled':'active'})}>
            {user.status==='active'?t('Disable','停用'):t('Enable','启用')}
          </button>
        </div>}
      </div>;
    })}
  </section>;
}

const scopes:MachineScope[]=['read','export','ingest','collect','sources:write','projects:write'];
export function MachineKeys({actor,archiveId}:{actor:Actor;archiveId:string|null}) {
  const {t,lang}=useI18n();
  const keys=useQuery({queryKey:['accessKeys',actor.sessionId],queryFn:apiClient.getMachineKeys,refetchInterval:60000});
  const sources=useSourcesQuery(true);
  const available=sources.data?.sources??[];
  const preset=available.find(s=>s.id===archiveId && s.state==='active' && isRedditArchiveSource(s));
  const [selected,setSelected]=useState<MachineScope[]>(['read']);
  const [ids,setIds]=useState<string[]>([]);
  const [filter,setFilter]=useState('');
  const [label,setLabel]=useState('');
  const [secret,setSecret]=useState<{id:string;token:string}>();
  const {blocked,run,feedback}=useAccessAction();
  const filtered=available.filter(s=>s.label.toLowerCase().includes(filter.trim().toLowerCase()));
  const missing=ids.some(id=>!available.some(s=>s.id===id));
  const invalid=!selected.length || missing || (selected.includes('ingest') && !ids.length);
  return <section className="ds-card access-settings">
    <div className="ds-card-hd"><h2 className="ds-card-title"><Key size={14}/>{t('Server access','服务端接入')}</h2></div>
    <div className="ds-card-bd">
      {feedback}
      {secret ? <Secret value={secret.token} hide={()=>setSecret(undefined)}/> : <form onSubmit={e=>{
        e.preventDefault();
        if (invalid) return;
        const expiresInDays=Number(new FormData(e.currentTarget).get('days'));
        const payload={label:label.trim(),scopes:selected,allowedSourceIds:ids,expiresInDays};
        void run({label:t('Issue machine key','签发机器密钥')+' · '+label,submit:async()=>{
          setSecret(await apiClient.createMachineKey(payload));
          setLabel(''); setSelected(['read']); setIds([]); setFilter('');
          await keys.refetch();
        }});
      }}>
        <fieldset disabled={blocked}>
          <div className="wb-grid-2">
            <label>{t('Key label','密钥名称')}
              <input className="wb-input" required pattern=".*\S.*" maxLength={100} value={label}
                placeholder="BI Export Sync" onChange={e=>setLabel(e.target.value)}/>
            </label>
            <label>{t('Valid for 1–90 days','有效期（1–90 天）')}
              <input className="wb-input" type="number" name="days" min={1} max={90} defaultValue={30} required/>
            </label>
          </div>
          {archiveId && <button type="button" className="ds-btn" disabled={!preset} onClick={()=>{
            if (!preset) return;
            setLabel('r4-open-corpus-pusher'); setSelected(['ingest']); setIds([preset.id]); setFilter('');
          }}>{t('Use archive source preset','应用归档来源预设')}</button>}
          {archiveId && !preset && !sources.isPending && <p role="alert">{t('Archive source unavailable.','指定的归档来源不可用或未启用。')}</p>}
          <b>{t('Scopes','授权作用域')}</b>
          <div className="pill-select">{scopes.map(scope=><button type="button" key={scope} aria-pressed={selected.includes(scope)}
            className={selected.includes(scope)?'on':''} onClick={()=>setSelected(v=>v.includes(scope)?v.filter(x=>x!==scope):[...v,scope])}>
            {scope}
          </button>)}</div>
          {!selected.length && <p role="alert">{t('Select at least one scope.','至少选择一种作用域。')}</p>}
          <div className="access-record">
            <b>{t('Bound sources','绑定来源')} · {ids.length} / {available.length}</b>
            {ids.length>0 && <button type="button" className="ds-btn ds-btn--ghost" onClick={()=>setIds([])}>{t('Clear','清空')}</button>}
          </div>
          {sources.error && <p role="alert">{formatApiError(sources.error)}</p>}
          {sources.isPending ? <p>{t('Loading…','加载中…')}</p> : available.length===0 ? <p>
            {t('No sources available.','暂无可用来源。')} <a href="/sources?tab=sources&domain=research">{t('Manage sources','管理来源')}</a>
          </p>:<>
            {available.length>8 && <input type="search" className="wb-input" aria-label={t('Filter sources','筛选来源')}
              value={filter} onChange={e=>setFilter(e.target.value)} placeholder={t('Search by source name','输入来源名称')}/>}
            <div className="access-sources">{filtered.map(source=><label key={source.id}>
              <input type="checkbox" checked={ids.includes(source.id)} onChange={()=>setIds(v=>v.includes(source.id)?
                v.filter(id=>id!==source.id):[...v,source.id])}/>{source.label}
            </label>)}</div>
            {!filtered.length && <p>{t('No matches.','没有匹配的来源。')}</p>}
          </>}
          {missing && <p role="alert">{t('Some selected sources are unavailable. Clear and reselect.','部分已选来源不可用，请清空后重新选择。')}</p>}
          {!ids.length && <p>{selected.includes('ingest')?t('Ingest requires a bound source.','推送入库 ingest 至少需要绑定一个来源。'):
            t('Without a bound source the key cannot read source content.','不绑定来源时，密钥无法读取来源内容。')}</p>}
          <button type="submit" className="ds-btn ds-btn--brand" disabled={invalid}>{t('Issue machine key','生成机器密钥')}</button>
        </fieldset>
      </form>}
      <h3>{t('My machine keys','我的机器密钥')}</h3>
      {keys.isPending && <p>{t('Loading…','加载中…')}</p>}
      {keys.error && <p role="alert">{formatApiError(keys.error)}</p>}
      {!keys.error && keys.data?.keys.length===0 && <p>{t('No machine keys yet.','还没有机器密钥。')}</p>}
      {keys.data?.keys.map(key=>{
        const name=(key.label||'Key')+' · '+key.id.slice(0,8);
        return <div key={key.id} className="access-record">
          <div><b>{name}</b><p>{key.scopes.join(' · ')} · {t('Sources','来源')} {key.allowed_source_ids?.length??t('All','全部')}</p>
            <p>{key.active?t('Expires','到期'):t('Inactive','已失效')} · {new Date(key.expires_at).toLocaleString(lang)}</p>
          </div>
          <button type="button" className="ds-btn ds-btn--danger" disabled={blocked} onClick={()=>{
            if (!window.confirm(t('Revoke this key? Connected services will lose access.','确认吊销密钥？使用此密钥的服务将失去访问权限。')+' '+name)) return;
            void run({label:t('Revoke','吊销')+' · '+name,submit:async()=>{
              await apiClient.revokeMachineKey(key.id);
              if (secret?.id===key.id) setSecret(undefined);
              await keys.refetch();
            }});
          }}><Trash2 size={13}/>{t('Revoke','吊销')}</button>
        </div>;
      })}
    </div>
  </section>;
}
