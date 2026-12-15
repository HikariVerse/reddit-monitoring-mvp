import { useMemo, useState } from 'react';
import { compareRows, sortValue } from '../../../../../packages/contracts/src/report-reading';
import { EvidenceLinks, type InspectEvidence } from './ReportBrief';
import type { EChartOption } from '../charts/EChartBox';
import { ResearchChartViewport } from '../charts/ResearchChartViewport';
import type { ReportChartSpec } from '../../api/reports';
import { useI18n } from '../../i18n/translations';

import { useChartColors, type ReadingTheme } from '../charts/chartUtils';
import { mixHex } from '../../styles/themes';

export function ReportChartRenderer({
  chart,
  onSelectEvidence,
  onSelectPoint,
  language,
  readingTheme,
}: {
  chart: ReportChartSpec;
  readingTheme?: ReadingTheme;
  language?: 'en'|'zh';
  onSelectEvidence?: InspectEvidence;
  onSelectPoint?: (point: NonNullable<NonNullable<ReportChartSpec['pointEvidence']>[number]>) => void;
}) {
  const colors = useChartColors(readingTheme);
  const { lang:uiLanguage } = useI18n();
  const lang=language??uiLanguage;
  const t=(english:string,zh:string)=>lang==='en'?english:zh;
  const [sort,setSort] = useState<{column:number; direction:1|-1} | null>(null);
  const rows = useMemo(() => {
    const indexed = chart.table?.rows.map((row, index) => ({row,index,key:sortValue(row[sort?.column ?? 0] ?? "")})) ?? [];
    return sort ? indexed.sort((a,b)=>compareRows(a.key,b.key,sort.direction) || a.index-b.index) : indexed;
  }, [chart.table,sort]);
  function inspect(point: NonNullable<NonNullable<ReportChartSpec['pointEvidence']>[number]>) {
    if (point.snapshotOnly) onSelectEvidence?.(point.savedEvidenceIds, point.label, [point.evidenceId]);
    else onSelectPoint?.(point);
  }
  const allPoints=[...(chart.pointEvidence??[]),...chart.series.flatMap(series=>series.pointEvidence??[])];
  const hasPoints = chart.pointEvidence?.some(Boolean) && onSelectPoint && onSelectEvidence;
  const option = useMemo<EChartOption | null>(() => {
    const { series: palette, ink, muted, gridLine, surface } = colors;
    if (chart.kind === 'table') return null;

    if (chart.kind === 'heatmap' && chart.heatmap && chart.heatmap.xLabels.length > 0 && chart.heatmap.yLabels.length > 0) {
      const hm = chart.heatmap;
      const vals = hm.values.map((v) => v[2]);
      const hasNeg = chart.unit==='NSI' || vals.some((v) => v < 0);
      const minVal = hasNeg ? -1 : 0;
      const maxVal = hasNeg ? 1 : Math.max(1, ...vals);
      return {
        tooltip: {
          position: 'top', renderMode:'richText',
          formatter: (p: unknown) => {
            const d = (p as { data?: [number, number, number] })?.data;
            if (!d) return '';
            const xl = hm.xLabels[d[0]] ?? '';
            const yl = hm.yLabels[d[1]] ?? '';
            const valFmt = hasNeg ? (d[2] >= 0 ? `+${d[2].toFixed(2)}` : d[2].toFixed(2)) : String(d[2]);
            return `${yl} × ${xl} · ${valFmt} ${chart.unit}`;
          },
        },
        grid: { left: 112, right: 24, top: 18, bottom: 78 },
        xAxis: {
          type: 'category',
          data: hm.xLabels,
          splitArea: { show: true },
          axisLabel: { fontSize: 10.5, color: ink, rotate: hm.xLabels.length > 4 ? 28 : 0 },
        },
        yAxis: {
          type: 'category',
          data: hm.yLabels,
          splitArea: { show: true },
          axisLabel: { fontSize: 11, color: ink, width: 98, overflow: 'truncate' },
        },
        visualMap: {
          min: minVal,
          max: maxVal,
          calculable: false,
          orient: 'horizontal',
          left: 'center',
          bottom: 2,
          itemHeight: 90,
          itemWidth: 10,
          textStyle: { fontSize: 10, color: muted },
          inRange: hasNeg
            ? { color: [colors.negative, surface, colors.positive] }
            : { color: [surface, mixHex(surface, palette[0], 0.5), palette[0]] },
        },
        series: [{
          name: chart.title,
          type: 'heatmap',
          data: hm.values,
          label: {
            show: true,
            fontSize: 10,
            color: ink,
            textBorderColor: surface, textBorderWidth: 3,
            formatter: (p: unknown) => {
              const d = (p as { data?: [number, number, number] })?.data;
              if (!d) return '';
              return hasNeg ? (d[2] >= 0 ? `+${d[2].toFixed(2)}` : d[2].toFixed(2)) : String(d[2]);
            },
          },
          emphasis: { itemStyle: { shadowBlur: 6, shadowColor: 'rgba(15, 23, 42, 0.25)' } },
        }],
      };
    }

    if (!chart.xLabels?.length || !chart.series?.length) return null;

    const kindStr = String(chart.kind);
    if (kindStr === 'pie' || kindStr === 'donut') {
      const s = chart.series[0];
      return {
        tooltip: { trigger: 'item', formatter: '{b}: {c} ({d}%)' },
        legend: { bottom: 0, textStyle: { fontSize: 11, color: ink } },
        series: [{
          name: s.name,
          type: 'pie',
          radius: ['44%', '72%'],
          center: ['50%', '45%'],
          avoidLabelOverlap: true,
          label: { show: true, formatter: '{b} {d}%', fontSize: 11, color: ink },
          data: chart.xLabels.map((lbl, i) => ({
            name: lbl,
            value: s.data[i] ?? 0,
            itemStyle: { color: palette[i % palette.length], borderRadius: 4, borderColor: surface, borderWidth: 1.5 },
          })),
        }],
      };
    }

    if (kindStr === 'treemap') {
      const s = chart.series[0];
      return {
        tooltip: { trigger: 'item', formatter: '{b}: {c}' },
        series: [{
          type: 'treemap',
          roam: false,
          nodeClick: false,
          breadcrumb: { show: false },
          label: { show: true, formatter: '{b}\n{c}', fontSize: 11 },
          data: chart.xLabels.map((lbl, i) => ({
            name: lbl,
            value: s.data[i] ?? 0,
            itemStyle: { color: palette[i % palette.length], borderRadius: 4, borderColor: surface, borderWidth: 2 },
          })),
        }],
      };
    }

    if (kindStr === 'scatter') {
      const s = chart.series[0];
      const s2 = chart.series[1];
      return {
        tooltip: { trigger: 'item' },
        grid: { left: 56, right: 24, top: 24, bottom: 40 },
        xAxis: { type: 'value', axisLabel: { color: muted }, splitLine: { lineStyle: { color: gridLine } } },
        yAxis: { type: 'value', axisLabel: { color: muted }, splitLine: { lineStyle: { color: gridLine } } },
        series: [{
          name: s.name,
          type: 'scatter',
          label: { show: true, position: 'top', formatter: '{b}', fontSize: 10, color: ink },
          labelLayout: { hideOverlap: true },
          data: chart.xLabels.map((lbl, i) => ({
            name: lbl,
            value: [s.data[i] ?? 0, s2?.data[i] ?? 0],
            symbolSize: 16,
            itemStyle: { color: palette[i % palette.length], opacity: 0.85 },
          })),
        }],
      };
    }

    if (chart.kind === 'horizontal_bar') {
      const labels = [...chart.xLabels].reverse();
      return {
        tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
        grid: { left: 128, right: 40, top: 16, bottom: 28 },
        xAxis: { type: 'value', axisLabel: { color: muted }, minInterval: ['条', '次', '篇', '个'].includes(chart.unit) ? 1 : undefined, splitLine: { lineStyle: { color: gridLine } } },
        yAxis: {
          type: 'category',
          data: labels,
          axisLabel: { width: 128, overflow: 'truncate', fontSize: 11.5, color: ink },
        },
        series: chart.series.map((s, idx) => ({
          name: s.name,
          type: 'bar',
          barMaxWidth: 18,
          label: { show: chart.series.length === 1, position: 'right', fontSize: 11, color: ink },
          itemStyle: { color: s.color || palette[idx % palette.length], borderRadius: [0, 4, 4, 0] },
          data: [...s.data].reverse(),
        })),
      };
    }

    if (chart.kind === 'bar' || chart.kind === 'stacked_bar') {
      return {
        tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
        grid: { left: 48, right: 20, top: 20, bottom: 42 },
        xAxis: { type: 'category', data: chart.xLabels, axisLabel: { fontSize: 11, color: ink } },
        yAxis: { type: 'value', axisLabel: { color: muted }, splitLine: { lineStyle: { color: gridLine } } },
        series: chart.series.map((s, idx) => ({
          name: s.name,
          type: 'bar',
          stack: chart.kind === 'stacked_bar' ? 'total' : undefined,
          barMaxWidth: 28,
          itemStyle: { color: s.color || palette[idx % palette.length], borderRadius: [4, 4, 0, 0] },
          data: s.data,
        })),
      };
    }

    // Default line chart
    return {
      tooltip: { trigger: 'axis' },
      grid: { left: 48, right: 20, top: 20, bottom: 36 },
      xAxis: { type: 'category', data: chart.xLabels, boundaryGap: false, axisLabel: { fontSize: 11, color: ink } },
      yAxis: { type: 'value', axisLabel: { color: muted }, splitLine: { lineStyle: { color: gridLine } } },
      series: chart.series.map((s, idx) => ({
        name: s.name,
        type: 'line',
        smooth: false,
        connectNulls: false,
        symbolSize: 5,
        lineStyle: { width: 2.2, color: s.color || palette[idx % palette.length] },
        itemStyle: { color: s.color || palette[idx % palette.length] },
        areaStyle: chart.series.length === 1 ? { color: s.color || palette[idx % palette.length], opacity: 0.08 } : undefined,
        data: s.data,
      })),
    };
  }, [chart, colors]);

  return (
    <div className="ds-card" style={{ padding: 14, marginTop: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10, marginBottom: 8, flexWrap: 'wrap' }}>
        <div>
          <strong style={{ fontSize: 13 }}>{chart.title}</strong>
          <span style={{ fontSize: 11.5, color: 'var(--muted)', marginLeft: 8 }}>
            {chart.subtitle || (chart.denominator ? `${t('Scope:', '口径：')}${chart.denominator}` : `${t('Unit:', '单位：')}${chart.unit}`)}
          </span>
        </div>
        {chart.evidenceIds && chart.evidenceIds.length > 0 && onSelectEvidence && (
          <button
            type="button"
            className="ds-btn ds-btn--quiet"
            style={{ fontSize: 11.5, padding: '2px 8px' }}
            onClick={() => onSelectEvidence(chart.evidenceIds!, chart.title)}
          >
            {t(`Saved representative evidence (${chart.evidenceIds.length})`, `本图已保存代表证据（${chart.evidenceIds.length}）`)}
          </button>
        )}
      </div>

      {chart.kind === 'table' && chart.table ? (
        <div className="rw-data-wrap" tabIndex={0} role="region" aria-label={chart.title}>
          <table className="rw-data">
            <caption>{t("Select a column to sort. Scroll horizontally for all fields.", "选择列名排序，横向滚动可查看其余列。")}</caption>
            <thead><tr>
              {chart.table.columns.map((col,i) => (
                <th key={i} scope="col" data-print-label={col} aria-sort={sort?.column !== i ? "none" : sort.direction === 1 ? "ascending" : "descending"}>
                  <button type="button" onClick={() => setSort({column:i,direction:sort?.column === i && sort.direction === 1 ? -1 : 1})}>
                    {col} <span aria-hidden>{sort?.column !== i ? "↕" : sort.direction === 1 ? "↑" : "↓"}</span>
                  </button>
                </th>
              ))}
              {hasPoints && <th scope="col">{t("Sources","原文")}</th>}
            </tr></thead>
            <tbody>{rows.map(({row,index}) => {
              const point = chart.pointEvidence?.[index];
              return <tr key={index}>
                {row.map((cell,i) => <td key={i} data-number={typeof cell === "number" || undefined}>{String(cell)}</td>)}
                {hasPoints && <td>{point ? <EvidenceLinks point={point} live={onSelectPoint!} open={onSelectEvidence!}
                  en={lang === "en"}/> : "—"}</td>}
              </tr>;
            })}</tbody>
          </table>
        </div>
      ) : option ? (
          <div className="rw-plot"><ResearchChartViewport
            readingTheme={readingTheme}
            option={option}
            ariaLabel={chart.title}
            onEvents={onSelectPoint && allPoints.length ? { click: (params) => {
              const event = params as { componentType?: string; dataIndex?: number; seriesIndex?: number };
              if (event.componentType !== 'series' || typeof event.dataIndex !== 'number') return;
              const rawIdx = chart.kind === 'horizontal_bar' && chart.xLabels?.length
                ? chart.xLabels.length - 1 - event.dataIndex
                : event.dataIndex;
              const series=event.seriesIndex ?? 0;
              const point = (chart.series[series]?.pointEvidence ?? (series===0?chart.pointEvidence:undefined))?.[rawIdx];
              if (point) inspect(point);
            } } : undefined}
            height={
              chart.kind === 'horizontal_bar'
                ? Math.max(114, Math.min(440, chart.xLabels.length * 34 + 50))
                : chart.kind === 'heatmap'
                  ? Math.max(270, Math.min(380, (chart.heatmap?.yLabels.length ?? 6) * 32 + 96))
                  : 240
            }
          /></div>
      ) : (
        <div style={{ padding: '18px 0', textAlign: 'center', fontSize: 12, color: 'var(--muted)' }}>
          暂无足够的有效数据点绘制图表。
        </div>
      )}
      {chart.kind !== 'table' && allPoints.some(Boolean) && onSelectPoint && <details style={{ marginTop: 8, fontSize: 12 }}>
        <summary>按数据点查看全部证据</summary>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>{allPoints.map((point, index) => point &&
          <button key={index} type="button" className="ds-btn ds-btn--quiet" onClick={() => inspect(point)}>{point.label}（{point.total}）</button>)}</div>
      </details>}
    </div>
  );
}
