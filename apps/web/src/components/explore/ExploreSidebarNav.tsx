import { useContext, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChartNoAxesCombined,
  ChevronDown,
  ChevronRight,
  MessagesSquare,
  ScanText,
  Search,
  Sparkles,
  Tags,
  Users,
  Waypoints,
} from 'lucide-react';
import type { ExplorePanelId } from '../../../../../packages/contracts/src/explore';
import { useI18n } from '@/i18n/translations';
import { ExploreGuideContext } from '../workbench/exploreGuideContext';
import { EXPLORE_PANEL_META, EXPLORE_SCENARIO_LIST, EXPLORE_SHORT_NAMES, type ExploreTopicId } from './explorePanelMeta';

const TOPIC_ICONS = {
  overview: ScanText,
  market: ChartNoAxesCombined,
  topics: MessagesSquare,
  needs: Users,
  brands: Waypoints,
  opportunities: Tags,
} as const;

export interface ResearchDimensions {
  mode: 'atlas' | 'stats';
  active?: string;
  items: { id: string; label: string; topic: ExploreTopicId; operatorCount?: number }[];
  choose: (id: string) => void;
  onSwitchMode?: (mode: 'atlas' | 'stats') => void;
}
export function ExploreSidebarNav({
  dimensions,
  pending,
  activeTopic,
  focusPanel,
  recommended,
  available,
  limited,
  themeLabel,
  onSelectRecommended,
  onChoose,
}: {
  dimensions?:ResearchDimensions;
  pending?:boolean;
  activeTopic?: ExploreTopicId;
  focusPanel?: ExplorePanelId;
  recommended: ExplorePanelId[];
  available: ExplorePanelId[];
  limited: ExplorePanelId[];
  themeLabel: string;
  onSelectRecommended: () => void;
  onChoose: (topic?: ExploreTopicId, panel?: ExplorePanelId) => void;
}) {
  const host = useContext(ExploreGuideContext);
  const { t } = useI18n();
  const [filter, setFilter] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  const needle = filter.trim().toLowerCase();
  const groups = EXPLORE_SCENARIO_LIST.map((sc) => ({
    ...sc,
    name: t(sc.titleEn, sc.titleZh),
    research:dimensions?.items.filter(item=>item.topic===sc.id&&(!needle||[item.label,sc.titleZh,'Atlas 精读'].join(' ').toLowerCase().includes(needle)))??[],
    items: sc.panels.filter((pid) => {
      if (!available.includes(pid)) return false;
      if (!needle) return true;
      const meta = EXPLORE_PANEL_META[pid];
      return [pid, EXPLORE_SHORT_NAMES[pid], meta.titleEn, meta.titleZh, sc.titleZh]
        .join(' ')
        .toLowerCase()
        .includes(needle);
    }),
  })).filter((g) => g.items.length > 0 || g.research.length > 0);

  const isRecommendedView = !activeTopic && !focusPanel && !dimensions?.active;

  const toggleGroup = (id: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const isAtlasNav = dimensions?.mode === 'atlas';
  const filteredAtlasItems = (dimensions?.items ?? []).filter(
    (item) => !needle || [item.label, '精读', 'atlas'].join(' ').toLowerCase().includes(needle),
  );

  // Fallback compact inline strip when embedded inside a Project (no sidebar portal host)
  if (!host) {
    if (isAtlasNav && dimensions) {
      return (
        <div className="ex-inline-nav" role="navigation" aria-label={t('Guided research views', '精读分析视角')}>
          {dimensions.items.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-current={dimensions.active === item.id ? 'page' : undefined}
              className={dimensions.active === item.id ? 'is-active' : ''}
              onClick={() => dimensions.choose(item.id)}
            >
              {item.label}
              {item.operatorCount ? ` (${item.operatorCount})` : ''}
            </button>
          ))}
        </div>
      );
    }
    return (
      <div className="ex-inline-nav" role="navigation" aria-label={t('Analysis dimensions', '分析维度切换')}>
        <button
          type="button"
          aria-current={isRecommendedView ? 'page' : undefined}
          className={isRecommendedView ? 'is-active' : ''}
          onClick={onSelectRecommended}
        >
          ★ {t('Recommended', '推荐核心')} ({recommended.length})
        </button>
        {groups.map((g) => (
          <button
            key={g.id}
            type="button"
            aria-current={activeTopic === g.id && !focusPanel ? 'page' : undefined}
            className={activeTopic === g.id && !focusPanel ? 'is-active' : ''}
            onClick={() => onChoose(g.id, undefined)}
          >
            {g.name}
          </button>
        ))}
        <select
          className="wb-select"
          aria-label={t('Analysis panel', '分析面板')}
          value={focusPanel ?? ''}
          onChange={(event) => {
            const panel = event.target.value as ExplorePanelId;
            const group = groups.find((g) => g.items.includes(panel));
            if (group) onChoose(group.id, panel);
          }}
        >
          <option disabled value="">{t('Choose a panel', '选择具体面板')}</option>
          {groups.map((g) => (
            <optgroup key={g.id} label={g.name}>
              {g.items.map((pid) => (
                <option key={pid} value={pid}>
                  {t(EXPLORE_PANEL_META[pid].titleEn, EXPLORE_SHORT_NAMES[pid])}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>
    );
  }

  if (isAtlasNav && dimensions) {
    return createPortal(
      <nav className="ex-side-nav" aria-label={t('Guided research views', '智能精读视角导航')}>
        <label className="ex-side-search">
          <Search size={13} aria-hidden="true" />
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={t('Filter views…', '筛选精读视角…')}
            aria-label={t('Filter guided research views', '筛选精读视角')}
          />
        </label>

        <p className="ex-side-section-label">
          <span>{t('Guided reading views', '智能精读视角')}</span>
          <span className="tabular-nums">{dimensions.items.length}</span>
        </p>

        <div className="ex-side-items" style={{ paddingLeft: 0 }}>
          {filteredAtlasItems.map((item) => {
            const Icon = TOPIC_ICONS[item.topic];
            const active = dimensions.active === item.id;
            return (
              <button
                type="button"
                key={item.id}
                aria-current={active ? 'page' : undefined}
                className={`ex-side-item ${active ? 'is-active' : ''}`}
                onClick={() => dimensions.choose(item.id)}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                  <Icon size={13} aria-hidden="true" />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.label}</span>
                </span>
                {typeof item.operatorCount === 'number' && item.operatorCount > 0 && (
                  <small className="ex-reading-badge tabular-nums">{item.operatorCount}</small>
                )}
              </button>
            );
          })}
          {filteredAtlasItems.length === 0 && (
            <p style={{ fontSize: 11.5, color: 'var(--faint)', padding: '6px 8px', margin: 0 }}>
              {t('No matching views.', '未找到匹配视角')}
            </p>
          )}
        </div>

        {dimensions.onSwitchMode && (
          <button
            type="button"
            className="ex-side-rec"
            style={{ marginTop: 10 }}
            onClick={() => dimensions.onSwitchMode?.('stats')}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <ChartNoAxesCombined size={14} aria-hidden="true" />
              <span>{t('14 Statistical Panels', '切换至 14 维统计')}</span>
            </span>
            <span className="ex-side-rec-badge">{pending ? <ScanText size={12} /> : available.length}</span>
          </button>
        )}
      </nav>,
      host,
    );
  }

  return createPortal(
    <nav className="ex-side-nav" aria-label={t('Analysis dimensions', '分析维度导航')}>
      {dimensions?.onSwitchMode && (
        <button
          type="button"
          className="ex-side-item"
          style={{ marginBottom: 6, fontWeight: 600 }}
          onClick={() => dimensions.onSwitchMode?.('atlas')}
        >
          <span>← {t('Back to Guided Research', '返回智能精读')}</span>
        </button>
      )}
      <button
        type="button"
        className={`ex-side-rec ${isRecommendedView ? 'is-active' : ''}`}
        aria-current={isRecommendedView ? 'page' : undefined}
        onClick={onSelectRecommended}
        title={themeLabel}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
          <Sparkles size={14} aria-hidden="true" />
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {t('Smart picks', '智能推荐核心')}
          </span>
        </span>
        <span className="ex-side-rec-badge">{pending ? <ScanText size={12} /> : recommended.length}</span>
      </button>

      <label className="ex-side-search">
        <Search size={13} aria-hidden="true" />
        <input
          type="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder={t('Filter dimensions…', '筛选分析维度…')}
          aria-label={t('Filter analysis dimensions', '筛选分析维度')}
        />
      </label>

      <p className="ex-side-section-label">
        <span>{t('Statistical panels', '统计分析面板')}</span>
        <span className="tabular-nums">{available.length}</span>
      </p>

      <div className="ex-side-groups">
        {groups.map((g) => {
          const Icon = TOPIC_ICONS[g.id];
          const isGroupOpen = needle.length > 0 || !collapsedGroups[g.id];
          const groupSelected = activeTopic === g.id && !focusPanel;
          return (
            <div key={g.id} className="ex-side-group">
              <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                <button
                  type="button"
                  className={`ex-side-group-hd ${groupSelected ? 'is-active' : ''}`}
                  aria-current={groupSelected ? 'page' : undefined}
                  onClick={() => onChoose(g.id, undefined)}
                  title={t(`View all in ${g.name}`, `查看「${g.name}」全部面板`)}
                >
                  <span className="ex-side-group-title">
                    <Icon size={13} aria-hidden="true" />
                    <span>{g.name}</span>
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={isGroupOpen ? t('Collapse group', '收起分组') : t('Expand group', '展开分组')}
                  aria-expanded={isGroupOpen}
                  onClick={() => toggleGroup(g.id)}
                  style={{
                    border: 0,
                    background: 'transparent',
                    color: 'var(--faint, #8a948c)',
                    cursor: 'pointer',
                    padding: '4px',
                    display: 'inline-flex',
                  }}
                >
                  {isGroupOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                </button>
              </div>

              {isGroupOpen && (
                <div className="ex-side-items">
                  {g.items.map((pid) => {
                    const isItemActive = focusPanel === pid;
                    const isLim = limited.includes(pid);
                    return (
                      <button
                        key={pid}
                        type="button"
                        className={`ex-side-item ${isItemActive ? 'is-active' : ''}`}
                        aria-current={isItemActive ? 'page' : undefined}
                        onClick={() => onChoose(g.id, pid)}
                        title={t(EXPLORE_PANEL_META[pid].subtitleEn, EXPLORE_PANEL_META[pid].subtitleZh)}
                      >
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {t(EXPLORE_PANEL_META[pid].titleEn, EXPLORE_SHORT_NAMES[pid])}
                        </span>
                        <span
                          className={`ex-side-dot ${pending ? 'is-pending' : isLim ? 'is-limited' : ''}`}
                          title={pending ? '按需统计' : isLim ? t('Limited data', '资料有限') : t('Ready', '数据就绪')}
                          aria-hidden="true"
                        />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
        {groups.length === 0 && (
          <p style={{ fontSize: 11.5, color: 'var(--faint)', padding: '6px 8px', margin: 0 }}>
            {t('No matching dimensions.', '未找到匹配维度')}
          </p>
        )}
      </div>
    </nav>,
    host,
  );
}
