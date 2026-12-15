import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import Fastify from "fastify";
import type { ExploreAnalyzeResponse } from "../../packages/contracts/src/explore";
import { buildApp } from "../../apps/api/src/app";
import type { ContentProvider } from "../../src/connectors/shared/content-provider.interface";
import { bootstrapOwner } from "../../src/modules/access/sql";
import { registerArchiveAnalysisModule } from "../../src/modules/archive-analysis/index";
import { workOnce } from "../../src/modules/collection/worker";
import { commitContentBatch, prepareContentBatch } from "../../src/modules/content/index";
import { executeReportRun, handleReportRunAction, recoverInterruptedReportRuns, triggerReportScheduleOnce } from "../../src/modules/reports/orchestrator";
import { buildPureDataNarrative } from "../../src/modules/reports/llm";
import type { ReportScopeSummary, ReportSectionData, ReportEvidenceItem } from "../../src/modules/reports/types";
import { computeNextRunAt, createPgExploreStudyStore, type ReportScheduleRow } from "../../src/modules/reports/sql";
import { transaction } from "../../src/storage/db";
import { testDatabase } from "../helpers/database";
import { batchItem } from "../helpers/content-batch-fixtures";
import { discoverResearchResources } from "../../src/modules/reports/discovery";

test("V3 study is temporary until saved and a reused result produces one immutable report", async (t) => {
  const db = await testDatabase();
  t.after(db.close);
  const email = "owner@v3.test";
  const password = "only-for-isolated-v3-tests";
  const origin = "http://v3-research.test";
  const executedQueries: string[] = [];
  const provider: ContentProvider = {
    capability: { platform: "x", provider: "twitterapis", enabled: true, contentKinds: ["post"], targetTypes: ["search"],
      keywordSearch: "global", metrics: [], observationModel: "snapshot", limitations: [], requestResourceUpperBound: 20 },
    normalizeTarget(target) { return target; },
    async collectPage({ source }) {
      assert.equal(source.target.type, "search");
      executedQueries.push(source.target.query);
      const fetchedAt = new Date().toISOString();
      const related = source.target.query === 'Meeting ear comfort';
      const externalId = related ? '555000008' : source.target.query === 'Headphones core supplement' ? '555000007' : '555000005';
      const item = batchItem(source.id, { platform: "x", kind: "post", externalId, title: related ? 'Meeting ear comfort' : "Headphones isolation findings",
        text: related ? 'I need ear comfort during long office calls; I use a lightweight clip for pressure relief.' : "Separate findings about how headphones fit and isolate a noisy commute.",
        url: `https://x.com/i/status/${externalId}`, publishedAt: "2026-01-29T00:00:00.000Z", fetchedAt,
        platformDetails: { platform: "x", conversationId: externalId, isReply: false, isRepost: false, isQuote: false, sensitive: false } });
      item.observation = { ...item.observation, provider: "twitterapis", fetchedAt, sourceObservedAt: null, metrics: {} };
      return { items: [item], nextCheckpoint: null, exhausted: true, coverage: "partial", warning: null };
    },
  };
  await bootstrapOwner(db.pool, password, email);
  // The full lifecycle suite submits many independent runs on one account.
  await db.pool.query(`UPDATE plan_collection_policy SET report_limits=report_limits || '{"dailyReports":100,"maxSchedules":20}'::jsonb`);
  await db.pool.query("UPDATE source_provider_budget SET enabled=true,daily_requests=20,monthly_requests=20,daily_resources=1000,monthly_resources=1000 WHERE provider='twitterapis'");
  const app = await buildApp({ pool: db.pool, origin, secureCookies: false, providers: [provider], publicRegistration: true, rateLimitMax: 500,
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
  const count = async (table: "monitor_project" | "report_document" | "source_collection_job" | "report_explore_study") =>
    Number((await db.pool.query(`SELECT count(*) AS n FROM ${table}`)).rows[0].n);
  const initialProjects = await count("monitor_project");
  const initialJobs = await count("source_collection_job");

  const queryPath = "/v1/workspace/queries";
  const savedFilter = { kind: "research", query: "Headphones", purpose: "commute comfort",
    platforms: ["x"], fromDate: "2026-01-01", toDate: "2026-01-31", profile: "fast" };
  const invalidQuery = await app.inject({ method: "POST", url: queryPath, headers: owner,
    payload: { name: "Invalid calendar", filter: { ...savedFilter, fromDate: "2026-02-30", toDate: "2026-03-02" } } });
  assert.equal(invalidQuery.statusCode, 422, invalidQuery.body);
  const savedQuery = await app.inject({ method: "POST", url: queryPath, headers: owner,
    payload: { name: "Private commute research", filter: savedFilter } });
  assert.equal(savedQuery.statusCode, 200, savedQuery.body);
  const queryId = savedQuery.json().id;
  assert.ok(queryId);
  assert.deepEqual((await app.inject({ url: queryPath, headers: owner })).json().queries[0].query, savedFilter);
  assert.deepEqual((await app.inject({ url: queryPath, headers: viewer })).json().queries, []);
  await app.inject({ method: "DELETE", url: `${queryPath}/${queryId}`, headers: viewer });
  assert.equal((await app.inject({ url: queryPath, headers: owner })).json().queries[0].id, queryId);
  assert.equal(await count("monitor_project"), initialProjects);

  const analysis = await app.inject({ method: "POST", url: "/v1/explore/analyze", headers: owner,
    payload: { sourceMode: "x_api", query: "Headphones", from, to, cutoff: "2026-03-02T00:00:00Z", limit: 25 } });
  assert.equal(analysis.statusCode, 200, analysis.body);
  const study = analysis.json<ExploreAnalyzeResponse>();
  assert.equal(study.sourceProfile.rawDocuments, 1);
  assert.equal(study.sourceProfile.analyzedDocuments, 1);
  assert.equal(study.sourceProfile.timeRange.from, "2026-01-01");
  const focused = async (analysisFocus:string, refresh=false) => {
    const response=await app.inject({method:'POST',url:'/v1/explore/analyze',headers:owner,
      payload:{sourceMode:'x_api',query:'Headphones',from,to,limit:25,analysisFocus,refresh,useModelTerms:false}});
    assert.equal(response.statusCode,200,response.body);
    return response.json<ExploreAnalyzeResponse>();
  };
  const prices=await focused('price');
  assert.deepEqual(prices.panels.map(p=>p.panel_id),['P01','P02','P10','P12']);
  assert.deepEqual((await focused('events')).panels.map(p=>p.panel_id),['P01','P02','P07','P08']);
  assert.equal((await focused('price')).studyId,prices.studyId);
  assert.notEqual((await focused('feedback')).studyId,prices.studyId);
  assert.equal((await app.inject({url:'/v1/explore/studies/'+prices.studyId,headers:viewer})).statusCode,404);
  assert.equal(await count("monitor_project"), initialProjects);
  const studyPath = `/v1/explore/studies/${study.studyId}`;
  assert.notEqual((await db.pool.query('SELECT expires_at::text FROM report_explore_study WHERE study_id=$1', [study.studyId])).rows[0].expires_at, 'infinity');
  assert.equal((await app.inject({ url: studyPath, headers: viewer })).statusCode, 404);

  const submit = (title = "V3 standalone", headers = owner, action?: object) => app.inject({ method: "POST", url: "/v1/reports/runs", headers,
    payload: { idempotencyKey: "v3-standalone", template: "commerce", title, topic: study.query,
      primarySource: "explore_study", reuseStudyId: study.studyId, skipLlm: true, ...action } });
  const invalidStudy = async (id: string | undefined, headers = owner) => submit("Invalid snapshot", headers, {
    idempotencyKey: "invalid-study-" + (id ?? "absent"), reuseStudyId: id,
  });
  assert.equal((await invalidStudy(undefined)).statusCode, 400);
  assert.equal((await invalidStudy("does-not-exist")).statusCode, 404);
  assert.equal((await invalidStudy(study.studyId, viewer)).statusCode, 404);
  assert.equal((await db.pool.query("SELECT COUNT(*)::int AS n FROM report_run WHERE idempotency_key LIKE 'invalid-study-%'")).rows[0].n, 0);
  const [first, again] = await Promise.all([submit(), submit()]);
  assert.equal(first.statusCode, 200, first.body);
  assert.equal(again.statusCode, 200, again.body);
  const runId = first.json().run.id as string;
  assert.equal(again.json().run.id, runId);
  assert.equal((await submit("Modified request")).statusCode, 409);

  async function awaitState(id: string, expected: string, headers = owner) {
    for (let attempt = 0; attempt < 200; attempt++) {
      const run = (await app.inject({ url: `/v1/reports/runs/${id}`, headers })).json().run;
      if (run.state === expected) return run;
      assert.ok(!["failed", "needs_action", "ready", "canceled"].includes(run.state), JSON.stringify(run));
      await delay(30);
    }
    assert.fail(`Did not reach ${expected}`);
  }
  const finished = await awaitState(runId, "ready");
  assert.equal((await db.pool.query('SELECT expires_at::text FROM report_explore_study WHERE study_id=$1', [study.studyId])).rows[0].expires_at, 'infinity',
    'an independent report retains its exact research snapshot without creating a project');
  assert.equal(finished.projectId, null);
  const reportPath = `/v1/reports/${finished.reportId}`;
  const detail = await app.inject({ url: reportPath, headers: owner });
  assert.equal(detail.statusCode, 200, detail.body);
  assert.equal(detail.json().report.scopes[0].analyzedCount, 1);
  const studyBriefPath = "/v1/research/brief/study/"+study.studyId;
  const studyBrief = await app.inject({url:studyBriefPath,headers:owner});
  assert.equal(studyBrief.statusCode,200,studyBrief.body);
  assert.match(studyBrief.json().text,/2026-01-01/);
  assert.equal((await app.inject({url:studyBriefPath,headers:viewer})).statusCode,404);
  const reportBrief = await app.inject({url:"/v1/research/brief/report/"+finished.reportId,headers:owner});
  assert.equal(reportBrief.statusCode,200,reportBrief.body);
  assert.equal(reportBrief.json().references.length,detail.json().report.evidence.length);
  const runsBrief = await app.inject({url:"/v1/research/recent-runs",headers:owner});
  assert.ok(runsBrief.json().runs.some((r:{reportId:string})=>r.reportId===finished.reportId));
  const reportPoints = detail.json().report.sections.flatMap((section: ReportSectionData) => section.charts.flatMap((chart) => chart.pointEvidence?.filter(Boolean) ?? []));
  assert.ok(reportPoints.length > 0, 'new reports retain exact point membership references, beyond representative citations');
  for (const point of reportPoints.slice(0, 4)) {
    const selectedPoint = await app.inject({ method: 'POST', url: '/v1/explore/evidence', headers: owner,
      payload: { studyId: point.studyId, evidenceId: point.evidenceId, limit: 25 } });
    assert.equal(selectedPoint.statusCode, 200, selectedPoint.body);
    assert.equal(selectedPoint.json().total, point.total);
  }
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
  const projectDetail = await app.inject({ url: `/v1/projects/${saved.json().projectId}`, headers: owner });
  assert.equal(projectDetail.statusCode, 200, projectDetail.body);
  assert.equal(projectDetail.json().study_snapshot.analyzedCount, study.sourceProfile.analyzedDocuments);
  assert.equal(projectDetail.json().study_snapshot.studyId, study.studyId);
  const projectList = await app.inject({ url: "/v1/projects", headers: owner });
  assert.deepEqual(projectList.json().projects.find((project: { id: string }) => project.id === saved.json().projectId).study_snapshot,
    projectDetail.json().study_snapshot);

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
  const assetInput = { kind: "evidence", studyId: study.studyId, evidenceId: ref, documentId: originalEvidence.json().items[0].document_id };
  const asset = await app.inject({ method: "POST", url: "/v1/workspace/assets", headers: owner, payload: assetInput });
  assert.equal(asset.statusCode, 200, asset.body);
  assert.equal((await app.inject({ method: "POST", url: "/v1/workspace/assets", headers: owner, payload: assetInput })).json().id, asset.json().id);
  const finding = await app.inject({ method: "POST", url: "/v1/workspace/assets", headers: owner,
    payload: { kind: "finding", studyId: study.studyId, evidenceId: ref, intersectEvidenceIds: [ref] } });
  assert.equal(finding.statusCode, 200, finding.body);
  assert.equal((await app.inject({ url: "/v1/workspace/assets", headers: owner })).json().assets.length, 2);
  const firstAssetPage = (await app.inject({ url: '/v1/workspace/assets?limit=1', headers: owner })).json();
  assert.equal(firstAssetPage.assets.length, 1);
  assert.equal(firstAssetPage.hasMore, true);
  const secondAssetPage = (await app.inject({ url: '/v1/workspace/assets?limit=1&offset=1', headers: owner })).json();
  assert.equal(secondAssetPage.hasMore, false);
  assert.notEqual(firstAssetPage.assets[0].id, secondAssetPage.assets[0].id);
  const evidenceFavorites = (await app.inject({ url: '/v1/workspace/assets?kind=evidence', headers: owner })).json();
  assert.deepEqual(evidenceFavorites.assets.map((entry: { id: string }) => entry.id), [asset.json().id]);
  assert.deepEqual((await app.inject({ url: "/v1/workspace/assets", headers: viewer })).json().assets, []);
  const fabricated = await app.inject({ method: "POST", url: "/v1/workspace/assets", headers: owner,
    payload: { ...assetInput, documentId: "fabricated-document" } });
  assert.equal(fabricated.statusCode, 404, fabricated.body);
  const unknownIntersection = await app.inject({ method: "POST", url: "/v1/explore/evidence", headers: owner,
    payload: { studyId: study.studyId, evidenceId: ref, intersectEvidenceIds: ["unknown"] } });
  assert.equal(unknownIntersection.statusCode, 404, unknownIntersection.body);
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
  assert.equal(multiDetail.analyzedCount, null);
  assert.equal(multiDetail.scopeCount, 2);
  assert.equal(multiDone.stepProgress.analyzedScopeCount, 2);
  assert.equal(multiDone.stepProgress.analyzedDocuments, null);
  assert.equal(multiDone.stepProgress.evidenceCount, multiDetail.evidence.length);
  assert.match(multiDetail.summary, /个案/);
  assert.doesNotMatch(multiDetail.summary, /n=0|0\.0%/);
  assert.match(multiDetail.sampleSummary, /0.*1/);
  assert.ok(multiDetail.evidence.length);
  assert.ok(multiDetail.evidence.every((entry: { scopeId: string }) => entry.scopeId === "S2"));
  assert.deepEqual(multiDetail.scopes.map((scope: { rootStudyId: string; requestedWindow: unknown }) =>
    [scope.rootStudyId, scope.requestedWindow]), [[multiStudy.studyId, { from, to }], [multiStudy.studyId, { from, to }]]);
  assert.ok(multiDetail.subtitle.includes(multiDetail.scopes[0].sourceLabel));
  assert.ok(multiDetail.subtitle.includes(multiDetail.scopes[1].sourceLabel));
  assert.equal(new Set(multiDetail.sections.map((section: { moduleId: string }) => section.moduleId)).size, multiDetail.sections.length);
  const overview = multiDetail.sections.find((section: { moduleId: string }) => section.moduleId === "scope_overview");
  assert.deepEqual(overview.scopeBreakdown.map((group: { scopeId: string }) => group.scopeId), ["S1", "S2"]);
  assert.equal(overview.scopeBreakdown[0].metricIds.length, 0);
  assert.ok(multiDetail.sections.filter((s: { id: string }) => s.id !== "scope_overview")
    .every((s: {scopeBreakdown?: {scopeId: string}[]}) => !s.scopeBreakdown?.some(group => group.scopeId === "S1")),
    'empty S1 belongs in coverage only, never in the metric breakdown of a populated chapter');
  const html = await app.inject({ url: `/v1/reports/${multiDone.reportId}/export`, headers: owner });
  assert.equal(html.statusCode, 200, html.body);
  assert.match(html.body, /2026-01-01/);
  assert.ok(html.body.includes(multiDetail.scopes[0].sourceLabel) && html.body.includes(multiDetail.scopes[1].sourceLabel));
  const noMatch = await app.inject({ method: 'POST', url: '/v1/reports/runs', headers: owner, payload: {
    template: 'commerce', title: 'No material', topic: 'nothingmatchesthisword', from, to, platforms: ['x'],
    primarySource: 'platforms', skipLlm: true, useModelTerms: false, detailLevel: 'compact',
  } });
  assert.equal(noMatch.statusCode, 200, noMatch.body);
  const emptyId = noMatch.json().run.id;
  const emptyRun = await awaitState(emptyId, 'needs_action');
  assert.equal(emptyRun.errorCode, 'research_no_usable_material');
  assert.equal(emptyRun.reportId, null);
  assert.equal(emptyRun.stepProgress.analyzedDocuments, 0);
  assert.equal(emptyRun.recoveryDraft.input.topic, 'nothingmatchesthisword');
  assert.deepEqual(emptyRun.recoveryDraft.input.platforms, ['x']);
  assert.equal(emptyRun.recoveryDraft.input.toDate, new Date(Date.parse(to) - 1).toISOString().slice(0, 10));
  assert.equal(emptyRun.recoveryDraft.input.collectionActions, undefined);
  assert.equal(emptyRun.recoveryDraft.input.tracking, undefined);
  assert.equal((await app.inject({ url: '/v1/reports/runs/' + emptyId, headers: viewer })).statusCode, 404);
  assert.equal((await app.inject({ method: 'POST', url: '/v1/reports/runs/' + emptyId + '/action', headers: owner,
    payload: { action: 'continue_with_partial' } })).statusCode, 409);
  const discovery = await app.inject({ method: "POST", url: "/v1/research/resources/discover", headers: owner,
    payload: { topic: "Headphones", template: "commerce", platforms: ["web", "x"], from, to } });
  assert.equal(discovery.statusCode, 200, discovery.body);
  const [webCoverage, xCoverage] = discovery.json().platforms;
  assert.equal(webCoverage.state, "empty", discovery.json().pgChannel.note);
  assert.equal(xCoverage.state, "qualitative");
  assert.ok(xCoverage.onlineMatches > 0 && xCoverage.activeOnlineDays > 0 && xCoverage.latest >= from);
  assert.deepEqual(xCoverage.suggestedSearches, [{ role: "core", query: "Headphones" }]);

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
  const viewerRef = evidenceId(viewerStudy.panels)!;
  const viewerAsset = await app.inject({ method: "POST", url: "/v1/workspace/assets", headers: viewer,
    payload: { kind: "finding", studyId: viewerStudy.studyId, evidenceId: viewerRef } });
  assert.equal(viewerAsset.statusCode, 200, viewerAsset.body);
  const viewerProgressPath = `/v1/reports/runs/${viewerReport.id}`;
  assert.equal((await app.inject({ url: viewerProgressPath, headers: viewer })).json().run.dataAccess, 'available');
  const cachedDraft = await app.inject({ method: 'POST', url: '/v1/reports/drafts', headers: viewer,
    payload: { template: 'commerce', title: 'Private draft conditions', input: { topic: 'Headphones' },
      discovery: { cachedExcerpt: 'Previously authorized source text', matchedCount: 1 } } });
  assert.equal(cachedDraft.statusCode, 200, cachedDraft.body);
  assert.equal(cachedDraft.json().draft.discovery, null, 'cached previews require a fresh authorized discovery');
  const storedDraftId = cachedDraft.json().draft.id;
  await setViewerSources([]);
  const revokedProgress = (await app.inject({ url: viewerProgressPath, headers: viewer })).json().run;
  assert.equal(revokedProgress.dataAccess, 'revoked');
  assert.deepEqual(revokedProgress.stepProgress, {});
  assert.deepEqual(revokedProgress.llmUsage, {});
  const revokedRuns = (await app.inject({ url: '/v1/reports/runs', headers: viewer })).json().runs;
  assert.equal(revokedRuns.find((run: { id: string }) => run.id === viewerReport.id).dataAccess, 'revoked');
  const revokedReplay = await submit('Viewer research', viewer, { idempotencyKey: 'v3-viewer', reuseStudyId: viewerStudy.studyId });
  assert.equal(revokedReplay.statusCode, 200, revokedReplay.body);
  assert.deepEqual(revokedReplay.json().run.stepProgress, {});
  const revokedAction = await app.inject({ method: 'POST', url: `${viewerProgressPath}/action`, headers: viewer, payload: { action: 'retry_writing' } });
  assert.deepEqual(revokedAction.json().run.stepProgress, {});
  const restoredDrafts = (await app.inject({ url: '/v1/reports/drafts', headers: viewer })).json().drafts;
  assert.equal(restoredDrafts.find((draft: { id: string }) => draft.id === storedDraftId).discovery, null);
  assert.equal((await db.pool.query('SELECT discovery_json FROM report_draft WHERE id=$1', [storedDraftId])).rows[0].discovery_json.cachedExcerpt,
    'Previously authorized source text', 'privacy protection must not rewrite the stored draft');
  const revokedPendingId = randomUUID();
  await db.pool.query(`INSERT INTO report_run(id,owner_user_id,template,title,scope_hash,plan_json,state,step_progress_json)
    SELECT $1::uuid,id,'commerce','Private paused task',($1::uuid)::text,$2,'needs_action','{"analyzedDocuments":13}'
    FROM app_user WHERE email=$3`, [revokedPendingId, { template: 'commerce', title: 'Private paused task', topic: 'Headphones',
    primarySource: 'explore_study', reuseStudyId: viewerStudy.studyId, skipLlm: true }, viewerEmail]);
  assert.equal((await app.inject({ method: 'POST', url: `/v1/reports/runs/${revokedPendingId}/action`, headers: viewer,
    payload: { action: 'retry_analysis' } })).statusCode, 403);
  const revokeCancel = await app.inject({ method: 'POST', url: `/v1/reports/runs/${revokedPendingId}/action`, headers: viewer, payload: { action: 'cancel' } });
  assert.equal(revokeCancel.statusCode, 200);
  await awaitState(revokedPendingId, 'canceled', viewer);
  const revokedAssets = (await app.inject({ url: "/v1/workspace/assets", headers: viewer })).json();
  assert.deepEqual(revokedAssets.assets, []);
  assert.equal(revokedAssets.unavailable, 1);
  const revokedSearch = (await app.inject({ url: '/v1/workspace/assets?q=Headphones', headers: viewer })).json();
  assert.deepEqual(revokedSearch.assets, []);
  assert.equal(revokedSearch.unavailable, 0);
  assert.equal(revokedSearch.hasMore, false);
  assert.equal((await app.inject({ url: viewerStudyPath, headers: viewer })).statusCode, 403);
  assert.equal((await app.inject({ url: viewerReportPath, headers: viewer })).statusCode, 403);
  const viewerEvidenceId = evidenceId(viewerStudy.panels);
  assert.ok(viewerEvidenceId);
  assert.equal((await app.inject({ method: "POST", url: "/v1/explore/evidence", headers: viewer,
    payload: { studyId: viewerStudy.studyId, evidenceId: viewerEvidenceId } })).statusCode, 403);
  const summaryRequest = (studyId: string, id: string) => app.inject({
    method: "POST", url: "/v1/explore/evidence/summary", headers: viewer,
    payload: { studyId, evidenceId: id, language: "en" },
  });
  assert.equal((await summaryRequest(viewerStudy.studyId, viewerEvidenceId)).statusCode, 403);
  assert.equal((await summaryRequest(study.studyId, viewerEvidenceId)).statusCode, 404);
  const deniedLibrary = await app.inject({ url: "/v1/reports", headers: viewer });
  assert.equal(deniedLibrary.statusCode, 200, deniedLibrary.body);
  assert.deepEqual(deniedLibrary.json().reports, []);
  await setViewerSources([firstSource]);
  assert.equal((await app.inject({ url: viewerProgressPath, headers: viewer })).json().run.dataAccess, 'available');
  assert.equal((await app.inject({ url: viewerStudyPath, headers: viewer })).statusCode, 200);
  assert.equal((await app.inject({ url: viewerReportPath, headers: viewer })).statusCode, 200);
  const unavailableSummary = await summaryRequest(viewerStudy.studyId, viewerEvidenceId);
  assert.equal(unavailableSummary.statusCode, 200, unavailableSummary.body);
  assert.equal(unavailableSummary.json().state, "unavailable");
  assert.equal(unavailableSummary.json().sampled, 0, 'an unconfigured model has not summarized any source records');
  assert.deepEqual(unavailableSummary.json().sources, []);
  assert.deepEqual(unavailableSummary.json().points, []);
  assert.equal(unavailableSummary.json().context, undefined);

  const selected = { enabled: true, confirmed: true, platform: "x", targetType: "keyword", targetValue: "Headphones isolation", limit: 10 };
  const outOfScope = await submit("Wrong platform", owner, { idempotencyKey: "v3-collection-wrong-platform",
    collectionAction: { ...selected, platform: "reddit" } });
  assert.equal(outOfScope.statusCode, 200, outOfScope.body);
  assert.equal((await awaitState(outOfScope.json().run.id, "needs_action")).errorCode, "collection_outside_research_scope");
  assert.equal(await count("source_collection_job"), initialJobs);

  const requestCollection = () => submit("Collected material in a single report", owner,
    { idempotencyKey: "v3-collection-confirmed", collectionAction: selected });
  const [collected, duplicate] = await Promise.all([requestCollection(), requestCollection()]);
  assert.equal(collected.statusCode, 200, collected.body);
  assert.equal(duplicate.statusCode, 200, duplicate.body);
  assert.equal(collected.json().run.id, duplicate.json().run.id);
  const collectionRunId = collected.json().run.id;
  for (let attempt = 0; await count("source_collection_job") === initialJobs && attempt < 100; attempt++) await delay(30);
  assert.equal(await count("source_collection_job"), initialJobs + 1);
  assert.equal(await workOnce(db.pool, [provider]), true);
  const collectedRun = await awaitState(collectionRunId, "ready");
  assert.deepEqual(executedQueries, ["Headphones isolation"]);
  const collectedReport = (await app.inject({ url: `/v1/reports/${collectedRun.reportId}`, headers: owner })).json().report;
  assert.ok(collectedReport.scopes[0].analyzedCount > study.sourceProfile.analyzedDocuments);
  assert.ok(collectedReport.evidence.some((entry: { url?: string }) => entry.url?.endsWith("/555000005")));
  const collectedAgain = await requestCollection();
  assert.equal(collectedAgain.statusCode, 200, collectedAgain.body);
  assert.equal(collectedAgain.json().run.reportId, collectedRun.reportId);
  assert.deepEqual((await app.inject({ url: reportPath, headers: owner })).json(), detail.json());

  assert.equal((await computeNextRunAt(db.pool, "daily", undefined, "America/New_York", new Date("2026-03-07T13:00:00Z"))).toISOString(),
    "2026-03-08T12:00:00.000Z");
  assert.equal((await computeNextRunAt(db.pool, "monthly", undefined, "Asia/Shanghai", new Date("2026-01-31T01:30:00Z"))).toISOString(),
    "2026-02-28T01:30:00.000Z");
  const scheduledProjectId = trackingDone.projectId;
  const schedulePath = `/v1/reports/schedules/${trackingRun.id}`;
  const toggleSchedule = (enabled: boolean) => app.inject({ method: "PATCH", url: schedulePath, headers: owner, payload: { enabled } });
  assert.equal((await toggleSchedule(false)).json().schedule.enabled, false);
  assert.equal((await toggleSchedule(true)).json().schedule.enabled, true);
  const { rows: [scheduled] } = await db.pool.query<ReportScheduleRow>(
    "UPDATE report_schedule SET next_run_at=$2 WHERE id=$1 RETURNING *", [trackingRun.id, to]);
  const analysisApp = Fastify();
  t.after(() => analysisApp.close());
  let expansionCalls = 0;
  const archiveRuntime = await registerArchiveAnalysisModule(analysisApp, db.pool, {
    studyStore: createPgExploreStudyStore(db.pool),
    expandResearchTerms: async () => { expansionCalls++; return { model: "translated-alias-fixture", aliases: ["Headphones"], related: [] }; },
  });
  const userId = (await db.pool.query("SELECT id FROM app_user WHERE email=$1", [email])).rows[0].id;
  const researchActor = { userId, email, role: "owner" as const, clientKind: "browser" as const, sessionId: randomUUID(), scopes: [], allowedSourceIds: null };
  const translated = await archiveRuntime.runExplore(researchActor, { query: "长途会议耳机", sourceMode: "x_api", from, to, limit: 25, useModelTerms: true });
  assert.ok(translated.sourceProfile.analyzedDocuments > 0, "retrieved English aliases must pass the same core admission as discovery");
  assert.ok(translated.retrieval?.coreTerms.includes("Headphones"));
  const translatedDiscovery = await discoverResearchResources(db.pool, researchActor, { topic: "长途会议耳机", platforms: ["x"], from, to, useModelTerms: true }, archiveRuntime);
  assert.equal(translatedDiscovery.pgChannel.matchedContentCount, translated.sourceProfile.rawDocuments);
  const callsBeforeExact = expansionCalls;
  const exactChinese = await archiveRuntime.runExplore(researchActor, { query: "长途会议耳机", sourceMode: "x_api", from, to, limit: 25, retrievalWidth: "exact", useModelTerms: true });
  assert.equal(exactChinese.sourceProfile.analyzedDocuments, 0);
  assert.equal(expansionCalls, callsBeforeExact);
  const reviewedPlan = { aliases: ['Headphones'], related: [], exclusions: [] };
  const reviewed = await archiveRuntime.runExplore(researchActor, { query: '长途会议耳机', sourceMode: 'x_api', from, to, limit: 25,
    useModelTerms: true, retrievalPlan: reviewedPlan });
  assert.ok(reviewed.sourceProfile.analyzedDocuments > 0);
  const reviewedDiscovery = await discoverResearchResources(db.pool, researchActor, { topic: '长途会议耳机', platforms: ['x'], from, to,
    useModelTerms: true, retrievalPlan: reviewedPlan }, archiveRuntime);
  assert.equal(reviewedDiscovery.pgChannel.matchedContentCount, reviewed.sourceProfile.rawDocuments);
  const excludedPlan = { ...reviewedPlan, exclusions: ['Headphones'] };
  const excluded = await archiveRuntime.runExplore(researchActor, { query: '长途会议耳机', sourceMode: 'x_api', from, to, limit: 25,
    useModelTerms: true, retrievalPlan: excludedPlan });
  const excludedDiscovery = await discoverResearchResources(db.pool, researchActor, { topic: '长途会议耳机', platforms: ['x'], from, to,
    useModelTerms: true, retrievalPlan: excludedPlan }, archiveRuntime);
  assert.equal(excluded.sourceProfile.analyzedDocuments, 0);
  assert.equal(excludedDiscovery.pgChannel.matchedContentCount, 0, 'edited plans must isolate the discovery cache');
  const removedAlias = await archiveRuntime.runExplore(researchActor, { query: '长途会议耳机', sourceMode: 'x_api', from, to, limit: 25,
    useModelTerms: true, retrievalPlan: { ...reviewedPlan, aliases: [] } });
  assert.equal(removedAlias.sourceProfile.analyzedDocuments, 0);
  assert.equal(expansionCalls, callsBeforeExact, 'reviewed plans must not request or reintroduce deleted model proposals');
  const runDeps = { pool: db.pool, archiveRuntime };
  const [period, samePeriod] = await Promise.all([triggerReportScheduleOnce(runDeps, scheduled), triggerReportScheduleOnce(runDeps, scheduled)]);
  assert.equal(period.runId, samePeriod.runId);
  const { rows: [slot] } = await db.pool.query(
    "SELECT plan_json, schedule_slot FROM report_run WHERE id=$1", [period.runId]);
  assert.equal(slot.plan_json.from, "2026-01-25T00:00:00.000Z");
  assert.equal(slot.plan_json.to, to);
  assert.equal(slot.schedule_slot, `${trackingRun.id}:${to}`);
  assert.ok(period.runId);
  const periodicReport = await awaitState(period.runId, "ready");
  assert.notEqual(periodicReport.reportId, trackingDone.reportId);

  const createPlan = (config: Record<string, unknown>) => app.inject({ method: "POST", url: "/v1/reports/schedules", headers: owner,
    payload: { name: `Tracking ${config.kind}`, template: "commerce", projectId: scheduledProjectId, cadence: "weekly", config } });
  const commonPlan = { primarySource: "platforms", topic: "Headphones", platforms: ["x"], skipLlm: true, windowMode: "period" };
  const unsafePlan = await createPlan({ ...commonPlan, kind: "collection", collectionAction: { ...selected, confirmed: false } });
  assert.equal(unsafePlan.statusCode, 422);
  const newAnalysis = await createPlan({ ...commonPlan, kind: "analysis" });
  const newCollection = await createPlan({ ...commonPlan, kind: "collection", collectionAction: selected });
  assert.equal(newAnalysis.statusCode, 200, newAnalysis.body);
  assert.equal(newCollection.statusCode, 200, newCollection.body);
  const scheduleAtSlot = async (id: string) => (await db.pool.query<ReportScheduleRow>(
    "UPDATE report_schedule SET next_run_at=$2 WHERE id=$1 RETURNING *", [id, to])).rows[0];
  const reportsBeforeSeparatePlans = await count("report_document");
  const jobsBeforeSeparatePlans = await count("source_collection_job");
  const analysisPlan = await scheduleAtSlot(newAnalysis.json().schedule.id);
  const analysisPeriod = await triggerReportScheduleOnce(runDeps, analysisPlan);
  assert.ok(analysisPeriod.runId);
  const analysisOnly = await awaitState(analysisPeriod.runId, "ready");
  assert.equal(analysisOnly.reportId, null);
  assert.equal(await count("source_collection_job"), jobsBeforeSeparatePlans);
  const refreshedProject = (await app.inject({ url: `/v1/projects/${scheduledProjectId}`, headers: owner })).json();
  assert.ok(refreshedProject.study_snapshot.analyzedCount > 0);
  const collectionPlan = await scheduleAtSlot(newCollection.json().schedule.id);
  const collectPeriod = await triggerReportScheduleOnce({ ...runDeps, providers: [provider] }, collectionPlan);
  assert.ok(collectPeriod.runId);
  for (let attempt = 0; await count("source_collection_job") === jobsBeforeSeparatePlans && attempt < 100; attempt++) await delay(30);
  assert.equal(await count("source_collection_job"), jobsBeforeSeparatePlans + 1);
  assert.equal(await workOnce(db.pool, [provider]), true);
  assert.equal((await awaitState(collectPeriod.runId, "ready")).reportId, null);
  assert.equal(await count("report_document"), reportsBeforeSeparatePlans);
  assert.deepEqual(executedQueries, ["Headphones isolation", "Headphones isolation"]);
  for (const id of [analysisPlan.id, collectionPlan.id]) {
    const paused = await app.inject({ method: "PATCH", url: `/v1/reports/schedules/${id}`, headers: owner, payload: { enabled: false } });
    assert.equal(paused.json().schedule.enabled, false);
    assert.equal((await triggerReportScheduleOnce(runDeps, await scheduleAtSlot(id))).status, "skipped");
    const resumed = await app.inject({ method: "PATCH", url: `/v1/reports/schedules/${id}`, headers: owner, payload: { enabled: true } });
    assert.equal(resumed.json().schedule.enabled, true);
  }
  for (const [mode, scheduleAt, fromWindow] of [
    ["rolling", "2026-02-02T00:00:00.000Z", "2026-01-29T00:00:00.000Z"], ["cumulative", "2026-02-03T00:00:00.000Z", from],
  ] as const) {
    const { rows: [windowPlan] } = await db.pool.query<ReportScheduleRow>(
      "UPDATE report_schedule SET next_run_at=$2,window_hours=96,config_json=config_json||$3::jsonb WHERE id=$1 RETURNING *",
      [analysisPlan.id, scheduleAt, { windowMode: mode, windowStart: from }],
    );
    const triggered = await triggerReportScheduleOnce(runDeps, windowPlan);
    assert.ok(triggered.runId);
    const result = await awaitState(triggered.runId, "ready");
    assert.equal(result.reportId, null);
    const { rows: [calculated] } = await db.pool.query("SELECT plan_json FROM report_run WHERE id=$1", [triggered.runId]);
    assert.equal(calculated.plan_json.to, scheduleAt);
    assert.equal(calculated.plan_json.from, fromWindow);
  }
  const trackedProject = (await app.inject({ url: `/v1/projects/${scheduledProjectId}`, headers: owner })).json();
  const deleted = await app.inject({ method: "DELETE", headers: owner, url: `/v1/projects/${scheduledProjectId}?revision=${trackedProject.revision}` });
  assert.equal(deleted.statusCode, 200, deleted.body);
  const afterDelete = (await db.pool.query("SELECT project_id,enabled,last_status FROM report_schedule WHERE id=$1", [trackingRun.id])).rows[0];
  assert.deepEqual(afterDelete, { project_id: null, enabled: false, last_status: "project_removed" });
  const survivingPlans = await db.pool.query("SELECT id FROM report_schedule WHERE id=ANY($1::uuid[]) AND enabled",
    [[trackingRun.id, newAnalysis.json().schedule.id, newCollection.json().schedule.id]]);
  assert.equal(survivingPlans.rows.length, 0);
  assert.equal((await toggleSchedule(true)).statusCode, 409);
  const removedPlan = await app.inject({ method: "DELETE", url: `/v1/reports/schedules/${analysisPlan.id}`, headers: owner });
  assert.equal(removedPlan.statusCode, 200, removedPlan.body);
  assert.equal((await db.pool.query("SELECT id FROM report_schedule WHERE id=$1", [analysisPlan.id])).rowCount, 0);
  assert.equal((await app.inject({ url: `/v1/reports/${trackingDone.reportId}`, headers: owner })).statusCode, 200);
  const keptReport = (await app.inject({ url: `/v1/reports/${trackingDone.reportId}`, headers: owner })).json().report;
  const keptPoint = keptReport.sections.flatMap((section: ReportSectionData) => section.charts.flatMap((chart) => chart.pointEvidence?.filter(Boolean) ?? []))[0];
  assert.ok(keptPoint, 'the deleted-project report fixture must contain a real point to exercise this boundary');
  if (keptPoint) {
    const keptEvidence = await app.inject({ method: 'POST', url: '/v1/explore/evidence', headers: owner,
      payload: { studyId: keptPoint.studyId, evidenceId: keptPoint.evidenceId, limit: 25 } });
    assert.equal(keptEvidence.statusCode, 200, 'deleting a project must not break the retained independent report point');
    assert.equal(keptEvidence.json().total, keptPoint.total);
  }

  const jobsBeforeCancel = await count("source_collection_job");
  const willCancel = await submit("Cancel queued collection", owner, { idempotencyKey: "v3-collection-cancel", collectionAction: selected });
  assert.equal(willCancel.statusCode, 200, willCancel.body);
  const cancelRunId = willCancel.json().run.id;
  for (let attempt = 0; await count("source_collection_job") === jobsBeforeCancel && attempt < 100; attempt++) await delay(30);
  const cancel = await app.inject({ method: "POST", url: `/v1/reports/runs/${cancelRunId}/action`, headers: owner, payload: { action: "cancel" } });
  assert.equal(cancel.statusCode, 200, cancel.body);
  assert.equal((await awaitState(cancelRunId, "canceled")).reportId, null);
  const { rows: [canceledJob] } = await db.pool.query(
    "SELECT j.status,j.request_count FROM source_collection_job j JOIN report_run r ON j.id::text=r.step_progress_json->>'collectionJobId' WHERE r.id=$1",
    [cancelRunId],
  );
  assert.deepEqual(canceledJob, { status: "cancelled", request_count: 0 });
  assert.deepEqual(executedQueries, ["Headphones isolation", "Headphones isolation"]);

  const { rows: [lateJob] } = await db.pool.query<{ id: string; finished_at: Date }>(
    "SELECT id,finished_at FROM source_collection_job WHERE id=$1", [collectedRun.stepProgress.collectionJobId],
  );
  const recoveryRunId = randomUUID();
  await db.pool.query(
    `INSERT INTO report_run(id,owner_user_id,template,title,scope_hash,plan_json,state,step_progress_json)
     SELECT $1::uuid, id, 'commerce', 'Recover expired collection', ($1::uuid)::text, $2::jsonb, 'collecting', $3::jsonb
     FROM app_user WHERE email=$4`,
    [recoveryRunId, { template: "commerce", title: "Recover expired collection", topic: study.query, skipLlm: true,
      primarySource: "explore_study", reuseStudyId: study.studyId, collectionAction: selected },
    { collectionJobId: lateJob.id, collectionDeadline: lateJob.finished_at.getTime() - 1 }, email],
  );
  const jobsBeforeRecovery = await count("source_collection_job");
  assert.equal(await recoverInterruptedReportRuns(runDeps), 1);
  const recovered = await awaitState(recoveryRunId, "ready");
  assert.equal(recovered.stepProgress.collectionStatus, "timeout");
  assert.equal(await count("source_collection_job"), jobsBeforeRecovery);
  const recoveredReport = (await app.inject({ url: `/v1/reports/${recovered.reportId}`, headers: owner })).json().report;
  assert.equal(recoveredReport.scopes[0].analyzedCount, study.sourceProfile.analyzedDocuments);
  assert.ok(!recoveredReport.evidence.some((entry: { url?: string }) => entry.url?.endsWith("/555000005")));

  // Resume an actual saved analysis snapshot. Only external model responses are a controlled fixture.
  const originalReport = detail.json().report as { scopes: ReportScopeSummary[]; sections: ReportSectionData[]; evidence: ReportEvidenceItem[] };
  const dataSections = originalReport.sections.filter((section) => !['executive_summary', 'business_actions', 'sources_appendix'].includes(section.id)
    && (section.state === 'ready' || section.state === 'exploratory')).slice(0, 2);
  assert.equal(dataSections.length, 2);
  const kept = buildPureDataNarrative(dataSections[0], 'zh');
  const model = Fastify();
  t.after(() => model.close());
  let fault: 'none' | 'cancel' | 'revoke' = 'none';
  let writingRunId = '';
  const requestedSections: string[] = [];
  let heldSection: string | undefined;
  let releaseModel: (() => void) | undefined;
  let modelGate: Promise<void> | undefined;
  model.post('/chat/completions', async (request) => {
    const body = request.body as { messages: Array<{ content: string }> };
    const packet = body.messages[1].content;
    const reviewing = body.messages[0].content.includes('strict research claim reviewer');
    requestedSections.push(reviewing ? 'review' : packet.startsWith('{') ? JSON.parse(packet).section?.sectionId ?? 'synthesis' : 'synthesis');
    if (!reviewing && heldSection && (requestedSections.at(-1) === heldSection
      || heldSection === 'business_actions' && JSON.parse(packet).instruction?.includes('业务启示与后续行动建议'))) await modelGate;
    if (fault === 'cancel') await db.pool.query('UPDATE report_run SET cancel_requested=true WHERE id=$1', [writingRunId]);
    if (fault === 'revoke') await db.pool.query("UPDATE app_user SET status='disabled' WHERE id=$1", [userId]);
    return { id: 'local-lifecycle-fixture', choices: [{ message: { content: reviewing ? JSON.stringify({ summarySupported: true, supportedFindings: [] }) : fault === 'none'
      ? JSON.stringify({ summary: '当前范围已完成统计，解释仅限本次授权样本。', findings: [], limitations: [] }) : JSON.stringify({ summary: '', findings: [] }) } }],
      usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 } };
  });
  const modelAddress = await model.listen({ host: '127.0.0.1', port: 0 });
  const changedEnv = { REPORT_LLM_BASE_URL: modelAddress, REPORT_LLM_API_KEY: 'isolated-local-fixture',
    REPORT_LLM_MODEL: 'lifecycle-fixture', REPORT_LLM_MAX_CONCURRENCY: '1' };
  const previousEnv = Object.fromEntries(Object.keys(changedEnv).map((key) => [key, process.env[key]]));
  Object.assign(process.env, changedEnv);
  try {
    const insertWritingRun = async (progress: object, checkpoint = { [dataSections[0].id]: kept }, usage: object = {}, sections = dataSections) => {
      const id = randomUUID();
      await db.pool.query(`INSERT INTO report_run(id,owner_user_id,template,title,scope_hash,plan_json,state,snapshot_json,narrative_checkpoint_json,data_version,step_progress_json,llm_usage_json)
        VALUES($1::uuid,$2,'commerce','Writing recovery',($1::uuid)::text,$3,'writing',$4,$5,$6,$7,$8)`,
      [id, userId, { template: 'commerce', title: 'Writing recovery', topic: study.query, primarySource: 'explore_study', reuseStudyId: study.studyId },
        { scopes: originalReport.scopes, sections, evidence: originalReport.evidence }, checkpoint, study.dataVersion, progress, usage]);
      return id;
    };
    // A missing marker on an older writing run is also ambiguous. Neither case may auto-bill again.
    for (const legacy of [false, true]) {
      const progress = legacy ? {} : { modelAttempt: { pending: [dataSections[1].id] } };
      const id = await insertWritingRun(progress);
      requestedSections.length = 0;
      assert.equal(await recoverInterruptedReportRuns(runDeps), 1);
      const paused = await awaitState(id, 'needs_action');
      assert.equal(paused.errorCode, 'llm_outcome_unconfirmed');
      assert.equal(paused.llmUsage.hasUnknownUsage, true);
      assert.deepEqual(requestedSections, []);
      await assert.rejects(handleReportRunAction(runDeps, researchActor, id, { action: 'retry_writing' }), /llm_previous_request_unconfirmed/);
      await handleReportRunAction(runDeps, researchActor, id, { action: 'deliver_pure_data' });
      await awaitState(id, 'ready');
      assert.deepEqual(requestedSections, [], 'pure-data delivery must not issue a model request');
    }
    // An acknowledged retry retains prior receipts and the unknown cost flag, while reusing completed chapters.
    const oldCall = { sectionId: dataSections[0].id, requestId: 'previous-paid-request', model: 'lifecycle-fixture',
      promptTokens: 7, completionTokens: 3, totalTokens: 10, latencyMs: 1, status: 'ok', repaired: false, externalCalls: 1 };
    const retryId = await insertWritingRun({ modelAttempt: { pending: [dataSections[1].id] }, modelSectionStatus: { [dataSections[0].id]: 'ok' } },
      undefined, { calls: [oldCall], hasUnknownUsage: true });
    await executeReportRun(runDeps, retryId, { recovery: true });
    requestedSections.length = 0;
    await handleReportRunAction(runDeps, researchActor, retryId, { action: 'retry_writing', acknowledgeUnknownUsage: true });
    const retried = await awaitState(retryId, 'ready');
    assert.equal(requestedSections.includes(dataSections[0].id), false);
    assert.equal(retried.llmUsage.calls[0].requestId, oldCall.requestId);
    assert.equal(retried.llmUsage.hasUnknownUsage, true);
    assert.equal(retried.llmUsage.hasUnconfirmedOutcome, false);
    assert.ok(retried.llmUsage.totalTokens >= 10);

    // Persist one completed parallel chapter while another external response is still in flight.
    process.env.REPORT_LLM_MAX_CONCURRENCY = '2';
    const parallelId = await insertWritingRun({ modelAttempt: { pending: [] } }, {});
    heldSection = dataSections[1].id;
    modelGate = new Promise<void>((resolve) => { releaseModel = resolve; });
    const inFlight = executeReportRun(runDeps, parallelId, { retryFrom: 'writing' });
    try {
      let durable;
      for (let attempt = 0; attempt < 200; attempt++) {
        durable = (await db.pool.query('SELECT narrative_checkpoint_json,step_progress_json,llm_usage_json FROM report_run WHERE id=$1', [parallelId])).rows[0];
        if (durable.narrative_checkpoint_json?.[dataSections[0].id]) break;
        await delay(20);
      }
      assert.ok(durable?.narrative_checkpoint_json?.[dataSections[0].id]);
      assert.deepEqual(durable.step_progress_json.modelAttempt.pending, [dataSections[1].id]);
      assert.equal(durable.llm_usage_json.calls[0].sectionId, dataSections[0].id);
      const crashId = await insertWritingRun(durable.step_progress_json, durable.narrative_checkpoint_json, durable.llm_usage_json);
      const before = requestedSections.length;
      await executeReportRun(runDeps, crashId, { recovery: true });
      assert.equal((await app.inject({ url: `/v1/reports/runs/${crashId}`, headers: owner })).json().run.state, 'needs_action');
      assert.equal(requestedSections.length, before, 'recovery of a persisted in-flight marker must not resend');
      await handleReportRunAction(runDeps, researchActor, crashId, { action: 'deliver_pure_data' });
      await awaitState(crashId, 'ready');
    } finally {
      releaseModel?.();
      await inFlight;
      heldSection = undefined;
      process.env.REPORT_LLM_MAX_CONCURRENCY = '1';
    }
    // Summary completion is durable independently of a still-running actions request.
    const synthesisSections = [...dataSections, ...originalReport.sections.filter((section) => ['executive_summary', 'business_actions'].includes(section.id))];
    assert.equal(synthesisSections.length, dataSections.length + 2);
    const completedData = Object.fromEntries(dataSections.map((section) => [section.id, buildPureDataNarrative(section, 'zh')]));
    const synthesisId = await insertWritingRun({ modelAttempt: { pending: [] } }, completedData,
      { calls: dataSections.map((section) => ({ ...oldCall, sectionId: section.id, status: 'ok' })) }, synthesisSections);
    heldSection = 'business_actions';
    modelGate = new Promise<void>((resolve) => { releaseModel = resolve; });
    const synthesisFlight = executeReportRun(runDeps, synthesisId, { retryFrom: 'writing' });
    let synthesisCrashId = '';
    try {
      let durable;
      for (let attempt = 0; attempt < 200; attempt++) {
        durable = (await db.pool.query('SELECT narrative_checkpoint_json,step_progress_json,llm_usage_json FROM report_run WHERE id=$1', [synthesisId])).rows[0];
        if (durable.narrative_checkpoint_json?.executive_summary) break;
        await delay(20);
      }
      assert.ok(durable?.narrative_checkpoint_json?.executive_summary);
      assert.equal(durable.narrative_checkpoint_json.business_actions, undefined);
      assert.deepEqual(durable.step_progress_json.modelAttempt.pending, ['business_actions']);
      assert.equal(durable.llm_usage_json.calls.filter((call: { sectionId: string }) => call.sectionId === 'executive_summary').length, 1);
      synthesisCrashId = await insertWritingRun(durable.step_progress_json, durable.narrative_checkpoint_json, durable.llm_usage_json, synthesisSections);
      const before = requestedSections.length;
      await executeReportRun(runDeps, synthesisCrashId, { recovery: true });
      assert.equal((await app.inject({ url: `/v1/reports/runs/${synthesisCrashId}`, headers: owner })).json().run.state, 'needs_action');
      assert.equal(requestedSections.length, before);
    } finally {
      releaseModel?.();
      await synthesisFlight;
      heldSection = undefined;
    }
    requestedSections.length = 0;
    await handleReportRunAction(runDeps, researchActor, synthesisCrashId, { action: 'retry_writing', acknowledgeUnknownUsage: true });
    const resumedSynthesis = await awaitState(synthesisCrashId, 'ready');
    assert.equal(requestedSections.filter((id) => id === 'synthesis').length, 1, 'only actions are sent after explicit confirmation; summary is reused');
    assert.equal(resumedSynthesis.llmUsage.calls.filter((call: { sectionId: string }) => call.sectionId === 'executive_summary').length, 1);

    for (const scenario of ['none', 'cancel', 'revoke'] as const) {
      fault = scenario;
      writingRunId = randomUUID();
      requestedSections.length = 0;
      const beforeReports = await count('report_document');
      await db.pool.query(`INSERT INTO report_run(id,owner_user_id,template,title,scope_hash,plan_json,state,snapshot_json,narrative_checkpoint_json,data_version)
        VALUES($1::uuid,$2,'commerce','Resume checkpoint',($1::uuid)::text,$3,'writing',$4,$5,$6)`,
        [writingRunId, userId, { template: 'commerce', title: 'Resume checkpoint', topic: study.query, primarySource: 'explore_study', reuseStudyId: study.studyId },
          { scopes: originalReport.scopes, sections: dataSections, evidence: originalReport.evidence }, { [dataSections[0].id]: kept }, study.dataVersion]);
      await executeReportRun(runDeps, writingRunId, { retryFrom: 'writing' });
      const { rows: [after] } = await db.pool.query('SELECT state,report_id,narrative_checkpoint_json FROM report_run WHERE id=$1', [writingRunId]);
      assert.deepEqual(after.narrative_checkpoint_json[dataSections[0].id], kept);
      assert.equal(requestedSections.filter((id) => id === dataSections[0].id).length, 0, 'completed chapter must not be sent again');
      if (scenario === 'none') {
        assert.equal(after.state, 'ready');
        assert.equal(await count('report_document'), beforeReports + 1);
        assert.equal(requestedSections.filter((id) => id === dataSections[1].id).length, 1);
        assert.equal(requestedSections.filter((id) => id === 'synthesis').length, 1, 'unselected actions must not incur a model request');
        assert.equal(requestedSections.filter((id) => id === 'review').length, 2);
        await executeReportRun(runDeps, writingRunId);
        assert.equal(await count('report_document'), beforeReports + 1);
      } else {
        assert.equal(after.state, scenario === 'cancel' ? 'canceled' : 'failed');
        assert.equal(after.report_id, null);
        assert.equal(await count('report_document'), beforeReports);
        assert.deepEqual(requestedSections, [dataSections[1].id], 'cancel/revoke must prevent repair and synthesis requests');
      }
      await db.pool.query("UPDATE app_user SET status='active' WHERE id=$1", [userId]);
    }
  } finally {
    await db.pool.query("UPDATE app_user SET status='active' WHERE id=$1", [userId]);
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }

  const planItems = [
    { id: 'core-plan', role: 'core', action: { ...selected, targetValue: 'Headphones core supplement' } },
    { id: 'related-plan', role: 'related', action: { ...selected, targetValue: 'Meeting ear comfort' } },
    { id: 'refused-plan', role: 'related', action: { ...selected, targetValue: 'Never dispatch this query', enabled: false, confirmed: false } },
  ];
  const beforePlanJobs = await count('source_collection_job');
  const beforePlanCalls = executedQueries.length;
  const multiRequest = () => submit('Selected core and related supplements', owner, { idempotencyKey: 'v3-multiple-collection', collectionActions: planItems });
  const [multiPlanReply, multiPlanDuplicate] = await Promise.all([multiRequest(), multiRequest()]);
  assert.equal(multiPlanReply.statusCode, 200, multiPlanReply.body);
  assert.equal(multiPlanReply.json().run.id, multiPlanDuplicate.json().run.id);
  const multiPlanId = multiPlanReply.json().run.id;
  for (let attempt = 0; await count('source_collection_job') < beforePlanJobs + 2 && attempt < 200; attempt++) await delay(30);
  assert.equal(await count('source_collection_job'), beforePlanJobs + 2);
  assert.equal(await workOnce(db.pool, [provider]), true);
  assert.equal(await workOnce(db.pool, [provider]), true);
  const completedPlan = await awaitState(multiPlanId, 'ready');
  assert.equal(completedPlan.stepProgress.collectionItems.length, 2);
  assert.ok(completedPlan.stepProgress.collectionItems.every((item: { status: string }) => item.status === 'succeeded'));
  assert.deepEqual(executedQueries.slice(beforePlanCalls).sort(), ['Headphones core supplement', 'Meeting ear comfort'].sort());
  assert.equal((await multiRequest()).json().run.reportId, completedPlan.reportId);
  assert.equal(await count('source_collection_job'), beforePlanJobs + 2);
  const planReport = (await app.inject({ url: `/v1/reports/${completedPlan.reportId}`, headers: owner })).json().report;
  const planStudy = (await db.pool.query('SELECT request_json,response_json,study_id FROM report_explore_study WHERE study_id=$1', [planReport.scopes[0].studyId])).rows[0];
  assert.equal(planStudy.request_json.supplementalMaterial.length, 2);
  const storedInput = await createPgExploreStudyStore(db.pool).loadInputForOwner!(planStudy.study_id, userId);
  assert.ok(storedInput?.docs.some((document) => document.source_document_id === '555000008'), 'related collection must reach the analysis input even without the original term');
  assert.ok(!planReport.evidence.some((entry: { url?: string }) => entry.url?.endsWith('/555000008')), 'related-only material must not inflate fallback core metrics');
  const unconfirmedMulti = await submit('Unconfirmed multiple collection', owner, { idempotencyKey: 'v3-multiple-unconfirmed',
    collectionActions: [{ ...planItems[0], action: { ...selected, confirmed: false } }] });
  assert.equal(unconfirmedMulti.statusCode, 422);
  assert.equal(await count('source_collection_job'), beforePlanJobs + 2);
  const recoveredPlanId = randomUUID();
  const planProgress = structuredClone(completedPlan.stepProgress);
  const planFirstFinished = (await db.pool.query('SELECT finished_at FROM source_collection_job WHERE id=$1', [planProgress.collectionItems[0].jobId])).rows[0].finished_at as Date;
  planProgress.collectionDeadline = planFirstFinished.getTime();
  // The second receipt deliberately arrives after the saved plan cutoff.
  await db.pool.query('UPDATE source_collection_job SET finished_at=$2 WHERE id=$1', [planProgress.collectionItems[1].jobId, new Date(planFirstFinished.getTime() + 1000)]);
  await db.pool.query(`INSERT INTO report_run(id,owner_user_id,template,title,scope_hash,plan_json,state,step_progress_json)
    VALUES($1::uuid,$2,'commerce','Recovered multi-item plan',($1::uuid)::text,$3,'collecting',$4)`, [recoveredPlanId, userId,
    { template: 'commerce', title: 'Recovered multi-item plan', topic: study.query, primarySource: 'explore_study', reuseStudyId: study.studyId,
      skipLlm: true, collectionActions: planItems }, planProgress]);
  assert.equal(await recoverInterruptedReportRuns(runDeps), 1);
  const resumedPlan = await awaitState(recoveredPlanId, 'ready');
  assert.equal(resumedPlan.stepProgress.collectionStatus, 'timeout');
  assert.equal(resumedPlan.stepProgress.collectionItems[0].status, 'succeeded');
  assert.equal(resumedPlan.stepProgress.collectionItems[1].status, 'timeout');
  assert.equal(resumedPlan.stepProgress.collectionBatchIds.length, 1);
  assert.equal(await count('source_collection_job'), beforePlanJobs + 2, 'recovery only reads existing jobs');
  assert.equal(executedQueries.length, beforePlanCalls + 2, 'recovery never restarts paid dispatch');
  const canceledMulti = await submit('Cancel all selected items', owner, { idempotencyKey: 'v3-multiple-cancel', collectionActions: planItems });
  assert.equal(canceledMulti.statusCode, 200, canceledMulti.body);
  const canceledMultiId = canceledMulti.json().run.id;
  for (let attempt = 0; await count('source_collection_job') < beforePlanJobs + 4 && attempt < 200; attempt++) await delay(30);
  await app.inject({ method: 'POST', url: `/v1/reports/runs/${canceledMultiId}/action`, headers: owner, payload: { action: 'cancel' } });
  const canceledMultiRun = await awaitState(canceledMultiId, 'canceled');
  assert.equal(canceledMultiRun.reportId, null);
  const cancelledJobs = await db.pool.query('SELECT status,request_count FROM source_collection_job WHERE id=ANY($1::uuid[])', [canceledMultiRun.stepProgress.collectionItems.map((item: { jobId: string }) => item.jobId)]);
  assert.equal(cancelledJobs.rowCount, 2);
  assert.ok(cancelledJobs.rows.every((job) => job.status === 'cancelled' && job.request_count === 0));
  assert.equal(executedQueries.length, beforePlanCalls + 2);

  const viewerBEmail = 'viewer-b@v3.test';
  assert.equal((await app.inject({ method: 'POST', url: '/v1/auth/register', headers: { origin }, payload: { email: viewerBEmail, password } })).statusCode, 200);
  const viewerB = await login(viewerBEmail);
  const sharedSourceId = collectedRun.stepProgress.collectionSourceId;
  await setViewerSources([sharedSourceId]);
  await db.pool.query('UPDATE app_user SET quota_override=$2 WHERE email=$1', [viewerBEmail, { allowedSourceIds: [sharedSourceId] }]);
  const discoverShared = (headers: typeof owner) => app.inject({ method: 'POST', url: '/v1/research/resources/discover', headers,
    payload: { topic: 'Headphones', platforms: ['x'], sourceIds: [sharedSourceId], batchIds: [collectedRun.stepProgress.collectionBatchId], from, to } });
  for (const headers of [viewer, viewerB]) {
    const found = await discoverShared(headers);
    assert.equal(found.statusCode, 200, found.body);
    assert.equal(found.json().pgChannel.matchedContentCount, 1);
  }
  // Admin MFA itself is covered by access tests; this fixture establishes a stepped-up local session.
  await db.pool.query('UPDATE app_session SET mfa_verified_at=now(),mfa_step_up_at=now() WHERE user_id=$1', [userId]);
  const privateBatch = await app.inject({ method: 'PATCH', url: `/v1/batches/${collectedRun.stepProgress.collectionBatchId}/visibility`, headers: owner, payload: { visibility: 'private' } });
  assert.equal(privateBatch.statusCode, 200, privateBatch.body);
  for (const headers of [viewer, viewerB]) {
    const hidden = await discoverShared(headers);
    assert.equal(hidden.json().pgChannel.matchedContentCount, 0, 'same request must recheck batch visibility rather than serve its previous cached result');
    assert.deepEqual(hidden.json().pgChannel.samples, []);
  }
  assert.equal((await app.inject({ method: 'PATCH', url: `/v1/batches/${collectedRun.stepProgress.collectionBatchId}/visibility`, headers: owner,
    payload: { visibility: 'shared' } })).statusCode, 200);
  for (const headers of [viewer, viewerB]) assert.equal((await discoverShared(headers)).json().pgChannel.matchedContentCount, 1);
  await setViewerSources([firstSource]);

  const { rows: [versionedContent] } = await db.pool.query<{ id: string; platform_id: string }>(
    `SELECT c.id,cs.platform_id FROM content c CROSS JOIN collection_source cs
     WHERE c.external_id='555000001' AND cs.id=$1`, [firstSource]);
  const versionCount = async () => Number((await db.pool.query(
    'SELECT count(*)::int AS n FROM report_explore_input_document WHERE content_id=$1', [versionedContent.id])).rows[0].n);
  assert.equal(await versionCount(), 1, 'unchanged source input is shared across study namespaces and purposes');
  const updateAt = new Date().toISOString();
  const changed = batchItem(firstSource, { platform: 'x', kind: 'post', externalId: '555000001', title: 'Headphones for meetings',
    text: 'Headphones UPDATED SOURCE VERSION after the saved research.', url: 'https://x.com/i/status/555000001',
    publishedAt: from, fetchedAt: updateAt,
    platformDetails: { platform: 'x', conversationId: '555000001', isReply: false, isRepost: false, isQuote: false, sensitive: false } });
  changed.observation = { ...changed.observation, provider: 'twitterapis', sourceObservedAt: null, fetchedAt: updateAt,
    metrics: { 'x.likes': 11, 'x.replies': 2 } };
  await transaction(db.pool, (client) => commitContentBatch(client, { id: firstSource, platformId: versionedContent.platform_id,
    platform: 'x', provider: 'twitterapis', contentKinds: ['post'] }, prepareContentBatch([changed]), updateAt));
  for (let i = 0; i < 18; i++) {
    const current = await app.inject({ method: 'POST', url: '/v1/explore/analyze', headers: owner,
      payload: { sourceMode: 'x_api', query: 'Headphones', purpose: `Frozen version eviction ${i}`, from, to, limit: 25 } });
    assert.equal(current.statusCode, 200, current.body);
  }
  assert.equal(await versionCount(), 2, 'a changed source input adds one version, never one full copy per study');
  const frozenEvidence = await readEvidence();
  assert.equal(frozenEvidence.statusCode, 200, frozenEvidence.body);
  assert.deepEqual(frozenEvidence.json(), originalEvidence.json(), 'replay must restore the original text, fields, ordering and membership');
  assert.equal((await app.inject({ url: reportPath, headers: owner })).body, detail.body);
  await setViewerSources([]);
  assert.equal((await app.inject({ method: 'POST', url: '/v1/explore/evidence', headers: viewer,
    payload: { studyId: viewerStudy.studyId, evidenceId: viewerEvidenceId } })).statusCode, 403, 'frozen input must not bypass current grants');
  const beforeRegeneration = { reports: await count('report_document'), studies: await count('report_explore_study'),
    jobs: await count('source_collection_job'), providerCalls: executedQueries.length };
  const parentHash = async () => (await db.pool.query('SELECT md5(scope_json::text||sections_json::text||evidence_json::text) hash FROM report_document WHERE id=$1', [finished.reportId])).rows[0].hash;
  const originalHash = await parentHash();
  const redo = (headers = owner, sectionId = 'discussion_trend') => app.inject({ method: 'POST', url: `/v1/reports/runs/${runId}/action`, headers,
    payload: { action: 'regenerate_section', sectionId } });
  assert.equal((await redo(viewer)).statusCode, 404, 'another user cannot regenerate a private report');
  assert.equal((await app.inject({ method: 'POST', url: `/v1/reports/runs/${viewerReport.id}/action`, headers: viewer,
    payload: { action: 'regenerate_section', sectionId: 'discussion_trend' } })).statusCode, 403, 'own completed report cannot bypass revoked sources');
  const previousUsage = (await db.pool.query('SELECT llm_usage_json FROM report_run WHERE id=$1', [runId])).rows[0].llm_usage_json;
  await db.pool.query("UPDATE report_run SET llm_usage_json=jsonb_set(llm_usage_json,'{hasUnknownUsage}','true') WHERE id=$1", [runId]);
  assert.equal((await redo()).statusCode, 409, 'completed pure-data delivery does not authorize replay of an unconfirmed model outcome');
  await db.pool.query('UPDATE report_run SET llm_usage_json=$2::jsonb WHERE id=$1', [runId, JSON.stringify(previousUsage)]);
  assert.equal((await redo(owner, 'not-a-real-section')).statusCode, 400);
  const [redoFirst, redoDuplicate] = await Promise.all([redo(), redo()]);
  assert.equal(redoFirst.statusCode, 200, redoFirst.body); assert.equal(redoDuplicate.statusCode, 200, redoDuplicate.body);
  const childId = redoFirst.json().run.id; assert.notEqual(childId, runId); assert.equal(childId, redoDuplicate.json().run.id);
  const childRun = await awaitState(childId, 'ready'); assert.notEqual(childRun.reportId, finished.reportId);
  const childReport = (await app.inject({ url: `/v1/reports/${childRun.reportId}`, headers: owner })).json().report;
  assert.equal(childReport.reportVersion, 2); assert.equal(childReport.provenance.parentReportId, finished.reportId);
  assert.equal(childReport.provenance.regeneratedSectionId, 'discussion_trend');
  assert.equal(await parentHash(), originalHash, 'explicit rewriting creates a new report and preserves the old snapshot');
  assert.equal(await count('report_document'), beforeRegeneration.reports + 1);
  assert.equal(await count('report_explore_study'), beforeRegeneration.studies); assert.equal(await count('source_collection_job'), beforeRegeneration.jobs);
  assert.equal(executedQueries.length, beforeRegeneration.providerCalls);
  assert.equal((await redo()).json().run.id, childId, 'repeated original action returns its one existing child');
  // A historical independent report may reference a still-live project without
  // an association FK. Only actual deletion may label it "project deleted".
  await db.pool.query("UPDATE report_document SET scope_json=jsonb_set(scope_json,'{scopes,0,projectId}',to_jsonb($2::text)) WHERE id=$1",
    [finished.reportId, saved.json().projectId]);
  assert.equal((await app.inject({ url: reportPath, headers: owner })).json().report.projectDeleted, false);
  await db.pool.query('DELETE FROM monitor_project WHERE id=$1', [saved.json().projectId]);
  assert.equal((await app.inject({ url: reportPath, headers: owner })).json().report.projectDeleted, true);
  assert.equal((await app.inject({ url: `${reportPath}/export`, headers: owner })).statusCode, 200, 'legacy retained report still reads after FK-only project deletion');
});
