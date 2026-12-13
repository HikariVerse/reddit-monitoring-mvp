/**
 * Design Lab 离线模拟层。
 *
 * 目标：让沙盒中的每个页面都能用**与正式契约一致的字段**驱动，
 * 从而使前端设计验证可信。任何与正式契约不一致的形状都会让设计验证失真。
 *
 * 约定：
 * 1. 响应形状严格对齐 `packages/contracts/src/*` 与 `apps/web/src/contracts/api.ts`。
 * 2. 实验室合成内容一律带 `__lab` 标记（`synthetic: true` + 说明），UI 可据此明确标识。
 * 3. 未实现的模拟 API 返回 501 `lab_unimplemented`，并登记到 `window.__labUnimplemented`，
 *    不再静默返回 `{}` 掩盖问题。
 * 4. 角色差异真实生效：guest 未认证、viewer 只读、admin/owner 可写。
 * 5. 边界场景（空数据、长标题、长文本、低样本、多平台、部分缺失）可通过样本切换覆盖。
 */
import type { ExploreAnalyzeResponse } from '../../../packages/contracts/src/explore';
import workbenchSnapshot from '../data/snapshots/workbench-snapshot.json';
import { getLabContentSet, type LabContentSetId, type LabContentRow as ContentRow } from '../data/labContent';

export type LabRole = 'owner' | 'admin' | 'viewer' | 'guest';
export type LabQuotaScenario = 'normal' | 'zero_cap' | 'unlimited' | 'disabled' | 'error' | 'empty';

export interface LabSnapshotEntry {
  id: string;
  label: string;
  kind: 'real' | 'simulated';
  description: string;
  response: ExploreAnalyzeResponse;
  evidenceByKey: Record<string, unknown>;
}

let activeSnapshot: LabSnapshotEntry | null = null;
let activeRole: LabRole = 'owner';
let installed = false;

// ---------------------------------------------------------------------------
// 内存态（刷新页面即重置）
// ---------------------------------------------------------------------------
const wb = workbenchSnapshot;
type LabProject = Pick<(typeof wb.projects.projects)[number], 'id' | 'owner_user_id' | 'is_shared' | 'thread_aware'> & { filter: unknown };
type LabSource = { id: string; label: string; platform: string; tier: string | null; primaryProvider: string | null };

const memProjects: LabProject[] = [...wb.projects.projects];
const memSources: LabSource[] = [...wb.sources.sources];
const memQueries: Array<{ id: string }> = [...wb.queries.queries];
const memAnnotations = [...wb.annotations.annotations];
const memAssets = [...wb.assets.assets];

/** 当前内容样本集（真实脱敏样本或明确标识的合成边界样本）。 */
let activeContentSetId: LabContentSetId = 'real';
let memContent = getLabContentSet('real').items;
let activeQuotaScenario: LabQuotaScenario = 'normal';

export function setLabQuotaScenario(scenario: LabQuotaScenario) {
  activeQuotaScenario = scenario;
}

export function getLabQuotaScenario(): LabQuotaScenario {
  if (typeof window !== 'undefined') {
    const param = new URLSearchParams(window.location.search).get('labQuota');
    if (param === 'normal' || param === 'zero_cap' || param === 'unlimited' || param === 'disabled' || param === 'error' || param === 'empty') {
      return param;
    }
  }
  return activeQuotaScenario;
}

const memGlobalBudget = {
  dailySocialItemCeiling: 20000,
  autoHydrationEnabled: true,
  revision: 1,
  updatedAt: '2026-12-04T08:00:00.000Z',
  socialResourcesToday: 1240,
};

const memProviderBudgets = [
  { provider: 'feed', enabled: true, daily_requests: 5000, monthly_requests: 100000, daily_resources: 50000, monthly_resources: 1000000, minimum_interval_ms: 1000, revision: 1, requests_today: 42, requests_month: 618, resources_today: 840, resources_month: 12360 },
  { provider: 'kaix', enabled: true, daily_requests: 2000, monthly_requests: 40000, daily_resources: 20000, monthly_resources: 400000, minimum_interval_ms: 1500, revision: 1, requests_today: 18, requests_month: 290, resources_today: 360, resources_month: 5800 },
  { provider: 'red_crawler', enabled: false, daily_requests: 500, monthly_requests: 10000, daily_resources: 5000, monthly_resources: 100000, minimum_interval_ms: 2000, revision: 1, requests_today: 0, requests_month: 0, resources_today: 0, resources_month: 0 },
  { provider: 'twitterapis', enabled: true, daily_requests: 1000, monthly_requests: 20000, daily_resources: 20000, monthly_resources: 400000, minimum_interval_ms: 1200, revision: 1, requests_today: 9, requests_month: 145, resources_today: 180, resources_month: 2900 },
  { provider: 'scrapebadger', enabled: true, daily_requests: 400, monthly_requests: 8000, daily_resources: 10000, monthly_resources: 200000, minimum_interval_ms: 2500, revision: 1, requests_today: 2, requests_month: 30, resources_today: 200, resources_month: 3000 },
  { provider: 'bluesky_appview', enabled: true, daily_requests: 0, monthly_requests: 0, daily_resources: 0, monthly_resources: 0, minimum_interval_ms: 1000, revision: 1, requests_today: 0, requests_month: 0, resources_today: 0, resources_month: 0 },
  { provider: 'newsnow', enabled: true, daily_requests: 0, monthly_requests: 0, daily_resources: 0, monthly_resources: 0, minimum_interval_ms: 1000, revision: 1, requests_today: 0, requests_month: 0, resources_today: 0, resources_month: 0 },
];

const memPlanPolicies = [
  {
    planTier: 'free',
    manualCollectEnabled: true,
    allowedProviders: ['kaix', 'bluesky'],
    allowedSourceIds: null as string[] | null,
    dailyRequests: 10,
    dailyResources: 200,
    maxBatchLimit: 20,
    maxCommentsPerPost: 10,
    maxProjects: 3,
    maxLookbackDays: 7,
    allowProviderChoice: false,
    exportEnabled: true,
    allowAutoSchedule: false,
    maxScheduledTasks: 0,
    minScheduleIntervalHours: 24,
    revision: 1,
  },
  {
    planTier: 'pro',
    manualCollectEnabled: true,
    allowedProviders: ['kaix', 'red_crawler', 'twitterapis', 'scrapebadger', 'web', 'bluesky'],
    allowedSourceIds: null as string[] | null,
    dailyRequests: 100,
    dailyResources: 5000,
    maxBatchLimit: 200,
    maxCommentsPerPost: 100,
    maxProjects: 20,
    maxLookbackDays: 90,
    allowProviderChoice: true,
    exportEnabled: true,
    allowAutoSchedule: true,
    maxScheduledTasks: 5,
    minScheduleIntervalHours: 6,
    revision: 1,
  },
];

const memLabUsers = [
  {
    id: 'lab-owner',
    email: 'owner@siftline.local',
    role: 'owner',
    status: 'active',
    planTier: 'pro',
    mfaEnabled: true,
    quotaOverride: null as Record<string, unknown> | null,
    todayUsage: { requestsReserved: 3, requestsExecuted: 3, resourcesReserved: 120 },
  },
  {
    id: 'lab-admin',
    email: 'admin@siftline.local',
    role: 'admin',
    status: 'active',
    planTier: 'pro',
    mfaEnabled: true,
    quotaOverride: null as Record<string, unknown> | null,
    todayUsage: { requestsReserved: 1, requestsExecuted: 1, resourcesReserved: 40 },
  },
  {
    id: 'lab-viewer',
    email: 'viewer@siftline.local',
    role: 'viewer',
    status: 'active',
    planTier: 'free',
    mfaEnabled: false,
    quotaOverride: { dailyRequests: 25, maxProjects: 5 } as Record<string, unknown> | null,
    todayUsage: { requestsReserved: 4, requestsExecuted: 3, resourcesReserved: 80 },
  },
  {
    id: 'lab-viewer-b',
    email: 'viewer-b@siftline.local',
    role: 'viewer',
    status: 'active',
    planTier: 'free',
    mfaEnabled: false,
    quotaOverride: null as Record<string, unknown> | null,
    todayUsage: { requestsReserved: 0, requestsExecuted: 0, resourcesReserved: 0 },
  },
];

const memOpsMonitors = [
  {
    id: 'mon-lab-1',
    name: 'Open-ear Headphones Pain Signals',
    kind: 'research',
    sourceCount: 3,
    enabled: true,
    pausedReason: null as string | null,
    ownerUserId: 'lab-owner',
    ownerEmail: 'owner@siftline.local',
    ownerRole: 'owner',
    scheduleIntervalHours: 6,
    requestsToday: 2,
    resourcesToday: 40,
    dailyItemBudget: 500,
    lastDispatchedAt: '2026-12-04T06:00:00.000Z',
    nextDueAt: '2026-12-04T12:00:00.000Z',
    revision: 1,
  },
];

export function setLabContentSet(id: string) {
  activeContentSetId = (getLabContentSet(id).id ?? 'real') as LabContentSetId;
  memContent = getLabContentSet(activeContentSetId).items;
}

export function getLabContentSetId(): LabContentSetId {
  return activeContentSetId;
}

/** 未实现 API 登记表，供 Design Lab 工具栏暴露问题。 */
const unimplemented = new Map<string, number>();

export function getLabUnimplemented(): Array<{ path: string; count: number }> {
  return [...unimplemented.entries()].map(([path, count]) => ({ path, count }));
}

export function setActiveLabSnapshot(entry: LabSnapshotEntry) {
  activeSnapshot = entry;
}

export function setLabRole(role: LabRole) {
  activeRole = role;
}

export function getLabRole(): LabRole {
  return activeRole;
}

function getActorPayload() {
  if (activeRole === 'guest') {
    return { authenticated: false, user: null, actor: null };
  }
  const actor = {
    id: `lab-${activeRole}`,
    email: `${activeRole}@siftline.local`,
    name: activeRole === 'owner' ? 'Lab Owner' : activeRole === 'admin' ? 'Lab Admin' : 'Lab Viewer',
    role: activeRole,
    clientKind: 'browser',
    planTier: 'pro',
    mfaEnabled: activeRole !== 'viewer',
    mfaVerified: activeRole !== 'viewer',
    emailVerified: true,
  };
  return { authenticated: true, user: actor, actor };
}

const canWrite = () => activeRole === 'owner' || activeRole === 'admin';
const isAuthenticated = () => activeRole !== 'guest';

// ---------------------------------------------------------------------------
// 内容检索：严格按正式 ContentFilter / ListQuery 字段解析
// ---------------------------------------------------------------------------
function textOf(row: ContentRow): string {
  return typeof row.text === 'string' ? row.text : '';
}

function titleOf(row: ContentRow): string {
  return typeof row.title === 'string' ? row.title : '';
}

function authorLabel(row: ContentRow): string | null {
  const a = row.author;
  if (!a || typeof a !== 'object') return null;
  return (a.displayName as string) || (a.handle as string) || null;
}

function engagementOf(row: ContentRow): number {
  let total = 0;
  for (const obs of row.observations ?? []) {
    for (const value of Object.values(obs?.metrics ?? {})) {
      if (typeof value === 'number' && Number.isFinite(value)) total += value;
    }
  }
  return total;
}

function sourceIdsOf(row: ContentRow): string[] {
  return (row.observations ?? []).map((o) => o?.sourceId).filter(Boolean);
}

function matchesTerm(haystack: string, term: string): boolean {
  return haystack.toLowerCase().includes(term.toLowerCase());
}

/**
 * 按正式 ListQuery 字段过滤。
 * 语义：query / allTerms 为 AND；anyTerms 为 OR；exclusions 为 NOT。
 * searchScope 决定检索范围（title / text / title_text）。
 */
function filterContent(rows: ContentRow[], q: URLSearchParams): ContentRow[] {
  const scope = q.get('searchScope') || 'title_text';
  const titleOnly = scope === 'title';
  const textOnly = scope === 'text';

  const scopeText = (row: ContentRow) => {
    if (titleOnly) return titleOf(row);
    if (textOnly) return textOf(row);
    return `${titleOf(row)}\n${textOf(row)}`;
  };

  const query = (q.get('query') || '').trim();
  const queryTerms = query ? query.split(/\s+/).filter(Boolean) : [];
  const anyTerms = q.getAll('anyTerms').flatMap((v) => v.split(',')).map((v) => v.trim()).filter(Boolean);
  const allTerms = q.getAll('allTerms').flatMap((v) => v.split(',')).map((v) => v.trim()).filter(Boolean);
  const exclusions = q.getAll('exclusions').flatMap((v) => v.split(',')).map((v) => v.trim()).filter(Boolean);

  const platforms = new Set([q.get('platform'), ...q.getAll('platforms')].filter(Boolean) as string[]);
  const kinds = new Set([q.get('kind'), ...q.getAll('kinds')].filter(Boolean) as string[]);
  const sourceIds = new Set([q.get('sourceId'), ...q.getAll('sourceIds')].filter(Boolean) as string[]);
  const languages = new Set([q.get('language'), ...q.getAll('languages')].filter(Boolean) as string[]);
  const communities = new Set(
    [q.get('community'), ...q.getAll('communities')].filter(Boolean) as string[],
  );
  const tier = q.get('tier');
  const sourceGroup = q.get('sourceGroup');
  const hasMedia = q.get('hasMedia');
  const from = q.get('from');
  const to = q.get('to');

  return rows.filter((row) => {
    const haystack = scopeText(row);

    if (queryTerms.length && !queryTerms.every((term) => matchesTerm(haystack, term))) return false;
    if (allTerms.length && !allTerms.every((term) => matchesTerm(haystack, term))) return false;
    if (anyTerms.length && !anyTerms.some((term) => matchesTerm(haystack, term))) return false;
    if (exclusions.length && exclusions.some((term) => matchesTerm(haystack, term))) return false;

    if (platforms.size && !platforms.has(row.platform)) return false;
    if (kinds.size && !kinds.has(row.kind)) return false;
    if (languages.size && !languages.has(row.language)) return false;
    if (sourceIds.size) {
      const rowSources = sourceIdsOf(row);
      if (!rowSources.some((id) => sourceIds.has(id))) return false;
    }
    if (communities.size) {
      const group = row.platformDetails?.community ?? row.platformDetails?.group ?? null;
      if (typeof group !== 'string' || !communities.has(group)) return false;
    }
    if (tier && row.tier !== tier) return false;
    if (sourceGroup && row.sourceGroup !== sourceGroup) return false;
    if (hasMedia === 'true' && !(row.media?.length > 0)) return false;
    if (hasMedia === 'false' && row.media?.length > 0) return false;

    if (from || to) {
      const at = row.publishedAt ? Date.parse(row.publishedAt) : NaN;
      if (Number.isNaN(at)) return false;
      if (from && at < Date.parse(from)) return false;
      if (to && at >= Date.parse(to)) return false;
    }
    return true;
  });
}

function sortContent(rows: ContentRow[], sort: string | null): ContentRow[] {
  const copy = [...rows];
  if (sort === 'engagement') {
    copy.sort((a, b) => engagementOf(b) - engagementOf(a));
  } else {
    copy.sort((a, b) => {
      const at = a.publishedAt ? Date.parse(a.publishedAt) : 0;
      const bt = b.publishedAt ? Date.parse(b.publishedAt) : 0;
      return bt - at;
    });
  }
  return copy;
}

function resolvedFilterOf(q: URLSearchParams): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of q.entries()) {
    if (key === 'cursor' || key === 'limit') continue;
    if (out[key] === undefined) out[key] = value;
    else if (Array.isArray(out[key])) (out[key] as string[]).push(value);
    else out[key] = [out[key] as string, value];
  }
  return out;
}

// ---------------------------------------------------------------------------
// 项目 → 内容子集：让不同项目具有可区分的模拟数据
// ---------------------------------------------------------------------------
function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * 真实快照只有一份全局内容列表。为让每个项目呈现**可区分**的资料，
 * 按项目 id 派生确定性的平台偏好与样本量，再从真实内容中取子集。
 * 结果仍然是真实脱敏内容，不是编造数据。
 */
function contentForProject(projectId: string): ContentRow[] {
  const seed = hashString(projectId);
  const preferred = ['x', 'reddit', 'web', 'news', 'youtube'][seed % 5];
  const size = 6 + (seed % 13); // 6–18 条，制造低样本与常规样本差异
  const pool = memContent.filter((row) => row.platform === preferred);
  const base = pool.length >= 4 ? pool : memContent;
  const offset = seed % Math.max(1, base.length);
  const out: ContentRow[] = [];
  for (let i = 0; i < size; i += 1) {
    const row = base[(offset + i) % base.length];
    if (row && !out.includes(row)) out.push(row);
  }
  return out;
}

function projectOverview(project: LabProject) {
  const rows = contentForProject(project.id);
  const platforms = [...new Set(rows.map((r) => r.platform))];
  const byPlatform = platforms.map((platform) => ({
    platform,
    count: rows.filter((r) => r.platform === platform).length,
    matchedContentCount: rows.filter((r) => r.platform === platform).length,
  }));
  const days = new Map<string, number>();
  for (const row of rows) {
    const day = (row.publishedAt || '').slice(0, 10);
    if (!day) continue;
    days.set(day, (days.get(day) ?? 0) + 1);
  }
  return {
    project,
    contentCount: rows.length,
    matchedContentCount: rows.length,
    facets: {
      count: rows.length,
      matchedContentCount: rows.length,
      timeline: [...days.entries()].map(([bucket, count]) => ({
        bucket,
        count,
        matchedContentCount: count,
        byPlatform: [],
      })),
      distributions: {
        platforms: byPlatform,
        kinds: [...new Set(rows.map((r) => r.kind))].map((kind) => ({
          kind,
          count: rows.filter((r) => r.kind === kind).length,
          matchedContentCount: rows.filter((r) => r.kind === kind).length,
        })),
      },
      coverage: 'stored_sample' as const,
    },
    dayPlatformFacets: [],
    providers: [],
    resolvedFilter: project.filter ?? {},
    coverage: 'stored_sample' as const,
    threadAware: project.thread_aware ?? true,
  };
}

// ---------------------------------------------------------------------------
// Stories：按正式 Story 契约合成（真实内容派生，明确标记为实验室合成）
// ---------------------------------------------------------------------------
function buildStories(q: URLSearchParams) {
  const view = (q.get('view') || 'hot') as 'latest' | 'hot' | 'digest';
  const platform = q.get('platform');
  const channelScope = q.get('channelScope');
  const tier = q.get('tier');
  const language = q.get('language');
  const sourceId = q.get('sourceId');
  const sourceGroup = q.get('sourceGroup');
  const term = q.get('term');
  const limit = Math.min(100, Math.max(1, Number(q.get('limit') || 24)));
  const offset = Math.max(0, Number(q.get('offset') || 0));

  let rows = filterContent(memContent, new URLSearchParams());
  if (platform) rows = rows.filter((r) => r.platform === platform);
  if (language) rows = rows.filter((r) => r.language === language);
  if (sourceId) rows = rows.filter((r) => sourceIdsOf(r).includes(sourceId));
  if (sourceGroup) rows = rows.filter((r) => r.sourceGroup === sourceGroup);
  if (term) rows = rows.filter((r) => matchesTerm(`${titleOf(r)}\n${textOf(r)}`, term));
  if (tier) {
    rows = rows.filter((r) => {
      const src = memSources.find((s) => sourceIdsOf(r).includes(s.id));
      return (src?.tier ?? 'T2') === tier;
    });
  }
  // 频道范围与洞察使用同一口径
  rows = applyChannelScope(rows, channelScope);

  rows = sortContent(rows, view === 'hot' ? 'engagement' : 'recent');

  const now = Date.now();
  const items = rows.slice(offset, offset + limit).map((row, idx) => {
    const publishedAt = row.publishedAt ?? null;
    const discoveredAt = row.firstFetchedAt ?? row.publishedAt ?? new Date(now).toISOString();
    const engagement = engagementOf(row);
    const sourceRow = memSources.find((s) => sourceIdsOf(row).includes(s.id));
    const rowTier = (sourceRow?.tier ?? tier ?? 'T2') as 'T1' | 'T1_5' | 'T2';
    const sparkline = Array.from({ length: 8 }, (_, i) =>
      Math.max(0, Math.round((engagement / 8) * (0.5 + ((hashString(row.id) + i * 7) % 10) / 10))),
    );
    return {
      storyKey: `lab-story-${row.id}`,
      representative: {
        id: row.id,
        platform: row.platform,
        // 真实 title 可能为 null（例如 X 纯链接帖）。此处不编造标题，保留空标题以便验证缺失态。
        title: titleOf(row),
        url: row.url ?? null,
        author: authorLabel(row),
        thumbnail: row.media?.find((m) => m.type === 'image')?.previewUrl ?? null,
        sourceId: sourceIdsOf(row)[0] ?? 'lab-source',
        sourceLabel: sourceRow?.label ?? row.platform,
        tier: rowTier,
        publishedAt,
        discoveredAt,
      },
      excerpt: textOf(row).slice(0, 320) || null,
      related: [],
      relatedCount: 0,
      sourceCount: Math.max(1, sourceIdsOf(row).length),
      heat48h: engagement,
      tierBreakdown: {
        T1: rowTier === 'T1' ? 1 : 0,
        T1_5: rowTier === 'T1_5' ? 1 : 0,
        T2: rowTier === 'T2' ? 1 : 0,
      },
      sparkline48h: sparkline,
      change6h: null,
      trend: 'unknown' as const,
      badges: [],
      updatedAt: discoveredAt,
      __lab: { synthetic: true, note: '由真实脱敏内容派生，非真实事件聚合', index: idx },
    };
  });

  const to = new Date(now).toISOString();
  const from = new Date(now - 48 * 3600_000).toISOString();
  return {
    view,
    from,
    to,
    items,
    totalCount: rows.length,
    nextOffset: offset + limit < rows.length ? offset + limit : null,
    coverage: 'stored_sample' as const,
    __lab: {
      synthetic: true,
      note: 'Design Lab 由真实脱敏内容派生合成，用于验证频道导航、洞察与列表层级',
    },
  };
}

/** 资讯/社媒频道范围：与正式 channelScope 语义一致（info | social | all）。 */
function applyChannelScope(rows: ContentRow[], channelScope: string | null): ContentRow[] {
  if (channelScope === 'info') return rows.filter((r) => ['web', 'news', 'rss'].includes(r.platform));
  if (channelScope === 'social') return rows.filter((r) => ['x', 'reddit', 'youtube'].includes(r.platform));
  return rows;
}

/** 关键词噪声：URL 片段、常见停用词与无语言标记，不应出现在热门关键词中。 */
const KEYWORD_STOPWORDS = new Set([
  'https', 'http', 'www', 'com', 'html', 'that', 'this', 'with', 'from', 'have', 'will',
  'your', 'they', 'them', 'then', 'than', 'what', 'when', 'where', 'which', 'there', 'their',
  'about', 'into', 'just', 'like', 'more', 'some', 'such', 'only', 'also', 'very', 'were',
  'been', 'being', 'does', 'done', 'each', 'over', 'most', 'many', 'much', 'here', 'would',
  'could', 'should', 'these', 'those', 'because', 'while', 'after', 'before', 'under',
]);

function buildStoryInsights(q: URLSearchParams) {
  const real = wb.storiesInsights;
  const rows = (() => {
    const params = new URLSearchParams(q);
    let list = filterContent(memContent, params);
    const platform = q.get('platform');
    const language = q.get('language');
    const sourceGroup = q.get('sourceGroup');
    const sourceId = q.get('sourceId');
    const tier = q.get('tier');
    if (platform) list = list.filter((r) => r.platform === platform);
    if (language) list = list.filter((r) => r.language === language);
    if (sourceGroup) list = list.filter((r) => r.sourceGroup === sourceGroup);
    if (sourceId) list = list.filter((r) => sourceIdsOf(r).includes(sourceId));
    if (tier) {
      list = list.filter((r) => {
        const src = memSources.find((s) => sourceIdsOf(r).includes(s.id));
        return (src?.tier ?? 'T2') === tier;
      });
    }
    // 频道范围必须与列表使用同一口径，否则洞察与列表数量会互相矛盾
    list = applyChannelScope(list, q.get('channelScope'));
    return list;
  })();

  // 真实快照为空样本；只有当过滤后仍有足够样本时才给出可观察的洞察，
  // 否则沿用真实快照的 hidden/degraded 状态，避免掩盖真实的空态与降级态。
  if (rows.length < 6) {
    return {
      ...real,
      __lab: { synthetic: false, note: '沿用真实空样本快照，用于验证洞察降级与空态' },
    };
  }

  const textReady = rows.filter((r) => textOf(r).trim().length > 0);
  const byChannel = new Map<string, number>();
  const byLanguage = new Map<string, number>();
  const byTier = new Map<string, number>();
  for (const row of rows) {
    const channel = ['x', 'reddit', 'youtube'].includes(row.platform) ? 'social' : 'info';
    byChannel.set(channel, (byChannel.get(channel) ?? 0) + 1);
    byLanguage.set(row.language ?? 'unknown', (byLanguage.get(row.language) ?? 0) + 1);
    const src = memSources.find((s) => sourceIdsOf(row).includes(s.id));
    const rowTier = src?.tier ?? 'T2';
    byTier.set(rowTier, (byTier.get(rowTier) ?? 0) + 1);
  }

  const wordCounts = new Map<string, number>();
  for (const row of textReady) {
    // 去掉 URL 后再分词，避免 https/www 等噪声进入热门关键词
    const cleaned = textOf(row).replace(/https?:\/\/\S+/g, ' ');
    for (const word of cleaned.toLowerCase().match(/[a-z]{4,}/g) ?? []) {
      if (KEYWORD_STOPWORDS.has(word)) continue;
      wordCounts.set(word, (wordCounts.get(word) ?? 0) + 1);
    }
  }
  const sortedWords = [...wordCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
  const wordTotal = sortedWords.reduce((sum, [, count]) => sum + count, 0) || 1;
  // 契约字段：term / displayTerm / eventCount / sharePct
  const hotKeywords = sortedWords.map(([term, count]) => ({
    term,
    displayTerm: term,
    eventCount: count,
    sharePct: Number(((count / wordTotal) * 100).toFixed(2)),
  }));

  const share = (count: number) => Number(((count / Math.max(1, rows.length)) * 100).toFixed(2));
  const byChannelRows = [...byChannel.entries()].map(([key, count]) => ({
    key,
    label: key === 'social' ? '社交动态' : '信息流资讯',
    count,
    sharePct: share(count),
  }));
  const byTierRows = [...byTier.entries()].map(([key, count]) => ({
    key: key as 'T1' | 'T1_5' | 'T2',
    label: key,
    count,
    sharePct: share(count),
  }));
  const byLanguageRows = [...byLanguage.entries()].map(([key, count]) => ({
    key,
    label: key,
    count,
    sharePct: share(count),
  }));
  const bySourceRows = [...new Set(rows.flatMap(sourceIdsOf))].slice(0, 8).map((sourceId) => {
    const src = memSources.find((s) => s.id === sourceId);
    const count = rows.filter((r) => sourceIdsOf(r).includes(sourceId)).length;
    return {
      key: sourceId,
      label: src?.label ?? sourceId,
      tier: src?.tier ?? null,
      isOther: false,
      count,
      sharePct: share(count),
    };
  });

  const buckets = [];
  const now = Date.now();
  for (let i = 7; i >= 0; i -= 1) {
    const end = new Date(now - i * 6 * 3600_000);
    const start = new Date(end.getTime() - 6 * 3600_000);
    const count = rows.filter((r) => {
      const at = r.publishedAt ? Date.parse(r.publishedAt) : NaN;
      return !Number.isNaN(at) && at >= start.getTime() && at < end.getTime();
    }).length;
    buckets.push({
      bucket: `${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')} ${String(start.getHours()).padStart(2, '0')}:${String(start.getMinutes()).padStart(2, '0')}`,
      from: start.toISOString(),
      to: end.toISOString(),
      count,
      isPartial: i === 0,
    });
  }

  return {
    ...real,
    sample: {
      analyzedCount: rows.length,
      windowTotalCount: rows.length,
      capped: false,
      coverage: 'stored_sample' as const,
    },
    quality: {
      textReadyCount: textReady.length,
      textCoveragePct: rows.length ? Math.round((textReady.length / rows.length) * 100) : 0,
      activeSourceCount: new Set(rows.flatMap(sourceIdsOf)).size,
      activeChannelCount: byChannel.size,
      activeTierCount: byTier.size,
      activeLanguageCount: byLanguage.size,
      isLowSample: rows.length < 20,
    },
    panels: {
      activityTrend: { status: 'ok' as const },
      hotKeywords: hotKeywords.length
        ? { status: 'ok' as const }
        : { status: 'hidden' as const, reason: '有效文本或高频关键词不足' },
      composition: { status: 'ok' as const },
      risingTerms: { status: 'hidden' as const, reason: '当前样本量较少，尚不足以识别统计显著的升温词。' },
      topics: { status: 'hidden' as const, reason: '有效文本样本不足 6 条，暂不生成话题聚类。' },
    },
    activityTrend: {
      bucketGranularity: '6h' as const,
      summaryText: `当前筛选窗口内共 ${rows.length} 条去重资讯事件。`,
      buckets,
    },
    hotKeywords: { analyzedTextCount: textReady.length, items: hotKeywords },
    composition: {
      recommendedDimension: byChannel.size > 1 ? ('channel' as const) : ('language' as const),
      allParticipatingSourceCount: new Set(rows.flatMap(sourceIdsOf)).size,
      byChannel: byChannelRows,
      bySource: bySourceRows,
      byTier: byTierRows,
      byLanguage: byLanguageRows,
    },
    __lab: { synthetic: true, note: '由真实脱敏内容按当前筛选条件重算，用于验证洞察区自适应' },
  };
}

// ---------------------------------------------------------------------------
// 采集任务：覆盖等待 / 运行 / 完成 / 失败四种状态
// ---------------------------------------------------------------------------
function buildJobs() {
  const now = Date.now();
  const iso = (ms: number) => new Date(now + ms).toISOString();
  const src = (i: number) => memSources[i % Math.max(1, memSources.length)];

  // 形状严格对齐正式 RecentJobDto：前端按 platform / status / recordsProcessed /
  // recordsInserted / createdAt / projectId 读取，缺字段会直接导致页面崩溃。
  const make = (
    i: number,
    status: 'queued' | 'running' | 'succeeded' | 'failed',
    opts: { processed: number; inserted: number; createdMs: number; finishedMs: number | null; error: string | null },
  ) => {
    const s = src(i);
    return {
      id: `lab-job-${status}-${i}`,
      sourceId: s?.id ?? 'lab-source',
      sourceLabel: s?.label ?? `采集源 ${i}`,
      platform: s?.platform ?? 'x',
      status,
      purpose: 'research',
      operation: 'collect' as const,
      provider: s?.primaryProvider ?? 'design-lab',
      phase: status === 'running' ? 'reading' : status === 'succeeded' ? 'done' : status === 'failed' ? 'failed' : 'idle',
      pageSize: 100,
      recordsProcessed: opts.processed,
      recordsInserted: opts.inserted,
      recordsUpdated: 0,
      requestCount: 1,
      requestDurationMs: 5420,
      error: opts.error,
      createdAt: iso(opts.createdMs),
      finishedAt: opts.finishedMs === null ? null : iso(opts.finishedMs),
      requestedByUserId: `lab-${activeRole}`,
      requestedByClientKind: 'browser' as const,
      batchId: null,
      projectId: null,
      requesterEmail: `${activeRole}@siftline.local`,
      __lab: { synthetic: true },
    };
  };

  return {
    jobs: [
      make(0, 'queued', { processed: 0, inserted: 0, createdMs: -120_000, finishedMs: null, error: null }),
      make(1, 'running', { processed: 34, inserted: 21, createdMs: -600_000, finishedMs: null, error: null }),
      make(2, 'succeeded', { processed: 120, inserted: 96, createdMs: -7_200_000, finishedMs: -7_120_000, error: null }),
      make(3, 'failed', {
        processed: 0,
        inserted: 0,
        createdMs: -14_400_000,
        finishedMs: -14_360_000,
        error: '上游服务返回 429，已按退避策略中止本次采集。',
      }),
    ],
    __lab: { synthetic: true, note: '任务状态为实验室模拟，用于验证等待/运行/完成/失败四态' },
  };
}

// ---------------------------------------------------------------------------
// 证据：明确标识实验室合成内容
// ---------------------------------------------------------------------------
function syntheticEvidence(eid: string) {
  return {
    total: 2,
    offset: 0,
    limit: 20,
    has_more: false,
    reason: 'Design Lab 合成证据（非真实研究结果）',
    items: [
      {
        document_id: `lab-doc-${eid || 'E1'}-1`,
        source_id: 'reddit',
        source_type: 'reddit_archive',
        platform: 'reddit',
        group: 'r/DesignLabSynthetic',
        kind: 'post',
        title: `[Design Lab 合成] 证据 ${eid || 'E1'} · 示例 1`,
        body: '这是 Design Lab 生成的合成证据，用于验证证据抽屉的排版、关键词高亮与上下文展开。它不是真实研究结果。',
        text: '这是 Design Lab 生成的合成证据，用于验证证据抽屉的排版、关键词高亮与上下文展开。它不是真实研究结果。',
        focus: 'Design Lab 生成的合成证据',
        published_at: '2026-10-15T12:00:00Z',
        created_utc: Math.floor(Date.parse('2026-10-15T12:00:00Z') / 1000),
        matched_terms: ['sample'],
        evidence_reasons: ['命中核心指标'],
        engagement_channels: { score: 12, reported_comments: 3 },
        __lab: { synthetic: true },
      },
      {
        document_id: `lab-doc-${eid || 'E1'}-2`,
        source_id: 'reddit',
        source_type: 'reddit_archive',
        platform: 'reddit',
        group: 'r/DesignLabSynthetic',
        kind: 'comment',
        title: `[Design Lab 合成] 证据 ${eid || 'E1'} · 示例 2`,
        body: '第二条合成证据，用于验证多条原文卡片在抽屉中的间距、来源详情折叠与长文本换行。',
        text: '第二条合成证据，用于验证多条原文卡片在抽屉中的间距、来源详情折叠与长文本换行。',
        focus: '第二条合成证据',
        published_at: '2026-10-14T08:30:00Z',
        created_utc: Math.floor(Date.parse('2026-10-14T08:30:00Z') / 1000),
        matched_terms: ['design'],
        evidence_reasons: ['代表性讨论'],
        engagement_channels: { score: 4, reported_comments: 1 },
        __lab: { synthetic: true },
      },
    ],
    __lab: { synthetic: true, note: 'Design Lab 合成证据，非真实研究结果' },
  };
}

function syntheticEvidenceSummary() {
  return {
    state: 'ready',
    sampled: 2,
    points: [
      {
        kind: 'viewpoint',
        text: '[Design Lab 合成归纳] 讨论主要围绕核心体验与性价比展开。此内容为实验室模拟，非真实模型输出。',
        sources: [1, 2],
      },
    ],
    sources: [],
    __lab: { synthetic: true, note: 'Design Lab 合成归纳，非真实模型输出' },
  };
}

export function installLabFetchInterceptor() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  const origFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const url = rawUrl.replace(/^https?:\/\/[^/]+/, '');
    const apiPath = url.replace(/^\/api/, '');
    const [pathname, search = ''] = apiPath.split('?');
    const q = new URLSearchParams(search);
    const method = (init?.method || 'GET').toUpperCase();

    const json = (data: unknown, status = 200) =>
      new Response(JSON.stringify(data), {
        status,
        headers: { 'content-type': 'application/json' },
      });

    const parseBody = () => {
      try {
        return init?.body ? JSON.parse(String(init.body)) : {};
      } catch {
        return {};
      }
    };

    const notImplemented = (path: string) => {
      unimplemented.set(path, (unimplemented.get(path) ?? 0) + 1);
      console.warn(`[Design Lab] 未实现的模拟 API: ${method} ${path}`);
      return json(
        {
          error: {
            code: 'lab_unimplemented',
            message: `Design Lab 尚未实现 ${method} ${path}，该页面区域无法在此沙盒中验证。`,
          },
        },
        501,
      );
    };

    const forbidden = (action: string) =>
      json(
        {
          error: {
            code: 'forbidden',
            message: `当前角色（${activeRole}）无权执行：${action}`,
          },
        },
        403,
      );

    const unauthorized = () =>
      json({ error: { code: 'unauthorized', message: '未登录，无法访问该资源。' } }, 401);

    // 写操作的角色守卫
    if (method !== 'GET' && method !== 'HEAD') {
      if (!isAuthenticated()) return unauthorized();
      if (!canWrite() && !pathname.startsWith('/v1/auth/') && !pathname.startsWith('/v1/feed/events')) {
        return forbidden(`${method} ${pathname}`);
      }
    }
    // 读操作的登录守卫（公开入口除外）
    if (!isAuthenticated() && pathname.startsWith('/v1/') && !pathname.startsWith('/v1/public/')) {
      return unauthorized();
    }

    if (pathname === '/healthz' || pathname === '/readyz') {
      return json({ ok: true, mode: 'design-lab' });
    }

    // Auth & Session
    if (pathname.startsWith('/v1/auth/sessions')) {
      const now = new Date().toISOString();
      const exp = new Date(Date.now() + 86_400_000).toISOString();
      return json({
        sessions: [
          {
            id: 'lab-sess-1',
            current: true,
            userAgent: 'Design Lab Browser',
            createdAt: now,
            lastSeenAt: now,
            expiresAt: exp,
          },
        ],
      });
    }
    if (pathname.startsWith('/v1/auth/session')) return json(getActorPayload());
    if (pathname.startsWith('/v1/auth/login')) {
      activeRole = 'owner';
      return json(getActorPayload());
    }
    if (pathname.startsWith('/v1/auth/logout')) {
      activeRole = 'guest';
      return json({ loggedOut: true });
    }
    if (pathname.startsWith('/v1/auth/mfa/')) {
      return json({ verified: true, codes: ['LAB-1111', 'LAB-2222'] });
    }

    // Capabilities
    if (pathname === '/v1/capabilities') {
      return json(
        wb.capabilities ?? {
          providers: [],
          operations: [],
          maxIngestItems: 2000,
          maxIngestBytes: 0,
          maxOnlineItems: 2000,
          threadAware: true,
          automaticHydration: false,
        },
      );
    }

    // Explore
    if (pathname.startsWith('/v1/explore/capabilities')) {
      return json({
        archiveAvailable: true,
        archiveMonths: ['2026-08', '2026-09', '2026-10'],
        liveContentCounts: { total: memContent.length, infoStream: 0, reddit: 0, x: memContent.filter((c) => c.platform === 'x').length },
        modelsReady: true,
        defaultLimit: 2000,
      });
    }
    if (pathname.startsWith('/v1/explore/preview')) {
      return json({
        pgChannel: { status: 'exact', matchedContentCount: 42 },
        archiveChannel: { status: 'exact', matchedThreads: 1014 },
        parsedQuery: { aliases: [], expandedTerms: [], ambiguityWarnings: [] },
        recommendation: { rationale: '[Design Lab] 本地快照已就绪，可直接运行预览分析。' },
        __lab: { synthetic: true, note: '预览命中量为实验室模拟值' },
      });
    }
    if (pathname.startsWith('/v1/explore/analyze')) {
      if (activeSnapshot) return json(activeSnapshot.response);
      return json({ error: { code: 'no_snapshot', message: 'No active Design Lab snapshot' } }, 404);
    }
    if (pathname.startsWith('/v1/explore/evidence/summary')) {
      return json(syntheticEvidenceSummary());
    }
    if (pathname.startsWith('/v1/explore/evidence')) {
      const body = parseBody();
      const sid = String(body.studyId ?? '');
      const eid = String(body.evidenceId ?? '');
      const found = activeSnapshot?.evidenceByKey?.[`${sid}:${eid}`];
      if (found) return json(found);
      return json(syntheticEvidence(eid));
    }
    if (pathname.startsWith('/v1/explore/studies/')) {
      if (activeSnapshot) return json({ response: activeSnapshot.response });
      return json({ error: { code: 'not_found', message: '研究快照不存在' } }, 404);
    }

    // Stories & Feed
    if (pathname.startsWith('/v1/content/stories/insights')) {
      return json(buildStoryInsights(q));
    }
    if (pathname.startsWith('/v1/content/stories')) {
      return json(buildStories(q));
    }
    if (pathname.startsWith('/v1/content/facets')) {
      const rows = filterContent(memContent, q);
      const group = (key: (r: ContentRow) => string | undefined) => {
        const map = new Map<string, number>();
        for (const row of rows) {
          const value = key(row);
          if (!value) continue;
          map.set(value, (map.get(value) ?? 0) + 1);
        }
        return [...map.entries()].map(([value, count]) => ({ value, count, matchedContentCount: count }));
      };
      return json({
        count: rows.length,
        matchedContentCount: rows.length,
        timeline: [],
        distributions: {
          platforms: group((r) => r.platform).map((g) => ({ platform: g.value, count: g.count, matchedContentCount: g.count })),
          kinds: group((r) => r.kind).map((g) => ({ kind: g.value, count: g.count, matchedContentCount: g.count })),
        },
        coverage: 'stored_sample',
        __lab: { synthetic: false, note: '由真实脱敏内容按当前筛选条件统计' },
      });
    }

    // 内容详情与讨论树 —— 严格对齐 { content } 与 { root, nodes, contextMissing, capped }
    if (pathname.startsWith('/v1/content/')) {
      const id = decodeURIComponent(pathname.split('/')[3] || '');
      const item = memContent.find((c) => c.id === id);
      if (!item) {
        // 不存在的原文必须呈现明确缺失状态，禁止回退到任意一条内容
        return json(
          {
            error: {
              code: 'not_found',
              message: `未找到该原文（id: ${id || '空'}）。它可能已被删除，或不在当前授权范围内。`,
            },
          },
          404,
        );
      }
      if (pathname.endsWith('/thread')) {
        return json({ root: item, nodes: [], contextMissing: true, capped: false });
      }
      return json({ content: item });
    }

    // 内容列表 —— 严格按正式字段检索
    if (pathname === '/v1/content' || pathname === '/v1/content/') {
      const rows = sortContent(filterContent(memContent, q), q.get('sort'));
      const limit = Math.min(100, Math.max(1, Number(q.get('limit') || 20)));
      const cursor = q.get('cursor');
      const offset = cursor ? Number(Buffer.from(cursor, 'base64').toString('utf8')) || 0 : 0;
      const page = rows.slice(offset, offset + limit);
      const nextOffset = offset + limit;
      return json({
        items: page,
        nextCursor: nextOffset < rows.length ? Buffer.from(String(nextOffset), 'utf8').toString('base64') : null,
        // 正式契约中 totalMatching 恒为 null（未知全量），不可伪造精确总数
        totalMatching: null,
        resolvedFilter: resolvedFilterOf(q),
        coverage: 'stored_sample',
        __lab: {
          synthetic: false,
          storedSampleCount: rows.length,
          note: '结果来自真实脱敏内容样本；totalMatching 按正式契约保持未知',
        },
      });
    }

    if (pathname.startsWith('/v1/content/export')) {
      const rows = filterContent(memContent, q);
      return json({ items: rows, total: rows.length, __lab: { synthetic: false } });
    }

    if (pathname.startsWith('/v1/feed/preferences')) {
      return json({ preferences: { hiddenSources: [], preferredLanguages: ['zh', 'en'], view: 'hot' } });
    }
    if (pathname.startsWith('/v1/feed/admin/summary')) {
      return json({ totalEvents: 128, activeUsers: 4, topActions: [] });
    }
    if (pathname.startsWith('/v1/feed/events')) {
      return json({ recorded: true });
    }

    // Projects
    if (pathname.match(/^\/v1\/projects\/[^/]+\/study/)) {
      return json({ study: activeSnapshot?.response ?? null });
    }
    if (pathname.match(/^\/v1\/projects\/[^/]+\/overview/)) {
      const id = decodeURIComponent(pathname.split('/')[3]);
      const project = memProjects.find((p) => p.id === id);
      if (!project) {
        return json({ error: { code: 'not_found', message: '项目不存在或无访问权限' } }, 404);
      }
      return json(projectOverview(project));
    }
    if (pathname.match(/^\/v1\/projects\/[^/]+\/content/)) {
      const id = decodeURIComponent(pathname.split('/')[3]);
      const rows = sortContent(filterContent(contentForProject(id), q), q.get('sort'));
      const limit = Math.min(100, Math.max(1, Number(q.get('limit') || 20)));
      return json({
        items: rows.slice(0, limit),
        nextCursor: null,
        totalMatching: null,
        resolvedFilter: resolvedFilterOf(q),
        coverage: 'stored_sample',
        __lab: { synthetic: false, storedSampleCount: rows.length },
      });
    }
    if (pathname.match(/^\/v1\/projects\/[^/]+$/)) {
      const id = decodeURIComponent(pathname.split('/')[3]);
      if (method === 'DELETE') {
        const idx = memProjects.findIndex((p) => p.id === id);
        if (idx < 0) return json({ error: { code: 'not_found', message: '项目不存在' } }, 404);
        memProjects.splice(idx, 1);
        return json({ deleted: true });
      }
      const proj = memProjects.find((p) => p.id === id);
      if (!proj) return json({ error: { code: 'not_found', message: '项目不存在或无访问权限' } }, 404);
      return json({ project: proj });
    }
    if (pathname.startsWith('/v1/projects')) {
      if (method === 'POST') {
        const body = parseBody();
        const created = {
          id: `lab-proj-${Date.now()}`,
          name: body.name || 'Design Lab 新建研究',
          description: body.description ?? null,
          dataset_mode: body.datasetMode ?? 'batch',
          visibility: 'private',
          origin_kind: 'quick_research',
          research_goal: body.researchGoal ?? null,
          owner_user_id: `lab-${activeRole}`,
          forked_from_project_id: null,
          linked_monitor_id: null,
          filter: body.filter ?? {},
          revision: 1,
          thread_aware: true,
          include_push_in_trends: false,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          source_ids: body.sourceIds ?? [],
          can_edit: true,
          is_shared: false,
          enabled_batch_count: 0,
          total_batch_count: 0,
          data_summary: {
            platforms: [],
            source_labels: [],
            item_count: 0,
            shared_batch_count: 0,
            private_batch_count: 0,
            latest_batch_at: null,
            archive_ref_count: 0,
            report_count: 0,
          },
        };
        memProjects.unshift(created);
        return json({ project: created }, 201);
      }
      // viewer 只能看到自己的项目；guest 已被登录守卫拦截
      const visible = activeRole === 'viewer'
        ? memProjects.filter((p) => p.owner_user_id === 'lab-viewer' || p.is_shared)
        : memProjects;
      return json({ projects: visible });
    }

    // Sources & Jobs
    if (pathname === '/v1/public/sources') {
      return json({ sources: memSources.slice(0, 8) });
    }
    if (pathname.startsWith('/v1/sources/budgets/global')) {
      const scenario = getLabQuotaScenario();
      if (scenario === 'error') {
        return json({ error: { code: 'internal_error', message: 'Lab simulated global budget error' } }, 500);
      }
      if (method === 'PUT') {
        const body = parseBody();
        if (typeof body.dailySocialItemCeiling === 'number') {
          memGlobalBudget.dailySocialItemCeiling = body.dailySocialItemCeiling;
        }
        if (typeof body.autoHydrationEnabled === 'boolean') {
          memGlobalBudget.autoHydrationEnabled = body.autoHydrationEnabled;
        }
        memGlobalBudget.revision += 1;
        memGlobalBudget.updatedAt = new Date().toISOString();
        return json({ ...memGlobalBudget });
      }
      if (scenario === 'zero_cap') {
        return json({ ...memGlobalBudget, dailySocialItemCeiling: 0, socialResourcesToday: 0 });
      }
      if (scenario === 'empty') {
        return json({ ...memGlobalBudget, dailySocialItemCeiling: 0, autoHydrationEnabled: false, socialResourcesToday: undefined });
      }
      return json({ ...memGlobalBudget });
    }
    if (pathname.startsWith('/v1/sources/budgets/')) {
      const provider = decodeURIComponent(pathname.split('/')[4] || '');
      const idx = memProviderBudgets.findIndex((b) => b.provider === provider);
      if (idx < 0) return json({ error: { code: 'not_found', message: 'Provider budget not found' } }, 404);
      if (method === 'PUT') {
        const body = parseBody();
        const prev = memProviderBudgets[idx];
        memProviderBudgets[idx] = {
          ...prev,
          enabled: typeof body.enabled === 'boolean' ? body.enabled : prev.enabled,
          daily_requests: typeof body.dailyRequests === 'number' ? body.dailyRequests : prev.daily_requests,
          monthly_requests: typeof body.monthlyRequests === 'number' ? body.monthlyRequests : prev.monthly_requests,
          daily_resources: typeof body.dailyResources === 'number' ? body.dailyResources : prev.daily_resources,
          monthly_resources: typeof body.monthlyResources === 'number' ? body.monthlyResources : prev.monthly_resources,
          minimum_interval_ms: typeof body.minimumIntervalMs === 'number' ? body.minimumIntervalMs : prev.minimum_interval_ms,
          revision: prev.revision + 1,
        };
        return json({ budget: memProviderBudgets[idx] });
      }
      return json({ budget: memProviderBudgets[idx] });
    }
    if (pathname.startsWith('/v1/sources/budgets')) {
      const scenario = getLabQuotaScenario();
      if (scenario === 'error') {
        return json({ error: { code: 'internal_error', message: 'Lab simulated provider budget failure' } }, 500);
      }
      if (scenario === 'empty') {
        return json({ budgets: [] });
      }
      if (scenario === 'zero_cap') {
        return json({
          budgets: memProviderBudgets.map((b) => ({
            ...b,
            daily_requests: 0,
            monthly_requests: 0,
            daily_resources: 0,
            monthly_resources: 0,
          })),
        });
      }
      if (scenario === 'disabled') {
        return json({
          budgets: memProviderBudgets.map((b) => ({ ...b, enabled: false })),
        });
      }
      return json({ budgets: memProviderBudgets });
    }
    if (pathname.startsWith('/v1/sources/credentials')) {
      return json({
        credentials: [
          { id: 'cred-1', provider: 'reddit', label: 'Lab Placeholder (Redacted)', status: 'active' },
        ],
      });
    }
    if (pathname.match(/^\/v1\/sources\/[^/]+\/(collect|refresh)/)) {
      // 采集动作返回排队中的任务，便于验证「已提交 → 运行中」反馈
      return json({
        job: {
          id: `lab-job-${Date.now()}`,
          status: 'queued',
          requestedAt: new Date().toISOString(),
          collectedCount: 0,
          insertedCount: 0,
          __lab: { synthetic: true },
        },
      });
    }
    if (pathname.startsWith('/v1/sources')) {
      if (method === 'POST') {
        const body = parseBody();
        const created = {
          id: `lab-src-${Date.now()}`,
          platform: typeof body.platform === 'string' ? body.platform : 'rss',
          label: typeof body.label === 'string' && body.label ? body.label : '新建采集源',
          target: body.target ?? { type: 'search', query: '' },
          contentKind: body.contentKind ?? 'article',
          deliveryMode: body.deliveryMode ?? 'pull',
          state: 'active',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          primaryProvider: null,
          fallbackProvider: null,
          tier: typeof body.tier === 'string' ? body.tier : 'T2',
          ownerEntityId: null,
          sourceGroup: null,
          tags: [],
          locale: null,
          fetchPolicy: {},
          health: {
            consecutiveFailures: 0,
            lastError: null,
            lastStatus: 'never',
            lastDurationMs: null,
            lastTruncated: false,
            lastNotModified: false,
            lastFetchedCount: 0,
            lastInsertedCount: 0,
          },
          revision: 1,
          coverage: null,
          schedule: null,
          feedLane: null,
          qualityGrade: null,
          hasHttpCache: false,
          nextDueAt: null,
          lastCheckedAt: null,
          lastSuccessAt: null,
          automaticCollectionBlocked: false,
          usageDomain: body.usageDomain ?? 'research',
        };
        memSources.unshift(created);
        return json({ source: created }, 201);
      }
      return json({ sources: memSources, capabilities: wb.sources?.capabilities ?? {} });
    }
    if (pathname.startsWith('/v1/source-jobs')) {
      return json(buildJobs());
    }

    // Workspace
    if (pathname.startsWith('/v1/workspace/queries')) {
      if (method === 'POST') {
        const body = parseBody();
        const item = {
          id: `lab-q-${Date.now()}`,
          name: body.name || body.query || '未命名查询',
          query: body.query ?? body,
          revision: 1,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        memQueries.unshift(item);
        return json({ query: item }, 201);
      }
      if (method === 'DELETE') {
        const id = decodeURIComponent(pathname.split('/')[4] || '');
        const idx = memQueries.findIndex((item) => item.id === id);
        if (idx < 0) return json({ error: { code: 'not_found', message: '查询不存在' } }, 404);
        memQueries.splice(idx, 1);
        return json({ deleted: true });
      }
      return json({ queries: memQueries });
    }
    if (pathname.startsWith('/v1/workspace/annotations')) {
      return json({ annotations: memAnnotations });
    }
    if (pathname.startsWith('/v1/workspace/assets')) {
      return json({ assets: memAssets, unavailable: 0, hasMore: false, offset: 0, limit: 50 });
    }

    // Quotas & Access
    if (pathname.startsWith('/v1/quotas/plans/')) {
      if (activeRole !== 'owner') return forbidden('PUT /v1/quotas/plans');
      const tier = decodeURIComponent(pathname.split('/')[4] || '');
      const idx = memPlanPolicies.findIndex((p) => p.planTier === tier);
      if (idx < 0) return json({ error: { code: 'not_found', message: 'Plan policy not found' } }, 404);
      if (method === 'PUT') {
        const body = parseBody();
        const prev = memPlanPolicies[idx];
        memPlanPolicies[idx] = {
          ...prev,
          ...body,
          planTier: prev.planTier,
          revision: prev.revision + 1,
        };
        return json({ planPolicy: memPlanPolicies[idx] });
      }
    }
    if (pathname.startsWith('/v1/quotas/users/')) {
      const userId = decodeURIComponent(pathname.split('/')[4] || '');
      const idx = memLabUsers.findIndex((u) => u.id === userId);
      if (idx < 0) return json({ error: { code: 'not_found', message: 'User not found' } }, 404);
      if (method === 'PUT') {
        const body = parseBody();
        memLabUsers[idx] = {
          ...memLabUsers[idx],
          quotaOverride: body === null || Object.keys(body).length === 0 ? null : body,
        };
        return json({ user: memLabUsers[idx] });
      }
    }
    if (pathname.startsWith('/v1/quotas/summary')) {
      const scenario = getLabQuotaScenario();
      if (scenario === 'error') {
        return json({ error: { code: 'internal_error', message: 'Lab simulated quotas summary error' } }, 500);
      }
      const nextMidnight = new Date();
      nextMidnight.setUTCHours(24, 0, 0, 0);
      const currentUser = memLabUsers.find((u) => u.id === `lab-${activeRole}`) ?? memLabUsers[0];
      const basePlan = memPlanPolicies.find((p) => p.planTier === (currentUser?.planTier ?? 'free')) ?? memPlanPolicies[0];
      const override = currentUser?.quotaOverride ?? null;
      const mergedPolicy: Record<string, unknown> = {
        ...basePlan,
        ...(override ?? {}),
        planTier: currentUser?.planTier ?? 'free',
        hasOverride: Boolean(override && Object.keys(override).length > 0),
      };
      if (scenario === 'unlimited') {
        mergedPolicy.dailyRequests = null;
        mergedPolicy.dailyResources = null;
      } else if (scenario === 'zero_cap') {
        mergedPolicy.dailyRequests = 0;
        mergedPolicy.dailyResources = 0;
      } else if (scenario === 'disabled') {
        mergedPolicy.manualCollectEnabled = false;
      }
      const caps = Array.isArray(wb.sources?.capabilities) ? wb.sources.capabilities : [];
      const providerAvailability = caps.map((c) => {
        const b = memProviderBudgets.find((row) => row.provider === c.provider);
        return {
          provider: c.provider,
          platform: c.platform,
          enabled: scenario === 'disabled' ? false : Boolean(c.enabled),
          planAllowed: Array.isArray(mergedPolicy.allowedProviders) ? mergedPolicy.allowedProviders.includes(c.provider) : true,
          budgetEnabled: scenario === 'disabled' ? false : Boolean(b?.enabled ?? true),
        };
      });
      return json({
        scope: canWrite() ? 'admin' : 'personal',
        bypassPlanLimits: canWrite(),
        effectiveCapabilities: {
          bypassPlanLimits: canWrite(),
          canManageSources: canWrite(),
          canManageBudgets: canWrite(),
          canManageUserOverrides: canWrite(),
          canManagePlanPolicies: activeRole === 'owner',
          canManageMembers: canWrite(),
          canInviteAdmins: activeRole === 'owner',
          canChangeUserPlans: activeRole === 'owner',
        },
        resetsAtUtc: nextMidnight.toISOString(),
        effectivePolicy: mergedPolicy,
        myUsage: {
          requestsReserved: currentUser?.todayUsage.requestsReserved ?? 0,
          requestsExecuted: currentUser?.todayUsage.requestsExecuted ?? 0,
          resourcesReserved: currentUser?.todayUsage.resourcesReserved ?? 0,
          byProvider: [
            { provider: 'kaix', requests_reserved: currentUser?.todayUsage.requestsReserved ?? 0, requests_executed: currentUser?.todayUsage.requestsExecuted ?? 0, resources_reserved: currentUser?.todayUsage.resourcesReserved ?? 0 },
          ],
        },
        providerAvailability,
        ...(canWrite() ? { planPolicies: memPlanPolicies, users: memLabUsers } : {}),
      });
    }
    if (pathname.startsWith('/v1/access/keys')) {
      // 形状对齐正式 MachineKeyDto：前端读取 id / label / scopes /
      // allowed_source_ids / expires_at，缺字段会导致密钥面板崩溃。
      return json({
        keys: [
          {
            id: 'key-lab-1',
            label: 'Design Lab Machine Key (Masked)',
            prefix: 'sl_lab_****',
            scopes: ['read'],
            allowed_source_ids: null,
            created_at: '2026-11-01T00:00:00Z',
            expires_at: '2027-11-01T00:00:00Z',
          },
          {
            id: 'key-lab-2',
            label: 'Design Lab 写入密钥（已遮蔽）',
            prefix: 'sl_lab_****',
            scopes: ['read', 'ingest'],
            allowed_source_ids: [memSources[0]?.id ?? 'lab-source'],
            created_at: '2026-10-15T00:00:00Z',
            expires_at: '2027-04-15T00:00:00Z',
          },
        ],
      });
    }
    if (pathname.startsWith('/v1/access/users/')) {
      const userId = decodeURIComponent(pathname.split('/')[4] || '');
      const idx = memLabUsers.findIndex((u) => u.id === userId);
      if (idx < 0) return json({ error: { code: 'not_found', message: 'User not found' } }, 404);
      if (method === 'PATCH') {
        const body = parseBody();
        if ((body.role || body.planTier) && activeRole !== 'owner') return forbidden('PATCH /v1/access/users');
        memLabUsers[idx] = { ...memLabUsers[idx], ...body };
        return json({ user: memLabUsers[idx] });
      }
    }
    if (pathname.startsWith('/v1/access/users')) {
      // 只有 owner/admin 能看到成员列表；viewer 看到自己
      const users = canWrite() ? memLabUsers : memLabUsers.filter((u) => u.id === `lab-${activeRole}`);
      return json({ users });
    }
    if (pathname.startsWith('/v1/access/invites')) return json({ invites: [] });
    if (pathname.startsWith('/v1/access/audit')) return json({ events: [] });

    // AI Ops & Queue
    if (pathname.startsWith('/v1/admin/ai/ops/summary')) {
      return json({
        windowDays: 7,
        shadowMode: true,
        schedulerConfigured: true,
        collectionWorker: { state: 'idle', lastHeartbeatAt: new Date().toISOString(), heartbeatFresh: true },
        llmBudget: { dailyLimit: 100000, reservedToday: 0 },
        sourceNetworkingConfigured: true,
        llmConfigured: false,
        aaKeyConfigured: false,
        aaPublicRedistribution: false,
        metrics: { autoPublished: 12, shadowPassed: 8, shadowRejected: 1, lowValueArchived: 4, rolledBack: 0 },
        openAlerts: [],
        recentRuns: [],
        vendors: [
          { id: 'v1', slug: 'openai', name: 'OpenAI', autoPublishEnabled: true, officialDomains: ['openai.com'] },
        ],
      });
    }
    if (pathname.startsWith('/v1/admin/ai/ops/audit')) return json({ items: [] });
    if (pathname.startsWith('/v1/admin/ai/')) return json({ items: [] });
    if (pathname.startsWith('/v1/ai/')) return json({ items: [], configured: false });
    if (pathname === '/v1/feed/admin/summary') {
      return json({
        preferencesUsers: 4,
        seenTotal: 1280,
        seenStale14d: 140,
        affinityRows: 38,
        eventsLast7d: 96,
        staleEvents30d: 12,
        activeFeedLanes: { ai: 3, tech: 4, ecommerce: 2 },
        eventBreakdown: [
          { eventType: 'open', count7d: 58 },
          { eventType: 'bookmark', count7d: 24 },
          { eventType: 'dismiss', count7d: 14 },
        ],
      });
    }
    if (pathname === '/v1/feed/admin/prune' && method === 'POST') {
      return json({ deletedSeen: 140, deletedEvents: 12 });
    }
    if (pathname === '/v1/intelligence/admin/ops-summary') {
      return json({
        automation: {
          socialResourcesReservedToday: memGlobalBudget.socialResourcesToday,
          dailySocialItemCeiling: memGlobalBudget.dailySocialItemCeiling,
          autoHydrationEnabled: memGlobalBudget.autoHydrationEnabled,
          hydrateQueuedOrRunning: 1,
          hydrateSucceededToday: 8,
          hydrateFailedToday: 0,
          scheduledJobsToday: 4,
        },
        rollups: {
          totalBuckets: 48,
          distinctMonitors: memOpsMonitors.length,
          buckets6h: 32,
          buckets1d: 16,
          latestUpdatedAt: new Date().toISOString(),
        },
        monitors: memOpsMonitors,
      });
    }
    if (pathname.match(/^\/v1\/intelligence\/admin\/monitors\/[^/]+\/reconcile$/) && method === 'POST') {
      const id = decodeURIComponent(pathname.split('/')[5] || '');
      const body = parseBody();
      const idx = memOpsMonitors.findIndex((m) => m.id === id);
      if (idx >= 0) {
        if (body.action === 'pause') {
          memOpsMonitors[idx] = { ...memOpsMonitors[idx], enabled: false, pausedReason: 'Paused by admin', revision: memOpsMonitors[idx].revision + 1 };
        } else if (body.action === 'resume') {
          memOpsMonitors[idx] = { ...memOpsMonitors[idx], enabled: true, pausedReason: null, revision: memOpsMonitors[idx].revision + 1 };
        }
      }
      return json({ updatedBuckets: 12 });
    }
    if (pathname.startsWith('/v1/intelligence/')) return json({ monitors: [], sources: [] });

    // Reports：本轮保护范围，仅保留导航入口与空列表占位
    if (pathname.startsWith('/v1/reports')) {
      return json({
        reports: [],
        runs: [],
        drafts: [],
        schedules: [],
        __lab: { synthetic: false, note: '报告生成/进度/阅读按本轮边界不在沙盒中模拟' },
      });
    }

    // 其余 /v1/ 路径一律明确暴露为未实现，不再静默返回 {}
    if (pathname.startsWith('/v1/')) {
      return notImplemented(pathname);
    }

    return origFetch(input, init);
  };
}
