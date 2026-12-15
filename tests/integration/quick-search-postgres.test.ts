import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../../apps/api/src/app";
import type { QuickSearchResponse } from "../../packages/contracts/src/quick-search";
import type { Actor } from "../../packages/contracts/src/access";
import { bootstrapOwner } from "../../src/modules/access/sql";
import { quickSearch } from "../../src/modules/archive-analysis/quick-search";
import { testDatabase } from "../helpers/database";
import { batchItem } from "../helpers/content-batch-fixtures";
import { transaction } from "../../src/storage/db";
import { commitContentBatch, prepareContentBatch } from "../../src/modules/content/sql";
import { seedApple } from "../helpers/apple-fixtures";

test("quick search keeps literal supporting documents within dates, sources and current visibility", async t => {
  const db = await testDatabase();
  t.after(db.close);
  const email = "search@example.test", password = "fixture-password-123", origin = "http://search.test";
  await bootstrapOwner(db.pool, password, email);
  const { rows: [user] } = await db.pool.query("UPDATE app_user SET role='viewer' WHERE email=$1 RETURNING id", [email]);
  const { ids, sources } = await seedApple(db.pool, new Date("2026-12-08T00:00:00Z"));
  const app = await buildApp({ pool:db.pool, origin, secureCookies:false, sessionSecret:"search-fixture".repeat(4), providers:[], publicRead:true });
  t.after(() => app.close());
  const login = await app.inject({method:"POST", url:"/v1/auth/login", headers:{origin}, payload:{email,password}});
  assert.equal(login.statusCode,200,login.body);
  const headers = {origin,cookie:login.headers["set-cookie"]!.toString().split(";")[0]};
  const url = "/v1/explore/quick-search";
  assert.equal((await app.inject({method:"POST",url,headers:{origin},payload:{query:"Apple"}})).statusCode,401);
  const search = async (payload: object) => {
    const reply = await app.inject({method:"POST",url,headers,payload});
    assert.equal(reply.statusCode,200,reply.body);
    assert.equal(reply.headers["cache-control"],"private, no-store");
    return reply.json() as QuickSearchResponse;
  };
  const result = await search({ query: "Apple" });
  assert.equal(result.documents.length,12);
  const [all,company,fruit] = result.subjects;
  assert.deepEqual(new Set(all.documentIds), new Set(ids.slice(0,12)));
  assert.deepEqual(new Set(company.documentIds), new Set([0,2,4,6,8].map(i=>ids[i])));
  assert.deepEqual(new Set(fruit.documentIds), new Set([1,3,5,7,9].map(i=>ids[i])));
  assert.ok(fruit.associations.some(a => a.term === "cold storage"));
  assert.ok(!fruit.associations.some(a => /^(cold|storage)$/i.test(a.term)));
  assert.ok(company.associations.some(a => a.term === "battery replacement"));
  assert.ok(company.associations.some(a => a.term === "battery"));
  for (const group of result.subjects) {
    assert.ok(group.associations.length);
    for(const {term, documentIds} of group.associations) {
      assert.ok(documentIds.length>=2);
      for(const id of documentIds){
        assert.ok(group.documentIds.includes(id));
        const doc=result.documents.find(d=>d.id===id)!;
        assert.ok((doc.title+" "+doc.text).toLowerCase().includes(term.toLowerCase()));
      }
    }
  }
  const [cn,single,generic] = await Promise.all([
    search({query:"苹果"}),
    search({query:"apple",platforms:["reddit"],fromDate:"2026-12-07",toDate:"2026-12-07"}),
    search({query:"orchard"}),
  ]);
  assert.deepEqual(cn.subjects,result.subjects);
  assert.deepEqual(new Set(single.subjects[0].documentIds),new Set([ids[2],ids[3]]));
  assert.equal(generic.subjects.length,1);
  assert.ok(generic.documents.length);
  assert.equal((await app.inject({method:"POST",url,headers,payload:{query:"apple",fromDate:"2026-02-30"}})).statusCode,422);
  const actor: Actor = { userId:user.id, email, role:"viewer", clientKind:"browser", sessionId:user.id, scopes:[], allowedSourceIds:[sources[1]] };
  const restricted = await quickSearch(db.pool,actor,{query:"apple"},{fullText:true});
  assert.ok(restricted.documents.length);
  assert.ok(restricted.documents.every(d=>d.sourceId===sources[1]));
  await db.pool.query("UPDATE content SET availability='removed' WHERE id=$1",[ids[0]]);
  const { rows:[batch] } = await db.pool.query(`INSERT INTO collection_batch(id,collection_source_id,label,item_count,visibility)
    VALUES(gen_random_uuid(),$1,'secret',1,'private') RETURNING id`,[sources[0]]);
  await db.pool.query("INSERT INTO collection_batch_item(batch_id,content_id) VALUES($1,$2)",[batch.id,ids[1]]);
  const after = await search({query:"apple"});
  assert.equal(after.documents.length,10);
  assert.ok(!JSON.stringify(after).includes(ids[0]) && !JSON.stringify(after).includes(ids[1]));
});

test("quick co-mentions retain literal names and categories, not URLs, syndicated copies or boilerplate", async t => {
  const db = await testDatabase();
  t.after(db.close);
  const { sources } = await seedApple(db.pool);
  const now = new Date().toISOString();
  await transaction(db.pool, async client => {
    const sourceId = sources[1];
    const { rows: [source] } = await client.query("SELECT platform_id FROM collection_source WHERE id=$1", [sourceId]);
    const items = [
      ["Luma: battery life", "River Chen reviewed noise cancellation with a headset. https://bad.example/fake"],
      ["Luma: battery wear", "I spoke to River Chen about noise cancellation in a busy market. https://bad.example/fake"],
      ["Luma: battery test", "Noise cancellation is improving, according to the reviewers."],
      ["Luma: copied text", "Only syndicated words."],
      ["Luma: copied text", "Only syndicated words."],
      ["Long evidence", "prefix ".repeat(100) + "rechargeable case " + "tail ".repeat(100)],
      ["露玛客服", "张小河分享耳机的佩戴体验。"],
      ["露玛音质测评", "张小河对比了几款耳机的佩戴体验。"],
    ].map(([title,text],i) => {
      const item = batchItem(sourceId,{externalId:"t3_luma"+i,title,text,publishedAt:now,fetchedAt:now});
      item.observation = {...item.observation, sourceObservedAt:null, fetchedAt:now};
      return item;
    });
    await commitContentBatch(client,{id:sourceId,platformId:source.platform_id,platform:"reddit",provider:"kaix",contentKinds:["post"]},
      prepareContentBatch(items),now);
  });
  const actor: Actor = {userId:sources[1],email:"test@example.test",role:"viewer",clientKind:"browser",sessionId:sources[1],scopes:[],allowedSourceIds:sources};
  const lookup = async (query:string) => (await quickSearch(db.pool,actor,{query})).subjects[0];
  const preview = await quickSearch(db.pool, actor, { query: "rechargeable" });
  const complete = await quickSearch(db.pool, actor, { query: "rechargeable" }, { fullText: true });
  assert.match(preview.documents[0].text, /rechargeable case/);
  assert.ok(preview.documents[0].text.length <= 460);
  assert.ok(complete.documents[0].text.length > 1000);
  assert.deepEqual(preview.subjects, complete.subjects);
  const sample = await lookup("Luma");
  assert.equal(sample.documentIds.length,5);
  assert.equal(sample.associations.find(a=>a.term.toLowerCase()==="noise cancellation")?.documentIds.length,3);
  assert.equal(sample.associations.find(a=>a.term==="River Chen")?.documentIds.length,2);
  assert.ok(!sample.associations.some(a=>/fake|example|copied|syndicated|luma/i.test(a.term)));
  assert.ok((await lookup("River Chen")).associations.some(a=>a.term.toLowerCase()==="noise cancellation"));
  assert.ok((await lookup("noise cancellation")).associations.some(a=>a.term==="River Chen"));
  const local = await lookup("露玛");
  assert.ok(local.associations.some(a=>a.term === "佩戴体验"),JSON.stringify(local.associations));
  assert.ok(local.associations.some(a=>a.term === "张小河"));
  assert.ok(!local.associations.some(a=>a.term.includes("露玛")));
});
