import { useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react';
import { ExploreTermTrial } from './ExploreTermTrial';
import type { ResearchRetrievalPlan } from '../../../../../packages/contracts/src/retrieval';
import { ChevronDown } from 'lucide-react';
import type { ExplorePanelId, ExploreGuidedStep } from '../../../../../packages/contracts/src/explore';
import { synthesizeSources } from '../../../../../packages/contracts/src/source-synthesis';
import { composeReading, type Source } from './readingSources';
import type { Exposure, ReviewState } from './recommendations';
import { ExploreFollowUp } from './ExploreFollowUp';
import { ExploreSynthesis } from './ExploreSynthesis';
import { useI18n } from '@/i18n/translations';
import { EXPLORE_PANEL_META } from './explorePanelMeta';
import { EXPLORE_PLATFORMS, type ExploreResearchPlatform } from './exploreSources';
import { ExploreDecision } from './ExploreDecision';
import { Button } from '../ui/button';

export type TrialAction = (term:string,studyId?:string)=>void;

export function ExploreReading({sources,selected,onSelect,onEvidence,onPanel,onGuide,onRefine,exposures,onApplyPlan,trialRef,review,setReview}:{
  sources: Source[];
  exposures:Exposure[];
  review:ReviewState;
  setReview:(value:ReviewState)=>void;
  selected?: ExploreResearchPlatform | null;
  onSelect: (platform: ExploreResearchPlatform | null)=>void;
  onEvidence: (studyId:string,evidenceId:string,title:string)=>void;
  onPanel: (id: ExplorePanelId, platform?:ExploreResearchPlatform)=>void;
  onGuide: (step:ExploreGuidedStep, studyId:string, platform?:ExploreResearchPlatform)=>void;
  onRefine: (term:string)=>void;
  onApplyPlan?: (plan:ResearchRetrievalPlan)=>void;
  trialRef?: Ref<TrialAction|undefined>;
}) {
  const {t}=useI18n();
  const [expanded,setExpanded]=useState(false);
  const [showSources,setShowSources]=useState(false);
  const multi=sources.length>1;
  const visible=selected ? sources.filter(s=>s.platform===selected) : sources;
  const testable=visible.filter(s=>s.study?.query.trim() &&
    ['reddit_pool','x_api','info_stream','archive'].includes(s.study.sourceProfile.sourceMode) &&
    !/\b(AND|OR|NOT)\b|["()]/i.test(s.study.query));
  const details=useRef<HTMLDetailsElement>(null);
  const [target,setTarget]=useState({term:'',studyId:'',sequence:0});
  const preview:TrialAction|undefined=testable.length ? (term,studyId)=>{
    setTarget(old=>({term,studyId:studyId ?? '',sequence:old.sequence+1}));
    if(details.current) details.current.open=true;
    requestAnimationFrame(()=>{
      details.current?.scrollIntoView({block:'center'});
      details.current?.querySelector('input')?.focus({preventScroll:true});
    });
  }:undefined;
  useImperativeHandle(trialRef,()=>preview);
  const question=sources.find(s=>s.plan)?.plan?.question || '';
  const comparisons=useMemo(()=>selected ? [] : synthesizeSources(sources.flatMap(({study,platform,reason})=>
    platform ? [{platform,study,reason}] : []),question,sources[0]?.sourceOverlap),[sources,question,selected]);
  const label=(s:Source)=>s.platform ? t(EXPLORE_PLATFORMS[s.platform][0],EXPLORE_PLATFORMS[s.platform][1]) : s.study?.sourceProfile.sourceLabel;
  const findings = visible.flatMap(s=>(s.plan?.findings ?? []).map(f=>({s,f})));
  const sequence=composeReading(visible,comparisons);
  const ids=sequence.all;
  const display=expanded ? ids : sequence.selected;
  const canPreview=testable.length>0;
  const countHeadings: Partial<Record<ExplorePanelId,string>> = {
    P03:t('Sources in this sample','样本讨论来源'), P04:t('Key expressions','重点表达'),
    P05:t('Main topics','主要话题'), P09:t('Sentiment breakdown','评价构成'), P13:t('Brand mentions','品牌提及')
  };
  const checks=visible.flatMap(s=>(s.study?.guidedNextSteps ?? []).filter(step=>step.suggestedQuery || step.suggestedSourceMode).map(step=>({s,step})));
  const terms=[...new Set(visible.flatMap(s=>s.plan?.terms ?? []))];
  const termRows=visible.flatMap(s=>{
    const metrics=s.study?.panels.flatMap(p=>p.metrics);
    const terms=metrics?.find(m=>m.metric_id==='SR04')?.data?.terms;
    const phrases=metrics?.find(m=>m.metric_id==='SR06')?.data;
    return [terms,phrases?.bigrams,phrases?.noun_phrases].flatMap(items=>Array.isArray(items) ? items : [])
      .map(r=>({s,row:r as {term:string; documents?:number; evidence_ref?:{id:string;member_count:number}}}));
  });
  return <div className="explore-reading">
    <div className="explore-reading-title">
      <h2>{question || t('What stands out in this material?', '这批资料中有哪些值得追查的线索？')}</h2>
      {multi && <small>{t('Separate populations. Reports use the original scope.', '各来源独立统计，报告沿用完整研究范围。')}</small>}
    </div>
    {multi && <div className="explore-read-sources" role="group" aria-label={t('Platform results','分平台查看结果')}>
      <Button type="button" variant={!selected?'default':'outline'} size="xs" aria-pressed={!selected} onClick={()=>onSelect(null)}>{t('All sources','全部来源')}</Button>
      {sources.map(s=>{
        const profile=s.study?.sourceProfile;
        return <Button key={s.platform} type="button" size="xs" variant={selected===s.platform?'default':'outline'} aria-pressed={selected===s.platform} disabled={!s.study}
            onClick={()=>onSelect(s.platform ?? null)}>
            {label(s)} · {profile ? profile.analyzedDocuments.toLocaleString() : t('Unavailable','未完成')}
            {profile && (profile.sampleUnit==='article_event'?t(' events',' 个事件'):t(' items',' 条'))}
            {!!profile?.analyzedDocuments && profile.isSampled && t(' sampled',' 抽样')}
          </Button>;
      })}
      <Button type="button" size="xs" variant="ghost" aria-expanded={showSources} onClick={()=>setShowSources(!showSources)}>
        {t('Source details','来源详情')} <ChevronDown aria-hidden="true" className={showSources?'rotate-180':''}/>
      </Button>
    </div>}
    {multi && (showSources || sources.some(s=>!s.study)) && <dl className="explore-source-windows">
      {sources.filter(s=>showSources || !s.study).map(s=>{
        const profile=s.study?.sourceProfile;
        const time=profile?.timeRange;
        return <div key={s.platform}>
          <dt>{label(s)}</dt>
          <dd>{!profile ? s.reason || t('Unavailable','未完成') :
            [time?.from ? `${time.from} – ${time.to ?? '…'} UTC` : t('Window unknown','窗口未知'), profile.engineLabel,
              !profile.analyzedDocuments ? t('No core items','核心为空') :
              profile.sampleUnit==='article_event' ? t('Event background only','仅作事件背景') :
              !s.plan?.findings.some(f=>display.includes(f.panel)) ? t('No matching evidence','未形成同口径依据') : ''].filter(Boolean).join(' · ')}</dd>
        </div>;
      })}
    </dl>}
    {multi && !selected && <ExploreSynthesis checks={comparisons} onEvidence={onEvidence} onPanel={onPanel}/>}
    {sequence.indirectPair ? <p className="explore-reading-gap">
      {t('No direct comparison between identified models. Mentions or separate reviews cannot establish a preference.',
        '未找到同一用户直接比较两个明确型号的原文。品牌提及和分开评价都不能证明偏好。')}
    </p> : sequence.missing && sequence.focus && <p className="explore-reading-gap">
      {t('Insufficient direct support for','当前资料没有足够的直接依据回答')}「{t(EXPLORE_PANEL_META[sequence.focus].titleEn,EXPLORE_PANEL_META[sequence.focus].titleZh)}」。
      {!!display.length && t('Related material follows.','以下为可核查的相关线索。')}
    </p>}
    {!findings.length && !sequence.missing && <p className="explore-reading-gap">{t('Insufficient evidence. Check source coverage and query conditions.', '当前证据不足。请先核对样本构成、查询对象和时间覆盖。')}</p>}
    {display.length>0 && <div className="explore-answer-grid">{display.map(id=>{
      const rows=findings.filter(x=>x.f.panel===id);
      const meta=EXPLORE_PANEL_META[id];
      const heading=rows.every(x=>x.f.counts) && countHeadings[id];
      return <section key={id} className="explore-answer-section">
        <h3>{heading || t(meta.titleEn,meta.titleZh)}
          {rows.length===1 && <span className="explore-answer-source">{label(rows[0].s)}</span>}
        </h3>
        {rows.map(({s,f})=>{
          const study=s.study!;
          const ref=f.evidenceId;
          const rich=s.decision && id===s.decisionPanel ? s.decision : undefined;
          const week=f.weeks;
          return <div className="explore-answer-row" key={study.studyId}>
            {rows.length>1 && <span className="explore-answer-source">{label(s)}</span>}
            {rich ? <ExploreDecision reading={rich} question={rich.label}
              onEvidence={(evidenceId,title)=>onEvidence(study.studyId,evidenceId,title)}/> :
              week ? <div className="explore-weeks">
                <strong>{f.title}</strong>
                {[[week.from,week.through,week.before],[week.since,week.end,week.after]].map(([from,to,value])=>
                  <div key={from}><span>{String(from).slice(5)} – {String(to).slice(5)}</span>
                    <span aria-hidden="true"><i style={{width:100*Number(value)/Math.max(1,week.before,week.after)+'%'}}/></span>
                    <b>{value.toLocaleString()}</b></div>)}
                <p>{f.detail}</p>
              </div> : f.counts ? <>
              {id==='P06' && <strong>{f.title}</strong>}
              <dl className="explore-answer-counts">
                {f.counts.map(({label:name,value,evidenceId},i)=><div key={i}>
                  <dt>{evidenceId ? <button type="button" title={t('Check sources','核对原文')}
                    onClick={()=>onEvidence(study.studyId,evidenceId,name)}>{name}</button> : name}</dt>
                  <dd>{value.toLocaleString()} {t('items','条')}</dd>
                </div>)}
              </dl>
              {id==='P06' && <small>{t('Adjacent sample days only. This does not explain changes in archive hits.','仅比较样本量变动最大的相邻两天，不能解释全量波动。')}</small>}
              </> :
              <div><strong>{f.title}</strong><p>{f.detail}</p></div>}
            {f.counts && id==='P13' && <small>{t('Mentions do not indicate preference.','提及不代表偏好。')}</small>}
            <div className="explore-answer-links">
              {ref && !rich && !f.counts && <button className="explore-finding-link" onClick={()=>onEvidence(study.studyId,ref,f.title)}>{t('Check sources','核对原文')} →</button>}
              <button className="explore-finding-link" onClick={()=>onPanel(id,s.platform)}>{ref ? t('See breakdown','查看明细') : f.action} →</button>
            </div>
          </div>;
        })}
      </section>;
    })}</div>}
    <ExploreFollowUp sources={visible} display={display} exposures={exposures} label={label} onEvidence={onEvidence}
      review={review} setReview={setReview}
      onRefine={onRefine} onPreviewTerm={preview}/>
    {(canPreview || checks.length>0 || terms.length>0 || ids.length>display.length || expanded) && <div className="explore-reading-actions">
      {(expanded || ids.length>display.length) && <Button size="xs" variant="outline" onClick={()=>setExpanded(!expanded)}>
        {expanded ? t('Show less','收起更多线索') : t('More findings','更多线索')+` · ${ids.length-display.length}`}</Button>}
      {(canPreview || terms.length>0 || checks.length>0) && <details ref={details}><summary>
        {canPreview ? t('Test additional coverage','补查试算') : t('Review terms and scope','预览补查词与来源')}
      </summary>
        {canPreview ? <ExploreTermTrial key={String(selected)+':'+target.sequence} sources={testable} label={label} term={target.term}
          studyId={target.studyId} onApply={onApplyPlan} onEvidence={onEvidence}/> : terms.map(term=>
          <div key={term} className="explore-term-row"><strong>{term}</strong>
            {termRows.filter(x=>x.row.term===term && x.row.evidence_ref?.member_count).filter((x,i,all)=>all.findIndex(y=>y.s===x.s)===i).map(({s,row})=><button key={s.platform ?? term} className="explore-finding-link"
              onClick={()=>onEvidence(s.study!.studyId,row.evidence_ref!.id,term)}>{label(s)} · {row.documents} {t('items','篇原文')}</button>)}
            <Button size="xs" variant="outline" onClick={()=>onRefine(term)}>{t('Edit search','编辑检索')}</Button>
          </div>)}
        {checks.filter(({step,s})=>!step.suggestedQuery || !terms.some(term=>step.suggestedQuery===s.study?.query.trim()+' '+term))
          .filter(({step},i,all)=>all.findIndex(x=>x.step.suggestedQuery===step.suggestedQuery && x.step.suggestedSourceMode===step.suggestedSourceMode)===i)
          .map(({step,s})=><button key={step.id} className="explore-finding-link" onClick={()=>onGuide(step,s.study!.studyId,s.platform)}>
            {step.actionLabel} {step.suggestedQuery} →
          </button>)}
      </details>}
    </div>}
  </div>;
}
