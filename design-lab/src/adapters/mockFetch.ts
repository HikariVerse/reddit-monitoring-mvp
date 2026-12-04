import type { ExploreAnalyzeResponse } from '../../packages/contracts/src/explore';

export interface LabSnapshotEntry {
  id: string;
  label: string;
  kind: 'real' | 'simulated';
  description: string;
  response: ExploreAnalyzeResponse;
  evidenceByKey: Record<string, unknown>;
}

let activeSnapshot: LabSnapshotEntry | null = null;
let installed = false;

export function setActiveLabSnapshot(entry: LabSnapshotEntry) {
  activeSnapshot = entry;
}

export function installLabFetchInterceptor() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  const origFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const url = rawUrl.replace(/^https?:\/\/[^/]+/, '');
    const apiPath = url.replace(/^\/api/, '');

    const json = (data: unknown, status = 200) =>
      new Response(JSON.stringify(data), {
        status,
        headers: { 'content-type': 'application/json' },
      });

    if (apiPath.startsWith('/v1/explore/capabilities')) {
      return json({
        archiveAvailable: true,
        archiveMonths: ['2026-08', '2026-09', '2026-10'],
        liveContentCounts: {
          total: 388,
          infoStream: 95,
          reddit: 120,
          x: 293,
        },
        modelsReady: true,
        defaultLimit: 2000,
      });
    }

    if (apiPath.startsWith('/v1/projects')) {
      return json({ projects: [{ id: 'lab-proj-1', name: 'Design Lab 示例研究项目' }] });
    }

    if (apiPath.startsWith('/v1/workspace/queries')) {
      return json({ queries: [], saved: true });
    }

    if (apiPath.startsWith('/v1/explore/analyze')) {
      if (activeSnapshot) {
        return json(activeSnapshot.response);
      }
      return json({ error: { code: 'no_snapshot', message: 'No active Design Lab snapshot' } }, 404);
    }

    if (apiPath.startsWith('/v1/explore/evidence/summary')) {
      return json({
        state: 'ready',
        sampled: 2,
        points: [
          { kind: 'viewpoint', text: '[Design Lab 离线归纳示例] 样本主要聚焦于核心功能稳定性与性价比讨论。', sources: [1, 2] },
        ],
        sources: [],
      });
    }

    if (apiPath.startsWith('/v1/explore/evidence')) {
      let sid = '';
      let eid = '';
      try {
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        sid = String(body.studyId ?? '');
        eid = String(body.evidenceId ?? '');
      } catch {
        // ignore
      }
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
      const m = apiPath.match(/^\/v1\/explore\/studies\/([^/]+)\/evidence\/([^/?]+)/);
      if (m) {
        const sid = decodeURIComponent(m[1]);
        const eid = decodeURIComponent(m[2]);
        const found = activeSnapshot?.evidenceByKey?.[`${sid}:${eid}`];
        if (found) return json(found);
        return json({
          total: 2,
          offset: 0,
          limit: 10,
          reason: 'Design Lab 本地快照证据示例',
          items: [
            {
              document_id: `lab-doc-${eid}-1`,
              source_id: 'reddit',
              platform: 'reddit',
              group: 'r/DesignLabSample',
              kind: 'post',
              title: `证据 ${eid} · 离线本地摘录示例 1`,
              body: '这是一条来自 Design Lab 本地快照的离线证据摘录，用于验证证据抽屉的阅读、上下文展开与排版效果。',
              published_at: '2026-10-15T12:00:00Z',
              matched_terms: ['sample'],
              evidence_reasons: ['命中核心指标'],
            },
            {
              document_id: `lab-doc-${eid}-2`,
              source_id: 'reddit',
              platform: 'reddit',
              group: 'r/DesignLabSample',
              kind: 'comment',
              title: `证据 ${eid} · 离线本地摘录示例 2`,
              body: '用于测试多条原文卡片在抽屉中的间距、高亮关键词与来源详情折叠交互。',
              published_at: '2026-10-14T08:30:00Z',
              matched_terms: ['design'],
              evidence_reasons: ['代表性讨论'],
            },
          ],
        });
      }
      if (activeSnapshot) {
        return json({ response: activeSnapshot.response });
      }
    }

    if (apiPath.startsWith('/v1/')) {
      return json({});
    }

    return origFetch(input, init);
  };
}
