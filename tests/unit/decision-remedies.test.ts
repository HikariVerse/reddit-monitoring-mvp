import assert from 'node:assert/strict';
import test from 'node:test';
import {reviewRemedies} from '../../src/modules/reports/decision-remedies';
import type {Material} from '../../src/modules/reports/decision-material';

function row(body:string,n=1):Material{
  return {body,kind:'comment',entry:{
    id:String(n),scopeId:'scope',moduleId:'executive_summary',documentId:String(n),platform:'reddit',
    sourceLabel:'fixture',title:'I tried thicker socks, it helped',excerpt:body,publishedAt:null,url:null,reason:'',
  }};
}
const one=(body:string)=>reviewRemedies([row(body)]).groups[0]?.items[0];

test('plans, advice, negative actions and thread titles are not personal attempts',()=>{
  for(const text of [
    'I will try thicker socks tomorrow.', 'You should try wider shoes.', 'I want to try a 2E version.',
    'I have not tried thicker socks.', 'I never tried the heel lock.', 'My friend tried wide shoes and loved them.',
    'I bought the shoes and might try thicker socks.', 'Do you think I should switch to a wide fit?',
    'If I wear thick socks they might feel better.', 'I have wide feet and need advice.',
    '你可以试试厚袜子。','我没有试过宽楦。','我打算换成宽楦。','想试试穿厚袜有没有帮助。',
    '我没穿过厚袜。','我没有换过宽楦。','I bought a new pair but have not tried thick socks.',
    '准备换成宽楦，没穿过。','我听说朋友换了宽楦之后好多了。','我买了新鞋，想试厚袜。','Nothing to report.',
  ])assert.equal(one(text),undefined,text);
});

test('known, adverse, unknown and combined outcomes do not collapse into success',()=>{
  const cases=[
    ['I switched to a wider fit. That helped.','helped'],
    ['I tried thick socks. They did not help.','limited'],
    ['I bought the wide version. Not sure if that helped.','unknown'],
    ['I tried a wide version.','unknown'],
    ['I tried the heel lock but it caused pain.','limited'],
    ['I fixed it with thicker socks and alternating shoes.','mixed'],
    ['I tried thicker socks. They helped but the pain returned.','mixed'],
    ['我换了宽楦，前脚掌舒服多了。','helped'],
    ['换了厚袜子，还是磨脚。','limited'],
    ['我试过厚袜，没有改善。','limited'],
    ['我试过宽楦，效果还不清楚。','unknown'],
    ['我换了厚袜，同时轮换两双鞋，后来不磨脚了。','mixed'],
    ['I restarted the phone. It worked.','helped'],
    ['我重启了手机，还是会卡。','limited'],
  ];
  for(const [text,tone] of cases){
    const result=one(text);
    assert.equal(result?.tone,tone,text);
    assert.ok(text.includes(result!.quote));
    assert.ok(result!.highlights.every(s=>result!.quote.includes(s)));
  }
  assert.match(one('I tried thicker socks and a wider fit, that helped.')!.reason,/无法/);
});

test('count the entire set, keep contrasting excerpts and never duplicate an id',()=>{
  const rows=[
    row('I tried a wider version and it helped.',1),
    row('I bought the wide version, still too tight.',2),
    row('I tried a wide version.',3),
    row('I fixed it with thicker socks and shoe rotation.',4),
    row('I tried thick socks, no change.',5),
    row('I also tried the runners loop.',6),
    ...Array.from({length:15},(_,i)=>row('I tried a wider version.',i+7)),
  ];
  const reviewed=reviewRemedies([...rows,rows[0]]);
  assert.equal(reviewed.matchedIds.length,rows.length);
  const items=reviewed.groups.flatMap(g=>g.items);
  assert.ok(items.length<=8);
  assert.equal(items.length,new Set(items.map(i=>i.evidenceId)).size);
  assert.ok(items.some(i=>i.tone==='unknown'));
  assert.ok(items.some(i=>i.tone==='limited'));
  assert.ok(items.some(i=>i.tone==='mixed'));
  assert.match(reviewed.headline,/厚袜/);
  const unknown=reviewRemedies([row('I got the wide version.')]);
  assert.equal(unknown.status,'insufficient');
  assert.deepEqual(reviewRemedies([]).groups,[]);
});
