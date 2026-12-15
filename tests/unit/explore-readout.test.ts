import assert from "node:assert/strict";
import test from "node:test";
import type { Pool } from "pg";
import type { Actor } from "../../packages/contracts/src/access";
import type { ExploreAnalyzeRequest, ExploreAnalyzeResponse } from "../../packages/contracts/src/explore";
import { explorePlan } from "../../packages/contracts/src/explore-plan";
import { pairedPlans } from "../../src/modules/archive-analysis/term-trial";
import { discoverResearchResources } from "../../src/modules/reports/discovery";
import { exactArchiveExpression, parseResearchQuery } from "../../src/shared/text/research-query";

test("an exact topic is a phrase across preview and trial. A historical expression is replayed as stored",()=>{
  const query="running shoes";
  for(const [topic,expected] of [[query,'"running shoes"'],["Gemini","Gemini"],
    ["running OR walking","running OR walking"],['"running shoes"','"running shoes"']]){
    assert.equal(exactArchiveExpression(parseResearchQuery({topic,question:"选购时有什么需求？"})),expected);
  }
  for(const sourceMode of ["archive","reddit_pool"] as const){
    const req:ExploreAnalyzeRequest={query,sourceMode,retrievalWidth:"exact",limit:300};
    for(const archiveQuery of [query,undefined,'"running shoes"']){
      const data={query,retrieval:{coreTerms:[query],onlineTerms:[query],archiveQuery,method:"saved",warnings:[]}} as unknown as ExploreAnalyzeResponse;
      const {base,plan}=pairedPlans(req,data,{studyId:"snapshot",role:"alias",term:"running shoe"});
      assert.equal(base.archiveQuery,archiveQuery??'"running shoes"');
      assert.equal(plan.archiveQuery,base.archiveQuery);
      assert.deepEqual(plan.aliases,["running shoe"]);
      assert.deepEqual(base.aliases,[]);
    }
  }
});

test("count-only preview omits samples and comment scans. Candidates or errors cannot certify a ready or empty study",async()=>{
  const pool={query:async()=>({rows:[]})} as unknown as Pool;
  const actor={userId:"viewer",role:"viewer",allowedSourceIds:["pkg"]} as Actor;
  for(const state of ["exact","candidate","error"]){
    let observed:Record<string,unknown>={};
    const archive={
      checkStatus:async()=>({available:true,months:["2026-10"]}),
      discover:async(_actor:Actor,params:Record<string,unknown>)=>{
        observed=params;
        if(state==="error")throw new Error("Unavailable");
        return {status:state,query:params.query,needsExactVerify:state==="candidate",matchedThreads:2910,months:["2026-10"],
          dateRange:{earliest:null,latest:null,activeDays:30},samples:[],associatedComments:0,byMonth:[],topCommunities:[]};
      },
    } as unknown as Parameters<typeof discoverResearchResources>[3];
    const result=await discoverResearchResources(pool,actor,{topic:"running shoes",question:"选购时用户有哪些需求？",
      platforms:["reddit"],retrievalWidth:"exact",includeSamples:false,includeCommentsCount:false,
      useModelTerms:false,verifyArchivePhrase:state!=="candidate"},archive);
    assert.equal(observed.query,'"running shoes"');
    assert.equal(observed.includeCommentsCount,false);
    assert.equal(observed.includeSamples,false);
    assert.equal(observed.verifyExact,state!=="candidate");
    assert.equal(result.archiveChannel.status,state);
    if(state==="exact"){
      assert.equal(result.archiveChannel.associatedComments,null);
      assert.equal(result.archiveChannel.matchedThreads,2910);
      assert.equal(result.recommendation.primarySource,"archive");
    }else{
      assert.equal(result.recommendation.readiness,"unverified");
      assert.equal(result.platforms[0].state,"uncertain");
      assert.equal(result.recommendation.suggestCollection,false);
    }
  }
});

test("the first readout uses full archive baselines, verified group shares and overlapping request evidence",()=>{
  const days=Array.from({length:8},(_,i)=>({date:"2026-10-0"+(i+1),documents:i===7?42:110,collection:"complete",
    baseline:i===7?110:null,z:i===7?-4.5:null,observed_history_days:i,alert:i===7?-1:0}));
  const evidence=(id:string,n:number)=>({id,member_count:n});
  const groups=[["outdoors",5],["hiking",3]].map(([group,n])=>({group,documents:n,share:Number(n)/20,evidence_ref:evidence(String(group),Number(n))}));
  const states=[{state:"recommendation_request",documents:4,evidence_ref:evidence("recommend",4)},
    {state:"feature_request",documents:3,evidence_ref:evidence("wrong",4)}];
  const panel=(id:string,m:string,data:unknown)=>({panel_id:id,metrics:[{metric_id:m,state:"ready",data}]});
  const s={query:"outdoors",sourceProfile:{analyzedDocuments:20},panels:[
    panel("P03","SR01",{groups}),panel("P07","SL04",{days,basis:"archive_matches",anomalies:[days[7]]}),
    panel("P10","PR02",{documents:5,states,evidence_ref:evidence("all",5)})]} as unknown as ExploreAnalyzeResponse;
  const find=(id:string)=>explorePlan(s).rankedFindings.find(f=>f.panel===id);
  assert.deepEqual(find("P07")?.anomaly,{date:"2026-10-08",basis:"归档主帖命中",observed:42,baseline:110,days:1,history:7});
  assert.equal(find("P07")?.evidenceId,undefined);
  assert.match(find("P03")!.title,/40%/);
  assert.deepEqual(find("P10")?.counts,[{label:"求推荐",value:4,evidenceId:"recommend"},{label:"功能诉求",value:3,evidenceId:undefined}]);
  assert.match(find("P10")!.title,/25%/);
  days[1].collection="partial";
  groups[0].share=0.9;
  assert.equal(find("P07")?.anomaly,undefined);
  assert.doesNotMatch(find("P03")!.title,/%/);
});
