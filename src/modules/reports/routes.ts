import {registerResearch} from "../research/service";
import type { FastifyInstance } from "fastify";
import type { TypeBoxTypeProvider } from "@fastify/type-provider-typebox";
import type { Pool } from "pg";
import { Type } from "@sinclair/typebox";
import { ParamsId, Id } from "../../../packages/contracts/src/common";
import {
  ReportDraftUpsertInput,
  ReportListQuery,
  ReportRunActionInput,
  ReportRunCreateInput,
  ReportScheduleCreateInput,
  ScheduledAiFilters,
  ReportScheduleCadence,
  ReportSchedulePatchInput,
  ResourceDiscoverRequest,
} from "../../../packages/contracts/src/reports";
import type { ContentProvider } from "../../connectors/shared/content-provider.interface";
import { fail } from "../../shared/errors";
import type { ArchiveRuntimeFacade } from "../archive-analysis/index";
import { assertBrowserExportAllowed } from "../collection/index";
import { discoverResearchResources } from "./discovery";
import { renderStandaloneReportHtml } from "./html-export";
import { sharedModelBudget, readModelBudget } from './token-budget';
import { probeReportLlm, readReportLlmConfig, type ReportLlmCredentialResolver } from "./llm";
import {
  handleReportRunAction,
  startOrReuseReportRun,
  triggerReportScheduleOnce,
  type ReportOrchestratorDeps,
} from "./orchestrator";
import {
  validateScheduleConfig,
  createSchedule,
  computeNextRunAt,
  deleteDraft,
  deleteReportForActor,
  deleteSchedule,
  getReportForActor,
  getRunForActor,
  listDrafts,
  listReportPage,
  listRuns,
  listSchedules,
  formatSchedule,
  updateSchedule,
  upsertDraft,
  type ReportScheduleRow,
} from "./sql";
import { aiBulletin } from "./ai-bulletin";
import { schedulerHealth, scheduleWindow } from "./schedule-clock";
import { reportMail, authorizeReportMail, revokeReportMail } from "./report-mail";
import { REPORT_MODULE_CATALOG } from "./types";

export async function registerReportsRoutes(
  app: FastifyInstance,
  deps: {
    pool: Pool;
    archiveRuntime?: ArchiveRuntimeFacade;
    providers?: ContentProvider[];
    resolveReportLlm?: ReportLlmCredentialResolver;
  },
) {
  const api = app.withTypeProvider<TypeBoxTypeProvider>();
  const { pool, archiveRuntime, providers, resolveReportLlm } = deps;
  const orchDeps: ReportOrchestratorDeps = {
    pool,
    archiveRuntime,
    providers,
    resolveReportLlm,
    logError: (err, msg) => app.log.error({ err }, msg),
  };

  const read = { auth: { access: "authenticated", browserOnly: true } } as const;
  const write = { auth: { access: "viewer_write", browserOnly: true } } as const;

  registerResearch(app,orchDeps);
  // 1. Unified Resource Discovery (Read-only, zero side effects)
  api.post(
    "/v1/research/resources/discover",
    { config: read, schema: { body: ResourceDiscoverRequest } },
    async (request) => discoverResearchResources(pool, request.actor!, request.body, archiveRuntime),
  );

  // 2. Module Catalog & LLM readiness status (non-secret)
  api.get("/v1/reports/modules", { config: read }, async () => {
    const cfg = readReportLlmConfig(await resolveReportLlm?.());
    return {
      modules: REPORT_MODULE_CATALOG,
      llm: {
        configured: cfg.enabled,
        model: cfg.enabled ? cfg.model : null,
        source: cfg.source,
        disabled: cfg.source === "disabled",
      },
    };
  });

  api.get("/v1/reports/llm/probe", { config: { auth: { access: "admin", browserOnly: true } } }, async () => {
    const override = await resolveReportLlm?.();
    return probeReportLlm({ override, budget:sharedModelBudget(pool,{purpose:"probe"}) });
  });
  api.get("/v1/reports/llm/budget", {config:{auth:{access:"admin",browserOnly:true}}}, async (_request,reply)=>{
    reply.header("Cache-Control","private, no-store");
    const cfg=readReportLlmConfig(await resolveReportLlm?.());
    return readModelBudget(pool,cfg.maxDailyTokens);
  });

  // 3. Drafts
  api.get("/v1/reports/drafts", { config: read, schema: {querystring: Type.Object({id:Type.Optional(Id)})} }, async (request) => ({
    drafts: await listDrafts(pool, request.actor!, request.query.id),
  }));

  api.post(
    "/v1/reports/drafts",
    { config: write, schema: { body: ReportDraftUpsertInput } },
    async (request) => ({ draft: await upsertDraft(pool, request.actor!, request.body) }),
  );

  api.delete(
    "/v1/reports/drafts/:id",
    { config: write, schema: { params: ParamsId } },
    async (request) => deleteDraft(pool, request.actor!, request.params.id),
  );

  // 4. Runs (Async orchestrated research tasks)
  api.get("/v1/reports/runs", { config: read, schema: { querystring: Type.Object({
    projectId: Type.Optional(Id), scheduleId: Type.Optional(Id), limit: Type.Optional(Type.String()),
  }) } }, async (request) => {
    const q = request.query as { projectId?: string; scheduleId?: string; limit?: string };
    const limit = Math.min(100, Math.max(1, Number(q.limit) || 30));
    return { runs: await listRuns(pool, request.actor!, { projectId: q.projectId || undefined, scheduleId: q.scheduleId || undefined, limit }, archiveRuntime) };
  });

  api.post(
    "/v1/reports/runs",
    { config: write, schema: { body: ReportRunCreateInput } },
    async (request) => ({ run: await startOrReuseReportRun(orchDeps, request.actor!, request.body) }),
  );

  api.get(
    "/v1/reports/runs/:id",
    { config: read, schema: { params: ParamsId } },
    async (request) => ({ run: await getRunForActor(pool, request.actor!, request.params.id, archiveRuntime) }),
  );

  api.post(
    "/v1/reports/runs/:id/action",
    { config: write, schema: { params: ParamsId, body: ReportRunActionInput } },
    async (request) => ({ run: await handleReportRunAction(orchDeps, request.actor!, request.params.id, request.body) }),
  );

  // 5. Reports Library, Detail & Standalone HTML Export
  api.get(
    "/v1/reports",
    { config: read, schema: { querystring: ReportListQuery } },
    async (request) => listReportPage(pool, request.actor!, request.query, archiveRuntime),
  );

  api.get(
    "/v1/reports/:id",
    { config: read, schema: { params: ParamsId } },
    async (request) => ({ report: await getReportForActor(pool, request.actor!, request.params.id, archiveRuntime) }),
  );

  api.delete(
    "/v1/reports/:id",
    { config: write, schema: { params: ParamsId } },
    async (request) => deleteReportForActor(pool, request.actor!, request.params.id),
  );

  api.get(
    "/v1/reports/:id/export",
    { config: read, schema: { params: ParamsId } },
    async (request, reply) => {
      const actor = request.actor!;
      await assertBrowserExportAllowed(pool, actor);
      const report = await getReportForActor(pool, actor, request.params.id, archiveRuntime);
      const nonce = (await import("node:crypto")).randomBytes(16).toString("base64");
      const html = renderStandaloneReportHtml(report, { scriptNonce: nonce });
      const safeName = report.title.replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 60) || "siftline_report";
      reply
        .header("Content-Type", "text/html; charset=utf-8")
        .header("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(safeName)}.html`)
        .header("Content-Security-Policy", `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; img-src data:`)
        .send(html);
    },
  );

  api.get("/v1/reports/runs/:id/mail", { config: read, schema: { params: ParamsId } },
    request => reportMail(orchDeps, request.actor!, request.params.id));
  api.post("/v1/reports/runs/:id/mail", { config: write, schema: { params: ParamsId,
    body: Type.Object({confirm: Type.String({pattern: "^[a-f0-9]{64}$"})}, {additionalProperties:false}) } },
    request => reportMail(orchDeps, request.actor!, request.params.id, request.body.confirm));

  // 6. Periodic Report Schedules
  api.post("/v1/reports/schedules/ai-preview", {
    config:read, schema:{body:Type.Object({
      aiFilters:ScheduledAiFilters, topic:Type.String({maxLength:120}),
      from:Type.String({format:"date-time"}), to:Type.String({format:"date-time"}),
    },{additionalProperties:false})},
  }, async request => {
    const {scopes:[scope],evidence} = await aiBulletin(pool,request.body);
    return {count:scope.analyzedCount,note:scope.samplingNote,samples:evidence.slice(0,5)};
  });

  api.get("/v1/reports/schedules/health", {config: read}, () => schedulerHealth(pool));

  api.get("/v1/reports/schedules/watch", {
    config: read, schema: {querystring:Type.Object({planId:Type.Optional(Id)}, {additionalProperties:false})},
  }, async request => {
    const owner = request.actor!.userId;
    const planId = request.query.planId;
    const focus = planId && (await pool.query<ReportScheduleRow>(
      `SELECT s.*,r.delivery_status AS last_delivery FROM report_schedule s
       LEFT JOIN report_run r ON r.id=s.last_run_id AND r.owner_user_id=s.owner_user_id
       WHERE s.owner_user_id=$1 AND s.id=$2`, [owner,planId],
    )).rows[0];
    if (planId && !focus) fail(404,"Report schedule not found");
    // Use server time and the actual deferred execution date across all pages.
    const {rows}=await pool.query<{id:string;name:string;timezone:string;due:Date;retry:boolean;
      late:boolean;waiting:number;running:number}>(
      `WITH active AS (
         SELECT id,name,timezone,greatest(next_run_at,retry_after) AS due,retry_after IS NOT NULL AS retry
         FROM report_schedule WHERE owner_user_id=$1 AND enabled
       )
       SELECT *,due<=now() AS late,count(*) OVER()::int AS running,
         (count(*) FILTER (WHERE due<=now()) OVER())::int AS waiting
       FROM active ORDER BY due,id LIMIT 3`,[owner]);
    return {focus:focus?formatSchedule(focus):null,running:rows[0]?.running??0,waiting:rows[0]?.waiting??0,
      upcoming:rows.map(({id,name,timezone,due,retry,late})=>({id,name,timezone,due,retry,late}))};
  });

  api.post("/v1/reports/schedules/preview", {
    config: read,
    schema: {body: Type.Object({
      scheduleId: Type.Optional(Id),
      windowMode: Type.Optional(Type.String({pattern:"^(fixed|rolling|period|cumulative|recent_days)$"})),
      windowStart: Type.Optional(Type.String({maxLength:64})),
      windowEnd: Type.Optional(Type.String({maxLength:64})),
      windowDays: Type.Optional(Type.Integer({minimum:1,maximum:3650})),
      windowHours: Type.Optional(Type.Integer({minimum:1,maximum:8760})),
      cadence: ReportScheduleCadence,
      timezone: Type.String({minLength:1,maxLength:64}),
      intervalMinutes: Type.Optional(Type.Integer({minimum:1, maximum:43200})),
    }, {additionalProperties:false})},
  }, async request => {
    const {cadence, timezone, intervalMinutes} = request.body;
    if (cadence==="custom_interval" && !intervalMinutes) fail(422,"schedule_interval_required");
    const {scheduleId,windowMode,windowStart,windowEnd,windowHours,windowDays} = request.body;
    validateScheduleConfig({windowMode,windowStart,windowEnd,windowDays});
    const current = scheduleId && (await pool.query<ReportScheduleRow>(
      "SELECT * FROM report_schedule WHERE id=$1 AND owner_user_id=$2", [scheduleId, request.actor!.userId],
    )).rows[0];
    if (scheduleId && !current) fail(404, "Report schedule not found");
    const preserved = !!current && current.enabled && current.timezone===timezone && current.cadence===cadence &&
      (cadence!=="custom_interval" || current.interval_minutes===intervalMinutes);
    const times: Date[] = preserved && current ? [current.next_run_at] : [];
    while(times.length<3) {
      const after = times.at(-1);
      times.push(await computeNextRunAt(pool,cadence,intervalMinutes,timezone,
        after && after.getTime() > Date.now() ? after : new Date()));
    }
    const clock = {cadence, timezone, interval_minutes:intervalMinutes ?? null, window_hours:windowHours ?? 24,
      created_at: current ? current.created_at : new Date(), config_json:{windowMode,windowStart,windowEnd,windowDays}};
    const windows = await Promise.all(times.map(end => scheduleWindow(pool,clock,end)));
    return {times,windows,preserved};
  });
  api.get("/v1/reports/schedules", { config: read, schema: { querystring: Type.Object({
    projectId: Type.Optional(Id),
    q: Type.Optional(Type.String({maxLength:300})),
    status: Type.Optional(Type.String({pattern:"^(all|running|paused|attention|mail)$"})),
    limit: Type.Optional(Type.Integer({minimum:1,maximum:100})),
    offset: Type.Optional(Type.Integer({minimum:0,maximum:2147483647})),
  }) } }, request => listSchedules(pool, request.actor!, request.query));

  api.post("/v1/reports/schedules/:id/mail", { config: write, schema: { params: ParamsId,
    body: Type.Object({runId: Id, confirm: Type.String({pattern: "^[a-f0-9]{64}$"})}, {additionalProperties:false}) } },
    request => authorizeReportMail(orchDeps, request.actor!, request.params.id, request.body.runId, request.body.confirm));
  api.delete("/v1/reports/schedules/:id/mail", { config: write, schema: { params: ParamsId } },
    request => revokeReportMail(pool, request.actor!, request.params.id));

  api.post(
    "/v1/reports/schedules",
    { config: write, schema: { body: ReportScheduleCreateInput } },
    async (request) => ({ schedule: await createSchedule(pool, request.actor!, request.body) }),
  );

  api.patch(
    "/v1/reports/schedules/:id",
    { config: write, schema: { params: ParamsId, body: ReportSchedulePatchInput } },
    async (request) => ({ schedule: await updateSchedule(pool, request.actor!, request.params.id, request.body) }),
  );

  api.delete(
    "/v1/reports/schedules/:id",
    { config: write, schema: { params: ParamsId } },
    async (request) => deleteSchedule(pool, request.actor!, request.params.id),
  );

  api.post(
    "/v1/reports/schedules/:id/trigger",
    { config: write, schema: { params: ParamsId } },
    async (request) => {
      const { rows } = await pool.query<ReportScheduleRow>(
        "SELECT * FROM report_schedule WHERE id = $1 AND owner_user_id = $2",
        [request.params.id, request.actor!.userId],
      );
      if (!rows[0]) fail(404, "Report schedule not found");
      const slot = `${rows[0].id}:manual:${Date.now()}`;
      return triggerReportScheduleOnce(orchDeps, rows[0], slot);
    },
  );
}
