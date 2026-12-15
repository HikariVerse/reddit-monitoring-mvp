import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../../apps/api/src/app";
import { bootstrapOwner, getUserQuotaRecord } from "../../src/modules/access/sql";
import { tickDueReportSchedules } from "../../src/modules/reports/orchestrator";
import { testDatabase } from "../helpers/database";

test("subscription and grants apply to live sessions, policy and scheduled execution", async t=>{
  const db=await testDatabase();
  t.after(db.close);
  const origin="http://localhost:3000", email="plans@example.test", password="isolated-subscription-test";
  await bootstrapOwner(db.pool,password,email);
  const app=await buildApp({pool:db.pool,origin,providers:[],sessionSecret:password.repeat(3),secureCookies:false});
  t.after(()=>app.close());
  const login=await app.inject({method:"POST",url:"/v1/auth/login",headers:{origin},payload:{email,password}});
  assert.equal(login.statusCode,200,login.body);
  const headers={origin,cookie:login.headers["set-cookie"]!.toString().split(";")[0]};
  const id=(await db.pool.query("SELECT id FROM app_user WHERE email=$1",[email])).rows[0].id;
  const change=async(action:string,extra:Record<string,unknown>={})=>{
    const res=await app.inject({method:"POST",url:"/v1/access/subscriptions",headers,payload:{action,ids:[id],...extra}});
    assert.equal(res.statusCode,200,res.body);
  };
  const read=async()=>{
    const res=await app.inject({url:"/v1/access/subscription",headers});
    assert.equal(res.statusCode,200,res.body);
    return res.json();
  };
  assert.equal((await read()).tier,"free");
  assert.deepEqual((await read()).catalog.map((p:{tier:string})=>p.tier),["free","pro"]);
  await change("trial",{days:7});
  const trial=await read();
  assert.equal(trial.status,"trialing");
  await change("renew",{days:2});
  assert.equal(Date.parse((await read()).expiresAt)-Date.parse(trial.expiresAt),172800000);
  await change("end");
  assert.equal((await read()).endRequested,true);
  await change("join",{group:"Workshop",days:4,limits:{maxSchedules:25}});
  const groups=()=>app.inject({url:"/v1/access/subscription-groups",headers});
  assert.deepEqual((await groups()).json().groups,[{name:"Workshop",members:1,limits:{maxSchedules:25}}]);
  assert.equal((await read()).maxSchedules,25);
  await change("exception",{days:4,limits:{maxSchedules:1}});
  assert.equal((await read()).maxSchedules,1);
  await change("clear");
  await change("leave",{group:"Workshop"});
  assert.equal((await groups()).json().groups[0].members,0);
  const res=await app.inject({method:"POST",url:"/v1/reports/schedules",headers,payload:{
    name:"Test",template:"commerce",cadence:"custom_interval",intervalMinutes:60,config:{kind:"report",primarySource:"stories",topic:"fixture",skipLlm:true}
  }});
  assert.equal(res.statusCode,200,res.body);
  const scheduleId=res.json().schedule.id;
  await db.pool.query("UPDATE app_user SET plan_expires_at=now() WHERE id=$1",[id]);
  assert.equal((await read()).status,"expired");
  assert.equal((await getUserQuotaRecord(db.pool,id))?.plan_tier,"free");
  assert.equal((await app.inject({url:"/v1/auth/session",headers})).json().user.planTier,"free");
  await db.pool.query("UPDATE report_schedule SET next_run_at=now()-interval '5 seconds'");
  await tickDueReportSchedules({pool:db.pool});
  const paused=(await db.pool.query("SELECT * FROM report_schedule WHERE id=$1",[scheduleId])).rows[0];
  assert.equal(paused.enabled,false);
  assert.equal(paused.last_status,"plan_paused");
  assert.equal((await db.pool.query("SELECT * FROM report_run")).rowCount,0);
  const resume=()=>app.inject({method:"PATCH",url:"/v1/reports/schedules/"+scheduleId,headers,payload:{enabled:true}});
  assert.equal((await resume()).statusCode,403);
  await change("renew",{days:7});
  assert.equal((await resume()).statusCode,200);
  await change("cancel");
  assert.equal((await read()).tier,"free");
  assert.equal((await db.pool.query("SELECT * FROM app_audit_log WHERE action='subscription.changed'")).rowCount,9);
});
