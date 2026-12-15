import { useReportModulesQuery } from '@/api/reports';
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
import { Input } from '../ui/input';
import { Select } from '../ui/select';
import { Skeleton } from '../ui/skeleton';
import {
  Drawer,
  DrawerContent,
  DrawerTitle,
  DrawerHeader,
  DrawerBody,
  DrawerFooter,
} from '../ui/drawer';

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
  const match = Array.isArray(item.claim?.matches) ? item.claim.matches[0] : undefined;
  const points = match ? Array.from(displayFocus) : [];
  const excerpt = match?.coordinate_space === 'focus' && Number.isInteger(match.start) && Number.isInteger(match.end)
    && match.start >= 0 && match.end > match.start && match.end <= points.length && points.slice(match.start, match.end).join('') === match.raw
    ? match : undefined;
  const condition = excerpt && typeof excerpt.direct === 'boolean' && typeof excerpt.attribute === 'string' ? excerpt : undefined;
  const usage: Record<string,string> = {used:t('Used','使用过'),considered:t('Considered','考虑中'),
    recommended:t('Recommended','推荐'),mentioned:t('Mentioned','提及')};
  const context = excerpt && item.claim?.method === 'target_clause_v5' ?
    [excerpt.brand, excerpt.model, excerpt.attribute, usage[excerpt.usage_state]].filter(value=>typeof value === 'string').join(' · ') : '';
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
          <Badge variant="outline" className="font-mono text-xs">
            {sourceLabel}
          </Badge>
          {item.group && item.group.toLowerCase() !== sourceLabel.toLowerCase() && (
            <Badge variant="secondary" className="text-xs">
              {item.group}
            </Badge>
          )}
          {item.kind && (
            <span className="text-xs text-muted-foreground">{kindLabels[item.kind] ?? t('Content', '内容')}</span>
          )}
        </div>
        <span className="font-mono text-xs text-muted-foreground">
          {item.created_utc
            ? new Date(item.created_utc * 1000).toISOString().replace('T', ' ').slice(0, 16) + ' UTC'
            : item.day || '—'}
        </span>
      </div>

      {item.title && <h4 className="m-0 text-xs font-semibold text-foreground">{item.title}</h4>}

      {condition && <Badge variant="secondary">{condition.direct ? t('In the request sentence', '与咨询同句') : t('Context only', '仅同篇背景')}</Badge>}
      {context && <Badge variant="secondary">{context}</Badge>}
      <p className="m-0 whitespace-pre-wrap break-words leading-relaxed text-foreground/90">
        {renderHighlightedFocus(displayFocus, excerpt ?? item.claim)}
      </p>
      {((item.text && item.focus && item.text !== item.focus) || excerpt || displayFocus.length > 480) && <details className="text-muted-foreground">
        <summary className="cursor-pointer">{t('Read source context', '查看原文上下文')}</summary>
        <p className="max-h-64 overflow-auto whitespace-pre-wrap break-words leading-relaxed">{item.text || displayFocus}</p>
      </details>}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-2 text-xs text-muted-foreground">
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
      <details className="text-xs text-muted-foreground">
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
  onExposure,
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
  onExposure?: (study:string,ref:string,response:ExploreEvidenceResponse,intersections:readonly string[])=>void;
  onClose: () => void;
}) {
  const { t, lang } = useI18n();
  const [offset, setOffset] = useState(initialOffset ?? 0);
  const [intersections, setIntersections] = useState<string[]>(initialIntersections ?? []);
  const [chosen, setChosen] = useState('');
  const [filterSearch, setFilterSearch] = useState('');
  const [previewSource, setPreviewSource] = useState<number | null>(null);
  const [drawerTab, setDrawerTab] = useState<'evidence' | 'refine' | 'methodology'>('evidence');
  const { allFilters, groupedFilters, totalRawFilters } = useMemo(() => {
    const found = new Map<string, { id: string; label: string; count: number; group: string; priority: number }>();
    function classify(panelId: string, predicate?: Record<string, unknown>): { group: string; priority: number; skip: boolean } {
      if (predicate?.kind === 'matched_threads' || predicate?.kind === 'admitted_threads') return { group: '', priority: 99, skip: true };
      // Exclude granular per-day/calendar/hour buckets from the flat intersection dropdown to prevent 4,000+ DOM options.
      if (predicate?.date || predicate?.day || predicate?.weekday !== undefined || predicate?.hour !== undefined) return { group: '', priority: 99, skip: true };
      if (panelId === 'P13') return { group: t('Brands & Competitors', '品牌与竞品'), priority: 1, skip: false };
      if (panelId === 'P14') return { group: t('Attributes & Scenarios', '属性与场景'), priority: 2, skip: false };
      if (panelId === 'P09') return { group: t('Sentiment', '情感态度'), priority: 3, skip: false };
      if (panelId === 'P10' || panelId === 'P11') return { group: t('Needs & Pain Points', '需求与痛点'), priority: 4, skip: false };
      if (panelId === 'P05') return { group: t('Topics', '核心话题'), priority: 5, skip: false };
      if (panelId === 'P12') return { group: t('Price & Purchase Stage', '价格与购买阶段'), priority: 6, skip: false };
      if (panelId === 'P03') return { group: t('Communities', '社区分组'), priority: 7, skip: false };
      return { group: t('Other Dimensions', '其他维度'), priority: 8, skip: true };
    }
    let rawCount = 0;
    function visit(value: unknown, title: string, panelId: string) {
      if (!value || typeof value !== 'object') return;
      const obj = value as Record<string, unknown>;
      const label = [obj.brand, obj.attribute, obj.scenario, obj.stage, obj.label, obj.name, obj.group].filter((v) => typeof v === 'string' && v.trim()).join(' · ') || title;
      if (typeof obj.id === 'string' && typeof obj.member_count === 'number' && obj.member_count > 0) {
        rawCount += 1;
        const predicate = obj.predicate as Record<string, unknown> | undefined;
        const meta = classify(panelId, predicate);
        const keepActive = intersections.includes(obj.id);
        if (obj.id !== evidenceId && (!meta.skip || keepActive)) {
          const prev = found.get(obj.id);
          if (!prev || obj.member_count > prev.count) {
            found.set(obj.id, { id: obj.id, label, count: obj.member_count, group: meta.group || t('Selected', '已选筛选'), priority: meta.priority });
          }
        }
      } else {
        for (const child of Object.values(obj)) visit(child, label, panelId);
      }
    }
    panels?.forEach((panel) => panel.metrics.forEach((metric) => visit(metric.data, metric.title, panel.panel_id)));
    const byGroup = new Map<string, { priority: number; items: Array<{ id: string; label: string; count: number; group: string }> }>();
    for (const item of found.values()) {
      const bucket = byGroup.get(item.group) ?? { priority: item.priority, items: [] };
      bucket.items.push(item);
      byGroup.set(item.group, bucket);
    }
    const grouped = [...byGroup.entries()]
      .sort((a, b) => a[1].priority - b[1].priority)
      .map(([group, data]) => ({
        group,
        items: data.items.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)).slice(0, 12),
      }));
    const capped = grouped.flatMap((g) => g.items).slice(0, 60);
    const cappedIds = new Set(capped.map((i) => i.id));
    const trimmedGroups = grouped
      .map((g) => ({ group: g.group, items: g.items.filter((i) => cappedIds.has(i.id)) }))
      .filter((g) => g.items.length > 0);
    return { allFilters: [...found.values()], groupedFilters: trimmedGroups, totalRawFilters: rawCount };
  }, [evidenceId, intersections, panels, t]);
  const visibleGroups = useMemo(() => {
    const q = filterSearch.trim().toLowerCase();
    return groupedFilters
      .map((g) => ({
        group: g.group,
        items: g.items.filter((item) => !intersections.includes(item.id) && (!q || item.label.toLowerCase().includes(q) || g.group.toLowerCase().includes(q))),
      }))
      .filter((g) => g.items.length > 0);
  }, [filterSearch, groupedFilters, intersections]);
  const itemPrefix = useId();
  const evidenceJump = useRef<number | null>(null);
  const limit = 15;

  const query = useQuery({
    queryKey: ['explore-evidence', studyId, evidenceId, intersections, offset],
    gcTime:0,
    refetchOnMount:'always',
    refetchOnWindowFocus:'always',
    queryFn: ({ signal }) =>
      liveFetch<ExploreEvidenceResponse>('/explore/evidence', {
        method: 'POST',
        body: JSON.stringify({ studyId, evidenceId, intersectEvidenceIds: intersections, offset, limit }),
        signal,
      }),
    retry: false,
  });
  useEffect(()=>{
    if (query.isSuccess && query.data.items.length && !query.isPlaceholderData && drawerTab==='evidence') {
      onExposure?.(studyId,evidenceId,query.data,intersections);
    }
  },[query.data,query.isSuccess,query.isPlaceholderData,intersections,studyId,evidenceId,drawerTab,onExposure]);
  const summaryEnabled = useReportModulesQuery().data?.llm.configured === true;
  const summaryScope = JSON.stringify([studyId, evidenceId, intersections, lang]);
  const summaryRequest = useMutation({
    retry: false,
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

  if (query.isError) return <Drawer open onOpenChange={open=>{if (!open) onClose()}}>
    <DrawerContent side="right">
      <DrawerTitle>{t('Evidence unavailable','证据暂不可用')}</DrawerTitle>
      <Alert variant="destructive">{t('Check access and snapshot validity before reloading.','请核对资料权限和快照有效期后重新读取。')}</Alert>
      <Button type="button" onClick={()=>void query.refetch()}>{t('Reload','重新读取')}</Button>
    </DrawerContent>
  </Drawer>;
  return (
    <Drawer open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DrawerContent
        side="right"
        aria-label={t('Evidence inspection', '证据原文回查')}
        showCloseButton={false}
      >
        <DrawerTitle className="sr-only">{t('Evidence inspection', '证据原文回查')}</DrawerTitle>
        <DrawerHeader>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <FileText size={15} className="shrink-0 text-primary" aria-hidden="true" />
              <h2 className="m-0 break-words text-sm font-semibold text-foreground">{title}</h2>
            </div>
            {query.data && (
              <p className="m-0 mt-0.5 text-xs text-text-secondary">
                {t(
                  `Showing ${query.data.items.length ? offset + 1 : 0}–${offset + query.data.items.length} of ${query.data.total} matched evidence records`,
                  `当前显示第 ${query.data.items.length ? offset + 1 : 0}–${offset + query.data.items.length} 条，共 ${query.data.total} 条精确命中证据`,
                )}
              </p>
            )}
            {sampleCount != null && <p className="m-0 text-xs text-text-muted">
              {t('Platform analysis samples', '本平台分析样本')} {sampleCount.toLocaleString()}
            </p>}
          </div>
          <Button type="button" variant="ghost" size="xs" onClick={onClose} aria-label={t('Close', '关闭')}>
            <X size={15} />
          </Button>
        </DrawerHeader>

        <div className="flex items-center gap-1 border-b border-border px-5 py-2 text-xs" role="tablist" aria-label={t('Evidence drawer tabs', '证据抽屉标签')}>
          {([
            ['evidence', summaryEnabled ? t('Evidence & AI summary', '原文与 AI 归纳') : t('Source evidence', '原文证据')],
            ['refine', t('Refine', '交叉筛选') + (intersections.length ? ` (${intersections.length})` : '')],
            ['methodology', t('Methodology & Scope', '统计口径')],
          ] as const).map(([key, label]) => (
            <Button
              key={key}
              type="button"
              role="tab"
              size="xs"
              aria-selected={drawerTab === key}
              variant={drawerTab === key ? 'default' : 'ghost'}
              onClick={() => setDrawerTab(key)}
            >
              {label}
            </Button>
          ))}
        </div>

        <DrawerBody>
          {drawerTab === 'refine' && (
            <section className="space-y-2 text-xs" aria-label={t('Drilldown path', '下钻路径')}>
              <div className="flex flex-wrap items-center gap-1">
                <Button size="xs" variant="ghost" onClick={() => { setIntersections([]); setOffset(0); summary.reset(); setPreviewSource(null); }}>{t('Original selection', '原始选择')}</Button>
                {intersections.map((id, index) => <Button key={id} size="xs" variant="outline" onClick={() => {
                  setIntersections((previous) => previous.slice(0, index + 1)); setOffset(0); summary.reset(); setPreviewSource(null);
                }}>{allFilters.find((filter) => filter.id === id)?.label ?? t(`Filter ${index + 1}`, `筛选 ${index + 1}`)}</Button>)}
              </div>
              {Boolean(visibleGroups.length) && intersections.length < 8 && (
                <div className="space-y-2.5 rounded-md border border-border bg-card p-3">
                  <div className="text-xs font-medium text-foreground">
                    {t('Filter by another metric. Counts refer to the original study.', '选择交叉条件，括号内为原研究中的条数。')}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {visibleGroups.flatMap((g) => g.items.slice(0, 3)).slice(0, 8).map((item) => (
                      <Button
                        key={item.id}
                        size="xs"
                        variant="outline"
                        onClick={() => {
                          setIntersections((previous) => [...previous, item.id]);
                          setChosen('');
                          setFilterSearch('');
                          setOffset(0);
                          summary.reset();
                          setPreviewSource(null);
                          setDrawerTab('evidence');
                        }}
                      >
                        <span>{item.label}</span>
                        <span className="text-text-muted">({item.count})</span>
                      </Button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {totalRawFilters > 20 && (
                      <Input
                        type="search"
                        controlSize="sm"
                        className="w-40 min-w-0"
                        placeholder={t('Filter dimensions…', '搜索维度…')}
                        aria-label={t('Filter dimensions', '搜索细分维度')}
                        value={filterSearch}
                        onChange={(event) => setFilterSearch(event.target.value)}
                      />
                    )}
                    <Select
                      controlSize="sm"
                      className="min-w-0 max-w-full flex-1"
                      aria-label={t('Refine within this snapshot', '在本次快照内继续细分')}
                      value={chosen}
                      onChange={(event) => setChosen(event.target.value)}
                    >
                      <option value="">{t('Choose brand, attribute, scenario or topic…', '选择品牌、属性、场景或话题…')}</option>
                      {visibleGroups.map((group) => (
                        <optgroup key={group.group} label={group.group}>
                          {group.items.map((filter) => <option key={filter.id} value={filter.id}>{filter.label} ({filter.count})</option>)}
                        </optgroup>
                      ))}
                    </Select>
                    <Button size="sm" variant="outline" disabled={!chosen} onClick={() => {
                      setIntersections((previous) => [...previous, chosen]); setChosen(''); setFilterSearch(''); setOffset(0); summary.reset(); setPreviewSource(null); setDrawerTab('evidence');
                    }}>{t('Add filter', '追加筛选')}</Button>
                    {Boolean(intersections.length) && <Button size="sm" variant="ghost" onClick={() => {
                      setIntersections((previous) => previous.slice(0, -1)); setOffset(0); summary.reset(); setPreviewSource(null);
                    }}>{t('Back one step', '返回上一级')}</Button>}
                  </div>
                </div>
              )}
              {!visibleGroups.length && (
                <p className="m-0 rounded-md border border-border bg-muted/40 p-3 text-xs text-text-secondary">
                  {t('No further sub-dimensions available in this evidence subset.', '当前证据子集内暂无更多可交叉细分的维度。')}
                </p>
              )}
              <p className="m-0 text-muted-foreground">{t('Filters intersect exact metric memberships in this snapshot. The original denominator stays unchanged.', '筛选取当前快照内指标成员的交集；原研究分母不变。')}</p>
              <ResearchAssetButton key={intersections.join(':')} input={{ kind: 'finding', studyId, evidenceId, intersectEvidenceIds: intersections, projectId }} />
            </section>
          )}
          {drawerTab === 'methodology' && (
            <section className="space-y-2 rounded-lg border border-border bg-card p-3.5 text-xs">
              <h3 className="m-0 font-semibold text-foreground">{t('Statistical Scope & Traceability', '统计口径与可溯源说明')}</h3>
              <dl className="m-0 grid gap-1.5 text-muted-foreground">
                <div><dt className="inline font-medium text-foreground">{t('Matched records: ', '当前命中记录：')}</dt><dd className="inline">{query.data?.total?.toLocaleString() ?? '—'}</dd></div>
                {sampleCount != null && <div><dt className="inline font-medium text-foreground">{t('Platform core sample denominator: ', '本平台核心有效样本分母：')}</dt><dd className="inline">{sampleCount.toLocaleString()}</dd></div>}
                <div><dt className="inline font-medium text-foreground">{t('Active snapshot intersections: ', '已叠加快照筛选维度：')}</dt><dd className="inline">{intersections.length ? intersections.map((id) => allFilters.find((f) => f.id === id)?.label ?? id).join(' × ') : t('None (direct metric membership)', '无（直接指标成员）')}</dd></div>
                <div><dt className="inline font-medium text-foreground">{t('Integrity note: ', '口径保护说明：')}</dt><dd className="inline">{t('All displayed excerpts come from exact authorized documents inside this frozen snapshot; intersection filters never alter the overall denominator.', '所有展示原文均来自本次冻结快照中的精确授权文档，细分筛选仅取集合交集，不改变全局研究分母。')}</dd></div>
              </dl>
            </section>
          )}
          {drawerTab === 'evidence' && (Boolean(intersections.length) || Boolean(query.data?.total)) && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {Boolean(intersections.length) && <>
                <Button size="xs" variant="outline" onClick={() => {
                  setIntersections(previous => previous.slice(0, -1)); setOffset(0); summary.reset(); setPreviewSource(null);
                }}>{t('Back one level', '返回上一级')}</Button>
                <span className="min-w-0 break-words text-text-secondary">
                  {intersections.map((id, index) => allFilters.find(f => f.id === id)?.label ?? t(`Filter ${index + 1}`, `筛选 ${index + 1}`)).join(' × ')}
                </span>
              </>}
              {Boolean(query.data?.total) && <ResearchAssetButton key={intersections.join(':')} input={{ kind: 'finding', studyId, evidenceId, intersectEvidenceIds: intersections, projectId }} />}
            </div>
          )}
          {drawerTab === 'evidence' && summaryEnabled && Boolean(query.data?.total) && (
            <section className="space-y-2 rounded-lg border border-border bg-card p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="m-0 font-semibold">{t('AI evidence summary', 'AI 证据归纳')}</h3>
                  <p className="m-0 mt-1 text-muted-foreground">{t('Sends a few excerpts to the configured model.', '将少量摘录发送至管理员配置的模型服务，可能产生费用。')}</p>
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
          {drawerTab === 'evidence' && previewSource !== null && summary.data?.sources?.find(({ number }) => number === previewSource) && (
            <EvidenceCard item={summary.data.sources.find(({ number }) => number === previewSource)!.item}
              id={`${itemPrefix}-source-preview`} studyId={studyId} evidenceId={evidenceId} intersections={intersections} projectId={projectId} />
          )}
          {drawerTab === 'evidence' && query.isPending && (
            <div className="space-y-3">
              <Skeleton className="h-24 w-full rounded-lg" />
              <Skeleton className="h-24 w-full rounded-lg" />
              <Skeleton className="h-24 w-full rounded-lg" />
            </div>
          )}
          {drawerTab === 'evidence' && query.data && query.data.items.length === 0 && (
            <p className="py-8 text-center text-xs text-muted-foreground">
              {query.data.reason || t('No evidence records available for this selection.', '该维度下暂无可展开的原文证据。')}
            </p>
          )}
          {drawerTab === 'evidence' && query.data?.items.map((item, index) => (
            <EvidenceCard key={`${item.document_id}:${item.source_id}`} item={item} id={`${itemPrefix}-${offset + index + 1}`}
              studyId={studyId} evidenceId={evidenceId} intersections={intersections} projectId={projectId} />
          ))}
        </DrawerBody>

        {drawerTab === 'evidence' && query.data && query.data.total > limit && (
          <DrawerFooter className="text-xs">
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
          </DrawerFooter>
        )}
      </DrawerContent>
    </Drawer>
  );
}
