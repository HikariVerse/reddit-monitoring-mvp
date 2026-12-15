import assert from 'node:assert/strict';
import test from 'node:test';
import type { ExploreAnalyzeResponse, ExploreEvidenceResponse } from '../../packages/contracts/src/explore';
import { comparePeriods } from '../../src/modules/archive-analysis/period-comparison';

const day = (n:number)=>'2026-01-'+String(n).padStart(2,'0');
const start = Array.from({length:6},(_,i)=>({
  period:day(i+1),collection:'complete',documents:2,evidence_ref:{id:day(i+1),member_count:2},
}));
function study(data:object):ExploreAnalyzeResponse {
  return {studyId:'sample',generatedAt:'2026-01-07T00:00:00Z',query:'Headphones',sourceProfile:{isSampled:false},
    panels:[{metrics:[{metric_id:'SL01',data}]}]} as unknown as ExploreAnalyzeResponse;
}
async function read(id:string):Promise<ExploreEvidenceResponse> {
  const first=id<day(4);
  return {id,total:2,state:'ready',offset:0,has_more:false,predicate:{},
    items:[0,1].map(i=>({source_id:'pg:reddit',source_type:'reddit',dataset_id:'reddit',document_id:id+i,
      created_utc:Date.parse(id)/1000,group:i===0?'common':first?'one':'two',day:id,
      title:'Headphones',text:first?'Bluetooth pairing':'Battery charging'}))};
}

test('equal windows use census counts while terms and sources describe evidence only',async()=>{
  const archive={days:start.map((d,i)=>({...d,documents:i===0?0:i===4?42:8}))};
  const result=await comparePeriods(study({days:start,basis:'archive_matches',archive}),3,day(6),read);
  assert.equal(result.basis,'archive');
  assert.equal(result.before.total,16);
  assert.equal(result.after.total,58);
  assert.equal(result.peak,day(5));
  assert.equal(result.after.reviewed,6);
  assert.equal(result.commonSources,1);
  assert.equal(result.sourceMixChanged,true);
  assert.ok(result.terms.some(term=>term.after===6&&term.before===0&&term.afterDate===day(6)));
  assert.ok(result.terms.every(term=>term.label!=='headphones'));
  assert.equal(result.sources.find(item=>item.label==='two')?.after,3);
});
test('missing, duplicate and clipped dates cannot be treated as known zeros',async()=>{
  const result=await comparePeriods(study({days:[...start.slice(1),start[1]]}),3,day(6),read,{cutoff:day(6)+'T08:00:00Z'});
  assert.equal(result.before.total,null);
  assert.equal(result.before.missing,2);
  assert.equal(result.before.observed,2);
  assert.equal(result.after.total,null);
  assert.equal(result.after.complete,2);
  assert.equal(result.after.days[2].coverage,'partial');
  assert.equal(result.peak,undefined);
  const empty=await comparePeriods(study({days:[start[5]]}),3,day(6),read);
  assert.equal(empty.before.observed,null);
  assert.equal(empty.sourceMixChanged,false);
  assert.equal(empty.terms.length,0);
});
test('untrusted date choices, inconsistent evidence and authorization failures stop comparison',async()=>{
  const sample=study({days:start});
  await assert.rejects(comparePeriods(sample,7,day(7),read),/截止日期/);
  await assert.rejects(comparePeriods(sample,1,day(6),async id=>({...await read(id),total:4})),/数量/);
  await assert.rejects(comparePeriods(sample,1,day(6),async id=>{
    const evidence=await read(id);evidence.items[0].created_utc=Date.parse(day(1))/1000;
    return evidence;
  }),/日期/);
  await assert.rejects(comparePeriods(sample,1,day(6),async()=>{throw new Error('access_revoked')}),/access_revoked/);
});
