import type { ExploreAnalyzeResponse, ExplorePanelId } from '../../../../../packages/contracts/src/explore.js';
import { explorePlan, questionPanels } from '../../../../../packages/contracts/src/explore-plan.js';
import { researchReadings } from '../../../../../packages/contracts/src/research-readings.js';
import { studyQuestion } from '../../../../../packages/contracts/src/explore-intent.js';
import { readingSequence } from '../../../../../packages/contracts/src/reading-sequence.js';
import type { SourceCheck } from '../../../../../packages/contracts/src/source-synthesis.js';
import { topicExpressions } from '../../../../../packages/contracts/src/panel-comparisons.js';

export function observedExpressions(study?: ExploreAnalyzeResponse | null) {
  const metrics=study?.panels.flatMap(p=>p.metrics) ?? [];
  const topics=metrics.find(m=>m.metric_id==='SR08')?.data.topics;
  const phrases=metrics.find(m=>m.metric_id==='SR06')?.data;
  const terms=[metrics.find(m=>m.metric_id==='SR04')?.data.terms, phrases?.bigrams, phrases?.trigrams, phrases?.noun_phrases]
    .flatMap(items=>Array.isArray(items)?items:[])
    .flatMap((item:{term?:unknown;phrase?:unknown;documents?:number;evidence_ref?:{id:string;member_count:number}}|null)=>{
      const term=typeof item?.term==='string' ? item.term : item?.phrase;
      return typeof term==='string' && term.trim() ? [{...item,term:term.trim()}] : [];
    });
  // A cluster name only cites documents matching the phrase, never the whole cluster.
  return [...topicExpressions(Array.isArray(topics)?topics:[]).map(row=>({...row,term:row.phrase})),...terms];
}

// Rank evidence within each study. Never sum events, posts and short messages.
export function readingSources(research: ExploreAnalyzeResponse) {
  const sources = research.platformStudies?.length ? research.platformStudies :
    [{ study:research, platform:undefined, reason:undefined }];
  const question = studyQuestion(research.retrieval?.purpose?.trim() ||
    sources.find(s=>s.study?.retrieval?.purpose)?.study?.retrieval?.purpose,research.query);
  const desired = questionPanels(question);
  return sources.map(({study,platform,reason}) => {
    if (!study) return {study,platform,reason,sourceOverlap:research.sourceOverlap};
    const events = study.sourceProfile.sampleUnit === 'article_event';
    const plan = explorePlan(question && study.retrieval?.purpose!==question ? {...study,
      retrieval:{...(study.retrieval ?? {coreTerms:[],onlineTerms:[],warnings:[],method:"saved"}),purpose:question}} : study);
    const decision = !events && study.sourceProfile.analyzedDocuments >= 2
      ? researchReadings(study.panels,question,study.sourceProfile.analyzedDocuments).find(r =>
        r.evidence_ref?.member_count && plan.findings.some(f=>f.evidenceId===r.evidence_ref?.id &&
          (desired.length ? desired.includes(f.panel) : f.status==='supported') &&
          ((r.needs && f.panel==='P10') || (r.comparison && f.panel==='P14') || (r.amounts && f.panel==='P12')))) : undefined;
    const decisionPanel=decision?.needs?'P10' as const:decision?.comparison?'P14' as const:decision?.amounts?'P12' as const:undefined;
    return { study, platform, reason, plan, decision, decisionPanel,sourceOverlap:research.sourceOverlap };
  }).sort((a,b)=>{
    const score=(s:typeof a)=>Number(!!s.decision)*4+Number(!!s.plan?.findings.some(f=>f.panel===desired[0] && f.status==="supported"))*8+
      Number(!!s.plan?.findings.length)*2+Number(!!s.study?.sourceProfile.analyzedDocuments);
    return score(b)-score(a) || (a.platform ?? '').localeCompare(b.platform ?? '');
  });
}

export type Source = ReturnType<typeof readingSources>[number];
export function composeReading(sources:Source[],checks:SourceCheck[]=[]){
  return readingSequence(sources.flatMap(s=>s.plan && s.study ? [{findings:s.plan.findings,
    source:s.study.studyId,isEvent:s.study.sourceProfile.sampleUnit==="article_event",decision:s.decisionPanel}] : []),
    sources.find(s=>s.plan)?.plan?.question ?? '',checks);
}

/** Keep the follow-up specific to the current view. Query changes belong in the term preview. */
export function followUps(sources:Source[],display:ExplorePanelId[], reviewed:readonly string[]) {
  const actions=sources.flatMap(s=>{
    if (!s.study || !s.plan) return [];
    const relevant=questionPanels(s.plan.question);
    const used=new Set(s.plan.findings.filter(f=>display.includes(f.panel)).map(f=>f.evidenceId));
    return s.study.guidedNextSteps.flatMap(step=>{
      const key=s.study!.studyId+':'+step.id;
      if (relevant.length && (!step.targetPanelId || !relevant.includes(step.targetPanelId))) return [];
      // The expression preview is already alongside a displayed topic.
      if (!relevant.length && display.includes("P05") && step.targetPanelId==="P04") return [];
      if (reviewed.includes(key) || step.suggestedQuery || step.suggestedSourceMode ||
          !step.targetPanelId || display.includes(step.targetPanelId) || !s.plan?.panels.includes(step.targetPanelId) ||
          (step.evidenceRefId && used.has(step.evidenceRefId))) return [];
      return [{s,step,key}];
    });
  });
  return actions.sort((a,b)=>Number(!!b.step.evidenceRefId)-Number(!!a.step.evidenceRefId))
    .filter((action,i,all)=>all.findIndex(x=>x.step.targetPanelId===action.step.targetPanelId)===i).slice(0,2);
}
