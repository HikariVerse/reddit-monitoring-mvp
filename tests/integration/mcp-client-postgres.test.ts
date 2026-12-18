import {researchSample} from '../helpers/research-sample';
import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { buildApp } from "../../apps/api/src/app";
import { bootstrapOwner, createSession, findActor } from "../../src/modules/access/sql";
import { readResearchRun, saveResearchProject, startResearchReport } from "../../src/modules/access/research-actions";
import type { ArchiveRuntimeFacade } from "../../src/modules/archive-analysis/index";
import { testDatabase } from "../helpers/database";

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
  const {sourceId,from,to}=await researchSample(db.pool);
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
  assert.deepEqual(writes.map(x=>x.name),["start_explore","save_study","create_report"]);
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
  const studies = await data("studies",{});
  assert.ok(JSON.stringify(studies).includes(studyId));
  const snapshot = await call("study",{id:studyId});
  const ref=(snapshot.structuredContent as {references:{studyId:string;id:string;url:string}[]}).references[0];
  assert.equal(ref.studyId,studyId);
  assert.equal(new URL(ref.url).searchParams.get("evidenceId"),ref.id);
  const studyMd=await app.inject({url:"/v1/research/brief/study/"+studyId+"?format=markdown",headers});
  assert.ok(studyMd.body.replaceAll("\\","").includes("["+ref.studyId+"/"+ref.id+"]"));
  const evidenceArgs={id:ref.studyId,evidenceId:ref.id};
  const evidence = await client.callTool({name:"evidence",arguments:{...evidenceArgs,offset:0,limit:1}});
  const page=evidence.structuredContent as {total:number;references:unknown[]};
  assert.equal(page.total,1);
  assert.match(JSON.stringify(page.references),/550000001/);
  await assert.rejects(client.callTool({name:"evidence",arguments:{...evidenceArgs,offset:-1}}));
  const exportUrl="/v1/research/brief/report/"+run.reportId;
  const md=await app.inject({url:exportUrl+"?format=markdown",headers});
  assert.equal(md.statusCode,200,md.body);
  assert.match(md.body,/核查引用/);
  assert.match(md.headers["content-type"]!,/text\/markdown/);
  const json=await app.inject({url:exportUrl+"?format=json",headers});
  assert.equal(json.json().windows[0].analyzed,1);
  assert.ok(Object.keys(json.json().populations).length);
  assert.doesNotMatch(json.body,/researchAccess|onlineDocumentIds|token_hash/);
  assert.equal((await db.pool.query("SELECT mode FROM report_document WHERE id=$1",[run.reportId])).rows[0].mode,"pure_data");
  assert.deepEqual(await counts(),{projects:1,runs:1,jobs:0});
  assert.equal((await db.pool.query("SELECT count(*)::int AS n FROM app_audit_log WHERE action LIKE 'mcp.%'")).rows[0].n,2);
  assert.equal((await data("save_study",{studyId})).projectId,saves[0].projectId);
  assert.equal((await data("create_report",request)).runId,runId);
  await db.pool.query("UPDATE app_user SET quota_override=$1 WHERE email=$2",[{allowedSourceIds:[]},email]);
  assert.deepEqual((await data("studies",{})).studies,[]);
  for (const format of ["json","markdown"]) {
    const revoked=await app.inject({url:exportUrl+"?format="+format,headers});
    assert.equal(revoked.statusCode,403);
    assert.doesNotMatch(revoked.body,/Headphone test/);
  }
  for (const [name,args] of Object.entries<Record<string,string>>({study:{id:studyId},evidence:evidenceArgs,save_study:{studyId},create_report:request,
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
  const access=(suffix:string)=>app.inject({headers,url:"/v1/research/access/"+suffix});
  const checkReport=async(status:number)=>{
    for(const url of ["/v1/reports/"+run.reportId,"/v1/reports/"+run.reportId+"/export",
      "/v1/research/access/report/"+run.reportId,exportUrl+"?format=json",exportUrl+"?format=markdown"]){
      const res=await app.inject({url,headers});
      assert.equal(res.statusCode,status,url+" "+res.body.slice(0,120));
      assert.doesNotMatch(res.body,/Headphone test/);
    }
    const response=await app.inject({url:"/v1/reports/runs/"+runId,headers});
    const masked=response.json().run;
    assert.equal(masked.dataAccess,"revoked");
    assert.equal(masked.reportId,null);
    assert.equal(masked.title,"资料不可用");
    assert.doesNotMatch(response.body,/Headphone test/);
    assert.equal((await call("report",{id:run.reportId})).isError,true);
    assert.equal((await call("report_run",{runId})).isError,true);
    await assert.rejects(readResearchRun(db.pool,archive,browser,runId));
  };
  const checkStudy=async()=>{
    for(const url of ["/v1/explore/studies/"+studyId,"/v1/research/access/study/"+studyId,
      "/v1/research/brief/study/"+studyId+"?format=markdown","/v1/research/brief/study/"+studyId+"?format=json"]){
      const res=await app.inject({url,headers});
      assert.ok([403,404,410].includes(res.statusCode),url+" "+res.body.slice(0,120));
    }
    const res=await app.inject({method:"POST",url:"/v1/explore/evidence",headers,payload:{studyId:ref.studyId,evidenceId:ref.id,limit:1}});
    assert.ok([403,404,410].includes(res.statusCode),res.body.slice(0,120));
    assert.equal((await call("study",{id:studyId})).isError,true);
    assert.equal((await call("evidence",evidenceArgs)).isError,true);
  };
  await db.pool.query("UPDATE app_user SET quota_override=$1 WHERE email=$2",[{allowedSourceIds:[sourceId],exportEnabled:false},email]);
  for(const suffix of ["report/"+run.reportId,"study/"+studyId]){
    const read=await access(suffix);
    assert.equal(read.statusCode,200,read.body);
    assert.deepEqual(read.json(),{allowed:true});
    assert.match(read.headers["cache-control"]!,/no-store/);
    assert.equal((await access(suffix+"?purpose=export")).statusCode,403);
  }
  await db.pool.query("UPDATE app_user SET quota_override=$1 WHERE email=$2",[{allowedSourceIds:[sourceId]},email]);
  for(const state of ["removed","deleted"]){
    await db.pool.query("UPDATE content SET availability=$1",[state]);
    await checkStudy();
    await checkReport(403);
  }
  await db.pool.query("UPDATE content SET availability='available'");
  assert.equal((await access("report/"+run.reportId+"?purpose=export")).statusCode,200);
  const deleted=await app.inject({method:"DELETE",url:"/v1/reports/"+run.reportId,headers});
  assert.equal(deleted.statusCode,200,deleted.body);
  await checkReport(404);
  const {rows:[original]}=await db.pool.query("SELECT request_json FROM report_explore_study WHERE study_id=$1",[studyId]);
  await db.pool.query("UPDATE report_explore_study SET request_json=request_json-'researchAccess' WHERE study_id=$1",[studyId]);
  await checkStudy();
  await db.pool.query("UPDATE report_explore_study SET request_json=$1 WHERE study_id=$2",[original.request_json,studyId]);
  assert.equal((await access("study/"+studyId)).statusCode,200);
  await db.pool.query("UPDATE report_explore_study SET expires_at=now()-interval '1 second'");
  await checkStudy();
  await db.pool.query("DELETE FROM app_session WHERE id=$1",[browser.sessionId]);
  await assert.rejects(readResearchRun(db.pool,archive,browser,runId),/Authorization changed/);
  await app.inject({method:"DELETE",url:"/v1/personal-mcp/"+grant.json().id,headers});
  await assert.rejects(call("save_study",{studyId}));
});
