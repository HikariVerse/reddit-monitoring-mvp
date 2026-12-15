import {execFileSync} from 'node:child_process'
import {resolve} from 'node:path'
export function corpus(name) {
 if(name!=='synthetic')return JSON.parse(execFileSync('python',['-X','utf8','-B',resolve(process.env.PANEL_FIXTURE || 'output/Explore_phase3_1214/charts/corpus.py'),name,'--pipe'],{maxBuffer:100*1024*1024,encoding:'utf8'}))
 const verified={}
 function ref(id,n=1){verified[id]=n;return {id,member_count:n}}
 const date=i=>'2026-09-'+String(i+1).padStart(2,'0')
 const panel=(id,dict)=>({panel_id:id,schema_version:'test',metrics:Object.entries(dict).map(([metric_id,data])=>({metric_id,data,state:'ready',selected_documents:40}))})
 const days=Array.from({length:15},(_,i)=>({date:date(i),documents:i+1,observed_history_days:i,
   ...(i>6?{baseline:2.34,z:i===7?3.66:1,history_evidence:ref('hist-'+i,i*(i+1)/2)}:{baseline:null,z:null}),
   evidence_ref:ref('date-'+i,i+1),collection:'complete'}))
 const states=[{state:'feature_request',documents:2,rate:.05,evidence_ref:ref('feature',2)},{state:'unmet_need',documents:1,rate:.025,evidence_ref:ref('unmet')}]
 return {verified,query:'test',retrieval:{purpose:'促销与配置后症状'},sourceProfile:{sourceMode:'archive',sourceLabel:'mock',analyzedDocuments:120,rawDocuments:120,engine:'test',engineLabel:'test',timeRange:{from:date(0),to:date(14)},impactNotes:[]},panels:[
  panel('P01',{SL01:{days:days.map(d=>({...d,period:d.date})),basis:'archive_matches',archive:{
    total:1140,days:[...days.map(d=>({period:d.date,documents:2*d.documents,collection:'complete'})),{period:date(15),documents:900,collection:'partial'}]}},
    SL02:{days:days.map((d,i)=>({date:d.date,matched_threads:i+1,admitted_posts:93,relative_attention:(i+1)/93})),numerator:120,denominator:1395,per_million:120e6/1395}}),
  panel('P02',{SL26:{before:55,exact:0,near:0,kept:55,dedupe_mode:'identity',groups:[]}}),
  panel('P05',{SR08:{topics:[
    {name:'Topic A',topic_id:'a',documents:20,evidence_ref:ref('all-a',20),naming:{phrase:'same expression',status:'recurring',documents:9,evidence_ref:ref('nine-a',9)}},
    {name:'Topic B',topic_id:'b',documents:10,evidence_ref:ref('all-b',10),naming:{phrase:'same expression',status:'distinct',documents:3,evidence_ref:ref('three-b',3)}},
    {name:'Topic C',topic_id:'c',documents:7,evidence_ref:ref('all-c',7),naming:{phrase:'inconsistent',status:'distinct',documents:5,evidence_ref:ref('stale',2)}}
  ]}}),
  panel('P06',{SR24:{topics:[{name:'Topic A',topic_id:'a'},{name:'Topic B',topic_id:'b'}],
    cells:[5,1,2,6].map((documents,i)=>({date:date(Math.floor(i/2)),topic_id:i%2?'b':'a',documents,collection:'complete',evidence_ref:ref('topic-'+i,documents)})),
    day_totals:[6,8].map((documents,i)=>({date:date(i),documents,evidence_ref:ref('total-'+i,documents)}))}}),
  panel('P07',{SL04:{days,anomalies:[days[7]],eligible_days:8}}),
  panel('P08',{SL17:{lifecycles:[{event_id:'A',start:date(6),end:date(8),peak:date(7),phases:[{phase:'peak',documents:8}],evidence_ref:ref('event',24)}]},SL30:{summaries:[{event_id:'A',terms:['x','y']}]}}),
  panel('P10',{PR02:{states},OD04:{states:states.slice(1),documents:1,evidence_ref:ref('unmet')}}),
  panel('P11',{OD06:{inspection_groups:[{name:'General',documents:10,evidence_ref:ref('general',10)}],
    post_setup_groups:[{name:'After setup',documents:2,threads:1,thread_coverage:1,evidence_ref:ref('after',2)},
     {name:'Stale',documents:12,evidence_ref:ref('bad',5)}]}}),
  panel('P12',{PR24:{promotion_days:[
    {date:date(13),documents:10,evidence_ref:ref('large',10)},
    {date:date(7),documents:2,evidence_ref:ref('complete',2)},
    {date:date(14),documents:12,evidence_ref:ref('wrong',3)}]},
    MI24:{cohorts:[{currency:'EUR',kind:'预算',observations:1,documents:1,min:10,median:10,max:10,buckets:[],evidence_ref:ref('euro')},{currency:'GBP',kind:'预算',observations:9,documents:6,min:12,median:22,max:48,
   buckets:[2,4,0,3].map((mentions,i)=>({lower:10*(1+i),upper:10*(2+i),mentions,inclusive_upper:i===3,evidence_ref:ref('prices-'+i,[2,3,0,1][i])})),evidence_ref:ref('cohort',6)},
   {currency:'USD',kind:'预算',observations:5,documents:4,known_threads:4,min:6,median:11,max:15,evidence_ref:ref('usd',4),
   buckets:[1,4].map((mentions,i)=>({lower:5*(1+i),upper:5*(2+i),mentions,inclusive_upper:i===1,evidence_ref:ref('usd-'+i,[1,3][i])}))}]}}),
  panel('P13',{MI14:{pairs:[{brand_a:'a',brand_b:'b',direction:'directed',relation_type:'switch',documents:2,evidence_ref:ref('switch',2)}]}}),
  panel('P14',{OD16:{documents:2,cases:[{category:'A',excerpt:'Hello\nworld',resolution_status:'resolved',evidence_ref:ref('faq1')},{category:'B',excerpt:'=SUM(3+2)\ttext',resolution_status:'unconfirmed',evidence_ref:ref('faq2')}]} }),
 ]}
}
