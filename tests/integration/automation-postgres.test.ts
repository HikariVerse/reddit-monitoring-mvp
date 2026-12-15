import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {resolve} from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test, { type TestContext } from 'node:test';
import type { ArchiveRuntimeFacade } from '../../src/modules/archive-analysis/index';
import { startReportScheduler, tickDueReportSchedules } from '../../src/modules/reports/orchestrator';
import { tickReportMail } from '../../src/modules/reports/report-mail';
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

async function fixture(t: TestContext) {
  const env = {...process.env};
  t.after(() => {
    for(const key of ['REPORT_EMAIL_ENABLED','AUTH_EMAIL_FROM','RESEND_API_KEY']) {
      if (env[key] === undefined) delete process.env[key];
      else process.env[key] = env[key];
    }
  });
  delete process.env.REPORT_EMAIL_ENABLED;
  let archiveRuntime: ArchiveRuntimeFacade | undefined;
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
  const app = await buildApp({ pool: db.pool, origin, providers: [], onArchiveRuntime: runtime => { archiveRuntime=runtime; }, secureCookies: false, sessionSecret: 'isolated-periodic-session'.repeat(3) }); t.after(() => app.close());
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
  return {db, app, email, headers, runId, id, url, deps:{pool:db.pool,archiveRuntime,providers:[]}};
}

test('fixed window report, scoped history, verified email consent and duplicate suppression', { timeout: 130_000 }, async (t) => {
  const {db, app, email, headers, runId} = await fixture(t);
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

test('opt-in is scoped to verified account, report revision and future natural slots', {timeout:90000}, async t => {
  const {app, db, email, headers, runId, id, url, deps} = await fixture(t);
  const {pool} = db;
  const plan = url+'/'+id;
  const preview = async () => (await app.inject({url:'/v1/reports/runs/'+runId+'/mail',headers})).json();
  const authorize = (confirm:string) => app.inject({method:'POST',url:plan+'/mail',headers,payload:{confirm,runId}});
  let calls = 0, transport = 'accept';
  t.mock.method(globalThis, 'fetch', async (_url:string, init:RequestInit) => {
    calls++;
    assert.deepEqual(JSON.parse(String(init.body)).to,[email]);
    if (transport === 'timeout') throw new Error('simulated timeout');
    if (transport === 'fail') return Response.json({error:'fixture failure'},{status:422});
    return Response.json({id:'receipt-'+calls});
  });
  process.env.REPORT_EMAIL_ENABLED='true';
  process.env.AUTH_EMAIL_FROM='test@example.test';
  process.env.RESEND_API_KEY='test';
  assert.equal((await preview()).consentToken,null);
  await pool.query(`UPDATE app_user SET email_verified_at=now(),
    plan_exception='{"dailyReports":50,"dailyEmails":10}', plan_exception_until=now()+interval '1 day' WHERE email=$1`, [email]);

  const snapshot = (await preview()).consentToken;
  await pool.query('UPDATE report_document SET report_version=report_version+1 WHERE run_id=$1',[runId]);
  assert.equal((await authorize(snapshot)).statusCode,409);
  const old = (await preview()).consentToken;
  assert.ok(old);
  await pool.query('UPDATE app_user SET email_verified_at=clock_timestamp() WHERE email=$1',[email]);
  assert.equal((await authorize(old)).statusCode,409);
  const token = (await preview()).consentToken;
  const optIn = await authorize(token);
  assert.equal(optIn.statusCode,200,optIn.body);
  assert.equal((await authorize(token)).statusCode,409);
  assert.equal((await preview()).authorized,true);
  assert.equal(await tickReportMail(deps),0);
  assert.equal(calls,0);
  const natural = async () => {
    await pool.query('UPDATE report_schedule SET next_run_at=now() WHERE id=$1',[id]);
    assert.equal(await tickDueReportSchedules(deps),1);
    for(let i=0;i<120;i++){
      const run = (await pool.query(`SELECT r.id,r.state,r.delivery_status,r.report_id FROM report_schedule s
        JOIN report_run r ON r.id=s.last_run_id WHERE s.id=$1`, [id])).rows[0];
      if (run?.report_id) {
        assert.equal(run.delivery_status,'pending');
        return run.id as string;
      }
      await delay(60);
    }
    assert.fail('scheduled fixture did not produce report');
  };
  const state = async (run:string) => (await pool.query('SELECT delivery_status FROM report_run WHERE id=$1',[run])).rows[0].delivery_status;
  const first = await natural();
  await Promise.all([tickReportMail(deps),tickReportMail(deps)]);
  assert.equal(await state(first),'accepted');
  assert.equal(calls,1);
  const repeated = await natural();
  await tickReportMail(deps);
  assert.equal(await state(repeated),'unchanged');
  assert.equal(calls,1);
  const stale = await natural();
  await pool.query(`UPDATE report_document SET evidence_json=jsonb_set(evidence_json,'{0,publishedAt}','"2000-01-01T00:00:00Z"') WHERE run_id=$1`, [stale]);
  await tickReportMail(deps);
  assert.equal(await state(stale),'stale');

  const blocked = await natural();
  await pool.query(`UPDATE app_user SET plan_exception=plan_exception || '{"dailyEmails":0}' WHERE email=$1`, [email]);
  await pool.query(`UPDATE report_document SET evidence_json=jsonb_set(evidence_json,'{0,documentId}','"quota-fixture"') WHERE run_id=$1`, [blocked]);
  await tickReportMail(deps);
  assert.equal(await state(blocked),'plan_blocked');
  await pool.query(`UPDATE app_user SET plan_exception=plan_exception || '{"dailyEmails":10}' WHERE email=$1`, [email]);

  const revoked = await natural();
  assert.equal((await app.inject({url:plan+'/mail',method:'DELETE',headers})).statusCode,200);
  await tickReportMail(deps);
  assert.equal(await state(revoked),'revoked');
  assert.equal((await authorize(token)).statusCode,409);
  assert.equal((await authorize((await preview()).consentToken)).statusCode,200);
  const changed = await natural();
  await pool.query('UPDATE app_user SET email_verified_at=clock_timestamp() WHERE email=$1',[email]);
  await tickReportMail(deps);
  assert.equal(await state(changed),'address_changed');
  assert.equal((await preview()).authorized,false);
  assert.equal(calls,1);

  assert.equal((await authorize((await preview()).consentToken)).statusCode,200);
  const noAccess = await natural();
  await pool.query('UPDATE report_document SET deleted_at=now() WHERE run_id=$1',[noAccess]);
  await tickReportMail(deps);
  assert.equal(await state(noAccess),'access_denied');
  assert.equal(calls,1);

  for(const [mode, expected] of [['fail','failed'], ['timeout','unknown']]){
    const next = await natural();
    transport = mode;
    await pool.query(`UPDATE report_document SET evidence_json=jsonb_set(evidence_json,'{0,documentId}',to_jsonb($2::text)) WHERE run_id=$1`, [next,mode]);
    await tickReportMail(deps);
    assert.equal(await state(next),expected);
    assert.equal(await tickReportMail(deps),0);
  }
  assert.equal(calls,3);
  assert.equal((await pool.query("SELECT count(*)::int n FROM subscription_usage WHERE feature='email'")).rows[0].n,3);
  const failedGeneration = await natural();
  await pool.query("UPDATE report_run SET state='failed' WHERE id=$1",[failedGeneration]);
  await tickReportMail(deps);
  assert.equal(await state(failedGeneration),'generation_failed');
  const expired = await natural();
  await pool.query("UPDATE report_run SET created_at=now()-interval '25 hours' WHERE id=$1",[expired]);
  await tickReportMail(deps);
  assert.equal(await state(expired),'expired');
  const empty = await natural();
  await pool.query("UPDATE report_run SET state='needs_action',error_code='research_no_usable_material' WHERE id=$1",[empty]);
  await tickReportMail(deps);
  assert.equal(await state(empty),'empty');

  const paused = await natural();
  const toggle = (enabled:boolean)=>app.inject({url:plan,method:'PATCH',headers,payload:{enabled}});
  assert.equal((await toggle(false)).statusCode,200);
  assert.equal((await toggle(true)).statusCode,200);
  await tickReportMail(deps);
  assert.equal(await state(paused),'revoked');
  assert.equal((await preview()).authorized,false);
  assert.equal((await authorize((await preview()).consentToken)).statusCode,200);

  const pending = await natural();
  const patch = (name:string) => app.inject({url:plan,method:'PATCH',headers,payload:{name,ifRevision:'1'}});
  assert.equal((await patch('Changed scope')).statusCode,200);
  assert.equal((await patch('Stale tab')).statusCode,409);
  await tickReportMail(deps);
  assert.equal(await state(pending),'revoked');
  assert.equal((await preview()).consentToken,null);
  assert.equal((await preview()).authorized,false);
  assert.equal(calls,3);
});

test('user-scoped summaries count all matches and return a stable page after the fiftieth schedule',async t => {
  const {db, app, headers, url, id} = await fixture(t);
  await db.pool.query(`INSERT INTO report_schedule (owner_user_id,template,cadence,next_run_at,name,enabled,last_error)
    SELECT owner_user_id,template,cadence,next_run_at, 'Fixture '||n,false,CASE WHEN n=2 THEN 'requires attention' END
    FROM report_schedule CROSS JOIN generate_series(1,55) n WHERE id=$1`, [id]);
  const page = await app.inject({url:url+'?q=fixture&status=paused&offset=50&limit=10',headers});
  assert.equal(page.statusCode,200,page.body);
  assert.equal(page.json().schedules.length,5);
  assert.equal(page.json().counts.paused,55);
  assert.equal(page.json().counts.attention,1);
  const all = (await app.inject({url:url+'?status=attention',headers})).json();
  assert.equal(all.total,1);
  assert.equal(all.counts.all,56);
  assert.equal(all.schedules[0].name,'Fixture 2');
  assert.equal((await app.inject({url:url+'?limit=500',headers})).statusCode,400);
});

test('scheduler exposes fresh lane pulses, previews the retained DST slot and defers retry without changing the slot', {timeout:90_000}, async t => {
  const {db,app,headers,id,url,deps} = await fixture(t);
  const health = async () => (await app.inject({url:url+'/health',headers})).json();
  assert.equal((await health()).delivery.fresh,false);
  const stop = startReportScheduler(deps);
  t.after(stop);
  for(let i=0;i<100;i++){
    const data = await health();
    if(data.schedules.fresh && data.delivery.fresh)break;
    await delay(30);
  }
  stop();
  assert.equal((await health()).schedules.fresh,true);
  await db.pool.query("UPDATE report_scheduler_pulse SET stale_at=now()-interval '1 second' WHERE lane='delivery'");
  assert.equal((await health()).delivery.fresh,false);
  const slot = '2026-03-08T12:00:00.000Z';
  await db.pool.query("UPDATE report_schedule SET timezone='America/New_York',next_run_at=$1,enabled=true WHERE id=$2",[slot,id]);
  const preview = await app.inject({method:'POST',url:url+'/preview',headers,payload:{
    scheduleId:id,timezone:'America/New_York',cadence:'daily',windowMode:'period',
  }});
  assert.equal(preview.statusCode,200,preview.body);
  assert.equal(preview.json().preserved,true);
  assert.deepEqual(preview.json().windows[0],{from:'2026-03-07T13:00:00.000Z',to:slot});
  await db.pool.query("UPDATE report_schedule SET config_json=config_json||'{\"windowMode\":\"fixed\",\"windowStart\":\"bad\"}'::jsonb WHERE id=$1",[id]);
  await tickDueReportSchedules(deps);
  const {rows:[failed]} = await db.pool.query("SELECT next_run_at,last_status,retry_after>now() AS deferred FROM report_schedule WHERE id=$1",[id]);
  assert.equal(failed.last_status,'error');
  assert.equal(failed.deferred,true);
  assert.equal(failed.next_run_at.toISOString(),slot);
  assert.equal(await tickDueReportSchedules(deps),0);
  const relative=await app.inject({url:url+'/preview',method:'POST',headers,payload:{
    scheduleId:id,timezone:'America/New_York',cadence:'daily',windowMode:'recent_days',windowDays:3,
  }});
  assert.deepEqual(relative.json().windows[0],{from:'2026-03-06T00:00:00.000Z',to:'2026-03-09T00:00:00.000Z'});
});

test('published calendar preview and report share all filters and block reads after withdrawal', {timeout:90_000}, async t => {
  const {db,app,headers,url} = await fixture(t);
  const pool = db.pool;
  await pool.query("INSERT INTO ai_vendor(slug,name,website_url) VALUES ('trial-a','A','https://a.test'),('trial-b','B','https://b.test')");
  for(const [vendor,kind,status,publication,title,date] of [
    ['trial-a','model_release','released','published','Hiking tent','2026-07-10'],
    ['trial-b','model_release','released','published','Hiking tent B','2026-07-10'],
    ['trial-a','model_update','released','published','Hiking change','2026-07-10'],
    ['trial-a','model_release','retired','published','Hiking old','2026-07-10'],
    ['trial-a','model_release','released','unpublished','Hiking draft','2026-07-10'],
    ['trial-a','model_release','released','published','Other','2026-07-10'],
    ['trial-a','model_release','released','published','Hiking later','2026-07-11'],
  ]) await pool.query(`INSERT INTO ai_release_event(vendor_id,event_type,event_status,publication_status,title,event_date)
    SELECT id,$2,$3,$4,$5,$6 FROM ai_vendor WHERE slug=$1`,[vendor,kind,status,publication,title,date]);
  const aiFilters={vendor:'trial-a',eventType:'model_release',eventStatus:'released'};
  const scope={aiFilters,topic:'Hiking',from:'2026-07-10T00:00:00Z',to:'2026-07-11T00:00:00Z'};
  const preview=await app.inject({url:url+'/ai-preview',method:'POST',headers,payload:scope});
  assert.equal(preview.statusCode,200,preview.body);
  assert.equal(preview.json().count,1);
  const evidence=preview.json().samples[0];
  assert.equal(evidence.title,'Hiking tent');
  const config={kind:'report',primarySource:'stories',skipLlm:true,useModelTerms:false,topic:scope.topic,
    windowMode:'fixed',windowStart:scope.from,windowEnd:scope.to,aiFilters};
  const create=(cfg:object)=>app.inject({url,method:'POST',headers,payload:{
    name:'Release notes',template:'industry',cadence:'daily',enabled:false,config:cfg,
  }});
  assert.equal((await create({...config,aiFilters:{eventStatus:'invalid'}})).statusCode,422);
  const made=await create(config);
  assert.equal(made.statusCode,200,made.body);
  const triggered=await app.inject({method:'POST',url:url+'/'+made.json().schedule.id+'/trigger',headers});
  assert.equal(triggered.statusCode,200,triggered.body);
  let reportId:string|undefined;
  for(let i=0;i<120;i++){
    const run=(await pool.query('SELECT report_id,state,error_code,error_message FROM report_run WHERE id=$1',[triggered.json().runId])).rows[0];
    if(run.report_id){reportId=run.report_id;break;}
    if(['failed','needs_action'].includes(run.state)) assert.fail(JSON.stringify(run));
    await delay(70);
  }
  assert.ok(reportId);
  const read=()=>app.inject({url:'/v1/reports/'+reportId,headers});
  const report=await read();
  assert.equal(report.statusCode,200,report.body);
  assert.deepEqual(report.json().report.evidence,[evidence]);
  await pool.query("UPDATE ai_release_event SET publication_status='unpublished' WHERE id=$1",[evidence.documentId]);
  assert.ok([403,404].includes((await read()).statusCode));
});

test('fixed membership reuses only the authorized study and cannot fall back to a broader search', {timeout:90_000}, async t => {
  const {db,app,headers,url,deps} = await fixture(t);
  const pool=db.pool;
  const {rows:[study]}=await pool.query('SELECT study_id, request_json, response_json FROM report_explore_study ORDER BY created_at DESC LIMIT 1');
  assert.ok(study?.study_id);
  const config={kind:'report',primarySource:'explore_study',reuseStudyId:study.study_id,skipLlm:true,useModelTerms:false,topic:'Headphones'};
  const made=await app.inject({method:'POST',url,headers,payload:{name:'Pinned',template:'social',cadence:'daily',enabled:false,config}});
  assert.equal(made.statusCode,200,made.body);
  const trigger=()=>app.inject({method:'POST',url:url+'/'+made.json().schedule.id+'/trigger',headers});
  const started=await trigger();
  assert.equal(started.statusCode,200,started.body);
  let ready=false;
  for(let i=0;i<120;i++){
    const run=(await pool.query('SELECT report_id,state,error_code,error_message,plan_json,snapshot_json FROM report_run WHERE id=$1',[started.json().runId])).rows[0];
    if(run.report_id){
      assert.equal(run.plan_json.reuseStudyId,study.study_id);
      assert.equal(run.snapshot_json.scopes[0].rootStudyId ?? run.snapshot_json.scopes[0].studyId,study.study_id);
      ready=true;break;
    }
    if(['failed','needs_action'].includes(run.state)) assert.fail(JSON.stringify({code:run.error_code,message:run.error_message}));
    await delay(70);
  }
  assert.ok(ready);
  await pool.query("UPDATE report_explore_study SET expires_at=now()-interval '1 day' WHERE study_id=$1",[study.study_id]);
  const expired=await trigger();
  assert.ok([403,404,410].includes(expired.statusCode),expired.body);
  const scheduleId=made.json().schedule.id;
  await pool.query("UPDATE report_schedule SET enabled=true,next_run_at=now()-interval '1 minute' WHERE id=$1",[scheduleId]);
  await tickDueReportSchedules(deps);
  assert.equal((await pool.query('SELECT enabled FROM report_schedule WHERE id=$1',[scheduleId])).rows[0].enabled,false);
  assert.equal((await pool.query('SELECT id FROM report_run WHERE schedule_id=$1',[scheduleId])).rowCount,1);
});

test('two unattended processes share one slot and one local mail receipt; a restart never resends uncertain mail', {timeout:120_000}, async t=>{
  const {db,app,url,id,runId,headers,email}=await fixture(t);
  const {pool}=db;
  process.env.REPORT_EMAIL_ENABLED='true';
  process.env.AUTH_EMAIL_FROM='fixture@example.test';
  process.env.RESEND_API_KEY='fixture-only';
  await pool.query(`UPDATE app_user SET email_verified_at=now(),
    plan_exception='{"dailyReports":50,"dailyEmails":10}',plan_exception_until=now()+interval '1 day' WHERE email=$1`,[email]);
  const preview=(await app.inject({url:'/v1/reports/runs/'+runId+'/mail',headers})).json();
  const grant=await app.inject({method:'POST',url:url+'/'+id+'/mail',headers,payload:{runId,confirm:preview.consentToken}});
  assert.equal(grant.statusCode,200,grant.body);
  const captured:{key:unknown;recipient:string[];subject:string}[]=[];
  const sink=createServer(async(req,res)=>{
    let body='';
    for await(const part of req)body+=part;
    const payload=JSON.parse(body);
    captured.push({key:req.headers['idempotency-key'],recipient:payload.to,subject:payload.subject});
    await delay(120);
    res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify({id:'isolated-receipt'}));
  });
  sink.listen(0,'127.0.0.1');
  await once(sink,'listening');
  const port=String((sink.address() as {port:number}).port);
  const errors:string[]=[];
  const children=new Set<ReturnType<typeof fork>>();
  const shutdown=async()=>{
    await Promise.all([...children].map(async child=>{
      if(child.exitCode===null && child.connected && child.signalCode===null){
        const exited=once(child,'exit');
        child.send('stop');
        await exited;
      }
      children.delete(child);
    }));
  };
  // Stop every child before the temporary DB is dropped.
  const launch=async()=>{
    const child=fork(resolve('tests/helpers/automation-replica.ts'),[],{
      execArgv:['--import','tsx'],env:{
        SystemRoot:process.env.SystemRoot,PATH:process.env.PATH,TEMP:process.env.TEMP,TMP:process.env.TMP,
        NODE_ENV:'test',REPLICA_FIXTURE_DB:db.url,REPLICA_FIXTURE_PORT:port,
        REPORT_EMAIL_ENABLED:'true',AUTH_EMAIL_FROM:'fixture@example.test',RESEND_API_KEY:'fixture-only',
        REPORT_SCHEDULER_TICK_MS:'5000',
      },
    });
    children.add(child);
    child.on('message',m=>{if(typeof m==='object'&&m&&'error' in m)errors.push(String(m.error));});
    assert.equal((await once(child,'message',{signal:AbortSignal.timeout(20000)}))[0],'ready');
    return child;
  };
  try {
    const pair=await Promise.all([launch(),launch()]);
    await pool.query('UPDATE report_schedule SET next_run_at=now() WHERE id=$1',[id]);
    const watch=(await app.inject({url:url+'/watch?planId='+id,headers})).json();
    assert.equal(watch.waiting,1);
    assert.equal(watch.upcoming[0].id,id);
    assert.equal(watch.focus.id,id);
    assert.equal((await app.inject({url:url+'/watch?planId=00000000-0000-4000-a000-000000000000',headers})).statusCode,404);
    pair.forEach(child=>child.send('start'));
    // No API requests or browser activity from here through restart.
    const delivered=async()=>pool.query(`SELECT r.id,r.state,r.error_code,r.delivery_status,m.receipt
      FROM report_run r LEFT JOIN report_mail m ON m.run_id=r.id
      WHERE r.schedule_id=$1 AND r.id<>$2`,[id,runId]);
    for(let i=0;i<200;i++){
      if(['accepted','generation_failed','failed','unknown'].includes((await delivered()).rows[0]?.delivery_status))break;
      await delay(100);
    }
    const results=await delivered();
    assert.equal(results.rowCount,1,JSON.stringify(errors));
    assert.equal(results.rows[0].receipt,'isolated-receipt',JSON.stringify([errors,results.rows]));
    assert.equal(captured.length,1);
    assert.deepEqual(captured[0].recipient,[email]);
    assert.match(String(captured[0].key),/^report-[0-9a-f]{64}$/);
    assert.equal(captured[0].subject.length>0,true);
    await shutdown();

    // Simulate a crash after transport handoff but before saving its receipt.
    const sentId=results.rows[0].id;
    await pool.query("UPDATE report_mail SET receipt=NULL,status='sending',updated_at=now()-interval '11 minutes' WHERE run_id=$1",[sentId]);
    await pool.query("UPDATE report_run SET delivery_status='sending' WHERE id=$1",[sentId]);
    const restarted=await launch();
    restarted.send('start');
    for(let i=0;i<100;i++){
      if((await delivered()).rows[0]?.delivery_status==='unknown')break;
      await delay(75);
    }
    assert.equal((await delivered()).rows[0]?.delivery_status,'unknown');
    assert.equal(captured.length,1);
    assert.deepEqual(errors,[]);
  } finally {
    await shutdown();
    sink.closeAllConnections();
    await new Promise<void>(done=>sink.close(()=>done()));
  }
});

test('a surviving scheduler reclaims interrupted work after a peer releases its run lock', {timeout:90_000}, async t=>{
  const {db,runId,deps}=await fixture(t);
  const {pool}=db;
  const peer=await pool.connect();
  const prior=process.env.REPORT_SCHEDULER_TICK_MS;
  process.env.REPORT_SCHEDULER_TICK_MS='5000';
  let stop:()=>void=()=>{};
  let released=false;
  try {
    const {rows:[copy]}=await peer.query(`INSERT INTO report_run(owner_user_id,template,title,scope_hash,plan_json,state,stage_label)
      SELECT owner_user_id,template,title,scope_hash,plan_json,'preparing','interrupted' FROM report_run WHERE id=$1 RETURNING id`,[runId]);
    await peer.query('SELECT pg_advisory_lock(hashtextextended($1,0))',['report-run:'+copy.id]);
    const check=async()=>(await pool.query('SELECT state,report_id FROM report_run WHERE id=$1',[copy.id])).rows[0];
    const realNow=Date.now;
    let elapsed=0;
    t.mock.method(Date,'now',()=>realNow()+elapsed);
    stop=startReportScheduler(deps);
    for(let i=0;i<100;i++){
      if((await pool.query("SELECT 1 FROM report_scheduler_pulse WHERE lane='schedules'")).rowCount)break;
      await delay(30);
    }
    await delay(250);
    assert.equal((await check()).state,'preparing');
    // Drop the simulated peer connection. The surviving scheduler stays online.
    peer.release(true);
    released=true;
    elapsed=65_000;
    for(let i=0;i<180;i++){
      if((await check()).report_id)break;
      await delay(100);
    }
    assert.ok((await check()).report_id);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM report_document WHERE run_id=$1',[copy.id])).rows[0].n,1);
  } finally {
    stop();
    if(!released)peer.release(true);
    if(prior===undefined)delete process.env.REPORT_SCHEDULER_TICK_MS;
    else process.env.REPORT_SCHEDULER_TICK_MS=prior;
  }
});
