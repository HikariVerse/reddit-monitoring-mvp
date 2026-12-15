import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, {type TestContext} from "node:test";
import { buildApp } from "../../apps/api/src/app";
import type { Pool } from "pg";
import type { Actor } from "../../packages/contracts/src/access";
import type { SelectedReportScope } from "../../packages/contracts/src/report-selection";
import type { ReportRunCreateInputType } from "../../packages/contracts/src/reports";
import { bootstrapOwner } from "../../src/modules/access/sql";
import { quickSearch } from "../../src/modules/archive-analysis/quick-search";
import { selectedMaterial, validateSelectionInput } from "../../src/modules/reports/decision-material";
import { AppError } from "../../src/shared/errors";
import { seedApple } from "../helpers/apple-fixtures";
import { testDatabase } from "../helpers/database";

const request: SelectedReportScope["request"] = {
  query: "Apple", platforms: ["web","reddit"], fromDate: "2026-11-25", toDate: "2026-12-08",
};
const credentials = { email: "selected@example.test", password: "selected-fixture-password" };
const selection = (ids: string[]): SelectedReportScope => ({
  request, subject: "company", term: "iPhone", documentIds: [ids[0], ids[2]],
});
const plan = (selectedScope: SelectedReportScope): ReportRunCreateInputType => ({
  title: "所选资料测试简报", template: "custom", topic: "Apple", primarySource: "pg_content",
  delivery: "results", skipLlm: true, selectedScope,
});
const status = (expected: number) => (err: unknown) => err instanceof AppError && err.statusCode === expected;

async function samples(pool: Pool) {
  await bootstrapOwner(pool, credentials.password, credentials.email);
  const { rows: [user] } = await pool.query("UPDATE app_user SET role='viewer' WHERE email=$1 RETURNING id", [credentials.email]);
  const actor: Actor = {
    userId: user.id, email: credentials.email, role:"viewer", clientKind:"browser", sessionId:randomUUID(), scopes:[], allowedSourceIds:null,
  };
  const { ids, sources } = await seedApple(pool, new Date("2026-12-08T00:00:00Z"));
  const tail = "Document tail for evidence verification.";
  // Extend the body without changing the search match or adding terms to the preview window.
  await pool.query("UPDATE content SET body_text=body_text || repeat(' durable',300) || $2 WHERE id=$1", [ids[0],tail]);
  return { ids, sources, actor, tail };
}

test("selected reports reject collection, model, mixed and inconsistent scopes before writing", () => {
  const input = plan({request,subject:"all",documentIds:[randomUUID()]});
  validateSelectionInput(input);
  validateSelectionInput({...input,delivery:"decision"});
  const action = {enabled:true,confirmed:true,platform:"reddit",targetType:"keyword",targetValue:"Apple",limit:10} as const;
  const overrides: Partial<ReportRunCreateInputType>[] = [
    { primarySource:"stories" }, { delivery:"standard" }, { delivery:undefined }, { skipLlm:false }, { skipLlm:undefined },
    { topic:"Pear" }, { projectId:randomUUID() }, { monitorId:randomUUID() }, { archiveRefId:randomUUID() },
    { reuseStudyId:randomUUID() }, { batchIds:[randomUUID()] }, { sourceIds:[randomUUID()] },
    { from:"2026-01-01" }, { to:"2026-12-31" }, { platforms:["x"] }, { sourceGroup:"ai-firsthand" },
    { englishQuery:"Pear" }, { subreddits:["other"] }, { mode:"continuous" }, { tracking:{confirmed:true,cadence:"weekly"} }, { useModelTerms:true },
    { collectionAction:action }, { collectionActions:[{id:"extra",role:"related",action}] },
  ];
  for(const override of overrides) {
    assert.throws(() => validateSelectionInput({...input,...override}),status(422),JSON.stringify(override));
  }
});

test("only selected full-text members survive subject, term, UTC window, platform and access checks", async t => {
  const db = await testDatabase();
  t.after(db.close);
  const {ids,sources,actor,tail} = await samples(db.pool);
  const selected = selection(ids);
  const lookup = (override: Partial<SelectedReportScope> = {}, user = actor) =>
    selectedMaterial(db.pool,user,{...selected,...override});
  const preview = await quickSearch(db.pool,actor,request);
  const eligible = preview.subjects.find(s=>s.id==="company")!.associations.find(a=>a.term==="iPhone")!;
  assert.ok(eligible.documentIds.includes(ids[4]), "also eligible, deliberately unselected");
  assert.ok(!preview.documents.find(d=>d.id===ids[0])!.text.includes(tail));

  const leadId=preview.subjects.find(s=>s.id==="company")!.leads[0].id;
  const leadSelection={term:undefined,leadId};
  const [lead] = await lookup({...leadSelection,documentIds:[ids[0]]});
  assert.deepEqual(lead.scope.researchAccess?.onlineDocumentIds,[ids[0]]);
  assert.equal(lead.rows.length,1);
  assert.ok(!JSON.stringify(lead).includes(ids[2]));
  await assert.rejects(lookup({leadId}),status(422));
  await assert.rejects(lookup({...leadSelection,subject:"all"}),status(409));
  await assert.rejects(lookup({...leadSelection,documentIds:[ids[6]]}),status(409));
  await assert.rejects(lookup({...leadSelection,leadId:"f".repeat(24)}),status(409));
  const groups = await lookup();
  assert.equal(groups.length,2);
  assert.equal(new Set(groups.map(g=>g.scope.dataVersion)).size,1);
  assert.deepEqual(new Set(groups.flatMap(g=>g.scope.sourceIds)),new Set(sources));
  assert.deepEqual(new Set(groups.flatMap(g=>g.scope.researchAccess?.onlineDocumentIds)),new Set(selected.documentIds));
  assert.deepEqual(new Set(groups.flatMap(g=>g.rows.map(row=>row.entry.documentId))),new Set(selected.documentIds));
  for (const {scope,rows,full} of groups) {
    assert.ok(full);
    assert.equal(scope.sourceKind,"pg_content");
    assert.equal(scope.matchedCount,1);
    assert.equal(scope.analyzedCount,1);
    assert.equal(rows.length,1);
    assert.equal(rows[0].entry.scopeId,scope.id);
    assert.deepEqual(scope.requestedWindow,{from:"2026-11-25T00:00:00.000Z",to:"2026-12-09T00:00:00.000Z"});
    assert.deepEqual(scope.researchAccess?.onlineDocumentIds,[rows[0].entry.documentId]);
    const doc = preview.documents.find(d=>d.id===rows[0].entry.documentId)!;
    assert.deepEqual(scope.sourceIds,[doc.sourceId]);
    assert.equal(rows[0].entry.title,doc.title);
    assert.equal(rows[0].entry.sourceLabel,doc.sourceLabel);
    assert.equal(rows[0].entry.platform,doc.platform);
    assert.equal(rows[0].entry.publishedAt,doc.publishedAt);
  }
  const extended = groups.flatMap(g=>g.rows).find(row=>row.entry.documentId===ids[0])!;
  assert.ok(extended.body.endsWith(tail));
  assert.ok(!extended.entry.excerpt.includes(tail));
  assert.ok(!JSON.stringify(groups).includes(ids[4]));
  assert.deepEqual(await lookup({documentIds:[ids[2],ids[0]]}),groups);
  assert.notEqual((await lookup({documentIds:[ids[0]]}))[0].scope.dataVersion,groups[0].scope.dataVersion);

  const invalid: Partial<SelectedReportScope>[] = [
    { subject:"fruit", term:undefined }, { term:"battery replacement" }, { term:"not present" },
    { documentIds:[ids[0],ids[1]],term:undefined }, { documentIds:[ids[0],ids[10]],term:undefined },
    { documentIds:[ids[0],ids[0]] }, { documentIds:[ids[0],randomUUID()] }, { documentIds:[] },
    { request:{...request,platforms:["web"]} }, { request:{...request,platforms:["reddit"]} },
    { request:{...request,fromDate:"2026-12-08"} }, { request:{...request,toDate:"2026-12-07"} },
    { request:{...request,query:"orchard"} },
  ];
  for (const patch of invalid) await assert.rejects(lookup(patch),status(409),JSON.stringify(patch));
  await assert.rejects(lookup({}, {...actor,allowedSourceIds:[sources[0]]}),status(409));
  await assert.rejects(lookup({}, {...actor,allowedSourceIds:[]}),status(409));
  // A third eligible document disappearing should invalidate a two-document association but not its underlying origin.
  await db.pool.query("UPDATE content SET availability='deleted' WHERE id=$1",[ids[4]]);
  await assert.rejects(lookup(leadSelection),status(409));
  await assert.rejects(lookup({term:"battery replacement",documentIds:[ids[0]]}),status(409));
  assert.equal((await lookup()).length,2);
  const {rows:[batch]} = await db.pool.query(`INSERT INTO collection_batch(id,collection_source_id,label,item_count,visibility)
    VALUES(gen_random_uuid(),$1,'private test',1,'private') RETURNING id`, [sources[1]]);
  await db.pool.query("INSERT INTO collection_batch_item(batch_id,content_id) VALUES($1,$2)",[batch.id,ids[2]]);
  await assert.rejects(lookup({term:undefined}),status(409));
  await db.pool.query("UPDATE collection_batch SET created_by_user_id=$2 WHERE id=$1",[batch.id,actor.userId]);
  assert.equal((await lookup()).length,2);
  await db.pool.query("UPDATE content SET availability='removed' WHERE id=$1",[ids[0]]);
  await assert.rejects(lookup({term:undefined}),status(409));
});

async function signedIn(t: TestContext) {
  const db = await testDatabase();
  t.after(db.close);
  const data = await samples(db.pool);
  const origin = "http://selected.test";
  const app = await buildApp({pool:db.pool, origin, secureCookies:false, rateLimitMax:500, sessionSecret:"selected-test".repeat(5)});
  await app.ready();
  t.after(() => app.close());
  const login = await app.inject({method:"POST", url:"/v1/auth/login", headers:{origin}, payload:credentials});
  assert.equal(login.statusCode,200,login.body);
  const headers = {cookie:login.headers["set-cookie"]!.toString().split(";")[0],origin};
  const read = async (url:string, code=200) => {
    const res = await app.inject({url, headers});
    assert.equal(res.statusCode,code,url+" "+res.body.slice(0,400));
    return res;
  };
  const get = async (url:string) => (await read(url)).json();
  const submit = async (payload:object, code=200) => {
    const res = await app.inject({method:"POST",url:"/v1/reports/runs",headers,payload});
    assert.equal(res.statusCode,code,res.body);
    return res.json().run;
  };
  const retry = async (runId:string) => app.inject({method:"POST",url:"/v1/reports/runs/"+runId+"/action",headers,
    payload:{action:"retry_analysis"}});
  const grant = async (allowed:string[]|null) => {
    const result = await db.pool.query("UPDATE app_session SET allowed_source_ids=$2 WHERE user_id=$1",[data.actor.userId,allowed]);
    assert.equal(result.rowCount,1);
  };
  return {...data,pool:db.pool,read,get,submit,grant,retry};
}

test("failed exact selections never become general drafts or expose titles after source revocation",async t=>{
  const {pool,actor,ids,sources,get,grant,retry} = await signedIn(t);
  const input = plan(selection(ids));
  const id = randomUUID();
  await pool.query(`INSERT INTO report_run
    (id,owner_user_id,template,title,scope_hash,plan_json,state,stage_label,error_code)
    VALUES($1,$2,'custom',$3,'test',$4,'needs_action','test','research_no_usable_material')`,
    [id,actor.userId,input.title,{...input,grantedSources:sources}]);
  const url = "/v1/reports/runs/"+id;
  const check = async (visible:boolean) => {
    const {run} = await get(url);
    assert.equal(run.dataAccess,visible?"available":"revoked");
    assert.equal(run.title,visible?input.title:"资料不可用");
    assert.equal(run.recoveryDraft,undefined);
    const {runs} = await get("/v1/reports/runs");
    assert.equal(runs[0].dataAccess,run.dataAccess);
    assert.equal(runs[0].title,run.title);
  };
  await check(true);
  await grant([sources[0]]);
  await check(false);
  assert.equal((await retry(id)).statusCode,403);
  await grant(null);
  await check(true);
  const groups = await selectedMaterial(pool,actor,input.selectedScope!);
  const scopes = groups.map(g=>g.scope);
  await pool.query("UPDATE report_run SET snapshot_json=$2 WHERE id=$1",[id,{scopes}]);
  await check(true);
  for(const snapshot of [{scopes:[]},{scopes:scopes.slice(0,1)},{scopes,evidence:[{documentId:ids[4]}]}]) {
    await pool.query("UPDATE report_run SET snapshot_json=$2 WHERE id=$1",[id,snapshot]);
    await check(false);
    assert.equal((await retry(id)).statusCode,403);
  }
  await pool.query("UPDATE report_run SET snapshot_json=$2,plan_json=$3 WHERE id=$1",
    [id,{scopes},{...input,grantedSources:[sources[0]]}]);
  await check(false);
});

test("selected HTTP reports bind the checked originals once and revoke every reading and export path",async t=>{
  const {ids,sources,pool,submit,get,read,grant}=await signedIn(t);
  const outbound=t.mock.method(globalThis,"fetch",async()=>{throw new Error("unexpected network request");});
  const selected=selection(ids);
  const input={...plan(selected),idempotencyKey:randomUUID()};
  const counts=async()=> (await pool.query(`SELECT
    (SELECT COUNT(*)::int FROM report_run) AS runs,
    (SELECT COUNT(*)::int FROM report_document) AS reports,
    (SELECT COUNT(*)::int FROM source_collection_job) AS jobs`)).rows[0];
  await submit({...input,selectedScope:{...selected,documentIds:[ids[0],ids[0]]}},400);
  await submit({...input,selectedScope:{...selected,subject:"fruit",term:undefined}},409);
  await submit({...input,selectedScope:{...selected,request:{...request,platforms:["reddit"]}}},409);
  await submit({...input,skipLlm:false},422);
  await submit({...input,sourceIds:sources},422);
  await submit({...input,delivery:"decision"},422);
  await grant([sources[0]]);
  await submit(input,409);
  assert.deepEqual(await counts(),{runs:0,reports:0,jobs:0});
  await grant(sources);
  const [first,second]=await Promise.all([submit(input),submit(input)]);
  assert.equal(second.id,first.id);
  await submit({...input,selectedScope:{...selected,documentIds:[ids[0]]}},409);
  const runUrl="/v1/reports/runs/"+first.id;
  const ready=async(id:string)=>{
    for(let i=0;i<100;i++){
      const {run}=await get("/v1/reports/runs/"+id);
      if(run.reportId)return run;
      assert.ok(!["failed","needs_action"].includes(run.state),JSON.stringify(run));
      await new Promise(resolve=>setTimeout(resolve,40));
    }
    assert.fail("selected report did not finish");
  };
  const run=await ready(first.id);
  assert.equal((await submit(input)).reportId,run.reportId);
  const detail="/v1/reports/"+run.reportId;
  const brief="/v1/research/brief/report/"+run.reportId;
  const paths=[detail,detail+"/export","/v1/research/access/report/"+run.reportId,brief+"?format=json",brief+"?format=markdown"];
  const report=(await get(detail)).report;
  assert.equal(report.scopeCount,2);
  assert.deepEqual(report.scopes.map((scope:{analyzedCount:number})=>scope.analyzedCount),[1,1]);
  assert.equal(report.mode,"pure_data");
  assert.deepEqual(new Set(report.evidence.map((item:{documentId:string})=>item.documentId)),new Set(selected.documentIds));
  const {rows:[stored]}=await pool.query(`SELECT d.scope_json,r.plan_json FROM report_document d
    JOIN report_run r ON r.id=d.run_id WHERE d.id=$1`,[run.reportId]);
  assert.deepEqual(stored.plan_json.grantedSources,sources);
  const scopeIds=stored.scope_json.scopes.flatMap((s:{researchAccess:{onlineDocumentIds:string[]}})=>s.researchAccess.onlineDocumentIds);
  assert.deepEqual(scopeIds.sort(),[...selected.documentIds].sort());
  for(const url of paths){
    const res=await read(url);
    assert.doesNotMatch(res.body,/Apple opens a repair counter|A shorter queue|onlineDocumentIds|grantedSources/);
    assert.ok(!res.body.includes(ids[4]));
  }
  assert.deepEqual(await counts(),{runs:1,reports:1,jobs:0});
  // A decision can have no quotable evidence, yet the underlying private
  // material was reviewed and its authorization must still govern access.
  const decision=await submit({...input,delivery:"decision",question:"订单退货率有没有上升？",idempotencyKey:randomUUID()});
  const completed=await ready(decision.id);
  const decisionUrl="/v1/reports/"+completed.reportId;
  const reviewed=(await get(decisionUrl)).report;
  assert.equal(reviewed.evidence.length,0);
  assert.equal(reviewed.sections[0].decision.status,"missing_data");
  assert.notEqual(completed.scopeHash,run.scopeHash);
  paths.push(decisionUrl,decisionUrl+"/export");
  const inaccessible=async()=>{
    for(const url of paths){
      const res=await read(url,403);
      assert.doesNotMatch(res.body,/Apple|iPhone|所选资料测试简报/);
    }
    assert.ok(!JSON.stringify(await get("/v1/reports")).includes(run.reportId));
    const masked=(await get(runUrl)).run;
    assert.equal(masked.dataAccess,"revoked");
    assert.equal(masked.reportId,null);
    assert.equal(masked.title,"资料不可用");
    assert.equal(masked.recoveryDraft,undefined);
  };
  await grant([sources[0]]);
  await inaccessible();
  await grant(sources);
  await read(detail);
  await pool.query("UPDATE content SET availability='removed' WHERE id=$1",[ids[0]]);
  await inaccessible();
  assert.equal((await submit(input)).dataAccess,"revoked");
  assert.deepEqual(await counts(),{runs:2,reports:2,jobs:0});
  assert.equal(outbound.mock.callCount(),0);
});
