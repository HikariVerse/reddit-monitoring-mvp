import React, { useMemo, useState } from 'react';
import type { AnalysisBlock } from '@/contracts/research';
import type {
  ExploreMetricResult,
  ExplorePanelResult,
  ExploreSourceProfile,
} from '../../../../../packages/contracts/src/explore';
import { useI18n } from '@/i18n/translations';
import { priceCohortLabel } from '../../../../../packages/contracts/src/price-presentation';
import type { ExportTableColumn } from '@/lib/researchExport';
import { useChartColors } from '../charts/chartUtils';
import type { EChartOption } from '../charts/EChartBox';
import { AnalysisChartCard } from '../research/AnalysisChartCard';
import { ResearchAssetButton } from './ResearchAssetButton';
import { ToggleGroup, ToggleGroupItem } from '../ui/toggle-group';
import { Select } from '../ui/select';
import { EXPLORE_PANEL_META } from './explorePanelMeta';

function asList<T = Record<string, unknown>>(val: unknown): T[] {
  return Array.isArray(val) ? (val as T[]) : [];
}

function asNum(val: unknown): number {
  return typeof val === 'number' && Number.isFinite(val) ? val : 0;
}

function pctStr(rate: unknown): string {
  return typeof rate === 'number' && Number.isFinite(rate) ? `${(rate * 100).toFixed(1)}%` : '—';
}

function findMetric(panel: ExplorePanelResult, id: string): ExploreMetricResult | undefined {
  return panel.metrics.find((m) => m.metric_id === id);
}

function extractEvidenceId(obj: unknown): string | undefined {
  if (!obj || typeof obj !== 'object') return undefined;
  const ref = (obj as { evidence_ref?: { id?: string; member_count?: number } }).evidence_ref;
  return typeof ref?.id === 'string' && ref.member_count !== 0 ? ref.id : undefined;
}

function buildAdapterBlock(
  panel: ExplorePanelResult,
  sourceProfile: ExploreSourceProfile,
  summaryText: string,
  glossaryNotes: readonly string[],
  generatedAt?: string,
): AnalysisBlock<unknown> {
  const primary = panel.metrics[0];
  return {
    analysisId: panel.panel_id,
    status: primary?.state === 'failed' ? 'error' : primary?.selected_documents ? 'ok' : 'empty',
    summaryText,
    summaryBullets: [...glossaryNotes],
    sampleCount: primary?.selected_documents ?? sourceProfile.analyzedDocuments,
    methodVersion: panel.schema_version,
    dataVersion: primary?.data_version ?? sourceProfile.engine,
    generatedAt: generatedAt ?? '',
    scope: {
      projectId: 'explore',
      selectedBatchIds: [],
      selectedTargetKeys: [],
      from: sourceProfile.timeRange.from,
      to: sourceProfile.timeRange.to,
      timeBasis: 'published',
      emptySelection: false,
    },
    coverage: {
      label: sourceProfile.sourceLabel,
      kind: sourceProfile.sourceMode === 'archive' ? 'full_archive' : 'stored_sample',
    },
    methodology: {
      dedupBasis: 'canonical_content_id',
      denominatorLabel: `${sourceProfile.engineLabel}（去重有效样本）`,
      denominatorValue: primary?.selected_documents ?? sourceProfile.analyzedDocuments,
      notes: [...glossaryNotes, ...sourceProfile.impactNotes.slice(0, 2)],
    },
    data: null,
  } as unknown as AnalysisBlock<unknown>;
}

const DEMAND_LABELS: Record<string, string> = {
  purchase_inquiry: '咨询购买渠道',
  partial_solution: '仍有缺口',
  recommendation_request: '求推荐',
  alternative_search: '寻找替代品',
  feature_request: '显式功能请求',
  unmet_need: '明确未满足需求',
  solution_search: '寻找解决方案',
  bundled_need: '组合需求',
  explicit_need: '明确需求',
};

const STAGE_LABELS: Record<string, string> = {
  need: '需求萌生',
  research: '调研评估',
  compare: '竞品对比',
  budget: '预算考量',
  intent: '购买意向',
  purchased: '已购买/订阅',
  use: '使用体验',
  return_intent: '考虑退换',
  returned: '已退货/退款或取消',
};

const PAIN_LABELS: Record<string, string> = {
  reliability_bug: '故障与稳定性',
  performance_latency: '性能与延迟',
  cost_pricing: '价格与付费痛点',
  usability_ux: '易用性与体验',
};

export function ExplorePanelCard({
  panel,
  query,
  sourceProfile,
  generatedAt,
  headerExtras,
  onOpenEvidence,
  onRefineQuery,
  topic,
  studyId,
  projectId,
}: {
  panel: ExplorePanelResult;
  query: string;
  sourceProfile: ExploreSourceProfile;
  generatedAt?: string;
  headerExtras?: React.ReactNode;
  onOpenEvidence: (evidenceId: string, title: string) => void;
  onRefineQuery?: (term: string) => void;
  topic?: string;
  studyId?: string;
  projectId?: string;
}) {
  const { t, lang } = useI18n();
  const rawColors = useChartColors();
  const colors = useMemo(
    () => ({
      primary: rawColors.purple,
      teal: rawColors.teal,
      amber: rawColors.amber,
      coral: rawColors.coral,
      positive: rawColors.positive,
      negative: rawColors.negative,
      warning: rawColors.warning,
      neutral: rawColors.neutral,
      objective: rawColors.objective,
      unknown: rawColors.unknown,
      muted: rawColors.muted,
      grid: rawColors.gridLine,
    }),
    [rawColors],
  );
  const meta = EXPLORE_PANEL_META[panel.panel_id];

  // Local sub-controls for multi-metric panels
  const [p01Grain, setP01Grain] = useState<'days' | 'weeks' | 'months' | 'sl02'>('days');
  const [p03Tab, setP03Tab] = useState<'groups' | 'engagement'>('groups');
  const [p04Tab, setP04Tab] = useState<'terms' | 'diff' | 'phrases'>('terms');
  const [p05Tab, setP05Tab] = useState<'topics' | 'reps'>('topics');
  const [p06Tab, setP06Tab] = useState<'weekhour' | 'calendar'>('weekhour');
  const [p11Tab, setP11Tab] = useState<'pain' | 'semantic' | 'need' | 'context'>(() =>
    asList(findMetric(panel, 'OD06')?.data?.clusters).length ? 'pain'
      : asList(findMetric(panel, 'OD05')?.data?.clusters).length ? 'need'
        : asList<{ documents?: number }>(findMetric(panel, 'OD30')?.data?.contexts).some((row) => (row.documents ?? 0) > 0) ? 'context' : 'pain');
  const [p12Tab, setP12Tab] = useState<'stages' | 'prices' | 'quotes'>(() =>
    asList(findMetric(panel, 'MI24')?.data?.cohorts).length ? 'prices'
      : asList(findMetric(panel, 'MI24')?.data?.omitted_examples).length ? 'quotes' : 'stages');
  const [priceCohortIndex, setPriceCohortIndex] = useState(0);
  const [p13Tab, setP13Tab] = useState<'sov' | 'compare' | 'cooccur'>('sov');
  const [p14Tab, setP14Tab] = useState<'matrix' | 'attr' | 'scenario' | 'workaround'>(topic === 'needs' || topic === 'related' ? 'scenario' : topic === 'opportunities' ? 'attr' : 'matrix');

  const glossaryNotes = useMemo(
    () => meta.fieldGlossary.map((g) => `${g.field}：${g.meaning}`),
    [meta.fieldGlossary],
  );

  const built = useMemo((): {
    option: EChartOption | null;
    height?: number;
    columns: ExportTableColumn[];
    rows: Array<Record<string, unknown>>;
    summary: string;
    primaryEvidenceId?: string;
    rowEvidenceIds: Array<string | undefined>;
    chartEvidenceIds?: Array<string | undefined>;
    clickableTerms?: string[];
  } => {
    const pid = panel.panel_id;

    if (pid === 'P01') {
      const sl01 = findMetric(panel, 'SL01');
      const sl02 = findMetric(panel, 'SL02');
      const sl03 = findMetric(panel, 'SL03');

      if (p01Grain === 'sl02') {
        const days = asList<{ date: string; matched_threads: number; admitted_posts: number; relative_attention: number | null; evidence_ref?: { id?: string } }>(
          sl02?.data?.days,
        );
        const option: EChartOption | null = days.length > 0 ? {
          tooltip: { trigger: 'axis' },
          grid: { left: 52, right: 20, top: 24, bottom: 32 },
          xAxis: { type: 'category', data: days.map((d) => d.date), axisLabel: { fontSize: 10, color: colors.muted } },
          yAxis: { type: 'value', name: '每百万线程', nameTextStyle: { fontSize: 10, color: colors.muted }, splitLine: { lineStyle: { color: colors.grid } }, axisLabel: { fontSize: 10, color: colors.muted } },
          series: [{
            name: t('Per Million Archive Threads', '每百万归档线程命中数'),
            type: 'line',
            smooth: false,
            areaStyle: { opacity: 0.14 },
            itemStyle: { color: colors.teal },
            lineStyle: { width: 2, color: colors.teal },
            data: days.map((d) => (typeof d.relative_attention === 'number' ? Math.round(d.relative_attention * 1e6 * 10) / 10 : null)),
          }],
        } : null;
        const num = asNum(sl02?.data?.numerator);
        const den = asNum(sl02?.data?.denominator);
        const perM = typeof sl02?.data?.per_million === 'number' ? (sl02.data.per_million as number).toFixed(2) : '—';
        return {
          option,
          columns: [
            { key: 'date', label: t('Date (UTC)', '日期 (UTC)') },
            { key: 'matched', label: t('Matched Threads', '命中线程 (分子)') },
            { key: 'admitted', label: t('Archive Threads', '全库准入帖 (分母)') },
            { key: 'perMillion', label: t('Per Million', '每百万线程比') },
          ],
          rows: days.map((d) => ({
            date: d.date,
            matched: d.matched_threads,
            admitted: d.admitted_posts.toLocaleString(),
            perMillion: typeof d.relative_attention === 'number' ? (d.relative_attention * 1e6).toFixed(2) : '—',
          })),
          summary: sl02?.state === 'ready'
            ? `归档检索命中率（SL02）：命中 ${num.toLocaleString()} / 同期全库 ${den.toLocaleString()} 条归档主帖，折合 ${perM} 条 / 百万归档线程；这是检索台账口径，尚未经过本研究逐篇语义核心准入，不等于核心有效样本占比。`
            : sl02?.reason || '归档检索命中率仅对具备全库准入分母账本的 R4 离线归档可用。',
          primaryEvidenceId: extractEvidenceId(sl02?.data),
          rowEvidenceIds: days.map((d) => d.evidence_ref?.id),
        };
      }

      const seriesRows = asList<{ period: string; documents: number | null; delta?: number | null; growth?: number | null; collection?: string; evidence_ref?: { id?: string } }>(
        sl01?.data?.[p01Grain],
      );
      const isSparse = seriesRows.length > 0 && seriesRows.length <= 2;
      const option: EChartOption | null = seriesRows.length > 0 ? {
        tooltip: { trigger: 'axis' },
        grid: { left: 48, right: 24, top: 28, bottom: 32 },
        xAxis: { type: 'category', data: seriesRows.map((r) => r.period), axisLabel: { fontSize: 11, color: colors.muted } },
        yAxis: { type: 'value', minInterval: 1, splitLine: { lineStyle: { color: colors.grid } }, axisLabel: { fontSize: 11, color: colors.muted } },
        series: [{
          name: t('Documents', '去重文档数'),
          type: isSparse ? 'bar' : 'line',
          ...(isSparse
            ? { barMaxWidth: 38, label: { show: true, position: 'top', fontSize: 11, color: colors.muted }, itemStyle: { color: colors.primary, borderRadius: [4, 4, 0, 0] } }
            : { smooth: false, areaStyle: { opacity: 0.14 }, itemStyle: { color: colors.primary }, lineStyle: { width: 2, color: colors.primary } }),
          data: seriesRows.map((r) => r.documents ?? null),
        }],
      } : null;

      const meaningfulRate = pctStr(sl03?.data?.meaningful_rate);
      const threads = sl03?.data?.threads;
      const authors = sl03?.data?.authors;
      const sl02Note = sl02?.state === 'ready' && typeof sl02.data?.per_million === 'number'
        ? `；归档检索命中率 ${(sl02.data.per_million as number).toFixed(1)} / 百万线程`
        : '';
      const summary = sourceProfile.analyzedDocuments === 1
        ? t('A single item cannot establish a trend. Check the source and date.', '本次只有 1 条有效样本，可查看来源与日期，暂不判断趋势。')
        : `共分析 ${sourceProfile.analyzedDocuments.toLocaleString()} 条去重文档（覆盖 ${seriesRows.length} 个${p01Grain === 'days' ? '日期' : p01Grain === 'weeks' ? '周' : '月'}分桶），有效讨论率 ${meaningfulRate}${threads ? `，独立线程 ${Number(threads).toLocaleString()}` : ''}${authors ? `，独立作者 ${Number(authors).toLocaleString()}` : ''}${sl02Note}。`;

      return {
        option,
        columns: [
          { key: 'period', label: t('Period (UTC)', '时间周期 (UTC)') },
          { key: 'documents', label: t('Documents', '去重文档数') },
          { key: 'delta', label: t('Delta', '环比变化') },
          { key: 'growth', label: t('Growth', '环比增速') },
          { key: 'collection', label: t('Coverage', '覆盖状态') },
        ],
        rows: seriesRows.map((r) => ({
          period: r.period,
          documents: r.documents ?? 0,
          delta: r.delta ?? '—',
          growth: typeof r.growth === 'number' ? `${(r.growth * 100).toFixed(1)}%` : '—',
          collection: r.collection ?? '—',
        })),
        summary,
        primaryEvidenceId: extractEvidenceId(sl03?.data) ?? seriesRows.find(row => row.documents)?.evidence_ref?.id,
        rowEvidenceIds: seriesRows.map((r) => r.evidence_ref?.id),
      };
    }

    if (pid === 'P02') {
      const sl26 = findMetric(panel, 'SL26');
      const before = asNum(sl26?.data?.before);
      const kept = asNum(sl26?.data?.kept);
      const exact = asNum(sl26?.data?.exact);
      const near = asNum(sl26?.data?.near);
      const groups = asList<{ retained_id: string; removed: number; evidence_ref?: { id?: string } }>(sl26?.data?.groups);
      const option: EChartOption = {
        tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
        grid: { left: 48, right: 20, top: 20, bottom: 28 },
        xAxis: { type: 'category', data: [t('Before', '去重前'), t('Kept', '保留有效'), t('Exact Dup', '精确重复'), t('Near Dup', '近似重复')], axisLabel: { fontSize: 11, color: colors.muted } },
        yAxis: { type: 'value', splitLine: { lineStyle: { color: colors.grid } } },
        series: [{
          type: 'bar',
          barMaxWidth: 42,
          data: [
            { value: before, itemStyle: { color: colors.muted } },
            { value: kept, itemStyle: { color: colors.primary } },
            { value: exact, itemStyle: { color: colors.amber } },
            { value: near, itemStyle: { color: colors.coral } },
          ],
        }],
      };
      return {
        option,
        columns: [
          { key: 'retained_id', label: t('Retained Doc ID', '保留代表文档 ID') },
          { key: 'removed', label: t('Removed Duplicates', '归并重复条数') },
        ],
        rows: groups.length > 0
          ? groups.map((g) => ({ retained_id: g.retained_id, removed: g.removed }))
          : [{ retained_id: '全部唯一', removed: 0 }],
        summary: `去重前共 ${before.toLocaleString()} 条，保留 ${kept.toLocaleString()} 条独立文档（移除精确重复 ${exact} 条、近似重复 ${near} 条）。`,
        primaryEvidenceId: extractEvidenceId(sl26?.data),
        rowEvidenceIds: groups.map((g) => g.evidence_ref?.id),
      };
    }

    if (pid === 'P03') {
      const sr01 = findMetric(panel, 'SR01');
      const sr17 = findMetric(panel, 'SR17');
      if (p03Tab === 'engagement') {
        const channels = asList<{ source: string; channel: string; observations: number; median: number; p75: number; p90: number; max: number; coverage: number; zeros: number; evidence_ref?: { id?: string } }>(
          sr17?.data?.channels,
        );
        const option: EChartOption | null = channels.length > 0 ? {
          tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
          legend: { top: 0, textStyle: { fontSize: 10, color: colors.muted } },
          grid: { left: 48, right: 20, top: 30, bottom: 32 },
          xAxis: { type: 'category', data: channels.map((c) => `${c.source} · ${c.channel}`), axisLabel: { fontSize: 10, color: colors.muted } },
          yAxis: { type: 'value', splitLine: { lineStyle: { color: colors.grid } } },
          series: [
            { name: t('Median (P50)', '中位数 (P50)'), type: 'bar', data: channels.map((c) => Math.round(asNum(c.median) * 10) / 10), itemStyle: { color: colors.primary } },
            { name: 'P75', type: 'bar', data: channels.map((c) => Math.round(asNum(c.p75) * 10) / 10), itemStyle: { color: colors.teal } },
            { name: 'P90', type: 'bar', data: channels.map((c) => Math.round(asNum(c.p90) * 10) / 10), itemStyle: { color: colors.amber } },
          ],
        } : null;
        return {
          option,
          columns: [
            { key: 'channel', label: t('Platform · Channel', '平台 · 互动通道') },
            { key: 'observations', label: t('Observations', '有效观测数') },
            { key: 'median', label: 'P50 (中位数)' },
            { key: 'p75', label: 'P75' },
            { key: 'p90', label: 'P90' },
            { key: 'max', label: 'Max' },
            { key: 'zeros', label: t('True Zeros', '真实零互动') },
          ],
          rows: channels.map((c) => ({
            channel: `${c.source} · ${c.channel}`,
            observations: c.observations,
            median: Math.round(asNum(c.median) * 10) / 10,
            p75: Math.round(asNum(c.p75) * 10) / 10,
            p90: Math.round(asNum(c.p90) * 10) / 10,
            max: c.max,
            zeros: c.zeros,
          })),
          summary: channels.length > 0
            ? `共观测到 ${channels.length} 个独立平台互动通道，各平台按原生指标分别计算分位数（避免跨平台量纲混淆）。`
            : '当前数据源未携带可用的数值互动通道。',
          primaryEvidenceId: channels[0]?.evidence_ref?.id,
          rowEvidenceIds: channels.map((c) => c.evidence_ref?.id),
        };
      }

      const groups = [...asList<{ group: string; documents: number; share: number; authors?: number | null; threads?: number | null; evidence_ref?: { id?: string } }>(
        sr01?.data?.groups,
      )].sort((a, b) => asNum(b.documents) - asNum(a.documents) || a.group.localeCompare(b.group)).slice(0, 12);
      const option: EChartOption | null = groups.length > 0 ? {
        tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
        grid: { left: 118, right: 48, top: 12, bottom: 24 },
        xAxis: { type: 'value', minInterval: 1, splitLine: { lineStyle: { color: colors.grid } } },
        yAxis: { type: 'category', inverse: true, data: groups.map((g) => g.group), axisLabel: { fontSize: 11, color: colors.muted, width: 106, overflow: 'truncate' } },
        series: [{
          name: t('Documents', '文档数'),
          type: 'bar',
          barMaxWidth: 20,
          label: { show: true, position: 'right', fontSize: 11, color: colors.muted },
          itemStyle: { color: colors.primary, borderRadius: [0, 4, 4, 0] },
          data: groups.map((g) => g.documents),
        }],
      } : null;
      return {
        option,
        height: Math.max(190, Math.min(340, groups.length * 30 + 54)),
        columns: [
          { key: 'group', label: t('Community / Group', '社区 / 分组') },
          { key: 'documents', label: t('Documents', '文档数') },
          { key: 'share', label: t('Share', '占比') },
          { key: 'authors', label: t('Authors', '独立作者') },
          { key: 'threads', label: t('Threads', '独立线程') },
        ],
        rows: groups.map((g) => ({
          group: g.group,
          documents: g.documents,
          share: pctStr(g.share),
          authors: g.authors ?? '—',
          threads: g.threads ?? '—',
        })),
        summary: groups.length > 0
          ? `头部社区/分组为「${groups[0].group}」（${groups[0].documents} 条，占 ${pctStr(groups[0].share)}），共覆盖 ${groups.length} 个活跃分组。点击条形可下钻查看对应分组原文。`
          : '当前范围暂无可分组数据。',
        primaryEvidenceId: groups[0]?.evidence_ref?.id,
        rowEvidenceIds: groups.map((g) => g.evidence_ref?.id),
      };
    }

    if (pid === 'P04') {
      const sr04 = findMetric(panel, 'SR04');
      const sr05 = findMetric(panel, 'SR05');
      const sr06 = findMetric(panel, 'SR06');

      if (p04Tab === 'diff') {
        const comparisons = asList<{
          group?: string;
          label?: string;
          a?: string;
          b?: string;
          terms?: Array<{ term: string; z?: number; score?: number; log_odds?: number; documents?: number }>;
          top_a?: Array<{ term: string; z?: number; score?: number; log_odds?: number }>;
          top_b?: Array<{ term: string; z?: number; score?: number; log_odds?: number }>;
        }>(sr05?.data?.comparisons);

        const flatRows: Array<{ group: string; term: string; score: number }> = [];
        for (const comp of comparisons.slice(0, 6)) {
          const gLabel = comp.group || comp.label || comp.a || 'Group';
          const list = comp.terms ?? comp.top_a ?? [];
          for (const item of list.slice(0, 5)) {
            const val = typeof item.z === 'number' ? item.z : typeof item.log_odds === 'number' ? item.log_odds : asNum(item.score);
            flatRows.push({ group: gLabel, term: item.term, score: Math.round(val * 100) / 100 });
          }
          if (comp.b && comp.top_b?.length) {
            for (const item of comp.top_b.slice(0, 4)) {
              const val = typeof item.z === 'number' ? item.z : asNum(item.score);
              flatRows.push({ group: comp.b, term: item.term, score: -Math.abs(Math.round(val * 100) / 100) });
            }
          }
        }
        const chartRows = flatRows.slice(0, 14);
        const option: EChartOption | null = chartRows.length > 0 ? {
          tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
          grid: { left: 140, right: 24, top: 16, bottom: 24 },
          xAxis: { type: 'value', splitLine: { lineStyle: { color: colors.grid } } },
          yAxis: {
            type: 'category',
            inverse: true,
            data: chartRows.map((r) => `${r.term} (${r.group})`),
            axisLabel: { fontSize: 10, color: colors.muted, width: 128, overflow: 'truncate' },
          },
          series: [{
            name: 'Log-Odds Z',
            type: 'bar',
            barMaxWidth: 16,
            data: chartRows.map((r) => ({
              value: r.score,
              itemStyle: { color: r.score >= 0 ? colors.primary : colors.coral, borderRadius: 3 },
            })),
          }],
        } : null;
        return {
          option,
          columns: [
            { key: 'group', label: t('Group / Community', '分组 / 社区') },
            { key: 'term', label: t('Distinctive Term', '组间特有词') },
            { key: 'score', label: 'Log-Odds / Z' },
          ],
          rows: flatRows,
          summary: flatRows.length > 0
            ? `已基于 Dirichlet Log-Odds（SR05）识别出 ${comparisons.length} 组社区/分组间的方向性特有词。点击词条可加入当前检索二次聚焦。`
            : sr05?.reason || '至少需要 2 个活跃分组方可计算组间方向性特有词（SR05）。',
          rowEvidenceIds: [],
          clickableTerms: chartRows.map((r) => r.term),
        };
      }

      if (p04Tab === 'phrases') {
        const bigrams = asList<{ phrase?: string; term?: string; documents?: number; count?: number }>(sr06?.data?.bigrams).slice(0, 12);
        const trigrams = asList<{ phrase?: string; term?: string; documents?: number; count?: number }>(sr06?.data?.trigrams).slice(0, 6);
        const combined = [...bigrams.map((b) => ({ phrase: b.phrase || b.term || '', type: 'Bigram', docs: b.documents ?? b.count ?? 0 })),
          ...trigrams.map((tr) => ({ phrase: tr.phrase || tr.term || '', type: 'Trigram', docs: tr.documents ?? tr.count ?? 0 }))];
        const option: EChartOption | null = combined.length > 0 ? {
          tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
          grid: { left: 130, right: 24, top: 16, bottom: 24 },
          xAxis: { type: 'value', splitLine: { lineStyle: { color: colors.grid } } },
          yAxis: { type: 'category', inverse: true, data: combined.slice(0, 12).map((c) => c.phrase), axisLabel: { fontSize: 10.5, color: colors.muted, width: 118, overflow: 'truncate' } },
          series: [{ name: t('Docs', '文档频次'), type: 'bar', barMaxWidth: 18, itemStyle: { color: colors.teal, borderRadius: [0, 4, 4, 0] }, data: combined.slice(0, 12).map((c) => c.docs) }],
        } : null;
        return {
          option,
          columns: [
            { key: 'phrase', label: t('Collocation Phrase', '高频搭配短语') },
            { key: 'type', label: t('Type', '短语类型') },
            { key: 'docs', label: t('Documents', '文档频次') },
          ],
          rows: combined,
          summary: combined.length > 0 ? `提取出 ${combined.length} 组重复多词搭配，最高频短语为「${combined[0].phrase}」（${combined[0].docs} 篇）。点击任意词条可加入当前检索二次聚焦。` : '当前语料未提取出重复多词搭配。',
          rowEvidenceIds: [],
          clickableTerms: combined.slice(0, 12).map((c) => c.phrase),
        };
      }

      const terms = asList<{ term: string; documents?: number; df?: number; tfidf?: number; score?: number; evidence_ref?: { id?: string } }>(
        sr04?.data?.terms,
      ).slice(0, 15);
      const option: EChartOption | null = terms.length > 0 ? {
        tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
        grid: { left: 110, right: 24, top: 16, bottom: 24 },
        xAxis: { type: 'value', splitLine: { lineStyle: { color: colors.grid } } },
        yAxis: { type: 'category', inverse: true, data: terms.map((it) => it.term), axisLabel: { fontSize: 10.5, color: colors.muted } },
        series: [{
          name: t('Doc Frequency', '文档频次'),
          type: 'bar',
          barMaxWidth: 18,
          itemStyle: { color: colors.primary, borderRadius: [0, 4, 4, 0] },
          data: terms.map((it) => it.documents ?? it.df ?? 0),
        }],
      } : null;
      return {
        option,
        columns: [
          { key: 'term', label: t('Distinctive Term', '核心特征词') },
          { key: 'documents', label: t('Documents', '命中文档数') },
          { key: 'tfidf', label: t('TF-IDF Weight', 'TF-IDF 权重') },
        ],
        rows: terms.map((it) => ({
          term: it.term,
          documents: it.documents ?? it.df ?? 0,
          tfidf: typeof it.tfidf === 'number' ? it.tfidf.toFixed(3) : typeof it.score === 'number' ? it.score.toFixed(3) : '—',
        })),
        summary: terms.length > 0 ? `最显著特征词包括「${terms.slice(0, 5).map((it) => it.term).join('、')}」。点击柱状条可将词条追加至搜索框进行二次聚焦探索。` : '当前语料特征词不足。',
        primaryEvidenceId: terms[0]?.evidence_ref?.id,
        rowEvidenceIds: terms.map((it) => it.evidence_ref?.id),
        clickableTerms: terms.map((it) => it.term),
      };
    }

    if (pid === 'P05') {
      const sr08 = findMetric(panel, 'SR08');
      const sr29 = findMetric(panel, 'SR29');
      const topics = asList<{
        name: string;
        documents: number;
        share: number;
        terms?: Array<{ term: string }>;
        representatives?: Array<{ excerpt?: string; similarity?: number; evidence_ref?: { id?: string } }>;
        evidence_ref?: { id?: string };
      }>((p05Tab === 'reps' ? sr29?.data?.topics : sr08?.data?.topics) ?? sr08?.data?.topics);

      if (p05Tab === 'reps') {
        const repRows: Array<{ topic: string; similarity: string; excerpt: string; evidenceId?: string }> = [];
        for (const tp of topics) {
          for (const rep of (tp.representatives ?? []).slice(0, 3)) {
            repRows.push({
              topic: tp.name,
              similarity: typeof rep.similarity === 'number' ? rep.similarity.toFixed(3) : '—',
              excerpt: (rep.excerpt ?? '').slice(0, 180) + ((rep.excerpt?.length ?? 0) > 180 ? '…' : ''),
              evidenceId: rep.evidence_ref?.id ?? tp.evidence_ref?.id,
            });
          }
        }
        return {
          option: null,
          columns: [
            { key: 'topic', label: t('Topic', '所属语义主题') },
            { key: 'similarity', label: t('Centroid Sim', '质心相似度') },
            { key: 'excerpt', label: t('Representative Excerpt', '代表性原帖摘录') },
          ],
          rows: repRows.map((r) => ({ topic: r.topic, similarity: r.similarity, excerpt: r.excerpt })),
          summary: repRows.length > 0
            ? `已为 ${topics.length} 个语义主题分别选出最贴近质心的独立线程代表内容（SR29，共 ${repRows.length} 条）。`
            : sr29?.reason || '暂无语义主题代表内容。',
          primaryEvidenceId: repRows[0]?.evidenceId,
          rowEvidenceIds: repRows.map((r) => r.evidenceId),
        };
      }

      const option: EChartOption | null = topics.length > 0 ? {
        tooltip: { trigger: 'item' },
        color: [...rawColors.series],
        series: [{ name: t('Topic Docs', '主题文档数'), type: 'treemap', nodeClick: false, roam: false,
          breadcrumb: { show: false }, left: 0, right: 0, top: 8, bottom: 8,
          label: { show: true, formatter: '{b}\n{c}', overflow: 'truncate', fontSize: 12 },
          itemStyle: { gapWidth: 3, borderRadius: 4 },
          data: topics.map((tp) => ({ name: tp.name, value: tp.documents, evidenceId: tp.evidence_ref?.id })),
        }],
      } : null;
      return {
        option,
        height: topics.length >= 6 ? 310 : 230,
        columns: [
          { key: 'name', label: t('Topic Cluster', '语义主题') },
          { key: 'documents', label: t('Documents', '文档数') },
          { key: 'share', label: t('Share', '占比') },
          { key: 'keywords', label: t('Top Terms', '代表词') },
        ],
        rows: topics.map((tp) => ({
          name: tp.name,
          documents: tp.documents,
          share: pctStr(tp.share),
          keywords: (tp.terms ?? []).slice(0, 5).map((k) => k.term).join(', ') || '—',
        })),
        summary: topics.length > 0
          ? `语义向量空间共识别出 ${topics.length} 个核心主题，最大主题「${topics[0].name}」占比 ${pctStr(topics[0].share)}。`
          : sr08?.reason || '当前未生成语义主题聚类。',
        primaryEvidenceId: topics[0]?.evidence_ref?.id,
        rowEvidenceIds: topics.map((tp) => tp.evidence_ref?.id),
      };
    }

    if (pid === 'P06') {
      const sr24 = findMetric(panel, 'SR24');
      const sr25 = findMetric(panel, 'SR25');

      if (p06Tab === 'calendar') {
        const legacyDays = new Map<string, number | null>();
        if (!Array.isArray(sr24?.data?.day_totals)) for (const cell of asList<{ date: string; documents: number | null }>(sr24?.data?.cells)) {
          legacyDays.set(cell.date, typeof cell.documents === 'number' ? (legacyDays.get(cell.date) ?? 0) + cell.documents : legacyDays.get(cell.date) ?? null);
        }
        const dates = Array.isArray(sr24?.data?.day_totals)
          ? asList<{ date: string; documents: number | null; evidence_ref?: { id?: string } }>(sr24.data.day_totals)
          : [...legacyDays].sort(([a], [b]) => a.localeCompare(b)).map(([date, documents]) => ({ date, documents, evidence_ref: undefined }));
        const option: EChartOption | null = dates.length > 0 ? {
          tooltip: { trigger: 'axis' },
          grid: { left: 48, right: 20, top: 20, bottom: 28 },
          xAxis: { type: 'category', data: dates.map((d) => d.date), axisLabel: { fontSize: 10, color: colors.muted } },
          yAxis: { type: 'value', splitLine: { lineStyle: { color: colors.grid } } },
          series: [{
            name: t('Assigned Topic Docs', '归属主题文档数'),
            type: 'bar',
            itemStyle: { color: colors.primary, borderRadius: [3, 3, 0, 0] },
            data: dates.map((d) => ({ value: d.documents, evidenceId: d.evidence_ref?.id })),
          }],
        } : null;
        return {
          option,
          columns: [
            { key: 'date', label: t('Date (UTC)', '日期 (UTC)') },
            { key: 'documents', label: t('Assigned Topic Docs', '主题归属文档数') },
          ],
          rows: dates.map(({ date, documents }) => ({ date, documents })),
          summary: dates.length > 0
            ? `已按 UTC 日历聚合 ${dates.length} 天的语义主题活跃度分布（SR24）。`
            : sr24?.reason || '暂无主题日历数据。',
          rowEvidenceIds: dates.map((d) => d.evidence_ref?.id),
        };
      }

      const legacyHours = new Map<string, { weekday: number; hour: number; documents: number }>();
      if (!Array.isArray(sr25?.data?.hour_totals)) for (const cell of asList<{ weekday: number; hour: number; documents: number }>(sr25?.data?.cells)) {
        const key = `${cell.weekday}:${cell.hour}`;
        legacyHours.set(key, { ...cell, documents: (legacyHours.get(key)?.documents ?? 0) + cell.documents });
      }
      const cells = Array.isArray(sr25?.data?.hour_totals)
        ? asList<{ weekday: number; hour: number; documents: number; evidence_ref?: { id?: string } }>(sr25.data.hour_totals)
        : [...legacyHours.values()].map((cell) => ({ ...cell, evidence_ref: undefined }));
      const heatData = cells.map((cell) => ({ value: [cell.hour, cell.weekday, cell.documents], evidenceId: cell.evidence_ref?.id }));
      const maxVal = cells.reduce((max, cell) => Math.max(max, cell.documents), 1);
      const option: EChartOption | null = heatData.length > 0 ? {
        tooltip: { position: 'top' },
        grid: { left: 48, right: 20, top: 16, bottom: 32 },
        xAxis: { type: 'category', data: Array.from({ length: 24 }, (_, h) => `${h}h`), axisLabel: { fontSize: 10, color: colors.muted } },
        yAxis: { type: 'category', data: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], axisLabel: { fontSize: 10, color: colors.muted } },
        visualMap: { min: 0, max: maxVal, show: false, inRange: { color: ['#eef2ff', colors.primary] } },
        series: [{ type: 'heatmap', data: heatData }],
      } : null;
      return {
        option,
        columns: [
          { key: 'weekday', label: t('Weekday (UTC)', '星期 (UTC)') },
          { key: 'hour', label: t('Hour (UTC)', '小时 (UTC)') },
          { key: 'documents', label: t('Documents', '主题文档数') },
        ],
        rows: cells.map((cell) => ({ weekday: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][cell.weekday], hour: `${cell.hour}:00`, documents: cell.documents })),
        summary: heatData.length > 0 ? `已按 UTC 星期×小时绘制主题发帖节律热力图，峰值时段达 ${maxVal} 条讨论。` : sr25?.reason || '暂无主题时空分布数据。',
        rowEvidenceIds: cells.map((cell) => cell.evidence_ref?.id),
      };
    }

    if (pid === 'P07') {
      const sl04 = findMetric(panel, 'SL04');
      const days = asList<{ date: string; documents: number | null; baseline: number | null; z: number | null; is_anomaly?: boolean; evidence_ref?: { id?: string }; history_evidence?: { id?: string } }>(sl04?.data?.days);
      const anomalies = asList<{ date: string; documents: number; z: number; evidence_ref?: { id?: string } }>(sl04?.data?.anomalies);
      const option: EChartOption | null = days.length > 0 ? {
        tooltip: { trigger: 'axis' },
        legend: { top: 0, textStyle: { fontSize: 10, color: colors.muted } },
        grid: { left: 44, right: 20, top: 30, bottom: 28 },
        xAxis: { type: 'category', data: days.map((d) => d.date), axisLabel: { fontSize: 10, color: colors.muted } },
        yAxis: { type: 'value', splitLine: { lineStyle: { color: colors.grid } } },
        series: [
          { name: t('Observed', '实际声量'), type: 'line', smooth: false, itemStyle: { color: colors.primary }, data: days.map((d) => ({ value: d.documents ?? null, evidenceId: d.evidence_ref?.id })) },
          { name: t('Baseline', '历史基线'), type: 'line', lineStyle: { type: 'dashed', color: colors.muted }, itemStyle: { color: colors.muted }, data: days.map((d) => ({ value: typeof d.baseline === 'number' ? Math.round(d.baseline * 10) / 10 : null, evidenceId: d.history_evidence?.id })) },
        ],
      } : null;
      return {
        option,
        columns: [
          { key: 'date', label: t('Date (UTC)', '日期 (UTC)') },
          { key: 'documents', label: t('Observed', '实际声量') },
          { key: 'baseline', label: t('Rolling Baseline', '滚动基线') },
          { key: 'z', label: 'Z-Score' },
        ],
        rows: (anomalies.length > 0 ? anomalies : days.slice(-14)).map((r) => ({
          date: r.date,
          documents: r.documents ?? '—',
          baseline: 'baseline' in r && typeof r.baseline === 'number' ? r.baseline.toFixed(1) : '—',
          z: typeof r.z === 'number' ? r.z.toFixed(2) : '—',
        })),
        summary: anomalies.length > 0
          ? `检测到 ${anomalies.length} 个显著声量异常日，最高异常日 ${anomalies[0].date}（${anomalies[0].documents} 条，Z=${asNum(anomalies[0].z).toFixed(1)}）。`
          : days.some((day) => typeof day.z === 'number')
            ? `本次有 ${days.filter((day) => typeof day.z === 'number').length} 个日期具备可评估的历史基线，未检出超过阈值的突增；其余日期仍受覆盖限制。`
            : '当前没有具备完整历史基线的日期，尚不能评估异常强度；已观察声量不等于已确认没有异常。',
        primaryEvidenceId: anomalies[0]?.evidence_ref?.id,
        rowEvidenceIds: (anomalies.length ? anomalies : days.slice(-14)).map((a) => a.evidence_ref?.id),
        chartEvidenceIds: days.map((a) => a.evidence_ref?.id),
      };
    }

    if (pid === 'P08') {
      const sl17 = findMetric(panel, 'SL17');
      const sl30 = findMetric(panel, 'SL30');
      const lifecycles = asList<{
        event_id: string;
        start: string;
        peak: string;
        end: string;
        duration_days?: number;
        peak_documents?: number;
        phases?: Array<{ phase?: string; documents?: number }>;
        evidence_ref?: { id?: string };
      }>(sl17?.data?.lifecycles);
      const summaries = asList<{
        event_id: string;
        documents?: number;
        terms?: Array<string | { term?: string; label?: string }>;
      }>(sl30?.data?.summaries);
      const summaryMap = new Map(summaries.map((s) => [s.event_id, s]));
      const formatTerms = (raw?: Array<string | { term?: string; label?: string }>) =>
        (raw ?? [])
          .map((item) => (typeof item === 'string' ? item : item?.term || item?.label || ''))
          .filter(Boolean)
          .join(', ');
      return {
        option: null,
        columns: [
          { key: 'event_id', label: t('Event', '事件') },
          { key: 'window', label: t('Window (UTC)', '起止区间') },
          { key: 'peak', label: t('Peak Date', '峰值日') },
          { key: 'peak_documents', label: t('Peak Docs', '峰值声量') },
          { key: 'terms', label: t('Key Terms', '核心诱因词') },
        ],
        rows: lifecycles.map((l) => {
          const sum = summaryMap.get(l.event_id);
          const peakPhaseDocs = l.phases?.find((ph) => ph.phase === 'peak')?.documents;
          return {
            event_id: l.event_id,
            window: `${l.start} ~ ${l.end}`,
            peak: l.peak,
            peak_documents: l.peak_documents ?? peakPhaseDocs ?? sum?.documents ?? '—',
            terms: formatTerms(sum?.terms) || '—',
          };
        }),
        summary: lifecycles.length > 0 ? `共梳理出 ${lifecycles.length} 个已观察异常事件的阶段与共现词；共现词不代表已验证诱因。` : '尚未形成可展示的异常生命周期；历史基线或连续覆盖不足时，不能据此确认没有异常。',
        primaryEvidenceId: lifecycles[0]?.evidence_ref?.id,
        rowEvidenceIds: lifecycles.map((l) => l.evidence_ref?.id),
      };
    }

    if (pid === 'P09') {
      const sl07 = findMetric(panel, 'SL07');
      const sl09 = findMetric(panel, 'SL09');
      const sl08 = findMetric(panel, 'SL08');
      const labels = asList<{ label: string; documents: number; share: number; evidence_ref?: { id?: string } }>(sl07?.data?.labels ?? sl07?.data?.distribution).filter(row => row.documents > 0);
      const sentName = (lbl: string) =>
        ({
          positive: t('Positive', '正面评价'),
          negative: t('Negative', '负面评价'),
          neutral: t('Neutral', '中性陈述'),
          mixed: t('Mixed', '正负混合'),
          non_opinion: t('Factual / Objective', '客观信息'),
          unknown: t('Unclassified', '未判极性'),
        } as Record<string, string>)[lbl] ?? lbl;
      const labelColor = (lbl: string) =>
        lbl === 'positive'
          ? colors.positive
          : lbl === 'negative'
            ? colors.negative
            : lbl === 'mixed'
              ? colors.warning
              : lbl === 'neutral'
                ? colors.neutral
                : lbl === 'non_opinion'
                  ? colors.objective
                  : colors.unknown;
      const posRate = pctStr(sl09?.data?.positive_rate);
      const negRate = pctStr(sl09?.data?.negative_rate);
      const den = asNum(sl09?.data?.denominator);
      const totalDocs = labels.reduce((s, l) => s + asNum(l.documents), 0);
      const negDocs = labels.find((l) => l.label === 'negative')?.documents ?? 0;
      const negFullShare = totalDocs > 0 ? pctStr(negDocs / totalDocs) : '—';
      const option: EChartOption | null = labels.length > 0 ? {
        tooltip: { trigger: 'item', formatter: '{b}: {c} ({d}%)' },
        title: den > 0 ? {
          text: `n=${den.toLocaleString()}`,
          subtext: typeof sl08?.data?.net_sentiment === 'number' ? `NSI ${sl08.data.net_sentiment.toFixed(2)}` : t('Explicit', '明确评价'),
          left: 'center',
          top: '33%',
          textStyle: { fontSize: 15, fontWeight: 700, color: rawColors.ink },
          subtextStyle: { fontSize: 11, color: colors.muted },
        } : undefined,
        legend: { bottom: 0, textStyle: { fontSize: 11, color: colors.muted } },
        series: [{
          name: t('Documents', '文档数'),
          type: 'pie',
          radius: ['44%', '68%'],
          center: ['50%', '41%'],
          avoidLabelOverlap: true,
          label: { show: false },
          labelLine: { show: false },
          data: labels.map((l) => ({
            name: sentName(l.label),
            value: l.documents,
            evidenceId: l.evidence_ref?.id,
            itemStyle: { color: labelColor(l.label), borderRadius: 4, borderColor: '#fff', borderWidth: 1.5 },
          })),
        }],
      } : null;
      return {
        option,
        height: 240,
        columns: [
          { key: 'label', label: t('Polarity Label', '情感极性') },
          { key: 'documents', label: t('Documents', '文档数') },
          { key: 'share', label: t('Share of Corpus', '占总样本比') },
        ],
        rows: labels.map((l) => ({ label: sentName(l.label), documents: l.documents, share: pctStr(l.share) })),
        summary: totalDocs === 1
          ? t(`One item classified as ${sentName(labels[0].label)}. Check the source before interpreting it.`, `只有 1 条样本，系统归类为「${sentName(labels[0].label)}」。请核对原文，暂不判断整体口碑。`)
          : den > 0 && den < 5
          ? t(`${den} explicit opinions, ${negDocs} negative. Too few to infer overall sentiment.`,
              `明确正负评价 ${den} 条，其中负面 ${negDocs} 条。评价较少，暂不判断整体口碑。`)
          : den > 0
          ? t(
              `Of ${totalDocs.toLocaleString()} total docs, ${negDocs.toLocaleString()} are negative (${negFullShare}). Among ${den.toLocaleString()} explicit opinion docs, ${posRate} are positive and ${negRate} are negative${typeof sl08?.data?.net_sentiment === 'number' ? ` (net sentiment ${sl08.data.net_sentiment.toFixed(2)})` : ''}.`,
              `全部 ${totalDocs.toLocaleString()} 条核心样本中，负面 ${negDocs.toLocaleString()} 条（占总样本 ${negFullShare}）。在 ${den.toLocaleString()} 条明确正负评价中，正面占 ${posRate}，负面占 ${negRate}${typeof sl08?.data?.net_sentiment === 'number' ? `，净情感指数 ${sl08.data.net_sentiment.toFixed(2)}` : ''}。点击扇区可回查对应极性原文。`,
            )
          : t('Most samples are objective statements without strong positive or negative polarity.', '当前样本以客观陈述为主，未识别出足够明确的正负观点。'),
        primaryEvidenceId: extractEvidenceId(labels.find(l => l.label === 'negative')) ?? labels.map(extractEvidenceId).find(Boolean),
        rowEvidenceIds: labels.map((l) => l.evidence_ref?.id),
      };
    }

    if (pid === 'P10') {
      const pr02 = findMetric(panel, 'PR02');
      const states = asList<{ state: string; documents: number; rate: number; evidence_ref?: { id?: string } }>(pr02?.data?.states).filter(row => row.documents > 0).sort((a, b) => b.documents - a.documents);
      const option: EChartOption | null = states.length > 0 ? {
        tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
        grid: { left: 116, right: 48, top: 12, bottom: 24 },
        xAxis: { type: 'value', minInterval: 1, splitLine: { lineStyle: { color: colors.grid } } },
        yAxis: { type: 'category', inverse: true, data: states.map((s) => DEMAND_LABELS[s.state] ?? s.state), axisLabel: { fontSize: 11, color: colors.muted } },
        series: [{ name: t('Documents', '命中文档数'), type: 'bar', barMaxWidth: 20, label: { show: true, position: 'right', fontSize: 11, color: colors.muted }, itemStyle: { color: colors.primary, borderRadius: [0, 4, 4, 0] }, data: states.map((s) => s.documents) }],
      } : null;
      const hits = asNum(pr02?.data?.hits ?? pr02?.data?.documents);
      const rate = pctStr(pr02?.data?.rate);
      return {
        option,
        height: Math.max(190, Math.min(320, states.length * 30 + 54)),
        columns: [
          { key: 'state', label: t('Demand Signal', '需求信号类型') },
          { key: 'documents', label: t('Documents', '命中文档数') },
          { key: 'rate', label: t('Density', '占总样本密度') },
        ],
        rows: states.map((s) => ({ state: DEMAND_LABELS[s.state] ?? s.state, documents: s.documents, rate: pctStr(s.rate) })),
        summary: hits > 0 ? `${hits.toLocaleString()} 条原文表达了主动需求（${rate}）。同一条可涉及多类诉求，点击条形查看具体场景。`
          : '未识别到明确需求表达，可抽查用户咨询或扩大检索范围。',
        primaryEvidenceId: hits ? extractEvidenceId(pr02?.data) : undefined,
        rowEvidenceIds: states.map((s) => s.evidence_ref?.id),
      };
    }

    if (pid === 'P11') {
      if (p11Tab === 'context') {
        const metric = findMetric(panel, 'OD30');
        const contexts = asList<{ context: string; documents: number; denominator: number; rate: number | null; evidence_ref?: { id?: string } }>(metric?.data?.contexts);
        const labels: Record<string, string> = { usage: t('Usage context', '使用语境'), price: t('Price context', '价格语境'), alternatives_and_workarounds: t('Alternatives & workarounds', '替代与变通语境') };
        return {
          option: contexts.length ? { tooltip: { trigger: 'axis' }, grid: { left: 130, right: 24, top: 20, bottom: 28 },
            xAxis: { type: 'value', minInterval: 1 }, yAxis: { type: 'category', inverse: true, data: contexts.map((row) => labels[row.context] ?? row.context) },
            series: [{ type: 'bar', name: t('Documents', '命中文档'), data: contexts.map((row) => ({ value: row.documents, evidenceId: row.evidence_ref?.id })), itemStyle: { color: colors.teal } }] } : null,
          columns: [{ key: 'context', label: t('Context', '语境') }, { key: 'documents', label: t('Documents', '命中文档') },
            { key: 'denominator', label: t('Eligible population', '本行合格分母') }, { key: 'rate', label: t('Rate', '本行占比') }],
          rows: contexts.map((row) => ({ context: labels[row.context] ?? row.context, documents: row.documents, denominator: row.denominator, rate: typeof row.rate === 'number' ? pctStr(row.rate) : '—' })),
          summary: '使用与价格语境以需求/痛点合格文档为分母；替代与变通以本研究有效样本为分母。各行可重叠，只描述同篇文档共现，不代表因果或购买转化。',
          primaryEvidenceId: contexts.find((row) => row.documents > 0)?.evidence_ref?.id,
          rowEvidenceIds: contexts.map((row) => row.evidence_ref?.id),
        };
      }
      const od05 = findMetric(panel, 'OD05');
      const od06 = findMetric(panel, 'OD06');
      const activeMetric = p11Tab === 'need' ? od05 : od06;
      const issueData = od06?.data;
      const ruleBased = p11Tab === 'pain' && (asList(issueData?.issue_groups).length > 0 ||
        (issueData?.diagnostics as { method?: string } | undefined)?.method === 'product_issue_rules');
      const valOf = (c: { documents?: number; passages?: number; support?: number }) =>
        asNum(c.documents ?? c.passages ?? c.support);
      const clusters = asList<{ name: string; documents?: number; passages?: number; support?: number; rate?: number; evidence_ref?: { id?: string } }>(
        ruleBased ? issueData?.issue_groups ?? issueData?.clusters : activeMetric?.data?.clusters,
      ).filter(c => valOf(c) > 0).sort((a,b) => valOf(b) - valOf(a));
      const tied = clusters.filter(c => valOf(c) === valOf(clusters[0]));
      const topicLabel = p11Tab === 'need' ? '需求' : ruleBased ? '反馈' : '体验';
      const option: EChartOption | null = clusters.length > 0 ? {
        tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
        grid: { left: 130, right: 48, top: 12, bottom: 24 },
        xAxis: { type: 'value', minInterval: 1, splitLine: { lineStyle: { color: colors.grid } } },
        yAxis: {
          type: 'category',
          inverse: true,
          data: clusters.map((c) => PAIN_LABELS[c.name] ?? c.name),
          axisLabel: { fontSize: 11, color: colors.muted, width: 118, overflow: 'truncate' },
        },
        series: [{
          name: p11Tab === 'need' ? t('Need documents', '需求文档数') : t('Pain Docs', '痛点文档数'),
          type: 'bar',
          barMaxWidth: 20,
          label: { show: true, position: 'right', fontSize: 11, color: colors.muted },
          itemStyle: { color: p11Tab === 'need' ? colors.teal : colors.coral, borderRadius: [0, 4, 4, 0] },
          data: clusters.map(valOf),
        }],
      } : null;
      return {
        option,
        height: Math.max(190, Math.min(340, clusters.length * 30 + 54)),
        columns: [
          { key: 'name', label: p11Tab === 'need' ? t('Need Cluster (OD05)', '需求语义簇 (OD05)') : ruleBased ? t('Feedback theme', '体验主题') : t('Pain cluster', '体验语义簇') },
          { key: 'documents', label: t('Support', '支撑文档/片段数') },
          { key: 'rate', label: t('Share', '占比') },
        ],
        rows: clusters.map((c) => ({ name: PAIN_LABELS[c.name] ?? c.name, documents: valOf(c), rate: pctStr(c.rate) })),
        summary: clusters.length > 0
          ? `${ruleBased ? '按反馈用语归类' : '按语义相近的片段分组'}，共 ${clusters.length} 个${topicLabel}主题。${tied.length > 1
            ? `${tied.length} 个主题并列，各有 ${valOf(clusters[0])} 条原文`
            : `「${PAIN_LABELS[clusters[0].name] ?? clusters[0].name}」有 ${valOf(clusters[0])} 条原文`}。同篇可能涉及多个主题。`
          : p11Tab === 'need' ? '当前样本不足以形成需求主题，可查看主动需求及原文。' : '当前未形成明确的体验主题，可抽查原文。',
        primaryEvidenceId: clusters[0]?.evidence_ref?.id,
        rowEvidenceIds: clusters.map((c) => c.evidence_ref?.id),
      };
    }

    // P12: Price & Purchase Stages
    if (pid === 'P12') {
      const pr24 = findMetric(panel, 'PR24');
      const mi24 = findMetric(panel, 'MI24');
      const mi28 = findMetric(panel, 'MI28');
      const omitted = asNum(mi24?.data?.omitted_mentions);
      if (p12Tab === 'quotes') {
        const quotes = asList<{ raw?: string; evidence_ref?: { id?: string } }>(mi24?.data?.omitted_examples)
          .filter(row => row.raw);
        return {
          option: null,
          columns: [
            { key: 'amount', label: t('As written', '原文金额') },
            { key: 'reason', label: t('What to verify', '待核实信息') },
          ],
          rows: quotes.map(row => ({ amount: row.raw, reason: /^[$¥￥]/.test(row.raw!)
            ? t('Currency not specified', '货币符号无法确定币种') : t('Check item, currency and role', '商品、币种或金额用途不明确') })),
          summary: t(`${omitted} mentions excluded from comparisons. Showing ${quotes.length} examples.`,
            `${omitted} 次金额提及未纳入比价。列出 ${quotes.length} 条示例，请逐条核对原文。`),
          primaryEvidenceId: (mi24?.data?.omitted_evidence as { id?: string } | undefined)?.id,
          rowEvidenceIds: quotes.map(row => row.evidence_ref?.id),
        };
      }
      if (p12Tab === 'prices') {
        const cohorts = asList<{ cohort?: string; currency?: string; period?: string; target?: string; target_label?: string; kind?: string; amount_role?: string;
          mentions?: number; observations?: number; min?: number; median?: number; max?: number; evidence_ref?: { id?: string };
          buckets?: Array<{ lower: number; upper: number; inclusive_upper: boolean; mentions: number; evidence_ref?: { id?: string } }> }>(
          mi24?.data?.cohorts,
        );
        const selected = cohorts[Math.min(priceCohortIndex, cohorts.length - 1)];
        const buckets = selected?.buckets ?? [];
        const cohortLabel = (cohort: typeof selected) => priceCohortLabel(cohort, lang);
        const option: EChartOption | null = buckets.length > 1 ? {
          tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
          grid: { left: 48, right: 24, top: 36, bottom: 56 },
          xAxis: { type: 'category', name: selected.currency, data: buckets.map((bucket) => `[${bucket.lower.toFixed(2)}, ${bucket.upper.toFixed(2)}${bucket.inclusive_upper ? ']' : ')'}`), axisLabel: { fontSize: 10, rotate: buckets.length > 5 ? 20 : 0 } },
          yAxis: { type: 'value', name: t('Amount mentions', '金额提及次数'), minInterval: 1, splitLine: { lineStyle: { color: colors.grid } } },
          series: [{ name: cohortLabel(selected), type: 'bar', barMaxWidth: 36, itemStyle: { color: colors.amber },
            label: { show: true, position: 'top' }, data: buckets.map((bucket) => ({ value: bucket.mentions, evidenceId: bucket.evidence_ref?.id })) }],
        } : null;
        return {
          option,
          columns: [
            { key: 'cohort', label: t('Currency / Period', '币种 / 周期') },
            { key: 'mentions', label: t('Mentions', '提及次数') },
            { key: 'min', label: t('Min', '最低') },
            { key: 'median', label: t('Median', '中位数') },
            { key: 'max', label: t('Max', '最高') },
          ],
          rows: cohorts.map((c) => ({
            cohort: cohortLabel(c),
            mentions: c.observations ?? c.mentions ?? 0,
            min: c.min ?? '—',
            median: c.median ?? '—',
            max: c.max ?? '—',
          })),
          summary: cohorts.length > 0
            ? `有 ${cohorts.length} 个价格组，按商品、币种、周期、用途与金额端点区分。另有 ${omitted} 次金额未计入。价格讨论不等同于成交。`
            : `有 ${asNum(pr24?.data?.documents)} 条价格讨论，暂未形成可比较的金额组。`,
          primaryEvidenceId: selected?.evidence_ref?.id ?? extractEvidenceId(pr24?.data),
          rowEvidenceIds: cohorts.map((c) => c.evidence_ref?.id),
        };
      }
      const stages = asList<{ stage: string; documents: number; rate: number; evidence_ref?: { id?: string } }>(mi28?.data?.stages).filter(row => row.documents > 0);
      const option: EChartOption | null = stages.length > 0 ? {
        tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
        grid: { left: 118, right: 30, top: 16, bottom: 24 },
        xAxis: { type: 'value', minInterval: 1, splitLine: { lineStyle: { color: colors.grid } } },
        yAxis: { type: 'category', inverse: true, data: stages.map((s) => STAGE_LABELS[s.stage] ?? s.stage), axisLabel: { fontSize: 11, color: colors.muted } },
        series: [{ name: t('Documents', '命中文档数'), type: 'bar', barMaxWidth: 20, itemStyle: { color: colors.primary, borderRadius: [0, 4, 4, 0] }, data: stages.map((s) => s.documents) }],
      } : null;
      return {
        option,
        columns: [
          { key: 'stage', label: t('Purchase Stage', '购买决策阶段') },
          { key: 'documents', label: t('Documents', '命中文档数') },
          { key: 'rate', label: t('Share', '占总样本比') },
        ],
        rows: stages.map((s) => ({ stage: STAGE_LABELS[s.stage] ?? s.stage, documents: s.documents, rate: pctStr(s.rate) })),
        summary: `价格讨论 ${asNum(pr24?.data?.documents)} 条（${pctStr(pr24?.data?.rate)}）。同一条原文可涉及多个阶段，各阶段数量不能用来估计转化率。`,
        primaryEvidenceId: stages[0]?.evidence_ref?.id,
        rowEvidenceIds: stages.map((s) => s.evidence_ref?.id),
      };
    }

    if (pid === 'P13') {
      const mi05 = findMetric(panel, 'MI05');
      const mi06 = findMetric(panel, 'MI06');
      const mi07 = findMetric(panel, 'MI07');
      const mi14 = findMetric(panel, 'MI14');
      const mi13 = findMetric(panel, 'MI13');

      if (p13Tab === 'compare') {
        const pairs = asList<{
          brand_a: string;
          brand_b: string;
          relation_type: string;
          direction: string;
          documents: number;
          evidence_ref?: { id?: string };
        }>(mi14?.data?.pairs);
        const relLabel: Record<string, string> = { switch: '切换/替换', alternative: '平替/对比优劣', compare: '直接对比' };
        return {
          option: null,
          columns: [
            { key: 'pair', label: t('Competitor Pair', '竞品对') },
            { key: 'rel', label: t('Relation', '比较类型') },
            { key: 'documents', label: t('Docs', '命中篇数') },
          ],
          rows: pairs.map((p) => ({
            pair: p.direction === 'directed' ? `${p.brand_a} → ${p.brand_b}` : `${p.brand_a} vs ${p.brand_b}`,
            rel: relLabel[p.relation_type] ?? p.relation_type,
            documents: p.documents,
          })),
          summary: pairs.length > 0
            ? `共识别出 ${pairs.length} 组同句直接竞品对比/切换关系（MI14，涉及 ${asNum(mi14?.data?.total_comparison_documents)} 篇讨论），已与普通共提（MI13）严格分层。`
            : mi14?.reason || '当前样本中未检测到显式同句品牌对比关系。',
          primaryEvidenceId: pairs[0]?.evidence_ref?.id,
          rowEvidenceIds: pairs.map((p) => p.evidence_ref?.id),
        };
      }

      if (p13Tab === 'cooccur') {
        const edges = asList<{ brand_a: string; brand_b: string; co_documents: number; lift: number; npmi: number; evidence_ref?: { id?: string } }>(mi13?.data?.edges);
        const nodes = [...new Set(edges.flatMap((edge) => [edge.brand_a, edge.brand_b]))];
        return {
          option: edges.length ? {
            tooltip: { trigger: 'item' },
            series: [{ type: 'graph', layout: 'circular', roam: true,
              data: nodes.map((name) => ({ id: name, name, symbolSize: 30, itemStyle: { color: colors.teal } })),
              links: edges.map((edge) => ({ source: edge.brand_a, target: edge.brand_b, value: edge.co_documents,
                evidenceId: edge.evidence_ref?.id, lineStyle: { width: Math.min(8, 1 + Math.sqrt(edge.co_documents)), color: colors.primary } })),
              label: { show: true, color: colors.muted }, edgeLabel: { show: true, formatter: '{c}' }, emphasis: { focus: 'adjacency' },
            }],
          } : null,
          columns: [
            { key: 'pair', label: t('Co-occurring Pair', '共提品牌对') },
            { key: 'co_documents', label: t('Co-docs', '共提篇数') },
            { key: 'lift', label: 'Lift' },
            { key: 'npmi', label: 'NPMI' },
          ],
          rows: edges.map((e) => ({ pair: `${e.brand_a} × ${e.brand_b}`, co_documents: e.co_documents, lift: e.lift.toFixed(2), npmi: e.npmi.toFixed(2) })),
          summary: edges.length > 0
            ? `共发现 ${edges.length} 组文档级品牌共提关联（MI13），仅供观察品牌生态共现强度，不等同于直接竞争替代。`
            : mi13?.reason || '当前样本品牌共提对少于 2 组。',
          primaryEvidenceId: edges[0]?.evidence_ref?.id,
          rowEvidenceIds: edges.map((e) => e.evidence_ref?.id),
        };
      }

      const brands = asList<{
        brand: string;
        documents: number;
        sov_share: number;
        coverage_rate: number;
        aliases_matched?: string[];
        evidence_ref?: { id?: string };
      }>(mi06?.data?.brands ?? mi05?.data?.brands).slice(0, 12);
      const option: EChartOption | null = brands.length > 0 ? {
        tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
        grid: { left: 120, right: 48, top: 12, bottom: 24 },
        xAxis: { type: 'value', minInterval: 1, splitLine: { lineStyle: { color: colors.grid } } },
        yAxis: { type: 'category', inverse: true, data: brands.map((b) => b.brand), axisLabel: { fontSize: 11, color: colors.muted, width: 108, overflow: 'truncate' } },
        series: [{ name: t('Brand Mentions', '品牌提及篇数'), type: 'bar', barMaxWidth: 20, label: { show: true, position: 'right', fontSize: 11, color: colors.muted }, itemStyle: { color: colors.teal, borderRadius: [0, 4, 4, 0] }, data: brands.map((b) => b.documents) }],
      } : null;
      return {
        option,
        height: Math.max(190, Math.min(340, brands.length * 30 + 54)),
        columns: [
          { key: 'brand', label: t('Brand', '规范品牌') },
          { key: 'documents', label: t('Mentions', '提及篇数') },
          { key: 'sov', label: t('SOV (MI06)', '声量份额') },
          { key: 'cov', label: t('Doc Coverage', '文档覆盖率') },
        ],
        rows: brands.map((b) => ({ brand: b.brand, documents: b.documents, sov: pctStr(b.sov_share), cov: pctStr(b.coverage_rate) })),
        summary: brands.length > 0
          ? `共识别 ${asNum(mi07?.data?.distinct_brands) || brands.length} 个品牌，品牌提及覆盖率 ${pctStr(mi07?.data?.coverage_rate)}（未匹配品牌占 ${pctStr(mi07?.data?.unmatched_rate)}）；声量份额 Top 1 为「${brands[0].brand}」（${pctStr(brands[0].sov_share)}）。`
          : mi05?.reason || '当前样本未命中已知品牌词表。',
        primaryEvidenceId: brands[0]?.evidence_ref?.id ?? extractEvidenceId(mi07?.data),
        rowEvidenceIds: brands.map((b) => b.evidence_ref?.id),
      };
    }

    if (pid === 'P14') {
      const mi19 = findMetric(panel, 'MI19');
      const pr07 = findMetric(panel, 'PR07');
      const pr13 = findMetric(panel, 'PR13');
      const od16 = findMetric(panel, 'OD16');

      if (p14Tab === 'attr') {
        const attrs = asList<{
          attribute: string;
          documents: number;
          positive: number;
          negative: number;
          negative_rate: number | null;
          opinion_denominator: number;
          low_support?: boolean;
          evidence_ref?: { id?: string };
        }>(pr07?.data?.attributes).slice(0, 12);
        const rated = attrs.filter((a) => typeof a.negative_rate === 'number');
        const option: EChartOption | null = rated.length > 0 ? {
          tooltip: { trigger: 'item' },
          grid: { left: 64, right: 36, top: 36, bottom: 48 },
          xAxis: { type: 'value', name: t('Mentioned documents', '属性提及文档'), nameLocation: 'middle', nameGap: 30, splitLine: { lineStyle: { color: colors.grid } } },
          yAxis: { type: 'value', name: t('Negative among explicit opinions', '明确正负评价中的负面率'), min: 0, max: 100, axisLabel: { formatter: '{value}%' }, splitLine: { lineStyle: { color: colors.grid } } },
          series: [{ name: t('Opportunities to validate', '待验证机会'), type: 'scatter',
            label: { show: true, position: 'top', formatter: '{b}', fontSize: 10, color: colors.muted },
            labelLayout: { hideOverlap: true },
            data: rated.map((a) => ({ name: a.attribute, value: [a.documents, Number(((a.negative_rate ?? 0) * 100).toFixed(1)), a.opinion_denominator],
              evidenceId: a.evidence_ref?.id, symbolSize: Math.min(48, 10 + Math.sqrt(a.opinion_denominator) * 3),
              label: { show: !a.low_support },
              itemStyle: { color: a.low_support ? colors.muted : colors.coral, opacity: a.low_support ? 0.4 : 0.8 } })),
          }],
        } : null;
        return {
          option,
          columns: [
            { key: 'attribute', label: t('Attribute', '产品属性') },
            { key: 'documents', label: t('Mentions', '提及篇数') },
            { key: 'posNeg', label: t('Pos / Neg', '正 / 负') },
            { key: 'negRate', label: t('Neg Rate', '负面率') },
            { key: 'denominator', label: t('Explicit opinion N', '明确正负评价分母') },
          ],
          rows: attrs.map((a) => ({
            attribute: `${a.attribute}${a.low_support ? ' (低样本)' : ''}`,
            documents: a.documents,
            posNeg: `${a.positive} / ${a.negative}`,
            negRate: typeof a.negative_rate === 'number' ? pctStr(a.negative_rate) : '无明确极性',
            denominator: a.opinion_denominator,
          })),
          summary: rated.length > 0
            ? `横轴为属性提及文档数，纵轴为明确正负评价中的负面率，气泡大小为该属性明确正负评价数；低支持量以淡色标记。这些是待验证机会，不能据此推断市场规模。`
            : pr07?.reason || '暂无足够属性级正负评价。',
          primaryEvidenceId: rated[0]?.evidence_ref?.id ?? attrs[0]?.evidence_ref?.id,
          rowEvidenceIds: attrs.map((a) => a.evidence_ref?.id),
          chartEvidenceIds: rated.map((a) => a.evidence_ref?.id),
        };
      }

      if (p14Tab === 'scenario') {
        const scens = asList<{
          scenario: string;
          documents: number;
          demand_documents: number;
          pain_documents: number;
          demand_rate: number;
          evidence_ref?: { id?: string };
        }>(pr13?.data?.scenarios).slice(0, 12);
        const option: EChartOption | null = scens.length > 0 ? {
          tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
          legend: { top: 0, textStyle: { fontSize: 11, color: colors.muted } },
          grid: { left: 112, right: 24, top: 28, bottom: 24 },
          xAxis: { type: 'value', splitLine: { lineStyle: { color: colors.grid } } },
          yAxis: { type: 'category', inverse: true, data: scens.map((s) => s.scenario), axisLabel: { fontSize: 11, color: colors.muted } },
          series: [
            { name: t('All Mentions', '全部场景提及'), type: 'bar', barMaxWidth: 14, itemStyle: { color: rawColors.series[0], borderRadius: [0, 3, 3, 0] }, data: scens.map((s) => s.documents) },
            { name: t('Active Demand', '场景主动需求'), type: 'bar', barMaxWidth: 14, itemStyle: { color: rawColors.series[2], borderRadius: [0, 3, 3, 0] }, data: scens.map((s) => s.demand_documents) },
          ],
        } : null;
        return {
          option,
          columns: [
            { key: 'scenario', label: t('Usage Scenario', '使用场景') },
            { key: 'documents', label: t('All Mentions', '全部提及') },
            { key: 'demand', label: t('Active Demand', '明确需求') },
            { key: 'pain', label: t('Pain Docs', '痛点篇数') },
          ],
          rows: scens.map((s) => ({ scenario: s.scenario, documents: s.documents, demand: `${s.demand_documents} (${pctStr(s.demand_rate)})`, pain: s.pain_documents })),
          summary: scens.length > 0
            ? `使用场景需求分布（PR13，多标签可重叠）：高频场景为「${scens[0].scenario}」（${scens[0].documents} 篇提及，其中 ${scens[0].demand_documents} 篇含主动需求）。`
            : pr13?.reason || '当前样本未识别出明确使用场景。',
          primaryEvidenceId: scens[0]?.evidence_ref?.id,
          rowEvidenceIds: scens.map((s) => s.evidence_ref?.id),
        };
      }

      if (p14Tab === 'workaround') {
        const cats = asList<{ category: string; documents: number; resolved_count: number; evidence_ref?: { id?: string } }>(od16?.data?.categories);
        const cases = asList<{ category: string; excerpt: string; resolution_status: string; evidence_ref?: { id?: string } }>(od16?.data?.cases);
        return {
          option: null,
          columns: [
            { key: 'category', label: t('Workaround Type', '变通类别') },
            { key: 'status', label: t('Status', '状态') },
            { key: 'excerpt', label: t('User Workaround Excerpt', '用户变通/自制原话') },
          ],
          rows: cases.map((c) => ({
            category: c.category,
            status: c.resolution_status === 'resolved' ? '用户自述有效（待验证）' : '绕行使用中（未确认效果）',
            excerpt: c.excerpt.slice(0, 160),
          })),
          summary: cases.length > 0
            ? `共提取 ${asNum(od16?.data?.documents)} 篇用户变通/自制/第三方替代方案（OD16，占样本 ${pctStr(od16?.data?.rate)}），可用于定位产品原生能力缺口。`
            : od16?.reason || '当前样本未检测到显著用户变通方案。',
          primaryEvidenceId: cats[0]?.evidence_ref?.id ?? extractEvidenceId(od16?.data),
          rowEvidenceIds: cases.map((c) => c.evidence_ref?.id),
        };
      }

      // Default P14 tab: MI19 Brand × Attribute Sentiment Heatmap
      const brands = asList<string>(mi19?.data?.brands);
      const attrs = asList<string>(mi19?.data?.attributes);
      const cells = asList<{
        brand: string;
        attribute: string;
        documents: number;
        positive: number;
        negative: number;
        opinion_denominator: number;
        net_sentiment: number | null;
        low_support?: boolean;
        evidence_ref?: { id?: string };
      }>(mi19?.data?.cells);
      const ratedCells = cells.filter((c) => typeof c.net_sentiment === 'number');
      const hmData = ratedCells.map((c) => ({ value: [attrs.indexOf(c.attribute), brands.indexOf(c.brand), c.net_sentiment], evidenceId: c.evidence_ref?.id }));
      const option: EChartOption | null = brands.length > 0 && attrs.length > 0 && hmData.length > 0 ? {
        tooltip: { position: 'top' },
        grid: { left: 108, right: 20, top: 14, bottom: 52 },
        xAxis: { type: 'category', data: attrs, splitArea: { show: true }, axisLabel: { fontSize: 10.5, color: colors.muted, rotate: attrs.length > 5 ? 20 : 0 } },
        yAxis: { type: 'category', data: brands, splitArea: { show: true }, axisLabel: { fontSize: 11, color: colors.muted } },
        visualMap: {
          min: -1,
          max: 1,
          orient: 'horizontal',
          left: 'center',
          bottom: 0,
          itemHeight: 80,
          itemWidth: 10,
          inRange: { color: ['#a43837', '#e79e9d', '#f8f9f7', '#7bc4b4', '#176b50'] },
        },
        series: [{ name: t('Net Sentiment', '净情感指数'), type: 'heatmap', data: hmData, label: { show: true, fontSize: 10.5, color: '#20271f' } }],
      } : null;
      return {
        option,
        height: Math.max(240, Math.min(380, brands.length * 38 + 90)),
        columns: [
          { key: 'brand', label: t('Brand', '品牌') },
          { key: 'attribute', label: t('Attribute', '属性') },
          { key: 'posNeg', label: t('Pos / Neg', '正 / 负') },
          { key: 'nsi', label: t('Net Sentiment', '净情感 [-1,+1]') },
        ],
        rows: cells.map((c) => ({
          brand: c.brand,
          attribute: `${c.attribute}${c.low_support ? ' (低样本)' : ''}`,
          posNeg: `${c.positive} / ${c.negative}`,
          nsi: typeof c.net_sentiment === 'number' ? (c.net_sentiment >= 0 ? `+${c.net_sentiment.toFixed(2)}` : c.net_sentiment.toFixed(2)) : '无明确极性',
        })),
        summary: cells.length > 0
          ? `品牌×属性情感矩阵（MI19，分句目标归属）共覆盖 ${brands.length} 个品牌 × ${attrs.length} 项属性（${cells.length} 个有效单元格），颜色由红（-1）至青（+1）表示净情感指数。`
          : mi19?.reason || '当前样本的品牌×属性共现评价不足。',
        primaryEvidenceId: ratedCells[0]?.evidence_ref?.id ?? cells[0]?.evidence_ref?.id,
        rowEvidenceIds: cells.map((c) => c.evidence_ref?.id),
        chartEvidenceIds: ratedCells.map((c) => c.evidence_ref?.id),
      };
    }

    return {
      option: null,
      columns: [],
      rows: [],
      summary: '暂无可用面板数据。',
      rowEvidenceIds: [],
    };
  }, [panel, p01Grain, p03Tab, p04Tab, p05Tab, p06Tab, p11Tab, p12Tab, priceCohortIndex, p13Tab, p14Tab, colors, rawColors.ink, rawColors.series, sourceProfile, t, lang]);

  const block = useMemo(
    () => buildAdapterBlock(panel, sourceProfile, built.summary, glossaryNotes, generatedAt),
    [panel, sourceProfile, built.summary, glossaryNotes, generatedAt],
  );

  const controls = useMemo(() => {
    if (panel.panel_id === 'P01') {
      const hasSl02 = findMetric(panel, 'SL02')?.state === 'ready';
      return (
        <ToggleGroup value={[p01Grain]} onValueChange={(v) => { const next = v[v.length - 1]; if (next === 'days' || next === 'weeks' || next === 'months' || next === 'sl02') setP01Grain(next); }}>
          <ToggleGroupItem value="days">{t('Daily', '按日')}</ToggleGroupItem>
          <ToggleGroupItem value="weeks">{t('Weekly', '按周')}</ToggleGroupItem>
          <ToggleGroupItem value="months">{t('Monthly', '按月')}</ToggleGroupItem>
          {hasSl02 && <ToggleGroupItem value="sl02">{t('Archive Query Hit Rate (SL02)', '归档检索命中率')}</ToggleGroupItem>}
        </ToggleGroup>
      );
    }
    if (panel.panel_id === 'P03') {
      return (
        <ToggleGroup value={[p03Tab]} onValueChange={(v) => { const next = v[v.length - 1]; if (next === 'groups' || next === 'engagement') setP03Tab(next); }}>
          <ToggleGroupItem value="groups">{t('Groups', '分组份额')}</ToggleGroupItem>
          <ToggleGroupItem value="engagement">{t('Engagement', '独立互动分位')}</ToggleGroupItem>
        </ToggleGroup>
      );
    }
    if (panel.panel_id === 'P04') {
      return (
        <ToggleGroup value={[p04Tab]} onValueChange={(v) => { const next = v[v.length - 1]; if (next === 'terms' || next === 'diff' || next === 'phrases') setP04Tab(next); }}>
          <ToggleGroupItem value="terms">{t('Distinctive Terms', '核心特征词')}</ToggleGroupItem>
          <ToggleGroupItem value="diff">{t('Group Diff (SR05)', '组间差异词')}</ToggleGroupItem>
          <ToggleGroupItem value="phrases">{t('Collocations', '多词搭配')}</ToggleGroupItem>
        </ToggleGroup>
      );
    }
    if (panel.panel_id === 'P05') {
      return (
        <ToggleGroup value={[p05Tab]} onValueChange={(v) => { const next = v[v.length - 1]; if (next === 'topics' || next === 'reps') setP05Tab(next); }}>
          <ToggleGroupItem value="topics">{t('Topic Space', '主题分布')}</ToggleGroupItem>
          <ToggleGroupItem value="reps">{t('Representatives (SR29)', '主题代表原帖')}</ToggleGroupItem>
        </ToggleGroup>
      );
    }
    if (panel.panel_id === 'P06') {
      return (
        <ToggleGroup value={[p06Tab]} onValueChange={(v) => { const next = v[v.length - 1]; if (next === 'weekhour' || next === 'calendar') setP06Tab(next); }}>
          <ToggleGroupItem value="weekhour">{t('Weekday × Hour', '星期×小时热力')}</ToggleGroupItem>
          <ToggleGroupItem value="calendar">{t('Daily Calendar (SR24)', '主题日历')}</ToggleGroupItem>
        </ToggleGroup>
      );
    }
    if (panel.panel_id === 'P11') {
      return (
        <ToggleGroup value={[p11Tab]} onValueChange={(v) => { const next = v[v.length - 1]; if (next === 'pain' || next === 'semantic' || next === 'need' || next === 'context') setP11Tab(next); }}>
          <ToggleGroupItem value="pain">{t('Product feedback', '体验线索')}</ToggleGroupItem>
          {asList(findMetric(panel, 'OD06')?.data?.issue_groups).length > 0 && <ToggleGroupItem value="semantic">{t('Pain clusters', '语义聚类')}</ToggleGroupItem>}
          {asList(findMetric(panel, 'OD05')?.data?.clusters).length > 0 && <ToggleGroupItem value="need">{t('Need clusters', '需求主题')}</ToggleGroupItem>}
          {asList(findMetric(panel, 'OD30')?.data?.contexts).length > 0 && <ToggleGroupItem value="context">{t('Usage & price context', '使用与价格语境')}</ToggleGroupItem>}
        </ToggleGroup>
      );
    }
    if (panel.panel_id === 'P12') {
      const cohorts = asList<{ cohort?: string; currency?: string; period?: string; target?: string; target_label?: string; kind?: string; amount_role?: string }>(findMetric(panel, 'MI24')?.data?.cohorts);
      return (
        <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup value={[p12Tab]} onValueChange={(v) => { const next = v[v.length - 1]; if (next === 'stages' || next === 'prices' || next === 'quotes') setP12Tab(next); }}>
          <ToggleGroupItem value="stages">{t('Purchase Stages', '购买决策阶段')}</ToggleGroupItem>
          {cohorts.length > 0 && <ToggleGroupItem value="prices">{t('Price groups', '价格分组')}</ToggleGroupItem>}
          {asList(findMetric(panel, 'MI24')?.data?.omitted_examples).length > 0 && <ToggleGroupItem value="quotes">{t('Unverified prices', '待核实金额')}</ToggleGroupItem>}
        </ToggleGroup>
        {p12Tab === 'prices' && cohorts.length > 0 && <Select controlSize="sm" aria-label={t('Independent price cohort', '独立价格分组')} className="max-w-full" value={Math.min(priceCohortIndex, cohorts.length - 1)} onChange={(event) => setPriceCohortIndex(Number(event.target.value))}>
          {cohorts.map((cohort, index) => <option key={index} value={index}>{priceCohortLabel(cohort, lang)}</option>)}
        </Select>}
        </div>
      );
    }
    if (panel.panel_id === 'P13') {
      return (
        <ToggleGroup value={[p13Tab]} onValueChange={(v) => { const next = v[v.length - 1]; if (next === 'sov' || next === 'compare' || next === 'cooccur') setP13Tab(next); }}>
          <ToggleGroupItem value="sov">{t('Brand SOV', '品牌份额')}</ToggleGroupItem>
          <ToggleGroupItem value="compare">{t('Direct Compare', '直接竞品对比')}</ToggleGroupItem>
          <ToggleGroupItem value="cooccur">{t('Co-occurrence', '共提网络')}</ToggleGroupItem>
        </ToggleGroup>
      );
    }
    if (panel.panel_id === 'P14') {
      return (
        <ToggleGroup value={[p14Tab]} onValueChange={(v) => { const next = v[v.length - 1]; if (next === 'matrix' || next === 'attr' || next === 'scenario' || next === 'workaround') setP14Tab(next); }}>
          {topic !== 'related' && topic !== 'needs' && topic !== 'opportunities' && <ToggleGroupItem value="matrix">{t('Brand × Attr', '品牌×属性热力')}</ToggleGroupItem>}
          {topic !== 'related' && topic !== 'needs' && <ToggleGroupItem value="attr">{t('Opportunities to validate', '属性机会矩阵')}</ToggleGroupItem>}
          {topic !== 'brands' && topic !== 'opportunities' && <ToggleGroupItem value="scenario">{t('Scenarios', '使用场景需求')}</ToggleGroupItem>}
          {topic !== 'needs' && topic !== 'brands' && <ToggleGroupItem value="workaround">{t('Workarounds', '用户变通方案')}</ToggleGroupItem>}
        </ToggleGroup>
      );
    }
    return null;
  }, [panel, topic, p01Grain, p03Tab, p04Tab, p05Tab, p06Tab, p11Tab, p12Tab, priceCohortIndex, p13Tab, p14Tab, t, lang]);

  const onChartEvents = useMemo(
    () => ({
      click: (params: unknown) => {
        const point = params as { componentType?: string; dataIndex?: number; seriesType?: string; data?: { evidenceId?: string } };
        if (point.componentType !== 'series') return;
        if (point.data && Object.hasOwn(point.data, 'evidenceId')) {
          if (point.data.evidenceId) onOpenEvidence(point.data.evidenceId, `${t(meta.titleEn, meta.titleZh)} · 证据下钻`);
          return;
        }
        if (point.seriesType === 'graph') return;
        if (point.seriesType === 'treemap') return;
        const idx = point.dataIndex ?? -1;
        if (idx < 0) return;
        const evId = (built.chartEvidenceIds ?? built.rowEvidenceIds)[idx];
        if (evId) {
          onOpenEvidence(evId, `${t(meta.titleEn, meta.titleZh)} · 证据下钻`);
          return;
        }
        const term = built.clickableTerms?.[idx];
        if (term && onRefineQuery) {
          onRefineQuery(term);
        }
      },
    }),
    [built.rowEvidenceIds, built.chartEvidenceIds, built.clickableTerms, meta.titleEn, meta.titleZh, onOpenEvidence, onRefineQuery, t],
  );

  const metricStateBadges = (
    <div className="flex flex-wrap items-center gap-1.5">
      {studyId && built.primaryEvidenceId && (
        <ResearchAssetButton
          input={{
            kind: 'finding',
            studyId,
            evidenceId: built.primaryEvidenceId,
            projectId,
          }}
        />
      )}
      {headerExtras}
    </div>
  );

  return (
    <AnalysisChartCard
      title={topic === 'related' ? panel.panel_id === 'P10' ? t('Related active needs', '关联资料中的主动需求') : t('Related scenarios & workarounds', '关联场景与变通方案') : t(meta.titleEn, meta.titleZh)}
      subtitle={topic === 'related' ? t('Separate related sample; opportunities to validate.', '关联样本独立计算，作为待验证机会线索。') : t(meta.subtitleEn, meta.subtitleZh)}
      block={block}
      projectName={`Explore · ${sourceProfile.sourceLabel}`}
      keywordLabels={query ? [query] : [t('All', '全量')]}
      option={built.option}
      height={built.height ?? 240}
      columns={built.columns}
      rows={built.rows}
      rowEvidenceIds={built.rowEvidenceIds}
      onRowEvidence={(id, row) => onOpenEvidence(id, `${t(meta.titleEn, meta.titleZh)} · ${Object.values(row).slice(0, 2).join(' · ')}`)}
      controls={controls}
      headerExtras={metricStateBadges}
      tableOnly={!built.option}
      onChartEvents={onChartEvents}
      onTraceEvidence={
        built.primaryEvidenceId
          ? () => onOpenEvidence(built.primaryEvidenceId!, `${t(meta.titleEn, meta.titleZh)} · 精确证据`)
          : undefined
      }
      traceLabel={t('Inspect evidence', '回查原文证据')}
    />
  );
}
