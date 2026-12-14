import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Bookmark,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileText,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  formatApiError,
  useAnnotationsListQuery,
  useInfiniteStoriesQuery,
  usePublicSourcesQuery,
  useSaveAnnotationMutation,
  useStoryInsightsQuery,
} from '../api/hooks';
import {
  ChannelInsightsPanel,
  type ActiveInsightsDrilldown,
} from '../components/stories/ChannelInsightsPanel';
import type { CompositionDimension } from '../components/stories/insightChartOptions';
import { ReaderDrawer } from '../components/stories/ReaderDrawer';
import type { ReaderPreview } from '../components/stories/readerTypes';
import { StoryMicrocharts } from '../components/stories/StoryMicrocharts';
import type { ReportFeedSelection } from '../../../../packages/contracts/src/reports';
import { bulletinPath } from '../../../../packages/contracts/src/feed-scope';
import { FeedV2View } from '../components/feed/FeedV2View';
import type {
  Actor,
  SourceTier,
  StoryInsightsQuery,
  StoryView,
} from '../contracts/api';
import { useI18n } from '../i18n/translations';
import {
  SOURCE_GROUPS,
  type SourceGroupKey,
  TIER_SHORT,
  decodeHtmlEntities,
  formatExactTime,
  formatRelativeTime,
  safeHttpUrl,
  shiftUtcDate,
} from '../lib/sourceLabels';

const BADGE_LABELS = {
  surge: { zh: '飙升', en: 'Surge' },
  rising: { zh: '升温', en: 'Rising' },
  new: { zh: '新上榜', en: 'New' },
} as const;

const VIEW_META: Record<StoryView, { titleZh: string; titleEn: string; subZh: string; subEn: string }> = {
  latest: {
    titleZh: '今日精选',
    titleEn: "Today's Stories",
    subZh: '跨来源多源印证去重信息流 · 基于当前已入库报道',
    subEn: 'Cross-source deduplicated editorial stories',
  },
  hot: {
    titleZh: '48 小时热度',
    titleEn: '48h Momentum',
    subZh: '按近 48 小时独立来源覆盖、来源等级权重与时间衰减排序',
    subEn: 'Ranked by 48h independent-source coverage, source tier weights, and time decay',
  },
  digest: {
    titleZh: '08:00 日报',
    titleEn: '08:00 Daily Digest',
    subZh: '按日归档的重要信号事件摘要，支持按日回溯',
    subEn: 'Daily signal briefing with day-by-day archive browsing',
  },
};

const DENSITY_KEY = 'siftline.feed.density';

function loadDensity(): 'comfortable' | 'compact' {
  try {
    return window.localStorage.getItem(DENSITY_KEY) === 'compact' ? 'compact' : 'comfortable';
  } catch {
    return 'comfortable';
  }
}

export function StoriesPage({
  actor,
  initialSearchString = '',
  basePath = '/app/feed',
  onNavigate,
  onOpenAuth,
  onOpenContentDetail,
}: {
  actor: Actor | null;
  initialSearchString?: string;
  basePath?: string;
  onNavigate: (path: string, options?: { replace?: boolean }) => void;
  onOpenAuth: (tab?: 'login' | 'register', reason?: string) => void;
  onOpenContentDetail?: (contentId: string) => void;
}) {
  const { lang, t } = useI18n();
  const listRef = useRef<HTMLDivElement>(null);

  const sp = useMemo(() => new URLSearchParams(initialSearchString), [initialSearchString]);
  const rawView = sp.get('view');
  const v2Mode: 'stream' | 'hot-v2' | null =
    rawView === 'stream' || rawView === 'hot-v2' ? rawView : null;
  const rawScope = sp.get('scope');
  const scope: 'info' | 'social' =
    rawScope === 'social' || rawScope === 'info' ? rawScope : v2Mode !== null ? 'social' : 'info';
  const invalidSocialDigest = scope === 'social' && rawView === 'digest';
  const view: StoryView = rawView === 'hot' || (rawView === 'digest' && !invalidSocialDigest) ? rawView : 'latest';
  const rawPlatform = sp.get('platform');
  const socialPlatform: '' | 'reddit' | 'x' | 'bluesky' =
    scope === 'social' && (rawPlatform === 'reddit' || rawPlatform === 'x' || rawPlatform === 'bluesky')
      ? rawPlatform
      : '';
  const date = scope === 'info' && view === 'digest' ? sp.get('date') : null;
  const sourceGroup = scope === 'info' ? sp.get('sourceGroup') ?? '' : '';
  const tier = scope === 'info' ? ((sp.get('tier') as SourceTier | '') ?? '') : '';
  const language = sp.get('language') ?? '';
  const sourceId = sp.get('sourceId') ?? '';
  const channelScope = !sp.has('scope') && !v2Mode && sourceId ? 'all' : scope;

  useEffect(() => {
    if (!invalidSocialDigest) return;
    const next = new URLSearchParams(sp);
    next.set('view', 'latest');
    next.delete('date');
    onNavigate(`${basePath}?${next}`, { replace: true });
  }, [basePath, invalidSocialDigest, onNavigate, sp]);

  const asOf = !v2Mode && view !== 'digest' ? sp.get('asOf') || undefined : undefined;
  const drillTerm = sp.get('storyTerm') ?? '';
  const drillTermLabel = sp.get('storyTermLabel') ?? '';
  const drillTopicId = sp.get('storyTopic') ?? '';
  const drillTopicLabel = sp.get('storyTopicLabel') ?? '';
  const drillFrom = sp.get('storyFrom') ?? '';
  const drillTo = sp.get('storyTo') ?? '';
  const drillBucketLabel = sp.get('storyBucketLabel') ?? '';
  const drillTier = (sp.get('drillTier') as SourceTier | '') ?? '';
  const drillGroup = sp.get('drillGroup') ?? '';
  const drillLang = sp.get('drillLang') ?? '';
  const drillSourceId = sp.get('drillSourceId') ?? '';
  const drillDimLabel = sp.get('drillDimLabel') ?? '';

  const hasDrilldown = Boolean(
    drillTerm ||
      drillTopicId ||
      drillFrom ||
      drillTo ||
      drillTier ||
      drillGroup ||
      drillLang ||
      drillSourceId,
  );

  const [density, setDensity] = useState<'comfortable' | 'compact'>(loadDensity);
  const [reader, setReader] = useState<ReaderPreview | null>(null);
  const annotations = useAnnotationsListQuery(Boolean(actor)).data?.annotations;
  const savedIds = useMemo(
    () => new Set(annotations?.filter((item) => item.favorite).map((item) => item.content_id)),
    [annotations],
  );
  const { mutateAsync: saveBookmark, isPending: isSavingBookmark } = useSaveAnnotationMutation();
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const publicSourcesQuery = usePublicSourcesQuery(true);
  const publicSources = useMemo(
    () => publicSourcesQuery.data?.sources ?? [],
    [publicSourcesQuery.data?.sources],
  );
  const infoGroupCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const s of publicSources) {
      if (s.platform === 'web' && s.sourceGroup) {
        counts[s.sourceGroup] = (counts[s.sourceGroup] ?? 0) + s.count48h;
      }
    }
    return counts;
  }, [publicSources]);
  const socialPlatformCounts = useMemo(() => {
    const counts: Record<'reddit' | 'x' | 'bluesky', number> = { reddit: 0, x: 0, bluesky: 0 };
    for (const s of publicSources) {
      if (s.platform === 'reddit' || s.platform === 'x' || s.platform === 'bluesky') {
        counts[s.platform] += s.count48h;
      }
    }
    return counts;
  }, [publicSources]);
  const activeSource = useMemo(
    () => (sourceId ? publicSources.find((s) => s.id === sourceId) : undefined),
    [publicSources, sourceId],
  );

  const baseFilters = useMemo<ReportFeedSelection>(() => ({
    channelScope,
    ...(socialPlatform ? {platform: socialPlatform} : {}),
    ...(tier ? {tier} : {}), ...(language ? {language} : {}), ...(sourceId ? {sourceId} : {}),
    ...(sp.has('includeTrends') ? {includeTrends: sp.get('includeTrends') === 'true'} : {}),
    ...(sp.get('diverse') === 'false' ? {diverse:false} : {}),
  }), [channelScope, language, socialPlatform, sourceId, sp, tier]);
  const baseInsightsQuery = useMemo<StoryInsightsQuery>(() => ({
    view, channelScope, lang, ...(asOf ? {asOf} : {}), ...(date ? {date} : {}), ...(sourceGroup ? {sourceGroup} : {}),
    ...(socialPlatform ? {platform:socialPlatform} : {}), ...(tier ? {tier} : {}),
    ...(language ? {language} : {}), ...(sourceId ? {sourceId} : {}),
    ...(baseFilters.includeTrends !== undefined ? {includeTrends:baseFilters.includeTrends} : {}),
  }), [view,channelScope,lang,date,asOf,sourceGroup,socialPlatform,tier,language,sourceId,baseFilters]);
  const insightsQuery = useStoryInsightsQuery(baseInsightsQuery, !v2Mode);
  const eventFilters: ReportFeedSelection = {
      ...baseFilters, ...(asOf ? {asOf} : {}),
      ...(drillTerm ? { term: drillTerm } : {}),
      ...(drillTopicId ? { topicId: drillTopicId } : {}),
      ...(drillFrom ? { bucketFrom: drillFrom } : {}),
      ...(drillTo ? { bucketTo: drillTo } : {}),
      ...(drillTier ? { insightTier: drillTier } : {}),
      ...(drillGroup ? { insightSourceGroup: drillGroup } : {}),
      ...(drillLang ? { insightLanguage: drillLang } : {}),
      ...(drillSourceId ? { insightSourceId: drillSourceId } : {}),
  };
  const storiesQuery = useInfiniteStoriesQuery(
    {view, ...eventFilters, ...(date ? {date} : {}), ...(sourceGroup ? {sourceGroup} : {}), limit: 25}, !v2Mode,
  );

  const pages = useMemo(() => storiesQuery.data?.pages ?? [], [storiesQuery.data?.pages]);
  const stories = useMemo(() => pages.flatMap((p) => p.items), [pages]);
  const totalCount = pages[0]?.totalCount ?? stories.length;
  const remaining = Math.max(0, totalCount - stories.length);
  const latestEdition = new Date().toISOString().slice(0, 10);
  const activeDate = date ?? (view === 'digest' ? pages[0]?.to.slice(0, 10) : null) ?? latestEdition;

  const copyDigest = useCallback(async () => {
    const lines = [
      `# SIFTLINE 08:00 Daily Digest (${activeDate})`,
      '',
      ...stories.map((story, idx) => {
        const item = story.representative;
        const title = decodeHtmlEntities(item.title);
        const href = safeHttpUrl(item.url);
        const link = href ? `[${title}](${href})` : title;
        const multi = story.sourceCount >= 2 ? ` · ${story.sourceCount} sources` : '';
        return `${idx + 1}. ${link} — *${item.sourceLabel}* (${TIER_SHORT[item.tier]}${multi})`;
      }),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setStatusNotice(t('Digest copied as Markdown.', '已复制日报 Markdown 到剪贴板。'));
    } catch {
      setStatusNotice(t('Clipboard unavailable in current context.', '当前环境不支持直接写入剪贴板。'));
    }
  }, [activeDate, stories, t]);

  const insightCutoff = insightsQuery.data?.to;
  const pushSearch = useCallback(
    (mutator: (next: URLSearchParams) => void) => {
      const next = new URLSearchParams(initialSearchString);
      mutator(next);
      const drilled = ['storyTerm','storyTopic','storyFrom','storyTo','drillTier','drillGroup','drillLang','drillSourceId']
        .some(key => next.has(key));
      if (!drilled) next.delete('asOf');
      else if (view === 'digest') next.set('date', activeDate);
      else if (insightCutoff && !next.has('asOf')) next.set('asOf', insightCutoff);
      const qs = next.toString();
      onNavigate(qs ? `${basePath}?${qs}` : basePath);
    },
    [basePath, initialSearchString, onNavigate, insightCutoff, view, activeDate],
  );

  const stripDrilldownParams = useCallback((next: URLSearchParams) => {
    for (const key of [
      'storyTerm',
      'storyTermLabel',
      'storyTopic',
      'storyTopicLabel',
      'storyFrom',
      'storyTo',
      'storyBucketLabel',
      'drillTier',
      'drillGroup',
      'drillLang',
      'drillSourceId',
      'drillDimLabel',
    ]) {
      next.delete(key);
    }
  }, []);

  const setScope = (nextScope: 'info' | 'social') => {
    if (nextScope === scope) return;
    pushSearch((next) => {
      next.set('scope', nextScope);
      for (const key of ['window','offset','mode','includeNews','includeTrends']) next.delete(key);
      next.delete('date');
      next.delete('sourceId');
      stripDrilldownParams(next);
      if (nextScope === 'info') {
        next.delete('platform');
        if (next.get('view') === 'hot-v2') next.set('view', 'hot');
      } else {
        next.delete('sourceGroup');
        next.delete('tier');
        const cur = next.get('view');
        if (!cur || cur === 'digest' || cur === 'hot') next.set('view', 'stream');
      }
    });
  };

  const setView = (nextView: StoryView | 'stream' | 'hot-v2', nextDate?: string | null) => {
    pushSearch((next) => {
      if (channelScope !== 'all' || nextView === 'stream' || nextView === 'hot-v2') next.set('scope', scope);
      if (nextView === 'latest' && scope === 'info') next.delete('view');
      else next.set('view', nextView);
      next.delete('offset');
      if (nextView !== 'hot-v2') next.delete('window');
      if (nextView !== 'stream') { next.delete('mode'); next.delete('includeNews'); }
      if (nextView === 'digest' && nextDate) next.set('date', nextDate);
      else next.delete('date');
      stripDrilldownParams(next);
    });
  };

  const setFilterParam = (key: 'sourceGroup' | 'tier' | 'language' | 'sourceId' | 'platform', val: string) => {
    pushSearch((next) => {
      next.delete('offset');
      if (key === 'sourceGroup' || key === 'platform') next.delete('sourceId');
      if (val) next.set(key, val);
      else next.delete(key);
      stripDrilldownParams(next);
    });
  };

  const activeDrilldown: ActiveInsightsDrilldown = useMemo(
    () => ({
      ...(drillTerm ? { term: drillTerm } : {}),
      ...(drillTopicId ? { topicId: drillTopicId, topicLabel: drillTopicLabel || drillTopicId } : {}),
      ...(drillFrom ? { bucketFrom: drillFrom, bucketTo: drillTo, bucketLabel: drillBucketLabel } : {}),
      ...(drillTier ? { insightTier: drillTier } : {}),
      ...(drillGroup ? { insightSourceGroup: drillGroup } : {}),
      ...(drillLang ? { insightLanguage: drillLang } : {}),
      ...(drillSourceId ? { insightSourceId: drillSourceId } : {}),
      ...(drillDimLabel ? { dimensionLabel: drillDimLabel } : {}),
    }),
    [
      drillBucketLabel,
      drillDimLabel,
      drillFrom,
      drillGroup,
      drillLang,
      drillSourceId,
      drillTerm,
      drillTier,
      drillTo,
      drillTopicId,
      drillTopicLabel,
    ],
  );

  const toggleTermDrilldown = useCallback(
    (term: string, label: string) => {
      pushSearch((next) => {
        const curr = next.get('storyTerm') ?? '';
        if (curr.toLowerCase() === term.toLowerCase()) {
          next.delete('storyTerm');
          next.delete('storyTermLabel');
        } else {
          next.set('storyTerm', term);
          next.set('storyTermLabel', label);
        }
      });
    },
    [pushSearch],
  );

  const toggleTopicDrilldown = useCallback(
    (topicId: string, label: string) => {
      pushSearch((next) => {
        if (next.get('storyTopic') === topicId) {
          next.delete('storyTopic');
          next.delete('storyTopicLabel');
        } else {
          next.set('storyTopic', topicId);
          next.set('storyTopicLabel', label);
        }
      });
    },
    [pushSearch],
  );

  const toggleBucketDrilldown = useCallback(
    (fromIso: string, toIso: string, label: string) => {
      pushSearch((next) => {
        if (next.get('storyFrom') === fromIso && next.get('storyTo') === toIso) {
          next.delete('storyFrom');
          next.delete('storyTo');
          next.delete('storyBucketLabel');
        } else {
          next.set('storyFrom', fromIso);
          next.set('storyTo', toIso);
          next.set('storyBucketLabel', label);
        }
      });
    },
    [pushSearch],
  );

  const toggleCompositionDrilldown = useCallback(
    (dim: CompositionDimension, key: string, label: string) => {
      pushSearch((next) => {
        const paramKey =
          dim === 'channel'
            ? 'drillGroup'
            : dim === 'tier'
              ? 'drillTier'
              : dim === 'language'
                ? 'drillLang'
                : 'drillSourceId';
        const prev = next.get(paramKey);
        next.delete('drillGroup');
        next.delete('drillTier');
        next.delete('drillLang');
        next.delete('drillSourceId');
        next.delete('drillDimLabel');
        if (prev !== key) {
          next.set(paramKey, key);
          next.set('drillDimLabel', label);
        }
      });
    },
    [pushSearch],
  );

  const setDensityMode = (next: 'comfortable' | 'compact') => {
    setDensity(next);
    try {
      window.localStorage.setItem(DENSITY_KEY, next);
    } catch {
      // ignore storage failure
    }
  };

  const handleBookmark = useCallback(
    async (contentId: string) => {
      if (!actor) {
        onOpenAuth('login', t('Sign in to bookmark stories to your workspace.', '登录后可收藏内容到我的研究。'));
        return;
      }
      try {
        await saveBookmark({ contentId });
        setStatusNotice(t('Bookmarked to Workspace.', '已收藏到我的研究。'));
      } catch (err) {
        setStatusNotice(formatApiError(err));
      }
    },
    [actor, onOpenAuth, saveBookmark, t],
  );

  // Keyboard navigation: j/k step articles, m toggles related details
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'j' && e.key !== 'k' && e.key !== 'm') return;
      const target = e.target as HTMLElement | null;
      if (target && /INPUT|TEXTAREA|SELECT/.test(target.tagName)) return;
      if (e.metaKey || e.ctrlKey || e.altKey || reader) return;
      if (document.querySelector('.auth-overlay, .palette-backdrop')) return;
      const cards = Array.from(listRef.current?.querySelectorAll<HTMLElement>('article.story-card') ?? []);
      if (!cards.length) return;
      const activeIdx = cards.findIndex((c) => c === document.activeElement || c.contains(document.activeElement));

      if (e.key === 'j') {
        e.preventDefault();
        const nextCard = cards[activeIdx < 0 ? 0 : Math.min(cards.length - 1, activeIdx + 1)];
        nextCard?.focus();
      } else if (e.key === 'k') {
        e.preventDefault();
        const prevCard = cards[activeIdx <= 0 ? 0 : activeIdx - 1];
        prevCard?.focus();
      } else if (e.key === 'm' && activeIdx >= 0) {
        const details = cards[activeIdx]?.querySelector<HTMLDetailsElement>('details');
        if (details) {
          e.preventDefault();
          details.open = !details.open;
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [reader]);

  const activeGroupLabel = sourceGroup
    ? SOURCE_GROUPS[sourceGroup as SourceGroupKey]?.[lang] ?? sourceGroup
    : null;
  const heading = scope === 'social'
    ? v2Mode === 'stream'
      ? t('Social For You Stream', '社媒推荐流')
      : v2Mode === 'hot-v2'
        ? t('Social Hot Board', '社媒热榜')
        : view === 'hot'
          ? t('48h Social Momentum', '48 小时社媒热度榜')
          : socialPlatform === 'reddit'
            ? 'Reddit'
            : socialPlatform === 'x'
              ? 'X'
              : socialPlatform === 'bluesky'
                ? 'Bluesky'
                : t('Social Curated & Insights', '社媒精选与洞察')
    : v2Mode === 'stream'
      ? t('Info Discovery Stream (V2)', '资讯探索流 (V2)')
      : v2Mode === 'hot-v2'
        ? t('Info Hot Board (V2)', '资讯综合热榜 (V2)')
        : activeGroupLabel
          ? activeGroupLabel
          : lang === 'zh'
            ? VIEW_META[view].titleZh
            : VIEW_META[view].titleEn;
  const subHeading = scope === 'social'
    ? !v2Mode && view === 'hot'
      ? t(VIEW_META.hot.subEn, VIEW_META.hot.subZh)
      : t('Social media posts & discussions from Reddit / X, isolated from news feeds.', 'Reddit / X 等社媒平台讨论与热点动态，与资讯信息流独立展示。')
    : v2Mode === 'stream'
      ? t('Curated industry discovery stream isolated from social feeds.', '基于订阅源的资讯推荐流，与社媒内容分离展示。')
      : v2Mode === 'hot-v2'
        ? t('Normalized heat ranking for curated web/RSS feeds.', '资讯信息流近期热度排行。')
        : lang === 'zh' ? VIEW_META[view].subZh : VIEW_META[view].subEn;

  return (
    <div className="ds-page story-page">
      <div className="page-head">
        <div>
          <div className="page-title-row">
            <h1 className="page-title">{heading}</h1>
            {!v2Mode && (
              <span className="tag tag--line tabular-nums">
                {totalCount.toLocaleString()} {t('stories', '条报道')}
              </span>
            )}
            {asOf && <span className="tag tag--line">{t('Through ', '截止 ')}{formatExactTime(asOf)}</span>}
            {activeSource && !v2Mode && (
              <span className="tag tag--lilac" style={{ gap: 5 }}>
                <span>{activeSource.label}</span>
                <button
                  type="button"
                  onClick={() => setFilterParam('sourceId', '')}
                  style={{ border: 0, background: 'none', padding: 0, cursor: 'pointer', display: 'inline-flex', color: 'inherit' }}
                  aria-label={t('Clear source filter', '清除来源筛选')}
                >
                  <X size={11} />
                </button>
              </span>
            )}
          </div>
          <p className="page-desc">{subHeading}</p>
        </div>

        <div className="page-actions">
          {actor && !v2Mode && (
            <button
              type="button"
              className="ds-btn ds-btn--brand"
              disabled={storiesQuery.isFetching || !pages[0]?.to || !totalCount}
              onClick={() => onNavigate(bulletinPath({
                storyView:view, storyDate:activeDate, sourceGroup, feedSelection:{...eventFilters,asOf:pages[0]?.to},
              }))}
            >
              <FileText size={13} />
              <span>{t('Generate Briefing', '按当前条件生成简报')}</span>
            </button>
          )}
          <div className="seg" role="group" aria-label={t('Reading density', '阅读密度')}>
            <button
              type="button"
              className={density === 'comfortable' ? 'on' : ''}
              onClick={() => setDensityMode('comfortable')}
            >
              {t('Comfortable', '舒适')}
            </button>
            <button
              type="button"
              className={density === 'compact' ? 'on' : ''}
              onClick={() => setDensityMode('compact')}
            >
              {t('Compact', '紧凑')}
            </button>
          </div>
          <button
            type="button"
            className="icon-square"
            style={{ width: 32, height: 32 }}
            onClick={() => {
              if (asOf) {
                pushSearch(stripDrilldownParams);
                setStatusNotice(t('Returned to current data and cleared chart filters.', '已回到当前数据并清除图表筛选。'));
                return;
              }
              void storiesQuery.refetch();
              void insightsQuery.refetch();
            }}
            title={asOf ? t('Clear drilldown and refresh', '清除图表筛选并刷新') : t('Refresh feed', '刷新信息流')}
          >
            <RefreshCw size={13} />
          </button>
        </div>
      </div>

      {/* Domain & View Switcher + Digest Day Navigation */}
      <div className="story-toolbar">
        <div className="seg" role="group" aria-label={t('Content domain', '内容板块')}>
          <button
            type="button"
            aria-pressed={scope === 'info'}
            className={scope === 'info' ? 'on' : ''}
            onClick={() => setScope('info')}
          >
            {t('Info Stream', '信息流资讯')}
          </button>
          <button
            type="button"
            aria-pressed={scope === 'social'}
            className={scope === 'social' ? 'on' : ''}
            onClick={() => setScope('social')}
          >
            {t('Social Media', '社媒动态')}
          </button>
        </div>

        <nav className="seg ink" aria-label="信息流视图">
          {scope === 'info' ? (
            <>
              <button
                type="button"
                className={!v2Mode && view === 'latest' ? 'on' : ''}
                onClick={() => setView('latest')}
              >
                {t('Top Stories', '精选信息流')}
              </button>
              <button
                type="button"
                className={!v2Mode && view === 'hot' ? 'on' : ''}
                onClick={() => setView('hot')}
              >
                {t('48h Hot', '48h 热度榜')}
              </button>
              <button
                type="button"
                className={!v2Mode && view === 'digest' ? 'on' : ''}
                onClick={() => setView('digest')}
              >
                {t('08:00 Digest', '08:00 日报')}
              </button>
              <button
                type="button"
                className={v2Mode === 'stream' ? 'on' : ''}
                onClick={() => setView('stream')}
              >
                {t('Info Stream (V2)', '资讯探索流 (V2)')}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className={v2Mode === 'stream' ? 'on' : ''}
                onClick={() => setView('stream')}
              >
                {t('Social For You', '社媒推荐流')}
              </button>
              <button
                type="button"
                className={v2Mode === 'hot-v2' ? 'on' : ''}
                onClick={() => setView('hot-v2')}
              >
                {t('Social Hot Board', '社媒热榜')}
              </button>
              <button
                type="button"
                className={!v2Mode && view === 'latest' ? 'on' : ''}
                onClick={() => setView('latest')}
              >
                {t('Social Curated & Insights', '社媒精选与洞察')}
              </button>
              <button
                type="button"
                className={!v2Mode && view === 'hot' ? 'on' : ''}
                onClick={() => setView('hot')}
              >
                {t('48h Social Momentum', '48 小时社媒热度榜')}
              </button>
            </>
          )}
        </nav>

        {!v2Mode && view === 'digest' && (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="ds-btn ds-btn--ghost"
              style={{ height: 28, fontSize: 11.5, padding: '0 9px' }}
              onClick={() => setView('digest', shiftUtcDate(activeDate, -1))}
            >
              <ChevronLeft size={13} />
              <span>{t('Prev Day', '前一日')}</span>
            </button>
            <input className="wb-input tabular-nums" type="date" aria-label={t('Edition date (Shanghai)','日报日期（上海时间）')}
              style={{width:'auto',minWidth:0,height:30}} max={latestEdition} value={activeDate}
              onChange={e => { if (e.target.value && e.target.value <= latestEdition) setView('digest',e.target.value); }} />
            <button
              type="button"
              className="ds-btn ds-btn--ghost"
              style={{ height: 28, fontSize: 11.5, padding: '0 9px' }}
              disabled={activeDate >= latestEdition}
              onClick={() => setView('digest', shiftUtcDate(activeDate, 1))}
            >
              <span>{t('Next Day', '后一日')}</span>
              <ChevronRight size={13} />
            </button>
            <button
              type="button"
              className="ds-btn ds-btn--ghost"
              style={{ height: 28, fontSize: 11.5, padding: '0 9px' }}
              disabled={stories.length === 0}
              onClick={() => void copyDigest()}
            >
              <Copy size={12} />
              <span>{t('Copy Markdown', '复制 Markdown')}</span>
            </button>
          </div>
        )}

        {scope === 'info' && (
          <select
            className="wb-input"
            style={{ height: 30, fontSize: 12, padding: '0 8px', width: 'auto' }}
            aria-label={t('Authority tier', '来源等级')}
            value={tier}
            onChange={(e) => setFilterParam('tier', e.target.value)}
          >
            <option value="">{t('All Tiers', '全部等级')}</option>
            <option value="T1">T1</option>
            <option value="T1_5">T1.5</option>
            <option value="T2">T2</option>
          </select>
        )}

        <select
          className="wb-input"
          style={{ height: 30, fontSize: 12, padding: '0 8px', width: 'auto' }}
          aria-label={t('Language', '内容语言')}
          value={language}
          onChange={(e) => setFilterParam('language', e.target.value)}
        >
          <option value="">{t('All Lang', '全部语言')}</option>
          <option value="zh">中文</option>
          <option value="en">EN</option>
        </select>

        {(sourceGroup || tier || language || sourceId || socialPlatform || hasDrilldown) && (
          <button
            type="button"
            className="auth-link"
            onClick={() =>
              pushSearch((next) => {
                next.delete('sourceGroup');
                next.delete('tier');
                next.delete('language');
                next.delete('sourceId');
                next.delete('platform');
                for (const key of ['includeNews', 'offset', 'includeTrends', 'diverse']) next.delete(key);
                stripDrilldownParams(next);
              })
            }
          >
            {t('Reset filters', '重置筛选')}
          </button>
        )}
      </div>

      {v2Mode ? (
        <FeedV2View
          key={`${scope}-${v2Mode}-${socialPlatform}-${sourceGroup}-${tier}-${sourceId}-${language}`}
          params={sp}
          filters={baseFilters}
          sourceGroup={sourceGroup}
          onNavigate={onNavigate}
          onUpdate={pushSearch}
          actor={actor}
          modeView={v2Mode}
          channelScope={scope}
          onOpenAuth={onOpenAuth}
          onOpenDetail={(card) =>
            setReader({
              id: card.id,
              title: card.headline,
              url: card.url,
              author: card.author?.displayName || card.author?.handle || null,
              sourceLabel: card.source.label,
              publishedAt: card.publishedAt,
              thumbnail: null,
              platform: card.platform,
              excerpt: card.tldr,
            })
          }
        />
      ) : (
        <>
      {scope === 'info' ? (
        <nav className="story-channels" aria-label="主题频道">
          <button
            type="button"
            className={`story-ch-pill ${!sourceGroup ? 'on' : ''}`}
            onClick={() => setFilterParam('sourceGroup', '')}
          >
            <span>{t('All Channels', '全部频道')}</span>
          </button>
          {(Object.keys(SOURCE_GROUPS) as SourceGroupKey[]).map((key) => {
            const count = infoGroupCounts[key] ?? 0;
            const active = sourceGroup === key;
            return (
              <button
                key={key}
                type="button"
                className={`story-ch-pill ${active ? 'on' : ''}`}
                onClick={() => setFilterParam('sourceGroup', active ? '' : key)}
              >
                <span>{SOURCE_GROUPS[key][lang]}</span>
                {count > 0 && <em className="tabular-nums">{count}</em>}
              </button>
            );
          })}
        </nav>
      ) : (
        <nav className="story-channels" aria-label={t('Social platforms', '社媒平台')}>
          {([
            ['', t('All Social', '全部社媒'), socialPlatformCounts.reddit + socialPlatformCounts.x + socialPlatformCounts.bluesky],
            ['reddit', 'Reddit', socialPlatformCounts.reddit],
            ['x', 'X', socialPlatformCounts.x],
            ['bluesky', 'Bluesky', socialPlatformCounts.bluesky],
          ] as const).map(([plat, label, count]) => {
            const active = socialPlatform === plat;
            return (
              <button
                key={plat || 'all'}
                type="button"
                aria-pressed={active}
                className={`story-ch-pill ${active ? 'on' : ''}`}
                onClick={() => setFilterParam('platform', plat && active ? '' : plat)}
              >
                <span>{label}</span>
                {count > 0 && <em className="tabular-nums">{count}</em>}
              </button>
            );
          })}
        </nav>
      )}

      <ChannelInsightsPanel
        insights={insightsQuery.data}
        isLoading={insightsQuery.isPending}
        isFetching={insightsQuery.isFetching}
        error={insightsQuery.error}
        sourceGroup={sourceGroup}
        scopeLabel={
          scope === 'social'
            ? socialPlatform
              ? socialPlatform.toUpperCase()
              : t('All Social', '全部社媒')
            : activeGroupLabel ?? t('All Channels', '全部频道')
        }
        density={density}
        activeDrilldown={activeDrilldown}
        onSelectTerm={toggleTermDrilldown}
        onSelectTopic={toggleTopicDrilldown}
        onSelectBucket={toggleBucketDrilldown}
        onSelectComposition={toggleCompositionDrilldown}
        onRetry={() => void insightsQuery.refetch()}
      />

      {hasDrilldown && (
        <div className="ci-drilldown-bar" role="status">
          <div style={{ display: 'inline-flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
            <strong>{t('Insights Filter:', '洞察联动筛选：')}</strong>
            {drillTerm && (
              <span className="tag tag--lilac">{t('Term:', '关键词：')}{drillTermLabel || drillTerm}</span>
            )}
            {drillTopicId && (
              <span className="tag tag--lilac">{t('Topic:', '话题：')}{drillTopicLabel || drillTopicId}</span>
            )}
            {drillFrom && (
              <span className="tag tag--lilac">{t('Window:', '时段：')}{drillBucketLabel || drillFrom.slice(5, 16)}</span>
            )}
            {(drillGroup || drillTier || drillLang || drillSourceId) && (
              <span className="tag tag--lilac">
                {drillDimLabel || drillGroup || drillTier || drillLang || drillSourceId}
              </span>
            )}
            <span className="ci-sample-note tabular-nums">
              {t(`${totalCount} matching stories`, `匹配 ${totalCount} 条去重事件`)}
            </span>
          </div>
          <button
            type="button"
            className="ci-head-btn"
            onClick={() => pushSearch((next) => stripDrilldownParams(next))}
          >
            <X size={11} />
            <span>{t('Clear insight filter', '清除此筛选')}</span>
          </button>
        </div>
      )}

      {statusNotice && (
        <div role="status" className="wb-alert wb-alert--info" style={{ marginBottom: 12 }}>
          <span>{statusNotice}</span>
          <button type="button" className="auth-link" onClick={() => setStatusNotice(null)}>
            {t('Dismiss', '关闭')}
          </button>
        </div>
      )}

      {storiesQuery.error && (
        <div role="alert" className="wb-alert wb-alert--error" style={{ marginBottom: 12 }}>
          <span>{formatApiError(storiesQuery.error)}</span>
          <button type="button" className="ds-btn ds-btn--ghost" style={{ height: 26, fontSize: 11 }} onClick={() => storiesQuery.refetch()}>
            {t('Retry', '重试')}
          </button>
        </div>
      )}

      {storiesQuery.isError && !stories.length ? null : storiesQuery.isPending ? (
        <div className="ds-card" style={{ padding: 36, textAlign: 'center', fontSize: 13, color: 'var(--muted)' }}>
          {t('Loading stories stream...', '正在读取信息流…')}
        </div>
      ) : stories.length === 0 ? (
        <div className="ds-card" style={{ padding: 36, textAlign: 'center', fontSize: 13, color: 'var(--muted)' }}>
          <p>{view === 'digest' ? t('No stories met these filters by 08:00 Shanghai time. Later arrivals are in Latest.',
            '上海时间 08:00 结算时没有符合筛选的事件。之后收录的内容可在精选中查看。') :
            t('No stories match the current filter.', '当前筛选条件下暂无事件报道。')}</p>
          {view !== 'latest' && <button type="button" className="ds-btn ds-btn--ghost"
            onClick={() => setView('latest')}>{t('Show latest','查看精选')}</button>}
          {hasDrilldown && <button type="button" className="auth-link"
            onClick={() => pushSearch(stripDrilldownParams)}>{t('Clear chart filters','清除图表筛选')}</button>}
        </div>
      ) : (
        <div className="story-stream" ref={listRef}>
          {stories.map((story, index) => {
            const item = story.representative;
            const title = decodeHtmlEntities(item.title);
            const excerpt = decodeHtmlEntities(story.excerpt);
            const summary = excerpt.startsWith(title) ? excerpt.slice(title.length).trim() : excerpt;
            const href = safeHttpUrl(item.url);
            const thumb = safeHttpUrl(item.thumbnail);
            const timestamp = item.publishedAt ?? item.discoveredAt;
            const showMicrocharts = story.sourceCount >= 2 || view === 'hot';
            const saved = Boolean(actor) && savedIds.has(item.id);

            const openDrawer = () =>
              setReader({
                id: item.id,
                title,
                url: item.url,
                author: item.author,
                sourceLabel: item.sourceLabel,
                tier: item.tier,
                publishedAt: item.publishedAt,
                discoveredAt: item.discoveredAt,
                excerpt,
                thumbnail: item.thumbnail,
                platform: item.platform,
                related: story.related,
              });

            // 首条作为头条：大标题 + 完整摘要，给页面一个明确的视觉重心。
            // 其余条目保持紧凑，让一屏能读到更多资讯。
            const isLead = index === 0 && density === 'comfortable';

            return (
              <article
                key={story.storyKey}
                className={`story-card ${density === 'compact' ? 'is-compact' : ''}${isLead ? ' is-lead' : ''}`}
                tabIndex={-1}
                data-content-id={item.id}
              >
                {/* 元数据合并为一行：等级 · 来源 · 作者 · 时间，用分隔符代替并列徽章 */}
                <div className="story-meta">
                  <span className={`story-tier-pill tier-${item.tier.toLowerCase()}`}>
                    {TIER_SHORT[item.tier]}
                  </span>
                  <button
                    type="button"
                    className="story-source-btn"
                    onClick={() => setFilterParam('sourceId', item.sourceId)}
                    title={t(`Filter to ${item.sourceLabel}`, `仅看 ${item.sourceLabel}`)}
                  >
                    {item.sourceLabel}
                  </button>
                  {item.titleFromLink && <span className="story-flag">{t('Shared link', '分享链接')}</span>}
                  {item.author && item.author !== item.sourceLabel && (
                    <>
                      <span aria-hidden="true" className="story-dot">·</span>
                      <span className="story-author">{item.author}</span>
                    </>
                  )}
                  <span aria-hidden="true" className="story-dot">·</span>
                  <time dateTime={timestamp} title={formatExactTime(timestamp)}>
                    {item.publishedAt ? '' : t('Found ', '发现于 ')}
                    {formatRelativeTime(timestamp)}
                  </time>
                  {story.sourceCount >= 2 && (
                    <span className="story-flag story-flag--mint tabular-nums">
                      {story.sourceCount} {t('sources', '源印证')}
                    </span>
                  )}
                  {view === 'hot' && (
                    <span className="story-flag story-flag--heat tabular-nums">
                      {t('Heat', '热度')} {story.heat48h.toFixed(1)}
                    </span>
                  )}
                  {story.badges.map((b) => (
                    <span key={b} className="story-flag story-flag--apricot">
                      {BADGE_LABELS[b][lang]}
                    </span>
                  ))}
                </div>

                <div className="story-body">
                  <div className="story-copy">
                    <h2 className="story-title">
                      <button type="button" className="story-title-btn" onClick={openDrawer}>
                        {title}
                      </button>
                    </h2>
                    {density === 'comfortable' && summary && <p className="story-excerpt">{summary}</p>}
                  </div>
                  {thumb && (
                    <button
                      type="button"
                      className="story-thumb-btn"
                      onClick={openDrawer}
                      aria-label={t(`Read: ${title}`, `阅读：${title}`)}
                    >
                      <img
                        src={thumb}
                        alt=""
                        width={112}
                        height={72}
                        loading="lazy"
                        onError={(e) => {
                          const parent = e.currentTarget.parentElement;
                          if (parent) parent.style.display = 'none';
                        }}
                      />
                    </button>
                  )}
                </div>

                {showMicrocharts && <StoryMicrocharts story={story} />}

                {/* 操作不占用固定的一行：常规条目在 hover/focus 时浮现，
                    头条始终可见。键盘用户通过 focus-within 同样可达。 */}
                <div className="story-actions">
                  <button type="button" className="story-act-btn" onClick={openDrawer}>
                    <BookOpen size={13} />
                    <span>{t('Read', '阅读详情')}</span>
                  </button>
                  <button
                    type="button"
                    className={`story-act-btn ${saved ? 'is-saved' : ''}`}
                    disabled={saved || isSavingBookmark}
                    onClick={() => void handleBookmark(item.id)}
                  >
                    <Bookmark size={13} />
                    <span>{saved ? t('Saved', '已收藏') : t('Bookmark', '收藏')}</span>
                  </button>
                  {href && (
                    <a className="story-act-btn" href={href} target="_blank" rel="noreferrer">
                      <span>{t('Original', '原文')}</span>
                      <ArrowUpRight size={13} />
                    </a>
                  )}
                </div>

                {story.related.length > 0 && (
                  <details className="story-related-fold">
                    <summary>
                      {t(
                        `${story.related.length} related report(s) from other sources`,
                        `展开 ${story.related.length} 条同事件关联报道`,
                      )}
                    </summary>
                    <ul>
                      {story.related.map((rel) => {
                        const relTitle = decodeHtmlEntities(rel.title);
                        const relHref = safeHttpUrl(rel.url);
                        return (
                          <li key={rel.id}>
                            <span className={`story-tier-pill tier-${rel.tier.toLowerCase()}`}>
                              {TIER_SHORT[rel.tier]}
                            </span>
                            <button
                              type="button"
                              className="story-link-btn"
                              onClick={() =>
                                setReader({
                                  id: rel.id,
                                  title: relTitle,
                                  url: rel.url,
                                  author: rel.author,
                                  sourceLabel: rel.sourceLabel,
                                  tier: rel.tier,
                                  publishedAt: rel.publishedAt,
                                  discoveredAt: rel.discoveredAt,
                                  thumbnail: rel.thumbnail,
                                  platform: rel.platform,
                                })
                              }
                            >
                              {relTitle}
                            </button>
                            <small>{rel.sourceLabel}</small>
                            {relHref && (
                              <a href={relHref} target="_blank" rel="noreferrer" aria-label={`打开原文：${relTitle}`}>
                                <ArrowUpRight size={12} />
                              </a>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </details>
                )}
              </article>
            );
          })}
        </div>
      )}

      {storiesQuery.hasNextPage && (
        <div style={{ display: 'flex', justifyContent: 'center', marginTop: 16 }}>
          <button
            type="button"
            className="ds-btn ds-btn--ghost"
            disabled={storiesQuery.isFetchingNextPage}
            onClick={() => void storiesQuery.fetchNextPage()}
          >
            {storiesQuery.isFetchingNextPage
              ? t('Loading more...', '正在加载更多…')
              : remaining > 0
                ? t(`Load more (${remaining.toLocaleString()} remaining)`, `加载更多（剩余 ${remaining.toLocaleString()} 条）`)
                : t('Load more', '加载更多')}
          </button>
        </div>
      )}
        </>
      )}

      {reader && (
        <ReaderDrawer
          preview={reader}
          actor={actor}
          onOpenAuth={onOpenAuth}
          onSelectRelated={(rel) =>
            setReader({
              id: rel.id,
              title: decodeHtmlEntities(rel.title),
              url: rel.url,
              author: rel.author,
              sourceLabel: rel.sourceLabel,
              tier: rel.tier,
              publishedAt: rel.publishedAt,
              discoveredAt: rel.discoveredAt,
              thumbnail: rel.thumbnail,
              platform: rel.platform,
            })
          }
          onOpenFullDetail={onOpenContentDetail}
          onClose={() => setReader(null)}
        />
      )}
    </div>
  );
}
