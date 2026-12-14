import assert from "node:assert/strict";
import test from "node:test";
import {adaptExploreAnalysis} from "../../src/modules/reports/adapters";
import type {ExploreAnalyzeResponse} from "../../packages/contracts/src/explore";

test("chart sorting and truncation preserve exact member groups and time cells",async()=>{
  const sample=(id:string,documents:number)=>({term:id,documents,evidence_ref:{id,member_count:documents}});
  const panel=(panel_id:string,metric_id:string,data:unknown)=>({panel_id,metrics:[{metric_id,state:"ready",data}]});
  const study={studyId:"same",query:"test",sourceProfile:{sourceMode:"archive",sourceLabel:"Reddit",
    rawDocuments:24,analyzedDocuments:24,impactNotes:[],timeRange:{activeDays:1}},
    panels:[
      panel("P03","SR01",{groups:Array.from({length:15},(_,i)=>({group:String(i),documents:1}))}),
      panel("P04","SR04",{terms:[sample("slow",2),sample("fast",10)]}),
      panel("P06","SR25",{cells:[{weekday:1,hour:0,documents:3},{weekday:1,hour:0,documents:5}]}),
      panel("P14","PR13",{scenarios:Array.from({length:10},(_,i)=>({...sample(String(i),10-i),scenario:String(i)}))}),
    ]} as unknown as ExploreAnalyzeResponse;
  const {sectionsById}=await adaptExploreAnalysis(study,{} as Parameters<typeof adaptExploreAnalysis>[1],undefined);
  const charts=[...sectionsById.values()].flatMap(section=>section.charts);
  const chart=(id:string)=>charts.find(c=>c.id===id)!;
  assert.equal(sectionsById.get("community_audience")?.metrics[0].value,15);
  assert.deepEqual(chart("C_P04_TERMS").xLabels,["fast","slow"]);
  assert.deepEqual(chart("C_P04_TERMS").pointEvidence?.map(r=>r?.evidenceId),["fast","slow"]);
  assert.deepEqual(chart("C_P06_RHYTHM").heatmap?.values,[[0,1,8]]);
  assert.equal(chart("C_P14_SCENARIOS").pointEvidence?.length,8);
});
