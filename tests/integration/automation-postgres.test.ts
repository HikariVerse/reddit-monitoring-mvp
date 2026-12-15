import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { mailQuality } from '../../src/modules/reports/report-mail';
import { buildApp } from '../../apps/api/src/app';
import { bootstrapOwner } from '../../src/modules/access/sql';
import { commitContentBatch, prepareContentBatch } from '../../src/modules/content/index';
import { transaction } from '../../src/storage/db';
import { testDatabase } from '../helpers/database';
import { batchItem } from '../helpers/content-batch-fixtures';

test('mail does not treat empty, undated, future or stale evidence as fresh', () => {
  const now = Date.now();
  assert.equal(mailQuality(0, now, now), 'empty');
  assert.equal(mailQuality(1, NaN, now), 'undated');
  assert.equal(mailQuality(1, now + 100, now), 'undated');
  assert.equal(mailQuality(1, now - 8 * 86400000, now), 'stale');
});

test('fixed window report, scoped history, verified email consent and duplicate suppression', { timeout: 130_000 }, async (t) => {
  const db = await testDatabase(); t.after(db.close);
  const started = Date.now(), email = 'periodic@v3.test', password = 'isolated-periodic-validation', origin = 'http://periodic-v3.test';
  await bootstrapOwner(db.pool, password, email);
  await db.pool.query('UPDATE source_provider_budget SET enabled=false');
  const source = (await db.pool.query(`INSERT INTO collection_source(id,platform_id,primary_provider,label,target,content_kind,delivery_mode,created_at,updated_at)
    SELECT gen_random_uuid(),id,'twitterapis','Late arrival fixture','{"type":"search","query":"Headphones"}','post','pull',NOW(),NOW() FROM source WHERE code='x' RETURNING id,platform_id`)).rows[0];
  const add = async (id: string, publishedAt: string, fetchedAt: string) => transaction(db.pool, async (client) => {
    const item = batchItem(source.id, { platform: 'x', kind: 'post', externalId: id, title: 'Headphones for office calls',
      text: 'I use headphones for office calls and need comfortable fit and long battery life.', publishedAt, fetchedAt,
      url: `https://x.com/i/status/${id}`, platformDetails: { platform: 'x', conversationId: id, isReply: false, isRepost: false, isQuote: false, sensitive: false } });
    item.observation = { ...item.observation, provider: 'twitterapis', fetchedAt, sourceObservedAt: null, metrics: {} };
    await commitContentBatch(client, { id: source.id, platformId: source.platform_id, platform: 'x', provider: 'twitterapis', contentKinds: ['post'] }, prepareContentBatch([item]), fetchedAt);
  });
  await add('555008001', new Date(started - 48 * 3600_000).toISOString(), new Date(started - 3600_000).toISOString());
  const app = await buildApp({ pool: db.pool, origin, providers: [], secureCookies: false, sessionSecret: 'isolated-periodic-session'.repeat(3) }); t.after(() => app.close());
  const login = await app.inject({ method: 'POST', url: '/v1/auth/login', headers: { origin }, payload: { email, password } }); assert.equal(login.statusCode, 200);
  const headers = { origin, cookie: login.headers['set-cookie']!.toString().split(';')[0] };
  const windowStart = new Date(started-96*3600000).toISOString(), windowEnd = new Date(started).toISOString();
  const payload = {name:'Fixed',template:'commerce',cadence:'daily',timezone:'Asia/Shanghai',
    config:{kind:'report',primarySource:'platforms',platforms:['x'],topic:'Headphones',skipLlm:true,useModelTerms:false,
      windowMode:'fixed',windowStart,windowEnd,sections:['scope_overview']}};
  const url = '/v1/reports/schedules';
  const bad = await app.inject({method:'POST',url,headers,payload:{...payload,config:{...payload.config,windowEnd:windowStart}}});
  assert.equal(bad.statusCode,422);
  const made = await app.inject({method:'POST',url,headers,payload});
  assert.equal(made.statusCode,200,made.body);
  const id = made.json().schedule.id;
  const triggered = await app.inject({method:'POST',url:url+'/'+id+'/trigger',headers});
  assert.equal(triggered.statusCode,200,triggered.body);
  const runId = triggered.json().runId;
  for(let i=0;i<100;i++){
    const run = (await db.pool.query('SELECT plan_json,state,report_id FROM report_run WHERE id=$1',[runId])).rows[0];
    if(run.report_id){assert.equal(run.plan_json.to,windowEnd);break;}
    await delay(100);
  }
  const history = await app.inject({url:'/v1/reports/runs?scheduleId='+id,headers});
  assert.equal(history.json().runs.length,1);
  assert.ok(history.json().runs[0].reportId,history.body);
  const mail = '/v1/reports/runs/'+runId+'/mail';
  const preview = await app.inject({url:mail,headers});
  assert.equal(preview.statusCode,200,preview.body);
  assert.equal(preview.json().record,null);
  await db.pool.query('UPDATE app_user SET email_verified_at=NOW() WHERE email=$1',[email]);
  process.env.REPORT_EMAIL_ENABLED='true';
  process.env.AUTH_EMAIL_FROM='test@example.test';
  process.env.RESEND_API_KEY='test';
  let calls=0;
  t.mock.method(globalThis,'fetch',async (_url:string,init:RequestInit)=>{
    calls++;
    assert.deepEqual(JSON.parse(String(init.body)).to,[email]);
    return Response.json({id:'fake-accepted'});
  });
  const verified = await app.inject({url:mail,headers});
  assert.equal(verified.json().quality,'ready',verified.body);
  const send = (confirm:string)=>app.inject({method:'POST',url:mail,headers,payload:{confirm}});
  assert.equal((await send('0'.repeat(64))).statusCode,409);
  const sends = await Promise.all([send(verified.json().token),send(verified.json().token)]);
  assert.equal(sends[0].statusCode,200,sends[0].body);
  assert.equal(calls,1);
  assert.equal((await app.inject({url:mail,headers})).json().record.receipt,'fake-accepted');
});
