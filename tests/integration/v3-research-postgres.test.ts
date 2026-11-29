import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import type { ExploreAnalyzeResponse } from "../../packages/contracts/src/explore";
import { buildApp } from "../../apps/api/src/app";
import { bootstrapOwner } from "../../src/modules/access/sql";
import { commitContentBatch, prepareContentBatch } from "../../src/modules/content/index";
import { transaction } from "../../src/storage/db";
import { testDatabase } from "../helpers/database";
import { batchItem } from "../helpers/content-batch-fixtures";

test("V3 study is temporary until saved and a reused result produces one immutable report", async (t) => {
  const db = await testDatabase();
  t.after(db.close);
  const email = "owner@v3.test";
  const password = "only-for-isolated-v3-tests";
  const origin = "http://v3-research.test";
  await bootstrapOwner(db.pool, password, email);
  const app = await buildApp({ pool: db.pool, origin, secureCookies: false, providers: [], publicRegistration: true,
    sessionSecret: "v3-isolated-research".repeat(3) });
  t.after(() => app.close());

  async function login(address: string) {
    const reply = await app.inject({ method: "POST", url: "/v1/auth/login", headers: { origin }, payload: { email: address, password } });
    assert.equal(reply.statusCode, 200, reply.body);
    return { origin, cookie: reply.headers["set-cookie"]!.toString().split(";")[0] };
  }
  const owner = await login(email);
  const viewerEmail = "viewer@v3.test";
  const registered = await app.inject({ method: "POST", url: "/v1/auth/register", headers: { origin }, payload: { email: viewerEmail, password } });
  assert.ok(registered.statusCode < 300, registered.body);
  const viewer = await login(viewerEmail);

  const from = "2026-01-01T00:00:00.000Z";
  const to = "2026-02-01T00:00:00.000Z";
  const fetchedAt = "2026-03-01T00:00:00.000Z";
  const addPost = async (id: string, publishedAt: string, seenAt: string) => transaction(db.pool, async (client) => {
    const { rows: [source] } = await client.query<{ id: string; platform_id: string }>(
      `INSERT INTO collection_source(id,platform_id,primary_provider,label,target,content_kind,delivery_mode,created_at,updated_at)
       SELECT gen_random_uuid(),id,'twitterapis','V3 fixture',jsonb_build_object('type','search','query',$2::text),'post','pull',$1,$1
       FROM source WHERE code='x' RETURNING id,platform_id`, [seenAt, `Headphones ${id}`],
    );
    const item = batchItem(source.id, { platform: "x", kind: "post", externalId: id, title: "Headphones for meetings",
      text: "Headphones for meetings have different battery life and comfort.", url: `https://x.com/i/status/${id}`,
      publishedAt, fetchedAt: seenAt,
      platformDetails: { platform: "x", conversationId: id, isReply: false, isRepost: false, isQuote: false, sensitive: false } });
    item.observation = { ...item.observation, provider: "twitterapis", fetchedAt: seenAt, sourceObservedAt: null, metrics: {} };
    await commitContentBatch(client, { id: source.id, platformId: source.platform_id, platform: "x", provider: "twitterapis",
      contentKinds: ["post"] }, prepareContentBatch([item]), seenAt);
    return source.id;
  });
  const firstSource = await addPost("555000001", from, fetchedAt);
  await addPost("555000002", to, fetchedAt);
  await addPost("555000003", "2026-01-04T00:00:00.000Z", "2026-04-01T00:00:00.000Z");
  const count = async (table: "monitor_project" | "report_document" | "source_collection_job") =>
    Number((await db.pool.query(`SELECT count(*) AS n FROM ${table}`)).rows[0].n);
  const initialProjects = await count("monitor_project");
  const initialJobs = await count("source_collection_job");

  const analysis = await app.inject({ method: "POST", url: "/v1/explore/analyze", headers: owner,
    payload: { sourceMode: "x_api", query: "Headphones", from, to, cutoff: "2026-03-02T00:00:00Z", limit: 25 } });
  assert.equal(analysis.statusCode, 200, analysis.body);
  const study = analysis.json<ExploreAnalyzeResponse>();
  assert.equal(study.sourceProfile.rawDocuments, 1);
  assert.equal(study.sourceProfile.analyzedDocuments, 1);
  assert.equal(study.sourceProfile.timeRange.from, "2026-01-01");
  assert.equal(await count("monitor_project"), initialProjects);
  const studyPath = `/v1/explore/studies/${study.studyId}`;
  assert.equal((await app.inject({ url: studyPath, headers: viewer })).statusCode, 404);

  const submit = (title = "V3 standalone", headers = owner, action?: object) => app.inject({ method: "POST", url: "/v1/reports/runs", headers,
    payload: { idempotencyKey: "v3-standalone", template: "commerce", title, topic: study.query,
      primarySource: "explore_study", reuseStudyId: study.studyId, skipLlm: true, ...action } });
  const [first, again] = await Promise.all([submit(), submit()]);
  assert.equal(first.statusCode, 200, first.body);
  assert.equal(again.statusCode, 200, again.body);
  const runId = first.json().run.id as string;
  assert.equal(again.json().run.id, runId);
  assert.equal((await submit("Modified request")).statusCode, 409);

  async function awaitState(id: string, expected: string, headers = owner) {
    for (let attempt = 0; attempt < 100; attempt++) {
      const run = (await app.inject({ url: `/v1/reports/runs/${id}`, headers })).json().run;
      if (run.state === expected) return run;
      assert.ok(!["failed", "needs_action", "ready", "canceled"].includes(run.state), JSON.stringify(run));
      await delay(30);
    }
    assert.fail(`Did not reach ${expected}`);
  }
  const finished = await awaitState(runId, "ready");
  assert.equal(finished.projectId, null);
  const reportPath = `/v1/reports/${finished.reportId}`;
  const detail = await app.inject({ url: reportPath, headers: owner });
  assert.equal(detail.statusCode, 200, detail.body);
  assert.equal(detail.json().report.scopes[0].analyzedCount, 1);
  assert.ok(detail.json().report.evidence.length);
  assert.equal((await app.inject({ url: `${reportPath}/export`, headers: owner })).statusCode, 200);
  assert.equal((await app.inject({ url: reportPath, headers: viewer })).statusCode, 403);
  assert.equal(await count("monitor_project"), initialProjects);
  assert.equal(await count("report_document"), 1);

  const save = (headers = owner) => app.inject({ method: "POST", url: `${studyPath}/project`, headers, payload: { name: "Saved headphones research" } });
  assert.equal((await save(viewer)).statusCode, 404);
  const [saved, same] = await Promise.all([save(), save()]);
  assert.equal(saved.statusCode, 200, saved.body);
  assert.deepEqual(saved.json(), same.json());
  assert.equal(await count("monitor_project"), initialProjects + 1);
  const savedPath = `/v1/explore/projects/${saved.json().projectId}/study`;
  const reopened = await app.inject({ url: savedPath, headers: owner });
  assert.equal(reopened.statusCode, 200, reopened.body);
  assert.deepEqual(reopened.json().study, study);
  assert.equal((await app.inject({ url: savedPath, headers: viewer })).statusCode, 404);

  function evidenceId(value: unknown): string | undefined {
    if (!value || typeof value !== "object") return;
    if ("id" in value && typeof value.id === "string" && "member_count" in value && Number(value.member_count) > 0) return value.id;
    return Object.values(value).map((entry: unknown) => evidenceId(entry)).find(Boolean);
  }
  const ref = evidenceId(study.panels);
  assert.ok(ref);
  const readEvidence = () => app.inject({ method: "POST", url: "/v1/explore/evidence", headers: owner,
    payload: { studyId: study.studyId, evidenceId: ref } });
  const originalEvidence = await readEvidence();
  assert.equal(originalEvidence.statusCode, 200, originalEvidence.body);
  await addPost("555000004", "2026-01-05T00:00:00.000Z", "2026-04-02T00:00:00.000Z");
  for (let i = 0; i < 18; i++) {
    const response = await app.inject({ method: "POST", url: "/v1/explore/analyze", headers: owner,
      payload: { sourceMode: "x_api", query: "Headphones", purpose: `Evidence cache eviction ${i}`, from, to, limit: 25 } });
    assert.equal(response.statusCode, 200, response.body);
  }
  const replayed = await readEvidence();
  assert.equal(replayed.statusCode, 200, replayed.body);
  assert.deepEqual(replayed.json(), originalEvidence.json());

  const privateAction = { idempotencyKey: "v3-collection-unconfirmed", collectionAction: { enabled: true, confirmed: false,
    platform: "x", targetType: "keyword", targetValue: "Headphones", limit: 10 } };
  const unconfirmed = await submit("Unconfirmed collection", owner, privateAction);
  assert.equal(unconfirmed.statusCode, 200, unconfirmed.body);
  assert.equal((await awaitState(unconfirmed.json().run.id, "needs_action")).errorCode, "collection_unconfirmed");
  assert.equal(await count("source_collection_job"), initialJobs);
  assert.equal(await count("report_document"), 1);
  assert.equal((await submit()).json().run.reportId, finished.reportId);
  assert.deepEqual((await app.inject({ url: reportPath, headers: owner })).json(), detail.json());

  const multi = await app.inject({ method: "POST", url: "/v1/explore/analyze", headers: owner,
    payload: { sourceMode: "platforms", platforms: ["web", "x"], query: "Headphones", from, to,
      cutoff: "2026-03-02T00:00:00Z", limit: 25 } });
  assert.equal(multi.statusCode, 200, multi.body);
  const multiStudy = multi.json<ExploreAnalyzeResponse>();
  assert.deepEqual(multiStudy.platformStudies?.map(({ platform, study: child }) => [platform, child?.sourceProfile.analyzedDocuments]),
    [["web", 0], ["x", 1]]);
  const multiRun = await submit("V3 cross-platform", owner, { idempotencyKey: "v3-multi", reuseStudyId: multiStudy.studyId });
  assert.equal(multiRun.statusCode, 200, multiRun.body);
  const multiDone = await awaitState(multiRun.json().run.id, "ready");
  const multiDetail = (await app.inject({ url: `/v1/reports/${multiDone.reportId}`, headers: owner })).json().report;
  assert.deepEqual(multiDetail.scopes.map((scope: { id: string; analyzedCount: number }) => [scope.id, scope.analyzedCount]),
    [["S1", 0], ["S2", 1]]);
  assert.ok(multiDetail.evidence.length);
  assert.ok(multiDetail.evidence.every((entry: { scopeId: string }) => entry.scopeId === "S2"));

  const tracking = await submit("V3 tracking", owner, {
    idempotencyKey: "v3-tracking", reuseStudyId: multiStudy.studyId, mode: "continuous",
    tracking: { confirmed: true, cadence: "weekly" },
  });
  assert.equal(tracking.statusCode, 200, tracking.body);
  const trackingRun = tracking.json().run;
  const trackingDone = await awaitState(trackingRun.id, "ready");
  assert.ok(trackingDone.projectId);
  const schedules = (await db.pool.query("SELECT id, project_id, config_json FROM report_schedule WHERE id = $1", [trackingRun.id])).rows;
  assert.equal(schedules.length, 1);
  assert.equal(schedules[0].project_id, trackingDone.projectId);
  assert.equal(schedules[0].config_json.primarySource, "platforms");
  assert.equal(schedules[0].config_json.windowMode, "period");
  assert.equal(schedules[0].config_json.skipLlm, true);

  const setViewerSources = (sourceIds: string[]) => db.pool.query("UPDATE app_user SET quota_override=$2 WHERE email=$1",
    [viewerEmail, { allowedSourceIds: sourceIds }]);
  await setViewerSources([firstSource]);
  const viewerStudyReply = await app.inject({ method: "POST", url: "/v1/explore/analyze", headers: viewer,
    payload: { sourceMode: "x_api", query: "Headphones", from, to, limit: 25 } });
  assert.equal(viewerStudyReply.statusCode, 200, viewerStudyReply.body);
  const viewerStudy = viewerStudyReply.json<ExploreAnalyzeResponse>();
  assert.equal(viewerStudy.sourceProfile.analyzedDocuments, 1);
  const viewerRun = await submit("Viewer research", viewer, { idempotencyKey: "v3-viewer", reuseStudyId: viewerStudy.studyId });
  assert.equal(viewerRun.statusCode, 200, viewerRun.body);
  const viewerReport = await awaitState(viewerRun.json().run.id, "ready", viewer);
  const viewerStudyPath = `/v1/explore/studies/${viewerStudy.studyId}`;
  const viewerReportPath = `/v1/reports/${viewerReport.reportId}`;
  await setViewerSources([]);
  assert.equal((await app.inject({ url: viewerStudyPath, headers: viewer })).statusCode, 403);
  assert.equal((await app.inject({ url: viewerReportPath, headers: viewer })).statusCode, 403);
  const viewerEvidenceId = evidenceId(viewerStudy.panels);
  assert.ok(viewerEvidenceId);
  assert.equal((await app.inject({ method: "POST", url: "/v1/explore/evidence", headers: viewer,
    payload: { studyId: viewerStudy.studyId, evidenceId: viewerEvidenceId } })).statusCode, 403);
  const deniedLibrary = await app.inject({ url: "/v1/reports", headers: viewer });
  assert.equal(deniedLibrary.statusCode, 200, deniedLibrary.body);
  assert.deepEqual(deniedLibrary.json().reports, []);
  await setViewerSources([firstSource]);
  assert.equal((await app.inject({ url: viewerStudyPath, headers: viewer })).statusCode, 200);
  assert.equal((await app.inject({ url: viewerReportPath, headers: viewer })).statusCode, 200);
});
