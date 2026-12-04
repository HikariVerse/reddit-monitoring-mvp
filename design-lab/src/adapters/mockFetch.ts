import type { ExploreAnalyzeResponse } from '../../packages/contracts/src/explore';
import workbenchSnapshot from '../data/snapshots/workbench-snapshot.json';

export type LabRole = 'owner' | 'admin' | 'viewer' | 'guest';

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

// In-memory mutable state cloned from real sanitized snapshot
const wb = workbenchSnapshot as Record<string, any>;
const memProjects: any[] = Array.isArray(wb.projects?.projects) ? [...wb.projects.projects] : [];
const memSources: any[] = Array.isArray(wb.sources?.sources) ? [...wb.sources.sources] : [];
const memContent: any[] = Array.isArray(wb.contentList?.items) ? [...wb.contentList.items] : [];
const memQueries: any[] = Array.isArray(wb.queries?.queries) ? [...wb.queries.queries] : [];
const memAnnotations: any[] = Array.isArray(wb.annotations?.annotations) ? [...wb.annotations.annotations] : [];
const memAssets: any[] = Array.isArray(wb.assets?.assets) ? [...wb.assets.assets] : [];

// Synthesize story items from real content if stories list is empty
const memStories: any[] =
  Array.isArray(wb.stories?.stories) && wb.stories.stories.length > 0
    ? wb.stories.stories
    : memContent.slice(0, 12).map((item, idx) => ({
        storyKey: `lab-story-${idx + 1}`,
        excerpt: (item.body || item.title || '').slice(0, 180),
        sourceCount: 1 + (idx % 3),
        badges: [],
        related: [],
        sources: [{ id: item.source_id || 'reddit', label: item.source_label || 'Reddit', url: item.url || 'https://example.com' }],
        representative: {
          id: item.id || `doc-${idx + 1}`,
          title: item.title || `热点话题 ${idx + 1}`,
          url: item.url || 'https://example.com',
          author: typeof item.author === 'object' && item.author
            ? String((item.author as any).displayName || (item.author as any).handle || 'lab_author')
            : String(item.author || 'lab_author'),
          sourceLabel: item.source_label || item.source_group || 'Reddit',
          tier: item.tier || 'T1',
          publishedAt: item.published_at || new Date().toISOString(),
          discoveredAt: item.discovered_at || item.published_at || new Date().toISOString(),
          thumbnail: null,
          platform: item.platform || 'reddit',
        },
      }));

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
    mfaVerified: true,
    emailVerified: true,
  };
  return { authenticated: true, user: actor, actor };
}

export function installLabFetchInterceptor() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  const origFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const url = rawUrl.replace(/^https?:\/\/[^/]+/, '');
    const apiPath = url.replace(/^\/api/, '');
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

    if (apiPath === '/healthz' || apiPath === '/readyz') {
      return json({ ok: true, mode: 'design-lab' });
    }

    // Auth & Session (check /v1/auth/sessions before /v1/auth/session)
    if (apiPath.startsWith('/v1/auth/sessions')) {
      const now = new Date().toISOString();
      const exp = new Date(Date.now() + 86_400_000).toISOString();
      return json({
        sessions: [{ id: 'lab-sess-1', current: true, userAgent: 'Design Lab Browser', createdAt: now, lastSeenAt: now, expiresAt: exp }],
      });
    }
    if (apiPath.startsWith('/v1/auth/session')) {
      return json(getActorPayload());
    }
    if (apiPath.startsWith('/v1/auth/login')) {
      activeRole = 'owner';
      return json(getActorPayload());
    }
    if (apiPath.startsWith('/v1/auth/logout')) {
      activeRole = 'guest';
      return json({ ok: true });
    }
    if (apiPath.startsWith('/v1/auth/mfa/')) {
      return json({ verified: true, codes: ['LAB-1111', 'LAB-2222'] });
    }

    // Capabilities
    if (apiPath === '/v1/capabilities') {
      return json(
        wb.capabilities ?? {
          archiveAvailable: true,
          archiveMonths: ['2026-08', '2026-09', '2026-10'],
          liveContentCounts: { total: memContent.length, infoStream: 95, reddit: 120, x: 293 },
          modelsReady: true,
        },
      );
    }

    // Explore
    if (apiPath.startsWith('/v1/explore/capabilities')) {
      return json({
        archiveAvailable: true,
        archiveMonths: ['2026-08', '2026-09', '2026-10'],
        liveContentCounts: { total: 388, infoStream: 95, reddit: 120, x: 293 },
        modelsReady: true,
        defaultLimit: 2000,
      });
    }
    if (apiPath.startsWith('/v1/explore/preview')) {
      return json({
        pgChannel: { status: 'exact', matchedContentCount: 42 },
        archiveChannel: { status: 'exact', matchedThreads: 1014 },
        parsedQuery: { aliases: [], expandedTerms: [], ambiguityWarnings: [] },
        recommendation: { rationale: '[Design Lab] 本地快照已就绪，可直接运行预览分析。' },
      });
    }
    if (apiPath.startsWith('/v1/explore/analyze')) {
      if (activeSnapshot) return json(activeSnapshot.response);
      return json({ error: { code: 'no_snapshot', message: 'No active Design Lab snapshot' } }, 404);
    }
    if (apiPath.startsWith('/v1/explore/evidence/summary')) {
      return json({
        state: 'ready',
        sampled: 2,
        points: [{ kind: 'viewpoint', text: '[Design Lab 离线归纳] 讨论主要围绕核心体验与性价比展开。', sources: [1, 2] }],
        sources: [],
      });
    }
    if (apiPath.startsWith('/v1/explore/evidence')) {
      const body = parseBody();
      const sid = String(body.studyId ?? '');
      const eid = String(body.evidenceId ?? '');
      const found = activeSnapshot?.evidenceByKey?.[`${sid}:${eid}`];
      if (found) return json(found);
      return json({
        total: 2,
        offset: 0,
        limit: 20,
        reason: 'Design Lab 本地快照证据示例',
        items: [
          {
            document_id: `lab-doc-${eid}-1`,
            source_id: 'reddit',
            source_type: 'reddit_archive',
            platform: 'reddit',
            group: 'r/DesignLabSample',
            kind: 'post',
            title: `证据 ${eid || 'E1'} · 离线本地摘录示例 1`,
            body: '这是一条来自 Design Lab 本地快照的离线证据摘录，用于验证证据抽屉的阅读、上下文展开与排版效果。',
            published_at: '2026-10-15T12:00:00Z',
            matched_terms: ['sample'],
            evidence_reasons: ['命中核心指标'],
          },
          {
            document_id: `lab-doc-${eid}-2`,
            source_id: 'reddit',
            source_type: 'reddit_archive',
            platform: 'reddit',
            group: 'r/DesignLabSample',
            kind: 'comment',
            title: `证据 ${eid || 'E1'} · 离线本地摘录示例 2`,
            body: '用于测试多条原文卡片在抽屉中的间距、高亮关键词与来源详情折叠交互。',
            published_at: '2026-10-14T08:30:00Z',
            matched_terms: ['design'],
            evidence_reasons: ['代表性讨论'],
          },
        ],
      });
    }
    if (apiPath.startsWith('/v1/explore/studies/')) {
      if (activeSnapshot) return json({ response: activeSnapshot.response });
    }

    // Stories & Feed
    if (apiPath.startsWith('/v1/content/stories/insights')) {
      return json(
        wb.storiesInsights ?? {
          topics: [
            { label: 'AI Coding Agents', count: 14, delta: 0.32 },
            { label: 'Open-ear Audio', count: 9, delta: 0.18 },
            { label: 'Portable Power', count: 7, delta: 0.11 },
          ],
          channelInsights: [],
        },
      );
    }
    if (apiPath.startsWith('/v1/content/stories')) {
      return json({ items: memStories, totalCount: memStories.length, nextCursor: null, hasMore: false });
    }
    if (apiPath.startsWith('/v1/content/facets')) {
      return json({
        sourceGroups: [{ value: 'reddit', count: 12 }, { value: 'news', count: 8 }, { value: 'x', count: 5 }],
        tiers: [{ value: 'T1', count: 15 }, { value: 'T2', count: 10 }],
        languages: [{ value: 'en', count: 18 }, { value: 'zh', count: 7 }],
        sources: memSources.slice(0, 6).map((s) => ({ id: s.id, name: s.name, count: 4 })),
      });
    }
    if (apiPath.startsWith('/v1/content/')) {
      const id = decodeURIComponent(apiPath.split('/')[3] || '');
      const item = memContent.find((c) => c.id === id) ?? memContent[0];
      if (apiPath.endsWith('/thread')) {
        return json({ root: item, comments: [], totalComments: 0 });
      }
      return json({ item });
    }
    if (apiPath.startsWith('/v1/content')) {
      const qMatch = apiPath.match(/[?&]q=([^&]+)/);
      const q = qMatch ? decodeURIComponent(qMatch[1]).toLowerCase() : '';
      const filtered = q
        ? memContent.filter((c) => `${c.title ?? ''} ${c.body ?? ''}`.toLowerCase().includes(q))
        : memContent;
      return json({ items: filtered, total: filtered.length, hasMore: false });
    }
    if (apiPath.startsWith('/v1/feed/preferences')) {
      return json({ preferences: { hiddenSources: [], preferredLanguages: ['zh', 'en'], view: 'hot' } });
    }
    if (apiPath.startsWith('/v1/feed/admin/summary')) {
      return json({ totalEvents: 128, activeUsers: 4, topActions: [] });
    }
    if (apiPath.startsWith('/v1/feed/events')) {
      return json({ recorded: true });
    }

    // Projects & Shared Study Workbench
    if (apiPath.match(/^\/v1\/projects\/[^/]+\/study/)) {
      return json({ study: activeSnapshot?.response ?? null });
    }
    if (apiPath.match(/^\/v1\/projects\/[^/]+\/overview/)) {
      return json(wb.firstProjectOverview ?? { counts: { total: 100, posts: 80, comments: 20 }, sources: [] });
    }
    if (apiPath.match(/^\/v1\/projects\/[^/]+\/content/)) {
      return json({ items: memContent, total: memContent.length, hasMore: false });
    }
    if (apiPath.match(/^\/v1\/projects\/[^/]+$/)) {
      const id = decodeURIComponent(apiPath.split('/')[3]);
      if (method === 'DELETE') {
        const idx = memProjects.findIndex((p) => p.id === id);
        if (idx >= 0) memProjects.splice(idx, 1);
        return json({ deleted: true });
      }
      const proj = memProjects.find((p) => p.id === id) ?? memProjects[0];
      return json({ project: proj });
    }
    if (apiPath.startsWith('/v1/projects')) {
      if (method === 'POST') {
        const body = parseBody();
        const created = {
          id: `lab-proj-${Date.now()}`,
          name: body.name || 'Design Lab 新建研究',
          keywords: body.keywords || ['sample'],
          status: 'active',
          createdAt: new Date().toISOString(),
          sampleCount: 100,
        };
        memProjects.unshift(created);
        return json({ project: created }, 201);
      }
      return json({ projects: memProjects });
    }

    // Sources & Jobs
    if (apiPath === '/v1/public/sources') {
      return json({ sources: memSources.slice(0, 8) });
    }
    if (apiPath.startsWith('/v1/sources/budgets/global')) {
      return json({ dailyLimit: 50000, usedToday: 1240, updatedAt: new Date().toISOString() });
    }
    if (apiPath.startsWith('/v1/sources/budgets')) {
      return json({ providers: [], budgets: [] });
    }
    if (apiPath.startsWith('/v1/sources/credentials')) {
      return json({ credentials: [{ id: 'cred-1', provider: 'reddit', label: 'Lab Placeholder (Redacted)', status: 'active' }] });
    }
    if (apiPath.match(/^\/v1\/sources\/[^/]+\/(collect|refresh)/)) {
      return json({ job: { id: `lab-job-${Date.now()}`, status: 'completed', collectedCount: 12 } });
    }
    if (apiPath.startsWith('/v1/sources')) {
      if (method === 'POST') {
        const body = parseBody();
        const created = { id: `lab-src-${Date.now()}`, name: body.name || '新建采集源', type: body.type || 'rss', enabled: true };
        memSources.unshift(created);
        return json({ source: created }, 201);
      }
      return json({ sources: memSources });
    }
    if (apiPath.startsWith('/v1/source-jobs')) {
      return json({ jobs: [] });
    }

    // Workspace (Queries, Annotations, Assets)
    if (apiPath.startsWith('/v1/workspace/queries')) {
      if (method === 'POST') {
        const body = parseBody();
        const item = { id: `lab-q-${Date.now()}`, name: body.query || '未命名查询', query: body, createdAt: new Date().toISOString() };
        memQueries.unshift(item);
        return json({ query: item }, 201);
      }
      if (method === 'DELETE') {
        const id = decodeURIComponent(apiPath.split('/')[4] || '');
        const idx = memQueries.findIndex((q) => q.id === id);
        if (idx >= 0) memQueries.splice(idx, 1);
        return json({ deleted: true });
      }
      return json({ queries: memQueries });
    }
    if (apiPath.startsWith('/v1/workspace/annotations')) {
      return json({ annotations: memAnnotations });
    }
    if (apiPath.startsWith('/v1/workspace/assets')) {
      return json({ assets: memAssets, unavailable: 0, hasMore: false });
    }

    // Quotas, Access, Settings
    if (apiPath.startsWith('/v1/quotas/summary')) {
      return json({
        effectivePolicy: {
          manualCollectEnabled: true,
          allowedProviders: ['reddit', 'x', 'rss', 'web'],
          allowedSourceIds: null,
          dailyRequests: 100,
          dailyResources: 20500,
          maxBatchLimit: 2000,
          maxCommentsPerPost: 100,
          maxProjects: 100,
          maxLookbackDays: 90,
          allowProviderChoice: true,
        },
        myUsage: {
          requestsReserved: 3,
          requestsExecuted: 3,
          resourcesReserved: 120,
          resourcesExecuted: 120,
        },
        users: [],
        policies: [],
      });
    }
    if (apiPath.startsWith('/v1/access/keys')) {
      return json({ keys: [{ id: 'key-lab-1', name: 'Design Lab Machine Key (Masked)', prefix: 'sl_lab_****', scopes: ['read'], createdAt: '2026-11-01T00:00:00Z' }] });
    }
    if (apiPath.startsWith('/v1/access/users')) {
      return json({
        users: [
          {
            id: 'lab-owner',
            email: 'owner@siftline.local',
            role: 'owner',
            planTier: 'pro',
            mfaEnabled: true,
            quotaOverride: null,
            todayUsage: { requestsReserved: 3, requestsExecuted: 3, resourcesReserved: 120, resourcesExecuted: 120 },
          },
        ],
      });
    }
    if (apiPath.startsWith('/v1/access/invites')) {
      return json({ invites: [] });
    }
    if (apiPath.startsWith('/v1/access/audit')) {
      return json({ events: [] });
    }

    // AI Ops & Queue
    if (apiPath.startsWith('/v1/admin/ai/ops/summary')) {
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
        vendors: [{ id: 'v1', slug: 'openai', name: 'OpenAI', autoPublishEnabled: true, officialDomains: ['openai.com'] }],
      });
    }
    if (apiPath.startsWith('/v1/admin/ai/ops/audit')) {
      return json({ items: [] });
    }
    if (apiPath.startsWith('/v1/admin/ai/')) {
      return json({ items: [] });
    }
    if (apiPath.startsWith('/v1/ai/')) {
      return json({ items: [], configured: false });
    }
    if (apiPath.startsWith('/v1/intelligence/')) {
      return json({ monitors: [], sources: [] });
    }

    // Reports (Skipped per scope — keep empty placeholder without errors)
    if (apiPath.startsWith('/v1/reports')) {
      return json({ reports: [], runs: [], drafts: [], schedules: [] });
    }

    if (apiPath.startsWith('/v1/')) {
      return json({});
    }

    return origFetch(input, init);
  };
}
