import { recentProjectStudies } from './project-history';
import { getEffectiveEntitlements, scheduleBlock } from "../access/index";
import { evidenceUrl } from "../../connectors/reddit/evidence-link";
import { randomUUID } from "node:crypto";
import { Value } from "@sinclair/typebox/value";
import type { Pool, PoolClient } from "pg";
import type { Actor } from "../../../packages/contracts/src/access";
import { ScheduleFeedSelection, ReportRunCreateInput, summarizeReportScopes, type ReportRunCreateInputType } from "../../../packages/contracts/src/reports";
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
  schedule_revision: string | null;
  delivery_status: string | null;
  mail_grant: string | null;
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
  revision: string;
  mail_authorized_at: Date | null;
  mail_nonce: string | null;
  mail_template_version: number | null;
  mail_binding: string | null;
  last_delivery?: string | null;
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
  retry_after?: Date | null;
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

export function createPgExploreStudyStore(pool: Pool, beforeProjectSave?: (
  client: PoolClient, projectId: string, alreadySaved: boolean,
) => Promise<void>): ExploreStudyStore {
  const studySummaryCache = new Map<
    string,
    { generated_at: string; analyzed_count: number; platform_breakdown: Array<{ platform: string; documents: number }> }
  >();
  const cacheSummary = (
    studyId: string,
    summary: { generated_at: string; analyzed_count: number; platform_breakdown: Array<{ platform: string; documents: number }> },
  ) => {
    if (studySummaryCache.size >= 500) {
      const oldest = studySummaryCache.keys().next().value;
      if (oldest) studySummaryCache.delete(oldest);
    }
    studySummaryCache.set(studyId, summary);
  };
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
        cacheSummary(entry.studyId, {
          generated_at: stored.response_json.generatedAt ?? new Date().toISOString(),
          analyzed_count: stored.response_json.sourceProfile?.analyzedDocuments ?? 0,
          platform_breakdown: stored.response_json.sourceProfile?.platformBreakdown ?? [],
        });
        return stored.response_json;
      });
    },
    loadInputForOwner: (studyId, ownerUserId) => loadStudyInput(pool, studyId, ownerUserId),
    async loadAuthorizationForOwner(studyId,ownerUserId) {
      const {rows:[row]}=await pool.query<{
        project_id:string|null; archive_ref_id:string|null; source_mode:string; access:ResearchAccess|null;
      }>(`SELECT project_id,archive_ref_id,source_mode,request_json->'researchAccess' AS access
           FROM report_explore_study WHERE study_id=$1 AND owner_user_id=$2 AND expires_at>NOW()`,[studyId,ownerUserId]);
      return row ? {projectId:row.project_id,archiveRefId:row.archive_ref_id,sourceMode:row.source_mode,
        request:{researchAccess:row.access ?? undefined}} : null;
    },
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
          project_id: string | null; retained: boolean; request_json: ExploreAnalyzeRequest; response_json: ExploreAnalyzeResponse;
        }>(
          `SELECT project_id, expires_at='infinity' AS retained, request_json, response_json FROM report_explore_study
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
        const alreadySaved = study.project_id === projectId && study.retained;
        await beforeProjectSave?.(client, projectId, alreadySaved);
        if (alreadySaved && beforeProjectSave) return { projectId };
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
    recentProjectStudies: recentProjectStudies(pool),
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
    async latestProjectStudySummaries(projectIds, ownerUserId) {
      if (!projectIds.length) return [];
      // Lightweight metadata-only scan (zero multi-MB response_json TOAST decompression on cache hit)
      const { rows: metaRows } = await pool.query<{
        project_id: string;
        study_id: string;
        archive_ref_id: string | null;
        source_mode: string;
        research_access: ResearchAccess | null;
        created_at: Date | string;
      }>(
        `SELECT DISTINCT ON (project_id)
           project_id,
           study_id,
           archive_ref_id,
           source_mode,
           request_json->'researchAccess' AS research_access,
           created_at
         FROM report_explore_study
         WHERE project_id = ANY($1::uuid[]) AND owner_user_id = $2 AND expires_at > NOW()
         ORDER BY project_id, created_at DESC, study_id`,
        [projectIds, ownerUserId],
      );
      const missingIds = metaRows.map((r) => r.study_id).filter((id) => !studySummaryCache.has(id));
      if (missingIds.length) {
        const { rows: summaryRows } = await pool.query<{
          study_id: string;
          generated_at: string;
          analyzed_count: number;
          platform_breakdown: Array<{ platform: string; documents: number }>;
        }>(
          `SELECT study_id,
                  COALESCE(response_json->>'generatedAt', created_at::text) AS generated_at,
                  COALESCE((response_json->'sourceProfile'->>'analyzedDocuments')::int, 0) AS analyzed_count,
                  COALESCE(response_json->'sourceProfile'->'platformBreakdown', '[]'::jsonb) AS platform_breakdown
           FROM report_explore_study
           WHERE study_id = ANY($1::text[]) AND owner_user_id = $2`,
          [missingIds, ownerUserId],
        );
        for (const sr of summaryRows) {
          cacheSummary(sr.study_id, {
            generated_at: sr.generated_at,
            analyzed_count: sr.analyzed_count,
            platform_breakdown: sr.platform_breakdown,
          });
        }
      }
      return metaRows.map((r) => {
        const cached = studySummaryCache.get(r.study_id);
        return {
          project_id: r.project_id,
          study_id: r.study_id,
          archive_ref_id: r.archive_ref_id,
          source_mode: r.source_mode,
          research_access: r.research_access,
          generated_at: cached?.generated_at ?? (typeof r.created_at === "string" ? r.created_at : r.created_at.toISOString()),
          analyzed_count: cached?.analyzed_count ?? 0,
          platform_breakdown: cached?.platform_breakdown ?? [],
        };
      });
    },
    async findCachedStudyByScope(ownerUserId, scopeHash, maxAgeSeconds = 600) {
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
         WHERE owner_user_id = $1 AND scope_hash = $2 AND expires_at > NOW()
           AND created_at >= NOW() - ($3::int * INTERVAL '1 second')
         ORDER BY created_at DESC LIMIT 1`,
        [ownerUserId, scopeHash, Math.max(30, Math.min(86400, maxAgeSeconds))],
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
  };
}

export async function pruneExpiredExploreStudies(pool: Pool): Promise<number> {
  // Preserve usage receipts. Only release expired recoverable content on terminal runs.
  await pool.query(`UPDATE research_step s SET payload=NULL FROM report_run r
    WHERE s.run_id=r.id AND s.payload IS NOT NULL AND s.expires_at<now()
    AND s.state IN ('succeeded','rejected','canceled') AND r.state IN ('failed','canceled','ready','pure_data_ready')`);
  const { rowCount } = await pool.query(
    `DELETE FROM report_explore_study WHERE expires_at < NOW() - INTERVAL '1 hour'`,
  );
  return rowCount ?? 0;
}

export async function cleanupProjectReportsOnDelete(
  client: PoolClient,
  actor: Actor,
  projectId: string,
  keepReports: boolean,
): Promise<void> {
  // Always expire orphaned project-pinned explore snapshots so deleted projects never leave infinite-TTL blobs
  await client.query(
    `UPDATE report_explore_study SET expires_at = NOW(), project_id = NULL WHERE project_id = $1`,
    [projectId],
  );
  if (!keepReports) {
    await client.query(
      `UPDATE report_document SET deleted_at = NOW(), updated_at = NOW()
       WHERE project_id = $1 AND deleted_at IS NULL AND ($2::boolean OR owner_user_id = $3::uuid)`,
      [projectId, actor.role !== "viewer", actor.userId],
    );
  }
}

// ---------------- Drafts ----------------

export async function listDrafts(pool: Pool, actor: Actor, id?: string) {
  const { rows } = await pool.query<ReportDraftRow>(
    `SELECT * FROM report_draft
     WHERE owner_user_id = $1 AND status = 'draft' AND ($2::uuid IS NULL OR id=$2)
     ORDER BY updated_at DESC LIMIT 20`,
    [actor.userId, id ?? null],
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
       WHERE id = $1 AND owner_user_id = $2 AND status='draft' AND ($10::int IS NULL OR revision=$10)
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
        input.projectId ?? null, input.revision ?? null,
      ],
    );
    if (!rows[0] && input.revision) fail(409, "草稿已更新或已提交，请刷新后重新核对。");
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

interface ScopeAccessMemo {
  archiveStatus?: Promise<Awaited<ReturnType<ArchiveRuntimeFacade["checkStatus"]>>>;
  projects: Map<string, Promise<void>>;
  batches: Map<string, Promise<boolean>>;
  researchAccess: Map<string, Promise<void>>;
}

function createScopeAccessMemo(): ScopeAccessMemo {
  return { projects: new Map(), batches: new Map(), researchAccess: new Map() };
}

export async function listRuns(pool: Pool, actor: Actor, opts?: { projectId?: string; scheduleId?: string; limit?: number }, archiveRuntime?: ArchiveRuntimeFacade) {
  const { rows } = await pool.query<ReportRunRow>(
    `SELECT * FROM report_run
     WHERE owner_user_id = $1
       AND ($2::uuid IS NULL OR project_id = $2)
       AND ($4::uuid IS NULL OR schedule_id = $4)
     ORDER BY created_at DESC
     LIMIT $3`,
    [actor.userId, opts?.projectId ?? null, opts?.limit ?? 30, opts?.scheduleId ?? null],
  );
  const memo = createScopeAccessMemo();
  return Promise.all(rows.map((row) => formatRunForActor(pool, actor, row, archiveRuntime, memo)));
}

export async function getRunForActor(pool: Pool, actor: Actor, runId: string, archiveRuntime?: ArchiveRuntimeFacade) {
  const { rows } = await pool.query<ReportRunRow>(
    "SELECT * FROM report_run WHERE id = $1 AND owner_user_id = $2",
    [runId, actor.userId],
  );
  if (!rows[0]) fail(404, "Research run not found");
  const row = rows[0];
  const run = await formatRunForActor(pool, actor, row, archiveRuntime);
  if (run.dataAccess !== 'available' || !['research_no_usable_material','feed_selection_changed'].includes(row.error_code ?? '') || row.schedule_id) return run;

  // Only editable inputs. Never copy an authorization decision, charges, a schedule or an execution key.
  const plan = row.plan_json as unknown as ReportRunCreateInputType;
  // A general PG draft cannot represent an exact selection. Returning it would widen a retry.
  if (plan.selectedScope || plan.reuseStudyId || plan.monitorId || plan.aiFilters || !plan.primarySource || plan.primarySource === 'explore_study') return run;
  const date = (value?: string | null, exclusive = false) => {
    if (!value || !Number.isFinite(Date.parse(value))) return '';
    return new Date(Date.parse(value) - (exclusive ? 1 : 0)).toISOString().slice(0, 10);
  };
  const recoveryDraft: ReportDraftUpsertInputType = {
    template: row.template, title: row.title, projectId: plan.projectId, sections: plan.sections,
    plan: { primarySource: plan.primarySource },
    input: {
      topic: plan.topic, focus: plan.focus ?? plan.question, language: plan.language, detailLevel: plan.detailLevel,
      fromDate: date(plan.from), toDate: date(plan.to, true), platforms: plan.platforms,
      sourceIds: plan.sourceIds, batchIds: plan.batchIds, archiveRefId: plan.archiveRefId,
      supplementalMaterial: plan.supplementalMaterial, subredditsText: plan.subreddits?.join(', '),
      storyDate: plan.storyDate, storyView: plan.storyView, sourceGroup: plan.sourceGroup, feedSelection:plan.feedSelection,
      englishQuery: plan.englishQuery, retrievalPlan: plan.retrievalPlan, retrievalWidth: plan.retrievalWidth,
      sampleLimit: plan.sampleLimit, profile: plan.profile, groupBy: plan.groupBy, includeComments: plan.includeComments,
      analysisFocus: plan.analysisFocus,
      useModelTerms: false, accelMode: plan.accelMode, useV2Sentiment: plan.useV2Sentiment,
    },
  };
  return { ...run, recoveryDraft };
}

export async function assertRunAccessReverified(
  pool: Pool,
  actor: Actor,
  row: ReportRunRow,
  archiveRuntime?: ArchiveRuntimeFacade,
  memo?: ScopeAccessMemo,
) {
  if (row.owner_user_id !== actor.userId) fail(403, 'run_forbidden');
  const plan = row.plan_json as unknown as ReportRunCreateInputType;
  const scopes = (row.snapshot_json as { scopes?: ReportScopeSummary[] } | null)?.scopes ?? [];
  if (row.report_id) {
    await assertStoredReportAccess(pool,actor,row.report_id,archiveRuntime,memo);
  } else if (plan.selectedScope) {
    // Queued and failed runs may have no snapshot. Recheck exactly the submitted IDs,
    // without rerunning the search (its ranking and suggestion membership may change).
    const ids = plan.selectedScope.documentIds;
    const grant = row.plan_json.grantedSources;
    const allowedSourceIds = Array.isArray(grant) ? grant.filter((id): id is string =>
      typeof id === 'string' && (actor.allowedSourceIds === null || actor.allowedSourceIds.includes(id))) : actor.allowedSourceIds;
    if (!ids.length || allowedSourceIds?.length === 0) fail(403, 'run_source_revoked');
    if (!archiveRuntime) fail(503, 'analysis_runtime_unavailable');
    const boundedActor = { ...actor, allowedSourceIds };
    if (row.snapshot_json) {
      const stored = scopes.flatMap(scope => scope.researchAccess?.onlineDocumentIds ?? []);
      const evidence = row.snapshot_json.evidence;
      if (stored.length !== ids.length || ids.some(id => !stored.includes(id)) ||
          (Array.isArray(evidence) && evidence.some(item => !ids.includes(item?.documentId))) ||
          scopes.some(scope => scope.sourceKind !== 'pg_content' || !scope.researchAccess?.onlineDocumentIds.length))
        fail(403, 'run_scope_mismatch');
      // The list memo is shared by runs that may have different original grants.
      await assertScopeAccessReverified(pool, boundedActor, scopes, archiveRuntime);
    } else {
      await archiveRuntime.reverifyResearchAccess(boundedActor, { onlineDocumentIds: ids });
    }
  } else if (scopes.length) await assertScopeAccessReverified(pool, actor, scopes, archiveRuntime, memo);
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

export async function formatRunForActor(
  pool: Pool,
  actor: Actor,
  row: ReportRunRow,
  archiveRuntime?: ArchiveRuntimeFacade,
  memo?: ScopeAccessMemo,
) {
  try {
    await assertRunAccessReverified(pool, actor, row, archiveRuntime, memo);
    return { ...formatRun(row), dataAccess: 'available' as const };
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    return { ...formatRun(row), dataAccess: error.statusCode < 500 ? 'revoked' as const : 'unavailable' as const,
      title:'资料不可用',reportId:null,projectId:null,draftId:null,scheduleSlot:null,executionKind:undefined,
      stageLabel: '仅保留个人任务状态', stepProgress: {}, llmUsage: {}, dataVersion: '', scopeHash: '',
      errorCode: 'run_data_unavailable', errorMessage: '请核对报告、研究快照是否仍存在，以及当前资料权限。' };
  }
}

export function formatRun(row: ReportRunRow) {
  // Older completed runs can lack counters. Read their own immutable snapshot without changing it.
  const snapshot = row.report_id && row.snapshot_json;
  const scopes = snapshot && Array.isArray(snapshot.scopes) ? snapshot.scopes as ReportScopeSummary[] : [];
  const counters = snapshot && scopes.length && Array.isArray(snapshot.evidence) ? {
    analyzedDocuments: scopes.length === 1 ? scopes[0].analyzedCount : null,
    analyzedScopeCount: scopes.length,
    evidenceCount: snapshot.evidence.length,
  } : {};
  return {
    id: row.id,
    draftId: row.draft_id,
    executionKind: row.plan_json?.executionKind === 'analysis' ? 'analysis'
      : row.plan_json?.executionKind === 'collection' ? 'collection' : 'report',
    scheduleId: row.schedule_id,
    scheduleSlot: row.schedule_slot,
    deliveryStatus: row.delivery_status,
    template: row.template,
    title: row.title,
    projectId: row.project_id,
    scopeHash: row.scope_hash,
    dataVersion: row.data_version,
    state: row.state,
    stageLabel: row.stage_label,
    stepProgress: { ...counters, ...row.step_progress_json },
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

export async function assertStoredReportAccess(pool:Pool,actor:Actor,id:string,archiveRuntime?:ArchiveRuntimeFacade,memo?:ScopeAccessMemo) {
  const {rows:[report]}=await pool.query<Pick<ReportDocumentRow,'owner_user_id'|'scope_json'>>(
    "SELECT owner_user_id,scope_json FROM report_document WHERE id=$1 AND deleted_at IS NULL",[id]);
  if (!report) fail(404,"Report not found");
  await assertReportAccessReverified(pool,actor,report,archiveRuntime,memo);
}

export async function assertReportAccessReverified(
  pool: Pool,
  actor: Actor,
  row: Pick<ReportDocumentRow, 'owner_user_id'|'scope_json'>,
  archiveRuntime?: ArchiveRuntimeFacade,
  memo?: ScopeAccessMemo,
): Promise<void> {
  // Default private: only owner can read/export personal reports (Admin/Owner do not bypass personal report privacy)
  if (row.owner_user_id !== actor.userId) {
    fail(403, "report_forbidden");
  }
  await assertScopeAccessReverified(pool, actor, row.scope_json?.scopes ?? [], archiveRuntime, memo);
}

async function assertScopeAccessReverified(
  pool: Pool,
  actor: Actor,
  scopes: ReportScopeSummary[],
  archiveRuntime?: ArchiveRuntimeFacade,
  memo?: ScopeAccessMemo,
) {
  for (const scope of scopes) {
    if (scope.aiEventIds?.length) {
      const visible = await pool.query("SELECT id FROM ai_release_event WHERE id=ANY($1::uuid[]) AND publication_status='published'",[scope.aiEventIds]);
      if (visible.rowCount !== scope.aiEventIds.length) fail(403, "report_source_revoked");
    }
    if (scope.researchAccess) {
      if (!archiveRuntime) fail(503, "analysis_runtime_unavailable");
      const key = JSON.stringify([scope.researchAccess.archiveSourceId ?? "", scope.researchAccess.onlineDocumentIds]);
      let check = memo?.researchAccess.get(key);
      if (!check) {
        check = archiveRuntime.reverifyResearchAccess(actor, scope.researchAccess);
        memo?.researchAccess.set(key, check);
      }
      await check;
    }
    if (actor.allowedSourceIds !== null && scope.sourceIds?.some((id) => !actor.allowedSourceIds?.includes(id))) {
      fail(403, "report_source_revoked");
    }
    if (scope.sourceKind === "archive" && archiveRuntime && !(scope.studyId?.startsWith('atlas_') && scope.researchAccess?.archiveSourceId)) {
      let statusPromise = memo?.archiveStatus;
      if (!statusPromise) {
        statusPromise = archiveRuntime.checkStatus(actor);
        if (memo) memo.archiveStatus = statusPromise;
      }
      const st = await statusPromise;
      if (st.state === "archive_forbidden") {
        fail(403, "report_source_revoked");
      }
    }
    if (scope.batchIds?.length) {
      const key = [...scope.batchIds].sort().join(",");
      let batchCheck = memo?.batches.get(key);
      if (!batchCheck) {
        batchCheck = loadAuthorizedBatches(pool, actor, scope.batchIds).then((auth) => auth.length >= scope.batchIds!.length);
        memo?.batches.set(key, batchCheck);
      }
      if (!(await batchCheck)) {
        fail(403, "report_source_revoked");
      }
    }
    if (scope.projectId) {
      const pid = scope.projectId;
      let projCheck = memo?.projects.get(pid);
      if (!projCheck) {
        projCheck = (async () => {
          try {
            await projectSources(pool, actor, pid);
          } catch {
            // If project was deleted, check if row.project_id is NULL (ON DELETE SET NULL); if project still exists but access was revoked -> 403!
            const exists = await pool.query("SELECT 1 FROM monitor_project WHERE id = $1", [pid]);
            if (exists.rowCount) {
              fail(403, "report_source_revoked");
            }
          }
        })();
        memo?.projects.set(pid, projCheck);
      }
      await projCheck;
    }
  }
}

type LibraryRow = Omit<ReportDocumentRow,'sections_json'|'evidence_json'|'provenance_json'|'deleted_at'> &
  { section_count:number; evidence_count:number };

// Seek with the database timestamp, including microseconds. The cursor is always an
// already visible report ID. Private scan positions never become response metadata.
export async function listReportPage(pool: Pool, actor: Actor, query: Static<typeof ReportListQuery>, archiveRuntime?: ArchiveRuntimeFacade) {
  if (query.after && query.before) fail(400,'Use only one report cursor');
  const newer = !!query.after;
  const order = newer ? 'ASC' : 'DESC';
  let cursor: string | null = query.after ?? query.before ?? null;
  const limit = query.limit ?? 50;
  let batch = Math.min(32, limit+1);
  const memo = createScopeAccessMemo();
  const reports: ReturnType<typeof formatReportSummary>[] = [];
  while (reports.length <= limit) {
    const result = await pool.query<LibraryRow>(
      `SELECT id,owner_user_id,project_id,run_id,schedule_id,template,schema_version,report_version,
         title,subtitle,summary,visibility,mode,scope_json,created_at,updated_at,
         CASE WHEN jsonb_typeof(sections_json)='array' THEN jsonb_array_length(sections_json) ELSE 0 END AS section_count,
         CASE WHEN jsonb_typeof(evidence_json)='array' THEN jsonb_array_length(evidence_json) ELSE 0 END AS evidence_count,
         ${deletedProjectExpression} AS project_deleted
       FROM report_document
       WHERE owner_user_id = $1 AND deleted_at IS NULL
         AND ($2::text IS NULL OR template = $2)
         AND ($3::uuid IS NULL OR project_id = $3)
         AND ($4::text IS NULL OR strpos(lower(title),lower($4))>0 OR strpos(lower(summary),lower($4))>0)
         AND ($5::text IS NULL OR mode=$5)
         AND ($6::boolean IS NULL OR (schedule_id IS NOT NULL)=$6)
         AND ($7::uuid IS NULL OR (created_at,id) ${newer?'>':'<'}
           (SELECT created_at,id FROM report_document WHERE owner_user_id=$1 AND id=$7))
       ORDER BY created_at ${order}, id ${order}
       LIMIT $8`,
      [actor.userId, query.template ?? null, query.projectId ?? null, query.search?.trim() || null, query.mode ?? null,
        query.origin ? query.origin==='scheduled' : null, cursor, batch],
    );
    const visible = await Promise.all(result.rows.map(async row=>{
      try {
        await assertReportAccessReverified(pool,actor,row,archiveRuntime,memo);
        return formatReportSummary(row);
      } catch (error) {
        if (error instanceof AppError && error.statusCode===403) return null;
        throw error;
      }
    }));
    for (const report of visible) if (report) reports.push(report);
    if (result.rows.length < batch) break;
    cursor = result.rows[result.rows.length-1].id;
    batch = Math.min(32, batch*2);
  }
  const hasMore = reports.length > limit;
  const page = reports.slice(0,limit);
  if (newer) page.reverse();
  return {
    reports: page,
    nextCursor: (hasMore || newer) ? page.at(-1)?.id ?? null : null,
    previousCursor: (newer ? hasMore : query.before) ? page[0]?.id ?? null : null,
  };
}

export async function listReports(pool: Pool, actor: Actor, query: Static<typeof ReportListQuery>, archiveRuntime?: ArchiveRuntimeFacade) {
  return (await listReportPage(pool,actor,query,archiveRuntime)).reports;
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

export function formatReportSummary(row: ReportDocumentRow | LibraryRow) {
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
    sectionCount: 'section_count' in row ? row.section_count : Array.isArray(row.sections_json) ? row.sections_json.length : 0,
    evidenceCount: 'evidence_count' in row ? row.evidence_count : Array.isArray(row.evidence_json) ? row.evidence_json.length : 0,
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
    sections: (row.sections_json ?? []).map(section=>section.metrics?.some(m=>m.population&&!m.population.savedEvidenceIds)
      ? {...section,metrics:section.metrics.map(m=>m.population&&!m.population.savedEvidenceIds?
        {...m,population:{...m.population,label:m.label,savedEvidenceIds:m.evidenceIds??[]}}:m)}
      :section),
    evidence: (row.evidence_json ?? []).map((item) => {
      const url = evidenceUrl(item);
      return { ...item, url, urlReason: url ? undefined : item.urlReason || "来源未提供可核验的原文链接" };
    }),
    provenance: row.provenance_json ?? {},
  };
}

// ---------------- Schedules ----------------

export function validateScheduleConfig(config: Record<string, unknown>, projectId?: string | null): {
  kind: "report" | "analysis" | "collection";
  collectionAction?: ReportRunCreateInputType["collectionAction"];
} {
  for (const key of ['retrievalPlan', 'retrievalWidth', 'useModelTerms', 'groupBy', 'analysisFocus', 'accelMode', 'useV2Sentiment'] as const) {
    if (config[key] !== undefined && !Value.Check(ReportRunCreateInput.properties[key], config[key])) fail(422, 'invalid_schedule_retrieval_plan');
  }
  if (config.aiFilters !== undefined && (config.primarySource !== "stories" || (config.kind ?? "report") !== "report" ||
      config.feedSelection || config.sourceGroup || config.storyView || config.skipLlm !== true ||
      typeof config.topic !== "string" || config.topic.length>120 || !Value.Check(ReportRunCreateInput.properties.aiFilters, config.aiFilters))) {
    fail(422,"invalid_schedule_ai_filters");
  }
  for (const field of ["archiveRefId","batchIds","sourceIds","subreddits"] as const) {
    if (config[field]!==undefined && !Value.Check(ReportRunCreateInput.properties[field], config[field])) fail(422,"invalid_schedule_scope");
  }
  if (config.feedSelection !== undefined && (config.primarySource !== "stories" ||
      (config.kind ?? "report") !== "report" || !Value.Check(ScheduleFeedSelection,config.feedSelection))) {
    fail(422,"周期计划只能保存可重复的资讯筛选。");
  }
  if (config.windowMode==="recent_days" && (!Number.isInteger(config.windowDays) || Number(config.windowDays)<1 || Number(config.windowDays)>3650)) {
    fail(422,"invalid_schedule_days");
  }
  if(config.atlasMode!==undefined&&(!['incremental','snapshot'].includes(String(config.atlasMode))||
    config.primarySource!=='explore_study'||!String(config.reuseStudyId).startsWith('atlas_')||config.skipLlm!==true||
    config.useModelTerms===true||config.collectionAction||config.collectionActions))fail(422,'invalid_atlas_schedule')
  if (config.primarySource==="explore_study" && (typeof config.reuseStudyId!=="string" ||
    !config.reuseStudyId.trim() || config.reuseStudyId.length>128 || config.skipLlm!==true ||
    (config.kind??"report")!=="report" || config.batchIds || config.archiveRefId)) fail(422,"invalid_schedule_snapshot");
  if (config.windowMode === "fixed") {
    const {windowStart, windowEnd} = config;
    const valid = (value: unknown): value is string => typeof value === "string" &&
      /T.*(Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
    if (!valid(windowStart) || !valid(windowEnd) || Date.parse(windowStart) >= Date.parse(windowEnd) ||
        config.kind === "collection" || config.primarySource === "monitor") fail(422, "invalid_fixed_window");
  }
  if (config.storyView !== undefined && !["latest","hot"].includes(String(config.storyView))) fail(422,"invalid_story_view");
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

type ScheduleCounts = { all: number; running: number; paused: number; attention: number; mail: number };

export async function listSchedules(pool: Pool, actor: Actor, options: {
  projectId?: string; q?: string; status?: string; limit?: number; offset?: number;
} = {}) {
  const {projectId, q, status = "all", limit = 50, offset = 0} = options;
  // The summary and page share one snapshot. An out-of-range page still returns
  // counts so the client can recover after an edit or concurrent deletion.
  const { rows } = await pool.query<ReportScheduleRow & {counts: ScheduleCounts; total: number}>(
    `WITH owned AS (
       SELECT s.*, r.delivery_status AS last_delivery,
         (s.last_error IS NOT NULL OR s.last_status='project_removed' OR r.state IN ('failed','needs_action')
          OR r.delivery_status IN ('address_changed','template_changed','expired','disabled','plan_blocked','quota',
                                    'unknown','failed','check_failed','access_denied','generation_failed')) AS attention
       FROM report_schedule s LEFT JOIN report_run r ON r.id=s.last_run_id AND r.owner_user_id=s.owner_user_id
       WHERE s.owner_user_id=$1 AND ($2::uuid IS NULL OR s.project_id=$2)
         AND ($3::text='' OR strpos(lower(concat_ws(' ',s.name,s.config_json->>'topic',s.config_json->>'sourceGroup')), lower($3))>0)
     ), filtered AS (
       SELECT * FROM owned WHERE CASE $4 WHEN 'running' THEN enabled WHEN 'paused' THEN NOT enabled
         WHEN 'attention' THEN attention WHEN 'mail' THEN mail_authorized_at IS NOT NULL ELSE true END
     ), summary AS (
       SELECT json_build_object('all', count(*), 'running', count(*) FILTER (WHERE enabled),
           'paused', count(*) FILTER (WHERE NOT enabled), 'attention', count(*) FILTER (WHERE attention),
           'mail', count(*) FILTER (WHERE mail_authorized_at IS NOT NULL)) AS counts,
         (SELECT count(*)::int FROM filtered) AS total FROM owned
     )
     SELECT p.*, summary.counts, summary.total FROM summary
     LEFT JOIN (SELECT * FROM filtered ORDER BY created_at DESC,id DESC LIMIT $5 OFFSET $6) p ON true
     ORDER BY p.created_at DESC,p.id DESC`,
    [actor.userId, projectId ?? null, q?.trim() ?? "", status, limit, offset],
  );
  return { schedules: rows.filter(row => row.id).map(formatSchedule), counts: rows[0].counts, total: rows[0].total };
}

function assertScheduleGuardrails(
  actor: Actor,
  cadence: "daily" | "weekly" | "monthly" | "custom_interval",
  intervalMinutes: number | null | undefined,
  kind: "report" | "analysis" | "collection",
) {
  if (kind === "collection" && actor.role === "viewer") {
    fail(403, "schedule_collection_admin_required");
  }
  const allowShortInterval =
    actor.role !== "viewer" &&
    (process.env.NODE_ENV === "test" ||
      process.env.ALLOW_SHORT_SCHEDULE_INTERVAL === "true" ||
      Boolean(process.env.TEST_SOURCE_DATABASE_URL));
  if (cadence === "custom_interval" && (intervalMinutes ?? 5) < 60 && !allowShortInterval) {
    fail(422, "schedule_interval_too_short");
  }
}

export async function createSchedule(pool: Pool | PoolClient, actor: Actor, input: ReportScheduleCreateInputType, scheduleId: string = randomUUID()) {
  if (!("release" in pool)) return transaction(pool, client => insertSchedule(client, actor, input, scheduleId));
  return insertSchedule(pool, actor, input, scheduleId);
}

async function insertSchedule(pool: PoolClient, actor: Actor, input: ReportScheduleCreateInputType, scheduleId: string) {
  if (!input.name.trim()) fail(422,"请填写计划名称");
  const { kind } = validateScheduleConfig(input.config, input.projectId);
  assertScheduleGuardrails(actor, input.cadence, input.intervalMinutes, kind);
  if (input.projectId) {
    const project = await projectSources(pool, actor, input.projectId);
    if (kind !== "report" && !project.can_edit) fail(403, "project_not_writable");
  }
  if (input.enabled !== false) {
    const plan = await getEffectiveEntitlements(pool,actor.userId,true);
    const block = scheduleBlock(plan,scheduleId,input.cadence,input.intervalMinutes);
    if(block) fail(403, block);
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

export async function updateSchedule(pool: Pool | PoolClient, actor: Actor, id: string, patch: ReportSchedulePatchInputType) {
  if ("release" in pool) return editSchedule(pool,actor,id,patch);
  return transaction(pool, async client => editSchedule(client,actor,id,patch));
}

async function editSchedule(pool: PoolClient, actor: Actor, id: string, patch: ReportSchedulePatchInputType) {
  const plan = await getEffectiveEntitlements(pool,actor.userId,true);
  const existing = await pool.query<ReportScheduleRow>(
    "SELECT * FROM report_schedule WHERE id = $1 AND owner_user_id = $2",
    [id, actor.userId],
  );
  if (!existing.rows[0]) fail(404, "Report schedule not found");
  const cur = existing.rows[0];
  if (patch.ifRevision && patch.ifRevision !== cur.revision) fail(409, "计划已在其他页面修改，请重新打开后再编辑。");
  if (cur.last_status === "project_removed" && patch.enabled) fail(409, "research_schedule_project_removed");
  if (patch.name !== undefined && !patch.name.trim()) fail(422,"请填写计划名称");
  const config = patch.config ?? cur.config_json;
  const { kind } = validateScheduleConfig(config, cur.project_id);
  const nextCadence = patch.cadence ?? cur.cadence;
  const nextInterval = patch.intervalMinutes !== undefined ? patch.intervalMinutes : cur.interval_minutes;
  if (patch.config || patch.enabled || patch.cadence || patch.intervalMinutes !== undefined) {
    assertScheduleGuardrails(actor, nextCadence, nextInterval, kind);
    if (kind !== "report" && cur.project_id && !(await projectSources(pool, actor, cur.project_id)).can_edit) fail(403, "project_not_writable");
  }
  if(patch.enabled ?? cur.enabled) {
    const block = scheduleBlock(plan,id,nextCadence,nextInterval);
    if(block) fail(403,block);
  }
  const timezone = patch.timezone ?? cur.timezone;
  const nextRun = patch.cadence || patch.intervalMinutes !== undefined || patch.timezone !== undefined || (patch.enabled && !cur.enabled)
    ? await computeNextRunAt(pool, nextCadence, nextInterval, timezone)
    : cur.next_run_at;
  const { rows } = await pool.query<ReportScheduleRow>(
    `UPDATE report_schedule
     SET name = $3, cadence = $4, interval_minutes = $5, timezone = $6, window_hours = $7,
         last_error = CASE WHEN $8 AND last_status='plan_paused' THEN NULL ELSE last_error END,
         last_status = CASE WHEN $8 AND last_status='plan_paused' THEN NULL ELSE last_status END,
         retry_after = NULL, enabled = $8, config_json = $9::jsonb, max_daily_tokens = $10, next_run_at = $11, updated_at = NOW()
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
    revision: row.revision,
    mailAuthorizedAt: row.mail_authorized_at?.toISOString() ?? null,
    lastDelivery: row.last_delivery ?? null,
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
    retryAfter: row.retry_after?.toISOString() ?? null,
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
