import assert from "node:assert/strict";
import test from "node:test";
import { chapterLimitations, distinctFindings, evidenceContexts, findingContext, sameObservations } from "../../packages/contracts/src/report-reading";

const claim = { title:"Price", kind:"observation", text:"12.5 USD", metricIds:["A","B"], scopeIds:["S"], evidenceIds:["e"] };
test("reader keeps materially different statements and every distinct warning",()=>{
  const list=distinctFindings([claim,{...claim,metricIds:["B","A"]},{...claim,evidenceIds:["f"]},{...claim,kind:"hypothesis"}]);
  assert.equal(list.length,3);
  assert.equal(sameObservations("12.5 USD.",[claim]),true);
  assert.equal(sameObservations("125 USD",[claim]),false);
  assert.deepEqual(chapterLimitations(["范围。","样本","一","二","三","四"],["范围；"]),["范围","样本","一","二","三","四"]);
});

test("a cross-chapter finding opens the cited measurement, even when an earlier metric shares its name",()=>{
  const metric=(id:string,ref:string,saved:string)=>({id,label:id,population:{
    label:id,studyId:"study",evidenceId:ref,total:1,savedEvidenceIds:[saved],
  }});
  const sections=["first","second"].map((id,i)=>({
    id,state:"ready",sampleCount:10,metrics:[metric("A","ref"+i,i?"e":"other"),metric("B","extra"+i,"other")],
  }));
  assert.deepEqual(findingContext(sections,claim,"e","summary"),{sectionId:"second",refs:["ref1"]});
  const passage={moduleId:"second",label:"Product",reason:"fit",evidenceId:"ref1",passage:"same quote"};
  assert.equal(evidenceContexts([passage,passage,{...passage,reason:"comfort"}],["ref1"]).length,2);
});
