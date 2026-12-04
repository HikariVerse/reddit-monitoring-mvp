import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Database, FileText, FolderPlus, Info, Layers, Lock, Sparkles, Unlock } from 'lucide-react';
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
import { ExploreResearchSummary } from './ExploreResearchSummary';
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
          description={t(
            'Discover discussion trends, audiences, semantic topics, and demand signals across archive and live data.',
            '从归档与站内数据中发现讨论趋势、受众、主题和需求线索。',
          )}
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
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="font-semibold text-foreground">{queryText || result.query || t('Full scope', '全范围')}</span>
            {fromDate || toDate ? (
              <span className="text-muted-foreground">{fromDate || t('Start', '起点')} ~ {toDate || t('Now', '至今')}</span>
            ) : (
              <span className="text-muted-foreground">{t('All available dates', '全部可用日期')}</span>
            )}
            <Badge variant="outline" className="text-[10.5px]">
              {profile === 'fast' ? t('Quick', '快速') : t('Deep', '深度')}
            </Badge>
          </div>
          <Button type="button" size="xs" variant="outline" onClick={() => setEditResearch(true)}>
            {t('Edit query & scope', '修改条件')}
          </Button>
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
      {!savedProjectStudy && resolvedSourceMode === 'platforms' && result && (
        <div className="flex flex-wrap items-center justify-end gap-2 text-xs">
          <span className="text-text-secondary">{t('Save to Collections & Queries:', '保存查询至收藏：')}</span>
          <Select controlSize="sm" value={queryWindowMode} onChange={(event) => setQueryWindowMode(event.target.value === 'relative' ? 'relative' : 'fixed')}>
            <option value="fixed">{t('Keep fixed dates', '固定当前日期')}</option>
            <option value="relative">{t('Recent days on rerun', '重跑时取最近天数')}</option>
          </Select>
          {queryWindowMode === 'relative' && (
            <label className="inline-flex items-center gap-1.5">
              <Input controlSize="sm" className="w-20" type="number" min={1} max={3650} value={queryRelativeDays} aria-label={t('Relative window days', '相对窗口天数')}
                onChange={(event) => setQueryRelativeDays(Math.max(1, Math.min(3650, Math.trunc(Number(event.target.value) || 1))))} />
              <span className="text-text-secondary">{t('days (UTC)', '天（UTC）')}</span>
            </label>
          )}
          <Button variant="outline" size="sm" disabled={!platforms.length || (fromDate !== '' && toDate !== '' && fromDate > toDate) || saveQuery.isPending}
            onClick={() => saveQuery.mutate({ kind: 'research', query: queryText.trim(), purpose: purpose.trim(),
              platforms, fromDate, toDate, profile: profile === 'fast' ? 'fast' : 'deep', request: buildResearchRequest(),
              timeWindow: queryWindowMode === 'relative' ? { mode: 'relative', days: queryRelativeDays } : { mode: 'fixed' } })}>
            {t('Save query', '保存研究查询')}
          </Button>
          {saveQuery.isSuccess && <span role="status" className="text-success font-medium">{t('Saved', '已保存')}</span>}
          {saveQuery.isError && <span role="alert" className="text-danger">{formatExploreError(t, saveQuery.error)}</span>}
        </div>
      )}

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
          {platformStudies && (
            <div className="flex flex-wrap gap-2" role="group" aria-label={t('Platform results', '分平台查看结果')}>
              {platformStudies.map(({ platform, study }) => (
                <Button key={platform} type="button" size="sm" variant={activePlatform !== 'compare' && platformResult?.platform === platform ? 'default' : 'outline'}
                  aria-pressed={activePlatform !== 'compare' && platformResult?.platform === platform} disabled={!study} onClick={() => setActivePlatform(platform)}>
                  {t(EXPLORE_PLATFORMS[platform][0], EXPLORE_PLATFORMS[platform][1])} · {study?.sourceProfile.analyzedDocuments.toLocaleString() ?? t('Unavailable', '暂不可用')}
                </Button>
              ))}
              {platformStudies.filter((p) => Boolean(p.study)).length >= 2 && (
                <Button
                  type="button"
                  size="sm"
                  variant={activePlatform === 'compare' ? 'default' : 'outline'}
                  aria-pressed={activePlatform === 'compare'}
                  onClick={() => setActivePlatform('compare')}
                >
                  {t('Side-by-side compare', '跨平台对比')}
                </Button>
              )}
            </div>
          )}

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
          <Card className="border-border/80 bg-muted/15 py-3 shadow-xs">
            <CardContent className="space-y-2.5 px-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Database size={14} className="text-primary" />
                  <strong className="text-foreground">{platformResult ? t(EXPLORE_PLATFORMS[platformResult.platform][0], EXPLORE_PLATFORMS[platformResult.platform][1]) : result.sourceProfile.sourceLabel}</strong>
                  <Badge variant="outline" className="text-xs font-medium tabular-nums">
                    {result.sourceProfile.sampleUnit === 'article_event' ? t('News events', '去重资讯事件') : t('Core sample', '核心有效样本')} {result.sourceProfile.analyzedDocuments.toLocaleString()} · {t('Retrieved candidates', '候选')} {result.sourceProfile.rawDocuments.toLocaleString()}
                  </Badge>
                  {kindCounts && result.sourceProfile.sampleUnit !== 'article_event' && <span className="text-xs text-text-secondary">
                    {t('Posts', '帖子')} {kindCounts.posts} · {t('Actual comments', '实际评论')} {kindCounts.comments}{kindCounts.other > 0 ? ` · ${t('Other', '其他')} ${kindCounts.other}` : ''}
                  </span>}
                  {result.sourceProfile.timeRange.from && (
                    <span className="text-xs text-text-muted">
                      {result.sourceProfile.timeRange.from} ~ {result.sourceProfile.timeRange.to} UTC
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {savedProjectStudy && <Button type="button" size="xs" variant="outline" onClick={() => setEditResearch((previous) => !previous)}>
                    {editResearch ? t('Keep snapshot', '保留当前快照') : t('Update analysis', '更新分析')}
                  </Button>}
                  {!hasOriginProject && onNavigate && research.sourceProfile.analyzedDocuments > 0 && (
                    <Button type="button" size="xs" variant="outline" disabled={saveProject.isPending}
                      aria-busy={saveProject.isPending} onClick={() => saveProject.mutate(research)}>
                      <FolderPlus size={12} />
                      <span>{saveProject.isPending ? t('Saving…', '正在保存…') : t('Save as project', '保存为项目')}</span>
                    </Button>
                  )}
                  {onNavigate && (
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
                      <span>{t('Generate Report from Results', '将结果生成报告')}</span>
                    </Button>
                  )}
                  <Collapsible open={showImpactDetails} onOpenChange={setShowImpactDetails}>
                    <CollapsibleTrigger render={<Button type="button" variant="ghost" size="xs" />}>
                      <Info size={12} />
                      <span>{showImpactDetails ? t('Hide source impact', '收起数据源口径说明') : t('Source impact notes', '查看数据源对结果的影响说明')}</span>
                    </CollapsibleTrigger>
                  </Collapsible>
                </div>
              </div>

              {showImpactDetails && result.sourceProfile.coverage && (() => {
                const coverage = result.sourceProfile.coverage;
                return <p className="m-0 text-xs text-text-secondary">
                  {t('Read from archive', '归档读取')} {coverage.archiveRetrieved.toLocaleString()} · {t('Read from online', '站内读取')} {coverage.onlineRetrieved.toLocaleString()} · {t('Duplicate identities removed', '同一内容身份移除')} {coverage.duplicateIdentities.toLocaleString()}
                  {coverage.countIsLowerBound && ` · ${t('Candidate count is a lower bound', '候选量为下限')}`}
                  {coverage.archive !== 'used' && ` · ${t('Archive was not included', '本次仅使用站内资料')}`}
                </p>;
              })()}
              {result.semanticContext?.relatedEvidence && (
                <Button type="button" size="xs" variant="outline" onClick={() => {
                  const related = result.semanticContext?.relatedEvidence;
                  if (related) setEvidenceState({ studyId: result.studyId, evidenceId: related.id, title: t('Related research material', '关联研究资料') });
                }}>
                  {t('Review related material', '查看关联资料')} · {result.semanticContext.relatedEvidence.member_count}
                </Button>
              )}
              {result.semanticContext?.roles && <p className="m-0 text-xs text-muted-foreground">
                {t('Core', '核心')} {result.semanticContext.roles.core?.member_count ?? 0} · {t('Related', '关联')} {result.semanticContext.roles.related?.member_count ?? 0} · {t('Background', '背景')} {result.semanticContext.roles.background?.member_count ?? 0} · {t('Rejected / duplicate', '排除或重复')} {result.semanticContext.roles.rejected?.member_count ?? 0} · {t('Unconfirmed', '未判定')} {result.semanticContext.roles.unknown?.member_count ?? 0}
              </p>}
              {showImpactDetails && Boolean(result.semanticContext?.coreAliases?.length) && <p className="m-0 text-xs text-muted-foreground">
                {t('Names used to qualify core passages: ', '核心语段准入名称：')}{result.semanticContext!.coreAliases!.join(' · ')}
              </p>}

              {result.sourceProfile.platformBreakdown.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="text-muted-foreground">{t('Source mix:', '样本来源构成：')}</span>
                  {result.sourceProfile.platformBreakdown.map((pb) => (
                    <Badge key={pb.platform} variant="outline" className="font-mono text-[10.5px]">
                      {pb.platform}: {pb.documents.toLocaleString()} ({pb.sharePct}%)
                    </Badge>
                  ))}
                </div>
              )}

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

              {showImpactDetails && (
                <ul className="m-0 list-disc space-y-1 border-t border-border/60 pt-2 pl-4 text-[11.5px] leading-relaxed text-muted-foreground">
                  <li>{result.sourceProfile.sourceLabel} · {t('Analysis time', '本次分析耗时')} {(result.elapsedMs / 1000).toFixed(1)}s</li>
                  {result.retrieval?.archiveQuery && <li>{t('Archive query', '归档检索式')} · {result.retrieval.archiveQuery}</li>}
                  {Boolean(result.retrieval?.onlineTerms.length) && <li>{t('Online terms', '站内检索词')} · {result.retrieval?.onlineTerms.join(' · ')}</li>}
                  {result.retrieval?.warnings.map((warning) => <li key={warning}>{warning}</li>)}
                  {result.sourceProfile.impactNotes.map((note, idx) => (
                    <li key={idx}>{note}</li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          {result.sourceProfile.analyzedDocuments > 0 && (
            <ExploreResearchSummary
              key={`summary:${result.studyId}`}
              studyId={result.studyId}
              title={t('Core research findings', '本次研究的核心发现')}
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
            <section aria-label={t('Guided next steps', '动态探索引导')} className="space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Sparkles size={13} className="text-primary" />
                <span>{t('Guided Next Steps (Tailored to This Analysis)', '基于本次分析结果的下一步挖掘引导')}</span>
              </div>
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-3">
                {result.guidedNextSteps.slice(0, 3).map((step) => (
                  <Card key={step.id} className="gap-2 py-3.5 shadow-2xs transition hover:border-primary/50">
                    <CardContent className="flex h-full flex-col justify-between gap-2 px-3.5">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-foreground">{step.title}</span>
                          <Badge variant={step.priority === 'high' ? 'default' : 'secondary'} className="shrink-0 text-[10px]">
                            {step.priority === 'high' ? t('Key Signal', '重点信号') : step.priority === 'medium' ? t('Drill-down', '深入挖掘') : t('Compare', '交叉验证')}
                          </Badge>
                        </div>
                        <p className="m-0 text-[11px] leading-relaxed text-muted-foreground">
                          {step.description.replace(/「口碑、需求与商业机会」/g, '「需求与体验」')}
                        </p>
                      </div>
                      <div className="flex justify-end pt-1">
                        <Button type="button" variant="outline" size="xs" onClick={() => handleGuidedAction(step)}>
                          <span>{step.actionLabel.replace(/口碑、需求与商业机会/g, '需求与体验')}</span>
                          <ArrowRight size={11} />
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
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
