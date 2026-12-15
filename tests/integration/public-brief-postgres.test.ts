import test from "node:test";
import assert from "node:assert/strict";
import { buildApp } from "../../apps/api/src/app";
import { bootstrapOwner } from "../../src/modules/access/sql";
import { transaction } from "../../src/storage/db";
import { commitContentBatch, prepareContentBatch } from "../../src/modules/content/index";
import { testDatabase } from "../helpers/database";
import { batchItem } from "../helpers/content-batch-fixtures";

test("published events and public articles have citable briefs only while their sources remain visible",async t=>{
  const db=await testDatabase();
  t.after(db.close);
  const origin="http://brief.test",password="brief-test-only-fixture",email="brief@example.test";
  await bootstrapOwner(db.pool,password,email);
  const {rows:[owner]}=await db.pool.query("UPDATE app_user SET role='viewer' WHERE email=$1 RETURNING id",[email]);
  const options={pool:db.pool,origin,sessionSecret:"public-brief".repeat(4),providers:[],secureCookies:false};
  const open=await buildApp({...options,publicRead:true});
  const closed=await buildApp({...options,publicRead:false});
  t.after(async()=>{await open.close(); await closed.close();});
  const login=await open.inject({method:"POST",url:"/v1/auth/login",headers:{origin},payload:{email,password}});
  const headers={origin,cookie:login.headers["set-cookie"]!.toString().split(";")[0]};
  const fetchedAt=new Date().toISOString(),webUrl="https://example.test/official";
  const source=await transaction(db.pool,async client=>{
    const {rows:[s]}=await client.query(
      `INSERT INTO collection_source(id,platform_id,primary_provider,label,target,content_kind,delivery_mode,source_group,feed_lane,created_at,updated_at)
       SELECT gen_random_uuid(),id,'feed','Sample vendor','{"type":"feed","url":"https://example.test/rss"}','article','pull','science','release',$1,$1
       FROM source WHERE code='web' RETURNING id,platform_id`,[fetchedAt]);
    const item=batchItem(s.id,{platform:"web",kind:"article",externalId:webUrl,title:"Release note",
      text:"Model announcement ![tracker](https://example.test/tracker) <script>",url:webUrl,publishedAt:fetchedAt,fetchedAt,
      platformDetails:{platform:"web",publisher:"example.test",canonicalUrl:webUrl,feedUrl:null}});
    item.observation={...item.observation,provider:"feed",fetchedAt,sourceObservedAt:null,metrics:{}};
    await commitContentBatch(client,{id:s.id,platformId:s.platform_id,platform:"web",provider:"feed",contentKinds:["article"]},
      prepareContentBatch([item]),fetchedAt);
    return s;
  });
  const {rows:[content]}=await db.pool.query("SELECT id FROM content WHERE external_id=$1",[webUrl]);
  const {rows:[event]}=await db.pool.query(
    `WITH vendor AS (INSERT INTO ai_vendor(slug,name,website_url) VALUES('brief-test','Sample vendor','https://example.test') RETURNING id)
     INSERT INTO ai_release_event(vendor_id,event_type,event_status,title,event_date,publication_status,summary_zh)
     SELECT id,'model_release','announced_future','Test event','2026-03-12','published','仅公告' FROM vendor RETURNING id`);
  const {rows:[reference]}=await db.pool.query(
    `INSERT INTO ai_event_reference(event_id,content_id,url,title) VALUES($1,$2,$3,'Evidence source') RETURNING id`,
    [event.id,content.id,webUrl]);
  const article="/v1/content/brief/news/"+content.id;
  const ai="/v1/content/brief/ai/"+event.id;
  for (const url of [article,ai]){
    assert.equal((await closed.inject({url})).statusCode,401);
    assert.equal((await closed.inject({url,headers})).statusCode,200);
    const result=await open.inject({url});
    assert.equal(result.statusCode,200,result.body);
    assert.equal(result.headers["cache-control"],"private, no-store");
    assert.equal(result.json().references[0].url,webUrl);
    assert.equal(result.json().canonical,origin+"/api"+url);
    const md=await open.inject({url:url+"?format=markdown"});
    assert.match(md.body,/https:\/\/example.test\/official/);
    assert.doesNotMatch(md.body,/!\[tracker\]|<script>/);
  }
  assert.equal((await open.inject({url:ai})).json().references[0].id,reference.id);
  await db.pool.query("UPDATE ai_release_event SET publication_status='unpublished' WHERE id=$1",[event.id]);
  assert.equal((await open.inject({url:ai})).statusCode,404);
  await db.pool.query("UPDATE ai_release_event SET publication_status='published' WHERE id=$1",[event.id]);
  await db.pool.query("UPDATE app_user SET quota_override=$1 WHERE id=$2",[{allowedSourceIds:[]},owner.id]);
  for (const url of [article,ai]) assert.equal((await open.inject({url,headers})).statusCode,404);
  await db.pool.query("UPDATE app_user SET quota_override=$1 WHERE id=$2",[{exportEnabled:false},owner.id]);
  assert.equal((await open.inject({url:article+"?format=json",headers})).statusCode,403);
  await db.pool.query(
    `WITH b AS (INSERT INTO collection_batch(id,collection_source_id,created_by_user_id,label,visibility)
       VALUES(gen_random_uuid(),$1,$2,'personal','private') RETURNING id)
     INSERT INTO collection_batch_item(batch_id,content_id) SELECT id,$3 FROM b`,[source.id,owner.id,content.id]);
  for (const url of [article,ai]) {
    for (const response of [await open.inject({url}),await open.inject({url,headers})]){
      assert.equal(response.statusCode,404);
      assert.doesNotMatch(response.body,/Release note|Test event|Evidence source/);
    }
  }
});
