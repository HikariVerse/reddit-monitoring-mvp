import { readingBrief } from "../../packages/contracts/src/report-reading";
import { buildPureDataNarrative } from "../../src/modules/reports/llm";
import { selectExecutiveFindings } from "../../src/modules/reports/summary-selection";
import assert from "node:assert/strict";
import test from "node:test";
import { storedDayCoverage, type ExploreOnlineInput } from "../../src/modules/archive-analysis/explore-routes";
import { adaptExploreAnalysis } from "../../src/modules/reports/adapters";
import { explorePlan } from "../../packages/contracts/src/explore-plan";
import type { ExploreAnalyzeResponse } from "../../packages/contracts/src/explore";

test("authorized local observation requires whole days, timestamps and no truncation or extra sample",()=>{
  const cutoff="2026-10-05T12:00:00Z";
  const input={rawCount:2,docs:[1,3].map(n=>({created_utc:Date.parse("2026-10-0"+n)/1000,observed_at:Date.parse(cutoff)/1000}))} as ExploreOnlineInput;
  const req={sourceMode:"x_api" as const,query:"topic",from:"2026-10-01T12:00:00Z"};
  assert.deepEqual(storedDayCoverage(input,req,cutoff),{"2026-10-01":"partial","2026-10-03":"complete"});
  assert.equal(storedDayCoverage({...input,isSampled:true},req,cutoff)["2026-10-03"],"partial");
  assert.equal(storedDayCoverage({...input,secondaryPass:{source:"pg",terms:[],read:2,added:1}},req,cutoff)["2026-10-03"],"partial");
});

test("question, report and charts use census peaks without borrowing sample evidence",async()=>{
  const study={studyId:"daily",query:"test",retrieval:{purpose:"趋势与异常"},sourceProfile:{sourceMode:"archive",sourceLabel:"归档",
    rawDocuments:3,analyzedDocuments:2,isSampled:true,sampleCap:3,impactNotes:[],timeRange:{activeDays:1}},
    panels:[{panel_id:"P01",metrics:[{metric_id:"SL01",state:"ready",data:{basis:"archive_matches",
      days:[{period:"Oct 1",documents:2,evidence_ref:{id:"sample-only",member_count:2}},
        {period:"Oct 2",documents:0,evidence_ref:{id:"wrong",member_count:2}},
        {period:"Oct 3",documents:null,evidence_ref:{id:"missing",member_count:2}}],
      archive:{total:47,days:[{period:"Oct 1",documents:7},{period:"Oct 2",documents:40},{period:"Oct 3",documents:null}]}}}]},
      {panel_id:"P07",metrics:[{metric_id:"SL04",state:"insufficient_data",data:{basis:"archive_matches",eligible_days:0,anomalies:[]}}]}],
  } as unknown as ExploreAnalyzeResponse;
  assert.match(explorePlan(study).findings.find(f=>f.panel==="P01")!.title,/40/);
  const bundle=await adaptExploreAnalysis(study,{} as Parameters<typeof adaptExploreAnalysis>[1],undefined);
  const trend=bundle.sectionsById.get("discussion_trend")!;
  assert.equal(trend.sampleCount,47);
  assert.deepEqual(trend.charts[0].series[0].data,[7,40,null]);
  assert.deepEqual(trend.charts[1].series[0].data,[2,0,null]);
  assert.deepEqual(trend.charts[1].pointEvidence,[
    {studyId:"daily",evidenceId:"sample-only",label:"Oct 1",total:2,savedEvidenceIds:[]},null,null,
  ]);
  assert.equal(trend.charts[0].pointEvidence,undefined);
  trend.narrative=buildPureDataNarrative(trend,"zh");
  const findings=selectExecutiveFindings("commerce",[trend],bundle.scopes,"趋势与异常").map(x=>x.finding);
  const brief=readingBrief({sections:[{...trend,id:"executive_summary",metrics:[],narrative:{findings,summary:""}},trend],
    provenance:{},evidence:[]});
  assert.match(brief.notes[0].finding.text,/40 条。尚未形成有效异常基线/);
  assert.equal(brief.notes[0].members.length,0);
  const alerts=bundle.sectionsById.get("anomaly_events")!;
  assert.equal(alerts.metrics[0].value,null);
  assert.match(alerts.stateMessage,/尚未形成/);
});


test("news cannot contribute product readings and mixed targets keep independent methods in either order", async()=>{
  const makeStudy=(target:string,events=false)=>({
    query:"multi",studyId:target,sourceProfile:{sourceMode:events?"info_stream":"x_api",sourceLabel:target,engineLabel:target,
      sampleUnit:events?"article_event":undefined,rawDocuments:12,analyzedDocuments:12,impactNotes:[],timeRange:{activeDays:1}},
    panels:[{panel_id:"P09",metrics:[{metric_id:"SL07",state:"ready",data:{labels:[{label:"negative",documents:5}]}},
      {metric_id:"SL09",state:"ready", data:{target,negative_rate:0.5,denominator:10}}]}],
  }) as unknown as ExploreAnalyzeResponse;
  const adapt=(s:ExploreAnalyzeResponse)=>adaptExploreAnalysis(s,{} as Parameters<typeof adaptExploreAnalysis>[1],undefined);
  const news=makeStudy("discussion_only",true);
  assert.equal((await adapt(news)).sectionsById.has("sentiment_reputation"),false);
  const studies=[makeStudy("product_clauses"),makeStudy("in_scope_discussion")];
  for(const order of [studies,[...studies].reverse()]){
    const mixed=await adapt({...news,platformStudies:[{platform:"reddit",study:order[0]},{platform:"web",study:null,reason:"platform_unavailable"},{platform:"x",study:order[1]}]});
    const section=mixed.sectionsById.get("sentiment_reputation")!;
    assert.equal(section.title,"各来源评价与讨论情绪");
    assert.match(section.warnings.join(" "),/platform_unavailable/);
    assert.deepEqual(section.scopeBreakdown?.map(g=>g.target),order.map(s=>s.studyId));
    assert.deepEqual(section.scopeBreakdown?.map(g=>g.scopeId),["S1","S3"]);
    assert.ok(section.scopeBreakdown?.every(g=>g.method && g.engineLabel===g.target));
  }
});
