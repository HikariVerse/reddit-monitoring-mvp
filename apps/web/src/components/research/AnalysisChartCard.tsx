import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  Check,
  Copy,
  Download,
  ExternalLink,
  Info,
  RefreshCw,
  Table2,
} from 'lucide-react';
import type { AnalysisBlock } from '@/contracts/research';
import {
  buildAnalysisCsv,
  buildAnalysisTxt,
  triggerBlobDownload,
  triggerDataUrlDownload,
  type ExportTableColumn,
  type ExportTraceMetadata,
} from '@/lib/researchExport';
import { exportDomVisualToPng } from '@/lib/exportVisualPng';
import { useI18n } from '@/i18n/translations';
import { type EChartInstance, type EChartOption } from '../charts/EChartBox';
import { ResearchChartViewport } from '../charts/ResearchChartViewport';
import { Alert } from '../ui/alert';
import { Button } from '../ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '../ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { Empty } from '../ui/empty';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { Skeleton } from '../ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';
import { ToggleGroup, ToggleGroupItem } from '../ui/toggle-group';

export interface AnalysisChartCardProps {
  title: string;
  subtitle: string;
  block?: AnalysisBlock<unknown>;
  projectName: string;
  keywordLabels: string[];
  option: EChartOption | null;
  height?: number;
  columns: ExportTableColumn[];
  rows: Array<Record<string, unknown>>;
  controls?: React.ReactNode;
  headerExtras?: React.ReactNode;
  summaryOverride?: string;
  isLoading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onChartEvents?: Record<string, (params: unknown) => void>;
  onTraceEvidence?: () => void;
  rowEvidenceIds?: Array<string | undefined>;
  onRowEvidence?: (evidenceId: string, row: Record<string, unknown>) => void;
  scopeNote?: string;
  additionalRowActions?: (index: number) => React.ReactNode;
  selectedRow?: number;
  traceLabel?: string;
  exportDisabled?: boolean;
  defaultView?: 'chart' | 'table';
  chartOnly?: boolean;
  tableOnly?: boolean;
  customBody?: React.ReactNode;
  className?: string;
  meters?: Record<string,number>;
  rowActionLabel?: string;
  viewNote?: string;
  exportScope?: string;
}

function formatScopeTimeLabel(block?: AnalysisBlock<unknown>): string {
  if (!block) return '—';
  const from = block.scope.from ? block.scope.from.slice(0, 10) : '不限起始';
  const to = block.scope.to ? block.scope.to.slice(0, 10) : '不限截止';
  const basis = block.scope.timeBasis === 'collected' ? '采集时间' : '发布时间';
  return `${basis}: ${from} ~ ${to} UTC`;
}

export function AnalysisChartCard({
  title,
  subtitle,
  block,
  projectName,
  keywordLabels,
  option,
  height = 260,
  columns,
  rows,
  controls,
  headerExtras,
  summaryOverride,
  isLoading = false,
  error = null,
  onRetry,
  onChartEvents,
  onTraceEvidence,
  rowEvidenceIds,
  onRowEvidence,
  scopeNote,
  additionalRowActions,
  selectedRow,
  traceLabel,
  exportDisabled = false,
  defaultView = 'chart',
  chartOnly = false,
  tableOnly = false,
  customBody,
  className = '',
  meters,
  rowActionLabel,
  viewNote,
  exportScope,
}: AnalysisChartCardProps) {
  const { t } = useI18n();
  const [viewMode, setViewMode] = useState<'chart' | 'table'>(tableOnly ? 'table' : defaultView);
  const [copied, setCopied] = useState(false);
  const [exportNote, setExportNote] = useState<string | null>(null);
  const chartRef = useRef<EChartInstance | null>(null);
  const customBodyRef = useRef<HTMLDivElement | null>(null);

  const effectiveSummary = summaryOverride ?? block?.summaryText ?? '';
  const isEmpty = !isLoading && !error && (block?.status === 'empty' || (rows.length === 0 && !customBody));

  const traceMeta: ExportTraceMetadata = useMemo(
    () => ({
      projectName,
      analysisId: block?.analysisId ?? 'analysis',
      analysisTitle: [title,exportScope].filter(Boolean).join(' · '),
      methodVersion: block?.methodVersion ?? '1.0.0',
      dataVersion: block?.dataVersion ?? '—',
      keywords: keywordLabels,
      batchesCount: block?.scope.selectedBatchIds.length ?? 0,
      timeRangeLabel: formatScopeTimeLabel(block),
      coverageLabel: block?.coverage.label ?? 'stored_sample',
      methodologyNote: [viewNote,block?.methodology.notes.join(' ') || block?.methodology.denominatorLabel].filter(Boolean).join(' '),
      generatedAt: block?.generatedAt ?? new Date().toISOString(),
    }),
    [block, keywordLabels, projectName, title, viewNote, exportScope],
  );

  const handleCopySummary = async () => {
    if (!effectiveSummary) return;
    try {
      await navigator.clipboard.writeText(effectiveSummary);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setExportNote(t('Clipboard permission denied.', '无法访问剪贴板。'));
    }
  };

  const handleExportCsv = () => {
    setExportNote(null);
    const csv = buildAnalysisCsv(traceMeta, columns, rows);
    const slug = (block?.analysisId ?? 'analysis').toLowerCase();
    triggerBlobDownload(`siftline-${slug}-${traceMeta.dataVersion}.csv`, csv, 'text/csv;charset=utf-8');
  };

  const handleExportTxt = () => {
    setExportNote(null);
    // Quoted text and model feedback can contain line breaks. Keep one TSV
    // record per table row in the text report, just as in the CSV download.
    const txt = buildAnalysisTxt(
      traceMeta,
      effectiveSummary,
      block?.summaryBullets ?? [],
      columns,
      exportScope ? rows.map(row=>Object.fromEntries(Object.entries(row).map(([key,value])=>
        [key,typeof value==='string' ? value.replace(/[\t\r\n]+/g,' ') : value]))) : rows,
    );
    const slug = (block?.analysisId ?? 'analysis').toLowerCase();
    triggerBlobDownload(`siftline-${slug}-${traceMeta.dataVersion}.txt`, txt, 'text/plain;charset=utf-8');
  };

  const handleExportPng = () => {
    setExportNote(null);
    const slug = (block?.analysisId ?? 'analysis').toLowerCase();
    const file = `siftline-${slug}-${traceMeta.dataVersion}.png`;
    if (customBody && viewMode === 'chart' && customBodyRef.current) {
      void exportDomVisualToPng(customBodyRef.current, file, traceMeta, columns, rows, effectiveSummary);
      return;
    }
    const chart = chartRef.current;
    if (!chart || chart.isDisposed()) {
      setExportNote(t('Switch to Chart view to export PNG image.', '请先切换到「图表」视图再导出 PNG 图像。'));
      return;
    }
    const dataUrl = chart.getDataURL({
      type: 'png',
      pixelRatio: 2,
      backgroundColor: '#ffffff',
    });
    if (!exportScope) return triggerDataUrlDownload(file,dataUrl);
    const source=new Image();
    source.onload=()=>{
      const canvas=document.createElement('canvas');
      const ctx=canvas.getContext('2d');
      if (!ctx) return triggerDataUrlDownload(file,dataUrl);
      canvas.width=source.width;
      const lines:string[]=[];
      ctx.font='24px sans-serif';
      for (const caption of [traceMeta.analysisTitle,traceMeta.coverageLabel+' · '+traceMeta.timeRangeLabel]) {
        let text='';
        for (const ch of caption) {
          if (text && ctx.measureText(text+ch).width>canvas.width-40) {lines.push(text);text='';}
          text+=ch;
        }
        lines.push(text);
      }
      const top=lines.length*34+28;
      canvas.height=source.height+top;
      ctx.fillStyle='#fff';
      ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.fillStyle='#26382f';
      ctx.font='24px sans-serif';
      lines.forEach((line,index)=>ctx.fillText(line,20,36+34*index));
      ctx.drawImage(source,0,top);
      triggerDataUrlDownload(file,canvas.toDataURL('image/png'));
    };
    source.onerror=()=>triggerDataUrlDownload(file,dataUrl);
    source.src=dataUrl;
  };

  return (
    <Card className={`analysis-panel gap-3 py-4 ${className}`}>
      <CardHeader className="gap-1.5 border-b border-border/60 pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              {/* 面板标题是长结果页的视觉锚点：读者靠它定位自己读到了哪一节 */}
              <CardTitle className="text-[17px] font-semibold leading-[1.4] tracking-[-0.01em] text-foreground">
                {title}
              </CardTitle>
              {block && (
                <span className="text-xs font-medium tabular-nums text-text-muted">
                  {block.sampleCount.toLocaleString()} {t('items', '条')}
                </span>
              )}
            </div>
            <CardDescription className="mt-1 text-[13px] leading-[1.55]">{subtitle}</CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {headerExtras}
            {block && (
              <Popover>
                <PopoverTrigger
                  render={
                    <Button type="button" variant="ghost" size="xs" aria-label={t('Methodology', '统计口径说明')} />
                  }
                >
                  <Info size={13} />
                  <span>{t('Methodology', '口径')}</span>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-80 space-y-2 text-xs">
                  <div className="font-semibold text-foreground">{t('Statistical Methodology', '统计口径与范围说明')}</div>
                  <div className="space-y-1 text-muted-foreground">
                    <div>
                      <span className="font-medium text-foreground">{t('Deduplication', '去重依据')}：</span>
                      {scopeNote ?? (block.methodology.dedupBasis === 'thread_root_anchor'
                        ? t('Thread-root anchor', '按讨论根帖去重')
                        : t('Canonical content ID', '按内容唯一标识去重'))}
                    </div>
                    <div>
                      <span className="font-medium text-foreground">{scopeNote ? t('Population','统计范围') : t('Denominator', '占比分母')}：</span>
                      {block.methodology.denominatorLabel}（{block.methodology.denominatorValue.toLocaleString()}）
                    </div>
                    <div>
                      <span className="font-medium text-foreground">{t('Coverage', '数据覆盖')}：</span>
                      {block.coverage.label}
                    </div>
                    <div>
                      <span className="font-medium text-foreground">{t('Panel & data version', '指标编号与版本')}：</span>
                      <code className="font-mono text-xs">{block.analysisId} · {block.dataVersion}</code>
                    </div>
                  </div>
                  {block.methodology.notes.length > 0 && (
                    <ul className="list-disc space-y-1 border-t border-border pt-2 pl-4 text-[11px] text-muted-foreground">
                      {block.methodology.notes.map((note, idx) => (
                        <li key={idx}>{note}</li>
                      ))}
                    </ul>
                  )}
                </PopoverContent>
              </Popover>
            )}

            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={exportDisabled || isLoading || isEmpty}
                  />
                }
              >
                <Download size={12} />
                <span>{t('Export', '导出')}</span>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={handleExportCsv}>
                  <Download size={12} />
                  <span>{t('Export Data (CSV)', '导出数据表格 (CSV)')}</span>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={handleExportTxt}>
                  <Download size={12} />
                  <span>{t('Export Summary (TXT)', '导出文字报告 (TXT)')}</span>
                </DropdownMenuItem>
                {!tableOnly && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem disabled={viewMode !== 'chart'} onClick={handleExportPng}>
                      <Download size={12} />
                      <span>{t('Export Chart Image (PNG)', '导出图表图像 (PNG)')}</span>
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {(controls || (!chartOnly && !tableOnly)) && (
          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">{controls}</div>
            {!chartOnly && !tableOnly && (
              <ToggleGroup
                value={[viewMode]}
                onValueChange={(next) => {
                  const picked = next[next.length - 1];
                  if (picked === 'chart' || picked === 'table') setViewMode(picked);
                }}
                aria-label={t('Chart or table view', '图表与表格切换')}
              >
                <ToggleGroupItem value="chart">
                  <BarChart3 size={12} />
                  <span>{t('Chart', '图表')}</span>
                </ToggleGroupItem>
                <ToggleGroupItem value="table">
                  <Table2 size={12} />
                  <span>{t('Table', '数据表格')}</span>
                </ToggleGroupItem>
              </ToggleGroup>
            )}
          </div>
        )}
      </CardHeader>

      <CardContent className="space-y-3">
        {viewNote && !isEmpty && !error && <p className="analysis-view-note">{viewNote}</p>}
        {isLoading ? (
          <div className="space-y-2 py-2">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="w-full rounded-lg" style={{ height }} />
          </div>
        ) : error ? (
          <Alert variant="destructive" className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs">
              <AlertCircle size={14} />
              <span>{error}</span>
            </div>
            {onRetry && (
              <Button type="button" variant="outline" size="xs" onClick={onRetry}>
                <RefreshCw size={12} />
                <span>{t('Retry', '重试')}</span>
              </Button>
            )}
          </Alert>
        ) : isEmpty ? (
          <Empty
            title={
              block?.scope.emptySelection
                ? t('No research targets selected', '尚未选择研究范围')
                : t('No matching data in scope', '当前研究范围内暂无数据')
            }
            description={effectiveSummary || t('Adjust keywords, batches, or date range above.', '请调整上方的关键词、数据批次或时间筛选条件。')}
          />
        ) : viewMode === 'table' || tableOnly ? (
          <div className="max-h-80 overflow-auto rounded-lg border border-border">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40">
                  {columns.map((c) => (
                    <TableHead key={c.key} className="h-8 text-[11px] font-semibold text-muted-foreground">
                      {c.label}
                    </TableHead>
                  ))}
                  {(onRowEvidence || additionalRowActions) && <TableHead>{t('Evidence', '证据')}</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row, idx) => (
                  <TableRow key={idx} aria-current={idx === selectedRow ? true : undefined}>
                    {columns.map((c) => (
                      <TableCell key={c.key} data-label={c.label} data-field={c.key} className="py-1.5 text-xs tabular-nums">
                        {meters?.[c.key] && typeof row[c.key] === 'number' && Number.isFinite(row[c.key]) ?
                          <span className="analysis-measure" data-negative={Number(row[c.key])<0}>
                            <span aria-hidden="true"><i style={{width:Math.min(100,100*Math.abs(Number(row[c.key]))/meters[c.key])+'%'}} /></span>
                            {String(row[c.key])}
                          </span> :
                          className.includes('explore-analysis') && c.key === 'excerpt' && String(row[c.key]).length > 90 ? <details><summary>{String(row[c.key]).slice(0,90)}…</summary>{String(row[c.key]).slice(90)}</details> : String(row[c.key] ?? '—')}
                      </TableCell>
                    ))}
                    {(onRowEvidence || additionalRowActions) && <TableCell data-field="actions">{onRowEvidence && rowEvidenceIds?.[idx] && <Button type="button" size="xs" variant="ghost"
                      onClick={() => onRowEvidence(rowEvidenceIds[idx]!, row)}>{rowActionLabel ?? t('Inspect row evidence', '查看本行原文')}</Button>}{additionalRowActions?.(idx)}</TableCell>}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : customBody ? (
          <div ref={customBodyRef} className="analysis-custom-body">
            {customBody}
          </div>
        ) : option ? (
          <ResearchChartViewport
            option={option}
            height={height}
            ariaLabel={title}
            onEvents={onChartEvents}
            onChartReady={(inst) => {
              chartRef.current = inst;
            }}
          />
        ) : null}

        {!isLoading && !error && effectiveSummary && !isEmpty && (
          /* 解读用引用块表达：左侧品牌色条建立它与上方图表的归属关系，
             不再用一块与图表同权重的灰卡片把两者隔开。 */
          <figure className="analysis-reading">
            <figcaption className="analysis-reading-cap">
              <span>{t('Chart Interpretation', '图表解读')}</span>
              <Button type="button" variant="ghost" size="xs" onClick={handleCopySummary}>
                {copied ? <Check size={11} /> : <Copy size={11} />}
                <span>{copied ? t('Copied', '已复制') : t('Copy', '复制')}</span>
              </Button>
            </figcaption>
            <p className="analysis-reading-body">{effectiveSummary}</p>
          </figure>
        )}

        {exportNote && (
          <div className="text-[11px] text-amber-700" role="status">
            {exportNote}
          </div>
        )}
      </CardContent>

      <CardFooter className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 bg-muted/25 px-4 py-2 text-[11px] text-muted-foreground">
        <div className="flex flex-wrap items-center gap-2">
          <span>{block?.coverage.label ?? t('Stored samples', '已存样本')}</span>
          <span>·</span>
          <span>{formatScopeTimeLabel(block)}</span>
          {block && block.generatedAt && (
            <>
              <span>·</span>
              <span>
                {t('Analysis snapshot', '分析快照')}: {block.generatedAt.slice(11, 19)} UTC
              </span>
            </>
          )}
        </div>
        {onTraceEvidence && !isEmpty && !isLoading && (
          <Button type="button" variant="link" size="xs" className="h-auto p-0 text-[11px]" onClick={onTraceEvidence}>
            <span>{traceLabel || t('Inspect matching content', '查看对应原文')}</span>
            <ExternalLink size={11} />
          </Button>
        )}
      </CardFooter>
    </Card>
  );
}
