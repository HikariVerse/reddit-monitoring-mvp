import { useMemo, useState } from 'react';
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  Compass,
  Edit3,
  FileText,
  FolderKanban,
  FolderPlus,
  FolderOpen,
  LayoutGrid,
  List,
  MoreHorizontal,
  Search,
  Trash2,
  Zap,
} from 'lucide-react';
import { useReportsListQuery, useReportSchedulesQuery } from '../../api/reports';
import type { IntelMonitorDto, Project } from '../../contracts/api';
import { formatProjectStudySamples } from '../../../../../packages/contracts/src/projects';
import { useI18n } from '../../i18n/translations';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { Input } from '../ui/input';
import { Select } from '../ui/select';
import { ToggleGroup, ToggleGroupItem } from '../ui/toggle-group';

export type ResearchCategoryKey = 'all' | 'quick_research' | 'manual' | 'tracking' | 'archived';

interface StudyMeta {
  kind: 'quick_research' | 'manual' | 'tracking';
  typeLabel: string;
  /** 研究资料列：数值单独成列，来源标签放在下方（原型是「100 条 / 已收集资料」两行） */
  materialCount: number | null;
  materialSource: string;
  materialLabel: string;
  createdLabel: string;
  reportCount: number;
  updatedMs: number;
  updatedLabel: string;
  isArchived: boolean;
  sampleCount: number;
}

function formatMonthDay(iso?: string | null, lang: 'zh' | 'en' = 'zh'): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  if (lang === 'zh') {
    return `${d.getMonth() + 1}月${d.getDate()}日`;
  }
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function ResearchAllStudiesView({
  projects,
  activeProjectId,
  maxProjects,
  isViewer,
  monitors = [],
  onOpenSummary,
  onOpenAnalysis,
  onEdit,
  onDelete,
  onCreate,
  onNavigate,
}: {
  projects: Project[];
  activeProjectId?: string;
  maxProjects?: number;
  isViewer: boolean;
  monitors?: IntelMonitorDto[];
  onOpenSummary: (project: Project) => void;
  onOpenAnalysis: (project: Project) => void;
  onEdit?: (project: Project) => void;
  onDelete?: (project: Project) => void;
  onCreate?: () => void;
  onNavigate: (path: string) => void;
}) {
  const { lang, t } = useI18n();
  const [category, setCategory] = useState<ResearchCategoryKey>('all');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'private' | 'shared' | 'has_reports' | 'has_samples'>('all');
  const [sortBy, setSortBy] = useState<'updated' | 'name' | 'samples' | 'reports'>('updated');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [pageSize, setPageSize] = useState<number>(8);
  const [page, setPage] = useState<number>(1);

  const reportsQuery = useReportsListQuery({ limit: 100 }, true);
  const schedulesQuery = useReportSchedulesQuery(undefined, true);

  const reportStatsByProject = useMemo(() => {
    const countMap = new Map<string, number>();
    const latestMap = new Map<string, string>();
    for (const r of reportsQuery.data?.reports ?? []) {
      if (!r.projectId) continue;
      countMap.set(r.projectId, (countMap.get(r.projectId) ?? 0) + 1);
      const prev = latestMap.get(r.projectId);
      if (!prev || r.createdAt > prev) latestMap.set(r.projectId, r.createdAt);
    }
    return { countMap, latestMap };
  }, [reportsQuery.data?.reports]);

  const scheduleByProject = useMemo(() => {
    const map = new Map<string, { enabled: boolean; cadence: string }>();
    for (const s of schedulesQuery.data?.schedules ?? []) {
      if (s.projectId) map.set(s.projectId, { enabled: s.enabled, cadence: s.cadence });
    }
    return map;
  }, [schedulesQuery.data?.schedules]);

  const enriched = useMemo(() => {
    return projects.map((p) => {
      const linkedMonitor = monitors.find((m) => m.projectId === p.id || p.linked_monitor_id === m.id);
      const linkedSchedule = scheduleByProject.get(p.id);
      const kind: StudyMeta['kind'] =
        p.origin_kind === 'tracking' || Boolean(linkedMonitor) || Boolean(linkedSchedule)
          ? 'tracking'
          : p.origin_kind === 'quick_research'
            ? 'quick_research'
            : 'manual';
      const typeLabel =
        kind === 'tracking'
          ? t('Continuous Tracking', '持续跟踪')
          : kind === 'quick_research'
            ? t('Quick Research', '快速研究')
            : t('Topic Research', '专题研究');

      const sampleCount = p.study_snapshot?.analyzedCount ?? p.data_summary?.item_count ?? 0;
      const batchCount = p.enabled_batch_count ?? 0;
      const archiveRefCount = p.data_summary?.archive_ref_count ?? 0;
      const reportAnalyzed = p.data_summary?.latest_report_analyzed_count ?? 0;
      const reportSourceKind = p.data_summary?.latest_report_source_kind ?? null;
      const reportCount = Math.max(reportStatsByProject.countMap.get(p.id) ?? 0, p.data_summary?.report_count ?? 0);

      // 资料规模拆成「数值」与「来源标签」两段：数值进主列，来源放在下面一行，
      // 持续监测/周期计划只补充状态标签，不覆盖已有样本数量，避免追踪类项目被误判为无样本。
      let materialCount: number | null = null;
      let materialSource = t('No samples yet', '暂无样本');
      let materialLabel = materialSource;
      let scaleValue = 0;
      if (p.study_snapshot) {
        materialCount = p.study_snapshot.analyzedCount ?? 0;
        materialSource = t('Saved analysis', '已保存分析');
        materialLabel = t(`Saved study · ${formatProjectStudySamples(p.study_snapshot, 'en')}`, `已保存分析 · ${formatProjectStudySamples(p.study_snapshot, 'zh')}`);
        scaleValue = materialCount;
      } else if (sampleCount > 0) {
        // 「站内批次」是后端术语；面向业务用户改为「已收集资料」，技术批次 ID 不在此层展示
        materialCount = sampleCount;
        materialSource = t('Collected items', '已收集资料');
        materialLabel = t(`${sampleCount.toLocaleString()} collected items`, `已收集资料 · ${sampleCount.toLocaleString()} 条`);
        scaleValue = sampleCount;
      } else if (reportAnalyzed > 0) {
        const srcPrefix =
          archiveRefCount > 0 || reportSourceKind === 'archive'
            ? t('Archive', '历史归档')
            : reportSourceKind === 'stories'
              ? t('News feed', '行业资讯')
              : t('Snapshot', '研究快照');
        materialCount = reportAnalyzed;
        materialSource = t(`${srcPrefix} · analyzed`, `${srcPrefix} · 已分析`);
        materialLabel = t(`${srcPrefix} · ${reportAnalyzed.toLocaleString()} analyzed`, `${srcPrefix} · 已分析 ${reportAnalyzed.toLocaleString()} 条`);
        scaleValue = reportAnalyzed;
      } else if (archiveRefCount > 0) {
        materialSource = t('Archive scope', '历史归档');
        materialLabel = t(`${archiveRefCount} archive scope(s)`, `历史归档 · ${archiveRefCount} 个范围`);
      } else if (batchCount > 0) {
        materialSource = t('Active batches', '启用采集批次');
        materialLabel = t(`${batchCount} active batches`, `${batchCount} 个启用采集批次`);
      } else if (p.source_ids.length > 0) {
        materialSource = t('Bound sources', '绑定来源');
        materialLabel = t(`${p.source_ids.length} bound sources`, `${p.source_ids.length} 个绑定来源`);
      }
      if (linkedMonitor) {
        const statusTag = linkedMonitor.enabled ? t('Monitor · Active', '持续监测 · 运行中') : t('Monitor · Paused', '持续监测 · 已暂停');
        materialSource = materialCount !== null ? `${materialSource} · ${statusTag}` : statusTag;
        materialLabel = materialCount !== null ? `${materialLabel} · ${statusTag}` : statusTag;
      } else if (linkedSchedule) {
        const statusTag = linkedSchedule.enabled ? t('Schedule · Active', '周期计划 · 运行中') : t('Schedule · Paused', '周期计划 · 已暂停');
        materialSource = materialCount !== null ? `${materialSource} · ${statusTag}` : statusTag;
        materialLabel = materialCount !== null ? `${materialLabel} · ${statusTag}` : statusTag;
      }

      const latestIso = p.updated_at || reportStatsByProject.latestMap.get(p.id) || p.created_at || null;
      const updatedMs = latestIso ? Date.parse(latestIso) || 0 : 0;

      const meta: StudyMeta = {
        kind,
        typeLabel,
        materialCount,
        materialSource,
        materialLabel,
        createdLabel: p.created_at ? p.created_at.slice(0, 10) : formatMonthDay(latestIso, lang),
        reportCount,
        updatedMs,
        updatedLabel: formatMonthDay(latestIso, lang),
        isArchived: false,
        // 规模条与 materialLabel 使用同一口径的数值（见上方 scaleValue 注释）
        sampleCount: scaleValue,
      };
      return { project: p, meta };
    });
  }, [lang, monitors, projects, reportStatsByProject, scheduleByProject, t]);

  const counts = useMemo(() => {
    let quick = 0;
    let topic = 0;
    let tracking = 0;
    let archived = 0;
    for (const item of enriched) {
      if (item.meta.isArchived) {
        archived += 1;
        continue;
      }
      if (item.meta.kind === 'quick_research') quick += 1;
      else if (item.meta.kind === 'tracking') tracking += 1;
      else topic += 1;
    }
    return { total: enriched.length - archived, quick, topic, tracking, archived };
  }, [enriched]);

  const mine = projects.filter((p) => !p.is_shared);
  const atLimit = isViewer && maxProjects !== undefined && mine.length >= maxProjects;
  const quotaHint = isViewer && maxProjects !== undefined
    ? t(`Private studies: ${mine.length} / ${maxProjects}`, `私有研究额度：${mine.length} / ${maxProjects}`)
    : null;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = enriched.filter(({ project: p, meta }) => {
      if (category === 'archived') {
        if (!meta.isArchived) return false;
      } else {
        if (meta.isArchived) return false;
        if (category !== 'all' && meta.kind !== category) return false;
      }
      if (statusFilter === 'private' && p.is_shared) return false;
      if (statusFilter === 'shared' && !p.is_shared) return false;
      if (statusFilter === 'has_reports' && meta.reportCount === 0) return false;
      if (statusFilter === 'has_samples' && meta.sampleCount === 0) return false;
      if (q) {
        const hay = `${p.name} ${p.description ?? ''} ${p.research_goal ?? ''} ${meta.typeLabel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortBy === 'name') return a.project.name.localeCompare(b.project.name, 'zh-CN');
      if (sortBy === 'samples') return b.meta.sampleCount - a.meta.sampleCount || b.meta.updatedMs - a.meta.updatedMs;
      if (sortBy === 'reports') return b.meta.reportCount - a.meta.reportCount || b.meta.updatedMs - a.meta.updatedMs;
      return b.meta.updatedMs - a.meta.updatedMs;
    });
    return list;
  }, [category, enriched, search, sortBy, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const pageItems = filtered.slice(startIdx, startIdx + pageSize);
  const showingFrom = filtered.length === 0 ? 0 : startIdx + 1;
  const showingTo = Math.min(filtered.length, startIdx + pageSize);

  const renderTypeIcon = (kind: StudyMeta['kind']) => {
    if (kind === 'quick_research') return <Zap size={14} />;
    if (kind === 'tracking') return <Activity size={14} />;
    return <FolderOpen size={14} />;
  };

  const renderRowMenu = (p: Project, meta: StudyMeta) => {
    const pid = encodeURIComponent(p.id);
    return (
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t('Study actions', '更多操作')}
            />
          }
        >
          <MoreHorizontal size={15} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => onOpenSummary(p)}>
            <FolderKanban size={13} />
            <span>{t('Open Study Overview', '打开研究空间')}</span>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => onOpenAnalysis(p)}>
            <Compass size={13} />
            <span>{t('Analyze & Explore', '开展分析与探索')}</span>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => onNavigate(`/reports/new?projectId=${pid}`)}>
            <FileText size={13} />
            <span>{t('Generate Report', '生成研究报告')}</span>
          </DropdownMenuItem>
          {meta.reportCount > 0 && (
            <DropdownMenuItem onClick={() => onNavigate(`/projects?view=reports&projectId=${pid}`)}>
              <FileText size={13} />
              <span>{t(`View Reports (${meta.reportCount})`, `查看已生成报告 (${meta.reportCount})`)}</span>
            </DropdownMenuItem>
          )}
          {p.can_edit && (onEdit || onDelete) && (
            <>
              <DropdownMenuSeparator />
              {onEdit && (
                <DropdownMenuItem onClick={() => onEdit(p)}>
                  <Edit3 size={13} />
                  <span>{t('Edit Settings', '编辑研究设置')}</span>
                </DropdownMenuItem>
              )}
              {onDelete && (
                <DropdownMenuItem
                  className="text-destructive data-highlighted:bg-destructive/10 data-highlighted:text-destructive"
                  onClick={() => onDelete(p)}
                >
                  <Trash2 size={13} />
                  <span>{t('Delete Study', '删除研究')}</span>
                </DropdownMenuItem>
              )}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };

  const pageNumbers = useMemo(() => {
    const maxButtons = 5;
    let start = Math.max(1, safePage - 2);
    const end = Math.min(totalPages, start + maxButtons - 1);
    start = Math.max(1, end - maxButtons + 1);
    const arr: number[] = [];
    for (let i = start; i <= end; i += 1) arr.push(i);
    return arr;
  }, [safePage, totalPages]);

  // 分类计数与分类切换合并为同一个筛选控件（带计数的 tabs）。
  // 原先 4 张 KPI 卡与 4 个 tab 承担完全相同的筛选职责，属于重复控件。
  const tabs: Array<{ key: ResearchCategoryKey; label: string; value: number; caption: string }> = [
    { key: 'all', label: t('All Studies', '全部研究'), value: counts.total, caption: t('Accessible now', '当前可访问') },
    { key: 'quick_research', label: t('Quick Research', '快速研究'), value: counts.quick, caption: t('One-off studies', '单次研究记录') },
    { key: 'manual', label: t('Topic Research', '专题研究'), value: counts.topic, caption: t('Ongoing topics', '长期研究课题') },
    { key: 'tracking', label: t('Continuous Tracking', '持续跟踪'), value: counts.tracking, caption: t('Scheduled tasks', '周期更新任务') },
  ];

  return (
    <div className="rs-list-root">
      {/* 紧凑页头：标题与说明同行，列表占据首屏主导。
          用户来此页是「找回某个研究」，视觉重心应是列表本身而非标题区。 */}
      <div className="rs-list-head">
        <div className="rs-head-text">
          <h1 className="rs-list-title">{t('All Studies', '全部研究')}</h1>
          <p className="rs-list-sub">
            {t('Find past research records, manage datasets, and oversee tracking tasks.', '找回研究记录，管理资料与持续跟踪任务。')}
            {quotaHint && (
              <span className={`rs-list-quota${atLimit ? ' is-limit' : ''}`}>
                {' · '}
                {quotaHint}
                {atLimit && t(' (limit reached)', '（已达上限）')}
              </span>
            )}
          </p>
        </div>
        <div className="rs-list-actions">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="rs-head-btn"
            onClick={() => onNavigate('/reports/new')}
          >
            <FileText size={14} />
            <span>{t('Generate Report', '直接生成报告')}</span>
          </Button>
          {onCreate && (
            <Button type="button" size="sm" disabled={atLimit} onClick={onCreate}>
              <FolderPlus size={15} />
              <span>{t('New research project', '新建研究项目')}</span>
            </Button>
          )}
        </div>
      </div>

      {/* Unified Table / Grid Surface */}
      <Card className="rs-surface">
        {/* 分类筛选与搜索合并到同一工具行，压缩首屏占用 */}
        <div className="rs-tabs-bar" role="tablist" aria-label={t('Study categories', '研究分类')}>
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={category === tab.key}
              className={`rs-tab-btn ${category === tab.key ? 'is-active' : ''}`}
              onClick={() => {
                setCategory(tab.key);
                setPage(1);
              }}
            >
              <span>{tab.label}</span>
              <span className="rs-tab-count tabular-nums" title={tab.caption}>
                {tab.value}
              </span>
            </button>
          ))}
          <div className="rs-toolbar-inline">
            <div className="rs-search-wrap">
              <Search size={14} className="rs-search-icon" aria-hidden="true" />
              <Input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder={t('Search study name or goal…', '搜索研究名称或目标…')}
                className="rs-search-input"
              />
            </div>

            <Select
              aria-label={t('Filter by status', '按状态筛选')}
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as typeof statusFilter);
                setPage(1);
              }}
            >
              <option value="all">{t('All Statuses', '全部状态')}</option>
              <option value="private">{t('Private Only', '仅个人私有')}</option>
              <option value="shared">{t('Team Shared', '仅团队共享')}</option>
              <option value="has_reports">{t('With Reports', '已生成报告')}</option>
              <option value="has_samples">{t('With Samples', '已有项目样本')}</option>
            </Select>

            <Select
              aria-label={t('Sort studies', '排序方式')}
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as typeof sortBy);
                setPage(1);
              }}
            >
              <option value="updated">{t('Recently Updated', '最近更新')}</option>
              <option value="name">{t('Name A–Z', '按名称排序')}</option>
              <option value="samples">{t('Most Samples', '按样本量排序')}</option>
              <option value="reports">{t('Most Reports', '按报告数排序')}</option>
            </Select>
          </div>

          <div className="rs-toolbar-right">
            <span className="rs-view-label">{t('View', '视图')}</span>
            <ToggleGroup
              value={[viewMode]}
              onValueChange={(vals) => {
                const next = vals[0];
                if (next === 'list' || next === 'grid') setViewMode(next);
              }}
            >
              <ToggleGroupItem value="list" aria-label={t('List view', '列表视图')}>
                <List size={14} />
              </ToggleGroupItem>
              <ToggleGroupItem value="grid" aria-label={t('Grid view', '卡片视图')}>
                <LayoutGrid size={14} />
              </ToggleGroupItem>
            </ToggleGroup>
          </div>
        </div>

        {/* Main Content: Clean Table (Default) or Spacious Grid */}
        {pageItems.length === 0 ? (
          <div className="rs-empty">
            <p className="rs-empty-title">
              {search.trim() || statusFilter !== 'all' || category !== 'all'
                ? t('No studies match the current filters.', '没有符合当前筛选条件的研究记录。')
                : t('No research studies yet.', '还没有研究记录。')}
            </p>
            <p className="rs-empty-sub">
              {search.trim() || statusFilter !== 'all' || category !== 'all'
                ? t('Try a different name or clear the filters.', '可更换搜索词，或重置筛选查看全部研究。')
                : t('Explore samples first, or create a project to link an archive or reuse data.', '想先了解市场，可从探索查看样本。已有研究方向，可新建研究项目，关联归档或复用已有数据。')}
            </p>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'center', marginTop: 8 }}>
              <Button type="button" size="sm" onClick={() => onNavigate('/explore')}>
                {t('Start in Explore', '前往智能探索')}
              </Button>
              {(search.trim() || statusFilter !== 'all' || category !== 'all') && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setCategory('all');
                    setSearch('');
                    setStatusFilter('all');
                    setPage(1);
                  }}
                >
                  {t('Reset Filters', '重置筛选')}
                </Button>
              )}
            </div>
          </div>
        ) : viewMode === 'list' ? (
          <div className="rs-table-scroll">
          {/* 表格化列表：列头对齐原型（研究名称 / 研究资料·状态 / 报告 / 最近更新）。
              资料数值单独成列、来源标签放在其下，避免一格里塞两种口径。 */}
          <div className="rs-study-head" aria-hidden="true">
            <span>{t('Study', '研究名称')}</span>
            <span>{t('Materials / Status', '研究资料 / 状态')}</span>
            <span>{t('Reports', '报告')}</span>
            <span>{t('Updated', '最近更新')}</span>
            <span />
          </div>
          <ul className="rs-study-list" role="list">
            {pageItems.map(({ project: p, meta }) => {
              const isCurrent = p.id === activeProjectId;
              return (
                <li key={p.id} className={`rs-study-row${isCurrent ? ' is-current' : ''}`}>
                  <div className="rs-study-main">
                    <span className={`rs-row-icon rs-row-icon--${meta.kind}`} aria-hidden="true">
                      {renderTypeIcon(meta.kind)}
                    </span>
                    <div className="rs-study-text">
                      <div className="rs-study-line1">
                        <button
                          type="button"
                          className="rs-name-link"
                          title={p.name}
                          onClick={() => onOpenSummary(p)}
                        >
                          {p.name}
                        </button>
                        {p.is_shared && (
                          <Badge variant="secondary" className="rs-shared-badge">
                            {t('Shared', '共享')}
                          </Badge>
                        )}
                      </div>
                      <div className="rs-study-line2">
                        <span className="rs-study-type">{meta.typeLabel}</span>
                        <span aria-hidden="true" className="rs-dot">·</span>
                        <span className="rs-study-created tabular-nums">{meta.createdLabel}</span>
                      </div>
                    </div>
                  </div>

                  <div className="rs-study-material">
                    <span className="rs-material-count tabular-nums">
                      {meta.materialCount !== null ? `${meta.materialCount.toLocaleString()} ${t('items', '条')}` : '—'}
                    </span>
                    <span className="rs-material-source">{meta.materialSource}</span>
                  </div>

                  <div className="rs-study-rep">
                    {meta.reportCount > 0 ? (
                      <button
                        type="button"
                        className="rs-report-count-btn"
                        onClick={() => onNavigate(`/projects?view=reports&projectId=${encodeURIComponent(p.id)}`)}
                      >
                        <span className="tabular-nums">{meta.reportCount}</span>
                        <span>{t('reports', '份')}</span>
                      </button>
                    ) : (
                      <span className="rs-rep-none">{t('No report', '暂无报告')}</span>
                    )}
                  </div>

                  <div className="rs-study-date tabular-nums">{meta.updatedLabel}</div>
                  <div className="rs-study-act">{renderRowMenu(p, meta)}</div>
                </li>
              );
            })}
          </ul>
          </div>
        ) : (
          <div className="rs-grid-view">
            {pageItems.map(({ project: p, meta }) => (
              <div
                key={p.id}
                className={`rs-grid-card ${p.id === activeProjectId ? 'is-current' : ''}`}
              >
                <div className="rs-grid-card-top">
                  <div className="rs-name-cell">
                    <span className={`rs-row-icon rs-row-icon--${meta.kind}`} aria-hidden="true">
                      {renderTypeIcon(meta.kind)}
                    </span>
                    <button
                      type="button"
                      className="rs-name-link"
                      onClick={() => onOpenSummary(p)}
                    >
                      {p.name}
                    </button>
                  </div>
                  {renderRowMenu(p, meta)}
                </div>
                <div className="rs-grid-meta">
                  <span>{meta.typeLabel}</span>
                  <span>·</span>
                  <span>
                    {meta.materialCount !== null
                      ? `${meta.materialCount.toLocaleString()} ${t('items', '条')} · ${meta.materialSource}`
                      : meta.materialSource}
                  </span>
                </div>
                <div className="rs-grid-foot">
                  <span className="rs-cell-muted">
                    {t('Reports', '报告')} <b>{meta.reportCount}</b> {t('', '份')} · {meta.updatedLabel}
                  </span>
                  <Button type="button" variant="outline" size="xs" onClick={() => onOpenSummary(p)}>
                    {t('Open', '打开研究')}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Pagination Footer */}
        <div className="rs-footer">
          <div className="rs-footer-left">
            <span>
              {t(
                `Showing ${showingFrom}–${showingTo} of ${filtered.length} studies`,
                `显示 ${showingFrom}–${showingTo} 项，共 ${filtered.length} 项研究`,
              )}
            </span>
            <Select
              aria-label={t('Items per page', '每页显示数量')}
              value={String(pageSize)}
              onChange={(e) => {
                setPageSize(Number(e.target.value) || 8);
                setPage(1);
              }}
              className="h-7 text-xs"
            >
              <option value="8">{t('8 / page', '每页 8 项')}</option>
              <option value="16">{t('16 / page', '每页 16 项')}</option>
              <option value="32">{t('32 / page', '每页 32 项')}</option>
            </Select>
          </div>

          <div className="rs-pagination">
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              aria-label={t('Previous page', '上一页')}
            >
              <ChevronLeft size={14} />
            </Button>
            {pageNumbers.map((num) => (
              <Button
                key={num}
                type="button"
                variant={num === safePage ? 'secondary' : 'ghost'}
                size="icon-sm"
                className={num === safePage ? 'rs-page-btn-active' : undefined}
                onClick={() => setPage(num)}
              >
                {num}
              </Button>
            ))}
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              aria-label={t('Next page', '下一页')}
            >
              <ChevronRight size={14} />
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
