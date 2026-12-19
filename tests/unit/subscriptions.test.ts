import assert from "node:assert/strict";
import test from "node:test";
import type { Pool } from "pg";
import type { Actor } from "../../packages/contracts/src/access";
import { changePlans, mergeLimits, scheduleBlock } from "../../src/modules/access/subscriptions";

const now = new Date("2026-01-01T00:00Z");
const base = { dailySmart:0,dailyDeep:0,studyCents:0,monthCents:0,parallelStudies:1,studyWindows:300,multiSource:1, dailyReports: 10, maxSchedules: 3, minMinutes: 1440, dailyAssistant:5, dailyMcpWrites:5, dailyEmails:3 };
const first = { name:"A", expiresAt:new Date(+now+10), limits:{ dailyReports:40,minMinutes:180 } };
const second = { name:"B", expiresAt:new Date(+now+5), limits:{ dailyReports:25,maxSchedules:8,minMinutes:60 } };

test("groups increase only listed limits, with non-additive quantities and shortest interval",()=>{
  const result=mergeLimits(base,[first,second],null,now);
  assert.equal(result.maxSchedules,8);
  assert.equal(result.dailyReports,40);
  assert.equal(result.minMinutes,60);
  assert.deepEqual(result.sources,{dailySmart:"plan",dailyDeep:"plan",studyCents:"plan",monthCents:"plan",parallelStudies:"plan",studyWindows:"plan",multiSource:"plan",dailyReports:"group/A",maxSchedules:"group/B",minMinutes:"group/B",dailyAssistant:"plan",dailyMcpWrites:"plan",dailyEmails:"plan"});
  assert.deepEqual(mergeLimits(base,[second,first],null,now).sources,result.sources);
});
test("personal exceptions may restrict to zero, expiry is exclusive",()=>{
  const exception={...first,limits:{dailyReports:0}};
  const result=mergeLimits(base,[first,second],exception,second.expiresAt);
  assert.equal(result.maxSchedules,3);
  assert.equal(result.dailyReports,0);
  assert.equal(result.sources.dailyReports,"exception");
  assert.equal(result.minMinutes,180);
  const expired=mergeLimits(base,[first,second],exception,first.expiresAt);
  assert.equal(expired.dailyReports,10);
  assert.equal(expired.exception,null);
  assert.equal(expired.groups.length,0);
});
test("downgrade preserves the oldest schedules, blocks new slots and rechecks on renewal",()=>{
  const p={...base,enabled:["a","b","c","d"]};
  assert.equal(scheduleBlock(p,"c","daily"),null);
  assert.match(scheduleBlock(p,"d","daily")!,/3/);
  assert.match(scheduleBlock(p,"new","weekly")!,/3/);
  assert.match(scheduleBlock(p,"a","custom_interval",90)!,/1440/);
  assert.equal(scheduleBlock({...p,maxSchedules:10,minMinutes:60},"d","custom_interval",90),null);
});
test("machine, viewer and non-owner administrators cannot grant Pro",async()=>{
  for (const actor of [{role:"owner",clientKind:"machine"},{role:"admin",clientKind:"browser"},{role:"viewer",clientKind:"browser"}]) {
    await assert.rejects(changePlans({} as Pool,actor as Actor,{action:"activate",days:5,ids:["user"]}),/required/);
  }
});
