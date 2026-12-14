import type { ExploreAnalyzeRequest, ExploreAnalyzeResponse } from "../../../packages/contracts/src/explore";
import type { ExploreTrialRequest, ExploreTrialResponse, TrialTarget } from "../../../packages/contracts/src/explore-trial";
import { questionPanels } from "../../../packages/contracts/src/explore-plan";
import { intent, afterSetup, studyQuestion } from "../../../packages/contracts/src/explore-intent";
import type { ResearchRetrievalPlan } from "../../../packages/contracts/src/retrieval";
import { fail } from "../../shared/errors";
import { parseResearchQuery, sanitizeArchiveQuery } from "../../shared/text/research-query";

const key = (value: string) => value.trim().replace(/\s+/g," ").toLowerCase();
const unique = (terms: string[]) => Array.from(new Map(terms.map(t => [key(t), t.trim()])).values()).filter(Boolean);

export function trialTarget(request:ExploreAnalyzeRequest):TrialTarget|undefined{
  if(request.sourceMode==="info_stream")return;
  const question=studyQuestion(request.purpose,request.query);
  const panel=questionPanels(question)[0];
  if(panel==="P11")return afterSetup(question)?"post_setup":"incident";
  if(panel==="P12")return intent(question)==="promotion"?"offer":"price";
  if(panel==="P13" || panel==="P14")return "model";
  if(panel==="P10" || !question)return "need";
}

// Measure two *reviewed* plans. This freezes the dictionary / proposed terms on both arms,
// so a new secondary suggestion mined from the changed sample cannot confound the comparison.
export function pairedPlans(request: ExploreAnalyzeRequest, study: ExploreAnalyzeResponse, trial: ExploreTrialRequest) {
  const topic = request.query.trim();
  const term = trial.term.trim().replace(/\s+/g," ");
  if (!topic || /\b(AND|OR|NOT)\b|["()]/i.test(topic) ||
      !["reddit_pool","info_stream","x_api","archive"].includes(request.sourceMode) ||
      (request.sourceMode === "archive" && request.archiveRefId)) fail(422,"trial_scope_unsupported");
  if (term.length < 2 || !/[\p{L}\p{N}]{2}/u.test(term) || /["()]/.test(term)) fail(422,"trial_term_invalid");
  const archive = request.sourceMode === "reddit_pool" || request.sourceMode === "archive";
  if (archive && (sanitizeArchiveQuery(term) !== term || !/[a-z0-9]{2}/i.test(term))) fail(422,"trial_term_unindexed");
  if (trial.role === "related" && (request.retrievalWidth === "exact" || (request.limit ?? 2000) < 50 ||
      (request.sourceMode === "archive" && !!request.archiveRefId))) fail(422,"trial_secondary_disabled");
  const parsed = parseResearchQuery({topic});
  const automatic = study.retrieval;
  const aliases = unique(automatic?.coreTerms ?? [])
    .filter(t => key(t)!==key(topic));
  const related = unique(automatic?.relatedTerms ?? []);
  const base: ResearchRetrievalPlan = request.retrievalPlan ?? {
    aliases, related, exclusions: [],
    archiveQuery: request.sourceMode === "archive" && !request.useModelTerms ? sanitizeArchiveQuery(topic)
      : request.retrievalWidth === "exact"
      ? parsed.englishExactQuery ?? sanitizeArchiveQuery(topic)
      : parsed.englishQuery || sanitizeArchiveQuery(topic),
  };
  if ([topic, ...base.aliases, ...base.related, ...base.exclusions,
       ...(request.supplementalMaterial ?? []).map(s=>s.query)].some(t=>key(t)===key(term))) {
    fail(422,"trial_term_already_present");
  }
  const field = trial.role === "alias" ? "aliases" : "related";
  const plan = {...base, [field]: [...base[field], term]};
  if (plan.aliases.length > 8 || plan.related.length > 8 ||
      [...plan.aliases,...plan.related].some(t => !t.trim() || t.length > 80)) fail(422,"trial_plan_full");
  // Validate both actual expressions (including the exclusions) before spending time on either arm.
  for (const retrievalPlan of [base,plan]) {
    const parsedPlan = parseResearchQuery({topic, retrievalPlan});
    if (archive && !/[a-z0-9]{2}/i.test(parsedPlan.englishQuery)) fail(422,"trial_term_unindexed");
  }
  return {base, plan, term};
}

type Member = [id:string, role:"core"|"adjacent"|"promotion"|"channel", thread:string, text:string, withTerm:boolean];
export interface TrialSample {
  trialVersion: 1;
  admissionVersion: number;
  members: Member[];
  matchedPosts: number | null;
  sampled: boolean;
  candidates: number;
  candidateIds: string[];
  targetIds?: string[] | null;
  secondaryTerms: string[];
}
export interface TrialFrame {
  sample: TrialSample;
  archiveVersion?: string;
  archiveSourceId?: string;
  onlineDocumentIds: string[];
}

// This data only travels over the private worker connection. Never pass it to a browser or a snapshot.
export function trialSample(sample: TrialSample, sampled: boolean): TrialSample {
  if (sample.trialVersion !== 1 || sample.admissionVersion !== 5 || !Array.isArray(sample.members) ||
      !Array.isArray(sample.candidateIds) || sample.candidateIds.length!==sample.candidates ||
      sample.members.some(m => !Array.isArray(m) || m.length !== 5 || !m[0] || !m[3]) ||
      !Number.isInteger(sample.candidates) || sample.members.length > sample.candidates ||
      new Set(sample.members.map(m=>m[0])).size !== sample.members.length) fail(503,"trial_worker_unavailable");
  const ids=new Set(sample.candidateIds);
  const core=new Set(sample.members.filter(m=>m[1]==="core").map(m=>m[0]));
  if(ids.size!==sample.candidates || sample.members.some(m=>!ids.has(m[0])) ||
     (sample.targetIds!=null && (!Array.isArray(sample.targetIds) || sample.targetIds.some(id=>!core.has(id)))))
    fail(503,"trial_worker_unavailable");
  return {...sample, sampled:sample.sampled || sampled};
}

export function compareTrial(before: TrialFrame, after: TrialFrame, trial: ExploreTrialRequest, target?:TrialTarget):
  Pick<ExploreTrialResponse,"before"|"after"|"retained"|"gained"|"lost"|"newThreads"|"newTexts"|"withTerm"|
  "newContext"|"lostContext"|"newContextWithTerm"|"archive"|"priorCandidates"|"droppedCandidates"|"signal"> {
  if (before.archiveSourceId !== after.archiveSourceId || before.archiveVersion !== after.archiveVersion ||
      (before.sample.matchedPosts === null) !== (after.sample.matchedPosts === null)) fail(409,"trial_source_changed");
  const describe = ({sample}:TrialFrame) => {
    const core = sample.members.filter(m=>m[1]==="core");
    const context = sample.members.filter(m=>m[1]!=="core");
    return {core, context, coreIds:new Set(core.map(m=>m[0])), contextIds:new Set(context.map(m=>m[0])),
      result:{candidates:sample.candidates,core:core.length,context:context.length,
        sampled:sample.sampled,matchedPosts:sample.matchedPosts}};
  };
  const a = describe(before), b = describe(after);
  const prior=new Set(before.sample.candidateIds), next=new Set(after.sample.candidateIds);
  const first=new Set(before.sample.targetIds), last=new Set(after.sample.targetIds);
  const gained = b.core.filter(m=>!a.coreIds.has(m[0]));
  const contexts = b.context.filter(m=>!a.contextIds.has(m[0]) && !a.coreIds.has(m[0]));
  const distinctNew = (column:2|3) => {
    const prior = new Set(a.core.map(m=>m[column]));
    return new Set(gained.map(m=>m[column]).filter(v=>v && !prior.has(v))).size;
  };
  return {
    before:a.result, after:b.result, retained:b.core.length-gained.length,
    gained:gained.length, lost:a.core.length-(b.core.length-gained.length),
    priorCandidates:gained.filter(m=>prior.has(m[0])).length, droppedCandidates:a.core.filter(m=>!next.has(m[0])).length,
    ...(target && before.sample.targetIds && after.sample.targetIds ? {signal:{
      target,before:first.size,after:last.size,added:[...last].filter(id=>!first.has(id)).length,
      lost:[...first].filter(id=>!last.has(id)).length,newDocuments:[...last].filter(id=>!a.coreIds.has(id)).length,
    }}:{}),
    newThreads:distinctNew(2), newTexts:distinctNew(3), withTerm:gained.filter(m=>m[4]).length,
    newContext:contexts.length, newContextWithTerm:contexts.filter(m=>m[4]).length,
    lostContext:a.context.filter(m=>!b.contextIds.has(m[0]) && !b.coreIds.has(m[0])).length,
    archive:after.sample.matchedPosts === null ? "none" : trial.role === "alias" ? "primary" :
      after.sample.secondaryTerms.some(t=>key(t)===key(trial.term)) ? "secondary" : "not_executed",
  };
}
