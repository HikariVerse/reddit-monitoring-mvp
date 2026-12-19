import '../styles/management.css';
import { useAssistantSelection } from '../lib/assistantContext';
import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../components/ui/dialog';
import { useQuery } from '@tanstack/react-query';
import type { ExploreAnalyzeResponse } from '../../../../packages/contracts/src/explore';
import {
  ArrowLeft,
  Copy,
  Download,
  Globe,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';
import {
  formatApiError,
  isMfaRequiredError,
  useContentListQuery,
  useCreateProjectMutation,
  useDeleteProjectMutation,
  useForkProjectMutation,
  useMonitorsQuery,
  useProjectsQuery,
  usePublishProjectMutation,
  useQuotasSummaryQuery,
  useSourcesQuery,
  useUpdateProjectMutation,
} from '../api/hooks';

import { apiClient, liveFetch } from '../api/client';
import { ExploreInsightsWorkspace } from '../components/explore/ExploreInsightsWorkspace';
import { InlineMfaStepUp } from '../components/InlineMfaStepUp';
import { IntelligenceAnalyticsView } from '../components/projects/IntelligenceAnalyticsView';
import { ContentResearchWorkspace } from '../components/research/ContentResearchWorkspace';
import { ProjectSwitcher } from '../components/ProjectSwitcher';
import { ProjectCollectView } from '../components/ProjectCollectView';
import { ReaderDrawer } from '../components/stories/ReaderDrawer';
import type { ReaderPreview } from '../components/stories/readerTypes';
import '../styles/collection.css';
import {
  ProjectJobsView,
} from '../components/ProjectWorkspaceViews';
import {
  ProjectContextHeader,
  ProjectMaterialsView,
  ProjectReportsTabView,
  ProjectSummaryView,
  ResearchListView,
  ResearchTasksView,
  type ProjectTabKey,
} from '../components/ResearchSpaceViews';
import { ReportSchedulesPanel } from '../components/reports/ReportSchedulesPanel';
import { isResearchSource } from '../lib/collectionLimits';
import {
  type Actor,
  ApiError,
  type ContentKind,
  type ListQuery,
  type Platform,
  type Project,
  type ProjectInput,
  type PublicContent,
  type SearchScope,
  type SignalType,
  validateFilterInput,
} from '../contracts/api';
const ResearchSession = lazy(() => import('./ResearchSession'));
import { useI18n } from '../i18n/translations';

interface ProjectsPageProps {
  actor: Actor;
  selectedProjectId: string;
  onSelectProjectId: (id: string) => void;
  initialSearchString?: string;
  onNavigate?: (path: string) => void;
  onDrilldown: (projectId: string, extraQs?: string) => void;
  onOpenContentDetail?: (contentId: string) => void;
}

function downloadEvidenceCsv(content: PublicContent[], projectId?: string) {
  function csvCell(raw: unknown) {
    const str = String(raw ?? '').replace(/[\r\n]+/g, ' ');
    const safe = /^\s*[=+\-@]|^\t/.test(str) ? `'${str}` : str;
    return `"${safe.replace(/"/g, '""')}"`;
  }
  const headers = ['id,platform,kind,title,score,publishedAt,providers,url,text'];
  const lines = content.map(item => {
    const metrics = item.observations[item.observations.length - 1]?.metrics || {};
    const score = metrics['reddit.score'] ?? metrics['x.likes'] ?? metrics['bluesky.likes'] ?? '';
    const providers = [...new Set(item.observations.map(observation => observation.provider))].join('|');
    const title = (item.title || item.text || '').slice(0, 120);
    return [item.id, item.platform, item.kind, title, score, item.publishedAt || '', providers, item.url, item.text].map(csvCell).join(',');
  });
  const blob = new Blob(['\ufeff', headers.concat(lines).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `siftline-${projectId?.slice(0, 8) || 'overview'}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadTextFile(filename: string, text: string, mime: string) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function ProjectEvidenceExport({ isAdmin, quota, projectId, activeFilter, reason, onSearch }: {
  isAdmin: boolean;
  quota: ReturnType<typeof useQuotasSummaryQuery>;
  projectId: string;
  activeFilter: ListQuery;
  reason: string;
  onSearch: () => void;
}) {
  const { t } = useI18n();
  const contentQuery = useContentListQuery({ ...activeFilter, limit: 100, sort: 'engagement' }, projectId, !reason);
  const ready = !reason && contentQuery.isSuccess && !contentQuery.isFetching;
  const content = contentQuery.data?.items ?? [];
  const [checking, setChecking] = useState(false);
  const [exportErr, setExportErr] = useState('');
  const [exportNotice, setExportNotice] = useState<{ kind: 'info' | 'warn'; text: string } | null>(null);
  const [exportMaxRows, setExportMaxRows] = useState<10000 | 50000>(50000);
  const allowed = isAdmin || (quota.isSuccess && quota.data.effectivePolicy.exportEnabled === true);
  const notice = allowed ? '' : quota.isError
    ? t('Could not verify export permission.', '暂时无法核实导出权限。')
    : quota.isPending ? t('Checking export permission…', '正在检查导出权限…')
    : t('Export is disabled for your account.', '当前账号的导出权限已关闭。');

  async function ensureAllowed(): Promise<boolean> {
    if (!allowed || checking) return false;
    if (isAdmin) return true;
    setChecking(true);
    try {
      const latest = await quota.refetch();
      return Boolean(latest.isSuccess && latest.data.effectivePolicy.exportEnabled === true);
    } finally {
      setChecking(false);
    }
  }

  async function downloadSample() {
    setExportErr('');
    setExportNotice(null);
    if (await ensureAllowed()) downloadEvidenceCsv(content, projectId);
  }

  async function downloadExport(format: 'csv' | 'json') {
    if (!projectId) return;
    setExportErr('');
    setExportNotice(null);
    if (!(await ensureAllowed())) return;
    setChecking(true);
    try {
      const res = await apiClient.exportContent({ ...activeFilter, projectId, format, maxRows: exportMaxRows });
      downloadTextFile(
        `siftline-${projectId.slice(0, 8)}-export-${res.exportedCount}.${format}`,
        res.text,
        format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8',
      );
      if (res.truncated) {
        setExportNotice({
          kind: 'warn',
          text: t(
            `Export truncated at ${res.exportedCount} items (limit ${exportMaxRows}). Additional matching rows exist on the server.`,
            `本次导出已在第 ${res.exportedCount} 条（上限 ${exportMaxRows} 条）处截断，仍有更多匹配记录未导出。`,
          ),
        });
      } else if (res.maybeTruncated) {
        setExportNotice({
          kind: 'warn',
          text: t(
            `CSV reached the ${exportMaxRows}-row export cap (${res.exportedCount} rows). Use JSON export or narrow your date/filter range to confirm completeness.`,
            `CSV 导出已达到 ${exportMaxRows} 行上限（共 ${res.exportedCount} 行），请缩小筛选时间范围或改用 JSON 导出以确认是否完整。`,
          ),
        });
      } else {
        setExportNotice({
          kind: 'info',
          text: t(
            `Exported ${res.exportedCount} items for the current project filter.`,
            `已按当前项目筛选条件导出 ${res.exportedCount} 条完整记录。`,
          ),
        });
      }
    } catch (err) {
      setExportErr(formatApiError(err));
    } finally {
      setChecking(false);
    }
  }

  return <section aria-label={t('Evidence and export', '原文与导出')} className="project-export">
    <div className="project-export-toolbar">
    <button type="button" className="ds-btn ds-btn--ghost" disabled={Boolean(reason)} onClick={onSearch}>
      <Search size={13} />
      <span>{t('Search Original Posts', '查看原文与讨论树')}</span>
    </button>
    <button type="button" className="ds-btn ds-btn--ghost" onClick={() => void downloadSample()}
      disabled={!ready || content.length === 0 || !allowed || checking} aria-describedby={notice ? 'project-export-notice' : undefined}>
      <Download size={13} />
      <span>{t('Export evidence samples (CSV)', '导出证据样本（CSV）')}</span>
    </button>
    {projectId && (
      <>
        <select
          className="wb-input"
          aria-label={t('Export row cap', '导出行数上限')}
          value={exportMaxRows}
          onChange={(e) => setExportMaxRows(Number(e.target.value) === 10000 ? 10000 : 50000)}
          style={{ width: 'auto', height: 30, fontSize: 11, padding: '0 8px' }}
        >
          <option value={50000}>{t('Up to 50k rows', '最多 50,000 条')}</option>
          <option value={10000}>{t('Up to 10k rows', '最多 10,000 条')}</option>
        </select>
        <button type="button" className="ds-btn ds-btn--ghost" onClick={() => void downloadExport('csv')}
          disabled={!ready || !content.length || !allowed || checking}>
          <Download size={13} />
          <span>{t('Filtered Export (CSV)', '按筛选导出 (CSV)')}</span>
        </button>
        <button type="button" className="ds-btn ds-btn--ghost" onClick={() => void downloadExport('json')}
          disabled={!ready || !content.length || !allowed || checking}>
          <Download size={13} />
          <span>{t('Filtered Export (JSON)', '按筛选导出 (JSON)')}</span>
        </button>
      </>
    )}
    </div>
    {reason ? <small role="status">{reason}</small>
      : contentQuery.isError ? <p role="alert">{t('Could not read the selected samples.', '无法读取所选样本。')}
        <button className="ds-btn ds-btn--ghost" onClick={() => void contentQuery.refetch()}>{t('Retry', '重试')}</button></p>
      : ready ? <small>{content.length
        ? t(`Evidence CSV includes ${content.length} items ranked by engagement (up to 100). Filtered exports use all matching data up to the row cap.`,
          `证据样本按互动排序，含 ${content.length} 条原文和链接，最多 100 条。按筛选导出保留已应用的范围，受行数上限约束。`)
        : t('No records match the applied filters.', '当前已应用的筛选没有匹配记录。')}</small>
      : <small role="status">{t('Checking selected samples…', '正在核对已选样本…')}</small>}
    {notice && <small id="project-export-notice" role="status">{notice}</small>}
    {exportNotice && (
      <small
        role={exportNotice.kind === 'warn' ? 'alert' : 'status'}
        style={{ color: exportNotice.kind === 'warn' ? '#b45309' : 'var(--muted)' }}
      >
        {exportNotice.text}
      </small>
    )}
    {exportErr && <small role="alert" style={{ color: '#a8462f' }}>{exportErr}</small>}
  </section>;
}

function ProjectForkPublishActions({
  project,
  isAdmin,
  onForked,
  onBanner,
}: {
  project: Project;
  isAdmin: boolean;
  onForked: (forkedId: string) => void;
  onBanner: (msg: string | null) => void;
}) {
  const { t } = useI18n();
  const forkMut = useForkProjectMutation();
  const publishMut = usePublishProjectMutation();
  const [mfaNeeded, setMfaNeeded] = useState(false);

  const nextVis = project.visibility === 'shared' ? 'private' : 'shared';

  const runPublish = async () => {
    onBanner(null);
    try {
      await publishMut.mutateAsync({
        projectId: project.id,
        visibility: nextVis,
        revision: project.revision,
      });
      setMfaNeeded(false);
    } catch (err) {
      if (isMfaRequiredError(err)) setMfaNeeded(true);
      else onBanner(formatApiError(err));
    }
  };

  return (
    <>
      {project.is_shared && (
        <button
          type="button"
          className="ds-btn ds-btn--ghost"
          disabled={forkMut.isPending}
          onClick={async () => {
            onBanner(null);
            try {
              const copy = await forkMut.mutateAsync({ projectId: project.id });
              onForked(copy.id);
            } catch (err) {
              onBanner(formatApiError(err));
            }
          }}
        >
          <Copy size={13} />
          <span>{forkMut.isPending ? t('Forking…', '正在复制…') : t('Fork to My Project', '复制到我的私有项目')}</span>
        </button>
      )}
      {isAdmin && project.can_edit && (
        <button
          type="button"
          className="ds-btn ds-btn--ghost"
          disabled={publishMut.isPending}
          onClick={() => void runPublish()}
        >
          <Globe size={13} />
          <span>{project.visibility === 'shared' ? t('Make Private', '设为私有') : t('Publish Shared', '发布为共享主题')}</span>
        </button>
      )}
      {mfaNeeded && <InlineMfaStepUp onVerified={runPublish} onCancel={() => setMfaNeeded(false)} />}
    </>
  );
}

type ProjectPageView = 'list' | 'my-jobs' | 'summary' | 'collect' | 'jobs' | 'batches' | 'overview' | 'intelligence' | 'reports';

function resolveProjectActiveView(
  urlView: string,
  urlProjectId: string,
): ProjectPageView {
  if (urlView === 'resources') {
    return 'list';
  }
  if (
    urlView === 'list' ||
    urlView === 'my-jobs' ||
    urlView === 'summary' ||
    urlView === 'collect' ||
    urlView === 'jobs' ||
    urlView === 'batches' ||
    urlView === 'overview' ||
    urlView === 'intelligence' ||
    urlView === 'reports'
  ) {
    return urlView;
  }
  if (!urlProjectId) {
    return 'list';
  }
  return 'summary';
}

function resolveActiveProjectTab(view: ProjectPageView): ProjectTabKey {
  if (view === 'batches' || view === 'collect') return 'batches';
  if (view === 'overview') return 'overview';
  if (view === 'jobs' || view === 'intelligence') return 'jobs';
  if (view === 'reports') return 'reports';
  return 'summary';
}

function ProjectAdvancedFilterFields({
  t,
  formAnyTerms,
  setFormAnyTerms,
  formAllTerms,
  setFormAllTerms,
  formExclusions,
  setFormExclusions,
  formScope,
  setFormScope,
  formSignal,
  setFormSignal,
  formPlatform,
  setFormPlatform,
  formKind,
  setFormKind,
  formThreadAware,
  setFormThreadAware,
  formIncludePush,
  setFormIncludePush,
}: {
  t: (en: string, zh: string) => string;
  formAnyTerms: string;
  setFormAnyTerms: (v: string) => void;
  formAllTerms: string;
  setFormAllTerms: (v: string) => void;
  formExclusions: string;
  setFormExclusions: (v: string) => void;
  formScope: SearchScope;
  setFormScope: (v: SearchScope) => void;
  formSignal: '' | SignalType;
  setFormSignal: (v: '' | SignalType) => void;
  formPlatform: '' | Platform;
  setFormPlatform: (v: '' | Platform) => void;
  formKind: '' | ContentKind;
  setFormKind: (v: '' | ContentKind) => void;
  formThreadAware: boolean;
  setFormThreadAware: (v: boolean) => void;
  formIncludePush: boolean;
  setFormIncludePush: (v: boolean) => void;
}) {
  return (
    <details className="collection-disclosure">
      <summary>{t('Advanced analysis filter rules (optional)', '高级分析过滤规则（可选，仅过滤已有样本）')}</summary>
      <div style={{ display: 'grid', gap: 10, marginTop: 10 }}>
        <div className="wb-grid-2">
          <div className="wb-field">
            <label>{t('anyTerms (OR, comma separated)', 'anyTerms（任意命中 OR）')}</label>
            <input className="wb-input" value={formAnyTerms} onChange={(e) => setFormAnyTerms(e.target.value)} placeholder="pricing, billing, churn" />
          </div>
          <div className="wb-field">
            <label>{t('allTerms (AND, comma separated)', 'allTerms（全部命中 AND）')}</label>
            <input className="wb-input" value={formAllTerms} onChange={(e) => setFormAllTerms(e.target.value)} placeholder="kubernetes" />
          </div>
        </div>
        <div className="wb-grid-2">
          <div className="wb-field">
            <label>{t('exclusions (NOT)', 'exclusions（排除词）')}</label>
            <input className="wb-input" value={formExclusions} onChange={(e) => setFormExclusions(e.target.value)} placeholder="hiring, sponsorship" />
          </div>
          <div className="wb-field">
            <label>{t('Search Scope', '词项匹配范围')}</label>
            <select className="wb-select" value={formScope} onChange={(e) => setFormScope(e.target.value as SearchScope)}>
              <option value="title_text">title_text</option>
              <option value="title">title</option>
              <option value="text">text</option>
            </select>
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
          <div className="wb-field">
            <label>{t('Signal', '信号')}</label>
            <select className="wb-select" value={formSignal} onChange={(e) => setFormSignal(e.target.value as '' | SignalType)}>
              <option value="">All</option>
              <option value="pain">pain</option>
              <option value="discussion">discussion</option>
            </select>
          </div>
          <div className="wb-field">
            <label>{t('Platform', '平台')}</label>
            <select className="wb-select" value={formPlatform} onChange={(e) => setFormPlatform(e.target.value as '' | Platform)}>
              <option value="">All</option>
              <option value="reddit">reddit</option>
              <option value="x">x</option>
              <option value="bluesky">bluesky</option>
            </select>
          </div>
          <div className="wb-field">
            <label>{t('Kind', '形态')}</label>
            <select className="wb-select" value={formKind} onChange={(e) => setFormKind(e.target.value as '' | ContentKind)}>
              <option value="">All</option>
              <option value="post">post</option>
              <option value="comment">comment</option>
              <option value="article">article</option>
            </select>
          </div>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, paddingTop: 4 }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
            <input type="checkbox" checked={formThreadAware} onChange={(e) => setFormThreadAware(e.target.checked)} />
            <span>{t('Group comments under their original post', '评论归入原帖讨论')}</span>
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
            <input type="checkbox" checked={formIncludePush} onChange={(e) => setFormIncludePush(e.target.checked)} />
            <span>{t('Include pushed samples in trends', '趋势中计入推流样本')}</span>
          </label>
        </div>
      </div>
    </details>
  );
}

export function ProjectsPage({
  actor,
  selectedProjectId,
  onSelectProjectId,
  initialSearchString = '',
  onNavigate,
  onDrilldown,
  onOpenContentDetail,
}: ProjectsPageProps) {
  const { t } = useI18n();
  const isAdmin = actor.role === 'owner' || actor.role === 'admin';
  const canCreateProject = actor.clientKind === 'browser';
  const [readerPreview, setReaderPreview] = useState<ReaderPreview | null>(null);
  const handleOpenInlineDetail = useCallback((contentId: string) => {
    setReaderPreview({
      id: contentId,
      title: '',
      url: null,
      author: null,
      sourceLabel: '',
      publishedAt: null,
      thumbnail: null,
      platform: '',
    });
  }, []);

  const projectsQuery = useProjectsQuery(true);
  const sourcesQuery = useSourcesQuery(true);
  const quotasSummaryQuery = useQuotasSummaryQuery(true);
  const monitorsQuery = useMonitorsQuery(true);
  const monitors = monitorsQuery.data?.monitors ?? [];
  const projects = useMemo(() => projectsQuery.data?.projects ?? [], [projectsQuery.data?.projects]);
  const sources = useMemo(() => sourcesQuery.data?.sources ?? [], [sourcesQuery.data?.sources]);
  const researchSources = useMemo(() => sources.filter(isResearchSource), [sources]);

  const searchParams = new URLSearchParams(initialSearchString);
  const urlProjectId = searchParams.get('projectId') || '';
  const urlView = searchParams.get('view') || '';
  const openNewFromUrl = searchParams.get('new') === '1';
  const requestedSourceId = searchParams.get('sourceId');
  const requestedSource = researchSources.find(source => source.id === requestedSourceId);

  const missingUrlProject = Boolean(
    urlProjectId && !projectsQuery.isLoading && !projects.some((p) => p.id === urlProjectId),
  );

  useEffect(() => {
    if (urlProjectId) {
      if (projects.some((p) => p.id === urlProjectId) && urlProjectId !== selectedProjectId) {
        onSelectProjectId(urlProjectId);
      }
      return;
    }
    if (projects.length > 0 && !projects.some((p) => p.id === selectedProjectId)) {
      onSelectProjectId(projects[0].id);
    }
  }, [projects, selectedProjectId, urlProjectId, onSelectProjectId]);

  const selectedProject = missingUrlProject
    ? undefined
    : projects.find((p) => p.id === (urlProjectId || selectedProjectId)) || projects[0];
  const canWrite = Boolean(selectedProject?.can_edit ?? isAdmin);
  const activeView = resolveProjectActiveView(urlView, urlProjectId);
  const legacyAnalysis = searchParams.get('legacy') === '1';
  const isSpaceLevelView = activeView === 'list' || activeView === 'my-jobs';
  useAssistantSelection('/projects',{projectId:isSpaceLevelView?undefined:selectedProject?.id,view:activeView});
  const projectReportCount = selectedProject?.data_summary?.report_count ?? 0;
  const go = useCallback(
    (path: string) => {
      if (onNavigate) onNavigate(path);
    },
    [onNavigate],
  );
  const projectStudyQuery = useQuery({
    queryKey: ['project-explore-study', selectedProject?.id],
    queryFn: ({ signal }) => liveFetch<{ study: ExploreAnalyzeResponse | null; request?: import('../../../../packages/contracts/src/explore').ExploreAnalyzeRequest }>(
      `/explore/projects/${encodeURIComponent(selectedProject!.id)}/study`, { signal },
    ),
    enabled: Boolean(selectedProject && (activeView === 'overview' && !legacyAnalysis
      || (activeView === 'jobs' && selectedProject.study_snapshot))),
    retry: false,
  });

  const [pageBanner, setPageBanner] = useState<string | null>(null);

  // The item being edited can differ from the study open in the sidebar.
  const [editor, setEditor] = useState<{ mode: 'create' } | { mode: 'edit'; id: string } | null>(null);
  const modalMode = editor?.mode;
  const nameField = useRef<HTMLInputElement>(null);
  const [formName, setFormName] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formDatasetMode, setFormDatasetMode] = useState<'batch' | 'source_filter'>('batch');
  const [formSourceIds, setFormSourceIds] = useState<string[]>([]);
  const [formAnyTerms, setFormAnyTerms] = useState('');
  const [formAllTerms, setFormAllTerms] = useState('');
  const [formExclusions, setFormExclusions] = useState('');
  const [formScope, setFormScope] = useState<SearchScope>('title_text');
  const [formSignal, setFormSignal] = useState<'' | SignalType>('');
  const [formPlatform, setFormPlatform] = useState<'' | Platform>('');
  const [formKind, setFormKind] = useState<'' | ContentKind>('');
  const [formThreadAware, setFormThreadAware] = useState(true);
  const [formIncludePush, setFormIncludePush] = useState(false);
  const [formRevision, setFormRevision] = useState(1);
  const [formError, setFormError] = useState<string | null>(null);
  const [conflict409, setConflict409] = useState(false);

  const createMut = useCreateProjectMutation();
  const updateMut = useUpdateProjectMutation();
  const deleteMut = useDeleteProjectMutation();

  const [reloadingDraft, setReloadingDraft] = useState(false);
  const saving = createMut.isPending || updateMut.isPending || reloadingDraft;

  const openCreate = useCallback((presetSource?: typeof requestedSource) => {
    setPageBanner(null);
    setEditor({ mode: 'create' });
    setFormName('');
    setFormDescription('');
    setFormDatasetMode(presetSource ? 'source_filter' : 'batch');
    setFormSourceIds(presetSource ? [presetSource.id] : []);
    setFormAnyTerms('');
    setFormAllTerms('');
    setFormExclusions('');
    setFormScope('title_text');
    setFormSignal('');
    setFormPlatform('');
    setFormKind('');
    setFormThreadAware(true);
    setFormIncludePush(presetSource?.deliveryMode === 'push');
    setFormRevision(1);
    setFormError(null);
    setConflict409(false);
  }, [setEditor, setFormName, setFormDescription, setFormDatasetMode, setFormSourceIds,
    setFormAnyTerms, setFormAllTerms, setFormExclusions, setFormScope, setFormSignal,
    setFormPlatform, setFormKind, setFormThreadAware, setFormIncludePush, setFormRevision,
    setFormError, setConflict409]);

  const didHandleUrlNew = useRef(false);
  useEffect(() => {
    if (!openNewFromUrl) didHandleUrlNew.current = false;
    if (openNewFromUrl && canCreateProject && !didHandleUrlNew.current) {
      if (requestedSourceId && sourcesQuery.isPending) return;
      const timer = setTimeout(() => {
        didHandleUrlNew.current = true;
        if (requestedSourceId && !requestedSource) {
          setPageBanner(t('The selected source is unavailable or belongs to Information Feed (excluded from Research Projects).', '所选来源当前不可用，或属于资讯信息流来源（不纳入研究项目）。'));
          return;
        }
        openCreate(requestedSource);
      }, 0);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [openNewFromUrl, canCreateProject, openCreate, requestedSource, requestedSourceId, sourcesQuery.isPending, t]);

  // Removed unused filter pop listener

  const openEdit = (p: Project) => {
    setEditor({ mode: 'edit', id: p.id });
    setFormName(p.name);
    setFormDescription(p.description ?? '');
    setFormDatasetMode(p.dataset_mode ?? 'source_filter');
    setFormSourceIds([...p.source_ids]);
    setFormAnyTerms((p.filter.anyTerms || []).join(', '));
    setFormAllTerms((p.filter.allTerms || []).join(', '));
    setFormExclusions((p.filter.exclusions || []).join(', '));
    setFormScope(p.filter.searchScope || 'title_text');
    setFormSignal(p.filter.signal || '');
    setFormPlatform(p.filter.platform || '');
    setFormKind(p.filter.kind || '');
    setFormThreadAware(p.thread_aware);
    setFormIncludePush(p.include_push_in_trends);
    setFormRevision(p.revision);
    setFormError(null);
    setConflict409(false);
  };

  const parseCsvTerms = (raw: string) =>
    raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || conflict409) return;
    setFormError(null);
    setConflict409(false);

    if (!formName.trim() || formName.trim().length > 100) {
      setFormError(t('Project name must be 1..100 characters.', '项目名称须为 1..100 个字符。'));
      return;
    }
    if (formDatasetMode === 'source_filter' && formSourceIds.length < 1) {
      setFormError(t('Select at least 1 research source for source-filter mode.', '按来源筛选模式至少须绑定 1 个研究来源。'));
      return;
    }

    const filter: ProjectInput['filter'] = {
      searchScope: formScope,
      ...(parseCsvTerms(formAnyTerms).length ? { anyTerms: parseCsvTerms(formAnyTerms) } : {}),
      ...(parseCsvTerms(formAllTerms).length ? { allTerms: parseCsvTerms(formAllTerms) } : {}),
      ...(parseCsvTerms(formExclusions).length ? { exclusions: parseCsvTerms(formExclusions) } : {}),
      ...(formSignal ? { signal: formSignal } : {}),
      ...(formPlatform ? { platform: formPlatform } : {}),
      ...(formKind ? { kind: formKind } : {}),
    };

    const filterErr = validateFilterInput(filter);
    if (filterErr) {
      setFormError(filterErr);
      return;
    }

    const payload: ProjectInput = {
      name: formName.trim(),
      description: formDescription.trim() || null,
      datasetMode: formDatasetMode,
      sourceIds: formDatasetMode === 'batch' ? [] : formSourceIds,
      filter,
      threadAware: formThreadAware,
      includePushInTrends: formIncludePush,
    };

    try {
      if (modalMode === 'create') {
        const created = await createMut.mutateAsync(payload);
        onSelectProjectId(created.id);
        setEditor(null);
        go(`/projects?view=${created.dataset_mode === 'batch' ? 'collect' : 'overview'}&projectId=${encodeURIComponent(created.id)}`);
      } else if (editor?.mode === 'edit') {
        await updateMut.mutateAsync({
          id: editor.id,
          input: { ...payload, revision: formRevision },
        });
        setEditor(null);
      }
    } catch (err) {
      if (editor?.mode === 'edit' && err instanceof ApiError && err.status === 409) {
        setConflict409(true);
        setFormError(t('This study changed elsewhere. Copy any edits you want to keep before reloading.', '此研究已被修改。请先复制要保留的输入，再载入最新设置。'));
      } else {
        setFormError(formatApiError(err));
      }
    }
  };

  const [deleteDialogProject, setDeleteDialogProject] = useState<Project | null>(null);
  const [deleteKeepReports, setDeleteKeepReports] = useState(true);
  const [deleteKeepAssets, setDeleteKeepAssets] = useState(true);

  const handleDelete = (p: Project) => {
    setPageBanner(null);
    setDeleteKeepReports(true);
    setDeleteKeepAssets(true);
    setDeleteDialogProject(p);
  };

  const confirmDeleteProject = async () => {
    if (!deleteDialogProject) return;
    setPageBanner(null);
    try {
      await deleteMut.mutateAsync({
        id: deleteDialogProject.id,
        revision: deleteDialogProject.revision,
        keepReports: deleteKeepReports,
        keepAssets: deleteKeepAssets,
      });
      setDeleteDialogProject(null);
    } catch (err) {
      setPageBanner(formatApiError(err));
    }
  };

  const exportDisabled = !isAdmin && quotasSummaryQuery.data?.effectivePolicy.exportEnabled === false;

  const shareUrl = selectedProject ? new URL(
    `/projects?view=summary&projectId=${encodeURIComponent(selectedProject.id)}`, window.location.origin,
  ).href : '';
  const activeTab = resolveActiveProjectTab(activeView);

  return (
    <div className="ds-page">
      {/* Breadcrumb */}
      <div className="crumb">
        <button type="button" onClick={() => go('/projects?view=list')}>
          {t('Research Space', '研究空间')}
        </button>
        <span>/</span>
        {activeView === 'my-jobs' ? (
          <b>{t('Task Records', '任务记录')}</b>
        ) : activeView === 'list' ? (
          <b>{t('All Studies', '全部研究')}</b>
        ) : (
          <>
            {selectedProject ? <ProjectSwitcher projects={projects} selected={selectedProject} onSelect={next => {
              const view = activeView === 'collect' && !next.can_edit ? 'overview' : activeView;
              const params = new URLSearchParams({ view, projectId: next.id });
              if (legacyAnalysis && view === 'overview') params.set('legacy', '1');
              onSelectProjectId(next.id);
              setPageBanner(null);
              go('/projects?' + params.toString());
            }} /> : <span>{t('Study', '研究项目')}</span>}
            <span>/</span>
            <b>
              {activeView === 'summary'
                ? t('Overview', '概览')
                : activeView === 'collect'
                  ? t('Collect Fresh Materials', '获取最新资料')
                  : activeView === 'batches'
                    ? t('Materials', '研究资料')
                    : activeView === 'jobs'
                      ? t('Collection & Monitor', '采集与监测')
                      : activeView === 'intelligence'
                        ? t('Monitoring Insights', '监测看板')
                        : activeView === 'reports'
                          ? t('Reports', '研究报告')
                          : t('Analysis & Explore', '分析与探索')}
            </b>
          </>
        )}
      </div>

      {/* Fixed 5-Tab Project Context Header when inside a research study */}
      {!isSpaceLevelView && selectedProject && (
        <ProjectContextHeader
          key={'header:' + selectedProject.id + activeView}
          project={selectedProject}
          activeTab={activeTab}
          monitors={monitors}
          reportCount={projectReportCount}

          canWrite={canWrite}
          shareUrl={shareUrl}
          onNavigate={go}
          onEdit={() => openEdit(selectedProject)}
          onDelete={() => void handleDelete(selectedProject)}
          onBanner={setPageBanner}
          forkPublishSlot={<>
            {canWrite && (activeView!=='overview' || legacyAnalysis || !projectStudyQuery.data?.study) ? (
              <button type="button" className="ds-btn ds-btn--ghost" onClick={() =>
                go('/settings?tab=automation&projectId='+encodeURIComponent(selectedProject.id))}>
                {t('Schedule report','周期报告')}
              </button>
            ) : null}
            <ProjectForkPublishActions
              project={selectedProject}
              isAdmin={isAdmin}
              onForked={(forkedId) => {
                onSelectProjectId(forkedId);
                go(`/projects?view=summary&projectId=${encodeURIComponent(forkedId)}`);
              }}
              onBanner={setPageBanner}
            />
          </>}
        />
      )}

      {!isSpaceLevelView && activeView !== 'collect' && selectedProject && !canWrite && (
        <div className="wb-alert wb-alert--info" style={{ marginBottom: 14 }}>
          <span>
            {t(
              'Shared study (read-only): you can analyze, explore, export, and generate reports. Create your own private study to collect or modify materials.',
              '当前为团队共享只读研究：可正常分析、探索、导出与生成报告；如需自定义采集与管理资料，请新建个人私有研究。',
            )}
          </span>
        </div>
      )}

      {pageBanner && <div role="alert" className="wb-alert wb-alert--error" style={{ marginBottom: 14 }}>{pageBanner}</div>}

      {selectedProject && activeView === 'overview' &&
        <div role="group" className="project-analysis-toggle" aria-label={t('Study view', '研究视图')} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <button type="button" aria-pressed={!legacyAnalysis}
            onClick={() => go(`/projects?view=overview&projectId=${encodeURIComponent(selectedProject.id)}`)}>
            {t('Insights & charts', '分析图表')}
          </button>
          <button type="button" aria-pressed={legacyAnalysis}
            onClick={() => go(`/projects?view=overview&projectId=${encodeURIComponent(selectedProject.id)}&legacy=1`)}>
            {t('Dashboard & export', '数据看板与导出')}
          </button>
          <button type="button" className="ds-btn ds-btn--ghost" style={{ marginLeft: 'auto', height: 28, fontSize: 12 }}
            onClick={() => onDrilldown(selectedProject.id)}>
            {t('Search & export originals', '检索与导出原文')}
          </button>
        </div>}

      {activeView === 'my-jobs' ? (
        <ResearchTasksView actor={actor} projects={projects} search={initialSearchString} onNavigate={go} />
      ) : projectsQuery.isPending ? (
        <p role="status">{t('Loading studies…', '正在加载研究项目…')}</p>
      ) : projectsQuery.isError ? (
        <div className="wb-alert wb-alert--error" role="alert">
          {t('Could not load studies.', '无法读取研究项目。')}
          <button type="button" className="ds-btn ds-btn--ghost" onClick={() => void projectsQuery.refetch()}>{t('Retry', '重试')}</button>
        </div>
      ) : activeView === 'list' ? (
        <ResearchListView
          projects={projects}
          activeProjectId={selectedProject?.id}
          maxProjects={quotasSummaryQuery.data?.effectivePolicy.maxProjects}
          isViewer={!isAdmin}
          monitors={monitors}
          onOpenSummary={(p) => {
            onSelectProjectId(p.id);
            go(`/projects?view=summary&projectId=${encodeURIComponent(p.id)}`);
          }}
          onOpenAnalysis={(p) => {
            onSelectProjectId(p.id);
            go(`/projects?view=overview&projectId=${encodeURIComponent(p.id)}`);
          }}
          onEdit={(p) => openEdit(p)}
          onDelete={(p) => void handleDelete(p)}
          onCreate={canCreateProject ? () => openCreate() : undefined}
          onNavigate={go}
        />
      ) : missingUrlProject ? (
        <div className="wb-card" style={{ padding: 28, textAlign: 'center' }}>
          <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 6 }}>
            {t('Study not found or no access', '该研究不存在或当前账号无权访问')}
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--muted)', marginBottom: 14 }}>
            {t(
              'The requested study is not in your accessible studies list. It may have been deleted or belong to another account.',
              '请求的研究不在当前账号可访问列表中，可能已被删除或属于其他成员的私有研究。',
            )}
          </div>
          <button type="button" className="ds-btn" onClick={() => go('/projects?view=list')}>
            {t('Back to All Studies', '返回全部研究')}
          </button>
        </div>
      ) : !legacyAnalysis && selectedProject && activeView === 'overview' && !projectStudyQuery.isError && projectStudyQuery.data?.study ? (
        projectStudyQuery.data.study.studyId.startsWith('atlas_') ? (
          <Suspense fallback={<p className="ds-page" role="status">正在加载智能研究快照…</p>}>
            <ResearchSession key={projectStudyQuery.data.study.studyId} owner={actor.userId} search={'?view=atlas&studyId=' + projectStudyQuery.data.study.studyId} go={go} />
          </Suspense>
        ) :
        <ExploreInsightsWorkspace embedded key={selectedProject.id+":"+projectStudyQuery.data.study.studyId} initialProjectId={selectedProject.id}
          savedProjectStudy={projectStudyQuery.data.study} initialRequest={projectStudyQuery.data.request} onNavigate={go} />
      ) : !legacyAnalysis && selectedProject && activeView === 'overview' && projectStudyQuery.isLoading ? (
        <p role="status">{t('Loading the saved research…', '正在读取已保存的研究…')}</p>
      ) : !legacyAnalysis && selectedProject && activeView === 'overview' && projectStudyQuery.isError ? (
        <div className="wb-alert wb-alert--error" role="alert">
          {formatApiError(projectStudyQuery.error)}
          <button type="button" className="ds-btn ds-btn--ghost" disabled={projectStudyQuery.isFetching}
            onClick={()=>void projectStudyQuery.refetch()}>{t('Reload saved analysis','重新读取已保存的分析')}</button>
          <button type="button" className="ds-btn ds-btn--ghost"
            onClick={()=>go(`/projects?view=batches&projectId=${encodeURIComponent(selectedProject.id)}`)}>{t('View materials','查看研究资料')}</button>
        </div>
      ) : !legacyAnalysis && selectedProject && activeView === 'overview' ? (
        <ExploreInsightsWorkspace embedded key={selectedProject.id} initialProjectId={selectedProject.id}
          initialQuery={selectedProject.research_goal ?? ''} onNavigate={go} />
      ) : activeView === 'summary' && selectedProject ? (
        <ProjectSummaryView actorId={actor.userId} onOpen={handleOpenInlineDetail} key={selectedProject.id} project={selectedProject} monitors={monitors} onNavigate={go} />
      ) : activeView === 'collect' && selectedProject ? (
        <div style={{ display: 'grid', gap: 12 }}>
          <div>
            <button
              type="button"
              className="ds-btn ds-btn--ghost"
              onClick={() => go(`/projects?view=batches&projectId=${encodeURIComponent(selectedProject.id)}`)}
            >
              <ArrowLeft size={13} />
              <span>{t('Back to Research Materials', '返回研究资料')}</span>
            </button>
          </div>
          <ProjectCollectView
            key={selectedProject.id}
            actor={actor}
            project={selectedProject}
            sources={sources}
            initialSearch={initialSearchString}
            onNavigate={go}
          />
        </div>
      ) : activeView === 'jobs' && selectedProject ? (
        <div style={{ display: 'grid', gap: 16 }}>
          <ReportSchedulesPanel key={'schedules:' + selectedProject.id} projectId={selectedProject.id} projectName={selectedProject.name}
            projectTopic={projectStudyQuery.data?.study?.query}
            projectPlatforms={selectedProject.study_snapshot?.platforms
              .flatMap(({ platform }) => platform === 'web' || platform === 'reddit' || platform === 'x' ? [platform] : [])}
            hideCollectionKind
            onNavigate={go} />
          <ProjectJobsView
            key={selectedProject.id}
            actor={actor}
            project={selectedProject}
            quota={quotasSummaryQuery.data}
            monitors={monitors}
            jobId={searchParams.get('jobId') ?? undefined}
            onNavigate={go}
            onOpenAnalytics={(monitorId) =>
              go(`/projects?view=intelligence&projectId=${encodeURIComponent(selectedProject.id)}&monitorId=${encodeURIComponent(monitorId)}`)
            }
          />
        </div>
      ) : activeView === 'batches' && selectedProject ? (
        <ProjectMaterialsView
          key={selectedProject.id}
          project={selectedProject}
          batchId={searchParams.get('batchId') ?? undefined}
          initialShowAdd={searchParams.get('add') === '1'}
          allProjects={projects}
          onNavigate={go}
        />
      ) : activeView === 'reports' && selectedProject ? (
        <ProjectReportsTabView project={selectedProject} onNavigate={go} />
      ) : activeView === 'intelligence' ? (
        <div style={{ display: 'grid', gap: 12 }}>
          {selectedProject && (
            <div>
              <button
                type="button"
                className="ds-btn ds-btn--ghost"
                onClick={() => go(`/projects?view=jobs&projectId=${encodeURIComponent(selectedProject.id)}`)}
              >
                <ArrowLeft size={13} />
                <span>{t('Back to Collection & Monitor', '返回采集与监测')}</span>
              </button>
            </div>
          )}
          <IntelligenceAnalyticsView
            monitors={monitors}
            projectId={selectedProject?.id}
            initialMonitorId={searchParams.get('monitorId') ?? undefined}
            onNavigate={go}
            onOpenContentDetail={handleOpenInlineDetail}
          />
        </div>
      ) : (
        <>
          {!projectsQuery.isLoading && !selectedProject && (
            <div className="ds-card" style={{ padding: 28, textAlign: 'center', marginBottom: 16 }}>
              <h3 style={{ fontFamily: 'var(--font-display)', fontSize: 17, fontWeight: 650, marginBottom: 6 }}>
                {t('No Research Studies Yet', '尚未创建研究')}
              </h3>
              <p style={{ fontSize: 12.5, color: 'var(--muted)', maxWidth: 520, margin: '0 auto 14px' }}>
                {t(
                  'Start by generating a research report or creating a dedicated study space.',
                  '可以直接发起独立报告，或新建一项专题研究。',
                )}
              </p>
              <div style={{ display: 'flex', justifyContent: 'center', gap: 8 }}>
                <button type="button" className="ds-btn ds-btn--brand" onClick={() => go('/reports/new')}>
                  <span>{t('Create Report', '发起研究报告')}</span>
                </button>
                {canCreateProject && (
                  <button type="button" className="ds-btn ds-btn--ghost" onClick={() => openCreate()}>
                    <Plus size={14} />
                    <span>{t('New Study', '新建研究')}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {selectedProject && (
            <>
              <ContentResearchWorkspace
                key={selectedProject.id}
                onDrilldown={onDrilldown}
                renderActions={(filter, reason, search) =>
                  <ProjectEvidenceExport key={JSON.stringify(filter)} isAdmin={isAdmin}
                    quota={quotasSummaryQuery} projectId={selectedProject.id} activeFilter={filter}
                    reason={reason} onSearch={search} />}
                project={selectedProject}
                initialLayer={
                  searchParams.get('layer') === 'l2'
                    ? 'l2'
                    : searchParams.get('layer') === 'l3'
                      ? 'l3'
                      : 'l1'
                }
                exportDisabled={exportDisabled}
                onOpenContentDetail={handleOpenInlineDetail}
                onNavigate={go}
              />
            </>
          )}
        </>
      )}

      {/* AUD-P2-04: Granular Delete Project Dialog (choose whether to retain reports & bookmarks) */}
      {deleteDialogProject && (
        <Dialog open onOpenChange={open => { if (!open && !deleteMut.isPending) setDeleteDialogProject(null); }}>
          <DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-y-auto" showCloseButton={!deleteMut.isPending}>
            <DialogTitle>{t('Delete Research Project', '删除研究项目')}</DialogTitle>
            <DialogDescription>
              {t(
                `Delete "${deleteDialogProject.name}"? Shared public data and historical archives are never deleted. Choose what to keep:`,
                `确定删除「${deleteDialogProject.name}」？公共采集数据与历史归档不会被删除。请选择关联资产处理方式：`,
              )}
            </DialogDescription>
            <div style={{ display: 'grid', gap: 10 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
                <input type="checkbox" checked={deleteKeepReports} onChange={(e) => setDeleteKeepReports(e.target.checked)} />
                <span>{t('Keep generated reports in My Reports', '保留已生成的正式报告（保留在「我的报告」）')}</span>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
                <input type="checkbox" checked={deleteKeepAssets} onChange={(e) => setDeleteKeepAssets(e.target.checked)} />
                <span>{t('Keep bookmarked findings & evidence in Bookmarks', '保留已收藏的研究发现与原文（保留在「收藏与查询」）')}</span>
              </label>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="ds-btn ds-btn--ghost" disabled={deleteMut.isPending} onClick={() => setDeleteDialogProject(null)}>
                {t('Cancel', '取消')}
              </button>
              <button type="button" className="ds-btn ds-btn--danger" disabled={deleteMut.isPending} onClick={() => void confirmDeleteProject()}>
                {deleteMut.isPending ? t('Deleting…', '正在删除…') : t('Confirm Delete', '确认删除')}
              </button>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {editor && (
        <Dialog open onOpenChange={open => { if (!open && !saving) setEditor(null); }}>
          <DialogContent className="sm:max-w-xl max-h-[90dvh] overflow-y-auto" showCloseButton={!saving} initialFocus={nameField}>
            <DialogTitle>
              {modalMode === 'edit' ? t('Edit study settings', '编辑研究设置') : formDatasetMode === 'source_filter'
                ? t('Create Monitoring Project', '新建监测项目') : t('New research project', '新建研究项目')}
            </DialogTitle>
            <DialogDescription>
              {modalMode === 'create'
                ? formDatasetMode === 'source_filter' && requestedSource
                  ? t('This project will use stored and future samples from the selected source.', '此项目将使用所选来源已入库和后续入库的样本。') + ' · ' + requestedSource.label
                  : t(
                    'The project starts empty. Next, link an archive, reuse batches or preview new collection. Creating the project costs nothing.',
                    '项目创建后没有样本。下一步可关联归档、复用数据批次或预览新采集。创建项目不消耗采集额度。',
                  )
                : t(
                    'Advanced analysis filters govern stored sample aggregation only — never rewrites source crawl targets or triggers paid runs.',
                    '高级分析过滤条件仅作用于已纳入本项目的样本聚合与钻取，不会改写来源采集词，也不会主动触发付费抓取。',
                  )}
            </DialogDescription>

            {formError && (
              <div role="alert" className="wb-alert wb-alert--error" style={{ marginBottom: 14, flexDirection: 'column', alignItems: 'flex-start' }}>
                <div>{formError}</div>
                {conflict409 && editor.mode === 'edit' && (
                  <button type="button" className="ds-btn ds-btn--ghost" disabled={projectsQuery.isFetching}
                    onClick={async () => {
                      setReloadingDraft(true);
                      const latest = await projectsQuery.refetch();
                      setReloadingDraft(false);
                      const fresh = latest.data?.projects.find(p => p.id === editor.id);
                      if (latest.isSuccess && fresh?.can_edit) openEdit(fresh);
                      else setFormError(t('Unable to read the latest settings. Check access and retry.', '无法载入最新设置，请核对访问权限后重试。'));
                    }}>
                    <RefreshCw size={14} /> {t('Discard edits and reload', '放弃本次输入并载入最新设置')}
                  </button>
                )}
              </div>
            )}

            <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="wb-field">
                <label htmlFor="monitoring-project-name">{t('Project name (up to 100 characters)', '项目名称（最多 100 字）')}</label>
                <input ref={nameField} id="monitoring-project-name" className="wb-input" value={formName} onChange={(e) => setFormName(e.target.value)} maxLength={100} required />
              </div>

              <div className="wb-field">
                <label htmlFor="monitoring-project-desc">{t('Research Topic / Notes (optional)', '研究主题与目标说明（可选）')}</label>
                <input id="monitoring-project-desc" className="wb-input" value={formDescription} onChange={(e) => setFormDescription(e.target.value)} maxLength={500} placeholder={t('e.g. Track developer feedback on AI coding tools', '例如：追踪开发者对 AI 编程工具的真实反馈')} />
              </div>

              {modalMode === 'edit' && formDatasetMode === 'source_filter' && (
              <div className="wb-field">
                <label>{t('Bound Research Sources (min 1 · Information Feed sources excluded)', '绑定研究来源（至少 1 个 · 资讯信息流源已隔离）')}</label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 6, maxHeight: 130, overflowY: 'auto', padding: 8, border: '1px solid var(--line)', borderRadius: 6 }}>
                  {researchSources.map((s) => {
                    const checked = formSourceIds.includes(s.id);
                    return (
                      <label key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setFormSourceIds((prev) => (checked ? prev.filter((id) => id !== s.id) : [...prev, s.id]))
                          }
                        />
                        <span>[{s.platform.toUpperCase()}] {s.label} ({s.deliveryMode})</span>
                      </label>
                    );
                  })}
                  {researchSources.length === 0 && (
                    <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                      {t('No research sources configured yet.', '暂无已配置的社媒/归档研究源。')}
                    </span>
                  )}
                </div>
              </div>
              )}

              {modalMode === 'edit' && (
                <ProjectAdvancedFilterFields
                  t={t}
                  formAnyTerms={formAnyTerms}
                  setFormAnyTerms={setFormAnyTerms}
                  formAllTerms={formAllTerms}
                  setFormAllTerms={setFormAllTerms}
                  formExclusions={formExclusions}
                  setFormExclusions={setFormExclusions}
                  formScope={formScope}
                  setFormScope={setFormScope}
                  formSignal={formSignal}
                  setFormSignal={setFormSignal}
                  formPlatform={formPlatform}
                  setFormPlatform={setFormPlatform}
                  formKind={formKind}
                  setFormKind={setFormKind}
                  formThreadAware={formThreadAware}
                  setFormThreadAware={setFormThreadAware}
                  formIncludePush={formIncludePush}
                  setFormIncludePush={setFormIncludePush}
                />
              )}

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button type="button" className="ds-btn ds-btn--ghost" disabled={saving} onClick={() => setEditor(null)}>
                  {t('Cancel', '取消')}
                </button>
                <button type="submit" className="ds-btn ds-btn--brand" disabled={saving || conflict409 || !formName.trim()}>
                  {reloadingDraft ? t('Loading…', '载入中…') : saving ? t('Saving…', '保存中…') : modalMode === 'create' ? t('Create Project', '创建项目') : t('Save Changes', '保存修改')}
                </button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {readerPreview && (
        <ReaderDrawer
          preview={readerPreview}
          actor={actor}
          onOpenAuth={() => {}}
          onSelectRelated={(ev) => handleOpenInlineDetail(ev.id)}
          onOpenFullDetail={onOpenContentDetail}
          onClose={() => setReaderPreview(null)}
        />
      )}
    </div>
  );
}
