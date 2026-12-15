import test from "node:test";
import assert from "node:assert/strict";
import type { ExploreAnalyzeResponse, ExplorePanelId } from "../../packages/contracts/src/explore";
import { explorePlan, questionPanels, type ExploreFinding } from "../../packages/contracts/src/explore-plan";
import { timeline } from "../../packages/contracts/src/explore-intent";
import { readingSequence } from "../../packages/contracts/src/reading-sequence";
import { purposeOrder, researchReadings } from "../../packages/contracts/src/research-readings";
import type { SourceCheck } from "../../packages/contracts/src/source-synthesis";
import { adaptExploreAnalysis } from "../../src/modules/reports/adapters";
import { headlineMetrics } from "../../src/modules/reports/summary-selection";

const found=(panel:ExplorePanelId, strength:number, membership?:string,status:ExploreFinding['status']='supported'):ExploreFinding=>
  ({panel,strength,membership,status,title:panel,action:"",detail:""});
const source=(source:string,...findings:ExploreFinding[])=>({source,isEvent:false,findings});

test("direct proof, missing proof, language overlap and cross-source checks change what leads",()=>{
  const x=source("X",found("P13",3,"models"),found("P03",6));
  const archive=source("Reddit",found("P09",8,"a"),found("P05",8,"b"),found("P04",7,"b"),found("P03",6,"a"));
  assert.deepEqual(readingSequence([archive,x],"which models are compared?").selected,["P13"]);
  assert.deepEqual(readingSequence([x,archive],"which models are compared?").selected,["P13"]);
  const open=readingSequence([archive],"");
  assert.deepEqual(open.selected,["P09","P05"]);
  const missing=readingSequence([archive],"哪款更好？");
  assert.equal(missing.missing,true);
  assert.deepEqual(missing.selected,[]);
  const weak=readingSequence([source("news",found("P13",3,"brand","lead"))],"型号对比");
  assert.equal(weak.indirectPair,true);
  const emphasized=readingSequence([archive],"",[{status:"conflict",signals:[{panel:"P03"}]}] as SourceCheck[]);
  assert.equal(emphasized.selected[0],"P03");
  assert.ok(!emphasized.selected.includes("P09"));
  assert.equal(readingSequence([source("r",found("P12",20,"e","gap"),found("P03",18))],"促销前后如何").selected[0],"P12");
});

test("question focus is shared with the report across both languages",()=>{
  for(const [purpose,id,section] of [
    ["after setup failures","P11","pain_points"],["哪些痛点容易复发？","P11","pain_points"],
    ["promo dates","P12","price_purchase"],["预算与需求","P12","price_purchase"],
    ["volume dropped","P01","discussion_trend"],["声量异常","P07","discussion_trend"],
    ["Which models are compared?","P13","brand_competition"],["宽度与尺码反馈和选购","P14","brand_attribute_matrix"],
    ["What to ask about fit","P10","active_demand"],
  ]){
    assert.equal(questionPanels(purpose)[0],id,purpose);
    assert.equal(purposeOrder(purpose)[0],section,purpose);
  }
});

const date=(n:number)=>"2026-08-"+String(n).padStart(2,"0");
const days=Array.from({length:15},(_,i)=>({date:date(i+1),collection:"complete",documents:i+1}));
const metrics=(rows:typeof days)=>new Map([["SL01",{basis:"archive_matches",archive:{days:rows},days:[]}]]);
test("week and campaign windows exclude gaps, duplicate days, invalid counts and unfinished end dates",()=>{
  const full=timeline(metrics(days));
  assert.deepEqual(full.compare(date(8)),{before:28,anchor:8,after:84});
  assert.equal(full.latestWeeks()?.before,35);
  assert.equal(full.latestWeeks()?.after,84);
  for(const broken of [days.filter(d=>d.date!==date(3)),[...days,days[5]],
    days.map((r,i)=>i===2?{...r,collection:"partial"}:r),
    days.map((r,i)=>i===4?{...r,documents:-1}:r)]){
    const check=timeline(metrics(broken));
    assert.equal(check.latestWeeks(),undefined);
    assert.equal(check.compare(date(8)),undefined);
  }
  const partial=timeline(metrics([...days,{date:date(16),documents:999,collection:"partial"}]));
  assert.equal(partial.latestWeeks()?.end,date(15));
});

const matched=(id:string,documents:number)=>({documents,evidence_ref:{id,member_count:documents,membership_key:id+"-set"}});
const panel=(panel_id:string,metrics:Record<string,unknown>)=>({panel_id,metrics:Object.entries(metrics).map(([metric_id,data])=>({metric_id,data,state:"ready"}))});
function fixture(purpose:string){
  const daily=[...days,{date:date(16),documents:999,collection:"partial"}];
  return {
    studyId:"s",query:"product",dataVersion:"test",retrieval:{purpose},sourceProfile:{sourceMode:"archive",sourceLabel:"Reddit",
      rawDocuments:65,analyzedDocuments:30,impactNotes:[],timeRange:{activeDays:16},engineLabel:"test"},
    panels:[
      panel("P01",{SL01:{basis:"archive_matches",archive:{days:daily,total:1119},days:[{date:date(16),documents:30}]}}),
      panel("P05",{SR08:{topics:[{name:"分散讨论 · 1",...matched("mixed",21),naming:{status:"mixed"}},
        {name:"battery noise",...matched("cluster",9),naming:{status:"distinct",phrase:"battery noise",...matched("phrase",3)}}]}}),
      panel("P11",{OD06:{inspection_groups:[{name:"起雾",...matched("fog",4)}],
        post_setup_groups:[{name:"掉线",threads:2,thread_coverage:3,...matched("disconnect",3)}]}}),
      panel("P12",{PR24:{promotion_days:[{date:date(3),...matched("early",8)},{date:date(8),...matched("offer",2)}]}}),
      panel("P13",{MI14:{model_pairs:[{brand_a:"A",brand_b:"A",model_a:"7",model_b:"8",...matched("sameBrand",4)}]}}),
    ],
  } as unknown as ExploreAnalyzeResponse;
}

test("a requested attribute outranks unrelated pairs and never borrows their evidence",()=>{
  const purpose="对比哪款更适合宽脚";
  const study=fixture(purpose);
  const feedback=["1","2"].map(model=>({model,brand:"A",attribute:"耐用与磨损",polarity:"positive",threads:3,...matched("wear-"+model,3)}));
  study.panels=[panel("P09",{SL09:{target:"product_clauses"}}),panel("P14",{MI19:{feedback}})] as unknown as ExploreAnalyzeResponse["panels"];
  assert.equal(questionPanels(purpose)[0],"P14");
  assert(!researchReadings(study.panels,purpose,30).some(r=>r.id==="M_MODEL_FEEDBACK"));
  assert(!explorePlan(study).findings.some(f=>f.panel==="P14"));
  feedback.push({brand:"A",model:"1",attribute:"鞋楦与宽度",polarity:"negative",threads:1,...matched("width",1)});
  const result=explorePlan(study).findings.find(f=>f.panel==="P14")!;
  assert.equal(result.evidenceId,"width");
  assert.equal(result.status,"lead");
  assert.match(result.detail,/尚无同属性/);
});

test("shared question-specific readings bind the matching originals, never a larger parent set",async()=>{
  for(const [question,panelId,section,metric,chart,ref,count] of [
    ["哪些话题","P05","topic_clusters","M_TOPIC_EXPRESSION","C_TOPIC_EXPRESSIONS","phrase",3],
    ["配置后故障","P11","pain_points","M_ISSUE_CHECK","C_ISSUE_CHECKS","disconnect",3],
    ["促销前后","P12","price_purchase","M_OFFER_MENTIONS","C_OFFER_MENTIONS","offer",2],
    ["比较型号","P13","brand_competition","M_COMPARED_MODELS","C_MODEL_PAIRS","sameBrand",4]
  ] as const) {
    const study=fixture(question);
    const answer=explorePlan(study).findings[0];
    assert.equal(answer.panel,panelId,question);
    assert.equal(answer.support,count);
    assert.equal(answer.evidenceId,ref);
    const refs=new Map<string,number>();
    JSON.stringify(study,(_,v)=>{if(v?.id && v.member_count)refs.set(v.id,v.member_count);return v});
    const runtime={resolveEvidence:async(_:unknown,{evidenceId:id}:{evidenceId:string})=>({
      id,total:refs.get(id)??0,items:[{source_type:"reddit_archive",document_id:"record-"+id,title:id,body:id}],
    })} as unknown as Parameters<typeof adaptExploreAnalysis>[2];
    const bundle=await adaptExploreAnalysis(study,{allowedSourceIds:null} as Parameters<typeof adaptExploreAnalysis>[1],runtime);
    const target=bundle.sectionsById.get(section)!;
    const m=target.metrics.find(m=>m.id===metric)!;
    assert.equal(m.population?.evidenceId,ref);
    assert.equal(m.value,count);
    assert.equal(target.charts.find(c=>c.id===chart)?.pointEvidence?.[0]?.evidenceId,ref);
    assert.equal(headlineMetrics(target).at(0)?.metric.id,metric);
    const trend=bundle.sectionsById.get("discussion_trend")!;
    assert.equal(trend.metrics.find(m=>m.id==="M_P01_PEAK")?.value,15);
    assert.equal(trend.metrics.find(m=>m.id==="M_P01_WEEK_CHANGE")?.value,49);
    assert.equal(trend.charts[0].series[0].data.at(-1),999);
  }
});

test("mixed groups and a phrase with a wrong member count do not become a coherent theme",()=>{
  const study=fixture("有哪些主题？");
  const topics=study.panels[1].metrics[0].data.topics as {naming:{documents:number}}[];
  topics[1].naming.documents=8;
  const answer=explorePlan(study).findings[0];
  assert.equal(answer.panel,"P05");
  assert.equal(answer.status,"gap");
  assert.equal(answer.evidenceId,undefined);
});
