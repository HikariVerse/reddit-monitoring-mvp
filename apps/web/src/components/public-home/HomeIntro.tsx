import type { FormEvent } from 'react';
import { ArrowRight, Bookmark, BookOpen, Database, Search, X } from 'lucide-react';
import type { Platform } from '../../contracts/api';
import { useI18n } from '../../i18n/translations';

interface HomeIntroProps {
  fullFeedPath: string;
  signedIn: boolean;
  searchTerm: string;
  searchPlatform: '' | Platform;
  searchError: string | null;
  activeSourceCount: number | null;
  onSearchTermChange: (value: string) => void;
  onSearchPlatformChange: (value: '' | Platform) => void;
  onSearchSubmit: (e: FormEvent) => void;
  onNavigate: (path: string) => void;
}

export function HomeIntro({
  fullFeedPath,
  signedIn,
  searchTerm,
  searchPlatform,
  searchError,
  activeSourceCount,
  onSearchTermChange,
  onSearchPlatformChange,
  onSearchSubmit,
  onNavigate,
}: HomeIntroProps) {
  const { t } = useI18n();

  return (
    <section className="sh-hero" aria-labelledby="sh-hero-heading">
      <div className="sh-hero-inner">
        <h1 id="sh-hero-heading" className="sh-hero-title">
          {t('Spot what matters, one step ahead.', '重要变化，先一步发现。')}
        </h1>

        <form className="sh-search-bar" onSubmit={onSearchSubmit} role="search">
          <div className="sh-search-input-wrap">
            <Search size={16} className="sh-search-icon" aria-hidden="true" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => onSearchTermChange(e.target.value)}
              placeholder={t(
                'Search saved articles and discussions',
                '搜索已收录的报道与讨论',
              )}
              aria-label={t('Search public content', '检索公开内容')}
            />
            {searchTerm && (
              <button
                type="button"
                className="sh-search-clear"
                aria-label={t('Clear search', '清空搜索词')}
                onClick={() => onSearchTermChange('')}
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="sh-search-controls">
            <select
              className="sh-platform-select"
              aria-label={t('Filter by platform', '按平台筛选')}
              value={searchPlatform}
              onChange={(e) => onSearchPlatformChange(e.target.value as '' | Platform)}
            >
              <option value="">{t('All Platforms', '全部平台')}</option>
              <option value="web">Web / RSS / HN</option>
              <option value="reddit">Reddit</option>
              <option value="x">X</option>
              <option value="bluesky">Bluesky</option>
            </select>

            <button type="submit" className="sh-search-submit">
              {t('Search', '立即检索')}
            </button>
          </div>
        </form>

        {searchError && (
          <div role="alert" className="sh-search-error">
            {searchError}
          </div>
        )}

        <div className="sh-scope-strip">
          <button
            type="button"
            className="sh-scope-link"
            onClick={() => onNavigate('/docs#coverage')}
          >
            <Database size={13} aria-hidden="true" />
            <span>
              {activeSourceCount !== null
                ? t(`${activeSourceCount} configured sources`, `已配置 ${activeSourceCount} 个公开来源`)
                : t('Source coverage', '查看收录范围')}
            </span>
          </button>

          <span className="sh-scope-sep" aria-hidden="true">·</span>

          <button
            type="button"
            className="sh-scope-link"
            onClick={() => onNavigate(fullFeedPath)}
          >
            <BookOpen size={13} aria-hidden="true" />
            <span>{t('Open Full Feed', '进入完整信息流')}</span>
            <ArrowRight size={12} aria-hidden="true" />
          </button>
          {signedIn && <button type="button" className="sh-scope-link" onClick={() => onNavigate('/workspace?tab=annotations')}>
            <Bookmark size={13} aria-hidden />
            {t('My bookmarks', '我的收藏')}
          </button>}
        </div>
      </div>
    </section>
  );
}
