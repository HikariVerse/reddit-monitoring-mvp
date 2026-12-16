import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PageHeader } from '../components/ui/page-layout';
import {
  ArrowUpRight,
  Bookmark,
  BookOpen,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileText,
  ListFilter,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  formatApiError,
  useBookmarkStates,
  useInfiniteStoriesQuery,
  usePublicSourcesQuery,
  useBookmarkMutation,
  useStoryInsightsQuery,
} from '../api/hooks';
import {
  ChannelInsightsPanel,
  type ActiveInsightsDrilldown,
} from '../components/stories/ChannelInsightsPanel';
import type { CompositionDimension } from '../components/stories/insightChartOptions';
import { ReaderDrawer } from '../components/stories/ReaderDrawer';
import { eventPreview, type ReaderPreview } from '../components/stories/readerTypes';
import { StoryMicrocharts } from '../components/stories/StoryMicrocharts';
import type { ReportFeedSelection } from '../../../../packages/contracts/src/reports';
import { bulletinPath, feedPlanPath } from '../../../../packages/contracts/src/feed-scope';
import { FeedOverview } from '../components/feed/FeedOverview';
import { FeedExcerpt } from '../components/feed/FeedExcerpt';
import '../components/feed/feed.css';
import { useAssistantSelection } from '../lib/assistantContext';
import { FeedV2View } from '../components/feed/FeedV2View';
import type {
  Actor,
  SourceTier,
  StoryInsightsQuery,
  StoryItem,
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
    titleZh: '资讯精选',
    titleEn: 'Latest news',
    subZh: '近 7 天的已收录事件，按最近更新排列并穿插不同来源。',
    subEn: 'Seven days of events by latest update, with sources interleaved.',
  },
  hot: {
    titleZh: '资讯事件热榜',
    titleEn: 'News by coverage',
    subZh: '近 48 小时，按跟进来源、来源等级和发布时间计算事件热度。',
    subEn: '48 hours of events ranked by publisher coverage, source tier and recency.',
  },
  digest: {
    titleZh: '08:00 日报',
    titleEn: '08:00 Daily Digest',
    subZh: '上海时间当日 08:00 截止，统计此前 24 小时内发生且已收录的事件。',
    subEn: 'Events in the 24 hours ending at 08:00 Shanghai time, collected before the cutoff.',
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

function EventSelection({route,params}:{route:string;params:Record<string,string|null|undefined>}) {
  useAssistantSelection(route,params);
  return null;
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
  const overview = rawView === 'overview';
  const rawScope = sp.get('scope');
  const scope: 'info' | 'social' =
    rawScope === 'social' || rawScope === 'info' ? rawScope : v2Mode !== null ? 'social' : 'info';
  const invalidSocialDigest = scope === 'social' && rawView === 'digest';
  const invalidSocialHot = scope === 'social' && rawView === 'hot';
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
    if (!invalidSocialDigest && !invalidSocialHot) return;
    const next = new URLSearchParams(sp);
    next.set('view', invalidSocialHot ? 'hot-v2' : 'latest');
    next.delete('date');
    onNavigate(`${basePath}?${next}`, { replace: true });
  }, [basePath, invalidSocialDigest, invalidSocialHot, onNavigate, sp]);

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
  const [reader, setReader] = useState<(ReaderPreview & {story?: StoryItem; briefingPath?: string}) | null>(null);
  const { mutateAsync: saveBookmark, isPending: isSavingBookmark } = useBookmarkMutation();
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const publicSourcesQuery = usePublicSourcesQuery(true);
  const publicSources = useMemo(
    () => publicSourcesQuery.data?.sources ?? [],
    [publicSourcesQuery.data?.sources],
  );
  // Empty results alone do not establish a restriction. Only the scoped source
  // directory can tell us that an entire domain is unavailable to this viewer.
  const restricted = publicSourcesQuery.isSuccess && publicSourcesQuery.data.sourceRestricted === true;
  const noNews = restricted && !publicSources.some(s => s.platform === 'web');
  const noSocial = restricted && !publicSources.some(s => ['reddit','x','bluesky'].includes(s.platform));
  const scopeUnavailable = !sourceId && (scope === 'info' ? noNews : noSocial);
  const unavailableMessage = !scopeUnavailable ? undefined : scope === 'info'
    ? t('This account has no active news sources.', '当前账号没有可用的资讯来源。')
    : t('This account has no active social sources.', '当前账号没有可用的社媒来源。');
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
  const insightsQuery = useStoryInsightsQuery(baseInsightsQuery, !scopeUnavailable);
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
  const bookmarkStates=useBookmarkStates(v2Mode?undefined:actor?.userId,stories.map(s=>s.representative.id));
  const annotations=bookmarkStates.isError?undefined:bookmarkStates.data;
  const savedIds=useMemo(()=>new Set(annotations?.filter(item=>item.favorite).map(item=>item.content_id)),[annotations]);
  const totalCount = pages[0]?.totalCount ?? stories.length;
  const remaining = Math.max(0, totalCount - stories.length);
  const latestEdition = new Date().toISOString().slice(0, 10);
  const activeDate = date ?? (view === 'digest' ? pages[0]?.to.slice(0, 10) : null) ?? latestEdition;
  const briefingPath = actor && !v2Mode && pages[0]?.to && totalCount && !storiesQuery.isError
    ? bulletinPath({storyView:view, storyDate:activeDate, sourceGroup, feedSelection:{...eventFilters,asOf:pages[0].to}})
    : undefined;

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
  }, [activeDate, stories, t, setStatusNotice]);

  const insightCutoff = insightsQuery.data?.to;
  const pushSearch = useCallback(
    (mutator: (next: URLSearchParams) => void) => {
      const next = new URLSearchParams(initialSearchString);
      mutator(next);
      next.delete('orderVersion');
      if (next.get('view')==='hot-v2') next.delete('offset');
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
      if (overview) {
        next.delete('platform');
        next.delete('sourceGroup');
        next.delete('tier');
        return;
      }
      if (nextScope === 'info') {
        next.delete('platform');
        if (next.get('view') === 'hot-v2') next.set('view', 'hot');
      } else {
        next.delete('sourceGroup');
        next.delete('tier');
        const cur = next.get('view');
        if (!cur || cur === 'digest' || cur === 'hot') next.set('view', 'hot-v2');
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
    (term:string,label:string,window?:{from:string;to:string}) => {
      pushSearch(next=>{
        const same=next.get('storyTerm')===term && (next.get('storyFrom')??'')===(window?.from??'')
          && (next.get('storyTo')??'')===(window?.to??'');
        // The chart is computed on the base channel, not the previously drilled list.
        stripDrilldownParams(next);
        if(same) return;
        next.set('storyTerm',term);
        next.set('storyTermLabel',label);
        if (next.get('view') === 'hot-v2' || next.get('view') === 'stream') next.set('view', 'latest');
        if(window){
          next.set('storyFrom',window.from);
          next.set('storyTo',window.to);
          next.set('storyBucketLabel',formatExactTime(window.from)+' – '+formatExactTime(window.to));
        }
      });
    },
    [pushSearch,stripDrilldownParams],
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
          if (next.get('view') === 'hot-v2' || next.get('view') === 'stream') next.set('view', 'latest');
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
          if (next.get('view') === 'hot-v2' || next.get('view') === 'stream') next.set('view', 'latest');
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
          if (next.get('view') === 'hot-v2' || next.get('view') === 'stream') next.set('view', 'latest');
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
        const current=annotations?.find(a=>a.content_id===contentId);
        await saveBookmark({ contentId,revision:current?.revision??0,favorite:!current?.favorite });
        setStatusNotice(current?.favorite ? t('Bookmark removed. Notes retained.','已取消收藏，笔记会保留。') :
          t('Bookmarked to Workspace.', '已收藏到我的研究。'));
      } catch (err) {
        setStatusNotice(err instanceof Error && err.message==='annotation_changed'
          ? t('Changed in another tab. Check the latest bookmark before trying again.','其他窗口已修改，核对最新收藏状态后再操作。') : formatApiError(err));
      }
    },
    [annotations,actor, onOpenAuth, saveBookmark, t, setStatusNotice],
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
  const heading = overview ? t('Feed overview','信息流总览')
    : v2Mode === 'stream' ? (scope === 'info' ? t('Recommended news','资讯推荐') : t('Recommended posts','社媒推荐'))
    : v2Mode === 'hot-v2' ? (scope === 'info' ? t('Popular web posts','资讯互动热榜') : t('Popular posts','社媒互动热榜'))
    : scope === 'social' ? (view === 'hot' ? t('Social coverage','社媒事件热榜') : t('Latest discussions','社媒精选'))
    : t(VIEW_META[view].titleEn, VIEW_META[view].titleZh);
  const subHeading = overview ? t('The overview covers all channels. Filters below apply only to the seven-day story list.',
      '全频道动态 · 筛选仅影响下方近 7 天的事件。')
    : v2Mode === 'hot-v2' ? t('Ranked by engagement, recency and source coverage across up to 300 eligible posts.',
      '从最多 300 条候选中，结合互动、发布时间和来源覆盖排序。')
    : v2Mode === 'stream' ? (actor ? t('Suggestions reflect your preferences and reading history.','按偏好和阅读记录推荐，自动跳过已读内容。')
      : t('Popular and recent items. Sign in to save preferences.','按热度和新鲜度推荐。登录后可保存个人偏好。'))
    : t(VIEW_META[view].subEn, VIEW_META[view].subZh);
  const viewOptions = scope === 'info' ? [
    ['latest',t('Latest','精选')],['hot',t('Coverage','事件热榜')],['digest',t('08:00 Digest','08:00 日报')],['stream',t('For you','推荐')],
  ] as const : [
    ['hot-v2',t('Engagement','互动热榜')],['stream',t('For you','推荐')],['latest',t('Latest','社媒精选')],
  ] as const;
  const countsLabel = t('New items by source · 48h before deduplication','近 48 小时新增收录 · 按来源计次，未去重');

  return (
    <div className="ds-page story-page">
      {!v2Mode && <EventSelection route={basePath} params={{
        view:overview?'overview':view, scope:channelScope, platform:socialPlatform,
        tier,sourceId,sourceGroup,language,storyTerm:drillTerm,topic:drillTopicLabel,
        drillTier,drillSourceId,drillGroup,drillLang,storyFrom:drillFrom,storyTo:drillTo,storyTopic:drillTopicId,
        includeTrends:baseFilters.includeTrends?.toString(),diverse:baseFilters.diverse?.toString(),
        from:drillFrom||pages[0]?.from,to:drillTo||pages[0]?.to,asOf:pages[0]?.to,
        date:view==='digest'?activeDate:null,window:null,mode:null,includeNews:null,
      }}/>}
      <PageHeader
        className="mb-[var(--space-after-title)] sm:flex-wrap"
        title={heading}
        description={subHeading}
        meta={
          <>
            {restricted && <span className="tag tag--line">{t('Authorized sources only','仅显示已授权来源')}</span>}
            {!v2Mode && !overview && pages[0] && (
              <span className="tag tag--line tabular-nums">
                {totalCount.toLocaleString()} {t('events', '个事件')}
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
          </>
        }
        actions={!v2Mode && <>
          {actor && <button className="ds-btn ds-btn--ghost" type="button"
            onClick={()=>onNavigate(feedPlanPath({storyView:view,sourceGroup,feedSelection:eventFilters}))}>
            <CalendarDays size={14}/>{t('Schedule digest','定期简报')}
          </button>}
          <button type="button" className="ds-btn ds-btn--ghost" disabled={!stories.length}
            onClick={() => listRef.current?.querySelector<HTMLButtonElement>('.story-title-btn')?.focus()}>
            <BookOpen size={13} />{t('Jump to stories', '跳到事件列表')}
          </button>
          <div className="seg" role="group" aria-label={t('Reading density', '阅读密度')}>
            <button
              type="button"
              className={density === 'comfortable' ? 'on' : ''}
              aria-pressed={density === 'comfortable'}
              onClick={() => setDensityMode('comfortable')}
            >
              {t('Comfortable', '舒适')}
            </button>
            <button
              type="button"
              className={density === 'compact' ? 'on' : ''}
              aria-pressed={density === 'compact'}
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
        </>}
      />

      {overview && <FeedOverview navigate={onNavigate} noNews={noNews} noSocial={noSocial} />}
      <section className="feed-filters" aria-label={t('Feed filters', '信息流筛选')}>
        <div className="story-toolbar">
          <div className={`seg feed-domains ${overview ? 'show' : ''}`} role="group" aria-label={t('Content domain', '内容板块')}>
            {!overview && <button type="button" onClick={() => onNavigate(basePath+'?view=overview')}>
              {t('Overview','总览')}
            </button>}
            <button type="button" aria-pressed={scope === 'info'} className={scope === 'info' ? 'on' : ''} onClick={() => setScope('info')}>
              {t('News','资讯')}
            </button>
            <button type="button" aria-pressed={scope === 'social'} className={scope === 'social' ? 'on' : ''} onClick={() => setScope('social')}>
              {t('Social','社媒')}
            </button>
            {!overview && <button type="button" onClick={() => onNavigate('/ai')}>{t('AI releases','AI 发布')}</button>}
          </div>
          {!overview && <nav className="seg ink feed-views" aria-label={t('Feed view','信息流视图')}>
            {viewOptions.map(([key,label]) => (
              <button key={key} type="button" aria-pressed={(v2Mode || view) === key}
                className={(v2Mode || view) === key ? 'on' : ''} onClick={() => setView(key)}>{label}</button>
            ))}
          </nav>}

          {!v2Mode && view === 'digest' && (
            <div className="feed-edition">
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
                <span>{t('Copy visible items', '复制已显示条目')}</span>
              </button>
            </div>
          )}

          <div className="feed-facets">
            <ListFilter size={16} aria-hidden="true" />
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
        </div>
        {(!v2Mode || scope === 'social') && !scopeUnavailable && <div className="feed-channel-filters">
          {publicSourcesQuery.isError ? <div className="feed-counts">
            {t('Source counts unavailable.','暂时无法核对来源收录数。')}
            <button type="button" className="auth-link" onClick={() => void publicSourcesQuery.refetch()}>{t('Retry','重试')}</button>
          </div> : publicSources.length > 0 && <div className="feed-counts">{countsLabel}</div>}
          {scope === 'info' ? (
            <div className="feed-groups-wrap">
            <select className="wb-input feed-group-select" aria-label={t('Choose news channel','选择资讯频道')}
              value={sourceGroup} onChange={e => setFilterParam('sourceGroup', e.target.value)}>
              <option value="">{t('All channels', '全部频道')}</option>
              {sourceGroup && !Object.hasOwn(SOURCE_GROUPS, sourceGroup) && <option>{sourceGroup}</option>}
              {Object.entries(SOURCE_GROUPS).map(([key, labels]) => <option key={key} value={key}>
                {labels[lang]}{infoGroupCounts[key] ? ' · '+infoGroupCounts[key] : ''}
              </option>)}
            </select>
            <nav className="story-channels feed-groups" aria-label={t('News channels','主题频道')}>
              <button
                type="button"
                aria-pressed={!sourceGroup}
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
                    aria-pressed={active}
                    onClick={() => setFilterParam('sourceGroup', active ? '' : key)}
                  >
                    <span>{SOURCE_GROUPS[key][lang]}</span>
                    {count > 0 && <em className="tabular-nums">{count}</em>}
                  </button>
                );
              })}
            </nav>
            </div>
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
        </div>}
      </section>

      {!scopeUnavailable && (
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
          overview={overview}
          density={density}
          activeDrilldown={activeDrilldown}
          onSelectTerm={toggleTermDrilldown}
          onSelectTopic={toggleTopicDrilldown}
          onSelectBucket={toggleBucketDrilldown}
          onSelectComposition={toggleCompositionDrilldown}
          onRetry={() => void insightsQuery.refetch()}
        />
      )}

      {v2Mode ? (
        <FeedV2View route={basePath}
          unavailableMessage={unavailableMessage}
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
              sourceId: card.source.id,
              publishedAt: card.publishedAt,
              thumbnail: null,
              platform: card.platform,
              excerpt: card.tldr,
            })
          }
        />
      ) : (
        <>
      <header className="feed-event-head">
        <div>
          <h2>{t('Stories', '事件列表')} · {channelScope === 'all' ? t('All platforms','跨平台') :
            scope === 'social' ? socialPlatform.toUpperCase() || t('Social','社媒') : activeGroupLabel || t('News','资讯')}
            {pages[0] && totalCount > 0 && <span className="feed-progress">
              {totalCount > 0 && <progress aria-label={t('Loaded events', '已加载事件')} value={stories.length} max={totalCount} />}
              {t(`Showing ${stories.length} of ${totalCount}`, `已加载 ${stories.length} / ${totalCount} 个事件`)}
            </span>}
          </h2>
          {pages[0] && <div className="feed-range"><CalendarDays size={14} aria-hidden="true" />
            <span>{t('Shanghai time', '上海时间')}</span>
            <span className="feed-dates">
              <time dateTime={drillFrom||pages[0].from}>{formatExactTime(drillFrom||pages[0].from)}</time>
              <time dateTime={drillTo||pages[0].to}>– {formatExactTime(drillTo||pages[0].to)}</time>
            </span>
          </div>}
          {actor && briefingPath && <p className="text-xs text-muted-foreground" style={{margin:'6px 0 0'}}>
            {t('Recheck all matching pages for this period. Schedules use a rolling window.',
              '本次按筛选重查，包含后续页。定期简报按新时段查找事件。')}
          </p>}
        </div>
        {actor && <button type="button" className="ds-btn ds-btn--brand"
          disabled={storiesQuery.isFetching || !briefingPath}
          onClick={() => briefingPath && onNavigate(briefingPath)}>
          <FileText size={13} />{t('Generate Briefing', '按当前条件生成简报')}
        </button>}
      </header>
      {hasDrilldown && (
        <div className="ci-drilldown-bar" role="status">
          <div style={{ display: 'inline-flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
            <strong>{t('List filters (charts retain their base sample)', '仅筛选列表，图表保留原范围')}</strong>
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

      {bookmarkStates.isError && <div role="alert" className="wb-alert">
        {t('Bookmark state unavailable.','暂时无法读取收藏状态。')}
        <button type="button" className="auth-link" onClick={()=>void bookmarkStates.refetch()}>{t('Retry','重试')}</button>
      </div>}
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
          <p>{unavailableMessage ?? (view === 'digest' ? t('No stories met these filters by 08:00 Shanghai time. Later arrivals are in Latest.',
            '上海时间 08:00 结算时没有符合筛选的事件。之后收录的内容可在精选中查看。') :
            t('No stories match the current filter.', '当前筛选条件下暂无事件报道。'))}</p>
          {scopeUnavailable && (scope === 'info' ? !noSocial : !noNews) && <button type="button" className="auth-link"
            onClick={() => setScope(scope === 'info' ? 'social' : 'info')}>
            {scope === 'info' ? t('Show social posts','查看社媒') : t('Show news','查看资讯')}
          </button>}
          {!scopeUnavailable && view !== 'latest' && <button type="button" className="ds-btn ds-btn--ghost"
            onClick={() => setView('latest')}>{t('Show latest','查看精选')}</button>}
          {hasDrilldown && <button type="button" className="auth-link"
            onClick={() => pushSearch(stripDrilldownParams)}>{t('Clear chart filters','清除图表筛选')}</button>}
        </div>
      ) : (
        <div className={`story-stream is-${density}`} ref={listRef}>
          {stories.map((story) => {
            const item = story.representative;
            const title = decodeHtmlEntities(item.title);
            const href = safeHttpUrl(item.url);
            const thumb = safeHttpUrl(item.thumbnail);
            const timestamp = item.publishedAt ?? item.discoveredAt;
            const showMicrocharts = story.sourceCount >= 2 || view === 'hot';
            const saved = Boolean(actor) && savedIds.has(item.id);

            const openDrawer = () => setReader(eventPreview(story, item.id, briefingPath));

            return (
              <article
                key={story.storyKey}
                className={`story-card${density === 'compact' ? ' is-compact' : ''}`}
                tabIndex={-1}
                data-content-id={item.id}
              >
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
                  {story.continuity && story.continuity.previousCount>0 && (
                    <button type="button" className="story-source-btn story-flag story-flag--mint" onClick={openDrawer}>
                      {t('Compare editions','对照上期')} · {story.continuity.previousCount} → {story.continuity.currentCount}
                    </button>
                  )}
                  {story.sourceCount >= 2 && (
                    <span className="story-flag story-flag--mint tabular-nums">
                      {story.sourceCount} {t('sources', '个来源跟进')}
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
                  <time dateTime={timestamp} title={formatExactTime(timestamp)}>
                    {item.publishedAt ? '' : t('Found ', '发现于 ')}
                    {formatRelativeTime(timestamp)}
                  </time>
                </div>

                <div className="story-body">
                  <div className="story-copy">
                    <h3 className="story-title">
                      <button type="button" className="story-title-btn" onClick={openDrawer}>
                        {title}
                      </button>
                    </h3>
                    {density === 'comfortable' && <FeedExcerpt className="story-excerpt" title={item.title} text={story.excerpt} />}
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

                <footer className="story-actions">
                  <button type="button" className="story-act-btn" onClick={openDrawer}>
                    <BookOpen size={13} />
                    <span>{t('Read', '阅读详情')}</span>
                  </button>
                  <button
                    type="button"
                    className={`story-act-btn ${saved ? 'is-saved' : ''}`}
                    disabled={isSavingBookmark || Boolean(actor && !annotations)}
                    aria-pressed={saved}
                    title={saved?t('Remove bookmark and keep notes','取消收藏并保留笔记'):undefined}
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
                </footer>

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
                              onClick={() => setReader(eventPreview(story, rel.id, briefingPath))}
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
          onSelectRelated={(rel) => reader.story && setReader(eventPreview(reader.story, rel.id, reader.briefingPath))}
          briefing={!reader.previousEdition && briefingPath && reader.briefingPath === briefingPath && !storiesQuery.isFetching
            ? {totalCount, open:() => onNavigate(briefingPath)} : undefined}
          onOpenFullDetail={onOpenContentDetail}
          onClose={() => setReader(null)}
        />
      )}
    </div>
  );
}
