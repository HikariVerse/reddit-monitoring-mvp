import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../../apps/api/src/app";
import type { ExploreAnalyzeResponse, ExploreEvidenceResponse } from "../../packages/contracts/src/explore";
import type { StudySearchResponse } from "../../packages/contracts/src/quick-search";
import { bootstrapOwner } from "../../src/modules/access/sql";
import { seedApple } from "../helpers/apple-fixtures";
import { testDatabase } from "../helpers/database";

test("formal platform study uses bilingual headwords and only its authorized evidence, including child studies",async t=>{
  const db=await testDatabase();
  t.after(db.close);
  const origin="http://study.test";
  const credentials={email:"research@example.test",password:"research-password-123"};
  await bootstrapOwner(db.pool,credentials.password,credentials.email);
  const {ids,sources}=await seedApple(db.pool,new Date("2026-12-08T00:00:00Z"));
  const app=await buildApp({pool:db.pool,origin,secureCookies:false,rateLimitMax:500,sessionSecret:"research-test".repeat(5)});
  await app.ready();
  t.after(()=>app.close());
  const login=await app.inject({method:"POST",url:"/v1/auth/login",headers:{origin},payload:credentials});
  assert.equal(login.statusCode,200,login.body);
  const headers={cookie:login.headers["set-cookie"]!.toString().split(";")[0],origin};
  const post=async <T>(path:string,payload:object,code=200)=>{
    const res=await app.inject({method:"POST",url:"/v1/explore/"+path,headers,payload});
    assert.equal(res.statusCode,code,res.body.slice(0,400));
    if(path==="study-search"&&code===200) assert.match(res.headers["cache-control"] as string,/private, no-store/);
    return res.json<T>();
  };
  const input={query:"Apple",sourceMode:"platforms",platforms:["web","reddit"],useModelTerms:false,limit:100,
    from:"2026-11-25T00:00:00Z",to:"2026-12-09T00:00:00Z"};
  const root=await post<ExploreAnalyzeResponse>("analyze",input);
  const studyId=root.studyId;
  assert.equal(root.sourceProfile.analyzedDocuments,12,JSON.stringify(root.platformStudies?.map(p=>p.study?.sourceProfile)));
  const search=(overrides:object={},code=200)=>post<StudySearchResponse>("study-search",{studyId,...overrides},code);
  const result=await search();
  assert.equal(result.analyzedCount,12);
  assert.equal(result.examinedCount,12);
  assert.equal(result.coverage,"full");
  assert.deepEqual(new Set(result.documents.map(d=>d.documentId)),new Set(ids.slice(0,12)));
  assert.deepEqual(result.subjects.map(s=>s.documentIds.length),[12,5,5]);
  assert.match(result.subjects[1].leads[0].title,/iPhone/);
  assert.match(result.subjects[2].leads[0].title,/冷藏/);
  for(const doc of result.documents){
    assert.equal(doc.id,doc.documentId);
    assert.equal(doc.sourceId,"pg:"+doc.platform);
    assert.notEqual(doc.studyId,studyId);
    const page=await post<ExploreEvidenceResponse>("evidence",{studyId:doc.studyId,evidenceId:doc.evidenceId,offset:doc.offset,limit:1});
    assert.equal(page.items[0].document_id,doc.documentId);
    assert.ok(page.items[0].text.includes(doc.text));
    const quotes=result.subjects.flatMap(s=>s.leads.flatMap(l=>l.evidence)).filter(e=>e.documentId===doc.id);
    for(const {quote} of quotes) {
      assert.ok(doc.text.includes(quote));
      assert.ok(page.items[0].text.includes(quote));
    }
    assert.equal(page.items[0].title,doc.title);
    assert.equal(page.items[0].url??null,doc.url);
  }
  const web=await search({platforms:["web"]});
  const webStudy=root.platformStudies!.find(p=>p.platform==="web")!.study!;
  assert.equal(webStudy.sourceProfile.sampleUnit,"article_event");
  const child=await search({studyId:webStudy.studyId});
  assert.deepEqual(web.documents,child.documents);
  const filtered=await search({fromDate:"2026-12-07",toDate:"2026-12-07",platforms:["reddit"]});
  assert.deepEqual(new Set(filtered.documents.map(d=>d.documentId)),new Set([ids[2],ids[3]]));
  const rerun=await post<ExploreAnalyzeResponse>("analyze",{...input,from:"2026-12-07T00:00:00Z",
    to:"2026-12-08T00:00:00Z",platforms:["reddit"]});
  const revised=await search({studyId:rerun.studyId});
  assert.equal(revised.analyzedCount,2);
  assert.deepEqual(new Set(revised.documents.map(d=>d.documentId)),new Set([ids[2],ids[3]]));
  assert.doesNotMatch(JSON.stringify(revised.subjects[1].leads),/多少钱|费用/);
  const sparse=await post<ExploreAnalyzeResponse>("analyze",{...input,from:"2026-12-08T00:00:00Z",platforms:["web"]});
  const day=await search({studyId:sparse.studyId});
  assert.equal(day.subjects[2].documentIds.length,1);
  assert.deepEqual(day.subjects[2].leads,[]);
  assert.equal((await search()).analyzedCount,12);
  const empty=await search({fromDate:"2026-12-09"});
  assert.equal(empty.documents.length,0);
  assert.ok(empty.subjects.every(s=>!s.leads.length&&!s.associations.length));
  await search({fromDate:"2026-02-30"},422);
  await search({studyId:"unknown"},404);
  const chinese=await post<ExploreAnalyzeResponse>("analyze",{...input,query:"苹果"});
  assert.deepEqual(new Set((await search({studyId:chinese.studyId})).documents.map(d=>d.documentId)),new Set(ids.slice(0,12)));
  await db.pool.query("UPDATE app_session SET allowed_source_ids=$1",[[sources[0]]]);
  await search({},403);
  await search({platforms:["web"]},403);
  assert.deepEqual((await search({studyId:webStudy.studyId})).documents,web.documents);
  await db.pool.query("UPDATE content SET availability='deleted' WHERE id=$1",[ids[0]]);
  await search({studyId:webStudy.studyId},403);
});
