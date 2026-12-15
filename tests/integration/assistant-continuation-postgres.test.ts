import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import test from 'node:test';
import {buildApp} from '../../apps/api/src/app';
import {bootstrapOwner} from '../../src/modules/access/sql';
import {testDatabase} from '../helpers/database';
import {researchSample} from '../helpers/research-sample';
import {startSequence} from '../../src/modules/assistant/execution';
import type { AgentTurn } from '../../packages/contracts/src/assistant';

test('confirmed assistant plans continue across API restarts, serialize replicas, and stop on revocation',async t=>{
  const db=await testDatabase();
  t.after(db.close);
  const origin='http://sequence.test',email='viewer@example.test',password='local-only-assistant';
  await bootstrapOwner(db.pool,password,email);
  await researchSample(db.pool);
  await db.pool.query("UPDATE app_user SET role='viewer' WHERE email=$1",[email]);
  await db.pool.query(`UPDATE plan_collection_policy SET report_limits=report_limits||'{"dailyReports":12}'::jsonb`);
  const make=()=>buildApp({pool:db.pool,origin,secureCookies:false,sessionSecret:'local-test-fixture-assistant-only'.repeat(2),providers:[],rateLimitMax:500});
  const app=await make();
  const login=await app.inject({method:'POST',url:'/v1/auth/login',headers:{origin},payload:{email,password}});
  assert.equal(login.statusCode,200,login.body);
  const headers={origin,cookie:login.headers['set-cookie']!.toString().split(';')[0]};
  const open=async (server:typeof app,question:string,path='/assistant')=>{
    const payload={threadId:randomUUID(),id:randomUUID(),question,path,useModel:false};
    const reply=await server.inject({method:'POST',url:'/v1/assistant/turns',headers,payload});
    assert.equal(reply.statusCode,200,reply.body);
    return reply.json().turn as AgentTurn;
  };
  const turn=await open(app,'调研「Headphones」，保存到项目并生成报告');
  const execute=(server:typeof app,t:AgentTurn,actions=['analyze','save','generate'])=>server.inject({
    method:'POST',url:'/v1/assistant/turns/'+t.id+'/execute',headers,payload:{actions,confirmed:true},
  });
  assert.equal((await execute(app,turn,['analyze','generate'])).statusCode,409);
  const submit=await execute(app,turn);
  assert.equal(submit.statusCode,200,submit.body);
  assert.equal(submit.json().turn.execution.state,'running');
  assert.doesNotMatch(submit.body,/execution_session|execution_sources|sessionId/);
  const get=async(server:typeof app,t:AgentTurn)=>{
    const data=await server.inject({headers,url:'/v1/assistant/threads/'+t.threadId});
    assert.equal(data.statusCode,200,data.body);
    return data.json().turns[0] as AgentTurn;
  };
  let ready:AgentTurn=turn;
  for(let i=0;i<60;i++){
    ready=await get(app,turn);
    if(ready.receipts.analyze||ready.execution?.state==='paused')break;
    await delay(60);
  }
  assert.ok(ready.receipts.analyze?.runId,JSON.stringify(ready));
  await app.close();
  // A different process recovers the lease. No browser or open conversation is necessary.
  const a=await make(),b=await make();
  t.after(async()=>{await Promise.all([a.close(),b.close()]);});
  await Promise.all([a.listen({host:'127.0.0.1',port:0}),b.listen({host:'127.0.0.1',port:0})]);
  const replay=await execute(b,turn);
  assert.equal(replay.statusCode,200,replay.body);
  async function settled(t:AgentTurn){
    let row=await get(a,t);
    for(let i=0;i<120&&row.execution?.state==='running';i++){await delay(180);row=await get(b,t);}
    return row;
  }
  const completed=await settled(turn);
  assert.equal(completed.execution?.state,'completed',JSON.stringify(completed));
  assert.ok(completed.receipts.generate?.runId);
  assert.ok(completed.receipts.save?.projectId);
  const counts=async()=>(await db.pool.query(`SELECT
    (SELECT count(*)::int FROM report_run) AS runs,(SELECT count(*)::int FROM monitor_project) AS projects,
    (SELECT count(*)::int FROM report_document) AS reports,(SELECT count(*)::int FROM source_collection_job) AS jobs,
    (SELECT count(*)::int FROM report_model_usage) AS model`)).rows[0];
  assert.deepEqual(await counts(),{runs:2,projects:1,reports:1,jobs:0,model:0});
  assert.equal((await execute(a,turn)).json().turn.execution.state,'completed');
  const {rows:[study]}=await db.pool.query('SELECT step_progress_json FROM report_run WHERE id=$1',[ready.receipts.analyze.runId]);
  const id=study.step_progress_json.studyId;
  const again=await open(b,'保存到项目并生成报告','/explore?studyId='+id);
  // A real consent held in the database must be rejected after its bound session is revoked.
  const {rows:[session]}=await db.pool.query('SELECT id,user_id FROM app_session WHERE client_kind=\'browser\' LIMIT 1');
  const actor={sessionId:session.id,userId:session.user_id,role:'viewer' as const,email,planTier:'free' as const,
    scopes:['read' as const],clientKind:'browser' as const,allowedSourceIds:null};
  const stopped=await open(b,'保存到项目并生成报告','/explore?studyId='+id);
  await startSequence(db.pool,actor,stopped,['save','generate']);
  const stop=await b.inject({method:'POST',url:'/v1/assistant/turns/'+stopped.id+'/stop',headers,payload:{}});
  assert.equal(stop.json().turn.execution.state,'stopped',stop.body);
  await startSequence(db.pool,actor,again,['save','generate']);
  await db.pool.query('DELETE FROM app_session WHERE id=$1',[session.id]);
  for(let i=0;i<50;i++){
    const {rows:[check]}=await db.pool.query('SELECT execution FROM assistant_turn WHERE id=$1',[again.id]);
    if(check.execution.state==='paused')break;
    await delay(100);
  }
  const {rows:[last]}=await db.pool.query('SELECT execution, execution_session_id FROM assistant_turn WHERE id=$1',[again.id]);
  assert.equal(last.execution.state,'paused',JSON.stringify(last));
  assert.match(last.execution.message,/授权已过期/);
  assert.equal(last.execution_session_id,null);
  assert.deepEqual(await counts(),{runs:2,projects:1,reports:1,jobs:0,model:0});
});
