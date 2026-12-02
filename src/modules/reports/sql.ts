import { randomUUID } from "node:crypto";
import { Value } from "@sinclair/typebox/value";
import type { Pool, PoolClient } from "pg";
import type { Actor } from "../../../packages/contracts/src/access";
import { ReportRunCreateInput, summarizeReportScopes, type ReportRunCreateInputType } from "../../../packages/contracts/src/reports";
import type { ExploreAnalyzeRequest, ExploreAnalyzeResponse } from "../../../packages/contracts/src/explore";
import type {
  ReportDraftUpsertInputType,
  ReportListQuery,
  ReportRunStateType,
  ReportScheduleCreateInputType,
  ReportSchedulePatchInputType,
  ReportTemplateType,
} from "../../../packages/contracts/src/reports";
import type { Static } from "@sinclair/typebox";
import { AppError, fail } from "../../shared/errors";
import { transaction } from "../../storage/db";
import { loadStudyInput, saveStudyInput } from './study-inputs';
import { loadAuthorizedBatches } from "../collection/index";
import { projectSources, writeProject } from "../projects/index";
import type { ArchiveRuntimeFacade, ExploreStudyStore, ResearchAccess } from "../archive-analysis/index";
import type {
  ReportEvidenceItem,
  ReportScopeSummary,
  ReportSectionData,
} from "./types";

export interface ReportDraftRow {
  id: string;
  owner_user_id: string;
  revision: number;
  template: ReportTemplateType;
  title: string;
  input_json: Record<string, unknown>;
  discovery_json: Record<string, unknown> | null;
  plan_json: Record<string, unknown> | null;
  sections_json: string[];
  project_id: string | null;
  status: "draft" | "submitted" | "archived";
  created_at: Date;
  updated_at: Date;
}

export interface ReportRunRow {
  id: string;
  owner_user_id: string;
  draft_id: string | null;
  schedule_id: string | null;
  schedule_slot: string | null;
  idempotency_key: string | null;
  template: ReportTemplateType;
  title: string;
  project_id: string | null;
  scope_hash: string;
  data_version: string;
  plan_json: Record<string, unknown>;
  state: ReportRunStateType;
  stage_label: string;
  step_progress_json: Record<string, unknown>;
  snapshot_json: Record<string, unknown> | null;
  narrative_checkpoint_json: Record<string, unknown>;
  llm_usage_json: Record<string, unknown>;
  error_code: string | null;
  error_message: string | null;
  cancel_requested: boolean;
  report_id: string | null;
  started_at: Date | null;
  finished_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface ReportDocumentRow {
  id: string;
  owner_user_id: string;
  project_id: string | null;
  project_deleted: boolean;
  run_id: string | null;
  schedule_id: string | null;
  template: ReportTemplateType;
  schema_version: string;
  report_version: number;
  title: string;
  subtitle: string;
  summary: string;
  visibility: "private" | "shared";
  mode: "llm_verified" | "pure_data" | "partial_llm";
  scope_json: { scopes?: ReportScopeSummary[]; [key: string]: unknown };
  sections_json: ReportSectionData[];
  evidence_json: ReportEvidenceItem[];
  provenance_json: Record<string, unknown>;
  deleted_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface ReportScheduleRow {
  id: string;
  owner_user_id: string;
  project_id: string | null;
  monitor_id: string | null;
  name: string;
  template: ReportTemplateType;
  config_json: Record<string, unknown>;
  cadence: "daily" | "weekly" | "monthly" | "custom_interval";
  interval_minutes: number | null;
  timezone: string;
  window_hours: number;
  enabled: boolean;
  next_run_at: Date;
  last_run_at: Date | null;
  last_run_id: string | null;
  last_status: string | null;
  last_error: string | null;
  max_daily_tokens: number;
  created_at: Date;
  updated_at: Date;
}

// ---------------- Explore Study Store (persisted in report_explore_study) ----------------

async function retainStudyTrees(db: Pool | PoolClient, ownerUserId: string, studyIds: string[]) {
  if (!studyIds.length) return;
  await db.query(`UPDATE report_explore_study SET expires_at='infinity'
    WHERE owner_user_id=$1 AND (study_id=ANY($2::text[]) OR study_id IN (
      SELECT item->'study'->>'studyId' FROM report_explore_study parent,
        jsonb_array_elements(COALESCE(parent.response_json->'platformStudies','[]'::jsonb)) item
      WHERE parent.study_id=ANY($2::text[]) AND parent.owner_user_id=$1
    ))`, [ownerUserId, studyIds]);
}

export function createPgExploreStudyStore(pool: Pool): ExploreStudyStore {
  return {
    async retainStudy(actor, studyId) {
      await retainStudyTrees(pool, actor.userId, [studyId]);
    },
    async saveStudy(entry) {
      return transaction(pool, async (client) => {
        const { rows: [stored] } = await client.query<{ response_json: ExploreAnalyzeResponse }>(
          `INSERT INTO report_explore_study (
           study_id, owner_user_id, project_id, archive_ref_id, source_mode,
           scope_hash, data_version, request_json, response_json, expires_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb, NOW() + INTERVAL '7 days')
         ON CONFLICT (study_id) DO UPDATE SET
           expires_at = GREATEST(report_explore_study.expires_at, EXCLUDED.expires_at)
         WHERE report_explore_study.owner_user_id = EXCLUDED.owner_user_id
         RETURNING response_json`,
          [
            entry.studyId,
            entry.ownerUserId,
            entry.projectId ?? null,
            entry.archiveRefId ?? null,
            entry.sourceMode,
            entry.scopeHash,
            entry.dataVersion,
            JSON.stringify(entry.request),
            JSON.stringify(entry.response),
          ],
        );
        if (!stored) fail(409, "study_identity_conflict");
        if (entry.onlineInput) await saveStudyInput(client, entry.studyId, entry.onlineInput);
        return stored.response_json;
      });
    },
    loadInputForOwner: (studyId, ownerUserId) => loadStudyInput(pool, studyId, ownerUserId),
    async loadStudyForOwner(studyId, ownerUserId) {
      const { rows } = await pool.query<{
        study_id: string;
        project_id: string | null;
        archive_ref_id: string | null;
        source_mode: string;
        scope_hash: string;
        data_version: string;
        request_json: ExploreAnalyzeRequest & { researchAccess?: ResearchAccess };
        response_json: ExploreAnalyzeResponse;
      }>(
        `SELECT study_id, project_id, archive_ref_id, source_mode, scope_hash, data_version, request_json, response_json
         FROM report_explore_study
         WHERE study_id = $1 AND owner_user_id = $2 AND expires_at > NOW()`,
        [studyId, ownerUserId],
      );
      if (!rows[0]) return null;
      return {
        studyId: rows[0].study_id,
        projectId: rows[0].project_id,
        archiveRefId: rows[0].archive_ref_id,
        sourceMode: rows[0].source_mode,
        scopeHash: rows[0].scope_hash,
        dataVersion: rows[0].data_version,
        request: rows[0].request_json,
        response: rows[0].response_json,
      };
    },
    async saveAsProject(actor, studyId, name, existingProjectId) {
      return transaction(pool, async (client) => {
        if (existingProjectId && !(await projectSources(client, actor, existingProjectId)).can_edit) fail(403, "project_not_writable");
        const { rows: [study] } = await client.query<{
          project_id: string | null; request_json: ExploreAnalyzeRequest; response_json: ExploreAnalyzeResponse;
        }>(
          `SELECT project_id, request_json, response_json FROM report_explore_study
           WHERE study_id = $1 AND owner_user_id = $2 AND expires_at > NOW() FOR UPDATE`,
          [studyId, actor.userId],
        );
        if (!study) fail(404, "study_not_found");
        if (existingProjectId && study.project_id && existingProjectId !== study.project_id) fail(409, "study_already_assigned");
        const projectId = existingProjectId ?? study.project_id ?? (await writeProject(client, actor, {
          name,
          datasetMode: "batch",
          visibility: "private",
          originKind: "manual",
          researchGoal: study.request_json.query || null,
        })).id;
        await client.query(
          "UPDATE report_explore_study SET project_id = $2, expires_at = 'infinity' WHERE study_id = $1",
          [studyId, projectId],
        );
        const children = study.response_json.platformStudies?.flatMap(({ study: child }) => child ? [child.studyId] : []);
        if (children?.length) {
          await client.query(
            "UPDATE report_explore_study SET expires_at = 'infinity' WHERE owner_user_id = $1 AND study_id = ANY($2::text[])",
            [actor.userId, children],
          );
        }
        return { projectId };
      });
    },
    async latestProjectStudyId(projectId, ownerUserId) {
      const { rows: [study] } = await pool.query<{ study_id: string }>(
        `SELECT study_id FROM report_explore_study
         WHERE project_id = $1 AND owner_user_id = $2 AND expires_at > NOW()
         ORDER BY created_at DESC, study_id LIMIT 1`, [projectId, ownerUserId],
      );
      return study?.study_id ?? null;
    },
    async latestProjectStudyIds(projectIds, ownerUserId) {
      const { rows } = await pool.query<{ project_id: string; study_id: string }>(
        `SELECT DISTINCT ON (project_id) project_id, study_id FROM report_explore_study
         WHERE project_id = ANY($1::uuid[]) AND owner_user_id = $2 AND expires_at > NOW()
         ORDER BY project_id, created_at DESC, study_id`, [projectIds, ownerUserId],
      );
      return rows;
    },
  };
}

// ---------------- Drafts ----------------

export async function listDrafts(pool: Pool, actor: Actor) {
  const { rows } = await pool.query<ReportDraftRow>(
    `SELECT * FROM report_draft
     WHERE owner_user_id = $1 AND status = 'draft'
     ORDER BY updated_at DESC LIMIT 20`,
    [actor.userId],
  );
  return rows.map(formatDraft);
}

export async function upsertDraft(pool: Pool, actor: Actor, input: ReportDraftUpsertInputType) {
  if (input.id) {
    const { rows } = await pool.query<ReportDraftRow>(
      `UPDATE report_draft
       SET template = $3, title = $4, input_json = $5::jsonb, discovery_json = $6::jsonb,
           plan_json = $7::jsonb, sections_json = $8::jsonb, project_id = $9,
           revision = revision + 1, updated_at = NOW()
       WHERE id = $1 AND owner_user_id = $2
       RETURNING *`,
      [
        input.id,
        actor.userId,
        input.template,
        input.title ?? "",
        JSON.stringify(input.input),
        input.discovery ? JSON.stringify(input.discovery) : null,
        input.plan ? JSON.stringify(input.plan) : null,
        JSON.stringify(input.sections ?? []),
        input.projectId ?? null,
      ],
    );
    if (!rows[0]) fail(404, "Draft not found");
    return formatDraft(rows[0]);
  }
  const { rows } = await pool.query<ReportDraftRow>(
    `INSERT INTO report_draft (id, owner_user_id, template, title, input_json, discovery_json, plan_json, sections_json, project_id)
     VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7::jsonb,$8::jsonb,$9)
     RETURNING *`,
    [
      randomUUID(),
      actor.userId,
      input.template,
      input.title ?? "",
      JSON.stringify(input.input),
      input.discovery ? JSON.stringify(input.discovery) : null,
      input.plan ? JSON.stringify(input.plan) : null,
      JSON.stringify(input.sections ?? []),
      input.projectId ?? null,
    ],
  );
  return formatDraft(rows[0]);
}

export async function deleteDraft(pool: Pool, actor: Actor, id: string) {
  const res = await pool.query("DELETE FROM report_draft WHERE id = $1 AND owner_user_id = $2", [id, actor.userId]);
  if (!res.rowCount) fail(404, "Draft not found");
  return { deleted: true };
}

export function formatDraft(row: ReportDraftRow) {
  return {
    id: row.id,
    revision: row.revision,
    template: row.template,
    title: row.title,
    input: row.input_json,
    // A draft stores conditions, not a durable authorization grant for cached excerpts/counts.
    // Re-run discovery under current permissions when resuming; keep the stored asset unchanged.
    discovery: null,
    plan: row.plan_json,
    sections: row.sections_json,
    projectId: row.project_id,
    status: row.status,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

// ---------------- Runs ----------------

export async function listRuns(pool: Pool, actor: Actor, opts?: { projectId?: string; limit?: number }, archiveRuntime?: ArchiveRuntimeFacade) {
  const { rows } = await pool.query<ReportRunRow>(
    `SELECT * FROM report_run
     WHERE owner_user_id = $1
       AND ($2::uuid IS NULL OR project_id = $2)
     ORDER BY created_at DESC
     LIMIT $3`,
    [actor.userId, opts?.projectId ?? null, opts?.limit ?? 30],
  );
  return Promise.all(rows.map((row) => formatRunForActor(pool, actor, row, archiveRuntime)));
}

export async function getRunForActor(pool: Pool, actor: Actor, runId: string, archiveRuntime?: ArchiveRuntimeFacade) {
  const { rows } = await pool.query<ReportRunRow>(
    "SELECT * FROM report_run WHERE id = $1 AND owner_user_id = $2",
    [runId, actor.userId],
  );
  if (!rows[0]) fail(404, "Research run not found");
  return formatRunForActor(pool, actor, rows[0], archiveRuntime);
}

export async function assertRunAccessReverified(pool: Pool, actor: Actor, row: ReportRunRow, archiveRuntime?: ArchiveRuntimeFacade) {
  if (row.owner_user_id !== actor.userId) fail(403, 'run_forbidden');
  const plan = row.plan_json as unknown as ReportRunCreateInputType;
  const scopes = (row.snapshot_json as { scopes?: ReportScopeSummary[] } | null)?.scopes ?? [];
  if (row.report_id) {
    const report = (await pool.query<ReportDocumentRow>('SELECT * FROM report_document WHERE id=$1', [row.report_id])).rows[0];
    if (report) await assertReportAccessReverified(pool, actor, report, archiveRuntime);
    else if (scopes.length) await assertScopeAccessReverified(pool, actor, scopes, archiveRuntime);
  } else if (scopes.length) await assertScopeAccessReverified(pool, actor, scopes, archiveRuntime);
  const studyId = plan.reuseStudyId ?? (typeof row.step_progress_json?.studyId === 'string' ? row.step_progress_json.studyId : undefined);
  if (!row.report_id && studyId) {
    if (!archiveRuntime) fail(503, 'analysis_runtime_unavailable');
    await archiveRuntime.loadStudy(actor, studyId);
  }
  const collectedSources = Array.isArray(row.step_progress_json?.collectionSourceIds) ? row.step_progress_json.collectionSourceIds as string[]
    : typeof row.step_progress_json?.collectionSourceId === 'string' ? [row.step_progress_json.collectionSourceId] : [];
  if (actor.allowedSourceIds !== null && [...(plan.sourceIds ?? []), ...collectedSources].some((id) => !actor.allowedSourceIds!.includes(id))) fail(403, 'run_source_revoked');
  const batchIds = [...new Set([...(plan.batchIds ?? []), ...(plan.supplementalMaterial?.map((item) => item.batchId) ?? [])])];
  if (batchIds.length && (await loadAuthorizedBatches(pool, actor, batchIds)).length !== batchIds.length) fail(403, 'run_batch_revoked');
  if (row.project_id) await projectSources(pool, actor, row.project_id);
}

export async function formatRunForActor(pool: Pool, actor: Actor, row: ReportRunRow, archiveRuntime?: ArchiveRuntimeFacade) {
  try {
    await assertRunAccessReverified(pool, actor, row, archiveRuntime);
    return { ...formatRun(row), dataAccess: 'available' as const };
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    return { ...formatRun(row), dataAccess: error.statusCode < 500 ? 'revoked' as const : 'unavailable' as const,
      stageLabel: '研究资料当前不可访问；仅保留个人任务状态', stepProgress: {}, llmUsage: {}, dataVersion: '', scopeHash: '',
      errorCode: 'run_data_unavailable', errorMessage: '恢复资料权限后可重新查看。' };
  }
}

export function formatRun(row: ReportRunRow) {
  return {
    id: row.id,
    draftId: row.draft_id,
    scheduleId: row.schedule_id,
    scheduleSlot: row.schedule_slot,
    template: row.template,
    title: row.title,
    projectId: row.project_id,
    scopeHash: row.scope_hash,
    dataVersion: row.data_version,
    state: row.state,
    stageLabel: row.stage_label,
    stepProgress: row.step_progress_json,
    llmUsage: row.llm_usage_json,
    errorCode: row.error_code,
    errorMessage: row.error_message,
    cancelRequested: row.cancel_requested,
    reportId: row.report_id,
    startedAt: row.started_at ? row.started_at.toISOString() : null,
    finishedAt: row.finished_at ? row.finished_at.toISOString() : null,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

// ---------------- Reports & Access Re-verification ----------------

export async function assertReportAccessReverified(
  pool: Pool,
  actor: Actor,
  row: ReportDocumentRow,
  archiveRuntime?: ArchiveRuntimeFacade,
): Promise<void> {
  // Default private: only owner can read/export personal reports (Admin/Owner do not bypass personal report privacy)
  if (row.owner_user_id !== actor.userId) {
    fail(403, "report_forbidden");
  }
  await assertScopeAccessReverified(pool, actor, row.scope_json?.scopes ?? [], archiveRuntime);
}

async function assertScopeAccessReverified(pool: Pool, actor: Actor, scopes: ReportScopeSummary[], archiveRuntime?: ArchiveRuntimeFacade) {
  for (const scope of scopes) {
    if (scope.researchAccess) {
      if (!archiveRuntime) fail(503, "analysis_runtime_unavailable");
      await archiveRuntime.reverifyResearchAccess(actor, scope.researchAccess);
    }
    if (actor.allowedSourceIds !== null && scope.sourceIds?.some((id) => !actor.allowedSourceIds?.includes(id))) {
      fail(403, "report_source_revoked");
    }
    if (scope.sourceKind === "archive" && archiveRuntime) {
      const st = await archiveRuntime.checkStatus(actor);
      if (st.state === "archive_forbidden") {
        fail(403, "report_source_revoked");
      }
    }
    if (scope.batchIds?.length) {
      const authBatches = await loadAuthorizedBatches(pool, actor, scope.batchIds);
      if (authBatches.length < scope.batchIds.length) {
        fail(403, "report_source_revoked");
      }
    }
    if (scope.projectId) {
      try {
        await projectSources(pool, actor, scope.projectId);
      } catch {
        // If project was deleted, check if row.project_id is NULL (ON DELETE SET NULL); if project still exists but access was revoked -> 403!
        const exists = await pool.query("SELECT 1 FROM monitor_project WHERE id = $1", [scope.projectId]);
        if (exists.rowCount) {
          fail(403, "report_source_revoked");
        }
      }
    }
  }
}

export async function listReports(pool: Pool, actor: Actor, query: Static<typeof ReportListQuery>, archiveRuntime?: ArchiveRuntimeFacade) {
  const searchPattern = query.search?.trim() ? `%${query.search.trim().toLowerCase()}%` : null;
  const { rows } = await pool.query<ReportDocumentRow>(
    `SELECT *, ${deletedProjectExpression} AS project_deleted FROM report_document
     WHERE owner_user_id = $1
       AND deleted_at IS NULL
       AND ($2::text IS NULL OR template = $2)
       AND ($3::uuid IS NULL OR project_id = $3)
       AND ($4::text IS NULL OR LOWER(title) LIKE $4 OR LOWER(summary) LIKE $4)
     ORDER BY created_at DESC
     LIMIT $5`,
    [actor.userId, query.template ?? null, query.projectId ?? null, searchPattern, query.limit ?? 50],
  );
  const summaries = await Promise.all(rows.map(async (row) => {
    try {
      await assertReportAccessReverified(pool, actor, row, archiveRuntime);
      return formatReportSummary(row);
    } catch (error) {
      if (error instanceof AppError && error.statusCode === 403) return null;
      throw error;
    }
  }));
  return summaries.filter((summary) => summary !== null);
}

export async function getReportForActor(
  pool: Pool,
  actor: Actor,
  reportId: string,
  archiveRuntime?: ArchiveRuntimeFacade,
) {
  const { rows } = await pool.query<ReportDocumentRow>(
    `SELECT *, ${deletedProjectExpression} AS project_deleted FROM report_document WHERE id = $1 AND deleted_at IS NULL`,
    [reportId],
  );
  if (!rows[0]) fail(404, "Report not found");
  await assertReportAccessReverified(pool, actor, rows[0], archiveRuntime);
  return formatReportDetail(rows[0]);
}

export async function deleteReportForActor(pool: Pool, actor: Actor, reportId: string) {
  const res = await pool.query(
    "UPDATE report_document SET deleted_at = NOW(), updated_at = NOW() WHERE id = $1 AND owner_user_id = $2 AND deleted_at IS NULL",
    [reportId, actor.userId],
  );
  if (!res.rowCount) fail(404, "Report not found");
  return { deleted: true };
}

const deletedProjectExpression = `(project_deleted OR (project_id IS NULL AND EXISTS (
  SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(scope_json->'scopes')='array' THEN scope_json->'scopes' ELSE '[]'::jsonb END) AS scope
  WHERE NULLIF(scope->>'projectId','') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM monitor_project project WHERE project.id::text=scope->>'projectId')
)))`;

export function formatReportSummary(row: ReportDocumentRow) {
  const scopes = row.scope_json?.scopes ?? [];
  const coverage = summarizeReportScopes(scopes);
  return {
    id: row.id,
    projectId: row.project_id,
    projectDeleted: row.project_deleted,
    runId: row.run_id,
    scheduleId: row.schedule_id,
    template: row.template,
    schemaVersion: row.schema_version,
    reportVersion: row.report_version,
    title: row.title,
    subtitle: row.subtitle,
    summary: row.summary,
    visibility: row.visibility,
    mode: row.mode,
    sectionCount: Array.isArray(row.sections_json) ? row.sections_json.length : 0,
    evidenceCount: Array.isArray(row.evidence_json) ? row.evidence_json.length : 0,
    primarySourceLabel: coverage.sourceLabel,
    analyzedCount: coverage.analyzedCount,
    scopeCount: coverage.scopeCount,
    sampleSummary: coverage.composition,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export function formatReportDetail(row: ReportDocumentRow) {
  const scopes = (row.scope_json?.scopes ?? []).map(({ researchAccess: _researchAccess, ...scope }) => scope);
  return {
    ...formatReportSummary(row),
    scopes,
    scopeMeta: { ...row.scope_json, scopes },
    sections: row.sections_json ?? [],
    evidence: row.evidence_json ?? [],
    provenance: row.provenance_json ?? {},
  };
}

// ---------------- Schedules ----------------

export function validateScheduleConfig(config: Record<string, unknown>, projectId?: string | null): {
  kind: "report" | "analysis" | "collection";
  collectionAction?: ReportRunCreateInputType["collectionAction"];
} {
  for (const key of ['retrievalPlan', 'retrievalWidth', 'useModelTerms', 'groupBy', 'accelMode', 'useV2Sentiment'] as const) {
    if (config[key] !== undefined && !Value.Check(ReportRunCreateInput.properties[key], config[key])) fail(422, 'invalid_schedule_retrieval_plan');
  }
  const kind = config.kind ?? "report";
  if (kind !== "report" && kind !== "analysis" && kind !== "collection") fail(422, "invalid_research_schedule_kind");
  if (kind !== "report" && !projectId) fail(422, "research_schedule_project_required");
  const platforms = config.platforms;
  if ((kind === "analysis" || config.primarySource === "platforms") && platforms !== undefined && (!Array.isArray(platforms) || !platforms.length ||
      new Set(platforms).size !== platforms.length || platforms.some((platform) => !["web", "reddit", "x"].includes(platform)))) {
    fail(422, "invalid_research_platforms");
  }
  const action = config.collectionAction;
  if (kind === "collection") {
    if (!Value.Check(ReportRunCreateInput.properties.collectionAction, action) || !action.enabled || !action.confirmed ||
        !["x", "reddit", "bluesky"].includes(action.platform) || !action.targetValue.trim()) {
      fail(422, "research_schedule_collection_confirmation_required");
    }
  }
  return { kind, collectionAction: kind === "collection" ? action as ReportRunCreateInputType["collectionAction"] : undefined };
}

export async function computeNextRunAt(
  db: Pool | PoolClient,
  cadence: "daily" | "weekly" | "monthly" | "custom_interval",
  intervalMinutes: number | null | undefined,
  timezone: string,
  fromDate = new Date(),
): Promise<Date> {
  const { rows: [row] } = await db.query<{ next_at: Date }>(
    `SELECT CASE $2::text
      WHEN 'custom_interval' THEN $1::timestamptz + make_interval(mins => $4)
      WHEN 'weekly' THEN (local_time + interval '7 days') AT TIME ZONE z.name
      WHEN 'monthly' THEN (local_time + interval '1 month') AT TIME ZONE z.name
      ELSE (date_trunc('day', local_time) + interval '8 hours'
        + CASE WHEN local_time::time >= time '08:00' THEN interval '1 day' ELSE interval '0 days' END) AT TIME ZONE z.name
      END AS next_at
      FROM pg_timezone_names z CROSS JOIN LATERAL (SELECT $1::timestamptz AT TIME ZONE z.name AS local_time) local
      WHERE z.name = $3`,
    [fromDate, cadence, timezone, intervalMinutes ?? 5],
  );
  if (!row) fail(422, "invalid_schedule_timezone");
  return row.next_at;
}

export async function listSchedules(pool: Pool, actor: Actor, projectId?: string) {
  const { rows } = await pool.query<ReportScheduleRow>(
    `SELECT * FROM report_schedule
     WHERE owner_user_id = $1
       AND ($2::uuid IS NULL OR project_id = $2)
     ORDER BY created_at DESC LIMIT 50`,
    [actor.userId, projectId ?? null],
  );
  return rows.map(formatSchedule);
}

export async function createSchedule(pool: Pool | PoolClient, actor: Actor, input: ReportScheduleCreateInputType, scheduleId: string = randomUUID()) {
  const { kind } = validateScheduleConfig(input.config, input.projectId);
  if (input.projectId) {
    const project = await projectSources(pool, actor, input.projectId);
    if (kind !== "report" && !project.can_edit) fail(403, "project_not_writable");
  }
  const timezone = input.timezone ?? "Asia/Shanghai";
  const nextRun = await computeNextRunAt(pool, input.cadence, input.intervalMinutes, timezone);
  const { rows } = await pool.query<ReportScheduleRow>(
    `INSERT INTO report_schedule (
       id, owner_user_id, project_id, monitor_id, name, template, config_json,
       cadence, interval_minutes, timezone, window_hours, enabled, next_run_at, max_daily_tokens
     ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11,$12,$13,$14)
     ON CONFLICT (id) DO NOTHING
     RETURNING *`,
    [
      scheduleId,
      actor.userId,
      input.projectId ?? null,
      input.monitorId ?? null,
      input.name.trim(),
      input.template,
      JSON.stringify(input.config ?? {}),
      input.cadence,
      input.intervalMinutes ?? null,
      timezone,
      input.windowHours ?? (input.cadence === "weekly" ? 168 : 24),
      input.enabled ?? true,
      nextRun.toISOString(),
      input.maxDailyTokens ?? 120_000,
    ],
  );
  const schedule = rows[0] ?? (await pool.query<ReportScheduleRow>(
    "SELECT * FROM report_schedule WHERE id = $1 AND owner_user_id = $2", [scheduleId, actor.userId],
  )).rows[0];
  if (!schedule) fail(409, "schedule_identity_conflict");
  return formatSchedule(schedule);
}

export async function updateSchedule(pool: Pool, actor: Actor, id: string, patch: ReportSchedulePatchInputType) {
  const existing = await pool.query<ReportScheduleRow>(
    "SELECT * FROM report_schedule WHERE id = $1 AND owner_user_id = $2",
    [id, actor.userId],
  );
  if (!existing.rows[0]) fail(404, "Report schedule not found");
  const cur = existing.rows[0];
  if (cur.last_status === "project_removed" && patch.enabled) fail(409, "research_schedule_project_removed");
  const config = patch.config ?? cur.config_json;
  if (patch.config || patch.enabled) {
    const { kind } = validateScheduleConfig(config, cur.project_id);
    if (kind !== "report" && cur.project_id && !(await projectSources(pool, actor, cur.project_id)).can_edit) fail(403, "project_not_writable");
  }
  const nextCadence = patch.cadence ?? cur.cadence;
  const nextInterval = patch.intervalMinutes !== undefined ? patch.intervalMinutes : cur.interval_minutes;
  const timezone = patch.timezone ?? cur.timezone;
  const nextRun = patch.cadence || patch.intervalMinutes !== undefined || patch.timezone !== undefined || (patch.enabled && !cur.enabled)
    ? await computeNextRunAt(pool, nextCadence, nextInterval, timezone)
    : cur.next_run_at;
  const { rows } = await pool.query<ReportScheduleRow>(
    `UPDATE report_schedule
     SET name = $3, cadence = $4, interval_minutes = $5, timezone = $6, window_hours = $7,
         enabled = $8, config_json = $9::jsonb, max_daily_tokens = $10, next_run_at = $11, updated_at = NOW()
     WHERE id = $1 AND owner_user_id = $2
     RETURNING *`,
    [
      id,
      actor.userId,
      patch.name?.trim() || cur.name,
      nextCadence,
      nextInterval,
      timezone,
      patch.windowHours ?? cur.window_hours,
      patch.enabled ?? cur.enabled,
      JSON.stringify(config),
      patch.maxDailyTokens ?? cur.max_daily_tokens,
      nextRun.toISOString(),
    ],
  );
  return formatSchedule(rows[0]);
}

export async function deleteSchedule(pool: Pool, actor: Actor, id: string) {
  const res = await pool.query("DELETE FROM report_schedule WHERE id = $1 AND owner_user_id = $2", [id, actor.userId]);
  if (!res.rowCount) fail(404, "Report schedule not found");
  return { deleted: true };
}

export function formatSchedule(row: ReportScheduleRow) {
  return {
    id: row.id,
    projectId: row.project_id,
    monitorId: row.monitor_id,
    name: row.name,
    template: row.template,
    config: row.config_json,
    cadence: row.cadence,
    intervalMinutes: row.interval_minutes,
    timezone: row.timezone,
    windowHours: row.window_hours,
    enabled: row.enabled,
    nextRunAt: row.next_run_at.toISOString(),
    lastRunAt: row.last_run_at ? row.last_run_at.toISOString() : null,
    lastRunId: row.last_run_id,
    lastStatus: row.last_status,
    lastError: row.last_error,
    maxDailyTokens: row.max_daily_tokens,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function insertReportDocumentAtomic(
  client: Pool | PoolClient,
  input: {
    ownerUserId: string;
    projectId: string | null;
    runId: string;
    scheduleId: string | null;
    template: ReportTemplateType;
    title: string;
    subtitle: string;
    summary: string;
    mode: "llm_verified" | "pure_data" | "partial_llm";
    scopes: ReportScopeSummary[];
    sections: ReportSectionData[];
    evidence: ReportEvidenceItem[];
    provenance: Record<string, unknown>;
    reportVersion?: number;
  },
): Promise<ReportDocumentRow> {
  const { rows } = await client.query<ReportDocumentRow>(
    `INSERT INTO report_document (
       id, owner_user_id, project_id, run_id, schedule_id, template,
       title, subtitle, summary, visibility, mode, scope_json,
       sections_json, evidence_json, provenance_json, report_version
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'private',$10,$11::jsonb,$12::jsonb,$13::jsonb,$14::jsonb,$15)
     ON CONFLICT (run_id) DO NOTHING
     RETURNING *`,
    [
      randomUUID(),
      input.ownerUserId,
      input.projectId,
      input.runId,
      input.scheduleId,
      input.template,
      input.title,
      input.subtitle,
      input.summary,
      input.mode,
      JSON.stringify({ scopes: input.scopes }),
      JSON.stringify(input.sections),
      JSON.stringify(input.evidence),
      JSON.stringify(input.provenance),
      input.reportVersion ?? 1,
    ],
  );
  if (rows[0]) {
    await retainStudyTrees(client, input.ownerUserId, [...new Set(input.scopes.flatMap((scope) =>
      [scope.studyId, scope.rootStudyId].filter((id): id is string => Boolean(id))))]);
    return rows[0];
  }
  const existing = await client.query<ReportDocumentRow>("SELECT * FROM report_document WHERE run_id = $1", [input.runId]);
  if (!existing.rows[0]) fail(409, "report_document_conflict");
  return existing.rows[0];
}
