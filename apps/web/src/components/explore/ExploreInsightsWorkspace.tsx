import { useSnapshotAccess } from '../../api/useSnapshotAccess';
import { ExploreMeaningPicker } from './ExploreMeaningPicker';
import { consumerQuestion } from '../../../../../packages/contracts/src/consumer';
import { ConsumerBoard } from '../ConsumerBoard';
import { ExploreOverviewMatrix } from './ExploreOverviewMatrix';
import { CommerceActionCard } from './CommerceActionCard';
import { ExploreSidebarNav } from './ExploreSidebarNav';
import { ExploreSynthesis } from './ExploreSynthesis';
import { recommendExplorePanels } from './explorePanelRecommend';
import { synthesizeSources } from '../../../../../packages/contracts/src/source-synthesis';
import type { MeaningChoice } from '../../../../../packages/contracts/src/quick-search';
import { useCallback, useMemo, useRef, useState } from 'react';
import { recordExposure, type Exposure, type ReviewState } from './recommendations';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Info, Layers, Lock, Search, Sparkles, Unlock } from 'lucide-react';
import '../../styles/explore.css';
import './explore-modern.css';
import type {
  ExploreAnalyzeRequest,
  ExploreAnalyzeResponse,
  ExploreCapabilitiesResponse,
  ExploreEvidenceResponse,
  ExploreGroupBy,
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
import { Alert } from '../ui/alert';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent } from '../ui/card';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { PageHeader } from '../ui/page-layout';
import { ExploreCapabilityPreview } from './ExploreCapabilityPreview';
import { ExploreControlPanel } from './ExploreControlPanel';
import { ExploreEvidenceModal } from './ExploreEvidenceModal';
import { ExplorePanelCard } from './ExplorePanelCard';
import { ExploreProgressPanel } from './ExploreProgressPanel';
import { ExploreMaterialCheck } from './ExploreMaterialCheck';
import { ExplorePeriods } from "./ExplorePeriods";
import { StudyDates } from './StudyLeads';
import { readingSources, composeReading } from './readingSources';
import { ExploreResearchSummary } from './ExploreResearchSummary';
import { EXPLORE_PANEL_META, EXPLORE_SCENARIO_LIST, EXPLORE_SHORT_NAMES, type ExploreTopicId } from './explorePanelMeta';
import { EXPLORE_PLATFORMS, EXPLORE_SOURCE_OPTIONS, formatExploreError, type ExploreResearchPlatform } from './exploreSources';
import { useAssistantSelection } from '../../lib/assistantContext';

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

export type ResearchExtension={
  dimensions:import('./ExploreSidebarNav').ResearchDimensions;
  content:React.ReactNode;
  pending:React.ReactNode;
  statistics:()=>void;
  study:ExploreAnalyzeResponse;
  actions:React.ReactNode;
  tabs:React.ReactNode;
  edit:()=>void;
  report?:()=>void;
  save?:()=>void;
  reportLabel:string;
}
type WorkspaceProps = {
  extension?:ResearchExtension;
  researchEngine?: {
    active:boolean;
    busy:boolean;
    lockedPlatforms?: Partial<Record<ExploreResearchPlatform, string>>;
    applyMeaning?: (choice: MeaningChoice | null) => void;
    mode:(platforms:ExploreResearchPlatform[],pick:(next:ExploreResearchPlatform[])=>void,empty:boolean)=>React.ReactNode;
    bottom:React.ReactNode;
    options:(req:ExploreAnalyzeRequest,platforms:ExploreResearchPlatform[],pick:(next:ExploreResearchPlatform[])=>void)=>React.ReactNode;
    submit:(req:ExploreAnalyzeRequest)=>void;
    invalidate:()=>void;
    updateDraft:(value:string)=>void;
  };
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

const WIDE_BENTO_PANELS = new Set<ExplorePanelId>(['P01', 'P06', 'P07', 'P14']);

function computeBentoWideSet(ids: readonly ExplorePanelId[]): Set<ExplorePanelId> {
  const wide = new Set<ExplorePanelId>();
  if (ids.length <= 1) {
    ids.forEach((id) => wide.add(id));
    return wide;
  }
  let col = 0;
  let lastCompact: ExplorePanelId | null = null;
  for (const id of ids) {
    if (WIDE_BENTO_PANELS.has(id)) {
      if (col === 1 && lastCompact) wide.add(lastCompact);
      wide.add(id);
      col = 0;
      lastCompact = null;
    } else {
      lastCompact = id;
      col = col === 0 ? 1 : 0;
    }
  }
  if (col === 1 && lastCompact) wide.add(lastCompact);
  return wide;
}

export function ExploreInsightsWorkspace({
  extension,researchEngine,
  embedded = false,
  initialProjectId: originId,
  initialArchiveRefId: linkedId,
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
}: WorkspaceProps) {
  const initialRequest = suppliedRequest ?? initialSavedQuery?.request;
  const initialProjectId = initialRequest?.projectId ?? originId;
  const initialArchiveRefId = initialRequest ? initialRequest.archiveRefId : linkedId;
  const savedWindow = initialSavedQuery ? resolveSavedResearchWindow(initialSavedQuery) : undefined;
  const [queryWindowMode, setQueryWindowMode] = useState<'fixed' | 'relative'>(initialSavedQuery?.timeWindow?.mode ?? 'fixed');
  const [queryRelativeDays] = useState(initialSavedQuery?.timeWindow?.mode === 'relative' ? initialSavedQuery.timeWindow.days : 30);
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
  const [selectedMeaning, setSelectedMeaning] = useState<MeaningChoice | null>(() => {
    const m = initialRequest?.selectedMeaning;
    return m ? { id: m.id, label: m.label, includeTerms: m.includeTerms, excludeTerms: m.excludeTerms } : null;
  });
  const [dateProblem,setDateProblem]=useState(false);
  const [purpose, setPurpose] = useState(initialSavedQuery?.purpose ?? initialRequest?.purpose ??
    savedProjectStudy?.retrieval?.purpose ?? savedProjectStudy?.platformStudies?.find(s=>s.study?.retrieval?.purpose)?.study?.retrieval?.purpose ?? '');
  const [retrievalWidth, setRetrievalWidth] = useState<'exact' | 'balanced' | 'broad'>(initialRequest?.retrievalWidth ?? 'balanced');
  const modelAvailable = useReportModulesQuery().data?.llm.configured === true;
  const [useModelTerms, setUseModelTerms] = useState(initialRequest?.useModelTerms ?? false);
  const [retrievalPlan, setRetrievalPlan] = useState<ResearchRetrievalPlan | undefined>(initialRequest?.retrievalPlan);
  const [preview, setPreview] = useState<{ signature: string; value: ResourceDiscoveryResponse }>();
  const prepareReport = useMutation({
    mutationFn: async () => {
      const request = buildResearchRequest();
      const mergedPlan: ResearchRetrievalPlan | undefined = request.selectedMeaning
        ? {
            aliases: request.retrievalPlan?.aliases ?? [],
            related: [...new Set([...(request.retrievalPlan?.related ?? []), ...(request.selectedMeaning.includeTerms ?? [])])].slice(0, 8),
            exclusions: [...new Set([...(request.retrievalPlan?.exclusions ?? []), ...(request.selectedMeaning.excludeTerms ?? [])])].slice(0, 8),
            ...(request.retrievalPlan?.archiveQuery ? { archiveQuery: request.retrievalPlan.archiveQuery } : {}),
          }
        : request.retrievalPlan;
      return reportsApi.upsertDraft({ template: 'commerce', title: request.query.slice(0, 160), input: {
        delivery: 'standard',
        topic: request.query, focus: request.purpose ?? '', platforms: request.platforms, fromDate, toDate,
        subredditsText: request.subreddits?.join(', ') ?? '', profile: request.profile, sampleLimit: request.limit, retrievalWidth: request.retrievalWidth,
        useModelTerms: request.useModelTerms, retrievalPlan: mergedPlan, analysisFocus:request.analysisFocus,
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
  const [fromDate, setFromDate] = useState(savedWindow?.fromDate ?? initialRequest?.from?.slice(0, 10) ?? '');
  const [toDate, setToDate] = useState(savedWindow?.toDate ?? (initialRequest?.to ? new Date(Date.parse(initialRequest.to) - 86_400_000).toISOString().slice(0, 10) : ''));
  const [groupBy, setGroupBy] = useState<ExploreGroupBy>(initialRequest?.groupBy ?? 'group');
  const [profile, setProfile] = useState<ExploreProfile>(initialSavedQuery?.profile ?? initialRequest?.profile ?? 'fast');
  const [analysisFocus,setAnalysisFocus]=useState<ExploreAnalyzeRequest['analysisFocus']>(initialRequest?.analysisFocus);
  const [commentsOverride, setIncludeComments] = useState<boolean|undefined>(initialRequest?.includeComments);
  const includeComments=commentsOverride ?? (consumerQuestion(queryText)||Boolean(purpose.trim()));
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
  const research = displayedResult ?? effectiveRestored;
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
  type DateChange = { runId: string; platform: ExploreResearchPlatform | null; from: string; to: string };
  const analyzeMut = useMutation({
    mutationFn: ({ payload }: { payload: ExploreAnalyzeRequest; dateChange: DateChange | null }) =>
      liveFetch<ExploreAnalyzeResponse>('/explore/analyze', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    retry: false,
    onSuccess: (study, { payload: request, dateChange }) => {
      const change = dateChange?.runId === request.runId ? dateChange : null;
      const reading=change?.platform && study.platformStudies?.some(s=>s.platform===change.platform && s.study)
        ? change.platform : null;
      if(change){
        setFromDate(change.from);
        setToDate(change.to);
        setQueryWindowMode('fixed');
      }
      setLastScope(request);
      setDisplayedResult(study);
      requestAnimationFrame(()=>requestAnimationFrame(()=>{
        resultBar.current?.scrollIntoView({behavior:'smooth',block:'start'});
      }));
      setActivePlatform(reading);
      setEvidenceState(null);
      rememberScope(study.studyId,reading,embedded);
      setActiveScenario(undefined);
      setFocusPanel(undefined);
      setShowImpactDetails(false);
      setPreview(undefined);
      setEditResearch(false);
      retainProject.reset();
      const destination = projectForRequest(request);
      if (destination && destination === initialProjectId && originProject?.can_edit) {
        retainProject.mutate({ studyId: study.studyId, id: destination, name: (originProject.name || study.query || 'Research').slice(0, 80) });
      }
    },
    onError: (_, { payload: request, dateChange }) => {
      if (dateChange?.runId === request.runId && research) {
        setDateProblem(true);
        rememberScope(research.studyId, activePlatform, embedded);
      }
    },
    onSettled: () => {
      setActiveRun(null);
    },
  });

  // Account changes clear non-session queries. Keep this review local to the
  // original parent snapshot, including when navigating back from a project.
  const researchStudyId = research?.studyId ?? null;
  const reviewKey=useMemo(()=>['explore-review',researchStudyId ?? initialStudyId ?? null] as const,
    [researchStudyId,initialStudyId]);
  type History={exposures:Exposure[]; review:ReviewState};
  const trackExposure=useCallback((study:string,ref:string,page:ExploreEvidenceResponse,filtered:readonly string[])=>{
    queryClient.setQueryData<History>(reviewKey,old=>{
      const next=recordExposure(old?.exposures ?? [],study,ref,page,filtered);
      return next===old?.exposures ? old : {review:old?.review ?? {votes:[]},exposures:next};
    });
  },[queryClient,reviewKey]);
  const reading=extension?.dimensions.active?extension:undefined;
  const sources = useMemo(()=>research ? readingSources(research) : [],[research]);
  const platformResult = sources.find(s=>s.platform === activePlatform && s.study) ?? sources.find(s=>s.study);
  const result = platformResult?.study ?? research;
  const multi = sources.length>1;
  const child = multi && activePlatform && platformResult?.platform===activePlatform ? platformResult.study : null;
  const {denied}=useSnapshotAccess('study',research?.studyId);
  useAssistantSelection('/explore', denied ? {
    studyId:null,projectId:null,evidenceId:null,evidenceStudyId:null,query:null,panel:null,platform:null,
  } : {
    studyId:reading?.study.studyId??(activePlatform?result:research)?.studyId, projectId:resultProjectId,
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

  const panelMap = Object.fromEntries((result?.panels ?? []).map((panel) => [panel.panel_id, panel])) as Record<
    ExplorePanelId,
    ExplorePanelResult | undefined
  >;

  const relevant = (plan?.panels ?? []).filter(pid => panelMap[pid]);
  const sequence = composeReading(platformResult ? [platformResult] : []);
  const preferred = sequence.selected.filter(pid=>relevant.includes(pid));
  const topicRecommendation = recommendExplorePanels(
    research?.query ?? queryText,
    research?.meaningMatrix?.selectedMeaningId ?? lastScope?.selectedMeaning?.id,
    panelMap,
    result?.sourceProfile.sampleUnit === 'article_event',
  );
  const scenario = EXPLORE_SCENARIO_LIST.find(sc => sc.id === activeScenario);
  const recommended = topicRecommendation.panels.length ? topicRecommendation.panels : preferred.length ? preferred : sequence.focus ? relevant.filter(pid=>pid===sequence.focus) : relevant.slice(0,1);
  const panelChoices = scenario ? scenario.panels.filter(pid=>panelMap[pid]) : recommended;
  const selectedPanel = panelChoices.find(pid=>pid===focusPanel);
  const featured = selectedPanel ? [selectedPanel] : panelChoices;
  const viewingGroup = Boolean(scenario && !selectedPanel);

  const roleLabels: Record<string, string> = {
    core: t('Core', '核心'), adjacent: t('Adjacent use', '邻接场景'), promotion: t('Promotion', '促销'),
    channel: t('Channel', '渠道'), incidental: t('Incidental mention', '偶然提及'), related: t('Related', '关联'),
    background: t('Background', '背景'), rejected: t('Rejected or duplicate', '排除或重复'), unknown: t('Unconfirmed', '未判定'),
  };
  const roleRows = Object.entries(result?.semanticContext?.roles ?? {}).filter(([,ref]) => ref.member_count > 0);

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
      selectedMeaning: selectedMeaning ? {
        id: selectedMeaning.id,
        label: selectedMeaning.label,
        ...(selectedMeaning.includeTerms?.length ? { includeTerms: selectedMeaning.includeTerms } : {}),
        ...(selectedMeaning.excludeTerms?.length ? { excludeTerms: selectedMeaning.excludeTerms } : {}),
      } : undefined,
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
  const runExplore = (overridesReq?: Partial<ExploreAnalyzeRequest>, dates?: { from: string; to: string }) => {
    const payload = { ...buildResearchRequest(overridesReq), refresh: Boolean(research), runId: createRunId() };
    const dateChange: DateChange | null = dates ? { ...dates, platform: activePlatform, runId: payload.runId } : null;
    setDateProblem(false);
    if(!embedded && window.location.pathname==='/explore') {
      const url=new URL(window.location.href);
      url.searchParams.set('runId',payload.runId);
      window.history.replaceState(window.history.state,'',url);
    }
    const meta = EXPLORE_SOURCE_OPTIONS.find((source) => source.mode === payload.sourceMode);
    setActiveRun({ runId: payload.runId, query: payload.query, platforms: payload.sourceMode === "platforms" ? platforms : undefined, sourceLabel: meta ? t(meta.titleEn, meta.titleZh) : payload.sourceMode });
    analyzeMut.mutate({ payload, dateChange });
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
    setIncludeComments(undefined);
    setPreview(undefined);
    setRulesCleared(false);
  };

  const updateTopic = (value: string) => {
    if(value.trim()!==queryText.trim())setSelectedMeaning(null);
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
    setSelectedMeaning(scope.selectedMeaning ? { ...scope.selectedMeaning } : null);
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
  const handleRefineWithTerm = (term: string) => {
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
    {onNavigate ? (
      <button type="button" className="ds-btn ds-btn--ghost" onClick={()=>onNavigate('/explore')}>{t('New study','新建研究')}</button>
    ) : (
      <a href="/explore" className="ds-btn ds-btn--ghost">{t('New study','新建研究')}</a>
    )}
  </section>;

  const searchFirst=!embedded&&!hasOriginProject&&!initialSavedQuery&&!initialStudyId&&!result&&!analyzeMut.isPending&&resolvedSourceMode==='platforms';
  const showStudyResults=!!research?.query.trim() && !embedded && !editResearch && !analyzeMut.isPending;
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

      {/* Compact anchor for scrolling to top of results */}
      {result && !editResearch && !analyzeMut.isPending && <div ref={resultBar} tabIndex={-1} />}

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
        researchMode={researchEngine?.mode(platforms,setPlatforms,!!cap&&!cap.liveContentCounts.reddit&&!cap.liveContentCounts.x&&!cap.liveContentCounts.infoStream)}
        researchActive={researchEngine?.active}
        lockedPlatforms={researchEngine?.active ? researchEngine.lockedPlatforms : undefined}
        researchOptions={researchEngine?.active?researchEngine.options(buildResearchRequest(),platforms,setPlatforms):undefined}
        queryText={queryText}
        onQueryChange={value=>{researchEngine?.invalidate();researchEngine?.updateDraft(value);updateTopic(value)}}
        quick={!embedded && !hasOriginProject && resolvedSourceMode === 'platforms' && platforms.length > 0 && !analyzeMut.isPending ? (
          <ExploreMeaningPicker
            query={queryText}
            platforms={platforms}
            fromDate={fromDate || undefined}
            toDate={toDate || undefined}
            selected={selectedMeaning}
            onSelect={(choice) => {
              setSelectedMeaning(choice);
              researchEngine?.applyMeaning?.(choice);
            }}
          />
        ) : undefined}
        purpose={purpose}
        onPurposeChange={value=>{researchEngine?.invalidate();setPurpose(value)}}
        retrievalWidth={retrievalWidth}
        onRetrievalWidthChange={setRetrievalWidth}
        modelAvailable={!researchEngine?.active&&modelAvailable}
        customRules={Boolean(retrievalPlan)}
        useModelTerms={useModelTerms}
        onUseModelTermsChange={setUseModelTerms}
        sourceMode={resolvedSourceMode}
        onSourceModeChange={setSourceMode}
        platforms={platforms}
        onPlatformSet={items=>{researchEngine?.invalidate();setPlatforms(items)}}
        onTogglePlatform={(platform) => {researchEngine?.invalidate();setPlatforms((selected) => selected.includes(platform)
          ? selected.filter((value) => value !== platform) : [...selected, platform])}}
        projects={projects}
        projectId={effectiveProjectId}
        onProjectIdChange={setProjectId}
        subredditsText={subredditsText}
        onSubredditsChange={setSubredditsText}
        fromDate={fromDate}
        onFromDateChange={(value) => { researchEngine?.invalidate();setFromDate(value); setQueryWindowMode('fixed'); }}
        toDate={toDate}
        onToDateChange={(value) => { researchEngine?.invalidate();setToDate(value); setQueryWindowMode('fixed'); }}
        groupBy={groupBy}
        onGroupByChange={setGroupBy}
        profile={profile}
        onProfileChange={setProfile}
        analysisFocus={analysisFocus}
        onFocusChange={setAnalysisFocus}
        includeComments={includeComments}
        onIncludeCommentsChange={value=>{researchEngine?.invalidate();setIncludeComments(value)}}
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
        onSubmit={() => researchEngine?.active?researchEngine.submit(buildResearchRequest()):runExplore()}
        onPreview={resolvedSourceMode === 'platforms' ? () => { setPreview(undefined); previewMutation.mutate(); } : undefined}
        previewBusy={researchEngine?.busy||previewMutation.isPending || prepareReport.isPending}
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

      {result && research && !editResearch && !analyzeMut.isPending && (() => {
        const availablePanels = result.panels
          .map((p) => p.panel_id)
          .filter((id) => result.sourceProfile.sampleUnit !== 'article_event' || id <= 'P08');
        const limitedPanels = result.panels
          .filter((p) => !p.metrics.some((m) => ['ready', 'exploratory'].includes(m.state)) ||
            plan?.findings.some((f) => f.panel === p.panel_id && f.status === 'gap'))
          .map((p) => p.panel_id);
        const crossChecks = multi && !activePlatform
          ? synthesizeSources(
              sources.flatMap(({ study, platform, reason }) => (platform ? [{ platform, study, reason }] : [])),
              plan?.question ?? '',
              sources[0]?.sourceOverlap,
            )
          : [];
        const activeSourceName = platformResult?.platform
          ? t(EXPLORE_PLATFORMS[platformResult.platform][0], EXPLORE_PLATFORMS[platformResult.platform][1])
          : result.sourceProfile.sourceLabel;
        const canvasHeading = selectedPanel
          ? t(EXPLORE_PANEL_META[selectedPanel].titleEn, EXPLORE_SHORT_NAMES[selectedPanel])
          : scenario
            ? t(scenario.titleEn, scenario.titleZh)
            : `${t('Smart picks:', '智能推荐：')}${topicRecommendation.themeLabel}`;
        const canvasSubtitle = selectedPanel
          ? t(EXPLORE_PANEL_META[selectedPanel].subtitleEn, EXPLORE_PANEL_META[selectedPanel].subtitleZh)
          : scenario
            ? t(scenario.descEn, scenario.descZh)
            : topicRecommendation.reason;
        return (
          <>
            {/* Left Sidebar Permanent Dimension Tree (zero modal, instant switching) */}
            <ExploreSidebarNav
              dimensions={extension?.dimensions}
              pending={!!extension&&!availablePanels.length}
              activeTopic={activeScenario}
              focusPanel={selectedPanel}
              recommended={recommended}
              available={extension&&!availablePanels.length?EXPLORE_SCENARIO_LIST.flatMap(g=>g.panels):availablePanels}
              limited={limitedPanels}
              themeLabel={topicRecommendation.themeLabel}
              onSelectRecommended={() => {
                if(extension&&!availablePanels.length){extension.dimensions.choose('study-0');return}
                extension?.statistics();
                setActiveScenario(undefined);
                setFocusPanel(undefined);
              }}
              onChoose={(topic, panel) => {
                extension?.statistics();
                setActiveScenario(topic);
                setFocusPanel(panel);
                if(extension)return;
                requestAnimationFrame(() => {
                  // Keep the inline selector above the sticky study summary in projects.
                  const target = embedded ? '.ex-inline-nav' : '#explore-panel-focus';
                  document.querySelector(target)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                });
              }}
            />

            {/* Unified Sticky Header + Platform Tabs + Sleek Polysemy Matrix */}
            <ExploreOverviewMatrix
              research={reading?.study??research}
              sources={reading?readingSources(reading.study):sources}
              activePlatform={activePlatform}
              primaryDetailPlatform={platformResult?.platform}
              extraTabs={extension?.tabs}
              reportLabel={extension?.reportLabel}
              extraActions={extension?.actions??(onNavigate&&!embedded&&!researchEngine?.active&&!lastScope?.archiveRefId&&<Button size="xs" variant="outline" onClick={()=>{
                const params=new URLSearchParams({view:'atlas',mode:'smart',q:lastScope?.query||research.query,focus:lastScope?.purpose||'',comments:String(lastScope?.includeComments??true)})
                if(lastScope?.from)params.set('from',lastScope.from.slice(0,10))
                if(lastScope?.to)params.set('to',new Date(Date.parse(lastScope.to)-1).toISOString().slice(0,10))
                if(lastScope?.platforms)params.set('channels',lastScope.platforms.join(','))
                if(lastScope?.sourceMode==='archive')params.set('channels','reddit')
                if(lastScope?.projectId){params.set('source','library');params.set('workspace',lastScope.projectId)}
                onNavigate('/explore?'+params)
              }} >智能精读</Button>)}
              dateControl={canRedate ? (
                <StudyDates
                  from={fromDate}
                  to={toDate}
                  onApply={(from, to) => runExplore({
                    ...lastScope,
                    from: from ? from + 'T00:00:00.000Z' : null,
                    to: to ? new Date(Date.parse(to + 'T00:00:00Z') + 86400000).toISOString() : null,
                    cutoff: undefined,
                  }, { from, to })}
                />
              ) : undefined}
              canSaveProject={extension?!!extension.save:Boolean(research && !resultProjectId && onNavigate && research.sourceProfile.analyzedDocuments > 0)}
              savingProject={saveProject.isPending}
              onGenerateReport={extension?extension.report:openReport}
              onSaveProject={extension?extension.save:() => saveProject.mutate({ study: research })}
              onEditScope={extension?.edit??editScope}
              editLabel={extension?'修改条件':savedProjectStudy ? t('Update analysis', '更新分析') : t('Edit scope', '修改条件')}
              onSelectPlatform={selectSource}
              onDrillMeaning={(choice) => {
                setSelectedMeaning(choice);
                runExplore({
                  ...lastScope,
                  selectedMeaning: {
                    id: choice.id,
                    label: choice.label,
                    ...(choice.includeTerms?.length ? { includeTerms: choice.includeTerms } : {}),
                    ...(choice.excludeTerms?.length ? { excludeTerms: choice.excludeTerms } : {}),
                  },
                });
              }}
              onClearMeaning={() => {
                setSelectedMeaning(null);
                runExplore({ ...lastScope, selectedMeaning: undefined });
              }}
            />

            {reading?reading.content:extension&&!availablePanels.length?extension.pending:<>
            {!activeScenario&&!focusPanel&&result?.semanticContext?.consumer && <ConsumerBoard key={result.studyId} review={result.semanticContext.consumer}
              source={result.sourceProfile.sourceLabel} onOpen={(ref,title)=>setEvidenceState({studyId:result.studyId,evidenceId:ref,title})}/>}
            {!activeScenario&&!focusPanel&&result?.semanticContext?.consumer&&<ExploreResearchSummary key={result.studyId} studyId={result.studyId}
                title="跨案例核查 · 触发条件、实际结果与反例"/>}
            {!activeScenario&&!focusPanel&&result.sourceProfile.sampleUnit !== 'article_event' && (
              <CommerceActionCard study={result} onNavigate={onNavigate} />
            )}
            {/* Compact Cross-Source Synthesis Highlight (only in multi-platform overview when valid leads exist) */}
            {!activeScenario&&!focusPanel&&crossChecks.length > 0 && crossChecks[0].status !== 'gap' && (
              <div className="ex-highlights">
                <ExploreSynthesis
                  checks={crossChecks}
                  onEvidence={(studyId, evidenceId, title) => setEvidenceState({ studyId, evidenceId, title })}
                  onPanel={inspectPanel}
                />
              </div>
            )}

            {/* Main Visual Canvas (Chart-First, Zero Redundant Navigation Stack) */}
            <section className="ex-modern-panels" id="explore-panel-focus" tabIndex={-1}>
              <div className="ex-canvas-head">
                <div className="ex-canvas-head-left">
                  <Sparkles size={15} className="text-primary" aria-hidden="true" />
                  <h2 className="ex-canvas-title">{!extension&&result?.semanticContext?.consumer?'补充统计 · '+canvasHeading:canvasHeading}</h2>
                  <span className="ex-canvas-sub">{canvasSubtitle}</span>
                </div>
                <div className="ex-canvas-tools">
                  {extension&&selectedPanel==='P13'&&<Button type="button" size="xs" variant="outline" onClick={()=>extension.dimensions.choose('study-3')}>
                    <Layers size={13}/>{t('Compare in context','同条件比较')}
                  </Button>}
                  {(activeScenario || selectedPanel) && (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => {
                        setActiveScenario(undefined);
                        setFocusPanel(undefined);
                      }}
                    >
                      <ArrowLeft size={12} />
                      <span>{t('Back to smart picks', '返回智能推荐')}</span>
                    </Button>
                  )}
                  <span className="ex-sticky-pill">
                    {activeSourceName} · {result.sourceProfile.analyzedDocuments.toLocaleString()}
                    {result.sourceProfile.sampleUnit === 'article_event' ? t(' events', ' 事件') : t(' core', ' 样本')}
                    {result.sourceProfile.timeRange.from ? ` · ${result.sourceProfile.timeRange.from}–${result.sourceProfile.timeRange.to ?? '…'}` : ''}
                  </span>
                  {result.semanticContext?.relatedEvidence && (
                    <Button type="button" size="xs" variant="ghost" onClick={() => {
                      const related = result.semanticContext?.relatedEvidence;
                      if (related) setEvidenceState({ studyId: result.studyId, evidenceId: related.id, title: t('Related research material', '关联研究资料') });
                    }}>
                      <Layers size={12} />
                      <span>{t('Related', '关联资料')} · {result.semanticContext.relatedEvidence.member_count}</span>
                    </Button>
                  )}
                  <Button type="button" variant="ghost" size="xs" aria-expanded={showImpactDetails}
                    onClick={() => setShowImpactDetails((value) => !value)}>
                    <Info size={12} />
                    <span>{showImpactDetails ? t('Hide scope', '收起口径') : t('Scope & method', '样本口径')}</span>
                  </Button>
                </div>
              </div>

              {result.sourceProfile.analyzedDocuments === 0 && Boolean(cap?.archiveMonths.length) && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300/70 bg-amber-50/70 px-3 py-2 text-xs text-amber-950">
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
                      setFromDate(`${firstMonth}-01`);
                      setToDate(lastDay);
                      editScope();
                    }}
                  >
                    {t('Use available archive dates', '填入可用归档日期')}
                  </Button>
                </div>
              )}

              {showImpactDetails && (
                <Card className="gap-0 overflow-hidden p-0">
                  <CardContent className="p-0">
                    <div className="explore-source-details">
                      <div className="explore-detail-group">
                        <span className="explore-detail-title">{t('Sample composition', '样本构成')}</span>
                        {kindCounts && result.sourceProfile.sampleUnit !== 'article_event' && <p className="explore-detail-note">
                          {t('Core posts', '核心帖子')} {kindCounts.posts} · {t('Comments', '评论')} {kindCounts.comments} · {t('Other', '其他')} {kindCounts.other}
                        </p>}
                        <div className="explore-detail-chips">
                          {result.sourceProfile.platformBreakdown.map((pb) => <span className="explore-detail-chip" key={pb.platform}>
                            {pb.platform} · {pb.documents.toLocaleString()} ({pb.sharePct}%)
                          </span>)}
                        </div>
                        {roleRows.length > 0 && <>
                          <span className="explore-detail-note">{t('Inspect admission decisions by role', '按资料归类核查准入与排除依据')}</span>
                          <div className="explore-detail-chips">
                            {roleRows.map(([role, ref]) => <Button key={role} type="button" size="xs" variant="outline"
                              onClick={() => setEvidenceState({ studyId: result.studyId, evidenceId: ref.id, title: roleLabels[role] ?? role })}>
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
                              <div><dt>{t('Archive posts matched', '归档命中主帖')}</dt><dd>{coverage.archiveMatchedPosts?.toLocaleString() ?? '—'}</dd></div>
                              <div><dt>{t('Read from archive', '归档读取')}</dt><dd className="tabular-nums">{coverage.archiveRetrieved.toLocaleString()}</dd></div>
                              <div><dt>{t('Read from online', '站内读取')}</dt><dd className="tabular-nums">{coverage.onlineRetrieved.toLocaleString()}</dd></div>
                              <div><dt>{t('Duplicate identities removed', '同一内容身份移除')}</dt><dd className="tabular-nums">{coverage.duplicateIdentities.toLocaleString()}</dd></div>
                            </dl>
                          </div>
                        );
                      })()}
                      <div className="explore-detail-group">
                        <span className="explore-detail-title">{t('Retrieval & engine', '检索与引擎')}</span>
                        <dl className="explore-detail-list">
                          <div><dt>{t('Analysis engine', '实际分析引擎')}</dt><dd>{result.sourceProfile.engineLabel}</dd></div>
                          {result.retrieval?.archiveQuery && <div><dt>{t('Archive query', '归档检索式')}</dt><dd className="explore-detail-mono">{result.retrieval.archiveQuery}</dd></div>}
                          {Boolean(result.retrieval?.onlineTerms.length) && <div><dt>{t('Online terms', '站内检索词')}</dt><dd>{result.retrieval?.onlineTerms.join(' · ')}</dd></div>}
                        </dl>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}

              {!featured.length && (
                <p className="explore-reading-gap">
                  {t('No supported panels for this source yet. Switch platform above or edit scope.', '当前来源暂无可展示的图表，请切换上方平台或修改条件。')}
                </p>
              )}

              {featured.length > 0 && (() => {
                const wideSet = computeBentoWideSet(featured);
                return (
                  <div className={`ex-bento-grid ${featured.length > 1 ? 'is-multi' : ''}`}>
                    {featured.map((pid) => (
                      <div
                        key={result.studyId + ':' + pid}
                        data-panel-id={'explore.' + pid}
                        className={`ex-bento-item ${wideSet.has(pid) ? 'ex-bento-wide' : ''}`}
                      >
                        <ExplorePanelCard
                          panel={panelMap[pid]!}
                          topic={viewingGroup ? activeScenario : undefined}
                          query={result.query}
                          sourceProfile={result.sourceProfile}
                          generatedAt={result.generatedAt}
                          question={plan?.question}
                          calendar={panelMap.P01?.metrics.find((m) => m.metric_id === 'SL01')?.data}
                          studyId={result.studyId}
                          projectId={resultProjectId}
                          onOpenEvidence={(evidenceId, title) => setEvidenceState({ studyId: result.studyId, evidenceId, title })}
                          onRefineQuery={pid === 'P04' ? handleRefineWithTerm : undefined}
                        />
                      </div>
                    ))}
                  </div>
                );
              })()}

              {(viewingGroup ? activeScenario === 'needs' : featured.some((pid) => pid === 'P10' || pid === 'P11' || pid === 'P14')) &&
                Boolean(result.semanticContext?.opportunityMetrics?.length) && (
                  <details className="explore-related">
                    <summary>{t('Related sample · separate population', '关联样本 · 独立统计')} · {result.semanticContext?.opportunityDocuments ?? '—'}</summary>
                    {(['P10', 'P14'] as const).map((pid) => panelMap[pid] && (
                      <ExplorePanelCard
                        key={`${result.studyId}:related:${pid}`}
                        topic="related"
                        query={result.query}
                        generatedAt={result.generatedAt}
                        panel={{
                          ...panelMap[pid],
                          metrics: result.semanticContext!.opportunityMetrics!.filter((metric) =>
                            pid === 'P10' ? ['PR02', 'PR03', 'OD03', 'OD04'].includes(metric.metric_id) : ['PR13', 'OD16'].includes(metric.metric_id),
                          ),
                        }}
                        sourceProfile={{
                          ...result.sourceProfile,
                          analyzedDocuments: result.semanticContext!.opportunityDocuments ?? 0,
                          sourceLabel: `${result.sourceProfile.sourceLabel} · 关联资料`,
                          impactNotes: [t('This related sample is separate from the core sample used for sentiment and brand voice.', '本卡分母为已判定关联样本；核心口碑、品牌声量和原研究分母保持原值。')],
                        }}
                        onOpenEvidence={(evidenceId, title) => setEvidenceState({ studyId: result.studyId, evidenceId, title })}
                      />
                    ))}
                  </details>
                )}
            </section>

            {/* Footer Tools: AI Summary & Period Comparison */}
            <div className="ex-footer-tools">
              {!result.semanticContext?.consumer && result.sourceProfile.analyzedDocuments > 0 && (
                <ExploreResearchSummary
                  key={result.studyId + ':' + (viewingGroup ? activeScenario : featured.join('-'))}
                  studyId={result.studyId}
                  panelIds={viewingGroup ? scenario?.panels : featured.length ? featured : undefined}
                  title={t('AI Qualitative Summary', 'AI 归纳当前视图') + ' · ' + activeSourceName}
                />
              )}
              {(!multi || child) && (
                <ExplorePeriods
                  study={result}
                  onEvidence={(evidenceId, title) => setEvidenceState({ studyId: result.studyId, evidenceId, title })}
                />
              )}
            </div>
            </>}
          </>
        );
      })()}

      {!result&&!analyzeMut.isPending&&researchEngine?.bottom}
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
