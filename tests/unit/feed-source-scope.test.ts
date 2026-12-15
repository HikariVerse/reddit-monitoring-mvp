import { createHmac, randomBytes, randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import test from "node:test";
import type { Pool } from "pg";
import { buildApp } from "../../apps/api/src/app";
import { contentVisibility } from "../../src/modules/collection/batches";
import { loadTopCommentsForPosts } from "../../src/modules/content/feed-queries";

test("feed directory, stories and ranked lists intersect the viewer policy with the session scope", async (t) => {
  const origin = "https://feed.example.test";
  const sessionSecret = randomBytes(32).toString("hex");
  const sessionId = randomUUID();
  const userId = randomUUID();
  const token = randomBytes(32).toString("base64url");
  const headers = { cookie: "app_session=" + token + "." + createHmac("sha256", sessionSecret).update(token).digest("hex") };
  const news = randomUUID(), social = randomUUID();
  let policy: string[] | null = [social];
  let session: string[] | null = null;
  const directory = [
    {id: news, platform:"web", label:"News", source_group:"engineering", count:36},
    {id: social, platform:"reddit", label:"Community", source_group:null, count:2},
  ];
  const reads: Array<{sql:string; args:unknown[]}> = [];
  const pool = {async query(sql:string, args:unknown[] = []) {
    if (sql.includes("FROM app_session s")) {
      return { rows:[{id:sessionId, user_id:userId, role:"viewer", client_kind:"browser", plan_tier:"free",
        scopes:["read"], allowed_source_ids:session}] };
    }
    if (sql.includes("AS plan_tier, quota_override FROM app_user WHERE id=")) return {rows:[{status:"active", plan_tier:"free",quota_override:null}]};
    if (sql.includes("FROM plan_collection_policy WHERE")) return {rows:[{plan_tier:"free",allowed_source_ids:policy}]};
    reads.push({sql, args});
    const ids = args[0];
    const visible = directory.filter(s=>!Array.isArray(ids) || ids.includes(s.id));
    if (sql.includes("GROUP BY d.collection_source_id")) {
      return {rows:visible.map(s=>({collection_source_id:s.id,cnt:s.count}))};
    }
    if (sql.includes("SELECT cs.id, cs.label, s.code AS platform")) {
      return {rows:visible.map(s=>({...s,tier:"T1",state:"active",feed_lane:s.platform==="web"?"news":"discussion"}))};
    }
    return {rows:[]};
  }} as unknown as Pool;
  const app = await buildApp({pool,origin,sessionSecret,publicRead:true});
  t.after(()=>app.close());

  const dir = async (signedIn:boolean) => {
    reads.length=0;
    const response=await app.inject({url:"/v1/public/sources",headers:signedIn ? headers : undefined});
    assert.equal(response.statusCode,200,response.body);
    return response.json();
  };
  const guest = await dir(false);
  assert.equal(guest.sourceRestricted,false);
  assert.deepEqual(guest.sources.map((s:{count48h:number})=>s.count48h),[36,2]);
  const viewer = await dir(true);
  assert.equal(viewer.sourceRestricted,true);
  assert.deepEqual(viewer.sources.map((s:{id:string})=>s.id),[social]);
  assert.deepEqual(viewer.groupCounts,{});
  assert.match(reads.find(r=>r.sql.includes("GROUP BY d.collection_source_id"))!.sql,/d\.collection_source_id=ANY\(\$1::uuid\[\]\)/);
  assert.deepEqual(reads.map(r=>r.args[0]),[[social],[social]]);
  for (const url of ["/v1/content/stories?channelScope=info","/v1/content/stories/insights?view=hot&channelScope=info",
    "/v1/feed/hot?channelScope=social","/v1/feed/stream?channelScope=info"]) {
    reads.length=0;
    const result=await app.inject({url,headers});
    assert.equal(result.statusCode,200,result.body);
    const contentReads=reads.filter(r=>/FROM content c|FROM candidates k/.test(r.sql));
    assert.ok(contentReads.length>0,url);
    for (const r of contentReads) assert.deepEqual(r.args[0],[social],url);
  }
  session=[news];
  assert.deepEqual((await dir(true)).sources,[]);
  policy=null;
  assert.deepEqual((await dir(true)).sources.map((s:{id:string})=>s.id),[news]);
  policy=[];
  session=null;
  assert.deepEqual((await dir(true)).sources,[]);
  assert.equal((await dir(false)).sources.length,2);
});

test("comment previews require public membership on an allowed discovery for the comment itself", async () => {
  const allowed=[randomUUID()];
  const posts=[{id:randomUUID(),platformId:randomUUID(),kind:"post",externalId:"fixture"}];
  const visibility=contentVisibility(undefined,{publicOnly:true});
  let queries=0;
  const pool={async query(sql:string,args:unknown[]){
    queries++;
    assert.match(sql,/d\.content_id=c\.id AND d\.collection_source_id=ANY\(\$3::uuid\[\]\)/);
    assert.match(sql,/cb\.collection_source_id=d\.collection_source_id/);
    assert.match(sql,/cs\.feed_lane<>'monitor_only'/);
    assert.deepEqual(args[2],allowed);
    return {rows:[]};
  }} as unknown as Pool;
  await loadTopCommentsForPosts(pool,posts,2,visibility,[]);
  assert.equal(queries,0);
  await loadTopCommentsForPosts(pool,posts,2,visibility,allowed);
  assert.equal(queries,1);
});
