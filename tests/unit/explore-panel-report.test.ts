import test from "node:test";
import assert from "node:assert/strict";
import { adaptExploreAnalysis, adaptStoriesAnalysis } from "../../src/modules/reports/adapters";
import { renderStandaloneReportHtml } from "../../src/modules/reports/html-export";
import { REPORT_MODULE_CATALOG, type AdaptedAnalysisBundle } from "../../src/modules/reports/types";
import type { ExploreAnalyzeResponse } from "../../packages/contracts/src/explore";
import { observedAlerts } from "../../packages/contracts/src/panel-comparisons";

const actor={allowedSourceIds:null} as Parameters<typeof adaptExploreAnalysis>[1];
const date=(n:number)=>"2026-08-"+String(n+1).padStart(2,"0");
const ref=(id:string,member_count=1)=>({id,member_count});
const days=Array.from({length:10},(_,i)=>({date:date(i),collection:"complete",observed_history_days:i,documents:i===7?20:2,
  baseline:i>=7?2.04:null,z:i===7?4:i>=7?0.2:null,alert:i===7?1:null,
  evidence_ref:ref("day"+i,i===7?20:2),history_evidence:ref("history"+i,i*2+(i>7?18:0))}));
const panel=(panel_id:string,metrics:Record<string,unknown>)=>({panel_id,metrics:Object.entries(metrics).map(([metric_id,data])=>({metric_id,data,state:"ready"}))});
const raw={
  studyId:"analysis",query:"item",dataVersion:"offline",sourceProfile:{sourceMode:"archive",sourceLabel:"Reddit",
    rawDocuments:70,analyzedDocuments:54,impactNotes:[],timeRange:{activeDays:10},engineLabel:"offline"},
  panels:[
    panel("P04",{SR04:{terms:Array.from({length:16},(_,i)=>({term:"key"+i,weight:20-i,df:i+1,evidence_ref:ref("term"+i,i+1)}))}}),
    panel("P06",{SR24:{topics:[{name:"A",topic_id:"a"},{name:"B",topic_id:"b"}],
      day_totals:[{date:date(0),documents:6},{date:date(1),documents:8}],
      cells:[5,1,2,6].map((documents,i)=>({date:date(i>>1),topic_id:i%2?"b":"a",documents,collection:"partial",evidence_ref:ref("change"+i,documents)}))},
      SR25:{hour_totals:[{weekday:5,hour:23,documents:3,evidence_ref:ref("sat",3)}]}}),
    panel("P07",{SL04:{days,eligible_days:3,anomalies:[days[7]]}}),
    panel("P11",{OD06:{resolution_groups:[
      {issue:"磨脚或起泡",method:"调整系带",status:"unresolved",documents:2,known_threads:2,dated_threads:2,
        first_day:date(0),last_day:date(7),repeated:true,missing_thread_documents:0,cost_example:"spent USD 18",evidence_ref:ref("fail",2)},
      {issue:"磨脚或起泡",method:"调整系带",status:"resolved",documents:1,known_threads:0,dated_threads:0,
        repeated:false,missing_thread_documents:1,evidence_ref:ref("fixed")},
    ]}}),
    panel("P12",{MI24:{cohorts:[{currency:"GBP",kind:"预算",observations:9,documents:6,known_threads:4,
      buckets:[2,4,0,3].map((mentions,i)=>({lower:i*10,upper:i*10+10,inclusive_upper:i===3,mentions,
        evidence_ref:ref("p"+i,[1,3,0,2][i])})),evidence_ref:ref("price",6)},
      {currency:"EUR",kind:"标价",observations:2,documents:1,buckets:[]}]}}),
    panel("P13",{MI14:{model_links:[
      {brand_a:"Nike",model_a:"Vomero 18",brand_b:"Nike",model_b:"Pegasus 41",relation_type:"switch",state:"planned",
        documents:2,known_threads:1,missing_thread_documents:1,evidence_ref:ref("planned",2)},
      {brand_a:"Nike",model_a:"Pegasus 41",brand_b:"Nike",model_b:"Vomero 18",relation_type:"co_mention",state:"unconfirmed",
        documents:1,known_threads:0,missing_thread_documents:1,evidence_ref:ref("mentions")},
    ]}}),
    panel("P14",{MI19:{brands:["A","B"],attributes:["noise"],cells:[
      {brand:"A",attribute:"noise",documents:5,net_sentiment:.334,opinion_denominator:3,positive:2,negative:1,evidence_ref:ref("cellA",5)},
      {brand:"B",attribute:"noise",documents:2,net_sentiment:1,opinion_denominator:2,positive:2,negative:0,evidence_ref:ref("cellB",2)},
      {brand:"B",attribute:"noise",documents:2,net_sentiment:1,opinion_denominator:0,evidence_ref:ref("stale",2)}]},
      PR13:{scenarios:[{scenario:"desk",documents:6,demand_documents:2,evidence_ref:ref("desk",6),demand_evidence_ref:ref("request",2)}]}}),
  ],
} as unknown as ExploreAnalyzeResponse;

function render(b:AdaptedAnalysisBundle,template:"commerce"|"social"|"custom"|"industry") {
  const sections=REPORT_MODULE_CATALOG.filter(m=>m.applicableTemplates.includes(template)).flatMap(m=>b.sectionsById.get(m.id)??[]);
  const html=renderStandaloneReportHtml({id:"study",title:"offline",subtitle:"",template,mode:"pure_data",createdAt:"2026-12-14",summary:"",
    scopes:b.scopes,sections,evidence:b.evidence,provenance:{}});
  const charts=sections.flatMap(s=>s.charts);
  assert.ok(charts.length);
  for(const chart of charts){
    assert.ok(html.includes(chart.title),chart.id);
    const n=chart.table?.rows.length ?? chart.heatmap?.values.length ?? chart.xLabels.length;
    for(const series of chart.series)assert.equal(series.data.length,n,chart.id);
    for(const pts of [chart.pointEvidence,...chart.series.map(s=>s.pointEvidence)]){
      if(!pts)continue;
      assert.equal(pts.length,n,chart.id);
      for(const point of pts)for(const id of point?.savedEvidenceIds??[]){
        const item=b.evidence.find(e=>e.id===id);
        assert.ok(item && (point?.snapshotOnly || item.uses?.some(u=>u.evidenceId===point?.evidenceId)),chart.id);
      }
    }
  }
  return html;
}

test("P04/06/07/12/14 use the same ordered populations online and in standalone report charts",async()=>{
  const refs=new Map<string,number>();
  JSON.stringify(raw,(k,v)=>{if(v?.id && v.member_count)refs.set(v.id,v.member_count);return v;});
  const runtime={resolveEvidence:async(_:unknown,{evidenceId:id}:{evidenceId:string})=>({
    id,total:refs.get(id)??0,items:[{source_type:"reddit_archive",document_id:"record-"+id,title:id,body:id}],
  })} as unknown as Parameters<typeof adaptExploreAnalysis>[2];
  const b=await adaptExploreAnalysis(raw,actor,runtime);
  const all=[...b.sectionsById.values()].flatMap(s=>s.charts);
  const get=(id:string)=>all.find(c=>c.id===id)!;
  const ids=(id:string)=>get(id).pointEvidence?.map(p=>p?.evidenceId);
  assert.deepEqual(ids("C_P04_TERMS"),Array.from({length:15},(_,i)=>"term"+i));
  assert.equal(get("C_P04_TERMS").series[0].data[14],15);
  assert.deepEqual(ids("C_P11_ATTEMPTS"),["fail","fixed"]);
  assert.deepEqual(get("C_P11_ATTEMPTS").table?.rows,[
    ["磨脚或起泡 · 调整系带 · 尝试后仍有障碍","spent USD 18","2","2","0","2026-08-01 – 2026-08-08","跨串相隔至少 7 天"],
    ["磨脚或起泡 · 调整系带 · 自述已解决","—","1","0","1","—","未确认跨周复现"],
  ]);
  assert.deepEqual(ids("C_P13_MODEL_LINKS"),["planned","mentions"]);
  assert.deepEqual(get("C_P13_MODEL_LINKS").table?.rows,[
    ["Nike Vomero 18 → Nike Pegasus 41 · 换用 · 计划中","2","1","1"],
    ["Nike Pegasus 41 · Nike Vomero 18 · 仅共提 · 待核验","1","0","1"]
  ]);
  assert.deepEqual(ids("C_P06_RHYTHM"),["sat"]);
  assert.deepEqual(ids("C_P06_CHANGE"),["change3","change0"]);
  assert.deepEqual(get("C_P06_CHANGE").table?.rows,[["B",1,6,5],["A",5,2,-3]]);
  const timeline=get("C_P07_TIMELINE");
  assert.equal(timeline.pointEvidence?.[7]?.evidenceId,"day7");
  assert.equal(timeline.series[1].pointEvidence?.[7]?.evidenceId,"history7");
  assert.equal(timeline.series[1].pointEvidence?.[6],null);
  assert.equal(timeline.series[1].data[7],2);
  assert.equal(get("C_P07_EVENTS").table?.rows[0][2],"2.0");
  assert.deepEqual(get("C_P12_DISTRIBUTION_1").series[0].data,[2,4,0,3]);
  assert.deepEqual(ids("C_P12_DISTRIBUTION_1"),["p0","p1",undefined,"p3"]);
  assert.equal(get("C_P12_DISTRIBUTION_1").pointEvidence?.[1]?.total,3);
  assert.equal(get("C_P12_PRICES").table?.rows[0][4],"4");
  assert.equal(get("C_P12_DISTRIBUTION_2"),undefined);
  assert.deepEqual(ids("C_P14_BRAND_ATTR_HEATMAP"),["cellA","cellB"]);
  assert.deepEqual(ids("C_P14_CELL_COUNTS"),["cellA","cellB"]);
  assert.deepEqual(ids("C_P14_SCENARIOS"),["desk"]);
  assert.deepEqual(ids("C_P14_SCENARIO_DEMAND"),["request"]);
  for(const template of ["commerce","social","custom"] as const){
    const html=render(b,template);
    assert.ok(html.includes("+0.33"));
    if(template!=="commerce"){
      assert.ok(html.includes("23:00"));
      assert.ok(html.includes("history7"));
      assert.ok(html.includes("两日均为部分覆盖"));
    }
    if(template!=="social")assert.ok(html.includes("[30, 40]"));
  }
});

test("Observed history excludes partial, missing and non-consecutive days, archive ledger has no sample bindings",async()=>{
  for(const collection of ["partial","missing"]){
    const result=observedAlerts(days.map((r,i)=>i===4?{...r,collection}:r));
    assert.equal(result.eligible,0);
    assert.deepEqual(result.anomalies,[]);
  }
  assert.equal(observedAlerts(days.filter((_,i)=>i!==4)).eligible,0);
  const study={...raw,panels:[panel("P07",{SL04:{basis:"archive_matches",days,anomalies:[days[7]],eligible_days:3}})]} as unknown as ExploreAnalyzeResponse;
  const b=await adaptExploreAnalysis(study,actor,undefined);
  const charts=b.sectionsById.get("anomaly_events")!.charts;
  assert.equal(charts.length,2);
  for(const c of charts)assert.ok(!c.pointEvidence && !c.series.some(s=>s.pointEvidence));
});

test("Industry charts use snapshot event members for the event table, time buckets and sources",async()=>{
  const now=new Date(Date.now()-3600000);
  const rows=["Open source audio interface","Running shoe marathon launch","Orbit update astronomy","City train timetable"].map((title,i)=>({
    platform:"web",title,title_from_link:false,excerpt:title,language:"en",links:[],id:"news"+i,source_id:"site"+i,
    label:"site"+i,source_group:"dev-infra",tier:"T1",participant:"site"+i,comparable:true,
    published_at:now,first_fetched_at:now,event_at:new Date(now.getTime()-i*3600000),
  }));
  const pool={query:async()=>({rows})} as unknown as Parameters<typeof adaptStoriesAnalysis>[0];
  const req={feedSelection:{asOf:new Date(now.getTime()+3600000).toISOString()}} as Parameters<typeof adaptStoriesAnalysis>[2];
  const b=await adaptStoriesAnalysis(pool,actor,req);
  const html=render(b,"industry");
  assert.ok(html.includes("本期重点事件清单"));
  const charts=[...b.sectionsById.values()].flatMap(s=>s.charts);
  for(const id of ["C_EVENTS_TABLE","C_NEWS_TREND","C_SRC_COMP"]){
    const chart=charts.find(c=>c.id===id)!;
    assert.ok(chart.pointEvidence?.some(Boolean),id);
    for(const [i,point] of (chart.pointEvidence??[]).entries()){
      assert.equal(point?.total ?? 0,chart.series[0]?.data[i]??1,id);
      if(point)assert.equal(point.savedEvidenceIds.length,point.total);
    }
  }
});

test("Consecutive-week change respects the ledger, duplicate dates and incomplete edges",async()=>{
  const full=Array.from({length:14},(_,i)=>({period:date(i),documents:i<7?10:8,collection:"complete"}));
  const sample=full.map((r,i)=>({...r,documents:i+1}));
  async function inspect(archive:typeof full,query="声量变化趋势？"){
    const input={...raw,query,panels:[panel("P01",{SL01:{basis:"archive_matches",archive:{days:archive,total:126},days:sample}})]} as unknown as ExploreAnalyzeResponse;
    const b=await adaptExploreAnalysis(input,actor,undefined);
    const section=b.sectionsById.get("discussion_trend")!;
    return section.metrics.find(m=>m.id==="M_P01_WEEK_CHANGE");
  }
  const drop=await inspect([...full,{period:date(14),documents:400,collection:"partial"}]);
  assert.equal(drop?.value,-14);
  assert.equal(drop?.population,undefined);
  assert.match(drop!.denominator!,/2026-08-01.*2026-08-14/);
  assert.equal(await inspect(full,"峰值是哪天？"),undefined);
  assert.equal(await inspect([...full,full[10]]),undefined);
  assert.equal(await inspect(full.filter((_,i)=>i!==8)),undefined);
  for(const collection of ["partial","missing"]){
    assert.equal(await inspect(full.map((r,i)=>i===6?{...r,collection}:r)),undefined);
  }
});
