import {consumerQuestion} from '../../../packages/contracts/src/consumer';
import { QuickSearchRequest, StudySearchRequest } from "../../../packages/contracts/src/quick-search";
import { studySearch } from "./study-search";
import { formsByVersion, matchBoundary, queryForms, type QueryForms } from "./search-forms";
import { buildMeaningMatrix, meaningSuggestions, quickSearch } from "./quick-search";
import { GENERIC_DOMAIN_SENSES, queryMeanings } from "../../../packages/contracts/src/search-meanings";
import { HistoryItemsQuery, type HistoryItems } from '../../../packages/contracts/src/project-changes';
import { historyComparison, type HistorySnapshot } from './project-history';
import { PeriodComparisonQuery } from "../../../packages/contracts/src/period-comparison";
import { comparePeriods } from "./period-comparison";
import { explorePlan } from "../../../packages/contracts/src/explore-plan";
import { exploreEvidenceUrl } from "../../connectors/reddit/evidence-link";
import { isSelectionQuestion } from "../../../packages/contracts/src/research-readings";
import { studyQuestion } from "../../../packages/contracts/src/explore-intent";
import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { TypeBoxTypeProvider } from "@fastify/type-provider-typebox";
import { Type } from "@sinclair/typebox";
import type { Pool, PoolClient } from "pg";
import type { Actor } from "../../../packages/contracts/src/access";
import { ParamsId } from "../../../packages/contracts/src/common";
import type { ContentPlatform } from "../../../packages/contracts/src/common";
import type { Filter } from "../../../packages/contracts/src/content";
import {
  ExploreAnalyzeRequest,
  explorePanels,
  ExploreAnalyzeResponse,
  ExploreCapabilitiesResponse,
  ExploreEvidenceRequest,
  ExploreEvidenceResponse,
  ExploreEvidenceSummaryRequest,
  ExploreEvidenceSummaryResponse,
  ExploreResearchSummaryRequest,
  type ExploreSummaryContext,
  ExploreProgressParams,
  ExploreProgressResponse,
  type ExplorePanelId,
  type ExplorePanelResult,
  type ExploreSourceMode,
  type ExploreSourceProfile,
} from "../../../packages/contracts/src/explore";
import { fail, AppError } from "../../shared/errors";
import { ExploreTrialRequest, ExploreTrialResponse } from "../../../packages/contracts/src/explore-trial";
import { compareTrial, pairedPlans, trialSample, trialTarget, trialAttributes, trialTerms, type TrialFrame, type TrialSample } from "./term-trial";
import { cancelExploreProgress, readExploreProgress, startExploreProgress, type ExploreProgress } from "./explore-progress";
import { verifySourceOverlap } from "./source-overlap";
import { diverseEvidence, evidenceReferences, summaryMetrics } from "./explore-summary";
import { matchesResearchTerm, appendArchiveAliases, candidateConcepts, exactArchiveExpression, parseResearchQuery, validateArchiveExclusions, type ResearchQueryExpansion } from "../../shared/text/research-query";
import { contentVisibility } from "../collection/index";
import {
  type BatchMembership,
  compileContentFilter,
  contentSourceTables,
  contentTables,
  groupStories,
} from "../content/index";
import { resolveProjectScope } from "../projects/index";
import {
  type CanonicalExploreDoc,
  resolveBuiltinEvidence,
  runBuiltinExploreAnalysis,
} from "./explore-fallback";
import {
  buildDynamicGuidance,
  buildSourceImpactNotes,
  EXPLORE_SCENARIOS,
  PANEL_SCENARIO_MAP,
  SOURCE_MODE_LABELS,
} from "./explore-guidance";

export function buildBoundedArchiveMeaningQuery(
  baseQuery: string,
  includeTerms: readonly string[],
  originalQuery: string,
  maxLen = 256,
): string {
  const trimmedBase = baseQuery.trim();
  if (!trimmedBase) return "";
  const lowerOrig = originalQuery.trim().toLowerCase();
  const candidates = includeTerms
    .map((t) => t.trim())
    .filter((t) => /^[a-z0-9][a-z0-9\s-]{1,40}$/i.test(t) && t.toLowerCase() !== lowerOrig)
    .map((t) => (/\s|-/.test(t) ? `"${t.replace(/"/g, "")}"` : t));
  const unique = [...new Set(candidates)].slice(0, 6);
  if (unique.length === 0) return trimmedBase.slice(0, maxLen);

  // Prefix `(${trimmedBase}) AND (` + `)` overhead = 9 chars
  const overhead = trimmedBase.length + 9;
  if (overhead >= maxLen) return trimmedBase.slice(0, maxLen);

  const kept: string[] = [];
  let used = overhead;
  for (const term of unique) {
    const addLen = (kept.length > 0 ? 4 : 0) + term.length; // " OR " = 4
    if (used + addLen > maxLen) continue;
    kept.push(term);
    used += addLen;
  }
  if (kept.length === 0) return trimmedBase.slice(0, maxLen);
  return `(${trimmedBase}) AND (${kept.join(" OR ")})`;
}

export type ExploreStoredRequest = ExploreAnalyzeRequest & {
  wordFormsVersion?: string;
  /** Legacy saved studies, read only. */
  bilingualApple?: true;
  windowVersion?: 2;
  consumerVersion?: 1;
  commerceVersion?: 2;
  conditionPlan?: "selection_conditions_v1";
  researchAccess?: ResearchAccess;
  modelExpansion?: ResearchQueryExpansion | null;
  selectionVersion?: "v3.1" | "v3.2" | "v3.3" | "v3.4" | "v3.5" | "v3.6" | "v3.7" | "v3.8" | "v3.9" | "v3.10" | "v3.11" | "v3.12" | "v3.13";
};

export interface ExploreOnlineInput {
  docs: CanonicalExploreDoc[];
  rawCount: number;
  isSampled: boolean;
  sampleCap: number;
  dataVersion: string;
  coverageDays?: Record<string, "partial" | "complete" | "missing">;
  secondaryPass?: { source: 'pg'; terms: string[]; read: number; added: number };
  primaryDocumentIds?: string[];
}

interface StudyAuthorization {
  projectId:string|null;
  archiveRefId:string|null;
  sourceMode:string;
  request:{researchAccess?:ResearchAccess};
}

export interface ExploreStudyStore {
  loadAuthorizationForOwner?: (studyId:string, ownerUserId:string)=>Promise<StudyAuthorization|null>;
  retainStudy: (actor: Actor, studyId: string) => Promise<void>;
  saveStudy: (entry: {
    studyId: string;
    ownerUserId: string;
    projectId?: string | null;
    archiveRefId?: string | null;
    sourceMode: string;
    scopeHash: string;
    dataVersion: string;
    request: ExploreStoredRequest;
    response: ExploreAnalyzeResponse;
    onlineInput?: ExploreOnlineInput;
  }) => Promise<ExploreAnalyzeResponse>;
  loadInputForOwner?: (studyId: string, ownerUserId: string) => Promise<ExploreOnlineInput | null>;
  loadStudyForOwner: (studyId: string, ownerUserId: string) => Promise<{
    studyId: string;
    projectId: string | null;
    archiveRefId: string | null;
    sourceMode: string;
    scopeHash: string;
    dataVersion: string;
    request: ExploreStoredRequest;
    response: ExploreAnalyzeResponse;
  } | null>;
  saveAsProject: (actor: Actor, studyId: string, name: string, existingProjectId?: string) => Promise<{ projectId: string }>;
  recentProjectStudies?: (projectId: string, ownerUserId: string) => Promise<HistorySnapshot[]>;
  latestProjectStudyId: (projectId: string, ownerUserId: string) => Promise<string | null>;
  latestProjectStudyIds: (projectIds: string[], ownerUserId: string) => Promise<Array<{ project_id: string; study_id: string }>>;
  latestProjectStudySummaries?: (projectIds: string[], ownerUserId: string) => Promise<Array<{
    project_id: string;
    study_id: string;
    archive_ref_id: string | null;
    source_mode: string;
    research_access: ResearchAccess | null;
    generated_at: string;
    analyzed_count: number;
    platform_breakdown: Array<{ platform: string; documents: number }>;
  }>>;
  findCachedStudyByScope?: (ownerUserId: string, scopeHash: string, maxAgeSeconds?: number) => Promise<{
    studyId: string;
    projectId: string | null;
    archiveRefId: string | null;
    sourceMode: string;
    scopeHash: string;
    dataVersion: string;
    request: ExploreStoredRequest;
    response: ExploreAnalyzeResponse;
  } | null>;
}

export interface ResearchAccess {
  archiveSourceId?: string;
  onlineDocumentIds: string[];
}

export interface ExploreArchiveBridge {
  enabled: boolean;
  url?: URL;
  token?: string;
  timeoutMs: number;
  studyStore?: ExploreStudyStore;
  expandResearchTerms?: (actor: Actor, input: { keywords: string; purpose?: string }) => Promise<ResearchQueryExpansion | null>;
  summarizeEvidence?: (actor: Actor, input: { language: "zh" | "en"; topic?: string; purpose?: string;
    context?: ExploreSummaryContext;
    samples: Array<{ number: number; text: string }> }, beforeRequest?: () => Promise<void>)
    => Promise<{ points: ExploreEvidenceSummaryResponse["points"]; sampledNumbers: number[] } | null>;
  refreshEvidenceActor?: (request: FastifyRequest) => Promise<Actor>;
  authorizeArchiveSource: (db: Pool | PoolClient, actor: Actor) => Promise<string>;
  checkArchiveStatus: (
    db: Pool | PoolClient,
    actor: Actor,
  ) => Promise<{
    available: boolean;
    state: string;
    months: string[];
    version?: string;
    sourceId?: string;
  }>;
  getProjectArchiveRef: (
    actor: Actor,
    projectId: string,
    refId: string,
  ) => Promise<{
    id: string;
    version: string;
    scope: { months: string[]; query: string; subreddits: string[]; from: string | null; to: string | null };
  }>;
}

export async function filterAuthorizedOnlineDocIds(pool: Pool, actor: Actor, docIds: string[]): Promise<Set<string>> {
  if (!docIds.length) return new Set();
  const unique = [...new Set(docIds)];
  const visible = compileContentFilter(actor, {}, undefined, {}, false, contentVisibility(actor));
  const { rows } = await pool.query<{ id: string }>(
    `SELECT c.id FROM ${contentSourceTables}
     WHERE ${visible.text} AND c.availability NOT IN ('removed','deleted')
       AND c.id = ANY($${visible.values.length + 1}::uuid[])`,
    [...visible.values, unique],
  );
  return new Set(rows.map((r) => r.id));
}

export async function assertResearchAccess(pool: Pool, bridge: ExploreArchiveBridge, actor: Actor, access: ResearchAccess) {
  if (access.archiveSourceId) {
    const authorizedSource = await bridge.authorizeArchiveSource(pool, actor).catch((error: unknown) => {
      if (error instanceof AppError) fail(403, "study_source_revoked");
      throw error;
    });
    if (authorizedSource !== access.archiveSourceId) fail(403, "study_source_revoked");
  }
  if (access.onlineDocumentIds.length) {
    const visible = compileContentFilter(actor, {}, undefined, {}, false, contentVisibility(actor));
    const { rows: [result] } = await pool.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM ${contentSourceTables}
       WHERE ${visible.text} AND c.availability NOT IN ('removed','deleted')
         AND c.id = ANY($${visible.values.length + 1}::uuid[])`,
      [...visible.values, access.onlineDocumentIds],
    );
    if (result.count !== access.onlineDocumentIds.length) fail(403, "study_source_revoked");
  }
}

export async function loadAuthorizedStudy(pool: Pool, bridge: ExploreArchiveBridge, actor: Actor, studyId: string) {
  const saved = await bridge.studyStore?.loadStudyForOwner(studyId, actor.userId);
  if (!saved) fail(404, "study_not_found");
  return authorizeLoadedStudy(pool,bridge,actor,saved);
}

export async function assertStudyAccess(pool:Pool,bridge:ExploreArchiveBridge,actor:Actor,studyId:string) {
  if (!bridge.studyStore?.loadAuthorizationForOwner) {
    await loadAuthorizedStudy(pool,bridge,actor,studyId);
    return;
  }
  const authorization=await bridge.studyStore.loadAuthorizationForOwner(studyId,actor.userId);
  if (!authorization) fail(404,"study_not_found");
  await authorizeLoadedStudy(pool,bridge,actor,authorization);
}

// The cache lookup has already read the complete JSON snapshot for this owner.
// Apply the same live permission checks without fetching its large payload twice.
async function authorizeLoadedStudy<T extends StudyAuthorization>(pool:Pool,bridge:ExploreArchiveBridge,actor:Actor,saved:T,
  checked?:{projectId:string;visible:Set<string>}) {
  if (saved.projectId && saved.projectId!==checked?.projectId) await resolveProjectScope(pool, actor, saved.projectId);
  if (saved.archiveRefId && saved.projectId) await bridge.getProjectArchiveRef(actor, saved.projectId, saved.archiveRefId);
  if (saved.request.researchAccess) {
    const access=saved.request.researchAccess;
    if(checked && access.onlineDocumentIds.some(id=>!checked.visible.has(id))) fail(403,'study_source_revoked');
    await assertResearchAccess(pool, bridge, actor, checked ? {...access,onlineDocumentIds:[]} : access);
  } else if (actor.allowedSourceIds !== null ||
      (saved.sourceMode === "archive" && (await bridge.checkArchiveStatus(pool, actor)).state === "archive_forbidden")) {
    // Legacy snapshots have no document list to intersect with a restricted source grant.
    fail(403, "study_source_revoked");
  }
  return saved;
}

interface WorkerHealth {
  pythonWorkerReady: boolean;
  potionModelReady: boolean;
}

interface WorkerAnalyzePayload {
  windowVersion?: number;
  admissionVersion?: number;
  studyId: string;
  dataVersion: string;
  engine: "duckdb_potion_worker" | "python_potion_worker";
  potionModelReady: boolean;
  analyzedDocuments: number;
  rawDocuments: number;
  isTruncated?: boolean;
  archiveMatchedPosts?: number;
  archiveRetrieved?: number;
  onlineRetrieved?: number;
  duplicateIdentities?: number;
  candidateCount?: number;
  semanticContext?: ExploreAnalyzeResponse["semanticContext"] | null;
  secondaryPass?: { terms: string[]; read: number; added: number };
  sampleCap?: number;
  timeRange?: { from: string | null; to: string | null; activeDays: number };
  platformBreakdown?: ExploreSourceProfile['platformBreakdown'];
  elapsedMs: number;
  panels: Array<Omit<ExplorePanelResult, "scenario"> & { panel_id: ExplorePanelId }>;
}

const studyOwnerRegistry = new Map<string, { ownerUserId: string; createdAt: number }>();

function registerStudyOwner(studyId: string, ownerUserId: string) {
  studyOwnerRegistry.set(studyId, { ownerUserId, createdAt: Date.now() });
  if (studyOwnerRegistry.size > 256) {
    const oldest = studyOwnerRegistry.keys().next().value;
    if (oldest) studyOwnerRegistry.delete(oldest);
  }
}

async function authorizeStudyEvidence(pool: Pool, bridge: ExploreArchiveBridge, studyId: string, actor: Actor) {
  if (bridge.studyStore) {
    return loadAuthorizedStudy(pool, bridge, actor, studyId);
  }
  const mem = studyOwnerRegistry.get(studyId);
  if (mem) {
    if (mem.ownerUserId !== actor.userId) fail(403, "study_forbidden");
    return null;
  }
  fail(404, "evidence_not_found");
}

const DEFAULT_EXPLORE_LIMIT = 2000;
const RESEARCH_PLATFORM_MODES = { web: "info_stream", reddit: "reddit_pool", x: "x_api" } as const;

async function checkPythonWorkerHealth(
  bridge: ExploreArchiveBridge,
): Promise<WorkerHealth & { balancedReady?: boolean; v2Runtime?: Record<string, unknown> }> {
  if (!bridge.enabled || !bridge.url || !bridge.token) {
    return { pythonWorkerReady: false, potionModelReady: false, balancedReady: false };
  }
  const signal = AbortSignal.timeout(Math.min(bridge.timeoutMs, 4000));
  try {
    const res = await fetch(new URL("health", bridge.url), {
      method: "GET",
      redirect: "error",
      signal,
      headers: { authorization: "Bearer " + bridge.token },
    });
    if (!res.ok) return { pythonWorkerReady: false, potionModelReady: false, balancedReady: false };
    const body = (await res.json()) as {
      analytics?: {
        available?: boolean;
        potionModelReady?: boolean;
        balancedReady?: boolean;
        v2Runtime?: Record<string, unknown>;
      };
    };
    return {
      pythonWorkerReady: Boolean(body.analytics?.available),
      potionModelReady: Boolean(body.analytics?.potionModelReady),
      balancedReady: Boolean(body.analytics?.balancedReady),
      v2Runtime: body.analytics?.v2Runtime,
    };
  } catch {
    return { pythonWorkerReady: false, potionModelReady: false, balancedReady: false };
  }
}

async function callPythonWorker<T>(
  bridge: ExploreArchiveBridge,
  path: "analyze/archive" | "analyze/documents" | "analyze/evidence" | "analyze/overlap",
  body: object,
  progress?: ExploreProgress,
): Promise<T> {
  if (!bridge.enabled) fail(503, "archive_disabled");
  if (!bridge.url || !bridge.token) fail(503, "archive_unconfigured");
  const timeout = path === "analyze/overlap" ? 2000 : Math.max(bridge.timeoutMs, 240_000);
  const deadline = AbortSignal.timeout(timeout);
  const signal = progress ? AbortSignal.any([deadline,progress.signal]) : deadline;
  const serialized=JSON.stringify(body);
  const workerStart=Date.now();
  try {
    let busyAttempt = 0;
    while (true) {
      const res = await fetch(new URL(path, bridge.url), {
        method: "POST",
        redirect: "error",
        signal,
        headers: {
          authorization: "Bearer " + bridge.token,
          "content-type": "application/json",
        },
        body: serialized,
      });
      const parsed = (await res.json()) as T & { code?: string };
      if (path !== "analyze/overlap" && res.status === 503 && parsed?.code === 'archive_busy') {
        // The read-only worker explicitly rejected admission before starting work.
        // Wait for a slot; other errors and paid providers are never retried here.
        progress?.update({activity:'queued',stageLabel:'等待分析服务空闲'});
        const waitStart=Date.now();
        try { await delay(Math.min(2000, 250 * 2 ** Math.min(busyAttempt++, 3)), undefined, { signal }); }
        finally { progress?.record('busyWaitMs',waitStart); }
        continue;
      }
      if (!res.ok) {
        fail(res.status >= 400 && res.status < 600 ? res.status : 503, parsed?.code || "analytics_unavailable");
      }
      return parsed;
    }
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (progress?.signal.aborted) fail(409,'explore_cancelled');
    if (signal.aborted) fail(503, "query_timeout");
    return fail(503, "archive_offline");
  } finally {
    progress?.record('workerMs',workerStart);
  }
}

interface PgContentRow {
  id: string;
  platform: string;
  kind: string;
  external_id: string;
  root_id: string | null;
  related_links: string[];
  parent_id: string | null;
  author_handle: string | null;
  community_name: string | null;
  title: string | null;
  body_text: string | null;
  url: string | null;
  language: string | null;
  created_at_source: string | null;
  first_seen_at: string | null;
  content_version_fetched_at: string | null;
  metric_score: number | null;
  metric_comments: number | null;
  metric_likes: number | null;
  metric_reposts: number | null;
  metric_views: number | null;
}

function extractChannels(row: PgContentRow): Record<string, number> {
  const out: Record<string, number> = {};
  const add = (key: string, val: number | null) => {
    if (typeof val === "number" && Number.isFinite(val)) out[key] = val;
  };
  if (row.platform === "reddit") {
    add("score", row.metric_score);
    add("reported_comments", row.metric_comments);
  } else if (row.platform === "x" || row.platform === "bluesky") {
    add("likes", row.metric_likes);
    add("reposts", row.metric_reposts);
    add("replies", row.metric_comments);
    add("views", row.metric_views);
  } else {
    add("score", row.metric_score);
    add("likes", row.metric_likes);
    add("comments", row.metric_comments);
  }
  return out;
}

function buildFilterForSourceMode(
  req: ExploreAnalyzeRequest,
  onlineTerms?: string[],
): { filter: Filter; platforms?: ContentPlatform[] } {
  const filter: Filter = {};
  const trimmed = req.query.trim();
  if (trimmed.length >= 2) {
    const hasOr = /\bOR\b/i.test(trimmed);
    const cleanTerm = trimmed.replace(/\b(?:AND|OR|NOT)\b/gi, " ").replace(/["()]/g, " ").replace(/\s+/g, " ").trim();
    if (cleanTerm.length >= 2) {
      const words = cleanTerm.split(" ").filter((w) => w.length >= 2);
      if (words.length === 1) filter.query = words[0];
      else if (words.length > 1 && hasOr) filter.anyTerms = words.slice(0, 6);
      else if (words.length > 1) filter.allTerms = words.slice(0, 4);
    }
  }
  if (onlineTerms?.length) {
    delete filter.query;
    delete filter.allTerms;
    filter.anyTerms = onlineTerms;
  }
  if (req.from) filter.from = req.from;
  if (req.to) filter.to = req.to;
  if (req.subreddits?.length) filter.communities = req.subreddits;
  if (req.batchIds?.length) filter.batchIds = req.batchIds;
  if (req.sourceIds?.length) filter.sourceIds = req.sourceIds;
  if (req.retrievalPlan?.exclusions.length) filter.exclusions = req.retrievalPlan.exclusions;

  if (req.sourceMode === "info_stream") {
    filter.platforms = ["web"];
  } else if (req.sourceMode === "reddit_api" || req.sourceMode === "reddit_pool") {
    filter.platforms = ["reddit"];
    if (req.sourceMode === "reddit_pool" && !req.includeComments) filter.kinds = ["post"];
  } else if (req.sourceMode === "x_api") {
    filter.platforms = ["x"];
  } else if (req.platforms?.length) {
    filter.platforms = req.platforms;
  }
  return { filter, platforms: filter.platforms };
}

// Census of authorized records at a frozen cutoff only. A collection job success
// does not imply complete platform coverage. Never fill unobserved days with zero.
export function storedDayCoverage(input: ExploreOnlineInput, request: ExploreAnalyzeRequest, cutoff: string) {
  const start = request.from ? Date.parse(request.from) : -Infinity;
  const end = Math.min(Date.parse(cutoff), request.to ? Date.parse(request.to) : Infinity);
  const endOfSnapshot=Date.parse(cutoff);
  const full = !input.isSampled && input.docs.length===input.rawCount &&
    !request.supplementalMaterial?.length && !input.secondaryPass?.added &&
    input.docs.every(d=>d.created_utc!=null && d.observed_at!=null && d.observed_at*1000<=endOfSnapshot);
  const days:NonNullable<ExploreOnlineInput["coverageDays"]> = {};
  for(const row of input.docs) {
    if(row.created_utc==null) continue;
    const day = new Date(row.created_utc*1000).toISOString().slice(0,10);
    const midnight=Date.parse(day+"T00:00:00Z");
    days[day]=full && midnight>=start && midnight+86400000<=end ? "complete" : "partial";
  }
  return days;
}

export async function loadAuthorizedPgDocuments(
  pool: Pool,
  actor: Actor,
  req: ExploreAnalyzeRequest,
  onlineTerms?: string[],
  snapshotDocumentIds?: readonly string[],
  forms?: QueryForms,
): Promise<{ docs: CanonicalExploreDoc[]; rawCount: number; isSampled: boolean; sampleCap: number; dataVersion: string }> {
  const sampleCap = req.limit ?? DEFAULT_EXPLORE_LIMIT;
  const { filter } = buildFilterForSourceMode(req, onlineTerms);

  let projectSourceIds: string[] | undefined;
  let projectFilter: Filter = {};
  let batchMembership: BatchMembership | undefined;

  if (!snapshotDocumentIds && (req.sourceMode === "project_content" || req.projectId)) {
    if (!req.projectId) fail(400, "project_id_required");
    const scope = await resolveProjectScope(pool, actor, req.projectId);
    batchMembership = "batchMembership" in scope ? scope.batchMembership : undefined;
    projectSourceIds = batchMembership ? undefined : scope.source_ids;
    projectFilter = scope.filter;
  } else {
    // AUTH-01: enforce private batch visibility on all non-project PG Explore queries
    batchMembership = contentVisibility(actor);
  }

  const compiled = compileContentFilter(actor, filter, projectSourceIds, projectFilter, false, batchMembership);
  const fromTables = compiled.needsSearchDocument ? contentTables : contentSourceTables;
  const boundary = matchBoundary(forms,compiled.values);
  const limitBind = `$${compiled.values.length + 1}`;
  const cutoffBind = `$${compiled.values.length + 2}`;
  const snapshotBind = `$${compiled.values.length + 3}`;
  const sql = `
    SELECT
      c.id,
      p.code AS platform,
      c.kind,
      c.external_id,
      (SELECT ref->>'targetId' FROM jsonb_array_elements(c.content_references) ref WHERE ref->>'kind' = 'root' LIMIT 1) AS root_id,
      (SELECT ref->>'targetId' FROM jsonb_array_elements(c.content_references) ref WHERE ref->>'kind' = 'parent' LIMIT 1) AS parent_id,
      c.author_handle,
      c.community_name,
      c.title,
      c.body_text,
      c.url,
      ARRAY(SELECT media->>'url' FROM jsonb_array_elements(c.content_media) media WHERE media->>'type'='link' LIMIT 3) AS related_links,
      c.language,
      c.created_at_source,
      c.first_seen_at,
      c.content_version_fetched_at,
      c.metric_score,
      c.metric_comments,
      c.metric_likes,
      c.metric_reposts,
      c.metric_views
    FROM ${fromTables}
    WHERE ${compiled.text} AND c.availability NOT IN ('removed','deleted')
      ${boundary}
      AND (${cutoffBind}::timestamptz IS NULL OR
           (c.first_seen_at <= ${cutoffBind} AND COALESCE(c.content_version_fetched_at, c.first_seen_at) <= ${cutoffBind}))
      AND (${snapshotBind}::uuid[] IS NULL OR c.id = ANY(${snapshotBind}::uuid[]))
    ORDER BY COALESCE(c.created_at_source, c.first_seen_at) DESC NULLS LAST, c.id DESC
    LIMIT ${limitBind}
  `;

  const { rows } = await pool.query<PgContentRow>(sql, [...compiled.values, sampleCap + 1, req.cutoff ?? null, snapshotDocumentIds ?? req.documentIds ?? null]);
  const isSampled = rows.length > sampleCap;
  const sliced = rows.slice(0, sampleCap);
  const datasetId = req.sourceMode === "project_content" ? `project:${req.projectId}` : `pg:${req.sourceMode}`;

  const docs: CanonicalExploreDoc[] = [];
  for (const row of sliced) {
    const title = (row.title ?? "").trim();
    const body = (row.body_text ?? "").trim();
    const fullText = title && body ? `${title}\n\n${body}` : title || body;
    const text = req.sourceMode === "reddit_pool" ? fullText.slice(0, 1600) : fullText;
    if (!text) continue;
    const createdMs = row.created_at_source ? Date.parse(row.created_at_source) : NaN;
    const observedAt = row.content_version_fetched_at ?? row.first_seen_at;
    const obsMs = observedAt ? Date.parse(observedAt) : NaN;
    docs.push({
      source_id: `pg:${row.platform}`,
      source_type: row.platform,
      dataset_id: datasetId,
      document_id: row.id,
      source_document_id: row.external_id,
      thread_id: row.root_id ?? row.id,
      parent_id: row.parent_id ?? "",
      author_key: row.author_handle ?? "",
      group: row.community_name || row.platform,
      kind: row.kind || "post",
      created_utc: Number.isFinite(createdMs) ? Math.floor(createdMs / 1000) : null,
      observed_at: Number.isFinite(obsMs) ? Math.floor(obsMs / 1000) : null,
      title,
      url: row.url ?? "",
      related_links: req.sourceMode === "info_stream" ? row.related_links.filter(Boolean) : undefined,
      language: row.language ?? "",
      text,
      engagement_channels: extractChannels(row),
    });
  }

  const sampledVersion = createHash("sha256")
    .update(JSON.stringify(docs))
    .digest("hex")
    .slice(0, 24);
  return {
    docs,
    rawCount: sliced.length,
    isSampled,
    sampleCap,
    dataVersion: `${datasetId}:${sampledVersion}`,
  };
}

function summarizeSourceProfile(
  sourceMode: ExploreSourceMode,
  engine: ExploreSourceProfile["engine"],
  potionModelReady: boolean,
  rawDocuments: number,
  analyzedDocuments: number,
  isSampled: boolean,
  sampleCap: number,
  docs: readonly { source_type: string; created_utc: number | null }[],
): ExploreSourceProfile {
  const counts = new Map<string, number>();
  const days = new Set<string>();
  let minTs = Infinity;
  let maxTs = -Infinity;
  for (const d of docs) {
    const p = d.source_type || "unknown";
    counts.set(p, (counts.get(p) ?? 0) + 1);
    if (typeof d.created_utc === "number" && Number.isFinite(d.created_utc)) {
      if (d.created_utc < minTs) minTs = d.created_utc;
      if (d.created_utc > maxTs) maxTs = d.created_utc;
      days.add(new Date(d.created_utc * 1000).toISOString().slice(0, 10));
    }
  }
  const total = docs.length || 1;
  const platformBreakdown = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([platform, documents]) => ({
      platform,
      documents,
      sharePct: Math.round((documents / total) * 1000) / 10,
    }));

  const engineLabel =
    engine === "duckdb_potion_worker"
      ? "DuckDB + Potion Python 分析引擎"
      : engine === "python_potion_worker"
        ? "PG16 授权语料 + Potion Python 分析引擎"
        : "PG16 授权语料 + 主线内置快速分析引擎";

  return {
    sourceMode,
    sourceLabel: SOURCE_MODE_LABELS[sourceMode],
    engine,
    engineLabel,
    potionModelReady,
    rawDocuments,
    analyzedDocuments,
    isSampled,
    sampleCap,
    timeRange: {
      from: Number.isFinite(minTs) ? new Date(minTs * 1000).toISOString().slice(0, 10) : null,
      to: Number.isFinite(maxTs) ? new Date(maxTs * 1000).toISOString().slice(0, 10) : null,
      activeDays: days.size,
    },
    platformBreakdown,
    impactNotes: buildSourceImpactNotes(sourceMode, engine, {
      potionModelReady,
      isSampled,
      sampleCap,
      analyzedDocuments,
      platformCount: platformBreakdown.length,
    }),
  };
}

function attachScenarios(
  rawPanels: ReadonlyArray<Omit<ExplorePanelResult, "scenario"> & { panel_id: ExplorePanelId }>,
): ExplorePanelResult[] {
  return rawPanels.map((p) => ({
    ...p,
    scenario: PANEL_SCENARIO_MAP[p.panel_id],
  }));
}

export function intersectArchiveRefScope(
  refScope: { months: string[]; query: string; subreddits: string[]; from: string | null; to: string | null },
  body: Pick<ExploreAnalyzeRequest, 'query' | 'subreddits' | 'from' | 'to'>,
): { months: string[]; query: string; subreddits: string[]; from: string | null; to: string | null } {
  const months = refScope.months;
  const reqQuery = body.query.trim();
  const refQuery = refScope.query.trim();
  let query = refQuery;
  if (reqQuery && refQuery) {
    query = reqQuery.toLowerCase() === refQuery.toLowerCase() ? refQuery : `(${refQuery}) AND (${reqQuery})`;
  } else if (reqQuery) {
    query = reqQuery;
  }

  const refSubs = refScope.subreddits.map((s) => s.toLowerCase());
  const reqSubs = (body.subreddits ?? []).map((s) => s.toLowerCase());
  let subreddits = refSubs;
  if (refSubs.length > 0 && reqSubs.length > 0) {
    const allowed = new Set(refSubs);
    const narrowed = reqSubs.filter((s) => allowed.has(s));
    if (narrowed.length === 0) fail(400, "scope_out_of_bounds");
    subreddits = narrowed;
  } else if (refSubs.length === 0 && reqSubs.length > 0) {
    subreddits = reqSubs;
  }

  const pickMaxDate = (a: string | null | undefined, b: string | null | undefined): string | null => {
    if (!a) return b ?? null;
    if (!b) return a;
    return Date.parse(a) >= Date.parse(b) ? a : b;
  };
  const pickMinDate = (a: string | null | undefined, b: string | null | undefined): string | null => {
    if (!a) return b ?? null;
    if (!b) return a;
    return Date.parse(a) <= Date.parse(b) ? a : b;
  };
  const from = pickMaxDate(refScope.from, body.from);
  const to = pickMinDate(refScope.to, body.to);
  if (from && to && Date.parse(from) >= Date.parse(to)) fail(400, "invalid_time_range");

  return { months, query, subreddits, from, to };
}

type AnalysisOptions = {
  // Only an internal call may bind an already authorized set of research windows.
  fixed?: {input:ExploreOnlineInput;access:ResearchAccess};
  progress?: ExploreProgress;
  replay?: { studyId: string; scopeHash: string; request: ExploreStoredRequest; response: ExploreAnalyzeResponse };
  modelExpansion?: ResearchQueryExpansion | null;
};

export async function executeExploreAnalysis(
  pool: Pool,
  bridge: ExploreArchiveBridge,
  actor: Actor,
  body: ExploreAnalyzeRequest,
  options?: AnalysisOptions,
): Promise<ExploreAnalyzeResponse> {
  const progress = options?.progress ?? startExploreProgress(actor.userId, body.runId);
  try {
    const result = await runAnalysis(pool, bridge, actor, body, { ...options, progress });
    if(progress?.signal.aborted) fail(409,'explore_cancelled');
    if ("sample" in result) fail(503,"unexpected_trial_result");
    progress?.finish(result);
    return result;
  } catch (error) {
    progress?.finish();
    if(progress?.signal.aborted) fail(409,'explore_cancelled');
    throw error;
  }
}

async function runAnalysis(pool:Pool, bridge:ExploreArchiveBridge, actor:Actor, body:ExploreAnalyzeRequest,
  options?:AnalysisOptions & {trialTerm?:string}):Promise<ExploreAnalyzeResponse|TrialFrame> {
  if(body.documentIds && !['project_content','live_content'].includes(body.sourceMode)) fail(422,'invalid_document_scope')
  const trialTerm = options?.trialTerm;
  const paired=!!options?.fixed || !!options?.replay?.response.dataVersion.startsWith('atlas-windows:')
  // Windows are already selected. A second query filter loses indirect replies and paraphrases.
  const exactWindows=!!options?.fixed || /^atlas-windows:v[23]:/.test(options?.replay?.response.dataVersion??'')
  if(options?.fixed)await assertResearchAccess(pool,bridge,actor,options.fixed.access)
  if (trialTerm && (!body.cutoff || !body.retrievalPlan || body.sourceMode === "platforms" || options?.modelExpansion !== null))
    fail(422,"trial_scope_unsupported");
  const progress = options?.progress;
  const checkCancellation=()=>{ if(progress?.signal.aborted) fail(409,'explore_cancelled'); };
  checkCancellation();
  const workerRunId = progress?.workerId;
  const t0 = Date.now();
  const groupBy = body.groupBy ?? "group";
  const profile = body.profile ?? "fast";
  const limit = body.limit ?? DEFAULT_EXPLORE_LIMIT;
  const redditPool = body.sourceMode === "reddit_pool";
  if (redditPool || body.sourceMode === 'archive') validateArchiveExclusions(body.retrievalPlan);
  // A reviewed plan on a constrained project now enables a bounded related pass.
  // Keep v3.12 semantics for persisted evidence and unrelated requests.
  const reviewedScope = body.retrievalPlan && (body.sourceMode==='project_content'||body.sourceMode==='live_content'||
    body.sourceMode==='reddit_api'||(body.sourceMode==='archive' && body.archiveRefId));
  const selectionVersion = options?.replay ? options.replay.request.selectionVersion : reviewedScope ? "v3.13" : "v3.12";
  const consumerVersion = options?.replay ? options.replay.request.consumerVersion :
    (body.sourceMode !== 'info_stream' && (consumerQuestion(body.query)||Boolean(body.purpose?.trim())) ? 1 : undefined);
  const commerceVersion = options?.replay ? options.replay.request.commerceVersion : 2;
  const windowVersion = options?.replay ? options.replay.request.windowVersion : 2;
  let appliedWindowVersion: 2 | undefined;
  const requested = explorePanels(body.analysisFocus);
  const plannedPanels = body.sourceMode==='info_stream' ? requested?.filter(id=>id<='P08') : requested;
  if (plannedPanels) progress?.update({ totalPanels:plannedPanels.length });
  // Older workers may compute a superset. Never publish additional panels or
  // label an incomplete worker response as a completed focused analysis.
  const readPanels = (worker:WorkerAnalyzePayload) => {
    if (windowVersion === 2 && worker.windowVersion === 2) appliedWindowVersion = 2;
    if (options?.replay && windowVersion === 2 && !appliedWindowVersion) fail(503, 'research_worker_upgrade_required');
    if (!plannedPanels) return attachScenarios(worker.panels);
    const panels=worker.panels.filter(p=>plannedPanels.includes(p.panel_id));
    if (plannedPanels.some(id=>!panels.some(p=>p.panel_id===id))) fail(503,'research_worker_upgrade_required');
    return attachScenarios(panels);
  };
  const alignedExact = selectionVersion === "v3.12" || selectionVersion === "v3.13";
  const alignedTopic = alignedExact || selectionVersion === "v3.11";
  const reviewedSelection = alignedTopic || selectionVersion === "v3.10";
  const coveredSelection = reviewedSelection || selectionVersion === "v3.9";
  const directExpansion = body.sourceMode === "archive" && !body.archiveRefId &&
    (body.useModelTerms === true || (reviewedSelection && !!body.retrievalPlan)) && coveredSelection;
  const useResearchPlan = selectionVersion==="v3.13" || directExpansion || redditPool || body.sourceMode === "info_stream" || body.sourceMode === "x_api";
  const originalQuery = body.query.trim();
  const targetAdmission = coveredSelection || selectionVersion === "v3.8";
  const contextualAdmission = targetAdmission || selectionVersion === 'v3.5' || selectionVersion === 'v3.6' || selectionVersion === 'v3.7';
  const admissionVersion = targetAdmission ? 5 : selectionVersion === 'v3.7' ? 4 : selectionVersion === 'v3.6' ? 3 : contextualAdmission ? 2 : 1;
  const freezeInputs = selectionVersion === 'v3.4' || contextualAdmission;
  const alignedSelection = selectionVersion === 'v3.3' || freezeInputs;
  const currentSelection = Boolean(selectionVersion);
  const modernSelection = selectionVersion === "v3.2" || alignedSelection;
  const retrievalWidth = body.retrievalWidth ?? "balanced";
  const booleanQuery = /\b(?:AND|OR|NOT)\b|["()]/i.test(originalQuery);
  const cutoff = body.cutoff ?? new Date().toISOString();
  if (body.cutoff && (!Number.isFinite(Date.parse(cutoff)) || Date.parse(cutoff) > Date.now())) fail(400, "invalid_research_cutoff");
  const fromTime = body.from ? Date.parse(body.from) : -Infinity;
  const toTime = body.to ? Date.parse(body.to) : Infinity;
  if (Number.isNaN(fromTime) || Number.isNaN(toTime) || fromTime >= toTime) fail(400, "invalid_research_window");
  const isResearchPlatform = (platform: ContentPlatform): platform is keyof typeof RESEARCH_PLATFORM_MODES =>
    Object.hasOwn(RESEARCH_PLATFORM_MODES, platform);
  const platforms = [...new Set(body.platforms ?? ["web", "reddit", "x"] as const)].filter(isResearchPlatform);
  if (body.sourceMode === "platforms" && (!platforms.length || body.platforms?.some((platform) => !isResearchPlatform(platform)))) fail(400, "invalid_research_platforms");
  // Resolve linked scope before any term expansion, cache hit or platform fan-out.
  // A missing project must never turn a bounded archive request into a global one.
  if (body.archiveRefId && !body.projectId) fail(400, "project_id_required");
  if (body.archiveRefId && body.sourceMode !== "archive" && !redditPool &&
      !(body.sourceMode === "platforms" && platforms.includes("reddit"))) {
    fail(400, "archive_scope_incompatible");
  }
  const linkedArchive = body.archiveRefId && body.projectId
    ? await bridge.getProjectArchiveRef(actor, body.projectId, body.archiveRefId) : undefined;
  const linkedStatus = linkedArchive ? await bridge.checkArchiveStatus(pool, actor) : undefined;
  if (linkedArchive && linkedStatus) {
    if (!linkedStatus.available) fail(linkedStatus.state === 'archive_forbidden' ? 403 : 503, linkedStatus.state || 'archive_offline');
    if (linkedArchive.version !== linkedStatus.version) fail(409, "archive_version_changed");
    intersectArchiveRefScope(linkedArchive.scope, body);
  }
  progress?.update({ stage: "retrieving", activity:"planning", stageLabel: "正在准备检索条件", percent: 2 });
  const exactArchive = alignedExact && retrievalWidth === "exact" && !body.retrievalPlan && !body.archiveRefId &&
    (redditPool || body.sourceMode === "archive") && !booleanQuery;
  const parsed = useResearchPlan || body.retrievalPlan || exactArchive || body.sourceMode === "platforms"
    ? parseResearchQuery({ topic: originalQuery, retrievalPlan: body.retrievalPlan })
    : null;
  // Pin the same search equivalents on replay. Do not silently widen older
  // snapshots when a new name or interpretation is added.
  const previous = options?.replay?.request;
  const previousForms = previous?.wordFormsVersion ?? (previous?.bilingualApple ? "bilingual-apple-v1" : undefined);
  const forms = previous ? formsByVersion(previousForms) :
    !body.retrievalPlan && retrievalWidth !== "exact" && (useResearchPlan || body.sourceMode==="platforms")
      ? queryForms(originalQuery) : undefined;
  if (previousForms && !forms) fail(409,"study_word_forms_changed");
  const needsChineseAutoExpand = Boolean(parsed?.hasChinese && parsed.translationSource === "fallback" && !/[a-z0-9]{2,}/i.test(parsed.englishQuery));
  let modelExpansion = options?.modelExpansion;
  if (modelExpansion === undefined && !forms && !body.retrievalPlan && (body.useModelTerms === true || (body.useModelTerms !== false && needsChineseAutoExpand)) &&
      (useResearchPlan || body.sourceMode === "platforms") &&
      originalQuery && !booleanQuery && retrievalWidth !== "exact" && !options?.replay) {
    modelExpansion = await bridge.expandResearchTerms?.(actor, { keywords: originalQuery, purpose: body.purpose }).catch(() => null) ?? null;
  }
  // User-provided Boolean expressions must stay intact. Restore only product
  // anchors that actually appear in the positive portion, never widen retrieval.
  const custom = body.retrievalPlan;
  const admittedAliases = consumerVersion && parsed?.hasChinese && custom?.archiveQuery && !custom.aliases.length
    ? parseResearchQuery({topic:originalQuery}).aliases.filter(alias => {
        const positives=custom.archiveQuery!.split(/\bNOT\b/i)[0].toLowerCase();
        return alias.length>=3 && matchesResearchTerm(positives,alias) &&
          !custom.exclusions.some(term=>term.toLowerCase()===alias.toLowerCase());
      }) : [];
  const coreTerms = admittedAliases.length ? [...new Set([originalQuery,...admittedAliases])].slice(0,12) : forms ? forms.names :
    parsed?.aliases.length && (retrievalWidth !== "exact" || body.retrievalPlan) && !booleanQuery
    ? [...new Set([...parsed.coreTerms, ...parsed.aliases])].slice(0, body.retrievalPlan ? 12 : 6)
    : [];
  const supplementalTerms = body.supplementalMaterial?.filter((item) => item.role === 'related').map((item) => item.query) ?? [];
  const expandedTerms = [...((retrievalWidth === "broad" || body.retrievalPlan) && parsed ? parsed.expandedTerms.slice(0, 8) : []), ...supplementalTerms];
  const proposedTerms = useResearchPlan ? [...(modelExpansion?.aliases ?? []),
    ...(!currentSelection && retrievalWidth === "broad" ? modelExpansion?.related ?? [] : [])].slice(0, 4) : [];
  const translatedAliases = currentSelection && parsed?.translationSource === "fallback" && parsed.hasChinese
    ? proposedTerms.filter((term) => /[a-z0-9]{2,}/i.test(term)).slice(0, modernSelection ? 4 : 2) : [];
  const indexedTerms = coreTerms.length ? coreTerms
    : originalQuery && !booleanQuery ? [originalQuery, ...translatedAliases] : [];
  const allowSecondary = !forms && currentSelection && useResearchPlan && (retrievalWidth === "broad" || alignedSelection && retrievalWidth === "balanced") && !booleanQuery && !!originalQuery && limit >= 50;
  // A plain standalone archive query must keep the same product phrase as its reviewed form.
  const standaloneTopic = alignedTopic && body.sourceMode === "archive" && !body.archiveRefId && !booleanQuery;
  const admissionTerms = alignedSelection && (useResearchPlan || standaloneTopic)
    ? [...new Set([...indexedTerms, ...(retrievalWidth !== "exact" ? modelExpansion?.aliases ?? [] : [])])].slice(0, 12)
    : coreTerms;
  const modelRelated = modelExpansion?.related ?? [];
  const seenCore = new Set([...indexedTerms, ...proposedTerms].map((term) => term.toLowerCase()));
  const prioritizedRelated = [...modelRelated, ...expandedTerms].filter((term) => {
    const key = term.toLowerCase();
    if (seenCore.has(key)) return false;
    seenCore.add(key);
    return true;
  });
  const secondaryTerms = (allowSecondary || (!currentSelection && retrievalWidth === "broad" && !booleanQuery && limit >= 50))
    ? (modernSelection
      ? prioritizedRelated
      : [...new Set([...expandedTerms, ...modelRelated])]).slice(0, body.retrievalPlan ? 8 : 4) : [];
  const onlineTerms = coreTerms.length || proposedTerms.length || (reviewedSelection && body.retrievalPlan && !booleanQuery)
    ? [...new Set([...indexedTerms, ...(modelExpansion?.aliases ?? [])])].slice(0, body.retrievalPlan ? 12 : 8) : [];
  let plannedArchiveQuery = !currentSelection && redditPool && parsed && !booleanQuery && retrievalWidth !== "exact"
    ? [parsed.englishQuery, ...[...expandedTerms, ...proposedTerms].map((term) => `"${term.replace(/"/g, "")}"`)].filter(Boolean)
      .map((term) => `(${term})`).join(" OR ") || originalQuery
    : redditPool && parsed && !booleanQuery
    ? (retrievalWidth === "exact"
      ? parsed.hasChinese ? parsed.englishExactQuery || parsed.englishQuery : originalQuery
      : [parsed.englishQuery, ...proposedTerms.filter((term) => /[a-z0-9]{2,}/i.test(term)).map((term) => `"${term.replace(/"/g, "")}"`)]
        .filter(Boolean).map((term) => `(${term})`).join(" OR "))
    : originalQuery;
  if (modernSelection && (redditPool || directExpansion) && parsed && !booleanQuery && retrievalWidth !== "exact") {
    plannedArchiveQuery = appendArchiveAliases(parsed.englishQuery, proposedTerms);
  }
  if (exactArchive && parsed) plannedArchiveQuery = exactArchiveExpression(parsed);
  if (body.retrievalPlan && parsed) plannedArchiveQuery = parsed.englishQuery || originalQuery;
  if (forms) plannedArchiveQuery = forms.archiveExpression;
  const canSearchArchive = !currentSelection || !originalQuery || /[a-z0-9]{2,}/i.test(plannedArchiveQuery);
  const question = alignedTopic ? studyQuestion(body.purpose,originalQuery) : body.purpose ?? "";
  const conditionPlan = options?.replay ? options.replay.request.conditionPlan :
    targetAdmission && originalQuery && isSelectionQuestion(question) ? "selection_conditions_v1" : undefined;
  const retrieval: ExploreAnalyzeResponse["retrieval"] = useResearchPlan || exactArchive || conditionPlan || (coveredSelection && body.purpose?.trim()) ? {
    relatedTerms: secondaryTerms,
    purpose: body.purpose?.trim(), archiveQuery: redditPool ? plannedArchiveQuery : undefined,
    onlineTerms: onlineTerms.length ? onlineTerms : originalQuery ? [originalQuery] : [],
    coreTerms: alignedSelection ? admissionTerms : indexedTerms,
    warnings: [...(parsed?.ambiguityWarnings ?? []),
      ...(!forms && !body.retrievalPlan && body.useModelTerms && !modelExpansion ? ["AI 扩词不可用或未应用，已使用本地检索条件。"] : []),
      ...(redditPool && !canSearchArchive ? ["当前研究词没有可用于历史归档索引的英文表达，已在授权的站内资料中检索。"] : [])],
    method: modelExpansion ? "model_candidates_and_index_v1" : onlineTerms.length ? "indexed_bilingual_terms_v1" : "indexed_user_query_v1",
    model: modelExpansion?.model,
  } : undefined;
  if (retrieval && alignedTopic && !trialTerm) {
    const candidates = trialTerms(body, retrieval, modelExpansion);
    if (candidates.length) retrieval.trialTerms = candidates;
  }
  const staticMeaningEntry = body.selectedMeaning ? queryMeanings(originalQuery) : undefined;
  const staticMeaningChoice = body.selectedMeaning
    ? staticMeaningEntry?.meanings.find((m) => m.id === body.selectedMeaning!.id)
    : undefined;
  const domainMeaningChoice = body.selectedMeaning
    ? GENERIC_DOMAIN_SENSES.find((m) => m.id === body.selectedMeaning!.id)
    : undefined;
  const canonicalMeaningIncludes = [
    ...new Set([
      ...(staticMeaningChoice?.includeTerms ?? domainMeaningChoice?.includeTerms ?? []),
      ...(body.selectedMeaning?.includeTerms ?? []),
    ].map((t) => t.trim()).filter(Boolean)),
  ];
  const canonicalMeaningExcludes = [
    ...new Set([
      ...(staticMeaningChoice?.excludeTerms ?? domainMeaningChoice?.excludeTerms ?? []),
      ...(body.selectedMeaning?.excludeTerms ?? []),
    ].map((t) => t.trim()).filter(Boolean)),
  ];
  if (body.selectedMeaning && !booleanQuery && !body.archiveRefId && plannedArchiveQuery) {
    plannedArchiveQuery = buildBoundedArchiveMeaningQuery(
      plannedArchiveQuery,
      canonicalMeaningIncludes,
      originalQuery,
      256,
    );
  }
  const mergedExclusions = [...new Set([...(body.retrievalPlan?.exclusions ?? []), ...canonicalMeaningExcludes])];
  // Exact mode forbids recall expansion, but admission still needs the user's purpose.
  const researchContext = (targetAdmission || useResearchPlan && retrievalWidth !== "exact" || mergedExclusions.length > 0) && originalQuery
    ? { query: originalQuery, purpose: alignedTopic ? question || undefined : body.purpose,
      ...(conditionPlan ? {conditionPlan} : {}),
      ...(currentSelection ? { anchors: indexedTerms, candidateTerms: secondaryTerms } : {}),
      ...(body.retrievalPlan || mergedExclusions.length ? { reviewedPlan: Boolean(body.retrievalPlan), exclusions: mergedExclusions } : {}),
      ...(reviewedSelection && body.retrievalPlan?.related.length ? { reviewedSecondary:true } : {}),
      ...(consumerVersion ? {consumerVersion} : {}),
      ...(commerceVersion ? {commerceVersion} : {}),
      ...(reviewedSelection ? {targetFactsVersion:2} : {}),
      ...(targetAdmission ? { rolesVersion: 2, width: booleanQuery ? "exact" : retrievalWidth } : alignedSelection ? { rolesVersion: 1 } : {}) }
    : undefined;
  const scopeHash = options?.replay?.scopeHash ?? createHash("sha256")
    .update(options?.fixed?.input.dataVersion??'')
    .update(body.documentIds?JSON.stringify(body.documentIds):'')
    .update(forms?.version ?? '')
    .update(JSON.stringify([actor.userId, actor.allowedSourceIds, body.sourceMode, body.projectId ?? null, body.archiveRefId ?? null, originalQuery, body.purpose ?? null, retrievalWidth, modelExpansion ?? null, body.subreddits ?? [], body.from ?? null, body.to ?? null, body.platforms ?? [], body.sourceIds ?? [], body.batchIds ?? [], body.cutoff ?? null, groupBy, profile, body.accelMode ?? "auto", body.useV2Sentiment ?? true, Boolean(body.includeComments), limit]))
    .update(consumerVersion ? "comment-first-3.0" : "")
    .update(commerceVersion === 2 ? 'commerce-v2' : '')
    .update(windowVersion === 2 ? 'target-window-v2' : '')
    .update(body.analysisFocus ? JSON.stringify(['panels-v1',body.analysisFocus,plannedPanels]) : '')
    .update(body.selectedMeaning ? JSON.stringify(['meaning-v2', body.selectedMeaning.id, canonicalMeaningIncludes, canonicalMeaningExcludes]) : '')
    .update(selectionVersion ?? "v3.1").update(conditionPlan ?? "").update(body.retrievalPlan ? JSON.stringify(body.retrievalPlan) : '')
    .update(body.supplementalMaterial?.length ? JSON.stringify(body.supplementalMaterial) : '').digest("hex");

  progress?.update({
    stage: "retrieving",
    activity: "access", stageLabel: "正在校验数据权限与分析缓存",
    percent: 5,
  });

  // AUD-P1-08: Reuse unexpired matching snapshot across single & multi-platform requests (skipping full recompute)
  if (!options?.replay && !body.cutoff && !body.refresh && bridge.studyStore?.findCachedStudyByScope) {
    const cachedStudy = await bridge.studyStore.findCachedStudyByScope(actor.userId, scopeHash, 600).catch(() => null);
    if (cachedStudy) {
      const authorized = await authorizeLoadedStudy(pool, bridge, actor, cachedStudy).catch(() => null);
      if (authorized) {
        progress?.update({
          cached: true, activity: "cached", stage: "finalizing",
          stageLabel: "已核对近期快照，正在读取结果",
          percent: 98,
          analyzedDocuments: authorized.response.sourceProfile.analyzedDocuments,
        });
        return { ...authorized.response, elapsedMs: Date.now() - t0 };
      }
    }
  }

  const researchAccess: ResearchAccess = { onlineDocumentIds: [] };
  checkCancellation();
  let onlineInput: ExploreOnlineInput | undefined;

  const finalizeAndPersist = async (response: ExploreAnalyzeResponse) => {
    checkCancellation();
    if (options?.replay && options.replay.studyId !== response.studyId) fail(409, "study_evidence_snapshot_changed");
    if (trialTerm) fail(503,"trial_worker_unavailable");
    if(paired){
      response.sourceProfile.sourceLabel='精读样本统计'
      response.sourceProfile.impactNotes.unshift('对保存的精读片段重新去重和统计，口径可能与事实条目不同。原始时间缺失的历史记录不进入时段分布。')
    }
    const enrichedResponse: ExploreAnalyzeResponse =
      body.selectedMeaning && !response.meaningMatrix
        ? {
            ...response,
            meaningMatrix: {
              selectedMeaningId: body.selectedMeaning.id,
              selectedMeaningLabel: body.selectedMeaning.label,
              rows: [],
            },
          }
        : response;
    progress?.update({ delegatedToPython:false, stage:"finalizing", activity:"saving", stageLabel:"正在保存分析与证据",
      percent:99, currentPanel:null, completedPanels:enrichedResponse.panels.map(panel=>panel.panel_id) });
    if (bridge.studyStore) {
      const saving=Date.now();
      return bridge.studyStore.saveStudy({
        studyId: enrichedResponse.studyId,
        ownerUserId: actor.userId,
        projectId: body.projectId ?? null,
        archiveRefId: body.archiveRefId ?? null,
        sourceMode: body.sourceMode,
        scopeHash,
        dataVersion: enrichedResponse.dataVersion,
        request: { ...body, cutoff: redditPool || alignedSelection ? cutoff : body.cutoff, researchAccess, modelExpansion, selectionVersion, conditionPlan, windowVersion: appliedWindowVersion, commerceVersion, consumerVersion, wordFormsVersion: forms?.version },
        response: enrichedResponse,
        onlineInput,
      }).finally(()=>progress?.record('saveMs',saving));
    }
    registerStudyOwner(enrichedResponse.studyId, actor.userId);
    return enrichedResponse;
  };

  if (body.sourceMode === "platforms") {
    const results = await Promise.allSettled(platforms.map((platform) => executeExploreAnalysis(pool, bridge, actor, {
      ...body,
      runId: undefined,
      cutoff,
      platforms: [platform],
      sourceMode: RESEARCH_PLATFORM_MODES[platform],
      archiveRefId: platform === "reddit" ? body.archiveRefId : undefined,
      subreddits: platform === "reddit" ? body.subreddits : undefined,
    }, { modelExpansion: modelExpansion ?? null, progress:progress?.source(platform) })));
    const platformStudies: NonNullable<ExploreAnalyzeResponse["platformStudies"]> = [];
    checkCancellation();
    for (const [index, result] of results.entries()) {
      const platform = platforms[index];
      if (result.status === "rejected") {
        platformStudies.push({ platform, study: null, reason: result.reason instanceof AppError && result.reason.statusCode === 403 ? "platform_forbidden" : "platform_unavailable" });
        continue;
      }
      platformStudies.push({ platform, study: result.value });
      const saved = await bridge.studyStore?.loadStudyForOwner(result.value.studyId, actor.userId);
      const access = saved?.request.researchAccess;
      if (access) {
        researchAccess.archiveSourceId ??= access.archiveSourceId;
        researchAccess.onlineDocumentIds.push(...access.onlineDocumentIds);
      }
    }
    const usable = platformStudies.flatMap(({ platform, study }) => study ? [{ platform, study }] : []);
    if (!usable.length) fail(503, "research_platforms_unavailable");
    researchAccess.onlineDocumentIds = [...new Set(researchAccess.onlineDocumentIds)];
    const first = usable[0].study.sourceProfile;
    const analyzedDocuments = usable.reduce((sum, { study }) => sum + study.sourceProfile.analyzedDocuments, 0);
    const dataVersion = createHash("sha256").update(JSON.stringify(usable.map(({ study }) => study.dataVersion))).digest("hex");
    const sourceProfile: ExploreSourceProfile = {
      sourceMode: "platforms", sourceLabel: SOURCE_MODE_LABELS.platforms,
      engine: first.engine, engineLabel: "各平台独立分析", potionModelReady: usable.some(({ study }) => study.sourceProfile.potionModelReady),
      rawDocuments: usable.reduce((sum, { study }) => sum + study.sourceProfile.rawDocuments, 0), analyzedDocuments,
      isSampled: usable.some(({ study }) => study.sourceProfile.isSampled), sampleCap: limit,
      timeRange: { from: null, to: null, activeDays: 0 },
      platformBreakdown: usable.map(({ platform, study }) => ({ platform, documents: study.sourceProfile.analyzedDocuments,
        sharePct: analyzedDocuments ? Math.round(study.sourceProfile.analyzedDocuments * 1000 / analyzedDocuments) / 10 : 0 })),
      impactNotes: ["各平台独立计算。打开对应平台查看实际选样、时间、指标和证据。"],
    };
    progress?.update({stage:"finalizing", activity:"synthesizing", stageLabel: usable.length > 1
      ? "正在核对跨来源证据与重叠原文" : "正在整理本次发现", percent:96});
    const aggregateStudyId = createHash("sha256").update(JSON.stringify([scopeHash, platformStudies.map(({ platform, study }) => [platform, study?.studyId])])).digest("hex").slice(0, 32);
    const provisionalRoot: ExploreAnalyzeResponse = {
      studyId: aggregateStudyId,
      dataVersion, query: body.query.trim(), generatedAt: new Date().toISOString(), elapsedMs: Date.now() - t0,
      sourceProfile, panels: [], retrieval, guidedNextSteps: [], platformStudies,
    };
    let meaningMatrix: ExploreAnalyzeResponse["meaningMatrix"];
    if (body.selectedMeaning) {
      meaningMatrix = {
        selectedMeaningId: body.selectedMeaning.id,
        selectedMeaningLabel: body.selectedMeaning.label,
        rows: [],
      };
    } else if (body.query.trim()) {
      const studyDocs = await studySearch(provisionalRoot, { studyId: aggregateStudyId }, async (evReq) => {
        const savedChild = await loadAuthorizedStudy(pool, bridge, actor, evReq.studyId);
        return readStudyEvidence(pool, bridge, actor, savedChild, evReq);
      }).catch(() => null);
      const fallbackFromDate = body.from?.slice(0, 10);
      const rawFallbackTo = body.to ? new Date(Date.parse(body.to) - 86_400_000).toISOString().slice(0, 10) : undefined;
      const fallbackToDate =
        rawFallbackTo && fallbackFromDate && rawFallbackTo < fallbackFromDate ? fallbackFromDate : rawFallbackTo;
      const docsForMatrix = studyDocs?.documents.length
        ? studyDocs.documents
        : (await quickSearch(pool, actor, {
            query: body.query.trim(),
            platforms: usable.map((u) => u.platform),
            fromDate: fallbackFromDate,
            toDate: fallbackToDate,
          }).catch(() => null))?.documents ?? [];
      if (docsForMatrix.length) {
        const rows = buildMeaningMatrix(body.query.trim(), docsForMatrix);
        if (rows.length > 0) meaningMatrix = { sampledCount: docsForMatrix.length, rows };
      }
    }
    return finalizeAndPersist({
      ...provisionalRoot,
      elapsedMs: Date.now() - t0,
      meaningMatrix,
      sourceOverlap: await verifySourceOverlap(platformStudies, retrieval?.purpose, data=>callPythonWorker(bridge,"analyze/overlap",data)),
    });
  }

  const onlineLimit = Math.min(limit, 1200);
  const loadOnline = async (request: ExploreAnalyzeRequest): Promise<ExploreOnlineInput> => {
    checkCancellation();
    if ((freezeInputs || paired) && options?.replay) {
      await loadAuthorizedStudy(pool, bridge, actor, options.replay.studyId);
      const frozen = await bridge.studyStore?.loadInputForOwner?.(options.replay.studyId, actor.userId);
      if (!frozen) fail(409, 'study_input_snapshot_unavailable');
      onlineInput = frozen;
      return frozen;
    }
    if (alignedSelection) request = { ...request, cutoff };
    const cap = request.limit ?? DEFAULT_EXPLORE_LIMIT;
    const secondaryLimit = cap < 50 ? 0 : currentSelection ? allowSecondary ? Math.min(120, Math.floor(cap / 4)) : 0
      : secondaryTerms.length ? Math.min(120, Math.max(25, Math.floor(cap / 4))) : 0;
    const primaryLimit = currentSelection ? cap : cap - secondaryLimit;
    const snapshotIds = alignedSelection ? options?.replay?.request.researchAccess?.onlineDocumentIds : undefined;
    const fetchPrimaryLimit = body.selectedMeaning
      ? Math.min(Math.max(primaryLimit * 3, 600), 2400)
      : primaryLimit;
    const rawFirst = await loadAuthorizedPgDocuments(pool, actor, { ...request, limit: fetchPrimaryLimit }, onlineTerms, snapshotIds, forms);
    const filterBySelectedMeaning = <T extends { title?: string; text: string }>(docs: T[]): T[] => {
      if (!body.selectedMeaning) return docs;
      const targetRegex = staticMeaningChoice?.match ?? domainMeaningChoice?.match;
      const otherStaticRegexes = staticMeaningEntry?.meanings.filter((m) => m.id !== body.selectedMeaning!.id).map((m) => m.match) ?? [];
      const excludeLower = canonicalMeaningExcludes.map((t) => t.toLowerCase()).filter(Boolean);
      const includeLower = canonicalMeaningIncludes.map((t) => t.toLowerCase()).filter(Boolean);
      return docs.filter((doc) => {
        const ctx = `${doc.title ?? ""}\n${doc.text}`;
        const lower = ctx.toLowerCase();
        if (excludeLower.some((ex) => lower.includes(ex))) return false;
        if (otherStaticRegexes.some((rx) => rx.test(ctx)) && (!targetRegex || !targetRegex.test(ctx))) return false;
        if (targetRegex) return targetRegex.test(ctx);
        if (includeLower.length > 0) return includeLower.some((inc) => lower.includes(inc));
        return true;
      });
    };
    const filteredFirstDocs = body.selectedMeaning
      ? filterBySelectedMeaning(rawFirst.docs).slice(0, primaryLimit)
      : rawFirst.docs;
    const first = body.selectedMeaning
      ? { ...rawFirst, docs: filteredFirstDocs, rawCount: filteredFirstDocs.length }
      : rawFirst;
    checkCancellation();
    const terms = !secondaryLimit ? [] : currentSelection
      ? [...new Set([...secondaryTerms.slice(0, 2), ...(body.retrievalPlan ? [] : candidateConcepts(first.docs, indexedTerms)), ...secondaryTerms])].slice(0, body.retrievalPlan ? 8 : 5)
      : secondaryTerms;
    const coreBatches = body.supplementalMaterial?.filter((item) => item.role === 'core').map((item) => item.batchId) ?? [];
    const relatedBatches = body.supplementalMaterial?.filter((item) => item.role === 'related').map((item) => item.batchId) ?? [];
    if (!terms.length && !coreBatches.length && !relatedBatches.length) {
      const result = { ...first, secondaryPass: undefined };
      if (freezeInputs) onlineInput = result;
      return result;
    }
    const coreSupplied = coreBatches.length ? await loadAuthorizedPgDocuments(pool, actor, { ...request, query: '',
      batchIds: coreBatches, limit: Math.min(200, cap) }, undefined, snapshotIds) : { docs: [], dataVersion: '', isSampled: false };
    const filteredCoreSupplied = body.selectedMeaning ? filterBySelectedMeaning(coreSupplied.docs) : coreSupplied.docs;
    const primaryDocs = [...new Map([...first.docs, ...filteredCoreSupplied].map((doc) => [doc.document_id, doc])).values()];
    const second = terms.length ? await loadAuthorizedPgDocuments(pool, actor, { ...request, limit: secondaryLimit }, terms, snapshotIds)
      : { docs: [], dataVersion: '', isSampled: false };
    const filteredSecondDocs = body.selectedMeaning ? filterBySelectedMeaning(second.docs) : second.docs;
    const supplied = relatedBatches.length ? await loadAuthorizedPgDocuments(pool, actor, { ...request, query: '',
      batchIds: relatedBatches, limit: Math.min(120, cap) }, undefined, snapshotIds) : { docs: [], dataVersion: '', isSampled: false };
    const filteredSuppliedDocs = body.selectedMeaning ? filterBySelectedMeaning(supplied.docs) : supplied.docs;
    const docs = [...new Map([...primaryDocs, ...filteredSecondDocs, ...filteredSuppliedDocs].map((doc) => [doc.document_id, doc])).values()];
    const version = createHash("sha256").update(JSON.stringify([first.dataVersion, coreSupplied.dataVersion, second.dataVersion, supplied.dataVersion])).digest("hex").slice(0, 24);
    const result = { ...first, docs, rawCount: docs.length, isSampled: first.isSampled || coreSupplied.isSampled || second.isSampled || supplied.isSampled,
      ...(relatedBatches.length || coreBatches.length ? { primaryDocumentIds: primaryDocs.map((doc) => doc.document_id) } : {}),
      sampleCap: primaryLimit + secondaryLimit + (coreBatches.length ? Math.min(200, cap) : 0) + (relatedBatches.length ? Math.min(120, cap) : 0),
      dataVersion: `pg:${request.sourceMode}:${version}`,
      secondaryPass: { source: "pg" as const, terms: [...new Set([...terms, ...supplementalTerms])], read: coreSupplied.docs.length + second.docs.length + supplied.docs.length, added: docs.length - first.docs.length } };
    if (freezeInputs) onlineInput = result;
    return result;
  };
  const readOnline = (request:ExploreAnalyzeRequest)=>{
    const reading=Date.now();
    return loadOnline(request).finally(()=>progress?.record('onlineMs',reading));
  };
  progress?.update({stage:"retrieving",activity:"scope",stageLabel:"正在核对归档范围与站内资料",percent:7});
  const [archiveStatus, pooledPg] = await Promise.all([
    linkedStatus ?? bridge.checkArchiveStatus(pool, actor),
    redditPool ? readOnline({ ...body, cutoff, limit: onlineLimit }) : null,
  ]);
  let poolArchiveState: NonNullable<ExploreSourceProfile["coverage"]>["archive"] =
    archiveStatus.state === "archive_forbidden" ? "forbidden" : "unavailable";

  const fromMonth = body.from && Number.isFinite(Date.parse(body.from)) ? new Date(body.from).toISOString().slice(0, 7) : null;
  const archiveMonths = archiveStatus.months.filter((month) =>
    (!fromMonth || month >= fromMonth) && (!body.to || Date.parse(`${month}-01T00:00:00Z`) < Date.parse(body.to)),
  );
  if (redditPool && archiveStatus.available && !archiveMonths.length) poolArchiveState = "out_of_window";
  if (redditPool && archiveStatus.available && archiveMonths.length && !canSearchArchive) poolArchiveState = "query_unsupported";
  if ((!paired && body.sourceMode === "archive") || (redditPool && archiveStatus.available && archiveMonths.length > 0 && canSearchArchive)) {
    if (!archiveStatus.available) {
      const httpCode = archiveStatus.state === "archive_forbidden" ? 403 : 503;
      fail(httpCode, archiveStatus.state || "archive_offline");
    }
    let months = archiveMonths;
    let query = plannedArchiveQuery;
    let subreddits = body.subreddits ?? [];
    let from = body.from ?? null;
    let to = body.to ?? null;

    if (linkedArchive) {
      const bounded = intersectArchiveRefScope(linkedArchive.scope, { ...body, query });
      months = bounded.months.filter(month=>archiveMonths.includes(month));
      query = bounded.query;
      subreddits = bounded.subreddits;
      from = bounded.from;
      to = bounded.to;
    }

    if (!months.length) fail(400, "archive_out_of_window");
    progress?.update({
      delegatedToPython: true,
      stage: "retrieving",
      activity:"queued", stageLabel: `正在通过 DuckDB + FTS5 检索 ${months.length} 个月归档数据`,
      percent: 10,
    });

    const archiveRequest = {
      runId: workerRunId,
      panels:plannedPanels, windowVersion,
      trialTerm,
      trialTarget:trialTerm ? trialTarget(body) : undefined,
      trialAttributes:trialTerm ? trialAttributes(body) : undefined,
      fullReviewedSeeds: alignedTopic || (reviewedSelection && !!body.retrievalPlan),
      months,
      query,
      subreddits,
      from,
      to,
      includeComments: Boolean(body.includeComments),
      groupBy,
      profile,
      accelMode: body.accelMode,
      useV2Sentiment: body.useV2Sentiment,
      limit,
      scopeNamespace: scopeHash.slice(0, 32),
      onlineDocuments: pooledPg?.docs,
      analysisSeeds: alignedSelection && (redditPool || (reviewedSelection && !booleanQuery && !linkedArchive)) ? admissionTerms : currentSelection && redditPool ? [
        ...indexedTerms, ...(retrievalWidth === "exact" && parsed?.hasChinese ? parsed.coreTerms.slice(1, 2) : []),
      ] : coreTerms.length ? coreTerms : undefined,
      researchContext,
      secondaryRecall: allowSecondary && !body.archiveRefId,
      admissionVersion,
      legacyLedgerDates: !currentSelection,
    };
    let workerResult: WorkerAnalyzePayload | null = null;
    if (trialTerm) {
      if (!archiveStatus.sourceId || !archiveStatus.version) fail(409,"trial_source_changed");
      const measured = await callPythonWorker<TrialSample>(bridge, "analyze/archive", archiveRequest);
      return {sample:trialSample(measured, !!pooledPg?.isSampled), archiveVersion:archiveStatus.version,
        archiveSourceId:archiveStatus.sourceId, onlineDocumentIds:(pooledPg?.docs ?? []).map(d=>d.document_id)};
    }
    try {
      checkCancellation();
      workerResult = await callPythonWorker<WorkerAnalyzePayload>(bridge, "analyze/archive", archiveRequest,progress);
      if (contextualAdmission && workerResult.admissionVersion !== admissionVersion) fail(503, 'research_worker_upgrade_required');
    } catch (error) {
      if (error instanceof AppError && error.message === 'research_worker_upgrade_required') throw error;
      checkCancellation();
      if (!redditPool || !(error instanceof AppError)) throw error;
      if (modernSelection && modelExpansion && !booleanQuery && error.message === "invalid_query") {
        poolArchiveState = "query_unsupported";
        retrieval?.warnings.push("历史归档未接受自动扩展表达式，已保留授权的站内检索结果。");
      } else if (error.statusCode < 500 && error.statusCode !== 409) {
        throw error;
      }
    }
    if (workerResult && (!redditPool || typeof workerResult.candidateCount === "number")) {
      researchAccess.archiveSourceId = archiveStatus.sourceId;
      researchAccess.onlineDocumentIds = [...new Set((pooledPg?.docs ?? []).map((doc) => doc.document_id))];
      const panels = readPanels(workerResult);
      const actualTimeRange = workerResult.timeRange ?? {
        from: from ? from.slice(0, 10) : (months[0] ? `${months[0]}-01` : null),
        to: to ? to.slice(0, 10) : null,
        activeDays: 0,
      };
      const sourceProfile: ExploreSourceProfile = {
        sourceMode: body.sourceMode,
        sourceLabel: SOURCE_MODE_LABELS[body.sourceMode],
        engine: "duckdb_potion_worker",
        engineLabel: "DuckDB + Potion Python 分析引擎",
        potionModelReady: workerResult.potionModelReady,
        rawDocuments: workerResult.candidateCount ?? workerResult.rawDocuments,
        analyzedDocuments: workerResult.analyzedDocuments,
        isSampled: Boolean(workerResult.isTruncated || pooledPg?.isSampled),
        sampleCap: (workerResult.sampleCap ?? limit) + (redditPool ? pooledPg?.sampleCap ?? 0 : 0),
        timeRange: actualTimeRange,
        platformBreakdown: workerResult.analyzedDocuments
          ? [{ platform: redditPool ? "reddit" : "reddit_archive", documents: workerResult.analyzedDocuments, sharePct: 100 }]
          : [],
        impactNotes: buildSourceImpactNotes(body.sourceMode, "duckdb_potion_worker", {
          potionModelReady: workerResult.potionModelReady,
          isSampled: Boolean(workerResult.isTruncated || pooledPg?.isSampled),
          sampleCap: limit,
          analyzedDocuments: workerResult.analyzedDocuments,
          platformCount: 1,
        }),
        coverage: redditPool ? {
          cutoff, archive: "used", archiveMatchedPosts: workerResult.archiveMatchedPosts ?? null,
          archiveRetrieved: workerResult.archiveRetrieved ?? 0, onlineRetrieved: workerResult.onlineRetrieved ?? 0,
          duplicateIdentities: workerResult.duplicateIdentities ?? 0, candidateCount: workerResult.candidateCount ?? 0,
          countIsLowerBound: Boolean(workerResult.isTruncated || pooledPg?.isSampled || body.includeComments),
        } : undefined,
      };

      return finalizeAndPersist({
        studyId: workerResult.studyId,
        dataVersion: workerResult.dataVersion,
        // Reviewed expressions may contain synthetic parentheses, aliases and exclusions.
        // Keep those in retrieval.archiveQuery so the workbench can edit the original topic.
        query: redditPool || exactArchive || (reviewedSelection && directExpansion) ? originalQuery : query,
        generatedAt: new Date().toISOString(),
        elapsedMs: Date.now() - t0,
        sourceProfile,
        panels,
        retrieval: retrieval ? { ...retrieval, archiveQuery: query, passes: [
          ...(pooledPg?.secondaryPass ? [pooledPg.secondaryPass] : []),
          ...(workerResult.secondaryPass ? [{ source: "r4" as const, ...workerResult.secondaryPass }] : []),
        ] } : undefined,
        semanticContext: workerResult.semanticContext ?? undefined,
        guidedNextSteps: buildDynamicGuidance(originalQuery, sourceProfile, panels, true, retrieval),
      });
    }
  }

  // Live / API / Project PG16 content sources
  progress?.update({
    stage: "retrieving",
    activity:"online", stageLabel: "正在检索已授权内容",
    percent: 15,
  });
  const loaded = options?.fixed?.input ?? pooledPg ?? await readOnline(body);
  if(paired){
    const grant=options?.fixed?.access??options?.replay?.request.researchAccess;
    if(!grant||!loaded.dataVersion.startsWith('atlas-windows:'))fail(409,'study_input_snapshot_unavailable');
    onlineInput=loaded;
    Object.assign(researchAccess,grant);
  }else researchAccess.onlineDocumentIds = [...new Set(loaded.docs.map((doc) => doc.document_id))];
  if (coveredSelection && !options?.replay) {
    loaded.coverageDays=storedDayCoverage(loaded,body,cutoff);
    loaded.dataVersion += ":local-days-"+createHash("sha256").update(JSON.stringify(loaded.coverageDays)).digest("hex").slice(0,16);
  }
  const newsEvents = body.sourceMode === "info_stream" ? groupStories(
    [...loaded.docs].reverse().map((doc) => ({ id: doc.document_id, title: doc.title || doc.text.slice(0, 160), url: doc.url,
      links: doc.related_links ?? [], doc })),
  ).map((cluster) => cluster.reduce((best, candidate) => candidate.doc.text.length > best.doc.text.length ? candidate : best).doc) : undefined;
  const pg = newsEvents ? { ...loaded, docs: newsEvents, dataVersion: `${loaded.dataVersion}:story-events-v1` } : loaded;
  let workerFailed = false;
  // Health probes are for diagnostics. A short probe timeout under load must not
  // choose a different algorithm for one platform in a concurrent study.
  if (bridge.enabled && bridge.url && bridge.token && pg.docs.length > 0 && options?.replay?.response.sourceProfile.engine !== "pg_builtin_fast") {
    try {
      progress?.update({
        delegatedToPython: true,
        stage: "ingesting",
        activity:"normalizing", stageLabel: `正在整理 ${pg.docs.length} 条站内记录`,
        percent: 20,
        rawDocuments: pg.docs.length,
      });
      const literalSeeds = body.query
        .trim()
        .split(/\s+/)
        .filter((s) => s.length >= 2 && !/^(AND|OR|NOT)$/i.test(s))
        .slice(0, 8);
      const workerRequest = {
        runId: workerRunId,
        panels:plannedPanels, windowVersion,
        trialTerm,
        trialTarget:trialTerm ? trialTarget(body) : undefined,
        trialAttributes:trialTerm ? trialAttributes(body) : undefined,
        documents: pg.docs,
        coverageDays: pg.coverageDays,
        dataVersion: `${pg.dataVersion}:${scopeHash.slice(0, 24)}`,
        researchPool: redditPool ? "reddit" : undefined,
        identityOnly: exactWindows ? false : useResearchPlan,
        admissionVersion,
        researchContext: researchContext && { ...researchContext, candidateTerms: loaded.secondaryPass?.terms ?? secondaryTerms },
        seeds: exactWindows ? [] : admissionTerms.length ? admissionTerms : literalSeeds,
        groupBy,
        profile,
        accelMode: body.accelMode,
        useV2Sentiment: body.useV2Sentiment,
      };
      if (trialTerm) {
        const measured = await callPythonWorker<TrialSample>(bridge,"analyze/documents",workerRequest);
        return {sample:trialSample(measured,pg.isSampled), onlineDocumentIds:researchAccess.onlineDocumentIds};
      }
      checkCancellation();
      const workerResult = await callPythonWorker<WorkerAnalyzePayload>(bridge, "analyze/documents", workerRequest,progress);
      if (contextualAdmission && workerResult.admissionVersion !== admissionVersion) fail(503, 'research_worker_upgrade_required');
      const panels = readPanels(workerResult);
      const sourceProfile = summarizeSourceProfile(
        body.sourceMode,
        "python_potion_worker",
        workerResult.potionModelReady,
        pg.rawCount,
        workerResult.analyzedDocuments,
        pg.isSampled,
        pg.sampleCap,
        pg.docs,
      );
      if (pg.coverageDays) sourceProfile.impactNotes.push("完整日仅表示截至快照的授权库内检索未截断且覆盖 UTC 整日，不代表外部平台采全。缺测、截断和补充样本不作连续基线。");
      if (newsEvents) sourceProfile.sampleUnit = "article_event";
      if (workerResult.timeRange) sourceProfile.timeRange = workerResult.timeRange;
      if (workerResult.platformBreakdown) sourceProfile.platformBreakdown = workerResult.platformBreakdown;
      if (redditPool) sourceProfile.coverage = {
        cutoff, archive: poolArchiveState, archiveMatchedPosts: null, archiveRetrieved: 0,
        onlineRetrieved: pg.docs.length, duplicateIdentities: workerResult.duplicateIdentities ?? 0,
        candidateCount: workerResult.rawDocuments, countIsLowerBound: pg.isSampled ||
          poolArchiveState === "unavailable" || poolArchiveState === "query_unsupported",
      };
      return finalizeAndPersist({
        studyId: workerResult.studyId,
        dataVersion: workerResult.dataVersion,
        query: body.query.trim(),
        generatedAt: new Date().toISOString(),
        elapsedMs: Date.now() - t0,
        sourceProfile,
        panels,
        retrieval: retrieval ? { ...retrieval, archiveQuery: undefined, passes: loaded.secondaryPass ? [loaded.secondaryPass] : [] } : undefined,
        semanticContext: workerResult.semanticContext ?? undefined,
        guidedNextSteps: buildDynamicGuidance(body.query.trim(), sourceProfile, panels, archiveStatus.available, retrieval),
      });
    } catch (error) {
      if (error instanceof AppError && error.message === 'research_worker_upgrade_required') throw error;
      if (trialTerm) throw error;
      workerFailed = true;
      // Gracefully degrade to builtin fast engine if Python worker fails mid-flight
    }
  }

  if (trialTerm) {
    if (pg.docs.length) fail(503,"trial_worker_unavailable");
    return {sample:{trialVersion:1, admissionVersion, members:[], matchedPosts:null, sampled:pg.isSampled,
      candidates:0, candidateIds:[], targetIds:[], secondaryTerms:[]}, onlineDocumentIds:researchAccess.onlineDocumentIds};
  }
  checkCancellation();
  const computing=Date.now();
  const fallback = runBuiltinExploreAnalysis(pg.docs, {
    panels:plannedPanels,
    dataVersion: `${pg.dataVersion}:${scopeHash.slice(0, 24)}`,
    groupBy,
    query: exactWindows ? '' : body.query.trim(),
    ownerUserId: actor.userId,
    redditIdentityOnly: redditPool,
    identityOnly: exactWindows ? false : useResearchPlan,
    coreTerms: exactWindows ? [] : supplementalTerms.length && !booleanQuery ? admissionTerms : onlineTerms.length ? alignedSelection ? admissionTerms : indexedTerms : undefined,
    coreDocumentIds: supplementalTerms.length && booleanQuery ? loaded.primaryDocumentIds : undefined,
    qualifyOpinion: currentSelection,
    stableInputHash: freezeInputs,
    legacyCommerce: admissionVersion < 4,
    discussionOnly: targetAdmission,
  });
  progress?.record('builtinMs',computing);
  const sourceProfile = summarizeSourceProfile(
    body.sourceMode,
    "pg_builtin_fast",
    false,
    pg.rawCount,
    fallback.analyzedDocuments,
    pg.isSampled,
    pg.sampleCap,
    pg.docs,
  );
  if (newsEvents) sourceProfile.sampleUnit = "article_event";
  sourceProfile.timeRange = fallback.timeRange;
  sourceProfile.platformBreakdown = fallback.platformBreakdown;
  if (targetAdmission && pg.docs.length) {
    sourceProfile.impactNotes.unshift('基础模式按整篇讨论分析，未验证评价对象或同款价格。查看品牌与商品反馈需完整分析服务。');
  }
  if (workerFailed) sourceProfile.impactNotes.unshift('完整分析服务本次未能完成，当前显示内置基础分析。部分商业专题不可用；可保留本次结果或稍后明确重新分析。');
  if (redditPool) sourceProfile.coverage = {
    cutoff, archive: poolArchiveState, archiveMatchedPosts: null, archiveRetrieved: 0,
    onlineRetrieved: pg.docs.length, duplicateIdentities: fallback.duplicateIdentities, candidateCount: pg.docs.length,
    countIsLowerBound: pg.isSampled || poolArchiveState === "unavailable",
  };
  return finalizeAndPersist({
    studyId: fallback.studyId,
    dataVersion: `${pg.dataVersion}:${scopeHash.slice(0, 24)}`,
    query: body.query.trim(),
    generatedAt: new Date().toISOString(),
    elapsedMs: Date.now() - t0,
    sourceProfile,
    panels: fallback.panels,
    retrieval: retrieval ? { ...retrieval, archiveQuery: undefined, passes: loaded.secondaryPass ? [loaded.secondaryPass] : [] } : undefined,
    guidedNextSteps: buildDynamicGuidance(body.query.trim(), sourceProfile, fallback.panels, archiveStatus.available, retrieval),
  });
}

function includesEvidenceReference(value: unknown, evidenceId: string): boolean {
  if (typeof value !== "object" || value === null) return false;
  if ("id" in value && value.id === evidenceId && "member_count" in value) return true;
  return Object.values(value).some((child: unknown) => includesEvidenceReference(child, evidenceId));
}

function researchSummaryPanels(result: ExploreAnalyzeResponse, panelIds?: ExplorePanelId[]) {
  const panels = result.panels.filter((panel) => !panelIds || panelIds.includes(panel.panel_id));
  if (result.sourceProfile.sampleUnit==="article_event") return panels.filter(p=>/^P0[1-8]$/.test(p.panel_id));
  const related = result.semanticContext?.opportunityMetrics;
  const template = result.panels.find((panel) => panel.panel_id === 'P14');
  if (related?.length && template && (!panelIds || panelIds.includes('P14') || panelIds.includes('P10'))) panels.push({ ...template, metrics: related.map((metric) =>
    ({ ...metric, metric_id: `RELATED_${metric.metric_id}`, title: `关联机会样本 · ${metric.title}` })) });
  return panels;
}

const evidenceReplays = new Map<string, Promise<ExploreAnalyzeResponse>>();

export async function executeExploreEvidence(
  pool: Pool,
  bridge: ExploreArchiveBridge,
  actor: Actor,
  body: ExploreEvidenceRequest,
  options?: { representativeLimit?: number },
): Promise<ExploreEvidenceResponse> {
  const saved = await authorizeStudyEvidence(pool, bridge, body.studyId, actor);
  if(body.evidenceId.startsWith('ax_')&&body.studyId.startsWith('atlas_')){
    if(process.env.ATLAS_ENABLED!=='1')fail(404,'research_unavailable')
    const {pointEvidence}=await import('../research/points.js')
    // The persisted snapshot is owned and re-authorized above. Its coordinates
    // refer to that version, not a fresh R4 query or the latest month's corpus.
    if(!saved?.request.researchAccess)fail(403,'study_source_revoked')
    const {rows:[snapshot]}=await pool.query('SELECT manifest FROM research_artifact WHERE study_id=$1',[body.studyId])
    if(!snapshot)fail(404,'evidence_not_found')
    return pointEvidence(pool,actor.userId,body,{available:true,sourceId:saved.request.researchAccess.archiveSourceId??(saved.request.researchAccess.onlineDocumentIds.length?'library':undefined),
      version:snapshot.manifest.r4Study?snapshot.manifest.version:saved.dataVersion})
  }
  return readStudyEvidence(pool,bridge,actor,saved,body,options);
}

// The period comparison uses up to fourteen day references from a single
// authorized snapshot. Load its full JSON once and recheck before disclosure.
async function readStudyEvidence(
  pool:Pool,bridge:ExploreArchiveBridge,actor:Actor,
  saved:Awaited<ReturnType<typeof authorizeStudyEvidence>>,
  body:ExploreEvidenceRequest, options?:{representativeLimit?:number},
): Promise<ExploreEvidenceResponse> {
  const { studyId, evidenceId, intersectEvidenceIds = [], offset = 0, limit = 20 } = body;
  if(saved && saved.response.studyId!==studyId)fail(404,"study_not_found");
  if (saved && [evidenceId, ...intersectEvidenceIds].some((id) =>
    !includesEvidenceReference([saved.response.panels, saved.response.semanticContext], id))) fail(404, "evidence_not_found");
  const resolve = async () => {
    const local = resolveBuiltinEvidence(studyId, evidenceId, offset, limit, actor.userId, intersectEvidenceIds);
    if (local) return local;
    if (saved?.response.sourceProfile.engine === "pg_builtin_fast") fail(404, "evidence_not_found");
    return callPythonWorker<ExploreEvidenceResponse>(bridge, "analyze/evidence", { studyId, evidenceId, intersectEvidenceIds, offset, limit, representativeLimit: options?.representativeLimit });
  };
  const read = async () => {
    const page = await resolve();
    return { ...page, items: page.items.map((item) => ({ ...item, url: exploreEvidenceUrl(item) ?? undefined })) };
  };
  try {
    return await read();
  } catch (error) {
    if (!(error instanceof AppError) || error.statusCode !== 404 || !saved?.request.researchAccess ||
        !includesEvidenceReference([saved.response.panels, saved.response.semanticContext], evidenceId)) throw error;
  }
  let pending = evidenceReplays.get(studyId);
  if (!pending) {
    if (evidenceReplays.size >= 4) fail(503, "study_evidence_replay_busy");
    const { researchAccess: _researchAccess, modelExpansion, selectionVersion: _selectionVersion, conditionPlan: _conditionPlan, windowVersion: _windowVersion, commerceVersion: _commerceVersion, consumerVersion: _consumerVersion, bilingualApple: _bilingualApple, wordFormsVersion: _forms, ...originalRequest } = saved.request;
    pending = executeExploreAnalysis(pool, bridge, actor, { ...originalRequest, runId: undefined }, { replay: saved, modelExpansion })
      .finally(() => evidenceReplays.delete(studyId));
    evidenceReplays.set(studyId, pending);
  }
  await pending;
  await authorizeStudyEvidence(pool, bridge, studyId, actor);
  return read();
}

const activeTrials = new Set<string>();

export async function executeTermTrial(pool:Pool,bridge:ExploreArchiveBridge,actor:Actor,trial:ExploreTrialRequest,
  refresh:()=>Promise<Actor>):Promise<ExploreTrialResponse> {
  if (activeTrials.has(actor.userId) || activeTrials.size>=4) fail(429,"trial_busy");
  activeTrials.add(actor.userId);
  const start = Date.now();
  try {
    const saved = await loadAuthorizedStudy(pool,bridge,actor,trial.studyId);
    const {researchAccess,modelExpansion,selectionVersion:_version,conditionPlan:_conditions,windowVersion:_windowVersion,commerceVersion:_commerceVersion,consumerVersion:_consumerVersion,
      ...scope} = saved.request;
    if (!scope.cutoff || !researchAccess) fail(422,"trial_scope_unsupported");
    const {base,plan,term,isolated} = pairedPlans(scope,saved.response,trial,modelExpansion);
    const measure = async (retrievalPlan:typeof plan) => {
      const frame = await runAnalysis(pool,bridge,actor,
        {...scope, runId:undefined, retrievalPlan, useModelTerms:false}, {trialTerm:term, modelExpansion:null});
      if (!("sample" in frame)) fail(503,"trial_worker_unavailable");
      if (researchAccess.archiveSourceId !== frame.archiveSourceId) fail(409,"trial_source_changed");
      return frame;
    };
    // Sequential arms keep one interactive run from occupying both analytics slots.
    const before = await measure(base);
    const after = await measure(plan);
    const current = await refresh();
    if (current.userId !== actor.userId) fail(403,"study_source_revoked");
    await loadAuthorizedStudy(pool,bridge,current,trial.studyId);
    await assertResearchAccess(pool,bridge,current,{archiveSourceId:after.archiveSourceId,
      onlineDocumentIds:[...new Set([...before.onlineDocumentIds,...after.onlineDocumentIds])]});
    return {term, role:trial.role, ...compareTrial(before,after,{...trial,term},trialTarget(scope),trialAttributes(scope)),
      cutoff:scope.cutoff, limit:scope.limit ?? DEFAULT_EXPLORE_LIMIT,
      unit:scope.sourceMode==="info_stream"?"story_representative":"document",
      elapsedMs:Date.now()-start, ...(isolated ? {isolated} : {}), plan:isolated ? base : plan, locked:!!scope.retrievalPlan};
  } finally {
    activeTrials.delete(actor.userId);
  }
}

export function registerExploreRoutes(app: FastifyInstance, pool: Pool, bridge: ExploreArchiveBridge) {
  const api = app.withTypeProvider<TypeBoxTypeProvider>();
  const read = { auth: { access: "authenticated", browserOnly: true } } as const;

  api.post("/v1/explore/suggestions", { config: read, schema: { body: Type.Object({...QuickSearchRequest.properties,extended:Type.Optional(Type.Boolean())},{additionalProperties:false}) } }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const {extended,...input}=request.body;
    return meaningSuggestions(pool, request.actor!, input,extended);
  });

  api.post("/v1/explore/quick-search", { config: read, schema: { body: QuickSearchRequest } }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    return quickSearch(pool, request.actor!, request.body);
  });

  api.post("/v1/explore/study-search", { config: read, schema: { body: StudySearchRequest } }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const actor = request.actor!;
    const root = await loadAuthorizedStudy(pool,bridge,actor,request.body.studyId);
    const loaded = new Map([[root.studyId,root]]);
    const result = await studySearch(root.response,request.body,async body=>{
      const saved = loaded.get(body.studyId) ?? await loadAuthorizedStudy(pool,bridge,actor,body.studyId);
      loaded.set(body.studyId,saved);
      const page = await readStudyEvidence(pool,bridge,actor,saved,body);
      const access = saved.request.researchAccess;
      const online = new Set(access?.onlineDocumentIds);
      if(page.items.some(item=>item.source_type==="reddit_archive" ? !access?.archiveSourceId : !online.has(item.document_id)))
        fail(403,"study_source_revoked");
      return page;
    });
    const current = await bridge.refreshEvidenceActor?.(request) ?? actor;
    for(const id of loaded.keys()) await assertStudyAccess(pool,bridge,current,id);
    return result;
  });

  api.get(
    "/v1/explore/capabilities",
    { config: read, schema: { response: { 200: ExploreCapabilitiesResponse } } },
    async (request) => {
      const actor = request.actor!;
      const [archiveStatus, workerHealth, countRows] = await Promise.all([
        bridge.checkArchiveStatus(pool, actor),
        checkPythonWorkerHealth(bridge),
        (async () => {
          const compiled = compileContentFilter(actor, {}, undefined, {}, false, contentVisibility(actor));
          const { rows } = await pool.query<{ code: string; cnt: string; earliest: Date | null; latest: Date | null }>(
            `SELECT p.code, COUNT(DISTINCT c.id)::text AS cnt, MIN(c.created_at_source) AS earliest,
               MAX(c.created_at_source) AS latest FROM ${contentSourceTables}
               WHERE ${compiled.text} AND c.availability NOT IN ('removed','deleted') GROUP BY p.code`,
            compiled.values,
          );
          return rows;
        })(),
      ]);

      const byPlat = new Map(countRows.map((r) => [r.code, Number(r.cnt) || 0]));
      const infoStream = byPlat.get("web") ?? 0;
      const reddit = byPlat.get("reddit") ?? 0;
      const x = byPlat.get("x") ?? 0;
      const bluesky = byPlat.get("bluesky") ?? 0;
      const total = [...byPlat.values()].reduce((s, v) => s + v, 0);

      return {
        archiveAvailable: archiveStatus.available,
        archiveState: archiveStatus.state,
        archiveMonths: archiveStatus.months,
        poolCoverage: countRows.map((row) => ({ platform: row.code, onlineDocuments: Number(row.cnt) || 0, earliest: row.earliest?.toISOString() ?? null, latest: row.latest?.toISOString() ?? null })),
        pythonWorkerReady: workerHealth.pythonWorkerReady,
        potionModelReady: workerHealth.potionModelReady,
        balancedReady: workerHealth.balancedReady,
        v2Runtime: workerHealth.v2Runtime,
        liveContentCounts: { total, infoStream, reddit, x, bluesky },
        scenarios: EXPLORE_SCENARIOS,
      };
    },
  );

  api.get(
    "/v1/explore/progress/:runId",
    { config: read, schema: { params: ExploreProgressParams, response: { 200: ExploreProgressResponse } } },
    request => readExploreProgress(bridge, request.actor!.userId, request.params.runId),
  );

  api.post("/v1/explore/progress/:runId/cancel", {
    config: {auth:{access:"viewer_write", browserOnly:true}}, schema:{params:ExploreProgressParams},
  },request=>({cancelled:cancelExploreProgress(request.actor!.userId,request.params.runId)}));

  api.post(
    "/v1/explore/analyze",
    { config: read, schema: { body: ExploreAnalyzeRequest, response: { 200: ExploreAnalyzeResponse } } },
    async (request) => {
      const result = await executeExploreAnalysis(pool, bridge, request.actor!, request.body);
      await authorizeStudyEvidence(pool, bridge, result.studyId, await bridge.refreshEvidenceActor?.(request) ?? request.actor!);
      return result;
    },
  );

  api.post("/v1/explore/term-trial", {
    config: read, schema: { body: ExploreTrialRequest, response: { 200: ExploreTrialResponse } },
  }, request=>executeTermTrial(pool,bridge,request.actor!,request.body,
    async ()=>await bridge.refreshEvidenceActor?.(request) ?? request.actor!));

  api.post(
    "/v1/explore/evidence",
    { config: read, schema: { body: ExploreEvidenceRequest, response: { 200: ExploreEvidenceResponse } } },
    async (request) => {
      const result = await executeExploreEvidence(pool, bridge, request.actor!, request.body);
      await authorizeStudyEvidence(pool, bridge, request.body.studyId, await bridge.refreshEvidenceActor?.(request) ?? request.actor!);
      return result;
    },
  );

  api.post("/v1/explore/periods", { config:read, schema:{body:PeriodComparisonQuery} },async request=>{
    const {studyId,end,days}=request.body;
    const actor=request.actor!;
    const saved=await loadAuthorizedStudy(pool,bridge,actor,studyId);
    const result=await comparePeriods(saved.response,days,end,(evidenceId,limit)=>
      readStudyEvidence(pool,bridge,actor,saved,{studyId,evidenceId,limit}),saved.request);
    const refreshed=await bridge.refreshEvidenceActor?.(request)??actor;
    const latest=await loadAuthorizedStudy(pool,bridge,refreshed,studyId);
    if(latest.response.dataVersion!==saved.response.dataVersion)fail(409,"study_changed");
    return result;
  });

  api.post("/v1/explore/evidence/summary", {
    config: { auth: { access: "viewer_write", browserOnly: true } },
    schema: { body: ExploreEvidenceSummaryRequest, response: { 200: ExploreEvidenceSummaryResponse } },
  }, async (request): Promise<ExploreEvidenceSummaryResponse> => {
    const actor = request.actor!;
    const { studyId, evidenceId, language, intersectEvidenceIds } = request.body;
    const evidenceRequest = { studyId, evidenceId, intersectEvidenceIds, limit: 40 };
    const evidence = await executeExploreEvidence(pool, bridge, actor, evidenceRequest, { representativeLimit: 24 });
    const candidates = evidence.items.map((item, index) => ({ number: (evidence.positions?.[index] ?? index) + 1, item }));
    const offsets = evidence.selection ? [] : [...new Set([Math.floor(evidence.total / 2), Math.max(0, evidence.total - 40)])].filter((offset) => offset >= 40);
    for (const offset of offsets) {
      const page = await executeExploreEvidence(pool, bridge, actor, { ...evidenceRequest, offset });
      candidates.push(...page.items.map((item, index) => ({ number: offset + index + 1, item })));
    }
    const selected = diverseEvidence(candidates);
    const samples = selected.map(({ number, text }) => ({ number, text }));
    if (!samples.length) return { state: "empty", sampled: 0, points: [] };
    const currentActor = await bridge.refreshEvidenceActor?.(request) ?? actor;
    const study = await authorizeStudyEvidence(pool, bridge, studyId, currentActor);
    const summary = await bridge.summarizeEvidence?.(currentActor, {
      language, samples, topic: study?.response.query, purpose: study?.request.purpose,
      context: study ? { studyId, dataVersion: study.dataVersion, platform: study.response.sourceProfile.sourceLabel,
        from: study.request.from ?? null, to: study.request.to ?? null, selected: evidence.predicate,
        metrics: summaryMetrics(researchSummaryPanels(study.response).filter((panel) => includesEvidenceReference(panel, evidenceId))) } : undefined,
    }, async () => {
      await authorizeStudyEvidence(pool, bridge, studyId, await bridge.refreshEvidenceActor?.(request) ?? currentActor);
    }).catch(() => null);
    await authorizeStudyEvidence(pool, bridge, studyId, await bridge.refreshEvidenceActor?.(request) ?? currentActor);
    const included = new Set(summary?.sampledNumbers ?? []);
    return { state: !summary ? "unavailable" : summary.points.length ? "ready" : "empty", sampled: included.size, points: summary?.points ?? [],
      total: evidence.total, selection: evidence.selection ?? "spread_pages_lexical_diversity_and_source_balance_v1",
      sources: selected.filter(({ number }) => included.has(number)).map(({ number, item }) => ({ number, item })) };
  });

  api.post("/v1/explore/summary", {
    config: { auth: { access: "viewer_write", browserOnly: true } },
    schema: { body: ExploreResearchSummaryRequest, response: { 200: ExploreEvidenceSummaryResponse } },
  }, async (request): Promise<ExploreEvidenceSummaryResponse> => {
    const { studyId, panelIds, language } = request.body;
    const actor = request.actor!;
    const study = await loadAuthorizedStudy(pool, bridge, actor, studyId);
    const panels = researchSummaryPanels(study.response, panelIds);
    const relatedRefs = study.response.sourceProfile.sampleUnit!=='article_event' && (!panelIds || panelIds.includes('P14') || panelIds.includes('P10'))
      ? evidenceReferences(study.response.semanticContext?.opportunityMetrics).slice(0, 2) : [];
    const plan = explorePlan(study.response);
    const order = (id:string)=>{
      const i=plan.panels.findIndex(key=>key===id);
      return i<0 ? 99 : i;
    };
    const groups = [...panels].sort((a,b)=>order(a.panel_id)-order(b.panel_id))
      .map(panel=>{
        const preferred=plan.findings.find(f=>f.panel===panel.panel_id)?.evidenceId;
        return evidenceReferences(panel).sort((a,b)=>Number(b.id===preferred)-Number(a.id===preferred));
      });
    const refs = new Map<string,(typeof relatedRefs)[number]>();
    const consumer=!panelIds?study.response.semanticContext?.consumer:undefined;
    if(consumer){
      // Alternate direct accounts, unconstrained retrieval and negative probes.
      const streams=[consumer.examples.slice(0,6).map(e=>e.ref),consumer.comparison?.factors.map(f=>f.example)??[],
        ...['contrast','target','open'].map(mode=>consumer.trace?.matches.filter(m=>m.route===mode).map(m=>m.ref)??[]),
        consumer.trace?.clusters.map(c=>c.example)??[]];
      for(let i=0;i<6;i++)for(const stream of streams){
        const ref=stream[i];
        if(ref)refs.set(ref.id,{id:ref.id,count:ref.member_count,label:'原文核查'});
      }
    }
    for (let i=0;i<3;i++) {
      for (const group of [...groups,relatedRefs]) {
        if (group[i]) refs.set(group[i].id,group[i]);
      }
    }
    const references=[...refs.values()].slice(0,18);
    const candidates: Array<{ number: number; item: import("../../../packages/contracts/src/explore").ExploreEvidenceItem }> = [];
    const identities = new Set<string>();
    // AUD-P1-02: Fetch representative evidence in bounded parallel batches (6 concurrent) instead of 18 serial hops
    for (let i = 0; i < references.length; i += 6) {
      const batch = references.slice(i, i + 6);
      const pages = await Promise.all(
        batch.map((ref) =>
          executeExploreEvidence(pool, bridge, actor, { studyId, evidenceId: ref.id, limit: 12 }, { representativeLimit: 12 }).catch(() => ({ items: [] })),
        ),
      );
      for (const page of pages) {
        for (const item of page.items) {
          if (identities.has(item.document_id)) continue;
          identities.add(item.document_id);
          candidates.push({ number: candidates.length + 1, item });
        }
      }
    }
    const selected = diverseEvidence(candidates);
    if (!selected.length) return { state: "empty", sampled: 0, points: [] };
    const currentActor = await bridge.refreshEvidenceActor?.(request) ?? actor;
    await loadAuthorizedStudy(pool, bridge, currentActor, studyId);
    const summary = await bridge.summarizeEvidence?.(currentActor, {
      language, topic: study.response.query, purpose: study.request.purpose,
      samples: selected.map(({ number, text }) => ({ number, text })),
      context: { studyId, dataVersion: study.dataVersion, platform: study.response.sourceProfile.sourceLabel,
        from: study.request.from ?? null, to: study.request.to ?? null, ...(consumer?{consumerTask:consumer.task}:{}), metrics: summaryMetrics(panels) },
    }, async () => {
      await loadAuthorizedStudy(pool, bridge, await bridge.refreshEvidenceActor?.(request) ?? currentActor, studyId);
    }).catch(() => null);
    await loadAuthorizedStudy(pool, bridge, await bridge.refreshEvidenceActor?.(request) ?? currentActor, studyId);
    const included = new Set(summary?.sampledNumbers ?? []);
    return { state: !summary ? "unavailable" : summary.points.length ? "ready" : "empty", sampled: included.size, points: summary?.points ?? [],
      sources: selected.filter(({ number }) => included.has(number)).map(({ number, item }) => ({ number, item })),
      selection: "metric_membership_lexical_diversity_and_source_balance_v1", total: study.response.sourceProfile.analyzedDocuments };
  });

  api.get(
    "/v1/explore/studies/:studyId",
    { config: read },
    async (request) => {
      const studyId = String((request.params as { studyId?: string }).studyId ?? "");
      if (!studyId || !bridge.studyStore) fail(404, "study_not_found");
      const saved = await loadAuthorizedStudy(pool, bridge, request.actor!, studyId);
      const { researchAccess: _researchAccess, modelExpansion: _modelExpansion, windowVersion: _windowVersion, commerceVersion: _commerceVersion, consumerVersion: _consumerVersion, ...publicRequest } = saved.request;
      return { ...saved, request: publicRequest };
    },
  );
  const StudyParams = Type.Object({ studyId: Type.String({ minLength: 1, maxLength: 128 }) });
  api.post("/v1/explore/studies/:studyId/project", {
    config: { auth: { access: "viewer_write", browserOnly: true } },
    schema: { params: StudyParams, body: Type.Object({ name: Type.String({ minLength: 1, maxLength: 80 }), projectId: Type.Optional(ParamsId.properties.id) }, { additionalProperties: false }) },
  }, async (request) => {
    if (!bridge.studyStore) fail(503, "study_store_unavailable");
    await loadAuthorizedStudy(pool, bridge, request.actor!, request.params.studyId);
    const name = request.body.name.trim();
    if (!name) fail(400, "study_name_required");
    return bridge.studyStore.saveAsProject(request.actor!, request.params.studyId, name, request.body.projectId);
  });
  api.get("/v1/explore/projects/:id/history/items", {
    config:read,schema:{params:ParamsId,querystring:HistoryItemsQuery},
  },async request=>{
    const actor=request.actor!, projectId=request.params.id;
    const {from,to,group,offset}=request.query;
    await resolveProjectScope(pool,actor,projectId);
    const load=async (studyId:string)=>{
      const saved=await bridge.studyStore?.loadAuthorizationForOwner?.(studyId,actor.userId);
      if(!saved || saved.projectId!==projectId || !saved.request.researchAccess) fail(404,'study_not_found');
      return saved;
    };
    const [before,after]=await Promise.all([load(from),load(to)]);
    const previous=new Set(before.request.researchAccess!.onlineDocumentIds);
    const current=new Set(after.request.researchAccess!.onlineDocumentIds);
    const visible=await filterAuthorizedOnlineDocIds(pool,actor,[...previous,...current]);
    for(const saved of [before,after]) await authorizeLoadedStudy(pool,bridge,actor,saved,{projectId,visible});

    const ids=group==='absent'?[...previous].filter(id=>!current.has(id)):
      [...current].filter(id=>previous.has(id)===(group==='retained'));
    if(!ids.length)return {count:0,items:[]};
    // Reapply content access while reading the visible page. This also guards
    // against a source losing visibility after the snapshot checks above.
    const allowed=compileContentFilter(actor,{},undefined,{},false,contentVisibility(actor));
    const values=[...allowed.values];
    const {rows}=await pool.query<HistoryItems['items'][number]>(`
      SELECT c.id,p.code AS platform,c.created_at_source AS published,
        LEFT(COALESCE(NULLIF(btrim(c.title),''),c.body_text,''),150) AS label
      FROM ${contentSourceTables}
      WHERE ${allowed.text} AND c.availability NOT IN ('removed','deleted')
        AND c.id=ANY($${values.push(ids)}::uuid[])
      ORDER BY c.created_at_source DESC NULLS LAST,c.id LIMIT 5 OFFSET $${values.push(offset)}`,values);
    return {count:ids.length,items:rows};
  });

  api.get("/v1/explore/projects/:id/history", { config: read, schema: { params: ParamsId } }, async request => {
    const actor=request.actor!, id=request.params.id;
    await resolveProjectScope(pool,actor,id);
    const studies=await bridge.studyStore?.recentProjectStudies?.(id,actor.userId) ?? [];
    const visible=await filterAuthorizedOnlineDocIds(pool,actor,studies.flatMap(s=>s.request.researchAccess?.onlineDocumentIds ?? []));
    const comparison=historyComparison();
    for(const saved of studies){
      if(saved.projectId!==id) continue;
      try {
        await authorizeLoadedStudy(pool,bridge,actor,saved,{projectId:id,visible});
        comparison.add(saved);
      } catch(error) {
        if(!(error instanceof AppError && [403,404].includes(error.statusCode))) throw error;
      }
    }
    return {studies:comparison.studies};
  });

  api.get("/v1/explore/projects/:id/study", { config: read, schema: { params: ParamsId } }, async (request) => {
    await resolveProjectScope(pool, request.actor!, request.params.id);
    const studyId = await bridge.studyStore?.latestProjectStudyId(request.params.id, request.actor!.userId);
    if (!studyId) return { study: null };
    const saved = await loadAuthorizedStudy(pool, bridge, request.actor!, studyId);
    const { researchAccess: _researchAccess, modelExpansion: _modelExpansion, windowVersion: _windowVersion, commerceVersion: _commerceVersion, consumerVersion: _consumerVersion, ...publicRequest } = saved.request;
    return { study: saved.response, request: publicRequest };
  });
}
