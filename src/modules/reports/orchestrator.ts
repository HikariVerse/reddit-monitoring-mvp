import { recordCompletedTick, scheduleWindow } from "./schedule-clock";
import { createHash, randomUUID } from "node:crypto";
import { sharedModelBudget, recoverModelHolds, readScheduleDailyTokens } from './token-budget';
import { isDeepStrictEqual } from "node:util";
import type { Pool, PoolClient } from "pg";
import type { Actor } from "../../../packages/contracts/src/access";
import { summarizeReportScopes } from "../../../packages/contracts/src/reports";
import { commerceSectionOrder } from "../../../packages/contracts/src/report-reading";
import { inferReportPurpose } from "../../../packages/contracts/src/report-purpose";
import {consumerSections} from "../../../packages/contracts/src/consumer";
import { applyConsumerSummary } from './consumer-summary';
import { selectedMaterial, studyMaterial, validateSelectionInput } from "./decision-material";
import { buildDecisionReport, isBrief } from "./decision-report";
import type {
  ReportRunActionInputType,
  ReportRunCreateInputType,
  ReportRunStateType,
} from "../../../packages/contracts/src/reports";
import type { ContentProvider } from "../../connectors/shared/content-provider.interface";
import { AppError, fail } from "../../shared/errors";
import { notifyChannel } from "../../platform/pg-notify";
import { transaction } from "../../storage/db";
import { onlyFeedMetricsChanged } from "./bulletin-selection";
import { hydrateActorByUserId } from "./report-actor";
import { tickReportMail, bindScheduleRun } from "./report-mail";
import { getEffectiveEntitlements, scheduleBlock } from "../access/index";
import type { ArchiveRuntimeFacade } from "../archive-analysis/index";
import { cancelUnstartedResearchCollection, collectionDiagnostic, enqueueOnDemandCollection } from "../collection/index";
import { attachBatchToProject, projectSources, writeProject } from "../projects/index";
import {
  adaptExploreAnalysis,
  adaptMonitorAnalysis,
  adaptStoriesAnalysis,
  type AdaptedAnalysisBundle,
} from "./adapters";
import {
  buildPureDataNarrative,
  readReportLlmConfig,
  synthesizeExecutiveSummary,
  synthesizeSectionNarrative,
  type LlmCallMetrics,
  type ReportLlmCredentialResolver,
} from "./llm";
import { parseResearchQuery } from "../../shared/text/research-query";
import { cancelReportCollectionItems, executeCollectionItems, resolveEnabledProviderForPlatform, summarizeCollectionItems, validateReportCollectionItems, type CollectionItemProgress } from './collection-plan';
import {
  computeNextRunAt,
  createSchedule,
  formatRun,
  formatRunForActor,
  assertRunAccessReverified,
  insertReportDocumentAtomic,
  validateScheduleConfig,
  type ReportRunRow,
  type ReportScheduleRow,
} from "./sql";
import {
  defaultSectionsForTemplate,
  REPORT_MODULE_CATALOG,
  type ReportEvidenceItem,
  type ReportNarrative,
  type ReportScopeSummary,
  type ReportSectionData,
} from "./types";

const MAX_CONCURRENT_RUNS = Math.max(1, Math.min(4, Number(process.env.REPORT_MAX_CONCURRENT_RUNS) || 2));
const activeRunIds = new Set<string>();
const queuedRunIds = new Set<string>();
const runQueue: Array<() => Promise<void>> = [];

function scheduleRunWork(deps: ReportOrchestratorDeps, runId: string, fn: () => Promise<void>) {
  if (activeRunIds.has(runId) || queuedRunIds.has(runId)) return;
  queuedRunIds.add(runId);
  const wrapped = async () => {
    queuedRunIds.delete(runId);
    activeRunIds.add(runId);
    let client: PoolClient | undefined;
    let locked = false;
    try {
      client = await deps.pool.connect();
      const { rows: [lease] } = await client.query<{ locked: boolean }>(
        "SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS locked", [`report-run:${runId}`],
      );
      locked = lease.locked;
      if (locked) await fn();
    } catch (err) {
      deps.logError?.(err, "Report run worker failed");
    } finally {
      if (client) {
        try {
          if (locked) await client.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [`report-run:${runId}`]);
          client.release();
        } catch {
          client.release(true);
        }
      }
      activeRunIds.delete(runId);
      const next = runQueue.shift();
      if (next) void next();
    }
  };
  if (activeRunIds.size < MAX_CONCURRENT_RUNS) {
    void wrapped();
  } else {
    runQueue.push(wrapped);
  }
}

export interface ReportOrchestratorDeps {
  pool: Pool;
  archiveRuntime?: ArchiveRuntimeFacade;
  providers?: ContentProvider[];
  resolveReportLlm?: ReportLlmCredentialResolver;
  logError?: (err: unknown, msg: string) => void;
}

async function updateRunState(
  pool: Pool | PoolClient,
  runId: string,
  patch: Partial<{
    state: ReportRunStateType;
    stageLabel: string;
    projectId: string | null;
    dataVersion: string;
    stepProgress: Record<string, unknown>;
    snapshot: Record<string, unknown> | null;
    narrativeCheckpoint: Record<string, unknown>;
    llmUsage: Record<string, unknown>;
    errorCode: string | null;
    errorMessage: string | null;
    reportId: string | null;
    startedAt: boolean;
    finishedAt: boolean;
  }>,
) {
  const sets: string[] = ["updated_at = NOW()"];
  const vals: unknown[] = [runId];
  const push = (col: string, val: unknown, cast = "") => {
    vals.push(val);
    sets.push(`${col} = $${vals.length}${cast}`);
  };
  if (patch.state !== undefined) push("state", patch.state);
  if (patch.stageLabel !== undefined) push("stage_label", patch.stageLabel);
  if (patch.projectId !== undefined) push("project_id", patch.projectId);
  if (patch.dataVersion !== undefined) push("data_version", patch.dataVersion);
  if (patch.stepProgress !== undefined) push("step_progress_json", JSON.stringify(patch.stepProgress), "::jsonb");
  if (patch.snapshot !== undefined) push("snapshot_json", patch.snapshot ? JSON.stringify(patch.snapshot) : null, "::jsonb");
  if (patch.narrativeCheckpoint !== undefined) push("narrative_checkpoint_json", JSON.stringify(patch.narrativeCheckpoint), "::jsonb");
  if (patch.llmUsage !== undefined) push("llm_usage_json", JSON.stringify(patch.llmUsage), "::jsonb");
  if (patch.errorCode !== undefined) push("error_code", patch.errorCode);
  if (patch.errorMessage !== undefined) push("error_message", patch.errorMessage);
  if (patch.reportId !== undefined) push("report_id", patch.reportId);
  if (patch.startedAt) sets.push("started_at = COALESCE(started_at, NOW())");
  if (patch.finishedAt) sets.push("finished_at = NOW()");

  await pool.query(`UPDATE report_run SET ${sets.join(", ")} WHERE id = $1`, vals);
}

async function isRunCancelled(pool: Pool, runId: string): Promise<boolean> {
  const { rows } = await pool.query<{ cancel_requested: boolean }>(
    "SELECT cancel_requested FROM report_run WHERE id = $1",
    [runId],
  );
  return Boolean(rows[0]?.cancel_requested);
}

function buildAppendixSection(scopes: ReportScopeSummary[], evidence: ReportEvidenceItem[]): ReportSectionData {
  return {
    id: "sources_appendix",
    moduleId: "sources_appendix",
    title: "数据来源、方法与证据索引",
    description: "本次研究的数据范围快照、数据版本与代表性原文清单",
    scopeId: scopes[0]?.id ?? "S1",
    state: "ready",
    stateMessage: `共记录 ${scopes.length} 个数据范围与 ${evidence.length} 条可溯源代表证据。`,
    engineSource: "SIFTLINE 报告引擎",
    unit: "条",
    denominatorLabel: "代表性证据快照",
    sampleCount: evidence.length,
    metrics: [
      { id: "M_APP_SCOPES", label: "数据范围数", value: scopes.length, formatted: String(scopes.length), unit: "个" },
      { id: "M_APP_EVIDENCE", label: "持久证据快照", value: evidence.length, formatted: String(evidence.length), unit: "条" },
    ],
    charts: [
      {
        id: "C_APP_SCOPES",
        title: "数据范围与版本对照",
        kind: "table",
        unit: "条",
        xLabels: [],
        series: [],
        table: {
          columns: ["范围ID", "资料来源", "检索条件", "匹配量", "有效样本量", "分析引擎"],
          rows: scopes.map((s) => [
            s.id,
            s.sourceLabel,
            s.query || "全范围",
            s.matchedCount !== null ? `${s.matchedCount.toLocaleString()} ${s.matchedUnit}` : "未计算",
            `${s.analyzedCount.toLocaleString()} ${s.analyzedUnit}`,
            s.engineLabel,
          ]),
        },
      },
    ],
    evidenceIds: evidence.map((e) => e.id),
    method: "所有统计均由程序基于已授权数据范围计算并固化快照，修改项目数据不影响历史报告。",
    warnings: [],
    pinned: true,
  };
}

function assembleOrderedSections(
  plan: ReportRunCreateInputType,
  bundle: AdaptedAnalysisBundle,
): ReportSectionData[] {
  const defaults = defaultSectionsForTemplate(plan.template);
  const requested = plan.sections?.length ? plan.sections : plan.template === "commerce"
    ? consumerSections(commerceSectionOrder(defaults, plan.question || plan.focus || plan.topic), [plan.question,plan.focus,plan.topic].join(" ")) : defaults;
  const catalogMap = new Map(REPORT_MODULE_CATALOG.map((m) => [m.id, m]));
  const primaryScopeId = bundle.scopes[0]?.id ?? "S1";

  // Always guarantee executive_summary (unless pure data omits it cleanly), scope_overview, and sources_appendix
  const orderedIds: string[] = [];
  if (!requested.includes("executive_summary")) orderedIds.push("executive_summary");
  for (const id of requested) {
    if (!orderedIds.includes(id)) orderedIds.push(id);
  }
  if (!orderedIds.includes("scope_overview")) orderedIds.splice(1, 0, "scope_overview");
  if (!orderedIds.includes("sources_appendix")) orderedIds.push("sources_appendix");

  const assembled = orderedIds.map((id): ReportSectionData => {
    if (id === "sources_appendix") return buildAppendixSection(bundle.scopes, bundle.evidence);
    const existing = bundle.sectionsById.get(id);
    if (existing) return existing;
    const spec = catalogMap.get(id);
    return {
      id,
      moduleId: id,
      title: spec?.title ?? id,
      description: spec?.description ?? "",
      scopeId: primaryScopeId,
      state: id === "executive_summary" || id === "business_actions" ? "ready" : "unsupported_source",
      stateMessage:
        id === "executive_summary"
          ? "基于已校验章节综合生成核心摘要。"
          : id === "business_actions"
            ? "基于已校验观察提出后续核查与行动方向。"
            : "当前所选数据源或样本范围暂不适用该分析模块，已在报告中诚实说明。",
      engineSource: spec?.engineSource ?? "system",
      unit: "",
      denominatorLabel: "当前研究范围",
      sampleCount: bundle.scopes[0]?.analyzedCount ?? 0,
      metrics: [],
      charts: [],
      evidenceIds: [],
      method: "受控模板模块",
      warnings: [],
      pinned: spec?.pinned,
    };
  });

  // Demote non-pinned empty/insufficient chapters below active data chapters, before business_actions & sources_appendix
  const leadIds = new Set(["executive_summary", "scope_overview"]);
  const tailIds = new Set(["business_actions", "sources_appendix"]);
  const isDemoted = (sec: ReportSectionData) =>
    !sec.pinned &&
    !leadIds.has(sec.id) &&
    !tailIds.has(sec.id) &&
    (sec.state === "insufficient_data" || sec.state === "unsupported_source") &&
    sec.charts.length === 0;

  const lead = assembled.filter((s) => leadIds.has(s.id));
  const activeMid = assembled.filter((s) => !leadIds.has(s.id) && !tailIds.has(s.id) && !isDemoted(s));
  const demotedMid = assembled.filter((s) => isDemoted(s));
  const tail = assembled.filter((s) => tailIds.has(s.id));
  if (plan.detailLevel === "compact") {
    const supported = activeMid.filter(section => section.pinned || section.state === "ready" || section.state === "exploratory");
    const omitted = [...activeMid, ...demotedMid].filter(section => !supported.includes(section));
    const overview = lead.find(section => section.id === "scope_overview");
    if (overview && omitted.length) {
      overview.warnings = [...overview.warnings, `精简版省略资料不足或暂不可用的章节：${omitted.map(section => section.title).join("、")}。`];
    }
    return [...lead, ...supported, ...tail];
  }
  return [...lead, ...activeMid, ...demotedMid, ...tail];
}

async function waitForCollectionJob(
  pool: Pool,
  jobId: string,
  runId: string,
  deadline: number,
): Promise<{ status: string; batchId: string | null; insertedCount: number; processedCount: number; error: string | null }> {
  for (;;) {
    const { rows: [job] } = await pool.query<{
      status: string;
      records_inserted: number | null;
      records_processed: number | null;
      error: string | null;
      batch_id: string | null;
      finished_at: Date | null;
    }>(
      `SELECT j.status, j.records_inserted, j.records_processed, j.error, j.finished_at,
              (SELECT cb.id FROM collection_batch cb WHERE cb.job_id = j.id AND cb.discarded_at IS NULL LIMIT 1) AS batch_id
       FROM source_collection_job j WHERE j.id = $1`,
      [jobId],
    );
    if (!job) return { status: "failed", batchId: null, insertedCount: 0, processedCount: 0, error: "Collection job not found" };
    if (["succeeded", "completed", "failed", "cancelled", "blocked"].includes(job.status) &&
        (!job.finished_at || job.finished_at.getTime() <= deadline)) {
      return {
        status: job.status,
        batchId: job.batch_id,
        insertedCount: job.records_inserted ?? 0,
        processedCount: job.records_processed ?? 0,
        error: collectionDiagnostic(job.error),
      };
    }
    if (await isRunCancelled(pool, runId)) {
      return { status: 'canceled', batchId: null, insertedCount: 0, processedCount: 0, error: 'User cancelled' };
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    await new Promise<void>((resolve) => setTimeout(resolve, Math.min(2000, remaining)));
  }
  return { status: "timeout", batchId: null, insertedCount: 0, processedCount: 0, error: "Collection job timed out" };
}

export async function executeReportRun(
  deps: ReportOrchestratorDeps,
  runId: string,
  options?: { deliverPureDataOnly?: boolean; retryFrom?: "analysis" | "writing"; regenerateSectionId?: string; focusOverride?: string;
    recovery?: boolean; retryFailedWriting?: boolean; acknowledgeUnknownUsage?: boolean },
): Promise<void> {
  const { pool, archiveRuntime, providers } = deps;
  const { rows: [runRow] } = await pool.query<ReportRunRow>("SELECT * FROM report_run WHERE id = $1", [runId]);
  if (!runRow || runRow.report_id || runRow.state === "canceled") return;
  // Recovery candidates can become terminal while waiting for the per-run
  // advisory lock. Never restart a completed analysis or a failed paid action.
  if (!options?.retryFrom && !["preparing","collecting","analyzing","writing","cancel_requested"].includes(runRow.state)) return;
  if (runRow.cancel_requested) {
    const job = runRow.step_progress_json?.collectionJobId;
    if (typeof job === "string") await cancelUnstartedResearchCollection(pool, job, runRow.owner_user_id);
    await cancelReportCollectionItems(pool, runRow.step_progress_json ?? {}, runRow.owner_user_id);
    await updateRunState(pool, runId, { state: "canceled", stageLabel: "任务已取消", finishedAt: true, stepProgress: runRow.step_progress_json });
    return;
  }

  const actor = await hydrateActorByUserId(pool, runRow.owner_user_id);
  if (!actor) {
    await updateRunState(pool, runId, {
      state: "failed",
      stageLabel: "账号授权已失效，任务已停止",
      errorCode: "actor_revoked",
      errorMessage: "创建者账号已停用或无权执行该任务",
      finishedAt: true,
    });
    return;
  }

  const plan = runRow.plan_json as unknown as ReportRunCreateInputType;
  const executionKind = runRow.plan_json.executionKind;
  const analysisOnly = executionKind === "analysis";
  const collectionOnly = executionKind === "collection";
  const lang = plan.language ?? "zh";
  const progress: Record<string, unknown> = { ...(runRow.step_progress_json ?? {}) };
  const savedAttempt = progress.modelAttempt as { pending?: string[] } | undefined;
  const modelPending = Array.isArray(savedAttempt?.pending) ? savedAttempt.pending.filter((id) => typeof id === 'string') : undefined;
  if (options?.recovery && runRow.state === 'writing' && !plan.skipLlm && (!modelPending || modelPending.length)) {
    await updateRunState(pool, runId, { state: 'needs_action', stageLabel: '上次模型请求结果待确认，已停止自动重发',
      errorCode: 'llm_outcome_unconfirmed', errorMessage: '已保存分析与成功章节。请核对用量后确认重试，或交付已有纯数据结果。',
      llmUsage: { ...(runRow.llm_usage_json ?? {}), hasUnknownUsage: true, hasUnconfirmedOutcome: true } });
    return;
  }
  if (options?.acknowledgeUnknownUsage) {
    progress.modelAttempt = { pending: [] };
    progress.modelAttemptAcknowledgedAt = new Date().toISOString();
  }
  const collection = progress.skipCollection === true ? undefined : plan.collectionAction;
  const collectionItems = progress.skipCollection === true ? [] : validateReportCollectionItems(plan);
  const hasCollection = Boolean(collection?.enabled || collectionItems.length);

  try {
    let atlas:Record<string,any>|undefined;
    if(runRow.plan_json.atlas){
      const engine=await import('../research/service.js')
      atlas=await engine.executeResearch(deps,actor,runId,runRow.plan_json.atlas as Record<string,any>,async(percent,message)=>{
        if(await isRunCancelled(pool,runId))fail(409,'research_canceled')
        await updateRunState(pool,runId,{state:'analyzing',stageLabel:message,stepProgress:{...progress,percent}})
      })
      if(!atlas)fail(404,'research_missing')
      progress.studyId=atlas.study_id
      progress.percent=100
      progress.analyzedDocuments=atlas.knowledge.quality.evidence
      if(analysisOnly){
        const delta=atlas.knowledge.quality.delta
        const label=delta?(delta.added?'新增 '+delta.added+' 条精读材料，待复核':'没有新增命中，保留上期结论'):'研究快照已就绪'
        await updateRunState(pool,runId,{state:'ready',stageLabel:label,finishedAt:true,stepProgress:progress})
        return
      }
      plan.primarySource='explore_study'
      plan.reuseStudyId=atlas.study_id
    }
    let projectId = runRow.project_id ?? plan.projectId ?? null;
    let archiveRefId = plan.archiveRefId ?? null;
    if (progress.skipCollection === true && Array.isArray(progress.collectionItems)) {
      const cutoff = Math.min(Date.now(), typeof progress.collectionDeadline === 'number' ? progress.collectionDeadline : Infinity);
      const items = progress.collectionItems as CollectionItemProgress[];
      const outcomes = await Promise.all(items.map((item) => item.jobId ? waitForCollectionJob(pool, item.jobId, runId, cutoff) : Promise.resolve(null)));
      outcomes.forEach((outcome, index) => { if (outcome) Object.assign(items[index], outcome); });
      summarizeCollectionItems(progress, items);
      progress.analysisCutoff = new Date(cutoff).toISOString();
      await updateRunState(pool, runId, { stepProgress: progress });
    }
    let batchIds = [...new Set([...(plan.batchIds ?? []), ...(Array.isArray(progress.collectionBatchIds) ? progress.collectionBatchIds as string[] : [])])];
    const supplementalMaterial = () => [...(plan.supplementalMaterial ?? []), ...(Array.isArray(progress.collectionItems) ? (progress.collectionItems as CollectionItemProgress[])
      .flatMap((item) => item.batchId ? [{ batchId: item.batchId, query: item.target, role: item.role }] : []) : [])];
    const reuseId = plan.primarySource === "explore_study" ? plan.reuseStudyId : undefined;
    if(reuseId?.startsWith('atlas_')){
      if(!atlas)atlas=await (await import('../research/service.js')).readArtifact(deps,actor,reuseId)
      if(!atlas)fail(404,'study_not_found')
      progress.studyId=reuseId
      plan.skipLlm=true
      if(process.env.ATLAS_WRITE!=='1')fail(403,'research_read_only')
      if(runRow.schedule_id&&(process.env.ATLAS_SCHEDULE!=='1'||atlas.disposition!=='approved'))fail(409,'atlas_not_approved')
    }

    // ---------------- PHASE 1: Preparing (Auto-create/reuse project, attach batches/archiveRef) ----------------
    const hasExistingSnapshot = Boolean(runRow.snapshot_json && options?.retryFrom !== "analysis");
    if (!hasExistingSnapshot) {
      await updateRunState(pool, runId, {
        state: "preparing",
        stageLabel: "正在组织研究空间与数据范围",
        startedAt: true,
        errorCode: null,
        errorMessage: null,
        stepProgress: { ...progress, stageIndex: 1, totalStages: hasCollection ? 5 : 4 },
      });

      if (collection?.enabled && !collection.confirmed) {
        await updateRunState(pool, runId, {
          state: "needs_action",
          stageLabel: "等待确认补充采集方案",
          errorCode: "collection_unconfirmed",
          errorMessage: "执行外部补充采集前需要明确确认预算与采集范围",
        });
        return;
      }

      if (plan.mode === "continuous" && !projectId && !runRow.schedule_id) {
        const autoName = `${(plan.topic || plan.title).slice(0, 60)} · ${new Date().toISOString().slice(0, 10)}`;
        try {
          projectId = await transaction(pool, async (client) => {
            const created = await writeProject(client, actor, {
              name: autoName,
              description: plan.question || plan.focus || `由报告任务自动创建：${plan.title}`,
              datasetMode: "batch",
              visibility: "private",
              originKind: "tracking",
              researchGoal: plan.question || plan.topic,
            });
            await updateRunState(client, runId, { projectId: created.id });
            return created.id;
          });
        } catch (projErr) {
          // If viewer hit project quota limit, pause cleanly as needs_action (preserve draft/run!)
          await updateRunState(pool, runId, {
            state: "needs_action",
            stageLabel: "自动创建研究项目受限，请处理后继续",
            errorCode: "project_create_failed",
            errorMessage: projErr instanceof Error ? projErr.message : "无法自动创建研究项目（可能已达项目上限）",
          });
          return;
        }
      } else if (projectId) {
        // Verify project is readable; if writable, we can attach batches/archiveRef
        const proj = await projectSources(pool, actor, projectId);
        if (!isBrief(plan) && !runRow.schedule_id && proj.can_edit && batchIds.length > 0 && proj.dataset_mode === "batch") {
          for (const bid of batchIds) {
            await attachBatchToProject(pool, actor, projectId, bid).catch(() => {});
          }
        }
      }

      if (plan.mode === "continuous" && plan.tracking?.confirmed && projectId && !runRow.schedule_id && !progress.trackingScheduleId) {
        const savedStudy = plan.primarySource === "explore_study" && plan.reuseStudyId && archiveRuntime
          ? await archiveRuntime.loadStudy(actor, plan.reuseStudyId) : null;
        const savedMode = savedStudy?.request.sourceMode;
        const primarySource = plan.primarySource === "explore_study"
          ? savedMode === "platforms" || savedMode === "reddit_pool" || savedMode === "archive" ? savedMode
            : savedMode === "project_content" ? "project" : "pg_content"
          : plan.primarySource;
        await transaction(pool, async (client) => {
          const schedule = await createSchedule(client, actor, {
            name: `${plan.title.slice(0, 145)}（定期）`, projectId, monitorId: plan.monitorId, template: plan.template,
            cadence: plan.tracking!.cadence, config: {
              primarySource, topic: plan.topic, question: plan.question, focus: plan.focus, language: plan.language,
              sections: plan.sections, sourceGroup: plan.sourceGroup, englishQuery: plan.englishQuery,
              retrievalPlan: savedStudy?.request.retrievalPlan ?? plan.retrievalPlan,
              retrievalWidth: savedStudy?.request.retrievalWidth ?? plan.retrievalWidth,
              useModelTerms: savedStudy?.request.useModelTerms ?? plan.useModelTerms,
              analysisFocus:savedStudy?.request.analysisFocus ?? plan.analysisFocus,
              groupBy: savedStudy?.request.groupBy ?? plan.groupBy, accelMode: savedStudy?.request.accelMode ?? plan.accelMode,
              useV2Sentiment: savedStudy?.request.useV2Sentiment ?? plan.useV2Sentiment,
              platforms: savedStudy?.request.platforms ?? plan.platforms, profile: savedStudy?.request.profile ?? plan.profile,
              subreddits: savedStudy?.request.subreddits ?? plan.subreddits, includeComments: savedStudy?.request.includeComments ?? plan.includeComments,
              sampleLimit: savedStudy?.request.limit ?? plan.sampleLimit, skipLlm: plan.skipLlm, windowMode: "period",
            },
          }, runId);
          progress.trackingScheduleId = schedule.id;
          await updateRunState(client, runId, { stepProgress: progress });
        });
      }

      // Attach batches to newly auto-created project
      if (projectId && batchIds.length > 0 && !plan.projectId) {
        for (const bid of batchIds) {
          await attachBatchToProject(pool, actor, projectId, bid).catch(() => {});
        }
      }

      // Create archive reference if using archive primary source & writable project
      if (projectId && plan.primarySource === "archive" && !archiveRefId && archiveRuntime) {
        const st = await archiveRuntime.checkStatus(actor);
        if (st.available && st.version && st.months.length > 0) {
          const parsed = parseResearchQuery({ topic: plan.topic, englishQuery: plan.englishQuery, retrievalPlan: plan.retrievalPlan });
          try {
            const ref = await archiveRuntime.ensureProjectArchiveRef(actor, projectId, {
              archiveId: "reddit-local-corpus",
              version: st.version,
              scope: {
                months: st.months,
                query: parsed.englishQuery || plan.topic,
                subreddits: plan.subreddits ?? [],
                from: plan.from ?? null,
                to: plan.to ?? null,
              },
            });
            archiveRefId = ref.id;
          } catch {
            // Read-only shared project: continue archive analysis without mutating project
          }
        }
      }

      // ---------------- PHASE 2: Optional Real Collection (F03) ----------------
      if (collectionItems.length) {
        const originalRequest = reuseId && archiveRuntime ? (await archiveRuntime.loadStudy(actor, reuseId)).request : null;
        if ((originalRequest?.supplementalMaterial?.length ?? 0) + (plan.supplementalMaterial?.length ?? 0) + collectionItems.length > 12) fail(422, 'research_supplemental_scope_limit');
        const researchMode = originalRequest?.sourceMode ?? plan.primarySource;
        const selectedPlatforms = originalRequest?.platforms ?? plan.platforms;
        if (collectionItems.some(({ action }) => (selectedPlatforms?.length && !selectedPlatforms.includes(action.platform)) ||
          (['archive', 'reddit_pool', 'reddit_api'].includes(researchMode) && action.platform !== 'reddit') ||
          (researchMode === 'x_api' && action.platform !== 'x') || researchMode === 'info_stream' || researchMode === 'stories')) {
          await updateRunState(pool, runId, { state: 'needs_action', stageLabel: '补采平台超出当前研究范围', errorCode: 'collection_outside_research_scope' });
          return;
        }
        await updateRunState(pool, runId, { state: 'collecting', stageLabel: `正在执行 ${collectionItems.length} 项已确认补充采集`,
          stepProgress: { ...progress, stageIndex: 2, totalStages: 5 } });
        try {
          const outcome = await executeCollectionItems({ pool, providers: providers ?? [], runId, items: collectionItems,
            createdAt: runRow.created_at, projectId, from: originalRequest?.from ?? plan.from, to: originalRequest?.to ?? plan.to,
            progress, refreshActor: () => hydrateActorByUserId(pool, runRow.owner_user_id),
            wait: (jobId, deadline) => waitForCollectionJob(pool, jobId, runId, deadline) });
          if (outcome.canceled) {
            await updateRunState(pool, runId, { state: 'canceled', stageLabel: '任务已取消', finishedAt: true });
            return;
          }
          for (const item of outcome.items) if (item.batchId) {
            batchIds = [...new Set([...batchIds, item.batchId])];
            if (projectId) await attachBatchToProject(pool, actor, projectId, item.batchId).catch(() => {});
          }
        } catch (error) {
          await updateRunState(pool, runId, { state: 'needs_action', stageLabel: '部分补采需要处理；已提交项目保留原任务',
            errorCode: 'collection_submit_failed', errorMessage: error instanceof Error ? error.message : '补采未完成' });
          return;
        }
      } else if (collection?.enabled) {
        const reusedRequest = reuseId && archiveRuntime ? (await archiveRuntime.loadStudy(actor, reuseId)).request : null;
        const researchMode = reusedRequest?.sourceMode ?? plan.primarySource;
        const selectedPlatforms = reusedRequest?.platforms ?? plan.platforms;
        if ((selectedPlatforms?.length && !selectedPlatforms.includes(collection.platform)) ||
            (["archive", "reddit_pool", "reddit_api"].includes(researchMode) && collection.platform !== "reddit") ||
            (researchMode === "x_api" && collection.platform !== "x") ||
            researchMode === "info_stream" || researchMode === "stories") {
          await updateRunState(pool, runId, {
            state: "needs_action", stageLabel: "补采平台超出当前研究范围",
            errorCode: "collection_outside_research_scope", errorMessage: "请选择研究范围内的平台，或使用已有资料继续。",
          });
          return;
        }
        await updateRunState(pool, runId, {
          state: "collecting",
          stageLabel: `正在提交并执行补充采集（${collection.platform.toUpperCase()} · ${collection.targetValue}）`,
          stepProgress: { ...progress, stageIndex: 2, totalStages: 5, collectionTarget: collection.targetValue },
        });
        try {
          const ca = collection;
          let jobId = typeof progress.collectionJobId === "string" ? progress.collectionJobId : undefined;
          const provider = resolveEnabledProviderForPlatform(providers ?? [], ca.platform);
          if (!jobId && !provider) {
            await updateRunState(pool, runId, {
              state: "needs_action",
              stageLabel: "补充采集渠道暂不可用",
              errorCode: "collection_provider_unavailable",
              errorMessage: `平台 ${ca.platform.toUpperCase()} 当前无已启用且配置有效凭证的采集渠道，可改用已有资料继续生成报告。`,
            });
            return;
          }
          const deadline = typeof progress.collectionDeadline === "number" ? progress.collectionDeadline : Date.now() + 120_000;
          if (!jobId) {
            progress.collectionDeadline = deadline;
            await updateRunState(pool, runId, { stepProgress: progress });
            const researchFrom = reusedRequest?.from ?? plan.from;
            const researchTo = reusedRequest?.to ?? plan.to;
            const toMs = researchTo ? Math.min(runRow.created_at.getTime(), Date.parse(researchTo)) : runRow.created_at.getTime();
            const fromMs = researchFrom ? Math.max(toMs - (ca.lookbackDays ?? 7) * 86_400_000, Date.parse(researchFrom)) :
              toMs - (ca.lookbackDays ?? 7) * 86_400_000;
            if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || fromMs >= toMs) fail(422, "invalid_collection_window");
            const enqueued = await transaction(pool, async (client) => {
              const { rows: [current] } = await client.query<{ cancel_requested: boolean }>(
                "SELECT cancel_requested FROM report_run WHERE id=$1 FOR UPDATE", [runId],
              );
              if (!current || current.cancel_requested) return null;
              const queued = await enqueueOnDemandCollection(client, actor, providers ?? [], {
                platform: ca.platform as "reddit" | "x" | "bluesky",
                targetType: ca.targetType === "keyword" ? "search" : ca.targetType,
                targetValue: ca.targetValue,
                projectId: projectId ?? undefined,
                limit: ca.limit,
                from: new Date(fromMs).toISOString(),
                to: new Date(toMs).toISOString(),
                includeComments: Boolean(ca.includeComments),
                requestKey: `report-run:${runId}:collect`,
              });
              await updateRunState(client, runId, { stepProgress: { ...progress, collectionJobId: queued.jobId,
                collectionSourceId: queued.sourceId, collectionStatus: "running" } });
              return queued;
            });
            if (!enqueued) {
              await updateRunState(pool, runId, { state: "canceled", stageLabel: "任务已取消", finishedAt: true });
              return;
            }
            jobId = enqueued.jobId;
            progress.collectionSourceId = enqueued.sourceId;
            progress.collectionJobId = jobId;
            if (enqueued.created) await notifyChannel(pool, "collection_jobs_ready");
          }
          const outcome = await waitForCollectionJob(pool, jobId, runId, deadline);
          if (outcome.status === "canceled") {
            await cancelUnstartedResearchCollection(pool, jobId, actor.userId);
            await updateRunState(pool, runId, { state: "canceled", stageLabel: "任务已取消", finishedAt: true });
            return;
          }
          if (outcome.batchId) {
            batchIds = [...new Set([...batchIds, outcome.batchId])];
            if (projectId) await attachBatchToProject(pool, actor, projectId, outcome.batchId).catch(() => {});
          }
          progress.collectionJobId = jobId;
          progress.collectionStatus = outcome.status;
          progress.collectionBatchId = outcome.batchId;
          progress.collectionInserted = outcome.insertedCount;
          progress.collectionProcessed = outcome.processedCount;
          progress.collectionZeroNew = outcome.insertedCount === 0 && outcome.processedCount === 0;
          await updateRunState(pool, runId, { stepProgress: progress });
        } catch (colErr) {
          await updateRunState(pool, runId, {
            state: "needs_action",
            stageLabel: "补充采集提交失败",
            errorCode: "collection_submit_failed",
            errorMessage: colErr instanceof Error ? colErr.message : "未能提交采集任务",
          });
          return;
        }
      }
    }

    if (await isRunCancelled(pool, runId)) {
      await updateRunState(pool, runId, { state: "canceled", stageLabel: "任务已取消", finishedAt: true });
      return;
    }

    if (collectionOnly) {
      const success = progress.collectionStatus === "succeeded" || progress.collectionStatus === "completed";
      await updateRunState(pool, runId, {
        state: success ? "ready" : "needs_action", finishedAt: success,
        stageLabel: success ? "持续采集已完成" : "持续采集需要处理",
        errorCode: success ? null : String(progress.collectionStatus ?? "collection_unavailable"),
        stepProgress: progress,
      });
      return;
    }

    if (analysisOnly) {
      const standalone = !runRow.schedule_id && !projectId;
      if ((!projectId && !standalone) || !archiveRuntime) fail(503, "scheduled_analysis_unavailable");
      const granted = runRow.plan_json.grantedSources;
      if (standalone && Array.isArray(granted)) {
        actor.allowedSourceIds = granted.filter((id): id is string =>
          typeof id === 'string' && (!actor.allowedSourceIds || actor.allowedSourceIds.includes(id)));
        if (!actor.allowedSourceIds.length) fail(403, "run_source_revoked");
      }
      progress.analysisOnly = true;
      await updateRunState(pool, runId, { state: "analyzing", stageLabel: standalone ? "正在分析已有资料" : "正在更新项目研究结果", stepProgress: progress });
      const primary = plan.primarySource;
      const sourceMode = primary === "project" ? "project_content" : primary === "stories" ? "info_stream"
        : primary === "archive" || primary === "reddit_pool" || primary === "pg_content"
          ? primary === "pg_content" ? "live_content" : primary : "platforms";
      const study = await archiveRuntime.runExplore(actor, {
        query: plan.topic, purpose: plan.question ?? plan.focus, sourceMode,
        projectId: sourceMode === "project_content" ? projectId ?? undefined : undefined,
        sourceIds: plan.sourceIds, batchIds: plan.batchIds,
        from: plan.from, to: plan.to, cutoff: runRow.created_at.toISOString(),
        platforms: plan.platforms, subreddits: plan.subreddits, profile: plan.profile,
        retrievalPlan: plan.retrievalPlan, retrievalWidth: plan.retrievalWidth, useModelTerms: plan.useModelTerms,
        analysisFocus:plan.analysisFocus, groupBy: plan.groupBy, accelMode: plan.accelMode, useV2Sentiment: plan.useV2Sentiment,
        includeComments: plan.includeComments, limit: plan.sampleLimit,
      });
      if (await isRunCancelled(pool, runId)) {
        await updateRunState(pool, runId, { state: "canceled", stageLabel: "任务已取消", finishedAt: true });
        return;
      }
      const n = study.sourceProfile.analyzedDocuments;
      if (n === 0) {
        await updateRunState(pool, runId, {
          state: "needs_action", stageLabel: standalone ? "当前范围没有有效样本，请调整关键词或时间范围" : "本周期暂无有效样本", errorCode: "research_no_usable_material", stepProgress: progress,
        });
        return;
      }
      const refreshedActor = await hydrateActorByUserId(pool, runRow.owner_user_id);
      if (!refreshedActor) fail(403, "actor_revoked");
      if (projectId) await archiveRuntime.saveStudyToProject(refreshedActor, study.studyId, projectId);
      else {
        await archiveRuntime.loadStudy(refreshedActor, study.studyId);
        await archiveRuntime.retainStudy(refreshedActor, study.studyId);
      }
      await updateRunState(pool, runId, { state: "ready", stageLabel: standalone ? "研究快照已就绪" : "本周期分析已更新", finishedAt: true,
        dataVersion: study.dataVersion, stepProgress: { ...progress, studyId: study.studyId, analyzedDocuments: n } });
      return;
    }

    // ---------------- PHASE 3: Analyzing (Reuse or run real engines) ----------------
    let scopes: ReportScopeSummary[] = [];
    let orderedSections: ReportSectionData[] = [];
    let evidence: ReportEvidenceItem[] = [];
    let dataVersion = runRow.data_version;

    if (hasExistingSnapshot && runRow.snapshot_json) {
      const snap = runRow.snapshot_json as {
        scopes: ReportScopeSummary[];
        sections: ReportSectionData[];
        evidence: ReportEvidenceItem[];
      };
      scopes = snap.scopes ?? [];
      orderedSections = snap.sections ?? [];
      evidence = snap.evidence ?? [];
      if(atlas&&typeof runRow.plan_json.regeneratedSectionId==='string'){
        const target=orderedSections.find(s=>s.id===runRow.plan_json.regeneratedSectionId)
        if(target?.narrative){
          const block=atlas.knowledge.analysis[target.id.replace(/^atlas_/,'')]
          const q=atlas.knowledge.quality
          const lead=block?.rows[0]
          const context=lead?[lead.object,lead.scene,lead.theme,lead.action,lead.left,lead.right,lead.kind,lead.mode].filter(Boolean).join(' · '):''
          const caption=lead?'首组「'+context+'」见于 '+lead.n+' 个讨论串，涉及 '+lead.point.total+' 条发言。':'本稿覆盖 '+q.threads+' 个有记录的讨论串，完整复核应包含反例。'
          target.narrative.summary=[target.description,caption,'仅按已存快照重新整理，未增加样本。'].filter(Boolean).join(' ')
        }
      }
    } else {
      await updateRunState(pool, runId, {
        state: "analyzing",
        stageLabel: isBrief(plan) ? "正在核对原文与研究范围" : "正在执行真实数据分析与证据抽样",
        stepProgress: { ...progress, stageIndex: hasCollection ? 3 : 2, totalStages: hasCollection ? 5 : 4 },
      });

      let bundle: AdaptedAnalysisBundle;
      const refreshedActor = await hydrateActorByUserId(pool, runRow.owner_user_id);
      if (!refreshedActor) fail(403, "actor_revoked");
      const brief = isBrief(plan);
      const granted = runRow.plan_json.grantedSources;
      if (brief && Array.isArray(granted)) {
        refreshedActor.allowedSourceIds = granted.filter((id): id is string =>
          typeof id === "string" && (!refreshedActor.allowedSourceIds || refreshedActor.allowedSourceIds.includes(id)));
        if (!refreshedActor.allowedSourceIds.length) fail(403, "run_source_revoked");
      }
      const parsed = parseResearchQuery({ topic: plan.topic, question: brief ? undefined : plan.question, englishQuery: plan.englishQuery, retrievalPlan: plan.retrievalPlan });
      const adapt = async (study:Parameters<typeof adaptExploreAnalysis>[0], meta:NonNullable<Parameters<typeof adaptExploreAnalysis>[3]>) => {
        if (!brief) return adaptExploreAnalysis(study, refreshedActor, archiveRuntime, meta);
        if (!archiveRuntime) fail(503, "analysis_unavailable");
        return buildDecisionReport(plan, await studyMaterial(study, refreshedActor, archiveRuntime, meta));
      };

      if (plan.selectedScope) {
        if (!brief) fail(422, 'invalid_selected_scope');
        bundle = buildDecisionReport(plan, await selectedMaterial(pool, refreshedActor, plan.selectedScope));
      } else if (plan.primarySource === "stories") {
        bundle = await adaptStoriesAnalysis(pool, refreshedActor, plan);
      } else if (plan.primarySource === "monitor" && plan.monitorId) {
        const days = plan.from && plan.to ? Math.max(1, Math.ceil((Date.parse(plan.to) - Date.parse(plan.from)) / 86_400_000)) : 14;
        bundle = await adaptMonitorAnalysis(pool, refreshedActor, plan.monitorId, days);
      } else if (reuseId) {
        if (!archiveRuntime) fail(503, "Analysis runtime unavailable");
        const original = await archiveRuntime.loadStudy(refreshedActor, reuseId);
        let saved = original;
        const supplementalBatches = Array.isArray(progress.collectionBatchIds) ? progress.collectionBatchIds as string[]
          : typeof progress.collectionBatchId === 'string' ? [progress.collectionBatchId] : [];
        const supplementalSources = Array.isArray(progress.collectionSourceIds) ? progress.collectionSourceIds as string[]
          : typeof progress.collectionSourceId === 'string' ? [progress.collectionSourceId] : [];
        if (supplementalBatches.length && Number(progress.collectionProcessed) > 0) {
          const request = original.request;
          const analysisCutoff = typeof progress.analysisCutoff === "string" ? progress.analysisCutoff : new Date().toISOString();
          progress.analysisCutoff = analysisCutoff;
          await updateRunState(pool, runId, { stepProgress: progress });
          const fresh = await archiveRuntime.runExplore(refreshedActor, {
            ...request,
            runId: `rep_${runId.replace(/-/g, "").slice(0, 16)}`,
            cutoff: analysisCutoff,
            sourceMode: request.sourceMode === "archive" && !request.archiveRefId ? "reddit_pool" : request.sourceMode,
            batchIds: request.batchIds?.length ? [...new Set([...request.batchIds, ...supplementalBatches])] : undefined,
            sourceIds: request.sourceIds?.length ? [...new Set([...request.sourceIds, ...supplementalSources])] : request.sourceIds,
            useModelTerms: false,
            supplementalMaterial: [...(request.supplementalMaterial ?? []), ...supplementalMaterial()],
          });
          saved = await archiveRuntime.loadStudy(refreshedActor, fresh.studyId);
        }
        bundle = atlas ? (await import('../research/report.js')).atlasBundle(atlas,saved.request.researchAccess) : await adapt(saved.response, {
          projectId: saved.projectId ?? projectId,
          archiveRefId: saved.archiveRefId ?? archiveRefId,
          researchAccess: saved.request.researchAccess,
          requestedWindow: { from: saved.request.from ?? null, to: saved.request.to ?? null },
        });
      } else {
        if (!archiveRuntime) fail(503, "Analysis runtime unavailable");
        const sourceMode =
          plan.primarySource === "archive" || plan.primarySource === "reddit_pool" || plan.primarySource === "platforms"
            ? plan.primarySource
            : plan.primarySource === "project" && projectId
              ? "project_content"
              : "live_content";
        const analysisCutoff = typeof progress.analysisCutoff === "string" ? progress.analysisCutoff : new Date(
          progress.collectionStatus === "timeout" && typeof progress.collectionDeadline === "number"
            ? progress.collectionDeadline : Date.now(),
        ).toISOString();
        progress.analysisCutoff = analysisCutoff;
        await updateRunState(pool, runId, { stepProgress: progress });
        const exploreRes = await archiveRuntime.runExplore(refreshedActor, {
          runId: `rep_${runId.replace(/-/g, "").slice(0, 16)}`,
          query: sourceMode === "platforms" || sourceMode === "reddit_pool" ? plan.topic
            : plan.englishQuery?.trim() ||
              (sourceMode === "archive"
                ? parsed.englishQuery || plan.topic
                : parsed.pgTerms.length > 0
                  ? parsed.pgTerms.join(" OR ")
                  : plan.topic || ""),
          purpose: brief ? undefined : plan.question || plan.focus,
          retrievalWidth: plan.retrievalWidth,
          useModelTerms: brief ? false : plan.useModelTerms,
          retrievalPlan: plan.retrievalPlan,
          supplementalMaterial: supplementalMaterial(),
          sourceMode,
          projectId: sourceMode === "project_content" || (archiveRefId && sourceMode !== "live_content") ? (projectId ?? undefined) : undefined,
          archiveRefId: (sourceMode === "archive" || sourceMode === "reddit_pool" || sourceMode === "platforms") ? (archiveRefId ?? undefined) : undefined,
          batchIds: plan.batchIds?.length ? batchIds : undefined,
          sourceIds: plan.sourceIds?.length ? [...new Set([...plan.sourceIds,
            ...(Array.isArray(progress.collectionSourceIds) ? progress.collectionSourceIds as string[] : typeof progress.collectionSourceId === 'string' ? [progress.collectionSourceId] : [])])] : undefined,
          cutoff: analysisCutoff,
          subreddits: plan.subreddits?.length ? plan.subreddits : undefined,
          from: plan.from ?? null,
          to: plan.to ?? null,
          platforms: plan.platforms?.length ? plan.platforms : undefined,
          profile: plan.profile ?? "fast",
          analysisFocus:plan.analysisFocus, groupBy: plan.groupBy, useV2Sentiment: plan.useV2Sentiment,
          accelMode: plan.accelMode,
          includeComments: Boolean(plan.includeComments),
          limit: plan.sampleLimit ?? 2000,
        });
        const saved = await archiveRuntime.loadStudy(refreshedActor, exploreRes.studyId);
        bundle = await adapt(exploreRes, {
          projectId,
          archiveRefId,
          batchIds,
          sourceIds: plan.sourceIds,
          researchAccess: saved.request.researchAccess,
          requestedWindow: { from: saved.request.from ?? null, to: saved.request.to ?? null },
        });

      }

      if (plan.feedSelection?.cards && onlyFeedMetricsChanged(plan.expectedFeedVersion, bundle.dataVersion)) {
        progress.feedMetricsUpdated = true;
      } else if (plan.expectedFeedVersion && plan.expectedFeedVersion !== bundle.dataVersion) {
        await updateRunState(pool, runId, {
          state: "needs_action", stageLabel: "请重新预检来源", errorCode: "feed_selection_changed",
          errorMessage: "列表内容或访问权限在预检后发生变化。请返回报告向导重新核对范围和条数。",
          stepProgress: { ...progress, analyzedDocuments: 0, evidenceCount: 0, stageIndex: 2 },
        });
        return;
      }
      if (!atlas && !bundle.scopes.some((scope) => scope.analyzedCount > 0)) {
        await updateRunState(pool, runId, {
          state: "needs_action", stageLabel: "当前范围暂无可分析资料", errorCode: "research_no_usable_material",
          errorMessage: bundle.scopes.some(scope=>(scope.matchedCount??0)>0) ? "检索命中了资料，但没有记录通过研究范围核对。请检查品类别名、原文语言和排除条件。" : "当前授权范围未找到有效样本，请调整关键词、时间或确认补充资料。",
          stepProgress: { ...progress, analyzedDocuments: 0, evidenceCount: 0, stageIndex: hasCollection ? 3 : 2 },
        });
        return;
      }
      scopes = bundle.scopes;
      evidence = bundle.evidence;
      dataVersion = bundle.dataVersion;
      orderedSections = atlas || brief ? Array.from(bundle.sectionsById.values()) : assembleOrderedSections(plan, bundle);
      const executive=orderedSections.find(s=>s.id==='executive_summary');
      if(executive && bundle.accounts?.length && lang==='zh') executive.accounts=bundle.accounts;

    }

    // All later writes replace step_progress_json, including when resuming a frozen analysis.
    Object.assign(progress, {
      analyzedDocuments: summarizeReportScopes(scopes).analyzedCount,
      analyzedScopeCount: scopes.length,
      evidenceCount: evidence.length,
      sectionsPlanned: orderedSections.length,
    });
    if (!hasExistingSnapshot) {
      await updateRunState(pool, runId, {
        dataVersion,
        snapshot: { scopes, sections: orderedSections, evidence },
        stepProgress: progress,
      });
    }

    if (await isRunCancelled(pool, runId)) {
      await updateRunState(pool, runId, { state: "canceled", stageLabel: "任务已取消", finishedAt: true });
      return;
    }

    // ---------------- PHASE 4: Writing (Real LLM chapter synthesis with checkpoints & pure-data fallback) ----------------
    const decision = orderedSections[0]?.decision;
    const skipLlm = Boolean(decision || plan.skipLlm || options?.deliverPureDataOnly);
    const verifyCurrentAccess = async () => {
      const currentActor = await hydrateActorByUserId(pool, runRow.owner_user_id);
      if (!currentActor) fail(403, "actor_revoked");
      if (projectId) await projectSources(pool, currentActor, projectId);
      for (const scope of scopes) {
        if (scope.researchAccess && archiveRuntime) await archiveRuntime.reverifyResearchAccess(currentActor, scope.researchAccess);
        if (currentActor.allowedSourceIds && scope.sourceIds?.some((id) => !currentActor.allowedSourceIds?.includes(id))) {
          fail(403, "report_source_revoked");
        }
      }
    };
    await verifyCurrentAccess();
    const llmCfg = readReportLlmConfig(skipLlm ? undefined : await deps.resolveReportLlm?.());
    llmCfg.budget=sharedModelBudget(pool,{purpose:"report",runId,scheduleId:runRow.schedule_id});
    llmCfg.beforeRequest = async () => {
      if (await isRunCancelled(pool, runId)) fail(409, "report_run_canceled");
      await verifyCurrentAccess();
    };
    const checkpoints: Record<string, ReportNarrative> = {
      ...((runRow.narrative_checkpoint_json as Record<string, ReportNarrative>) ?? {}),
    };
    if (options?.regenerateSectionId) {
      delete checkpoints[options.regenerateSectionId];
      delete checkpoints.executive_summary;
    }

    const calls: LlmCallMetrics[] = Array.isArray((runRow.llm_usage_json as { calls?: LlmCallMetrics[] })?.calls)
      ? [...((runRow.llm_usage_json as { calls: LlmCallMetrics[] }).calls)]
      : [];
    const sectionStatuses: Record<string, LlmCallMetrics['status']> = { ...((progress.modelSectionStatus as Record<string, LlmCallMetrics['status']>) ?? {}) };
    for (const call of calls) sectionStatuses[call.sectionId] = call.status;
    if (options?.retryFailedWriting) for (const [id, status] of Object.entries(sectionStatuses)) if (status !== 'ok') delete checkpoints[id];
    const pendingIds = new Set<string>((progress.modelAttempt as { pending?: string[] } | undefined)?.pending ?? []);
    const previousUsageUnknown = Boolean(runRow.llm_usage_json?.hasUnknownUsage || runRow.error_code === 'llm_outcome_unconfirmed');
    const summarizeRunUsage = () => {
      const usage = summarizeUsage(llmCfg.model, calls);
      return { ...usage, hasUnknownUsage: previousUsageUnknown || usage.hasUnknownUsage, hasUnconfirmedOutcome: pendingIds.size > 0 };
    };
    let checkpointWrite = Promise.resolve();
    const saveWritingCheckpoint = () => {
      checkpointWrite = checkpointWrite.then(async () => {
        progress.modelAttempt = { pending: [...pendingIds], updatedAt: new Date().toISOString() };
        progress.modelSectionStatus = sectionStatuses;
        await updateRunState(pool, runId, { narrativeCheckpoint: checkpoints, llmUsage: summarizeRunUsage(), stepProgress: { ...progress,
          completedSections: Object.keys(checkpoints).length, totalSections: orderedSections.length } });
      });
      return checkpointWrite;
    };

    const dataChapters = orderedSections.filter(
      (s) => !["executive_summary", "business_actions", "sources_appendix"].includes(s.id),
    );

    let llmSuccessCount = 0;
    let llmErrorCount = 0;

    if (!skipLlm && llmCfg.enabled) {
      await updateRunState(pool, runId, {
        state: "writing",
        stageLabel: `正在分章归纳研究发现（共 ${dataChapters.length} 个数据章节）`,
        stepProgress: { ...progress, stageIndex: hasCollection ? 4 : 3, totalStages: hasCollection ? 5 : 4, completedSections: Object.keys(checkpoints).length, totalSections: orderedSections.length },
      });

      const pendingChapters = dataChapters.filter((sec) => {
        if (checkpoints[sec.id]) {
          sec.narrative = checkpoints[sec.id];
          if (sec.state !== 'unsupported_source' && sec.state !== 'unavailable_dependency') {
            if (sectionStatuses[sec.id] === 'ok') llmSuccessCount++; else llmErrorCount++;
          }
          pendingIds.delete(sec.id);
          return false;
        }
        if (sec.state === "unsupported_source" || sec.state === "unavailable_dependency") {
          sec.narrative = buildPureDataNarrative(sec, lang, plan.detailLevel === "compact");
          checkpoints[sec.id] = sec.narrative;
          return false;
        }
        return true;
      });

      // Bounded parallel section synthesis (maxConcurrency 2-4)
      for (let i = 0; i < pendingChapters.length; i += llmCfg.maxConcurrency) {
        if (await isRunCancelled(pool, runId)) {
          await updateRunState(pool, runId, { state: "canceled", stageLabel: "任务已取消", finishedAt: true });
          return;
        }
        await verifyCurrentAccess();
        const batch = pendingChapters.slice(i, i + llmCfg.maxConcurrency);
        batch.forEach((section) => pendingIds.add(section.id));
        await saveWritingCheckpoint();
        await Promise.all(
          batch.map(async (sec) => {
            const res = await synthesizeSectionNarrative({
              template: plan.template,
              topic: plan.topic,
              question: plan.question || plan.topic,
              focus: options?.focusOverride || plan.focus || "",
              language: lang,
              detailLevel: plan.detailLevel === "compact" ? "compact" : "full",
              scopes,
              section: sec,
              evidence,
              config: llmCfg,
            });
            sec.narrative = res.narrative;
            calls.push(res.call);
            sectionStatuses[sec.id] = res.call.status;
            if (res.call.status === 'ok' || !res.call.usageUnknown) {
              checkpoints[sec.id] = res.narrative;
              pendingIds.delete(sec.id);
            }
            if (res.call.status === 'ok') llmSuccessCount++; else llmErrorCount++;
            await saveWritingCheckpoint();
          }),
        );
      }

      // Cancellation and revoked access take precedence over offering a writing retry.
      if (await isRunCancelled(pool, runId)) {
        await updateRunState(pool, runId, { state: 'canceled', stageLabel: '任务已取消', finishedAt: true });
        return;
      }
      await verifyCurrentAccess();
      // If ALL LLM calls failed with hard network/provider error, pause at needs_action so user can retry writing OR deliver pure data!
      if (llmSuccessCount === 0 && llmErrorCount > 0 && !runRow.schedule_id) {
        const exhausted=calls.some(c=>c.error==="llm_daily_budget_exceeded"||c.error==="llm_schedule_budget_exceeded");
        await updateRunState(pool, runId, {
          state: "needs_action",
          stageLabel: exhausted?"模型可用额度不足，分析结果已保留":"报告文字整理暂不可用，分析结果已完整保留",
          errorCode: "llm_synthesis_failed",
          errorMessage: exhausted?"可用额度不足以覆盖本次请求。请先交付纯数据报告，或在 UTC 零点预算重置后重试。":"AI 文字整理服务暂时超时或不可用。您可以重试文字整理，或直接交付纯数据统计报告。",
          narrativeCheckpoint: checkpoints,
          llmUsage: summarizeRunUsage(),
        });
        return;
      }

      // Synthesize Executive Summary & Business Actions from verified chapters
      await verifyCurrentAccess();
      const synthesisIds = ['executive_summary', ...(orderedSections.some((section) => section.id === 'business_actions') ? ['business_actions'] : [])];
      let synth: Awaited<ReturnType<typeof synthesizeExecutiveSummary>>;
      if (synthesisIds.every((id) => checkpoints[id])) {
        synth = { summaryNarrative: checkpoints.executive_summary, actionsNarrative: checkpoints.business_actions, calls: [] };
      } else {
        for (const id of synthesisIds) if (!checkpoints[id]) pendingIds.add(id);
        await saveWritingCheckpoint();
        synth = await synthesizeExecutiveSummary({
          includeBusinessActions: orderedSections.some((section) => section.id === 'business_actions'),
          completedNarratives: checkpoints,
          onNarrative: async (narrative, call) => {
            calls.push(call);
            sectionStatuses[call.sectionId] = call.status;
            if (call.status === 'ok' || !call.usageUnknown) {
              checkpoints[call.sectionId] = narrative;
              pendingIds.delete(call.sectionId);
            }
            await saveWritingCheckpoint();
          },
          template: plan.template,
          topic: plan.topic,
          question: plan.question || plan.topic,
          focus: options?.focusOverride || plan.focus || "",
          language: lang,
          detailLevel: plan.detailLevel === "compact" ? "compact" : "full",
          scopes,
          verifiedSections: orderedSections,
          evidence,
          config: llmCfg,
        });
      }
      for (const id of synthesisIds) {
        if (sectionStatuses[id] === 'ok') llmSuccessCount++; else llmErrorCount++;
      }
      for (const sec of orderedSections) {
        if (sec.id === "executive_summary") sec.narrative = synth.summaryNarrative;
        if (sec.id === "business_actions") sec.narrative = synth.actionsNarrative;
      }
      await saveWritingCheckpoint();
    } else if (!decision && !atlas) {
      // Pure-data report mode: synthesize substantive cross-section executive summary & actions
      for (const sec of orderedSections) {
        sec.narrative = buildPureDataNarrative(sec, lang, plan.detailLevel === "compact");
      }
      const pureSynth = await synthesizeExecutiveSummary({
        includeBusinessActions: orderedSections.some((section) => section.id === "business_actions"),
        template: plan.template,
        topic: plan.topic,
        question: plan.question || plan.topic,
        focus: options?.focusOverride || plan.focus || "",
        language: lang,
        detailLevel: plan.detailLevel === "compact" ? "compact" : "full",
        scopes,
        verifiedSections: orderedSections,
        evidence,
        config: { ...llmCfg, enabled: false },
      });
      for (const sec of orderedSections) {
        if (sec.id === "executive_summary") sec.narrative = pureSynth.summaryNarrative;
        if (sec.id === "business_actions") sec.narrative = pureSynth.actionsNarrative;
      }
    }

    if(!atlas)applyConsumerSummary(orderedSections,scopes);
    // ---------------- PHASE 5: Persist Report Document Atomically ----------------
    const mode: "llm_verified" | "pure_data" | "partial_llm" =
      atlas?.manifest.modelPolicy==="approved" ? "partial_llm" : skipLlm || !llmCfg.enabled || llmSuccessCount === 0
        ? "pure_data"
        : llmErrorCount > 0 || orderedSections.some(s=>s.accounts?.length&&!s.narrative?.verified)
          ? "partial_llm"
          : "llm_verified";

    const usageSummary = summarizeRunUsage();
    const execSummary = orderedSections.find((s) => s.id === "executive_summary")?.narrative?.summary ?? "";
    await verifyCurrentAccess();

    await transaction(pool, async (client) => {
      const { rows: [current] } = await client.query<Pick<ReportRunRow, "cancel_requested" | "report_id">>(
        "SELECT cancel_requested, report_id FROM report_run WHERE id = $1 FOR UPDATE", [runId],
      );
      if (!current || current.report_id) return;
      if (current.cancel_requested) {
        await updateRunState(client, runId, { state: "canceled", stageLabel: "任务已取消", finishedAt: true });
        return;
      }
      const doc = await insertReportDocumentAtomic(client, {
        ownerUserId: runRow.owner_user_id,
        projectId,
        runId,
        scheduleId: runRow.schedule_id,
        template: plan.template,
        title: plan.title,
        subtitle: summarizeReportScopes(scopes).composition,
        summary: execSummary,
        mode,
        scopes,
        sections: orderedSections,
        evidence,
        reportVersion: typeof runRow.plan_json.regeneratedReportVersion === 'number' ? runRow.plan_json.regeneratedReportVersion : 1,
        provenance: {
          ...(typeof runRow.plan_json.parentReportId === 'string' ? { parentReportId: runRow.plan_json.parentReportId,
            regeneratedSectionId: runRow.plan_json.regeneratedSectionId, reusedCompletedNarratives: Object.keys(runRow.narrative_checkpoint_json ?? {}).length } : {}),
          ...(atlas?{atlasStudyId:atlas.study_id}:{}),
          model:atlas?.manifest.modelPolicy==='approved'?(process.env.ATLAS_LLM_MODEL||process.env.REPORT_LLM_MODEL||llmCfg.model||'deepseek-chat'): mode === "pure_data"  ? null : llmCfg.model,
          promptVersion: [...new Set(calls.map((call) => call.promptVersion ?? 'legacy-unversioned'))].join(' / ') || null,
          schemaVersion: "1.1",
          question: plan.question || plan.topic,
          focus: options?.focusOverride || plan.focus || "",
          detailLevel: plan.detailLevel ?? "full",
          language: lang,
          sectionStatuses,
          mode,
          usage: usageSummary,
          generatedAt: new Date().toISOString(),
        },
      });

      const finalState: ReportRunStateType = doc.mode === "pure_data" && !skipLlm && !llmCfg.enabled ? "pure_data_ready" : "ready";
      await updateRunState(client, runId, {
        state: finalState,
        stageLabel: decision ? (decision.purpose === "digest" ? "检索简报已生成" : "研究简报已生成")
          : mode === "pure_data" ? "纯数据研究报告已生成" : "研究报告已生成",
        projectId,
        reportId: doc.id,
        narrativeCheckpoint: checkpoints,
        llmUsage: usageSummary,
        errorCode: null,
        errorMessage: null,
        stepProgress: {
          ...progress,
          stageIndex: hasCollection ? 5 : 4,
          totalStages: hasCollection ? 5 : 4,
          completedSections: orderedSections.length,
          totalSections: orderedSections.length,
        },
        finishedAt: true,
      });
    });
  } catch (err) {
    if (await isRunCancelled(pool, runId)) {
      await updateRunState(pool, runId, { state: "canceled", stageLabel: "任务已取消", finishedAt: true });
      return;
    }
    deps.logError?.(err, "Report run execution failed");
    await updateRunState(pool, runId, {
      state: "failed",
      stageLabel: "研究任务执行遇到异常",
      errorCode: "run_failed",
      errorMessage: err instanceof Error ? err.message : "分析或报告生成过程中发生未知错误",
      finishedAt: true,
    });
  }
}

function summarizeUsage(model: string, calls: LlmCallMetrics[]) {
  return {
    model,
    callCount: calls.reduce((sum, call) => sum + (call.externalCalls ?? 1), 0),
    hasUnknownUsage: calls.some((call) => call.usageUnknown),
    succeededCalls: calls.filter((c) => c.status === "ok").length,
    failedCalls: calls.filter((c) => c.status === "error").length,
    fallbackCalls: calls.filter((c) => c.status === "fallback").length,
    promptTokens: calls.reduce((s, c) => s + c.promptTokens, 0),
    completionTokens: calls.reduce((s, c) => s + c.completionTokens, 0),
    totalTokens: calls.reduce((s, c) => s + c.totalTokens, 0),
    totalLatencyMs: calls.reduce((s, c) => s + c.latencyMs, 0),
    requestIds: calls.flatMap((c) => c.requestIds ?? (c.requestId ? [c.requestId] : [])),
    calls: calls.map(({ requestId, sectionId, model: m, promptTokens, completionTokens, totalTokens, latencyMs, status, repaired, error, usageUnknown, externalCalls, requestIds }) => ({
      requestId,
      sectionId,
      model: m,
      promptTokens,
      completionTokens,
      totalTokens,
      latencyMs,
      status,
      repaired,
      usageUnknown, externalCalls, requestIds,
      ...(error ? { error } : {}),
    })),
  };
}

export async function startOrReuseReportRun(
  deps: ReportOrchestratorDeps,
  actor: Actor,
  input: ReportRunCreateInputType,
  extra?: {
    scheduleId?: string | null; scheduleSlot?: string | null; executionKind?: "report" | "analysis" | "collection";
    atlas?:Record<string,any>;
    onInserted?: (client: PoolClient, runId: string) => Promise<void>;
  },
) {
  const { pool } = deps;
  validateSelectionInput(input);
  const brief = isBrief(input);
  if (brief) {
    if (input.mode === "continuous" || input.tracking || input.collectionAction?.enabled ||
        input.collectionActions?.some(row => row.action.enabled) || input.useModelTerms || input.skipLlm === false ||
        input.primarySource === "stories" || input.primarySource === "monitor" ||
        (input.primarySource === "project" && !input.projectId) || input.language === "en" ||
        extra?.scheduleId || (extra?.executionKind && extra.executionKind !== "report"))
      fail(422, "短报可用已有研究和站内资料生成，暂不支持持续跟踪、外部采集或模型扩展。");
    if (input.delivery === "decision") {
      const question = input.question?.trim() || input.focus?.trim();
      if (!question) fail(422, "请填写想回答的业务问题，或选择只导出检索结果。");
      const reading = inferReportPurpose(question);
      if (reading.ambiguity) fail(422, reading.ambiguity);
    }
    input = {...input, skipLlm:true, useModelTerms:false};
  }
  if (input.aiFilters && (!extra?.scheduleSlot || input.primarySource!=="stories" || input.feedSelection)) fail(422, "invalid_ai_source");
  if (input.feedSelection && (input.primarySource !== "stories" || input.collectionAction?.enabled || input.collectionActions?.some(item => item.action.enabled) ||
      (input.mode === "continuous" && !extra?.scheduleSlot) || input.tracking || input.supplementalMaterial?.length)) fail(422, "invalid_feed_source");
  if (input.expectedFeedVersion && !input.feedSelection) fail(422, "feed_scope_required");
  if (input.tracking && input.mode !== "continuous") fail(400, "continuous_tracking_not_enabled");
  const collection = validateReportCollectionItems(input);
  const storedPlan = JSON.parse(JSON.stringify({...input, atlas:extra?.atlas, executionKind:extra?.executionKind,
    ...(brief || extra?.executionKind==="analysis" && !extra.scheduleId ? {grantedSources:actor.allowedSourceIds} : {})}));
  const findExisting = async () => {
    const { rows: [existing] } = await pool.query<ReportRunRow>(
      `SELECT * FROM report_run
       WHERE owner_user_id = $1 AND (idempotency_key = $2 OR (schedule_id = $3 AND schedule_slot = $4))
       ORDER BY (schedule_id = $3 AND schedule_slot = $4) DESC NULLS LAST LIMIT 1`,
      [actor.userId, input.idempotencyKey ?? null, extra?.scheduleId ?? null, extra?.scheduleSlot ?? null],
    );
    if (!existing) return null;
    const sameSlot = extra?.scheduleId && extra.scheduleSlot && existing.schedule_id === extra.scheduleId && existing.schedule_slot === extra.scheduleSlot;
    if (!sameSlot && !isDeepStrictEqual(existing.plan_json, storedPlan)) {
      fail(409, "report_idempotency_key_conflict");
    }
    return formatRunForActor(pool, actor, existing, deps.archiveRuntime);
  };

  if (input.selectedScope) {
    if (input.idempotencyKey) {
      const existing = await findExisting();
      if (existing) return existing;
    }
    // Validate membership before consuming a run. The worker independently
    // resolves the selection against current permissions before persisting.
    await selectedMaterial(pool, actor, input.selectedScope);
  } else if (input.primarySource === "explore_study") {
    // An idempotent retry returns its existing, access-filtered run even if access
    // has changed since submission. A new run always needs an authorized snapshot.
    if (input.idempotencyKey || extra?.scheduleSlot) {
      const existing = await findExisting();
      if (existing) return existing;
    }
    if (!input.reuseStudyId?.trim()) fail(400, "study_id_required");
    if (!deps.archiveRuntime) fail(503, "analysis_unavailable");
    const saved = await deps.archiveRuntime.loadStudy(actor, input.reuseStudyId);
    if (input.reuseStudyId.startsWith('atlas_')){
      if(process.env.ATLAS_WRITE!=='1'||extra?.scheduleId&&process.env.ATLAS_SCHEDULE!=='1')fail(403,'research_read_only')
      await (await import('../research/service.js')).readArtifact(deps,actor,input.reuseStudyId)
    }
    else if (!saved.response.sourceProfile.analyzedDocuments && !input.collectionAction?.enabled &&
        !collection.some(item => item.role === "core")) fail(422, "study_no_material");
  }

  const scopeHash = createHash("sha256")
    .update(JSON.stringify([actor.userId, input.template, input.primarySource, input.topic, input.englishQuery ?? "", input.projectId ?? null, input.from ?? null, input.to ?? null, input.batchIds ?? [], input.archiveRefId ?? null, input.sections ?? []]))
    .update(input.primarySource === "stories" ? JSON.stringify([input.storyView, input.storyDate, input.sourceGroup,
      input.platforms, input.feedSelection, input.expectedFeedVersion, input.retrievalWidth]) : "")
    .update(input.aiFilters ? JSON.stringify(input.aiFilters) : "")
    .update(brief ? JSON.stringify([input.delivery,input.question,input.focus,input.selectedScope]) : "")
    .update(input.analysisFocus ?? "")
    .update(extra?.atlas?JSON.stringify(extra.atlas):'')
    .update(input.primarySource === "explore_study" ? input.reuseStudyId! : "")
    .update(input.retrievalPlan ? JSON.stringify(input.retrievalPlan) : '')
    .digest("hex")
    .slice(0, 32);

  const runId = randomUUID();
  const { rows: [inserted] } = await transaction(pool, async client => {
    const plan = await getEffectiveEntitlements(client, actor.userId, true);
    if (plan.reportsUsed >= plan.dailyReports) {
      const duplicate = await client.query(
        "SELECT 1 FROM report_run WHERE owner_user_id=$1 AND (idempotency_key=$2 OR (schedule_id=$3 AND schedule_slot=$4))",
        [actor.userId,input.idempotencyKey??null,extra?.scheduleId??null,extra?.scheduleSlot??null],
      );
      if (!duplicate.rowCount) fail(429, "今日研究任务额度已用完，UTC 零点重置");
      return { rows: [] as ReportRunRow[] };
    }
    const result = await client.query<ReportRunRow>(
    `WITH owned AS (
       SELECT id FROM report_draft
       WHERE id=$3::uuid AND owner_user_id=$2 AND status='draft' AND ($12::int IS NULL OR revision=$12)
       FOR UPDATE
     ), inserted AS (
     INSERT INTO report_run (
       id, owner_user_id, draft_id, schedule_id, schedule_slot, idempotency_key,
       template, title, project_id, scope_hash, plan_json, state, stage_label
     ) SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,'preparing','已提交研究任务，准备启动'
     WHERE $3::uuid IS NULL OR EXISTS (SELECT 1 FROM owned)
     ON CONFLICT DO NOTHING
     RETURNING *
     ), submitted AS (
       UPDATE report_draft SET status='submitted', updated_at=NOW()
       WHERE id IN (SELECT draft_id FROM inserted) AND owner_user_id=$2
     )
     SELECT * FROM inserted`,
    [
      runId,
      actor.userId,
      input.draftId ?? null,
      extra?.scheduleId ?? null,
      extra?.scheduleSlot ?? null,
      input.idempotencyKey ?? null,
      input.template,
      input.title.trim(),
      input.projectId ?? null,
      scopeHash,
      JSON.stringify(storedPlan), input.draftRevision ?? null,
    ],
    );
    if (result.rows.length && extra?.atlas) {
      const {checkInsertedStudy}=await import('../access/research-limits.js')
      await checkInsertedStudy(client,actor.userId,plan,extra.atlas)
    }
    if (result.rows.length) await extra?.onInserted?.(client, runId);
    return result;
  });
  if (!inserted) {
    const existing = await findExisting();
    if (!existing && input.draftId) fail(409, "草稿已更新、不可用或已提交，请返回报告工作台核对。");
    if (!existing) fail(409, "report_run_conflict");
    return existing;
  }

  scheduleRunWork(deps, runId, () => executeReportRun(deps, runId));
  return formatRun(inserted);
}

export async function handleReportRunAction(
  deps: ReportOrchestratorDeps,
  actor: Actor,
  runId: string,
  action: ReportRunActionInputType,
) {
  const { pool } = deps;
  const { rows: [run] } = await pool.query<ReportRunRow>(
    "SELECT * FROM report_run WHERE id = $1 AND owner_user_id = $2",
    [runId, actor.userId],
  );
  if (!run) fail(404, "Research run not found");
  if (run.report_id && action.action === 'regenerate_section' && action.sectionId) {
    await assertRunAccessReverified(pool, actor, run, deps.archiveRuntime);
    const priorAttempt = run.step_progress_json.modelAttempt as { pending?: unknown[] } | undefined;
    if ((run.llm_usage_json.hasUnknownUsage || run.error_code === 'llm_outcome_unconfirmed' || priorAttempt?.pending?.length)
      && !action.acknowledgeUnknownUsage) fail(409, 'llm_previous_request_unconfirmed');
    const parent = (await pool.query<{ report_version: number; sections_json: ReportSectionData[]; project_id: string | null }>(
      'SELECT report_version,sections_json,project_id FROM report_document WHERE id=$1 AND owner_user_id=$2 AND deleted_at IS NULL',
      [run.report_id, actor.userId])).rows[0];
    if (!parent) fail(404, 'Report not found');
    if (!parent.sections_json.some((section) => section.id === action.sectionId && !section.pinned)) fail(400, 'report_section_not_regenerable');
    if (!run.snapshot_json) fail(409, '原报告缺少可复用分析快照，请回到研究重新生成。');
    const key = 'regenerate:' + createHash('sha256').update(JSON.stringify([run.id, action.sectionId, action.focusOverride?.trim() ?? ''])).digest('hex');
    const checkpoints = { ...run.narrative_checkpoint_json };
    delete checkpoints[action.sectionId]; delete checkpoints.executive_summary;
    const statuses = { ...(run.step_progress_json.modelSectionStatus as Record<string, unknown> ?? {}) };
    delete statuses[action.sectionId]; delete statuses.executive_summary;
    const plan = { ...run.plan_json, idempotencyKey: key, projectId: parent.project_id ?? undefined, mode: 'single', tracking: undefined, draftId: undefined,
      collectionAction: undefined, collectionActions: undefined, focus: action.focusOverride?.trim() || run.plan_json.focus,
      parentReportId: run.report_id, regeneratedSectionId: action.sectionId, regeneratedReportVersion: parent.report_version + 1 };
    const atlasId=String(run.step_progress_json.studyId||run.plan_json.reuseStudyId||'')
    if(atlasId.startsWith('atlas_')){
      if(process.env.ATLAS_WRITE!=='1')fail(403,'research_read_only')
      await (await import('../research/service.js')).readArtifact(deps,actor,atlasId)
      Object.assign(plan,{atlas:undefined,reuseStudyId:atlasId,primarySource:'explore_study',skipLlm:true,useModelTerms:false})
    }
    const inserted = (await pool.query<ReportRunRow>(`INSERT INTO report_run
      (id,owner_user_id,idempotency_key,template,title,project_id,scope_hash,data_version,plan_json,state,stage_label,
       snapshot_json,narrative_checkpoint_json,step_progress_json,llm_usage_json)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,'writing','正在基于原快照重新整理章节', $10::jsonb,$11::jsonb,$12::jsonb,'{}'::jsonb)
      ON CONFLICT DO NOTHING RETURNING *`, [randomUUID(), actor.userId, key, run.template, run.title, parent.project_id,
      run.scope_hash, run.data_version, JSON.stringify(plan), JSON.stringify(run.snapshot_json), JSON.stringify(checkpoints),
      JSON.stringify({ modelAttempt: { pending: [] }, modelSectionStatus: statuses, regeneratedFromRunId: run.id })])).rows[0];
    const child = inserted ?? (await pool.query<ReportRunRow>('SELECT * FROM report_run WHERE owner_user_id=$1 AND idempotency_key=$2', [actor.userId, key])).rows[0];
    if (!child) fail(409, 'report_regeneration_conflict');
    if (child.plan_json.parentReportId !== run.report_id || child.plan_json.regeneratedSectionId !== action.sectionId
      || child.plan_json.focus !== plan.focus) fail(409, 'report_regeneration_identity_conflict');
    if (inserted) scheduleRunWork(deps, child.id, () => executeReportRun(deps, child.id, { retryFrom: 'writing' }));
    return formatRunForActor(pool, actor, child, deps.archiveRuntime);
  }
  if (run.report_id || run.state === "ready" || run.state === "pure_data_ready" || run.state === "canceled") {
    return formatRunForActor(pool, actor, run, deps.archiveRuntime);
  }

  if (action.action === "cancel") {
    const canceled = await transaction(pool, async (client) => {
      const { rows: [updated] } = await client.query<ReportRunRow>(
        `UPDATE report_run SET cancel_requested = TRUE, state = 'cancel_requested', stage_label = '正在取消任务', updated_at = NOW()
         WHERE id = $1 AND report_id IS NULL AND state NOT IN ('ready','pure_data_ready','canceled')
         RETURNING *`, [runId],
      );
      const job = updated?.step_progress_json?.collectionJobId;
      if (typeof job === "string") await cancelUnstartedResearchCollection(client, job, actor.userId);
      if (updated) {
        await cancelReportCollectionItems(client, updated.step_progress_json ?? {}, actor.userId);
        await updateRunState(client, runId, { stepProgress: updated.step_progress_json });
      }
      return Boolean(updated);
    });
    if (canceled) scheduleRunWork(deps, runId, () => executeReportRun(deps, runId));
    const { rows: [updated] } = await pool.query<ReportRunRow>("SELECT * FROM report_run WHERE id = $1", [runId]);
    return formatRunForActor(pool, actor, updated, deps.archiveRuntime);
  }
  await assertRunAccessReverified(pool, actor, run, deps.archiveRuntime);
  if (activeRunIds.has(runId) || queuedRunIds.has(runId) || run.cancel_requested) return formatRunForActor(pool, actor, run, deps.archiveRuntime);
  const attempt = run.step_progress_json?.modelAttempt as { pending?: unknown[] } | undefined;
  if (run.error_code === "feed_selection_changed") fail(409, "feed_selection_changed");
  if (run.error_code === 'research_no_usable_material' && action.action === 'continue_with_partial') {
    fail(409, 'research_no_usable_material');
  }
  const hasUnconfirmedModelOutcome = run.error_code === 'llm_outcome_unconfirmed' || Boolean(attempt?.pending?.length);
  if (hasUnconfirmedModelOutcome && action.action !== 'deliver_pure_data' && !action.acknowledgeUnknownUsage) fail(409, 'llm_previous_request_unconfirmed');

  if (action.action === "deliver_pure_data") {
    await updateRunState(pool, runId, { state: "writing", stageLabel: "正在生成纯数据统计报告" });
    scheduleRunWork(deps, runId, () => executeReportRun(deps, runId, { deliverPureDataOnly: true, retryFrom: "writing" }));
  } else if (action.action === "retry_writing") {
    await updateRunState(pool, runId, { state: "writing", stageLabel: "正在重试文字归纳" });
    scheduleRunWork(deps, runId, () => executeReportRun(deps, runId, { retryFrom: "writing", retryFailedWriting: true, acknowledgeUnknownUsage: action.acknowledgeUnknownUsage }));
  } else if (action.action === "retry_analysis" || action.action === "continue_with_partial") {
    if (action.action === 'continue_with_partial') {
      await cancelReportCollectionItems(pool, run.step_progress_json ?? {}, actor.userId);
    }
    await updateRunState(pool, runId, {
      state: "analyzing",
      stageLabel: "正在使用当前可用资料继续分析",
      stepProgress: action.action === "continue_with_partial" ? { ...run.step_progress_json, skipCollection: true } : undefined,
    });
    scheduleRunWork(deps, runId, () => executeReportRun(deps, runId, { retryFrom: "analysis", acknowledgeUnknownUsage: action.acknowledgeUnknownUsage }));
  } else if (action.action === "regenerate_section" && action.sectionId) {
    const snapshotSections = (run.snapshot_json as { sections?: ReportSectionData[] } | null)?.sections ?? [];
    if (!snapshotSections.some((section) => section.id === action.sectionId && !section.pinned)) fail(400, 'report_section_not_regenerable');
    await updateRunState(pool, runId, { state: "writing", stageLabel: `正在重新整理章节：${action.sectionId}` });
    scheduleRunWork(deps, runId, () =>
      executeReportRun(deps, runId, {
        retryFrom: "writing",
        regenerateSectionId: action.sectionId,
        focusOverride: action.focusOverride,
        acknowledgeUnknownUsage: action.acknowledgeUnknownUsage,
      }),
    );
  }

  const { rows: [refreshed] } = await pool.query<ReportRunRow>("SELECT * FROM report_run WHERE id = $1", [runId]);
  return formatRunForActor(pool, actor, refreshed, deps.archiveRuntime);
}

// ---------------- Restart Recovery & Real Periodic Report Scheduler ----------------

export async function recoverInterruptedReportRuns(deps: ReportOrchestratorDeps): Promise<number> {
  await recoverModelHolds(deps.pool);
  if(process.env.ATLAS_ENABLED==='1'){
    await deps.pool.query("UPDATE research_step s SET state='uncertain',updated_at=now() FROM report_model_usage u WHERE s.usage_id=u.id AND s.state='running' AND u.status='unknown'")
    await deps.pool.query(`UPDATE research_step s SET payload=NULL FROM report_run r
      WHERE s.run_id=r.id AND s.expires_at<now() AND s.payload IS NOT NULL
      AND r.state IN ('failed','canceled','ready','pure_data_ready')`)
  }
  let after: string | null = null;
  let queued = 0;
  for (;;) {
    const result: { rows: { id: string }[] } = await deps.pool.query<{ id: string }>(
      `SELECT id FROM report_run
       WHERE state IN ('preparing', 'collecting', 'analyzing', 'writing', 'cancel_requested')
         AND report_id IS NULL AND ($1::uuid IS NULL OR id > $1)
       ORDER BY id LIMIT 100`, [after],
    );
    const { rows } = result;
    for (const { id } of rows) scheduleRunWork(deps, id, () => executeReportRun(deps, id, { recovery: true }));
    queued += rows.length;
    if (rows.length < 100) return queued;
    after = rows[rows.length - 1].id;
  }
}

export async function triggerReportScheduleOnce(
  deps: ReportOrchestratorDeps,
  schedule: ReportScheduleRow,
  slotOverride?: string,
): Promise<{ runId: string | null; status: string; skippedReason?: string }> {
  const { pool } = deps;
  if (schedule.last_status === "project_removed" || (!slotOverride && !schedule.enabled)) {
    return { runId: null, status: "skipped", skippedReason: "schedule_disabled" };
  }
  // pg timestamps can contain microseconds (notably NOW() after retry errors),
  // whereas pg's JS Date truncates to milliseconds. Retain the database token
  // for the exact compare-and-swap; comparing the Date alone strands the slot.
  const dueSlot = !slotOverride ? (await pool.query<{ token: string }>(
    `SELECT next_run_at::text AS token FROM report_schedule
     WHERE id=$1 AND enabled AND date_trunc('milliseconds',next_run_at)=$2 AND revision=$3
       AND (retry_after IS NULL OR retry_after<=now())`, [schedule.id, schedule.next_run_at, schedule.revision],
  )).rows[0]?.token : undefined;
  if (!slotOverride && !dueSlot) return { runId: null, status: 'skipped', skippedReason: 'schedule_slot_changed' };
  const actor = await hydrateActorByUserId(pool, schedule.owner_user_id);
  if (!actor) {
    await pool.query(
      "UPDATE report_schedule SET enabled = FALSE, last_status = 'revoked', last_error = 'Owner account inactive', updated_at = NOW() WHERE id = $1 AND revision=$2",
      [schedule.id,schedule.revision],
    );
    return { runId: null, status: "revoked", skippedReason: "owner_inactive" };
  }
  const plan = await getEffectiveEntitlements(pool, schedule.owner_user_id);
  const block = scheduleBlock(plan, schedule.id, schedule.cadence, schedule.interval_minutes);
  if (block) {
    await pool.query(
      "UPDATE report_schedule SET enabled=false,last_status='plan_paused',last_error=$2,updated_at=now() WHERE id=$1 AND enabled AND date_trunc('milliseconds',updated_at)=$3",
      [schedule.id,block,schedule.updated_at],
    );
    return {runId:null,status:"skipped",skippedReason:block};
  }
  if (schedule.project_id) {
    try {
      const project = await projectSources(pool, actor, schedule.project_id);
      if (schedule.config_json?.kind && schedule.config_json.kind !== "report" && !project.can_edit) fail(403, "project_not_writable");
    } catch (error) {
      if (!(error instanceof AppError) || ![403,404].includes(error.statusCode)) throw error;
      await pool.query(
        "UPDATE report_schedule SET enabled = FALSE, last_status = 'revoked', last_error = 'Project access revoked', updated_at = NOW() WHERE id = $1 AND revision=$2",
        [schedule.id,schedule.revision],
      );
      return { runId: null, status: "revoked", skippedReason: "project_revoked" };
    }
  }

  const now = new Date();
  const end = slotOverride ? now : schedule.next_run_at;
  const slotTime = end.toISOString();
  const slot = slotOverride ?? `${schedule.id}:${slotTime}`;
  const cfg = schedule.config_json ?? {};
  const { kind, collectionAction } = validateScheduleConfig(cfg, schedule.project_id);
  // AUD-P2-05: Optional bounded wait for in-flight collection jobs on the same project before periodic report/analysis
  const waitMaxSec = typeof cfg.waitForCollectionMaxSeconds === "number" && Number.isFinite(cfg.waitForCollectionMaxSeconds)
    ? Math.max(0, Math.min(600, Math.trunc(cfg.waitForCollectionMaxSeconds)))
    : 0;
  if (kind !== "collection" && schedule.project_id && waitMaxSec > 0) {
    const queryInflight = async (): Promise<number> => {
      const { rows: [inflight] } = await pool.query<{ n: number }>(
        `SELECT COUNT(*)::int AS n
         FROM source_collection_job j
         JOIN monitor_project_source mps ON mps.collection_source_id = j.collection_source_id
         WHERE mps.project_id = $1 AND j.status IN ('queued', 'running', 'retrying')`,
        [schedule.project_id],
      );
      return inflight?.n ?? 0;
    };
    if (!slotOverride) {
      const waitDeadlineMs = schedule.next_run_at.getTime() + waitMaxSec * 1000;
      if (now.getTime() < waitDeadlineMs && (await queryInflight()) > 0) {
        const retryAt = new Date(Math.min(waitDeadlineMs, now.getTime() + 30_000));
        await pool.query(
          `UPDATE report_schedule
           SET last_status = 'waiting_collection', last_error = NULL,
               retry_after = $2, updated_at = NOW()
           WHERE id = $1 AND enabled AND next_run_at = $3 AND revision = $4`,
          [schedule.id, retryAt.toISOString(), dueSlot, schedule.revision],
        );
        return { runId: null, status: "skipped", skippedReason: "waiting_for_collection" };
      }
    } else {
      const deadline = Date.now() + Math.min(waitMaxSec, 15) * 1000;
      while (Date.now() < deadline && (await queryInflight()) > 0) {
        await new Promise((r) => setTimeout(r, Math.min(2000, Math.max(250, deadline - Date.now()))));
      }
    }
  }
  if (kind === "report" && cfg.skipLlm !== true && schedule.max_daily_tokens > 0) {
    const usedTokens = await readScheduleDailyTokens(pool, schedule.id);
    if (usedTokens >= schedule.max_daily_tokens) {
      if (!slotOverride) {
        const nextRunAt = await computeNextRunAt(pool, schedule.cadence, schedule.interval_minutes, schedule.timezone, now);
        await pool.query(
          `UPDATE report_schedule
           SET last_status = 'token_budget_exceeded', last_error = 'Daily token budget reached',
               next_run_at = $2, retry_after = NULL, updated_at = NOW()
           WHERE id = $1 AND enabled AND next_run_at = $3 AND revision=$4`,
          [schedule.id, nextRunAt.toISOString(), dueSlot, schedule.revision],
        );
      } else {
        await pool.query(
          `UPDATE report_schedule
           SET last_status = 'token_budget_exceeded', last_error = 'Daily token budget reached', updated_at = NOW()
           WHERE id = $1`,
          [schedule.id],
        );
      }
      return { runId: null, status: "skipped", skippedReason: "daily_token_budget_exceeded" };
    }
  }
  const rolling=cfg.atlasMode==='incremental'
  const atlas=rolling?await (await import('../research/recurring.js')).nextWindow(deps,actor,schedule.id,String(cfg.reuseStudyId)):undefined
  if(rolling&&!atlas){
    const next=await computeNextRunAt(pool,schedule.cadence,schedule.interval_minutes,schedule.timezone,now)
    await pool.query(`UPDATE report_schedule SET last_status='no_new_data',last_error=NULL,
      next_run_at=CASE WHEN $3::boolean THEN next_run_at ELSE $4 END,updated_at=now()
      WHERE id=$1 AND revision=$2 AND ($3::boolean OR next_run_at=$5)`,
      [schedule.id,schedule.revision,!!slotOverride,next,dueSlot??null])
    return {runId:null,status:'skipped',skippedReason:'no_new_data'}
  }
  const window = await scheduleWindow(pool, schedule, end);
  const runInput: ReportRunCreateInputType = {
    template: schedule.template,
    title: `${schedule.name} · ${slotTime.slice(0, 16).replace("T", " ")} UTC`,
    topic: String(cfg.topic ?? schedule.name),
    question: typeof cfg.question === "string" ? cfg.question : undefined,
    focus: typeof cfg.focus === "string" ? cfg.focus : undefined,
    language: cfg.language === "en" ? "en" : "zh",
    mode: "continuous",
    projectId: schedule.project_id,
    monitorId: schedule.monitor_id,
    primarySource: (cfg.primarySource as ReportRunCreateInputType["primarySource"]) ?? (
      kind === "analysis" ? "platforms" : schedule.template === "industry" ? "stories" : schedule.monitor_id ? "monitor" : schedule.project_id ? "project" : "stories"
    ),
    reuseStudyId: cfg.primarySource==="explore_study" ? String(cfg.reuseStudyId) : undefined,
    aiFilters: cfg.aiFilters as ReportRunCreateInputType["aiFilters"],
    sourceIds: cfg.sourceIds as ReportRunCreateInputType["sourceIds"],
    batchIds: cfg.batchIds as ReportRunCreateInputType["batchIds"],
    archiveRefId: cfg.archiveRefId as ReportRunCreateInputType["archiveRefId"],
    feedSelection: cfg.feedSelection as ReportRunCreateInputType["feedSelection"],
    storyView: cfg.storyView === "hot" ? "hot" : undefined,
    sourceGroup: typeof cfg.sourceGroup === "string" ? cfg.sourceGroup : undefined,
    englishQuery: typeof cfg.englishQuery === "string" ? cfg.englishQuery : undefined,
    retrievalPlan: cfg.retrievalPlan as ReportRunCreateInputType['retrievalPlan'],
    retrievalWidth: cfg.retrievalWidth as ReportRunCreateInputType['retrievalWidth'],
    useModelTerms: cfg.useModelTerms === true,
    analysisFocus:cfg.analysisFocus as ReportRunCreateInputType['analysisFocus'],
    groupBy: cfg.groupBy as ReportRunCreateInputType['groupBy'],
    accelMode: cfg.accelMode as ReportRunCreateInputType['accelMode'],
    useV2Sentiment: typeof cfg.useV2Sentiment === 'boolean' ? cfg.useV2Sentiment : undefined,
    ...window,
    sections: Array.isArray(cfg.sections) ? (cfg.sections as string[]) : undefined,
    sampleLimit: typeof cfg.sampleLimit === "number" ? cfg.sampleLimit : 1000,
    platforms: Array.isArray(cfg.platforms) ? (cfg.platforms as ReportRunCreateInputType["platforms"]) : undefined,
    subreddits: Array.isArray(cfg.subreddits) ? (cfg.subreddits as string[]) : undefined,
    profile: cfg.profile === "deep" || cfg.profile === "balanced" ? cfg.profile : "fast",
    includeComments: cfg.includeComments === true,
    skipLlm: cfg.skipLlm === true,
    collectionAction,
  };

  if(atlas)Object.assign(runInput,{primarySource:'archive',reuseStudyId:undefined,question:atlas.question,topic:atlas.topic,skipLlm:true,useModelTerms:false})
  const run = await startOrReuseReportRun(deps, actor, runInput, { scheduleId: schedule.id, scheduleSlot: slot, executionKind: atlas?'analysis':kind,atlas:atlas??undefined,
    onInserted: (client, runId) => bindScheduleRun(client, runId, schedule, dueSlot),
  });
  if (!slotOverride) {
    const nextRunAt = await computeNextRunAt(pool, schedule.cadence, schedule.interval_minutes, schedule.timezone, now);
    const advanced = await pool.query(
      `UPDATE report_schedule
       SET last_run_at = NOW(), last_run_id = $2, last_status = 'triggered', last_error = NULL,
           next_run_at = $3, retry_after = NULL, updated_at = NOW()
       WHERE id = $1 AND enabled AND next_run_at = $4 AND revision=$5`,
      [schedule.id, run.id, nextRunAt.toISOString(), dueSlot, schedule.revision],
    );
    if (!advanced.rowCount) return {runId:run.id,status:"skipped",skippedReason:"schedule_slot_changed"};
  } else {
    await pool.query(
      `UPDATE report_schedule
       SET last_run_at = NOW(), last_run_id = $2, last_status = 'triggered', last_error = NULL, updated_at = NOW()
       WHERE id = $1`, [schedule.id, run.id],
    );
  }
  return { runId: run.id, status: "triggered" };
}

export async function tickDueReportSchedules(deps: ReportOrchestratorDeps): Promise<number> {
  const { rows } = await deps.pool.query<ReportScheduleRow>(
    `SELECT * FROM report_schedule
     WHERE enabled = TRUE AND next_run_at <= NOW() AND (retry_after IS NULL OR retry_after <= NOW())
     ORDER BY next_run_at ASC LIMIT 5`,
  );
  let count = 0;
  for (const sched of rows) {
    try {
      const result = await triggerReportScheduleOnce(deps, sched);
      if (result.status === "triggered") count++;
    } catch (err) {
      deps.logError?.(err, `Report schedule ${sched.id} failed`);
      if (sched.config_json.primarySource==="explore_study" && err instanceof AppError && [403,404,410].includes(err.statusCode)) {
        await deps.pool.query(
          "UPDATE report_schedule SET enabled=false,last_status='revoked',last_error='固定快照已过期或无权读取，请重新选择研究。',retry_after=NULL,updated_at=now() WHERE id=$1 AND enabled AND revision=$2 AND date_trunc('milliseconds',next_run_at)=$3",
          [sched.id,sched.revision,sched.next_run_at],
        );
        continue;
      }
      await deps.pool.query(
        "UPDATE report_schedule SET last_status = 'error', last_error = $2, retry_after = NOW() + INTERVAL '15 minutes', updated_at = NOW() WHERE id = $1 AND enabled AND revision=$3 AND date_trunc('milliseconds',next_run_at)=$4",
        [sched.id, err instanceof AppError ? err.message : "调度暂不可用，请检查后台日志。", sched.revision, sched.next_run_at],
      );
    }
  }
  return count;
}

export function startReportScheduler(deps: ReportOrchestratorDeps): () => void {
  const intervalMs = Math.max(5_000, Number(process.env.REPORT_SCHEDULER_TICK_MS) || 30_000);
  // A peer may disappear after this replica has already started. Periodically
  // rescan durable in-flight runs; advisory locks skip work held by live peers.
  let recoveryDue = 0;
  let busy = false;
  let delivering = false;
  const tick = () => {
    if (Date.now() >= recoveryDue) {
      recoveryDue = Infinity;
      void recoverInterruptedReportRuns(deps)
        .catch((err) => deps.logError?.(err, "Failed recovering interrupted report runs"))
        .finally(() => { recoveryDue = Date.now() + 60_000; });
    }
    // Collection waits can last minutes. Delivery has its own bounded lane.
    if (!delivering) {
      delivering = true;
      void tickReportMail(deps)
        .then(() => recordCompletedTick(deps.pool, "delivery", intervalMs))
        .catch(err => deps.logError?.(err, "Report delivery tick failed"))
        .finally(() => { delivering = false; });
    }
    if (busy) return;
    busy = true;
    void tickDueReportSchedules(deps)
      .then(() => recordCompletedTick(deps.pool, "schedules", intervalMs))
      .catch((err) => deps.logError?.(err, "Report scheduler tick failed"))
      .finally(() => {
        busy = false;
      });
  };
  tick();
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
