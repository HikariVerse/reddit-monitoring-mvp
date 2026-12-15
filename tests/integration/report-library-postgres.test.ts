import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../../apps/api/src/app';
import { bootstrapOwner } from '../../src/modules/access/sql';
import { testDatabase } from '../helpers/database';

test('report library seeks in visible reports, including tied timestamps, literal search and revoked sources', async t=>{
  const db=await testDatabase();
  t.after(db.close);
  const email='mine@example.test', password='test-library-only', origin='http://library.test';
  await bootstrapOwner(db.pool,password,email);
  const owner=(await db.pool.query("UPDATE app_user SET role='viewer' WHERE email=$1 RETURNING id",[email])).rows[0].id;
  const app=await buildApp({pool:db.pool,origin,providers:[],sessionSecret:'library-integration'.repeat(3),secureCookies:false});
  t.after(()=>app.close());
  const login=await app.inject({method:'POST',url:'/v1/auth/login',headers:{origin},payload:{email,password}});
  assert.equal(login.statusCode,200);
  await db.pool.query("UPDATE app_session SET allowed_source_ids='{}' WHERE user_id=$1",[owner]);
  const headers={origin,cookie:login.headers['set-cookie']!.toString().split(';')[0]};
  const page=async(params:string, code=200)=>{
    const r=await app.inject({method:'GET',url:'/v1/reports?limit=2&'+params,headers});
    assert.equal(r.statusCode,code,r.body);
    return r.json();
  };
  const {rows:known}=await db.pool.query(`INSERT INTO report_document(owner_user_id,template,title,summary,mode,created_at,sections_json,evidence_json)
    SELECT $1,CASE WHEN i=5 THEN 'social' ELSE 'industry' END,'Sample '||i,
      CASE WHEN i IN (1,4) THEN 'Profit 20%_gain' ELSE 'Profit 200 gain' END,
      CASE WHEN i=1 THEN 'llm_verified' ELSE 'pure_data' END,
      '2025-04-05T00:00:00Z'::timestamptz + (i/2) * interval '1 microsecond','[{},{}]'::jsonb,'[{}]'::jsonb
    FROM generate_series(1,5) i RETURNING id`,[owner]);
  const ids=(await db.pool.query('SELECT id FROM report_document ORDER BY created_at DESC,id DESC')).rows.map(r=>r.id);
  const {rows:[other]}=await db.pool.query(`WITH stranger AS (
    INSERT INTO app_user(id,email,role,status) VALUES(gen_random_uuid(),'foreign@example.test','viewer','active') RETURNING id)
    INSERT INTO report_document(owner_user_id,template,title) SELECT id,'industry','Foreign report' FROM stranger RETURNING id`);
  await db.pool.query(`INSERT INTO report_document(owner_user_id,template,title,scope_json)
    SELECT $1,'industry','Restricted '||i,'{"scopes":[{"sourceIds":["00000000-0000-4000-8000-000000000001"]}]}'::jsonb
    FROM generate_series(1,15) i`,[owner]);
  const first=await page('');
  assert.equal(first.previousCursor,null);
  assert.equal(first.nextCursor,ids[1]);
  assert.equal(first.reports[0].evidenceCount,1);
  assert.equal(first.reports[0].sectionCount,2);
  assert(!JSON.stringify(first).includes('Restricted'));
  const second=await page('before='+first.nextCursor);
  const last=await page('before='+second.nextCursor);
  assert.deepEqual([...first.reports,...second.reports,...last.reports].map(r=>r.id),ids);
  assert.equal(last.nextCursor,null);
  assert.deepEqual(await page('after='+last.previousCursor),second);
  assert.deepEqual(await page('after='+second.previousCursor),first);
  assert.deepEqual((await page('before='+other.id)).reports,[]);
  assert.equal((await page('search='+encodeURIComponent('20%_g'))).reports.length,2);
  assert.equal((await page('search=%25&mode=pure_data&origin=manual')).reports.length,1);
  assert.equal((await page('template=social')).reports[0].id,known[4].id);
  assert.equal((await page('origin=scheduled')).reports.length,0);
  await page('before='+ids[0]+'&after='+ids[1],400);
  await db.pool.query("UPDATE report_document SET deleted_at=now() WHERE id=$1",[ids[1]]);
  assert.deepEqual((await page('before='+ids[1])).reports,second.reports);
});
