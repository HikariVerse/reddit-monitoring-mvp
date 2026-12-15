import assert from 'node:assert/strict';
import test from 'node:test';
import { testDatabase } from '../helpers/database';
import { seedBulletin } from '../helpers/bulletin-fixtures';
import { listAiOfficialUpdates, listAiEventPage } from '../../src/modules/ai/ai-sql';

test('calendar totals follow precision, literal terms, status and visibility before paging', async t=>{
  const db=await testDatabase();t.after(db.close);
  const {pool}=db;
  await pool.query(`INSERT INTO ai_release_event(vendor_id,event_type,title,event_date,event_status,date_precision,publication_status)
    SELECT v.id,'model_release',CASE WHEN n=5 THEN 'quota 30' ELSE 'quota 30%' END,'2026-03-03',
      CASE WHEN n=4 THEN 'retired' ELSE 'released' END,
      CASE WHEN n=3 THEN 'month' ELSE 'day' END,CASE WHEN n=6 THEN 'unpublished' ELSE 'published' END
    FROM ai_vendor v CROSS JOIN generate_series(1,6) n WHERE v.slug='anthropic'`);
  const query={q:'30%',vendor:'anthropic',status:'released',precision:'day',limit:1} as const;
  const first=await listAiEventPage(pool,query);
  const second=await listAiEventPage(pool,{...query,offset:1});
  assert.equal(first.total,2);
  assert.notEqual(first.items[0].id,second.items[0].id);
  assert.deepEqual(await listAiEventPage(pool,{...query,offset:2}),{items:[],total:2});
  assert.equal((await listAiEventPage(pool,{...query,precision:undefined})).total,3);
});

test('AI updates collapse repeated links and omit private or unavailable material and non-official bindings',async t=>{
  const db=await testDatabase();t.after(db.close);
  const {pool}=db;
  const {follow}=await seedBulletin(pool);
  await pool.query("UPDATE collection_source SET source_group='ai-firsthand',state='active' WHERE source_group='tech-media'");
  await pool.query(`UPDATE content c SET permalink='https://example.test/official#'||c.id::text
    FROM content_discovery d JOIN collection_source cs ON cs.id=d.collection_source_id
    WHERE c.id=d.content_id AND cs.source_group='ai-firsthand'`);
  assert.equal((await listAiOfficialUpdates(pool,{})).length,1);
  assert.equal((await listAiOfficialUpdates(pool,{allowedSourceIds:[]})).length,0);
  const only=()=>listAiOfficialUpdates(pool,{allowedSourceIds:[follow]});
  assert.equal((await only()).length,1);
  await pool.query(`INSERT INTO ai_vendor_source(vendor_id,source_id,is_official)
    SELECT id,$1,false FROM ai_vendor WHERE slug='anthropic'`,[follow]);
  assert.equal((await only()).length,0);
  await pool.query("UPDATE ai_vendor_source SET is_official=true WHERE source_id=$1",[follow]);
  assert.equal((await only()).length,1);
  await pool.query(`WITH b AS (INSERT INTO collection_batch(id,collection_source_id,label,visibility)
    VALUES(gen_random_uuid(),$1,'calendar','private') RETURNING id)
    INSERT INTO collection_batch_item(batch_id,content_id)
    SELECT b.id,d.content_id FROM b,content_discovery d WHERE d.collection_source_id=$1`,[follow]);
  assert.equal((await only()).length,0);
  await pool.query("UPDATE collection_batch SET visibility='shared' WHERE collection_source_id=$1",[follow]);
  assert.equal((await only()).length,1);
  await pool.query("UPDATE content SET availability='removed' WHERE id IN (SELECT content_id FROM content_discovery WHERE collection_source_id=$1)",[follow]);
  assert.equal((await only()).length,0);
});
