import {test} from "node:test";
import assert from "node:assert/strict";
import type { ExploreAnalyzeResponse } from "../../packages/contracts/src/explore";
import { compareRedditCommunities, synthesizeSources } from "../../packages/contracts/src/source-synthesis";
import { verifySourceOverlap } from "../../src/modules/archive-analysis/source-overlap";
import { adaptExploreAnalysis } from "../../src/modules/reports/adapters";
import { renderStandaloneReportHtml } from "../../src/modules/reports/html-export";

function source(platform:"reddit"|"x"|"web",polarity="positive",model="M1",from="2026-09-01",
  experience:{usedDocuments:number;mixedConditions:boolean;conditions:string[]}|null={usedDocuments:3,mixedConditions:false,conditions:["wet roads"]}){
  const evidence_ref={id:"same-key",member_count:3};
  const study={studyId:platform,query:"shoes",retrieval:{purpose:"鞋楦与宽度"},
    sourceProfile:{sourceLabel:platform,engineLabel:"fixture",sourceMode:"x_api",rawDocuments:9,analyzedDocuments:9,
      sampleUnit:platform==="web"?"article_event":"document",impactNotes:[],timeRange:{activeDays:14,from,to:"2026-09-30"}},
    panels:[{panel_id:"P14",metrics:[{metric_id:"MI19",state:"ready",data:{feedback:[
      {model,brand:"B",attribute:"鞋楦与宽度",polarity,documents:3,threads:2,evidence_ref,experience}]}}]},
      {panel_id:"P10",metrics:[{metric_id:"PR02",state:"ready",data:{selection_conditions:{
        method:"selection_conditions_v1",total:8,rows:[{attribute:"预算",direct:3,direct_threads:2,direct_ref:evidence_ref}]}}}]},
      {panel_id:"P07",metrics:[{metric_id:"SL04",state:"ready",data:{basis:platform==="reddit"?"archive_matches":"sample",
        anomalies:[{date:"2026-09-28",collection:"complete",observed_history_days:10,alert:platform==="web"?-1:1,documents:3,evidence_ref}]}}]}]
  } as unknown as ExploreAnalyzeResponse;
  return {platform,study};
}

const verified:ExploreAnalyzeResponse["sourceOverlap"]=[{
  method:"cross_source_v1", members:["reddit","x"].map(studyId=>({studyId,evidenceId:"same-key",total:3,threads:2,checked:3})),
  complete:true,exact:0,near:0,linked:0,
}];
test("same model and attribute, competing directions, time and source gates",()=>{
  const a=source("reddit"), b=source("x","negative"), news=source("web");
  const run=(other:ReturnType<typeof source>)=>synthesizeSources([a,other],"鞋楦与宽度",verified)[0];
  assert.equal(run(b).status,"conflict");
  assert.equal(run(source("x")).status,"agreement");
  assert.equal(run(news).status,"gap");
  assert.equal(run(source("x","negative","M2")).status,"gap");
  assert.equal(run(source("x","negative","M1","2026-09-05")).status,"context");
  const direct={usedDocuments:3,mixedConditions:false,conditions:["wet roads"]};
  for(const state of [null,{...direct,conditions:[]},{...direct,conditions:["dry roads"]},
    {...direct,usedDocuments:2},{...direct,mixedConditions:true}]){
    assert.equal(run(source("x","negative","M1",undefined,state)).status,"context");
  }
  assert.deepEqual(run(b),synthesizeSources([b,a],"鞋楦与宽度",verified)[0]);
  assert.equal(run(b).signals[1].studyId,"x");
  b.study.panels[0].metrics[0].state="insufficient_data";
  assert.equal(run(b).status,"gap");
  b.study.panels[0].metrics[0].state="ready";
  b.study.query="different";
  assert.equal(run(b).status,"gap");
});
test("question changes the comparison, census never links sample evidence",()=>{
  const list=[source("reddit"),source("web"),source("x")];
  const needs=synthesizeSources(list,"选购时先问什么")[0];
  assert.match(needs.title,/预算/);
  assert.equal(needs.signals.length,2);
  const change=synthesizeSources(list,"异常波动")[0];
  assert.equal(change.signals.length,3);
  assert.equal(change.status,"context");
  assert.match(change.explanation,/方向相反.*统计总体不同/);
  assert.equal(change.signals[0].evidenceId,undefined);
});

test("same condition family is not a shared requirement without exact same-sentence member references",()=>{
  const a=source("reddit"),b=source("x");
  const q="推荐前先问什么";
  const check=()=>synthesizeSources([a,b],q,verified)[0];
  assert.equal(check().status,"context");
  const put=(study:typeof a.study,label:string,n=3)=>{
    study.panels[1].metrics[0].data={selection_conditions:{method:"selection_conditions_v1",total:7,
      rows:[{attribute:"连接与蓝牙",direct:5,direct_threads:4,direct_ref:{id:"all",member_count:5},
        direct_topics:[{label,documents:n,threads:2,evidence_ref:{id:"same-key",member_count:3}}]}]}};
  };
  put(a.study,"无线连接");put(b.study,"蓝牙");
  assert.equal(check().status,"context");
  assert.match(check().explanation,/同一大类/);
  put(a.study,"蓝牙");
  assert.equal(check().status,"agreement");
  assert.ok(check().signals.every(s=>s.evidenceId==="same-key"&&s.support===3));
  put(b.study,"蓝牙",4);
  assert.equal(check().status,"context");
  const views=[{community:"audiogear",study:a.study},{community:"audioforum",study:b.study}];
  assert.equal(compareRedditCommunities(views,q,verified)[0].status,"context");
  assert.equal(synthesizeSources([a,{...b,platform:"reddit"}],q,verified)[0].status,"gap");
  assert.deepEqual(compareRedditCommunities([views[0],views[0]],q,verified),[]);
});

test("a named request reaches the bounded overlap check ahead of more frequent topics",async()=>{
  const inputs=[source("reddit"),source("x")];
  const question="选购时应该先问多点连接吗？";
  const direct_topics=["无线连接","蓝牙","有线连接","多点连接"].map((label,i)=>({
    label,documents:5-i,threads:5-i,evidence_ref:{id:"topic-"+i,member_count:5-i},
  }));
  for(const {study} of inputs)study.panels[1].metrics[0].data={
    selection_conditions:{method:"selection_conditions_v1",total:8,
      rows:[{attribute:"连接与蓝牙",direct:6,direct_threads:6,direct_ref:{id:"all",member_count:6},direct_topics}]}};
  const audit=await verifySourceOverlap(inputs,question,async body=>{
    const {groups}=body as {groups:{evidenceId:string;total:number}[][]};
    assert.equal(groups.length,3);
    assert.ok(groups[0].every(r=>r.evidenceId==="topic-3"));
    return {method:"cross_source_v1",groups:groups.map(group=>({
      checked:group.map(r=>r.total),threads:group.map(r=>r.total),complete:true,exact:0,near:0,linked:0}))};
  });
  const check=synthesizeSources(inputs,question,audit)[0];
  assert.equal(check.status,"agreement");
  assert.ok(check.signals.every(s=>s.topic==="多点连接"&&s.support===2));
  assert.ok(audit);
  audit[0].members[1].threads=1;
  assert.equal(synthesizeSources(inputs,question,audit)[0].status,"context");
});

test("only the same explicit model pair in both scopes supports repeated direct comparison",()=>{
  const a=source("reddit"),b=source("x");
  const model=(ma:string,mb:string,state="reported")=>({model_pairs:[{brand_a:"Nike",brand_b:"Nike",
    model_a:ma,model_b:mb,state,relation_type:"compare",documents:3,evidence_ref:{id:"same-key",member_count:3}}]});
  for (const row of [a,b])row.study.panels[0].metrics[0].metric_id="MI14";
  a.study.panels[0].metrics[0].data=model("Pegasus 40","Pegasus 41");
  b.study.panels[0].metrics[0].data=model("Pegasus 41","Pegasus 40");
  const check=()=>synthesizeSources([a,b],"竞品对比",verified)[0];
  assert.equal(check().status,"agreement");
  assert.match(check().explanation,/不能据此推断偏好/);
  b.study.panels[0].metrics[0].data=model("Pegasus 40","Pegasus 41","negated");
  assert.equal(check().status,"gap");
  b.study.panels[0].metrics[0].data=model("Pegasus 40","Pegasus 42");
  assert.equal(check().status,"gap");
});
test("report adapter freezes the same source comparison and escapes the offline view",async()=>{
  const a=source("reddit","negative","<M1>"),b=source("x","positive","<M1>");
  const bundle=await adaptExploreAnalysis({...a.study,studyId:"multi",platformStudies:[a,b],sourceOverlap:verified},
    {} as Parameters<typeof adaptExploreAnalysis>[1],undefined);
  const scope=bundle.sectionsById.get("scope_overview")!;
  assert.match(scope.sourceChecks![0].text,/方向冲突/);
  assert.deepEqual(scope.sourceChecks![0].proofs,[]);
  const html=renderStandaloneReportHtml({id:"cross",title:"Cross",subtitle:"Test",summary:"test",mode:"pure_data",
    template:"commerce",provenance:{language:"zh",detailLevel:"compact"},createdAt:"2026-12-01T00:00:00Z",
    sections:[scope],scopes:bundle.scopes,evidence:[]});
  assert.match(html,/跨来源核查[\s\S]*方向冲突[\s\S]*&lt;M1&gt;/);
  assert.match(html,/部分来源未保存对应摘录/);
  // No matching comparison should leave an evidence gap, not a missing excerpt warning.
  b.study.query="unrelated";
  const empty=await adaptExploreAnalysis({...a.study,studyId:"multi",platformStudies:[a,b]},
    {} as Parameters<typeof adaptExploreAnalysis>[1],undefined);
  const section=empty.sectionsById.get("scope_overview")!;
  const gap=renderStandaloneReportHtml({id:"cross",title:"Cross",subtitle:"Test",summary:"test",mode:"pure_data",
    template:"commerce",provenance:{language:"zh",detailLevel:"compact"},createdAt:"2026-12-01T00:00:00Z",
    sections:[section],scopes:empty.scopes,evidence:[]});
  assert.match(gap,/依据不足/);
  assert.doesNotMatch(gap,/部分来源未保存对应摘录/);
});

test("legacy, partial, copied or mislabeled sources are not independent support",async()=>{
  const inputs=[source("reddit"),source("x")];
  const question="鞋楦与宽度";
  assert.equal(synthesizeSources(inputs,question)[0].status,"context");
  const checked=await verifySourceOverlap(inputs,question,async body=>{
    assert.deepEqual(body,{groups:[["reddit","x"].map(studyId=>({studyId,evidenceId:"same-key",total:3}))]});
    return {method:"cross_source_v1",groups:[{checked:[3,3],threads:[2,2],complete:true,exact:1,near:0,linked:0}]};
  });
  assert.ok(checked);
  const result=synthesizeSources(inputs,question,checked)[0];
  assert.equal(result.status,"context");
  assert.match(result.explanation,/同文/);
  assert.equal(await verifySourceOverlap(inputs,question,async()=>{throw Error("no worker")}),undefined);
  for(const variant of [{complete:false},{exact:1},{linked:1},{near:1},
    {members:verified![0].members.map(m=>({...m,threads:1}))},
    {members:verified![0].members.map(m=>({...m,studyId:"other"}))}]){
    assert.equal(synthesizeSources(inputs,question,[{...verified![0],...variant}])[0].status,"context");
  }
});

test("source comparison saved links are confined to their own study, with no fallback on count mismatch",async()=>{
  const inputs=[source("reddit"),source("x")];
  const runtime={resolveEvidence:async(_:unknown,{studyId,evidenceId}:{studyId:string;evidenceId:string})=>({
    id:evidenceId,total:studyId==="reddit"?3:9,items:[{document_id:"same-id",source_type:studyId,text:"a brief quotation",title:"test",created_utc:null}]
  })} as unknown as Parameters<typeof adaptExploreAnalysis>[2];
  const result=await adaptExploreAnalysis({...inputs[0].study,studyId:"multi",platformStudies:inputs,sourceOverlap:verified},
    {} as Parameters<typeof adaptExploreAnalysis>[1],runtime);
  const row=result.sectionsById.get("scope_overview")!.sourceChecks![0];
  assert.equal(row.expected,2);
  assert.equal(row.proofs.length,1);
  assert.equal(row.proofs[0].total,3);
  assert.equal(result.evidence.find(e=>e.id===row.proofs[0].ids[0])?.scopeId,"S1");
});
