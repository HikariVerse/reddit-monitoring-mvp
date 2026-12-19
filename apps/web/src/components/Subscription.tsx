import {useMutation, useQueryClient} from '@tanstack/react-query';
import {useSubscriptionQuery} from '../api/subscription';
import {liveFetch} from '../api/client';
import {formatApiError} from '../api/hooks';
import '../styles/service-tools.css';
import '../styles/subscription.css';

import {date,describe,duration,fields,keys,labels,type Key,type Plan} from '../lib/subscription';

function Preference({plan:p}:{plan:Plan}) {
  const cache=useQueryClient();
  const change=useMutation({
    mutationFn:(action:'withdraw'|'request'|'end')=>liveFetch('/workspace/subscription-preference',{
      method:'POST',body:JSON.stringify({action}),
    }),
    onSuccess:()=>cache.invalidateQueries({queryKey:['subscription']}),
  });
  if (p.tier==='pro' && !p.expiresAt) return null;
  return <div className="plan-actions">
    {p.renewalRequestedAt ? <>
      <span role="status">已于 {date(p.renewalRequestedAt)} 提交申请，等待管理员处理</span>
      <button className="ds-btn" disabled={change.isPending} type="button" onClick={()=>change.mutate('withdraw')}>撤回申请</button>
    </> : <>
      <button className="ds-btn" disabled={change.isPending} type="button" onClick={()=>change.mutate('request')}>
        {p.tier==='pro' || p.status==='expired' ? '申请续期 Pro' : '申请开通 Pro'}
      </button>
      {p.tier==='pro' && !p.endRequested && <button type="button" className="ds-btn ds-btn--ghost"
        disabled={change.isPending} onClick={()=>change.mutate('end')}>标记到期结束</button>}
      <small>申请交给管理员处理，无自动扣款。</small>
    </>}
    {change.error && <span role="alert">{formatApiError(change.error)}</span>}
  </div>;
}

export function Subscription({userId,admin=false}:{userId:string;admin?:boolean}) {
  const query=useSubscriptionQuery(userId,admin);
  const p=query.data;
  if(query.error) return <div role="alert">{formatApiError(query.error)}</div>;
  if(!p) return <span>读取订阅中…</span>;
  const source=(key:Key)=>p.sources[key]==='plan'?p.tier.toUpperCase():p.sources[key]==='exception'?'个人例外':p.sources[key].replace('group/','组 · ');
  const days=p.expiresAt ? Math.ceil((Date.parse(p.expiresAt)-Date.parse(p.evaluatedAt))/86400000) : null;
  const meters:[Key,number,string|null][]=[
    ['dailyReports',p.reportsUsed,null],
    ['dailyAssistant',p.features.assistant.used,p.features.assistant.reason],
    ['dailyMcpWrites',p.features.mcpWrite.used,p.features.mcpWrite.reason],
    ['dailyEmails',p.features.email.used,p.features.email.reason],
    ['maxSchedules',p.enabled.length,null],
  ];
  return <section className="ds-card account-usage">
    <header><strong>{admin?'成员订阅':'我的订阅'} · {p.tier.toUpperCase()}</strong>
      <span>{labels[p.status]} {p.endRequested && p.tier==='pro'?' · 到期结束':''}</span>
      {!admin && (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 12 }}>
          <a href="/pricing" style={{ fontWeight: 600 }}>方案与定价对比 →</a>
          <a href="/docs?guide=quota">权益说明 ↗</a>
        </span>
      )}
    </header>
    <p>{p.status==='expired' || p.status==='canceled'
      ? '原套餐已于 '+date(p.expiresAt!)+(p.status==='expired'?' 到期':' 终止')+'，当前使用免费权益。'
      : p.expiresAt ? '有效至 '+date(p.expiresAt)+'，还剩 '+days+' 天。到期后按 Free 权益运行，超额计划在执行时暂停，续期后可手动恢复。'
      : '长期有效。'}历史报告按原访问权限保留。</p>
    {!admin && <Preference plan={p}/>}
    <p>智能研究 {p.dailySmart} 次/日 · 深入 {p.dailyDeep} 次/日 · 并发 {p.parallelStudies} · 单题 {p.studyWindows} 条 · 多源精读 {p.multiSource?'已开通':'未开通'}</p>
    <p>模型上限 ¥{p.studyCents/100} / 题，¥{p.monthCents/100} / 月 · {source('monthCents')}。使用前还需确认发送范围与费用。</p>
    <div className="account-meters">
      {meters.map(([key,used,reason])=>{
        const limit=p[key];
        return <div key={key}>
          <div>{fields[key][0]}<b>{used} / {limit}</b></div>
          <meter aria-label={fields[key][0]} min={0} max={Math.max(1,limit)} value={Math.min(used,limit)}/>
          <small>{reason ?? ((limit===0?'未开通':used>limit?'超出 '+(used-limit):'剩余 '+(limit-used))+' · '+source(key))}</small>
        </div>;
      })}
      <div><div>计划最短间隔<b>{duration(p.minMinutes)}</b></div><small>{source('minMinutes')}</small></div>
    </div>
    <p>每日额度下次重置时间为 {date(p.resetsAt)}。启用计划按当前数量计算。</p>
    <details className="plan-compare"><summary>查看计量规则与权益来源</summary>
      <p>研究任务按提交数计算，助手按主动发起的解读与规划次数计算，同次校验不另计。MCP 仅统计写入，邮件按实际发送尝试计，预览不计。相同操作编号只计一次。</p>
      <p>今日助手已知用量 {p.assistantTokens.known.toLocaleString()} tokens
        {p.assistantTokens.unknownRequests>0 && '，另有 '+p.assistantTokens.unknownRequests+' 次用量未知'}。</p>
      <p>用户组按较高额度、较短间隔合并。个人例外优先。角色、来源范围、机器授权与系统预算单独校验。</p>
      {p.groups.map(g=><p key={g.name}><b>{g.name}</b> · 有效至 {date(g.expiresAt)}<br/>{describe(g.limits)}</p>)}
      {p.exception && <p><b>个人例外</b> · 有效至 {date(p.exception.expiresAt)}<br/>{describe(p.exception.limits)}</p>}
    </details>
    {p.catalog&&<details className="plan-compare"><summary>比较套餐基础权益</summary>
      <table><thead><tr><th>权益</th>{p.catalog.map(c=><th key={c.tier}>{c.tier.toUpperCase()}</th>)}<th>当前有效</th></tr></thead>
      <tbody>{keys.map(key=><tr key={key}><th>{fields[key][0]}</th>
        {p.catalog?.map(c=><td key={c.tier}>{c.limits[key]}</td>)}<td><b>{p[key]}</b></td></tr>)}</tbody></table>
    </details>}
  </section>;
}
