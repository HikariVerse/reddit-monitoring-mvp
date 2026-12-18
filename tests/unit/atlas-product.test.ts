import {test} from 'node:test'
import assert from 'node:assert/strict'
import {inferIntent} from '../../src/modules/research/intent'
import {review} from '../../src/modules/research/review'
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
test('older consumer records need product context before cleaning prescriptions',()=>{
 const example={topic:'hair',product:'',quote:'I returned the hair dryer.'}
 const review=scopedConsumer({examples:[example,{...example,quote:'Vacuum jammed on long hair'}]} as unknown as ConsumerReview)
 assert.deepEqual(review.examples.map(e=>e.topic),['other','hair'])
})
