import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { liveFetch } from '../api/client';
import type { ExploreCapabilitiesResponse } from '../../../../packages/contracts/src/explore';
import { formatProjectStudySamples } from '../../../../packages/contracts/src/projects';
import {
  Activity,
  ArrowRight,
  Bookmark,
  ChevronRight,
  CircleCheck,
  CircleAlert,
  Clock,
  Compass,
  Copy,
  Database,
  Edit3,
  FileText,
  FolderPlus,
  Globe,
  Info,
  Layers,
  Link2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  formatApiError,
  useAttachProjectBatchMutation,
  useBatchesQuery,
  useRecentJobsQuery,
} from '../api/hooks';
import {
  useDiscoverReportResourcesMutation,
  useReportRunsQuery,
  useReportsListQuery,
} from '../api/reports';
import type { Actor, IntelMonitorDto, Project } from '../contracts/api';
import { useI18n } from '../i18n/translations';
import { Badge } from './ui/badge';
import { Empty } from './ui/empty';
import { Button } from './ui/button';
import { Select } from './ui/select';
import { PlatformLogo } from './explore/ScopeSelectors';
import { ProjectBatchesView } from './ProjectWorkspaceViews';
import { ReportLibraryView } from './reports/ReportLibraryView';
export { ResearchAllStudiesView as ResearchListView } from './research/ResearchAllStudiesView';

export type ProjectTabKey = 'summary' | 'batches' | 'overview' | 'jobs' | 'reports';

const REPORT_TEMPLATE_ZH: Record<string, string> = {
  industry: '行业情报简报',
  commerce: '电商市场研究',
  social: '社媒舆情洞察',
  custom: '自定义研究报告',
};

function resolveProjectOriginLabel(
  project: Project,
  monitors: IntelMonitorDto[],
  t: (en: string, zh: string) => string,
): { kind: 'quick_research' | 'tracking' | 'manual'; label: string } {
  const hasMonitor = monitors.some((m) => m.projectId === project.id || project.linked_monitor_id === m.id);
  if (project.origin_kind === 'tracking' || hasMonitor) {
    return { kind: 'tracking', label: t('Continuous Tracking', '持续跟踪') };
  }
  if (project.origin_kind === 'quick_research') {
    return { kind: 'quick_research', label: t('Quick Research', '快速研究') };
  }
  return { kind: 'manual', label: t('Topic Research', '专题研究') };
}

export function ProjectContextHeader({
  project,
  activeTab,
  monitors,
  reportCount,
  isAdmin,
  canWrite,
  shareUrl,
  onNavigate,
  onEdit,
  onDelete,
  onForked,
  onBanner,
  forkPublishSlot,
}: {
  project: Project;
  activeTab: ProjectTabKey;
  monitors: IntelMonitorDto[];
  reportCount: number;
  isAdmin: boolean;
  canWrite: boolean;
  shareUrl: string;
  onNavigate: (path: string) => void;
  onEdit: () => void;
  onDelete: () => void;
  onForked?: (id: string) => void;
  onBanner: (msg: string | null) => void;
  forkPublishSlot?: React.ReactNode;
}) {
  const { t } = useI18n();
  const [shareOpen, setShareOpen] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const origin = resolveProjectOriginLabel(project, monitors, t);
  const pid = encodeURIComponent(project.id);
  const sampleCount = project.data_summary?.item_count ?? 0;
  const batchCount = project.enabled_batch_count ?? 0;

  const tabs: Array<{ key: ProjectTabKey; label: string; path: string; badge?: number }> = [
    { key: 'summary', label: t('Overview', '概览'), path: `/projects?view=summary&projectId=${pid}` },
    { key: 'batches', label: t('Materials', '研究资料'), path: `/projects?view=batches&projectId=${pid}`, badge: batchCount || undefined },
    { key: 'jobs', label: t('Collection & Monitor', '采集与监测'), path: `/projects?view=jobs&projectId=${pid}` },
    { key: 'reports', label: t('Reports', '研究报告'), path: `/projects?view=reports&projectId=${pid}`, badge: reportCount || undefined },
  ];

  void isAdmin;
  void onForked;

  return (
    <div style={{ display: 'grid', gap: 12, marginBottom: 16 }}>
      <div className="page-head" style={{ marginBottom: 0 }}>
        <div>
          <div className="page-title-row">
            <h1 className="page-title">{project.name}</h1>
            <Badge variant="secondary">{origin.label}</Badge>
            <Badge variant="outline">
              {project.visibility === 'shared' || project.is_shared ? t('Shared', '团队共享') : t('Private', '个人私有')}
            </Badge>
          </div>
          <p className="page-desc">
            {project.research_goal || project.description || t('Research workspace consolidating data materials, deep analysis, tracking, and reports.', '集中管理该主题的研究资料、深度分析、持续追踪与交付报告。')}
            {' · '}
            {project.study_snapshot ? t(
              `Saved study · ${formatProjectStudySamples(project.study_snapshot, 'en')}`,
              `已保存分析 · ${formatProjectStudySamples(project.study_snapshot, 'zh')}`,
            ) : project.dataset_mode === 'batch'
              ? t(`${batchCount} active datasets · ${sampleCount.toLocaleString()} items`, `${batchCount} 份启用资料 · ${sampleCount.toLocaleString()} 条样本`)
              : t(`${project.source_ids.length} bound sources`, `${project.source_ids.length} 个绑定来源`)}
          </p>
        </div>

        <div className="page-actions" data-ov-pop>
          <button
            type="button"
            className="ds-btn ds-btn--brand"
            onClick={() => onNavigate(`/reports/new?projectId=${pid}${project.study_snapshot ? `&studyId=${encodeURIComponent(project.study_snapshot.studyId)}` : ''}`)}
          >
            <FileText size={13} />
            <span>{t('Generate Report', '生成报告')}</span>
          </button>

          <div style={{ position: 'relative' }}>
            <button
              type="button"
              className="ds-btn ds-btn--ghost"
              onClick={() => { setShareCopied(false); setShareOpen((v) => !v); }}
            >
              <Link2 size={13} />
              <span>{t('Share', '分享')}</span>
            </button>
            {shareOpen && (
              <div className="ds-pop" style={{ top: 'calc(100% + 6px)', right: 0, width: 290 }}>
                <div className="pop-hd">
                  <span>{t('Share research link', '分享研究链接')}</span>
                </div>
                <p style={{ fontSize: 11, color: 'var(--muted)', lineHeight: 1.5, margin: '0 4px 10px' }}>
                  {t('Recipients open this study using their own workspace permissions.', '接收者将按自身工作台权限打开此研究。')}
                </p>
                <div style={{ display: 'flex', gap: 6, padding: '6px 8px', background: '#fbfcf7', border: '1px solid var(--line)', borderRadius: 5, alignItems: 'center' }}>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--muted)', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {shareUrl}
                  </span>
                  <button
                    type="button"
                    className="ds-btn"
                    style={{ height: 24, padding: '0 9px', fontSize: 10 }}
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(shareUrl);
                        setShareCopied(true);
                      } catch (err) {
                        onBanner(formatApiError(err));
                      }
                    }}
                  >
                    <Copy size={11} />
                    {shareCopied ? t('Copied', '已复制') : t('Copy', '复制')}
                  </button>
                </div>
              </div>
            )}
          </div>

          {forkPublishSlot}

          {canWrite && (
            <>
              <button type="button" className="ds-btn ds-btn--ghost" onClick={onEdit}>
                <Edit3 size={13} />
                <span>{t('Settings', '编辑')}</span>
              </button>
              <button
                type="button"
                className="icon-square"
                onClick={onDelete}
                title={t('Delete Research', '删除研究')}
              >
                <Trash2 size={14} color="#a8462f" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Fixed 5-Tab Project Navigation Bar */}
      <nav
        role="tablist"
        aria-label={t('Research tabs', '研究主区页签')}
        style={{
          display: 'flex',
          gap: 6,
          flexWrap: 'wrap',
          borderBottom: '1px solid var(--line)',
          paddingBottom: 10,
        }}
      >
        {tabs.map((tab) => {
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`ds-btn ${isActive ? '' : 'ds-btn--ghost'}`}
              style={{
                height: 32,
                padding: '0 14px',
                fontSize: 12.5,
                fontWeight: isActive ? 650 : 500,
              }}
              onClick={() => onNavigate(tab.path)}
            >
              <span>{tab.label}</span>
              {tab.badge !== undefined && (
                <span
                  className="tag"
                  style={{
                    fontSize: 10,
                    padding: '0 5px',
                    minHeight: 16,
                    marginLeft: 2,
                    background: isActive ? 'rgba(255,255,255,0.2)' : undefined,
                    color: isActive ? 'inherit' : undefined,
                  }}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
}

export function ProjectSummaryView({
  project,
  monitors,
  onNavigate,
}: {
  project: Project;
  monitors: IntelMonitorDto[];
  onNavigate: (path: string) => void;
}) {
  const { t } = useI18n();
  const reportsQuery = useReportsListQuery({ projectId: project.id, limit: 5 }, true);
  const projectReports = reportsQuery.data?.reports ?? [];
  const projectMonitors = monitors.filter((m) => m.projectId === project.id || project.linked_monitor_id === m.id);
  const pid = encodeURIComponent(project.id);
  const ds = project.data_summary;

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* KPI Row */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
        <div className="ds-card" style={{ padding: '14px 16px' }}>
          <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{t('Research Samples', '已纳入样本数')}</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4, fontFamily: 'var(--font-mono)' }}>
            {project.study_snapshot && project.study_snapshot.platforms.length > 1
              ? t('By platform', '分平台统计')
              : (project.study_snapshot?.analyzedCount ?? ds?.item_count ?? 0).toLocaleString()}
          </div>
          <div style={{ fontSize: 11, color: 'var(--faint)', marginTop: 2 }}>
            {project.study_snapshot && project.study_snapshot.platforms.length > 1
              ? t(formatProjectStudySamples(project.study_snapshot, 'en'), formatProjectStudySamples(project.study_snapshot, 'zh'))
              : t(`${project.enabled_batch_count ?? 0} active datasets`, `${project.enabled_batch_count ?? 0} 份启用资料`)}
          </div>
        </div>
        <div className="ds-card" style={{ padding: '14px 16px' }}>
          <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{t('Platforms Covered', '覆盖渠道')}</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }}>
            {project.study_snapshot?.platforms.length
              ? project.study_snapshot.platforms.map(({ platform, count }) => `${platform.toUpperCase()} ${count.toLocaleString()}`).join(' / ')
              : ds?.platforms.length ? ds.platforms.map((p) => p.toUpperCase()).join(' / ') : t('None yet', '待补充')}
          </div>
          <div style={{ fontSize: 11, color: 'var(--faint)', marginTop: 2 }}>
            {ds?.source_labels.slice(0, 2).join(' · ') || t('Add materials to start', '补充资料后自动统计')}
          </div>
        </div>
        <div className="ds-card" style={{ padding: '14px 16px' }}>
          <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{t('Generated Reports', '已生成报告')}</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4, fontFamily: 'var(--font-mono)' }}>
            {projectReports.length}
          </div>
          <div style={{ fontSize: 11, color: 'var(--faint)', marginTop: 2 }}>
            {projectReports[0] ? t(`Latest: ${projectReports[0].createdAt.slice(0, 10)}`, `最近：${projectReports[0].createdAt.slice(0, 10)}`) : t('Ready to generate', '可随时生成报告')}
          </div>
        </div>
        <div className="ds-card" style={{ padding: '14px 16px' }}>
          <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{t('Tracking Monitors', '持续跟踪计划')}</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4, fontFamily: 'var(--font-mono)' }}>
            {projectMonitors.filter((m) => m.enabled).length}
          </div>
          <div style={{ fontSize: 11, color: 'var(--faint)', marginTop: 2 }}>
            {projectMonitors.length > 0 ? t(`${projectMonitors.length} configured`, `共配置 ${projectMonitors.length} 项`) : t('Not scheduled yet', '尚未开启周期跟踪')}
          </div>
        </div>
      </div>

      {/* Quick Action Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
        <div className="ds-card" style={{ padding: 16, display: 'grid', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Compass size={16} color="var(--wb-purple)" />
            <b style={{ fontSize: 13.5 }}>{t('Run Analysis & Explore', '开展分析与探索')}</b>
          </div>
          <p style={{ fontSize: 12, color: 'var(--muted)', margin: 0, lineHeight: 1.5 }}>
            {t('Inspect content trends, pain points, audiences, or launch deep multi-panel Explore within this study scope.', '查看内容研究面板，或带着当前研究范围进入深度探索。')}
          </p>
          <div>
            <button type="button" className="ds-btn ds-btn--ghost" onClick={() => onNavigate(`/projects?view=overview&projectId=${pid}`)}>
              <span>{t('Start Analysis', '开展分析')}</span>
              <ArrowRight size={12} />
            </button>
          </div>
        </div>

        <div className="ds-card" style={{ padding: 16, display: 'grid', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Database size={16} color="var(--wb-teal)" />
            <b style={{ fontSize: 13.5 }}>{t('Add Research Materials', '补充研究资料')}</b>
          </div>
          <p style={{ fontSize: 12, color: 'var(--muted)', margin: 0, lineHeight: 1.5 }}>
            {t('Auto-discover related archives and shared datasets, collect fresh discussions, or reuse existing batches.', '自动寻找站内已有相关资料、发起新采集，或手动复用已有数据。')}
          </p>
          <div>
            <button type="button" className="ds-btn ds-btn--ghost" onClick={() => onNavigate(`/projects?view=batches&projectId=${pid}&add=1`)}>
              <span>{t('Add Materials', '补充资料')}</span>
              <ArrowRight size={12} />
            </button>
          </div>
        </div>

        <div className="ds-card" style={{ padding: 16, display: 'grid', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Activity size={16} color="#b45309" />
            <b style={{ fontSize: 13.5 }}>{t('Continuous Tracking & Auto-Reports', '设置持续跟踪与周期报告')}</b>
          </div>
          <p style={{ fontSize: 12, color: 'var(--muted)', margin: 0, lineHeight: 1.5 }}>
            {t('Schedule recurring monitoring collections and automatic daily or weekly research briefings.', '配置持续采集监测与按日/按周自动生成的周期研究报告。')}
          </p>
          <div>
            <button type="button" className="ds-btn ds-btn--ghost" onClick={() => onNavigate(`/projects?view=jobs&projectId=${pid}`)}>
              <span>{t('Configure Tracking', '设置跟踪')}</span>
              <ArrowRight size={12} />
            </button>
          </div>
        </div>

        <div className="ds-card" style={{ padding: 16, display: 'grid', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FileText size={16} color="var(--wb-purple)" />
            <b style={{ fontSize: 13.5 }}>{t('Generate Research Report', '生成交付报告')}</b>
          </div>
          <p style={{ fontSize: 12, color: 'var(--muted)', margin: 0, lineHeight: 1.5 }}>
            {t('Combine verified statistics, interactive charts, and grounded evidence into an exportable report.', '基于当前研究的真实数据与可追溯证据，一键生成可导出研究报告。')}
          </p>
          <div>
            <button type="button" className="ds-btn" onClick={() => onNavigate(`/reports/new?projectId=${pid}`)}>
              <span>{t('Generate Report', '生成报告')}</span>
              <ArrowRight size={12} />
            </button>
          </div>
        </div>
      </div>

      {/* Recent Reports for This Study */}
      <div className="ds-card">
        <div className="ds-card-hd" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div className="ds-card-title">{t('Recent Reports in This Study', '本研究近期报告')}</div>
            <div className="ds-card-sub">{t('Click any report to view full findings, charts, and traceable evidence.', '点击查看完整分析结论、交互图表与可核查原文证据。')}</div>
          </div>
          <button type="button" className="ds-btn ds-btn--ghost" onClick={() => onNavigate(`/projects?view=reports&projectId=${pid}`)}>
            <span>{t('All Study Reports', '全部报告')}</span>
            <ChevronRight size={13} />
          </button>
        </div>
        <div className="ds-card-bd">
          {projectReports.length === 0 ? (
            <p className="collection-hint">
              {t('No reports generated for this research yet. Click "Generate Report" to create your first deliverable.', '本研究尚未生成正式报告。点击上方「生成报告」即可基于当前资料产出完整报告。')}
            </p>
          ) : (
            <div style={{ display: 'grid', gap: 8 }}>
              {projectReports.map((rep) => (
                <div
                  key={rep.id}
                  className="job-row"
                  style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}
                >
                  <div style={{ minWidth: 0 }}>
                    <b style={{ fontSize: 13 }}>{rep.title}</b>
                    <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                      {rep.createdAt.slice(0, 16).replace('T', ' ')} UTC · {REPORT_TEMPLATE_ZH[rep.template] ?? rep.template} · {rep.evidenceCount} {t('evidence items', '条证据')}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="ds-btn ds-btn--ghost"
                    style={{ height: 28, fontSize: 11.5 }}
                    onClick={() => onNavigate(`/reports/${rep.id}`)}
                  >
                    <span>{t('View Report', '查看报告')}</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function ProjectMaterialsView({
  project,
  allProjects,
  batchId,
  initialShowAdd,
  onNavigate,
}: {
  project: Project;
  allProjects: Project[];
  batchId?: string;
  initialShowAdd?: boolean;
  onNavigate: (path: string) => void;
}) {
  const { t } = useI18n();
  const [showAddPanel, setShowAddPanel] = useState(Boolean(initialShowAdd));
  const [discoverTopic, setDiscoverTopic] = useState(project.research_goal || project.name);
  const discoverMut = useDiscoverReportResourcesMutation();
  const attachMut = useAttachProjectBatchMutation();
  const [attachMsg, setAttachMsg] = useState<string | null>(null);
  const pid = encodeURIComponent(project.id);

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* Unified Add Materials Entry Card */}
      {project.can_edit && (
        <div className="ds-card">
          <div className="ds-card-hd" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <div className="ds-card-title">{t('Supplement Research Materials', '补充研究资料')}</div>
              <div className="ds-card-sub">
                {t('Find existing matching resources first, collect fresh live posts when needed, or reuse authorized datasets.', '优先自动寻找站内已有相关资料，按需发起新采集，或手动引入已授权数据。')}
              </div>
            </div>
            <button
              type="button"
              className="ds-btn"
              onClick={() => setShowAddPanel((v) => !v)}
            >
              <Plus size={13} />
              <span>{showAddPanel ? t('Hide Options', '收起补充方式') : t('Add Materials', '补充资料')}</span>
            </button>
          </div>

          {showAddPanel && (
            <div className="ds-card-bd" style={{ display: 'grid', gap: 14 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
                <div style={{ padding: 12, borderRadius: 8, border: '1px solid var(--line)', background: '#fbfcf8', display: 'grid', gap: 8, minWidth: 0 }}>
                  <b style={{ fontSize: 12.5 }}>{t('1. Auto-discover related data', '方式一：自动寻找相关资料')}</b>
                  <p style={{ fontSize: 11.5, color: 'var(--muted)', margin: 0 }}>
                    {t('Search authorized batches, projects, and historical Reddit archives at 0 API cost.', '零成本扫描站内已授权批次、持续源与历史 Reddit 归档。')}
                  </p>
                  <div style={{ display: 'flex', gap: 6, minWidth: 0 }}>
                    <input
                      className="wb-input"
                      style={{ height: 30, fontSize: 12, flex: 1, minWidth: 0 }}
                      value={discoverTopic}
                      onChange={(e) => setDiscoverTopic(e.target.value)}
                      placeholder={t('Enter topic or keywords…', '输入主题或关键词…')}
                    />
                    <button
                      type="button"
                      className="ds-btn"
                      style={{ height: 30, fontSize: 11.5, whiteSpace: 'nowrap', flexShrink: 0 }}
                      disabled={discoverMut.isPending || !discoverTopic.trim()}
                      onClick={() => discoverMut.mutate({ topic: discoverTopic.trim(), projectId: project.id })}
                    >
                      <Search size={12} />
                      <span>{discoverMut.isPending ? t('Scanning…', '扫描中…') : t('Scan', '发现')}</span>
                    </button>
                  </div>
                </div>

                <div style={{ padding: 12, borderRadius: 8, border: '1px solid var(--line)', background: '#fbfcf8', display: 'grid', gap: 8 }}>
                  <b style={{ fontSize: 12.5 }}>{t('2. Collect fresh live data', '方式二：获取最新资料')}</b>
                  <p style={{ fontSize: 11.5, color: 'var(--muted)', margin: 0 }}>
                    {t('Run preflight check, review quota cost, and launch a new collection into this research.', '经过权限与配额预检，拉取最新 Reddit / X 讨论并自动纳入本研究。')}
                  </p>
                  <div>
                    <button
                      type="button"
                      className="ds-btn ds-btn--ghost"
                      style={{ height: 30, fontSize: 11.5 }}
                      onClick={() => onNavigate(`/projects?view=collect&projectId=${pid}`)}
                    >
                      <Database size={12} />
                      <span>{t('Open Collection Intake', '前往获取最新资料')}</span>
                    </button>
                  </div>
                </div>

                <div style={{ padding: 12, borderRadius: 8, border: '1px solid var(--line)', background: '#fbfcf8', display: 'grid', gap: 8 }}>
                  <b style={{ fontSize: 12.5 }}>{t('3. Manually select existing data', '方式三：手动选择已有资料')}</b>
                  <p style={{ fontSize: 11.5, color: 'var(--muted)', margin: 0 }}>
                    {t('Browse shared and private batches in the reusable pool below and attach with one click.', '在下方「可引入数据资源池」中按平台或名称挑选并一键引入。')}
                  </p>
                  <div>
                    <a href="#reusable-batch-pool" className="ds-btn ds-btn--ghost" style={{ height: 30, fontSize: 11.5, textDecoration: 'none' }}>
                      <Layers size={12} />
                      <span>{t('Jump to Reusable Pool', '定位到下方资源池')}</span>
                    </a>
                  </div>
                </div>
              </div>

              {attachMsg && <div className="wb-alert wb-alert--success">{attachMsg}</div>}
              {discoverMut.isError && <div className="wb-alert wb-alert--error">{formatApiError(discoverMut.error)}</div>}

              {discoverMut.data && (
                <div style={{ borderTop: '1px solid var(--line)', paddingTop: 12, display: 'grid', gap: 10 }}>
                  <div style={{ fontSize: 12, fontWeight: 650 }}>
                    {t('Discovery Results', '自动发现结果')} · {discoverMut.data.recommendation.rationale}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 11.5 }}>
                    <span className="tag tag--lilac">
                      {t('Stored matches', '站内已存匹配')}: {discoverMut.data.pgChannel.matchedContentCount}
                    </span>
                    <span className="tag tag--mint">
                      {t('Historical Reddit archive', '历史 Reddit 归档')}:{' '}
                      {discoverMut.data.archiveChannel.available
                        ? `${discoverMut.data.archiveChannel.matchedThreads.toLocaleString()} ${t('threads', '主题')} / ${discoverMut.data.archiveChannel.associatedComments.toLocaleString()} ${t('comments', '评论')}`
                        : t('Not authorized or offline', '未授权或未连接')}
                    </span>
                  </div>
                  {discoverMut.data.pgChannel.batches.length > 0 && (
                    <div style={{ display: 'grid', gap: 6 }}>
                      {discoverMut.data.pgChannel.batches.slice(0, 5).map((b) => (
                        <div key={b.batchId} className="job-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                          <div style={{ fontSize: 12 }}>
                            <b>{b.label}</b>{' '}
                            <span style={{ color: 'var(--muted)' }}>
                              [{b.platform.toUpperCase()}] · {t('Matched', '命中')} {b.matchedCount} / {b.batchTotal}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="ds-btn"
                            style={{ height: 26, fontSize: 11 }}
                            disabled={attachMut.isPending}
                            onClick={async () => {
                              setAttachMsg(null);
                              try {
                                await attachMut.mutateAsync({ projectId: project.id, batchId: b.batchId });
                                setAttachMsg(t(`Attached "${b.label}" to this study.`, `已将「${b.label}」纳入当前研究。`));
                              } catch (err) {
                                setAttachMsg(formatApiError(err));
                              }
                            }}
                          >
                            <FolderPlus size={11} />
                            <span>{t('Attach', '纳入研究')}</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div id="reusable-batch-pool">
        <ProjectBatchesView project={project} batchId={batchId} allProjects={allProjects} onNavigate={onNavigate} />
      </div>
    </div>
  );
}

export function ProjectAnalysisHubHeader({
  project,
  onNavigate,
  onDrilldown,
}: {
  project: Project;
  onNavigate: (path: string) => void;
  onDrilldown: (projectId: string) => void;
}) {
  const { t } = useI18n();
  const pid = encodeURIComponent(project.id);
  const returnTo = encodeURIComponent(`/projects?view=overview&projectId=${project.id}`);

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 12, marginBottom: 16 }}>
      <div className="ds-card" style={{ padding: 14, borderColor: 'var(--wb-purple)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
          <b style={{ fontSize: 13 }}>{t('Content Research (L1 / L2 / L3)', '内容研究（当前视图）')}</b>
          <span className="tag tag--lilac" style={{ fontSize: 10 }}>{t('Active', '当前展开')}</span>
        </div>
        <p style={{ fontSize: 11.5, color: 'var(--muted)', margin: '6px 0 0', lineHeight: 1.45 }}>
          {t('Structured KPI overview, pain-point clustering, community breakdown, and representative threads.', '查看本研究的概览趋势、痛点与主题拆解、高互动代表样本。')}
        </p>
      </div>

      <div className="ds-card" style={{ padding: 14, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 8 }}>
        <div>
          <b style={{ fontSize: 13 }}>{t('Smart Insights Explore (P01–P12)', '智能洞察探索（12 面板深挖）')}</b>
          <p style={{ fontSize: 11.5, color: 'var(--muted)', margin: '6px 0 0', lineHeight: 1.45 }}>
            {t('Open unified Explore with this research scope locked; return anytime without losing context.', '携带当前研究范围进入探索，分析价格、受众、情绪与需求，随时一键返回。')}
          </p>
        </div>
        <div>
          <button
            type="button"
            className="ds-btn"
            style={{ height: 28, fontSize: 11.5 }}
            onClick={() => onNavigate(`/explore?projectId=${pid}&returnTo=${returnTo}`)}
          >
            <Sparkles size={12} />
            <span>{t('Explore in This Scope', '带着本研究范围去探索')}</span>
          </button>
        </div>
      </div>

      <div className="ds-card" style={{ padding: 14, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 8 }}>
        <div>
          <b style={{ fontSize: 13 }}>{t('Original Content & Discussion Tree', '原文检索与讨论树')}</b>
          <p style={{ fontSize: 11.5, color: 'var(--muted)', margin: '6px 0 0', lineHeight: 1.45 }}>
            {t('Filter raw posts and comments, verify citations, and bookmark key evidence into your workspace.', '按关键词、平台与信号筛查原始帖文与评论树，收藏关键证据。')}
          </p>
        </div>
        <div>
          <button
            type="button"
            className="ds-btn ds-btn--ghost"
            style={{ height: 28, fontSize: 11.5 }}
            onClick={() => onDrilldown(project.id)}
          >
            <Search size={12} />
            <span>{t('Search Original Posts', '查看原文与讨论树')}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

const PLATFORM_META = {
  web: ['News feed', '资讯信息流', 'Industry news and media coverage', '行业资讯与媒体报道'],
  reddit: ['Reddit', 'Reddit', 'Community discussion and user feedback', '社区讨论与用户反馈'],
  x: ['X', 'X', 'Social posts and trending viewpoints', '社交动态与热点观点'],
} as const;

export function AvailableResourcesView({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { t } = useI18n();
  const pools = useQuery({ queryKey: ['explore-capabilities'], queryFn: ({ signal }) => liveFetch<ExploreCapabilitiesResponse>('/explore/capabilities', { signal }), retry: false });
  const [topic, setTopic] = useState('');
  const [poolFilter, setPoolFilter] = useState('');
  const discoverMut = useDiscoverReportResourcesMutation();
  const batchesQuery = useBatchesQuery({ limit: 100 }, true);

  const batches = useMemo(() => {
    const q = poolFilter.trim().toLowerCase();
    return (batchesQuery.data?.batches ?? []).filter(
      (b) => !q || `${b.label} ${b.sourceLabel} ${b.platform}`.toLowerCase().includes(q),
    );
  }, [batchesQuery.data?.batches, poolFilter]);

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="rs-list-head">
        <div className="rs-head-text">
          <h1 className="rs-list-title">{t('Available material', '可用资料')}</h1>
          <p className="rs-list-sub">
            {t('See what data you can access and reuse existing research material.', '了解当前可访问的数据资源，发现并复用已有研究资料。')}
          </p>
        </div>
      </div>

      {/* 平台数据覆盖：三张卡，每张说明「这里是什么资料、有多少、覆盖到哪」，
          数字与覆盖范围分开排，避免像旧版那样把小字埋在等长段落里。 */}
      <section aria-label={t('Authorized research pools', '已授权的研究资料池')} style={{ display: 'grid', gap: 10 }}>
        <div className="rs-section-head">
          <h2 className="rs-section-title">{t('Platform data coverage', '平台数据覆盖')}</h2>
          <small>{t('Available to this account', '当前账号可用范围')}</small>
        </div>
        {pools.isPending && <p role="status">{t('Reading available material…', '正在读取资料范围…')}</p>}
        {pools.isError && <p role="alert">{t('Unable to read material availability. Retry later.', '暂时无法读取资料范围，请稍后刷新。')}</p>}

        <div className="pool-cards">
          {(['web', 'reddit', 'x'] as const).map((platform) => {
            const coverage = pools.data?.poolCoverage?.find((pool) => pool.platform === platform);
            const count = pools.isSuccess ? (coverage?.onlineDocuments ?? 0) : null;
            const hasArchive = platform === 'reddit' && pools.data?.archiveAvailable;
            const monthChips = (pools.data?.archiveMonths ?? []).slice(-3);
            return (
              <article key={platform} className={`pool-card${count === 0 ? ' is-empty' : ''}`}>
                <div className="pool-card-top">
                  <span className="pool-card-logo" aria-hidden="true">
                    <PlatformLogo platformId={platform} />
                  </span>
                  <div className="pool-card-id">
                    <h3>{t(PLATFORM_META[platform][0], PLATFORM_META[platform][1])}</h3>
                    <small>{t(PLATFORM_META[platform][2], PLATFORM_META[platform][3])}</small>
                  </div>
                </div>

                <div className="pool-card-count">
                  <strong className="tabular-nums">{count === null ? '—' : count.toLocaleString()}</strong>
                  <small>{t('stored online', '站内已收录')}</small>
                </div>

                <div className="pool-card-coverage">
                  {hasArchive ? (
                    <>
                      <span className="pool-card-archive">
                        <Database size={12} aria-hidden="true" />
                        {t('Archive', '历史归档')} · {pools.data!.archiveMonths.length} {t('months', '个月')}
                      </span>
                      <span className="pool-card-months">
                        {monthChips.map((month) => (
                          <span key={month}>{month.replace('-', '/')}</span>
                        ))}
                      </span>
                    </>
                  ) : coverage?.earliest && coverage.latest ? (
                    <>
                      <small>{t('Publication range (UTC)', '发表时间范围（UTC）')}</small>
                      <span className="tabular-nums">
                        {coverage.earliest.slice(0, 10)} — {coverage.latest.slice(0, 10)}
                      </span>
                    </>
                  ) : (
                    <>
                      <small>{t('No confirmed publication range', '暂无可确认的发表时间范围')}</small>
                      <span className="pool-card-empty">{t('No coverage records yet', '尚无覆盖记录')}</span>
                    </>
                  )}
                </div>

                <button
                  type="button"
                  className="pool-card-link"
                  onClick={() => onNavigate(`/explore?platform=${platform}`)}
                >
                  {t('Research this platform', '研究此平台')}
                  <ArrowRight size={12} aria-hidden="true" />
                </button>
              </article>
            );
          })}
        </div>

        <p className="rs-note">
          <Info size={13} aria-hidden="true" />
          <span>
            {t(
              'Only material you are authorized to use is counted. Archive and online records may overlap; they are deduplicated by content identity when researching.',
              '仅统计当前账号有权使用的资料。历史归档与在线资料可能存在重叠，研究时按内容身份去重。',
            )}
          </span>
        </p>
      </section>
      <div className="ds-card">
        <div className="ds-card-hd rs-panel-head">
          <div className="ds-card-title">{t('Find related material', '发现相关研究资料')}</div>
          <div className="ds-card-sub">
            {t('Enter a research topic to check existing social samples, archives, and industry news coverage before collecting anything new.', '输入研究主题，快速盘点已有社媒样本、历史归档和行业资讯。')}
          </div>
        </div>
        <div className="ds-card-bd" style={{ display: 'grid', gap: 12 }}>
          <form
            style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}
            onSubmit={(e) => {
              e.preventDefault();
              if (topic.trim()) discoverMut.mutate({ topic: topic.trim() });
            }}
          >
            <input
              className="wb-input"
              style={{ flex: 1, minWidth: 260 }}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder={t('e.g. open ear headphones, portable power station, coding agent…', '例如：开放式耳机、便携式电源、AI 编程工具…')}
            />
            <button type="submit" className="ds-btn ds-btn--brand" disabled={discoverMut.isPending || !topic.trim()}>
              <Search size={13} />
              <span>{discoverMut.isPending ? t('Scanning…', '正在扫描…') : t('Discover Resources', '扫描可用资料')}</span>
            </button>
          </form>

          {discoverMut.isError && <div className="wb-alert wb-alert--error">{formatApiError(discoverMut.error)}</div>}

          {discoverMut.data && (
            <div style={{ display: 'grid', gap: 10, padding: 12, borderRadius: 8, background: '#fbfcf8', border: '1px solid var(--line)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <b style={{ fontSize: 13 }}>{discoverMut.data.recommendation.rationale}</b>
                <button
                  type="button"
                  className="ds-btn ds-btn--brand"
                  style={{ height: 28, fontSize: 11.5 }}
                  onClick={() => onNavigate(`/reports/new?topic=${encodeURIComponent(topic.trim())}`)}
                >
                  <FileText size={12} />
                  <span>{t('Generate Report with These Materials', '使用发现资料生成报告')}</span>
                </button>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8, fontSize: 12 }}>
                <div className="ds-card" style={{ padding: 10 }}>
                  <div style={{ color: 'var(--muted)', fontSize: 11 }}>{t('Stored Social Samples', '站内已存社媒样本')}</div>
                  <b style={{ fontSize: 16 }}>{discoverMut.data.pgChannel.matchedContentCount.toLocaleString()}</b>
                  <div style={{ fontSize: 10.5, color: 'var(--faint)' }}>{discoverMut.data.pgChannel.batches.length} {t('matching datasets', '个命中批次')}</div>
                </div>
                <div className="ds-card" style={{ padding: 10 }}>
                  <div style={{ color: 'var(--muted)', fontSize: 11 }}>{t('Historical Reddit Archive', '历史 Reddit 归档')}</div>
                  <b style={{ fontSize: 16 }}>
                    {discoverMut.data.archiveChannel.available ? discoverMut.data.archiveChannel.matchedThreads.toLocaleString() : t('Locked', '未授权')}
                  </b>
                  <div style={{ fontSize: 10.5, color: 'var(--faint)' }}>
                    {discoverMut.data.archiveChannel.available
                      ? `${discoverMut.data.archiveChannel.associatedComments.toLocaleString()} ${t('comments', '条评论')}`
                      : t('Requires archive permission', '需要归档访问权限')}
                  </div>
                </div>
                <div className="ds-card" style={{ padding: 10 }}>
                  <div style={{ color: 'var(--muted)', fontSize: 11 }}>{t('Industry Stories', '行业资讯流')}</div>
                  <b style={{ fontSize: 16 }}>{discoverMut.data.storiesChannel.eventCount.toLocaleString()}</b>
                  <div style={{ fontSize: 10.5, color: 'var(--faint)' }}>{discoverMut.data.storiesChannel.independentSourceCount} {t('active sources', '个活跃媒体源')}</div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="ds-card">
        <div className="ds-card-hd rs-panel-head" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
          <div>
            <div className="ds-card-title">
              {t('Reusable library', '可复用资料库')}
              <span className="rs-count-pill tabular-nums">{batches.length}</span>
            </div>
            <div className="ds-card-sub">{t('Datasets authorized for this account, reusable in any study or report.', '当前账号获授权、可在研究和报告中复用的数据批次。')}</div>
          </div>
          <button type="button" className="ds-btn ds-btn--ghost" onClick={() => void batchesQuery.refetch()}>
            <RefreshCw size={13} />
            <span>{t('Refresh', '刷新')}</span>
          </button>
        </div>
        <div className="ds-card-bd" style={{ display: 'grid', gap: 12 }}>
          <div className="ws-toolbar">
            <input
              type="search"
              className="wb-input ws-toolbar-search"
              value={poolFilter}
              onChange={(e) => setPoolFilter(e.target.value)}
              placeholder={t('Filter datasets by name or platform…', '筛选资料名称或平台…')}
              aria-label={t('Filter datasets', '筛选资料')}
            />
          </div>
          {batchesQuery.isPending ? (
            <p className="collection-hint">{t('Loading authorized datasets…', '正在加载可用资料…')}</p>
          ) : batches.length === 0 ? (
            <Empty
              className="border-0 bg-transparent py-12"
              icon={<LibraryEmptyArt />}
              title={poolFilter ? t('No datasets match this filter', '没有符合筛选的资料') : t('No reusable material yet', '暂无可复用资料')}
              description={
                poolFilter
                  ? t('Adjust the filter to see other datasets.', '调整筛选关键词后查看其他资料。')
                  : t('Collect data or obtain material authorization, then reusable datasets appear here.', '完成数据采集或获得资料授权后，可在这里查看已有数据批次。')
              }
            />
          ) : (
            <div className="rs-table-wrap">
              <table className="rs-table">
                <thead>
                  <tr>
                    <th style={{ width: '43%' }}>{t('Dataset', '资料名称')}</th>
                    <th>{t('Platform', '平台')}</th>
                    <th>{t('Samples', '样本量')}</th>
                    <th>{t('Access', '访问范围')}</th>
                  </tr>
                </thead>
                <tbody>
                  {batches.map((b) => (
                    <tr key={b.id}>
                      <td>
                        <b>{b.label}</b>
                        <small>{b.createdAt.slice(0, 10)} · {b.sourceLabel}</small>
                      </td>
                      <td>{t(PLATFORM_META[b.platform as keyof typeof PLATFORM_META]?.[0] ?? b.platform, PLATFORM_META[b.platform as keyof typeof PLATFORM_META]?.[1] ?? b.platform)}</td>
                      <td className="tabular-nums">{b.itemCount.toLocaleString()}</td>
                      <td>
                        <span className={`rs-tag${b.visibility === 'shared' ? ' is-shared' : ''}`}>
                          {b.visibility === 'shared' ? t('Shared', '共享') : t('Private', '私有')}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

type TaskTone = 'queued' | 'running' | 'done' | 'failed';

interface TaskItem {
  id: string;
  kind: 'collect' | 'report';
  platform?: keyof typeof PLATFORM_META;
  title: string;
  subtitle: string;
  createdAt: string;
  tone: TaskTone;
  statusLabel: string;
  processed?: number;
  inserted?: number;
  stageIndex?: number;
  stageTotal?: number;
  stageLabel?: string;
  href?: string;
  actionLabel?: string;
  error?: string;
}

function taskTimeLabel(iso: string, lang: 'zh' | 'en'): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 16).replace('T', ' ');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mm = String(date.getUTCMinutes()).padStart(2, '0');
  return lang === 'zh'
    ? `${date.getUTCMonth() + 1}月${date.getUTCDate()}日 ${hh}:${mm}`
    : `${date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })} ${hh}:${mm}`;
}

/**
 * 任务记录：采集任务与报告任务合并成一张表。
 *
 * 原先分成两块面板、两种行样式，用户要在两处分别判断「现在有什么在跑」。
 * 这里统一为「状态指标 → 类型 tab → 搜索/状态筛选 → 同构行」，
 * 行的列含义固定：是什么任务 / 现在什么状态 / 跑了多少 / 能做什么。
 */
export function ResearchTasksView({ actor, onNavigate }: { actor: Actor; onNavigate: (path: string) => void }) {
  const { t, lang } = useI18n();
  const runsQuery = useReportRunsQuery({ limit: 30 }, true);
  const jobsQuery = useRecentJobsQuery({ limit: 30 }, true);
  const runs = useMemo(() => runsQuery.data?.runs ?? [], [runsQuery.data?.runs]);
  const jobs = useMemo(() => jobsQuery.data?.jobs ?? [], [jobsQuery.data?.jobs]);
  const [tab, setTab] = useState<'all' | 'collect' | 'report'>('all');
  const [status, setStatus] = useState<'all' | TaskTone>('all');
  const [query, setQuery] = useState('');

  const items = useMemo<TaskItem[]>(() => {
    const runTone = (state: string): TaskTone => {
      if (state === 'ready') return 'done';
      if (state === 'failed' || state === 'needs_action' || state === 'cancelled') return 'failed';
      if (state === 'preparing' || state === 'collecting' || state === 'analyzing' || state === 'writing') return 'running';
      return 'queued';
    };
    const runStatusLabel: Record<string, string> = {
      preparing: t('Preparing', '准备中'),
      collecting: t('Collecting', '补采中'),
      analyzing: t('Analyzing', '分析计算中'),
      writing: t('Synthesizing', '撰写报告中'),
      ready: t('Completed', '已完成'),
      needs_action: t('Needs action', '待处理'),
      failed: t('Failed', '未完成'),
      cancelled: t('Cancelled', '已取消'),
      cancel_requested: t('Cancelling', '取消中'),
    };

    const runItems: TaskItem[] = runs.map((run) => {
      const tone = runTone(run.state);
      const stageIndex = typeof run.stepProgress.stageIndex === 'number' ? run.stepProgress.stageIndex : 0;
      const stageTotal = typeof run.stepProgress.totalStages === 'number' && run.stepProgress.totalStages > 0 ? run.stepProgress.totalStages : 4;
      return {
        id: `run:${run.id}`,
        kind: 'report',
        title: run.title,
        subtitle: `${t('Report generation', '报告生成')} · ${REPORT_TEMPLATE_ZH[run.template] ?? run.template}`,
        createdAt: run.createdAt,
        tone,
        statusLabel: runStatusLabel[run.state] ?? run.state,
        stageIndex: tone === 'done' ? stageTotal : stageIndex,
        stageTotal,
        stageLabel: run.stageLabel,
        href: run.reportId ? `/reports/${run.reportId}` : `/reports/runs/${run.id}`,
        actionLabel: run.reportId ? t('View report', '查看报告') : t('View progress', '查看进度'),
      };
    });

    const jobItems: TaskItem[] = jobs.map((job) => {
      const tone: TaskTone =
        job.status === 'succeeded' || job.status === 'completed'
          ? 'done'
          : job.status === 'running' || job.status === 'retrying'
            ? 'running'
            : job.status === 'failed' || job.status === 'cancelled'
              ? 'failed'
              : 'queued';
      const label =
        tone === 'done'
          ? t('Succeeded', '已完成')
          : tone === 'running'
            ? t('Collecting', '采集中')
            : tone === 'failed'
              ? t('Failed', '未完成')
              : t('Queued', '排队中');
      const platformKey = job.platform.toLowerCase() as keyof typeof PLATFORM_META;
      const platformLabel = PLATFORM_META[platformKey]?.[1] ?? job.platform.toUpperCase();
      const prefix = `${job.platform.toUpperCase()}: `;
      // 来源名往往自带「X: 」前缀，行内已有独立平台列，这里去掉避免重复
      const title = job.sourceLabel.startsWith(prefix) ? job.sourceLabel.slice(prefix.length) : job.sourceLabel;
      return {
        id: `job:${job.id}`,
        kind: 'collect',
        title,
        platform: platformKey,
        subtitle: `${t('Data collection', '数据采集')} · ${platformLabel}`,
        createdAt: job.createdAt,
        tone,
        statusLabel: label,
        processed: job.recordsProcessed,
        inserted: job.recordsInserted,
        href: job.projectId ? `/projects?view=batches&projectId=${encodeURIComponent(job.projectId)}` : undefined,
        actionLabel: job.projectId ? t('Open study', '打开研究') : undefined,
        error: tone === 'failed' ? job.error ?? undefined : undefined,
      };
    });

    return [...runItems, ...jobItems].sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  }, [jobs, runs, t]);

  const counts = useMemo(() => {
    const base: Record<TaskTone, number> = { queued: 0, running: 0, done: 0, failed: 0 };
    for (const item of items) base[item.tone] += 1;
    return base;
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter(
      (item) =>
        (tab === 'all' || item.kind === tab) &&
        (status === 'all' || item.tone === status) &&
        (!q || `${item.title} ${item.subtitle}`.toLowerCase().includes(q)),
    );
  }, [items, query, status, tab]);

  const statusMeta: { tone: TaskTone; en: string; zh: string }[] = [
    { tone: 'queued', en: 'Queued', zh: '排队中' },
    { tone: 'running', en: 'In progress', zh: '进行中' },
    { tone: 'done', en: 'Completed', zh: '已完成' },
    { tone: 'failed', en: 'Needs attention', zh: '需关注' },
  ];

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* 页头：标题、说明与唯一的刷新动作放在页面级，面板内不再重复一层标题 */}
      <div className="rs-list-head">
        <div className="rs-head-text">
          <h1 className="rs-list-title">{t('Task records', '任务记录')}</h1>
          <p className="rs-list-sub">
            {actor.role === 'viewer'
              ? t('Only your own collection and report tasks are shown.', '仅显示你自己提交的采集和报告任务。')
              : t('Review collection and report progress within your access.', '查看权限范围内的采集和报告进度。')}
          </p>
        </div>
        <div className="rs-list-actions">
          <button type="button" className="ds-btn ds-btn--ghost rs-head-btn" onClick={() => { void runsQuery.refetch(); void jobsQuery.refetch(); }}>
            <RefreshCw size={13} />
            <span>{t('Refresh tasks', '刷新任务')}</span>
          </button>
        </div>
      </div>

      <div className="tk-metrics">
        {statusMeta.map((meta) => (
          <button
            key={meta.tone}
            type="button"
            className={`tk-metric${status === meta.tone ? ' is-on' : ''}`}
            aria-pressed={status === meta.tone}
            onClick={() => setStatus((current) => (current === meta.tone ? 'all' : meta.tone))}
          >
            <span className={`tk-metric-icon tk-metric-icon--${meta.tone}`} aria-hidden="true">
              {meta.tone === 'queued' ? <Clock size={16} /> : meta.tone === 'running' ? <Activity size={16} /> : meta.tone === 'done' ? <CircleCheck size={16} /> : <CircleAlert size={16} />}
            </span>
            <span className="tk-metric-text">
              <strong className="tabular-nums">{counts[meta.tone]}</strong>
              <small>{t(meta.en, meta.zh)}</small>
            </span>
          </button>
        ))}
      </div>

      <div className="ds-card ws-panel">
        <div className="rs-tabs-bar" role="tablist" aria-label={t('Task categories', '任务分类')}>
            {([
              { key: 'all' as const, en: 'All tasks', zh: '全部任务', count: items.length },
              { key: 'collect' as const, en: 'Collection', zh: '数据采集', count: items.filter((i) => i.kind === 'collect').length },
              { key: 'report' as const, en: 'Reports', zh: '报告生成', count: items.filter((i) => i.kind === 'report').length },
            ]).map((entry) => (
              <button
                key={entry.key}
                type="button"
                role="tab"
                aria-selected={tab === entry.key}
                className={`rs-tab-btn ${tab === entry.key ? 'is-active' : ''}`}
                onClick={() => setTab(entry.key)}
              >
                <span>{t(entry.en, entry.zh)}</span>
                <span className="rs-tab-count tabular-nums">{entry.count}</span>
              </button>
            ))}
          </div>

        <div className="ws-panel-body">
          <div className="tk-toolbar">
            <input
              type="search"
              className="wb-input"
              style={{ width: 260, height: 32, fontSize: 12.5 }}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('Search task name…', '搜索任务名称…')}
              aria-label={t('Search tasks', '搜索任务')}
            />
            <span className="tk-toolbar-right">
              <Select
                aria-label={t('Task status', '任务状态')}
                value={status}
                onChange={(event) => setStatus(event.target.value as typeof status)}
              >
                <option value="all">{t('All statuses', '全部状态')}</option>
                {statusMeta.map((meta) => (
                  <option key={meta.tone} value={meta.tone}>
                    {t(meta.en, meta.zh)}
                  </option>
                ))}
              </Select>
              <span className="tk-toolbar-hint">{t('Recent tasks · UTC', '近期任务 · UTC')}</span>
            </span>
          </div>

          {(runsQuery.isError || jobsQuery.isError) && <p role="alert" className="wb-alert wb-alert--error">
            {jobsQuery.isError && t('Collection history is unavailable. ', '采集记录未能加载。')}
            {runsQuery.isError && t('Report history is unavailable. ', '报告记录未能加载。')}
            {t('Refresh to retry. Counts only include loaded tasks.', '请刷新任务重试。统计仅包含成功加载的记录。')}
          </p>}
          {runsQuery.isPending || jobsQuery.isPending ? (
            <p className="collection-hint">{t('Loading tasks…', '正在加载任务…')}</p>
          ) : filtered.length === 0 && (jobsQuery.isError || runsQuery.isError) ? null : filtered.length === 0 ? (
            <p className="task-empty">
              {items.length === 0
                ? tab === 'report'
                  ? t('No report generation tasks yet.', '尚未发起过报告生成任务。')
                  : tab === 'collect'
                    ? t('No collection tasks recorded yet.', '暂无数据采集任务记录。')
                    : t('No task records yet.', '暂无任务记录。')
                : t('No tasks match the current filters.', '没有符合当前筛选条件的任务。')}
            </p>
          ) : (
            <div className="tk-list" role="list">
              {filtered.map((item) => (
                <div
                  key={item.id}
                  role="listitem"
                  className={`tk-row tk-row--${item.tone}${item.tone === 'failed' ? ' is-failed' : ''}`}
                >
                  <div className="tk-main">
                    <span className="tk-icon" aria-hidden="true">
                      {item.kind === 'report' ? <FileText size={15} /> : item.platform ? <PlatformLogo platformId={item.platform} size={17} /> : <Database size={15} />}
                    </span>
                    <div className="tk-text">
                      <div className="tk-title" title={item.title}>{item.title}</div>
                      <div className="tk-meta">
                        {item.subtitle} · {taskTimeLabel(item.createdAt, lang)} UTC
                      </div>
                    </div>
                  </div>

                  <div className="tk-state">
                    <span className="tk-status">
                      <span className="tk-dot" aria-hidden="true" />
                      {item.statusLabel}
                    </span>
                    {item.kind === 'report' && item.stageTotal ? (
                      <>
                        <span className="tk-stages" aria-hidden="true">
                          {Array.from({ length: item.stageTotal }, (_, index) => (
                            <span
                              key={index}
                              className={
                                index < (item.stageIndex ?? 0) ? 'is-complete' : index === item.stageIndex ? 'is-now' : ''
                              }
                            />
                          ))}
                        </span>
                        <small className="tk-stage-label">{item.stageLabel}</small>
                      </>
                    ) : null}
                  </div>

                  <div className="tk-nums">
                    {item.kind === 'collect' ? (
                      <>
                        <div>
                          <strong className="tabular-nums">{item.processed ?? 0}</strong>
                          <small>{t('Processed', '已处理')}</small>
                        </div>
                        <div>
                          <strong className="tabular-nums">+{item.inserted ?? 0}</strong>
                          <small>{t('Added', '新增资料')}</small>
                        </div>
                      </>
                    ) : (
                      <small className="tk-stage-summary">
                        {item.tone === 'done'
                          ? t('All stages complete', '全部阶段已完成')
                          : t('Prepare · Collect · Analyze · Write', '准备 · 补采 · 分析 · 撰写')}
                      </small>
                    )}
                  </div>

                  <div className="tk-action">
                    {item.href && item.actionLabel ? (
                      <Button type="button" variant="outline" size="xs" onClick={() => onNavigate(item.href!)}>
                        {item.actionLabel}
                      </Button>
                    ) : (
                      <span className="tk-none" aria-hidden="true">—</span>
                    )}
                  </div>

                  {item.error && (
                    <p className="tk-error">
                      <CircleAlert size={13} aria-hidden="true" />
                      {item.error}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <p className="rs-note">
        <Info size={13} aria-hidden="true" />
        <span>
          {t(
            'Counts cover recently loaded tasks only. Collection progress uses processed and newly added counts; report tasks show stage progress.',
            '统计范围：当前加载的近期任务。采集进度以已处理与新增数量表示；报告任务使用阶段进度。',
          )}
        </span>
      </p>
    </div>
  );
}

export function ProjectReportsTabView({ project, onNavigate }: { project: Project; onNavigate: (path: string) => void }) {
  return <ReportLibraryView projectId={project.id} onNavigate={onNavigate} />;
}

void Bookmark;
void Globe;


/** 空状态插图：一叠资料 + 加号，呼应「采集后即可复用」。 */
function LibraryEmptyArt() {
  return (
    <svg width="72" height="64" viewBox="0 0 72 64" fill="none" aria-hidden="true">
      <rect x="12" y="10" width="40" height="10" rx="3" fill="var(--ds-surface-subtle)" stroke="var(--ds-border)" />
      <rect x="10" y="24" width="44" height="10" rx="3" fill="var(--ds-surface-subtle)" stroke="var(--ds-border)" />
      <rect x="8" y="38" width="48" height="12" rx="3" fill="var(--ds-surface)" stroke="var(--ds-border)" />
      <path d="M18 15h18M16 29h20M14 44h22" stroke="var(--ds-border)" strokeWidth="2" strokeLinecap="round" />
      <circle cx="56" cy="44" r="11" fill="var(--ds-brand-accent)" />
      <path d="M56 39v10M51 44h10" stroke="var(--ds-on-brand-accent)" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
