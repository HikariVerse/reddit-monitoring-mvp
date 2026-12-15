import { FeedExcerpt } from '../feed/FeedExcerpt';
import { useState } from 'react';
import { ArrowRight, ArrowUpRight, Bookmark, Layers, Sparkles } from 'lucide-react';
import type { StoryItem } from '../../contracts/api';
import { useI18n } from '../../i18n/translations';
import {
  type FeaturedSelection,
  formatStoryTimeInfo,
  formatTrendSummary,
} from '../../lib/homeFeedPresentation';
import {
  decodeHtmlEntities,
  formatExactTime,
  formatRelativeTime,
  safeHttpUrl,
} from '../../lib/sourceLabels';

interface FeaturedSignalProps {
  selection: FeaturedSelection | null;
  loading: boolean;
  error: string | null;
  isSaved: boolean;
  savingBookmark: boolean;
  onOpenReader: (story: StoryItem) => void;
  onBookmark: (contentId: string) => void;
  onRetry: () => void;
}

const REASON_LABELS = {
  multi_source_momentum: { zh: '多来源报道', en: 'Multi-Source Focus' },
  recent_firsthand: { zh: '近期一手动态', en: 'Firsthand Update' },
  recent_focus: { zh: '近期动态', en: 'Recent Signal' },
} as const;

export function FeaturedSignal({
  selection,
  loading,
  error,
  isSaved,
  savingBookmark,
  onOpenReader,
  onBookmark,
  onRetry,
}: FeaturedSignalProps) {
  const { lang, t } = useI18n();
  const [imgFailedKey, setImgFailedKey] = useState<string | null>(null);

  if (loading) {
    return (
      <div className="sh-featured sh-featured--skeleton" aria-busy="true">
        <div className="sh-skel-line sh-skel-line--short" />
        <div className="sh-skel-line sh-skel-line--title" />
        <div className="sh-skel-line sh-skel-line--title-2" />
        <div className="sh-skel-line sh-skel-line--body" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="sh-featured sh-featured--compact" role="alert">
        <p className="sh-featured-status">{error}</p>
        <button type="button" className="sh-btn-accent" onClick={onRetry}>
          {t('Retry loading signal', '重新加载焦点')}
        </button>
      </div>
    );
  }

  if (!selection) {
    return (
      <div className="sh-featured sh-featured--compact">
        <span className="sh-featured-kicker">
          <Sparkles size={12} aria-hidden="true" />
          <span>{t('Signal Window Empty', '当前窗口暂无焦点')}</span>
        </span>
        <p className="sh-featured-status">
          {t(
            'No stories are available in the current stored sample window. Try searching the full archive or switching channels.',
            '当前已存样本窗口内暂无可展示的焦点报道。可以通过上方搜索检索历史归档或切换频道查看。',
          )}
        </p>
      </div>
    );
  }

  const { story, reasonKey, hotRank, template } = selection;
  const rep = story.representative;
  const title = decodeHtmlEntities(rep.title);
  const excerpt = decodeHtmlEntities(story.excerpt);
  const href = safeHttpUrl(rep.url);
  const thumbUrl = safeHttpUrl(rep.thumbnail);
  const effectiveTemplate =
    template === 'media' && thumbUrl && imgFailedKey !== story.storyKey
      ? 'media'
      : template === 'data'
        ? 'data'
        : 'editorial';
  const timeInfo = formatStoryTimeInfo(rep);
  const relatedLabels = Array.from(
    new Set(
      story.related
        .map((r) => r.sourceLabel)
        .filter((label) => label && label !== rep.sourceLabel),
    ),
  ).slice(0, 2);


  return (
    <article className={`sh-featured sh-featured--${effectiveTemplate}`} aria-label={t('Featured signal', '焦点信号')}>
      <div className="sh-featured-body">
        <div className="sh-featured-badges">
          <span className="sh-featured-kicker">{REASON_LABELS[reasonKey][lang]}</span>
          <span className="sh-featured-tier">{t(`${story.sourceCount} source${story.sourceCount === 1 ? '' : 's'}`, `${story.sourceCount} 个来源`)}</span>
          {hotRank !== null && (
            <span className="sh-featured-rank tabular-nums">
              {t(`48h Heat #${hotRank}`, `48 小时热度第 ${hotRank} 名`)}
            </span>
          )}
        </div>

        <h2 className="sh-featured-title">
          <button
            type="button"
            className="sh-featured-title-btn"
            onClick={() => onOpenReader(story)}
          >
            {title}
          </button>
        </h2>

        <FeedExcerpt title={title} text={excerpt} className="sh-featured-excerpt" />

        <div className="sh-featured-meta">
          <span className="sh-featured-source">{rep.sourceLabel}</span>
          {relatedLabels.map((label) => (
            <span key={label} className="sh-featured-source sh-featured-source--secondary">
              {label}
            </span>
          ))}
          {story.relatedCount > 0 && (
            <span className="sh-featured-count">
              <Layers size={12} aria-hidden="true" />
              <span>{t(`${story.relatedCount} related items`, `另有 ${story.relatedCount} 条相关内容`)}</span>
            </span>
          )}
          <time
            className="sh-featured-time"
            dateTime={timeInfo.iso}
            title={formatExactTime(timeInfo.iso)}
          >
            {timeInfo.isFallback
              ? t(`Indexed ${formatRelativeTime(timeInfo.iso)}`, `收录于 ${formatRelativeTime(timeInfo.iso)}`)
              : formatRelativeTime(timeInfo.iso)}
          </time>
        </div>

        {story.sourceCount === 1 && hotRank !== null && (
          <p className="sh-featured-context">
            {t('Only one source in this sample. Check the original before drawing conclusions.',
              '当前样本只有一个来源，建议查看原文后再引用。')}
          </p>
        )}

        <div className="sh-featured-actions">
          <button
            type="button"
            className="sh-btn-accent"
            onClick={() => onOpenReader(story)}
          >
            <span>{t('Story details', '阅读详情')}</span>
            <ArrowRight size={14} aria-hidden="true" />
          </button>

          {href && (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="sh-btn-dark-ghost"
            >
              <span>{t('Original', '原文')}</span>
              <ArrowUpRight size={13} aria-hidden="true" />
            </a>
          )}

          <button
            type="button"
            className="sh-btn-dark-ghost"
            disabled={savingBookmark}
            aria-pressed={isSaved}
            title={isSaved?t('Remove bookmark and keep notes','取消收藏并保留笔记'):undefined}
            onClick={() => onBookmark(rep.id)}
          >
            <Bookmark size={13} fill={isSaved ? 'currentColor' : 'none'} aria-hidden="true" />
            <span>{isSaved ? t('Saved', '已收藏') : t('Save', '收藏')}</span>
          </button>
        </div>
      </div>

      {effectiveTemplate !== 'editorial' && <div className="sh-featured-visual">
        {effectiveTemplate === 'media' && thumbUrl ? (
          <figure className="sh-featured-media">
            <img
              src={thumbUrl}
              alt=""
              loading="eager"
              referrerPolicy="no-referrer"
              onError={() => setImgFailedKey(story.storyKey)}
            />
          </figure>
        ) : effectiveTemplate === 'data' ? (
          <HeatDistribution key={story.storyKey} story={story} />
        ) : null}
      </div>}
    </article>
  );
}

function HeatDistribution({ story }: { story: StoryItem }) {
  const { t, lang } = useI18n();
  const bins = story.sparkline48h;
  const peak = Math.max(...bins);
  const [index, setIndex] = useState(() => bins.lastIndexOf(peak));
  const trend = formatTrendSummary(story, lang);
  const windowLabel = (i: number) => {
    const end = (bins.length - i - 1) * 6;
    return end === 0 ? t('Last 6h', '最近 6 小时') : t(`${end}–${end + 6}h ago`, `${end}–${end + 6} 小时前`);
  };

  return (
    <div className="sh-featured-chart-box tabular-nums">
      <div className="sh-featured-chart-hd">
        <span>{t('48h heat', '48 小时热度')}</span>
        <strong>{story.heat48h.toFixed(1)}</strong>
      </div>
      <div className="sh-featured-chart-ft">
        <span>{t('Comparable sources vs 6h ago', '可比来源较 6 小时前')}</span>
        <span className={`sh-trend-pill sh-trend-pill--${trend.tone}`}>{trend.label}</span>
      </div>
      <div className="sh-heat-bins" role="radiogroup" aria-label={t('Coverage by 6h period', '每 6 小时的加权报道分布')}>
        {bins.map((value, i) => (
          <label key={i}>
            <input type="radio" name="featured-coverage" checked={i === index}
              aria-label={windowLabel(i) + ' · ' + value.toFixed(2)}
              onChange={() => setIndex(i)} />
            <span style={{height: Math.max(2, Math.round(54 * value / (peak || 1)))}} />
          </label>
        ))}
      </div>
      <div className="sh-featured-chart-ft" aria-live="polite">
        <span>{windowLabel(index)}</span>
        <span>{t('Weight', '分时权重')} {bins[index]?.toFixed(2)}</span>
      </div>
      <details>
        <summary>{t('How to read this chart', '怎么看这张图？')}</summary>
        {t('Select a bar to see coverage weighted by source in a six-hour period. Heat counts each source once across 48 hours and fades with time, even without new coverage.',
          '点选柱形查看每 6 小时的报道权重。48 小时热度按来源去重，时间越久权重越低。即使没有新报道，热度也会下降。')}
      </details>
    </div>
  );
}
