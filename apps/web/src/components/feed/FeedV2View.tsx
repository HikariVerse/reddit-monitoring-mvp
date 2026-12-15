import { useEffect, useMemo, useRef, useState } from 'react';
import { useAssistantSelection } from '../../lib/assistantContext';
import { feedPlanPath } from '../../../../../packages/contracts/src/feed-scope';
import { FeedExcerpt } from './FeedExcerpt';
import { useUpsertReportDraftMutation } from '../../api/reports';
import type { ReportFeedSelection } from '../../../../../packages/contracts/src/reports';
import {
  Bookmark,
  Flame,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  ShieldOff,
  Sliders,
  Sparkles,
  ThumbsUp,
  VolumeX,
  X,
} from 'lucide-react';
import {
  formatApiError,
  useFeedHotQuery,
  useFeedPreferencesQuery,
  useFeedStreamQuery,
  useRecordFeedEventsMutation,
  useBookmarkMutation,
  useResetFeedPreferencesMutation,
  useUpdateFeedPreferencesMutation,
} from '../../api/hooks';
import type {
  Actor,
  ChannelScope,
  FeedCardDto,
  FeedEventType,
  FeedMode,
} from '../../contracts/api';
import { useI18n } from '../../i18n/translations';
import { formatRelativeTime, safeHttpUrl } from '../../lib/sourceLabels';

interface FeedV2ViewProps {
  unavailableMessage?: string;
  actor: Actor | null;
  modeView: 'stream' | 'hot-v2';
  channelScope: ChannelScope;
  params: URLSearchParams;
  filters: ReportFeedSelection;
  sourceGroup: string;
  onUpdate: (update: (next: URLSearchParams) => void) => void;
  route: string;
  onNavigate: (url: string, options?: {replace?:boolean}) => void;
  onOpenAuth: (tab?: 'login' | 'register', reason?: string) => void;
  onOpenDetail?: (card: FeedCardDto) => void;
}

const STREAM_MODES: Array<{ value: FeedMode; en: string; zh: string }> = [
  { value: 'foryou', en: 'For you', zh: '为你推荐' },
  { value: 'hot', en: 'Hot Signals', zh: '热门讨论' },
  { value: 'following', en: 'Following', zh: '关注主题' },
  { value: 'explore', en: 'Discover', zh: '发现新主题' },
];

const HOT_WINDOWS: Array<'6h' | '24h' | '48h' | '7d'> = ['6h', '24h', '48h', '7d'];

const VELOCITY_LABEL = {
  surging: { en: 'Surging', zh: '飙升' },
  rising: { en: 'Rising', zh: '升温' },
  steady: { en: 'Steady', zh: '平稳' },
} as const;

function SparklineSvg({ values }: { values: number[] }) {
  if (values.length < 2) {
    return <span style={{ fontSize: 11, color: 'var(--muted)' }}>—</span>;
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const w = 72;
  const h = 22;
  const pts = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * w;
      const y = h - ((v - min) / span) * (h - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-label="热度趋势线">
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={pts}
      />
    </svg>
  );
}

function FeedCardItem({
  card,
  rank,
  corroborationCount,
  sparkline,
  authenticated,
  onFeedback,
  bookmarkBusy,
  onOpenDetail,
  onRegisterVisible,
}: {
  card: FeedCardDto;
  rank?: number;
  corroborationCount?: number;
  sparkline?: number[];
  authenticated: boolean;
  bookmarkBusy:boolean;
  onFeedback: (card: FeedCardDto, eventType: FeedEventType) => void;
  onOpenDetail?: (card: FeedCardDto) => void;
  onRegisterVisible: (el: HTMLElement | null, id: string) => void;
}) {
  const { lang, t } = useI18n();
  const safeUrl = safeHttpUrl(card.url);
  const firstImage = card.media.find((m) => m.type === 'image' && safeHttpUrl(m.previewUrl || m.url));
  const firstImgUrl = firstImage ? safeHttpUrl(firstImage.previewUrl || firstImage.url) : null;
  const firstLinkDomain = card.media.find((m) => m.type === 'link' && m.domain)?.domain;

  return (
    <article
      ref={(el) => onRegisterVisible(el, card.id)}
      className={`wb-card feed-v2-card feed-v2-card--${card.cardLayout}`}
      data-card-id={card.id}
      data-layout={card.cardLayout}
    >
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {rank !== undefined && (
            <span className="tag tag--ink tabular-nums" style={{ fontWeight: 700 }}>
              #{rank}
            </span>
          )}
          <span className="tag tag--line">{card.platform.toUpperCase()}</span>
          <span className="tag tag--lilac">{card.reason.label}</span>
          {card.titleFromLink && <span className="tag">{t('Shared link', '分享链接')}</span>}
          {card.intentTag && <span className="tag">{card.intentTag}</span>}
          {card.source.community && <span className="tag">r/{card.source.community}</span>}
          {card.source.flair && <span className="tag">{card.source.flair}</span>}
          {corroborationCount !== undefined && corroborationCount > 1 && (
            <span className="tag tag--amber tabular-nums">
              {t(`${corroborationCount} sources`, `${corroborationCount} 源共振`)}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11.5, color: 'var(--muted)' }}>
          {sparkline && <SparklineSvg values={sparkline} />}
          <span className="tabular-nums" title={t('Normalized unified heat', '跨平台归一化热度')}>
            <Flame size={12} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 3 }} />
            {card.discussion.unifiedHeat.toFixed(1)} · {VELOCITY_LABEL[card.discussion.heatVelocity][lang]}
          </span>
          {(card.publishedAt || card.firstFetchedAt) && <time className="tabular-nums"
            dateTime={card.publishedAt || card.firstFetchedAt}
            title={new Date((card.publishedAt || card.firstFetchedAt)!).toLocaleString()}>
            {card.publishedAt?t('Published ','发布 '):t('First collected ','首次收录 ')}
            {formatRelativeTime((card.publishedAt || card.firstFetchedAt)!)}
          </time>}
        </div>
      </header>

      {card.cardLayout === 'quote_social' && card.author && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--ink-2)' }}>
          <span style={{ fontWeight: 600 }}>
            {card.author.displayName || `@${card.author.handle}`}
          </span>
          <span style={{ color: 'var(--muted)' }}>@{card.author.handle}</span>
          {card.author.verified && <span className="tag tag--ok">{t('Verified', '已认证')}</span>}
          {card.author.followersCount != null && (
            <span className="tabular-nums" style={{ color: 'var(--muted)' }}>
              {card.author.followersCount.toLocaleString()} {t('followers', '粉丝')}
            </span>
          )}
        </div>
      )}

      {card.cardLayout === 'hero_media' && firstImgUrl && (
        <div style={{ borderRadius: 6, overflow: 'hidden', maxHeight: 220, background: 'var(--paper)' }}>
          <img
            src={firstImgUrl}
            alt={card.headline}
            loading="lazy"
            style={{ width: '100%', maxHeight: 220, objectFit: 'cover', display: 'block' }}
          />
        </div>
      )}

      <div style={{ display: 'grid', gap: 6 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
          {onOpenDetail ? (
            <button
              type="button"
              onClick={() => {
                if (authenticated) onFeedback(card, 'open');
                onOpenDetail(card);
              }}
              className="story-title-btn"
            >
              {card.headline}
            </button>
          ) : (
            <strong className="story-title">{card.headline}</strong>
          )}
          {safeUrl && (
            <a
              href={safeUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => { if (authenticated) onFeedback(card, 'open'); }}
              className="ds-btn ds-btn--ghost"
              style={{ height: 26, fontSize: 11, whiteSpace: 'nowrap', flexShrink: 0 }}
            >
              {t('Source', '原文')}
            </a>
          )}
        </div>

        <FeedExcerpt title={card.headline} text={card.tldr} className="story-excerpt" />

        {card.cardLayout === 'link_preview' && firstLinkDomain && (
          <div className="tag tag--line" style={{ width: 'fit-content' }}>
            {firstLinkDomain}
          </div>
        )}
      </div>

      {card.topCommentsPreview.length > 0 && (
        <div className="feed-comments">
          {card.topCommentsPreview.map((c, idx) => (
            <div key={idx} style={{ fontSize: 12, lineHeight: 1.45, color: 'var(--ink-2)' }}>
              <strong style={{ color: 'var(--ink)' }}>{c.author}</strong>
              {c.score != null && (
                <span className="tabular-nums" style={{ color: 'var(--muted)', marginLeft: 6 }}>
                  +{c.score}
                </span>
              )}
              <span style={{ marginLeft: 6 }}>{c.text}</span>
            </div>
          ))}
        </div>
      )}

      <footer style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', flexWrap:'wrap', gap: 12, fontSize: 11.5, color: 'var(--muted)' }} className="tabular-nums">
          <span>{card.source.label}</span>
          {card.metricsFetchedAt && [card.discussion.score,card.discussion.comments,card.discussion.views,card.discussion.likes,card.discussion.reposts].some(n=>n!=null) &&
            <time dateTime={card.metricsFetchedAt} title={new Date(card.metricsFetchedAt).toLocaleString()}>
              {t('Metrics collected ','互动采集 ')}{formatRelativeTime(card.metricsFetchedAt)}
            </time>}
          {card.discussion.score != null && <span>{t('Score', '净分')}: {card.discussion.score}</span>}
          {card.discussion.comments != null && (
            <span>
              <MessageSquare size={11} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 3 }} />
              {card.discussion.comments}
            </span>
          )}
          {card.discussion.views != null && <span>{t('Views', '浏览')}: {card.discussion.views.toLocaleString()}</span>}
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`ds-btn ${card.viewerState.useful ? '' : 'ds-btn--ghost'}`}
            style={{ height: 26, padding: '0 8px', fontSize: 11 }}
            disabled={card.viewerState.useful}
            aria-pressed={card.viewerState.useful}
            onClick={() => onFeedback(card, 'useful')}
          >
            <ThumbsUp size={11} />
            <span>{t('Useful', '有用')}</span>
          </button>
          <button
            type="button"
            className={`ds-btn ${card.viewerState.bookmarked ? '' : 'ds-btn--ghost'}`}
            style={{ height: 26, padding: '0 8px', fontSize: 11 }}
            disabled={bookmarkBusy}
            title={card.viewerState.bookmarked?t('Remove bookmark and keep notes','取消收藏并保留笔记'):undefined}
            aria-pressed={card.viewerState.bookmarked}
            onClick={() => onFeedback(card, 'bookmark')}
          >
            <Bookmark size={11} />
            <span>{card.viewerState.bookmarked ? t('Saved', '已收藏') : t('Save', '收藏')}</span>
          </button>
          <button
            type="button"
            className="ds-btn ds-btn--ghost"
            style={{ height: 26, padding: '0 8px', fontSize: 11 }}
            onClick={() => onFeedback(card, 'dismiss')}
            title={t('Less like this', '减少此类推荐')}
          >
            <X size={11} />
            <span>{t('Dismiss', '不感兴趣')}</span>
          </button>
          <button
            type="button"
            className="ds-btn ds-btn--ghost"
            style={{ height: 26, padding: '0 8px', fontSize: 11 }}
            onClick={() => onFeedback(card, 'mute_source')}
            title={t('Mute this source', '静音此来源')}
          >
            <VolumeX size={11} />
            <span>{t('Mute source', '静音来源')}</span>
          </button>
          {card.author && (
            <button
              type="button"
              className="ds-btn ds-btn--ghost"
              style={{ height: 26, padding: '0 8px', fontSize: 11 }}
              onClick={() => onFeedback(card, 'mute_author')}
              title={t('Mute this author', '屏蔽作者')}
            >
              <ShieldOff size={11} />
              <span>{t('Mute author', '屏蔽作者')}</span>
            </button>
          )}
        </div>
      </footer>
    </article>
  );
}

export function FeedV2View({ route, actor, modeView, channelScope, params, filters, sourceGroup, onUpdate, onNavigate, onOpenAuth, onOpenDetail, unavailableMessage }: FeedV2ViewProps) {
  const { t } = useI18n();
  const authenticated = Boolean(actor && actor.clientKind === 'browser');

  const streamMode = STREAM_MODES.find(m => m.value === params.get('mode'))?.value ?? 'foryou';
  const hotWindow = HOT_WINDOWS.find(w => w === params.get('window')) ?? '48h';
  const hotOffset = Math.min(275, Math.max(0, Math.floor((Number(params.get('offset')) || 0) / 25) * 25));
  const choice = params.get('includeNews');
  const includeNews = choice === 'true' ? true : choice === 'false' ? false : undefined;
  const [excludeIds, setExcludeIds] = useState<string[]>([]);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [pendingRatio, setPendingRatio] = useState<number | null>(null);
  const [muteKeywordInput, setMuteKeywordInput] = useState('');
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const {platform: effectivePlatform, language, sourceId, tier} = filters;
  const listScope = {channelScope, platform: effectivePlatform, topic: sourceGroup || undefined, language, sourceId, tier};
  const draft = useUpsertReportDraftMutation();
  const change = (key: string, value: string) => {
    setExcludeIds([]);
    onUpdate(next => {
      next.delete('offset');
      if (key === 'platform') next.delete('sourceId');
      if (value) next.set(key, value);
      else next.delete(key);
    });
  };
  const streamQ = useFeedStreamQuery(
    {...listScope, mode: streamMode, includeNews, limit: 20, excludeIds: excludeIds.length ? excludeIds : undefined},
    modeView === 'stream',
  );
  const asOf = params.get('asOf') || undefined;
  const orderVersion = asOf ? params.get('orderVersion') || undefined : undefined;
  const hotQ = useFeedHotQuery(
    {...listScope, window: hotWindow, limit: 25, offset: hotOffset, asOf, orderVersion},
    modeView === 'hot-v2',
  );

  // Pin page one in browser history before navigating to another page or reader.
  useEffect(() => {
    if (modeView !== 'hot-v2' || orderVersion || hotQ.isFetching || !hotQ.isSuccess) return;
    const next = new URLSearchParams(params);
    next.set('asOf', hotQ.data.to);
    next.set('orderVersion', hotQ.data.orderVersion);
    onNavigate(route+'?'+next, {replace:true});
  }, [modeView, orderVersion, hotQ.isFetching, hotQ.isSuccess, hotQ.data, params, onNavigate, route]);
  const goToPage = (offset:number) => {
    if (!hotQ.data) return;
    const next = new URLSearchParams(params);
    next.set('asOf', hotQ.data.to);
    next.set('orderVersion', hotQ.data.orderVersion);
    if(offset) next.set('offset', String(offset)); else next.delete('offset');
    onNavigate(route+'?'+next);
  };
  const refresh = () => {
    if(modeView === 'hot-v2' && (asOf || hotOffset)) {
      const next = new URLSearchParams(params);
      for (const key of ['asOf','orderVersion','offset']) next.delete(key);
      onNavigate(route+'?'+next,{replace:true});
    } else void active.refetch();
  };

  const prefsQ = useFeedPreferencesQuery(authenticated);
  const updatePrefsMut = useUpdateFeedPreferencesMutation();
  const resetPrefsMut = useResetFeedPreferencesMutation();
  const bookmark=useBookmarkMutation();
  const recordEventMut = useRecordFeedEventsMutation();

  // Report true viewport impressions only after a card intersects >= 60% for >= 500ms.
  const observedEls = useRef<Map<string, HTMLElement>>(new Map());
  const reportedIds = useRef<Set<string>>(new Set());
  const pendingTimers = useRef<Map<string, number>>(new Map());
  const pendingEvents = useRef<Array<{ contentId: string; eventType: FeedEventType; dwellMs?: number }>>([]);
  const recordMutRef = useRef(recordEventMut.mutate);
  useEffect(() => {
    recordMutRef.current = recordEventMut.mutate;
  }, [recordEventMut.mutate]);

  useEffect(() => {
    if (!authenticated) return;
    const queue = pendingEvents.current;
    const flush = recordMutRef.current;
    const flushTimer = window.setInterval(() => {
      if (!queue.length) return;
      flush(queue.splice(0, 50));
    }, 2000);
    return () => {
      window.clearInterval(flushTimer);
      if (queue.length) {
        flush(queue.splice(0, 50));
      }
    };
  }, [authenticated]);

  useEffect(() => {
    if (!authenticated || typeof IntersectionObserver === 'undefined') return;
    const timers = pendingTimers.current;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = (entry.target as HTMLElement).dataset.cardId;
          if (!id || reportedIds.current.has(id)) continue;
          if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
            if (!timers.has(id)) {
              const handle = window.setTimeout(() => {
                timers.delete(id);
                if (!reportedIds.current.has(id)) {
                  reportedIds.current.add(id);
                  pendingEvents.current.push({ contentId: id, eventType: 'impression', dwellMs: 600 });
                }
              }, 500);
              timers.set(id, handle);
            }
          } else {
            const existing = timers.get(id);
            if (existing !== undefined) {
              window.clearTimeout(existing);
              timers.delete(id);
            }
          }
        }
      },
      { threshold: [0.6] },
    );
    for (const el of observedEls.current.values()) observer.observe(el);
    return () => {
      observer.disconnect();
      for (const h of timers.values()) window.clearTimeout(h);
      timers.clear();
    };
  }, [authenticated, modeView, streamQ.data, hotQ.data]);

  const registerVisibleEl = (el: HTMLElement | null, id: string) => {
    if (el) observedEls.current.set(id, el);
    else observedEls.current.delete(id);
  };

  const handleFeedback = (card: FeedCardDto, eventType: FeedEventType) => {
    if (!authenticated) {
      onOpenAuth('login', t('Sign in to save feedback and customize your feed.', '登录后即可收藏、屏蔽来源或调节破茧探索比例。'));
      return;
    }
    setActionMsg(null);
    if(eventType==='bookmark'){
      const favorite=!card.viewerState.bookmarked;
      bookmark.mutate({contentId:card.id,revision:card.viewerState.revision??0,favorite,sourceId:card.source.id},{
        onSuccess:()=>setActionMsg(favorite?t('Bookmark saved.','已收藏到我的研究。'):t('Bookmark removed. Notes retained.','已取消收藏，笔记会保留。')),
        onError:()=>setActionMsg(t('Not saved. Check the latest bookmark and your access.','未保存，请核对最新收藏状态和资料权限。')),
      });
      return;
    }
    recordEventMut.mutate(
      [{ contentId: card.id, eventType, meta:{sourceId:card.source.id} }],
      {
        onSuccess: () => {
          if (eventType === 'useful') setActionMsg(t('Marked as useful.', '已记录这条内容有用。'));
          if (eventType === 'dismiss') setActionMsg(t('Dismissed card and updated affinity.', '已标记不感兴趣并调整推荐权重。'));
          if (eventType === 'mute_source') setActionMsg(t(`Muted ${card.source.label}.`, `已静音来源 ${card.source.label}。`));
          if (eventType === 'mute_author') setActionMsg(t(`Muted author @${card.author?.handle ?? ''}.`, `已屏蔽作者 @${card.author?.handle ?? ''}。`));
        },
        onError: (err) => setActionMsg(formatApiError(err)),
      },
    );
  };

  const prefs = prefsQ.data;
  const explorePct = Math.round((prefs?.exploreRatio ?? streamQ.data?.meta.exploreRatio ?? 0.2) * 100);
  const items = useMemo(() => streamQ.data?.items ?? [], [streamQ.data?.items]);
  const hotItems = useMemo(() => hotQ.data?.items ?? [], [hotQ.data?.items]);
  const defaultNews = !prefs || prefs.newsByChannel ? channelScope === 'info' : prefs.includeNewsLane;
  const effectiveIncludeNews = includeNews ?? streamQ.data?.includeNews ?? defaultNews;
  const savedRatio = Math.round((prefs?.exploreRatio ?? 0.2) * 100);
  const saveRatio = () => {
    if (pendingRatio == null || updatePrefsMut.isPending) return;
    const ratio = pendingRatio;
    if (savedRatio === ratio) setPendingRatio(null);
    else updatePrefsMut.mutate({exploreRatio:ratio / 100}, {onSettled: () => setPendingRatio(null)});
  };
  const active = modeView === 'stream' ? streamQ : hotQ;
  const pageIds = modeView === 'stream' ? items.map(card => card.id) : hotItems.map(r => r.card.id);
  useAssistantSelection(route, {
    feedIds:active.isSuccess?pageIds.slice(0,6).join(','):null,offset:modeView==='hot-v2'?String(hotOffset):null,
    orderVersion:modeView==='hot-v2'?hotQ.data?.orderVersion:null,
    view:modeView, scope:channelScope, platform:effectivePlatform, language, sourceId, tier, sourceGroup,
    mode:modeView==='stream'?streamMode:null, includeNews:modeView==='stream'?String(effectiveIncludeNews):null,
    window:modeView==='hot-v2'?hotWindow:null, asOf:active.data?.to, from:active.data?.from, to:active.data?.to,
    storyTerm:null, topic:null, date:null,
  });
  const brief = () => {
    if (!pageIds.length || !active.data?.to || draft.isPending) return;
    const feedSelection: ReportFeedSelection = {
      ...filters, channelScope, asOf: active.data.to,
      cards: modeView === 'stream'
        ? {kind: 'stream', mode: streamMode, includeNews: effectiveIncludeNews, ids: pageIds}
        : {kind: 'hot-v2', window: hotWindow, ids: pageIds},
    };
    const label = (channelScope === 'info' ? '资讯' : '社媒') + (modeView === 'stream' ? '推荐' : '互动热榜');
    draft.mutate({
      template: 'industry', title: label + '简报 · ' + active.data.to.slice(0, 10),
      input: {topic: '', sourceGroup, storyView: 'latest', feedSelection, skipLlm: true, detailLevel: 'compact'},
      plan: {primarySource: 'stories'},
      sections: ['executive_summary', 'scope_overview', 'industry_events', 'business_actions', 'sources_appendix'],
    }, {
      onSuccess: ({draft}) => onNavigate('/reports/new?from=feed&template=industry&draftId=' + encodeURIComponent(draft.id)),
      onError: err => setActionMsg(formatApiError(err)),
    });
  };

  return (
    <div className="feed-v2-view">
      <div className="wb-card" style={{ padding: 14, display: 'grid', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          {modeView === 'stream' ? (
            <div className="seg" role="group" aria-label={t('Feed stream mode', '信息流混合模式')}>
              {STREAM_MODES.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  className={streamMode === m.value ? 'on' : ''}
                  onClick={() => { change('mode', m.value); }}
                >
                  {t(m.en, m.zh)}
                </button>
              ))}
            </div>
          ) : (
            <div className="seg" role="group" aria-label={t('Hot leaderboard window', '热榜时间窗')}>
              {HOT_WINDOWS.map((w) => (
                <button
                  key={w}
                  type="button"
                  className={hotWindow === w ? 'on' : ''}
                  onClick={() => { change('window', w); }}
                >
                  {w}
                </button>
              ))}
            </div>
          )}

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {channelScope !== 'info' && (
              <select
                className="wb-select"
                aria-label={t('Platform filter', '平台筛选')}
                value={effectivePlatform ?? ''}
                onChange={(e) => { change('platform', e.target.value); }}
                style={{ minWidth: 110 }}
              >
                <option value="">{channelScope === 'social' ? t('All social platforms', '全部社媒') : t('All platforms', '全平台')}</option>
                <option value="reddit">Reddit</option>
                <option value="x">X</option>
                <option value="bluesky">Bluesky</option>
                {channelScope === 'all' && <option value="web">Web / Feed</option>}
              </select>
            )}

            {modeView === 'stream' && (
              <>
                <label style={{display:'inline-flex', alignItems:'center', gap:5, fontSize:13}}>
                  <input type="checkbox" checked={effectiveIncludeNews} onChange={e => change('includeNews', String(e.target.checked))} />
                  {t('Include news', '包含新闻稿')}
                </label>
                {includeNews !== undefined && <button type="button" className="auth-link"
                  onClick={() => change('includeNews','')}>{t('Follow preference', '恢复默认')}</button>}
                <button
                  type="button"
                  className={`ds-btn ${prefsOpen ? '' : 'ds-btn--ghost'}`}
                  onClick={() => {
                    if (!authenticated) {
                      onOpenAuth('login', t('Sign in to tune explore ratio and mute rules.', '登录后可调节探索占比与静音偏好。'));
                      return;
                    }
                    setPrefsOpen((v) => !v);
                  }}
                >
                  <Sliders size={13} />
                  <span>{t(`Explore ${explorePct}%`, `推荐偏好 · 探索 ${explorePct}%`)}</span>
                </button>
              </>
            )}

            {authenticated && <button type="button" className="ds-btn ds-btn--ghost"
              onClick={()=>onNavigate(feedPlanPath({
                storyView:'latest',sourceGroup,feedSelection:{...filters,channelScope,
                  cards:modeView==='stream'?{kind:'stream',mode:streamMode,ids:[]}:{kind:'hot-v2',window:hotWindow,ids:[]}},
              }))}>{t('Schedule digest','定期简报')}</button>}
            {authenticated && <button type="button" className="ds-btn ds-btn--brand"
              disabled={active.isFetching || active.isError || !active.data?.to || !pageIds.length || draft.isPending}
              title={t('Save the current page to your drafts and review its scope.', '把本页条目保存为个人草稿，核对范围后再生成。')}
              onClick={brief}>
              {draft.isPending ? t('Saving…','保存中…') : t(`Brief this page (${pageIds.length})`, `按本页生成简报（${pageIds.length}）`)}
            </button>}
            <button
              type="button"
              className="ds-btn ds-btn--ghost"
              disabled={active.isFetching}
              onClick={refresh}
            >
              <RefreshCw size={13} />
              <span>{t('Refresh', '刷新')}</span>
            </button>
          </div>
        </div>

        {authenticated && pageIds.length>0 && <p className="m-0 text-xs text-muted-foreground">
          {t('A one-time report keeps this page in order. A schedule looks up new events each time.',
            '按本页生成会保留当前条目和顺序。定期简报每次按条件重新查找事件。')}
        </p>}
        {modeView === 'stream' && streamQ.data && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', fontSize: 11.5, color: 'var(--muted)' }}>
            <span className="tag tag--line tabular-nums">
              {t(`Candidates: ${streamQ.data.meta.candidateCount}`, `${streamMode === 'explore' ? 120 : 72} 小时内候选 ${streamQ.data.meta.candidateCount} 条`)}
            </span>
            <span className="tag tag--line tabular-nums">
              {t(`Unseen: ${streamQ.data.meta.unseenRemaining}`, `本轮剩余 ${streamQ.data.meta.unseenRemaining} 条`)}
            </span>
            {Object.entries(streamQ.data.meta.channelMix).map(([k, v]) => (
              <span key={k} className="tag tabular-nums">{t(k, ({affinity:'兴趣相近', following:'已关注', hot:'热门', explore:'探索', rising:'升温'} as Record<string,string>)[k] ?? k)} {v}</span>
            ))}
          </div>
        )}

        {modeView === 'hot-v2' && hotQ.data && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: 11.5, color: 'var(--muted)' }} className="tabular-nums">
            <span className="tag tag--line">
              {t(`Total ranked: ${hotQ.data.totalCount}`, `参与排序 ${hotQ.data.totalCount} 条`)}
            </span>
            {hotQ.data.candidateLimitReached && <strong className="feed-capped">
              {t('Over 300 matches. Only the top 300 candidates are ranked.','超过 300 条，已截取前 300 个候选排序。')}</strong>}
            <span>{t('Local window', '统计窗（本地）')} {new Date(hotQ.data.from).toLocaleString()} – {new Date(hotQ.data.to).toLocaleString()}</span>
            <span>{t('Rank stays fixed as you page. Engagement counts and comments can update.', '翻页时名次固定，互动数和评论可能更新。')}</span>
          </div>
        )}

        {prefsOpen && prefsQ.isError && <div role="alert" className="wb-alert wb-alert--error">{formatApiError(prefsQ.error)}</div>}
        {prefsOpen && resetPrefsMut.isError && <div role="alert" className="wb-alert wb-alert--error">{formatApiError(resetPrefsMut.error)}</div>}
        {prefsOpen && updatePrefsMut.isError && <div role="alert" className="wb-alert wb-alert--error">{formatApiError(updatePrefsMut.error)}</div>}
        {prefsOpen && authenticated && prefs && (
          <div style={{ borderTop: '1px solid var(--line)', paddingTop: 10, display: 'grid', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <label style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10, fontSize: 12.5 }}>
                <Sparkles size={13} />
                <span>{t('Explore new topics', '探索新主题的比例')}</span>
                <input
                  type="range" min={0} max={50} step={5} value={pendingRatio ?? savedRatio}
                  aria-valuetext={(pendingRatio ?? savedRatio) + '%'}
                  onChange={e => setPendingRatio(Number(e.target.value))}
                  onPointerUp={saveRatio} onKeyUp={saveRatio} onBlur={saveRatio}
                  onPointerCancel={() => setPendingRatio(null)}
                  disabled={updatePrefsMut.isPending}
                />
                <strong className="tabular-nums">{pendingRatio ?? savedRatio}%</strong>
              </label>
              <label style={{display:'inline-flex', alignItems:'center', gap:6, fontSize:13, flexWrap:'wrap'}}>
                {t('News in recommendations', '推荐中的新闻稿')}
                <select className="wb-select"
                  value={prefs.newsByChannel ? 'channel' : prefs.includeNewsLane ? 'include' : 'exclude'}
                  disabled={updatePrefsMut.isPending}
                  onChange={e => updatePrefsMut.mutate(e.target.value === 'channel'
                    ? {newsByChannel:true} : {includeNewsLane:e.target.value === 'include'}, {onSuccess:() => {
                    if (includeNews !== undefined) change('includeNews','');
                    setActionMsg(t('News preference saved.', '已保存新闻偏好。'));
                  }})}>
                  <option value="channel">{t('News channel only', '跟随频道（仅资讯包含）')}</option>
                  <option value="include">{t('Always include', '始终包含')}</option>
                  <option value="exclude">{t('Always exclude', '始终排除')}</option>
                </select>
              </label>
              <button
                type="button"
                className="ds-btn ds-btn--ghost"
                disabled={resetPrefsMut.isPending}
                onClick={() => resetPrefsMut.mutate(undefined, {
                  onSuccess: () => {
                    reportedIds.current.clear();
                    setExcludeIds([]);
                    setActionMsg(t('Interest affinity and seen history reset.', '已重置个人兴趣画像与已读记录。'));
                  },
                })}
              >
                <RotateCcw size={12} />
                <span>{t('Reset Interest Profile', '重置兴趣画像')}</span>
              </button>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <input
                type="text"
                className="wb-input"
                style={{ maxWidth: 220 }}
                value={muteKeywordInput}
                onChange={(e) => setMuteKeywordInput(e.target.value)}
                placeholder={t('Mute keyword (e.g. airdrop)', '屏蔽关键词')}
              />
              <button
                type="button"
                className="ds-btn ds-btn--ghost"
                disabled={!muteKeywordInput.trim() || updatePrefsMut.isPending}
                onClick={() => {
                  const nextKw = muteKeywordInput.trim().toLowerCase();
                  if (!nextKw) return;
                  const merged = [...new Set([...prefs.mutedKeywords, nextKw])];
                  updatePrefsMut.mutate({ mutedKeywords: merged }, { onSuccess: () => setMuteKeywordInput('') });
                }}
              >
                {t('Add muted keyword', '添加静音词')}
              </button>

              {prefs.mutedKeywords.map((kw) => (
                <button
                  key={kw}
                  type="button"
                  className="tag tag--line"
                  onClick={() => updatePrefsMut.mutate({ mutedKeywords: prefs.mutedKeywords.filter((x) => x !== kw) })}
                  title={t('Click to remove', '点击取消静音')}
                >
                  {kw} ×
                </button>
              ))}
              {prefs.mutedSources.length > 0 && (
                <button
                  type="button"
                  className="tag tag--amber"
                  onClick={() => updatePrefsMut.mutate({ mutedSources: [] })}
                >
                  {t(`Clear ${prefs.mutedSources.length} muted sources ×`, `清空 ${prefs.mutedSources.length} 个静音源 ×`)}
                </button>
              )}
              {prefs.mutedAuthors.length > 0 && (
                <button
                  type="button"
                  className="tag tag--amber"
                  onClick={() => updatePrefsMut.mutate({ mutedAuthors: [] })}
                >
                  {t(`Clear ${prefs.mutedAuthors.length} muted authors ×`, `清空 ${prefs.mutedAuthors.length} 位屏蔽作者 ×`)}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {actionMsg && (
        <div className="wb-alert wb-alert--info" role="status">
          <span>{actionMsg}</span>
        </div>
      )}

      {modeView === 'stream' ? (
        <>
          {streamQ.isError && <div className="wb-alert wb-alert--error">{formatApiError(streamQ.error)}</div>}
          {streamQ.isPending && <div className="wb-card" style={{ padding: 20 }}>{t('Loading multi-pool feed stream…', '正在加载推荐…')}</div>}
          {streamQ.isSuccess && items.length === 0 && (
            <div className="wb-card" style={{ padding: 28, textAlign: 'center', color: 'var(--muted)' }}>
              {unavailableMessage ?? t('No matching cards remain in the active stream pool.', '当前筛选下没有更多未读推荐。可查看精选列表，或更换平台。')}
              {!unavailableMessage && <button type="button" className="auth-link" onClick={() => change('view','latest')}>{t('See latest', '查看精选')}</button>}
              {!unavailableMessage && !effectiveIncludeNews && <button type="button" className="auth-link" onClick={() => change('includeNews','true')}>{t('Include news', '包含新闻稿')}</button>}
            </div>
          )}
          <div className="feed-v2-list">
            {items.map((card) => (
              <FeedCardItem
                key={card.id}
                card={card}
                authenticated={authenticated}
                bookmarkBusy={bookmark.isPending}
                onFeedback={handleFeedback}
                onOpenDetail={onOpenDetail}
                onRegisterVisible={registerVisibleEl}
              />
            ))}
          </div>
          {streamQ.data && items.length > 0 && streamQ.data.meta.unseenRemaining > 0 && (
            <div style={{ display: 'flex', justifyContent: 'center' }}>
              <button
                type="button"
                className="ds-btn"
                onClick={() => {
                  const nextExcludes = [...new Set([...excludeIds, ...items.map((c) => c.id)])].slice(-120);
                  setExcludeIds(nextExcludes);
                }}
              >
                {t('Next deduplicated batch', '加载下一批去重内容')}
              </button>
            </div>
          )}
        </>
      ) : (
        <>
          {hotQ.isError && <div role="alert" className="wb-alert wb-alert--error">
            {hotQ.error.message==='feed_order_changed'
              ? t('The pinned ranking changed or expired. Refresh to restart on page one.', '排名已变化或原快照不可用。请刷新并从第一页继续。')
              : formatApiError(hotQ.error)}
            <button className="auth-link" onClick={refresh}>{t('Start over','重新加载首页')}</button>
          </div>}
          {hotQ.isPending && <div className="wb-card" style={{ padding: 20 }}>{t('Loading cross-platform hot board…', '正在加载跨平台热榜…')}</div>}
          {hotQ.isSuccess && hotItems.length === 0 && (
            <div className="wb-card" style={{ padding: 28, textAlign: 'center', color: 'var(--muted)' }}>
              {unavailableMessage ?? t('No items observed in the selected hot window.', '所选时间窗内尚无满足条件的热榜条目。')}
            </div>
          )}
          <div className="feed-v2-list">
            {hotQ.isSuccess && hotItems.map((entry) => (
              <FeedCardItem
                key={entry.card.id}
                card={entry.card}
                rank={entry.rank}
                corroborationCount={entry.corroborationCount}
                sparkline={entry.sparkline}
                authenticated={authenticated}
                bookmarkBusy={bookmark.isPending}
                onFeedback={handleFeedback}
                onOpenDetail={onOpenDetail}
                onRegisterVisible={registerVisibleEl}
              />
            ))}
          </div>
          {hotQ.isSuccess && (hotOffset > 0 || hotQ.data.nextOffset !== null) && (
            <div style={{ display: 'flex', justifyContent: 'center', gap: 10 }}>
              <button
                type="button"
                className="ds-btn ds-btn--ghost"
                disabled={hotOffset === 0}
                onClick={() => goToPage(Math.max(0, hotOffset - 25))}
              >
                {t('Prev page', '上一页')}
              </button>
              <span className="tag tag--line" aria-live="polite">{1+hotOffset/25} / {Math.max(1,Math.ceil(hotQ.data.totalCount/25))}</span>
              <button
                type="button"
                className="ds-btn"
                disabled={hotQ.data.nextOffset === null}
                onClick={() => {
                  if (hotQ.data?.nextOffset != null) goToPage(hotQ.data.nextOffset);
                }}
              >
                {t('Next page', '下一页')}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
