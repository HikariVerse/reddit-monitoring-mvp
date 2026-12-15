import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { buildApp } from "../../apps/api/src/app";
import { bootstrapOwner } from "../../src/modules/access/sql";
import { testDatabase } from "../helpers/database";

test("MCP automation scopes gate drafts, reviewed transitions, quotas, email and retries", async t=>{
  const db=await testDatabase();
  t.after(db.close);
  const origin="http://schedule.test",email="schedules@example.test",password="schedules-isolated-only";
  await bootstrapOwner(db.pool,password,email);
  await db.pool.query("UPDATE app_user SET role='viewer' WHERE email=$1",[email]);
  await db.pool.query("UPDATE source_provider_budget SET enabled=false");
  const app=await buildApp({pool:db.pool,providers:[],origin,secureCookies:false,sessionSecret:"schedule".repeat(6),rateLimitMax:500});
  t.after(()=>app.close());
  const base=await app.listen({host:"127.0.0.1",port:0});
  const login=await app.inject({method:"POST",url:"/v1/auth/login",headers:{origin},payload:{email,password}});
  const headers={origin,cookie:login.headers["set-cookie"]!.toString().split(";")[0]};
  const create=(scopes:string[],confirmWrites?:true)=>app.inject({method:"POST",url:"/v1/personal-mcp",headers,
    payload:{label:"schedule",days:1,scopes,confirmWrites}});
  const connect=async(scopes:string[],confirmed?:true)=>{
    const response=await create(scopes,confirmed);
    assert.equal(response.statusCode,200,response.body);
    const client=new Client({name:"test-schedules",version:"1"});
    await client.connect(new StreamableHTTPClientTransport(new URL("/v1/mcp",base),{
      requestInit:{headers:{authorization:"Bearer "+response.json().token}}}));
    t.after(()=>client.close());
    return client;
  };
  const scopes=["schedule.read","schedule.draft","schedule.control"];
  assert.equal((await create(scopes)).statusCode,400);
  assert.equal((await create(["schedule.control"],true)).statusCode,400);
  const readonly=await connect(["schedule.read"]);
  assert.deepEqual((await readonly.listTools()).tools.map(x=>x.name),["schedules","schedule"]);
  const client=await connect(scopes,true);
  const tools=(await client.listTools()).tools;
  assert.equal(tools.length,6);
  assert.equal(tools.filter(x=>x.annotations?.readOnlyHint).length,2);
  const call=(name:string,args:Record<string,unknown>)=>client.callTool({name,arguments:args});
  type View={id:string;revision:string;enabled:boolean;version:string;actions:{edit:boolean;pause:boolean;resume:boolean}};
  const ok=async(name:string,args:Record<string,unknown>)=>{
    const result=await call(name,args);
    assert.ok(!result.isError,JSON.stringify(result.content));
    return result.structuredContent as {schedule:View;runs:{id:string}[];total:number;replayed:boolean};
  };
  const balance=async()=>(await app.inject({url:"/v1/personal-mcp",headers})).json().writes.used;
  const limits=async(dailyMcpWrites:number,maxSchedules=2)=>db.pool.query(
    "UPDATE app_user SET plan_exception=$1,plan_exception_until=now()+interval '1 day' WHERE email=$2",
    [{dailyMcpWrites,maxSchedules},email]);
  const data={name:"Office news",topic:"Headphones",cadence:"daily",requestId:"create-1"};
  await assert.rejects(readonly.callTool({name:"create_schedule",arguments:data}));
  for(const extra of [{enabled:true},{skipLlm:false},{mail:true},{collectionAction:{}},{timezone:"invalid/zone"}])
    assert.equal((await call("create_schedule",{...data,...extra})).isError,true);
  await limits(0);
  assert.equal((await call("create_schedule",data)).isError,true);
  assert.equal((await ok("schedules",{})).total,0);
  await limits(10);
  const pair=await Promise.all([ok("create_schedule",data),ok("create_schedule",data)]);
  const draft=pair[0].schedule;
  const {id}=draft;
  assert.equal(pair[1].schedule.id,id);
  assert.notEqual(pair[0].replayed,pair[1].replayed);
  assert.equal(draft.enabled,false);
  assert.equal(draft.actions.resume,false);
  assert.equal(await balance(),1);
  assert.equal((await ok("schedules",{})).total,1);
  assert.equal((await call("create_schedule",{...data,topic:"Changed"})).isError,true);
  const inspect=async()=>(await ok("schedule",{id})).schedule;
  const control=(view:View,requestId:string)=>({id,version:view.version,requestId});
  const {rows:[foreign]}=await db.pool.query(
    `WITH stranger AS (INSERT INTO app_user(id,email,role,status)
      VALUES(gen_random_uuid(),'other-schedule@example.test','viewer','active') RETURNING id)
     INSERT INTO report_schedule(id,owner_user_id,name,template,config_json,cadence,timezone,window_hours,enabled,next_run_at)
     SELECT gen_random_uuid(),u.id,'Private reminder',s.template,s.config_json,s.cadence,s.timezone,s.window_hours,false,s.next_run_at
       FROM report_schedule s CROSS JOIN stranger u WHERE s.id=$1 RETURNING id`,[id]);
  assert.equal((await ok("schedules",{})).total,1);
  const denied=await call("schedule",{id:foreign.id});
  assert.equal(denied.isError,true);
  assert.doesNotMatch(JSON.stringify(denied),/Private reminder/);
  assert.equal((await call("edit_schedule",{...control(draft,"other"),id:foreign.id,name:"New"})).isError,true);
  assert.equal((await call("resume_schedule",{...control(draft,"resume"),confirmResume:true})).isError,true);
  const edited=(await ok("edit_schedule",{...control(draft,"edit"),cadence:"weekly",windowHours:168})).schedule;
  assert.notEqual(edited.revision,draft.revision);
  assert.equal((await call("edit_schedule",{...control(draft,"stale"),name:"Stale"})).isError,true);
  const web="/v1/reports/schedules/"+id;
  const enable=await app.inject({method:"PATCH",url:web,headers,payload:{enabled:true,ifRevision:edited.revision}});
  assert.equal(enable.statusCode,200,enable.body);
  const live=await inspect();
  assert.equal(live.revision,edited.revision);
  assert.notEqual(live.version,edited.version);
  assert.equal(live.actions.pause,true);
  assert.equal((await call("edit_schedule",{...control(live,"edit2"),name:"Changed"})).isError,true);
  assert.equal((await call("pause_schedule",control(live,"pause"))).isError,true);
  const pause={...control(live,"pause"),confirmPause:true};
  const paused=(await ok("pause_schedule",pause)).schedule;
  assert.equal(paused.enabled,false);
  assert.equal(paused.actions.resume,true);
  assert.equal((await call("edit_schedule",{...control(paused,"unchanged"),name:data.name})).isError,true);
  assert.equal((await ok("pause_schedule",pause)).replayed,true);
  assert.equal(await balance(),3);
  const resume={...control(paused,"resume"),confirmResume:true};
  await limits(10,0);
  assert.equal((await call("resume_schedule",resume)).isError,true);
  assert.equal((await inspect()).enabled,false);
  await limits(10);
  const resumed=(await ok("resume_schedule",resume)).schedule;
  assert.ok(resumed.enabled);
  assert.equal((await call("pause_schedule",pause)).isError,true);
  assert.ok((await inspect()).enabled);
  assert.equal((await db.pool.query("SELECT 1 FROM report_run")).rowCount,0);
  // Only the browser starts a manual run. A no-data run must still be discoverable.
  const triggered=await app.inject({method:"POST",url:web+"/trigger",headers});
  assert.equal(triggered.statusCode,200,triggered.body);
  const runId=triggered.json().runId;
  assert.ok(runId);
  for(let i=0;i<60;i++) {
    const {rows:[run]}=await db.pool.query("SELECT state FROM report_run WHERE id=$1",[runId]);
    if (["failed","ready","needs_action"].includes(run.state)) break;
    await delay(100);
  }
  const history=await ok("schedule",{id});
  assert.deepEqual(history.runs.map(r=>r.id),[runId]);
  assert.doesNotMatch(JSON.stringify(history),/plan_json|mail_binding|reportId|error_message/);
  await db.pool.query("UPDATE report_schedule SET mail_binding='do-not-export',mail_authorized_at=now(),mail_template_version=1 WHERE id=$1",[id]);
  const mail=await inspect();
  assert.equal(mail.actions.pause,false);
  assert.doesNotMatch(JSON.stringify(mail),/do-not-export/);
  assert.equal((await call("pause_schedule",{...control(mail,"mail"),confirmPause:true})).isError,true);
  assert.equal((await db.pool.query("SELECT mail_binding FROM report_schedule WHERE id=$1",[id])).rows[0].mail_binding,"do-not-export");
  await db.pool.query("UPDATE report_schedule SET config_json=config_json || '{\"skipLlm\":false}'::jsonb WHERE id=$1",[id]);
  assert.equal((await inspect()).actions.pause,false);
  assert.equal(await balance(),4);
  assert.equal((await db.pool.query("SELECT count(*)::int AS n FROM app_audit_log WHERE action LIKE 'mcp.schedule.%'")).rows[0].n,4);
  for(const table of ["report_mail","source_collection_job"])
    assert.equal((await db.pool.query("SELECT 1 FROM "+table)).rowCount,0);
  await db.pool.query("UPDATE app_user SET quota_override=$1 WHERE email=$2",[{allowedSourceIds:[]},email]);
  assert.equal((await create(scopes,true)).statusCode,403);
  assert.equal((await client.listTools()).tools.length,0);
  await assert.rejects(call("schedules",{}));
});
