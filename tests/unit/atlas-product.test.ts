import {conflictingIntent,displayArgument} from '../../src/modules/research/wording'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {inferIntent} from '../../src/modules/research/intent'
import {readingCopy,review} from '../../src/modules/research/review'
import {scopedConsumer,type ConsumerReview} from '../../packages/contracts/src/consumer'

test('model numbers, multiple targets and aliases survive preview',()=>{
 assert.deepEqual(inferIntent('公寓里使用 3D printer 的阻力').terms,['3D printer'])
 assert.deepEqual(inferIntent('对比 Garmin 和 Apple Watch').terms,['Garmin','Apple Watch'])
 assert.deepEqual(inferIntent('SomethingZX017 是真召回吗？').anchors,['SomethingZX017'])
})
test('one account cannot be two people or establish a winner',()=>{
 const check=review({facts:['a','b'].map(id=>({id,thread:'one',ref:'same',quote:'item'})),quality:{warnings:[]},
 report:{headline:'两位用户都认为甲优于乙',summary:'',findings:[{support:['a','b'],against:[],title:'a',why:'b'}]}})
 assert.equal(check.canApprove,false)
 assert.equal(check.findings[0].quotes,1)
 assert.ok(check.notes.some(x=>x.includes('排序')))
})
test('reading an older snapshot flags the actual object without overwriting the original',()=>{
 const quote='I sold the Orion and kept the Nova'
 const doc={facts:[{id:'x',ref:'a',mode:'已行动',object:'Nova',step:'卖出',thread:'t',quote}],evidence:[{ref:'a',body:quote}],
   quality:{warnings:[]},report:{headline:'转售经历',summary:'一人转售。还需核实。',findings:[{support:['x'],against:[],why:'有一例售出。'}]}}
 const check=review(doc)
 assert.equal(check.canApprove,false)
 assert.deepEqual(check.uncertain,['x'])
 assert.match(readingCopy(doc,check).summary,/完成状态待核/)
 assert.doesNotMatch(readingCopy(doc,check).findings[0].why,/售出/)
 assert.equal(doc.report.summary,'一人转售。还需核实。')
})

test('a caption may not assert a completed event when the fact is an intention',()=>{
 const claim={mode:'意向',argument:'已购买试用装',relation:{reason:'表示准备购买'}}
 assert.equal(conflictingIntent(claim),true)
 assert.doesNotMatch(displayArgument(claim),/已购买/)
 assert.equal(displayArgument({...claim,mode:'亲测'}),claim.argument)
})

test('older consumer records need product context before cleaning prescriptions',()=>{
 const example={topic:'hair',product:'',quote:'I returned the hair dryer.'}
 const review=scopedConsumer({examples:[example,{...example,quote:'Vacuum jammed on long hair'}]} as unknown as ConsumerReview)
 assert.deepEqual(review.examples.map(e=>e.topic),['other','hair'])
})

import {atlasCharts} from '../../packages/contracts/src/atlas-charts'
test('quality and opportunity charts link the displayed cell to exact first-party witnesses',()=>{
 const rows=[1,2].map(n=>({mode:'亲测'+n,n,point:{total:n,evidenceId:'ax_'+n},claims:n,theme:'场景'+n,acted:0,counterN:1,communities:n}))
 for(const operator of ['audit','opportunities']){
  const [bar,table]=atlasCharts({operator,denominator:5,rows},r=>[r.mode])
  assert.equal(bar.kind,'horizontal_bar')
  assert.deepEqual(bar.series[0].pointEvidence,table.pointEvidence)
  assert.deepEqual(table.pointEvidence[1].savedEvidenceIds,['亲测2'])
  assert.equal(table.table.rows[1][1],2)
 }
})

