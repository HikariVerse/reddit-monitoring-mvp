import assert from 'node:assert/strict';
import test from 'node:test';
import type {Material} from '../../src/modules/reports/decision-material';
import {reviewReturns} from '../../src/modules/reports/decision-returns';

function material(body:string,i:number,thread?:string):Material {
  return {body,kind:'comment',entry:{
    id:'row-'+i,documentId:'doc-'+i,scopeId:'s1',threadId:thread??String(i),moduleId:'executive_summary',
    title:'帖子标题不能充当发言证据',excerpt:body,sourceLabel:'test',platform:'reddit',url:null,publishedAt:null,reason:'',
  }};
}
const batch=(...texts:string[])=>texts.map((text,i)=>material(text,i));

test('toe contact and hypothetical extra length stay distinct from actual length returns',()=>{
  const rows=batch(
    'My pinky toe did not fit and the toe box felt too tight. Going half a size bigger would make the shoe too long, so I ended up returning them.',
    'I returned my shoes after 2 runs because my big toes hurt in the narrow toe box.',
    '跑完后鞋头磨小脚趾，所以我退了货。',
    'They were too short so I returned them.',
    'I returned them because they were too long.',
    'The width was too narrow, which led me to returning them.',
    'A buckle broke so I returned them.',
    'The heel was fine but it was too unstable and I ended up returning it.',
    'I sent them back because the fabric was damaged.',
  );
  const result=reviewReturns(rows);
  assert.equal(result.status,'supported');
  assert.equal(result.matchedIds.length,9);
  assert.match(result.headline,/鞋头/);
  assert.match(result.basis,/担心加大尺码/);
  assert.match(result.basis,/大脚趾/);
  assert.match(result.missing,/内宽/);
  assert.match(result.action,/前端余量/);
  const [main,comparison]=result.groups;
  assert.equal(main.items.length,3);
  assert.equal(main.items[0].quote,rows[0].body);
  assert.deepEqual(comparison.items.map(i=>i.label),['鞋长偏短','鞋长偏长','宽度偏窄']);
  const items=result.groups.flatMap(g=>g.items);
  assert.equal(items.length,8);
  assert.equal(new Set(items.map(i=>i.evidenceId)).size,8);
  for(const item of items){
    const row=rows.find(r=>r.entry.id===item.evidenceId)!;
    assert.ok(row.body.includes(item.quote));
    assert.ok(item.highlights.every(word=>item.quote.includes(word)));
  }
  assert.match(result.method.join(' '),/9 条.*8 条/);
});

test('intent, advice, negation and unrelated pain do not supply a completed causal return',()=>{
  const texts=[
    'The pain returned because my toes rubbed.',
    'I returned to running because my shoes were too narrow.',
    'I bought a new pair. My heel hurt. Yesterday I returned my shoes.',
    'My old pair hurt my toes but I returned them because I changed my mind.',
    'If I returned these because my toes hurt, would I get a refund?',
    'I would have returned them because my toes hurt.',
    'I had not returned them because my feet hurt.',
    "I would've returned them because the fit was too tight.",
    'I returned them because they were not too narrow for my feet.',
    'I almost returned the shoes because the heel broke.',
    'I started returning them after rubbing my toes.',
    'I am thinking of returning these because the toe box is narrow.',
    'You should return them if the toe box is narrow.',
    'I had my money returned because the device broke.',
    'They returned the money because it was too narrow.',
    'I returned the shoes, and my toe hurt because the next pair was too short.',
    'I returned them, not because they were too tight but because I wanted another color.',
    '脚趾挤得很痛，所以我准备退货。','因为脚趾疼，我没有退货。','如果脚趾受挤我就退了。',
    '脚趾挤得疼，但是还没退。','因为鞋头太窄，所以差点退了货。','鞋子不合脚，疼痛消退了。',
  ];
  for(const text of texts)assert.equal(reviewReturns(batch(text)).matchedIds.length,0,text);
  assert.equal(reviewReturns(batch('I am considering a return.')).status,'insufficient');
  const unrelated=material('No problems so far.',0);
  unrelated.entry.title='I returned them because they were too short.';
  assert.equal(reviewReturns([unrelated]).status,'not_detected');
  assert.equal(reviewReturns([]).status,'insufficient');
});

test('single account or same-thread comments remain limited, non-footwear does not trigger shoe advice',()=>{
  const single=reviewReturns(batch('我因为左脚大脚趾受挤退了鞋。'));
  assert.equal(single.status,'partial');
  assert.equal(single.groups[0].items[0].label,'大脚趾');
  const same=reviewReturns([
    material('I sent them back because my toes hurt.',0,'t'),
    material('I returned them because the toe box was too tight.',1,'t'),
  ]);
  assert.equal(same.status,'partial');
  assert.match(same.basis,/1 个讨论串/);
  const others=reviewReturns(batch('I returned the speaker because it was defective.','因为设备无法开机，所以我退货了。'));
  assert.equal(others.status,'supported');
  const tried=reviewReturns(batch('My toes felt tight. I went half a size up and the shoe was too long so I returned it.'));
  assert.equal(tried.groups[0].items[0].label,'鞋长偏长');
  assert.doesNotMatch(reviewReturns(batch('I returned it because the battery life was too short.')).headline,/鞋/);
  assert.match(others.headline,/故障/);
  assert.doesNotMatch([others.action,others.missing,...others.nextSteps].join(''),/鞋|脚趾/);
});
