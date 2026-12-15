import { Card } from '../components/ui/card';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Bookmark, ChevronRight, Heart, List, NotebookPen, Plus, Star, Trash2 } from 'lucide-react';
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

export function WorkspacePage({
  initialQueryString = '',
  onRunSavedQuery,
  onOpenContentDetail,
  onNavigate,
}: {
  initialQueryString?: string;
  onRunSavedQuery: (qs: string) => void;
  onOpenContentDetail: (contentId: string) => void;
  onNavigate?: (path: string) => void;
}) {
  const { t } = useI18n();
  const [querySearch, setQuerySearch] = useState('');
  const queriesQuery = useSavedQueriesQuery(true);
  const annotationsQuery = useAnnotationsListQuery(true);
  const assetsQuery = useQuery({
    queryKey: ['research-assets', '', 'all', 0],
    queryFn: ({ signal }) =>
      liveFetch<{ assets: ResearchAsset[]; unavailable: number; hasMore: boolean }>('/workspace/assets?q=&offset=0&limit=50', { signal }),
  });
  const deleteQueryMut = useDeleteSavedQueryMutation();

  const queries = queriesQuery.data?.queries || [];
  const matchingQueries = queries.filter((sq) => `${sq.name} ${sq.query.query ?? ''} ${sq.query.kind === 'research' ? sq.query.purpose : ''}`.toLowerCase().includes(querySearch.toLowerCase()));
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

  const favoriteCount = annotations.filter((a) => a.favorite).length;
  const noteCount = annotations.filter((a) => Boolean(a.note && a.note.trim())).length;

  return (
    <PageContainer className="ds-page">
      <PageHeader
        breadcrumbs={
          <div className="crumb">
            <button type="button" onClick={() => onNavigate?.('/projects?view=list')}>
              {t('Research Workspace', '研究工作区')}
            </button>
            <span>/</span>
            <b>{t('Bookmarks & Queries', '收藏与查询')}</b>
          </div>
        }
        title={
          <span className="page-title-row">
            <span>{t('Bookmarks & Queries', '收藏与查询')}</span>
            <span className="tag tag--lilac">{t('Personal Space', '个人研究空间')}</span>
          </span>
        }
        description={t(
          'Keep queries, findings and source evidence here, and reopen their original research snapshots.',
          '保存查询、研究发现和原文证据，随时重新执行查询或回到当时的研究快照。',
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
          { key: 'assets' as const, icon: <Bookmark size={16} />, count: assets.length, en: 'Findings & evidence', zh: '研究发现与证据' },
          { key: 'queries' as const, icon: <List size={16} />, count: queries.length, en: 'Saved queries', zh: '已保存查询' },
          { key: 'annotations' as const, icon: <NotebookPen size={16} />, count: annotations.length, en: 'Annotations & notes', zh: '内容收藏与笔记' },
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
            className="wb-input ws-toolbar-search"
            value={querySearch}
            onChange={(event) => setQuerySearch(event.target.value)}
            placeholder={t('Search saved queries…', '搜索已保存查询…')}
            aria-label={t('Search saved queries', '搜索保存的查询')}
          />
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
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                <h4 style={{ fontSize: 13, fontWeight: 620, margin: 0 }}>{sq.name}</h4>
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--ds-text-meta)', color: 'var(--ds-text-muted)' }}>rev {sq.revision}</span>
              </div>

              {sq.query.kind === 'research' && sq.query.purpose && <p className="m-0 line-clamp-2 text-xs text-text-secondary">{sq.query.purpose}</p>}
              <div className="qc-chips">
                {sq.query.query && <span className="t">q: {sq.query.query}</span>}
                {sq.query.kind === 'research' ? (
                  <><span>{sq.query.platforms.map((platform) => platform === 'web' ? t('News', '资讯信息流') : platform === 'x' ? 'X' : 'Reddit').join(' · ')}</span>
                    <span>{sq.query.timeWindow?.mode === 'relative'
                      ? t(`Recent ${sq.query.timeWindow.days} days at execution (UTC)`, `执行时最近 ${sq.query.timeWindow.days} 天（UTC）`)
                      : `${sq.query.fromDate || '…'} – ${sq.query.toDate || '…'} UTC`}</span></>
                ) : <>
                {sq.query.anyTerms?.map((term) => (
                  <span key={term} className="t">OR: {term}</span>
                ))}
                {sq.query.allTerms?.map((term) => (
                  <span key={term}>AND: {term}</span>
                ))}
                {sq.query.signal && <span>signal: {sq.query.signal}</span>}
                {sq.query.platform && <span>{sq.query.platform}</span>}
                </>}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid #f3f5ee', paddingTop: 9, fontSize: 10, color: 'var(--faint)' }}>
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
        <div className="ds-grid">
          <div className="c8">
            <div className="ds-card">
              <div className="ds-card-hd">
                <div>
                  <div className="ds-card-title">
                    <Heart size={14} color="var(--wb-purple)" />
                    <span>{t('Annotations & Starred Evidence', '批注与收藏列表')}</span>
                  </div>
                  <div className="ds-card-sub">{t('Optimistic lock protected up to 2,000 chars', '批注上限 2,000 字符 · 乐观锁并发校验')}</div>
                </div>
                <span className="tag tag--line">{annotations.length} {t('items', '条')}</span>
              </div>

              <div className="ds-card-bd" style={{ paddingTop: 4 }}>
                {annotations.length === 0 ? (
                  <div style={{ padding: 28, textAlign: 'center', fontSize: 12, color: 'var(--muted)' }}>
                    {t('No annotations yet. Open any content item to star or write research notes.', '暂无批注记录，可在内容详情抽屉中标星收藏或编写研判笔记。')}
                  </div>
                ) : (
                  annotations.map((ann) => (
                    <div key={ann.content_id} className="note-row">
                      <Star
                        size={15}
                        fill={ann.favorite ? '#eab308' : 'none'}
                        color={ann.favorite ? '#c99b1d' : '#c9d0c4'}
                        style={{ flexShrink: 0 }}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <h4 style={{ fontSize: 12.5, fontWeight: 600, margin: 0, color: 'var(--ink)' }}>
                          {ann.title || ann.body_text?.slice(0, 70) || ann.external_id}
                        </h4>
                        <p style={{ fontSize: 11, color: 'var(--muted)', lineHeight: 1.55, marginTop: 3 }}>
                          {ann.note || <em>{t('Starred without written note.', '仅标星收藏，无文字批注。')}</em>}
                        </p>
                        <div style={{ fontSize: 'var(--ds-text-meta)', color: 'var(--ds-text-muted)', marginTop: 4, display: 'flex', gap: 8 }}>
                          <span>{ann.external_id}</span>
                          <span>·</span>
                          <span>revision {ann.revision}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="icon-square"
                        style={{ width: 28, height: 28 }}
                        onClick={() => onOpenContentDetail(ann.content_id)}
                        title={t('Open content drawer', '查看原帖抽屉')}
                      >
                        <ChevronRight size={13} />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          <div className="c4">
            <Card className="ds-card" style={{ height: '100%' }}>
              <div className="ds-card-hd">
                <div>
                  <div className="ds-card-title">{t('Research Summary', '研究记录概览')}</div>
                  <div className="ds-card-sub">{t('Direct counts from your workspace', '当前工作区真实统计口径')}</div>
                </div>
              </div>
              <div className="ds-card-bd">
                <div style={{ display: 'grid', gap: 10, fontSize: 12, color: 'var(--muted)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 10px', background: 'var(--surface-2, #f7f9f4)', borderRadius: 6 }}>
                    <span>{t('Total annotated items', '已保存批注条目')}</span>
                    <b className="tabular-nums" style={{ color: 'var(--ink)' }}>{annotations.length}</b>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 10px', background: 'var(--surface-2, #f7f9f4)', borderRadius: 6 }}>
                    <span>{t('Bookmarked evidence', '标星收藏证据')}</span>
                    <b className="tabular-nums" style={{ color: 'var(--ink)' }}>{favoriteCount}</b>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 10px', background: 'var(--surface-2, #f7f9f4)', borderRadius: 6 }}>
                    <span>{t('Items with written notes', '含文字笔记条目')}</span>
                    <b className="tabular-nums" style={{ color: 'var(--ink)' }}>{noteCount}</b>
                  </div>
                </div>
              </div>
              <div className="ds-card-ft">
                <span>{t('No estimated completion ratio', '仅展示真实记录条数')}</span>
                <button type="button" onClick={() => (onNavigate ? onNavigate('/content') : onRunSavedQuery(''))}>
                  {t('Continue →', '继续研判 →')}
                </button>
              </div>
            </Card>
          </div>
        </div>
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
