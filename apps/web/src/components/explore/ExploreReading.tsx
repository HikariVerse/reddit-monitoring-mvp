import { useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react';
import { ExploreFindingBody } from './ExploreFindingBody';
import { ExploreResultGuide } from './ExploreResultGuide';
import { ExploreTermTrial } from './ExploreTermTrial';
import type { ResearchRetrievalPlan } from '../../../../../packages/contracts/src/retrieval';
import { ChevronDown } from 'lucide-react';
import type { ExplorePanelId, ExploreGuidedStep } from '../../../../../packages/contracts/src/explore';
import { synthesizeSources } from '../../../../../packages/contracts/src/source-synthesis';
import { composeReading, observedExpressions, type Source } from './readingSources';
import type { Exposure, ReviewState } from './recommendations';
import { ExploreFollowUp } from './ExploreFollowUp';
import { ExploreSynthesis } from './ExploreSynthesis';
import { useI18n } from '@/i18n/translations';
import { EXPLORE_PANEL_META } from './explorePanelMeta';
import { EXPLORE_PLATFORMS, type ExploreResearchPlatform } from './exploreSources';
import { ExploreDecision } from './ExploreDecision';
import type { ExploreAnalyzeRequest } from '../../../../../packages/contracts/src/explore';
import { expandSingleDay } from './readingDates';
import { ReadingDatesChart } from './ReadingDatesChart';
import { Button } from '../ui/button';

export type TrialAction = (term:string,studyId?:string)=>void;

export function ExploreReading({scope,expandDates,onCatalog,onReport,sources,selected,onSelect,onEvidence,onPanel,onGuide,onRefine,exposures,onApplyPlan,trialRef,review,setReview,platformActions,studyResults,dateControl}:{
  studyResults?:React.ReactNode;
  dateControl?:React.ReactNode;
  scope?:ExploreAnalyzeRequest;
  expandDates?:(from:string,to:string)=>void;
  platformActions?:React.ReactNode;
  sources: Source[];
  onReport?:()=>void;
  onCatalog?:()=>void;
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
  // Keep screen positions stable when coverage or the ranking of findings changes.
  const order=scope?.platforms?.length?scope.platforms:['web','reddit','x'];
  const tabs=studyResults?[...sources].sort((a,b)=>order.indexOf(a.platform!)-order.indexOf(b.platform!)):sources;
  const wider=expandSingleDay(scope);
  const visible=selected ? sources.filter(s=>s.platform===selected) : sources;
  const testable=visible.filter(s=>s.study?.query.trim() &&
    s.study.sourceProfile.sourceMode!=='platforms' &&
    !/\b(AND|OR|NOT)\b|["()]/i.test(s.study.query));
  const reading=useRef<HTMLDivElement>(null);
  const details=useRef<HTMLDetailsElement>(null);
  const [target,setTarget]=useState({term:'',studyId:'',sequence:0});
  const openTrial=()=>{
    if(details.current) details.current.open=true;
    requestAnimationFrame(()=>{
      details.current?.scrollIntoView({block:'center'});
      details.current?.querySelector<HTMLInputElement>('input[type=text],input:not([type])')?.focus({preventScroll:true});
    });
  };
  const preview:TrialAction|undefined=testable.length ? (term,studyId)=>{
    setTarget(old=>({term,studyId:studyId ?? '',sequence:old.sequence+1}));
    openTrial();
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
  const termRows=visible.flatMap(s=>observedExpressions(s.study).map(row=>({s,row})));
  return <div className="explore-reading" ref={reading} tabIndex={-1}>
    <ExploreResultGuide findings={()=>{
      reading.current?.scrollIntoView({block:'start'});
      reading.current?.focus({preventScroll:true});
    }} catalog={onCatalog} trial={canPreview?openTrial:undefined} report={onReport}/>
    {!studyResults && <div className="explore-reading-title">
      <h2>{question || t('What stands out in this material?', '这批资料中有哪些值得追查的线索？')}</h2>
      {multi && <small>{t('Each source is counted separately.', '各来源分别统计')}</small>}
    </div>}
    {(multi || dateControl) && <div className="explore-read-sources" role="group" aria-label={t('Platform results','分平台查看结果')}>
      {multi && <>
      <Button type="button" variant={!selected?'default':'outline'} size="xs" aria-pressed={!selected} onClick={()=>onSelect(null)}>{t('All sources','全部来源')}</Button>
      {tabs.map(s=>{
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
      </>}
      {dateControl}
    </div>}
    {multi && (showSources || sources.some(s=>!s.study)) && <dl className="explore-source-windows">
      {sources.filter(s=>showSources || !s.study).map(s=>{
        const profile=s.study?.sourceProfile;
        const time=profile?.timeRange;
        return <div key={s.platform}>
          <dt>{label(s)}</dt>
          <dd>{!profile ? s.reason==='platform_forbidden' ? t('Access denied. Check source permissions.','当前账号无权读取，请核对来源授权。') :
            t('This source did not finish. Check conditions and retry.','该来源未完成，请核对条件后重试。') :
            [time?.from ? `${time.from} – ${time.to ?? '…'} UTC` : t('Window unknown','窗口未知'), profile.engineLabel,
              !profile.analyzedDocuments ? t('No core items','核心为空') :
              profile.sampleUnit==='article_event' ? t('Event background only','仅作事件背景') :
              !s.plan?.findings.some(f=>display.includes(f.panel)) ? t('No matching evidence','未形成同口径依据') : ''].filter(Boolean).join(' · ')}</dd>
        </div>;
      })}
    </dl>}
    {studyResults}
    {platformActions}
    {studyResults && <div className="explore-reading-title study-detail-title">
      <h2>{question || t('Sample and analysis','样本与分析')}</h2>
      <small>{t('Full scope for the selected sources and dates','统计覆盖当前来源与日期内的全部含义')}</small>
    </div>}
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
      return <section key={id} className="explore-answer-section" data-panel={id}>
        <h3>{heading || t(meta.titleEn,meta.titleZh)}
          {rows.length===1 && <span className="explore-answer-source">{label(rows[0].s)}</span>}
        </h3>
        {rows.map(({s,f})=>{
          const study=s.study!;
          const ref=f.evidenceId;
          const rich=s.decision && id===s.decisionPanel ? s.decision : undefined;
          return <div className="explore-answer-row" key={study.studyId}>
            {rows.length>1 && <span className="explore-answer-source">{label(s)}</span>}
            {rich ? <ExploreDecision reading={rich} question={rich.label}
              onEvidence={(evidenceId,title)=>onEvidence(study.studyId,evidenceId,title)}/> :
              <ExploreFindingBody finding={f} events={study.sourceProfile.sampleUnit==='article_event'}
                inspect={(evidenceId,title)=>onEvidence(study.studyId,evidenceId,title)}/>}
            {id==='P01' && !f.weeks && visible.length===1 && <ReadingDatesChart study={study}
              inspect={(evidenceId,title)=>onEvidence(study.studyId,evidenceId,title)}/>}
            <div className="explore-answer-links">
              {ref && !rich && (!f.counts||id==='P10') && <button className="explore-finding-link" onClick={()=>onEvidence(study.studyId,ref,f.title)}>{t('Check sources','核对原文')} →</button>}
              <button className="explore-finding-link" onClick={()=>onPanel(id,s.platform)}>{ref ? t('See breakdown','查看明细') : f.action} →</button>
            </div>
          </div>;
        })}
      </section>;
    })}</div>}
    {wider && expandDates && <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" variant="outline" onClick={()=>expandDates(wider.from,wider.to)}>
        {wider.complete?t('Review ±7 days','填入前后各 7 天'):t('Review from 7 days before through today','填入此前 7 天至今天')}
      </Button>
      <small>{wider.from} – {wider.to} UTC · {t('Edit all selected sources before running','适用于全部已选来源，确认后再运行')}</small>
    </div>}
    <ExploreFollowUp sources={visible} display={display} checks={comparisons} exposures={exposures} label={label} onEvidence={onEvidence}
      review={review} setReview={setReview} onPanel={onPanel}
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
