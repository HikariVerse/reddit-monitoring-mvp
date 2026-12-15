import { useId, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { ArrowRight, FlaskConical, LoaderCircle } from 'lucide-react';
import { ApiError } from '@/contracts/api';
import { liveFetch } from '@/api/client';
import { useI18n } from '@/i18n/translations';
import type { ExploreTrialRequest, ExploreTrialResponse } from '../../../../../packages/contracts/src/explore-trial';
import type { ResearchRetrievalPlan } from '../../../../../packages/contracts/src/retrieval';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { observedExpressions, type Source } from './readingSources';
import './term-trial.css';

type TrialProps = {
  sources: Source[];
  label: (source:Source)=>string|undefined;
  term: string;
  studyId?: string;
  onApply?: (plan:ResearchRetrievalPlan)=>void;
  onEvidence:(studyId:string,ref:string,title:string)=>void;
};

function TrialResult({data,onApply,original}:{data:ExploreTrialResponse;original:number;onApply?:TrialProps['onApply']}) {
  const {t}=useI18n();
  const {before,after,gained,lost,signal}=data;
  const targets={need:t('Explicit requests','明确诉求'),price:t('Grouped amounts','可核价材料'),
    selection:t('Selection requests','选购咨询'),feedback:signal?.attributes?.length
      ? t('Feedback on requested attributes',signal.attributes.join('、')+'评价') : t('Model-specific feedback','具体型号评价'),
    model:t('Direct model comparisons','直接型号对照'),incident:t('Incident reports','使用障碍'),
    post_setup:t('Issues after setup','配置后问题'),offer:t('Dated offer mentions','有日期的促销价提及')};
  const news=data.unit==='story_representative';
  const metric=(title:string,a:number,b:number)=>{
    const max=Math.max(a,b,1);
    return <div>
      <dt>{title}</dt><dd>{a.toLocaleString()}<ArrowRight aria-hidden="true" size={13}/>{b.toLocaleString()}</dd>
      <dd className="trial-bars" aria-hidden="true">
        <span style={{width:(a/max*100)+'%'}}/><span style={{width:(b/max*100)+'%'}}/>
      </dd>
    </div>;
  };
  const sample=before.sampled||after.sampled;
  const baseline = data.isolated ? after.core : before.core;
  const anyLiteral=data.withTerm>0||data.newContextWithTerm>0;
  const delta=(name:string,n:number)=> n===0 ? t(name+' unchanged',name+'数量不变')
    : name+t(n>0?' +':' −',n>0?'增加':'减少')+Math.abs(n).toLocaleString()+t('',' 篇');
  const headline=[delta(news?t('Story representatives','事件代表稿'):t('Admitted','核心样本'),gained-lost),
    signal?delta(targets[signal.target],signal.after-signal.before):
      data.newContext || data.lostContext ? delta(t('Context','语境材料'),after.context-before.context):null].filter(Boolean).join(' · ');
  return <section className="explore-trial-result" aria-live="polite">
    <div className="explore-trial-line"><strong>{headline}</strong>
      <small>{data.cutoff.slice(0,10)} UTC · {t('Primary limit','主检索上限')} {data.limit.toLocaleString()} · {(data.elapsedMs/1000).toFixed(1)} s</small></div>
    {baseline !== original && <small role="note">{t(
      'Original sample '+original.toLocaleString()+', rechecked '+baseline.toLocaleString()+'. Changes below compare the two new searches.',
      '原研究 '+original.toLocaleString()+' 条，本次复查 '+baseline.toLocaleString()+' 条。增减仅对照本次两轮检索。')}</small>}
    <div className="trial-legend">
      <span>{t('Without','不含此词')}</span><ArrowRight size={13} aria-hidden="true"/>
      <span>{t('With','保留')} “{data.term}”</span>
      {data.isolated==='model' && <b>{t('AI expansion','AI 扩词')}</b>}
    </div>
    <dl>
      {before.matchedPosts!=null && after.matchedPosts!=null && metric(t('Archive hits','归档主帖命中'),before.matchedPosts,after.matchedPosts)}
      {metric(t('Candidates','送审候选'),before.candidates,after.candidates)}
      {metric(news?t('Story representatives','事件代表稿'):t('Admitted','核心样本'),before.core,after.core)}
      {signal&&metric(targets[signal.target],signal.before,signal.after)}
      {(before.context>0 || after.context>0) && metric(t('Context','关联与渠道材料'),before.context,after.context)}
    </dl>
    {signal && <div className="explore-trial-line">
      <b>{targets[signal.target]}</b>
      <span>{t('Added','新增')} +{signal.added}</span><span>{t('Lost','移出')} −{signal.lost}</span>
      <span>{t('From new core items','来自新增核心材料')} {signal.newDocuments}</span>
    </div>}
    {sample && <small>{t('Sampling may replace items. Compare evidence as well as counts.','抽样会替换部分原文，数量变化不一定来自新词。')}</small>}
    {data.archive==='not_executed' && <small>{t('Archive secondary search did not run.','归档未执行关联补查，本次只测得站内变化。')}</small>}
    <details>
      <summary>{t('Sample changes and method','样本更替与试算口径')}</summary>
    <p>{t('Core retained','核心保留')} {data.retained} · {t('Added','新增')} {gained} · {t('Dropped','移出')} {lost}{t('. ', '。')}
      {gained>0 && <>{t('New items containing this phrase','新增中含该词')} {data.withTerm}，
        {t('distinct new texts','不同新文本')} {data.newTexts}{!news && <>，{t('new threads','新增讨论串')} {data.newThreads}</>}。</>}
      {(data.newContext>0||data.lostContext>0) && <>{t('New context','新增语境')} {data.newContext}
        {t(' including','，含该词')} {data.newContextWithTerm}，{t('dropped','移出')} {data.lostContext}。</>}
    </p>
    {(lost>0 || data.priorCandidates>0) && <small>
      {t('No longer selected','未再入选候选集')} {data.droppedCandidates} · {t('Still selected but not admitted','仍在候选、未再准入')} {lost-data.droppedCandidates}
      {' · '}{t('Prior candidates now admitted','原候选新进入核心')} {data.priorCandidates}</small>}
    <small>{!data.locked && t('Automatic terms fixed for both runs. ','两次都先固定自动词表，基数可能与原快照不同。')}
      {news ? t('A new representative may cover the same event.','代表稿替换不等于新增事件。') :
        t('Admission and text matching do not establish relevance.','入选与字面匹配不能证明相关性。')}
    </small>
    </details>
    {onApply && <div className="explore-trial-line">
      <Button type="button" variant="outline" size="sm" onClick={()=>onApply(data.plan)}>
        {data.isolated?t('Review without this term','核对去掉此词的方案'):t('Review in search settings','带入检索条件核对')} <ArrowRight size={13} aria-hidden="true"/>
      </Button>
      <small>{!anyLiteral && t('No new literal match. ','未找到含该词的新增材料。')}
        {t('Review all sources before rerunning.','核对全部来源后再运行。')}</small>
    </div>}
  </section>;
}

export function ExploreTermTrial({sources,label,studyId,term:initial,onApply,onEvidence}:TrialProps) {
  const {t}=useI18n();
  const [id,setId]=useState(studyId);
  const [term,setTerm]=useState(initial);
  const [role,setRole]=useState<ExploreTrialRequest['role']>('related');
  const input=useRef<HTMLInputElement>(null);
  const group=useId();
  const mutation=useMutation({
    mutationFn:(request:ExploreTrialRequest)=>liveFetch<ExploreTrialResponse>('/explore/term-trial',{
      method:'POST',body:JSON.stringify(request),
    }),retry:false,
  });
  const selected=sources.find(s=>s.study?.studyId===id) ?? sources[0];
  const study=selected?.study;
  if (!study) return null;
  const key=(s:string)=>s.toLowerCase().trim().replace(/\s+/g,' ');
  const existing=new Set([study.query,...(study.retrieval?.coreTerms ?? []),...(study.retrieval?.relatedTerms ?? [])].map(key));
  const options=study.retrieval?.trialTerms ?? [];
  const current=options.find(item=>key(item.term)===key(term));
  const used=!current && existing.has(key(term));
  const suggestions=selected.plan?.terms.filter(s=>!existing.has(key(s))&&s.length<=80) ?? [];
  const data=mutation.data;
  const pending=mutation.isPending;
  const errors:Record<string,string>={
    trial_scope_unsupported:t('Edit the original expression in settings.','原检索包含组合表达式、绑定范围或旧快照，请在检索条件中修改。'),
    trial_term_invalid:t('Enter a word or phrase.','请输入词或短语，去掉引号和括号。'),
    trial_term_unindexed:t('Use a term supported by the archive index.','归档试算需使用可索引的英文词或型号。'),
    trial_term_already_present:t('This term is already in the rules.','该词已在原词表或排除规则中。'),
    trial_term_not_isolatable:t('This term cannot be isolated in this scope.','该词与固定检索条件重叠，无法独立核对。'),
    trial_plan_full:t('Review the existing term list first.','词表已满，请先在检索条件中整理。'),
    trial_secondary_disabled:t('Related recall needs non-exact matching and at least 50 items.','关联检索需要均衡或宽泛匹配且上限至少为 50。'),
    trial_source_changed:t('Source coverage changed. Run the study again.','范围或归档可用性有变化，请重新运行原研究。'),
    trial_busy:t('Another estimate is running.','还有试算正在运行，请稍后重试。'),
    study_source_revoked:t('Access changed. Check source access.','来源权限已变化，无法比较。'),
    research_archive_query_too_long:t('Shorten the archive expression first.','归档表达式过长，请先精简原词表。'),
  };
  const observed=observedExpressions(study).find(w=>key(w.term)===key(term)&&w.evidence_ref?.member_count)?.evidence_ref;
  const choose=(value:string)=>{setTerm(value);mutation.reset();input.current?.focus();};
  const selectedKey=study.studyId;
  return <div className="explore-term-trial">
    <div className="explore-trial-line">
      <strong>{t('What does one term add?','一个词能多找到多少证据？')}</strong>
      {sources.length>1?<div role="group" aria-label={t('Source for this test','试算来源')}>
        {sources.map(s=><Button key={s.study!.studyId} type="button" size="xs" variant="ghost"
          aria-pressed={s===selected} disabled={pending}
          onClick={()=>{setId(s.study!.studyId);mutation.reset();}}>{label(s)}</Button>)}
      </div>:<span>{label(selected)}</span>}
    </div>
    <small>{t('Two local searches with fixed scope and limit. No paid call or saved change.',
      '同范围、同上限对照检索两次。仅本地试算，不付费、不改原研究。')}</small>
    {options.length>0 && <div className="explore-trial-line trial-existing">
      <small>{t('Check existing terms','核对已用扩词')}</small>
      {options.map(item=><button key={item.role+item.term} type="button" disabled={pending}
        aria-pressed={item===current} onClick={()=>choose(item===current?'':item.term)}>
        {item.origin==='model' && <b>AI</b>}{item.term}
      </button>)}
    </div>}
    <form onSubmit={e=>{e.preventDefault();if(!pending && !used && term.trim().length>=2)
      mutation.mutate({studyId:selectedKey,term:term.trim(),role:current?.role??role,...(current?{isolate:true}:{})});}}>
      <Input ref={input} maxLength={80} controlSize="sm" disabled={pending} value={term}
        aria-label={t('Term to test','待补查词')} placeholder={t('Enter a term or select a phrase below','输入补查词，或选下方样本表达')}
        onChange={e=>{setTerm(e.target.value);mutation.reset();}}/>
      <div className="explore-trial-roles">{(['related','alias'] as const).map(r=>
        <label key={r}><input type="radio" name={group} checked={r===(current?.role??role)} disabled={pending||!!current}
          onChange={()=>{setRole(r);mutation.reset();}}/>{r==='related'?t('Related term','关联词'):t('Equivalent name','等价名称')}</label>)}</div>
      <Button size="sm" type="submit" disabled={pending||term.trim().length<2||used}>
        {pending?<LoaderCircle aria-hidden="true" className="animate-spin"/>:<FlaskConical aria-hidden="true"/>}
        {pending?t('Comparing','对照检索中'):current?t('Compare with and without','对比去留'):t('Compare','开始试算')}
      </Button>
    </form>
    <small>{current?t('Same role and other terms in both runs.','按原用途核对这个词，其他词保持一致。'):
      used ? t('Already in the search. Choose another term.','该词已在检索中，请换一个词。') :
      role==='related'? t('Adds context while keeping the original target.','保留原对象，补充关联语境。') :
      t('Use only for the same product or model. Can change the core sample.','只用于同一对象的别称。等价名称会参与核心准入。')}</small>
    {(suggestions.length>0 || observed) && <div className="explore-trial-line">
      {suggestions.length>0 && <small>{t('From this sample','样本表达')}</small>}
      {suggestions.slice(0,6).map(s=><button type="button" className="explore-finding-link" key={s}
        disabled={pending} onClick={()=>choose(s)}>{s}</button>)}
      {observed && <button type="button" className="explore-finding-link"
        onClick={()=>onEvidence(study.studyId,observed.id,term)}>{t('See current matches','核查已有原文')} · {observed.member_count} →</button>}
    </div>}
    {mutation.error&&<p role="alert">{errors[mutation.error instanceof ApiError?mutation.error.code:''] ??
      t('Cannot compare both searches. No gain was estimated.','暂时无法完成两次同口径检索，未推算增量。')}</p>}
    {data && <TrialResult data={data} original={study.sourceProfile.analyzedDocuments} onApply={onApply}/>}
    {study.retrieval?.passes?.length ? <details>
      <summary>{t('Previous secondary searches','原有补查记录')}</summary>
      {study.retrieval.passes.map((pass,i)=><small key={i}>{pass.source==='pg'?t('Online','站内'):t('Archive','归档')} · {pass.terms.join(' / ')}
        {' · '}{t('Read','读取')} {pass.read} · {t('New candidates','准入前新增候选')} {pass.added}</small>)}
    </details>:null}
  </div>;
}
