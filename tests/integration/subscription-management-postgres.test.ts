import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../../apps/api/src/app";
import { bootstrapOwner } from "../../src/modules/access/sql";
import { testDatabase } from "../helpers/database";

test("renewal requests are self-scoped, templates revisioned and multi-group membership atomic",async t=>{
  const db=await testDatabase();
  t.after(db.close);
  const origin="http://localhost:3000", password="isolated-plan-management";
  await bootstrapOwner(db.pool,password,"owner@example.test");
  const {rows:[{id:ownerId}]}=await db.pool.query("SELECT id FROM app_user WHERE role='owner'");
  const {rows:[{id}]}=await db.pool.query(`INSERT INTO app_user(id,email,role,status)
    VALUES(gen_random_uuid(),'viewer@example.test','viewer','active') RETURNING id`);
  await db.pool.query(`INSERT INTO app_user_password(user_id,password_hash,password_algo)
    SELECT $1,password_hash,password_algo FROM app_user_password WHERE user_id=$2`,[id,ownerId]);
  const app=await buildApp({pool:db.pool,origin,providers:[],sessionSecret:password.repeat(3),secureCookies:false});
  t.after(()=>app.close());
  async function login(email:string) {
    const res=await app.inject({method:"POST",url:"/v1/auth/login",headers:{origin},payload:{email,password}});
    assert.equal(res.statusCode,200,res.body);
    const headers={origin,cookie:res.headers["set-cookie"]!.toString().split(";")[0]};
    return async (path:string,payload?:Record<string,unknown>,expected=200)=>{
      const reply=await app.inject({method:payload?(path==="-template"?"PATCH":"POST"):"GET",
        url:path==="/preference"?"/v1/workspace/subscription-preference":"/v1/access/subscription"+path,headers,payload});
      assert.equal(reply.statusCode,expected,reply.body);
      return reply.json();
    };
  }
  const owner=await login("owner@example.test");
  const viewer=await login("viewer@example.test");
  await viewer("-admin",undefined,403);
  await viewer("s",{ids:[id],action:"renew",days:30},403);
  await viewer("/preference",{action:"request"});
  assert.equal((await viewer("/preference",{action:"request"})).changed,false);
  assert.equal((await viewer("")).tier,"free");
  assert.equal((await owner("-admin")).pending[0].id,id);
  await viewer("/preference",{action:"withdraw"});
  assert.deepEqual((await owner("-admin")).pending,[]);
  await viewer("/preference",{action:"request"});
  await owner("s",{action:"renew",ids:[id],days:10,note:"grant a term"});
  assert.equal((await viewer("")).renewalRequestedAt,null);
  await viewer("/preference",{action:"end"});
  assert.equal((await viewer("")).endRequested,true);
  await owner("s",{action:"cancel",ids:[id]});
  for (const [group,limits] of [["A",{dailyAssistant:20}],["B",{dailyMcpWrites:40}]]) {
    await owner("s",{ids:[ownerId],action:"join",group,limits,days:5});
  }
  await owner("s",{ids:[id],action:"join",groups:["A","missing"],days:30},409);
  assert.deepEqual((await viewer("")).groups,[]);
  await owner("s",{ids:[ownerId,id],action:"join",groups:["A","B"],days:30});
  const plan=await viewer("");
  assert.equal(plan.tier,"free");
  assert.equal(plan.features.assistant.limit,20);
  assert.equal(plan.features.mcpWrite.source,"group/B");
  const patch={target:"group",name:"A",limits:{dailyAssistant:30},revision:1,note:"increase allowance"};
  await viewer("-template",patch,403);
  await owner("-template",patch);
  await owner("-template",patch,409);
  assert.equal((await viewer("")).features.assistant.limit,30);
  const template=(await owner("-admin")).plans[0];
  await owner("-template",{...template,target:"plan",limits:{...template.limits,dailyEmails:0},note:"disable email"});
  assert.equal((await viewer("")).features.email.available,false);
  await owner("s",{ids:[id],action:"leave",groups:["A","B"]});
  assert.equal((await viewer("")).features.assistant.limit,5);
  const changes=(await owner("-admin")).history;
  assert.equal(changes.find((c:{target:string})=>c.target==="A").meta.previousLimits.dailyAssistant,20);
  assert.equal(changes[0].meta.previousGroups.length,2);
});
