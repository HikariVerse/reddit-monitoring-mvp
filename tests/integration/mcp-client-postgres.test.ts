import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { buildApp } from "../../apps/api/src/app";
import { bootstrapOwner, createSession, findActor } from "../../src/modules/access/sql";
import { readResearchRun, saveResearchProject, startResearchReport } from "../../src/modules/access/research-actions";
import type { ArchiveRuntimeFacade } from "../../src/modules/archive-analysis/index";
import { commitContentBatch, prepareContentBatch } from "../../src/modules/content/index";
import { transaction } from "../../src/storage/db";
import { testDatabase } from "../helpers/database";
import { batchItem } from "../helpers/content-batch-fixtures";

test("official MCP client saves a study and generates a pure data report once with explicit permission", async t => {
  const db = await testDatabase();
  t.after(db.close);
  const origin = "http://client.test", email = "client@example.test", password = "test-local-mcp-client-only";
  await bootstrapOwner(db.pool, password, email);
  const { rows:[user] } = await db.pool.query("UPDATE app_user SET role='viewer' WHERE email=$1 RETURNING id",[email]);
  let archive!: ArchiveRuntimeFacade;
  const app = await buildApp({pool:db.pool, origin, secureCookies:false, sessionSecret:"isolated-mcp".repeat(4), providers:[], rateLimitMax:500,
    onArchiveRuntime:runtime=>{ archive=runtime; }});
  t.after(()=>app.close());
  const base = await app.listen({host:"127.0.0.1",port:0});
  const login = await app.inject({method:"POST",url:"/v1/auth/login",headers:{origin},payload:{email,password}});
  assert.equal(login.statusCode,200,login.body);
  const headers = {origin,cookie:login.headers["set-cookie"]!.toString().split(";")[0]};
  const from = "2026-01-01T00:00:00.000Z", to = "2026-02-01T00:00:00.000Z", fetchedAt = "2026-03-01T00:00:00.000Z";
  const sourceId = await transaction(db.pool, async client => {
    const { rows:[source] } = await client.query(
      `INSERT INTO collection_source(id,platform_id,primary_provider,label,target,content_kind,delivery_mode,created_at,updated_at)
       SELECT gen_random_uuid(),id,'twitterapis','MCP fixture','{"type":"search","query":"Headphones"}','post','pull',$1,$1
       FROM source WHERE code='x' RETURNING id,platform_id`,[fetchedAt]);
    const externalId = "550000001";
    const item = batchItem(source.id,{platform:"x",kind:"post",externalId,title:"Headphones for meetings",
      text:"Headphones vary in comfort and battery life.",url:"https://x.com/i/status/"+externalId,
      publishedAt:from,fetchedAt,platformDetails:{platform:"x",conversationId:externalId,isReply:false,isRepost:false,isQuote:false,sensitive:false}});
    item.observation = {...item.observation,provider:"twitterapis",fetchedAt,sourceObservedAt:null,metrics:{}};
    await commitContentBatch(client,{id:source.id,platformId:source.platform_id,platform:"x",provider:"twitterapis",contentKinds:["post"]},
      prepareContentBatch([item]),fetchedAt);
    return source.id;
  });
  const analyze = async (query:string) => {
    const reply = await app.inject({method:"POST",url:"/v1/explore/analyze",headers,
      payload:{sourceMode:"x_api",query,from,to,cutoff:"2026-03-02T00:00:00Z",limit:25}});
    assert.equal(reply.statusCode,200,reply.body);
    assert.equal(reply.json().sourceProfile.analyzedDocuments,1);
    return reply.json().studyId as string;
  };
  const studyId = await analyze("Headphones");
  const create = (scopes:string[],confirmWrites?:true) => app.inject({method:"POST",url:"/v1/personal-mcp",headers,
    payload:{label:"SDK client",days:1,scopes,confirmWrites}});
  const connect = async (token:string) => {
    const client = new Client({name:"siftline-test",version:"1"});
    await client.connect(new StreamableHTTPClientTransport(new URL("/v1/mcp",base),{
      requestInit:{headers:{Authorization:"Bearer "+token}},
    }));
    t.after(()=>client.close());
    return client;
  };
  const scopes = ["study","report","project.save","report.create"];
  assert.equal((await create(scopes)).statusCode,400);
  assert.equal((await create(["study","report.create"],true)).statusCode,400);
  const readonly = await connect((await create(["study","report"])).json().token);
  assert.ok((await readonly.listTools()).tools.every(x=>x.annotations?.readOnlyHint));
  await assert.rejects(readonly.callTool({name:"save_study",arguments:{studyId}}));
  const grant = await create(scopes,true);
  assert.equal(grant.statusCode,200,grant.body);
  const client = await connect(grant.json().token);
  const writes = (await client.listTools()).tools.filter(x=>!x.annotations?.readOnlyHint);
  assert.deepEqual(writes.map(x=>x.name),["save_study","create_report"]);
  const call = (name:string,args:Record<string,string>) => client.callTool({name,arguments:args});
  const data = async (name:string,args:Record<string,string>) => {
    const reply = await call(name,args);
    assert.ok(!reply.isError,JSON.stringify(reply.content));
    return reply.structuredContent as Record<string,string>;
  };
  const balance = async () => (await app.inject({url:"/v1/personal-mcp",headers})).json().writes.used;
  assert.equal(await balance(),0);
  const request = {studyId,requestId:"client-001",title:"Headphone test"};
  await assert.rejects(call("create_report",{...request,skipLlm:"false"}));
  const exception = async (limit:number) => db.pool.query(
    "UPDATE app_user SET plan_exception=$1,plan_exception_until=now()+interval '1 day' WHERE email=$2",
    [{dailyMcpWrites:limit},email]);
  await exception(0);
  assert.equal((await call("save_study",{studyId})).isError,true);
  assert.equal((await call("create_report",request)).isError,true);
  const counts = async () => (await db.pool.query(`SELECT
    (SELECT count(*)::int FROM monitor_project) AS projects,
    (SELECT count(*)::int FROM report_run) AS runs,
    (SELECT count(*)::int FROM source_collection_job) AS jobs`)).rows[0];
  assert.deepEqual(await counts(),{projects:0,runs:0,jobs:0});
  await exception(2);
  const saves = await Promise.all([1,2].map(()=>data("save_study",{studyId,name:"Personal study"})));
  assert.equal(saves[0].projectId,saves[1].projectId);
  assert.equal(await balance(),1);
  const machineKey = await createSession(db.pool,user.id,"machine",["read","projects:write"],null,1,"machine");
  const machine = await findActor(db.pool,machineKey.token,"machine");
  assert.ok(machine);
  const projectUrl = "/v1/projects/"+saves[0].projectId;
  assert.equal((await app.inject({url:projectUrl,headers})).statusCode,200);
  assert.equal((await app.inject({url:projectUrl,headers:{authorization:"Bearer "+machineKey.token}})).statusCode,404);
  assert.equal((await app.inject({url:projectUrl,headers:{authorization:"Bearer "+grant.json().token}})).statusCode,401);
  await assert.rejects(saveResearchProject(db.pool,archive,machine,{studyId}),/Personal credential required/);
  await assert.rejects(startResearchReport(db.pool,archive,machine,request),/Personal credential required/);
  const runs = await Promise.all([1,2].map(()=>data("create_report",request)));
  const runId = runs[0].runId;
  assert.equal(runId,runs[1].runId);
  assert.equal(await balance(),2);
  assert.equal((await call("create_report",{...request,title:"changed"})).isError,true);
  assert.equal((await call("create_report",{...request,requestId:"client-002"})).isError,true);
  let run = await data("report_run",{runId});
  for(let n=0;n<80 && !run.reportId;n++){
    if (["failed","needs_action","canceled"].includes(run.state)) assert.fail(JSON.stringify(run));
    await delay(60);
    run=await data("report_run",{runId});
  }
  assert.equal(run.state,"ready",JSON.stringify(run));
  const report = await data("report",{id:run.reportId});
  assert.match(report.text,/Headphone test/);
  assert.equal((await db.pool.query("SELECT mode FROM report_document WHERE id=$1",[run.reportId])).rows[0].mode,"pure_data");
  assert.deepEqual(await counts(),{projects:1,runs:1,jobs:0});
  assert.equal((await db.pool.query("SELECT count(*)::int AS n FROM app_audit_log WHERE action LIKE 'mcp.%'")).rows[0].n,2);
  assert.equal((await data("save_study",{studyId})).projectId,saves[0].projectId);
  assert.equal((await data("create_report",request)).runId,runId);
  await db.pool.query("UPDATE app_user SET quota_override=$1 WHERE email=$2",[{allowedSourceIds:[]},email]);
  for (const [name,args] of Object.entries<Record<string,string>>({study:{id:studyId},save_study:{studyId},create_report:request,
    report_run:{runId},report:{id:run.reportId}})) {
    const reply = await call(name,args);
    assert.equal(reply.isError,true,name);
    assert.doesNotMatch(JSON.stringify(reply),/Headphone test/);
  }
  await db.pool.query("UPDATE app_user SET quota_override=$1 WHERE email=$2",[{allowedSourceIds:[sourceId]},email]);
  assert.equal((await data("report_run",{runId})).reportId,run.reportId);
  const browserToken = await createSession(db.pool,user.id,"browser",["read"],null,1);
  const browser = await findActor(db.pool,browserToken.token,"browser");
  assert.ok(browser);
  assert.equal((await saveResearchProject(db.pool,archive,browser,{studyId})).projectId,saves[0].projectId);
  assert.equal((await readResearchRun(db.pool,archive,browser,runId)).reportId,run.reportId);
  const browserRun = await startResearchReport(db.pool,archive,browser,request);
  assert.notEqual(browserRun.runId,runId,"Assistant and MCP have separate idempotency domains");
  for(let n=0;n<80;n++){
    if((await readResearchRun(db.pool,archive,browser,browserRun.runId)).reportId) break;
    await delay(60);
  }
  assert.ok((await readResearchRun(db.pool,archive,browser,browserRun.runId)).reportId);
  assert.equal(await balance(),2,"Assistant operations do not spend MCP credits");
  await db.pool.query("DELETE FROM app_session WHERE id=$1",[browser.sessionId]);
  await assert.rejects(readResearchRun(db.pool,archive,browser,runId),/Authorization changed/);
  await app.inject({method:"DELETE",url:"/v1/personal-mcp/"+grant.json().id,headers});
  await assert.rejects(call("save_study",{studyId}));
});
