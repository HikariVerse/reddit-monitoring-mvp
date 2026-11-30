import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ResearchAsset } from '../../../../../packages/contracts/src/workspace';
import { liveFetch } from '@/api/client';
import { useProjectsQuery } from '@/api/hooks';
import { useI18n } from '@/i18n/translations';
import { Button } from '../ui/button';

export function ResearchAssetList({ onNavigate }: { onNavigate?: (path: string) => void }) {
  const { t } = useI18n();
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('all');
  const [offset, setOffset] = useState(0);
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
  return <section className="space-y-4" aria-label={t('Saved findings and evidence', '收藏的发现与原文')}>
    <div className="flex flex-wrap items-center gap-2">
      <input aria-label={t('Search favorites', '搜索收藏')} className="ds-input" maxLength={256} value={search} onChange={(event) => { setSearch(event.target.value); setOffset(0); }} placeholder={t('Search title or excerpt', '搜索标题或摘录')} />
      <select aria-label={t('Favorite category', '收藏分类')} className="ds-input" value={kind} onChange={(event) => { setKind(event.target.value); setOffset(0); }}>
        <option value="all">{t('All favorites', '全部收藏')}</option><option value="finding">{t('Findings', '研究发现')}</option><option value="evidence">{t('Source evidence', '原文证据')}</option>
      </select>
    </div>
    {query.isPending && <p role="status">{t('Loading favorites…', '正在读取收藏…')}</p>}
    {(query.isError || update.isError || remove.isError) && <p role="alert">{t('Unable to complete this action. Reload and retry.', '当前操作失败，请重新加载后重试。')}</p>}
    {Boolean(query.data?.unavailable) && <p role="status" className="text-xs text-muted-foreground">{t('Some favorites are unavailable because their source permission or snapshot changed.', '部分收藏因来源权限或快照变化暂不可用，未显示其研究内容。')}</p>}
    {!query.isPending && !assets.length && <p className="py-6 text-sm text-muted-foreground">{search || kind !== 'all'
      ? t('No favorites match these filters.', '没有符合当前筛选的收藏。')
      : t('Save a finding or source from the evidence drawer to keep it here.', '在图表证据侧栏收藏研究发现或原文，即可在这里重新打开。')}</p>}
    {assets.map((asset) => <article className="space-y-2 border-b border-border pb-4" key={asset.id}>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><span>{asset.kind === 'finding' ? t('Research finding', '研究发现') : t('Source evidence', '原文证据')}</span><span>{asset.createdAt.slice(0, 10)}</span><span>{asset.count} {t('records', '条证据')}</span></div>
      <h3 className="m-0 text-sm font-semibold">{asset.title}</h3>
      {asset.excerpt && <p className="m-0 whitespace-pre-wrap text-xs leading-relaxed">{asset.excerpt}</p>}
      {asset.result && <details className="text-xs text-muted-foreground">
        <summary>{t('Original metric and method', '原始指标与计算口径')}</summary>
        <p>{asset.result.title} · {asset.result.unit}</p>
        <p>{t('These are the original metric values; additional filters only narrow the bookmarked evidence.', '以下为原始指标值；追加筛选仅缩小本次收藏的证据集合。')}</p>
        <dl className="grid grid-cols-2 gap-1">{Object.entries(asset.result.values).map(([key, value]) => <div key={key}>
          <dt>{({ documents: '文档数', denominator: '分母', rate: '比率', positive: '正面数', negative: '负面数', opinion_denominator: '明确正负评价数', negative_rate: '负面率', net_sentiment: '净情感指数', sov_share: '样本品牌提及份额', coverage_rate: '文档覆盖率' } as Record<string, string>)[key] ?? key}</dt><dd className="m-0 tabular-nums">{String(value ?? '—')}</dd>
        </div>)}</dl>
      </details>}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="xs" variant="outline" onClick={() => {
          const params = new URLSearchParams({ studyId: asset.studyId, evidenceId: asset.evidenceId, evidenceOffset: String(asset.documentOffset) });
          asset.intersectEvidenceIds.forEach((id) => params.append('intersect', id));
          onNavigate?.(`/explore?${params.toString()}`);
        }}>{t('Open saved snapshot', '打开收藏快照')}</Button>
        <select aria-label={t('Associate project', '关联研究项目')} className="ds-input" value={asset.projectId ?? ''} disabled={update.isPending}
          onChange={(event) => update.mutate({ id: asset.id, projectId: event.target.value || null })}>
          <option value="">{t('No project', '独立收藏')}</option>
          {projects.data?.projects.filter((project) => project.can_edit).map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
        </select>
        <Button variant="ghost" size="xs" disabled={remove.isPending} onClick={() => remove.mutate(asset.id)}>{t('Remove favorite', '移除收藏')}</Button>
      </div>
    </article>)}
    {(offset > 0 || query.data?.hasMore) && <nav className="flex items-center gap-3" aria-label={t('Favorite pages', '收藏分页')}>
      <Button variant="outline" size="xs" disabled={offset === 0 || query.isFetching} onClick={() => setOffset(Math.max(0, offset - 50))}>{t('Previous', '上一页')}</Button>
      <span className="text-xs">{t('Page', '第')} {offset / 50 + 1} {t('', '页')}</span>
      <Button variant="outline" size="xs" disabled={!query.data?.hasMore || query.isFetching} onClick={() => setOffset(offset + 50)}>{t('Next', '下一页')}</Button>
    </nav>}
  </section>;
}
