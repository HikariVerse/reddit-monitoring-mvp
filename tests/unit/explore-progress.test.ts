import assert from "node:assert/strict";
import test from "node:test";
import Fastify from "fastify";
import { Value } from "@sinclair/typebox/value";
import type { Pool } from "pg";
import type { Actor } from "../../packages/contracts/src/access";
import {
  ExploreProgressResponse, type ExploreAnalyzeRequest, type ExploreAnalyzeResponse,
  type ExploreSourceProgress,
} from "../../packages/contracts/src/explore";
import { cancelExploreProgress, readExploreProgress, startExploreProgress } from "../../src/modules/archive-analysis/explore-progress";
import {
  executeExploreAnalysis, executeExploreEvidence, registerExploreRoutes,
  type ExploreArchiveBridge, type ExploreStudyStore,
} from "../../src/modules/archive-analysis/explore-routes";

const owner = { userId: "progress-owner", role: "owner", allowedSourceIds: null } as Actor;
const runtime = { enabled: true, url: new URL("http://worker.invalid/"), token: "test", timeoutMs: 1000 };
type Platform = ExploreSourceProgress["platform"];
type Saved = NonNullable<Awaited<ReturnType<ExploreStudyStore["loadStudyForOwner"]>>>;

function gate() {
  let open!: () => void;
  const ready = new Promise<void>(resolve => { open = resolve; });
  return { open, ready };
}

function milestone(runId: string, patch: Partial<ExploreProgressResponse> = {}): ExploreProgressResponse {
  return {
    runId, stage: "computing_panels", activity: "computing_panels", stageLabel: "分析中", percent: 61,
    completedPanels: ["P01"], totalPanels: 14, currentPanel: "P02", rawDocuments: 1,
    analyzedDocuments: 1, elapsedMs: 8, ...patch,
  };
}

function fixture() {
  const saved = new Map<string, Saved>();
  const storing = gate(), commit = gate();
  const pool = { query: async (sql: string, values: unknown[]) => {
    if (sql.includes("COUNT(*)::int AS count")) return { rows: [{ count: (values.at(-1) as string[]).length }] };
    const platform = values.flat().find(value => value === "web" || value === "x" || value === "reddit");
    assert.ok(platform);
    return { rows: [{
      id: "post-" + platform, external_id: "id-" + platform, kind: "post", platform, related_links: [],
      title: "Running shoes", body_text: "Running shoes on a wet trail", created_at_source: "2026-09-01T10:00:00Z",
    }] };
  } } as unknown as Pool;
  const bridge: ExploreArchiveBridge = {
    ...runtime,
    getProjectArchiveRef: async () => assert.fail("not a project"),
    authorizeArchiveSource: async () => "pkg",
    checkArchiveStatus: async () => ({
      state: "ready", available: true, months: ["2026-09"], sourceId: "pkg", version: "v1",
    }),
    studyStore: {
      async saveStudy(entry: Parameters<ExploreStudyStore["saveStudy"]>[0]) {
        if (entry.sourceMode === "platforms") {
          storing.open();
          await commit.ready;
        }
        saved.set(entry.studyId, { ...entry, projectId: null, archiveRefId: null });
        return entry.response;
      },
      loadStudyForOwner: async (id: string, user: string) => user === owner.userId ? saved.get(id) ?? null : null,
      findCachedStudyByScope: async (user: string, hash: string) => user === owner.userId ?
        [...saved.values()].find(item => item.scopeHash === hash) ?? null : null,
    } as ExploreStudyStore,
  };
  return { pool, bridge, saved, storing, commit };
}

function workerResult(platform: Platform, admissionVersion = 5) {
  return {
    admissionVersion, studyId: platform.padEnd(32, "0"), dataVersion: "v1", potionModelReady: true,
    rawDocuments: platform === "reddit" ? 301 : 1, analyzedDocuments: platform === "x" ? 0 : platform === "web" ? 1 : 157,
    ...(platform === "reddit" ? {
      archiveMatchedPosts: 2910, archiveRetrieved: 300, onlineRetrieved: 1, candidateCount: 301, isTruncated: true,
    } : {}),
    panels: [],
  };
}

test("Fastify polls distinct child workers, isolates users and waits for multi-source persistence", {timeout: 8000}, async t => {
  const { pool, bridge, storing, commit } = fixture();
  const started = gate(), release = gate();
  const jobs = new Map<string, Platform>();
  const polls: string[] = [];
  const runId = "progress-platforms";
  t.mock.method(globalThis, "fetch", async (url: URL, init: RequestInit) => {
    if (url.pathname === "/analyze/progress") {
      const id = url.searchParams.get("runId")!;
      polls.push(id);
      const platform = jobs.get(id);
      if (platform === "reddit") return Response.json(milestone(id, {
        stage: "retrieving", activity: "posts", percent: 27, currentPanel: null, completedPanels: [],
        archiveCandidates: 17674, archiveMatches: 2910, selectedPosts: 300, rawDocuments: null, analyzedDocuments: null,
      }));
      if (platform === "x") return Response.json(milestone(id, {stage: "completed", percent: 100,
        analyzedDocuments: 0, cached: true, currentPanel: null}));
      return Response.json(milestone(id));
    }
    const payload = JSON.parse(String(init.body));
    const platform: Platform = url.pathname === "/analyze/archive" ? "reddit" : payload.documents[0].source_type;
    jobs.set(payload.runId, platform);
    if (jobs.size === 3) started.open();
    await release.ready;
    return Response.json(workerResult(platform));
  });
  const app = Fastify();
  app.addHook("onRequest", async request => {
    request.actor = { ...owner, userId: String(request.headers["x-test-user"] ?? owner.userId) };
  });
  registerExploreRoutes(app, pool, bridge);
  async function poll(user = owner.userId) {
    const response = await app.inject({url: "/v1/explore/progress/" + runId, headers: {"x-test-user": user}});
    assert.equal(response.statusCode, 200);
    const data = response.json();
    assert.ok(Value.Check(ExploreProgressResponse, data));
    assert.equal(data.runId, runId);
    assert.ok(![...jobs.keys()].some(id => response.body.includes(id)));
    return data;
  }
  const payload: ExploreAnalyzeRequest = {runId, sourceMode: "platforms", query: "running shoes",
    platforms: ["web", "reddit", "x"], limit: 300, useModelTerms: false};
  const task = app.inject({url: "/v1/explore/analyze", method: "POST", payload}).then(response => response);
  try {
    await Promise.race([started.ready, task.then(res=>assert.fail("worker not called "+res.body.slice(0,150)))]);
    assert.equal(jobs.size, 3);
    assert.ok(!jobs.has(runId));
    assert.deepEqual([...jobs.values()].sort(), ["reddit", "web", "x"]);
    const hidden = await poll("other-owner");
    assert.equal(hidden.percent, 0);
    assert.equal(hidden.sources, undefined);
    assert.equal(polls.length, 0);
    const active = await poll();
    assert.deepEqual(polls.sort(), [...jobs.keys()].sort());
    const [web, reddit, x] = active.sources!;
    assert.deepEqual([web.platform, reddit.platform, x.platform], payload.platforms);
    assert.equal(web.currentPanel, "P02");
    assert.deepEqual([reddit.archiveCandidates, reddit.archiveMatches, reddit.selectedPosts], [17674,2910,300]);
    assert.equal(reddit.rawDocuments, null);
    assert.ok(x.cached && x.percent < 100 && x.stage === "finalizing");
    assert.deepEqual(active.completedPanels, []);
    assert.ok(active.percent > 0 && active.percent < 100);
    release.open();
    await Promise.race([storing.ready, task.then(res=>assert.fail("save not reached "+res.body.slice(0,150)))]);
    const saving = await poll();
    assert.equal(saving.stage, "finalizing");
    assert.ok(saving.percent >= active.percent && saving.percent < 100);
    assert.equal(saving.sources![2].activity, "empty");
    assert.equal(saving.sources![1].analyzedDocuments, 157);
    assert.equal(polls.length, 3);
    commit.open();
    const response = await task;
    assert.equal(response.statusCode, 200, response.body.slice(0,250));
    const completed = await poll();
    assert.equal(completed.percent, 100);
    assert.deepEqual([completed.rawDocuments,completed.analyzedDocuments],[null,null]);
    assert.deepEqual(completed.sources!.map(s => s.activity), ["completed","completed","empty"]);
    const reuse = await app.inject({url: "/v1/explore/analyze", method: "POST", payload});
    assert.equal(reuse.statusCode, 200);
    const cached = await poll();
    assert.ok(cached.cached && cached.percent === 100);
    assert.deepEqual([cached.rawDocuments, cached.analyzedDocuments], [null,null]);
    assert.deepEqual(cached.sources!.map(s=>s.activity),["completed","completed","empty"]);
    assert.equal(jobs.size, 3);
  } finally {
    release.open();
    commit.open();
    await task;
    await app.close();
  }
});

test("failed sources remain unavailable alongside a completed empty source and in cached results", async t => {
  const {pool, bridge, commit} = fixture();
  commit.open();
  let rejectAll = false;
  t.mock.method(globalThis, "fetch", async (url: URL, init: RequestInit) => {
    const platform = url.pathname === "/analyze/archive" ? "reddit" :
      JSON.parse(String(init.body)).documents[0].source_type;
    // An incompatible worker must fail its lane, not pretend to have found no documents.
    return Response.json(workerResult(platform, rejectAll || platform === "reddit" ? 1 : 5));
  });
  const runId = "partial-platforms";
  const req: ExploreAnalyzeRequest = {sourceMode:"platforms", query:"running shoes", runId, platforms:["web","reddit","x"]};
  const poll = () => readExploreProgress(runtime, owner.userId, runId);
  for (const cached of [false,true]) {
    const result = await executeExploreAnalysis(pool,bridge,owner,req);
    assert.equal(result.platformStudies?.[1].reason,"platform_unavailable");
    const done = await poll();
    assert.equal(Boolean(done.cached),cached);
    assert.equal(done.stage,"completed");
    assert.deepEqual(done.sources?.map(s=>s.activity),["completed","unavailable","empty"]);
    assert.deepEqual(done.sources![1].completedPanels,[]);
    assert.equal(done.sources![1].analyzedDocuments,null);
    assert.equal(done.sources![2].analyzedDocuments,0);
  }
  rejectAll = true;
  await assert.rejects(executeExploreAnalysis(pool,bridge,owner,{...req,query:"coffee maker"}),/research_platforms_unavailable/);
  const failed = await poll();
  assert.equal(failed.stage,"unavailable");
  assert.ok(failed.percent < 100);
  assert.ok(failed.sources?.every(s=>s.stage==="unavailable"));
});

test("cancel aborts queued analysis without retrying, switching engines or persisting a fallback",async t=>{
  const {pool,bridge,saved}=fixture();
  const runId="queued-attempt";
  const queued=gate();
  let attempts=0;
  t.mock.method(globalThis,"fetch",async()=>{
    attempts++;
    queued.open();
    return Response.json({code:"archive_busy"},{status:503});
  });
  const analysis=executeExploreAnalysis(pool,bridge,owner,{runId,query:'shoes',sourceMode:'x_api'});
  await queued.ready;
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(cancelExploreProgress('other',runId),false);
  assert.equal(cancelExploreProgress(owner.userId,runId),true);
  await assert.rejects(analysis,/explore_cancelled/);
  const status=await readExploreProgress(runtime,owner.userId,runId);
  assert.equal(status.activity,'cancelled');
  assert.equal(status.studyId,undefined);
  assert.equal(attempts,1);
  assert.equal(saved.size,0);
});

test("concurrent polls share one worker read, and a reused run ID discards its previous in-flight reply", async t => {
  const runId = "duplicate-attempt";
  const job = startExploreProgress(owner.userId,runId)!;
  const other = startExploreProgress("another",runId)!;
  other.update({percent:19, activity:"other"});
  job.update({delegatedToPython:true});
  const wait = gate();
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: URL) => {
    calls.push(url.searchParams.get("runId")!);
    await wait.ready;
    return Response.json(milestone(job.workerId, {archiveMatches:10001}));
  });
  const read = () => readExploreProgress(runtime,owner.userId,runId);
  const first=read(), second=read();
  assert.deepEqual(calls,[job.workerId]);
  const next=startExploreProgress(owner.userId,runId)!;
  assert.notEqual(next.workerId,job.workerId);
  next.update({percent:6,activity:"new"});
  wait.open();
  for(const retired of await Promise.all([first,second])) {
    assert.equal(retired.percent,0);
    assert.equal(retired.archiveMatches,undefined);
    assert.deepEqual(retired.completedPanels,[]);
  }
  assert.equal((await read()).activity,"new");
  assert.equal((await readExploreProgress(runtime,"another",runId)).activity,"other");
});

test("worker polls cannot regress panels, prematurely publish 100%, or overwrite a locally saved result", async t => {
  const runId = "out-of-order";
  const job=startExploreProgress(owner.userId,runId)!;
  job.update({delegatedToPython:true});
  const poll=()=>readExploreProgress(runtime,owner.userId,runId);
  const responses = [
    milestone(job.workerId),
    milestone(job.workerId,{percent:57,activity:"old"}),
    milestone(job.workerId,{percent:75,completedPanels:[]}),
    milestone(job.workerId,{stage:"retrieving",percent:82,activity:"wrong-stage"}),
    milestone("unrelated",{stage:"completed",percent:100}),
    null,
    milestone(job.workerId,{percent:100}),
  ];
  const late=gate();
  t.mock.method(globalThis,"fetch",async()=>{
    if(!responses.length) {
      await late.ready;
      return Response.json(milestone(job.workerId,{percent:100,stage:"completed",rawDocuments:9000}));
    }
    const response=responses.shift();
    if(!response)throw new Error("temporary poll interruption");
    return Response.json(response);
  });
  for(let i=0;i<6;i++) {
    const reading=await poll();
    assert.equal(reading.percent,61);
    assert.equal(reading.activity,"computing_panels");
    assert.deepEqual(reading.completedPanels,["P01"]);
  }
  assert.ok((await poll()).percent<100);
  const pending=poll();
  job.finish({sourceProfile:{rawDocuments:12,analyzedDocuments:8},panels:[]} as unknown as ExploreAnalyzeResponse);
  late.open();
  const settled=await pending;
  assert.equal(settled.percent,100);
  assert.equal(settled.stage,"completed");
  assert.equal(settled.rawDocuments,12);
  assert.equal(settled.analyzedDocuments,8);
});

test("an evicted evidence replay neither reuses the browser worker ID nor changes its progress",async t=>{
  const {pool,bridge}=fixture();
  const runId="foreground-request", evidenceId="ev:test";
  const attempts:Array<string|undefined>=[];
  let reads=0;
  t.mock.method(globalThis,"fetch",async(url:URL,init:RequestInit)=>{
    if(url.pathname==="/analyze/evidence") {
      if(!reads++) return Response.json({code:"evidence_not_found"},{status:404});
      return Response.json({evidenceId,items:[],total:0});
    }
    const body=JSON.parse(String(init.body));
    attempts.push(body.runId);
    return Response.json({...workerResult("reddit"),panels:[{panel_id:"P01",metrics:[
      {metric_id:"SL01",state:"ready",data:{evidence_ref:{id:evidenceId,member_count:1}}},
    ]}]});
  });
  const result=await executeExploreAnalysis(pool,bridge,owner,{runId,query:"running shoes",sourceMode:"archive"});
  const poll=()=>readExploreProgress(runtime,owner.userId,runId);
  const before=await poll();
  assert.equal(before.stage,"completed");
  await executeExploreEvidence(pool,bridge,owner,{studyId:result.studyId,evidenceId});
  assert.equal(reads,2);
  assert.equal(attempts.length,2);
  assert.ok(attempts[0] && attempts[0]!==runId);
  assert.equal(attempts[1],undefined);
  assert.deepEqual(await poll(),before);
});
