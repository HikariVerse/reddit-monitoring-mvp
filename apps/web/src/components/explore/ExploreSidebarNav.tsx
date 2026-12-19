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
  active?:string;
  items:{id:string;label:string;topic:ExploreTopicId}[];
  choose:(id:string)=>void;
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

  // Fallback compact inline strip when embedded inside a Project (no sidebar portal host)
  if (!host) {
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
        {dimensions?.items.map(item=><button key={item.id} type="button" className={dimensions.active===item.id?'is-active':''}
          onClick={()=>dimensions.choose(item.id)}>{item.label}</button>)}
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

  return createPortal(
    <nav className="ex-side-nav" aria-label={t('Analysis dimensions', '分析维度导航')}>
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
        <span className="ex-side-rec-badge">{pending? <ScanText size={12}/>:recommended.length}</span>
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
        <span>{t('All dimensions', '全部维度')}</span>
        <span className="tabular-nums">{available.length+(dimensions?.items.length||0)}</span>
      </p>

      <div className="ex-side-groups">
        {groups.map((g) => {
          const Icon = TOPIC_ICONS[g.id];
          const isGroupOpen = needle.length > 0 || !collapsedGroups[g.id];
          const groupSelected = !dimensions?.active && activeTopic === g.id && !focusPanel;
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
                  {g.research.map(item=><button type="button" key={item.id} aria-current={dimensions?.active===item.id?'page':undefined}
                    className={'ex-side-item'+(dimensions?.active===item.id?' is-active':'')} onClick={()=>dimensions?.choose(item.id)}>
                    <span>{item.label}</span><small className="ex-reading-badge">精读</small></button>)}
                  {g.items.map((pid) => {
                    const isItemActive = !dimensions?.active && focusPanel === pid;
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
                          className={`ex-side-dot ${pending?'is-pending':isLim ? 'is-limited' : ''}`}
                          title={pending?'按需统计':isLim ? t('Limited data', '资料有限') : t('Ready', '数据就绪')}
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
