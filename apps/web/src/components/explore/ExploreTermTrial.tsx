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
import type { Source } from './readingSources';
import './term-trial.css';

type TrialProps = {
  sources: Source[];
  label: (source:Source)=>string|undefined;
  term: string;
  studyId?: string;
  onApply?: (plan:ResearchRetrievalPlan)=>void;
  onEvidence:(studyId:string,ref:string,title:string)=>void;
};

function TrialResult({data,onApply}:{data:ExploreTrialResponse;onApply?:TrialProps['onApply']}) {
  const {t}=useI18n();
  const {before,after,gained,lost,signal}=data;
  const targets={need:t('Explicit requests','明确诉求'),price:t('Grouped amounts','可分组金额'),
    model:t('Direct model comparisons','直接型号对照'),incident:t('Incident reports','使用障碍'),
    post_setup:t('Issues after setup','配置后问题'),offer:t('Dated offer mentions','有日期的促销价提及')};
  const news=data.unit==='story_representative';
  const metric=(title:string,a:number,b:number)=><div>
    <dt>{title}</dt><dd>{a.toLocaleString()}<ArrowRight aria-hidden="true" size={13}/>{b.toLocaleString()}</dd>
  </div>;
  const sample=before.sampled||after.sampled;
  const anyLiteral=data.withTerm>0||data.newContextWithTerm>0;
  const headline=signal && signal.after>signal.before ? t('More evidence for this question','相关证据组有所增加') :
    signal && signal.after<signal.before ? t('Less evidence for this question','相关证据组有所减少') :
    signal && gained>0 ? t('Sample changed, signal count unchanged','样本有更替，相关证据数量未增加') :
    gained>lost && data.withTerm>0 ? t('More admitted material','核心样本有所增加') :
    gained>0 ? t('Check which items changed','先核查样本替换') :
    data.newContextWithTerm>0 ? t('Added context only','仅补充了语境') :
    t('No direct gain observed','暂未观察到直接增量');
  return <section className="explore-trial-result" aria-live="polite">
    <div className="explore-trial-line"><strong>{headline}</strong>
      <small>{data.cutoff.slice(0,10)} UTC · {t('Primary limit','主检索上限')} {data.limit.toLocaleString()} · {(data.elapsedMs/1000).toFixed(1)} s</small></div>
    <dl>
      {before.matchedPosts!=null && after.matchedPosts!=null && metric(t('Archive hits','归档主帖命中'),before.matchedPosts,after.matchedPosts)}
      {metric(t('Candidates','送审候选'),before.candidates,after.candidates)}
      {metric(news?t('Story representatives','事件代表稿'):t('Admitted','核心样本'),before.core,after.core)}
      {signal&&metric(targets[signal.target],signal.before,signal.after)}
      {(before.context>0 || after.context>0) && metric(t('Context','关联与渠道材料'),before.context,after.context)}
    </dl>
    {signal && <p><b>{targets[signal.target]}</b> · {t('Added','新增')} {signal.added} · {t('Lost','移出')} {signal.lost} ·
      {' '}{t('From new core items','其中来自新增核心材料')} {signal.newDocuments}</p>}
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
      {sample && t('Sample turnover can affect gains. ','限额抽样可能改变入选材料。')}
      {news ? t('A new representative may cover the same event.','代表稿替换不等于新增事件。') :
        t('Admission and text matching do not establish relevance.','入选与字面匹配不能证明相关性。')}
      {data.archive==='not_executed' && t(' Archive secondary search did not run.','归档未执行关联补查，本次只测得站内变化。')}
    </small>
    {onApply && <div className="explore-trial-line">
      <Button type="button" variant="outline" size="sm" onClick={()=>onApply(data.plan)}>
        {t('Review in search settings','带入检索条件核对')} <ArrowRight size={13} aria-hidden="true"/>
      </Button>
      <small>{!anyLiteral && t('No new literal match. ','未找到含该词的新增材料。')}
        {t('Review rules for the entire study before rerunning.','词表会应用于原研究所选来源，确认后再运行。')}</small>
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
  const existing=new Set([study.query,...(study.retrieval?.coreTerms ?? []),...(study.retrieval?.relatedTerms ?? [])].map(s=>s.toLowerCase().trim()));
  const used=existing.has(term.trim().toLowerCase());
  const suggestions=selected.plan?.terms.filter(s=>!existing.has(s.toLowerCase().trim())&&s.length<=80) ?? [];
  const data=mutation.data;
  const pending=mutation.isPending;
  const errors:Record<string,string>={
    trial_scope_unsupported:t('Edit the original expression in settings.','原检索包含组合表达式、绑定范围或旧快照，请在检索条件中修改。'),
    trial_term_invalid:t('Enter a word or phrase.','请输入词或短语，去掉引号和括号。'),
    trial_term_unindexed:t('Use a term supported by the archive index.','归档试算需使用可索引的英文词或型号。'),
    trial_term_already_present:t('This term is already in the rules.','该词已在原词表或排除规则中。'),
    trial_plan_full:t('Review the existing term list first.','词表已满，请先在检索条件中整理。'),
    trial_secondary_disabled:t('Related recall needs non-exact matching and at least 50 items.','关联检索需要均衡或宽泛匹配且上限至少为 50。'),
    trial_source_changed:t('Source coverage changed. Run the study again.','范围或归档可用性有变化，请重新运行原研究。'),
    trial_busy:t('Another estimate is running.','还有试算正在运行，请稍后重试。'),
    study_source_revoked:t('Access changed. Check source access.','来源权限已变化，无法比较。'),
    research_archive_query_too_long:t('Shorten the archive expression first.','归档表达式过长，请先精简原词表。'),
  };
  const metrics=study.panels.flatMap(p=>p.metrics);
  const phrases=metrics.find(m=>m.metric_id==='SR06')?.data;
  const words=[metrics.find(m=>m.metric_id==='SR04')?.data.terms,phrases?.bigrams,phrases?.noun_phrases]
    .flatMap(items=>Array.isArray(items)?items:[]) as {term:string;evidence_ref?:{id:string;member_count:number}}[];
  const observed=words.find(w=>w.term===term.trim()&&w.evidence_ref?.member_count)?.evidence_ref;
  const selectedKey=study.studyId;
  return <div className="explore-term-trial">
    <div className="explore-trial-line">
      <strong>{t('Test one additional term','试算补查一个词')}</strong>
      {sources.length>1?<div role="group" aria-label={t('Source for this test','试算来源')}>
        {sources.map(s=><Button key={s.study!.studyId} type="button" size="xs" variant="ghost"
          aria-pressed={s===selected} disabled={pending}
          onClick={()=>{setId(s.study!.studyId);mutation.reset();}}>{label(s)}</Button>)}
      </div>:<span>{label(selected)}</span>}
    </div>
    <small>{t('Compare two local searches under the same limits. No paid model or saved changes.',
      '在相同范围和上限下比较两次本地检索。无需付费调用，不改写原研究。')}</small>
    <form onSubmit={e=>{e.preventDefault();if(!pending && !used && term.trim().length>=2)
      mutation.mutate({studyId:selectedKey,term:term.trim(),role});}}>
      <Input ref={input} maxLength={80} controlSize="sm" disabled={pending} value={term}
        aria-label={t('Term to test','待补查词')} placeholder={t('Enter a term or select a phrase below','输入补查词，或选下方样本表达')}
        onChange={e=>{setTerm(e.target.value);mutation.reset();}}/>
      <div className="explore-trial-roles">{(['related','alias'] as const).map(r=>
        <label key={r}><input type="radio" name={group} checked={r===role} disabled={pending}
          onChange={()=>{setRole(r);mutation.reset();}}/>{r==='related'?t('Related term','关联词'):t('Equivalent name','等价名称')}</label>)}</div>
      <Button size="sm" type="submit" disabled={pending||term.trim().length<2||used}>
        {pending?<LoaderCircle aria-hidden="true" className="animate-spin"/>:<FlaskConical aria-hidden="true"/>}
        {pending?t('Comparing','对照检索中'):t('Compare','开始试算')}
      </Button>
    </form>
    <small>{used ? t('Already in the search. Choose another term.','该词已在检索中，请换一个词。') :
      role==='related'? t('Adds context while keeping the original target.','保留原对象，补充关联语境。') :
      t('Use only for the same product or model. Can change the core sample.','只用于同一对象的别称。等价名称会参与核心准入。')}</small>
    {suggestions.length>0 && <div className="explore-trial-line">
      <small>{t('From this sample','样本表达')}</small>
      {suggestions.slice(0,6).map(s=><button type="button" className="explore-finding-link" key={s}
        disabled={pending} onClick={()=>{setTerm(s);mutation.reset();input.current?.focus();}}>{s}</button>)}
      {observed && <button type="button" className="explore-finding-link"
        onClick={()=>onEvidence(study.studyId,observed.id,term)}>{t('See current matches','核查已有原文')} · {observed.member_count} →</button>}
    </div>}
    {mutation.error&&<p role="alert">{errors[mutation.error instanceof ApiError?mutation.error.code:''] ??
      t('Cannot compare both searches. No gain was estimated.','暂时无法完成两次同口径检索，未推算增量。')}</p>}
    {data && <TrialResult data={data} onApply={onApply}/>}
    {study.retrieval?.passes?.length ? <details>
      <summary>{t('Previous secondary searches','原有补查记录')}</summary>
      {study.retrieval.passes.map((pass,i)=><small key={i}>{pass.source==='pg'?t('Online','站内'):t('Archive','归档')} · {pass.terms.join(' / ')}
        {' · '}{t('Read','读取')} {pass.read} · {t('New candidates','准入前新增候选')} {pass.added}</small>)}
    </details>:null}
  </div>;
}
