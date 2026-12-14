import test from "node:test";
import assert from "node:assert/strict";
import { chapterGroups, commerceSectionOrder } from "../../packages/contracts/src/report-reading";
import { applyBreakdowns, prepareBreakdowns } from "../../src/modules/reports/research-breakdowns";
import { renderStandaloneReportHtml } from "../../src/modules/reports/html-export";
import { buildPureDataNarrative } from "../../src/modules/reports/llm";
import { followUpChecks, selectExecutiveFindings } from "../../src/modules/reports/summary-selection";
import type { ReportScopeSummary, ReportSectionData } from "../../src/modules/reports/types";
import type { ExploreAnalyzeResponse } from "../../packages/contracts/src/explore";

const purpose = "需求研究：跑鞋选购时应先问哪些条件？";

test("commerce recommendations prioritize the question without adding unselected chapters", () => {
  const ids = ["scope_overview","price_purchase","brand_attribute_matrix","active_demand"];
  assert.deepEqual(commerceSectionOrder(ids,purpose),
    ["scope_overview","active_demand","brand_attribute_matrix","price_purchase"]);
  assert.deepEqual(commerceSectionOrder(ids,"价格趋势"),ids);
  assert.equal(ids[1],"price_purchase");
});

test("the demand chapter and HTML keep request counts and direct excerpts separate from intent totals", () => {
  const study = {retrieval:{purpose},sourceProfile:{analyzedDocuments:18},
    panels:[{metrics:[{metric_id:"PR02",state:"ready",data:{selection_conditions:{
      method:"selection_conditions_v1",total:11,rows:[{
        attribute:"鞋楦与宽度",documents:5,direct:3,threads:4,direct_threads:2,
        evidence_ref:{id:"width",member_count:5},direct_ref:{id:"directWidth",member_count:3},
      }],
    }}}]}]} as unknown as ExploreAnalyzeResponse;
  const section: ReportSectionData = {
    id:"active_demand",moduleId:"active_demand",state:"ready",title:"主动需求",scopeId:"S0",
    description:"",stateMessage:"",engineSource:"",unit:"",denominatorLabel:"",
    sampleCount:18,charts:[],evidenceIds:[],warnings:[],method:"",
    metrics:[{id:"intent",label:"旧意图统计",value:8,unit:"篇",formatted:"8",denominator:"核心样本"}],
  };
  applyBreakdowns(new Map([[section.id,section]]),prepareBreakdowns(study),(_id,row) => {
    const ref = row.evidence_ref as {id:string;member_count:number};
    return {studyId:"s",evidenceId:ref.id,label:row.label,total:ref.member_count,savedEvidenceIds:["other","E1"]};
  });
  const evidence = [{id:"E1",documentId:"d",scopeId:"S0",moduleId:section.id,platform:"web",sourceLabel:"Web",
    reason:"context",url:null,publishedAt:null,title:"test",excerpt:"test",
    uses:[{evidenceId:"directWidth",moduleId:section.id,reason:"word",passage:"<wide> shoes?"}]}];
  const [group] = chapterGroups(section,[{...evidence[0],scopeId:"S1",id:"other"},...evidence],false);
  assert.deepEqual(group.metrics.map(row=>row.id),["intent"]);
  assert.deepEqual(group.decision?.table.table?.rows,[["鞋楦与宽度",5,3,2,4]]);
  assert.deepEqual(group.decision?.proofs[0].savedEvidenceIds,["E1"]);
  assert.equal(group.decision?.examples[0].id,"E1");
  const scopes: ReportScopeSummary[] = [{id:"S0",sourceLabel:"Reddit",sourceKind:"pg_content",query:"跑鞋",
    range:{from:null,to:null,activeDays:1},dataVersion:"v1",matchedCount:18,matchedStatus:"exact",
    matchedUnit:"条",analyzedCount:18,analyzedUnit:"条",samplingNote:"",engineLabel:"test"}];
  section.narrative = buildPureDataNarrative(section,"zh");
  const selected = selectExecutiveFindings("commerce",[section],scopes,purpose);
  assert.deepEqual(selected[0].finding.metricIds,["M_NEED_CONDITIONS"]);
  assert.equal(followUpChecks(selected,scopes,"zh",false)[0].text,group.decision?.check + "。");
  const html = renderStandaloneReportHtml({id:"test",title:"Test",mode:"pure_data",template:"custom",
    subtitle:"Test",summary:"A",provenance:{language:"zh",detailLevel:"compact"},
    createdAt:"2026-12-01T00:00:00Z",scopes,sections:[section],evidence});
  const body = html.slice(html.indexOf('class="decision-question"'));
  assert.match(body,/11 篇选购咨询[\s\S]*已存 1\/3[\s\S]*仅同篇[\s\S]*&lt;wide&gt; shoes[\s\S]*下一步[\s\S]*旧意图统计/);
  assert.equal(chapterGroups({...section,charts:[]},evidence,false)[0].decision,undefined);
});
