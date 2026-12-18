import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ResearchAsset } from '../../../../../packages/contracts/src/workspace';
import { liveFetch } from '@/api/client';
import { useProjectsQuery } from '@/api/hooks';
import { useI18n } from '@/i18n/translations';
import { ArrowRight, Download, FileText, Sparkles, Star } from 'lucide-react';
import { triggerBlobDownload } from '@/lib/researchExport';
import { Button } from '../ui/button';
import { Empty } from '../ui/empty';

export function ResearchAssetList({ onNavigate }: { onNavigate?: (path: string) => void }) {
  const { t } = useI18n();
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('all');
  const [offset, setOffset] = useState(0);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const client = useQueryClient();
  const projects = useProjectsQuery(true);
  const query = useQuery({ queryKey: ['research-assets', search, kind, offset], queryFn: ({ signal }) => {
    const params = new URLSearchParams({ q: search, offset: String(offset), limit: '50' });
    if (kind !== 'all') params.set('kind', kind);
    return liveFetch<{ assets: ResearchAsset[]; unavailable: number; hasMore: boolean }>(`/workspace/assets?${params}`, { signal });
  } });
  const update = useMutation({ mutationFn: ({ id, projectId }: { id: string; projectId: string | null }) => liveFetch(`/workspace/assets/${id}`, { method: 'PATCH', body: JSON.stringify({ projectId }) }),
    onSuccess: () => { void client.invalidateQueries({ queryKey: ['research-assets'] }); } });
  const remove = useMutation({ mutationFn: (id: string) => liveFetch(`/workspace/assets/${id}`, { method: 'DELETE' }),
    onSuccess: () => { void client.invalidateQueries({ queryKey: ['research-assets'] }); } });
  const assets = query.data?.assets ?? [];
  const selectedAssets = assets.filter((a) => selectedIds.includes(a.id));
  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };
  const exportSelectedMarkdown = () => {
    if (!selectedAssets.length) return;
    const lines = [
      `# SIFTLINE 精选研究证据摘录（共 ${selectedAssets.length} 条）`,
      `导出时间：${new Date().toLocaleString('zh-CN')}`,
      '',
      ...selectedAssets.flatMap((asset, idx) => [
        `## ${idx + 1}. ${asset.title}`,
        `- 类型：${asset.kind === 'finding' ? '研究发现' : '原文证据'} · 收藏日期：${asset.createdAt.slice(0, 10)} · 关联记录：${asset.count} 条`,
        ...(asset.excerpt ? [`> ${asset.excerpt.replace(/\n+/g, '\n> ')}`] : []),
        ...(asset.result ? [`- 指标口径：${asset.result.title}（${asset.result.unit}）`] : []),
        '',
      ]),
    ];
    triggerBlobDownload(`siftline-evidence-${new Date().toISOString().slice(0, 10)}.md`, lines.join('\n'), 'text/markdown;charset=utf-8');
  };
  const generateReportFromSelected = () => {
    if (!selectedAssets.length || !onNavigate) return;
    const uniqueStudies = [...new Set(selectedAssets.map((a) => a.studyId).filter(Boolean))];
    const topicSeed = selectedAssets
      .map((a) => a.title.split(/[·—|]/)[0].trim())
      .filter(Boolean)
      .slice(0, 3)
      .join(' / ')
      .slice(0, 120);
    const questionSeed = `重点围绕以下 ${selectedAssets.length} 条精选证据展开分析：${selectedAssets
      .slice(0, 5)
      .map((a) => `「${a.title.slice(0, 36)}」`)
      .join('、')}`;
    const sp = new URLSearchParams({ from: 'evidence', topic: topicSeed || '精选证据专题研究', question: questionSeed });
    if (uniqueStudies.length === 1) sp.set('studyId', uniqueStudies[0]);
    onNavigate(`/reports/new?${sp.toString()}`);
  };
  return <section className="space-y-4" aria-label={t('Saved findings and evidence', '收藏的发现与原文')}>
    <div className="ws-toolbar">
      <input aria-label={t('Search favorites', '搜索收藏')} className="wb-input ws-toolbar-search" maxLength={256} value={search} onChange={(event) => { setSearch(event.target.value); setOffset(0); }} placeholder={t('Search title or excerpt', '搜索标题或摘录')} />
      <select aria-label={t('Favorite category', '收藏分类')} className="wb-select" value={kind} onChange={(event) => { setKind(event.target.value); setOffset(0); }}>
        <option value="all">{t('All favorites', '全部收藏')}</option><option value="finding">{t('Findings', '研究发现')}</option><option value="evidence">{t('Source evidence', '原文证据')}</option>
      </select>
      {assets.length > 0 && (
        <Button
          type="button"
          variant="outline"
          size="xs"
          onClick={() =>
            setSelectedIds(selectedAssets.length === assets.length ? [] : assets.map((a) => a.id))
          }
        >
          {selectedAssets.length === assets.length ? t('Deselect all', '取消全选') : t('Select all', '全选当前页')}
        </Button>
      )}
    </div>
    {selectedAssets.length > 0 && (
      <div
        role="region"
        aria-label={t('Batch evidence actions', '精选证据批量操作')}
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          padding: '10px 14px',
          borderRadius: 10,
          border: '1px solid rgba(33, 94, 83, 0.28)',
          background: 'var(--wb-tint)',
        }}
      >
        <span style={{ fontSize: 13, fontWeight: 600 }}>
          {t(`Selected ${selectedAssets.length} evidence items`, `已勾选 ${selectedAssets.length} 条证据`)}
        </span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <Button type="button" variant="outline" size="xs" onClick={exportSelectedMarkdown}>
            <Download size={12} />
            <span>{t('Export Selected (MD)', '导出精选证据 (MD)')}</span>
          </Button>
          {onNavigate && (
            <Button type="button" size="xs" onClick={generateReportFromSelected}>
              <Sparkles size={12} />
              <span>{t('Create Report from Selected', '基于所选证据生成报告')}</span>
            </Button>
          )}
          <Button type="button" variant="ghost" size="xs" onClick={() => setSelectedIds([])}>
            {t('Clear', '清空')}
          </Button>
        </div>
      </div>
    )}
    {query.isPending && <p role="status">{t('Loading favorites…', '正在读取收藏…')}</p>}
    {(query.isError || update.isError || remove.isError) && <p role="alert">{t('Unable to complete this action. Reload and retry.', '当前操作失败，请重新加载后重试。')}</p>}
    {Boolean(query.data?.unavailable) && <p role="status" className="text-xs text-muted-foreground">{t('Some favorites are unavailable because their source permission or snapshot changed.', '部分收藏因来源权限或快照变化暂不可用，未显示其研究内容。')}</p>}
    {!query.isPending && !assets.length && (
      <Empty
        className="border-0 bg-transparent py-12"
        icon={<AssetEmptyArt />}
        title={search || kind !== 'all' ? t('No favorites match these filters', '没有符合当前筛选的收藏') : t('No saved findings yet', '还没有收藏研究发现')}
        description={
          search || kind !== 'all'
            ? t('Adjust the search terms or category to see more.', '调整搜索词或分类后查看其他收藏。')
            : t('Bookmark a finding or source from the chart evidence drawer to reopen the research snapshot here.', '在探索结果的图表证据侧栏收藏研究发现或原文证据，随时回顾当时的研究快照。')
        }
        action={
          search || kind !== 'all' ? (
            <Button variant="outline" size="sm" onClick={() => { setSearch(''); setKind('all'); setOffset(0); }}>
              {t('Clear filters', '清除筛选')}
            </Button>
          ) : (
            <Button variant="outline" size="sm" onClick={() => onNavigate?.('/explore')}>
              {t('Go to Explore', '前往智能探索')}
              <ArrowRight size={13} />
            </Button>
          )
        }
      />
    )}
    {assets.length > 0 && (
      <div className="asset-list">
        {assets.map((asset) => (
          <article className="asset-card" key={asset.id}>
            <div className="asset-card-top">
              <input
                type="checkbox"
                aria-label={`${t('Select', '勾选')} ${asset.title}`}
                checked={selectedIds.includes(asset.id)}
                onChange={() => toggleSelect(asset.id)}
                style={{ cursor: 'pointer', accentColor: 'var(--brand)' }}
              />
              <span className="asset-card-icon" aria-hidden="true">
                {asset.kind === 'finding' ? <Star size={14} /> : <FileText size={14} />}
              </span>
              <h3 className="asset-card-title">{asset.title}</h3>
            </div>

            <div className="asset-tags">
              <span className="rs-tag is-shared">{asset.kind === 'finding' ? t('Research finding', '研究发现') : t('Source evidence', '原文证据')}</span>
              <span className="rs-tag">{asset.createdAt.slice(0, 10)}</span>
              <span className="rs-tag">{asset.count} {t('records', '条证据')}</span>
            </div>

            {asset.excerpt && <p className="asset-excerpt">{asset.excerpt}</p>}

            {asset.result && (
              <details className="asset-method">
                <summary>{t('Original metric and method', '原始指标与计算口径')}</summary>
                <p>{asset.result.title} · {asset.result.unit}</p>
                <p>{t('These are the original metric values; additional filters only narrow the bookmarked evidence.', '以下为原始指标值；追加筛选仅缩小本次收藏的证据集合。')}</p>
                <dl className="asset-method-grid">
                  {Object.entries(asset.result.values).map(([key, value]) => (
                    <div key={key}>
                      <dt>
                        {({
                          documents: '文档数',
                          denominator: '分母',
                          rate: '比率',
                          positive: '正面数',
                          negative: '负面数',
                          opinion_denominator: '明确正负评价数',
                          negative_rate: '负面率',
                          net_sentiment: '净情感指数',
                          sov_share: '样本品牌提及份额',
                          coverage_rate: '文档覆盖率',
                        } as Record<string, string>)[key] ?? key}
                      </dt>
                      <dd className="tabular-nums">{String(value ?? '—')}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            )}

            <div className="asset-card-foot">
              <Button
                size="xs"
                variant="outline"
                onClick={() => {
                  const params = new URLSearchParams({
                    studyId: asset.studyId,
                    evidenceId: asset.evidenceId,
                    evidenceOffset: String(asset.documentOffset),
                  });
                  asset.intersectEvidenceIds.forEach((id) => params.append('intersect', id));
                  onNavigate?.(`/explore?${params.toString()}`);
                }}
              >
                {t('Open saved snapshot', '打开收藏快照')}
              </Button>
              <select
                aria-label={t('Associate project', '关联研究项目')}
                className="wb-select asset-project-select"
                value={asset.projectId ?? ''}
                disabled={update.isPending}
                onChange={(event) => update.mutate({ id: asset.id, projectId: event.target.value || null })}
              >
                <option value="">{t('No project', '独立收藏')}</option>
                {projects.data?.projects
                  .filter((project) => project.can_edit)
                  .map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.name}
                    </option>
                  ))}
              </select>
              <Button variant="ghost" size="xs" className="asset-remove" disabled={remove.isPending} onClick={() => remove.mutate(asset.id)}>
                {t('Remove favorite', '移除收藏')}
              </Button>
            </div>
          </article>
        ))}
      </div>
    )}

    {(offset > 0 || query.data?.hasMore) && <nav className="flex items-center gap-3" aria-label={t('Favorite pages', '收藏分页')}>
      <Button variant="outline" size="xs" disabled={offset === 0 || query.isFetching} onClick={() => setOffset(Math.max(0, offset - 50))}>{t('Previous', '上一页')}</Button>
      <span className="text-xs">{t('Page', '第')} {offset / 50 + 1} {t('', '页')}</span>
      <Button variant="outline" size="xs" disabled={!query.data?.hasMore || query.isFetching} onClick={() => setOffset(offset + 50)}>{t('Next', '下一页')}</Button>
    </nav>}
  </section>;
}


/** 空状态插图：一张带书签的文档，用语义色描边，避免灰色空块。 */
function AssetEmptyArt() {
  return (
    <svg width="72" height="64" viewBox="0 0 72 64" fill="none" aria-hidden="true">
      <rect x="12" y="6" width="38" height="48" rx="5" fill="var(--ds-surface-subtle)" stroke="var(--ds-border)" />
      <path d="M20 18h22M20 26h16M20 34h20M20 42h12" stroke="var(--ds-border)" strokeWidth="2" strokeLinecap="round" />
      <path d="M44 6c8 2 12 7 12 15v27a4 4 0 0 1-4 4H24" stroke="var(--ds-border-soft)" strokeWidth="2" strokeLinecap="round" />
      <rect x="40" y="26" width="14" height="18" rx="3" fill="var(--ds-brand-accent)" />
      <path d="M45 31v7l2-1.6 2 1.6v-7" stroke="var(--ds-on-brand-accent)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
