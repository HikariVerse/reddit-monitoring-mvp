import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { archiveSearchPath } from '../lib/archiveRoutes';
import { liveFetch } from '../api/client';
import type { ExploreCapabilitiesResponse } from '../../../../packages/contracts/src/explore';
import { formatProjectStudySamples } from '../../../../packages/contracts/src/projects';
import {
  ArrowRight,
  Database,
  Edit3,
  FileText,
  FolderPlus,
  Info,
  Link2,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import {
  formatApiError,
  useAttachProjectBatchMutation,
  useBatchesQuery,
} from '../api/hooks';
import {
  useDiscoverReportResourcesMutation,
} from '../api/reports';
import type { IntelMonitorDto, Project } from '../contracts/api';
import { useI18n } from '../i18n/translations';
import { Badge } from './ui/badge';
import { Empty } from './ui/empty';
import { PlatformLogo } from './explore/ScopeSelectors';
import { ProjectBatchesView } from './ProjectWorkspaceViews';
import { ReportLibraryView } from './reports/ReportLibraryView';
export { ProjectSummaryView, ResearchTasksView } from './research/ProjectActivity';
export { ResearchAllStudiesView as ResearchListView } from './research/ResearchAllStudiesView';

export type ProjectTabKey = 'summary' | 'batches' | 'overview' | 'jobs' | 'reports';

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
  canWrite,
  shareUrl,
  onNavigate,
  onEdit,
  onDelete,
  onBanner,
  forkPublishSlot,
}: {
  project: Project;
  activeTab: ProjectTabKey;
  monitors: IntelMonitorDto[];
  reportCount: number;
  canWrite: boolean;
  shareUrl: string;
  onNavigate: (path: string) => void;
  onEdit: () => void;
  onDelete: () => void;
  onBanner: (msg: string | null) => void;
  forkPublishSlot?: React.ReactNode;
}) {
  const { t } = useI18n();
  const [more, setMore] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const origin = resolveProjectOriginLabel(project, monitors, t);
  const pid = encodeURIComponent(project.id);
  const sampleCount = project.data_summary?.item_count ?? 0;
  const batchCount = project.enabled_batch_count ?? 0;

  const tabs: Array<{ key: ProjectTabKey; label: string; path: string; badge?: number }> = [
    { key: 'summary', label: t('Overview', '概览'), path: `/projects?view=summary&projectId=${pid}` },
    { key: 'batches', label: t('Materials', '研究资料'), path: `/projects?view=batches&projectId=${pid}`, badge: batchCount || undefined },
    { key: 'overview', label: t('Insights', '洞察探索'), path: `/projects?view=overview&projectId=${pid}` },
    { key: 'jobs', label: t('Collection & Monitor', '采集与监测'), path: `/projects?view=jobs&projectId=${pid}` },
    { key: 'reports', label: t('Reports', '研究报告'), path: `/projects?view=reports&projectId=${pid}`, badge: reportCount || undefined },
  ];

  return (
    <div className="ra-context">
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
            {project.research_goal || project.description || ''}
            {activeTab!=='summary' && <>{project.research_goal || project.description ? ' · ' : ''}
            {project.study_snapshot ? t(
              `Saved study · ${formatProjectStudySamples(project.study_snapshot, 'en')}`,
              `已保存分析 · ${formatProjectStudySamples(project.study_snapshot, 'zh')}`,
            ) : project.dataset_mode === 'batch'
              ? t(`${batchCount} active datasets · ${sampleCount.toLocaleString()} items`, `${batchCount} 份启用资料 · ${sampleCount.toLocaleString()} 条样本`)
              : t(`${project.source_ids.length} bound sources`, `${project.source_ids.length} 个绑定来源`)}</>}
          </p>
        </div>

        <div className="page-actions" data-ov-pop>
          {(activeTab!=='overview' || !project.study_snapshot) && <button
            type="button"
            className="ds-btn ds-btn--brand"
            onClick={() => onNavigate(`/reports/new?projectId=${pid}${project.study_snapshot ? `&studyId=${encodeURIComponent(project.study_snapshot.studyId)}` : ''}`)}
          >
            <FileText size={13} />
            <span>{t('Generate Report', '生成报告')}</span>
          </button>}

          {Boolean(project.data_summary?.archive_ref_count) && (
            <button type="button" className="ds-btn ds-btn--ghost" onClick={() => onNavigate(archiveSearchPath(project.id))}>
              <Database size={13} />
              <span>{t('Archive posts', '检索归档原文')}</span>
            </button>
          )}
          {canWrite && <button type="button" className="ds-btn ds-btn--ghost" onClick={onEdit}>
            <Edit3 size={13}/>{t('Settings','编辑')}
          </button>}
          {!canWrite && forkPublishSlot}
          <button className="ds-btn ds-btn--ghost" type="button" aria-expanded={more}
            onClick={()=>{setMore(!more);setShareCopied(false);}}>{t('More','更多操作')} {more?'−':'+'}</button>
        </div>
      </div>
      {more && <div className="ra-more" role="group" aria-label={t('Project actions','项目操作')}>
        <button className="ds-btn ds-btn--ghost" type="button" onClick={async()=>{
          try {
            await navigator.clipboard.writeText(shareUrl);
            setShareCopied(true);
          } catch(error) {onBanner(formatApiError(error));}
        }}>
          <Link2 size={13}/>{shareCopied?t('Link copied','已复制链接'):t('Copy link','复制分享链接')}
        </button>
        {canWrite && forkPublishSlot}
        {canWrite && <button className="ds-btn ds-btn--ghost" type="button" onClick={onDelete}>
          <Trash2 size={13}/>{t('Delete study','删除研究')}
        </button>}
        <span>{t('Recipients need their own access.','分享链接不会授予项目权限。')}</span>
      </div>}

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
              aria-label={tab.label}
              aria-selected={isActive}
              data-short={({summary:t('Home','概览'),batches:t('Data','资料'),overview:t('Explore','洞察'),jobs:t('Track','采集'),reports:t('Reports','报告')})[tab.key]}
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
  const [attachMsg, setAttachMsg] = useState<{message:string;error?:boolean} | null>(null);

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {project.can_edit && project.dataset_mode==='batch' && (
        <div className="ra-lookup">
          <div className="ra-top">
            <div><h2>{t('Find existing materials','按主题查找资料')}</h2><p>{t('Search authorized data before collecting.','检索有权访问的已有资料，核对命中数量后再引入整批。')}</p></div>
            <button type="button" className="ds-btn ds-btn--ghost" aria-expanded={showAddPanel}
              onClick={()=>setShowAddPanel(v=>!v)}><Search size={14}/>{showAddPanel?t('Collapse','收起查找'):t('Find materials','发现资料')}</button>
          </div>
          {showAddPanel && <div className="ra-discovery">
            <form className="ra-controls" onSubmit={e=>{e.preventDefault();setAttachMsg(null);if(discoverTopic.trim())discoverMut.mutate({topic:discoverTopic.trim(),projectId:project.id});}}>
              <input className="wb-input" aria-label={t('Search topic','检索资料主题')} required value={discoverTopic}
                onChange={e=>{setDiscoverTopic(e.target.value);setAttachMsg(null);discoverMut.reset();}}/>
              <button className="ds-btn" type="submit" disabled={discoverMut.isPending || !discoverTopic.trim()}>{discoverMut.isPending?t('Checking…','核对中…'):t('Search','检索')}</button>
            </form>
              {attachMsg && <div role={attachMsg.error?'alert':'status'} className={attachMsg.error?'wb-alert wb-alert--error':'wb-alert wb-alert--success'}>{attachMsg.message}</div>}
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
                      {['exact', 'candidate', 'empty'].includes(discoverMut.data.archiveChannel.status)
                        ? `${discoverMut.data.archiveChannel.matchedThreads.toLocaleString()} ${t('threads', '主题')} / ${(discoverMut.data.archiveChannel.associatedComments?.toLocaleString() ?? '—')} ${t('comments', '评论')}`
                        : t('Not verified', '尚未核实')}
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
                                setAttachMsg({message:t(`Attached "${b.label}" to this study.`, `已将「${b.label}」纳入当前研究。`)});
                              } catch (err) {
                                setAttachMsg({message:formatApiError(err),error:true});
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
          }
        </div>
      )}

      <div id="reusable-batch-pool">
        <ProjectBatchesView project={project} batchId={batchId} allProjects={allProjects} onNavigate={onNavigate} />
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
                    {['exact', 'candidate', 'empty'].includes(discoverMut.data.archiveChannel.status) ? discoverMut.data.archiveChannel.matchedThreads.toLocaleString() : t('Not verified', '待核实')}
                  </b>
                  <div style={{ fontSize: 10.5, color: 'var(--faint)' }}>
                    {['exact', 'candidate', 'empty'].includes(discoverMut.data.archiveChannel.status)
                      ? `${(discoverMut.data.archiveChannel.associatedComments?.toLocaleString() ?? '—')} ${t('comments', '条评论')}`
                      : discoverMut.data.archiveChannel.message || t('Not verified', '尚未核实')}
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

export function ProjectReportsTabView({ project, onNavigate }: { project: Project; onNavigate: (path: string) => void }) {
  return <ReportLibraryView projectId={project.id} onNavigate={onNavigate} />;
}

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
