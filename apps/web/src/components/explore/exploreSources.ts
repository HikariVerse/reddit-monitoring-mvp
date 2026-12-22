import type {
  ExploreCapabilitiesResponse,
  ExploreSourceMode,
} from '../../../../../packages/contracts/src/explore';

export type ExploreTranslate = (en: string, zh: string) => string;

export interface ExploreSourceMeta {
  mode: ExploreSourceMode;
  titleEn: string;
  titleZh: string;
  subEn: string;
  subZh: string;
  shortEn: string;
  shortZh: string;
  supportsSubreddits: boolean;
  icon: 'archive' | 'live' | 'info' | 'reddit' | 'x' | 'project';
}

export const EXPLORE_SOURCE_OPTIONS: readonly ExploreSourceMeta[] = [
  {
    mode: 'platforms', titleEn: 'Research by platform', titleZh: '按平台研究',
    subEn: 'Choose from news, Reddit and X', subZh: '选择资讯、Reddit 或 X',
    shortEn: 'Platforms', shortZh: '按平台', supportsSubreddits: true, icon: 'live',
  },
  {
    mode: 'reddit_pool',
    titleEn: 'Reddit',
    titleZh: 'Reddit 讨论',
    subEn: 'Authorized archived and stored discussions',
    subZh: '合并查询已授权的归档和站内记录',
    shortEn: 'Reddit',
    shortZh: 'Reddit',
    supportsSubreddits: true,
    icon: 'reddit',
  },
  {
    mode: 'archive',
    titleEn: 'Historical Reddit Archive',
    titleZh: '历史 Reddit 讨论',
    subEn: 'Multi-month archive',
    subZh: '本地历史归档库',
    shortEn: 'Archive',
    shortZh: '历史 Reddit',
    supportsSubreddits: true,
    icon: 'archive',
  },
  {
    mode: 'live_content',
    titleEn: 'All Stored Materials',
    titleZh: '站内全部资料',
    subEn: 'News & social discussions',
    subZh: '资讯与社媒汇总',
    shortEn: 'All Materials',
    shortZh: '站内全部',
    supportsSubreddits: false,
    icon: 'live',
  },
  {
    mode: 'info_stream',
    titleEn: 'Industry News Stream',
    titleZh: '行业资讯流',
    subEn: 'Media & RSS feeds',
    subZh: '权威媒体与订阅源',
    shortEn: 'News Stream',
    shortZh: '行业资讯',
    supportsSubreddits: false,
    icon: 'info',
  },
  {
    mode: 'reddit_api',
    titleEn: 'Collected Reddit',
    titleZh: '已采集 Reddit 讨论',
    subEn: 'Live community snapshots',
    subZh: '已采集社区讨论',
    shortEn: 'Reddit',
    shortZh: '已采集 Reddit',
    supportsSubreddits: true,
    icon: 'reddit',
  },
  {
    mode: 'x_api',
    titleEn: 'Collected X Posts',
    titleZh: '已采集 X 讨论',
    subEn: 'Live social posts',
    subZh: '已采集社交动态',
    shortEn: 'X',
    shortZh: '已采集 X',
    supportsSubreddits: false,
    icon: 'x',
  },
  {
    mode: 'project_content',
    titleEn: 'Study Samples',
    titleZh: '指定研究样本',
    subEn: 'Selected study scope',
    subZh: '当前研究范围',
    shortEn: 'Study',
    shortZh: '研究样本',
    supportsSubreddits: false,
    icon: 'project',
  },
];

export const EXPLORE_PLATFORMS = { web: ['News', '资讯信息流'], reddit: ['Reddit', 'Reddit'], x: ['X', 'X'] } as const;
export type ExploreResearchPlatform = keyof typeof EXPLORE_PLATFORMS;

export const EXPLORE_QUICK_PROMPTS = ['open-ear headphones', 'portable power station', 'robot vacuum', 'ergonomic chair', 'mechanical keyboard'] as const;

export function resolveSourceAvailability(
  mode: ExploreSourceMode,
  cap: ExploreCapabilitiesResponse | undefined,
  projectCount: number,
  t: ExploreTranslate,
): { label: string; hasData: boolean; disabled: boolean } {
  if (!cap) return { label: '—', hasData: false, disabled: false };
  if (mode === 'platforms') {
    return { label: t('Select platforms', '可多选'), hasData: cap.archiveAvailable || cap.liveContentCounts.total > 0, disabled: false };
  }
  if (mode === 'archive') {
    return cap.archiveAvailable
      ? { label: `${cap.archiveMonths.length} ${t('months ready', '个月可用')}`, hasData: true, disabled: false }
      : { label: t('Offline', '未连接'), hasData: false, disabled: true };
  }
  if (mode === 'live_content') {
    const n = cap.liveContentCounts.total;
    return { label: `${n.toLocaleString()} ${t('items', '条')}`, hasData: n > 0, disabled: false };
  }
  if (mode === 'info_stream') {
    const n = cap.liveContentCounts.infoStream;
    return { label: `${n.toLocaleString()} ${t('items', '条')}`, hasData: n > 0, disabled: false };
  }
  if (mode === 'reddit_pool') {
    return {
      label: cap.archiveAvailable ? t('Archive + stored', '历史和站内') : t('Stored only', '仅站内'),
      hasData: cap.archiveAvailable || cap.liveContentCounts.reddit > 0,
      disabled: false,
    };
  }
  if (mode === 'reddit_api') {
    const n = cap.liveContentCounts.reddit;
    return { label: `${n.toLocaleString()} ${t('items', '条')}`, hasData: n > 0, disabled: false };
  }
  if (mode === 'x_api') {
    const n = cap.liveContentCounts.x;
    return { label: `${n.toLocaleString()} ${t('items', '条')}`, hasData: n > 0, disabled: false };
  }
  return {
    label: `${projectCount} ${t('projects', '个项目')}`,
    hasData: projectCount > 0,
    disabled: false,
  };
}

export function formatExploreError(t: ExploreTranslate, err: unknown): string {
  const code = err instanceof Error ? err.message : String(err);
  switch (code) {
    case 'explore_cancelled':
      return t('Analysis cancelled. You can edit the conditions and retry.', '已取消分析，可调整条件后重试。');
    case 'research_worker_upgrade_required':
      return t('The analysis service needs an update before it can run this research. Please retry after the service update.', '分析服务需要更新后才能执行本次研究，请在服务更新后重试。');
    case 'research_archive_query_too_long':
      return t('The combined archive expression exceeds 256 characters. Reduce terms or simplify the base expression.', '归档组合表达式超过 256 字符，请减少等价词、关联词或排除词，或简化基础表达式。');
    case 'research_archive_exclusions_need_indexed_language':
      return t('Archive exclusions need English/indexed terms. Translate the excluded phrases before matching Reddit archives.', '归档排除词需要使用索引可识别的英文表达，请翻译排除词后重新匹配 Reddit 历史资料。');
    case 'scope_out_of_bounds':
      return t('These communities do not overlap the saved project scope. Adjust them or start a new research scope.', '所选社区与已保存项目范围不重叠，请调整社区或新开研究范围。');
    case 'recall_limit':
      return t(
        'Too many archive matches (exceeds 125k per shard or 500k total). Use a more specific keyword or filter by community/date.',
        '关键词命中历史归档条目过多（超过单分片 12.5 万或总计 50 万召回上限），请输入更具体的关键词，或在高级筛选中限定社区/日期范围。',
      );
    case 'query_resource_limit':
      return t(
        'The query exceeded the DuckDB memory budget. Narrow the keywords or time window and retry.',
        '本次全量归档查询超出引擎内存预算，请收窄关键词或时间区间后重试。',
      );
    case 'query_timeout':
      return t(
        'Analysis timed out. Try a narrower query or fewer months.',
        '分析计算超时，请尝试更具体的关键词或缩小时间范围后重试。',
      );
    case 'analytics_unavailable':
      return t(
        'The external analytics service encountered a temporary error. Please retry or narrow your query.',
        '外置分析引擎暂时异常，请重试或适当收窄查询范围。',
      );
    case 'archive_reference_not_found':
      return t('This archive link is no longer available. Choose another range in your project.', '归档关联已失效，请在当前项目中重新选择范围。');
    case 'archive_version_changed':
      return t('Archive changed. Preview and link the current version in Data intake.', '归档版本已更新，请在数据接入中重新预览并关联。');
    case 'archive_scope_incompatible':
      return t('Keep Reddit enabled to use the linked archive or remove the scope lock.', '使用已关联归档时请保留 Reddit 平台，或先取消沿用研究范围。');
    case 'project_id_required':
      return t('Please select a research project first.', '请先选择要分析的研究项目。');
    default:
      return code;
  }
}
