import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ExternalLink, FileText, X } from 'lucide-react';
import type { ExploreEvidenceItem, ExploreEvidenceResponse, ExploreEvidenceSummaryResponse, ExplorePanelResult } from '../../../../../packages/contracts/src/explore';
import { liveFetch } from '@/api/client';
import { ResearchAssetButton } from './ResearchAssetButton';
import { useI18n } from '@/i18n/translations';
import { safeHttpUrl } from '@/lib/sourceLabels';
import { Alert } from '../ui/alert';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Skeleton } from '../ui/skeleton';
import { Dialog, DialogContent, DialogTitle } from '../ui/dialog';

/** Slice text by Unicode code points (matches Python str indexing so Emoji offsets never drift). */
function renderHighlightedFocus(focus: string, claim?: Record<string, unknown>) {
  const start = typeof claim?.start === 'number' ? claim.start : null;
  const end = typeof claim?.end === 'number' ? claim.end : null;
  if (start === null || end === null || start < 0 || end <= start) {
    return <span>{focus.slice(0, 480)}{focus.length > 480 ? '…' : ''}</span>;
  }
  const chars = Array.from(focus);
  const safeStart = Math.min(start, chars.length);
  const safeEnd = Math.min(end, chars.length);
  const before = chars.slice(Math.max(0, safeStart - 120), safeStart).join('');
  const hit = chars.slice(safeStart, safeEnd).join('');
  const after = chars.slice(safeEnd, Math.min(chars.length, safeEnd + 160)).join('');
  return (
    <span>
      {safeStart > 120 ? '…' : ''}
      {before}
      <mark className="rounded bg-amber-200/80 px-0.5 text-foreground">{hit}</mark>
      {after}
      {safeEnd + 160 < chars.length ? '…' : ''}
    </span>
  );
}

function EvidenceCard({ item, id, studyId, evidenceId, intersections, projectId }: {
  item: ExploreEvidenceItem; id: string; studyId: string; evidenceId: string; intersections: string[]; projectId?: string;
}) {
  const { t } = useI18n();
  const safeUrl = safeHttpUrl(item.url);
  const displayFocus = item.focus || item.text || '';
  const channelEntries = Object.entries(item.engagement_channels ?? {});
  const channelLabels: Record<string, string> = { score: t('Platform score', '平台得分'), reported_comments: t('Reported comments', '原帖报告评论'),
    likes: t('Likes', '点赞'), replies: t('Replies', '回复'), reposts: t('Reposts', '转发'), quotes: t('Quotes', '引用'), views: t('Views', '浏览'), bookmarks: t('Bookmarks', '收藏') };
  const sourceLabel = item.source_type === 'reddit_archive' ? t('Reddit archive', 'Reddit 历史资料')
    : item.source_type === 'web' ? t('News', '资讯') : item.source_type === 'x' ? 'X'
      : item.source_type.includes('reddit') ? 'Reddit' : t('Research source', '研究资料');
  const kindLabels: Record<string, string> = { post: t('Post', '帖子'), comment: t('Comment', '评论'), article: t('Article', '文章'), thread: t('Thread', '讨论串') };

  return (
    <article id={id} tabIndex={-1} className="space-y-2 rounded-lg border border-border/80 bg-card p-3 text-xs focus-visible:ring-2 focus-visible:ring-primary">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="outline" className="font-mono text-[10px]">
            {sourceLabel}
          </Badge>
          {item.group && (
            <Badge variant="secondary" className="text-[10px]">
              {item.group}
            </Badge>
          )}
          {item.kind && (
            <span className="text-[10.5px] text-muted-foreground">{kindLabels[item.kind] ?? t('Content', '内容')}</span>
          )}
        </div>
        <span className="font-mono text-[10.5px] text-muted-foreground">
          {item.created_utc
            ? new Date(item.created_utc * 1000).toISOString().replace('T', ' ').slice(0, 16) + ' UTC'
            : item.day || '—'}
        </span>
      </div>

      {item.title && <h4 className="m-0 text-xs font-semibold text-foreground">{item.title}</h4>}

      <p className="m-0 whitespace-pre-wrap break-words leading-relaxed text-foreground/90">
        {renderHighlightedFocus(displayFocus, item.claim)}
      </p>
      {item.text && item.focus && item.text !== item.focus && <details className="text-muted-foreground">
        <summary className="cursor-pointer">{t('Read source context', '查看原文上下文')}</summary>
        <p className="max-h-64 overflow-auto whitespace-pre-wrap break-words leading-relaxed">{item.text}</p>
      </details>}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-2 text-[11px] text-muted-foreground">
        <div className="flex flex-wrap items-center gap-2">
          {channelEntries.filter(([ch]) => channelLabels[ch]).map(([ch, val]) => (
            <span key={ch} className="font-mono">
              {channelLabels[ch]}: {val.toLocaleString()}
            </span>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ResearchAssetButton input={{ kind: 'evidence', studyId, evidenceId, intersectEvidenceIds: intersections, documentId: item.document_id, projectId }} />
          {safeUrl && (
            <a
              href={safeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-primary hover:underline"
            >
              <span>{t('Open source', '打开原文')}</span>
              <ExternalLink size={11} />
            </a>
          )}
        </div>
      </div>
      <details className="text-[10.5px] text-muted-foreground">
        <summary className="cursor-pointer">{t('Source details', '来源详情')}</summary>
        <div className="grid gap-1 break-all">
          <div>{t('Content identity', '内容标识')}：{item.document_id}</div>
          {item.author_key && <div>{t('Author identity', '作者标识')}：{item.author_key}</div>}
          <div>{t('Source type', '来源类型')}：{item.source_type}</div>
          {channelEntries.filter(([ch]) => !channelLabels[ch]).map(([ch, val]) => <div key={ch}>{ch}: {val.toLocaleString()}</div>)}
        </div>
      </details>
    </article>
  );
}

export function ExploreEvidenceModal({
  studyId,
  evidenceId,
  title,
  sampleCount,
  panels,
  initialIntersections,
  initialOffset,
  projectId,
  onClose,
}: {
  studyId: string;
  evidenceId: string;
  title: string;
  sampleCount?: number;
  panels?: ExplorePanelResult[];
  initialIntersections?: string[];
  initialOffset?: number;
  projectId?: string;
  onClose: () => void;
}) {
  const { t, lang } = useI18n();
  const [offset, setOffset] = useState(initialOffset ?? 0);
  const [intersections, setIntersections] = useState<string[]>(initialIntersections ?? []);
  const [chosen, setChosen] = useState('');
  const [previewSource, setPreviewSource] = useState<number | null>(null);
  const filters = useMemo(() => {
    const found = new Map<string, { id: string; label: string; count: number }>();
    function visit(value: unknown, title: string) {
      if (!value || typeof value !== 'object') return;
      const obj = value as Record<string, unknown>;
      const label = [obj.brand, obj.attribute, obj.scenario, obj.stage, obj.period, obj.label, obj.name].filter((v) => typeof v === 'string').join(' · ') || title;
      if (typeof obj.id === 'string' && typeof obj.member_count === 'number' && obj.member_count > 0) {
        const predicate = obj.predicate as Record<string, unknown> | undefined;
        const census = predicate?.kind === 'matched_threads' || predicate?.kind === 'admitted_threads';
        if (obj.id !== evidenceId && !census) found.set(obj.id, { id: obj.id, label, count: obj.member_count });
      } else for (const child of Object.values(obj)) visit(child, label);
    }
    panels?.forEach((panel) => panel.metrics.forEach((metric) => visit(metric.data, metric.title)));
    return [...found.values()];
  }, [evidenceId, panels]);
  const itemPrefix = useId();
  const evidenceJump = useRef<number | null>(null);
  const limit = 15;

  const query = useQuery({
    queryKey: ['explore-evidence', studyId, evidenceId, intersections, offset],
    queryFn: ({ signal }) =>
      liveFetch<ExploreEvidenceResponse>('/explore/evidence', {
        method: 'POST',
        body: JSON.stringify({ studyId, evidenceId, intersectEvidenceIds: intersections, offset, limit }),
        signal,
      }),
    retry: false,
  });
  const summaryScope = JSON.stringify([studyId, evidenceId, intersections, lang]);
  const summaryRequest = useMutation({
    mutationFn: async () => ({ scope: summaryScope, response: await liveFetch<ExploreEvidenceSummaryResponse>('/explore/evidence/summary', {
      method: 'POST',
      body: JSON.stringify({ studyId, evidenceId, intersectEvidenceIds: intersections, language: lang }),
    }) }),
  });
  const summary = { ...summaryRequest, data: summaryRequest.data?.scope === summaryScope ? summaryRequest.data.response : undefined };
  const focusEvidence = (number: number) => document.getElementById(`${itemPrefix}-${number}`)?.focus();
  useEffect(() => {
    if (offset === 0 && !query.isFetching && evidenceJump.current !== null) {
      document.getElementById(`${itemPrefix}-${evidenceJump.current}`)?.focus();
      evidenceJump.current = null;
    }
  }, [itemPrefix, offset, query.isFetching]);

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent aria-label={t('Evidence inspection', '证据原文回查')} showCloseButton={false}
        className="top-0 right-0 left-auto flex h-dvh w-full max-w-full translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-l bg-background p-0 shadow-xl sm:max-w-2xl">
        <DialogTitle className="sr-only">{t('Evidence inspection', '证据原文回查')}</DialogTitle>
        <header className="flex items-center justify-between gap-3 border-b border-border px-5 py-3.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <FileText size={15} className="text-primary" />
              <h2 className="m-0 break-words text-sm font-semibold text-foreground">{title}</h2>
            </div>
            {query.data && (
              <p className="m-0 mt-0.5 text-[11px] text-muted-foreground">
                {t(
                  `Showing ${query.data.items.length ? offset + 1 : 0}–${offset + query.data.items.length} of ${query.data.total} matched evidence records`,
                  `当前显示第 ${query.data.items.length ? offset + 1 : 0}–${offset + query.data.items.length} 条，共 ${query.data.total} 条精确命中证据`,
                )}
              </p>
            )}
            {sampleCount != null && <p className="m-0 text-[11px] text-muted-foreground">
              {t('Platform analysis samples', '本平台分析样本')} {sampleCount.toLocaleString()}
            </p>}
          </div>
          <Button type="button" variant="ghost" size="xs" onClick={onClose} aria-label={t('Close', '关闭')}>
            <X size={15} />
          </Button>
        </header>

        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          <section className="space-y-2 text-xs" aria-label={t('Drilldown path', '下钻路径')}>
            <div className="flex flex-wrap items-center gap-1">
              <Button size="xs" variant="ghost" onClick={() => { setIntersections([]); setOffset(0); summary.reset(); setPreviewSource(null); }}>{t('Original selection', '原始选择')}</Button>
              {intersections.map((id, index) => <Button key={id} size="xs" variant="outline" onClick={() => {
                setIntersections((previous) => previous.slice(0, index + 1)); setOffset(0); summary.reset(); setPreviewSource(null);
              }}>{filters.find((filter) => filter.id === id)?.label ?? t(`Filter ${index + 1}`, `筛选 ${index + 1}`)}</Button>)}
            </div>
            {Boolean(filters.length) && intersections.length < 8 && <div className="flex flex-wrap items-center gap-2">
              <select className="ds-input min-w-0 max-w-full" aria-label={t('Refine within this snapshot', '在本次快照内继续细分')} value={chosen} onChange={(event) => setChosen(event.target.value)}>
                <option value="">{t('Choose brand, attribute, scenario or time…', '选择品牌、属性、场景或时间…')}</option>
                {filters.filter((filter) => !intersections.includes(filter.id)).map((filter) => <option key={filter.id} value={filter.id}>{filter.label} ({filter.count})</option>)}
              </select>
              <Button size="xs" variant="outline" disabled={!chosen} onClick={() => {
                setIntersections((previous) => [...previous, chosen]); setChosen(''); setOffset(0); summary.reset(); setPreviewSource(null);
              }}>{t('Add filter', '追加筛选')}</Button>
              {Boolean(intersections.length) && <Button size="xs" variant="ghost" onClick={() => {
                setIntersections((previous) => previous.slice(0, -1)); setOffset(0); summary.reset(); setPreviewSource(null);
              }}>{t('Back one step', '返回上一级')}</Button>}
            </div>}
            <p className="m-0 text-muted-foreground">{t('Filters intersect exact metric memberships in this snapshot. The original denominator stays unchanged.', '筛选取当前快照内指标成员的交集；原研究分母不变。')}</p>
            <ResearchAssetButton key={intersections.join(':')} input={{ kind: 'finding', studyId, evidenceId, intersectEvidenceIds: intersections, projectId }} />
          </section>
          {Boolean(query.data?.total) && (
            <section className="space-y-2 rounded-lg border border-border bg-card p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="m-0 font-semibold">{t('AI evidence summary', 'AI 证据归纳')}</h3>
                  <p className="m-0 mt-1 text-muted-foreground">{t('Sends a few excerpts to the configured model.', '将少量摘录发送至管理员配置的模型服务。')}</p>
                </div>
                <Button type="button" variant="outline" size="xs" disabled={summary.isPending}
                  onClick={() => summary.mutate()}>{t('Summarize evidence', '生成证据归纳')}</Button>
              </div>
              {summary.isPending && <p role="status">{t('Summarizing excerpts…', '正在归纳摘录…')}</p>}
              {(summary.isError || summary.data?.state === 'unavailable') && (
                <p role="status" className="text-muted-foreground">{t('AI summary is currently unavailable. Source excerpts are below.', '当前无法生成 AI 归纳，仍可查阅下方原文。')}</p>
              )}
              {summary.data?.state === 'empty' && <p role="status">{t('The sample has no clear findings to summarize.', '当前样本暂无可归纳的明确观点。')}</p>}
              {summary.data?.state === 'ready' && (
                <>
                  <p className="m-0 text-muted-foreground">{t(`Qualitative review of ${summary.data.sampled} excerpts`, `基于 ${summary.data.sampled} 条摘录的定性观察`)}</p>
                  <ul className="m-0 space-y-2 p-0">
                    {summary.data.points.map((point, index) => (
                      <li key={index} className="list-none border-t border-border pt-2">
                        <span className="mr-2 font-medium">{point.kind === 'difference' ? t('Disagreement', '分歧')
                          : point.kind === 'workaround' ? t('Workaround', '变通方案') : t('Viewpoint', '观点')}</span>
                        {point.text}
                        <div className="mt-1 flex flex-wrap gap-1">
                          {point.sources.map((number) => <Button type="button" key={number} variant="ghost" size="xs"
                            onClick={() => {
                              if (offset === 0 && number <= limit) focusEvidence(number);
                              else {
                                setPreviewSource(number);
                              }
                            }}>{t(`Source ${number}`, `原文 ${number}`)}</Button>)}
                        </div>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          )}
          {previewSource !== null && summary.data?.sources?.find(({ number }) => number === previewSource) && (
            <EvidenceCard item={summary.data.sources.find(({ number }) => number === previewSource)!.item}
              id={`${itemPrefix}-source-preview`} studyId={studyId} evidenceId={evidenceId} intersections={intersections} projectId={projectId} />
          )}
          {query.isPending && (
            <div className="space-y-3">
              <Skeleton className="h-24 w-full rounded-lg" />
              <Skeleton className="h-24 w-full rounded-lg" />
              <Skeleton className="h-24 w-full rounded-lg" />
            </div>
          )}
          {query.error && (
            <Alert variant="destructive">
              {query.error instanceof Error ? query.error.message : String(query.error)}
            </Alert>
          )}
          {query.data && query.data.items.length === 0 && (
            <p className="py-8 text-center text-xs text-muted-foreground">
              {query.data.reason || t('No evidence records available for this selection.', '该维度下暂无可展开的原文证据。')}
            </p>
          )}
          {query.data?.items.map((item, index) => (
            <EvidenceCard key={`${item.document_id}:${item.source_id}`} item={item} id={`${itemPrefix}-${offset + index + 1}`}
              studyId={studyId} evidenceId={evidenceId} intersections={intersections} projectId={projectId} />
          ))}
        </div>

        {query.data && query.data.total > limit && (
          <footer className="flex items-center justify-between border-t border-border px-5 py-3 text-xs">
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={offset === 0 || query.isFetching}
              onClick={() => setOffset((prev) => Math.max(0, prev - limit))}
            >
              {t('Previous', '上一页')}
            </Button>
            <span className="tabular-nums text-muted-foreground">
              {Math.floor(offset / limit) + 1} / {Math.max(1, Math.ceil(query.data.total / limit))}
            </span>
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={!query.data.has_more || query.isFetching}
              onClick={() => setOffset((prev) => prev + limit)}
            >
              {t('Next', '下一页')}
            </Button>
          </footer>
        )}
      </DialogContent>
    </Dialog>
  );
}
