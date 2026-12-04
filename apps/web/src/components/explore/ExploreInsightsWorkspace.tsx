import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, ChevronDown, ChevronUp, CircleAlert as AlertCircle, Database, FileText, FolderPlus, Info, Layers, Lightbulb, Lock, Search, Sparkles, Tag, Unlock } from 'lucide-react';
import '../../styles/explore.css';
import type {
  ExploreAnalyzeRequest,
  ExploreAnalyzeResponse,
  ExploreCapabilitiesResponse,
  ExploreGroupBy,
  ExploreGuidedStep,
  ExplorePanelId,
  ExplorePanelResult,
  ExploreProfile,
  ExploreSourceMode,
  SavedResearchQuery,
} from '../../../../../packages/contracts/src/explore';
import { resolveSavedResearchWindow } from '../../../../../packages/contracts/src/explore';
import { liveFetch } from '@/api/client';
import { reportsApi, type ResourceDiscoveryResponse } from '@/api/reports';
import type { ResearchRetrievalPlan } from '../../../../../packages/contracts/src/retrieval';
import { ResearchTermEditor } from '../research/ResearchTermEditor';
import { useProjectsQuery } from '@/api/hooks';
import { useI18n } from '@/i18n/translations';
import { AdaptiveLayerLayout } from '../research/AdaptivePanelLayout';
import { resolvePanelGroup, usePanelPreferences } from '../research/panelRegistry';
import { Alert } from '../ui/alert';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent } from '../ui/card';
import { Collapsible, CollapsibleTrigger } from '../ui/collapsible';
import { Input } from '../ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { PageHeader } from '../ui/page-layout';
import { Select } from '../ui/select';
import { ExploreCapabilityPreview } from './ExploreCapabilityPreview';
import { ExploreControlPanel } from './ExploreControlPanel';
import { ExploreEvidenceModal } from './ExploreEvidenceModal';
import { ExplorePanelCard } from './ExplorePanelCard';
import { ExploreProgressPanel } from './ExploreProgressPanel';
import { ExploreResearchSummary, type FindingStat } from './ExploreResearchSummary';
import { buildExplorePanelRules, EXPLORE_SCENARIO_LIST, GUIDED_TOPIC, type ExploreTopicId } from './explorePanelMeta';
import { EXPLORE_PLATFORMS, EXPLORE_SOURCE_OPTIONS, formatExploreError, type ExploreResearchPlatform } from './exploreSources';

function createRunId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '');
  }
  return `run_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function ExploreInsightsWorkspace({
  initialProjectId,
  initialArchiveRefId,
  initialStudyId,
  initialEvidenceId,
  initialEvidenceOffset,
  initialIntersections,
  savedProjectStudy,
  initialRequest: suppliedRequest,
  initialQuery,
  initialSavedQuery,
  initialPlatforms,
  returnTo,
  onNavigate,
}: {
  initialProjectId?: string;
  initialArchiveRefId?: string;
  initialStudyId?: string;
  initialEvidenceId?: string;
  initialEvidenceOffset?: number;
  initialIntersections?: string[];
  savedProjectStudy?: ExploreAnalyzeResponse;
  initialRequest?: ExploreAnalyzeRequest;
  initialQuery?: string;
  initialSavedQuery?: SavedResearchQuery;
  initialPlatforms?: ExploreResearchPlatform[];
  returnTo?: string;
  onNavigate?: (path: string) => void;
}) {
  const initialRequest = suppliedRequest ?? initialSavedQuery?.request;
  const savedWindow = initialSavedQuery ? resolveSavedResearchWindow(initialSavedQuery) : undefined;
  const [queryWindowMode, setQueryWindowMode] = useState<'fixed' | 'relative'>(initialSavedQuery?.timeWindow?.mode ?? 'fixed');
  const [queryRelativeDays, setQueryRelativeDays] = useState(initialSavedQuery?.timeWindow?.mode === 'relative' ? initialSavedQuery.timeWindow.days : 30);
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const projectsQuery = useProjectsQuery(true);
  const capabilitiesQuery = useQuery({
    queryKey: ['explore-capabilities'],
    queryFn: ({ signal }) => liveFetch<ExploreCapabilitiesResponse>('/explore/capabilities', { signal }),
    retry: false,
  });

  const cap = capabilitiesQuery.data;
  const projects = useMemo(() => projectsQuery.data?.projects ?? [], [projectsQuery.data?.projects]);
  const hasOriginProject = Boolean(initialProjectId);
  const [inheritProjectScope, setInheritProjectScope] = useState(hasOriginProject && (!initialRequest || initialRequest.sourceMode === 'project_content' || Boolean(initialRequest.archiveRefId)));
  const [editResearch, setEditResearch] = useState(false);
  const defaultSourceMode: ExploreSourceMode =
    hasOriginProject && inheritProjectScope
      ? initialArchiveRefId
        ? 'archive'
        : 'project_content'
      : 'platforms';

  const [queryText, setQueryText] = useState(initialSavedQuery?.query ?? initialQuery ?? savedProjectStudy?.query ?? '');
  const [purpose, setPurpose] = useState(initialSavedQuery?.purpose ?? initialRequest?.purpose ?? '');
  const [retrievalWidth, setRetrievalWidth] = useState<'exact' | 'balanced' | 'broad'>(initialRequest?.retrievalWidth ?? 'balanced');
  const [useModelTerms, setUseModelTerms] = useState(initialRequest?.useModelTerms ?? true);
  const [retrievalPlan, setRetrievalPlan] = useState<ResearchRetrievalPlan | undefined>(initialRequest?.retrievalPlan);
  const [preview, setPreview] = useState<{ signature: string; value: ResourceDiscoveryResponse }>();
  const prepareReport = useMutation({
    mutationFn: async () => {
      const request = buildResearchRequest();
      return reportsApi.upsertDraft({ template: 'commerce', title: request.query.slice(0, 160), input: {
        topic: request.query, focus: request.purpose ?? '', platforms: request.platforms, fromDate, toDate,
        subredditsText, profile: request.profile, sampleLimit: request.limit, retrievalWidth: request.retrievalWidth,
        useModelTerms: request.useModelTerms, retrievalPlan: request.retrievalPlan,
        sourceIds: request.sourceIds, batchIds: request.batchIds, archiveRefId: request.archiveRefId,
        includeComments: request.includeComments, supplementalMaterial: request.supplementalMaterial,
        groupBy: request.groupBy, accelMode: request.accelMode, useV2Sentiment: request.useV2Sentiment,
      }, projectId: request.projectId ?? null, plan: { primarySource: 'platforms' } });
    },
    onSuccess: ({ draft }) => onNavigate?.(`/reports/new?draftId=${encodeURIComponent(draft.id)}`),
  });
  const previewMutation = useMutation({
    mutationFn: async () => {
      const request = buildResearchRequest();
      const value = await reportsApi.discoverResources({ topic: request.query, question: request.purpose,
        retrievalPlan: request.retrievalPlan, retrievalWidth: request.retrievalWidth, useModelTerms: request.useModelTerms,
        sourceIds: request.sourceIds, batchIds: request.batchIds, projectId: request.projectId, archiveRefId: request.archiveRefId,
        platforms: request.platforms, from: request.from, to: request.to, subreddits: request.subreddits, includeSamples: true });
      return { signature: JSON.stringify(request), value };
    },
    onSuccess: setPreview,
  });
  const [sourceMode, setSourceMode] = useState<ExploreSourceMode | null>(
    initialRequest?.sourceMode ?? (hasOriginProject ? (initialArchiveRefId ? 'archive' : 'project_content') : null),
  );
  const [platforms, setPlatforms] = useState<ExploreResearchPlatform[]>(() =>
    initialSavedQuery?.platforms ?? savedProjectStudy?.platformStudies?.map(({ platform }) => platform) ?? initialPlatforms ?? ['web', 'reddit', 'x']);
  const [activePlatform, setActivePlatform] = useState<ExploreResearchPlatform | 'compare' | null>(null);
  const [projectId, setProjectId] = useState(initialProjectId ?? '');
  const [archiveRefId, setArchiveRefId] = useState(initialArchiveRefId ?? '');
  const [subredditsText, setSubredditsText] = useState(initialRequest?.subreddits?.join(', ') ?? '');
  const [fromDate, setFromDate] = useState(savedWindow?.fromDate ?? initialRequest?.from?.slice(0, 10) ?? '');
  const [toDate, setToDate] = useState(savedWindow?.toDate ?? (initialRequest?.to ? new Date(Date.parse(initialRequest.to) - 86_400_000).toISOString().slice(0, 10) : ''));
  const [groupBy, setGroupBy] = useState<ExploreGroupBy>(initialRequest?.groupBy ?? 'group');
  const [profile, setProfile] = useState<ExploreProfile>(initialSavedQuery?.profile ?? initialRequest?.profile ?? 'fast');
  const saveQuery = useMutation({
    mutationFn: (filter: SavedResearchQuery) => liveFetch('/workspace/queries', {
      method: 'POST', body: JSON.stringify({ name: filter.query.slice(0, 100) || t('Platform research', '平台研究'), filter }),
    }),
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: ['queries'] }); },
  });
  const [includeComments, setIncludeComments] = useState(initialRequest?.includeComments ?? false);
  const [sampleLimitText, setSampleLimitText] = useState(String(initialRequest?.limit ?? 2000));
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showImpactDetails, setShowImpactDetails] = useState(false);
  const [showComposition, setShowComposition] = useState(false);

  const [activeScenario, setActiveScenario] = useState<ExploreTopicId>('overview');
  const [evidenceState, setEvidenceState] = useState<{ studyId: string; evidenceId: string; title: string } | null>(
    initialStudyId && initialEvidenceId ? { studyId: initialStudyId, evidenceId: initialEvidenceId, title: t('Saved research evidence', '收藏的研究证据') } : null);

  // Live progress run tracking
  const [activeRun, setActiveRun] = useState<{ runId: string; query: string; sourceLabel: string } | null>(null);

  const [displayedResult, setDisplayedResult] = useState<ExploreAnalyzeResponse | null>(null);

  // Restore persisted study when studyId is present in URL
  const restoredStudyQuery = useQuery({
    queryKey: ['explore-study', initialStudyId],
    queryFn: async ({ signal }) => (await liveFetch<{ response: ExploreAnalyzeResponse }>(
      `/explore/studies/${encodeURIComponent(initialStudyId!)}`, { signal },
    )).response,
    enabled: Boolean(initialStudyId),
    retry: false,
  });

  const originProject = useMemo(
    () => (initialProjectId ? projects.find((p) => p.id === initialProjectId) : undefined),
    [initialProjectId, projects],
  );

  const effectiveRestored = displayedResult ? null : savedProjectStudy ?? restoredStudyQuery.data ?? null;
  const resolvedSourceMode = sourceMode ?? effectiveRestored?.sourceProfile.sourceMode ?? defaultSourceMode;
  const effectiveProjectId = projectId || projects[0]?.id || '';

  const analyzeMut = useMutation({
    mutationFn: (payload: ExploreAnalyzeRequest) =>
      liveFetch<ExploreAnalyzeResponse>('/explore/analyze', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: async (study) => {
      setDisplayedResult(study);
      setEditResearch(false);
      if (initialProjectId && projects.find((project) => project.id === initialProjectId)?.can_edit) {
        await liveFetch(`/explore/studies/${encodeURIComponent(study.studyId)}/project`, {
          method: 'POST', body: JSON.stringify({ name: (originProject?.name ?? (study.query || 'Research')).slice(0, 80), projectId: initialProjectId }),
        });
        void queryClient.invalidateQueries({ queryKey: ['project-explore-study', initialProjectId] });
        void queryClient.invalidateQueries({ queryKey: ['projects'] });
      }
    },
    onSettled: () => {
      setActiveRun(null);
    },
  });

  const research = displayedResult ?? effectiveRestored;
  const platformStudies = research?.platformStudies;
  const platformResult = platformStudies?.find(({ platform, study }) => platform === activePlatform && study) ??
    platformStudies?.find(({ study }) => Boolean(study?.sourceProfile.analyzedDocuments)) ??
    platformStudies?.find(({ study }) => study);
  const result = platformResult?.study ?? research;
  const scale = result?.panels.flatMap((panel) => panel.metrics).find((metric) => metric.metric_id === 'PR01' && ['ready', 'exploratory'].includes(metric.state))?.data;
  const kindCounts = scale && typeof scale.posts === 'number' && typeof scale.comments === 'number'
    ? { posts: scale.posts, comments: scale.comments, other: Math.max(0, Number(scale.documents ?? 0) - scale.posts - scale.comments) } : null;
  const saveProject = useMutation({
    mutationFn: (study: ExploreAnalyzeResponse) => liveFetch<{ projectId: string }>(
      `/explore/studies/${encodeURIComponent(study.studyId)}/project`,
      { method: 'POST', body: JSON.stringify({ name: study.query.trim().slice(0, 80) || t('Saved research', '已保存的研究') }) },
    ),
    onSuccess: ({ projectId: savedId }) => {
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      onNavigate?.(`/projects?view=overview&projectId=${encodeURIComponent(savedId)}`);
    },
  });

  const panelMap = useMemo(() => {
    const map = {} as Record<ExplorePanelId, ExplorePanelResult | undefined>;
    for (const p of result?.panels ?? []) map[p.panel_id] = p;
    return map;
  }, [result?.panels]);

  /* 核心发现四列统计：与条目列表取自同一批指标，保证「数字」和「句子」不会打架。
     每一列都给出主数值 + 两行口径说明，避免只看到一个孤立的百分比。 */
  const findingStats = useMemo(() => {
    const items: FindingStat[] = [];
    const total = result?.sourceProfile.analyzedDocuments ?? 0;
    const sl09 = panelMap['P09']?.metrics.find((m) => m.metric_id === 'SL09');
    const sl07 = panelMap['P09']?.metrics.find((m) => m.metric_id === 'SL07');
    const negRow = Array.isArray(sl07?.data?.labels)
      ? (sl07.data.labels as Array<{ label?: string; documents?: number }>).find((l) => l.label === 'negative')
      : undefined;
    if (typeof sl09?.data?.negative_rate === 'number' && typeof sl09.data.denominator === 'number' && sl09.data.denominator > 0) {
      const negCount = negRow?.documents ?? Math.round(sl09.data.negative_rate * sl09.data.denominator);
      items.push({
        label: t('Sentiment', '情感口碑'),
        tone: 'warm' as const,
        value: (sl09.data.negative_rate * 100).toFixed(1),
        unit: '%',
        lines: [
          `${t('Negative share of classified', '明确正负评价中负面')} · ${sl09.data.denominator.toLocaleString()}`,
          `${t('Negative items', '负面条目')} ${negCount.toLocaleString()} / ${total.toLocaleString()}`,
        ],
      });
    }
    const sr08 = panelMap['P05']?.metrics.find((m) => m.metric_id === 'SR08');
    const topTopic = Array.isArray(sr08?.data?.topics) ? (sr08.data.topics[0] as { name?: string; documents?: number } | undefined) : undefined;
    if (topTopic?.name && typeof topTopic.documents === 'number') {
      items.push({
        label: t('Largest topic', '最大讨论主题'),
        value: total > 0 ? ((topTopic.documents / total) * 100).toFixed(1) : '—',
        unit: '%',
        lines: [String(topTopic.name), `${topTopic.documents.toLocaleString()} ${t('items', '条相关讨论')}`],
      });
    }
    const od06 = panelMap['P11']?.metrics.find((m) => m.metric_id === 'OD06');
    const pains = Array.isArray(od06?.data?.clusters)
      ? [...(od06.data.clusters as Array<{ label?: string; name?: string; documents?: number; size?: number; count?: number }>)].sort(
          (a, b) => Number(b.documents ?? b.size ?? b.count ?? 0) - Number(a.documents ?? a.size ?? a.count ?? 0),
        )
      : [];
    if (pains[0]) {
      const pDocs = Number(pains[0].documents ?? pains[0].size ?? pains[0].count ?? 0);
      items.push({
        label: t('Top pain point', '首要产品痛点'),
        value: pDocs.toLocaleString(),
        unit: t('items', '条'),
        lines: [String(pains[0].label ?? pains[0].name ?? '—'), t('Ranked by related discussion volume', '按相关讨论量排序')],
      });
    }
    const mi05 = panelMap['P13']?.metrics.find((m) => m.metric_id === 'MI05');
    const topBrand = Array.isArray(mi05?.data?.brands) ? (mi05.data.brands[0] as { brand?: string; documents?: number; sov_share?: number } | undefined) : undefined;
    if (topBrand?.brand && typeof topBrand.documents === 'number') {
      items.push({
        label: t('Leading brand', '品牌声量领先'),
        value: typeof topBrand.sov_share === 'number' ? (topBrand.sov_share * 100).toFixed(1) : '—',
        unit: '%',
        lines: [String(topBrand.brand), `${topBrand.documents.toLocaleString()} ${t('items', '篇')} · ${t('brand share', '品牌内份额')}`],
      });
    }
    return items;
  }, [panelMap, result?.sourceProfile.analyzedDocuments, t]);

  /* 样本构成：以候选总量为分母，与「未判定」等分区一起可视化 */
  const composition = useMemo(() => {
    const total = Math.max(result?.sourceProfile.rawDocuments ?? 0, result?.sourceProfile.analyzedDocuments ?? 0) || 1;
    const segments = [
      { key: 'core', label: t('Core', '核心'), count: result?.sourceProfile.analyzedDocuments ?? 0, color: 'var(--ds-signal)' },
      { key: 'related', label: t('Related', '关联'), count: result?.semanticContext?.relatedEvidence?.member_count ?? 0, color: 'var(--chart-2)' },
      { key: 'background', label: t('Background', '背景'), count: result?.semanticContext?.roles?.background?.member_count ?? 0, color: 'var(--chart-3)' },
      { key: 'rejected', label: t('Rejected / duplicate', '排除或重复'), count: result?.semanticContext?.roles?.rejected?.member_count ?? 0, color: 'var(--chart-4)' },
      { key: 'unknown', label: t('Unconfirmed', '未判定'), count: result?.semanticContext?.roles?.unknown?.member_count ?? 0, color: 'var(--ds-border)' },
    ];
    return { total, segments };
  }, [result, t]);

  const scenarioRules = useMemo(() => buildExplorePanelRules(activeScenario), [activeScenario]);
  const layerPanelIds = useMemo(() => scenarioRules.map((r) => r.id), [scenarioRules]);
  const { overrides, setOverride, clearOverride, resetLayer } = usePanelPreferences(
    `explore-${result?.studyId ?? 'default'}`,
    layerPanelIds,
  );

  const resolvedGroup = useMemo(
    () => resolvePanelGroup(scenarioRules, panelMap, overrides, t),
    [scenarioRules, panelMap, overrides, t],
  );

  const parseSampleLimit = (raw: string): number => {
    const n = Number.parseInt(raw.trim(), 10);
    if (!Number.isFinite(n)) return 2000;
    return Math.max(25, Math.min(10000, n));
  };

  const handleSampleLimitBlur = () => {
    setSampleLimitText(String(parseSampleLimit(sampleLimitText)));
  };

  const buildResearchRequest = (overridesReq?: Partial<ExploreAnalyzeRequest>): ExploreAnalyzeRequest => {
    const nextMode = overridesReq?.sourceMode ?? resolvedSourceMode;
    const nextQuery = (overridesReq?.query ?? queryText).trim();
    const resolvedLimit = overridesReq?.limit ?? parseSampleLimit(sampleLimitText);
    const subreddits = subredditsText
      .split(/[,，\s]+/)
      .map((s) => s.trim().replace(/^r\//i, ''))
      .filter(Boolean);

    const payload: ExploreAnalyzeRequest = {
      query: nextQuery,
      purpose: purpose.trim() || undefined,
      retrievalWidth,
      useModelTerms: useModelTerms && retrievalWidth !== 'exact',
      retrievalPlan,
      sourceMode: nextMode,
      ...(initialRequest?.sourceMode === nextMode ? { sourceIds: initialRequest.sourceIds, batchIds: initialRequest.batchIds,
        supplementalMaterial: initialRequest.supplementalMaterial } : {}),
      platforms: nextMode === 'platforms' ? platforms : undefined,
      projectId:
        nextMode === 'project_content' || (inheritProjectScope && archiveRefId)
          ? (overridesReq?.projectId ?? effectiveProjectId) || undefined
          : undefined,
      archiveRefId: inheritProjectScope && archiveRefId ? archiveRefId : undefined,
      subreddits: (nextMode === 'archive' || nextMode === 'reddit_pool' || nextMode === 'reddit_api' || nextMode === 'platforms') && subreddits.length > 0 ? subreddits : undefined,
      from: fromDate ? new Date(`${fromDate}T00:00:00Z`).toISOString() : null,
      to: toDate ? new Date(Date.parse(`${toDate}T00:00:00Z`) + 86_400_000).toISOString() : null,
      groupBy,
      profile,
      accelMode: initialRequest?.accelMode,
      useV2Sentiment: initialRequest?.useV2Sentiment,
      includeComments: nextMode === 'archive' || nextMode === 'reddit_pool' || nextMode === 'platforms' ? includeComments : undefined,
      limit: resolvedLimit,
      ...overridesReq,
    };
    return payload;
  };
  const runExplore = (overridesReq?: Partial<ExploreAnalyzeRequest>) => {
    const payload = { ...buildResearchRequest(overridesReq), runId: createRunId() };
    const meta = EXPLORE_SOURCE_OPTIONS.find((source) => source.mode === payload.sourceMode);
    setActiveRun({ runId: payload.runId, query: payload.query, sourceLabel: meta ? t(meta.titleEn, meta.titleZh) : payload.sourceMode });
    analyzeMut.mutate(payload);
  };

  const resetFilters = () => {
    setSubredditsText('');
    setFromDate('');
    setToDate('');
    setGroupBy('group');
    setProfile('fast');
    setSampleLimitText('2000');
  };

  const handleGuidedAction = (step: ExploreGuidedStep) => {
    if (step.suggestedSourceMode) {
      setSourceMode(step.suggestedSourceMode);
      runExplore({ sourceMode: step.suggestedSourceMode });
      return;
    }
    if (step.suggestedQuery) {
      setQueryText(step.suggestedQuery);
      runExplore({ query: step.suggestedQuery });
      if (step.targetScenario) setActiveScenario(GUIDED_TOPIC[step.targetScenario]);
      return;
    }
    if (step.evidenceRefId && result) {
      setEvidenceState({ studyId: result.studyId, evidenceId: step.evidenceRefId, title: step.title });
      return;
    }
    if (step.targetScenario) setActiveScenario(GUIDED_TOPIC[step.targetScenario]);
  };

  const handleRefineWithTerm = (term: string) => {
    const base = queryText.trim();
    const next = base ? (base.toLowerCase().includes(term.toLowerCase()) ? base : `${base} ${term}`) : term;
    setQueryText(next);
    runExplore({ query: next });
  };

  const returnTarget = returnTo || (initialProjectId ? `/projects?view=overview&projectId=${encodeURIComponent(initialProjectId)}` : null);

  return (
    <section className="explore-page-wrap">
      {/* Project Context Inheritance Banner (when entered from a research study) */}
      {hasOriginProject && !savedProjectStudy && (
        <div
          className="wb-alert wb-alert--info"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
            marginBottom: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {inheritProjectScope ? <Lock size={14} /> : <Unlock size={14} />}
            <span style={{ fontSize: 12.5 }}>
              <b>{t('From Study:', '来自研究：')}</b>
              {originProject?.name ?? t('Selected Study', '当前研究')}
              {' · '}
              {inheritProjectScope
                ? archiveRefId
                  ? t('Locked to this study archive scope', '已继承当前研究的归档范围')
                  : t('Locked to this study data scope', '已继承当前研究的数据范围')
                : t('Independent free exploration mode', '已切换为独立自由探索模式')}
            </span>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={inheritProjectScope}
                onChange={(e) => {
                  const next = e.target.checked;
                  setInheritProjectScope(next);
                  if (next) {
                    setProjectId(initialProjectId ?? '');
                    setArchiveRefId(initialArchiveRefId ?? '');
                    setSourceMode(initialArchiveRefId ? 'archive' : 'project_content');
                  } else {
                    setArchiveRefId('');
                    setSourceMode('platforms');
                  }
                }}
              />
              <span>{t('Keep study scope', '沿用当前研究范围')}</span>
            </label>
          </div>
          {returnTarget && onNavigate && (
            <button
              type="button"
              className="ds-btn ds-btn--ghost"
              style={{ height: 28, fontSize: 11.5 }}
              onClick={() => onNavigate(returnTarget)}
            >
              <ArrowLeft size={12} />
              <span>{t('Back to Study', '返回原研究')}</span>
            </button>
          )}
        </div>
      )}

      {/* Top Header */}
      {!savedProjectStudy && (
        <PageHeader
          breadcrumbs={<span>{t('Explore / Smart Insights', '探索 / 智能洞察探索')}</span>}
          title={t('Smart Insights Explore', '智能洞察探索')}
          meta={
            <>
              <span className="explore-status-dot">
                <span className={`explore-dot ${cap?.archiveAvailable ? 'explore-dot--ready' : 'explore-dot--muted'}`} />
                <span>
                  {cap?.archiveAvailable
                    ? t(`Archive ready · ${cap.archiveMonths.length} months`, `归档已就绪 · ${cap.archiveMonths.length} 个月`)
                    : cap?.archiveState === 'archive_forbidden'
                      ? t('Archive not authorized', '未开通归档权限')
                      : t('Archive offline', '归档未连接')}
                </span>
              </span>

              <Popover>
                <PopoverTrigger render={<Button type="button" variant="ghost" size="xs" />}>
                  <Info size={13} />
                  <span>{t('Analytics Engine', '分析引擎')}</span>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-80 space-y-2 text-xs">
                  <div className="font-semibold text-foreground">{t('Runtime Engines', '当前可用分析引擎')}</div>
                  <div className="space-y-1.5 text-muted-foreground">
                    <div className="flex items-center justify-between">
                      <span>{t('R4 DuckDB Archive', 'R4 DuckDB 归档引擎')}</span>
                      <Badge variant={cap?.archiveAvailable ? 'secondary' : 'outline'} className="text-[10px]">
                        {cap?.archiveAvailable
                          ? t(`${cap.archiveMonths.length} months`, `${cap.archiveMonths.length} 个月在线`)
                          : cap?.archiveState === 'archive_forbidden'
                            ? t('Not authorized', '未授权')
                            : t('Offline', '未连接')}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>{t('Python Potion Worker', 'Python Potion 分析服务')}</span>
                      <Badge variant={cap?.pythonWorkerReady ? 'secondary' : 'outline'} className="text-[10px]">
                        {cap?.pythonWorkerReady
                          ? cap.potionModelReady
                            ? t('Full semantic ready', '完整语义就绪')
                            : t('Rules ready', '规则就绪')
                          : t('Builtin fallback', '内置回退')}
                      </Badge>
                    </div>
                  </div>
                  <p className="m-0 border-t border-border pt-2 text-[11px] leading-relaxed text-muted-foreground">
                    {t(
                      'Offline archives run on DuckDB + Potion; live feeds run on authorized PG16 queries with automatic fallback.',
                      '离线归档直走外置 DuckDB + Potion 引擎；站内数据经 PG16 授权筛选后自动调度最优引擎。',
                    )}
                  </p>
                </PopoverContent>
              </Popover>
            </>
          }
        />
      )}

      {/* Compact scope summary bar once analysis completes (AUD-P1-10: elevate results into first viewport) */}
      {result && !editResearch && !analyzeMut.isPending && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/80 bg-card px-3.5 py-2 text-xs shadow-2xs">
          <div className="explore-query-main">
            <Search size={15} className="explore-query-icon" aria-hidden="true" />
            <span className="explore-query-text">{queryText || result.query || t('Full scope', '全范围')}</span>
            {fromDate || toDate ? (
              <span className="text-muted-foreground">{fromDate || t('Start', '起点')} ~ {toDate || t('Now', '至今')}</span>
            ) : (
              <span className="text-muted-foreground">{t('All available dates', '全部可用日期')}</span>
            )}
            <Badge variant="outline" className="text-[10.5px]">
              {profile === 'fast' ? t('Quick', '快速') : t('Deep', '深度')}
            </Badge>
          </div>
          <div className="explore-query-actions">
            {!savedProjectStudy && resolvedSourceMode === 'platforms' && (
              <>
                <Select controlSize="sm" value={queryWindowMode} onChange={(event) => setQueryWindowMode(event.target.value === 'relative' ? 'relative' : 'fixed')}>
                  <option value="fixed">{t('Fixed dates', '固定当前日期')}</option>
                  <option value="relative">{t('Recent days on rerun', '重跑取最近天数')}</option>
                </Select>
                {queryWindowMode === 'relative' && (
                  <Input controlSize="sm" className="w-16" type="number" min={1} max={3650} value={queryRelativeDays}
                    aria-label={t('Relative window days', '相对窗口天数')}
                    onChange={(event) => setQueryRelativeDays(Math.max(1, Math.min(3650, Math.trunc(Number(event.target.value) || 1))))} />
                )}
                <Button variant="outline" size="xs"
                  disabled={!platforms.length || (fromDate !== '' && toDate !== '' && fromDate > toDate) || saveQuery.isPending}
                  onClick={() => saveQuery.mutate({ kind: 'research', query: queryText.trim(), purpose: purpose.trim(),
                    platforms, fromDate, toDate, profile: profile === 'fast' ? 'fast' : 'deep', request: buildResearchRequest(),
                    timeWindow: queryWindowMode === 'relative' ? { mode: 'relative', days: queryRelativeDays } : { mode: 'fixed' } })}>
                  {t('Save query', '保存研究查询')}
                </Button>
                {saveQuery.isSuccess && <span role="status" className="text-[11px] font-medium text-success">{t('Saved', '已保存')}</span>}
                {saveQuery.isError && <span role="alert" className="text-[11px] text-danger">{formatExploreError(t, saveQuery.error)}</span>}
              </>
            )}
            {research && !hasOriginProject && onNavigate && research.sourceProfile.analyzedDocuments > 0 && (
              <Button type="button" size="xs" variant="outline" disabled={saveProject.isPending}
                aria-busy={saveProject.isPending} onClick={() => saveProject.mutate(research)}>
                <FolderPlus size={12} />
                <span>{saveProject.isPending ? t('Saving…', '正在保存…') : t('Save as project', '保存为项目')}</span>
              </Button>
            )}
            {research && onNavigate && (
              <Button
                type="button"
                size="xs"
                onClick={() => {
                  const sp = new URLSearchParams({
                    from: 'explore',
                    studyId: research.studyId,
                    topic: research.query || originProject?.name || '',
                  });
                  if (hasOriginProject && initialProjectId) {
                    sp.set('projectId', initialProjectId);
                  } else if (resolvedSourceMode === 'project_content' && effectiveProjectId) {
                    sp.set('projectId', effectiveProjectId);
                  }
                  onNavigate(`/reports/new?${sp.toString()}`);
                }}
              >
                <FileText size={12} />
                <span>{t('Generate Report', '生成研究报告')}</span>
              </Button>
            )}
            <Button type="button" size="xs" variant="outline" onClick={() => setEditResearch(true)}>
              {t('Edit query & scope', '修改条件')}
            </Button>
          </div>
        </div>
      )}

      {/* Search, quick prompts and data scope */}
      {(!result || editResearch) && <ExploreControlPanel
        queryText={queryText}
        onQueryChange={setQueryText}
        purpose={purpose}
        onPurposeChange={setPurpose}
        retrievalWidth={retrievalWidth}
        onRetrievalWidthChange={setRetrievalWidth}
        useModelTerms={useModelTerms}
        onUseModelTermsChange={setUseModelTerms}
        sourceMode={resolvedSourceMode}
        onSourceModeChange={setSourceMode}
        platforms={platforms}
        onTogglePlatform={(platform) => setPlatforms((selected) => selected.includes(platform)
          ? selected.filter((value) => value !== platform) : [...selected, platform])}
        projects={projects}
        projectId={effectiveProjectId}
        onProjectIdChange={setProjectId}
        subredditsText={subredditsText}
        onSubredditsChange={setSubredditsText}
        fromDate={fromDate}
        onFromDateChange={setFromDate}
        toDate={toDate}
        onToDateChange={setToDate}
        groupBy={groupBy}
        onGroupByChange={setGroupBy}
        profile={profile}
        onProfileChange={setProfile}
        includeComments={includeComments}
        onIncludeCommentsChange={setIncludeComments}
        scopeLocked={hasOriginProject && inheritProjectScope}
        sampleLimitText={sampleLimitText}
        onSampleLimitChange={setSampleLimitText}
        onSampleLimitBlur={handleSampleLimitBlur}
        showAdvanced={showAdvanced}
        onToggleAdvanced={() => setShowAdvanced((v) => !v)}
        onResetFilters={resetFilters}
        capabilities={cap}
        isAnalyzing={analyzeMut.isPending}
        onSubmit={(overrideQuery) => runExplore(overrideQuery !== undefined ? { query: overrideQuery } : undefined)}
        advancedChildren={resolvedSourceMode === 'platforms' ? (
          <>
            <ResearchTermEditor
              plan={retrievalPlan}
              disabled={analyzeMut.isPending || previewMutation.isPending}
              proposed={preview?.signature === JSON.stringify(buildResearchRequest()) ? {
                aliases: preview.value.parsedQuery.aliases,
                related: preview.value.parsedQuery.expandedTerms,
                archiveQuery: preview.value.parsedQuery.englishExactQuery ?? undefined,
              } : undefined}
              onApply={(plan) => { setRetrievalPlan(plan); setPreview(undefined); }}
            />
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!queryText.trim() || !platforms.length || previewMutation.isPending || analyzeMut.isPending}
                onClick={() => previewMutation.mutate()}
              >
                {previewMutation.isPending ? t('Checking available material…', '正在检查可用资料…') : t('Check available material & sample count', '预检可用资料与样本量')}
              </Button>
              {retrievalPlan && <span className="text-text-secondary">{t('Custom search rules active', '已应用自定义检索规则')}</span>}
            </div>
            {previewMutation.error && <Alert variant="destructive">{formatExploreError(t, previewMutation.error)}</Alert>}
            {preview?.signature === JSON.stringify(buildResearchRequest()) && (
              <div className="grid gap-2 rounded-md border border-border bg-card p-3 text-xs" role="status">
                <div>{t('Online material', '站内资料')}：{preview.value.pgChannel.matchedContentCount} · {({ exact: t('Matched', '已匹配'), empty: t('No matches', '未找到'), unavailable: t('Unavailable', '暂不可用'), error: t('Search failed', '检索失败') })[preview.value.pgChannel.status]}</div>
                <div>{t('Archived threads', '归档帖子')}：{preview.value.archiveChannel.matchedThreads} · {preview.value.archiveChannel.status === 'exact' ? t('Verified', '已核实') : preview.value.archiveChannel.status === 'candidate' ? t('Candidates to verify', '候选，需复核') : preview.value.archiveChannel.message ?? t('Check archive availability', '请查看归档可用状态')}</div>
                <p className="m-0 text-text-secondary">{preview.value.recommendation.rationale}</p>
                {preview.value.parsedQuery.ambiguityWarnings.map((warning) => <p key={warning} className="m-0">{warning}</p>)}
                {(!research || !research.sourceProfile.analyzedDocuments) && onNavigate && (
                  <div>
                    <Button type="button" size="sm" variant="outline" disabled={prepareReport.isPending} onClick={() => prepareReport.mutate()}>
                      {t('Use this scope for a report or supplements', '用此范围生成报告或补充资料')}
                    </Button>
                  </div>
                )}
                {prepareReport.error && <Alert variant="destructive">{formatExploreError(t, prepareReport.error)}</Alert>}
              </div>
            )}
          </>
        ) : undefined}
      />}
      {analyzeMut.error && <Alert variant="destructive">{formatExploreError(t, analyzeMut.error)}</Alert>}
      {saveProject.error && <Alert variant="destructive">{formatExploreError(t, saveProject.error)}</Alert>}

      {/* Real-time Stage & Panel Progress Panel while running */}
      {analyzeMut.isPending && activeRun && (
        <ExploreProgressPanel
          runId={activeRun.runId}
          query={activeRun.query}
          sourceLabel={activeRun.sourceLabel}
        />
      )}

      {!result && !analyzeMut.isPending && (
        <ExploreCapabilityPreview
          onSelectTemplate={(q, p) => {
            setQueryText(q);
            setPurpose(p);
          }}
        />
      )}

      {result && research && !analyzeMut.isPending && (
        <>
          {savedProjectStudy && <h2 className="text-lg font-semibold">{t('Saved analysis', '已保存的分析')}</h2>}
    
          {/* AUD-P2-02: Side-by-side multi-platform comparison keeping strictly independent denominators */}
          {platformStudies && activePlatform === 'compare' && (
            <Card className="border-border/80 py-3 shadow-xs">
              <CardContent className="space-y-3 px-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="m-0 text-sm font-semibold text-foreground">{t('Cross-Platform Comparison (Independent Denominators)', '跨平台并排对比（各平台独立分母，不混算）')}</h3>
                  <span className="text-[11px] text-muted-foreground">{t('Each column reflects its own authorized sample and time coverage.', '每列按各自授权样本与日期范围独立计算，仅供横向参考。')}</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-muted-foreground">
                        <th className="py-2 pr-3 font-medium">{t('Dimension', '对比维度')}</th>
                        {platformStudies.map(({ platform }) => (
                          <th key={platform} className="px-3 py-2 font-semibold text-foreground">
                            {t(EXPLORE_PLATFORMS[platform][0], EXPLORE_PLATFORMS[platform][1])}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      <tr>
                        <td className="py-2 pr-3 text-muted-foreground">{t('Core valid sample', '核心有效样本')}</td>
                        {platformStudies.map(({ platform, study }) => (
                          <td key={platform} className="px-3 py-2 font-medium">
                            {study ? `${study.sourceProfile.analyzedDocuments.toLocaleString()} / ${study.sourceProfile.rawDocuments.toLocaleString()}` : '—'}
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <td className="py-2 pr-3 text-muted-foreground">{t('Time range (UTC)', '实际内容日期')}</td>
                        {platformStudies.map(({ platform, study }) => (
                          <td key={platform} className="px-3 py-2">
                            {study?.sourceProfile.timeRange.from ? `${study.sourceProfile.timeRange.from} ~ ${study.sourceProfile.timeRange.to} (${study.sourceProfile.timeRange.activeDays}d)` : '—'}
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <td className="py-2 pr-3 text-muted-foreground">{t('Top community / source', '首要社区 / 来源')}</td>
                        {platformStudies.map(({ platform, study }) => {
                          const sr01 = study?.panels.find((p) => p.panel_id === 'P03')?.metrics.find((m) => m.metric_id === 'SR01');
                          const groups = Array.isArray(sr01?.data?.groups) ? (sr01.data.groups as Array<{ group?: string; documents?: number }>) : [];
                          return <td key={platform} className="px-3 py-2">{groups[0]?.group ? `${groups[0].group} (${groups[0].documents ?? 0})` : '—'}</td>;
                        })}
                      </tr>
                      <tr>
                        <td className="py-2 pr-3 text-muted-foreground">{t('Explicit sentiment (Pos / Neg)', '明确情感口碑（正 / 负）')}</td>
                        {platformStudies.map(({ platform, study }) => {
                          const sl09 = study?.panels.find((p) => p.panel_id === 'P09')?.metrics.find((m) => m.metric_id === 'SL09');
                          const pos = typeof sl09?.data?.positive_rate === 'number' ? `${(sl09.data.positive_rate * 100).toFixed(0)}%` : null;
                          const neg = typeof sl09?.data?.negative_rate === 'number' ? `${(sl09.data.negative_rate * 100).toFixed(0)}%` : null;
                          return <td key={platform} className="px-3 py-2">{pos && neg ? `${pos} / ${neg}` : '—'}</td>;
                        })}
                      </tr>
                      <tr>
                        <td className="py-2 pr-3 text-muted-foreground">{t('Active demand density', '主动需求密度')}</td>
                        {platformStudies.map(({ platform, study }) => {
                          const pr02 = study?.panels.find((p) => p.panel_id === 'P10')?.metrics.find((m) => m.metric_id === 'PR02');
                          const rate = typeof pr02?.data?.rate === 'number' ? `${(pr02.data.rate * 100).toFixed(1)}%` : null;
                          return <td key={platform} className="px-3 py-2">{rate ?? '—'}</td>;
                        })}
                      </tr>
                      <tr>
                        <td className="py-2 pr-3 text-muted-foreground">{t('Top mentioned brand', '首要提及品牌')}</td>
                        {platformStudies.map(({ platform, study }) => {
                          const mi05 = study?.panels.find((p) => p.panel_id === 'P13')?.metrics.find((m) => m.metric_id === 'MI05');
                          const brands = Array.isArray(mi05?.data?.brands) ? (mi05.data.brands as Array<{ brand?: string; documents?: number }>) : [];
                          return <td key={platform} className="px-3 py-2">{brands[0]?.brand ? `${brands[0].brand} (${brands[0].documents ?? 0})` : '—'}</td>;
                        })}
                      </tr>
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          )}
          {/* Data Source & Impact Transparency Banner */}
          <Card className="explore-source-card gap-0 p-0">
            <CardContent className="explore-source-card-body p-0">
              {/* 来源概览：四项统计并排，回答「用了多少、覆盖多久、有多少关联」；
                  操作统一收到右上角，不再和统计数字挤在同一行。 */}
              <div className="explore-source-head">
                <div className="explore-source-title">
                  <Database size={14} className="text-primary" aria-hidden="true" />
                  <strong>
                    {platformResult
                      ? t(EXPLORE_PLATFORMS[platformResult.platform][0], EXPLORE_PLATFORMS[platformResult.platform][1])
                      : result.sourceProfile.sourceLabel}
                  </strong>
                  <span className="explore-source-unit">
                    {result.sourceProfile.sampleUnit === 'article_event' ? t('Deduplicated news events', '去重资讯事件') : t('Core valid sample', '核心有效样本')}
                  </span>
                </div>

                <div className="explore-source-actions">
                  {platformStudies && platformStudies.length > 1 && (
                    <div className="explore-platform-switch" role="group" aria-label={t('Platform results', '分平台查看结果')}>
                      {platformStudies.map(({ platform, study }) => (
                        <Button key={platform} type="button" size="xs"
                          variant={activePlatform !== 'compare' && platformResult?.platform === platform ? 'default' : 'outline'}
                          aria-pressed={activePlatform !== 'compare' && platformResult?.platform === platform}
                          disabled={!study} onClick={() => setActivePlatform(platform)}>
                          {t(EXPLORE_PLATFORMS[platform][0], EXPLORE_PLATFORMS[platform][1])}
                        </Button>
                      ))}
                      {platformStudies.filter((p) => Boolean(p.study)).length >= 2 && (
                        <Button type="button" size="xs" variant={activePlatform === 'compare' ? 'default' : 'outline'}
                          aria-pressed={activePlatform === 'compare'} onClick={() => setActivePlatform('compare')}>
                          {t('Compare', '对比')}
                        </Button>
                      )}
                    </div>
                  )}
                  {savedProjectStudy && (
                    <Button type="button" size="xs" variant="outline" onClick={() => setEditResearch((previous) => !previous)}>
                      {editResearch ? t('Keep snapshot', '保留当前快照') : t('Update analysis', '更新分析')}
                    </Button>
                  )}
                  {result.semanticContext?.relatedEvidence && (
                    <Button type="button" size="xs" variant="outline" onClick={() => {
                      const related = result.semanticContext?.relatedEvidence;
                      if (related) setEvidenceState({ studyId: result.studyId, evidenceId: related.id, title: t('Related research material', '关联研究资料') });
                    }}>
                      <Layers size={12} />
                      <span>{t('Related material', '查看关联资料')} · {result.semanticContext.relatedEvidence.member_count}</span>
                    </Button>
                  )}
                  <Collapsible open={showImpactDetails} onOpenChange={setShowImpactDetails}>
                    <CollapsibleTrigger render={<Button type="button" variant="ghost" size="xs" />}>
                      <Info size={12} />
                      <span>{showImpactDetails ? t('Hide source notes', '收起数据源口径') : t('Source impact notes', '数据源口径说明')}</span>
                    </CollapsibleTrigger>
                  </Collapsible>
                </div>
              </div>

              <div className="explore-source-metrics">
                <div className="explore-source-metric">
                  <span className="explore-source-metric-label">{t('Core valid sample', '核心有效样本')}</span>
                  <strong className="tabular-nums">{result.sourceProfile.analyzedDocuments.toLocaleString()}</strong>
                  <span className="explore-source-metric-sub">
                    {t('Retrieved candidates', '检索候选')} {result.sourceProfile.rawDocuments.toLocaleString()}
                  </span>
                </div>
                <div className="explore-source-metric">
                  <span className="explore-source-metric-label">{t('Candidates', '候选样本')}</span>
                  <strong className="tabular-nums">{result.sourceProfile.rawDocuments.toLocaleString()}</strong>
                  <span className="explore-source-metric-sub">
                    {kindCounts && result.sourceProfile.sampleUnit !== 'article_event'
                      ? `${t('Posts', '帖子')} ${kindCounts.posts} · ${t('Comments', '评论')} ${kindCounts.comments}`
                      : t('Before qualification', '准入判定前')}
                  </span>
                </div>
                <div className="explore-source-metric">
                  <span className="explore-source-metric-label">{t('Date coverage', '覆盖日期')}</span>
                  <strong className="tabular-nums">
                    {result.sourceProfile.timeRange.from ? `${result.sourceProfile.timeRange.activeDays} ${t('days', '天')}` : '—'}
                  </strong>
                  <span className="explore-source-metric-sub tabular-nums">
                    {result.sourceProfile.timeRange.from
                      ? `${result.sourceProfile.timeRange.from} — ${result.sourceProfile.timeRange.to} UTC`
                      : t('No confirmed range', '暂无确认范围')}
                  </span>
                </div>
                <div className="explore-source-metric">
                  <span className="explore-source-metric-label">{t('Related material', '关联资料')}</span>
                  <strong className="tabular-nums">
                    {result.semanticContext?.relatedEvidence?.member_count ?? '—'}
                  </strong>
                  <span className="explore-source-metric-sub">
                    {result.semanticContext?.relatedEvidence ? t('Linked research sets', '篇关联研究资料') : t('None linked', '暂无关联')}
                  </span>
                </div>
              </div>

              {result.sourceProfile.platformBreakdown.length > 0 && (
                <div className="explore-source-foot">
                  <span className="explore-source-foot-label">{t('Source mix', '样本来源构成')}</span>
                  {result.sourceProfile.platformBreakdown.map((pb) => (
                    <span key={pb.platform} className="explore-source-mix">
                      {pb.platform}: {pb.documents.toLocaleString()} ({pb.sharePct}%)
                    </span>
                  ))}
                  <button
                    type="button"
                    className="explore-composition-toggle"
                    aria-expanded={showComposition}
                    onClick={() => setShowComposition((v) => !v)}
                  >
                    {showComposition ? t('Hide sample composition', '收起样本构成详情') : t('Sample composition', '样本构成详情')}
                    {showComposition ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                  </button>
                </div>
              )}

              {showComposition && (
                  <div className="explore-composition">
                    <div className="explore-composition-bar" role="img" aria-label={t('Sample composition', '样本构成')}>
                      {composition.segments.filter((seg) => seg.count > 0).map((seg) => (
                        <span
                          key={seg.key}
                          style={{ width: `${(seg.count / composition.total) * 100}%`, background: seg.color }}
                          title={`${seg.label} ${seg.count.toLocaleString()}`}
                        />
                      ))}
                    </div>
                    <div className="explore-composition-legend">
                      {composition.segments.map((seg) => (
                        <span key={seg.key} className="explore-composition-item">
                          <i style={{ background: seg.color }} aria-hidden="true" />
                          {seg.label} {seg.count.toLocaleString()} · {((seg.count / composition.total) * 100).toFixed(2)}%
                        </span>
                      ))}
                    </div>
                    <p className="explore-composition-note">
                      {t(
                        `Ratios use ${composition.total.toLocaleString()} candidates as the denominator.`,
                        `比例以 ${composition.total.toLocaleString()} 条候选为分母。`,
                      )}
                      {' '}
                      {t('Source mix', '样本来源')}：{result.sourceProfile.platformBreakdown.map((pb) => `${pb.platform} ${pb.documents.toLocaleString()} (${pb.sharePct}%)`).join(' · ') || '—'}
                    </p>
                  </div>
                )}

              {result.semanticContext?.roles && <p className="m-0 text-xs text-muted-foreground">
                {t('Core', '核心')} {result.semanticContext.roles.core?.member_count ?? 0} · {t('Related', '关联')} {result.semanticContext.roles.related?.member_count ?? 0} · {t('Background', '背景')} {result.semanticContext.roles.background?.member_count ?? 0} · {t('Rejected / duplicate', '排除或重复')} {result.semanticContext.roles.rejected?.member_count ?? 0} · {t('Unconfirmed', '未判定')} {result.semanticContext.roles.unknown?.member_count ?? 0}
              </p>}

              {result.sourceProfile.analyzedDocuments === 0 && Boolean(cap?.archiveMonths.length) && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-300/70 bg-amber-50/70 px-3 py-2 text-xs text-amber-950">
                  <span>
                    {t(
                      `No matching samples in this date window. Local archive covers ${cap!.archiveMonths[0]} to ${cap!.archiveMonths[cap!.archiveMonths.length - 1]}.`,
                      `当前日期窗口内暂无匹配样本。已挂载历史归档覆盖 ${cap!.archiveMonths[0]} 至 ${cap!.archiveMonths[cap!.archiveMonths.length - 1]}。`,
                    )}
                  </span>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      const firstMonth = cap!.archiveMonths[0];
                      const lastMonth = cap!.archiveMonths[cap!.archiveMonths.length - 1];
                      const [ly, lm] = lastMonth.split('-').map(Number);
                      const lastDay = new Date(Date.UTC(ly, lm, 0)).toISOString().slice(0, 10);
                      const nextFrom = `${firstMonth}-01`;
                      setFromDate(nextFrom);
                      setToDate(lastDay);
                      runExplore({ from: nextFrom, to: lastDay });
                    }}
                  >
                    {t('Switch to available archive range', '一键切换到已有归档范围')}
                  </Button>
                </div>
              )}

              {/* 数据源口径明细：分组 + 标签值对齐 + 放宽行距，避免一坨小字挤在一起 */}
              {showImpactDetails && (
                <div className="explore-source-details">
                  {result.sourceProfile.coverage && (() => {
                    const coverage = result.sourceProfile.coverage;
                    return (
                      <div className="explore-detail-group">
                        <span className="explore-detail-title">{t('Collection & dedupe', '采集与去重')}</span>
                        <dl className="explore-detail-grid">
                          <div>
                            <dt>{t('Read from archive', '归档读取')}</dt>
                            <dd className="tabular-nums">{coverage.archiveRetrieved.toLocaleString()}</dd>
                          </div>
                          <div>
                            <dt>{t('Read from online', '站内读取')}</dt>
                            <dd className="tabular-nums">{coverage.onlineRetrieved.toLocaleString()}</dd>
                          </div>
                          <div>
                            <dt>{t('Duplicate identities removed', '同一内容身份移除')}</dt>
                            <dd className="tabular-nums">{coverage.duplicateIdentities.toLocaleString()}</dd>
                          </div>
                        </dl>
                        {(coverage.countIsLowerBound || coverage.archive !== 'used') && (
                          <p className="explore-detail-note">
                            {[
                              coverage.countIsLowerBound ? t('Candidate count is a lower bound', '候选量为下限') : null,
                              coverage.archive !== 'used' ? t('Archive was not included in this run', '本次仅使用站内资料') : null,
                            ].filter(Boolean).join(' · ')}
                          </p>
                        )}
                      </div>
                    );
                  })()}

                  {Boolean(result.semanticContext?.coreAliases?.length) && (
                    <div className="explore-detail-group">
                      <span className="explore-detail-title">{t('Names accepted as core passages', '核心语段准入名称')}</span>
                      <div className="explore-detail-chips">
                        {result.semanticContext!.coreAliases!.map((alias) => (
                          <span className="explore-detail-chip" key={alias}>{alias}</span>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="explore-detail-group">
                    <span className="explore-detail-title">{t('Retrieval & notes', '检索与说明')}</span>
                    <dl className="explore-detail-list">
                      <div>
                        <dt>{t('Source & duration', '数据源与耗时')}</dt>
                        <dd>{result.sourceProfile.sourceLabel} · {(result.elapsedMs / 1000).toFixed(1)}s</dd>
                      </div>
                      {result.retrieval?.archiveQuery && (
                        <div>
                          <dt>{t('Archive query', '归档检索式')}</dt>
                          <dd className="explore-detail-mono">{result.retrieval.archiveQuery}</dd>
                        </div>
                      )}
                      {Boolean(result.retrieval?.onlineTerms.length) && (
                        <div>
                          <dt>{t('Online terms', '站内检索词')}</dt>
                          <dd>{result.retrieval?.onlineTerms.join(' · ')}</dd>
                        </div>
                      )}
                    </dl>
                    {(result.retrieval?.warnings.length || result.sourceProfile.impactNotes.length) && (
                      <ul className="explore-detail-notes">
                        {result.retrieval?.warnings.map((warning) => <li key={warning}>{warning}</li>)}
                        {result.sourceProfile.impactNotes.map((note, idx) => <li key={idx}>{note}</li>)}
                      </ul>
                    )}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {result.sourceProfile.analyzedDocuments > 0 && (
            <ExploreResearchSummary
              key={`summary:${result.studyId}`}
              studyId={result.studyId}
              title={t('Core research findings', '本次研究的核心发现')}
              stats={findingStats}
              deterministicFindings={(() => {
                const items: string[] = [];
                const total = result.sourceProfile.analyzedDocuments;
                const sl09 = panelMap['P09']?.metrics.find((m) => m.metric_id === 'SL09');
                const sl07 = panelMap['P09']?.metrics.find((m) => m.metric_id === 'SL07');
                const negRow = Array.isArray(sl07?.data?.labels)
                  ? (sl07.data.labels as Array<{ label?: string; documents?: number }>).find((l) => l.label === 'negative')
                  : undefined;
                if (typeof sl09?.data?.negative_rate === 'number' && typeof sl09?.data?.denominator === 'number' && sl09.data.denominator > 0) {
                  const negCount = negRow?.documents ?? Math.round(sl09.data.negative_rate * sl09.data.denominator);
                  const fullShare = total > 0 ? ((negCount / total) * 100).toFixed(1) : '—';
                  items.push(
                    `情感口碑：全部 ${total.toLocaleString()} 条核心样本中负面 ${negCount.toLocaleString()} 条（占总样本 ${fullShare}%）；在 ${sl09.data.denominator.toLocaleString()} 条明确正负评价中负面占 ${(sl09.data.negative_rate * 100).toFixed(1)}%。`,
                  );
                }
                const sr08 = panelMap['P05']?.metrics.find((m) => m.metric_id === 'SR08');
                const topTopic = Array.isArray(sr08?.data?.topics) ? (sr08.data.topics[0] as { name?: string; documents?: number } | undefined) : undefined;
                if (topTopic?.name && typeof topTopic.documents === 'number') {
                  items.push(`核心讨论话题：${topTopic.name}（${topTopic.documents.toLocaleString()} 条，占 ${total > 0 ? ((topTopic.documents / total) * 100).toFixed(1) : '—'}%）。`);
                }
                const od06 = panelMap['P11']?.metrics.find((m) => m.metric_id === 'OD06');
                const pains = Array.isArray(od06?.data?.clusters)
                  ? [...(od06.data.clusters as Array<{ label?: string; name?: string; documents?: number; size?: number; count?: number }>)].sort(
                      (a, b) => Number(b.documents ?? b.size ?? b.count ?? 0) - Number(a.documents ?? a.size ?? a.count ?? 0),
                    )
                  : [];
                if (pains[0]) {
                  const pDocs = Number(pains[0].documents ?? pains[0].size ?? pains[0].count ?? 0);
                  items.push(`首要产品痛点：${String(pains[0].label ?? pains[0].name ?? '未命名痛点')}（${pDocs.toLocaleString()} 条）。`);
                }
                const mi05 = panelMap['P13']?.metrics.find((m) => m.metric_id === 'MI05');
                const topBrand = Array.isArray(mi05?.data?.brands) ? (mi05.data.brands[0] as { brand?: string; documents?: number; sov_share?: number } | undefined) : undefined;
                if (topBrand?.brand && typeof topBrand.documents === 'number') {
                  items.push(`品牌声量领先：${topBrand.brand}（${topBrand.documents.toLocaleString()} 篇，品牌内份额 ${typeof topBrand.sov_share === 'number' ? `${(topBrand.sov_share * 100).toFixed(1)}%` : '—'}）。`);
                }
                return items;
              })()}
            />
          )}
          {/* Dynamic Guided Next Steps (filtered against stale tab names) */}
          {result.sourceProfile.analyzedDocuments > 0 && result.guidedNextSteps.length > 0 && (
            <section aria-label={t('Guided next steps', '推荐深入研究')} className="explore-guide-block">
              <div className="explore-guide-head">
                <Sparkles size={13} className="text-primary" aria-hidden="true" />
                <span>{t('Recommended deep dives', '推荐深入研究')}</span>
                <small>{t('Based on this analysis', '基于本次分析结果')}</small>
              </div>
              <div className="explore-guide-cards">
                {result.guidedNextSteps.slice(0, 3).map((step) => (
                  <button
                    key={step.id}
                    type="button"
                    className="explore-guide-card"
                    onClick={() => handleGuidedAction(step)}
                  >
                    <span className={`explore-guide-icon explore-guide-icon--${step.category}`} aria-hidden="true">
                      {step.category === 'pain' ? <AlertCircle size={14} /> : step.category === 'demand' ? <Lightbulb size={14} /> : step.category === 'price' ? <Tag size={14} /> : <Sparkles size={14} />}
                    </span>
                    <span className="explore-guide-text">
                      <span className="explore-guide-title">{step.title.replace(/「口碑、需求与商业机会」/g, '「需求与体验」')}</span>
                      <span className="explore-guide-desc">
                        {step.description.replace(/「口碑、需求与商业机会」/g, '「需求与体验」')}
                      </span>
                    </span>
                    <span className="explore-guide-arrow" aria-hidden="true">
                      <ArrowRight size={14} />
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Scenario Tabs + Adaptive Panel Grid */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 border-b border-border pb-2.5" role="tablist" aria-label={t('Business analysis scenarios', '业务分析场景')}>
              {EXPLORE_SCENARIO_LIST.map((sc) => {
                const active = activeScenario === sc.id;
                const readyCount = sc.panels.filter((pid) => {
                  const p = panelMap[pid];
                  return p?.metrics.some((m) => m.state === 'ready' || m.state === 'exploratory');
                }).length;
                return (
                  <Button
                    key={sc.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    variant={active ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setActiveScenario(sc.id)}
                  >
                    <Layers size={13} />
                    <span>{t(sc.titleEn, sc.titleZh)}</span>
                    <Badge variant={active ? 'secondary' : 'outline'} className="font-mono text-[10px]">
                      {readyCount}/{sc.panels.length}
                    </Badge>
                  </Button>
                );
              })}
            </div>

            {result.sourceProfile.analyzedDocuments > 0 && activeScenario !== 'overview' && <ExploreResearchSummary key={`${result.studyId}:${activeScenario}`} studyId={result.studyId}
              panelIds={EXPLORE_SCENARIO_LIST.find((scenario) => scenario.id === activeScenario)?.panels}
              title={t('Topic summary', '专题总结')} />}
            {(activeScenario === 'needs' || activeScenario === 'opportunities') && Boolean(result.semanticContext?.opportunityMetrics?.length) && (['P10', 'P14'] as const).map((pid) => panelMap[pid] && <ExplorePanelCard
              key={`${result.studyId}:related:${pid}`} topic="related" query={result.query}
              generatedAt={result.generatedAt}
              panel={{ ...panelMap[pid], metrics: result.semanticContext!.opportunityMetrics!.filter((metric) =>
                pid === 'P10' ? ['PR02', 'PR03', 'OD03', 'OD04'].includes(metric.metric_id) : ['PR13', 'OD16'].includes(metric.metric_id)) }}
              sourceProfile={{ ...result.sourceProfile, analyzedDocuments: result.semanticContext!.opportunityDocuments ?? 0,
                sourceLabel: `${result.sourceProfile.sourceLabel} · 关联资料`,
                impactNotes: [t('This related sample is separate from the core sample used for sentiment and brand voice.', '本卡分母为已判定关联样本；核心口碑、品牌声量和原研究分母保持原值。')] }}
              onOpenEvidence={(evidenceId, title) => setEvidenceState({ studyId: result.studyId, evidenceId, title })} />)}
            <AdaptiveLayerLayout
              group={resolvedGroup}
              onSetOverride={setOverride}
              onClearOverride={clearOverride}
              onResetAll={resetLayer}
              renderFullPanel={(evPanel, headerExtras) => {
                const pid = evPanel.id.replace('explore.', '') as ExplorePanelId;
                const panelData = panelMap[pid];
                if (!panelData) return null;
                return (
                  <ExplorePanelCard
                    key={`${result.studyId}:${activeScenario}:${pid}`}
                    panel={panelData}
                    topic={activeScenario}
                    query={result.query}
                    sourceProfile={result.sourceProfile}
                    generatedAt={result.generatedAt}
                    studyId={result.studyId}
                    projectId={initialProjectId}
                    headerExtras={headerExtras}
                    onOpenEvidence={(evidenceId, title) =>
                      setEvidenceState({ studyId: result.studyId, evidenceId, title })
                    }
                    onRefineQuery={pid === 'P04' ? handleRefineWithTerm : undefined}
                  />
                );
              }}
            />
          </div>
        </>
      )}

      {evidenceState && (
        <ExploreEvidenceModal
          key={`${evidenceState.studyId}:${evidenceState.evidenceId}`}
          studyId={evidenceState.studyId}
          evidenceId={evidenceState.evidenceId}
          title={evidenceState.title}
          panels={result?.studyId === evidenceState.studyId ? [...result.panels,
            ...(panelMap.P14 && result.semanticContext?.opportunityMetrics ? [{ ...panelMap.P14, metrics: result.semanticContext.opportunityMetrics }] : [])] : undefined}
          initialIntersections={initialIntersections}
          initialOffset={initialEvidenceId === evidenceState.evidenceId ? initialEvidenceOffset : undefined}
          projectId={initialProjectId}
          sampleCount={result?.studyId === evidenceState.studyId ? result.sourceProfile.analyzedDocuments : undefined}
          onClose={() => setEvidenceState(null)}
        />
      )}
    </section>
  );
}
