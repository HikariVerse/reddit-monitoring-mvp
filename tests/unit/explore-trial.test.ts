import assert from "node:assert/strict";
import test from "node:test";
import { Value } from "@sinclair/typebox/value";
import type { Pool } from "pg";
import type { Actor } from "../../packages/contracts/src/access";
import type { ExploreAnalyzeRequest, ExploreAnalyzeResponse } from "../../packages/contracts/src/explore";
import { ExploreTrialRequest, ExploreTrialResponse } from "../../packages/contracts/src/explore-trial";
import { executeTermTrial, type ExploreArchiveBridge } from "../../src/modules/archive-analysis/explore-routes";
import { pairedPlans, compareTrial, trialSample, trialTerms, trialAttributes, trialTarget, type TrialSample } from "../../src/modules/archive-analysis/term-trial";

const request:ExploreAnalyzeRequest={sourceMode:"archive",query:"headphones",useModelTerms:true,
  cutoff:"2026-10-09T00:00:00Z",limit:300,subreddits:["audio"],from:"2026-09-01",to:"2026-10-01",
  retrievalPlan:{aliases:["headset"],related:[],exclusions:["gift"],archiveQuery:"headphones"}};
const trial:ExploreTrialRequest={studyId:"test",term:"earbuds",role:"related"};
const study={query:request.query} as ExploreAnalyzeResponse;
const initial:TrialSample={trialVersion:1,admissionVersion:5,candidates:5,matchedPosts:500,sampled:true,
  candidateIds:["a","b","c","d","v"],targetIds:["b"],
  secondaryTerms:[],members:[["a","core","p1","a",false],["b","core","p1","b",false],["c","channel","p2","c",false]]};
const changed:TrialSample={...initial,candidates:7,secondaryTerms:["earbuds"],
  candidateIds:["a","d","e","f","g","h","i"],targetIds:["e","a"],
  members:[initial.members[0],["d","core","p1","a",false],["e","core","p3","e",true],["f","promotion","","f",true]]};
const frame=(sample:TrialSample)=>({sample,archiveVersion:"verified",archiveSourceId:"pkg",onlineDocumentIds:[]});

test("trial rejects unsupported scopes, duplicate and covert query changes",()=>{
  assert(!Value.Check(ExploreTrialRequest,{...trial,projectId:"ignored"}));
  assert(!Value.Check(ExploreTrialRequest,{...trial,useModelTerms:true}));
  for (const term of ["ear (bud)","gift","HEADSET","中文","  "]) {
    assert.throws(()=>pairedPlans(request,study,{...trial,term}),/trial_term/);
  }
  for (const extra of [{query:'"watch"'},{archiveRefId:"linked"},{sourceMode:"platforms"}]) {
    assert.throws(()=>pairedPlans({...request,...extra} as ExploreAnalyzeRequest,study,trial),/trial_scope/);
  }
  assert.throws(()=>pairedPlans({...request,retrievalWidth:"exact"},study,trial),/trial_secondary_disabled/);
  assert.throws(()=>pairedPlans({...request,limit:25},study,trial),/trial_secondary_disabled/);
  assert.throws(()=>pairedPlans({...request,retrievalPlan:{...request.retrievalPlan!,related:Array(8).fill("a")}},study,trial),/trial_plan_full/);
  const {base,plan}=pairedPlans(request,study,trial);
  assert.deepEqual(base,request.retrievalPlan);
  assert.deepEqual(plan,{...base,related:["earbuds"]});
  assert.deepEqual(request.retrievalPlan?.related,[]);
  const automatic=pairedPlans({...request,retrievalPlan:undefined},
    {...study,retrieval:{coreTerms:["headphones","cans"],relatedTerms:["audio"],onlineTerms:[],warnings:[],method:"model"}},trial);
  assert.deepEqual(automatic.plan.aliases,["cans"]);
  assert.deepEqual(automatic.plan.related,["audio","earbuds"]);
});

test("reviewed project and linked archive trials retain exclusions and only allow bounded aliases for linked archives",()=>{
  const linked={...request,projectId:'scope',archiveRefId:'ref'};
  const project={...request,sourceMode:'project_content' as const,projectId:'scope',batchIds:['batch']};
  assert.deepEqual(pairedPlans(project,study,trial).base.exclusions,['gift']);
  assert.throws(()=>pairedPlans(linked,study,trial),/trial_secondary_disabled/);
  assert.deepEqual(pairedPlans(linked,study,{...trial,role:'alias'}).plan.aliases,['headset','earbuds']);
});

test("a saved expansion can be isolated only in the role actually used, never in fixed conditions",()=>{
  const retrieval={coreTerms:["headphones","headset"],relatedTerms:["ear pads"],onlineTerms:[],method:"saved",warnings:[]};
  const auto={...request,retrievalPlan:undefined};
  const model={model:"test",aliases:["headset"],related:["other"]};
  const stored={...study,retrieval};
  const remove={...trial,role:"alias" as const,term:"Headset",isolate:true};
  assert.deepEqual(trialTerms(auto,retrieval,model),[
    {role:"alias",term:"headset",origin:"model"},
    {role:"related",term:"ear pads",origin:"automatic"},
  ]);
  const {base,plan,isolated}=pairedPlans(auto,stored,remove,model);
  assert.equal(isolated,"model");
  assert.deepEqual(base.aliases,[]);
  assert.deepEqual({...base,aliases:["headset"]},plan);
  assert.deepEqual(plan.related,["ear pads"]);
  assert.equal(pairedPlans(request,stored,remove).isolated,"reviewed");
  assert.throws(()=>pairedPlans(request,stored,{...remove,role:"related"}),/trial_term_not_isolatable/);
  assert.throws(()=>pairedPlans(request,stored,{...remove,term:"gift"}),/trial_term_not_isolatable/);
  assert.throws(()=>pairedPlans({...request,retrievalPlan:{...request.retrievalPlan!,archiveQuery:'headphones OR "headset"'}},
    stored,remove),/trial_term_not_isolatable/);
  assert.throws(()=>pairedPlans({...request,supplementalMaterial:[{batchId:"a",query:"headset",role:"core"}]},
    stored,remove),/trial_term_not_isolatable/);
  assert.deepEqual(request.retrievalPlan?.aliases,["headset"]);
});

test("the trial counts the exact business evidence behind the reading",()=>{
  assert.equal(trialTarget({...request,query:"选购时用户有哪些需求？"}),"selection");
  const comparison={...request,purpose:"对比不同型号降噪效果"};
  assert.equal(trialTarget(comparison),"feedback");
  assert.deepEqual(trialAttributes(comparison),["降噪与通透"]);
  assert.deepEqual(trialAttributes({...request,purpose:"Which shoe fits wide feet?"}),["鞋楦与宽度"]);
  assert.equal(trialTarget({...comparison,sourceMode:"info_stream"}),undefined);
  assert.equal(trialTarget({...request,purpose:"直接比较的型号"}),"model");
});

test("trial distinguishes sample churn, literal matches, repeated threads, repeated text and context",()=>{
  const result=compareTrial(frame(initial),frame(changed),trial);
  assert.deepEqual(result,{before:{candidates:5,core:2,context:1,sampled:true,matchedPosts:500},
    after:{candidates:7,core:3,context:1,sampled:true,matchedPosts:500},retained:1,gained:2,lost:1,newThreads:1,
    newTexts:1,withTerm:1,newContext:1,lostContext:1,newContextWithTerm:1,archive:"secondary",priorCandidates:1,droppedCandidates:1});
  assert.deepEqual(compareTrial(frame(initial),frame(changed),trial,"need").signal,
    {target:"need",before:1,after:2,added:2,lost:1,newDocuments:1});
  assert.equal(compareTrial(frame(initial),frame(initial),trial).archive,"not_executed");
  assert.throws(()=>compareTrial(frame(initial),{...frame(changed),archiveVersion:"changed"},trial),/trial_source_changed/);
  assert.throws(()=>trialSample({...initial,members:[initial.members[0],initial.members[0]]},false),/trial_worker_unavailable/);
});

test("two measured queries use the authorized stored scope, no charge, no persistence or raw identifiers",async t=>{
  const db={} as Pool;
  const actor={userId:"owner",allowedSourceIds:["pkg"]} as Actor;
  let valid=true;
  const bridge={
    enabled:true, url:new URL("http://localhost/"), token:"test", timeoutMs:5000,
    checkArchiveStatus:async()=>({available:true,months:["2026-08","2026-09","2026-10"],sourceId:"pkg",version:"1"}),
    authorizeArchiveSource:async()=>valid?"pkg":"revoked",
    expandResearchTerms:async()=>assert.fail("no model calls"),
    studyStore:{saveStudy:async()=>assert.fail("must not save"),
      loadStudyForOwner:async(_id:string,user:string)=>user==="owner"?{
        request:{...request,researchAccess:{archiveSourceId:"pkg",onlineDocumentIds:[]}},response:study,
      }:null},
  } as unknown as ExploreArchiveBridge;
  const calls:Record<string,unknown>[]=[];
  t.mock.method(globalThis,"fetch",async(url:URL,init:RequestInit)=>{
    assert.equal(url.pathname,"/analyze/archive");
    calls.push(JSON.parse(String(init.body)));
    return Response.json(calls.length%2===1?initial:changed);
  });
  await assert.rejects(executeTermTrial(db,bridge,{...actor,userId:"other"},trial,async()=>actor),/study_not_found/);
  assert.equal(calls.length,0);
  const result=await executeTermTrial(db,bridge,actor,trial,async()=>actor);
  assert(Value.Check(ExploreTrialResponse,result));
  assert.equal(calls.length,2);
  for (const call of calls) {
    assert.deepEqual(call.months,["2026-09"]);
    assert.deepEqual(call.subreddits,request.subreddits);
    assert.equal(call.limit,300);
    assert.match(String(call.query),/AND NOT.*gift/);
    assert.equal(call.trialTerm,trial.term);
  }
  assert.equal(calls[0].query,calls[1].query);
  assert.equal((calls[1].researchContext as {reviewedSecondary:true}).reviewedSecondary,true);
  assert(!JSON.stringify(result).includes('"members"'));
  assert(!JSON.stringify(result).includes('"candidateIds"'));
  const literal={...request,query:"electric toothbrush",retrievalPlan:undefined,useModelTerms:false};
  bridge.studyStore!.loadStudyForOwner=async()=>({studyId:trial.studyId, ownerUserId:actor.userId, projectId:null,
    archiveRefId:null,sourceMode:"archive",scopeHash:"scope",dataVersion:"1",
    request:{...literal,researchAccess:{archiveSourceId:"pkg",onlineDocumentIds:[]}},response:study});
  await executeTermTrial(db,bridge,actor,{...trial,term:"electric toothbrushes",role:"alias"},async()=>actor);
  assert.deepEqual(calls[2].analysisSeeds,["electric toothbrush"]);
  assert.deepEqual(calls[3].analysisSeeds,["electric toothbrush","electric toothbrushes"]);
  await assert.rejects(executeTermTrial(db,bridge,actor,trial,async()=>{valid=false;return actor;}),/study_source_revoked/);
});
