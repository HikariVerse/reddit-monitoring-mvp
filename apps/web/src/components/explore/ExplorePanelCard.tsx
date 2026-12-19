import React, { useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { AnalysisBlock } from '@/contracts/research';
import type {
  ExploreMetricResult,
  ExplorePanelResult,
  ExploreSourceProfile,
} from '../../../../../packages/contracts/src/explore';
import { useI18n } from '@/i18n/translations';
import { resolutionGroup } from '../../../../../packages/contracts/src/resolution-groups';
import { modelLink } from '../../../../../packages/contracts/src/model-links';
import { priceCohortLabel } from '../../../../../packages/contracts/src/price-presentation';
import { topicExpressions, demandZh as DEMAND_LABELS } from '../../../../../packages/contracts/src/panel-comparisons';
import { directSignals, intent } from '../../../../../packages/contracts/src/explore-intent';
import type { ExportTableColumn } from '@/lib/researchExport';
import { useChartColors } from '../charts/chartUtils';
import { mixHex } from '../../styles/themes';
import type { EChartOption } from '../charts/EChartBox';
import { AnalysisChartCard } from '../research/AnalysisChartCard';
import { ResearchAssetButton } from './ResearchAssetButton';
import { ToggleGroup, ToggleGroupItem } from '../ui/toggle-group';
import { Select } from '../ui/select';
import { Button } from '../ui/button';
import { EXPLORE_PANEL_META } from './explorePanelMeta';
import { ledgerPerMillion, bucketDocuments, explicitOpinion, panelMeters, panelView, volumePeriods, topicContributions, rankedTerms, observedAlerts, panelEvidence as extractEvidenceId, boundPoint, clickedEvidence } from './panelVisuals';
import { FeedbackMatrix } from './FeedbackMatrix';
import { RankedSignalBars, SentimentVisualCard } from './ExploreBespokeVisuals';
import './panelVisuals.css';

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.trim().replace('#', '');
  if (clean.length === 6) {
    const r = Number.parseInt(clean.slice(0, 2), 16);
    const g = Number.parseInt(clean.slice(2, 4), 16);
    const b = Number.parseInt(clean.slice(4, 6), 16);
    if ([r, g, b].every(Number.isFinite)) return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return hex;
}

function areaGradient(color: string, topAlpha = 0.2, bottomAlpha = 0.01) {
  return {
    type: 'linear' as const,
    x: 0,
    y: 0,
    x2: 0,
    y2: 1,
    colorStops: [
      { offset: 0, color: hexToRgba(color, topAlpha) },
      { offset: 1, color: hexToRgba(color, bottomAlpha) },
    ],
  };
}

function asList<T = Record<string, unknown>>(val: unknown): T[] {
  return Array.isArray(val) ? (val as T[]) : [];
}

function asNum(val: unknown): number {
  return typeof val === 'number' && Number.isFinite(val) ? val : 0;
}

function pctStr(rate: unknown): string {
  return typeof rate === 'number' && Number.isFinite(rate) ? `${(rate * 100).toFixed(1)}%` : '—';
}

function quantile(value:unknown) {
  return typeof value==='number' && Number.isFinite(value) ? Math.round(value*10)/10 : null;
}

function findMetric(panel: ExplorePanelResult, id: string): ExploreMetricResult | undefined {
  return panel.metrics.find((m) => m.metric_id === id);
}

function record(value: unknown) {
  return value && typeof value === 'object' ? value as Record<string, unknown> : undefined;
}

function buildAdapterBlock(
  panel: ExplorePanelResult,
  sourceProfile: ExploreSourceProfile,
  summaryText: string,
  glossaryNotes: readonly string[],
  generatedAt?: string,
  metricId?: string,
  population?: number,
): AnalysisBlock<unknown> {
  const primary = metricId ? findMetric(panel, metricId) : panel.metrics[0];
  // Archive count windows can extend beyond the first and last admitted item.
  const series = metricId==='SL01' && population!==undefined ? record(primary?.data.archive) : primary?.data;
  const dates = panel.panel_id==='P01' || panel.panel_id==='P07' ? asList(series?.days)
    .map(row=>String(row.period??row.date??'')).filter(d=>/^\d{4}-\d\d-\d\d$/.test(d)).sort() : [];
  return {
    analysisId: panel.panel_id,
    status: primary?.state === 'failed' ? 'error' : 'ok',
    summaryText,
    summaryBullets: [...glossaryNotes],
    sampleCount: population ?? primary?.selected_documents ?? sourceProfile.analyzedDocuments,
    methodVersion: panel.schema_version,
    dataVersion: primary?.data_version ?? sourceProfile.engine,
    generatedAt: generatedAt ?? '',
    scope: {
      projectId: 'explore',
      selectedBatchIds: [],
      selectedTargetKeys: [],
      from: dates.at(0) ?? sourceProfile.timeRange.from,
      to: dates.at(-1) ?? sourceProfile.timeRange.to,
      timeBasis: 'published',
      emptySelection: false,
    },
    coverage: {
      label: sourceProfile.sourceLabel,
      kind: sourceProfile.sourceMode === 'archive' ? 'full_archive' : 'stored_sample',
    },
    methodology: {
      dedupBasis: 'canonical_content_id',
      denominatorLabel: `${sourceProfile.engineLabel} · 当前统计范围`,
      denominatorValue: population ?? primary?.selected_documents ?? sourceProfile.analyzedDocuments,
      notes: [summaryText, ...glossaryNotes, ...sourceProfile.impactNotes.slice(0, 2)],
    },
    data: null,
  } as unknown as AnalysisBlock<unknown>;
}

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
  question='',
  calendar,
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
  question?:string;
  calendar?:Record<string,unknown>;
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
  const archive = record(findMetric(panel, 'SL01')?.data?.archive);
  const hasArchive = asList(archive?.days).some(row => typeof row.documents === 'number');
  const [useArchive, setUseArchive] = useState(hasArchive);
  const [engagementChannel, setEngagementChannel] = useState('');
  const [topicFilter, setTopicFilter] = useState('');
  const [showAllDates, setShowAllDates] = useState(true);
  const [needMetric, setNeedMetric] = useState('PR02');
  const hasRows = (id: string, key: string) => asList(findMetric(panel, id)?.data?.[key]).length > 0;
  const signals=useMemo(()=>{
    if(!['P11','P12'].includes(panel.panel_id))return;
    const metrics=new Map(panel.metrics.filter(m=>['ready','exploratory','insufficient_data'].includes(m.state)).map(m=>[m.metric_id,m.data] as const));
    if(calendar)metrics.set('SL01',calendar);
    return directSignals(metrics,question);
  },[calendar,panel,question]);
  const symptomRows=!!signals && (!signals.legacy || signals.setup) && signals.groups.length>0;
  const hasStages=asList(findMetric(panel,'MI28')?.data.stages).some(row=>asNum(row.documents)>0);
  const distributionTab=useRef<HTMLButtonElement>(null);


  // Local sub-controls for multi-metric panels
  const [ledgerMeasure,setLedgerMeasure]=useState<'perMillion'|'matched'|'admitted'>('perMillion');
  const [opinionMeasure,setOpinionMeasure]=useState<'net'|'negativePct'>('net');
  const [p01Grain, setP01Grain] = useState<'days' | 'weeks' | 'months' | 'sl02'>('days');
  const [p03Tab, setP03Tab] = useState<'groups' | 'engagement'>(hasRows('SR01', 'groups') ? 'groups' : 'engagement');
  const [p04Tab, setP04Tab] = useState<'terms' | 'diff' | 'phrases'>(hasRows('SR04', 'terms') ? 'terms' : hasRows('SR06', 'bigrams') ? 'phrases' : 'diff');
  const [p05Tab, setP05Tab] = useState<'topics' | 'phrases' | 'reps'>(hasRows('SR08', 'topics') ? 'topics' : 'reps');
  const [p06Tab, setP06Tab] = useState<'weekhour' | 'calendar' | 'contribution'>(hasRows('SR25','cells') || hasRows('SR25','hour_totals') ? 'weekhour' : 'calendar');
  const [p11Tab, setP11Tab] = useState<'resolution' | 'symptoms' | 'pain' | 'semantic' | 'need' | 'context'>(() =>
    symptomRows && (intent(question)==='pain' || signals?.setup || signals?.issue) ? 'symptoms' :
    hasRows('OD06','resolution_groups') ? 'resolution' : hasRows('OD06','issue_groups') ? 'pain' : hasRows('OD06','clusters') ? 'semantic'
      : hasRows('OD05','clusters') ? 'need' : hasRows('OD30','contexts') ? 'context' : symptomRows ? 'symptoms' : 'pain');
  const [p12Tab, setP12Tab] = useState<'offers' | 'stages' | 'prices' | 'quotes' | 'distribution'>(() =>
    signals?.anchor && intent(question)==='promotion'?'offers':
    asList(findMetric(panel, 'MI24')?.data?.cohorts).length ? 'prices'
      : asList(findMetric(panel, 'MI24')?.data?.omitted_examples).length ? 'quotes' : signals?.anchor && !hasStages?'offers':'stages');
  const [priceCohortIndex, setPriceCohortIndex] = useState(0);
  const comparableBrands = ['MI06','MI05'].some(id=>asList(findMetric(panel,id)?.data?.brands).length>1);
  const [chosenBrandMeasure, setBrandMeasure] = useState<'documents'|'sov_share'|'coverage_rate'>('documents');
  const brandMeasure=chosenBrandMeasure==='sov_share'&&!comparableBrands?'documents':chosenBrandMeasure;
  const [p13Tab, setP13Tab] = useState<'sov' | 'compare' | 'cooccur' | 'models'>(hasRows('MI14','model_links') || hasRows('MI14','model_pairs') ? 'models' : hasRows('MI06','brands') || hasRows('MI05','brands') ? 'sov' : hasRows('MI14','pairs') ? 'compare' : 'cooccur');
  const [p14Tab, setP14Tab] = useState<'matrix' | 'attr' | 'scenario' | 'workaround' | 'feedback'>(() =>
    topic !== 'related' && hasRows('MI19','feedback') ? 'feedback' :
    topic !== 'related' && hasRows('MI19','cells') ? 'matrix'
      : topic !== 'related' && hasRows('PR07','attributes') ? 'attr'
        : hasRows('PR13','scenarios') ? 'scenario' : 'workaround');

  const metricId = ({
    P01: p01Grain === 'sl02' ? 'SL02' : 'SL01',
    P02: 'SL26', P03: p03Tab === 'groups' ? 'SR01' : 'SR17',
    P04: ({terms:'SR04', diff:'SR05', phrases:'SR06'})[p04Tab],
    P05: p05Tab === 'reps' ? 'SR29' : 'SR08', P06: p06Tab === 'weekhour' ? 'SR25' : 'SR24',
    P07:'SL04', P08:'SL17', P09:'SL07', P10:needMetric,
    P11: p11Tab === 'need' ? 'OD05' : p11Tab === 'context' ? 'OD30' : 'OD06',
    P12: p12Tab === 'offers'?'PR24':p12Tab === 'stages' ? 'MI28' : 'MI24',
    P13: p13Tab === 'sov' ? (hasRows('MI06','brands') ? 'MI06' : 'MI05') : p13Tab === 'compare' || p13Tab === 'models' ? 'MI14' : 'MI13',
    P14: ({matrix:'MI19', feedback:'MI19', attr:'PR07', scenario:'PR13', workaround:'OD16'})[p14Tab],
  })[panel.panel_id];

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
    rowTerms?: string[];
    distributions?: boolean[];
    secondaryRefs?: Array<string | undefined>;
    secondaryLabel?: string;
    trace?: string;
    population?: number;
    selectedRow?: number;
    pointCount?: number;
    note?: string;
    rowLabel?: string;
    customBody?: React.ReactNode;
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
        const unit=ledgerMeasure==='perMillion'?t('Hits per million','每百万命中数'):
          ledgerMeasure==='matched'?t('Matched threads','命中线程'):t('All admitted threads','全库准入帖');
        const points=days.map(day=>ledgerMeasure==='perMillion'?ledgerPerMillion(day.matched_threads,day.admitted_posts):
          (ledgerMeasure==='matched'?day.matched_threads:day.admitted_posts)??null);
        const option: EChartOption | null = days.length > 0 ? {
          tooltip: { trigger: 'axis' },
          grid: { left: 52, right: 20, top: 24, bottom: 32 },
          xAxis: { type: 'category', data: days.map((d) => d.date), axisLine: { lineStyle: { color: colors.grid } }, axisTick: { show: false }, axisLabel: { fontSize: 10.5, color: colors.muted } },
          yAxis: { type: 'value', name: unit, nameTextStyle: { fontSize: 10.5, color: colors.muted }, splitLine: { lineStyle: { color: colors.grid, type: 'dashed' } }, axisLabel: { fontSize: 10.5, color: colors.muted } },
          series: [{
            name: unit,
            type: 'line',
            smooth: false,
            showSymbol: days.length <= 24,
            symbolSize: 5,
            areaStyle: { color: areaGradient(colors.teal, 0.22, 0.01) },
            itemStyle: { color: colors.teal },
            lineStyle: { width: 2.5, color: colors.teal },
            data: points,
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
            matched: d.matched_threads ?? '—',
            admitted: d.admitted_posts?.toLocaleString() ?? '—',
            perMillion: ledgerPerMillion(d.matched_threads,d.admitted_posts)?.toFixed(2) ?? '—',
          })),
          summary: sl02?.state === 'ready'
            ? `归档检索命中率（SL02）：命中 ${num.toLocaleString()} / 同期全库 ${den.toLocaleString()} 条归档主帖，折合 ${perM} 条 / 百万归档线程；这是检索台账口径，尚未经过本研究逐篇语义核心准入，不等于核心有效样本占比。`
            : sl02?.reason || '归档检索命中率仅对具备全库准入分母账本的 R4 离线归档可用。',
          population: den,
          pointCount:points.filter(value=>value!==null).length,
          note:unit+' · '+t('Daily counts before semantic screening. A day with no denominator has no rate.','按日统计语义筛选前的检索台账。分母为零或缺测时不计算命中率。'),
          rowEvidenceIds: [],
        };
      }

      const full = hasArchive && useArchive;
      const seriesRows = asList<{ period: string; date?:string; documents: number | null; delta?: number | null; growth?: number | null; collection?: string; complete_days?: number; expected_days?: number; evidence_ref?: { id?: string } }>(
        (full ? archive : sl01?.data)?.[p01Grain],
      ).map(row=>({...row,period:row.period??row.date??''}));
      const {measured,complete,peak,tied,windows}=volumePeriods(seriesRows,p01Grain);
      const change=windows ? windows.after-windows.before : 0;
      const comparison=windows ? [
        windows.from+' – '+windows.through+' · '+windows.before.toLocaleString(),
        windows.since+' – '+windows.end+' · '+windows.after.toLocaleString()+
          ' ('+(change>0?'+':'')+change.toLocaleString()+t(' items',' 条')+')'
      ].join(' → ') : '';
      const missing = seriesRows.length - measured.length;
      const partial = measured.filter(r => r.collection === 'partial').length;
      const unit = full ? t('Matched archive posts', '归档命中主帖') : t('Core items', '核心样本文档');
      const peakLabel=complete.length?t('Peak in complete periods','完整时段峰值'):t('Highest observed','有记录时段最高值');
      const peakText=peak && peak.documents ? [peakLabel,peak.period,
        tied>1?t('and '+(tied-1)+' other periods','等 '+tied+' 个时段并列'):'',
        peak.documents.toLocaleString()+t(' items',' 条')].filter(Boolean).join(' ') : '';
      const periodNote=p01Grain==='weeks'?t('Weeks start Monday (UTC).','自然周从周一算起（UTC）。'):'';
      const isSparse = measured.length < 4 || missing >= measured.length;
      const markPartial=!isSparse && partial>0 && partial<measured.length;
      const coverageNote=partial ? t(partial+' periods with partial coverage',partial+' 个时段部分覆盖')+
        (markPartial?t(' (diamonds on line)','（折线上以菱形标示）'):'') : '';
      const option: EChartOption | null = seriesRows.length > 0 ? {
        tooltip: { trigger: 'axis' },
        grid: { left: 48, right: 24, top: 28, bottom: 32 },
        xAxis: { type: 'category', data: seriesRows.map((r) => r.period), axisLine: { lineStyle: { color: colors.grid } }, axisTick: { show: false }, axisLabel: { fontSize: 11, color: colors.muted } },
        yAxis: { type: 'value', minInterval: 1, splitLine: { lineStyle: { color: colors.grid, type: 'dashed' } }, axisLabel: { fontSize: 11, color: colors.muted } },
        series: [{
          name: unit,
          type: isSparse ? 'bar' : 'line',
          ...(markPartial?{showAllSymbol:true,symbolSize:4}:{showSymbol: seriesRows.length <= 24, symbolSize: 5}),
          ...(isSparse
            ? { barMaxWidth: 34, label: { show: measured.length <= 6, position: 'top', fontSize: 11, color: colors.muted }, itemStyle: { color: colors.primary, borderRadius: [6, 6, 0, 0] } }
            : { smooth: false, areaStyle: { color: areaGradient(colors.primary, 0.2, 0.01) }, itemStyle: { color: colors.primary }, lineStyle: { width: 2.5, color: colors.primary } }),
          data: seriesRows.map(r=>{
            const point=boundPoint(r.documents ?? null,full ? undefined : r);
            return markPartial && r.collection==='partial'
              ? {...point,symbol:'diamond',symbolSize:10,itemStyle:{color:colors.warning}} : point;
          }),
        }],
      } : null;

      const meaningfulRate = pctStr(sl03?.data?.meaningful_rate);
      const threads = sl03?.data?.threads;
      const authors = sl03?.data?.authors;
      const sl02Note = sl02?.state === 'ready' && typeof sl02.data?.per_million === 'number'
        ? `；归档检索命中率 ${(sl02.data.per_million as number).toFixed(1)} / 百万线程`
        : '';
      const summary = [
        full ? `归档检索命中主帖，按发布日期统计，包含未进入核心分析的命中；不混入站内或样本原文。`
          : `核心样本 ${sourceProfile.analyzedDocuments.toLocaleString()} 条，${sourceProfile.isSampled ? '抽样结果，' : ''}达到文本长度要求的占比 ${meaningfulRate}${threads ? `，已知讨论串 ${Number(threads).toLocaleString()}` : ''}${authors ? `，已知作者 ${Number(authors).toLocaleString()}` : ''}${sl02Note}。`,
        `UTC · ${seriesRows.length} 个时间段中 ${measured.length} 个有记录，${partial} 个标记为部分覆盖，${missing} 个缺测。`,
        periodNote,
        comparison ? '连续两个完整七日窗口 '+comparison+'。' : '',
        peakText ? peakText+'。' : '',
        measured.length <= 1 || sourceProfile.analyzedDocuments === 1 && !full ? '可比较资料不足，暂不判断趋势。' : '',
        !hasArchive && archive?.reason ? String(archive.reason) : '',
      ].join('');
      return {
        option,
        columns: [
          { key: 'period', label: p01Grain==='weeks'?t('Week starting (UTC)','自然周起始日 (UTC)'):t('Period (UTC)', '时间周期 (UTC)') },
          { key: 'documents', label: unit },
          ...(windows ? [{key:'window',label:t('Comparison period','对照窗口')}] : []),
          { key: 'delta', label: t('Delta', '环比变化') },
          { key: 'growth', label: t('Growth', '环比增速') },
          { key: 'collection', label: t('Coverage', '覆盖状态') },
        ],
        rows: seriesRows.map((r) => ({
          period: r.period,
          documents: r.documents ?? '—',
          ...(windows ? {window:r.period>=windows.from && r.period<=windows.end ?
            r.period<windows.since?t('First 7 days','前 7 天'):t('Last 7 days','后 7 天') : '—'} : {}),
          delta: r.delta ?? '—',
          growth: typeof r.growth === 'number' ? `${(r.growth * 100).toFixed(1)}%` : '—',
          collection: [r.collection==='complete'?t('Complete','完整'):r.collection==='partial'?t('Partial','部分覆盖'):
            r.collection==='missing'?t('Missing','缺测'):t('Unknown','未标注'),
            r.expected_days && r.expected_days>1 ? t(`${r.complete_days??'—'}/${r.expected_days} days complete`,
              `完整 ${r.complete_days ?? '—'}/${r.expected_days} 天`) : ''].filter(Boolean).join(' '),
        })),
        summary,
        population: full ? (typeof archive?.total === 'number' ? archive.total : undefined) : undefined,
        note:[unit,periodNote,comparison,peakText,coverageNote,missing?t(missing+' missing periods','缺测 '+missing+' 个时间段'):''].filter(Boolean).join(' · '),
        trace: peak ? `回查原文证据 · ${peak.period}` : undefined,
        primaryEvidenceId: full ? undefined : extractEvidenceId(peak),
        rowEvidenceIds: seriesRows.map((r) => !full && r.documents ? extractEvidenceId(r) : undefined),
      };
    }

    if (pid === 'P02') {
      const sl26 = findMetric(panel, 'SL26');
      const before = asNum(sl26?.data?.before);
      const kept = asNum(sl26?.data?.kept);
      const exact = asNum(sl26?.data?.exact);
      const near = asNum(sl26?.data?.near);
      const groups = asList<{ retained_id: string; removed: number; evidence_ref?: { id?: string } }>(sl26?.data?.groups);
      const mode = sl26?.data?.dedupe_mode;
      const identity = mode === 'identity';
      const known = identity || mode === 'content';
      const core = sl26?.selected_documents ?? sourceProfile.analyzedDocuments;
      const diagnosis = identity ? '按身份统计，重复文本仍计入核心。' : known ? '已按内容合并。' : '旧记录未注明去重方式，不能根据文本重复数更改核心分母。';
      const dedupeItems = groups.length > 0
        ? groups.slice(0, 8).map((g) => ({
            label: g.retained_id,
            count: g.removed,
            shareText: before > 0 ? pctStr(g.removed / before) : undefined,
            evidenceId: extractEvidenceId(g),
          }))
        : before > 0
          ? [
              { label: t('Exact duplicates', '完全重复文本'), count: exact, shareText: pctStr(exact / before) },
              ...(sourceProfile.engine !== 'pg_builtin_fast'
                ? [{ label: t('Near duplicates', '近似重复文本'), count: near, shareText: pctStr(near / before) }]
                : []),
            ]
          : [];
      const dedupeKpis = before > 0 ? [
        { label: t('Core items', '核心样本'), value: core.toLocaleString() },
        { label: t('Diagnosed', '诊断范围'), value: before.toLocaleString() },
        { label: t('Unique retained', '预计唯一保留'), value: kept.toLocaleString(), tone: 'positive' as const },
      ] : undefined;
      return {
        option: null,
        customBody: before > 0 ? (
          <RankedSignalBars
            items={dedupeItems}
            tone="slate"
            unitLabel={t('items', '条')}
            kpis={dedupeKpis}
            onOpenEvidence={onOpenEvidence}
          />
        ) : undefined,
        columns: groups.length ? [
          { key: 'retained_id', label: t('Retained Doc ID', '保留代表文档 ID') },
          { key: 'removed', label: t('Removed Duplicates', '归并重复条数') },
        ] : [{key:'kind',label:'重复类型'},{key:'removed',label:'诊断条数'},{key:'share',label:'占诊断范围'}],
        rows: groups.length > 0
          ? groups.map((g) => ({ retained_id: g.retained_id, removed: g.removed }))
          : before>0 ? [
            {kind:'完全重复',removed:sl26?.data?.exact ?? '—',share:typeof sl26?.data?.exact==='number' ? pctStr(exact/before) : '—'},
            {kind:'近似重复',removed:sourceProfile.engine==='pg_builtin_fast' ? '未计算' : sl26?.data?.near ?? '—',
              share:sourceProfile.engine!=='pg_builtin_fast' && typeof sl26?.data?.near==='number' ? pctStr(near/before) : '—'}
          ] : [],
        summary: `核心 ${core} 条。${diagnosis} 诊断范围 ${before} 条，完全相同 ${exact} 条，近似 ${sourceProfile.engine === 'pg_builtin_fast' ? '未计算' : near + ' 条'}，${identity ? '按文本合并后预计' : '记录保留'} ${kept} 条。`,
        note: before>0 ? (identity ? '按身份计数' : known ? '按内容计数' : '未记录去重方式')+' · 诊断 '+before+' 条 · 核心 '+core+' 条' : undefined,
        trace: '回查原文证据 · 核心样本',
        primaryEvidenceId: extractEvidenceId(sl26?.data),
        rowEvidenceIds: groups.map((g) => extractEvidenceId(g)),
      };
    }

    if (pid === 'P03') {
      const sr01 = findMetric(panel, 'SR01');
      const sr17 = findMetric(panel, 'SR17');
      if (p03Tab === 'engagement') {
        const strata = asList<{ source: string; kind?: string; group?: string; channel: string; n?: number; observations?: number; median: number; p75: number; p90: number; max: number; coverage: number; zero_count?: number; zeros?: number; evidence_ref?: { id?: string } }>(sr17?.data?.channels);
        const channels = strata.filter(c => !engagementChannel || c.channel === engagementChannel)
          .sort((a,b)=>(b.n ?? b.observations ?? 0)-(a.n ?? a.observations ?? 0));
        const plotted=channels.slice(0,12);
        const observed=(c:typeof channels[number],value:number)=>(c.n ?? c.observations)===0 ? null : quantile(value);
        const label = (c: typeof channels[number]) => [c.source, c.kind, c.group, c.channel].filter(Boolean).join(' · ');
        const distinct = new Set(channels.map(c => c.channel)).size;
        const option: EChartOption | null = channels.length > 0 && distinct === 1 ? {
          tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
          legend: { top: 0, textStyle: { fontSize: 10, color: colors.muted } },
          grid: { left: '31%', right: 24, top: 30, bottom: 30 },
          yAxis: { type: 'category', inverse:true, data: plotted.map(label),
            axisLabel: { fontSize: 11, width:116, overflow:'truncate', color: colors.muted,
              formatter:(value:string,index:number)=>[plotted[index].group,plotted[index].kind,plotted[index].source].filter(Boolean).join(' · ') || value } },
          xAxis: { type: 'value', splitLine: { lineStyle: { color: colors.grid, type: 'dashed' } }, axisLabel: { fontSize: 10.5, color: colors.muted } },
          series: [
            { name: t('Median (P50)', '中位数 (P50)'), type: 'bar', barMaxWidth: 10, data: plotted.map(c=>boundPoint(observed(c,c.median),c)), itemStyle: { color: colors.primary, borderRadius: [0, 4, 4, 0] } },
            { name: 'P75', type: 'bar', barMaxWidth: 10, data: plotted.map(c=>boundPoint(observed(c,c.p75),c)), itemStyle: { color: colors.teal, borderRadius: [0, 4, 4, 0] } },
            { name: 'P90', type: 'bar', barMaxWidth: 10, data: plotted.map(c=>boundPoint(observed(c,c.p90),c)), itemStyle: { color: colors.amber, borderRadius: [0, 4, 4, 0] } },
          ],
        } : null;
        return {
          option, height:Math.max(188,78+plotted.length*30),
          pointCount:plotted.filter(c=>observed(c,c.median)!==null).length,
          columns: [
            { key: 'channel', label: t('Source · Kind · Group · Channel', '来源 · 类型 · 社区 · 通道') },
            { key: 'observations', label: t('Observations', '有效观测数') },
            { key: 'median', label: 'P50 (中位数)' },
            { key: 'p75', label: 'P75' },
            { key: 'p90', label: 'P90' },
            { key: 'max', label: 'Max' },
            { key: 'coverage', label: t('Coverage','覆盖率') },
            { key: 'zeros', label: t('True Zeros', '真实零互动') },
          ],
          rows: channels.map((c) => ({
            channel: label(c),
            observations: c.n ?? c.observations,
            median: observed(c,c.median) ?? '—',
            p75: observed(c,c.p75) ?? '—',
            p90: observed(c,c.p90) ?? '—',
            max: (c.n ?? c.observations)===0 ? '—' : c.max,
            zeros: c.zero_count ?? c.zeros, coverage: pctStr(c.coverage),
          })),
          summary: channels.length > 0
            ? `${channels.length} 个来源、类型、社区与通道分组。观测数按通道分别计，不能相加为人数。${distinct > 1 ? '选择一个通道查看分位图。' : channels.length>12 ? '图中按有效观测数展示前 12 组，表格及数据导出含全部分组。' : ''}`
            : '当前数据源未携带可用的数值互动通道。',
          primaryEvidenceId: extractEvidenceId(channels[0]),
          rowEvidenceIds: channels.map((c) => extractEvidenceId(c)),
        };
      }

      const groups = [...asList<{ group: string; documents: number; share: number; authors?: number | null; threads?: number | null; evidence_ref?: { id?: string } }>(
        sr01?.data?.groups,
      )].sort((a, b) => asNum(b.documents) - asNum(a.documents) || a.group.localeCompare(b.group));
      const chartGroups = groups.slice(0, 12);
      const option: EChartOption | null = groups.length > 0 ? {
        tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
        grid: { left: 126, right: 48, top: 12, bottom: 24 },
        xAxis: { type: 'value', minInterval: 1, splitLine: { lineStyle: { color: colors.grid, type: 'dashed' } }, axisLabel: { fontSize: 10.5, color: colors.muted } },
        yAxis: { type: 'category', inverse: true, axisLine: { show: false }, axisTick: { show: false }, data: chartGroups.map((g) => g.group), axisLabel: { fontSize: 11.5, color: rawColors.ink, width: 114, overflow: 'truncate' } },
        series: [{
          name: t('Documents', '文档数'),
          type: 'bar',
          barMaxWidth: 16,
          label: { show: true, position: 'right', fontSize: 11, color: colors.muted },
          itemStyle: { color: colors.primary, borderRadius: [0, 6, 6, 0] },
          data: chartGroups.map(row=>boundPoint(row.documents,row)),
        }],
      } : null;
      return {
        option,
        height: Math.max(168, Math.min(320, chartGroups.length * 30 + 44)),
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
          ? `头部社区/分组为「${groups[0].group}」（${groups[0].documents} 条，占 ${pctStr(groups[0].share)}），共覆盖 ${groups.length} 个活跃分组。图示前 ${chartGroups.length} 组，数据表可查全部。`
          : '当前范围暂无可分组数据。',
        primaryEvidenceId: extractEvidenceId(groups[0]),
        rowEvidenceIds: groups.map((g) => extractEvidenceId(g)),
      };
    }

    if (pid === 'P04') {
      const sr04 = findMetric(panel, 'SR04');
      const sr05 = findMetric(panel, 'SR05');
      const sr06 = findMetric(panel, 'SR06');
      if (p04Tab === 'diff') {
        const comparisons = asList(sr05?.data?.comparisons);
        const flatRows = comparisons.flatMap(group => {
          const terms = asList(group.terms ?? group.top_a);
          const normalize = (row:Record<string,unknown>, other:boolean) => {
            const raw = row.weight ?? row.z ?? row.log_odds ?? row.score;
            return {
              group: String(other ? group.b : group.group ?? group.label ?? group.a ?? '—'),
              other: String(other ? group.a : group.other_group ?? group.b ?? '—'),
              term: String(row.term ?? ''),
              score: typeof raw === 'number' ? raw : null,
              count: row.occurrences ?? '—', otherCount: row.other_occurrences ?? '—',
              id: extractEvidenceId(row),
              otherId: extractEvidenceId({evidence_ref:row.other_evidence}),
            };
          };
          return [...terms.map(x => normalize(x,false)), ...asList(group.top_b).map(x => normalize(x,true))];
        }).sort((a,b) => (b.score===null?-1:Math.abs(b.score)) - (a.score===null?-1:Math.abs(a.score)));
        const chartRows = flatRows.filter(x => x.score !== null).slice(0,14);
        const option: EChartOption | null = chartRows.length ? {
          tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
          grid: { left: 156, right: 28, top: 8, bottom: 24 },
          xAxis: { type:'value', splitLine: { lineStyle: { color: colors.grid, type: 'dashed' } }, axisLabel: { fontSize: 10.5, color: colors.muted } },
          yAxis: { type:'category', inverse:true, axisLine: { show: false }, axisTick: { show: false }, data: chartRows.map(r => `${r.term} · ${r.group} / ${r.other}`),
            axisLabel:{ width:144, overflow:'truncate', fontSize:11, color: rawColors.ink } },
          series:[{ name:t('Directional weight','方向性权重'), type:'bar', barMaxWidth:15,
            data:chartRows.map(r=>({value:r.score,evidenceId:r.id,itemStyle:{color:(r.score ?? 0) >= 0 ? colors.teal : colors.coral, borderRadius: (r.score ?? 0) >= 0 ? [0, 6, 6, 0] : [6, 0, 0, 6]}})) }],
        } : null;
        return {
          option, height:Math.max(195,chartRows.length * 23 + 40), pointCount:chartRows.length,
          columns:[{key:'term',label:t('Term','词条')},{key:'group',label:t('Group','本组')},{key:'other',label:t('Compared with','对照组')},
            {key:'score',label:t('Weight','方向性权重')},{key:'count',label:t('Occurrences','本组词次')},{key:'otherCount',label:t('Other','对照词次')}],
          rows:flatRows.map(r=>({term:r.term,group:r.group,other:r.other,score:r.score ?? '—',count:r.count,otherCount:r.otherCount})),
          rowEvidenceIds:flatRows.map(r=>r.id),
          secondaryRefs:flatRows.map(r=>r.otherId),secondaryLabel:t('Other group','对照原文'),
          rowTerms:flatRows.map(r=>r.term),
          summary:flatRows.length ? `${comparisons.length} 个方向比较，含 ${flatRows.length} 条差异词记录。图示权重绝对值最高的 ${chartRows.length} 条，表内可对照双方原文或追加检索。`
            : sr05?.reason || '暂无足够组间对照材料。',
        };
      }

      if (p04Tab === 'phrases') {
        const combined = [['bigrams','二词'], ['trigrams','三词'], ['noun_phrases','名词短语']].flatMap(([key,type]) =>
          asList(sr06?.data?.[key]).map(b=>({phrase:String(b.phrase ?? b.term ?? ''), type, docs:typeof b.documents==='number'? b.documents : typeof b.count==='number' ? b.count : null, id:extractEvidenceId(b)})))
          .sort((a,b)=>(b.docs ?? -1)-(a.docs ?? -1));
        const option: EChartOption | null = combined.length > 0 ? {
          tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
          grid: { left: 136, right: 42, top: 14, bottom: 24 },
          xAxis: { type: 'value', minInterval: 1, splitLine: { lineStyle: { color: colors.grid, type: 'dashed' } }, axisLabel: { fontSize: 10.5, color: colors.muted } },
          yAxis: { type: 'category', inverse: true, axisLine: { show: false }, axisTick: { show: false }, data: combined.slice(0, 12).map((c) => c.phrase), axisLabel: { fontSize: 11, color: rawColors.ink, width: 124, overflow: 'truncate' } },
          series: [{ name: t('Docs', '文档频次'), type: 'bar', barMaxWidth: 16, label: { show: true, position: 'right', fontSize: 11, color: colors.muted }, itemStyle: { color: colors.teal, borderRadius: [0, 6, 6, 0] }, data: combined.slice(0, 12).map(c=>({value:c.docs,evidenceId:c.id})) }],
        } : null;
        return {
          option,
          height: Math.max(168, Math.min(320, Math.min(12, combined.length) * 28 + 44)),
          columns: [
            { key: 'phrase', label: t('Collocation Phrase', '高频搭配短语') },
            { key: 'type', label: t('Type', '短语类型') },
            { key: 'docs', label: t('Documents', '文档频次') },
          ],
          rows: combined.map(({phrase,type,docs})=>({phrase,type,docs:docs ?? '—'})),
          summary: combined.length ? `按命中文档数排序，共 ${combined.length} 条短语，图示前 ${Math.min(12,combined.length)} 条。表内可查看原文或追加检索。` : '当前语料未提取出重复多词搭配。',
          rowEvidenceIds: combined.map(r=>r.id),
          rowTerms: combined.map(r=>r.phrase),
        };
      }

      const terms = rankedTerms(asList<{ term: string; documents?: number; df?: number; weight?: number; tfidf?: number; score?: number; evidence_ref?: { id?: string } }>(
        sr04?.data?.terms,
      ));
      const option: EChartOption | null = terms.length > 0 ? {
        tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
        grid: { left: 118, right: 42, top: 14, bottom: 24 },
        xAxis: { type: 'value', minInterval: 1, splitLine: { lineStyle: { color: colors.grid, type: 'dashed' } }, axisLabel: { fontSize: 10.5, color: colors.muted } },
        yAxis: { type: 'category', inverse: true, axisLine: { show: false }, axisTick: { show: false }, data: terms.slice(0,15).map((it) => it.term), axisLabel: { fontSize: 11, color: rawColors.ink, width: 106, overflow: 'truncate' } },
        series: [{
          name: t('Doc Frequency', '文档频次'),
          type: 'bar',
          barMaxWidth: 16,
          label: { show: true, position: 'right', fontSize: 11, color: colors.muted },
          itemStyle: { color: colors.primary, borderRadius: [0, 6, 6, 0] },
          data: terms.slice(0,15).map(it=>boundPoint(it.documents ?? it.df ?? null,it)),
        }],
      } : null;
      return {
        option,
        height: Math.max(180, Math.min(340, Math.min(15, terms.length) * 26 + 44)),
        columns: [
          { key: 'term', label: t('Distinctive Term', '核心特征词') },
          { key: 'documents', label: t('Documents', '命中文档数') },
          { key: 'tfidf', label: t('Weight', '特征权重') },
        ],
        rows: terms.map((it) => ({
          term: it.term,
          documents: it.documents ?? it.df ?? '—',
          tfidf: typeof it.weight === 'number' ? it.weight : typeof it.tfidf === 'number' ? it.tfidf.toFixed(3) : typeof it.score === 'number' ? it.score.toFixed(3) : '—',
        })),
        summary: terms.length > 0 ? `最显著特征词包括「${terms.slice(0, 5).map((it) => it.term).join('、')}」。图示 ${Math.min(15,terms.length)}/${terms.length} 个词，点击柱形查看原文，表内可追加检索。` : '当前语料特征词不足。',
        primaryEvidenceId: extractEvidenceId(terms[0]),
        rowEvidenceIds: terms.map((it) => extractEvidenceId(it)),
        rowTerms: terms.map((it) => it.term),
      };
    }

    if (pid === 'P05') {
      const sr08 = findMetric(panel, 'SR08');
      const sr29 = findMetric(panel, 'SR29');
      const topics = asList<{
        name: string;
        naming?: unknown;
        documents: number;
        share: number;
        terms?: Array<{ term: string }>;
        representatives?: Array<{ excerpt?: string; similarity?: number; evidence_ref?: { id?: string } }>;
        evidence_ref?: { id?: string };
      }>((p05Tab === 'reps' ? sr29?.data?.topics : sr08?.data?.topics) ?? sr08?.data?.topics);

      const phrases=topicExpressions(topics);
      if(p05Tab==='phrases'){
        return {
          option:null,
          columns:[
            {key:'phrase',label:t('Exact expression','代表表达')},
            {key:'documents',label:t('Matches in this group','组内出现篇数')},
            {key:'group',label:t('All in group','整组篇数')},
            {key:'relation',label:t('Pattern','表达特征')},
          ],
          rows:phrases.map(row=>({phrase:row.phrase,documents:row.documents,group:row.group,
            relation:row.distinct?t('More concentrated here','本组更集中'):t('Repeated','组内重复')})),
          summary:t('Open a row to see only the matching documents in that group.',
            '每行只回查本组内出现这段表达的原文。不同讨论组也可能使用同一表达。'),
          primaryEvidenceId:phrases[0]?.evidence_ref.id,
          rowEvidenceIds:phrases.map(row=>row.evidence_ref.id),
        };
      }
      if (p05Tab === 'reps') {
        const repRows: Array<{ topic: string; similarity: string; excerpt: string; evidenceId?: string }> = [];
        for (const tp of topics) {
          for (const rep of (tp.representatives ?? [])) {
            repRows.push({
              topic: tp.name,
              similarity: typeof rep.similarity === 'number' ? rep.similarity.toFixed(3) : '—',
              excerpt: rep.excerpt ?? '',
              evidenceId: extractEvidenceId(rep),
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
            ? `从 ${topics.length} 个讨论组中选出 ${repRows.length} 条代表原文。代表原文按内容相似度选取，不要求每篇都使用组名中的表达。`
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
          data: topics.map((tp) => ({ name: tp.name, value: tp.documents, evidenceId: extractEvidenceId(tp) })),
        }],
      } : null;
      const topTopics = [...topics].sort((a, b) => asNum(b.documents) - asNum(a.documents)).slice(0, 8);
      return {
        option,
        customBody: topTopics.length > 0 ? (
          <RankedSignalBars
            items={topTopics.map((tp) => ({
              label: tp.name,
              count: tp.documents,
              shareText: pctStr(tp.share),
              subtext: (tp.terms ?? []).slice(0, 5).map((k) => k.term).join(' · ') || undefined,
              evidenceId: extractEvidenceId(tp),
            }))}
            tone="teal"
            unitLabel={t('docs', '篇')}
            onOpenEvidence={onOpenEvidence}
          />
        ) : undefined,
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
          ? topics.some(topic=>topic.naming)
            ? `按相似度分成 ${topics.length} 组，${phrases.length} 组有可核对的代表表达。图中数字是整组篇数。${phrases.length?'选择「代表表达」查看实际出现篇数。':''}`
            : `按相似度分成 ${topics.length} 组，组名由关键词概括。数字为整组篇数。`
          : sr08?.reason || '当前未生成语义主题聚类。',
        primaryEvidenceId: extractEvidenceId(topics[0]),
        rowEvidenceIds: topics.map((tp) => extractEvidenceId(tp)),
      };
    }

    if (pid === 'P06') {
      const sr24 = findMetric(panel, 'SR24');
      const sr25 = findMetric(panel, 'SR25');

      if (p06Tab === 'contribution') {
        const compare=(coverage:'complete'|'partial')=>topicContributions(asList(sr24?.data.day_totals), asList(sr24?.data.cells), asList(sr24?.data.topics),coverage);
        const complete=compare('complete');
        const changes=complete.length ? complete : compare('partial');
        const net = changes.reduce((sum,r)=>sum+r.delta,0);
        const head = changes[0];
        const plotted=changes.filter(c=>c.delta).slice(0,12);
        return {
          option:plotted.length>1 ? {
            tooltip:{trigger:'axis',axisPointer:{type:'shadow'}},
            grid:{left:'30%',right:28,top:12,bottom:28},
            xAxis:{type:'value',minInterval:1,splitLine:{lineStyle:{color:colors.grid,type:'dashed'}},axisLabel:{fontSize:10.5,color:colors.muted}},
            yAxis:{type:'category',inverse:true,axisLine:{show:false},axisTick:{show:false},axisLabel:{width:104,overflow:'truncate',fontSize:11,color:rawColors.ink},data:plotted.map(c=>c.name)},
            series:[{type:'bar',name:t('Change','净变化'),barMaxWidth:16,
              data:plotted.map(c=>({value:c.delta,evidenceId:c.delta>0?c.currentId:c.previousId,itemStyle:{color:c.delta>0?colors.teal:colors.coral,borderRadius:c.delta>0?[0,6,6,0]:[6,0,0,6]}}))}],
          }:null,
          height:Math.max(156,plotted.length*28+48),
          note:head && (head.coverage==='partial'?'两日均为部分覆盖 · 仅比较已观测样本 · ':'完整覆盖 · ')+head.from+' → '+head.to+' UTC · 归属主题样本净变化 '+(net>0?'+':'')+net+' 条',
          summary:head ? (head.coverage==='partial' ? '两日均为部分覆盖，仅比较已观测样本，无法判断整体趋势。' : '完整覆盖日。')+
            '选取已归类样本总数变化最大的相邻两天。各主题增减相加等于两日净变化。'+(plotted.length>1?'图示绝对变化前 '+plotted.length+' 项，增加回查后日、减少回查前日。':'')+'样本变化不能用于全量异常归因。'
            : '缺少覆盖状态一致、合计可核对且总量有变化的相邻观测日。请在主题日历核对日期及覆盖。',
          columns:[{key:'name',label:'主题'},{key:'before',label:head?.from ?? '前日'},{key:'after',label:head?.to ?? '后日'},{key:'delta',label:'净变化'}],
          rows:changes.map(({name,before,after,delta})=>({name,before,after,delta})),
          rowEvidenceIds:changes.map(c=>c.currentId),rowLabel:'后日原文',
          secondaryRefs:changes.map(c=>c.previousId),secondaryLabel:'前日原文',
          pointCount:plotted.length,
        };
      }

      if (p06Tab === 'calendar') {
        const legacyDays = new Map<string, number | null>();
        if (!Array.isArray(sr24?.data?.day_totals)) for (const cell of asList<{ date: string; documents: number | null }>(sr24?.data?.cells)) {
          const previous=legacyDays.get(cell.date);
          legacyDays.set(cell.date, typeof cell.documents === 'number' && previous!==null ? (previous ?? 0) + cell.documents : null);
        }
        const dates = topicFilter ? asList<{date:string;documents:number|null;topic_id:string; evidence_ref?:{id?:string}}>(sr24?.data?.cells)
          .filter(c=>String(c.topic_id)===topicFilter) : Array.isArray(sr24?.data?.day_totals)
          ? asList<{ date: string; documents: number | null; evidence_ref?: { id?: string } }>(sr24.data.day_totals)
          : [...legacyDays].sort(([a], [b]) => a.localeCompare(b)).map(([date, documents]) => ({ date, documents, evidence_ref: undefined }));
        const option: EChartOption | null = dates.length > 0 ? {
          tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
          grid: { left: 48, right: 20, top: 20, bottom: 28 },
          xAxis: { type: 'category', data: dates.map((d) => d.date), axisLine: { lineStyle: { color: colors.grid } }, axisTick: { show: false }, axisLabel: { fontSize: 10.5, color: colors.muted } },
          yAxis: { type: 'value', minInterval: 1, splitLine: { lineStyle: { color: colors.grid, type: 'dashed' } }, axisLabel: { fontSize: 10.5, color: colors.muted } },
          series: [{
            name: t('Assigned Topic Docs', '归属主题文档数'),
            type: 'bar',
            barMaxWidth: 22,
            itemStyle: { color: colors.primary, borderRadius: [5, 5, 0, 0] },
            data: dates.map((d) => ({ value: d.documents, evidenceId: extractEvidenceId(d) })),
          }],
        } : null;
        return {
          option,
          columns: [
            { key: 'date', label: t('Date (UTC)', '日期 (UTC)') },
            { key: 'documents', label: t('Assigned Topic Docs', '主题归属文档数') },
          ],
          rows: dates.map(({ date, documents }) => ({ date, documents:documents ?? '—' })),
          summary: dates.length > 0
            ? `${topicFilter ? String(asList(sr24?.data?.topics).find(tp=>String(tp.topic_id)===topicFilter)?.name ?? '所选主题') : '全部主题'} · 已按 UTC 日历聚合 ${dates.length} 天的语义主题活跃度分布（SR24）。`
            : sr24?.reason || '暂无主题日历数据。',
          pointCount:dates.filter(d=>typeof d.documents==='number' && d.documents>0).length,
          rowEvidenceIds: dates.map((d) => extractEvidenceId(d)),
        };
      }

      const legacyHours = new Map<string, { weekday: number; hour: number; documents: number }>();
      if (!Array.isArray(sr25?.data?.hour_totals)) for (const cell of asList<{ weekday: number; hour: number; documents: number }>(sr25?.data?.cells)) {
        const key = `${cell.weekday}:${cell.hour}`;
        legacyHours.set(key, { ...cell, documents: (legacyHours.get(key)?.documents ?? 0) + cell.documents });
      }
      const cells = topicFilter ? asList<{hour:number;weekday:number;documents:number;topic_id:string;evidence_ref?:{id?:string}}>(sr25?.data?.cells)
        .filter(c=>String(c.topic_id)===topicFilter) : Array.isArray(sr25?.data?.hour_totals)
        ? asList<{ weekday: number; hour: number; documents: number; evidence_ref?: { id?: string } }>(sr25.data.hour_totals)
        : [...legacyHours.values()].map((cell) => ({ ...cell, evidence_ref: undefined }));
      const heatData = cells.map((cell) => ({ value: [cell.hour, cell.weekday, cell.documents], evidenceId: extractEvidenceId(cell) }));
      const maxVal = cells.reduce((max, cell) => Math.max(max, cell.documents), 1);
      const option: EChartOption | null = heatData.length > 0 ? {
        tooltip: { position: 'top' },
        grid: { left: 48, right: 20, top: 42, bottom: 30 },
        xAxis: { type: 'category', data: Array.from({ length: 24 }, (_, h) => `${h}h`), axisLine: { show: false }, axisTick: { show: false }, axisLabel: { fontSize: 10, color: colors.muted } },
        yAxis: { type: 'category', data: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], axisLine: { show: false }, axisTick: { show: false }, axisLabel: { fontSize: 10.5, color: colors.muted } },
        visualMap: { min: 0, max: maxVal, show: true, orient:'horizontal', itemHeight:72, itemWidth:8, top:0, right:8, inRange: { color: [mixHex(colors.primary, '#ffffff', 0.88), mixHex(colors.primary, '#ffffff', 0.55), colors.primary, mixHex(colors.primary, '#000000', 0.22)] } },
        series: [{ type: 'heatmap', data: heatData, itemStyle: { borderRadius: 4, borderColor: '#ffffff', borderWidth: 2 } }],
      } : null;
      return {
        option,
        columns: [
          { key: 'weekday', label: t('Weekday (UTC)', '星期 (UTC)') },
          { key: 'hour', label: t('Hour (UTC)', '小时 (UTC)') },
          { key: 'documents', label: t('Documents', '主题文档数') },
        ],
        rows: cells.map((cell) => ({ weekday: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][cell.weekday], hour: `${cell.hour}:00`, documents: cell.documents })),
        summary: heatData.length > 0 ? `${topicFilter ? String(asList(sr24?.data?.topics).find(tp=>String(tp.topic_id)===topicFilter)?.name ?? '所选主题') : '全部主题'} · UTC 星期×小时，峰值时段达 ${maxVal} 条讨论。空白表示未提供该时段观测，勿推断持续无人讨论。` : sr25?.reason || '暂无主题时空分布数据。',
        rowEvidenceIds: cells.map((cell) => extractEvidenceId(cell)),
      };
    }

    if (pid === 'P07') {
      const sl04 = findMetric(panel, 'SL04');
      const rawDays = asList<{ date: string; documents: number | null; baseline: number | null; z: number | null; is_anomaly?: boolean; alert?:number|null; collection?:string; observed_history_days?:number; evidence_ref?: { id?: string }; history_evidence?: { id?: string } }>(sl04?.data?.days);
      const {days,anomalies,eligible}=observedAlerts(rawDays,sl04?.data);
      const full = sl04?.data?.basis === 'archive_matches';
      const basis = full ? '归档命中主帖总体' : sourceProfile.isSampled ? '核心抽样' : '核心样本';
      const anomalyDates = new Set(anomalies.map(a=>a.date));
      const displayDays = showAllDates || !anomalies.length ? days : days.filter(day=>anomalyDates.has(day.date));
      const peak = [...anomalies].sort((a,b)=>Math.abs(b.z)-Math.abs(a.z))[0];
      const option: EChartOption | null = displayDays===days && days.length > 0 ? {
        tooltip: { trigger: 'axis' },
        legend: { top: 0, textStyle: { fontSize: 11, color: colors.muted } },
        grid: { left: 48, right: 20, top: 32, bottom: 28 },
        xAxis: { type: 'category', data: days.map((d) => d.date), axisLine: { lineStyle: { color: colors.grid } }, axisTick: { show: false }, axisLabel: { fontSize: 10.5, color: colors.muted } },
        yAxis: { type: 'value', minInterval: 1, splitLine: { lineStyle: { color: colors.grid, type: 'dashed' } }, axisLabel: { fontSize: 10.5, color: colors.muted } },
        series: [
          { name: t('Observed', '实际声量'), type: 'line', smooth: false, showSymbol: days.length <= 24, symbolSize: 5, lineStyle: { width: 2.5, color: colors.primary }, areaStyle: { color: areaGradient(colors.primary, 0.18, 0.01) }, itemStyle: { color: colors.primary }, data: days.map((d) => ({ value: d.documents ?? null, evidenceId: full ? undefined : extractEvidenceId(d),
            ...(anomalyDates.has(d.date) ? {symbolSize:10,itemStyle:{color:d.z && d.z<0 ? colors.teal : colors.coral, borderColor: '#ffffff', borderWidth: 2}} : {}) })) },
          { name: t('Baseline', '历史基线'), type: 'line', showSymbol: false, lineStyle: { type: 'dashed', width: 1.5, color: colors.muted }, itemStyle: { color: colors.muted }, data: days.map((d) => ({ value: typeof d.baseline === 'number' ? Number(d.baseline.toFixed(1)) : null, evidenceId: full || typeof d.baseline!=='number' ? undefined : extractEvidenceId({evidence_ref:d.history_evidence}) })) },
        ],
      } : null;
      return {
        option,
        columns: [
          { key: 'date', label: t('Date (UTC)', '日期 (UTC)') },
          { key: 'documents', label: t('Observed', '实际声量') },
          { key: 'baseline', label: t('Rolling Baseline', '滚动基线') },
          { key: 'deviation', label: t('Observed − baseline','偏离基线') },
          { key: 'z', label: 'Z-Score' },
          { key:'coverage', label:'覆盖 / 历史天数' },
          { key:'alert', label:'异常' },
        ],
        rows: displayDays.map(r => ({
          date:r.date,documents:r.documents ?? '—',baseline:typeof r.baseline === 'number' ? r.baseline.toFixed(1) : '—',
          deviation:typeof r.documents==='number' && typeof r.baseline==='number' ? Number((r.documents-r.baseline).toFixed(1)) : '—',
          z:typeof r.z === 'number' ? r.z.toFixed(2) : '—',
          coverage:`${r.collection ?? '—'} / ${r.observed_history_days ?? '—'}`,
          alert:anomalyDates.has(r.date) ? (r.z && r.z<0 ? '回落' : '上升') : typeof r.z === 'number' ? '否' : '未评估',
        })),
        summary: `${basis} · UTC · ${eligible}/${days.length} 天具备可评估基线。${sl04?.data?.min_history_days ? '至少需要此前连续 '+sl04.data.min_history_days+' 天完整覆盖。' : ''}` + (peak
          ? `检测到 ${anomalies.length} 个异常日，偏离基线最大的是 ${peak.date}，${peak.z<0?'回落':'上升'}（${peak.documents} 条）。表格显示${showAllDates ? '全部日期' : '异常日'}。`
          : eligible > 0 ? '可评估的日期内未检出异常。其他日期不能据此判断。'
            : '尚未形成历史基线，不能判断是否异常。' + (sl04?.reason || '')) +
          (full ? '全量计数不提供抽样证据。' : ''),
        population:full ? days.reduce((sum,r)=>sum+(r.documents ?? 0),0) : undefined,
        primaryEvidenceId: full ? undefined : extractEvidenceId(peak),
        rowEvidenceIds: displayDays.map(r=>full ? undefined : extractEvidenceId(r)),
        pointCount:days.filter(r=>typeof r.documents==='number').length,
        note:peak ? '偏离最强 · '+peak.date+' · '+peak.documents+' 条 · Z '+peak.z.toFixed(2) : undefined,
        secondaryRefs:displayDays.map(r=>full || typeof r.baseline!=='number' ? undefined : extractEvidenceId({evidence_ref:r.history_evidence})),secondaryLabel:'基线原文',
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
        customBody: lifecycles.length > 0 ? (
          <RankedSignalBars
            items={lifecycles.slice(0, 8).map((l) => {
              const sum = summaryMap.get(l.event_id);
              const peakPhaseDocs = l.phases?.find((ph) => ph.phase === 'peak')?.documents ?? 0;
              const peakDocs = asNum(l.peak_documents ?? peakPhaseDocs);
              const termsText = formatTerms(sum?.terms);
              return {
                label: `${l.event_id} · ${l.start} ~ ${l.end}`,
                count: peakDocs,
                shareText: `${t('Peak', '峰值')} ${l.peak}`,
                subtext: termsText ? `${t('Terms', '共现词')}：${termsText}` : undefined,
                evidenceId: extractEvidenceId(l),
              };
            })}
            tone="indigo"
            unitLabel={t('peak docs', '峰值条')}
            onOpenEvidence={onOpenEvidence}
          />
        ) : undefined,
        columns: [
          { key: 'event_id', label: t('Event', '事件') },
          { key: 'window', label: t('Window (UTC)', '起止区间') },
          { key: 'peak', label: t('Peak Date', '峰值日') },
          { key: 'terms', label: t('Co-occurring terms', '事件共现词') },
          { key: 'phases', label: t('Phases', '阶段与讨论量') },
          { key: 'peak_documents', label: t('Peak docs','峰值声量') },
        ],
        rows: lifecycles.map((l) => {
          const sum = summaryMap.get(l.event_id);
          const peakPhaseDocs = l.phases?.find((ph) => ph.phase === 'peak')?.documents;
          return {
            event_id: l.event_id,
            window: `${l.start} ~ ${l.end}`,
            peak: l.peak,
            peak_documents: l.peak_documents ?? peakPhaseDocs ?? '—',
            phases: l.phases?.map(p=>`${p.phase ?? '—'} ${p.documents ?? '—'}`).join(' · ') || '—',
            terms: formatTerms(sum?.terms) || '—',
          };
        }),
        summary: sl17?.data?.basis==='archive_matches' ? (sl17.reason || '仅有全量日期计数，缺少事件成员，无法归纳生命周期。') : lifecycles.length > 0 ? `共梳理出 ${lifecycles.length} 个已观察异常事件的阶段与共现词；共现词不代表已验证诱因。` : '尚未形成可展示的异常生命周期；历史基线或连续覆盖不足时，不能据此确认没有异常。',
        primaryEvidenceId: extractEvidenceId(lifecycles[0]),
        rowEvidenceIds: lifecycles.map((l) => extractEvidenceId(l)),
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
      const negRate = pctStr(sl09?.data?.negative_rate ?? sl09?.data?.rate);
      const den = asNum(sl09?.data?.denominator);
      const totalDocs = labels.reduce((s, l) => s + asNum(l.documents), 0);
      const negDocs = labels.find((l) => l.label === 'negative')?.documents ?? 0;
      const target = sl09?.data?.target === 'product_clauses' ? t('Product clauses','商品相关分句评价')
        : sl09?.data?.target === 'in_scope_discussion' ? t('Discussion sentiment','范围内讨论情绪')
        : sl09?.data?.target === 'discussion_only' ? t('Discussion only','基础讨论情绪')
        : t('Unknown target','未记录评价对象');
      const prefix = `${target} · `;
      const negFullShare = totalDocs > 0 ? pctStr(negDocs / totalDocs) : '—';
      const runtime = record(sl07?.data.runtime ?? sl09?.data.runtime);
      const method = runtime?.available
        ? [runtime.windowVersion === 2 ? '按对象取句' : '讨论语句',
           (runtime.fallbackReason ? '回退至 ' : '')+'XLM-R '+(runtime.device === 'gpu' ? 'GPU' : 'CPU')+
             (runtime.weightFile === 'model_int8.onnx' ? ' INT8' : runtime.weightFile === 'model_fp16.onnx' ? ' FP16' : ''),
           '不同精度可能改变边界分类，跨次对比请核对引擎和原文',
           '实际推断 '+asNum(runtime.scoredDocs)+' 段，用时 '+Math.round(asNum(runtime.elapsedMs))+' ms',
           runtime.sessionLoadMs ? '模型首次加载 '+Math.round(asNum(runtime.sessionLoadMs))+' ms' : ''].filter(Boolean).join(' · ')
        : runtime?.skippedReason === 'product_clauses' ? '商品分句规则'
        : runtime?.device === 'rule_fallback' ? runtime.requested ? '本地模型不可用，已使用规则' : '规则分析' : '';
      const skipped = asNum(runtime?.unassertedDocs);
      const option: EChartOption | null = labels.length > 0 ? {
        tooltip: { trigger: 'item', formatter: '{b}: {c} ({d}%)' },
        title: totalDocs > 0 ? {
          text: `n=${totalDocs.toLocaleString()}`,
          subtext: t('All items', '全部样本'),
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
            evidenceId: extractEvidenceId(l),
            itemStyle: { color: labelColor(l.label), borderRadius: 4, borderColor: '#fff', borderWidth: 1.5 },
          })),
        }],
      } : null;
      const posDocs = labels.find((l) => l.label === 'positive')?.documents ?? 0;
      const bucketOrder = ['positive', 'negative', 'mixed', 'neutral', 'non_opinion', 'unknown'];
      const orderedBuckets = [...labels]
        .sort((a, b) => {
          const ia = bucketOrder.indexOf(a.label);
          const ib = bucketOrder.indexOf(b.label);
          return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
        })
        .map((l) => ({
          key: l.label,
          label: sentName(l.label),
          count: l.documents,
          shareText: pctStr(l.share ?? (totalDocs > 0 ? l.documents / totalDocs : 0)),
          evidenceId: extractEvidenceId(l),
        }));
      return {
        option,
        customBody: labels.length > 0 ? (
          <SentimentVisualCard
            totalDocs={totalDocs}
            explicitCount={den || (posDocs + negDocs)}
            positiveCount={posDocs}
            negativeCount={negDocs}
            netSentiment={typeof sl08?.data?.net_sentiment === 'number' ? sl08.data.net_sentiment : undefined}
            buckets={orderedBuckets}
            onOpenEvidence={onOpenEvidence}
          />
        ) : undefined,
        height: 240,
        columns: [
          { key: 'label', label: t('Polarity Label', '情感极性') },
          { key: 'documents', label: t('Documents', '文档数') },
          { key: 'share', label: t('Share of Corpus', '占总样本比') },
        ],
        rows: labels.map((l) => ({ label: sentName(l.label), documents: l.documents, share: pctStr(l.share ?? l.documents/totalDocs) })),
        pointCount:labels.filter(l=>l.documents>0).length,
        note:[den>0 ? '负向在单向评价中占 '+negRate+'（'+negDocs+' / '+den+'），在全部样本中占 '+negFullShare+'（'+negDocs+' / '+totalDocs+'）' : undefined,
          method, skipped ? skipped+' 条缺少可归属的断言，暂不判定' : ''].filter(Boolean).join(' · '),
        summary: prefix + (totalDocs === 1
          ? t(`One item classified as ${sentName(labels[0].label)}. Check the source before interpreting it.`, `只有 1 条样本，系统归类为「${sentName(labels[0].label)}」。请核对原文，暂不判断整体口碑。`)
          : den > 0 && den < 5
          ? t(`${den} explicit opinions, ${negDocs} negative. Too few to infer overall sentiment.`,
              `明确正负评价 ${den} 条，其中负面 ${negDocs} 条。评价较少，暂不判断整体口碑。`)
          : den > 0
          ? t(
              `Of ${totalDocs.toLocaleString()} total docs, ${negDocs.toLocaleString()} are negative (${negFullShare}). Among ${den.toLocaleString()} explicit opinion docs, ${posRate} are positive and ${negRate} are negative${typeof sl08?.data?.net_sentiment === 'number' ? ` (net sentiment ${sl08.data.net_sentiment.toFixed(2)})` : ''}.`,
              `全部 ${totalDocs.toLocaleString()} 条核心样本中，负面 ${negDocs.toLocaleString()} 条（占总样本 ${negFullShare}）。在 ${den.toLocaleString()} 条单向正负评价中（覆盖 ${pctStr(den/totalDocs)}），正面占 ${posRate}，负面占 ${negRate}${typeof sl08?.data?.net_sentiment === 'number' ? `，净情感指数 ${sl08.data.net_sentiment.toFixed(2)}` : ''}。点击下方极性卡片可回查对应原文。`,
            )
          : t('No single-direction opinions. See the label counts.', '没有单向正负评价，无法计算正负占比。请按实际分类核对。')),
        trace: negDocs ? '回查原文证据 · 单向负面' : '回查原文证据 · ' + sentName(labels[0]?.label ?? ''),
        primaryEvidenceId: extractEvidenceId(labels.find(l => l.label === 'negative') ?? labels[0]),
        rowEvidenceIds: labels.map((l) => extractEvidenceId(l)),
      };
    }

    if (pid === 'P10') {
      const pr02 = findMetric(panel, needMetric);
      const states = asList<{ state: string; documents: number; rate: number; evidence_ref?: { id?: string } }>(pr02?.data?.states).filter(row => row.documents > 0).sort((a, b) => b.documents - a.documents);
      const option: EChartOption | null = states.length > 0 ? {
        tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
        grid: { left: 116, right: 48, top: 12, bottom: 24 },
        xAxis: { type: 'value', minInterval: 1, splitLine: { lineStyle: { color: colors.grid } } },
        yAxis: { type: 'category', inverse: true, data: states.map((s) => DEMAND_LABELS[s.state] ?? s.state), axisLabel: { fontSize: 11, color: colors.muted } },
        series: [{ name: t('Documents', '命中文档数'), type: 'bar', barMaxWidth: 20, label: { show: true, position: 'right', fontSize: 11, color: colors.muted }, itemStyle: { color: colors.primary, borderRadius: [0, 4, 4, 0] }, data: states.map(row=>boundPoint(row.documents,row)) }],
      } : null;
      const hits = asNum(pr02?.data?.hits ?? pr02?.data?.documents);
      const rate = pctStr(pr02?.data?.rate);
      return {
        option,
        customBody: states.length > 0 ? (
          <RankedSignalBars
            items={states.map((s) => ({
              label: DEMAND_LABELS[s.state] ?? s.state,
              count: s.documents,
              shareText: pctStr(s.rate),
              evidenceId: extractEvidenceId(s),
            }))}
            tone="teal"
            unitLabel={t('items', '条')}
            kpis={[
              { label: t('Active demand total', '主动需求总计'), value: hits.toLocaleString() },
              { label: t('Demand density', '占样本密度'), value: rate },
            ]}
            onOpenEvidence={onOpenEvidence}
          />
        ) : undefined,
        height: Math.max(168, Math.min(320, states.length * 30 + 44)),
        columns: [
          { key: 'state', label: t('Demand Signal', '需求信号类型') },
          { key: 'documents', label: t('Documents', '命中文档数') },
          { key: 'rate', label: t('Density', '占总样本密度') },
        ],
        rows: states.map((s) => ({ state: DEMAND_LABELS[s.state] ?? s.state, documents: s.documents, rate: pctStr(s.rate) })),
        summary: hits > 0 ? `${needMetric === 'PR02' ? '主动需求' : needMetric} · ${hits.toLocaleString()} 条原文（${rate}）。各类别可重叠。主动需求与选购咨询分别统计，不能直接当作购买量。`
          : pr02?.reason || '未识别到明确需求表达，可抽查用户咨询或扩大检索范围。',
        primaryEvidenceId: hits ? extractEvidenceId(pr02?.data) : undefined,
        rowEvidenceIds: states.map((s) => extractEvidenceId(s)),
      };
    }

    if (pid === 'P11') {
      if(p11Tab==='resolution'){
        const groups=asList(findMetric(panel,'OD06')?.data?.resolution_groups);
        return {
          option:null,
          columns:[
            {key:'label',label:t('Issue · attempt · outcome','障碍 · 尝试 · 结果')},
            {key:'cost',label:t('Cost excerpt','成本原句片段')},
            {key:'documents',label:t('Items','篇数')},
            {key:'known',label:t('Known threads','已知串')},
            {key:'missing',label:t('No thread ID','缺串号篇数')},
            {key:'period',label:t('Dated threads','有日期讨论串的跨度')},
            {key:'observation',label:t('Recurrence','跨期情况')},
          ],
          rows:groups.map(row=>{
            const {label,cost,period,observation}=resolutionGroup(row,lang);
            return {label,cost,period,observation,documents:row.documents,known:row.known_threads,missing:row.missing_thread_documents};
          }),
          rowEvidenceIds:groups.map(extractEvidenceId),
          summary:t('Compare self-reports for the same attempt. Costs are examples. A document may appear in multiple groups.',
            '同一方案下，对照仍有障碍与已解决的原文。成本只列同句示例，未提成本的另列。一篇可命中多组，不能相加估算成功率。'),
          note:t('Only distinct threads at least seven days apart in the same group qualify. This is not continuous coverage.',
            '仅核查目标词同句的咨询和本人尝试。跨期要求同组两个不同讨论串的原文相隔至少 7 天，不代表持续发生或同一用户复发。'),
        };
      }
      if(p11Tab==='symptoms' && signals){
        const rows=signals.groups;
        return {option:null,
          note:signals.repeated?undefined:t('No confirmed recurrence across independent threads.',
            '同一症状尚未在多个独立讨论串中得到确认，先按个案核查。'),
          columns:[{key:'name',label:t('Symptom','症状')},{key:'documents',label:t('Items','相关篇数')},
            {key:'threads',label:t('Known threads','已知独立讨论串')},{key:'unknown',label:t('Missing thread ID','缺讨论串标识的原文')}],
          rows:rows.map(row=>({name:String(row.name),documents:row.documents,threads:asNum(row.threads),
            unknown:Math.max(0,row.documents-asNum(row.thread_coverage))})),
          primaryEvidenceId:rows[0]?.evidence_ref.id,rowEvidenceIds:rows.map(row=>row.evidence_ref.id),
          summary:t('Verify model, use case and resolution in the originals. Items can overlap across symptoms.',
            '按原文描述的具体症状分组，每篇可涉及多个症状。核实型号、使用场景和解决状态后再判断是否重复发生。')};
      }
      if (p11Tab === 'context') {
        const metric = findMetric(panel, 'OD30');
        const contexts = asList<{ context: string; documents: number; denominator: number; rate: number | null; evidence_ref?: { id?: string } }>(metric?.data?.contexts);
        const labels: Record<string, string> = { usage: t('Usage context', '使用语境'), price: t('Price context', '价格语境'), alternatives_and_workarounds: t('Alternatives & workarounds', '替代与变通语境') };
        return {
          option: contexts.length ? { tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } }, grid: { left: 138, right: 32, top: 16, bottom: 26 },
            xAxis: { type: 'value', minInterval: 1, splitLine: { lineStyle: { color: colors.grid, type: 'dashed' } } }, yAxis: { type: 'category', inverse: true, axisLine: { show: false }, axisTick: { show: false }, data: contexts.map((row) => `${labels[row.context] ?? row.context} (n=${row.denominator})`) },
            series: [{ type: 'bar', barMaxWidth: 16, name: t('Documents', '命中文档'), data: contexts.map((row) => ({ value: row.documents, evidenceId: extractEvidenceId(row) })), itemStyle: { color: colors.teal, borderRadius: [0, 6, 6, 0] } }] } : null,
          customBody: contexts.length > 0 ? (
            <RankedSignalBars
              items={contexts.map((row) => ({
                label: labels[row.context] ?? row.context,
                count: row.documents,
                shareText: typeof row.rate === 'number' ? pctStr(row.rate) : undefined,
                subtext: `${t('Eligible population', '合格分母')} n=${row.denominator.toLocaleString()}`,
                evidenceId: extractEvidenceId(row),
              }))}
              tone="indigo"
              unitLabel={t('items', '条')}
              onOpenEvidence={onOpenEvidence}
            />
          ) : undefined,
          columns: [{ key: 'context', label: t('Context', '语境') }, { key: 'documents', label: t('Documents', '命中文档') },
            { key: 'denominator', label: t('Eligible population', '本行合格分母') }, { key: 'rate', label: t('Rate', '本行占比') }],
          rows: contexts.map((row) => ({ context: labels[row.context] ?? row.context, documents: row.documents, denominator: row.denominator, rate: typeof row.rate === 'number' ? pctStr(row.rate) : '—' })),
          summary: '使用与价格语境以需求/痛点合格文档为分母；替代与变通以本研究有效样本为分母。各行可重叠，只描述同篇文档共现，不代表因果或购买转化。',
          primaryEvidenceId: extractEvidenceId(contexts.find(row=>row.documents>0)),
          rowEvidenceIds: contexts.map((row) => extractEvidenceId(row)),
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
        grid: { left: 134, right: 48, top: 12, bottom: 24 },
        xAxis: { type: 'value', minInterval: 1, splitLine: { lineStyle: { color: colors.grid, type: 'dashed' } } },
        yAxis: {
          type: 'category',
          inverse: true,
          axisLine: { show: false },
          axisTick: { show: false },
          data: clusters.map((c) => PAIN_LABELS[c.name] ?? c.name),
          axisLabel: { fontSize: 11.5, color: rawColors.ink, width: 122, overflow: 'truncate' },
        },
        series: [{
          name: p11Tab === 'need' ? t('Need documents', '需求文档数') : t('Pain Docs', '痛点文档数'),
          type: 'bar',
          barMaxWidth: 16,
          label: { show: true, position: 'right', fontSize: 11, color: colors.muted },
          itemStyle: { color: p11Tab === 'need' ? colors.teal : colors.coral, borderRadius: [0, 6, 6, 0] },
          data: clusters.map(c=>boundPoint(valOf(c),c)),
        }],
      } : null;
      return {
        option,
        customBody: clusters.length > 0 ? (
          <RankedSignalBars
            items={clusters.slice(0, 10).map((c) => ({
              label: PAIN_LABELS[c.name] ?? c.name,
              count: valOf(c),
              shareText: typeof c.rate === 'number' ? pctStr(c.rate) : undefined,
              evidenceId: extractEvidenceId(c),
            }))}
            tone={p11Tab === 'need' ? 'teal' : 'coral'}
            unitLabel={t('items', '条')}
            onOpenEvidence={onOpenEvidence}
          />
        ) : undefined,
        height: Math.max(150, Math.min(320, clusters.length * 32 + 44)),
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
        primaryEvidenceId: extractEvidenceId(clusters[0]),
        rowEvidenceIds: clusters.map((c) => extractEvidenceId(c)),
      };
    }

    // P12: Price & Purchase Stages
    if (pid === 'P12') {
      const pr24 = findMetric(panel, 'PR24');
      const mi24 = findMetric(panel, 'MI24');
      const mi28 = findMetric(panel, 'MI28');
      const omitted = asNum(mi24?.data?.omitted_mentions);
      if(p12Tab==='offers' && signals?.anchor){
        const {anchor,offers,around}=signals;
        const rows=[anchor,...offers.filter(row=>row!==anchor)];
        return {option:null,
          note:around?[anchor.date,calendar?.basis==='archive_matches'?t('Archive matches','归档主帖命中'):t('Selected items','入选样本'),
            t('Prior 7 days','前 7 天')+' '+around.before.toLocaleString(),t('That day','当日')+' '+around.anchor.toLocaleString(),
            t('Next 7 days','后 7 天')+' '+around.after.toLocaleString()].join(' · '):
            t('No mention date has full coverage for both adjacent weeks.','没有前后各 7 天均完整观测的提及日，暂不能对照前后变化。'),
          columns:[{key:'date',label:t('Publication date (UTC)','发布日期（UTC）')},
            {key:'documents',label:t('Items mentioning promotional prices','提及促销价的原文')}],
          rows:rows.map(row=>({date:String(row.date),documents:row.documents})),
          primaryEvidenceId:anchor.evidence_ref.id,rowEvidenceIds:rows.map(row=>row.evidence_ref.id),
          summary:t('Check campaign timing separately from publication. Changes in discussion do not establish a promotion effect.',
            '首行优先列出前后各有 7 天完整观测的日期。发布日期与活动日期可能不同，声量变化不能证明促销效果。')};
      }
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
          rowEvidenceIds: quotes.map(row => extractEvidenceId(row)),
        };
      }
      if (p12Tab === 'prices' || p12Tab==='distribution') {
        const cohorts = asList<{ cohort?: string; currency?: string; period?: string; target?: string; target_label?: string; kind?: string; amount_role?: string;
          documents?:number; known_threads?:number; missing_thread_documents?:number; mentions?: number; observations?: number; min?: number; median?: number; max?: number; evidence_ref?: { id?: string };
          buckets?: Array<{ lower: number; upper: number; inclusive_upper: boolean; mentions: number; evidence_ref?: { id?: string; member_count?:number } }> }>(
          mi24?.data?.cohorts,
        );
        const selected = cohorts[Math.min(priceCohortIndex, cohorts.length - 1)];
        const buckets = selected?.buckets ?? [];
        const intervals = buckets.map(b=>'['+b.lower+', '+b.upper+(b.inclusive_upper?']':')'));
        const cohortLabel = (cohort: typeof selected) => priceCohortLabel(cohort, lang);
        const option: EChartOption | null = buckets.length > 1 ? {
          tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
          grid: { left: 48, right: 24, top: 36, bottom: 52 },
          xAxis: { type: 'category', name: selected.currency, data: intervals, axisLine: { lineStyle: { color: colors.grid } }, axisTick: { show: false }, axisLabel: { fontSize: 10.5, color: colors.muted, rotate: buckets.length > 5 ? 20 : 0 } },
          yAxis: { type: 'value', name: t('Amount mentions', '金额提及次数'), minInterval: 1, splitLine: { lineStyle: { color: colors.grid, type: 'dashed' } }, axisLabel: { fontSize: 10.5, color: colors.muted } },
          series: [{ name: cohortLabel(selected), type: 'bar', barMaxWidth: 32, itemStyle: { color: colors.amber, borderRadius: [6, 6, 0, 0] },
            label: { show: true, position: 'top', fontSize: 11, color: colors.muted }, data: buckets.map((bucket) => ({ value: bucket.mentions, evidenceId: extractEvidenceId(bucket) })) }],
        } : null;
        if (p12Tab==='distribution') return {
          option, pointCount:buckets.filter(b=>b.mentions>0).length,
          note:t('Amount mentions / distinct items','金额提及次数 / 独立原文篇数')+' · '+
            [selected.observations??selected.mentions??'—',selected.documents??'—'].join(' / '),
          columns:[{key:'cohort',label:t('Price group','金额组')},{key:'range',label:t('Interval','金额区间')},
            {key:'mentions',label:t('Mentions','提及次数')},{key:'documents',label:t('Distinct items','原文篇数')}],
          rows:buckets.map((b,i)=>({cohort:cohortLabel(selected),range:intervals[i],mentions:b.mentions,documents:bucketDocuments(b)??'—'})),
          summary:cohortLabel(selected)+' · 每一行按金额提及次数计数，同一篇原文可以在多个区间出现。单组金额不能代表成交水平。',
          rowEvidenceIds:buckets.map(extractEvidenceId), primaryEvidenceId:extractEvidenceId(selected),
        };
        return {
          option:null,
          columns: [
            { key: 'cohort', label: t('Price group · Publication month', '金额组 · 发布月') },
            { key: 'documents', label: t('Items','原文篇数') },
            { key: 'known', label: t('Known threads','已知讨论串') },
            { key: 'missing', label: t('No thread ID','缺串号篇数') },
            { key: 'mentions', label: t('Mentions', '提及次数') },
            { key: 'min', label: t('Min', '最低') },
            { key: 'median', label: t('Median', '中位数') },
            { key: 'max', label: t('Max', '最高') },
          ],
          distributions:cohorts.map(row=>(row.buckets?.length??0)>1),
          note:cohorts.some(c=>(c.observations ?? c.mentions ?? 0)<3) ?
            t('Groups with fewer than three amounts do not establish a typical price.','不足 3 次金额提及的分组，不能据中位数估算典型价格。'):undefined,
          rows: cohorts.map((c) => ({
            cohort: cohortLabel(c), documents:c.documents ?? '—', known:c.known_threads ?? '—',missing:c.missing_thread_documents ?? '—',
            mentions: c.observations ?? c.mentions ?? '—',
            min: c.min ?? '—',
            median: c.median ?? '—',
            max: c.max ?? '—',
          })),
          summary: cohorts.length > 0
            ? `共 ${cohorts.length} 个独立金额组，另有 ${omitted} 次金额未计入。按商品、规格、市场、发布月、币种和报价类型分组。预算只表示期望支出，不能与实付金额合并估算成交价。`
            : `有 ${asNum(pr24?.data?.documents)} 条价格讨论，暂未形成可比较的金额组。`,
          primaryEvidenceId: cohorts.length===1?extractEvidenceId(selected):undefined,
          rowEvidenceIds: cohorts.map((c) => extractEvidenceId(c)),
        };
      }
      const stages = asList<{ stage: string; documents: number; rate: number; evidence_ref?: { id?: string } }>(mi28?.data?.stages).filter(row => row.documents > 0);
      const option: EChartOption | null = stages.length > 0 ? {
        tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
        grid: { left: 118, right: 30, top: 16, bottom: 24 },
        xAxis: { type: 'value', minInterval: 1, splitLine: { lineStyle: { color: colors.grid, type: 'dashed' } } },
        yAxis: { type: 'category', inverse: true, axisLine: { show: false }, axisTick: { show: false }, data: stages.map((s) => STAGE_LABELS[s.stage] ?? s.stage), axisLabel: { fontSize: 11, color: rawColors.ink } },
        series: [{ name: t('Documents', '命中文档数'), type: 'bar', barMaxWidth: 16, itemStyle: { color: colors.amber, borderRadius: [0, 6, 6, 0] }, data: stages.map(row=>boundPoint(row.documents,row)) }],
      } : null;
      const priceDocs = asNum(pr24?.data?.documents);
      const priceRate = pctStr(pr24?.data?.rate);
      return {
        option,
        customBody: stages.length > 0 ? (
          <RankedSignalBars
            items={stages.map((s) => ({
              label: STAGE_LABELS[s.stage] ?? s.stage,
              count: s.documents,
              shareText: pctStr(s.rate),
              evidenceId: extractEvidenceId(s),
            }))}
            tone="amber"
            unitLabel={t('items', '条')}
            kpis={priceDocs > 0 ? [
              { label: t('Price discussions', '价格讨论'), value: `${priceDocs.toLocaleString()} ${t('items', '条')}` },
              { label: t('Price share', '价格讨论占比'), value: priceRate },
            ] : undefined}
            onOpenEvidence={onOpenEvidence}
          />
        ) : undefined,
        height: Math.max(160, Math.min(300, stages.length * 32 + 44)),
        columns: [
          { key: 'stage', label: t('Purchase Stage', '购买决策阶段') },
          { key: 'documents', label: t('Documents', '命中文档数') },
          { key: 'rate', label: t('Share', '占总样本比') },
        ],
        rows: stages.map((s) => ({ stage: STAGE_LABELS[s.stage] ?? s.stage, documents: s.documents, rate: pctStr(s.rate) })),
        summary: `价格讨论 ${asNum(pr24?.data?.documents)} 条（${pctStr(pr24?.data?.rate)}）。同一条原文可涉及多个阶段，各阶段数量不能用来估计转化率。`,
        primaryEvidenceId: extractEvidenceId(stages[0]),
        rowEvidenceIds: stages.map((s) => extractEvidenceId(s)),
      };
    }

    if (pid === 'P13') {
      const mi05 = findMetric(panel, 'MI05');
      const mi06 = findMetric(panel, 'MI06');
      const mi07 = findMetric(panel, 'MI07');

      const mi14 = findMetric(panel, 'MI14');
      const mi13 = findMetric(panel, 'MI13');

      if (p13Tab === 'models') {
        const pairs = asList(mi14?.data?.model_links ?? mi14?.data?.model_pairs);
        return {
          option:null,
          columns:[{key:'pair',label:t('Models','型号对')},{key:'state',label:t('Context','关系与语境')},{key:'documents',label:t('Items','篇数')},
            {key:'known',label:t('Known threads','已知讨论串')},{key:'missing',label:t('No thread ID','缺串号篇数')}],
          rows:pairs.map(p=>({
            pair:modelLink(p,lang).pair,state:modelLink(p,lang).context,
            documents:p.documents,known:p.known_threads ?? '—',missing:p.missing_thread_documents ?? '—',
          })),
          rowEvidenceIds:pairs.map(extractEvidenceId),
          summary:mi14?.data?.model_links ? t('Arrows indicate a stated direction. Only self-reports describe a completed switch.',
            '箭头仅标示原句方向。只有「换用 · 本人自述」描述已换用，备选和共提不能推断偏好。') : t('Same-sentence model comparisons may include alternatives and negations. They do not establish a preference.',
            '按同句出现的两个具体型号核查，包含同品牌备选和否定语境，未据此推断购买偏好。'),
        };
      }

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
          primaryEvidenceId: extractEvidenceId(pairs[0]),
          rowEvidenceIds: pairs.map((p) => extractEvidenceId(p)),
        };
      }

      if (p13Tab === 'cooccur') {
        const edges = asList<{ brand_a: string; brand_b: string; co_documents: number; lift: number; npmi: number; evidence_ref?: { id?: string } }>(mi13?.data?.edges);
        const nodes = [...new Set(edges.flatMap((edge) => [edge.brand_a, edge.brand_b]))];
        return {
          option: edges.length ? {
            tooltip: { trigger: 'item' },
            series: [{ type: 'graph', layout: 'circular', roam: true,
              data: nodes.map((name) => ({ id: name, name, symbolSize: 32, itemStyle: { color: colors.teal, borderColor: '#ffffff', borderWidth: 2, shadowBlur: 8, shadowColor: 'rgba(15, 23, 42, 0.14)' } })),
              links: edges.map((edge) => ({ source: edge.brand_a, target: edge.brand_b, value: edge.co_documents,
                evidenceId: extractEvidenceId(edge), lineStyle: { width: Math.min(7, 1.5 + Math.sqrt(edge.co_documents)), color: colors.primary, opacity: 0.55, curveness: 0.14 } })),
              label: { show: true, color: rawColors.ink, fontSize: 11.5, fontWeight: 600 }, edgeLabel: { show: true, formatter: '{c}', fontSize: 10.5, color: colors.muted }, emphasis: { focus: 'adjacency' },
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
          primaryEvidenceId: extractEvidenceId(edges[0]),
          rowEvidenceIds: edges.map((e) => extractEvidenceId(e)),
        };
      }

      const brands = asList<{
        brand: string;
        documents: number;
        sov_share: number;
        coverage_rate: number;
        aliases_matched?: string[];
        evidence_ref?: { id?: string };
      }>(asList(mi06?.data?.brands).length ? mi06?.data?.brands : mi05?.data?.brands);
      const brandMetric=asList(mi06?.data?.brands).length ? mi06 : mi05;
      const isShare=brandMeasure==='sov_share';
      const percent=brandMeasure!=='documents';
      const unit=isShare ? t('Share of voice','声量份额') : percent ? t('Item coverage','文档覆盖率') : t('Items mentioning brand','提及篇数');
      const base=isShare ? brandMetric?.data.total_brand_mentions : brandMetric?.data.denominator ?? brandMetric?.selected_documents;
      const caption=typeof base==='number' ? base.toLocaleString() : t('unknown','未记录');
      const top=brands.slice(0,12);
      const option: EChartOption | null = brands.length > 0 && top.every(b=>Number.isFinite(b[brandMeasure])) ? {
        tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: (value:number)=>value+(percent?'%':'') },
        grid: { left: 124, right: 64, top: 12, bottom: 24 },
        xAxis: { type: 'value', ...(percent?{axisLabel:{formatter:'{value}%', fontSize: 10.5, color: colors.muted}}:{minInterval:1, axisLabel: { fontSize: 10.5, color: colors.muted }}), splitLine: { lineStyle: { color: colors.grid, type: 'dashed' } } },
        yAxis: { type: 'category', inverse: true, axisLine: { show: false }, axisTick: { show: false }, data: brands.slice(0,12).map((b) => b.brand), axisLabel: { fontSize: 11.5, color: rawColors.ink, width: 112, overflow: 'truncate' } },
        series: [{ name: unit, type: 'bar', barMaxWidth: 16,
          label: { show: true, position: 'right', formatter:percent?'{c}%':'{c}', fontSize: 11, color: colors.muted },
          itemStyle: { color: colors.teal, borderRadius: [0, 6, 6, 0] },
          data: top.map(row=>boundPoint(percent?Number((row[brandMeasure]*100).toFixed(1)):row.documents,row)) }],
      } : null;
      return {
        option,
        height: Math.max(168, Math.min(320, top.length * 30 + 44)),
        columns: [
          { key: 'brand', label: t('Brand', '规范品牌') },
          { key: 'documents', label: t('Mentions', '提及篇数') },
          { key: 'sov', label: t('SOV (MI06)', '声量份额') },
          { key: 'cov', label: t('Doc Coverage', '文档覆盖率') },
        ],
        note:unit+' · '+(isShare
          ? t('Base: all recognized brand–item pairs','分母为全部品牌与原文的去重组合')
          : t('Sample items. Each brand counts once per item.','样本原文，每篇按品牌各计一次'))+' · '+caption,
        rows: brands.map((b) => ({ brand: b.brand, documents: b.documents, sov: brands.length>1?pctStr(b.sov_share):'—', cov: pctStr(b.coverage_rate) })),
        summary: brands.length === 1
          ? t('Only one recognized brand. Other names may be missing from the dictionary. No comparative share is shown.',
              '词表仅识别到一个品牌，可能漏掉了目标产品。请查阅行内原文，当前样本不足以比较品牌声量。')
          : brands.length > 0
          ? `图示提及篇数前 ${Math.min(12, brands.length)} 个品牌，声量份额按品牌提及统计。共识别 ${asNum(mi07?.data?.distinct_brands) || brands.length} 个品牌，品牌提及覆盖率 ${pctStr(mi07?.data?.coverage_rate)}（未匹配品牌占 ${pctStr(mi07?.data?.unmatched_rate)}）；声量份额 Top 1 为「${brands[0].brand}」（${pctStr(brands[0].sov_share)}）。`
          : mi05?.reason || '当前样本未命中已知品牌词表。',
        primaryEvidenceId: extractEvidenceId(brands[0]),
        rowEvidenceIds: brands.map((b) => extractEvidenceId(b)),
      };
    }

    if (pid === 'P14') {
      const mi19 = findMetric(panel, 'MI19');
      const pr07 = findMetric(panel, 'PR07');
      const pr13 = findMetric(panel, 'PR13');
      const od16 = findMetric(panel, 'OD16');

      if (p14Tab === 'feedback') {
        const feedback=asList(mi19?.data?.feedback);
        const usages:Record<string,string>={used:'使用过',considered:'考虑中',recommended:'推荐',mentioned:'提及'};
        const polarity:Record<string,string>={positive:'正面',negative:'负面',mixed:'正负并存'};
        const lines=feedback.map(group=>{
          const examples=asList(group.examples);
          return {
            product:[group.brand,group.model].filter(Boolean).join(' '),
            known:group.known_threads ?? '—',missing:group.missing_thread_documents ?? '—',
            attribute:group.attribute, polarity:polarity[String(group.polarity)] ?? '—', documents:group.documents,
            excerpt:examples.map(e=>{
              const conditions=asList(e.conditions).map(x=>x.raw).filter(Boolean).join('、');
              return [usages[String(e.usage_state)],conditions,e.raw].filter(Boolean).join(' · ');
            }).join('\n') || '—',
          };
        });
        return {
          option:null,
          columns:[{key:'product',label:t('Brand / model','品牌 / 型号')},{key:'attribute',label:t('Attribute','属性')},
            {key:'polarity',label:t('Direction','评价')},{key:'documents',label:t('Items','篇数')},
            {key:'known',label:t('Known threads','已知讨论串')},{key:'missing',label:t('No thread ID','缺串号篇数')},
            {key:'excerpt',label:t('Usage · conditions · excerpts','使用状态 · 同句条件 · 原文示例')}],
          rows:lines,rowEvidenceIds:feedback.map(extractEvidenceId),
          customBody:lines.length>1 ? <FeedbackMatrix rows={lines} refsByRow={feedback.map(extractEvidenceId)} open={onOpenEvidence}/> : undefined,
          summary:(mi19?.data?.feedback_truncated ? '仅列部分反馈。' : '')+'按对象、属性与方向分列，一篇原文可能出现在多行。示例仅代表所列片段，回查可看该组全部成员。',
        };
      }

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
        }>(pr07?.data?.attributes);
        const rated = attrs.filter(a=>Number.isFinite(a.negative_rate) && a.opinion_denominator>0);
        const option: EChartOption | null = rated.length > 0 ? {
          tooltip: { trigger: 'item' },
          grid: { left: 64, right: 36, top: 36, bottom: 48 },
          xAxis: { type: 'value', name: t('Mentioned documents', '属性提及文档'), nameLocation: 'middle', nameGap: 30, splitLine: { lineStyle: { color: colors.grid, type: 'dashed' } }, axisLabel: { fontSize: 10.5, color: colors.muted } },
          yAxis: { type: 'value', name: t('Negative among explicit opinions', '明确正负评价中的负面率'), min: 0, max: 100, axisLabel: { formatter: '{value}%', fontSize: 10.5, color: colors.muted }, splitLine: { lineStyle: { color: colors.grid, type: 'dashed' } } },
          series: [{ name: t('Opportunities to validate', '待验证机会'), type: 'scatter',
            label: { show: true, position: 'top', formatter: '{b}', fontSize: 10.5, color: rawColors.ink },
            labelLayout: { hideOverlap: true },
            data: rated.map((a) => ({ name: a.attribute, value: [a.documents, Number(((a.negative_rate ?? 0) * 100).toFixed(1)), a.opinion_denominator],
              evidenceId: extractEvidenceId(a), symbolSize: Math.min(48, 12 + Math.sqrt(a.opinion_denominator) * 3),
              label: { show: !a.low_support },
              itemStyle: { color: a.low_support ? colors.muted : colors.coral, opacity: a.low_support ? 0.38 : 0.85, borderColor: '#ffffff', borderWidth: 1.5 } })),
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
            negRate: typeof a.negative_rate === 'number' && a.opinion_denominator>0 ? pctStr(a.negative_rate) : '无明确极性',
            denominator: a.opinion_denominator,
          })),
          summary: rated.length > 0
            ? `横轴为属性提及文档数，纵轴为明确正负评价中的负面率，气泡大小为该属性明确正负评价数；低支持量以淡色标记。这些是待验证机会，不能据此推断市场规模。`
            : pr07?.reason || '暂无足够属性级正负评价。',
          pointCount:rated.length,
          primaryEvidenceId: extractEvidenceId(rated[0]) ?? extractEvidenceId(attrs[0]),
          rowEvidenceIds: attrs.map((a) => extractEvidenceId(a)),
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
          demand_evidence_ref?: { id?: string };
        }>(pr13?.data?.scenarios);
        const option: EChartOption | null = scens.length > 0 ? {
          tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
          legend: { top: 0, textStyle: { fontSize: 11, color: colors.muted } },
          grid: { left: 118, right: 28, top: 28, bottom: 24 },
          xAxis: { type: 'value', minInterval: 1, splitLine: { lineStyle: { color: colors.grid, type: 'dashed' } }, axisLabel: { fontSize: 10.5, color: colors.muted } },
          yAxis: { type: 'category', inverse: true, axisLine: { show: false }, axisTick: { show: false }, data: scens.map((s) => s.scenario), axisLabel: { fontSize: 11.5, color: rawColors.ink, width: 106, overflow: 'truncate' } },
          series: [
            { name: t('All Mentions', '全部场景提及'), type: 'bar', barMaxWidth: 13, itemStyle: { color: rawColors.series[0], borderRadius: [0, 6, 6, 0] }, data: scens.map((s) => ({value:s.documents, evidenceId:extractEvidenceId(s)})) },
            { name: t('Active Demand', '场景主动需求'), type: 'bar', barMaxWidth: 13, itemStyle: { color: rawColors.series[2], borderRadius: [0, 6, 6, 0] }, data: scens.map((s) => ({value:s.demand_documents, evidenceId:extractEvidenceId({evidence_ref:s.demand_evidence_ref, documents:s.demand_documents})})) },
          ],
        } : null;
        return {
          option,
          height: Math.max(176, Math.min(340, scens.length * 36 + 56)),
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
          primaryEvidenceId: extractEvidenceId(scens[0]),
          rowEvidenceIds: scens.map((s) => extractEvidenceId(s)),
          secondaryRefs: scens.map(s=>extractEvidenceId({evidence_ref:s.demand_evidence_ref, documents:s.demand_documents})),
          secondaryLabel: t('Requests','需求原文'),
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
            excerpt: c.excerpt,
          })),
          summary: cases.length > 0
            ? `共提取 ${asNum(od16?.data?.documents)} 篇用户变通/自制/第三方替代方案（OD16，占样本 ${pctStr(od16?.data?.rate)}），先核对实际效果与未解决的障碍。`
            : od16?.reason || '当前样本未检测到显著用户变通方案。',
          primaryEvidenceId: extractEvidenceId(cats[0]) ?? extractEvidenceId(od16?.data),
          rowEvidenceIds: cases.map((c) => extractEvidenceId(c)),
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
      const negative=opinionMeasure==='negativePct';
      const unit=negative?t('Negative rate (%)','负面率 (%)'):t('Net sentiment','净情感指数');
      const annotated=cells.map(c=>({...c,opinion:explicitOpinion(c.positive,c.negative,c.opinion_denominator)}));
      const ratedCells=annotated.filter(c=>c.opinion && attrs.includes(c.attribute) && brands.includes(c.brand));
      const hmData=ratedCells.map(c=>({
        value:[attrs.indexOf(c.attribute),brands.indexOf(c.brand),c.opinion![opinionMeasure]],
        evidenceId:extractEvidenceId(c),itemStyle:{opacity:c.low_support ? 0.28 : 1},
      }));
      const option: EChartOption | null = brands.length > 0 && attrs.length > 0 && hmData.length > 0 ? {
        tooltip: { position: 'top' },
        grid: { left: 112, right: 20, top: 14, bottom: 52 },
        xAxis: { type: 'category', data: attrs, axisLine: { show: false }, axisTick: { show: false }, splitArea: { show: false }, axisLabel: { fontSize: 10.5, color: colors.muted, rotate: attrs.length > 5 ? 20 : 0 } },
        yAxis: { type: 'category', data: brands, axisLine: { show: false }, axisTick: { show: false }, splitArea: { show: false }, axisLabel: { fontSize: 11.5, color: rawColors.ink } },
        visualMap: {
          min: negative ? 0 : -1,
          max: negative ? 100 : 1,
          orient: 'horizontal',
          left: 'center',
          bottom: 0,
          itemHeight: 80,
          itemWidth: 10,
          inRange: { color: negative?['#f6f8f7','#e9a29d','#c44543'] : ['#c44543', '#e9a29d', '#f6f8f7', '#7bc4b4', '#168061'] },
        },
        series: [{ name:unit, type: 'heatmap', data: hmData, itemStyle: { borderRadius: 5, borderColor: '#ffffff', borderWidth: 2 }, label: { show: true, fontSize: 10.5, color: '#1b2620', fontWeight: 600 } }],
      } : null;
      return {
        option,
        height: Math.max(240, Math.min(440, brands.length * 38 + 90)),
        pointCount:ratedCells.length,
        note:unit+' · '+t('Only explicit positive and negative items count in the denominator. Evidence covers all mentions.',
          '分母只计明确正评与负评。回查原文包含该单元格的全部提及。'),
        columns: [
          { key: 'brand', label: t('Brand', '品牌') },
          { key: 'attribute', label: t('Attribute', '属性') },
          { key: 'posNeg', label: t('Pos / Neg', '正 / 负') },
          { key: 'documents', label:t('All items','全部提及篇数') },
          { key: 'denominator', label:t('Rated items','明确正负评价分母') },
          { key: 'negative', label:t('Negative rate','负面率') },
          { key: 'nsi', label: t('Net Sentiment', '净情感 [-1,+1]') },
        ],
        rows: annotated.map((c) => ({
          brand: c.brand,
          attribute: `${c.attribute}${c.low_support ? ' (低样本)' : ''}`,
          posNeg: `${c.positive} / ${c.negative}`,
          documents:c.documents,denominator:c.opinion_denominator,
          negative:c.opinion?c.opinion.negativePct+'%':'—',
          nsi:c.opinion?c.opinion.net.toFixed(2):'—',
        })),
        summary: cells.length > 0
          ? `共 ${cells.length} 个品牌与属性组合中，${ratedCells.length} 个有明确正负评价。低支持单元以淡色显示，无法计算时留空。`
          : mi19?.reason || '当前样本的品牌×属性共现评价不足。',
        primaryEvidenceId: extractEvidenceId(ratedCells[0]) ?? extractEvidenceId(cells[0]),
        rowEvidenceIds: cells.map((c) => extractEvidenceId(c)),
      };
    }

    return {
      option: null,
      columns: [],
      rows: [],
      summary: '暂无可用面板数据。',
      rowEvidenceIds: [],
    };
  }, [panel, signals, archive, calendar, hasArchive, useArchive, engagementChannel, topicFilter, showAllDates, needMetric, p01Grain, ledgerMeasure, opinionMeasure, p03Tab, p04Tab, p05Tab, p06Tab, p11Tab, p12Tab, priceCohortIndex, p13Tab, brandMeasure, p14Tab, colors, rawColors.ink, rawColors.series, sourceProfile, t, lang, onOpenEvidence]);
  const view = built.customBody ? 'plot' : panelView(panel.panel_id,built.rows,!!built.option,built.pointCount);
  const meters = useMemo(()=>panelMeters(panel.panel_id,built.rows),[panel.panel_id,built.rows]);
  const detailLabel = ({
    P01: p01Grain==='sl02' ? ({perMillion:'每百万归档线程',matched:'命中线程',admitted:'全库准入帖'})[ledgerMeasure] :
      (hasArchive && useArchive ? '归档全量命中' : '核心样本')+' · '+({days:'按日',weeks:'按周',months:'按月'})[p01Grain],
    P02:'重复诊断',P03:p03Tab==='groups'?'分组份额':engagementChannel || '全部互动通道',
    P04:({terms:'核心特征词',diff:'组间差异词',phrases:'多词搭配'})[p04Tab],
    P05:p05Tab==='topics'?'主题分布':p05Tab==='phrases'?'代表表达':'主题代表原帖',
    P06:p06Tab==='contribution' ? built.note : (p06Tab==='calendar'?'主题日历':'星期×小时')+' · '+
      (topicFilter ? String(asList(findMetric(panel,'SR24')?.data.topics).find(tp=>String(tp.topic_id)===topicFilter)?.name ?? topicFilter) : '全部主题'),
    P07:(built.population!==undefined?'归档全量命中':'核心样本')+' · '+(showAllDates?'全部日期':'仅异常日'),
    P08:'事件窗口', P09:'极性分布',
    P10:({PR02:'主动需求',OD03:'显式功能请求',OD04:'未满足需求'} as Record<string,string>)[needMetric],
    P11:({resolution:'尝试与结果',symptoms:signals?.setup?'配置后症状':'具体症状',pain:'体验线索',semantic:'语义聚类',need:'需求主题',context:'使用与价格语境'})[p11Tab],
    P12:p12Tab==='distribution'?String(built.rows[0]?.cohort ?? '金额分布') : ({offers:'促销记录',prices:'价格分组',quotes:'待核实金额',stages:'购买决策阶段'})[p12Tab],
    P13:({models:'型号对照',compare:'直接比较',cooccur:'共提网络',sov:({documents:'品牌提及篇数',sov_share:'声量份额',coverage_rate:'文档覆盖率'})[brandMeasure]})[p13Tab],
    P14:({matrix:opinionMeasure==='net'?'品牌×属性净情感':'品牌×属性负面率',attr:'属性机会矩阵',feedback:'型号与同句条件',scenario:'使用场景',workaround:'用户变通'})[p14Tab],
  })[panel.panel_id];

  const block = useMemo(
    () => buildAdapterBlock(panel, sourceProfile, built.summary, glossaryNotes, generatedAt, metricId, built.population),
    [panel, sourceProfile, built.summary, glossaryNotes, generatedAt, metricId, built.population],
  );

  const current = findMetric(panel,metricId);
  const emptyHint = !current ? t('This metric was not included. Check the analysis settings and run an updated analysis.',
    '本次未计算该指标。请核对分析设置后更新研究。') : ({
    missing_fields:t('Check source fields or select another source.','原文缺少所需字段。请检查资料字段或选择其他来源。'),
    unsupported_source:t('Choose a source that supports this metric.','当前来源不支持该指标，请更换来源。'),
    unavailable_dependency:t('Check the analysis service before retrying.','所需模型或分析服务暂不可用，请核对服务状态后重试。'),
    failed:t('Calculation failed. Review your settings before retrying.','指标计算失败，请核对条件后重试。'),
    running:t('Still calculating. Check the task progress.','指标仍在计算，请查看任务进度。'),
    insufficient_data:t('Too little data. Broaden the time window or query.','样本不足，可扩大时间范围或减少检索限制。'),
    ready:'', exploratory:'',
  })[current.state];

  const controls = useMemo(() => {
    if (panel.panel_id === 'P01') {
      const hasSl02 = findMetric(panel, 'SL02')?.state === 'ready';
      return (
        <>
        {hasArchive && <ToggleGroup value={p01Grain === 'sl02' ? [] : [useArchive ? 'archive' : 'sample']} onValueChange={v=>{
          const selected = v.at(-1);
          if (selected) { setUseArchive(selected === 'archive'); if(p01Grain === 'sl02') setP01Grain('days'); }
        }}>
          <ToggleGroupItem value="archive">{t('All archive matches','归档全量命中')}</ToggleGroupItem>
          <ToggleGroupItem value="sample">{t('Core sample','核心样本')}</ToggleGroupItem>
        </ToggleGroup>}
        <ToggleGroup value={[p01Grain]} onValueChange={(v) => { const next = v[v.length - 1]; if (next === 'days' || next === 'weeks' || next === 'months' || next === 'sl02') setP01Grain(next); }}>
          <ToggleGroupItem value="days">{t('Daily', '按日')}</ToggleGroupItem>
          <ToggleGroupItem value="weeks">{t('Weekly', '按周')}</ToggleGroupItem>
          <ToggleGroupItem value="months">{t('Monthly', '按月')}</ToggleGroupItem>
          {hasSl02 && <ToggleGroupItem value="sl02">{t('Archive Query Hit Rate (SL02)', '归档检索命中率')}</ToggleGroupItem>}
        </ToggleGroup>
        {p01Grain==='sl02' && <Select controlSize="sm" aria-label={t('Ledger measure','检索台账口径')} value={ledgerMeasure}
          onChange={e=>{const m=e.target.value;if(m==='perMillion'||m==='matched'||m==='admitted')setLedgerMeasure(m);}}>
          <option value="perMillion">{t('Hits per million','每百万命中数')}</option>
          <option value="matched">{t('Matched threads','命中线程（分子）')}</option>
          <option value="admitted">{t('All admitted threads','全库准入帖（分母）')}</option>
        </Select>}

        </>
      );
    }
    if (panel.panel_id === 'P03') {
      return (
        <><ToggleGroup value={[p03Tab]} onValueChange={(v) => { const next = v[v.length - 1]; if (next === 'groups' || next === 'engagement') setP03Tab(next); }}>
          <ToggleGroupItem value="groups">{t('Groups', '分组份额')}</ToggleGroupItem>
          <ToggleGroupItem value="engagement">{t('Engagement', '独立互动分位')}</ToggleGroupItem>
        </ToggleGroup>
        {p03Tab === 'engagement' && <Select controlSize="sm" aria-label={t('Channel','互动通道')} value={engagementChannel} onChange={e=>setEngagementChannel(e.target.value)}>
          <option value="">{t('All channels · table','全部通道 · 表格')}</option>
          {[...new Set(asList(findMetric(panel,'SR17')?.data?.channels).map(c=>String(c.channel)))].map(name=><option key={name}>{name}</option>)}
        </Select>}</>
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
        <ToggleGroup value={[p05Tab]} onValueChange={(v) => { const next = v[v.length - 1]; if (next === 'topics' || next==='phrases' || next === 'reps') setP05Tab(next); }}>
          <ToggleGroupItem value="topics">{t('Topic Space', '主题分布')}</ToggleGroupItem>
          {topicExpressions(asList(findMetric(panel,'SR08')?.data?.topics)).length>0 &&
            <ToggleGroupItem value="phrases">{t('Expressions','代表表达')}</ToggleGroupItem>}
          <ToggleGroupItem value="reps">{t('Representatives', '主题代表原帖')}</ToggleGroupItem>
        </ToggleGroup>
      );
    }
    if (panel.panel_id === 'P06') {
      return (
        <><ToggleGroup value={[p06Tab]} onValueChange={(v) => { const next = v[v.length - 1]; if (next === 'weekhour' || next === 'calendar' || next==='contribution') setP06Tab(next); }}>
          <ToggleGroupItem value="weekhour">{t('Weekday × Hour', '星期×小时热力')}</ToggleGroupItem>
          <ToggleGroupItem value="calendar">{t('Daily Calendar (SR24)', '主题日历')}</ToggleGroupItem>
          <ToggleGroupItem value="contribution">{t('Contributions','变化贡献')}</ToggleGroupItem>
        </ToggleGroup>
        {p06Tab!=='contribution' && asList(findMetric(panel,'SR24')?.data?.topics).length > 0 && <Select controlSize="sm" aria-label={t('Topic','选择主题')} value={topicFilter} onChange={e=>setTopicFilter(e.target.value)}>
          <option value="">{t('All topics','全部主题')}</option>
          {asList(findMetric(panel,'SR24')?.data?.topics).map(row=><option key={String(row.topic_id)} value={String(row.topic_id)}>{String(row.name)}</option>)}
        </Select>}</>
      );
    }
    if (panel.panel_id === 'P07' && asList(findMetric(panel,'SL04')?.data?.anomalies).length) {
      return <label className="text-xs"><input type="checkbox" checked={showAllDates} onChange={e=>setShowAllDates(e.target.checked)}/> {t('Show all days (clear for anomaly list)','全部日期与趋势图（取消勾选仅列异常日）')}</label>;
    }
    if (panel.panel_id === 'P10') {
      const choices = [['PR02','主动需求'],['OD03','显式功能请求'],['OD04','未满足需求']].filter(([id])=>id==='PR02'||asList(findMetric(panel,id)?.data?.states).length);
      return choices.length > 1 && <ToggleGroup value={[needMetric]} onValueChange={v=>setNeedMetric(v.at(-1) ?? needMetric)}>
        {choices.map(([id,name])=><ToggleGroupItem key={id} value={id}>{name}</ToggleGroupItem>)}
      </ToggleGroup>;
    }
    if (panel.panel_id === 'P11') {
      return (
        <ToggleGroup value={[p11Tab]} onValueChange={(v) => { const next = v[v.length - 1]; if (next === 'resolution' || next === 'symptoms' || next === 'pain' || next === 'semantic' || next === 'need' || next === 'context') setP11Tab(next); }}>
          {hasRows('OD06','resolution_groups') && <ToggleGroupItem value="resolution">{t('Attempts & outcomes','尝试与结果')}</ToggleGroupItem>}
          {symptomRows && <ToggleGroupItem value="symptoms">{signals?.setup?t('After setup','配置后症状'):t('Specific symptoms','具体症状')}</ToggleGroupItem>}
          {(p11Tab === 'pain'||asList(findMetric(panel,'OD06')?.data?.issue_groups).length>0) && <ToggleGroupItem value="pain">{t('Product feedback', '体验线索')}</ToggleGroupItem>}
          {asList(findMetric(panel, 'OD06')?.data?.clusters).length > 0 && <ToggleGroupItem value="semantic">{t('Pain clusters', '语义聚类')}</ToggleGroupItem>}
          {asList(findMetric(panel, 'OD05')?.data?.clusters).length > 0 && <ToggleGroupItem value="need">{t('Need clusters', '需求主题')}</ToggleGroupItem>}
          {asList(findMetric(panel, 'OD30')?.data?.contexts).length > 0 && <ToggleGroupItem value="context">{t('Usage & price context', '使用与价格语境')}</ToggleGroupItem>}
        </ToggleGroup>
      );
    }
    if (panel.panel_id === 'P12') {
      const cohorts = asList<{ cohort?: string; currency?: string; period?: string; target?: string; target_label?: string; kind?: string; amount_role?: string; buckets?:unknown[] }>(findMetric(panel, 'MI24')?.data?.cohorts);
      const distributions=cohorts.flatMap((c,i)=>(c.buckets?.length??0)>1?[i]:[]);
      const current=distributions.indexOf(priceCohortIndex);
      return (
        <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup value={[p12Tab]} onValueChange={(v) => {
          const next = v[v.length - 1];
          if(next==='distribution' && distributions.length && current<0) setPriceCohortIndex(distributions[0]);
          if (next === 'offers' || next === 'stages' || next === 'prices' || next === 'quotes' || next==='distribution') setP12Tab(next); }}>
          {signals?.anchor && <ToggleGroupItem value="offers">{t('Promotions','促销记录')}</ToggleGroupItem>}
          {(hasStages || p12Tab==='stages') && <ToggleGroupItem value="stages">{t('Purchase Stages', '购买决策阶段')}</ToggleGroupItem>}
          {cohorts.length > 0 && <ToggleGroupItem value="prices">{t('Price groups', '价格分组')}</ToggleGroupItem>}
          {distributions.length>0 && <ToggleGroupItem value="distribution" ref={distributionTab}>{t('Amount distribution','组内金额分布')}</ToggleGroupItem>}
          {asList(findMetric(panel, 'MI24')?.data?.omitted_examples).length > 0 && <ToggleGroupItem value="quotes">{t('Unverified prices', '待核实金额')}</ToggleGroupItem>}
        </ToggleGroup>
        {p12Tab==='distribution' && <div className="flex max-w-full items-center gap-2 text-xs" aria-live="polite">
          {distributions.length>1 && <>
            <Button type="button" size="icon-sm" variant="ghost" aria-label={t('Previous price group','上一金额组')}
              disabled={current<=0} onClick={()=>setPriceCohortIndex(distributions[current-1])}><ChevronLeft/></Button>
            <span className="whitespace-nowrap">{current+1} / {distributions.length}</span>
            <Button type="button" size="icon-sm" variant="ghost" aria-label={t('Next price group','下一金额组')}
              disabled={current>=distributions.length-1} onClick={()=>setPriceCohortIndex(distributions[current+1])}><ChevronRight/></Button>
          </>}
          <span className="wrap-anywhere">{priceCohortLabel(cohorts[priceCohortIndex],lang)}</span>
        </div>}
        </div>
      );
    }
    if (panel.panel_id === 'P13') {
      return (
        <>
        <ToggleGroup value={[p13Tab]} onValueChange={(v) => { const next = v[v.length - 1]; if (next === 'sov' || next === 'compare' || next === 'cooccur' || next === 'models') setP13Tab(next); }}>
          {(hasRows('MI14','model_links') || hasRows('MI14','model_pairs')) && <ToggleGroupItem value="models">{t('Model comparisons','型号对照')}</ToggleGroupItem>}
          <ToggleGroupItem value="sov">{t('Brand SOV', '品牌份额')}</ToggleGroupItem>
          <ToggleGroupItem value="compare">{t('Direct Compare', '直接竞品对比')}</ToggleGroupItem>
          <ToggleGroupItem value="cooccur">{t('Co-occurrence', '共提网络')}</ToggleGroupItem>
        </ToggleGroup>
        {p13Tab==='sov' && <Select controlSize="sm" aria-label={t('Brand measure','品牌统计口径')}
          value={brandMeasure} onChange={event=>{
            const next=event.target.value;
            if(next==='documents'||next==='sov_share'||next==='coverage_rate') setBrandMeasure(next);
          }}>
          <option value="documents">{t('Items','提及篇数')}</option>
          <option value="sov_share" disabled={!comparableBrands}>{t('Share of voice','声量份额')}</option>
          <option value="coverage_rate">{t('Item coverage','文档覆盖率')}</option>
        </Select>}
        </>
      );
    }
    if (panel.panel_id === 'P14') {
      return (
        <>
        <ToggleGroup value={[p14Tab]} onValueChange={(v) => { const next = v[v.length - 1]; if (next === 'matrix' || next === 'attr' || next === 'scenario' || next === 'workaround' || next === 'feedback') setP14Tab(next); }}>
          {topic !== 'related' && asList(findMetric(panel,'MI19')?.data?.feedback).length>0 && <ToggleGroupItem value="feedback">{t('Model feedback','型号与同句条件')}</ToggleGroupItem>}
          {topic !== 'related' && <ToggleGroupItem value="matrix">{t('Brand × Attr', '品牌×属性热力')}</ToggleGroupItem>}
          {topic !== 'related' && <ToggleGroupItem value="attr">{t('Opportunities to validate', '属性机会矩阵')}</ToggleGroupItem>}
          <ToggleGroupItem value="scenario">{t('Scenarios', '使用场景需求')}</ToggleGroupItem>
          <ToggleGroupItem value="workaround">{t('Workarounds', '用户变通方案')}</ToggleGroupItem>
        </ToggleGroup>
        {p14Tab==='matrix' && <Select controlSize="sm" aria-label={t('Opinion measure','目标评价口径')} value={opinionMeasure}
          onChange={e=>setOpinionMeasure(e.target.value==='negativePct'?'negativePct':'net')}>
          <option value="net">{t('Net sentiment','净情感指数')}</option>
          <option value="negativePct">{t('Negative rate (%)','负面率 (%)')}</option>
        </Select>}
        </>
      );
    }
    return null;
  }, [panel, signals, symptomRows, hasStages, topic, hasArchive, useArchive, engagementChannel, topicFilter, showAllDates, needMetric, p01Grain, ledgerMeasure, opinionMeasure, p03Tab, p04Tab, p05Tab, p06Tab, p11Tab, p12Tab, priceCohortIndex, p13Tab, brandMeasure, p14Tab, t, lang]);

  const onChartEvents = useMemo(
    () => ({
      click: (params: unknown) => {
        const id=clickedEvidence(params);
        if (!id) return;
        const point=params as {seriesName?:string;name?:string};
        onOpenEvidence(id,[t(meta.titleEn,meta.titleZh),point.seriesName,point.name].filter(Boolean).join(' · '));
      },
    }),
    [meta.titleEn, meta.titleZh, onOpenEvidence, t],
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
      key={`${studyId ?? 'none'}:${panel.panel_id}`}
      summaryOverride={!built.rows.length && !built.customBody && emptyHint ? [emptyHint,current?.reason].filter(Boolean).join(' ') : undefined}
      className="explore-analysis"
      scopeNote={metricId==='SL02'?t('All admitted archive threads','全库准入主帖（检索命中率分母）'):built.population !== undefined ? t('Archive match ledger','归档主帖命中台账') :
        topic==='related' ? t('Related sample, counted separately','仅计算独立关联样本') :
        sourceProfile.sampleUnit==='article_event' ? t('Event representatives','每个资讯事件取代表材料') :
        t('Core items. See quality details for duplicate handling.','按进入研究的核心材料统计，重复文本处理见语料去重与质量。')}
      selectedRow={built.selectedRow}
      additionalRowActions={(built.secondaryRefs?.some(Boolean) || built.rowTerms && onRefineQuery || built.distributions?.some(Boolean)) ? idx => <>
        {built.distributions?.[idx] && <button type="button" data-open-distribution className="explore-finding-link"
          aria-label={t('View distribution','查看组内分布')+' · '+built.rows[idx].cohort}
          onClick={()=>{
            setPriceCohortIndex(idx);
            setP12Tab('distribution');
            requestAnimationFrame(()=>{distributionTab.current?.focus({preventScroll:true});distributionTab.current?.scrollIntoView({block:'nearest'});});
          }}>{t('Distribution','看分布')} →</button>}
        {built.secondaryRefs?.[idx] && <button type="button" className="explore-finding-link" onClick={() => onOpenEvidence(built.secondaryRefs![idx]!, [built.secondaryLabel, Object.values(built.rows[idx])[0]].join(' · '))}>{built.secondaryLabel}</button>}
        {built.rowTerms?.[idx] && onRefineQuery && <button type="button" className="explore-finding-link" onClick={()=>onRefineQuery(built.rowTerms![idx])}>{t('Add to search','加入检索')}</button>}
      </> : undefined}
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
      onRowEvidence={built.rowEvidenceIds.some(Boolean) ? (id, row) => onOpenEvidence(id, `${t(meta.titleEn, meta.titleZh)} · ${Object.values(row).slice(0, 2).join(' · ')}`) : undefined}
      controls={controls}
      headerExtras={metricStateBadges}
      tableOnly={view==='rows'}
      defaultView={view==='plot' ? 'chart' : 'table'}
      meters={meters}
      customBody={built.customBody}
      rowActionLabel={built.rowLabel}
      viewNote={built.note}
      exportScope={[metricId,detailLabel].filter(Boolean).join(' · ')}
      onChartEvents={onChartEvents}
      onTraceEvidence={
        built.primaryEvidenceId
          ? () => onOpenEvidence(built.primaryEvidenceId!, built.trace ?? [t(meta.titleEn,meta.titleZh),Object.values(built.rows[built.rowEvidenceIds.indexOf(built.primaryEvidenceId!)] ?? {})[0]].filter(Boolean).join(' · '))
          : undefined
      }
      traceLabel={built.trace || t('Inspect evidence', '回查原文证据')}
    />
  );
}
