import { useSnapshotAccess } from '../../api/useSnapshotAccess';
import { FocusName } from './ExploreFocusPicker';
import { ExploreRunTiming } from './ExploreRunTiming';
import { BriefExport } from '../BriefExport';
import { useAssistantSelection } from '../../lib/assistantContext';
import { useCallback, useMemo, useRef, useState } from 'react';
import { recordExposure, type Exposure, type ReviewState } from './recommendations';
import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Database, FileText, FolderPlus, Info, Layers, Lock, Search, Unlock } from 'lucide-react';
import { ExploreDirectory } from './ExploreDirectory';
import '../../styles/explore.css';
import type {
  ExploreAnalyzeRequest,
  ExploreAnalyzeResponse,
  ExploreCapabilitiesResponse,
  ExploreEvidenceResponse,
  ExploreGroupBy,
  ExploreGuidedStep,
  ExplorePanelId,
  ExplorePanelResult,
  ExploreProfile,
  ExploreSourceMode,
  SavedResearchQuery,
} from '../../../../../packages/contracts/src/explore';
import { resolveSavedResearchWindow } from '../../../../../packages/contracts/src/explore';
import { archiveSearchPath } from '@/lib/archiveRoutes';
import { liveFetch } from '@/api/client';
import { reportsApi, useReportModulesQuery, type ResourceDiscoveryResponse } from '@/api/reports';
import type { ResearchRetrievalPlan } from '../../../../../packages/contracts/src/retrieval';
import { ResearchTermEditor } from '../research/ResearchTermEditor';
import { useArchiveReferences, useProjectsQuery } from '@/api/hooks';
import { useI18n } from '@/i18n/translations';
import { AdaptiveLayerLayout } from '../research/AdaptivePanelLayout';
import { resolvePanelGroup, usePanelPreferences } from '../research/panelRegistry';
import { Alert } from '../ui/alert';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent } from '../ui/card';
import { Input } from '../ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { PageHeader } from '../ui/page-layout';
import { Select } from '../ui/select';
import { ExploreCapabilityPreview } from './ExploreCapabilityPreview';
import { ExploreControlPanel } from './ExploreControlPanel';
import { ExploreEvidenceModal } from './ExploreEvidenceModal';
import { ExplorePanelCard } from './ExplorePanelCard';
import { ExploreProgressPanel } from './ExploreProgressPanel';
import { ExploreMaterialCheck } from './ExploreMaterialCheck';
import { ExplorePeriods } from "./ExplorePeriods";
import { QuickExplore } from './QuickExplore';
import { StudyDates, StudyLeads } from './StudyLeads';
import type { QuickSubject } from '../../../../../packages/contracts/src/quick-search';
import { ExploreReading, type TrialAction } from './ExploreReading';
import { readingSources, composeReading } from './readingSources';
import { ExploreResearchSummary } from './ExploreResearchSummary';
import { buildExplorePanelRules, EXPLORE_SCENARIO_LIST, type ExploreTopicId } from './explorePanelMeta';
import { EXPLORE_PLATFORMS, EXPLORE_SOURCE_OPTIONS, formatExploreError, type ExploreResearchPlatform } from './exploreSources';

function createRunId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '');
  }
  return `run_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

// Preserve the root snapshot on refresh. A platform tab is only a reading
// preference and never replaces the stored request or grants source access.
function rememberScope(studyId:string, platform:ExploreResearchPlatform|null, embedded:boolean) {
  const url=new URL(window.location.href);
  if(url.pathname!==(embedded?'/projects':'/explore')) return;
  if(!embedded) {
    url.searchParams.set('studyId',studyId);
    for(const key of ['evidenceId','evidenceOffset','intersect','savedQuery','runId']) url.searchParams.delete(key);
  }
  if(platform) url.searchParams.set('reading',platform);
  else url.searchParams.delete('reading');
  window.history.replaceState(window.history.state,'',url);
}

import type {SelectedReportScope} from '../../../../../packages/contracts/src/report-selection';
type WorkspaceProps = {
  initialSelection?:SelectedReportScope;
  embedded?: boolean;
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
};

export function ExploreInsightsWorkspace({
  embedded = false,
  initialProjectId: originId,
  initialArchiveRefId: linkedId,
  initialStudyId,
  initialEvidenceId,
  initialEvidenceOffset,
  initialIntersections,
  savedProjectStudy,
  initialRequest: suppliedRequest,
  initialSelection,
  initialQuery,
  initialSavedQuery,
  initialPlatforms,
  returnTo,
  onNavigate,
}: WorkspaceProps) {
  const initialRequest = suppliedRequest ?? initialSavedQuery?.request;
  const initialProjectId = initialRequest?.projectId ?? originId;
  const initialArchiveRefId = initialRequest ? initialRequest.archiveRefId : linkedId;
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
  const [inheritProjectScope, setInheritProjectScope] = useState(hasOriginProject && (!initialRequest || Boolean(initialRequest.projectId) || Boolean(initialRequest.archiveRefId)));
  const [editResearch, setEditResearch] = useState(false);
  const [lastScope, setLastScope] = useState<ExploreAnalyzeRequest|undefined>(initialRequest);
  const [rulesCleared, setRulesCleared] = useState(false);
  const defaultSourceMode: ExploreSourceMode =
    hasOriginProject && inheritProjectScope
      ? initialArchiveRefId
        ? 'archive'
        : 'project_content'
      : 'platforms';

  const [queryText, setQueryText] = useState(initialSavedQuery?.query ?? initialRequest?.query ?? initialQuery ?? savedProjectStudy?.query ?? '');
  const [meaning,setMeaning]=useState<{query:string;subject:QuickSubject['id']}>();
  const [dateProblem,setDateProblem]=useState(false);
  const dateRun=useRef<{runId:string;platform:ExploreResearchPlatform|null;from:string;to:string} | null>(null);
  const [purpose, setPurpose] = useState(initialSavedQuery?.purpose ?? initialRequest?.purpose ??
    savedProjectStudy?.retrieval?.purpose ?? savedProjectStudy?.platformStudies?.find(s=>s.study?.retrieval?.purpose)?.study?.retrieval?.purpose ?? '');
  const [retrievalWidth, setRetrievalWidth] = useState<'exact' | 'balanced' | 'broad'>(initialRequest?.retrievalWidth ?? 'balanced');
  const modelAvailable = useReportModulesQuery().data?.llm.configured === true;
  const [useModelTerms, setUseModelTerms] = useState(initialRequest?.useModelTerms ?? false);
  const [retrievalPlan, setRetrievalPlan] = useState<ResearchRetrievalPlan | undefined>(initialRequest?.retrievalPlan);
  const catalogButton = useRef<HTMLButtonElement>(null);
  const trialRef=useRef<TrialAction|undefined>(undefined);
  const [preview, setPreview] = useState<{ signature: string; value: ResourceDiscoveryResponse }>();
  const prepareReport = useMutation({
    mutationFn: async () => {
      const request = buildResearchRequest();
      return reportsApi.upsertDraft({ template: 'commerce', title: request.query.slice(0, 160), input: {
        delivery:request.purpose?.trim() ? 'decision' : undefined,
        topic: request.query, focus: request.purpose ?? '', platforms: request.platforms, fromDate, toDate,
        subredditsText: request.subreddits?.join(', ') ?? '', profile: request.profile, sampleLimit: request.limit, retrievalWidth: request.retrievalWidth,
        useModelTerms: request.useModelTerms, retrievalPlan: request.retrievalPlan, analysisFocus:request.analysisFocus,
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
        platforms: request.platforms, from: request.from, to: request.to, subreddits: request.subreddits,
        verifyArchivePhrase: request.retrievalWidth === 'exact', includeSamples: true, includeCommentsCount: false });
      return { signature: JSON.stringify(request), value };
    },
    retry: false,
    onSuccess: (data) => {
      setPreview(data);
      requestAnimationFrame(() => document.getElementById('explore-preflight')?.scrollIntoView({ block: 'nearest' }));
    },
  });
  const [sourceMode, setSourceMode] = useState<ExploreSourceMode | null>(
    initialRequest?.sourceMode ?? (hasOriginProject ? (initialArchiveRefId ? 'archive' : 'project_content') : null),
  );
  const [platforms, setPlatforms] = useState<ExploreResearchPlatform[]>(() =>
    initialSavedQuery?.platforms ?? initialRequest?.platforms?.filter(p => p !== 'bluesky') ?? savedProjectStudy?.platformStudies?.map(({ platform }) => platform) ?? initialPlatforms ?? ['web', 'reddit', 'x']);
  const [activePlatform, setActivePlatform] = useState<ExploreResearchPlatform | null>(() => {
    const reading = new URLSearchParams(window.location.search).get('reading');
    return savedProjectStudy?.platformStudies?.find(s=>s.study && s.platform===reading)?.platform ?? null;
  });
  const [projectId, setProjectId] = useState(initialProjectId ?? '');
  const [archiveRefId, setArchiveRefId] = useState(initialArchiveRefId ?? '');
  const archiveReferences = useArchiveReferences(archiveRefId ? initialProjectId : undefined);
  const archiveScope = archiveReferences.data?.references.find(ref => ref.id === archiveRefId)?.scope;
  const boundMonths = archiveScope?.months.join(', ');
  const [subredditsText, setSubredditsText] = useState(initialRequest?.subreddits?.join(', ') ?? '');
  const [fromDate, setFromDate] = useState(initialSelection?.request.fromDate ?? savedWindow?.fromDate ?? initialRequest?.from?.slice(0, 10) ?? '');
  const [toDate, setToDate] = useState(initialSelection?.request.toDate ?? savedWindow?.toDate ?? (initialRequest?.to ? new Date(Date.parse(initialRequest.to) - 86_400_000).toISOString().slice(0, 10) : ''));
  const [groupBy, setGroupBy] = useState<ExploreGroupBy>(initialRequest?.groupBy ?? 'group');
  const [profile, setProfile] = useState<ExploreProfile>(initialSavedQuery?.profile ?? initialRequest?.profile ?? 'fast');
  const [analysisFocus,setAnalysisFocus]=useState<ExploreAnalyzeRequest['analysisFocus']>(initialRequest?.analysisFocus);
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
  const [focusPanel, setFocusPanel] = useState<ExplorePanelId>();

  const [activeScenario, setActiveScenario] = useState<ExploreTopicId>();
  const [evidenceState, setEvidenceState] = useState<{ studyId: string; evidenceId: string; title: string } | null>(
    initialStudyId && initialEvidenceId ? { studyId: initialStudyId, evidenceId: initialEvidenceId, title: t('Saved research evidence', '收藏的研究证据') } : null);

  // Live progress run tracking
  const [activeRun, setActiveRun] = useState<{ runId: string; query: string; sourceLabel: string; platforms?: ExploreResearchPlatform[] } | null>(null);

  const [displayedResult, setDisplayedResult] = useState<ExploreAnalyzeResponse | null>(null);

  const originProject = useMemo(
    () => (initialProjectId ? projects.find((p) => p.id === initialProjectId) : undefined),
    [initialProjectId, projects],
  );

  const effectiveRestored = displayedResult ? null : savedProjectStudy ?? null;
  const resolvedSourceMode = sourceMode ?? effectiveRestored?.sourceProfile.sourceMode ?? defaultSourceMode;
  const effectiveProjectId = projectId || projects[0]?.id || '';

  const projectForRequest = (request?: ExploreAnalyzeRequest) => request?.projectId ??
    (embedded && savedProjectStudy && !initialRequest?.projectId ? initialProjectId : undefined);
  const resultProjectId = projectForRequest(lastScope) ?? (!displayedResult && savedProjectStudy ? initialProjectId : undefined);
  const retainProject = useMutation({
    mutationFn: ({ studyId, id, name }: { studyId: string; id: string; name: string }) =>
      liveFetch(`/explore/studies/${encodeURIComponent(studyId)}/project`, {
        method: 'POST', body: JSON.stringify({ name, projectId: id }),
      }),
    retry: false,
    onSuccess: (_, { id }) => {
      void queryClient.invalidateQueries({ queryKey: ['project-explore-study', id] });
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
  });

  const resultBar=useRef<HTMLDivElement>(null);
  const startTime=useRef(0);
  const [frame,setFrame]=useState<{id:string;ms:number}>();
  const analyzeMut = useMutation({
    mutationFn: (payload: ExploreAnalyzeRequest) =>
      liveFetch<ExploreAnalyzeResponse>('/explore/analyze', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    retry: false,
    onSuccess: (study, request) => {
      const change=dateRun.current?.runId===request.runId?dateRun.current:null;
      const reading=change?.platform && study.platformStudies?.some(s=>s.platform===change.platform && s.study)
        ? change.platform : null;
      if(change){
        setFromDate(change.from);
        setToDate(change.to);
        setQueryWindowMode('fixed');
      }
      setLastScope(request);
      setDisplayedResult(study);
      const started=startTime.current;
      requestAnimationFrame(()=>requestAnimationFrame(()=>{
        if(startTime.current!==started)return;
        setFrame({id:study.studyId,ms:Math.round(performance.now()-started)});
        resultBar.current?.scrollIntoView({behavior:'instant',block:'start'});
        resultBar.current?.focus({preventScroll:true});
      }));
      setActivePlatform(reading);
      setEvidenceState(null);
      rememberScope(study.studyId,reading,embedded);
      setActiveScenario(undefined);
      setFocusPanel(undefined);
      setShowImpactDetails(false);
      setPreview(undefined);
      saveQuery.reset();
      setEditResearch(false);
      retainProject.reset();
      const destination = projectForRequest(request);
      if (destination && destination === initialProjectId && originProject?.can_edit) {
        retainProject.mutate({ studyId: study.studyId, id: destination, name: (originProject.name || study.query || 'Research').slice(0, 80) });
      }
    },
    onError: (_,request)=>{
      if(dateRun.current?.runId===request.runId && research){
        setDateProblem(true);
        rememberScope(research.studyId,activePlatform,embedded);
      }
    },
    onSettled: () => {
      dateRun.current=null;
      setActiveRun(null);
    },
  });

  const research = displayedResult ?? effectiveRestored;
  // Account changes clear non-session queries. Keep this review local to the
  // original parent snapshot, including when navigating back from a project.
  const reviewKey=useMemo(()=>['explore-review',research?.studyId ?? initialStudyId ?? null] as const,
    [research?.studyId,initialStudyId]);
  type History={exposures:Exposure[]; review:ReviewState};
  const {data:history}=useQuery<History>({
    queryKey:reviewKey,queryFn:skipToken,gcTime:30*60_000,initialData:{exposures:[],review:{votes:[]}},
  });
  const {review,exposures}=history ?? {review:{votes:[]},exposures:[]};
  const setReview=(value:ReviewState)=>queryClient.setQueryData<History>(reviewKey,
    old=>({review:value,exposures:old?.exposures ?? []}));
  const trackExposure=useCallback((study:string,ref:string,page:ExploreEvidenceResponse,filtered:readonly string[])=>{
    queryClient.setQueryData<History>(reviewKey,old=>{
      const next=recordExposure(old?.exposures ?? [],study,ref,page,filtered);
      return next===old?.exposures ? old : {review:old?.review ?? {votes:[]},exposures:next};
    });
  },[queryClient,reviewKey]);
  const sources = useMemo(()=>research ? readingSources(research) : [],[research]);
  const platformResult = sources.find(s=>s.platform === activePlatform && s.study) ?? sources.find(s=>s.study);
  const result = platformResult?.study ?? research;
  const multi = sources.length>1;
  const child = multi && activePlatform && platformResult?.platform===activePlatform ? platformResult.study : null;
  const childName=activePlatform?t(EXPLORE_PLATFORMS[activePlatform][0],EXPLORE_PLATFORMS[activePlatform][1]):'';
  const {denied}=useSnapshotAccess('study',research?.studyId);
  useAssistantSelection('/explore', denied ? {
    studyId:null,projectId:null,evidenceId:null,evidenceStudyId:null,query:null,panel:null,platform:null,
  } : {
    studyId:(activePlatform?result:research)?.studyId, projectId:resultProjectId,
    evidenceId:evidenceState?.evidenceId, evidenceStudyId:evidenceState?.studyId,
    query:research?.query??queryText, panel:focusPanel, platform:activePlatform,
  });
  const plan = platformResult?.plan;
  const evidenceStudy = sources.find(s=>s.study?.studyId===evidenceState?.studyId)?.study;
  const opportunityPanel = evidenceStudy?.panels.find(p=>p.panel_id==='P14');
  const scale = result?.panels.flatMap((panel) => panel.metrics).find((metric) => metric.metric_id === 'PR01' && ['ready', 'exploratory'].includes(metric.state))?.data;
  const kindCounts = scale && typeof scale.posts === 'number' && typeof scale.comments === 'number'
    ? { posts: scale.posts, comments: scale.comments, other: Math.max(0, Number(scale.documents ?? 0) - scale.posts - scale.comments) } : null;
  const saveProject = useMutation({
    mutationFn: ({study,label}:{study:ExploreAnalyzeResponse;label?:string}) => liveFetch<{ projectId: string }>(
      `/explore/studies/${encodeURIComponent(study.studyId)}/project`,
      { method: 'POST', body: JSON.stringify({ name: [label,study.query.trim()||t('Saved research','已保存的研究')].filter(Boolean).join(' · ').slice(0,80) }) },
    ),
    retry:false,
    onSuccess: ({ projectId: savedId }) => {
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      onNavigate?.(`/projects?view=overview&projectId=${encodeURIComponent(savedId)}`);
    },
  });

  const panelMap = Object.fromEntries((result?.panels ?? []).map(panel=>[panel.panel_id,panel])) as
    Record<ExplorePanelId,ExplorePanelResult|undefined>;

  const relevant = (plan?.panels ?? []).filter(pid => panelMap[pid]);
  const sequence = composeReading(platformResult ? [platformResult] : []);
  const preferred = sequence.selected.filter(pid=>relevant.includes(pid));
  const scenario = EXPLORE_SCENARIO_LIST.find(sc => sc.id === activeScenario);
  const recommended = preferred.length ? preferred : sequence.focus ? relevant.filter(pid=>pid===sequence.focus) : relevant.slice(0,1);
  const panelChoices = scenario ? scenario.panels.filter(pid=>panelMap[pid]) : recommended;
  const selectedPanel = panelChoices.find(pid=>pid===focusPanel);
  const featured = selectedPanel ? [selectedPanel] : recommended;
  const detailsVisible = Boolean(scenario && !selectedPanel);

  const roleLabels: Record<string, string> = {
    core: t('Core', '核心'), adjacent: t('Adjacent use', '邻接场景'), promotion: t('Promotion', '促销'),
    channel: t('Channel', '渠道'), incidental: t('Incidental mention', '偶然提及'), related: t('Related', '关联'),
    background: t('Background', '背景'), rejected: t('Rejected or duplicate', '排除或重复'), unknown: t('Unconfirmed', '未判定'),
  };
  const roleRows = Object.entries(result?.semanticContext?.roles ?? {}).filter(([,ref]) => ref.member_count > 0);

  const scenarioRules = useMemo(() => buildExplorePanelRules(activeScenario ?? 'overview'), [activeScenario]);
  const layerPanelIds = useMemo(() => scenarioRules.map((r) => r.id), [scenarioRules]);
  const { overrides, setOverride, clearOverride, resetLayer } = usePanelPreferences(
    `explore-${result?.studyId ?? 'default'}`,
    layerPanelIds,
  );

  const resolvedGroup = resolvePanelGroup(scenarioRules, panelMap, overrides, t);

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
    const hasReddit = nextMode === 'platforms' && platforms.includes('reddit');
    const subreddits = subredditsText
      .split(/[,，\s]+/)
      .map((s) => s.trim().replace(/^r\//i, ''))
      .filter(Boolean);

    const payload: ExploreAnalyzeRequest = {
      query: nextQuery,
      purpose: purpose.trim() || undefined,
      retrievalWidth,
      useModelTerms: Boolean(nextQuery && useModelTerms && modelAvailable && !retrievalPlan &&
        retrievalWidth !== 'exact' && (nextMode === 'platforms' || nextMode === 'reddit_pool' || (nextMode === 'archive' && !(inheritProjectScope && archiveRefId)))),
      retrievalPlan: nextQuery ? retrievalPlan : undefined,
      sourceMode: nextMode,
      ...(initialRequest?.sourceMode === nextMode ? { sourceIds: initialRequest.sourceIds, batchIds: initialRequest.batchIds,
        supplementalMaterial: initialRequest.supplementalMaterial } : {}),
      platforms: nextMode === 'platforms' ? platforms : undefined,
      projectId:
        nextMode === 'project_content' || (inheritProjectScope && (archiveRefId || initialRequest?.projectId))
          ? (overridesReq?.projectId ?? effectiveProjectId) || undefined
          : undefined,
      archiveRefId: inheritProjectScope && archiveRefId ? archiveRefId : undefined,
      subreddits: (nextMode === 'archive' || nextMode === 'reddit_pool' || nextMode === 'reddit_api' || hasReddit) && subreddits.length > 0 ? subreddits : undefined,
      from: fromDate ? new Date(`${fromDate}T00:00:00Z`).toISOString() : null,
      to: toDate ? new Date(Date.parse(`${toDate}T00:00:00Z`) + 86_400_000).toISOString() : null,
      groupBy,
      profile,
      analysisFocus,
      accelMode: initialRequest?.accelMode,
      useV2Sentiment: initialRequest?.useV2Sentiment,
      includeComments: nextMode === 'archive' || nextMode === 'reddit_pool' || hasReddit ? includeComments : undefined,
      limit: resolvedLimit,
      ...overridesReq,
    };
    return payload;
  };
  const reportFrom = (study:ExploreAnalyzeResponse) => {
    const sp = new URLSearchParams({
      from: 'explore',
      studyId: study.studyId,
      topic: study.query || archiveScope?.query || (resultProjectId === initialProjectId ? originProject?.name : undefined) || '',
    });
    if (resultProjectId) sp.set('projectId', resultProjectId);
    onNavigate?.(`/reports/new?${sp.toString()}`);
  };
  const openReport = research && onNavigate ? () => reportFrom(research) : undefined;
  const runExplore = (overridesReq?: Partial<ExploreAnalyzeRequest>,dates?:{from:string;to:string}) => {
    const payload = { ...buildResearchRequest(overridesReq), refresh: Boolean(research), runId: createRunId() };
    dateRun.current=dates?{...dates,platform:activePlatform,runId:payload.runId}:null;
    setDateProblem(false);
    if(!embedded && window.location.pathname==='/explore') {
      const url=new URL(window.location.href);
      url.searchParams.set('runId',payload.runId);
      window.history.replaceState(window.history.state,'',url);
    }
    const meta = EXPLORE_SOURCE_OPTIONS.find((source) => source.mode === payload.sourceMode);
    setActiveRun({ runId: payload.runId, query: payload.query, platforms: payload.sourceMode === "platforms" ? platforms : undefined, sourceLabel: meta ? t(meta.titleEn, meta.titleZh) : payload.sourceMode });
    startTime.current=performance.now();
    setFrame(undefined);
    analyzeMut.mutate(payload);
  };

  const resetFilters = () => {
    setSubredditsText('');
    setFromDate('');
    setToDate('');
    setGroupBy('group');
    setProfile('fast');
    setAnalysisFocus(undefined);
    setSampleLimitText('2000');
    setRetrievalWidth('balanced');
    setRetrievalPlan(undefined);
    setUseModelTerms(false);
    setIncludeComments(false);
    setPreview(undefined);
    setRulesCleared(false);
  };

  const updateTopic = (value: string) => {
    if(value.trim()!==queryText.trim())setMeaning(undefined);
    if (value.trim() !== queryText.trim() && retrievalPlan) {
      setRetrievalPlan(undefined);
      setUseModelTerms(false);
      setRulesCleared(true);
    }
    setQueryText(value);
  };

  const priorRunMode=useRef(queryWindowMode);
  const cancelChanges = () => {
    setQueryWindowMode(priorRunMode.current);
    // Some restored snapshots predate saved request metadata. Cancel edits
    // without turning reconstructed defaults into a runnable saved request.
    const scope:Partial<ExploreAnalyzeRequest>=lastScope ?? {
      query:savedProjectStudy?.query ?? initialQuery ?? '',
      purpose:savedProjectStudy?.retrieval?.purpose ?? savedProjectStudy?.platformStudies?.find(s=>s.study?.retrieval?.purpose)?.study?.retrieval?.purpose,
      platforms:savedProjectStudy?.platformStudies?.map(s=>s.platform) ?? initialPlatforms,
      projectId:initialProjectId,archiveRefId:initialArchiveRefId,
      sourceMode:hasOriginProject ? (initialArchiveRefId?'archive':'project_content') : undefined,
    };
    setQueryText(scope.query ?? '');
    setPurpose(scope.purpose ?? '');
    setRetrievalPlan(scope.retrievalPlan);
    setUseModelTerms(Boolean(scope.useModelTerms));
    setRetrievalWidth(scope.retrievalWidth ?? 'balanced');
    setPlatforms(scope.platforms?.filter(p => p !== 'bluesky') ?? ['web', 'reddit', 'x']);
    setSourceMode(scope.sourceMode ?? null);
    setProjectId(scope.projectId ?? initialProjectId ?? '');
    setArchiveRefId(scope.archiveRefId ?? '');
    setInheritProjectScope(Boolean(initialProjectId && scope.projectId === initialProjectId));
    setSubredditsText(scope.subreddits?.join(', ') ?? '');
    setIncludeComments(Boolean(scope.includeComments));
    setFromDate(scope.from?.slice(0, 10) ?? '');
    setToDate(scope.to ? new Date(Date.parse(scope.to) - 86_400_000).toISOString().slice(0, 10) : '');
    setGroupBy(scope.groupBy ?? 'group');
    setProfile(scope.profile ?? 'fast');
    setAnalysisFocus(scope.analysisFocus);
    setSampleLimitText(String(scope.limit ?? 2000));
    setEditResearch(false);
    setRulesCleared(false);
    setPreview(undefined);
    analyzeMut.reset();
    previewMutation.reset();
  };

  const returnToScope=()=>{
    setPreview(undefined);
    requestAnimationFrame(()=>{
      const field=document.querySelector<HTMLButtonElement>('.explore-platform-card[aria-checked=true]');
      field?.scrollIntoView({block:'center'});
      field?.focus({preventScroll:true});
    });
  };
  const editScope = () => {
    if(research){
      if(!editResearch)priorRunMode.current=queryWindowMode;
      setEditResearch(true);
    }
    requestAnimationFrame(() => {
      const field = document.querySelector<HTMLInputElement>('.explore-search-input');
      field?.scrollIntoView({ block: 'center' });
      field?.focus({ preventScroll: true });
    });
  };

  const selectSource = (platform: ExploreResearchPlatform | null) => {
    setActivePlatform(platform);
    setEvidenceState(null);
    if(research) rememberScope(research.studyId,platform,embedded);
    setActiveScenario(undefined);
    setFocusPanel(undefined);
    setShowImpactDetails(false);
  };
  const inspectPanel = (panel: ExplorePanelId, platform?:ExploreResearchPlatform) => {
    selectSource(platform ?? null);
    setActiveScenario(EXPLORE_SCENARIO_LIST.find(sc=>sc.panels.includes(panel))?.id);
    setFocusPanel(panel);
    requestAnimationFrame(()=>{
      const target=document.getElementById('explore-panel-focus');
      target?.scrollIntoView({block:'start'});
      target?.focus({preventScroll:true});
    });
  };
  const reviewTrialPlan = (plan:ResearchRetrievalPlan) => {
    setRetrievalPlan(plan);
    setRulesCleared(false);
    setPreview(undefined);
    setUseModelTerms(false);
    setShowAdvanced(true);
    priorRunMode.current=queryWindowMode;
    setEditResearch(true);
    requestAnimationFrame(()=>{
      const editor=document.querySelector<HTMLDetailsElement>('.explore-page-wrap [data-term-editor]');
      if (editor) editor.open=true;
      editor?.scrollIntoView({block:'center'});
      editor?.querySelector('summary')?.focus({preventScroll:true});
    });
  };
  const handleGuidedAction = (step:ExploreGuidedStep,studyId:string,platform?:ExploreResearchPlatform) => {
    if (step.evidenceRefId) {
      setEvidenceState({studyId,evidenceId:step.evidenceRefId,title:step.title});
    } else if (step.suggestedQuery || step.suggestedSourceMode) {
      if (step.suggestedQuery?.startsWith(queryText.trim()+' ') && trialRef.current) {
        trialRef.current(step.suggestedQuery.slice(queryText.trim().length).trim(),studyId);
        return;
      }
      if (step.suggestedSourceMode && !inheritProjectScope) setSourceMode(step.suggestedSourceMode);
      if (step.suggestedQuery) updateTopic(step.suggestedQuery);
      editScope();
    } else if (step.targetPanelId) inspectPanel(step.targetPanelId,platform);
  };

  const handleRefineWithTerm = (term: string) => {
    if (trialRef.current) return trialRef.current(term,result?.studyId);
    if (retrievalPlan) {
      const related=[...new Set([...retrievalPlan.related,term])];
      return reviewTrialPlan(related.length<=8 && term.length<=80 ? {...retrievalPlan,related} : retrievalPlan);
    }
    const base = queryText.trim();
    const next = base ? (base.toLowerCase().includes(term.toLowerCase()) ? base : `${base} ${term}`) : term;
    updateTopic(next.slice(0, 256));
    editScope();
  };

  const returnTarget = returnTo || (initialProjectId ? `/projects?view=overview&projectId=${encodeURIComponent(initialProjectId)}` : null);

  if (denied) return <section className="explore-page-wrap">
    <p role="alert">{t('Study unavailable. Check access and snapshot expiry.','研究暂不可用，请核对资料权限和快照有效期。')}</p>
    <button type="button" className="ds-btn" onClick={()=>location.reload()}>{t('Reload','重新读取')}</button>
    <a href="/explore" className="ds-btn ds-btn--ghost">{t('New study','新建研究')}</a>
  </section>;

  const searchFirst=!embedded&&!hasOriginProject&&!initialSavedQuery&&!initialStudyId&&!result&&!analyzeMut.isPending&&resolvedSourceMode==='platforms';
  const showStudyResults=!!research?.query.trim() && !embedded && !editResearch && !analyzeMut.isPending;
  const visibleStudy=child ?? research;
  const studyTerm=lastScope?.query.trim() || research?.query.trim() || '';
  const canRedate=showStudyResults && lastScope?.sourceMode==='platforms' && !lastScope.projectId &&
    !lastScope.archiveRefId && !lastScope.useModelTerms && !lastScope.supplementalMaterial?.length;
  return (
    <section className={searchFirst?'explore-page-wrap explore-search-first':showStudyResults?'explore-page-wrap explore-study-first':'explore-page-wrap'}>
      {/* Project Context Inheritance Banner (when entered from a research study) */}
      {hasOriginProject && (!result || editResearch || Boolean(archiveRefId)) && (!embedded || inheritProjectScope || !savedProjectStudy) && (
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
              {!embedded && <><b>{t('From Study:', '来自研究：')}</b>
                {originProject?.name ?? t('Selected Study', '当前研究')}{' · '}</>}
              {inheritProjectScope
                ? archiveRefId
                  ? t('Locked to this study archive scope', '已继承当前研究的归档范围')
                  : t('Locked to this study data scope', '已继承当前研究的数据范围')
                : t('Independent free exploration mode', '已切换为独立自由探索模式')}
            </span>
              {inheritProjectScope && archiveScope && (
                <span className="break-words text-xs">{[boundMonths, archiveScope.query,
                  archiveScope.subreddits.map(sub => 'r/' + sub).join(', '), archiveScope.from && '≥ ' + archiveScope.from,
                  archiveScope.to && '< ' + archiveScope.to].filter(Boolean).join(' · ')}</span>
              )}
            {(!result || editResearch) && <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={inheritProjectScope}
                onChange={(e) => {
                  const next = e.target.checked;
                  setInheritProjectScope(next);
                  if (next) {
                    setProjectId(initialProjectId ?? '');
                    setArchiveRefId(initialArchiveRefId ?? '');
                    setSourceMode(initialRequest?.projectId ? initialRequest.sourceMode : initialArchiveRefId ? 'archive' : 'project_content');
                    if (initialArchiveRefId && initialRequest?.sourceMode === 'platforms' && !platforms.includes('reddit')) {
                      setPlatforms([...platforms, 'reddit']);
                    }
                  } else {
                    setArchiveRefId('');
                    setSourceMode('platforms');
                  }
                }}
              />
              <span>{t('Keep study scope', '沿用当前研究范围')}</span>
            </label>}
          </div>
          {!embedded && inheritProjectScope && initialProjectId && archiveRefId && onNavigate && (
            <Button type="button" size="sm" variant="outline" onClick={() => onNavigate(archiveSearchPath(initialProjectId, archiveRefId))}>
              <Search size={14} />{t('Search archive posts', '检索归档原文')}
            </Button>
          )}
          {!embedded && returnTarget && onNavigate && (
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
      {searchFirst && <h1 className="sr-only">{t('Search and explore', '搜索与探索')}</h1>}
      {showStudyResults && <h1 className="sr-only">{t('Research results','探索结果')} · {studyTerm}</h1>}
      {!savedProjectStudy && !searchFirst && !showStudyResults && (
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
        <div ref={resultBar} tabIndex={-1} className="explore-result-bar" role="region"
          aria-label={t('Analysis results','分析结果')}>
          <div className="explore-query-main">
            <Search size={15} className="explore-query-icon" aria-hidden="true" />
            <span className="explore-query-text">{research?.query || result.query || t('Full scope', '全范围')}</span>
            {!multi && <span className="em-admitted">{platformResult?.platform?t(EXPLORE_PLATFORMS[platformResult.platform][0],EXPLORE_PLATFORMS[platformResult.platform][1]):result.sourceProfile.sourceLabel}
              {' · '}{result.sourceProfile.analyzedDocuments.toLocaleString()}{result.sourceProfile.sampleUnit==='article_event'?t(' events',' 个事件'):t(' core items',' 篇核心原文')}</span>}
            {lastScope?.analysisFocus && <Badge variant="outline"><FocusName value={lastScope.analysisFocus}/></Badge>}
            {lastScope?.retrievalPlan && <span>{t('Reviewed terms','自定义检索规则')}</span>}
            {multi && <span>{t('Original scope','原研究范围')} · {sources.filter(s=>s.study).length}/{sources.length} {t('sources ready','个平台已完成')}</span>}
          </div>
          <div className="explore-query-actions">
            {research && !resultProjectId && onNavigate && research.sourceProfile.analyzedDocuments > 0 && (
              <Button type="button" size="xs" variant="outline" disabled={saveProject.isPending}
                aria-busy={saveProject.isPending} onClick={() => saveProject.mutate({study:research})}>
                <FolderPlus size={12} />
                <span>{saveProject.isPending ? t('Saving…', '正在保存…') : t('Save as project', '保存为项目')}{multi && t(' · all platforms',' · 全部平台')}</span>
              </Button>
            )}
            {research?.studyId && onNavigate && (
              <Button type="button" size="xs" variant="outline" onClick={() =>
                onNavigate('/settings?tab=automation&studyId='+encodeURIComponent(research.studyId))}>
                {t('Schedule report · all sources','周期报告 · 全部来源')}
              </Button>
            )}
            {openReport && (
              <Button type="button" size="xs" onClick={openReport}>
                <FileText size={12} />
                <span>{t('Generate Report', '生成研究报告')}{multi && t(' · all platforms',' · 全部平台')}</span>
              </Button>
            )}
            <Button type="button" size="xs" variant="outline" onClick={editScope}>
              {savedProjectStudy ? t('Update analysis', '更新分析') : t('Edit query & scope', '修改条件')}
            </Button>
            {research?.studyId && <BriefExport kind="study" id={research.studyId}/>}
          </div>
            {!savedProjectStudy && resolvedSourceMode === 'platforms' && (
              <details className="explore-save-details">
              <summary>{t('Save search settings','保存查询条件')}</summary>
              <div className="explore-query-repeat">
                <span>{t("Save these settings to rerun","保存条件，方便再次查询")}</span>
                <Select aria-label={t('Dates on rerun', '重跑日期')} controlSize="sm" value={queryWindowMode}
                  onChange={(event) => { saveQuery.reset(); setQueryWindowMode(event.target.value === 'relative' ? 'relative' : 'fixed'); }}>
                  <option value="fixed">{t('Fixed dates', '固定当前日期')}</option>
                  <option value="relative">{t('Recent days on rerun', '重跑取最近天数')}</option>
                </Select>
                {queryWindowMode === 'relative' && (
                  <Input controlSize="sm" className="w-16" type="number" min={1} max={3650} value={queryRelativeDays}
                    aria-label={t('Relative window days', '相对窗口天数')}
                    onChange={(event) => { saveQuery.reset(); setQueryRelativeDays(Math.max(1, Math.min(3650, Math.trunc(Number(event.target.value) || 1)))); }} />
                )}
                <Button variant="outline" size="xs"
                  disabled={!platforms.length || (fromDate !== '' && toDate !== '' && fromDate > toDate) || saveQuery.isPending || saveQuery.isSuccess}
                  onClick={() => saveQuery.mutate({ kind: 'research', query: queryText.trim(), purpose: purpose.trim(),
                    platforms, fromDate, toDate, profile: profile === 'fast' ? 'fast' : 'deep', request: buildResearchRequest(),
                    timeWindow: queryWindowMode === 'relative' ? { mode: 'relative', days: queryRelativeDays } : { mode: 'fixed' } })}>
                  {t('Save query', '保存研究查询')}
                </Button>
                {saveQuery.isSuccess && <div role="status" className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-medium text-success">{t('Research query saved', '研究查询已保存')}</span>
                  <a className="underline underline-offset-2" href="/workspace?tab=queries">{t('View saved queries', '查看已保存查询')}</a>
                </div>}
                {saveQuery.isError && <span role="alert" className="text-[11px] text-danger">{formatExploreError(t, saveQuery.error)}</span>}
              </div>
              </details>
            )}
          {displayedResult && lastScope?.runId && <ExploreRunTiming runId={lastScope.runId}
            studyId={displayedResult.studyId} firstFrameMs={frame?.id===displayedResult.studyId?frame.ms:undefined}/>}
        </div>
      )}

      {archiveRefId && !archiveScope && <div role="status" className="flex flex-wrap items-center gap-2 text-xs">
        {archiveReferences.isPending ? t('Checking archive scope…', '正在核对归档范围…') : <>
          {t('Cannot confirm this archive link. Check the link and your access before rerunning.', '无法确认归档关联。请核对归档和权限后再分析。')}
          <Button size="xs" variant="outline" disabled={archiveReferences.isFetching} onClick={() => void archiveReferences.refetch()}>
            {t('Check again', '重新核对')}
          </Button>
        </>}
      </div>}
      {/* Search, quick prompts and data scope */}
      {editResearch && result && !analyzeMut.isPending && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span>{t('The previous result stays unchanged until you run again.', '重新探索前，原分析快照保持不变。')}</span>
          {lastScope?.analysisFocus && <Button type="button" variant="outline" size="sm"
            disabled={!analysisFocus} onClick={()=>setAnalysisFocus(undefined)}>{t('Select all topics','改为全部专题')}</Button>}
          <Button type="button" variant="outline" size="sm" onClick={cancelChanges}>
            {t('Keep snapshot', '保留当前快照')}
          </Button>
        </div>
      )}
      {(!result || editResearch) && queryWindowMode === 'relative' && !analyzeMut.isPending && (
        <p role="status" className="m-0 text-xs text-text-secondary">
          {t(`Reruns use the last ${queryRelativeDays} days (UTC)`, `每次重跑使用最近 ${queryRelativeDays} 天（UTC）`)}
        </p>
      )}
      {(!result || editResearch) && !analyzeMut.isPending && <ExploreControlPanel
        searchFirst={searchFirst}
        queryText={queryText}
        onQueryChange={updateTopic}
        quick={!embedded && onNavigate && !hasOriginProject && !initialSavedQuery && !initialStudyId &&
          !initialRequest?.batchIds?.length && !initialRequest?.sourceIds?.length && !initialRequest?.supplementalMaterial &&
          resolvedSourceMode==='platforms' && platforms.length>0 && !subredditsText.trim() && !retrievalPlan &&
          !useModelTerms && !!queryText.trim() && queryText.trim().length<=200 &&
          !(fromDate && toDate && fromDate>toDate) && !preview && !previewMutation.isPending && !analyzeMut.isPending &&
          <QuickExplore restore={initialSelection} onNavigate={onNavigate}
            initialSubject={meaning?.query===queryText.trim()?meaning.subject:'all'}
            onSubject={subject=>setMeaning({query:queryText.trim(),subject})}
            request={{query:queryText.trim(),platforms:[...platforms],
            fromDate:fromDate||undefined,toDate:toDate||undefined}}/>}
        purpose={purpose}
        onPurposeChange={setPurpose}
        retrievalWidth={retrievalWidth}
        onRetrievalWidthChange={setRetrievalWidth}
        modelAvailable={modelAvailable}
        customRules={Boolean(retrievalPlan)}
        useModelTerms={useModelTerms}
        onUseModelTermsChange={setUseModelTerms}
        sourceMode={resolvedSourceMode}
        onSourceModeChange={setSourceMode}
        platforms={platforms}
        onPlatformSet={items=>setPlatforms(items)}
        onTogglePlatform={(platform) => setPlatforms((selected) => selected.includes(platform)
          ? selected.filter((value) => value !== platform) : [...selected, platform])}
        projects={projects}
        projectId={effectiveProjectId}
        onProjectIdChange={setProjectId}
        subredditsText={subredditsText}
        onSubredditsChange={setSubredditsText}
        fromDate={fromDate}
        onFromDateChange={(value) => { setFromDate(value); setQueryWindowMode('fixed'); }}
        toDate={toDate}
        onToDateChange={(value) => { setToDate(value); setQueryWindowMode('fixed'); }}
        groupBy={groupBy}
        onGroupByChange={setGroupBy}
        profile={profile}
        onProfileChange={setProfile}
        analysisFocus={analysisFocus}
        onFocusChange={setAnalysisFocus}
        includeComments={includeComments}
        onIncludeCommentsChange={setIncludeComments}
        scopeLocked={hasOriginProject && inheritProjectScope}
        linkedArchive={archiveScope}
        checkingArchive={Boolean(archiveRefId && !archiveScope)}
        sampleLimitText={sampleLimitText}
        onSampleLimitChange={setSampleLimitText}
        onSampleLimitBlur={handleSampleLimitBlur}
        showAdvanced={showAdvanced}
        onToggleAdvanced={() => setShowAdvanced((v) => !v)}
        onResetFilters={resetFilters}
        capabilities={cap}
        isAnalyzing={analyzeMut.isPending}
        onSubmit={() => runExplore()}
        onPreview={resolvedSourceMode === 'platforms' ? () => { setPreview(undefined); previewMutation.mutate(); } : undefined}
        previewBusy={previewMutation.isPending || prepareReport.isPending}
        advancedChildren={(
          <>
            <ResearchTermEditor
              plan={retrievalPlan}
              disabled={analyzeMut.isPending || previewMutation.isPending}
              proposed={preview?.signature === JSON.stringify(buildResearchRequest()) ? {
                aliases: preview.value.parsedQuery.aliases,
                related: preview.value.parsedQuery.expandedTerms,
                archiveQuery: preview.value.parsedQuery.englishExactQuery ?? undefined,
              } : undefined}
              onApply={(plan) => { setRetrievalPlan(plan); setRulesCleared(false); setPreview(undefined); setUseModelTerms(false); }}
            />
          </>
        )}
        previewContent={resolvedSourceMode === 'platforms' ? (
          <>
            {rulesCleared && <span role="status" className="text-xs text-text-secondary">{t('The topic changed. Review search terms again in advanced settings.', '主题已更改，已移除旧主题的检索规则。可在高级设置重新填写。')}</span>}
            {previewMutation.error && <Alert variant="destructive">{formatExploreError(t, previewMutation.error)}</Alert>}
            {preview?.signature === JSON.stringify(buildResearchRequest()) && (
              <div id="explore-preflight" className="grid gap-3 rounded-md border border-border bg-muted/30 p-4 text-xs">
                <strong role="status">{t('Available material before sample selection', '可用资料预检 · 筛选与去重前')}</strong>
                <ExploreMaterialCheck key={preview.value.discoveryId} data={preview.value} locked={Boolean(archiveRefId)}
                  only={platform=>{setPlatforms([platform]);returnToScope();}}
                  changeDay={day=>{setFromDate(day);setToDate(day);setQueryWindowMode('fixed');returnToScope();}}/>
                {platforms.includes('reddit') && preview.value.archiveChannel.status === 'candidate' &&
                  <p className="m-0 text-text-secondary">{t('Archive phrases are verified during analysis.', '分析时会逐条核对归档短语，实际命中可能更少。')}</p>}
                {preview.value.parsedQuery.ambiguityWarnings.map((warning) => <p key={warning} className="m-0">{warning}</p>)}
                {onNavigate && (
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
      {analyzeMut.error && <Alert variant="destructive">
        {dateProblem && t('The date change failed. Showing the previous result. ','日期更新失败，仍在显示上一次的结果。')}
        {formatExploreError(t, analyzeMut.error)}</Alert>}
      {retainProject.isError && <Alert variant="destructive">
        {t('Analysis completed, but saving to the project failed. Retry saving without rerunning analysis.', '分析已完成，但保存到项目失败。可以单独重试保存，无需重跑分析。')}
        <Button size="sm" variant="outline" onClick={() => retainProject.mutate(retainProject.variables)}>
          {t('Retry save', '重试保存')}
        </Button>
      </Alert>}
      {saveProject.error && <Alert variant="destructive">
        {formatExploreError(t, saveProject.error)}
        <Button size="sm" variant="outline" onClick={()=>saveProject.mutate(saveProject.variables)}>
          {t('Retry save','重试保存')} · {saveProject.variables.label ?? t('Original scope','原研究范围')}
        </Button>
      </Alert>}

      {/* Real-time Stage & Panel Progress Panel while running */}
      {analyzeMut.isPending && activeRun && (
        <ExploreProgressPanel
          key={activeRun.runId}
          runId={activeRun.runId}
          platforms={activeRun.platforms}
          query={activeRun.query}
          sourceLabel={activeRun.sourceLabel}
          analysisFocus={analysisFocus}
          eventsOnly={resolvedSourceMode==='info_stream'}
        />
      )}

      {!result && !analyzeMut.isPending && !(searchFirst&&queryText.trim()) && (
        <ExploreCapabilityPreview hasTopic={!!queryText.trim()}
          onSelectTemplate={(q, p) => {
            if(!queryText.trim())updateTopic(q);
            setPurpose(p);
            editScope();
          }}
        />
      )}

      {result && research && !editResearch && !analyzeMut.isPending && (
        <>
          {savedProjectStudy && <h2 className="text-lg font-semibold">{t('Saved analysis', '已保存的分析')}</h2>}
    
          <ExploreReading key={research.studyId+':'+activePlatform} sources={sources} selected={activePlatform} onSelect={selectSource} exposures={exposures}
            dateControl={canRedate && <StudyDates from={fromDate} to={toDate} apply={(from,to)=>runExplore({
              ...lastScope,from:from?from+'T00:00:00.000Z':null,
              to:to?new Date(Date.parse(to+'T00:00:00Z')+86400000).toISOString():null,
              cutoff:undefined,
            },{from,to})}/>}
            studyResults={showStudyResults && visibleStudy && <StudyLeads key={visibleStudy.studyId}
              studyId={visibleStudy.studyId} analyzed={visibleStudy.sourceProfile.analyzedDocuments}
              subject={meaning?.query===studyTerm?meaning.subject:'all'}
              onSubject={subject=>setMeaning({query:studyTerm,subject})}/>}
            platformActions={child && onNavigate && <div className="explore-platform-actions" role="group"
              aria-label={t('Selected platform actions','当前平台操作')}>
              <span><b>{childName}</b> · {child.sourceProfile.analyzedDocuments.toLocaleString()}
                {child.sourceProfile.sampleUnit==='article_event'?t(' events',' 个事件'):t(' items',' 条有效样本')}</span>
              {child.sourceProfile.analyzedDocuments>0 ? <>
                {!lastScope?.projectId && <Button type="button" size="xs" variant="outline" disabled={saveProject.isPending}
                  onClick={()=>saveProject.mutate({study:child,label:childName})}>
                  <FolderPlus size={12}/>{t('Save separately','单独保存')} {childName}
                </Button>}
                <Button type="button" size="xs" variant="outline" onClick={()=>reportFrom(child)}>
                  <FileText size={12}/>{t('Report only on','只报告')} {childName}
                </Button>
              </> : <Button type="button" size="xs" variant="outline" onClick={editScope}>
                {t('No usable sample. Edit scope','暂无有效样本，修改条件')}
              </Button>}
            </div>}
            scope={lastScope} expandDates={(from,to)=>{
              setFromDate(from);
              setToDate(to);
              setQueryWindowMode('fixed');
              setPreview(undefined);
              editScope();
              requestAnimationFrame(()=>{
                const date=document.querySelector<HTMLInputElement>('.explore-page-wrap input[type=date]');
                date?.scrollIntoView({block:'center'});
                date?.focus({preventScroll:true});
              });
            }}
            review={review} setReview={setReview}
            onReport={openReport} onCatalog={result.panels.length ? ()=>catalogButton.current?.click() : undefined}
            trialRef={trialRef} onApplyPlan={lastScope ? reviewTrialPlan : undefined}
            onEvidence={(studyId,evidenceId,title)=>setEvidenceState({studyId,evidenceId,title})}
            onPanel={inspectPanel} onGuide={handleGuidedAction} onRefine={handleRefineWithTerm}/>
          {(!multi || child) && <ExplorePeriods study={result}
            onEvidence={(evidenceId,title)=>setEvidenceState({studyId:result.studyId,evidenceId,title})}/>}
          <div className="explore-support">
          <Card className="gap-0 overflow-hidden p-0">
            <CardContent className="explore-source-card-body p-0">
              <div className="explore-source-head">
                <div className="explore-source-title">
                  <Database size={14} className="text-primary" aria-hidden="true" />
                  <strong>{platformResult?.platform
                    ? t(EXPLORE_PLATFORMS[platformResult.platform][0], EXPLORE_PLATFORMS[platformResult.platform][1])
                    : result.sourceProfile.sourceLabel}</strong>
                  <span className="tabular-nums">
                    {t('Candidates', '候选')} {result.sourceProfile.rawDocuments.toLocaleString()} · {result.sourceProfile.sampleUnit === 'article_event'
                      ? t('Deduplicated events', '去重事件') : t('Core', '核心')} {result.sourceProfile.analyzedDocuments.toLocaleString()}
                  </span>
                  {result.sourceProfile.isSampled && <Badge variant="outline">{t('Sampled', '抽样')}</Badge>}
                  <span className="explore-source-unit">
                    {result.sourceProfile.timeRange.from
                      ? `${result.sourceProfile.timeRange.from} — ${result.sourceProfile.timeRange.to ?? '…'} UTC · ${result.sourceProfile.timeRange.activeDays} ${t('active days', '个活跃日')}`
                      : t('Date coverage unavailable', '日期覆盖未确认')}
                  </span>
                </div>
                <div className="explore-source-actions">
                  {result.semanticContext?.relatedEvidence && (
                    <Button type="button" size="xs" variant="outline" onClick={() => {
                      const related = result.semanticContext?.relatedEvidence;
                      if (related) setEvidenceState({ studyId: result.studyId, evidenceId: related.id, title: t('Related research material', '关联研究资料') });
                    }}>
                      <Layers size={12} />
                      <span>{t('Related material', '查看关联资料')} · {result.semanticContext.relatedEvidence.member_count}</span>
                    </Button>
                  )}
                  <Button type="button" variant="ghost" size="xs" aria-expanded={showImpactDetails}
                    onClick={() => setShowImpactDetails(value => !value)}>
                    <Info size={12} />
                    {showImpactDetails ? t('Hide scope details', '收起口径说明') : t('Sample composition & methods', '样本构成与方法')}
                  </Button>
                </div>
              </div>
              {result.retrieval?.warnings.map((warning) => <p className="m-0 text-xs text-text-secondary" key={warning}>{warning}</p>)}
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
                      editScope();
                    }}
                  >
                    {t('Use available archive dates', '填入可用归档日期')}
                  </Button>
                </div>
              )}

              {showImpactDetails && (
                <div className="explore-source-details">
                  <div className="explore-detail-group">
                    <span className="explore-detail-title">{t('Sample composition', '样本构成')}</span>
                    {kindCounts && result.sourceProfile.sampleUnit !== 'article_event' && <p className="explore-detail-note">
                      {t('Core posts', '核心帖子')} {kindCounts.posts} · {t('Comments', '评论')} {kindCounts.comments} · {t('Other', '其他')} {kindCounts.other}
                    </p>}
                    <div className="explore-detail-chips">
                      {result.sourceProfile.platformBreakdown.map(pb => <span className="explore-detail-chip" key={pb.platform}>
                        {pb.platform} · {pb.documents.toLocaleString()} ({pb.sharePct}%)
                      </span>)}
                    </div>
                    {roleRows.length > 0 && <>
                      <span className="explore-detail-note">{t('Inspect admission decisions by role', '按资料归类核查准入与排除依据')}</span>
                      <div className="explore-detail-chips">
                        {roleRows.map(([role, ref]) => <Button key={role} type="button" size="xs" variant="outline"
                          onClick={() => setEvidenceState({studyId:result.studyId, evidenceId:ref.id, title:roleLabels[role] ?? role})}>
                          {roleLabels[role] ?? role} · {ref.member_count.toLocaleString()}
                        </Button>)}
                      </div>
                    </>}
                  </div>
                  {result.sourceProfile.coverage && (() => {
                    const coverage = result.sourceProfile.coverage;
                    return (
                      <div className="explore-detail-group">
                        <span className="explore-detail-title">{t('Collection & dedupe', '采集与去重')}</span>
                        <dl className="explore-detail-grid">
                          <div><dt>{t('Archive posts matched','归档命中主帖')}</dt><dd>{coverage.archiveMatchedPosts?.toLocaleString() ?? '—'}</dd></div>
                          <div><dt>{t('Archive status','归档状态')}</dt><dd>{coverage.archive}</dd></div>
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
                        <dt>{t('Analysis engine', '实际分析引擎')}</dt>
                        <dd>{result.sourceProfile.engineLabel}</dd>
                      </div>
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
                      {result.retrieval?.passes?.map((pass,i)=><div key={i}><dt>{pass.source} · {t('Retrieved / added','读取 / 新增')} {pass.read} / {pass.added}</dt><dd>{pass.terms.join(' · ')}</dd></div>)}
                      {Boolean(result.retrieval?.onlineTerms.length) && (
                        <div>
                          <dt>{t('Online terms', '站内检索词')}</dt>
                          <dd>{result.retrieval?.onlineTerms.join(' · ')}</dd>
                        </div>
                      )}
                    </dl>
                    {result.sourceProfile.impactNotes.length > 0 && (
                      <ul className="explore-detail-notes">
                        {result.sourceProfile.impactNotes.map((note, idx) => <li key={idx}>{note}</li>)}
                      </ul>
                    )}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <div className="explore-tool-directory" id="explore-panel-focus" tabIndex={-1}>
            <ExploreDirectory triggerRef={catalogButton} key={result.studyId} source={result.sourceProfile.sourceLabel}
              active={activeScenario} focus={selectedPanel} suggested={recommended}
              available={result.panels.map(p=>p.panel_id).filter(id=>result.sourceProfile.sampleUnit!=='article_event'||id<='P08')}
              limited={result.panels.filter(p=>!p.metrics.some(m=>['ready','exploratory'].includes(m.state)) ||
                plan?.findings.some(f=>f.panel===p.panel_id && f.status==='gap')).map(p=>p.panel_id)}
              onChoose={(topic,panel)=>{ setActiveScenario(topic); setFocusPanel(panel); }}/>
            {!detailsVisible && !featured.length && <p className="explore-reading-gap">
              {t('No supported recommendations. Check the scope or open the analysis directory.','该来源暂缺可推荐的分析项。可核对样本范围或打开分析目录。')}
            </p>}

            {!detailsVisible && featured.map(pid=><div key={result.studyId+pid} data-panel-id={'explore.'+pid}>
              <ExplorePanelCard panel={panelMap[pid]!} query={result.query} sourceProfile={result.sourceProfile} generatedAt={result.generatedAt}
                question={plan?.question} calendar={panelMap.P01?.metrics.find(m=>m.metric_id==='SL01')?.data}
                studyId={result.studyId} projectId={resultProjectId}
                onOpenEvidence={(evidenceId,title)=>setEvidenceState({studyId:result.studyId,evidenceId,title})}
                onRefineQuery={pid==='P04'?handleRefineWithTerm:undefined}/>
            </div>)}
            {detailsVisible && <>
              <p className="m-0 text-xs text-text-secondary">{scenario && t(scenario.descEn, scenario.descZh)}</p>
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
                    question={plan?.question}
                    calendar={panelMap.P01?.metrics.find(m=>m.metric_id==='SL01')?.data}
                    query={result.query}
                    sourceProfile={result.sourceProfile}
                    generatedAt={result.generatedAt}
                    studyId={result.studyId}
                    projectId={resultProjectId}
                    headerExtras={headerExtras}
                    onOpenEvidence={(evidenceId, title) =>
                      setEvidenceState({ studyId: result.studyId, evidenceId, title })
                    }
                    onRefineQuery={pid === 'P04' ? handleRefineWithTerm : undefined}
                  />
                );
              }}
            />
            </>}
            {(detailsVisible ? activeScenario==='needs' : featured.some(pid=>pid==='P10'||pid==='P11'||pid==='P14')) &&
              Boolean(result.semanticContext?.opportunityMetrics?.length) && <details className="explore-related">
              <summary>{t('Related sample · separate population','关联样本 · 独立统计')} · {result.semanticContext?.opportunityDocuments ?? '—'}</summary>
            {(['P10', 'P14'] as const).map((pid) => panelMap[pid] && <ExplorePanelCard
              key={`${result.studyId}:related:${pid}`} topic="related" query={result.query}
              generatedAt={result.generatedAt}
              panel={{ ...panelMap[pid], metrics: result.semanticContext!.opportunityMetrics!.filter((metric) =>
                pid === 'P10' ? ['PR02', 'PR03', 'OD03', 'OD04'].includes(metric.metric_id) : ['PR13', 'OD16'].includes(metric.metric_id)) }}
              sourceProfile={{ ...result.sourceProfile, analyzedDocuments: result.semanticContext!.opportunityDocuments ?? 0,
                sourceLabel: `${result.sourceProfile.sourceLabel} · 关联资料`,
                impactNotes: [t('This related sample is separate from the core sample used for sentiment and brand voice.', '本卡分母为已判定关联样本；核心口碑、品牌声量和原研究分母保持原值。')] }}
              onOpenEvidence={(evidenceId, title) => setEvidenceState({ studyId: result.studyId, evidenceId, title })} />)}
            </details>}
            {result.sourceProfile.analyzedDocuments>0 && <ExploreResearchSummary
              key={result.studyId+':'+(detailsVisible ? activeScenario : featured.join('-'))}
              studyId={result.studyId}
              panelIds={detailsVisible ? scenario?.panels : featured.length ? featured : undefined}
              title={t('Summarize this view','归纳当前明细')+' · '+result.sourceProfile.sourceLabel}/>}
          </div>
          </div>
        </>
      )}

      {evidenceState && (
        <ExploreEvidenceModal
          key={`${evidenceState.studyId}:${evidenceState.evidenceId}`}
          studyId={evidenceState.studyId}
          evidenceId={evidenceState.evidenceId}
          title={evidenceState.title}
          panels={evidenceStudy ? [...evidenceStudy.panels,
            ...(opportunityPanel && evidenceStudy.semanticContext?.opportunityMetrics ? [{ ...opportunityPanel, metrics:evidenceStudy.semanticContext.opportunityMetrics }] : [])] : undefined}
          initialIntersections={initialStudyId === evidenceState.studyId && initialEvidenceId === evidenceState.evidenceId ? initialIntersections : undefined}
          initialOffset={initialStudyId === evidenceState.studyId && initialEvidenceId === evidenceState.evidenceId ? initialEvidenceOffset : undefined}
          projectId={resultProjectId}
          sampleCount={evidenceStudy?.sourceProfile.analyzedDocuments}
          onExposure={trackExposure}
          onClose={() => setEvidenceState(null)}
        />
      )}
    </section>
  );
}
