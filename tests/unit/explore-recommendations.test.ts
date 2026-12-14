import assert from 'node:assert/strict';
import test from 'node:test';
import {recordExposure,recommendations,nextGap} from '../../apps/web/src/components/explore/recommendations.js';
import type {Source} from '../../apps/web/src/components/explore/readingSources.js';
import type {ExploreEvidenceResponse} from '../../packages/contracts/src/explore.js';

function source(studyId='s',question=''):Source {
  const row=(id:string,n:number)=>({documents:n,evidence_ref:{id,member_count:n}});
  const metrics=[
    {metric_id:'SR08',data:{topics:[{...row('head',15),name:'sport'},{...row('tail',5),name:'trail'}]}},
    {metric_id:'PR02',data:{states:[{...row('ask',6),state:'recommendation_request',threads:3,thread_coverage:6}]}},
    {metric_id:'PR07',data:{attributes:[{...row('noise',12),attribute:'软件与App',positive:7,negative:5}]}},
    {metric_id:'SR06',data:{bigrams:[{...row('linked',3),term:'toe box'},{...row('mismatch',3),documents:5,term:'narrow'}]}},
  ];
  return {study:{studyId,sourceProfile:{analyzedDocuments:20},retrieval:{relatedTerms:['toe box']},
    panels:[{metrics:metrics.map(m=>({...m,state:'ready'}))}]},
    plan:{question,terms:['toe box','narrow','unverified'],findings:[{panel:'P05',evidenceId:'head'}]}} as unknown as Source;
}
const t=(_:string,zh:string)=>zh;
function scoped(question:string,metrics:Record<string,unknown>){
  const study=source('s',question);
  study.study!.panels=[{metrics:Object.entries(metrics).map(([metric_id,data])=>({metric_id,data,state:'ready'}))}] as unknown as NonNullable<Source['study']>['panels'];
  return study;
}
const proof=(id:string,group=id)=>({documents:2,evidence_ref:{id,member_count:2,membership_key:group}});

test('same study aliases merge before ranking and after reopening or skipping a different ref',()=>{
  const s=scoped('',{PR02:{states:[{state:'explicit_need',...proof('need','same')}]},
    SR08:{topics:[{name:'trail',...proof('topic','same')}]}});
  const picks=recommendations([s],[],[],[],t);
  assert.equal(picks.length,1);
  const other=picks[0].ref==='need'?'topic':'need';
  const key=JSON.stringify(['s',other]);
  assert.deepEqual(recommendations([s],[],[{study:'s',key,members:[]}],[],t),[]);
  assert.deepEqual(recommendations([s],[],[],[{study:'s',key,panel:'P05',rating:'skip',title:''}],t),[]);
  s.plan!.findings[0].evidenceId=other;
  assert.deepEqual(recommendations([s],['P05'],[],[],t),[]);
});

test('complete archive counts anchor a sample inspection, no promotion or trend attributed to a missing day',()=>{
  const days=Array.from({length:15},(_,i)=>({period:'2026-10-'+String(i+1).padStart(2,'0'),documents:i===7?101:i<7?1:2,collection:'complete'}));
  const data={SL01:{basis:'archive_matches',archive:{days},days:[{period:days[7].period,...proof('sample')}]},
    PR24:{promotion_days:[{date:days[7].period,...proof('offer')}]}};
  for(const [q,id] of [['趋势','sample'],['优惠券对讨论的影响','offer']]){
    const picks=recommendations([scoped(q,data)],[],[],[],t);
    assert.equal(picks[0].ref,id);
    assert.match(picks[0].why,/前 7 日 7，当日 101，后 7 日 14/);
    assert.equal(picks[0].count,2);
  }
  days[4].collection='missing';
  const study=scoped('优惠券对讨论的影响',data);
  assert.deepEqual(recommendations([study],[],[],[],t),[]);
  assert.equal(nextGap([study],t)?.term,'coupon');
});

test('problem recommendations use grounded passages and distinguish single-thread reports',()=>{
  const study=scoped('What problems recur?',{OD06:{clusters:[{name:'断连',threads:1,thread_coverage:2,...proof('pain')}]},
    SL07:{labels:[{label:'negative',...proof('negative')},{label:'positive',...proof('positive')}]}});
  const suggestions=recommendations([study],[],[],[],t);
  assert.deepEqual(suggestions.map(x=>x.ref),['pain']);
  assert.match(suggestions[0].why,/尚不能确认/);
});

test('later incident groups cannot silently broaden to generic clusters, sentiment or historical offers',()=>{
  const metrics={OD06:{clusters:[{name:'安装',...proof('topic')}],
    inspection_groups:[{name:'断连',...proof('incident')}],post_setup_groups:[]},
    PR24:{promotion_days:[],roles:[{role:'促销价',...proof('archived')}]}
  };
  const study=scoped('What pain points persist after setup?',metrics);
  assert.deepEqual(recommendations([study],[],[],[],t),[]);
  assert.equal(nextGap([study],t)?.term,'after setup');
  assert.equal(recommendations([scoped('哪些使用障碍反复出现',metrics)],[],[],[],t)[0]?.ref,'incident');
  assert.deepEqual(recommendations([scoped('促销前后',metrics)],[],[],[],t),[]);
});

test('comparison and unclear questions never recommend expanding an unrelated co-occurrence',()=>{
  for(const q of ['Compare the models','有哪些型号被比较？','箱']){
    const sources=[source('s',q)];
    assert.deepEqual(recommendations(sources,[],[],[],t),[]);
    assert.ok(nextGap(sources,t)?.why);
    assert.equal(nextGap(sources,t)?.term,undefined);
  }
  const study=scoped('Which models were compared?',{MI14:{model_pairs:[{model_a:'A',model_b:'B',...proof('direct')}]}});
  assert.equal(recommendations([study],[],[],[],t)[0]?.ref,'direct');
});

test('next checks suppress visible references, unsupported attribute matches and unverified expansion',()=>{
  const suggestions=recommendations([source()],['P05'],[],[],t);
  assert.equal(suggestions.length,3);
  assert.deepEqual(new Set(suggestions.map(x=>x.ref)),new Set(['ask','tail','linked']));
  assert.equal(suggestions.find(x=>x.ref==='ask')?.threads,3);
  const width=recommendations([source('s','鞋楦与宽度反馈如何')],[],[],[],t);
  assert.deepEqual(width.map(x=>x.ref),['linked']);
  assert.match(width[0].why,/关联检索词/);
  assert.deepEqual(recommendations([source('s','促销是否增加讨论')],[],[],[],t),[]);
});

test('exposure is scoped, deduplicated and bounds potential additional originals',()=>{
  const page={items:[1,1,2].map(document_id=>({source_id:'reddit',dataset_id:'aug',document_id:String(document_id)}))} as ExploreEvidenceResponse;
  const history=recordExposure([],'s','ask',page);
  assert.equal(history[0].members.length,2);
  assert.equal(recordExposure(history,'s','ask',page),history);
  const filtered=recordExposure([],'s','ask',page,true);
  assert.equal(recommendations([source()],['P05'],filtered,[],t).find(x=>x.ref==='ask')?.minimum,4);
  const withParent=recordExposure(filtered,'s','ask',page);
  assert.equal(recommendations([source()],['P05'],withParent,[],t).find(x=>x.ref==='ask'),undefined);
  assert.equal(recommendations([source()],['P05'],withParent,[],t).find(x=>x.ref==='tail')?.minimum,3);
  const next=recommendations([source()],['P05'],history,[],t);
  assert.ok(next.every(x=>x.ref!=='ask'));
  assert.equal(next.find(x=>x.ref==='tail')?.minimum,3);
  assert.equal(recommendations([source('x')],['P05'],history,[],t).find(x=>x.ref==='ask')?.minimum,6);
  const skipped={...next[0],study:'s',rating:'skip' as const};
  assert.ok(!recommendations([source()],['P05'],history,[skipped],t).some(x=>x.key===skipped.key));
});
