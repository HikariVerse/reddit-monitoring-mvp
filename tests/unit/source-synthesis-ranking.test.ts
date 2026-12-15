import assert from "node:assert/strict";
import {test} from "node:test";
import type {ExploreAnalyzeResponse} from "../../packages/contracts/src/explore";
import {synthesizeSources,sourceCheckText} from "../../packages/contracts/src/source-synthesis";
import {verifySourceOverlap} from "../../src/modules/archive-analysis/source-overlap";
import {adaptExploreAnalysis} from "../../src/modules/reports/adapters";

const ref=(id:string,n:number,key=id)=>({id,member_count:n,membership_key:key});
const phrase=(term:string,n:number,key=term)=>({term,documents:n,evidence_ref:ref(term,n,key)});
function pair(query="ChatGPT",brand="ChatGPT / OpenAI",alias=query){
  return (["reddit","x"] as const).map(platform=>{
    const n=platform==="reddit"?1015:25;
    const study={
      studyId:platform,query,retrieval:{coreTerms:[query],relatedTerms:["voice mode"]},semanticContext:{coreAliases:[]},
      sourceProfile:{sourceLabel:platform,engineLabel:"fixture",sourceMode:"x_api",rawDocuments:n,analyzedDocuments:n,
        sampleUnit:"document",impactNotes:[],timeRange:{activeDays:14,from:"2026-09-01",to:"2026-09-30"}},
      panels:[
        {panel_id:"P13",metrics:[{metric_id:"MI05",state:"ready",data:{brands:[
          {brand,documents:n,aliases_matched:[alias],evidence_ref:ref("brand",n)}]}}]},
        {panel_id:"P04",metrics:[{metric_id:"SR06",state:"ready",data:{}}]},
      ]
    } as unknown as ExploreAnalyzeResponse;
    return {platform,study};
  });
}

test("query restatements only describe coverage, even through mixed names, aliases and spelling changes",async()=>{
  for(const inputs of [pair(),pair("AirPods","Apple","AIRPODS"),pair("Chat GPT","CHATGPT / OpenAI"),
    pair("OpenAI","ChatGPT / OpenAI","ChatGPT")]){
    const result=synthesizeSources(inputs);
    assert.equal(result.length,1);
    assert.equal(result[0].status,"context");
    assert.equal(result[0].coverageOnly,true);
    assert.match(sourceCheckText(result[0]),/检索对象覆盖.*不能证明偏好/);
    assert.deepEqual(result[0].signals.map(s=>[s.support,s.total]),[[1015,1015],[25,25]]);
    let calls=0;
    const audit=await verifySourceOverlap(inputs,undefined,async()=>{calls++;});
    assert.equal(audit,undefined);
    assert.equal(calls,0);
    assert.equal(synthesizeSources(inputs,"选购时应该先问什么？")[0].status,"gap");
  }
});

test("a specific cross-source expression replaces 100% brand coverage before verification and in the report",async()=>{
  const inputs=pair();
  for(const {study} of inputs){
    const names=study.panels[0].metrics[0].data.brands as unknown[];
    names.push({brand:"Claude",documents:18,evidence_ref:ref("other",18)});
    study.panels[1].metrics[0].data={
      bigrams:[phrase("Chat GPT",22),phrase("OpenAI ChatGPT",19),phrase("voice mode",3,"same-members")],
      trigrams:[phrase("voice mode latency",3,"same-members")],noun_phrases:[phrase("ChatGPT",20)]};
  }
  const selected=synthesizeSources(inputs);
  assert.equal(selected[0].signals[0].kind,"phrase");
  assert.equal(selected.length,2);
  assert.ok(selected.every(c=>!c.coverageOnly));
  assert.equal(selected[1].signals[0].label,"Claude");
  assert.deepEqual(selected,synthesizeSources([...inputs].reverse()));
  const audit=await verifySourceOverlap(inputs,undefined,async body=>{
    const groups=(body as {groups:{total:number;evidenceId:string}[][]}).groups;
    assert.equal(groups.length,2);
    assert.ok(groups[0].every(i=>i.evidenceId.startsWith("voice mode")));
    assert.ok(groups[1].every(i=>i.evidenceId==="other"));
    return {method:"cross_source_v1",groups:groups.map(g=>({checked:g.map(m=>m.total),threads:[2,2],complete:true,exact:0,linked:0,near:0}))};
  });
  assert.ok(audit);
  const checked=synthesizeSources(inputs,"",audit);
  assert.ok(checked.every(r=>r.status==="context"));
  const report=await adaptExploreAnalysis({...inputs[0].study,platformStudies:inputs,sourceOverlap:audit},
    {} as Parameters<typeof adaptExploreAnalysis>[1],undefined);
  assert.deepEqual(report.sectionsById.get("scope_overview")?.sourceChecks?.map(r=>r.text),checked.map(sourceCheckText));
});

test("only anchored aliases are coverage; related terms, product families and actual model pairs keep their roles",()=>{
  for(const [query,alias] of [["EcoFlow","正浩"],["ChatGPT / OpenAI","OpenAI"]]){
    const aliases=pair(query,query);
    for(const {study} of aliases){
      if(query==="EcoFlow")study.semanticContext!.coreAliases=[alias];
      study.panels[1].metrics[0].data={noun_phrases:[phrase(alias,2)]};
    }
    aliases[1].study.panels[0].metrics[0].data={brands:[{brand:query,documents:1,evidence_ref:ref("single",1)}]};
    const check=synthesizeSources(aliases)[0];
    assert.equal(check.coverageOnly,true);
    assert.equal(check.signals[0].label,alias);
  }
  const inputs=pair("EcoFlow","EcoFlow","DELTA 3");
  for(const {study} of inputs){
    study.semanticContext!.coreAliases=["正浩"];
    study.panels[1].metrics[0].data={bigrams:[phrase("正浩",20),phrase("EcoFlow RIVER",2)]};
  }
  inputs[1].study.sourceProfile.timeRange.from="2026-09-12";
  const context=synthesizeSources(inputs,"品牌与竞品比较");
  assert.equal(context.length,1);
  assert.equal(context[0].signals[0].label,"EcoFlow RIVER");
  assert.equal(context[0].status,"context");
  assert.match(context[0].explanation,/日期不同.*仅有共同用词/);
  for(const {study} of inputs){
    study.panels[0].metrics.push({...study.panels[0].metrics[0],metric_id:"MI14",data:{model_pairs:[
      {brand_a:"EcoFlow",model_a:"DELTA 2",brand_b:"EcoFlow",model_b:"DELTA 3",state:"reported",
       relation_type:"compare",documents:2,evidence_ref:ref("same-brand-models",2)}]}});
  }
  const check=synthesizeSources(inputs,"品牌与竞品比较")[0];
  assert.equal(check.signals[0].kind,"comparison");
  assert.equal(check.status,"context");
});

test("names and similar-looking strings never link different scopes or turn the same operator into corroboration",()=>{
  const inputs=pair("Go","Google","Google");
  const check=synthesizeSources(inputs)[0];
  assert.equal(check.coverageOnly,undefined);
  assert.equal(check.status,"context");
  inputs[1].study.query="Google";
  assert.equal(synthesizeSources(inputs)[0].status,"gap");
  inputs[1].study.query="Go";
  inputs[1].study.studyId=inputs[0].study.studyId;
  assert.equal(synthesizeSources(inputs)[0].status,"gap");
});

test("demonstration labels and query restatements do not displace a supported product phrase",()=>{
  const inputs=pair("River","River");
  for(const {study} of inputs) {
    study.panels[0].metrics[0].data={};
    study.panels[1].metrics[0].data={bigrams:[
      phrase("模拟 / river",24),phrase("【演示资料】 River",22),phrase("DEMO River",21),
      phrase("River / 新闻",18),phrase("river",17),phrase("River Pro",3),
    ]};
  }
  const checks=synthesizeSources(inputs);
  assert.deepEqual(checks.map(c=>c.title),["共同表达 · River Pro"]);
  assert.ok(checks[0].signals.every(s=>s.evidenceId==="River Pro"&&s.support===3));
});

test("shared wording on a mixed subject needs a single identifiable meaning before overlap checks",async()=>{
  for(const query of ["Apple","苹果"]){
    const inputs=pair(query,"Apple");
    for(const {study} of inputs){
      // Older snapshots may only record the user's spelling.
      study.retrieval!.coreTerms=[query];
      study.panels[1].metrics[0].data={bigrams:[
        phrase("模拟 / apple",23),phrase("苹果 / Apple",22),phrase("apples",20),
        phrase("apple quality",15),phrase("价格 / 变化",11),phrase("iPhone / 果园",5),
      ]};
    }
    assert.equal(synthesizeSources(inputs)[0].status,"gap");
    let calls=0;
    await verifySourceOverlap(inputs,undefined,async()=>{calls++;});
    assert.equal(calls,0);
    for(const {study} of inputs){
      study.panels[1].metrics[0].data.trigrams=[phrase("iPhone battery replacement",4),phrase("苹果 / 冷藏 / 温度",3)];
    }
    const checks=synthesizeSources(inputs);
    assert.deepEqual(checks.map(c=>c.signals[0].label),["iPhone battery replacement","苹果 / 冷藏 / 温度"]);
    assert.ok(checks.every(c=>c.status==="context"));
  }
});
