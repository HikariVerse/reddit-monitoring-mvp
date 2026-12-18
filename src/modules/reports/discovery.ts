import type { Pool } from "pg";
import type { Actor } from "../../../packages/contracts/src/access";
import type { Filter } from "../../../packages/contracts/src/content";
import type { ResearchPlatformAvailability, ResourceDiscoverRequestType } from "../../../packages/contracts/src/reports";
import { AppError, fail } from "../../shared/errors";
import type { ArchiveFastDiscoveryResult, ArchiveRuntimeFacade } from "../archive-analysis/index";
import { contentVisibility } from "../collection/index";
import {
  compileContentFilter,
  contentSourceTables,
  contentTables,
} from "../content/index";
import { selectBulletin, selectCardPage } from "./bulletin-selection";
import { listMonitors } from "../intelligence/index";
import { listProjects } from "../projects/index";
import { appendArchiveAliases, exactArchiveExpression, parseResearchQuery, validateArchiveExclusions, type ParsedResearchQuery } from "../../shared/text/research-query";

export interface DiscoveredBatchCandidate {
  batchId: string;
  label: string;
  sourceId: string;
  sourceLabel: string;
  platform: string;
  visibility: "private" | "shared";
  matchedCount: number;
  batchTotal: number;
  matchRatio: number;
  marginalNewCount: number;
  reusable: boolean;
  lastSuccessAt: string | null;
  scheduleEnabled: boolean;
  createdAt: string;
  projectIds: string[];
}

export interface DiscoveredProjectCandidate {
  projectId: string;
  name: string;
  description: string | null;
  visibility: "private" | "shared";
  canEdit: boolean;
  datasetMode: "batch" | "source_filter";
  originKind: string;
  matchedCount: number;
  totalItems: number;
  enabledBatchCount: number;
  hasMonitor: boolean;
}

export interface DiscoveredContinuousSource {
  sourceId: string;
  label: string;
  platform: string;
  usageDomain: string;
  state: string;
  scheduleEnabled: boolean;
  cadenceSeconds: number | null;
  lastSuccessAt: string | null;
  matchedCount: number;
  reusableForTracking: boolean;
}

export interface ResourceDiscoveryResponse {
  discoveryId: string;
  generatedAt: string;
  elapsedMs: number;
  parsedQuery: ParsedResearchQuery;
  platforms: ResearchPlatformAvailability[];
  pgChannel: {
    status: "exact" | "empty" | "unavailable" | "error";
    matchedContentCount: number;
    undatedCount: number;
    dateRange: { earliest: string | null; latest: string | null };
    byPlatform: Array<{ platform: string; count: number; latest: string | null; recent: number; activeDays: number }>;
    datedMatches?: Array<{platform:string;day:string;count:number}>;
    byKind: Array<{ kind: string; count: number }>;
    topCommunities: Array<{ community: string; count: number }>;
    batches: DiscoveredBatchCandidate[];
    projects: DiscoveredProjectCandidate[];
    continuousSources: DiscoveredContinuousSource[];
    samples: Array<{
      id: string;
      platform: string;
      kind: string;
      title: string;
      excerpt: string;
      community: string | null;
      publishedAt: string | null;
      url: string | null;
      sourceLabel: string;
    }>;
    elapsedMs: number;
    note?: string;
  };
  archiveChannel: {
    status: "exact" | "candidate" | "empty" | "unavailable" | "forbidden" | "timeout" | "recall_limit" | "invalid_query" | "error";
    available: boolean;
    version: string | null;
    months: string[];
    queryUsed: string;
    matchedThreads: number;
    associatedComments: number | null;
    reportedCommentsSum: number;
    needsExactVerify: boolean;
    dateRange: { earliest: string | null; latest: string | null; activeDays: number };
    byMonth: Array<{ month: string; count: number }>;
    topCommunities: Array<{ community: string; count: number }>;
    samples: ArchiveFastDiscoveryResult["samples"];
    elapsedMs: number;
    message?: string;
  };
  storiesChannel: {
    status: "exact" | "empty" | "unavailable";
    label?: string;
    unit?: '事件' | '条';
    candidateCount?: number;
    capped?: boolean;
    excluded?: number;
    unavailable?: number;
    dataVersion?: string;
    message?: string;
    eventCount: number;
    independentSourceCount: number;
    windowFrom: string;
    windowTo: string;
    topChannels: Array<{ channel: string; count: number }>;
    samples: Array<{
      storyKey: string;
      title: string;
      sourceLabel: string;
      tier: string;
      publishedAt: string | null;
      url: string | null;
      sourceCount: number;
    }>;
    elapsedMs: number;
  };
  recommendation: {
    readiness: "strong" | "preliminary" | "needs_collection" | "unverified";
    readinessLabel: string;
    primarySource: "stories" | "archive" | "pg_content" | "project" | "monitor";
    primaryLabel: string;
    rationale: string;
    supplementalSources: string[];
    gaps: string[];
    suggestCollection: boolean;
    suggestContinuousReuse: boolean;
    reusableContinuousSourceIds: string[];
    recommendedProjectId: string | null;
    recommendedBatchIds: string[];
  };
}

function buildPgDiscoveryFilter(req: ResourceDiscoverRequestType, parsed: ParsedResearchQuery): Filter {
  const filter: Filter = {};
  if (req.from) filter.from = req.from;
  if (req.to) filter.to = req.to;
  if (req.platforms?.length) filter.platforms = req.platforms;
  // Platform research applies subreddit restrictions to the Reddit child
  // only. The combined preview must keep X and news in scope.
  if (req.subreddits?.length && !req.platforms?.length) filter.communities = req.subreddits;
  if (req.languages?.length) filter.languages = req.languages;
  if (req.sourceGroup) filter.sourceGroup = req.sourceGroup;
  if (req.sourceIds?.length) filter.sourceIds = req.sourceIds;
  if (req.batchIds?.length) filter.batchIds = req.batchIds;
  if (req.retrievalPlan?.exclusions.length) filter.exclusions = req.retrievalPlan.exclusions;
  const terms = discoveryTerms(parsed);
  if (terms.length === 1) {
    filter.query = terms[0];
  } else if (terms.length > 1) {
    filter.anyTerms = terms;
  }
  return filter;
}

function discoveryTerms(parsed: ParsedResearchQuery): string[] {
  return [...new Set([...parsed.coreTerms, ...parsed.aliases])].slice(0, 8);
}

async function discoverPgChannel(
  pool: Pool,
  actor: Actor,
  req: ResourceDiscoverRequestType,
  parsed: ParsedResearchQuery,
  recentFrom: Date,
): Promise<ResourceDiscoveryResponse["pgChannel"]> {
  const t0 = Date.now();
  const isViewer = actor.role === "viewer";
  try {
    const filter = buildPgDiscoveryFilter(req, parsed);
    const compiled = compileContentFilter(actor, filter, undefined, {}, false, contentVisibility(actor));
    if (req.subreddits?.length && req.platforms?.includes("reddit")) {
      compiled.values.push(req.subreddits.map(s=>s.trim().replace(/^r\//i,"").toLowerCase()));
      compiled.text += ` AND (p.code <> 'reddit' OR c.community_name = ANY($${compiled.values.length}::text[]))`;
    }
    const fromTables = compiled.needsSearchDocument ? contentTables : contentSourceTables;
    const recentParameter = "$" + (compiled.values.length + 1);

    // 1. Authorized deduplicated content aggregation
    const aggSql = `
      WITH matched AS MATERIALIZED (
        SELECT c.id, p.code AS platform, c.kind, c.community_name, c.created_at_source, c.first_seen_at
        FROM ${fromTables}
        WHERE ${compiled.text}
      )
      SELECT
        (SELECT COUNT(*)::int FROM matched) AS total_count,
        ${req.includeSamples===true ? `COALESCE((
          SELECT jsonb_agg(jsonb_build_object('platform',platform,'day',day,'count',n) ORDER BY day)
          FROM (
            SELECT platform,day,count(*)::int AS n,row_number() OVER(PARTITION BY platform ORDER BY day DESC) AS position
            FROM (SELECT platform,(created_at_source AT TIME ZONE 'UTC')::date AS day
                  FROM matched WHERE created_at_source IS NOT NULL) dated
            GROUP BY platform,day
          ) ranked WHERE position<=90
        ),'[]'::jsonb) AS dated_matches,` : ''}
        (SELECT COUNT(*) FILTER (WHERE created_at_source IS NULL)::int FROM matched) AS undated_count,
        (SELECT MIN(created_at_source) FROM matched) AS earliest,
        (SELECT MAX(created_at_source) FROM matched) AS latest,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('platform', platform, 'count', cnt, 'latest', latest,
          'recent', recent, 'activeDays', active_days) ORDER BY cnt DESC)
          FROM (SELECT platform, COUNT(*)::int AS cnt, MAX(created_at_source) AS latest,
              COUNT(*) FILTER (WHERE created_at_source >= ${recentParameter}::timestamptz)::int AS recent,
              COUNT(DISTINCT (created_at_source AT TIME ZONE 'UTC')::date)::int AS active_days
            FROM matched GROUP BY platform) x), '[]'::jsonb) AS by_platform,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('kind', kind, 'count', cnt) ORDER BY cnt DESC)
          FROM (SELECT kind, COUNT(*)::int AS cnt FROM matched GROUP BY kind) x), '[]'::jsonb) AS by_kind,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('community', community_name, 'count', cnt) ORDER BY cnt DESC)
          FROM (SELECT community_name, COUNT(*)::int AS cnt FROM matched WHERE community_name IS NOT NULL AND community_name <> '' GROUP BY community_name ORDER BY cnt DESC LIMIT 12) x), '[]'::jsonb) AS top_communities
    `;
    const { rows: [agg] } = await pool.query<{
      total_count: number;
      undated_count: number;
      earliest: Date | null;
      latest: Date | null;
      by_platform: ResourceDiscoveryResponse["pgChannel"]["byPlatform"];
      dated_matches?: ResourceDiscoveryResponse["pgChannel"]["datedMatches"];
      by_kind: Array<{ kind: string; count: number }>;
      top_communities: Array<{ community: string; count: number }>;
    }>(aggSql, [...compiled.values, recentFrom]);

    const matchedCount = agg?.total_count ?? 0;

    // 2. Reverse-lookup authorized batches, sources, and projects in parallel
    const [batchRows, sourceRows, samplesRows, visibleProjects, monitors] = await Promise.all([
      matchedCount > 0
        ? pool.query<{
            batch_id: string;
            label: string;
            source_id: string;
            source_label: string;
            platform: string;
            visibility: "private" | "shared";
            matched_count: number;
            batch_total: number;
            last_success_at: Date | null;
            schedule_enabled: boolean;
            created_at: Date;
            matched_ids: string[];
            project_ids: string[];
          }>(
            `WITH matched AS MATERIALIZED (
               SELECT c.id FROM ${fromTables} WHERE ${compiled.text}
             )
             SELECT
               cb.id AS batch_id,
               cb.label,
               cb.collection_source_id AS source_id,
               cs.label AS source_label,
               p.code AS platform,
               cb.visibility,
               COUNT(DISTINCT cbi.content_id)::int AS matched_count,
               cb.item_count::int AS batch_total,
               cs.last_success_at,
               COALESCE((cs.schedule->>'enabled')::boolean, false) AS schedule_enabled,
               cb.created_at,
               ARRAY_AGG(DISTINCT cbi.content_id::text) AS matched_ids,
               COALESCE(
                 ARRAY(
                   SELECT mpb.project_id::text
                   FROM monitor_project_batch mpb
                   JOIN monitor_project mp ON mp.id = mpb.project_id
                   WHERE mpb.batch_id = cb.id
                     AND mpb.status <> 'removed'
                     AND (NOT $${compiled.values.length + 1}::boolean OR mp.owner_user_id = $${compiled.values.length + 2}::uuid OR mp.visibility = 'shared')
                 ),
                 ARRAY[]::text[]
               ) AS project_ids
             FROM matched m
             JOIN collection_batch_item cbi ON cbi.content_id = m.id
             JOIN collection_batch cb ON cb.id = cbi.batch_id AND cb.discarded_at IS NULL
             JOIN collection_source cs ON cs.id = cb.collection_source_id
             JOIN source p ON p.id = cs.platform_id
             WHERE ($${compiled.values.length + 3}::uuid[] IS NULL OR cb.collection_source_id = ANY($${compiled.values.length + 3}::uuid[]))
               AND (NOT $${compiled.values.length + 1}::boolean OR cb.visibility = 'shared' OR cb.created_by_user_id = $${compiled.values.length + 2}::uuid)
             GROUP BY cb.id, cs.id, p.code
             ORDER BY matched_count DESC, cb.created_at DESC
             LIMIT 20`,
            [...compiled.values, isViewer, actor.userId ?? null, actor.allowedSourceIds],
          )
        : Promise.resolve({ rows: [] }),
      // Directory lookup of authorized active sources (including continuous scheduled sources)
      pool.query<{
        source_id: string;
        label: string;
        platform: string;
        usage_domain: string;
        state: string;
        schedule_enabled: boolean;
        cadence_seconds: number | null;
        last_success_at: Date | null;
      }>(
        `SELECT cs.id AS source_id, cs.label, p.code AS platform, cs.usage_domain, cs.state,
                COALESCE((cs.schedule->>'enabled')::boolean, false) AS schedule_enabled,
                NULLIF(cs.schedule->>'cadenceSeconds', '')::int AS cadence_seconds,
                cs.last_success_at
         FROM collection_source cs
         JOIN source p ON p.id = cs.platform_id
         WHERE cs.state = 'active'
           AND ($1::uuid[] IS NULL OR cs.id = ANY($1::uuid[]))
         ORDER BY COALESCE((cs.schedule->>'enabled')::boolean, false) DESC, cs.last_success_at DESC NULLS LAST
         LIMIT 50`,
        [actor.allowedSourceIds],
      ),
      matchedCount > 0 && req.includeSamples !== false
        ? pool.query<{
            id: string;
            platform: string;
            kind: string;
            title: string | null;
            body_text: string | null;
            clean_excerpt: string | null;
            community_name: string | null;
            created_at_source: Date | null;
            url: string | null;
            source_label: string | null;
          }>(
            `SELECT c.id, p.code AS platform, c.kind, c.title, LEFT(c.body_text, 320) AS body_text,
                    LEFT(c.clean_excerpt, 320) AS clean_excerpt, c.community_name, c.created_at_source, c.url,
                    (SELECT cs.label FROM content_discovery d JOIN collection_source cs ON cs.id = d.collection_source_id WHERE ${compiled.discovery} ORDER BY d.last_fetched_at DESC,cs.id LIMIT 1) AS source_label
             FROM ${fromTables}
             WHERE ${compiled.text}
             ORDER BY row_number() OVER(PARTITION BY p.code ORDER BY COALESCE(c.metric_score, c.metric_likes, 0) DESC,
                       COALESCE(c.created_at_source,c.first_seen_at) DESC NULLS LAST,c.id),p.code
             LIMIT 6`,
            compiled.values,
          )
        : Promise.resolve({ rows: [] }),
      listProjects(pool, actor),
      listMonitors(pool, actor).catch(() => []),
    ]);

    // Compute marginal deduplicated coverage across ranked batches
    const seenContentIds = new Set<string>();
    const batches: DiscoveredBatchCandidate[] = batchRows.rows.map((row) => {
      let marginal = 0;
      for (const cid of row.matched_ids ?? []) {
        if (!seenContentIds.has(cid)) {
          seenContentIds.add(cid);
          marginal++;
        }
      }
      return {
        batchId: row.batch_id,
        label: row.label,
        sourceId: row.source_id,
        sourceLabel: row.source_label,
        platform: row.platform,
        visibility: row.visibility,
        matchedCount: row.matched_count,
        batchTotal: row.batch_total,
        matchRatio: row.batch_total > 0 ? Number((row.matched_count / row.batch_total).toFixed(3)) : 0,
        marginalNewCount: marginal,
        reusable: row.matched_count > 0,
        lastSuccessAt: row.last_success_at ? row.last_success_at.toISOString() : null,
        scheduleEnabled: Boolean(row.schedule_enabled),
        createdAt: row.created_at.toISOString(),
        projectIds: row.project_ids ?? [],
      };
    });

    // Map matched counts to visible projects
    const projectMatchCounts = new Map<string, number>();
    for (const b of batches) {
      for (const pid of b.projectIds) {
        projectMatchCounts.set(pid, (projectMatchCounts.get(pid) ?? 0) + b.matchedCount);
      }
    }
    const monitorProjectIds = new Set(monitors.map((m) => m.projectId).filter((id): id is string => Boolean(id)));
    const topicLower = parsed.originalTopic.toLowerCase();
    const projects: DiscoveredProjectCandidate[] = visibleProjects
      .map((proj) => {
        const nameMatch = topicLower.length >= 2 && (proj.name.toLowerCase().includes(topicLower) || (proj.description ?? "").toLowerCase().includes(topicLower));
        return {
          projectId: proj.id,
          name: proj.name,
          description: proj.description,
          visibility: proj.visibility,
          canEdit: proj.can_edit,
          datasetMode: proj.dataset_mode,
          originKind: proj.origin_kind ?? "manual",
          matchedCount: projectMatchCounts.get(proj.id) ?? 0,
          totalItems: proj.data_summary?.item_count ?? 0,
          enabledBatchCount: proj.enabled_batch_count,
          hasMonitor: Boolean(proj.linked_monitor_id || monitorProjectIds.has(proj.id)),
          _score: (projectMatchCounts.get(proj.id) ?? 0) * 10 + (nameMatch ? 50 : 0) + (proj.data_summary?.item_count ?? 0 > 0 ? 1 : 0),
        };
      })
      .filter((p) => p.matchedCount > 0 || p._score >= 50 || p.projectId === req.projectId)
      .sort((a, b) => b._score - a._score)
      .slice(0, 10)
      .map(({ _score: _unused, ...rest }) => rest);

    // Map matched counts to sources & highlight reusable continuous sources
    const sourceMatchCounts = new Map<string, number>();
    for (const b of batches) {
      sourceMatchCounts.set(b.sourceId, (sourceMatchCounts.get(b.sourceId) ?? 0) + b.matchedCount);
    }
    const continuousSources: DiscoveredContinuousSource[] = sourceRows.rows
      .map((s) => {
        const mCount = sourceMatchCounts.get(s.source_id) ?? 0;
        const labelHit = parsed.pgTerms.some((term) => s.label.toLowerCase().includes(term.toLowerCase()));
        return {
          sourceId: s.source_id,
          label: s.label,
          platform: s.platform,
          usageDomain: s.usage_domain,
          state: s.state,
          scheduleEnabled: s.schedule_enabled,
          cadenceSeconds: s.cadence_seconds,
          lastSuccessAt: s.last_success_at ? s.last_success_at.toISOString() : null,
          matchedCount: mCount,
          reusableForTracking: s.schedule_enabled && (mCount > 0 || labelHit),
          _rel: mCount > 0 || labelHit || (req.template === "industry" && s.usage_domain === "feed"),
        };
      })
      .filter((s) => s._rel)
      .slice(0, 15)
      .map(({ _rel: _unused, ...rest }) => rest);

    return {
      status: matchedCount > 0 ? "exact" : "empty",
      matchedContentCount: matchedCount,
      undatedCount: agg?.undated_count ?? 0,
      dateRange: {
        earliest: agg?.earliest ? agg.earliest.toISOString() : null,
        latest: agg?.latest ? agg.latest.toISOString() : null,
      },
      byPlatform: agg?.by_platform ?? [],
      datedMatches: agg?.dated_matches,
      byKind: agg?.by_kind ?? [],
      topCommunities: agg?.top_communities ?? [],
      batches,
      projects,
      continuousSources,
      samples: samplesRows.rows.map((r) => ({
        id: r.id,
        platform: r.platform,
        kind: r.kind,
        title: (r.title ?? "").trim(),
        excerpt: (r.clean_excerpt ?? r.body_text ?? "").trim(),
        community: r.community_name,
        publishedAt: r.created_at_source ? r.created_at_source.toISOString() : null,
        url: r.url,
        sourceLabel: r.source_label ?? r.platform,
      })),
      elapsedMs: Date.now() - t0,
      note: "站内正文索引覆盖每条内容前 1,500 字符；匹配数为当前账号有权访问的去重内容记录数。",
    };
  } catch (err) {
    return {
      status: "error",
      matchedContentCount: 0,
      undatedCount: 0,
      dateRange: { earliest: null, latest: null },
      byPlatform: [],
      byKind: [],
      topCommunities: [],
      batches: [],
      projects: [],
      continuousSources: [],
      samples: [],
      elapsedMs: Date.now() - t0,
      note: err instanceof Error ? err.message : "站内资料检索暂不可用",
    };
  }
}

async function discoverArchiveChannel(
  archiveRuntime: ArchiveRuntimeFacade | undefined,
  actor: Actor,
  req: ResourceDiscoverRequestType,
  parsed: ParsedResearchQuery,
): Promise<ResourceDiscoveryResponse["archiveChannel"]> {
  const t0 = Date.now();
  if (!archiveRuntime) {
    return {
      status: "unavailable",
      available: false,
      version: null,
      months: [],
      queryUsed: parsed.englishQuery,
      matchedThreads: 0,
      associatedComments: 0,
      reportedCommentsSum: 0,
      needsExactVerify: false,
      dateRange: { earliest: null, latest: null, activeDays: 0 },
      byMonth: [],
      topCommunities: [],
      samples: [],
      elapsedMs: Date.now() - t0,
      message: "历史讨论归档服务未启用",
    };
  }

  const queryUsed = parsed.englishQuery.trim();
  const statusInfo = await archiveRuntime.checkStatus(actor);
  if (!statusInfo.available) {
    const isForbidden = statusInfo.state === "archive_forbidden";
    return {
      status: isForbidden ? "forbidden" : "unavailable",
      available: false,
      version: null,
      months: [],
      queryUsed,
      matchedThreads: 0,
      associatedComments: 0,
      reportedCommentsSum: 0,
      needsExactVerify: false,
      dateRange: { earliest: null, latest: null, activeDays: 0 },
      byMonth: [],
      topCommunities: [],
      samples: [],
      elapsedMs: Date.now() - t0,
      message: isForbidden ? "当前账号未开通历史讨论归档访问授权" : "历史讨论归档服务暂未连接",
    };
  }

  if (!queryUsed && !(req.subreddits?.length)) {
    return {
      status: "invalid_query",
      available: true,
      version: statusInfo.version ?? null,
      months: statusInfo.months,
      queryUsed: "",
      matchedThreads: 0,
      associatedComments: 0,
      reportedCommentsSum: 0,
      needsExactVerify: false,
      dateRange: { earliest: null, latest: null, activeDays: 0 },
      byMonth: [],
      topCommunities: [],
      samples: [],
      elapsedMs: Date.now() - t0,
      message: "历史归档以英文讨论为主，请补充英文检索词或选择社区后重新匹配",
    };
  }

  try {
    const disc = await archiveRuntime.discover(
      actor,
      {
        query: queryUsed,
        subreddits: req.subreddits?.length ? req.subreddits : undefined,
        from: req.from ?? null,
        to: req.to ?? null,
        verifyExact: Boolean(req.verifyArchivePhrase),
        includeSamples: req.includeSamples !== false,
        sampleLimit: 5,
        includeCommentsCount: req.includeCommentsCount !== false,
      },
      Boolean(req.verifyArchivePhrase),
      req.projectId && req.archiveRefId ? { projectId: req.projectId, archiveRefId: req.archiveRefId } : undefined,
    );
    return {
      status: disc.matchedThreads === 0 ? "empty" : disc.status,
      available: true,
      version: disc.version,
      months: disc.months,
      queryUsed: disc.query,
      matchedThreads: disc.matchedThreads,
      associatedComments: req.includeCommentsCount === false ? null : disc.associatedComments,
      reportedCommentsSum: disc.reportedCommentsSum,
      needsExactVerify: disc.needsExactVerify,
      dateRange: disc.dateRange,
      byMonth: disc.byMonth,
      topCommunities: disc.topCommunities,
      samples: disc.samples,
      elapsedMs: disc.elapsedMs,
      message: disc.needsExactVerify
        ? "当前为候选规模（含短语条件），可点击“精确短语复核”获取严格匹配计数"
        : undefined,
    };
  } catch (err) {
    const code = err instanceof AppError ? err.message : "archive_error";
    const statusMap: Record<string, ResourceDiscoveryResponse["archiveChannel"]["status"]> = {
      archive_forbidden: "forbidden",
      query_timeout: "timeout",
      recall_limit: "recall_limit",
      invalid_query: "invalid_query",
      archive_offline: "unavailable",
      archive_disabled: "unavailable",
    };
    const msgMap: Record<string, string> = {
      archive_forbidden: "当前账号未开通历史讨论归档访问授权",
      query_timeout: "历史归档检索超时，请收窄关键词、时间或社区后重试",
      recall_limit: "匹配范围过大（超出单分片 12.5 万 / 总计 50 万候选上限），请使用更具体的关键词或收窄范围",
      invalid_query: "英文检索表达式语法无效，请检查引号与布尔运算符后重试",
    };
    return {
      status: statusMap[code] ?? "error",
      available: code !== "archive_offline" && code !== "archive_disabled" && code !== "archive_forbidden",
      version: statusInfo.version ?? null,
      months: statusInfo.months,
      queryUsed,
      matchedThreads: 0,
      associatedComments: 0,
      reportedCommentsSum: 0,
      needsExactVerify: false,
      dateRange: { earliest: null, latest: null, activeDays: 0 },
      byMonth: [],
      topCommunities: [],
      samples: [],
      elapsedMs: Date.now() - t0,
      message: msgMap[code] ?? "历史归档检索暂时异常，可先查看其他可用资料或稍后重试",
    };
  }
}

async function discoverStoriesChannel(
  pool: Pool,
  actor: Actor,
  req: ResourceDiscoverRequestType,
): Promise<ResourceDiscoveryResponse["storiesChannel"]> {
  const t0 = Date.now();
  try {
    if (req.feedSelection?.cards) {
      const { selected, from, to, scope, sourceCount, excluded, unavailable, version } = await selectCardPage(pool, actor, req);
      const counts = new Map<string, number>();
      for (const row of selected) counts.set(row.platform, (counts.get(row.platform) ?? 0) + 1);
      return {
        status: selected.length ? "exact" : "empty",
        eventCount: selected.length, independentSourceCount: sourceCount,
        candidateCount: req.feedSelection.cards.ids.length, unit: "条", label: scope,
        excluded, unavailable, dataVersion: version, windowFrom: from, windowTo: to,
        topChannels: [...counts].map(([channel, count]) => ({channel, count})),
        samples: selected.slice(0, 5).map(row => ({
          storyKey: row.id, title: row.title || row.cleanExcerpt?.slice(0, 120) || "无标题",
          sourceLabel: row.sourceLabel, tier: row.sourceTier, publishedAt: row.publishedAt,
          url: row.url, sourceCount: 1,
        })),
        elapsedMs: Date.now() - t0,
      };
    }
    const { win, list, stories: effective, sourceIds: sources, capped, label, version } = await selectBulletin(pool, actor, req);
    const channelCounts = new Map<string, number>();
    for (const s of effective) {
      const meta = win.metaByStoryKey.get(s.storyKey);
      const ch = meta?.sourceGroup || "general";
      channelCounts.set(ch, (channelCounts.get(ch) ?? 0) + 1);
    }

    return {
      status: effective.length > 0 ? "exact" : "empty",
      label, dataVersion: version, candidateCount: list.length, capped, unit: "事件", excluded: list.length - effective.length,
      eventCount: effective.length,
      independentSourceCount: sources.size,
      windowFrom: win.from,
      windowTo: win.to,
      topChannels: [...channelCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([channel, count]) => ({ channel, count })),
      samples: effective.slice(0, 5).map((s) => ({
        storyKey: s.storyKey,
        title: s.representative.title,
        sourceLabel: s.representative.sourceLabel,
        tier: s.representative.tier,
        publishedAt: s.representative.publishedAt,
        url: s.representative.url,
        sourceCount: s.sourceCount,
      })),
      elapsedMs: Date.now() - t0,
    };
  } catch (error) {
    if (error instanceof AppError && error.statusCode < 500) throw error;
    return {
      status: "unavailable", eventCount: 0, independentSourceCount: 0, windowFrom: "", windowTo: "",
      message: error instanceof AppError && error.message.includes("too large")
        ? "候选过多，请按来源或频道缩小范围。" : "列表读取失败，请重试。暂时无法确认命中量。",
      topChannels: [],
      samples: [],
      elapsedMs: Date.now() - t0,
    };
  }
}

// Source grants, batch visibility and project membership can change independently.
// Discovery rereads authorized membership; model plans and immutable archive indexes
// have their own versioned caches and do not authorize a cached full response.

export async function discoverResearchResources(
  pool: Pool,
  actor: Actor,
  req: ResourceDiscoverRequestType,
  archiveRuntime?: ArchiveRuntimeFacade,
): Promise<ResourceDiscoveryResponse> {
  const t0 = Date.now();
  if (!req.platforms || req.platforms.includes('reddit')) validateArchiveExclusions(req.retrievalPlan);
  if (req.archiveRefId && !req.projectId) fail(400, 'project_id_required');
  const now = Date.now();
  const windowEnd = req.to ? Date.parse(req.to) : now;
  const windowStart = req.from ? Date.parse(req.from) : -Infinity;
  if (!Number.isFinite(windowEnd) || Number.isNaN(windowStart) || windowStart >= windowEnd) fail(400, "invalid_research_window");
  const shortWindow = windowEnd - windowStart <= 30 * 86_400_000;
  const recentFrom = new Date(Math.max(windowStart, windowEnd - (req.mode === "recent" ? 7 : 30) * 86_400_000));
  const parsed = parseResearchQuery({
    topic: req.topic,
    question: req.question,
    aliases: req.aliases,
    englishQuery: req.englishQuery,
    retrievalPlan: req.retrievalPlan,
  });
  const needsChineseAutoExpand = parsed.hasChinese && parsed.translationSource === "fallback" && !/[a-z0-9]{2,}/i.test(parsed.englishQuery);
  const shouldExpandWithModel = !req.feedSelection && !req.retrievalPlan && req.retrievalWidth !== "exact" && req.topic.trim() && !/\b(?:AND|OR|NOT)\b|["()]/i.test(req.topic)
    && (req.useModelTerms === true || (req.useModelTerms !== false && needsChineseAutoExpand));
  if (req.retrievalWidth === "exact" && !req.retrievalPlan) {
    parsed.aliases = [];
    parsed.coreTerms = req.topic.trim() ? [req.topic.trim()] : [];
    parsed.expandedTerms = [];
    parsed.englishQuery = exactArchiveExpression(parsed);
    parsed.englishExactQuery = parsed.englishQuery;
  } else if (shouldExpandWithModel) {
    const expansion = await archiveRuntime?.expandTerms(actor, { keywords: req.topic, purpose: req.question }).catch(() => null);
    if (expansion) {
      parsed.aliases = [...new Set([...parsed.aliases, ...expansion.aliases])].slice(0, 8);
      parsed.expandedTerms = [...new Set([...parsed.expandedTerms, ...expansion.related])].slice(0, 8);
      parsed.englishQuery = appendArchiveAliases(parsed.englishQuery, expansion.aliases);
    } else if (needsChineseAutoExpand) {
      parsed.ambiguityWarnings.push("该中文词暂未收录在本地双语词典且 AI 扩词未启用，建议补充英文检索词以检索海外归档。");
    } else {
      parsed.ambiguityWarnings.push("AI 扩词暂不可用，已使用本地检索条件。");
    }
  }

  const layouts = req.feedSelection ? [] : req.platforms?.length ? req.platforms : req.template === "industry" ? ["web"] : ["web", "reddit", "x"];
  const skipArchive = !layouts.includes("reddit");

  const [pgChannel, archiveChannel, storiesChannel] = await Promise.all([
    req.feedSelection ? Promise.resolve<ResourceDiscoveryResponse["pgChannel"]>({
      status: "unavailable", matchedContentCount: 0, undatedCount: 0, dateRange: { earliest: null, latest: null },
      byPlatform: [], byKind: [], topCommunities: [], batches: [], projects: [], continuousSources: [],
      samples: [], elapsedMs: 0, note: "按所选列表核对，未检索其他资料。",
    }) : discoverPgChannel(pool, actor, req, parsed, recentFrom),
    skipArchive
      ? Promise.resolve<ResourceDiscoveryResponse["archiveChannel"]>({
          status: "unavailable",
          available: false,
          version: null,
          months: [],
          queryUsed: "",
          matchedThreads: 0,
          associatedComments: 0,
          reportedCommentsSum: 0,
          needsExactVerify: false,
          dateRange: { earliest: null, latest: null, activeDays: 0 },
          byMonth: [],
          topCommunities: [],
          samples: [],
          elapsedMs: 0,
          message: "本次研究范围不包含 Reddit。",
        })
      : discoverArchiveChannel(archiveRuntime, actor, req, parsed),
    discoverStoriesChannel(pool, actor, req),
  ]);

  const template = req.template ?? "commerce";
  const mode = req.mode ?? "comprehensive";
  const gaps: string[] = [];
  const supplementalSources: string[] = [];
  const reusableContinuousSourceIds = pgChannel.continuousSources
    .filter((s) => s.reusableForTracking)
    .map((s) => s.sourceId);
  const platformAvailability: ResearchPlatformAvailability[] = [];
  for (const platform of new Set(layouts)) {
    if (platform !== "web" && platform !== "reddit" && platform !== "x") continue;
    const online = pgChannel.byPlatform.find((item) => item.platform === platform);
    const onlineKnown = pgChannel.status === "exact" || pgChannel.status === "empty";
    const archiveKnown = platform !== "reddit" || archiveChannel.status === "exact" || archiveChannel.status === "empty";
    const archiveThreads = platform === "reddit" && ["exact", "candidate", "empty"].includes(archiveChannel.status)
      ? archiveChannel.matchedThreads : null;
    const latest = [online?.latest, platform === "reddit" ? archiveChannel.dateRange.latest : null]
      .filter((value): value is string => Boolean(value)).sort().at(-1) ?? null;
    // An unverified phrase count is an upper bound, never evidence of a ready study.
    const totalSignal = Math.max(online?.count ?? 0, archiveKnown ? archiveThreads ?? 0 : 0);
    const enough = totalSignal >= (platform === "web" ? 8 : 20);
    const recentArchiveMonths = platform === "reddit" && archiveChannel.status === "exact"
      ? archiveChannel.byMonth.filter(({ month }) => {
        const first = new Date(`${month}-01T00:00:00Z`);
        return first >= recentFrom && first.getTime() < windowEnd;
      }).reduce((sum, row) => sum + row.count, 0) : 0;
    const recent = (online?.recent ?? 0) >= (platform === "web" ? 3 : 8) || recentArchiveMonths >= 8;
    const state = enough ? !shortWindow && !recent && archiveKnown && onlineKnown ? "recent_gap" : "ready"
      : !onlineKnown || !archiveKnown ? "uncertain" : totalSignal ? "qualitative" : "empty";
    const notes = {
      ready: "已发现可用于分析的资料。有效指标分母以分析结果为准。",
      qualitative: "相关资料较少，适合从原文做初步定性探索。",
      recent_gap: "较早资料可用于研究，窗口尾段的相关资料证据偏少，可按需补充。",
      empty: "当前授权范围内无匹配资料。可调整词或时间范围。",
      uncertain: platform === "reddit" && !archiveKnown
        ? archiveChannel.status === 'candidate' ? '归档候选仍需核验，最终以有效样本为准。'
          : archiveChannel.status === 'timeout' ? '归档检索超时，可缩短时间范围后重试。'
          : archiveChannel.status === 'forbidden' ? '当前账号无权读取归档，仅显示已授权的站内结果。'
          : archiveChannel.status === 'invalid_query' ? '归档检索式无效，请检查引号、括号与检索词。'
          : archiveChannel.status === 'recall_limit' ? '归档候选过多，请缩短时间范围或增加限定词。'
          : '历史归档暂不可用，当前只显示已查到的站内资料。'
        : "站内索引暂未完成检查，无法判断全部可用资料。",
    };
    const firstCore = parsed.coreTerms.find((term) => /[a-z0-9]{2,}/i.test(term)) ?? parsed.coreTerms[0];
    const firstRelated = parsed.expandedTerms.find((term) => term.toLowerCase() !== firstCore?.toLowerCase());
    const suggestedSearches: ResearchPlatformAvailability["suggestedSearches"] = [];
    if (platform !== "web" && state !== "ready" && state !== "uncertain" && firstCore) {
      suggestedSearches.push({ role: "core", query: firstCore });
      if (firstRelated) suggestedSearches.push({ role: "related", query: firstRelated });
    }
    platformAvailability.push({ platform, state,
      datedMatches:pgChannel.datedMatches?.filter(row=>row.platform===platform).map(({day,count})=>({day,count})),
      onlineMatches: onlineKnown ? online?.count ?? 0 : null,
      archiveThreads, latest, recentOnlineMatches: onlineKnown ? online?.recent ?? 0 : null,
      activeOnlineDays: onlineKnown ? online?.activeDays ?? 0 : null, note: notes[state], suggestedSearches });
  }

  let primarySource: ResourceDiscoveryResponse["recommendation"]["primarySource"] = "archive";
  let primaryLabel = "历史消费者与社媒讨论（Reddit 归档）";
  let readiness: ResourceDiscoveryResponse["recommendation"]["readiness"] = "needs_collection";
  let rationale = "";
  let suggestCollection = false;

  if (req.feedSelection || template === "industry") {
    primarySource = "stories";
    primaryLabel = storiesChannel.label || "当前资讯范围";
    const unit = storiesChannel.unit === "条" ? "条内容" : "个去重事件";
    if (storiesChannel.status === "unavailable") {
      rationale = storiesChannel.message || "暂时无法核对当前列表，请重试。";
      gaps.push(rationale);
    } else if (storiesChannel.eventCount) {
      const ample = storiesChannel.eventCount >= 8 && storiesChannel.independentSourceCount > 1;
      readiness = ample ? "strong" : "preliminary";
      rationale = `本次将分析 ${storiesChannel.eventCount} ${unit}，来自 ${storiesChannel.independentSourceCount} 个来源。` +
        (req.feedSelection?.cards ? "仅反映这一页，不能推断全平台热度。" : ample ? "可对照不同来源的报道。" : "适合核查具体线索。");
      if (storiesChannel.capped) gaps.push("事件数较多，已按当前列表的候选上限截取。缩短时间或指定来源可以进一步核查。");
      if (storiesChannel.unavailable) gaps.push(`${storiesChannel.unavailable} 条已失效、不可见或不在当前范围。`);
    } else {
      rationale = storiesChannel.candidateCount
        ? storiesChannel.unavailable === storiesChannel.candidateCount ? "本页条目已失效、不可见或不再符合条件，请返回原列表刷新。" : "当前关键词没有匹配项，请调整关键词后重新预检。"
        : "此范围没有可见的事件，请调整日期、来源或下钻条件。";
      gaps.push(rationale);
    }
    if (pgChannel.matchedContentCount > 0) supplementalSources.push(`站内社媒讨论 ${pgChannel.matchedContentCount} 条`);
  } else if (req.projectId && pgChannel.projects.some((p) => p.projectId === req.projectId && p.totalItems > 0)) {
    const p = pgChannel.projects.find((item) => item.projectId === req.projectId)!;
    primarySource = "project";
    primaryLabel = `当前研究项目：${p.name}`;
    readiness = p.totalItems >= 30 ? "strong" : "preliminary";
    rationale = `将直接复用研究项目“${p.name}”中的 ${p.totalItems.toLocaleString()} 条有效样本。`;
  } else if (!skipArchive && !["exact", "empty"].includes(archiveChannel.status)) {
    if (pgChannel.matchedContentCount) {
      primarySource = "pg_content";
      primaryLabel = "站内已收集资料";
      readiness = "preliminary";
      rationale = "可先核对站内匹配的 " + pgChannel.matchedContentCount.toLocaleString() + " 条资料。归档范围尚未核实。";
    } else {
      readiness = "unverified";
      primaryLabel = "历史讨论待核验";
      rationale = archiveChannel.status === "candidate"
        ? "当前仅有候选规模。核实完整短语后再判断有多少讨论可用。"
        : "当前未能确认归档数量，暂时无法判断是否需要补充资料。";
    }
    gaps.push(archiveChannel.message || rationale);
  } else if (mode === "recent") {
    if (pgChannel.matchedContentCount >= 20) {
      primarySource = "pg_content";
      primaryLabel = "平台近期已收集社媒讨论";
      readiness = "strong";
      rationale = `站内已有 ${pgChannel.matchedContentCount.toLocaleString()} 条近期讨论，可直接用于近期动态分析。`;
      if (archiveChannel.matchedThreads > 0) supplementalSources.push(`历史讨论 ${archiveChannel.matchedThreads.toLocaleString()} 个讨论串作为基线参考`);
    } else if (archiveChannel.matchedThreads >= 30) {
      primarySource = "archive";
      primaryLabel = "历史消费者与社媒讨论（Reddit 归档）";
      readiness = "preliminary";
      suggestCollection = true;
      gaps.push(`近期站内讨论仅 ${pgChannel.matchedContentCount} 条，缺少最近几周的实时社媒更新。`);
      rationale = `历史归档有 ${archiveChannel.matchedThreads.toLocaleString()} 个相关讨论串，但近期动态覆盖不足，建议补充近期采集或先基于历史资料生成初步报告。`;
    } else {
      primarySource = "pg_content";
      primaryLabel = "补充采集近期社媒讨论";
      readiness = "needs_collection";
      suggestCollection = true;
      gaps.push("站内与历史归档均缺少足够匹配资料，建议确认后执行补充采集。");
      rationale = "当前已有资料不足以支撑近期动态报告，建议配置并确认补充采集方案。";
    }
  } else {
    // comprehensive or continuous
    if (archiveChannel.matchedThreads >= 30) {
      primarySource = "archive";
      primaryLabel = "历史消费者与社媒讨论（Reddit 归档）";
      readiness = archiveChannel.matchedThreads >= 100 ? "strong" : "preliminary";
      rationale = `历史讨论归档匹配到 ${archiveChannel.matchedThreads.toLocaleString()} 个讨论串${archiveChannel.associatedComments == null ? "" : '（关联 ' + archiveChannel.associatedComments.toLocaleString() + ' 条归档评论）'}，覆盖 ${archiveChannel.dateRange.activeDays} 个活跃日，这是检索匹配量，尚未核对产品范围、用户行为和最终结果。`;
      if (pgChannel.matchedContentCount > 0) {
        supplementalSources.push(`平台近期已存讨论 ${pgChannel.matchedContentCount} 条`);
      } else {
        gaps.push("当前主要覆盖历史归档时段，如需近一周最新动态可勾选补充采集。");
      }
    } else if (pgChannel.matchedContentCount >= 10) {
      primarySource = "pg_content";
      primaryLabel = "平台已收集讨论资料";
      readiness = pgChannel.matchedContentCount >= 40 ? "strong" : "preliminary";
      rationale = `站内已收集资料中匹配到 ${pgChannel.matchedContentCount.toLocaleString()} 条相关讨论（来自 ${pgChannel.batches.length} 个授权批次），可直接组织研究。`;
      if (archiveChannel.status === "forbidden") gaps.push("当前账号未开通历史归档授权，本次仅使用站内已存资料。");
    } else if (pgChannel.matchedContentCount > 0 || archiveChannel.matchedThreads > 0) {
      primarySource = archiveChannel.matchedThreads >= pgChannel.matchedContentCount ? "archive" : "pg_content";
      primaryLabel = primarySource === "archive" ? "历史讨论归档（小样本）" : "站内已收集资料（小样本）";
      readiness = "preliminary";
      suggestCollection = true;
      gaps.push("当前匹配样本量较少，适合生成定性精简报告，或补充采集更多讨论。");
      rationale = "仅发现少量相关讨论，可先生成精简初步报告，或经确认后补充采集。";
    } else {
      primarySource = "pg_content";
      primaryLabel = "待补充采集资料";
      readiness = "needs_collection";
      suggestCollection = true;
      gaps.push("当前条件下未命中可用资料，请检查关键词、英文别名或确认补充采集。");
      rationale = "在当前授权范围内未发现匹配资料，建议调整检索词、放宽时间范围或补充采集。";
    }
  }

  if (mode === "continuous" && reusableContinuousSourceIds.length === 0) {
    gaps.push("暂未找到覆盖该对象的持续更新来源，确认后将按需配置持续监测计划。");
  }

  const readinessLabel =
    readiness === "unverified" ? "可用范围待核验"
      : readiness === "strong"
      ? "条件较好 · 可直接开始研究"
      : readiness === "preliminary"
        ? "适合初步研究 · 可按需补充资料"
        : "建议补充资料或调整检索条件";

  const response: ResourceDiscoveryResponse = {
    discoveryId: `disc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    generatedAt: new Date().toISOString(),
    elapsedMs: Date.now() - t0,
    parsedQuery: parsed,
    platforms: platformAvailability,
    pgChannel,
    archiveChannel,
    storiesChannel,
    recommendation: {
      readiness,
      readinessLabel,
      primarySource,
      primaryLabel,
      rationale,
      supplementalSources,
      gaps,
      suggestCollection,
      suggestContinuousReuse: mode === "continuous" && reusableContinuousSourceIds.length > 0,
      reusableContinuousSourceIds,
      recommendedProjectId: req.projectId ?? pgChannel.projects[0]?.projectId ?? null,
      recommendedBatchIds: pgChannel.batches.slice(0, 5).map((b) => b.batchId),
    },
  };
  return response;
}
