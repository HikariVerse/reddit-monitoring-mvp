import assert from 'node:assert/strict';
import test from 'node:test';
import { bucketDocuments, explicitOpinion, ledgerPerMillion, panelMeters, panelView, volumePeriods, topicContributions, panelEvidence, boundPoint, clickedEvidence } from '../../apps/web/src/components/explore/panelVisuals';

test('price observations, rated opinions and ledger hits use distinct count bases',()=>{
  assert.equal(bucketDocuments({mentions:4,evidence_ref:{member_count:2}}),2);
  assert.equal(bucketDocuments({mentions:1,evidence_ref:{member_count:2}}),null);
  assert.equal(bucketDocuments({mentions:2}),null);
  assert.equal(bucketDocuments({mentions:0}),0);
  assert.deepEqual(explicitOpinion(3,1,4),{negativePct:25,net:0.5});
  assert.deepEqual(explicitOpinion(1,0,1),{negativePct:0,net:1});
  assert.equal(explicitOpinion(0,0,0),null);
  assert.equal(explicitOpinion(1,1,3),null);
  assert.equal(ledgerPerMillion(0,0),null);
  assert.equal(ledgerPerMillion(0,7),0);
  assert.equal(ledgerPerMillion(2,1),null);
  assert.equal(ledgerPerMillion(1,3),333333.33);
});

const topics=[{name:'A',topic_id:1},{name:'B',topic_id:2}];
const totals=[{date:'2026-09-01',documents:6},{date:'2026-09-02',documents:8}];
const cells=[5,1,2,6].map((documents,i)=>({
  date:totals[Math.floor(i/2)].date,topic_id:i%2+1,documents,collection:'complete',
  evidence_ref:{id:'ref'+i,member_count:documents},
}));

test('Topic change reconciles two complete days and binds both sides independently',()=>{
  const changes=topicContributions(totals,cells,topics);
  assert.deepEqual(changes.map(r=>r.delta),[5,-3]);
  assert.equal(changes.reduce((sum,r)=>sum+r.delta,0),2);
  assert.equal(changes[0].previousId,'ref1');
  assert.equal(changes[0].currentId,'ref3');
  const mismatch=structuredClone(cells);
  mismatch[3].evidence_ref.member_count=7;
  assert.equal(topicContributions(totals,mismatch,topics)[0].currentId,undefined);
  for (const rows of [cells.slice(1),[...cells,cells[0]],cells.map((r,i)=>i===0?{...r,collection:'partial'}:r)]) {
    assert.deepEqual(topicContributions(totals,rows,topics),[]);
  }
  assert.deepEqual(topicContributions([{...totals[0],documents:7},totals[1]],cells,topics),[]);
});

test('Visual density uses measured points and comparable units only',()=>{
  assert.equal(panelView('P01',[{documents:0},{documents:'—'}],true),'rows');
  assert.equal(panelView('P07',[{documents:10}],true,40),'plot');
  assert.equal(panelView('P12',[{mentions:2}],true,1),'rows');
  assert.equal(panelView('P09',[{documents:2},{documents:8}],true),'compare');
  const meters=panelMeters('P12',[{median:10,mentions:2},{median:30,mentions:6}]);
  assert.deepEqual(meters,{mentions:6});
  assert.deepEqual(panelMeters('P06',[{before:2,after:6,delta:4},{before:8,after:0,delta:-8}]),{before:8,after:8,delta:8});
});

test('Volume peaks compare complete periods and the rolling windows use actual days',()=>{
  const days=Array.from({length:15},(_,i)=>({
    period:'2026-09-'+String(i+1).padStart(2,'0'),documents:i+1,collection:'complete',
  }));
  const partial={period:'2026-09-16',documents:900,collection:'partial'};
  const {peak,windows,measured}=volumePeriods([...days,partial],'days');
  assert.equal(peak,days[14]);
  assert.equal(measured.length,16);
  assert.deepEqual([windows?.from,windows?.end,windows?.before,windows?.after],['2026-09-02','2026-09-15',35,84]);
  for(const gap of [days.filter((_,i)=>i!==5),[...days,days[5]],[...days,{...partial,documents:null,collection:'missing'}]]){
    assert.equal(volumePeriods(gap,'days').windows,undefined);
  }
  const weeks=volumePeriods([days[0],{...days[1],documents:1},partial],'weeks');
  assert.equal(weeks.tied,2);
  assert.equal(weeks.peak,days[0]);
  assert.equal(weeks.windows,undefined);
  assert.equal(volumePeriods([partial],'months').peak,partial);
});

test('Sample composition requires observed adjacent days, same coverage and reconciling totals',()=>{
  const partial=cells.map(c=>({...c,collection:'partial'}));
  assert.deepEqual(topicContributions(totals,partial,topics),[]);
  const observed=topicContributions([...totals].reverse(),partial,topics,'partial');
  assert.equal(observed[0].coverage,'partial');
  assert.deepEqual(observed.map(c=>c.delta),[5,-3]);
  assert.deepEqual(topicContributions([...totals,totals[0]],partial,topics,'partial'),[]);
  assert.deepEqual(topicContributions(totals,[...cells.slice(0,2),...partial.slice(2)],topics,'partial'),[]);
  assert.deepEqual(topicContributions(totals,[...partial.slice(0,3),{...partial[3],collection:'missing'}],topics,'partial'),[]);
  assert.deepEqual(topicContributions([{...totals[0],documents:0},totals[1]],partial.map((c,i)=>i<2?{...c,documents:0}:c),topics,'partial'),[]);
  assert.deepEqual(topicContributions([totals[0],{...totals[1],date:'2026-09-03'}],partial.map((c,i)=>i<2?c:{...c,date:'2026-09-03'}),topics,'partial'),[]);
});

test('Per-series evidence refuses stale membership, unrelated events and unavailable values',()=>{
  const evidence_ref={id:'ev:one',member_count:1};
  for(const field of ['documents','co_documents','df']){
    assert.equal(panelEvidence({evidence_ref,[field]:2}),undefined);
    assert.equal(panelEvidence({evidence_ref,[field]:0}),undefined);
  }
  assert.equal(panelEvidence({documents:null,evidence_ref}),undefined);
  assert.equal(panelEvidence({mentions:6,evidence_ref}),evidence_ref.id);
  assert.equal(panelEvidence({evidence_ref:{...evidence_ref,member_count:0}}),undefined);
  assert.equal(panelEvidence({evidence_ref:{id:'old'}}),'old');
  const point=boundPoint(0,{documents:1,evidence_ref});
  assert.equal(clickedEvidence({componentType:'series',data:point}),evidence_ref.id);
  assert.equal(clickedEvidence({componentType:'series',data:boundPoint(null,{evidence_ref})}),undefined);
  assert.equal(clickedEvidence({componentType:'series',data:boundPoint(1,{}),dataIndex:0}),undefined);
  assert.equal(clickedEvidence({componentType:'legend',data:point}),undefined);
});
