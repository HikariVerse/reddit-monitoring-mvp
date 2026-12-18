import assert from "node:assert/strict";
import test from "node:test";
import type {Pool} from "pg";
import {buildApp} from "../../apps/api/src/app";
import type {Actor} from "../../packages/contracts/src/access";
import {bootstrapOwner} from "../../src/modules/access/sql";
import {meaningSuggestions} from "../../src/modules/archive-analysis/quick-search";
import {seedApple} from "../helpers/apple-fixtures";
import {testDatabase} from "../helpers/database";

test("unfinished terms never query content or force a search",async()=>{
  const actor:Actor={userId:"stub",email:"test@example.test",role:"viewer",clientKind:"browser",sessionId:"stub",scopes:[],allowedSourceIds:null};
  const pool={query(){assert.fail("prefix queried stored articles");}} as unknown as Pool;
  for(const query of ["A","ap","Appl","苹","iPhone","pineapple","Apple phone"]){
    assert.deepEqual(await meaningSuggestions(pool,actor,{query}),{choices:[]});
  }
});

test("suggestions only reveal context-backed choices from authorized matching material",async t=>{
  const db=await testDatabase();
  t.after(db.close);
  const email="suggest@example.test",password="fixture-password-suggest",origin="http://suggest.example.test";
  await bootstrapOwner(db.pool,password,email);
  const {rows:[user]}=await db.pool.query("UPDATE app_user SET role='viewer' WHERE email=$1 RETURNING id",[email]);
  const {ids,sources}=await seedApple(db.pool,new Date("2026-12-08T00:00:00Z"));
  const app=await buildApp({pool:db.pool,origin,secureCookies:false,sessionSecret:"suggest-fixture".repeat(4),providers:[],publicRead:true});
  t.after(()=>app.close());
  const url="/v1/explore/suggestions";
  assert.equal((await app.inject({method:"POST",url,headers:{origin},payload:{query:"Apple"}})).statusCode,401);
  const login=await app.inject({method:"POST",url:"/v1/auth/login",headers:{origin},payload:{email,password}});
  assert.equal(login.statusCode,200);
  const headers={origin,cookie:login.headers["set-cookie"]!.toString().split(";")[0]};
  const suggest=async(payload:object)=>{
    const result=await app.inject({method:"POST",url,headers,payload});
    assert.equal(result.statusCode,200,result.body);
    assert.equal(result.headers["cache-control"],"private, no-store");
    return result.json();
  };
  const company={id:"company",label:"苹果公司 / 数码产品"},fruit={id:"fruit",label:"苹果水果 / 食品"};
  assert.deepEqual(await suggest({query:"Ａｐｐｌｅ"}),{choices:[company,fruit]});
  assert.deepEqual(await suggest({query:"苹果"}),{choices:[company,fruit]});
  assert.deepEqual(await suggest({query:"apple",platforms:["x"]}),{choices:[]});
  const day=(date:string)=>({query:"Apple",fromDate:date,toDate:date});
  assert.deepEqual(await suggest(day("2026-12-06")),{choices:[company]});
  assert.deepEqual(await suggest(day("2026-12-05")),{choices:[fruit]});
  // A single document mentioning both senses does not justify either option.
  assert.deepEqual(await suggest(day("2026-11-26")),{choices:[]});
  assert.equal((await app.inject({method:"POST",url,headers,payload:{query:"Apple",toDate:"2026-02-30"}})).statusCode,422);
  const actor:Actor={userId:user.id,email,role:"viewer",clientKind:"browser",sessionId:user.id,scopes:[],allowedSourceIds:[sources[1]]};
  assert.deepEqual(await meaningSuggestions(db.pool,actor,day("2026-12-08")),{choices:[]});
  await db.pool.query("UPDATE content SET availability='removed' WHERE id=$1",[ids[0]]);
  assert.deepEqual(await suggest(day("2026-12-08")),{choices:[fruit]});
  const {rows:[batch]}=await db.pool.query("INSERT INTO collection_batch(id,collection_source_id,label,item_count,visibility) VALUES(gen_random_uuid(),$1,'secret',1,'private') RETURNING id",[sources[0]]);
  await db.pool.query("INSERT INTO collection_batch_item(batch_id,content_id) VALUES($1,$2)",[batch.id,ids[1]]);
  assert.deepEqual(await suggest(day("2026-12-08")),{choices:[]});
});
