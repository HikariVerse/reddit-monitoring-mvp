import { useState, type ReactNode } from 'react';
import { BookOpenCheck, Calculator, ChartNoAxesCombined, MessagesSquare, Plus, Quote, RefreshCw } from 'lucide-react';
import { Button } from '../ui/button';
import { useExploreStudy } from '../../api/exploreStudy';
import { ExploreInsightsWorkspace } from './ExploreInsightsWorkspace';
import { ExploreLoadingCard } from './ResearchProgressView';
import { sections } from './researchSections';
import type { ExploreTopicId } from './explorePanelMeta';
import type { ResearchDimensions } from './ExploreSidebarNav';

const topics: ExploreTopicId[] = ['overview', 'market', 'needs', 'brands', 'opportunities', 'topics', 'overview'];
const dimensions = sections.map(({ label, operators }, index) => ({
  id: 'study-' + index,
  label:
    index === 0 ? '研究结论'
      : index === 1 ? '时间与社区'
        : index === 2 ? '场景与需求'
          : index === 3 ? '同条件比较'
            : label,
  topic: topics[index],
  operatorCount: operators.length,
}));

interface Props {
  compute?: () => void;
  id: string;
  linked?: string;
  go: (url: string) => void;
  view: number;
  change: (n: number) => void;
  children: ReactNode;
  pending: ReactNode;
  edit: () => void;
  report: () => void;
  reportLabel: string;
  save?: () => void;
  ask: () => void;
}

export function ResearchWorkbench({
  compute,
  id,
  linked,
  go,
  view,
  change,
  children,
  pending,
  edit,
  report,
  reportLabel,
  save,
  ask,
}: Props) {
  const [statistics, select] = useState(false);
  const study = useExploreStudy(id);
  const extra = useExploreStudy(linked || null);
  const snapshot = study.data?.response;
  if (!snapshot) {
    return (
      <div className="ds-page">
        {study.isPending ? (
          <ExploreLoadingCard title="正在加载研究工作台…" subtitle="正在读取研究快照与证据上下文" />
        ) : (
          <p role="alert">无法访问研究，请检查资料权限。</p>
        )}
      </div>
    );
  }
  const data = extra.data?.response ?? snapshot;
  const top = () =>
    requestAnimationFrame(() =>
      document.querySelector('.ex-sticky-bar')?.parentElement?.scrollIntoView({ block: 'start' }),
    );
  function choose(index: number) {
    change(index);
    select(false);
    top();
  }
  const showStats = () => {
    select(true);
    top();
    compute?.();
  };
  const paired = !extra.data || data.sourceProfile.sourceLabel === '精读样本统计';
  const nav: ResearchDimensions = {
    mode: statistics ? 'stats' : 'atlas',
    items: dimensions,
    active: statistics ? undefined : 'study-' + view,
    choose: (dimId) => choose(Number(dimId.slice(6))),
    onSwitchMode: (mode) => {
      if (mode === 'stats') showStats();
      else choose(view);
    },
  };

  return (
    <ExploreInsightsWorkspace
      initialStudyId={id}
      initialRequest={study.data?.request}
      savedProjectStudy={data}
      onNavigate={go}
      extension={{
        study: snapshot,
        dimensions: nav,
        content: children,
        statistics: showStats,
        pending: extra.isFetching ? (
          <ExploreLoadingCard
            compact
            title="正在读取 14 维统计面板快照…"
            subtitle="加载已计算的精读样本统计数据与关联原文"
          />
        ) : extra.isError ? (
          <p role="alert">原统计样本不可用，请检查来源权限。</p>
        ) : (
          pending
        ),
        actions: (
          <>
            <Button size="xs" variant="outline" onClick={ask}>
              <MessagesSquare size={14} />
              追问助手
            </Button>
            <Button
              size="xs"
              variant="outline"
              onClick={() =>
                go(
                  '/simulator?' +
                    new URLSearchParams({
                      topic: snapshot.query || '',
                      studyId: id,
                    }).toString(),
                )
              }
            >
              <Calculator size={14} />
              利润沙盘
            </Button>
            <Button size="xs" variant="ghost" onClick={() => go('/explore?mode=data')}>
              <Plus size={14} />
              新研究
            </Button>
          </>
        ),
        tabs: (
          <div className="ex-sticky-platforms rm-tabs">
            <div className="ex-plat-tabs" role="tablist" aria-label="研究结果">
              <button
                type="button"
                className={'ex-plat-tab ' + (!statistics && view !== 6 ? 'is-active' : '')}
                role="tab"
                aria-selected={!statistics && view !== 6}
                onClick={() => choose(view === 6 ? 0 : view)}
              >
                <BookOpenCheck size={14} />
                智能精读
                <span className="ex-plat-count">{snapshot.sourceProfile.analyzedDocuments}</span>
              </button>
              <button
                type="button"
                className={'ex-plat-tab ' + (statistics ? 'is-active' : '')}
                role="tab"
                aria-selected={statistics}
                onClick={showStats}
              >
                <ChartNoAxesCombined size={14} />
                14 维统计面板
                {extra.data && <span className="ex-plat-count">{data.sourceProfile.analyzedDocuments}</span>}
              </button>
              <button
                type="button"
                className={'ex-plat-tab ' + (!statistics && view === 6 ? 'is-active' : '')}
                role="tab"
                aria-selected={!statistics && view === 6}
                onClick={() => choose(6)}
              >
                <Quote size={14} />
                证据中心
              </button>
            </div>
            <span className="ex-plat-note">
              {statistics
                ? paired
                  ? '按精读片段去重统计 · 部分字段可能缺失'
                  : '历史独立统计样本 · 与精读分开计数'
                : '按讨论串归组 · 点击图表回查原声'}
            </span>
            {statistics && linked && !paired && (
              <Button size="xs" variant="ghost" onClick={() => go('/explore?studyId=' + encodeURIComponent(linked))}>
                <RefreshCw size={13} />
                调整统计范围
              </Button>
            )}
          </div>
        ),
        report,
        reportLabel,
        save,
        edit,
      }}
    />
  );
}
