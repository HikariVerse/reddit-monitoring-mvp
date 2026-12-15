import assert from 'node:assert/strict';
import test from 'node:test';
import {recordExposure,recommendations,nextGap} from '../../apps/web/src/components/explore/recommendations.js';
import type {Source} from '../../apps/web/src/components/explore/readingSources.js';
import type {ExploreEvidenceResponse} from '../../packages/contracts/src/explore.js';
import type {SourceCheck} from '../../packages/contracts/src/source-synthesis.js';

function source(studyId='s',question=''):Source {
  const row=(id:string,n:number)=>({documents:n,evidence_ref:{id,member_count:n}});
  const metrics=[
    {metric_id:'SR08',data:{topics:[{...row('head',15),name:'sports gear'},{...row('tail',5),name:'trail running'}]}},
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
    SR08:{topics:[{name:'trail running',...proof('topic','same')}]}});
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
  // The offer is already dated. Recommending another coupon search cannot repair a missing day.
  assert.equal(nextGap([study],t)?.panel,'P01');
  assert.match(nextGap([study],t)!.why,/2026-10-08/);
  assert.equal(nextGap([study],t)?.term,undefined);
  assert.equal(nextGap([scoped('优惠券对讨论的影响',{})],t)?.term,'coupon');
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

test('filtered pages subtract exact overlaps from every participant without double-counting pages or alias refs',()=>{
  const s=scoped('',{PR02:{states:[{state:'explicit_need',...proof('need','A')}]},
    SR08:{topics:[{name:'trail running',...proof('topic','B')}]},SL07:{alias:proof('alias','A')}});
  const page=(...ids:string[])=>({items:ids.map(document_id=>({dataset_id:'d',source_id:'r',document_id}))}) as ExploreEvidenceResponse;
  const history=recordExposure([],'s','alias',page('1','1'),['topic']);
  assert.equal(recordExposure(history,'s','topic',page('1'),['alias']),history);
  assert.deepEqual(recommendations([s],[],history,[],t).map(x=>[x.minimum,x.maximum]),[[1,1],[1,1]]);
  const changed=recordExposure(history,'s','alias',page('1','2'),['other']);
  assert.deepEqual(recommendations([s],[],changed,[],t).map(x=>[x.ref,x.minimum,x.maximum]),[['topic',0,1]]);
  const all=recordExposure(changed,'s','topic',page('2'),['need']);
  assert.deepEqual(recommendations([s],[],all,[],t),[]);
  const unfiltered=recordExposure([],'s','need',page('1'),[]);
  assert.deepEqual(recommendations([s],[],unfiltered,[],t).map(x=>x.ref),['topic']);
});

test('decision rows, secondary references and cross-source readings suppress duplicate memberships in this source only',()=>{
  const s=scoped('',{PR02:{states:[{state:'explicit_need',...proof('need','A')}]},
    SR08:{topics:[{name:'trail running',...proof('topic','B')}]},SL07:{alias:proof('alias','A')}});
  const signals=[{studyId:'another',evidenceId:'topic'}];
  const checks=[{signals}] as SourceCheck[];
  s.decisionPanel='P10';
  s.decision={needs:{total:2,rows:[proof('alias')]}} as unknown as Source['decision'];
  assert.deepEqual(recommendations([s],['P10'],[],[],t,checks).map(x=>x.ref),['topic']);
  signals[0].studyId='s';
  assert.deepEqual(recommendations([s],['P10'],[],[],t,checks),[]);
  s.decision={supporting:[proof('alias')]} as unknown as Source['decision'];
  assert.deepEqual(recommendations([s],['P10'],[],[],t,checks),[]);
  assert.deepEqual(recommendations([s],[],[],[],t,checks).map(x=>x.ref),['need']);
});

test('specific buying criteria require direct, consistent, multi-thread evidence and a distinct new proof set',()=>{
  const cue={label:'蓝牙',threads:2,...proof('bluetooth')};
  const row={attribute:'连接与蓝牙',documents:12,direct:7,direct_threads:5,direct_topics:[
    cue,{label:'有线',threads:1,...proof('wired')},{label:'网络',threads:6,...proof('invalid')}]};
  const s=scoped('用户选购时先问哪些条件？',{PR02:{selection_conditions:{method:'selection_conditions_v1',total:16,rows:[row]},
    states:[{state:'recommendation_request',...proof('all_requests')}]}});
  const picks=recommendations([s],[],[],[],t);
  assert.deepEqual(picks.map(x=>x.ref),['bluetooth']);
  assert.match(picks[0].title,/蓝牙/);
  assert.match(picks[0].why,/2 篇咨询.*2 个讨论串/);
  s.decisionPanel='P10';
  s.decision={needs:{total:16,rows:[proof('bluetooth')]}} as unknown as Source['decision'];
  assert.deepEqual(recommendations([s],['P10'],[],[],t),[]);
  const comparisonOnly=scoped('选购时应该先问哪些条件？',{MI14:{model_pairs:[{model_a:'A',model_b:'B',...proof('irrelevant')}]}});
  assert.deepEqual(recommendations([comparisonOnly],[],[],[],t),[]);
  assert.equal(nextGap([comparisonOnly],t)?.panel,'P10');
});

test('price and attribute comparisons do not fall back to model names, and repeated aliases are never model pairs',()=>{
  const data={MI14:{model_pairs:[{model_a:'A',model_b:'a',...proof('alias')}]},
    PR24:{roles:[{role:'实付',...proof('paid')}]},
    MI19:{feedback:[{model:'2',brand:'Z',attribute:'续航与电池',...proof('battery')}]}};
  assert.equal(recommendations([scoped('比较价格与实付',data)],[],[],[],t)[0]?.ref,'paid');
  assert.equal(recommendations([scoped('比较电池续航',data)],[],[],[],t)[0]?.ref,'battery');
  assert.equal(recommendations([scoped('比较型号',data)],[],[],[],t).length,0);
  const compare=scoped('对照型号',{MI14:{model_pairs:[{model_a:'A',model_b:'B',...proof('both')}]}});
  assert.equal(nextGap([compare],t)?.panel,'P13');
  assert.match(nextGap([compare],t)!.title,/A \/ B/);
});

test('flat windows and unverified outliers cannot manufacture a trend check',()=>{
  const days=Array.from({length:15},(_,i)=>({date:'2026-10-'+String(i+1).padStart(2,'0'),collection:'complete',...proof('d'+i)}));
  const s=scoped('趋势',{SL01:{days},SL04:{anomalies:[days[7]]}});
  assert.deepEqual(recommendations([s],[],[],[],t),[]);
  assert.doesNotMatch(nextGap([s],t)!.why,/缺少|尚无/);
  const spike=scoped('趋势',{SL01:{days:days.map((d,i)=>i===7?{...d,documents:5,evidence_ref:{id:'peak',member_count:5}}:d)}});
  assert.equal(recommendations([spike],[],[],[],t)[0].ref,'peak');
});

test('a brand search opens first-hand passages, never just the company name, its aliases or an old keyword list',()=>{
  const usage={...proof('use'),documents:3,evidence_ref:{id:'use',member_count:3}};
  const brand={brand:'ChatGPT / OpenAI',documents:18,roles:{used:usage,considered:proof('considered')}};
  const terms=['openai','open ai','chatgpt openai','gpt bot','work'];
  const s=scoped('',{MI05:{brands:[brand,{brand:'Unrelated',documents:9,roles:{used:proof('foreign')}}]},
    SR08:{topics:[{name:'brands / field / juggling',...proof('bag')}]},
    SR04:{terms:terms.map(term=>({term,...proof(term)}))}});
  s.study!.query='ChatGPT';
  s.study!.retrieval={coreTerms:['ChatGPT'],relatedTerms:['openai','open ai'],onlineTerms:[],warnings:[],method:'test',
    trialTerms:[{role:'alias',term:'gpt bot',origin:'model'},{role:'alias',term:'open ai',origin:'reviewed'}]};
  s.plan!.terms=terms;
  const picks=recommendations([s],[],[],[],t);
  assert.deepEqual(picks.map(p=>p.ref),['use']);
  assert.deepEqual(picks[0].comparison?.map(c=>c.value),[3,18]);
  assert.match(picks[0].title,/ChatGPT/);
  const next=recommendations([s],[],[{study:'s',key:picks[0].key,members:[]}],[],t);
  assert.deepEqual(next.map(p=>p.ref),['considered']);
  brand.documents=1;
  assert.deepEqual(recommendations([s],[],[],[],t),[]);
});

test('open-ended studies prefer direct, independent evidence over recurring terms and mentions',()=>{
  const r={name:'账号无法同步',...proof('sync'),threads:2,thread_coverage:2};
  const cue={label:'离线',...proof('offline'),threads:2};
  const s=scoped('',{OD06:{inspection_groups:[r]},
    PR02:{selection_conditions:{method:'selection_conditions_v1',total:9,rows:[{direct:4,direct_threads:4,direct_topics:[cue]}]}},
    SR06:{bigrams:[{term:'shared folder',documents:18,evidence_ref:{id:'terms',member_count:18}}]}});
  s.plan!.terms=['shared folder'];
  assert.deepEqual(recommendations([s],[],[],[],t).map(x=>x.ref),['offline','sync','terms']);
  r.thread_coverage=1;
  cue.threads=1;
  assert.deepEqual(recommendations([s],[],[],[],t).map(x=>x.ref),['terms']);
});

test('a specific attribute can justify one ambiguous word, and impossible splits are not charted',()=>{
  const s=scoped('使用后耐用性反馈如何',{SR04:{terms:[{term:'wear',...proof('wear')}]},
    PR07:{attributes:[{attribute:'耐用与磨损',negative:2,positive:2,...proof('impossible')}]}});
  s.plan!.terms=['wear'];
  const picks=recommendations([s],[],[],[],t);
  assert.deepEqual(picks.map(p=>p.ref),['wear']);
  assert.match(picks[0].title,/耐用与磨损/);
  assert.equal(picks[0].comparison,undefined);
});

test('suggestions distinguish persistent attempts from successes and ignore inquiry-only groups',()=>{
  const base={issue:'连接中断',method:'重置或重新配对',known_threads:2,dated_threads:2};
  const unresolved={...base,...proof('fail'),status:'unresolved',repeated:true};
  const resolved={...base,...proof('fixed'),status:'resolved'};
  const question={...base,...proof('ask'),status:'question'};
  const check=(resolution_groups:object[])=>recommendations([scoped('What problems recur?',{
    OD06:{inspection_groups:[],resolution_groups},
  })],[],[],[],t);
  assert.deepEqual(check([question]),[]);
  assert.deepEqual(check([{...unresolved,documents:0}]),[]);
  const suggestions=check([question,unresolved,resolved]);
  assert.deepEqual(suggestions.map(s=>s.ref),['fail','fixed']);
  assert.match(suggestions[0].why,/相隔至少 7 天/);
  assert.match(suggestions[1].why,/反例/);
  assert.match(check([{...unresolved,dated_threads:1}])[0].why,/尚不能确认/);
});
