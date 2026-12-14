import assert from "node:assert/strict";
import test from "node:test";
import { evidenceExcerpt, evidenceSource, reportCoverageLine } from "../../packages/contracts/src/report-presentation";
import { compareRows, sortValue, readingBrief, evidenceContexts } from "../../packages/contracts/src/report-reading";
import { renderStandaloneReportHtml } from "../../src/modules/reports/html-export";
import { evidenceUse } from "../../src/modules/reports/evidence-bindings";
import { researchReadings } from "../../packages/contracts/src/research-readings";
import { selectExecutiveFindings } from "../../src/modules/reports/summary-selection";
import { prepareBreakdowns } from "../../src/modules/reports/research-breakdowns";
import type { ExploreAnalyzeResponse, ExplorePanelResult, ExploreEvidenceItem } from "../../packages/contracts/src/explore";
import { synthesizeSectionNarrative, validateAndGroundNarrative, buildPureDataNarrative, readReportLlmConfig, synthesizeExecutiveSummary } from "../../src/modules/reports/llm";
import type { ReportScopeSummary, ReportSectionData } from "../../src/modules/reports/types";

test('online and offline report readers keep source identity and context without technical markers', () => {
  assert.equal(evidenceSource({platform:'x', community:'x', sourceLabel:'x'}), 'X');
  assert.equal(evidenceSource({platform:'reddit', community:'/r/Headphones', sourceLabel:'reddit'}), 'Reddit · r/Headphones');
  assert.equal(evidenceSource({platform:'web', community:'store', sourceLabel:'Web'}), 'Web · store');
  assert.equal(evidenceExcerpt({title:'Headsets', excerpt:'[Title] Headsets\n[Opening context] Bought mine.\n[Matched passage] Too tight.'}), 'Bought mine.\n\n匹配段落\nToo tight.');
  assert.equal(evidenceExcerpt({excerpt:'[Title] \n[Opening context] No problems.'}), 'No problems.');
  assert.equal(evidenceExcerpt({excerpt:'[Title] Speaker\n[Opening context] My review.'}), 'Speaker\n\nMy review.');
  assert.equal(evidenceExcerpt({excerpt:'A literal [Title] in an ordinary post.'}), 'A literal [Title] in an ordinary post.');
  assert.equal(reportCoverageLine([{sourceLabel:'reddit',analyzedCount:0,analyzedUnit:'篇'},{sourceLabel:'x',analyzedCount:7,analyzedUnit:'条'}]),
    'X 7 条 · Reddit 暂无有效样本');
});

function fixture(counts: number[]) {
  const scopes: ReportScopeSummary[] = counts.map((count, index) => ({
    id: 'S' + index, sourceLabel: ['资讯', 'Reddit', 'X'][index], sourceKind: 'pg_content', query: '耳机',
    range: { from: null, to: null, activeDays: count ? 1 : 0 }, dataVersion: 'v1', matchedCount: count,
    matchedStatus: 'exact', matchedUnit: '条', analyzedCount: count, analyzedUnit: '条', samplingNote: '', engineLabel: 'test',
  }));
  const data: ReportSectionData = {
    id: 'sentiment_reputation', moduleId: 'sentiment_reputation', state: 'ready', title: '口碑',
    scopeId: 'S0', description: '', stateMessage: '', engineSource: '', unit: '', denominatorLabel: '',
    sampleCount: 0, charts: [], evidenceIds: [], warnings: [], method: '',
    scopeBreakdown: scopes.map((s) => ({ scopeId: s.id, sourceLabel: s.sourceLabel, stateMessage: '',
      sampleCount: s.analyzedCount, denominatorLabel: '评价', metricIds: [s.id+'-M_NEG_RATE'], chartIds: [], evidenceIds: [] })),
    metrics: scopes.map((s) => ({ id: s.id+'-M_NEG_RATE', label: '负面评价占比', formatted: s.analyzedCount ? '0%' : '—',
      value: s.analyzedCount ? 0 : null, unit: '', denominator: '明确正负评价（n='+s.analyzedCount+'）' })),
  };
  return { scopes, data };
}

test('fallback highlights a measured zero, never an empty source, in any platform position', async () => {
  for (let i = 0; i < 3; i++) {
    const { scopes, data } = fixture([0, 1, 2].map((idx) => idx === i ? 12 : 0));
    data.narrative = buildPureDataNarrative(data, 'zh');
    assert.equal(data.narrative.findings.length, 1);
    assert.deepEqual(data.narrative.findings[0].scopeIds, [scopes[i].id]);
    const result = await synthesizeExecutiveSummary({ template: 'commerce', topic: '耳机', question: '', focus: '', language: 'zh',
      scopes, verifiedSections: [data], evidence: [], config: readReportLlmConfig({ source: 'disabled', enabled: false }) });
    assert.match(result.summaryNarrative.summary, /0%.*n=12/);
    assert.doesNotMatch(result.summaryNarrative.summary, /n=0|—/);
    assert.ok(result.actionsNarrative.findings.every(f => f.scopeIds.every(id => id === scopes[i].id)));
    assert.doesNotMatch(JSON.stringify(result.actionsNarrative), /高赞/);
  }
});

test('a scope with content but no accepted evaluations does not yield a ratio finding', () => {
  const { data } = fixture([40]);
  data.metrics[0].denominator = '明确正负评价（n=0）';
  assert.equal(buildPureDataNarrative(data,'zh').findings.length, 0);
});

test('single observation summary describes evidence limits before percentage claims', async () => {
  const { scopes, data } = fixture([0, 0, 1]);
  data.narrative = buildPureDataNarrative(data, 'zh');
  const result = await synthesizeExecutiveSummary({ template: 'commerce', topic: '耳机', question: '', focus: '', language: 'zh',
    scopes, verifiedSections: [data], evidence: [], config: readReportLlmConfig({ source: 'disabled', enabled: false }) });
  assert.match(result.summaryNarrative.summary, /个案/);
  assert.doesNotMatch(result.summaryNarrative.summary, /%/);
});

test('a measurement cannot inherit the first examples from its chapter', () => {
  const { data } = fixture([12]);
  data.scopeBreakdown![0].evidenceIds = ['E-01', 'E-02'];
  data.evidenceIds = ['E-01', 'E-02'];
  assert.deepEqual(buildPureDataNarrative(data, 'zh').findings[0].evidenceIds, []);
  data.metrics[0].evidenceIds = ['E-02'];
  assert.deepEqual(buildPureDataNarrative(data, 'zh').findings[0].evidenceIds, ['E-02']);
});

test('empty cluster counts are available as diagnostics, not priorities or recommended problems', async () => {
  const { data, scopes } = fixture([12]);
  data.id = data.moduleId = "pain_points";
  const id = 'S0-M_PAIN_CLUSTERS';
  data.scopeBreakdown![0].metricIds = [id];
  data.scopeBreakdown![0].evidenceIds = ['E-01'];
  data.metrics = [{id, label:'痛点簇', value:0, formatted:'0',unit:'类'}];
  data.narrative = buildPureDataNarrative(data, 'zh');
  const result = await synthesizeExecutiveSummary({template:'commerce',topic:'跑鞋',language:'zh',focus:'舒适度',question:'',
    scopes, verifiedSections:[data], evidence:[], config: readReportLlmConfig({source:'disabled', enabled:false})});
  assert.equal(data.metrics[0].value, 0);
  assert.doesNotMatch(JSON.stringify(result), /核实该问题|痛点簇/);
});

test('claim passages use Unicode offsets and only the specified coordinate space', () => {
  const focus = "🏕 " + "材料".repeat(65) + " Aurora fits well.";
  const raw = "Aurora", start = Array.from(focus.split(raw)[0]).length;
  const item = { focus, claim: { facts: [{start, end: start + raw.length, raw}] } } as unknown as ExploreEvidenceItem;
  const get = () => evidenceUse(item, "brand_competition", "ref1", "产品", "Aurora");
  assert.equal(get().start, start);
  assert.match(get().passage!, /Aurora fits well/);
  item.claim = { facts: [{ start, end:start+raw.length, raw, coordinate_space: "normalized" }] };
  assert.equal(get().passage, undefined);
  item.claim = { matches: [{ start:start+1, end:start+raw.length+1, raw }] };
  assert.equal(get().passage, undefined);
});

test('a price reading requires distinct discussions, matched market and month, and one observation per document', () => {
  const cohort = { kind:"实付", target_label:"Aurora Pro", currency:"EUR", documents:2, observations:2, threads:2,
    market:"DE", publication_month:"2026-10", amount_role:"point", median:72.5, evidence_ref:{id:"e",member_count:2} };
  const run = (one: object) => researchReadings([{metrics:[{metric_id:"MI24", state:"exploratory",
    data:{price_groups:[], cohorts:[one], fact_documents:6}}]}] as unknown as ExplorePanelResult[], "成交价", 28)[0];
  assert.match(run(cohort).observation.zh, /2026-10.*Aurora Pro.*DE.*EUR 72.5/);
  assert.match(run({...cohort, specification:"unspecified"}).observation.zh, /尚未确认的规格/);
  assert.match(run(cohort).observation.en, /Specification unknown/);
  assert.match(run({...cohort, specification:"256GB"}).observation.zh, /256GB/);
  for (const patch of [{threads:1}, {market:"unknown"}, {publication_month:"unknown"}, {observations:3}, {kind:"标价"},
    {amount_role:"high"}, {target:"category_reference"}, {currency:"unknown_dollar"}]) {
    assert.match(run({...cohort, ...patch}).observation.zh, /不足/);
  }
});

test('model comparisons preserve contradictory reviews and keep the source union separate from row counts', () => {
  for (const [attribute, question] of [["鞋楦与宽度","跑鞋鞋楦"], ["续航与电池","耳机续航"]]) {
    const signal = (model:string, polarity:string, id:string, name=attribute) => ({
      brand:"Aurora", model, attribute:name, polarity, documents:1, threads:1, evidence_ref:{id,member_count:1},
    });
    const feedback = [signal("Z","negative","z","其他"),signal("X","positive","x1"),
      signal("X","negative","x2"),signal("Y","negative","y"),signal("","negative","brand")];
    const panels = [{metrics:[
      {metric_id:"MI19",state:"ready",data:{feedback,feedback_coverage:[{attribute,documents:2,known_threads:1,missing_thread_documents:0}]}},
      {metric_id:"SL09",state:"exploratory",data:{target:"product_clauses"}},
      {metric_id:"MI24",state:"insufficient_data",data:{price_groups:[],fact_documents:1,evidence_ref:{id:"money",member_count:1}}},
    ]}] as unknown as ExplorePanelResult[];
    const study = {panels, retrieval:{purpose:question}, sourceProfile:{analyzedDocuments:10}} as ExploreAnalyzeResponse;
    const {readings, tables} = prepareBreakdowns(study);
    const lead = readings[0];
    assert.equal(lead.comparison?.attribute,attribute);
    assert.deepEqual(lead.comparison?.coverage,{documents:2, threads:1, missing:0});
    assert.match(lead.observation.zh,/Aurora X（正面 1 篇、负面 1 篇）.*Aurora Y.*个案/);
    assert.deepEqual(lead.supporting?.map(r => r.evidence_ref?.id),["x2","y"]);
    assert.deepEqual(tables[0].items[0].evidence_ref,feedback[1].evidence_ref);
    assert.equal(feedback[0].model,"Z");
    assert.equal(researchReadings(panels,"价格与" + question,10)[0].id,"M_PAID_SUPPORT");
    panels[0].metrics[0].data.feedback = feedback.filter(r => r.model !== "Y");
    assert.equal(researchReadings(panels,question,10)[0].comparison,undefined);
    panels[0].metrics[0].state = "failed";
    assert.equal(researchReadings(panels,question,10).some(r => r.section === "brand_attribute_matrix"),false);
  }
});

test('same-scope executive candidates compete on evidence before deduplication in either order', () => {
  const {data,scopes} = fixture([58]);
  data.id = data.moduleId = "price_purchase";
  const metric = data.metrics[0];
  data.metrics = [{...metric,id:"rate"}, {...metric,id:"docs",evidenceIds:["E-01"]}];
  data.scopeBreakdown![0].metricIds = ["rate","docs"];
  data.narrative = buildPureDataNarrative(data,"zh");
  const supported = data.narrative.findings.find(f => f.metricIds.includes("docs"))!;
  const unsupported = {...supported,metricIds:["rate"],evidenceIds:[]};
  for (const order of [[unsupported,supported],[supported,unsupported]]) {
    data.narrative.findings = [{...supported,evidenceIds:["wrong"]},...order];
    const result = selectExecutiveFindings("commerce",[data],scopes,"优先定价");
    assert.deepEqual(result.map(r => r.finding.evidenceIds), [["E-01"]]);
    const summary: ReportSectionData = {...data,id:"executive_summary",metrics:[],narrative:{...data.narrative,findings:result.map(r=>r.finding)}};
    assert.equal(readingBrief({sections:[data,summary],evidence:[{id:"E-01"}],provenance:{}}).notes[0].sectionId,"price_purchase");
  }
});

test('an analyst cannot pair a metric with a different member in the same source or invent a recommendation', () => {
  const constraints = { sectionId:"business_actions", fallbackHeading:"复核", allowedScopeIds:new Set(["S0"]),
    allowedMetricIds:new Set(["M1"]), allowedEvidenceIds:new Set(["E1","E2"]),
    metricEvidence:new Map([["M1", new Set(["E2"])]]) };
  const valid = {title:"试穿", text:"分尺码核对鞋楦宽度", kind:"recommendation", metricIds:["M1"], evidenceIds:["E2"]};
  const checked = validateAndGroundNarrative({summary:"以试穿记录复核", findings:[
    valid, {...valid, title:"错配", evidenceIds:["E1"]}, {...valid,title:"无依据",metricIds:[], evidenceIds:[]},
  ]}, constraints);
  assert.ok(checked.ok);
  assert.deepEqual(checked.narrative.findings.map(x => x.title), ["试穿"]);
});

test('commercial measurements do not convert prices, plans or mention counts into outcomes', () => {
  const constraints = {sectionId:'brand_competition',fallbackHeading:'品牌',allowedScopeIds:new Set(["S1"]),
    allowedMetricIds:new Set<string>(), allowedEvidenceIds:new Set<string>()};
  for (const summary of ["用户预算证明实际成交价偏高", "品牌提及量表明销量领先", "计划换牌说明已经转向竞品",
    "Mentions prove market leadership", "Budgets confirm the selling price"]) {
    assert.equal(validateAndGroundNarrative({summary}, constraints).ok, false, summary);
  }
  assert.equal(validateAndGroundNarrative({summary:"品牌提及量不能证明销量领先。"}, constraints).ok, true);
});

test("each response is charged once even if repair fails, is truncated, or cannot be parsed", async () => {
  const {data, scopes} = fixture([12]);
  const config = readReportLlmConfig(null, {REPORT_LLM_BASE_URL:"https://research-model.example.test/v1",
    REPORT_LLM_MODEL:"test", REPORT_LLM_API_KEY:"test"});
  for (const level of ["chapter","digest"]) for (const problem of ["timeout","malformed","truncated","first_json"]) {
    let count = 0;
    const fetcher:typeof fetch = async () => {
      count++;
      if (count > 1 && problem === "timeout") throw new Error("no-response-private");
      const content = problem === "first_json" || count > 1 && problem === "malformed" ? "{" :
        JSON.stringify({summary: count > 1 ? "可核实" : "未绑定 57%"});
      return new Response(JSON.stringify({ id:"req-"+count, model:"wire-model",
        usage:{prompt_tokens:6,completion_tokens:2,total_tokens:8},
        choices:[{finish_reason:count > 1 && problem === "truncated" ? "length" : "stop",message:{content}}]}));
    };
    const base = { template:"commerce" as const, topic:"test", language:"zh" as const, config,
      question:"",focus:"",scopes,fetcher,evidence:[] };
    const call = level === "chapter" ? (await synthesizeSectionNarrative({...base,section:data})).call :
      (await synthesizeExecutiveSummary({...base,verifiedSections:[data],includeBusinessActions:false})).calls[0];
    const responses = problem === "timeout" || problem === "first_json" ? 1 : 2;
    assert.equal(count,problem === "first_json" ? 1 : 2,level+" "+problem);
    assert.equal(call.model,"wire-model");
    assert.equal(call.externalCalls,count,level+" "+problem);
    assert.deepEqual(call.requestIds, Array.from({length:responses},(_,i)=>"req-"+(i+1)));
    assert.equal(call.totalTokens,responses*8);
    assert.equal(call.usageUnknown,problem === "timeout");
    assert.notEqual(call.status,"ok");
    assert.doesNotMatch(JSON.stringify(call),/no-response-private/);
  }
});

test('unconfirmed usage never triggers a repair request and negative usage cannot replenish a budget', async () => {
  const {data,scopes} = fixture([12]);
  const config = readReportLlmConfig(null, {REPORT_LLM_BASE_URL:"https://research-model.example.test/v1",
    REPORT_LLM_MODEL:"test", REPORT_LLM_API_KEY:"test"});
  for (const usage of [undefined,{prompt_tokens:-8,completion_tokens:2,total_tokens:-6},
    {prompt_tokens:5,completion_tokens:1,total_tokens:1}]) {
    let requests = 0;
    const result = await synthesizeSectionNarrative({template:"commerce",question:"",focus:"",language:"zh",
      topic:"test",section:data,scopes,evidence:[],config,fetcher:async () => {
        requests++;
        return new Response(JSON.stringify({usage,choices:[{message:{content:JSON.stringify({summary:"伪造 70%"})}}]}));
      }});
    assert.equal(requests,1);
    assert.equal(result.call.status,"fallback");
    assert.equal(result.call.usageUnknown,true);
    assert.ok(result.call.totalTokens >= result.call.promptTokens + result.call.completionTokens);
  }
});

test('reading keys distinguish dates, signs, currencies, and missing values',()=>{
  const sorted = (rows: string[], d:1|-1=1) => rows.sort((a,b)=>compareRows(sortValue(a),sortValue(b),d));
  assert.deepEqual(sorted(["2026-10-12","2026-10-02","2026-08-03"]),["2026-08-03","2026-10-02","2026-10-12"]);
  assert.deepEqual(sorted(["0","—","1,567.65","−7","12"],-1),["1,567.65","12","0","−7","—"]);
  assert.deepEqual(sorted(["USD 9","EUR 150","EUR 2","USD 1,002"]),["EUR 2","EUR 150","USD 9","USD 1,002"]);
});

test("the brief retains the evidence members and ignores unrelated contexts and action text",()=>{
  const {data} = fixture([14]);
  const f = {title:"Width",text:"One observation",kind:"observation",metricIds:[data.metrics[0].id],evidenceIds:["E2"],scopeIds:["S0"]};
  const pop = {studyId:"study",evidenceId:"r",label:"Width",total:2,savedEvidenceIds:["E2","missing"]};
  data.metrics[0].population=pop;
  const plan = readingBrief({sections:[data,{...data,id:"executive_summary",metrics:[],narrative:{findings:[f],summary:"ok"}},
    {...data,id:"business_actions",metrics:[],narrative:{summary:"next",findings:[{...f,evidenceIds:["E1"],text:"unrelated"}]}}],
    evidence:[{id:"E2"}],provenance:{}});
  assert.equal(plan.notes[0].next,undefined);
  assert.deepEqual(plan.notes[0].populations[0].savedEvidenceIds,["E2"]);
  assert.deepEqual(pop.savedEvidenceIds,["E2","missing"]);
  const uses = ["r","other"].map(evidenceId=>({evidenceId,moduleId:"a",reason:"word",passage:evidenceId}));
  assert.deepEqual(evidenceContexts(uses,["r"]).map(p=>p.passage),["r"]);
});

test('offline table keeps every row, escapes passages and binds evidence to the sorted row',()=>{
  const {scopes,data} = fixture([6]);
  data.scopeBreakdown![0].chartIds=["c"];
  data.charts = [{id:"c",title:"Amount",kind:"table",unit:"items",xLabels:[],series:[],
    table:{columns:["Price"], rows:Array.from({length:45},(_,i)=>["USD "+(i+1)])},
    pointEvidence:[{studyId:"s",evidenceId:"r",label:"one",savedEvidenceIds:["E2"],total:3}]}];
  const doc = {id:"test", title:"Test",mode:"pure_data",template:"custom",subtitle:"Test",summary:"A",provenance:{language:"en"},
    createdAt:"2026-12-01T00:00:00Z",scopes,sections:[data],evidence:[{id:"E2",documentId:"d",scopeId:"S0",moduleId:"a",
      platform:"web",sourceLabel:"Web",reason:"context",url:null,publishedAt:null,title:"test",excerpt:"test",
      uses:[{evidenceId:"r",moduleId:"a",reason:"word",passage:"</script><img src=x onerror=alert(0)>"}]}]};
  const html=renderStandaloneReportHtml(doc);
  assert.match(html,/lang="en"/);
  assert.match(html,/data-sort-key="45">USD 45/);
  assert.match(html,/data-ref-ids=.*Saved 1\/3/);
  assert.doesNotMatch(html,/<img src=x|onclick=/);
});
