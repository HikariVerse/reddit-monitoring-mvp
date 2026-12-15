import { BookmarkList } from '../components/research/BookmarkList';
import { Card } from '../components/ui/card';
import { lazy, Suspense, useState } from 'react';
import type { Actor } from '../contracts/api';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Bookmark, List, NotebookPen, Plus, Trash2 } from 'lucide-react';
import { liveFetch } from '../api/client';
import {
  useAnnotationsListQuery,
  useDeleteSavedQueryMutation,
  useSavedQueriesQuery,
} from '../api/hooks';
import type { ResearchAsset } from '../../../../packages/contracts/src/workspace';
import { useI18n } from '../i18n/translations';
import { ResearchAssetList } from '../components/research/ResearchAssetList';
import { Empty } from '../components/ui/empty';
import { PageContainer, PageHeader } from '../components/ui/page-layout';

const ContentDetailDrawer = lazy(() => import('./ContentExplorerPage').then(module => ({default: module.ContentDetailDrawer})));

export function WorkspacePage({
  actor,
  initialQueryString = '',
  onRunSavedQuery,
  onOpenContentDetail,
  onNavigate,
}: {
  actor?: Actor | null;
  initialQueryString?: string;
  onRunSavedQuery: (qs: string) => void;
  onOpenContentDetail: (contentId: string) => void;
  onNavigate?: (path: string) => void;
}) {
  const { t } = useI18n();
  const [reading, setReading] = useState<string | null>(null);
  const [querySearch, setQuerySearch] = useState('');
  const queriesQuery = useSavedQueriesQuery(true);
  const annotationsQuery = useAnnotationsListQuery(true);
  const assetsQuery = useQuery({
    queryKey: ['research-assets', '', 'all', 0],
    queryFn: ({ signal }) =>
      liveFetch<{ assets: ResearchAsset[]; unavailable: number; hasMore: boolean }>('/workspace/assets?q=&offset=0&limit=50', { signal }),
  });
  const deleteQueryMut = useDeleteSavedQueryMutation();

  const queries = queriesQuery.isError ? [] : queriesQuery.data?.queries || [];
  const matchingQueries=queries.filter(({name,query})=>[
    name,query.query,...(query.kind==='research'?[query.purpose,...query.platforms]:
      [query.signal,query.platform,query.community,query.language,query.sourceGroup,query.tier,...(query.exclusions??[]),...(query.anyTerms??[]),...(query.allTerms??[])]),
  ].filter(Boolean).join(' ').toLowerCase().includes(querySearch.trim().toLowerCase()));
  const annotations = annotationsQuery.data?.annotations || [];
  const assets = assetsQuery.data?.assets || [];

  const sp = new URLSearchParams(initialQueryString);
  const urlTab = sp.get('tab') === 'queries' ? 'queries' : sp.get('tab') === 'annotations' ? 'annotations' : 'assets';
  const [tabOverride, setTabOverride] = useState<{ key: string; val: 'queries' | 'annotations' | 'assets' } | null>(null);
  const tab = tabOverride?.key === urlTab ? tabOverride.val : urlTab;
  const setTab = (val: 'queries' | 'annotations' | 'assets') => {
    if (onNavigate) onNavigate(`/workspace?tab=${val}`);
    else setTabOverride({ key: urlTab, val });
  };

  const runQuery = (qObj: Record<string, unknown>) => {
    const out = new URLSearchParams();
    for (const [k, v] of Object.entries(qObj)) {
      if (v === undefined || v === null || v === '') continue;
      if (Array.isArray(v)) {
        v.forEach((item) => out.append(k, String(item)));
      } else {
        out.set(k, String(v));
      }
    }
    onRunSavedQuery(out.toString());
  };


  return (
    <PageContainer className="ds-page">
      <PageHeader
        breadcrumbs={
          <div className="crumb">
            <button type="button" onClick={() => onNavigate?.('/projects?view=list')}>
              {t('Research Space', '研究空间')}
            </button>
            <span>/</span>
            <b>{t('Saved Evidence & Queries', '原始证据库')}</b>
          </div>
        }
        title={
          <span className="page-title-row">
            <span>{t('Saved Evidence & Queries', '原始证据库')}</span>
            <span className="tag tag--lilac">{t('Explore & Feed Evidence', '探索与信息流收藏')}</span>
          </span>
        }
        description={t(
          'Manage original evidence, notes and saved queries collected from Explore and Information Feed in one place.',
          '统一管理在探索页与信息流页保存的原始证据、内容笔记与检索条件，随时回溯原文或研究快照。',
        )}
        actions={
          <button
            type="button"
            className="ds-btn ds-btn--outline rs-head-btn"
            onClick={() => (onNavigate ? onNavigate('/explore') : onRunSavedQuery(''))}
          >
            <ArrowUpRight size={13} />
            <span>{t('Go to Explore', '前往智能探索')}</span>
          </button>
        }
      />

      {/* 三张指标卡：既是分类计数，也是最直观的分类入口（与面板内的 tabs 同步） */}
      <div className="ws-metrics">
        {([
          { key: 'assets' as const, icon: <Bookmark size={16} />, count: assetsQuery.isSuccess ? String(assets.length) + (assetsQuery.data.hasMore ? '+' : '') : '—', en: 'Explore evidence', zh: '探索原始证据' },
          { key: 'annotations' as const, icon: <NotebookPen size={16} />, count: annotationsQuery.isSuccess ? annotationsQuery.data.total ?? annotations.length : '—', en: 'Feed bookmarks & notes', zh: '信息流原文与笔记' },
          { key: 'queries' as const, icon: <List size={16} />, count: queriesQuery.isSuccess ? queries.length : '—', en: 'Saved queries', zh: '已保存查询' },
        ]).map((card) => (
          <button
            key={card.key}
            type="button"
            className={`ws-metric${tab === card.key ? ' is-on' : ''}`}
            aria-pressed={tab === card.key}
            onClick={() => setTab(card.key)}
          >
            <span className="ws-metric-icon" aria-hidden="true">{card.icon}</span>
            <span className="ws-metric-text">
              <strong className="tabular-nums">{card.count}</strong>
              <small>{t(card.en, card.zh)}</small>
            </span>
          </button>
        ))}
      </div>

      {/* 上方三张指标卡就是分类切换控件，此处不再重复一排 tabs */}
      <Card className="ws-panel">

      <div className="ws-panel-body">
      {tab === 'queries' && (
        <div className="ws-toolbar">
          <input
            type="search"
            className="wb-input ws-toolbar-search"
            value={querySearch}
            onChange={(event) => setQuerySearch(event.target.value)}
            placeholder={t('Search saved queries…', '搜索已保存查询…')}
            aria-label={t('Search saved queries', '搜索保存的查询')}
          />
          <button type="button" className="ds-btn ds-btn--outline" onClick={() => onRunSavedQuery('')}>
            <Plus size={14}/>{t('New content filter', '新建内容筛选')}
          </button>
        </div>
      )}
      {tab === 'assets' ? <ResearchAssetList onNavigate={onNavigate} /> : tab === 'queries' ? (
        <div className="query-grid">
          {queriesQuery.isPending && <p role="status">{t('Loading saved queries…', '正在读取已保存的查询…')}</p>}
          {queriesQuery.isError && <div role="alert">
            {t('Could not load queries.', '暂时无法加载查询。')}
            <button type="button" className="ds-btn ds-btn--ghost" onClick={() => void queriesQuery.refetch()}>{t('Retry', '重试')}</button>
          </div>}
          {deleteQueryMut.isError && <p role="alert">{t('Could not delete this query.', '删除失败，请刷新后重试。')}</p>}
          {queriesQuery.isSuccess && !matchingQueries.length && (
            <Empty
              className="border-0 bg-transparent py-12"
              icon={<QueriesEmptyArt />}
              title={querySearch ? t('No saved queries match this search', '没有符合搜索条件的查询') : t('No saved queries yet', '还没有保存的查询')}
              description={
                querySearch
                  ? t('Try a different keyword, or clear the search.', '换一个关键词，或清空搜索条件。')
                  : t('Save a research query in Explore to reuse the same scope later.', '在探索中保存研究查询后，可在这里重新执行或打开。')
              }
              action={
                <button type="button" className="ds-btn ds-btn--ghost rs-head-btn" onClick={() => (onNavigate ? onNavigate('/explore') : onRunSavedQuery(''))}>
                  <span>{t('Go to Explore', '前往智能探索')}</span>
                  <ArrowUpRight size={13} />
                </button>
              }
            />
          )}
          {matchingQueries.map((sq) => (
            <div key={sq.id} className="query-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10,overflowWrap:'anywhere' }}>
                <h4 style={{ fontSize: 13, fontWeight: 620, margin: 0 }}>{sq.name}</h4>
                <span className="shrink-0 text-xs text-muted-foreground">{sq.query.kind==='research'?t('Study','研究查询'):t('Filter','内容筛选')}</span>
              </div>

              {sq.query.kind === 'research' && sq.query.purpose && <p className="m-0 line-clamp-2 text-xs text-text-secondary">{sq.query.purpose}</p>}
              <div className="qc-chips">
                {sq.query.query && <span className="t">{sq.query.query}</span>}
                {sq.query.kind === 'research' ? (
                  <><span>{sq.query.platforms.map((platform) => platform === 'web' ? t('News', '资讯信息流') : platform === 'x' ? 'X' : 'Reddit').join(' · ')}</span>
                    <span>{sq.query.timeWindow?.mode === 'relative'
                      ? t(`Recent ${sq.query.timeWindow.days} days at execution (UTC)`, `执行时最近 ${sq.query.timeWindow.days} 天（UTC）`)
                      : `${sq.query.fromDate || '…'} – ${sq.query.toDate || '…'} UTC`}</span></>
                ) : <>
                {sq.query.anyTerms?.map((term) => (
                  <span key={term} className="t">{t('Any','任一')} · {term}</span>
                ))}
                {sq.query.allTerms?.map((term) => (
                  <span key={term}>{t('All','全部')} · {term}</span>
                ))}
                {sq.query.exclusions?.map(term => <span key={'exclude:' + term}>{t('Exclude', '排除')} · {term}</span>)}
                {!!sq.query.batchIds?.length && <span>{t('Batches', '批次')} · {sq.query.batchIds.length}</span>}
                {sq.query.sourceGroup && <span>{sq.query.sourceGroup}</span>}
                {sq.query.tier && <span>{sq.query.tier}</span>}
                {sq.query.hasMedia !== undefined && <span>{sq.query.hasMedia ? t('Has media','有附件') : t('No media','无附件')}</span>}
                {(sq.query.from || sq.query.to) && <span>{sq.query.from?.slice(0,10) ?? '…'} – {sq.query.to?.slice(0,10) ?? '…'} UTC</span>}
                {sq.query.signal && <span>{t('Signal','信号')} · {sq.query.signal}</span>}
                {sq.query.platform && <span>{sq.query.platform}</span>}
                </>}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap:'wrap',gap:8, alignItems: 'center', borderTop: '1px solid #f3f5ee', paddingTop: 9, fontSize: 10, color: 'var(--faint)' }}>
                <span>{sq.updated_at.slice(0, 10)}</span>
                <div style={{ display: 'flex', gap: 10 }}>
                  <button
                    type="button"
                    style={{ border: 0, background: 'none', fontWeight: 650, color: 'var(--ink-3)', cursor: 'pointer', fontSize: 11 }}
                    onClick={() => {
                      if (sq.query.kind === 'research') onNavigate?.(`/explore?savedQuery=${encodeURIComponent(sq.id)}`);
                      else runQuery(sq.query as Record<string, unknown>);
                    }}
                  >
                    {sq.query.kind === 'research' ? t('Open query', '打开查询') : t('Run', '运行')}
                  </button>
                  {sq.query.kind==='research' && onNavigate && <button type="button" className="auth-link"
                    onClick={()=>onNavigate('/settings?tab=automation&savedQuery='+encodeURIComponent(sq.id))}>
                    {t('Schedule report','周期报告')}
                  </button>}
                  <button
                    type="button"
                    style={{ border: 0, background: 'none', fontWeight: 600, color: '#a8462f', cursor: 'pointer', fontSize: 11 }}
                    disabled={deleteQueryMut.isPending}
                    onClick={() => {
                      if (window.confirm(t(`Delete saved query “${sq.name}”?`, `删除已保存的查询「${sq.name}」？已有的研究快照和报告会保留。`))) deleteQueryMut.mutate(sq.id);
                    }}
                  >
                    <Trash2 size={11} style={{ verticalAlign: 'middle', marginRight: 2 }} />
                    {t('Delete', '删除')}
                  </button>
                </div>
              </div>
            </div>
          ))}

          {/* 空状态已经有「前往智能探索」入口，此时不再重复一张虚线添加卡 */}
          {matchingQueries.length > 0 && (
          <button
            type="button"
            className="query-card"
            onClick={() => (onNavigate ? onNavigate('/explore') : onRunSavedQuery(''))}
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              minHeight: 148,
              borderStyle: 'dashed',
              color: 'var(--faint)',
              cursor: 'pointer',
            }}
          >
            <Plus size={20} />
            <span style={{ fontSize: 12, fontWeight: 600 }}>{t('Start & Save Query in Explore', '前往智能探索保存新查询')}</span>
            <span style={{ fontSize: 10 }}>{t('Preserves research scope cleanly', '保存后将直接关联在此展示')}</span>
          </button>
          )}
        </div>
      ) : (
        <>
          <BookmarkList onOpen={actor ? setReading : onOpenContentDetail}/>
          {reading && actor && (
            <Suspense fallback={<p role="status">{t('Loading…', '正在读取…')}</p>}>
              <ContentDetailDrawer actor={actor} canWrite={Boolean(actor)} contentId={reading}
                scopeQuery={{}} onClose={() => setReading(null)} />
            </Suspense>
          )}
        </>
      )}
      </div>
      </Card>
    </PageContainer>
  );
}


/** 空状态插图：一叠查询条目 + 书签，和资产空态同一套线条语言。 */
function QueriesEmptyArt() {
  return (
    <svg width="72" height="64" viewBox="0 0 72 64" fill="none" aria-hidden="true">
      <rect x="10" y="10" width="40" height="12" rx="3" fill="var(--ds-surface-subtle)" stroke="var(--ds-border)" />
      <rect x="10" y="26" width="40" height="12" rx="3" fill="var(--ds-surface-subtle)" stroke="var(--ds-border)" />
      <rect x="10" y="42" width="40" height="12" rx="3" fill="var(--ds-surface-subtle)" stroke="var(--ds-border)" />
      <circle cx="18" cy="16" r="2" fill="var(--ds-signal)" />
      <circle cx="18" cy="32" r="2" fill="var(--ds-signal)" opacity="0.6" />
      <circle cx="18" cy="48" r="2" fill="var(--ds-signal)" opacity="0.35" />
      <path d="M26 16h16M26 32h12M26 48h18" stroke="var(--ds-border)" strokeWidth="2" strokeLinecap="round" />
      <rect x="50" y="24" width="12" height="20" rx="3" fill="var(--ds-brand-accent)" />
      <path d="M54 29v6l2-1.6 2 1.6v-6" stroke="var(--ds-on-brand-accent)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
