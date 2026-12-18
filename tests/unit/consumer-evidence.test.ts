import test from 'node:test';
import assert from 'node:assert/strict';
import {consumerSections,consumerQuestion,readConsumer,type ConsumerReview} from '../../packages/contracts/src/consumer';
import {compareOrders,orderTemplate} from '../../packages/contracts/src/order-check';
import {parseResearchQuery} from '../../src/shared/text/research-query';
import {summarizeExploreEvidence,readReportLlmConfig} from '../../src/modules/reports/llm';

test('order validation uses matured order cohorts and a separate defect denominator',()=>{
 const {a,b,change,delta}=compareOrders(orderTemplate);
 assert.equal(a.loss,90);
 assert.equal(b.loss,60);
 assert.equal(change,-1);
 assert.equal(delta.toFixed(2),'-0.53');
 for(const invalid of ['600,601,','0,0,','10,2,','600,-1,'])assert.throws(()=>compareOrders(orderTemplate.replace('600,24,',invalid)));
 assert.throws(()=>compareOrders(orderTemplate.replace('US,','UK,')));
 assert.throws(()=>compareOrders(orderTemplate.replace('2026-02','2026-01')));
});
test('question-specific focus preserves available modules and does not force a sale rate',()=>{
 const ids=['executive_summary','scope_overview','pain_points','scenario_workaround','price_purchase','business_actions','sources_appendix'];
 for(const q of ['谁把跑鞋寄回商家','为什么退货','why were these sent back','退款和退回']){
  assert.ok(consumerQuestion(q));
  assert.ok(!consumerSections(ids,q).includes('price_purchase'));
 }
 assert.deepEqual(consumerSections(ids,'新闻'),ids);
 assert.ok(parseResearchQuery({topic:'跑鞋'}).aliases.includes('running shoes'));
 const r:ConsumerReview={version:1,task:'rate',posts:2,comments:1,merged:0,counts:{returned:1},examples:[]};
 assert.match(readConsumer(r).headline,/无法计算/);
});
test('consumer synthesis drops invented source spans before the second model call',async()=>{
 let calls=0;
 const config=readReportLlmConfig(null,{REPORT_LLM_BASE_URL:'http://localhost:8123',REPORT_LLM_API_KEY:'synthetic',REPORT_LLM_MODEL:'unit'});
 const fetcher=async()=>{
   calls++;
   return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify({points:[
     {kind:'view',text:'用户已退款',sources:[1],spans:[{source:1,quote:'I got my refund.'}]}
   ]})}}],usage:{prompt_tokens:50,completion_tokens:20,total_tokens:70}}),{status:200});
 };
 const result=await summarizeExploreEvidence({language:'zh',samples:[{number:1,text:'I have not asked for any refund.'}],
  context:{consumerTask:'returns',studyId:'test',dataVersion:'1',platform:'reddit',from:null,to:null,metrics:[]}},config,fetcher);
 assert.equal(calls,1);
 assert.deepEqual(result?.points,[]);
});
