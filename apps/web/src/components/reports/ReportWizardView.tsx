import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { inferReportPurpose } from '../../../../../packages/contracts/src/report-purpose';
import { PurposeBrief } from './PurposeBrief';
import { ReportIntentAssistant } from './ReportIntentAssistant';
import { commerceSectionOrder } from '../../../../../packages/contracts/src/report-reading';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BarChart3,
  BookMarked,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Compass,
  Database,
  FileSearch,
  Flame,
  Info,
  Lightbulb,
  MessageSquareQuote,
  Newspaper,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Tag,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  reportsApi,
  useCreateReportRunMutation,
  useReportDraftsQuery,
  useReportModulesQuery,
  useUpsertReportDraftMutation,
  type ReportTemplateType,
  type ResourceDiscoveryResponse,
} from '../../api/reports';
import { formatApiError, useProjectsQuery } from '../../api/hooks';
import { useExploreStudy } from '../../api/exploreStudy';
import { ReportStudyScope } from './ReportStudyScope';
import { apiClient } from '../../api/client';
import type { ResearchPlanPreviewResponse } from '../../contracts/api';
import { ResearchKeywordsInput, ResearchScopeFields } from '../research/ResearchScopeFields';
import { Checkbox } from '../ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { ResearchTermEditor } from '../research/ResearchTermEditor';
import { ExploreFocusPicker,FocusNote } from '../explore/ExploreFocusPicker';
import { ResearchRetrievalPlan } from '../../../../../packages/contracts/src/retrieval';
import type { ResearchSupplementalMaterial } from '../../../../../packages/contracts/src/retrieval';
import { Value } from '@sinclair/typebox/value';
import { FeedSelection, ReportCollectionPlanItem, ReportRunCreateInput } from '../../../../../packages/contracts/src/reports';
import type { ReportRunCreateInputType } from '../../../../../packages/contracts/src/reports';
import { EXPLORE_PLATFORMS, type ExploreResearchPlatform } from '../explore/exploreSources';
import { reportReadiness } from './reportReadiness';
import '../../styles/explore.css';
import { BulletinFields, BulletinReview } from './BulletinFields';
import { describeBulletin, readBulletinPath } from '../../../../../packages/contracts/src/feed-scope';

const TEMPLATE_OPTIONS: Array<{ id: ReportTemplateType; label: string; desc: string }> = [
  { id: 'industry', label: '行业情报简报', desc: '基于资讯流与官方动态生成日/周/专题简报' },
  { id: 'commerce', label: '电商市场研究', desc: '聚焦消费者需求、产品痛点、口碑与价格带' },
  { id: 'social', label: '社媒舆情洞察', desc: '聚焦讨论趋势、社区分布、异常事件与态度' },
  { id: 'custom', label: '自定义研究报告', desc: '自由勾选并排序所有可用分析模块' },
];

const SOURCE_MODE_OPTIONS: Array<{ id: 'platforms' | 'stories' | 'archive' | 'reddit_pool' | 'pg_content' | 'project' | 'monitor' | 'explore_study'; label: string }> = [
  { id: 'platforms', label: '按平台研究（资讯、Reddit、X）' },
  { id: 'reddit_pool', label: 'Reddit（归档与站内）' },
  { id: 'archive', label: '历史消费者与社媒讨论（Reddit 归档）' },
  { id: 'pg_content', label: '平台已收集站内讨论' },
  { id: 'stories', label: '平台行业资讯流（去重事件）' },
  { id: 'project', label: '已有研究项目样本' },
  { id: 'explore_study', label: '复用已有探索分析结果' },
  { id: 'monitor', label: '持续监测器窗口数据' },
];

const TEMPLATE_VISUAL_META: Record<
  ReportTemplateType,
  { accent: string; tint: string; badge: string }
> = {
  industry: { accent: '#3c70a8', tint: '#eaf1fa', badge: '行业情报简报' },
  commerce: { accent: '#287f75', tint: '#e6f3ef', badge: '电商市场研究' },
  social: { accent: '#7463a5', tint: '#f0edf8', badge: '社媒舆情洞察' },
  custom: { accent: '#a5773e', tint: '#f8f0e4', badge: '自定义研究报告' },
};

const WIZARD_STEPS = [
  {
    n: 1 as const,
    code: '01',
    title: '定义研究需求',
    desc: '选定业务报告类型，输入核心研究对象、时间范围与关注重点。',
    accent: '#3c70a8',
    tint: '#eaf1fa',
  },
  {
    n: 2 as const,
    code: '02',
    title: '自动发现资料与方案',
    desc: '只读检索平台资讯、社区归档与项目资料，确认主数据源或按需补采。',
    accent: '#287f75',
    tint: '#e6f3ef',
  },
  {
    n: 3 as const,
    code: '03',
    title: '确认目录并开始研究',
    desc: '选择需要的章节，核对生成方式。完成后可查阅原文或导出离线 HTML。',
    accent: '#7463a5',
    tint: '#f0edf8',
  },
];

function WizardStepIllustration({ stepNum, accent }: { stepNum: 1 | 2 | 3; accent: string }) {
  if (stepNum === 1) {
    return (
      <svg viewBox="0 0 48 48" className="rw-step-svg" aria-hidden="true">
        <rect x="6" y="7" width="28" height="34" rx="5" fill="#ffffff" stroke={accent} strokeWidth="1.6" />
        <rect x="12" y="13" width="16" height="3.2" rx="1.5" fill={accent} />
        <rect x="12" y="20" width="14" height="2.4" rx="1.2" fill="#cbd5e1" />
        <rect x="12" y="26" width="10" height="2.4" rx="1.2" fill="#cbd5e1" />
        <circle cx="34" cy="32" r="9" fill={accent} />
        <circle cx="34" cy="32" r="4" fill="none" stroke="#ffffff" strokeWidth="1.7" />
        <circle cx="34" cy="32" r="1.4" fill="#ffffff" />
      </svg>
    );
  }
  if (stepNum === 2) {
    return (
      <svg viewBox="0 0 48 48" className="rw-step-svg" aria-hidden="true">
        <circle cx="24" cy="24" r="17" fill="#ffffff" stroke={accent} strokeWidth="1.5" strokeDasharray="3 2.5" />
        <circle cx="24" cy="24" r="9" fill={accent} opacity="0.16" />
        <path d="M12 16 L24 24 L37 15 M24 24 L34 35" fill="none" stroke={accent} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="12" cy="16" r="3.6" fill={accent} />
        <circle cx="37" cy="15" r="3.6" fill={accent} opacity="0.75" />
        <circle cx="34" cy="35" r="3.6" fill={accent} opacity="0.85" />
        <circle cx="24" cy="24" r="4.5" fill={accent} />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 48 48" className="rw-step-svg" aria-hidden="true">
      <rect x="7" y="6" width="28" height="36" rx="5" fill="#ffffff" stroke={accent} strokeWidth="1.6" />
      <rect x="7" y="6" width="28" height="5" rx="2.5" fill={accent} />
      <rect x="12" y="16" width="18" height="3" rx="1.5" fill={accent} opacity="0.85" />
      <rect x="12" y="23" width="14" height="3" rx="1.5" fill={accent} opacity="0.55" />
      <rect x="12" y="30" width="16" height="3" rx="1.5" fill={accent} opacity="0.35" />
      <circle cx="35" cy="33" r="8.5" fill={accent} />
      <path d="M31.5 33.2 L33.8 35.5 L38.6 30.5" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

interface OutlineSectionMeta {
  icon: typeof Sparkles;
  roleLabel: string;
  roleTone: 'exec' | 'data' | 'action' | 'proof';
  shortHint: string;
}

function getOutlineSectionMeta(sectionId: string, fallbackDesc?: string): OutlineSectionMeta {
  switch (sectionId) {
    case 'executive_summary':
      return { icon: Sparkles, roleLabel: '核心总览', roleTone: 'exec', shortHint: '一页速览研究结论与关键业务判断' };
    case 'scope_overview':
      return { icon: Compass, roleLabel: '必含口径', roleTone: 'proof', shortHint: '时间窗口、有效样本量与统计基准说明' };
    case 'industry_events':
      return { icon: Newspaper, roleLabel: '事件聚合', roleTone: 'data', shortHint: '跨来源去重后的重点动态与报道脉络' };
    case 'industry_topics':
      return { icon: Flame, roleLabel: '热词升温', roleTone: 'data', shortHint: '高频主题聚簇与前后窗口升温词追踪' };
    case 'industry_trend':
    case 'discussion_trend':
      return { icon: TrendingUp, roleLabel: '趋势图表', roleTone: 'data', shortHint: '按时段呈现活跃度走势与来源结构' };
    case 'community_audience':
      return { icon: Users, roleLabel: '受众分布', roleTone: 'data', shortHint: '核心社区阵地、平台占比与互动热度' };
    case 'lexical_features':
    case 'topic_clusters':
      return { icon: BarChart3, roleLabel: '语义聚类', roleTone: 'data', shortHint: '高区分度特征词与中文命名核心话题' };
    case 'sentiment_reputation':
      return { icon: MessageSquareQuote, roleLabel: '口碑态度', roleTone: 'data', shortHint: '正负情感结构、争议焦点与未判单列' };
    case 'active_demand':
    case 'pain_points':
      return { icon: AlertTriangle, roleLabel: '需求痛点', roleTone: 'data', shortHint: '真实求推荐诉求、场景困扰与高频抱怨' };
    case 'price_purchase':
      return { icon: Tag, roleLabel: '价格决策', roleTone: 'data', shortHint: '价位区间关注度与购买链路阶段分布' };
    case 'business_actions':
      return { icon: Lightbulb, roleLabel: '行动建议', roleTone: 'action', shortHint: '分级可执行建议与后续核查验证清单' };
    case 'sources_appendix':
      return { icon: BookMarked, roleLabel: '原文溯源', roleTone: 'proof', shortHint: '数据范围快照与可点击核验的原文证据' };
    default:
      return {
        icon: BarChart3,
        roleLabel: '专题分析',
        roleTone: 'data',
        shortHint: fallbackDesc ? fallbackDesc.slice(0, 26) : '基于已授权样本的专项统计与解读',
      };
  }
}

export function ReportWizardView({
  search,
  onNavigate,
}: {
  search: string;
  onNavigate: (path: string) => void;
}) {
  const sp = useMemo(() => new URLSearchParams(search), [search]);
  const initialTemplate = (['industry', 'commerce', 'social', 'custom'].includes(sp.get('template') || '')
    ? sp.get('template')
    : 'commerce') as ReportTemplateType;
  const urlProjectId = sp.get('projectId') || '';
  const [urlStudyId, setStudyId] = useState(sp.get('studyId') || '');
  const [urlMonitorId, setMonitorId] = useState(sp.get('monitorId') || '');
  const urlDraftId = sp.get('draftId') || '';
  const fromFeed = readBulletinPath(sp);
  const urlSourceGroup = fromFeed.sourceGroup || '';
  const urlStoryView = fromFeed.storyView;
  const urlStoryDate = fromFeed.storyDate || '';
  const urlTopic = fromFeed.topic;
  const [draftRevision, setDraftRevision] = useState<number>();
  const [draftInvalid, setDraftInvalid] = useState(false);
  const [feedSelection, setFeedSelection] = useState(fromFeed.feedSelection);

  const modulesQuery = useReportModulesQuery(true);
  const draftsQuery = useReportDraftsQuery(Boolean(urlDraftId), urlDraftId);
  const projectsQuery = useProjectsQuery(true);
  const upsertDraftMut = useUpsertReportDraftMutation();
  const createRunMut = useCreateReportRunMutation();

  const modules = useMemo(() => modulesQuery.data?.modules ?? [], [modulesQuery.data?.modules]);
  const moduleMap = new Map(modules.map((module) => [module.id, module]));
  const projects = useMemo(() => projectsQuery.data?.projects ?? [], [projectsQuery.data?.projects]);

  const [step, setStep] = useState<1 | 2 | 3>(urlStudyId ? 3 : 1);
  const [draftId, setDraftId] = useState<string | undefined>(urlDraftId || undefined);
  const [template, setTemplate] = useState<ReportTemplateType>(initialTemplate);
  const studyQuery = useExploreStudy(urlStudyId || null);
  const snapshot = studyQuery.data?.response;
  const [topicInput, setTopic] = useState(urlTopic);
  const topic = snapshot?.query ?? topicInput;
  const [withAnalysis, setWithAnalysis] = useState(!fromFeed.feedSelection);
  const aiConfigured = modulesQuery.data?.llm.configured === true;
  const writeWithAI = withAnalysis && aiConfigured;
  const [title, setTitle] = useState('');
  const [mode, setMode] = useState<'comprehensive' | 'recent' | 'continuous'>('comprehensive');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [focusInput, setFocus] = useState<string | undefined>(sp.get('question')?.slice(0,600));
  const [delivery,setDelivery]=useState<NonNullable<ReportRunCreateInputType['delivery']>>('standard');
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Advanced & Context settings
  const [platforms, setPlatforms] = useState<ExploreResearchPlatform[]>(initialTemplate === 'industry' ? ['web'] : ['web', 'reddit', 'x']);
  const [subredditsText, setSubredditsText] = useState('');
  const [sampleLimit, setSampleLimit] = useState(2000);
  const [profile, setProfile] = useState<'fast' | 'deep'>('fast');
  const [useModelTerms, setUseModelTerms] = useState(false);
  const [retrievalWidth, setRetrievalWidth] = useState<'exact' | 'balanced' | 'broad'>('balanced');
  const [retrievalPlan, setRetrievalPlan] = useState<ResearchRetrievalPlan>();
  const [includeComments, setIncludeComments] = useState(false);
  const [projectId, setProjectId] = useState(urlProjectId);
  const [scopeSourceIds, setScopeSourceIds] = useState<string[]>();
  const [scopeBatchIds, setScopeBatchIds] = useState<string[]>();
  const [scopeArchiveRefId, setScopeArchiveRefId] = useState<string>();
  const [scopeSupplementalMaterial, setScopeSupplementalMaterial] = useState<ResearchSupplementalMaterial>();
  const [scopeExecution, setScopeExecution] = useState<Pick<ReportRunCreateInputType, 'groupBy' | 'accelMode' | 'useV2Sentiment' | 'analysisFocus'>>({});
  const [sourceGroup, setSourceGroup] = useState(urlSourceGroup);
  const [storyView, setStoryView] = useState<'latest' | 'hot' | 'digest'>(urlStoryView);
  const [storyDate, setStoryDate] = useState(urlStoryDate);
  const [language, setLanguage] = useState<'zh' | 'en'>('zh');
  const [detailChoice, setDetailChoice] = useState<'full' | 'compact'>();

  // Step 2: Real discovery state
  const [englishQuery, setEnglishQuery] = useState('');
  const [discovering, setDiscovering] = useState(false);
  const [verifyingPhrase, setVerifyingPhrase] = useState(false);
  const [discovery, setDiscovery] = useState<ResourceDiscoveryResponse | null>(null);
  const [discoveryErr, setDiscoveryErr] = useState<string | null>(null);
  const discoverAbortRef = useRef<AbortController | null>(null);

  const [primarySource, setPrimarySource] = useState<
    'platforms' | 'stories' | 'archive' | 'reddit_pool' | 'pg_content' | 'project' | 'monitor' | 'explore_study'
  >(
    urlStudyId
      ? 'explore_study'
      : urlMonitorId
        ? 'monitor'
        : urlProjectId
          ? 'project'
          : fromFeed.feedSelection ? 'stories' : 'platforms',
  );
  const effectiveSource = primarySource === 'platforms' && template === 'industry' && platforms.length === 1 && platforms[0] === 'web'
    ? 'stories' : primarySource;
  const currentProject=projects.find(p=>p.id===projectId);
  const focus = focusInput ?? studyQuery.data?.request.purpose ?? snapshot?.retrieval?.purpose
    ?? currentProject?.research_goal ?? '';
  const reading=inferReportPurpose(focus);
  const isBulletin = effectiveSource === 'stories';
  const pageScope = isBulletin ? feedSelection : undefined;
  const bulletinScope = {storyView, storyDate:storyDate || null, sourceGroup, feedSelection:pageScope};
  const scopeLabel = isBulletin ? discovery?.storiesChannel.label || describeBulletin(bulletinScope) : '';
  const fixedDates = isBulletin && (storyView === 'digest' || !!pageScope);
  const storyRequest = isBulletin ? {
    storyView, storyDate: storyView === 'digest' ? storyDate || new Date().toISOString().slice(0,10) : undefined,
    feedSelection:pageScope, sourceGroup:sourceGroup || undefined,
  } : {};
  const [selectedBatchIds, setSelectedBatchIds] = useState<string[]>([]);

  // Optional Extra Collection (Step 2)
  const [extraCollect, setExtraCollect] = useState(false);
  const [coreCollectSelected, setCoreCollectSelected] = useState(true);
  const [collectionRows, setCollectionRows] = useState<ReportCollectionPlanItem[]>([]);
  const [collectPlatform, setCollectPlatform] = useState<'x' | 'reddit' | 'bluesky'>('x');
  const [collectTargetType, setCollectTargetType] = useState<'keyword' | 'community' | 'account'>('keyword');
  const [collectTargetValue, setCollectTargetValue] = useState('');
  const [collectLimit, setCollectLimit] = useState(100);
  const [collectLookbackDays, setCollectLookbackDays] = useState(7);
  const [confirmedPlan, setConfirmedPlan] = useState<string | null>(null);
  const [collectionPreview, setCollectionPreview] = useState<{ plan: string; results?: Array<{ id: string; result?: ResearchPlanPreviewResponse; error?: string }> }>();

  // Optional Periodic Report Schedule (when mode === 'continuous')
  const [scheduleCadence, setScheduleCadence] = useState<'daily' | 'weekly'>('daily');
  const planSignature = JSON.stringify([topic, focus, template, mode, platforms, fromDate, toDate, englishQuery, projectId,
    extraCollect, collectPlatform, collectTargetType, collectTargetValue, collectLimit, collectLookbackDays, includeComments, scheduleCadence, useModelTerms, retrievalWidth, retrievalPlan, coreCollectSelected, collectionRows,
    primarySource, storyRequest, selectedBatchIds, scopeSourceIds, scopeBatchIds, scopeArchiveRefId, scopeSupplementalMaterial, scopeExecution]);
  const confirmPaidOrTracking = confirmedPlan === planSignature;
  const selectedCollectionItems: ReportCollectionPlanItem[] = !extraCollect || isBulletin || template === 'industry' ? [] : [
    ...(coreCollectSelected ? [{ id: 'core', role: 'core' as const, action: { enabled: true, confirmed: true, platform: collectPlatform,
      targetType: collectTargetType, targetValue: collectTargetValue.trim(), limit: collectLimit, lookbackDays: collectLookbackDays, includeComments } }] : []),
    ...collectionRows.filter((item) => item.action.enabled).map((item) => ({ ...item, action: { ...item.action, confirmed: true } })),
  ];
  const hasSelectedCollection = selectedCollectionItems.length > 0;
  const queryPlan = pageScope ? undefined : retrievalPlan ?? (englishQuery.trim() && (primarySource === 'platforms' || primarySource === 'reddit_pool')
    ? { aliases: [], related: [], exclusions: [], archiveQuery: englishQuery.trim() } : undefined);
  const canExpand = Boolean(modulesQuery.data?.llm.configured) && retrievalWidth !== 'exact' && !queryPlan && effectiveSource === 'platforms';
  const availability = reportReadiness(effectiveSource, discovery, snapshot);
  const detailLevel = detailChoice ?? (availability === 'limited' && !hasSelectedCollection ? 'compact' : 'full');
  const noMaterial = (availability === 'empty' || availability === 'unavailable') && !selectedCollectionItems.some(item => item.role === 'core');
  const canBrief=template==='commerce' && !isBulletin && effectiveSource!=='monitor' && mode!=='continuous' && !extraCollect;
  const brief=canBrief && delivery!=='standard';
  const digest=brief && (delivery==='results' || reading.kind==='digest');
  const fixedProject=effectiveSource==='project' && Boolean(projectId);
  const shortTopic=fixedProject && !urlDraftId && !urlTopic ? '' : topic.trim();
  const briefTitle=(shortTopic || currentProject?.name || '已有研究').slice(0,100)+' · '+
    (digest?'检索简报':reading.kind==='open'?focus.trim().slice(0,85) || '问题短报':reading.label);
  const question=digest ? '只导出检索结果' : focus.trim();
  const needsCheck=brief && !snapshot && !fixedProject && !discovery;
  const projectEmpty=fixedProject && currentProject?.dataset_mode==='batch' && !currentProject.data_summary?.item_count && !currentProject.data_summary?.archive_ref_count;
  const readyToCheck=(!fixedProject || !!currentProject && !projectEmpty) && (digest || !!question && !reading.ambiguity)
    && (snapshot || fixedProject || !!shortTopic) && (effectiveSource!=='platforms'||platforms.length>0)
    && (!fromDate || !toDate || fromDate<=toDate);
  const blocked=discovering || verifyingPhrase || (brief
    ? !readyToCheck || !fixedProject && (availability==='pending' || noMaterial)
    : !modules.length || availability==='pending' || noMaterial);
  const availabilityHint = availability === 'unavailable'
    ? '部分来源未完成检查，其他来源也没有可用结果。请重新匹配或调整范围。'
    : '当前范围没有匹配资料。请修改关键词、扩大时间范围或保存草稿。';
  const goBack = () => {
    discoverAbortRef.current?.abort();
    setDiscovery(null);
    setDiscovering(false);
    setVerifyingPhrase(false);
    setConfirmedPlan(null);
    setSubmitErr(null);
    setStep(1);
  };
  useEffect(() => () => discoverAbortRef.current?.abort(), []);
  const updateCollectionRow = (id: string, patch: Partial<ReportCollectionPlanItem['action']>) => setCollectionRows((rows) =>
    rows.map((row) => row.id === id ? { ...row, action: { ...row.action, ...patch } } : row));

  const previewCollection = async (requestedAt: number) => {
    const until = Math.min(requestedAt, toDate ? Date.parse(`${toDate}T00:00:00Z`) + 86_400_000 : Infinity);
    setCollectionPreview({ plan: planSignature });
    const results = await Promise.all(selectedCollectionItems.map(async ({ id, action }) => {
      try {
        const since = Math.max(fromDate ? Date.parse(`${fromDate}T00:00:00Z`) : -Infinity, until - (action.lookbackDays ?? 7) * 86_400_000);
        const result = await apiClient.previewResearchPlan({ platform: action.platform as 'x' | 'reddit' | 'bluesky',
          targetType: action.targetType === 'keyword' ? 'search' : action.targetType, targetValue: action.targetValue,
          limit: action.limit, includeComments: action.includeComments, from: new Date(since).toISOString(), to: new Date(until).toISOString(),
          projectId: projectId || undefined });
        return { id, result };
      } catch (error) { return { id, error: formatApiError(error) }; }
    }));
    setCollectionPreview({ plan: planSignature, results });
  };

  // Step 3: Ordered sections
  const [manualSections, setSelectedSections] = useState<string[]>([]);
  const defaults = useMemo(
    () => isBulletin ? ['executive_summary','scope_overview','industry_events',
      ...(!pageScope?.cards ? ['industry_topics','industry_trend'] : []), 'business_actions','sources_appendix']
      .filter(id => modules.some(m => m.id === id)) :
      modules.filter((module) => module.defaultForTemplates.includes(template)).map((module) => module.id),
    [isBulletin, modules, pageScope?.cards, template],
  );
  const recommendedSections = template === 'commerce' && !isBulletin
    ? commerceSectionOrder(defaults, focus.trim() || topic) : defaults;
  const selectedSections = manualSections.length ? manualSections : recommendedSections;
  const [submitErr, setSubmitErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const lastStep = useRef(step);
  useEffect(() => {
    if (!submitErr && step === lastStep.current) return;
    lastStep.current = step;
    const target = submitErr ? errorRef.current : formRef.current;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'start' });
  }, [step, submitErr]);
  const [idempotencyKey, setIdempotencyKey] = useState(() => `run_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  const draftHydratedRef = useRef(false);
  const projectHydratedRef = useRef(false);

  // Restore draft if draftId present
  useEffect(() => {
    if (draftHydratedRef.current || !urlDraftId || !draftsQuery.data?.drafts.length) return;
    const found = draftsQuery.data.drafts.find((d) => d.id === urlDraftId);
    if (!found) return;
    const timer = window.setTimeout(() => {
      draftHydratedRef.current = true;
      setDraftId(found.id);
      setDraftRevision(found.revision);
      setTemplate(found.template);
      setTitle(found.title);
      const inp = found.input ?? {};
      if (inp.feedSelection !== undefined) {
        if (!Value.Check(FeedSelection, inp.feedSelection)) { setDraftInvalid(true); return; }
        setFeedSelection(inp.feedSelection);
      } else setFeedSelection(undefined);
      if (typeof inp.topic === 'string') setTopic(inp.topic);
      if (typeof inp.focus === 'string') setFocus(inp.focus);
      if (inp.delivery === 'standard') setDelivery('standard');
      if (typeof inp.skipLlm === 'boolean') setWithAnalysis(!inp.skipLlm);
      if (inp.mode === 'recent' || inp.mode === 'comprehensive' || inp.mode === 'continuous') setMode(inp.mode);
      if (inp.scheduleCadence === 'weekly' || inp.scheduleCadence === 'daily') setScheduleCadence(inp.scheduleCadence);
      if (inp.detailLevel === 'compact' || inp.detailLevel === 'full') setDetailChoice(inp.detailLevel);
      if (inp.language === 'en' || inp.language === 'zh') setLanguage(inp.language);
      if (typeof inp.sampleLimit === 'number' && inp.sampleLimit >= 25 && inp.sampleLimit <= 10000) setSampleLimit(inp.sampleLimit);
      if (typeof inp.subredditsText === 'string') setSubredditsText(inp.subredditsText);
      if (typeof inp.sourceGroup === 'string') setSourceGroup(inp.sourceGroup);
      if (inp.storyView === 'latest' || inp.storyView === 'hot' || inp.storyView === 'digest') setStoryView(inp.storyView);
      if (typeof inp.storyDate === 'string') setStoryDate(inp.storyDate);
      if (typeof inp.englishQuery === 'string') setEnglishQuery(inp.englishQuery);
      if (typeof inp.fromDate === 'string') setFromDate(inp.fromDate);
      if (typeof inp.toDate === 'string') setToDate(inp.toDate);
      const savedPlatforms = (Array.isArray(inp.platforms) ? inp.platforms : [inp.platform])
        .filter((value): value is ExploreResearchPlatform => value === 'web' || value === 'reddit' || value === 'x');
      if (savedPlatforms.length) setPlatforms(savedPlatforms);
      if (inp.profile === 'fast' || inp.profile === 'deep' || inp.profile === 'balanced') setProfile(inp.profile === 'fast' ? 'fast' : 'deep');
      if (typeof inp.useModelTerms === 'boolean') setUseModelTerms(inp.useModelTerms);
      if (Value.Check(ResearchRetrievalPlan, inp.retrievalPlan)) setRetrievalPlan(inp.retrievalPlan);
      if (typeof inp.extraCollect === 'boolean') setExtraCollect(inp.extraCollect);
      if (typeof inp.coreCollectSelected === 'boolean') setCoreCollectSelected(inp.coreCollectSelected);
      if (Array.isArray(inp.collectionRows) && inp.collectionRows.length <= 5 && inp.collectionRows.every((row) => Value.Check(ReportCollectionPlanItem, row))) setCollectionRows(inp.collectionRows);
      if (inp.collectPlatform === 'x' || inp.collectPlatform === 'reddit' || inp.collectPlatform === 'bluesky') setCollectPlatform(inp.collectPlatform);
      if (inp.collectTargetType === 'keyword' || inp.collectTargetType === 'community' || inp.collectTargetType === 'account') setCollectTargetType(inp.collectTargetType);
      if (typeof inp.collectTargetValue === 'string') setCollectTargetValue(inp.collectTargetValue);
      if (typeof inp.collectLimit === 'number') setCollectLimit(inp.collectLimit);
      if (typeof inp.collectLookbackDays === 'number') setCollectLookbackDays(inp.collectLookbackDays);
      if (Value.Check(ReportRunCreateInput.properties.sourceIds, inp.sourceIds)) setScopeSourceIds(inp.sourceIds);
      if (Value.Check(ReportRunCreateInput.properties.batchIds, inp.batchIds)) setScopeBatchIds(inp.batchIds);
      if (typeof inp.archiveRefId === 'string' && Value.Check(ReportRunCreateInput.properties.archiveRefId, inp.archiveRefId)) setScopeArchiveRefId(inp.archiveRefId);
      if (Value.Check(ReportRunCreateInput.properties.supplementalMaterial, inp.supplementalMaterial)) setScopeSupplementalMaterial(inp.supplementalMaterial);
      if (typeof inp.includeComments === 'boolean') setIncludeComments(inp.includeComments);
      const execution: typeof scopeExecution = {};
      for (const key of ['groupBy', 'accelMode', 'useV2Sentiment', 'analysisFocus'] as const) {
        if (Value.Check(ReportRunCreateInput.properties[key], inp[key])) Object.assign(execution, { [key]: inp[key] });
      }
      setScopeExecution(execution);
      if (inp.retrievalWidth === 'exact' || inp.retrievalWidth === 'balanced' || inp.retrievalWidth === 'broad') setRetrievalWidth(inp.retrievalWidth);
      const savedMode = SOURCE_MODE_OPTIONS.find(({ id }) => id === found.plan?.primarySource)?.id;
      if (savedMode === 'explore_study' && typeof inp.studyId === 'string' && inp.studyId) {
        setStudyId(inp.studyId);
        setPrimarySource(savedMode);
        setStep(3);
      } else if (savedMode === 'monitor' && typeof inp.monitorId === 'string' && inp.monitorId) {
        setMonitorId(inp.monitorId);
        setPrimarySource(savedMode);
      } else if (savedMode && savedMode !== 'monitor' && savedMode !== 'explore_study') setPrimarySource(savedMode);
      else if (savedMode) setNotice('原草稿未保留分析标识，请重新核对研究范围。');
      if (found.projectId) setProjectId(found.projectId);
      // Rediscover under current permissions.
      if (found.sections?.length) setSelectedSections(found.sections);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [urlDraftId, draftsQuery.data]);

  // Sync project name into topic if opened from a project
  useEffect(() => {
    if (projectHydratedRef.current || urlDraftId || urlStudyId || !urlProjectId || topic || !projects.length) return;
    const proj = projects.find((p) => p.id === urlProjectId);
    if (proj) {
      const timer = window.setTimeout(() => {
        projectHydratedRef.current = true;
        setTopic(proj.name);
        setTitle(`${proj.name} · 研究报告`);
      }, 0);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [urlProjectId, topic, projects, urlDraftId, urlStudyId]);

  const effectiveTitle = useMemo(() => {
    if (title.trim()) return title.trim();
    if (pageScope && !topic.trim()) return (describeBulletin({
      storyView, storyDate:storyDate || null, sourceGroup, feedSelection:pageScope,
    }).slice(0, 144) + ' · 简报');
    const base = topic.trim().slice(0, 154) || (template === 'industry' ? '行业情报简报' : '专题研究报告');
    const suffix = template === 'industry' ? (storyView === 'digest' ? '日报' : '简报') : '研究报告';
    return base.includes('报告') || base.includes('简报') ? base : `${base}${suffix}`;
  }, [title, topic, template, storyView, storyDate, sourceGroup, pageScope]);

  const runDiscovery = async (opts?: { overrideEnglish?: string; verifyPhrase?: boolean }) => {
    discoverAbortRef.current?.abort();
    const ac = new AbortController();
    discoverAbortRef.current = ac;
    setDiscoveryErr(null);
    setSubmitErr(null);
    setConfirmedPlan(null);
    setDiscovery(null);
    setVerifyingPhrase(Boolean(opts?.verifyPhrase));
    setDiscovering(!opts?.verifyPhrase);

    const subs = subredditsText
      .split(/[,，\s]+/)
      .map((s) => s.trim().replace(/^r\//i, ''))
      .filter(Boolean);

    try {
      const res = await reportsApi.discoverResources(
        {
          topic: topic.trim(),
          useModelTerms: !brief && canExpand && useModelTerms,
          ...storyRequest,
          retrievalWidth,
          retrievalPlan: queryPlan,
          sourceIds: scopeSourceIds, batchIds: scopeBatchIds, archiveRefId: scopeArchiveRefId,
          question: digest ? undefined : focus.trim() || undefined,
          template,
          mode,
          englishQuery: (opts?.overrideEnglish ?? englishQuery).trim() || undefined,
          from: !fixedDates && fromDate ? new Date(`${fromDate}T00:00:00Z`).toISOString() : null,
          to: !fixedDates && toDate ? new Date(Date.parse(`${toDate}T00:00:00Z`) + 86_400_000).toISOString() : null,
          platforms: primarySource === 'platforms' ? platforms : undefined,
          subreddits: subs.length ? subs : undefined,
          projectId: projectId || undefined,
          verifyArchivePhrase: Boolean(opts?.verifyPhrase),
          includeSamples: true,
        },
        ac.signal,
      );
      if (ac.signal.aborted) return;
      if (pageScope && !pageScope.asOf && res.storiesChannel.windowTo) {
        setFeedSelection({...pageScope, asOf: res.storiesChannel.windowTo});
      }
      setDiscovery(res);
      setSelectedBatchIds(primarySource === 'pg_content' ? scopeBatchIds ?? res.recommendation.recommendedBatchIds : []);
      if (!collectTargetValue && (res.parsedQuery.englishQuery || topic.trim())) {
        setCollectTargetValue(res.parsedQuery.coreTerms[0] || topic.trim());
      }
    } catch (err) {
      if (!ac.signal.aborted && (err as { name?: string })?.name !== 'AbortError') {
        setDiscoveryErr(formatApiError(err));
      }
    } finally {
      if (discoverAbortRef.current === ac) {
        setDiscovering(false);
        setVerifyingPhrase(false);
      }
    }
  };

  const handleGoStep2 = async () => {
    if ((primarySource === 'platforms' && !platforms.length) || (!fixedDates && fromDate && toDate && fromDate > toDate)) {
      setSubmitErr('请选择至少一个平台，并核对研究日期范围。');
      return;
    }
    if (primarySource === 'project' && !projectId) {
      setSubmitErr('请在高级研究设置中选择项目，或改为按平台研究。');
      setShowAdvanced(true);
      return;
    }
    if (urlStudyId) {
      setStep(3);
      return;
    }
    if (!isBulletin && template !== 'industry' && !topic.trim() && !projectId && !urlStudyId) {
      setSubmitErr('请先填写研究对象或专题关键词。');
      return;
    }
    setSubmitErr(null);
    setStep(2);
    await runDiscovery();
  };

  const handleSaveDraft = async () => {
    setNotice(null);
    try {
      const res = await upsertDraftMut.mutateAsync({
        id: draftId, revision:draftRevision,
        template,
        title: brief ? briefTitle : effectiveTitle,
        input: { topic:brief ? shortTopic : topic, focus, delivery:brief ? digest ? 'results' : 'decision' : 'standard', mode, feedSelection:pageScope, studyId: urlStudyId, monitorId: urlMonitorId, language, skipLlm: brief || !writeWithAI, detailLevel: detailChoice, scheduleCadence, storyDate, fromDate, toDate, englishQuery, platforms, subredditsText, sourceGroup, storyView, sampleLimit, profile, useModelTerms:!brief && useModelTerms, retrievalWidth, retrievalPlan,
          extraCollect, coreCollectSelected, collectionRows, collectPlatform, collectTargetType, collectTargetValue, collectLimit, collectLookbackDays,
          sourceIds: scopeSourceIds, batchIds: scopeBatchIds, archiveRefId: scopeArchiveRefId, supplementalMaterial: scopeSupplementalMaterial, includeComments, ...scopeExecution },
        // Scope restrictions survive draft handoff and resume; association alone does not expand them.
        discovery: null,
        plan: { primarySource, selectedBatchIds, extraCollect, collectPlatform, collectTargetValue, collectLimit },
        sections: brief ? [] : selectedSections,
        projectId: projectId || null,
      });
      setDraftId(res.draft.id);
      setDraftRevision(res.draft.revision);
      setNotice('草稿已保存，可随时从报告工作台恢复。');
    } catch (err) {
      setIdempotencyKey(`run_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
      setSubmitErr(formatApiError(err));
    }
  };

  const toggleModule = (id: string) => {
    const mod = modules.find((m) => m.id === id);
    if (mod?.pinned) return;
    setSelectedSections((manual) => {
      const prev = manual.length ? manual : recommendedSections;
      if (prev.includes(id)) return prev.filter((section) => section !== id);
      const appendix = prev.indexOf('sources_appendix');
      if (appendix < 0) return [...prev, id];
      return [...prev.slice(0, appendix), id, ...prev.slice(appendix)];
    });
  };

  const moveModule = (id: string, dir: -1 | 1) => {
    setSelectedSections((manual) => {
      const prev = manual.length ? manual : recommendedSections;
      const idx = prev.indexOf(id);
      if (idx < 0) return prev;
      const target = idx + dir;
      if (!prev[target] || moduleMap.get(prev[target])?.pinned) return prev;
      const copy = [...prev];
      [copy[idx], copy[target]] = [copy[target], copy[idx]];
      return copy;
    });
  };

  const handleSubmitRun = async () => {
    setSubmitErr(null);
    if (blocked) {
      setSubmitErr(noMaterial ? availabilityHint : '请先完成资料匹配。');
      return;
    }
    if (selectedCollectionItems.some(({ action }) => !action.targetValue.trim() || !Number.isInteger(action.limit) || action.limit < 10 || action.limit > 5000 || !Number.isInteger(action.lookbackDays ?? 7) || (action.lookbackDays ?? 7) < 1)) {
      setSubmitErr('请核对每个已选补采项的检索词、获取上限和最近天数。');
      return;
    }
    if ((hasSelectedCollection || mode === 'continuous') && !confirmPaidOrTracking) {
      setSubmitErr('请先勾选确认补充采集或持续跟踪方案。');
      return;
    }
    const subs = subredditsText
      .split(/[,，\s]+/)
      .map((s) => s.trim().replace(/^r\//i, ''))
      .filter(Boolean);

    try {
      const res = await createRunMut.mutateAsync({
        draftId, draftRevision,
        idempotencyKey,
        template,
        title: brief ? briefTitle : effectiveTitle,
        topic: brief ? shortTopic : effectiveSource === 'stories' ? topic.trim() : topic.trim() || effectiveTitle,
        question: question || undefined,
        focus: question || undefined,
        language: brief ? 'zh' : language,
        delivery: brief ? digest ? 'results' : 'decision' : 'standard',
        skipLlm: brief || !writeWithAI,
        detailLevel:brief ? 'compact' : detailLevel,
        mode,
        tracking: mode === 'continuous' && confirmPaidOrTracking ? { confirmed: true, cadence: scheduleCadence } : undefined,
        projectId: projectId || null,
        reuseStudyId: urlStudyId || undefined,
        primarySource: effectiveSource,
        retrievalPlan: queryPlan,
        englishQuery: englishQuery.trim() || undefined,
        subreddits: subs.length ? subs : undefined,
        from: !fixedDates && fromDate ? new Date(`${fromDate}T00:00:00Z`).toISOString() : null,
        to: !fixedDates && toDate ? new Date(Date.parse(`${toDate}T00:00:00Z`) + 86_400_000).toISOString() : null,
        platforms: primarySource === 'platforms' ? platforms : undefined,
        ...storyRequest,
        expectedFeedVersion: pageScope ? discovery?.storiesChannel.dataVersion : undefined,
        batchIds: selectedBatchIds.length ? selectedBatchIds : scopeBatchIds,
        sourceIds: scopeSourceIds, archiveRefId: scopeArchiveRefId,
        supplementalMaterial: scopeSupplementalMaterial,
        ...scopeExecution,
        monitorId: urlMonitorId || null,
        sampleLimit,
        profile,
        useModelTerms: !brief && canExpand && useModelTerms,
        retrievalWidth: effectiveSource === 'platforms' || isBulletin ? retrievalWidth : undefined,
        includeComments,
        sections: !brief && selectedSections.length ? selectedSections : undefined,
        ...(hasSelectedCollection
          ? {
              collectionActions: selectedCollectionItems,
            }
          : {}),
      });

      onNavigate(`/reports/runs/${encodeURIComponent(res.run.id)}`);
    } catch (err) {
      setIdempotencyKey(`run_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
      setSubmitErr(formatApiError(err));
    }
  };

  const orderedModules = [...selectedSections.flatMap((id) => {
    const module = moduleMap.get(id);
    return module ? [module] : [];
  }), ...modules.filter((module) => !selectedSections.includes(module.id))];

  if (urlStudyId && studyQuery.isPending) return <p role="status" className="ds-page">正在核对研究快照…</p>;
  if (urlStudyId && (studyQuery.isError || !snapshot || availability === 'empty')) return (
    <div className="ds-page">
      <section className="ds-card rw-snapshot">
        <h2>{studyQuery.isError ? '无法读取研究快照' : '快照里没有有效样本'}</h2>
        <p role="alert">{studyQuery.isError ? formatApiError(studyQuery.error)
          : '请调整关键词或扩大日期范围后重新探索。也可先预检资料，再决定是否需要补采。'}</p>
        <div className="flex flex-wrap gap-2">
          {studyQuery.isError && <button className="ds-btn" type="button" onClick={() => void studyQuery.refetch()}>重新读取快照</button>}
          <button className="ds-btn ds-btn--ghost" type="button" onClick={() => onNavigate(snapshot
            ? `/explore?studyId=${encodeURIComponent(urlStudyId)}` : '/explore')}>返回探索</button>
          <button className="ds-btn ds-btn--quiet" type="button" onClick={() => onNavigate('/reports')}>返回报告工作台</button>
        </div>
      </section>
    </div>
  );
  if (urlDraftId && draftsQuery.isPending) return <div className="ds-page" role="status">正在恢复研究条件…</div>;
  if (draftInvalid || urlDraftId && !draftsQuery.data?.drafts.some(draft => draft.id === urlDraftId)) return (
    <div className="ds-page"><p role="alert">无法读取这份草稿。请刷新重试，或返回报告工作台选择其他草稿。</p>
      <button className="ds-btn" onClick={() => onNavigate('/reports')}>返回报告工作台</button></div>
  );

  const selectFormat=(next:'standard'|'decision'|'results')=>{
    if(next==='decision' && reading.kind==='digest') setFocus('');
    setDelivery(next);
    setNotice(null);
    setDiscoveryErr(null);
    goBack();
    if(snapshot)setStep(3);
  };
  if(brief){
    const busy=discovering || createRunMut.isPending || upsertDraftMut.isPending;
    const clearCheck=()=>{setDiscovery(null);setSubmitErr(null);setDiscoveryErr(null);setNotice(null);};
    const issue=submitErr || discoveryErr || (projectEmpty ? '项目暂无启用资料，请先在项目中引入可用批次。'
      : fixedProject && !currentProject && !projectsQuery.isPending ? '无法读取此项目，请检查权限。'
      : fromDate && toDate && fromDate>toDate ? '结束日期不能早于开始日期。'
      : noMaterial ? availabilityHint : '');
    return <PurposeBrief reading={reading} question={focus} digest={digest} choose={selectFormat}
      changeQuestion={value=>{clearCheck();setFocus(value);}}
      busy={busy} ready={needsCheck ? readyToCheck : !blocked} needsCheck={needsCheck} issue={issue}
      result={effectiveSource==='platforms'?discovery:null} notice={notice}
      back={()=>onNavigate('/reports')} save={()=>void handleSaveDraft()}
      submit={()=>void (needsCheck?runDiscovery():handleSubmitRun())}
      scope={snapshot?<ReportStudyScope snapshot={snapshot}
        onOpen={()=>onNavigate('/explore?studyId='+encodeURIComponent(urlStudyId))}/>:fixedProject?
        <div className="pb-range">
          <strong>{currentProject?.name || '正在读取项目…'}</strong>
          <button type="button" className="pb-standard" onClick={()=>onNavigate('/projects?view=batches&projectId='+encodeURIComponent(projectId))}>查看项目资料 ↗</button>
          <p>{currentProject?.dataset_mode==='batch'?(currentProject.enabled_batch_count ?? 0)+' 份启用批次':(currentProject?.source_ids.length ?? 0)+' 个绑定来源'}
            {shortTopic?' · 检索词「'+shortTopic+'」':' · 使用当前可见范围，不按项目名额外筛选'}</p>
        </div>:
        <div className="pb-range">
          {!urlDraftId && !projectId && projects.length>0 && <label className="pb-scope">
            资料范围
            <select aria-label="资料范围" className="wb-select" value="" disabled={busy} onChange={event=>{
              const target=projects.find(p=>p.id===event.target.value);
              if(!target)return;
              const next=new URLSearchParams({projectId:target.id,delivery:digest?'results':'decision'});
              if(target.study_snapshot)next.set('studyId',target.study_snapshot.studyId);
              if(focus.trim())next.set('question',focus.trim());
              onNavigate('/reports/new?'+next.toString());
            }}>
              <option value="">按关键词检索已有资料</option>
              {projects.map(p=><option key={p.id} value={p.id}>{p.name} · {p.study_snapshot?'复用分析快照':'项目资料'}</option>)}
            </select>
          </label>}
          <label htmlFor="pb-topic">研究关键词</label>
          <input type="text" id="pb-topic" disabled={busy} className="wb-input" value={topic} maxLength={300}
            placeholder="商品、型号或品类，例如 running shoes" onChange={e=>{
              clearCheck();setTopic(e.target.value);setRetrievalPlan(undefined);setEnglishQuery('');setSelectedBatchIds([]);
            }}/>
          {effectiveSource==='platforms'?(['web','reddit','x'] as const).map(k=><label key={k} className="pb-check-source">
            <input type="checkbox" checked={platforms.includes(k)} disabled={busy || (platforms.length===1 && platforms.includes(k))}
              onChange={()=>{clearCheck();setPlatforms(prev=>prev.includes(k)?prev.filter(p=>p!==k):[...prev,k]);}}/>
            {EXPLORE_PLATFORMS[k][1]}</label>):<span>{SOURCE_MODE_OPTIONS.find(s=>s.id===effectiveSource)?.label}</span>}
          {effectiveSource==='platforms' && platforms.includes('reddit') && <label className="pb-check-source">
            <input type="checkbox" disabled={busy} checked={includeComments} onChange={e=>{clearCheck();setIncludeComments(e.target.checked);}}/>纳入 Reddit 评论
          </label>}
          <div className="pb-dates">
            <label>开始日期（UTC）<input type="date" className="wb-input" disabled={busy} value={fromDate} onChange={e=>{clearCheck();setFromDate(e.target.value);}}/></label>
            <label>结束日期（UTC）<input type="date" className="wb-input" disabled={busy} value={toDate} onChange={e=>{clearCheck();setToDate(e.target.value);}}/></label>
          </div>
          <p>按关键词匹配已有资料，候选数量不代表有效样本。{subredditsText && '版块范围 · '+subredditsText}
            {scopeBatchIds?.length?' · 指定 '+scopeBatchIds.length+' 份批次':''}{scopeSourceIds?.length?' · 指定 '+scopeSourceIds.length+' 个来源':''}
            {retrievalPlan?' · 沿用自定义检索词':''}</p>
          {(discovery || discoveryErr) && <button type="button" className="pb-standard" disabled={busy} onClick={()=>void runDiscovery()}>重新匹配</button>}
        </div>}
    />;
  }

  return (
    <div className="ds-page" style={{ display: 'grid', gap: 16 }}>
      {/* Wizard Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: 11.5, color: 'var(--muted)', marginBottom: 4 }}>
            <button type="button" className="ds-btn ds-btn--quiet" style={{ padding: 0, fontSize: 12 }} onClick={() => onNavigate('/reports')}>
              ← 返回报告工作台
            </button>
          </div>
          <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 20, fontWeight: 700, margin: 0 }}>
            创建研究报告
          </h1>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {canBrief && <button type="button" className="ds-btn ds-btn--ghost" disabled={upsertDraftMut.isPending || createRunMut.isPending} onClick={()=>selectFormat('decision')}>改用问题短报</button>}
          <button type="button" className="ds-btn ds-btn--ghost" disabled={!modules.length || upsertDraftMut.isPending} onClick={() => void handleSaveDraft()}>
            <Save size={13} />
            <span>保存草稿</span>
          </button>
          <button type="button" className="ds-btn ds-btn--quiet" onClick={() => onNavigate('/reports')}>
            取消
          </button>
        </div>
      </div>

      {modulesQuery.isError && <div className="wb-alert wb-alert--error" role="alert">
        章节与生成方式暂时无法加载。
        <button className="ds-btn ds-btn--ghost" onClick={() => void modulesQuery.refetch()}>重试</button>
      </div>}
      {snapshot ? <ReportStudyScope snapshot={snapshot}
        onOpen={() => onNavigate(`/explore?studyId=${encodeURIComponent(urlStudyId)}`)} /> :
      <section className="ds-card rw-stepper-card" aria-label="创建研究报告步骤">
        <div className="rw-stepper-head">
          <div className="rw-stepper-head-left">
            <span className="rw-stepper-eyebrow">三步完成研究报告</span>
            <span className="rw-stepper-progress">当前进度：第 {step} / 3 步</span>
          </div>
          {modulesQuery.data?.llm && (
            <span
              className={`rw-llm-pill ${modulesQuery.data.llm.configured ? 'is-ready' : 'is-fallback'}`}
              title={modulesQuery.data.llm.configured ? `模型：${modulesQuery.data.llm.model}` : '未配置模型密钥时自动交付纯数据统计报告'}
            >
              <span className="rw-llm-dot" aria-hidden="true" />
              <span>
                {modulesQuery.data.llm.configured
                  ? '可选 AI 解读'
                  : '纯数据统计模式'}
              </span>
            </span>
          )}
        </div>

        <div className="rw-steps-row">
          {WIZARD_STEPS.map((item, idx) => {
            const isActive = step === item.n;
            const isDone = step > item.n;
            const canClick = item.n < step && !(urlStudyId && item.n === 2);
            return (
              <div key={item.n} className="rw-step-slot">
                <button
                  type="button"
                  className={`rw-step-card ${isActive ? 'is-active' : ''} ${isDone ? 'is-done' : ''}`}
                  style={{ '--step-accent': item.accent, '--step-tint': item.tint } as CSSProperties}
                  disabled={!canClick && !isActive}
                  aria-current={isActive ? 'step' : undefined}
                  onClick={() => {
                    if (!canClick) return;
                    if (item.n === 1) goBack();
                    else setStep(item.n);
                  }}
                >
                  <div className="rw-step-illus" style={{ background: item.tint }}>
                    <WizardStepIllustration stepNum={item.n} accent={item.accent} />
                  </div>
                  <div className="rw-step-copy">
                    <div className="rw-step-top">
                      <span className="rw-step-num" style={{ color: item.accent }}>
                        {item.code}
                      </span>
                      <strong className="rw-step-title">{item.title}</strong>
                      <strong className="rw-step-short">{['需求', '资料', '目录'][idx]}</strong>
                      <span className={`rw-step-state ${isActive ? 'is-active' : isDone ? 'is-done' : ''}`}>
                        {isDone ? '已完成' : isActive ? '进行中' : '待进行'}
                      </span>
                    </div>
                    <p className="rw-step-desc">{item.desc}</p>
                  </div>
                </button>
                {idx < WIZARD_STEPS.length - 1 && (
                  <div className={`rw-step-arrow ${step > item.n ? 'is-passed' : ''}`} aria-hidden="true">
                    <ChevronRight size={16} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>}

      {notice && <div role="status" className="wb-alert wb-alert--success">{notice}</div>}
      {submitErr && <div role="alert" tabIndex={-1} ref={errorRef} className="wb-alert wb-alert--error scroll-mt-24">{submitErr}</div>}

      {/* Main 2-column Wizard Layout: Form + Visual Sticky Outline */}
      <div className="rw-main-grid">
        {/* Left column: Step Content */}
        <div className="ds-card rw-form-card scroll-mt-24" tabIndex={-1} ref={formRef}>
          {step === 1 && (
            <>
              <div>
                <div className="mb-2 text-[13px] font-semibold">选择报告类型</div>
                <div className="rw-template-options" role="group" aria-label="报告类型">
                  {TEMPLATE_OPTIONS.map((opt) => {
                    const on = template === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        className={`choice-card ${on ? 'is-on' : ''}`}
                        aria-pressed={on}
                        title={opt.desc}
                        onClick={() => {
                          if (opt.id === template) return;
                          setTemplate(opt.id);
                          setSelectedSections([]);
                          setConfirmedPlan(null);
                          setExtraCollect(false);
                          setMode('comprehensive');
                          if (template === 'industry' && primarySource === 'platforms') setPlatforms(['web', 'reddit', 'x']);
                          setDiscovery(null);
                          if (opt.id === 'industry' && primarySource === 'platforms') setPlatforms(['web']);
                        }}
                      >
                        <span className="choice-card-body">
                          <strong>{opt.label}</strong>
                          <span className="choice-card-desc">{opt.desc}</span>
                        </span>
                        <span className={`selection-chk ${on ? 'is-on' : ''}`} aria-hidden="true">
                          {on && <Check size={12} strokeWidth={3} />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="wb-grid-2">
                <div className="wb-field">
                  <label htmlFor="report-research-keywords">{isBulletin || template === 'industry' ? '研究关键词（可选）' : '研究关键词'}</label>
                  <ResearchKeywordsInput
                    id="report-research-keywords"
                    value={topic}
                    readOnly={Boolean(snapshot)}
                    onChange={(e) => {
                      if (e.target.value.trim() !== topic.trim()) {
                        if (retrievalPlan || englishQuery) setNotice('主题已更改，已清除旧主题的自定义检索词。');
                        setRetrievalPlan(undefined);
                        setEnglishQuery('');
                        setSelectedBatchIds([]);
                        setExtraCollect(false);
                        setConfirmedPlan(null);
                        setCollectTargetValue('');
                        setCollectionRows([]);
                      }
                      setTopic(e.target.value);
                      setDiscovery(null);
                    }}
                    placeholder={isBulletin ? '留空保留所选范围，输入关键词进一步筛选' : '例如：开放式耳机、便携式电源、Grok、Claude'}
                  />
                </div>
                <div className="wb-field">
                  <label htmlFor="report-custom-title">报告名称（留空自动命名）</label>
                  <input id="report-custom-title" maxLength={160}
                    className="wb-input"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={effectiveTitle}
                  />
                </div>
              </div>

              {!isBulletin && (
                <ReportIntentAssistant
                  topic={topic}
                  focus={focus}
                  template={template}
                  retrievalPlan={retrievalPlan}
                  onSelectTemplate={(next) => {
                    setTemplate(next);
                    if (next === 'industry') setPlatforms(['web']);
                    setDiscovery(null);
                  }}
                  onSelectFocus={(next) => setFocus(next)}
                  onUpdatePlan={(next) => {
                    setRetrievalPlan(next);
                    if (next) setUseModelTerms(false);
                    setDiscovery(null);
                  }}
                />
              )}

              {/* 与智能探索同一套「AI 扩词 + 召回广度」行：扩词靠左带说明，召回广度靠右 */}
              {effectiveSource === 'platforms' && (
                <div className="explore-inline-options">
                  <div className="explore-inline-left">
                    {canExpand ? <><label className="explore-inline-check">
                      <Checkbox
                        className="size-[18px] rounded-[4px] data-checked:border-signal data-checked:bg-signal"
                        checked={canExpand && useModelTerms}
                        disabled={!canExpand}
                        onCheckedChange={(checked) => { setUseModelTerms(Boolean(checked)); setDiscovery(null); }}
                      />
                      <span>AI 扩展研究词（可能收费）</span>
                    </label>
                    <Popover>
                      <PopoverTrigger
                        render={<button type="button" className="explore-help-dot" aria-label="查看 AI 扩词说明" />}
                      >
                        <Info size={13} />
                      </PopoverTrigger>
                      <PopoverContent align="start" className="w-72 space-y-1.5 text-xs">
                        <div className="font-semibold text-foreground">AI 扩展研究词</div>
                        <p className="m-0 text-muted-foreground">
                          输入研究主题后，系统会补充同义词、常见别名与中英文译名，扩大检索覆盖范围；扩展词同时用于原文匹配。
                        </p>
                        <p className="m-0 text-muted-foreground">启用后会将关键词和研究目的发送至模型。若只需原词，请选择精确匹配。</p>
                      </PopoverContent>
                    </Popover></> : <span className="text-xs text-text-secondary">
                      {queryPlan ? '已应用自定义检索规则' : retrievalWidth === 'exact' ? '仅精确匹配原词' : '使用本地检索词 · AI 扩词未连接'}
                    </span>}
                  </div>

                  <label className="explore-depth">
                    <span>匹配范围</span>
                    <select
                      className="wb-select"
                      style={{ height: 32, minHeight: 32, padding: '0 8px', fontSize: 12.5 }}
                      value={retrievalWidth}
                      onChange={(event) => { setRetrievalWidth(event.target.value as typeof retrievalWidth); setDiscovery(null); }}
                    >
                      <option value="exact">精确</option><option value="balanced">均衡</option><option value="broad">广泛</option>
                    </select>
                  </label>
                </div>
              )}

              {snapshot ? <label className="wb-field">
                <span>研究目的（可选）</span>
                <input className="wb-input" maxLength={600} value={focus} onChange={event => setFocus(event.target.value)} />
              </label> : <>
              {pageScope ? <label className="wb-field">
                <span>研究目的（可选）</span>
                <textarea className="wb-input" rows={2} maxLength={600} value={focus}
                  placeholder="这组内容与哪项业务决定有关？" onChange={e => { setFocus(e.target.value); setDiscovery(null); }}/>
              </label> : <ResearchScopeFields purpose={focus} onPurposeChange={(value) => { setFocus(value); setDiscovery(null); }}
                platforms={primarySource === 'platforms' ? platforms : undefined}
                onTogglePlatform={(value) => {
                  setPlatforms((current) => current.includes(value) ? current.filter((item) => item !== value) : [...current, value]);
                  setDiscovery(null);
                }}
                fromDate={fromDate} onFromDateChange={(value) => { setFromDate(value); setDiscovery(null); }}
                toDate={toDate} onToDateChange={(value) => { setToDate(value); setDiscovery(null); }}
                fixedDates={fixedDates} profile={isBulletin ? undefined : profile} onProfileChange={setProfile} />}
              {(scopeSourceIds?.length || scopeBatchIds?.length || scopeArchiveRefId) && <p className="text-xs text-muted-foreground">
                已继承原研究的资料范围；扩大范围时，请返回探索重新选择资料。
              </p>}

              {isBulletin ? <BulletinFields scope={bulletinScope} update={next => {
                discoverAbortRef.current?.abort();
                setStoryDate(next.storyDate || '');
                setSourceGroup(next.sourceGroup || '');
                setStoryView(next.storyView);
                setFeedSelection(next.feedSelection);
                if (next.storyView === 'digest') { setFromDate(''); setToDate(''); }
                if (Boolean(next.feedSelection?.cards) !== Boolean(feedSelection?.cards)) setSelectedSections([]);
                setDiscovery(null);
                setConfirmedPlan(null);
              }} exit={() => {
                setFeedSelection(undefined);
                setPrimarySource('platforms');
                setPlatforms([]);
                setSourceGroup('');
                setStoryView('latest');
                setStoryDate('');
                setSelectedSections([]);
                setDiscovery(null);
                setNotice('已退出列表范围，请重新选择研究平台。');
              }}/> : (
                <>
                  <div>
                    <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 8 }}>研究方式</label>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 8 }}>
                      {[
                        { id: 'comprehensive' as const, label: '综合研究', sub: '优先利用完整历史与站内资料' },
                        { id: 'recent' as const, label: '近期动态', sub: '侧重近期社媒讨论与热点变化' },
                        { id: 'continuous' as const, label: '持续跟踪', sub: '复用已有持续供给并设置周期报告' },
                      ].map((m) => {
                        const on = mode === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            className={`choice-card ${on ? 'is-on' : ''}`}
                            aria-pressed={on}
                            onClick={() => {
                              setMode(m.id);
                              setDiscovery(null);
                            }}
                          >
                            <span className="choice-card-body">
                              <strong>{m.label}</strong>
                              <span className="choice-card-desc">{m.sub}</span>
                            </span>
                            <span className={`selection-chk ${on ? 'is-on' : ''}`} aria-hidden="true">
                              {on && <Check size={12} strokeWidth={3} />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                </>
              )}
              {!pageScope && <div>
                <button
                  type="button"
                  className="ds-btn ds-btn--quiet"
                  style={{ padding: '4px 0', fontSize: 12.5 }}
                  onClick={() => setShowAdvanced((v) => !v)}
                >
                  {showAdvanced ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  <span>高级研究设置</span>
                </button>
                {showAdvanced && (
                  <div style={{ display: 'grid', gap: 10, marginTop: 10, padding: 12, background: '#f8fafc', borderRadius: 8, border: '1px solid var(--line)' }}>
                    <div className="wb-grid-2">
                      <div className="wb-field">
                        <label htmlFor="report-advanced-source">资料范围方式</label>
                        <select id="report-advanced-source" className="wb-select" value={primarySource}
                          disabled={Boolean(urlStudyId)}
                          onChange={(event) => {
                            setPrimarySource(event.target.value as typeof primarySource);
                            setDiscovery(null); setSelectedBatchIds([]); setExtraCollect(false);
                            if (event.target.value === 'stories') setMode('comprehensive');
                          }}>
                          {SOURCE_MODE_OPTIONS.filter(({ id }) => (id !== 'explore_study' || urlStudyId) && (id !== 'monitor' || urlMonitorId))
                            .map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
                        </select>
                      </div>
                      <div className="wb-field">
                        <label>限定社区（可选，逗号分隔）</label>
                        <input className="wb-input" value={subredditsText} onChange={(e) => setSubredditsText(e.target.value)} placeholder="例如：headphones, headphoneadvice" />
                      </div>
                    </div>
                    <div className="wb-grid-2">
                      <div className="wb-field">
                        <label>分析样本上限</label>
                        <select className="wb-select" value={sampleLimit} onChange={(e) => setSampleLimit(Number(e.target.value))}>
                          <option value={500}>500 条（极速）</option>
                          <option value={2000}>2,000 条（默认平衡）</option>
                          <option value={5000}>5,000 条（深度）</option>
                          <option value={10000}>10,000 条（全量上限）</option>
                        </select>
                      </div>
                      <div className="wb-field">
                        <label>关联已有研究项目（可选）</label>
                        <select className="wb-select" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                          <option value="">独立报告</option>
                          {projects.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({p.is_shared ? '共享' : '私有'})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', fontSize: 12.5 }}>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <input type="checkbox" checked={includeComments} onChange={(e) => setIncludeComments(e.target.checked)} />
                        <span>纳入可用评论文本</span>
                      </label>
                    </div>
                  </div>
                )}
              </div>}

              </>}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, paddingTop: 6 }}>
                <button type="button" className="ds-btn" onClick={() => void handleGoStep2()}>
                  <FileSearch size={14} />
                  <span>{urlStudyId ? '确认报告目录' : '自动发现可用资料'}</span>
                  <ArrowRight size={14} />
                </button>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <div>
                  <h2 style={{ fontSize: 15, fontWeight: 700, margin: 0 }}>已发现的授权研究资料</h2>
                  <p style={{ fontSize: 12, color: 'var(--muted)', margin: '2px 0 0' }}>
                    此阶段为只读检索，尚未创建项目或触发任何外部采集费用。
                  </p>
                </div>
                <button type="button" className="ds-btn ds-btn--ghost" disabled={discovering} onClick={() => void runDiscovery()}>
                  <RefreshCw size={13} />
                  <span>{discovering ? '正在检索…' : '重新匹配'}</span>
                </button>
              </div>

              {/* Editable English query for archive/cross-lingual discovery */}
              {!isBulletin && !urlStudyId && primarySource==='platforms' && <>
                <ExploreFocusPicker value={scopeExecution.analysisFocus}
                  change={analysisFocus=>setScopeExecution(previous=>({...previous,analysisFocus}))}/>
                {scopeExecution.analysisFocus && <FocusNote value={scopeExecution.analysisFocus}
                  eventsOnly={platforms.length===1 && platforms[0]==='web'}/>}
              </>}
              {!isBulletin && !urlStudyId && <ResearchTermEditor plan={retrievalPlan} disabled={discovering}
                proposed={{ aliases: discovery?.parsedQuery.aliases ?? [], related: discovery?.parsedQuery.expandedTerms ?? [],
                  archiveQuery: englishQuery || discovery?.parsedQuery.englishExactQuery || undefined }}
                onApply={(plan) => { setRetrievalPlan(plan); setDiscovery(null); setSelectedBatchIds([]); }} />}
              {!isBulletin && template !== 'industry' && !retrievalPlan && (
                <div style={{ padding: 12, background: '#f8fafc', borderRadius: 8, border: '1px solid var(--line)', display: 'grid', gap: 8 }}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                    <div className="wb-field" style={{ flex: 1, minWidth: 220, margin: 0 }}>
                      <label>英文检索表达式（用于历史讨论归档，可直接编辑）</label>
                      <input
                        className="wb-input"
                        value={englishQuery}
                        maxLength={256} disabled={discovering || verifyingPhrase}
                        onChange={(e) => { setEnglishQuery(e.target.value); setDiscovery(null); }}
                        placeholder='例如：("open ear" OR shokz) AND headphones'
                      />
                    </div>
                    <button
                      type="button"
                      className="ds-btn ds-btn--ghost"
                      disabled={discovering}
                      onClick={() => void runDiscovery({ overrideEnglish: englishQuery })}
                    >
                      按编辑词重新匹配
                    </button>
                    {discovery?.archiveChannel.needsExactVerify && (
                      <button
                        type="button"
                        className="ds-btn ds-btn--ghost"
                        disabled={verifyingPhrase}
                        onClick={() => void runDiscovery({ overrideEnglish: englishQuery, verifyPhrase: true })}
                      >
                        {verifyingPhrase ? '正在复核短语…' : '精确短语复核'}
                      </button>
                    )}
                  </div>
                  {discovery?.parsedQuery.ambiguityWarnings.map((w, i) => (
                    <div key={i} style={{ fontSize: 12, color: '#92400e', display: 'flex', gap: 6, alignItems: 'center' }}>
                      <AlertTriangle size={13} />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              {discovering && (
                <div style={{ padding: 26, textAlign: 'center', color: 'var(--muted)', fontSize: 13 }}>
                  {isBulletin ? '正在核对列表中当前可见的资料…' : '正在查询已授权的数据来源…'}
                </div>
              )}

              {discoveryErr && <div className="wb-alert wb-alert--error">{discoveryErr}</div>}

              {isBulletin && discovery && !discovering && !verifyingPhrase && <BulletinReview discovery={discovery}/>}
              {!isBulletin && discovery && !discovering && !verifyingPhrase && (
                <div style={{ display: 'grid', gap: 12 }}>
                  {/* Recommendation Banner */}
                  <div
                    style={{
                      padding: '12px 14px',
                      borderRadius: 8,
                      border: '1px solid var(--wb-purple)',
                      background: 'var(--wb-tint)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 13.5, color: 'var(--wb-purple-deep)' }}>
                        推荐方案：{discovery.recommendation.readinessLabel}
                      </strong>
                      <span className="tag">发现耗时 {discovery.elapsedMs} ms</span>
                    </div>
                    <p style={{ fontSize: 12.5, margin: '6px 0 0', color: 'var(--ink)' }}>{discovery.recommendation.rationale}</p>
                    {discovery.recommendation.gaps.length > 0 && (
                      <ul style={{ margin: '6px 0 0 18px', padding: 0, fontSize: 12, color: '#92400e' }}>
                        {discovery.recommendation.gaps.map((g, i) => <li key={i}>{g}</li>)}
                      </ul>
                    )}
                  </div>

                  {discovery.platforms?.map((coverage) => (
                    <div className="ds-card" key={coverage.platform} style={{ padding: '8px 12px', fontSize: 12 }}>
                      <strong>{coverage.platform === 'web' ? '资讯信息流' : coverage.platform === 'x' ? 'X' : 'Reddit'}</strong>
                      <p style={{ margin: '4px 0' }}>{coverage.note}</p>
                      <div style={{ color: 'var(--muted)' }}>
                        {coverage.onlineMatches != null && <span>站内命中 {coverage.onlineMatches.toLocaleString()} 条 · 窗口尾段 {coverage.recentOnlineMatches?.toLocaleString()} 条 · 活跃 {coverage.activeOnlineDays} 天</span>}
                        {coverage.archiveThreads != null && <span> · 归档命中 {coverage.archiveThreads.toLocaleString()} 个讨论串</span>}
                        {coverage.latest && <span> · 最新 {coverage.latest.slice(0, 10)}</span>}
                      </div>
                      {coverage.platform !== 'web' && template !== 'industry' && coverage.suggestedSearches.map(({ role, query }) => (
                        <button type="button" className="ds-btn ds-btn--ghost" key={role}
                          onClick={() => {
                            setExtraCollect(true);
                            setCollectPlatform(coverage.platform === 'x' ? 'x' : 'reddit');
                            setCollectTargetType('keyword');
                            setCollectTargetValue(query);
                            setConfirmedPlan(null);
                          }}>
                          {role === 'core' ? '补充核心词' : '补充关联词'} · {query}
                        </button>
                      ))}
                    </div>
                  ))}

                  <details className="ds-card" style={{ padding: 12 }}>
                    <summary style={{ cursor: 'pointer', fontWeight: 600 }}>资料分布与索引明细</summary>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10, marginTop: 10 }}>
                    {/* Card 1: PG Content */}
                    <div
                      className="ds-card"
                      style={{
                        padding: 12,
                        borderColor: primarySource === 'pg_content' ? 'var(--wb-purple)' : undefined,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                        <b style={{ fontSize: 13 }}>平台已有相关讨论</b>
                        <span className="tag">{discovery.pgChannel.matchedContentCount.toLocaleString()} 条</span>
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--muted)', lineHeight: 1.5 }}>
                        <div>命中批次：{discovery.pgChannel.batches.length} 个授权批次</div>
                        <div>
                          时间覆盖：{discovery.pgChannel.dateRange.earliest?.slice(0, 10) || '—'} ~ {discovery.pgChannel.dateRange.latest?.slice(0, 10) || '—'}
                        </div>
                        {discovery.pgChannel.batches.slice(0, 2).map((b) => (
                          <div key={b.batchId} style={{ marginTop: 3 }}>
                            · {b.sourceLabel}：命中 {b.matchedCount}/{b.batchTotal} 条
                          </div>
                        ))}
                      </div>
                      {primarySource !== 'platforms' && discovery.pgChannel.matchedContentCount > 0 && (
                        <button
                          type="button"
                          className={`ds-btn ${primarySource === 'pg_content' ? '' : 'ds-btn--ghost'}`}
                          style={{ width: '100%', marginTop: 8, fontSize: 12 }}
                          onClick={() => setPrimarySource('pg_content')}
                        >
                          {primarySource === 'pg_content' ? '已选为主资料' : '选为主资料'}
                        </button>
                      )}
                    </div>

                    {/* Card 2: R4 Archive */}
                    <div
                      className="ds-card"
                      style={{
                        padding: 12,
                        borderColor: primarySource === 'archive' ? 'var(--wb-purple)' : undefined,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                        <b style={{ fontSize: 13 }}>历史消费者与社媒讨论</b>
                        <span className="tag">
                          {['exact','candidate','empty'].includes(discovery.archiveChannel.status)
                            ? `${discovery.archiveChannel.matchedThreads.toLocaleString()} 讨论串`
                            : discovery.archiveChannel.status === 'forbidden'
                              ? '未授权'
                              : '待核实'}
                        </span>
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--muted)', lineHeight: 1.5 }}>
                        {['exact','candidate','empty'].includes(discovery.archiveChannel.status) ? (
                          <>
                            <div>
                              计数口径：{discovery.archiveChannel.status === 'exact' ? '精确匹配' : discovery.archiveChannel.status === 'candidate' ? '候选规模（待短语复核）' : discovery.archiveChannel.status === 'empty' ? '未命中' : discovery.archiveChannel.status}
                            </div>
                            {discovery.archiveChannel.associatedComments != null && <div>关联归档评论：{discovery.archiveChannel.associatedComments.toLocaleString()} 条</div>}
                            <div>
                              实际时间：{discovery.archiveChannel.dateRange.earliest?.slice(0, 10) || '—'} ~ {discovery.archiveChannel.dateRange.latest?.slice(0, 10) || '—'}（{discovery.archiveChannel.dateRange.activeDays} 天）
                            </div>
                            {discovery.archiveChannel.topCommunities.length > 0 && (
                              <div>热门社区：{discovery.archiveChannel.topCommunities.slice(0, 3).map((c) => `r/${c.community}`).join('、')}</div>
                            )}
                          </>
                        ) : (
                          <div>{discovery.archiveChannel.message || '历史归档当前不可用'}</div>
                        )}
                      </div>
                      {primarySource !== 'platforms' && discovery.archiveChannel.matchedThreads > 0 && (
                        <button
                          type="button"
                          className={`ds-btn ${primarySource === 'archive' ? '' : 'ds-btn--ghost'}`}
                          style={{ width: '100%', marginTop: 8, fontSize: 12 }}
                          onClick={() => setPrimarySource('archive')}
                        >
                          {primarySource === 'archive' ? '已选为主资料' : '选为主资料'}
                        </button>
                      )}
                    </div>

                    {/* Card 3: Stories Feed */}
                    <div
                      className="ds-card"
                      style={{
                        padding: 12,
                        borderColor: primarySource === 'stories' ? 'var(--wb-purple)' : undefined,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                        <b style={{ fontSize: 13 }}>平台行业资讯流</b>
                        <span className="tag">{discovery.storiesChannel.eventCount} 个事件</span>
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--muted)', lineHeight: 1.5 }}>
                        <div>独立来源：{discovery.storiesChannel.independentSourceCount} 个</div>
                        <div>窗口：{discovery.storiesChannel.windowFrom.slice(0, 10)} ~ {discovery.storiesChannel.windowTo.slice(0, 10)}</div>
                        {discovery.storiesChannel.samples[0] && (
                          <div style={{ marginTop: 3 }}>代表：{discovery.storiesChannel.samples[0].title.slice(0, 42)}…</div>
                        )}
                      </div>
                      {primarySource !== 'platforms' && discovery.storiesChannel.eventCount > 0 && (
                        <button
                          type="button"
                          className={`ds-btn ${primarySource === 'stories' ? '' : 'ds-btn--ghost'}`}
                          style={{ width: '100%', marginTop: 8, fontSize: 12 }}
                          onClick={() => setPrimarySource('stories')}
                        >
                          {primarySource === 'stories' ? '已选为主资料' : '选为主资料'}
                        </button>
                      )}
                    </div>
                    </div>
                  </details>

                  {/* Sample preview */}
                  {(discovery.archiveChannel.samples.length > 0 || discovery.pgChannel.samples.length > 0) && (
                    <details style={{ border: '1px solid var(--line)', borderRadius: 8, padding: '8px 12px', background: '#fafcfb' }}>
                      <summary style={{ cursor: 'pointer', fontSize: 12.5, fontWeight: 600 }}>
                        查看匹配代表性原文预览
                      </summary>
                      <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
                        {discovery.archiveChannel.samples.slice(0, 3).map((s) => (
                          <div key={`${s.month}-${s.docId}`} style={{ fontSize: 12, padding: 8, background: '#fff', border: '1px solid var(--line)', borderRadius: 6 }}>
                            <div style={{ fontWeight: 600 }}>[r/{s.community}] {s.title}</div>
                            {s.snippet && <div style={{ color: 'var(--muted)', marginTop: 3 }}>{s.snippet.slice(0, 180)}</div>}
                          </div>
                        ))}
                        {discovery.pgChannel.samples.slice(0, 3).map((s) => (
                          <div key={s.id} style={{ fontSize: 12, padding: 8, background: '#fff', border: '1px solid var(--line)', borderRadius: 6 }}>
                            <div style={{ fontWeight: 600 }}>[{s.platform.toUpperCase()} · {s.sourceLabel}] {s.title || s.excerpt.slice(0, 60)}</div>
                            <div style={{ color: 'var(--muted)', marginTop: 3 }}>{s.excerpt.slice(0, 180)}</div>
                          </div>
                        ))}
                      </div>
                    </details>
                  )}

                  {/* Optional Extra Collection / Continuous Tracking Confirmation */}
                  {template !== 'industry' && (
                    <div style={{ border: '1px solid var(--line)', borderRadius: 8, padding: 12, display: 'grid', gap: 8 }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={extraCollect}
                          onChange={(e) => {
                            setExtraCollect(e.target.checked);
                            setConfirmedPlan(null);
                          }}
                        />
                        <span>额外获取近期社媒研究资料（需确认额度与目标）</span>
                      </label>
                      {extraCollect && (
                        <div style={{ display: 'grid', gap: 8, paddingTop: 4 }}>
                          <label className="flex items-center gap-2 text-sm">
                            <input type="checkbox" checked={coreCollectSelected} onChange={(event) => setCoreCollectSelected(event.target.checked)} />
                            选择核心词补采
                          </label>
                          <div className="wb-grid-2">
                            <div className="wb-field">
                              <label>补充平台</label>
                              <select className="wb-select" value={collectPlatform} onChange={(e) => setCollectPlatform(e.target.value as 'x' | 'reddit' | 'bluesky')}>
                                <option value="x">X (Twitter)</option>
                                <option value="reddit">Reddit</option>
                                <option value="bluesky">Bluesky</option>
                              </select>
                            </div>
                            <div className="wb-field">
                              <label>目标类型</label>
                              <select className="wb-select" value={collectTargetType} onChange={(e) => setCollectTargetType(e.target.value as 'keyword' | 'community' | 'account')}>
                                <option value="keyword">关键词检索</option>
                                <option value="community">指定社区</option>
                                <option value="account">公开账号</option>
                              </select>
                            </div>
                          </div>
                          <div className="wb-grid-2">
                            <div className="wb-field">
                              <label>采集目标值</label>
                              <input className="wb-input" value={collectTargetValue} onChange={(e) => setCollectTargetValue(e.target.value)} placeholder="例如：open ear headphones" />
                            </div>
                            <div className="wb-field">
                              <label>目标获取规模 / 回溯天数</label>
                              <div style={{ display: 'flex', gap: 6 }}>
                                <select className="wb-select" value={collectLimit} onChange={(e) => setCollectLimit(Number(e.target.value))}>
                                  <option value={20}>20 条（轻量测试）</option>
                                  <option value={100}>100 条</option>
                                  <option value={500}>500 条</option>
                                  <option value={1000}>1,000 条</option>
                                </select>
                                <select className="wb-select" value={collectLookbackDays} onChange={(e) => setCollectLookbackDays(Number(e.target.value))}>
                                  <option value={3}>近 3 天</option>
                                  <option value={7}>近 7 天</option>
                                  <option value={30}>近 30 天</option>
                                </select>
                              </div>
                            </div>
                          </div>
                          {collectionRows.map((item, index) => <fieldset key={item.id} className="grid gap-2 rounded-lg border border-border p-3">
                            <legend className="px-1 text-sm">补采项 {index + 2}</legend>
                            <div className="flex flex-wrap items-center gap-3">
                              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={item.action.enabled}
                                onChange={(event) => updateCollectionRow(item.id, { enabled: event.target.checked })} />选择此补采项</label>
                              <select className="wb-select" aria-label={`补采项 ${index + 2} 用途`} value={item.role}
                                onChange={(event) => setCollectionRows((rows) => rows.map((row) => row.id === item.id ? { ...row, role: event.target.value === 'core' ? 'core' : 'related' } : row))}>
                                <option value="core">核心对象</option><option value="related">关联研究</option>
                              </select>
                              <button type="button" className="ds-btn ds-btn--ghost" onClick={() => setCollectionRows((rows) => rows.filter((row) => row.id !== item.id))}>移除此项</button>
                            </div>
                            <div className="wb-grid-2">
                              <label className="wb-field">平台<select className="wb-select" aria-label={`补采项 ${index + 2} 平台`} value={item.action.platform}
                                onChange={(event) => updateCollectionRow(item.id, { platform: event.target.value as 'x' | 'reddit' | 'bluesky' })}>
                                <option value="x">X</option><option value="reddit">Reddit</option><option value="bluesky">Bluesky</option>
                              </select></label>
                              <label className="wb-field">检索词<input className="wb-input" aria-label={`补采项 ${index + 2} 检索词`} value={item.action.targetValue} maxLength={200}
                                onChange={(event) => updateCollectionRow(item.id, { targetValue: event.target.value })} /></label>
                              <label className="wb-field">获取上限<input className="wb-input" aria-label={`补采项 ${index + 2} 获取上限`} type="number" min={10} max={5000} value={item.action.limit}
                                onChange={(event) => updateCollectionRow(item.id, { limit: Number(event.target.value) })} /></label>
                              <label className="wb-field">最近天数<input className="wb-input" aria-label={`补采项 ${index + 2} 最近天数`} type="number" min={1} max={365} value={item.action.lookbackDays ?? 7}
                                onChange={(event) => updateCollectionRow(item.id, { lookbackDays: Number(event.target.value) })} /></label>
                            </div>
                          </fieldset>)}
                          <button type="button" className="ds-btn ds-btn--ghost" disabled={collectionRows.length >= 5} onClick={() => setCollectionRows((rows) => [...rows, {
                            id: crypto.randomUUID().replaceAll('-', '').slice(0, 16), role: 'related', action: { enabled: false, confirmed: false,
                              platform: collectPlatform, targetType: 'keyword', targetValue: retrievalPlan?.related[rows.length] ?? discovery?.parsedQuery.expandedTerms[rows.length] ?? '',
                              limit: collectLimit, lookbackDays: collectLookbackDays, includeComments },
                          }])}>添加关联补采项（默认不选）</button>
                          <div>
                            <button type="button" className="ds-btn ds-btn--ghost" disabled={!hasSelectedCollection || selectedCollectionItems.some((item) => !item.action.targetValue.trim())}
                              onClick={() => void previewCollection(Date.now())}>
                              查看授权与预估用量
                            </button>
                            <p style={{ margin: '4px 0', fontSize: 12 }}>
                              仅执行勾选项目，共用最多 2 分钟等待；已获得的资料继续参与同一份报告。关联词不会自动成为核心样本。
                            </p>
                            {collectionPreview?.plan === planSignature && (
                              <div role="status" style={{ fontSize: 12 }}>
                                {collectionPreview.results ? <>
                                  {collectionPreview.results.map((item) => <div key={item.id} className="my-2 rounded border border-border p-2">
                                    <b>{selectedCollectionItems.find((row) => row.id === item.id)?.action.targetValue}</b>
                                    {item.result ? <><div>预计最多 {item.result.estimate.requests} 次请求 · 个人额度 {item.result.estimate.personalResources} · 系统额度 {item.result.estimate.systemResources}</div>
                                      {item.result.blockers.map((reason) => <div key={reason}>{reason}</div>)}</> : <div>{item.error}</div>}
                                  </div>)}
                                  <div>合计预计最多 {collectionPreview.results.reduce((sum, item) => sum + (item.result?.estimate.requests ?? 0), 0)} 次请求。供应商金额暂无报价；额度数量不代表货币费用。</div>
                                </> : '正在逐项检查授权与额度…'}
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                      {mode === 'continuous' && (
                        <div style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 12.5 }}>
                          <span>自动周期报告频率：</span>
                          <select className="wb-select" style={{ width: 160 }} value={scheduleCadence} onChange={(e) => setScheduleCadence(e.target.value as 'daily' | 'weekly')}>
                            <option value="daily">每日自动生成</option>
                            <option value="weekly">每周自动生成</option>
                          </select>
                          <span style={{ color: 'var(--muted)' }}>（周期报告默认只读取已入库数据，不自动追加付费采集）</span>
                        </div>
                      )}
                      {(hasSelectedCollection || mode === 'continuous') && (
                        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: '#92400e', background: '#fffbeb', padding: '8px 10px', borderRadius: 6 }}>
                          <input type="checkbox" checked={confirmPaidOrTracking} onChange={(e) => setConfirmedPlan(e.target.checked ? planSignature : null)} />
                          <span>我已核对采集目标、规模与持续计划，确认按账号当前配额执行。</span>
                        </label>
                      )}
                    </div>
                  )}
                </div>
              )}

              {!isBulletin && noMaterial && <div role="status" className="rw-material-notice">
                <strong>{availability === 'empty' ? '暂时没有可分析的资料' : '暂未确认可用资料'}</strong>
                <p>{availabilityHint}{template !== 'industry' && '如需补采，请选择核心研究词并核对额度。'}</p>
              </div>}
              {availability === 'pending' && !discovering && !verifyingPhrase && !discoveryErr &&
                <p role="status">检索条件已更改，请重新匹配资料。</p>}
              <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 6 }}>
                <button type="button" className="ds-btn ds-btn--ghost" onClick={goBack}>
                  <ArrowLeft size={13} />
                  <span>上一步</span>
                </button>
                <button
                  type="button"
                  className="ds-btn"
                  disabled={blocked}
                  onClick={() => {
                    if ((hasSelectedCollection || mode === 'continuous') && !confirmPaidOrTracking) {
                      setSubmitErr('请先勾选确认补充采集或持续跟踪方案。');
                      return;
                    }
                    setSubmitErr(null);
                    setStep(3);
                  }}
                >
                  <span>确认资料方案</span>
                  <ArrowRight size={13} />
                </button>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <div>
                <h2 style={{ fontSize: 15, fontWeight: 700, margin: '0 0 4px' }}>确认报告章节与执行计划</h2>
                <p style={{ fontSize: 12, color: 'var(--muted)', margin: 0 }}>
                  确认后任务将在服务端后台异步执行，支持关闭页面或刷新后继续追踪进度。
                </p>
              </div>

              <div className="wb-grid-2">
                <div className="wb-field">
                  <span>本次资料范围</span>
                  <strong>{scopeLabel || (primarySource === 'platforms' ? platforms.map((item) => EXPLORE_PLATFORMS[item][1]).join('、')
                    : SOURCE_MODE_OPTIONS.find(({ id }) => id === primarySource)?.label)}</strong>
                </div>
                <div className="wb-field">
                  <label>报告语言与详略</label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <select aria-label="报告语言" className="wb-select" value={language} onChange={(e) => setLanguage(e.target.value as 'zh' | 'en')}>
                      <option value="zh">中文报告</option>
                      <option value="en">English Report</option>
                    </select>
                    <select aria-label="报告详略" className="wb-select" value={detailLevel} onChange={(e) => setDetailChoice(e.target.value as 'full' | 'compact')}>
                      <option value="full">完整版</option>
                      <option value="compact">精简版</option>
                    </select>
                  </div>
                </div>
              </div>

              {aiConfigured ? <label className="rw-writing-choice">
                <input type="checkbox" checked={withAnalysis} onChange={event => setWithAnalysis(event.target.checked)} />
                <span>使用 AI 撰写解读
                  <small>将指标和代表性原文发送至 {modulesQuery.data?.llm.model || '已配置的模型'}，可能产生费用。取消勾选可直接生成纯数据报告。</small>
                </span>
              </label> : <p className="m-0 text-xs text-text-secondary">将生成纯数据报告，包含统计结果、可用图表和原文证据。</p>}
              {detailLevel === 'compact' && <p className="rw-material-notice" role="status">
                {availability === 'limited' && '资料较少，建议先看原文与初步发现。'}精简版保留范围和证据，省略资料不足或无法计算的分析章节，并在范围说明中列出。
              </p>}
              <details className="rw-module-picker" open={template === 'custom' || undefined}>
                <summary>调整报告章节与顺序 · 已选 {selectedSections.length} 章</summary>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <span className="text-xs text-text-secondary">可增减或移动分析章节，摘要、范围和证据保留。</span>
                  <button type="button" className="ds-btn ds-btn--quiet" disabled={!recommendedSections.length}
                    onClick={() => setSelectedSections([])}>恢复推荐章节</button>
                </div>
                <div style={{ display: 'grid', gap: 6 }}>
                  {orderedModules
                    .filter((mod) => isBulletin ? recommendedSections.includes(mod.id) : template === 'custom' || mod.pinned || mod.defaultForTemplates.includes(template) || selectedSections.includes(mod.id))
                    .map((mod) => {
                    const checked = selectedSections.includes(mod.id);
                    const idx = selectedSections.indexOf(mod.id);
                    return (
                      <div
                        key={mod.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          padding: '7px 10px',
                          borderRadius: 6,
                          border: '1px solid var(--line)',
                          background: checked ? '#f8fafc' : '#fff',
                        }}
                      >
                        <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: mod.pinned ? 'default' : 'pointer', flex: 1 }}>
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={mod.pinned}
                            onChange={() => toggleModule(mod.id)}
                          />
                          <div>
                            <div style={{ fontSize: 12.5, fontWeight: 600 }}>
                              {mod.title}
                              {mod.pinned && <span className="tag" style={{ marginLeft: 6, fontSize: 10 }}>固定</span>}
                            </div>
                            <div style={{ fontSize: 11, color: 'var(--muted)' }}>{mod.description}</div>
                          </div>
                        </label>
                        {checked && !mod.pinned && (
                          <div style={{ display: 'flex', gap: 4 }}>
                            <button type="button" className="ds-btn ds-btn--quiet" style={{ padding: '2px 5px' }}
                              aria-label={`${mod.title}上移`} disabled={!selectedSections[idx - 1] || moduleMap.get(selectedSections[idx - 1])?.pinned}
                              onClick={() => moveModule(mod.id, -1)}>
                              <ArrowUp size={12} />
                            </button>
                            <button type="button" className="ds-btn ds-btn--quiet" style={{ padding: '2px 5px' }}
                              aria-label={`${mod.title}下移`} disabled={!selectedSections[idx + 1] || moduleMap.get(selectedSections[idx + 1])?.pinned}
                              onClick={() => moveModule(mod.id, 1)}>
                              <ArrowDown size={12} />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </details>

              <div className="rw-submit-actions">
                <button type="button" className="ds-btn ds-btn--ghost" onClick={() => setStep(urlStudyId ? 1 : 2)}>
                  <ArrowLeft size={13} />
                  <span>{snapshot ? '修改报告设置' : '上一步'}</span>
                </button>
                <button
                  type="button"
                  className="ds-btn"
                  disabled={createRunMut.isPending || blocked || !selectedSections.length}
                  onClick={() => void handleSubmitRun()}
                >
                  <Sparkles size={14} />
                  <span>{createRunMut.isPending ? '正在提交研究任务…' : '开始研究并生成报告'}</span>
                </button>
              </div>
            </>
          )}
        </div>

        {/* Right column: Visual Structured Report Outline */}
        {(() => {
          const tplVis = TEMPLATE_VISUAL_META[template];
          const sourceLabel = scopeLabel || SOURCE_MODE_OPTIONS.find((s) => s.id === primarySource)?.label || '自动推荐主资料';
          return (
            <aside
              className="ds-card rw-outline-card"
              style={{ '--outline-accent': tplVis.accent, '--outline-tint': tplVis.tint } as CSSProperties}
            >
              {/* Scenario Banner Header with Mini Report SVG */}
              <div className="rw-outline-banner">
                <svg viewBox="0 0 42 50" className="rw-outline-thumb" aria-hidden="true">
                  <rect x="3" y="2" width="36" height="46" rx="4" fill="#ffffff" stroke="#d5dde6" />
                  <rect x="3" y="2" width="36" height="4" rx="2" fill={tplVis.accent} />
                  <rect x="8" y="11" width="18" height="2.6" rx="1" fill={tplVis.accent} />
                  <rect x="8" y="17" width="26" height="4" rx="1" fill="#334155" />
                  <rect x="8" y="25" width="26" height="3.2" rx="1" fill={tplVis.accent} opacity="0.28" />
                  <rect x="8" y="31" width="20" height="3.2" rx="1" fill={tplVis.accent} opacity="0.58" />
                  <rect x="8" y="37" width="15" height="3.2" rx="1" fill={tplVis.accent} opacity="0.82" />
                </svg>
                <div className="rw-outline-banner-copy">
                  <div className="rw-outline-eyebrow">
                    <span>预计报告目录</span>
                    <span className="rw-outline-count">{detailLevel === 'compact' ? '最多' : '共'} {selectedSections.length} 章</span>
                  </div>
                  <div className="rw-outline-title">{effectiveTitle}</div>
                  <div className="rw-outline-source">
                    <Database size={11} />
                    <span>{sourceLabel}</span>
                  </div>
                </div>
              </div>

              {/* Structured Visual Chapter Timeline */}
              <div className="rw-outline-body">
                <ol className="rw-outline-list">
                  {selectedSections.map((sid, idx) => {
                    const mod = moduleMap.get(sid);
                    const meta = getOutlineSectionMeta(sid, mod?.description);
                    const Icon = meta.icon;
                    return (
                      <li key={sid} className="rw-outline-item">
                        <div className="rw-outline-rail" aria-hidden="true">
                          <span className={`rw-outline-node rw-outline-node--${meta.roleTone}`}>
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          {idx < selectedSections.length - 1 && <span className="rw-outline-line" />}
                        </div>
                        <div className="rw-outline-item-card">
                          <div className="rw-outline-item-top">
                            <span className="rw-outline-item-title">
                              <Icon size={13} color={tplVis.accent} />
                              <span>{mod?.title ?? sid}</span>
                            </span>
                            <span className={`rw-outline-role rw-outline-role--${meta.roleTone}`}>
                              {meta.roleLabel}
                            </span>
                          </div>
                          <div className="rw-outline-item-hint">{meta.shortHint}</div>
                        </div>
                      </li>
                    );
                  })}
                </ol>

                <div className="rw-outline-footer">
                  <ShieldCheck size={14} color={tplVis.accent} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span>{detailLevel === 'compact' ? '资料不足的分析章节将省略，详见报告内的范围说明。' : '每个平台独立统计，可从报告中的证据编号查看原文。'}</span>
                </div>
              </div>
            </aside>
          );
        })()}
      </div>
    </div>
  );
}
