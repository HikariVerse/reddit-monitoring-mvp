import { useMemo, useRef, useState } from 'react';
import * as echarts from 'echarts/core';
import type { ECharts } from 'echarts/core';
import { BarChart, GraphChart, HeatmapChart, SankeyChart } from 'echarts/charts';
import { GridComponent, TooltipComponent, VisualMapComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { ArrowUpRight, Download, Pin, PinOff } from 'lucide-react';
import { atlasCharts, atlasLabel, atlasNames, type AtlasRecord as Row } from '../../../../../packages/contracts/src/atlas-charts';
import Chart from '../charts/EChartCanvas';
import { ReportChartRenderer } from '../reports/ReportChartRenderer';
import { Button } from '../ui/button';
import { exportDomVisualToPng } from '../../lib/exportVisualPng';
import { triggerBlobDownload, triggerDataUrlDownload, type ExportTableColumn, type ExportTraceMetadata } from '../../lib/researchExport';

echarts.use([BarChart, GraphChart, HeatmapChart, SankeyChart, GridComponent, TooltipComponent, VisualMapComponent, CanvasRenderer]);

const PALETTE = ['#13786e', '#2e6f95', '#d97706', '#9b4d7c', '#4f6d7a'];

function uniq<T>(list: T[]): T[] {
  return [...new Set(list)];
}

function truncateText(text: string, maxLen: number): string {
  return text.length > maxLen ? text.slice(0, maxLen - 1) + '…' : text;
}

function formatTip(r: Row): string {
  const title = atlasLabel(r);
  const baseStr = r.base ? ` / 分母 ${r.base}` : '';
  return `${title}\n${r.n} 串${baseStr} · 支持 ${r.pro ?? 0} · 质疑 ${r.con ?? 0}\n亲历 ${r.first ?? 0} · 行动 ${r.acted ?? 0} · 点击核查原声`;
}

function signalTone(kind?: string): string {
  if (kind === '明确反例') return 'is-counter';
  if (kind === '相反取向') return 'is-split';
  if (kind === '旁证与长尾') return 'is-context';
  if (kind === '低分亲历') return 'is-low';
  return 'is-single';
}

export interface AtlasVisualPanelProps {
  part: Row;
  subjects?: string[];
  studyTitle: string;
  pin?: Row;
  onClearPin: () => void;
  open: (p: Row) => void;
}

export function AtlasVisualPanel({
  part,
  subjects = [],
  studyTitle,
  pin,
  onClearPin,
  open,
}: AtlasVisualPanelProps) {
  const op = part.operator as string;
  const opTitle = atlasNames[op] ?? op;
  const allRows = useMemo<Row[]>(() => part.rows ?? [], [part.rows]);
  const [amount, setAmount] = useState(24);
  const [selectedSlice, setSelectedSlice] = useState('');
  const [includeOtherSubjects, setIncludeOtherSubjects] = useState(false);
  const [showTable, setShowTable] = useState(false);
  const chartInstRef = useRef<ECharts | null>(null);
  const visualWrapRef = useRef<HTMLDivElement | null>(null);

  // Scene list for compare, theme list for timeline, object list for stances
  const slices = useMemo(() => {
    if (op === 'compare') {
      return uniq(allRows.map((r) => String(r.scene || ''))).filter(Boolean).sort((a, b) => Number(b === '全部条件') - Number(a === '全部条件'));
    }
    if (op === 'timeline') {
      return uniq(allRows.map((r) => String(r.theme || ''))).filter(Boolean);
    }
    if (op === 'stances') {
      return ['全部对象', ...uniq(allRows.map((r) => String(r.object || ''))).filter(Boolean)];
    }
    return [];
  }, [op, allRows]);

  const activeSlice = slices.includes(selectedSlice) ? selectedSlice : slices[0] ?? '';

  const { primaryOption, chartHeight, activeRows, pairedRows, hintText, hasBespokeChart } = useMemo(() => {
    const empty = {
      primaryOption: null as Record<string, unknown> | null,
      chartHeight: 360,
      activeRows: allRows.slice(0, amount),
      pairedRows: [] as Row[],
      hintText: '',
      hasBespokeChart: false,
    };
    if (!allRows.length) return empty;

    // 1. Matrix views: compare / needs / segments
    if (op === 'compare' || op === 'needs' || op === 'segments') {
      const field = op === 'compare' ? 'object' : op === 'segments' ? 'bucket' : 'scene';
      let rows = op === 'compare' ? allRows.filter((r) => r.scene === (activeSlice || '全部条件')) : allRows;
      if (op === 'compare' && subjects.length >= 2 && !includeOtherSubjects) {
        const focused = rows.filter((r) => subjects.includes(r.object));
        if (uniq(focused.map((r) => r.object)).length >= 2) rows = focused;
      }
      const xs = uniq(rows.map((r) => String(r[field] || ''))).filter(Boolean).slice(0, 7);
      const ys = uniq(rows.map((r) => String(r.theme || ''))).filter(Boolean).slice(0, 11);
      const gridRows = rows.filter((r) => xs.includes(String(r[field])) && ys.includes(String(r.theme)));
      const maxN = Math.max(...gridRows.map((r) => Number(r.n) || 0), 1);
      const paired = op === 'compare'
        ? ((part.pairs ?? []) as Row[]).filter((pr) => pr.scene === (activeSlice || '全部条件')).slice(0, 6)
        : [];

      if (xs.length >= 2 && ys.length >= 1) {
        const option = {
          tooltip: {
            confine: true,
            renderMode: 'richText',
            formatter: (p: { data?: { tip?: string } }) => p.data?.tip ?? '',
          },
          grid: { top: 54, left: 148, right: 24, bottom: 18 },
          xAxis: {
            type: 'category',
            data: xs,
            position: 'top',
            axisLine: { show: false },
            axisTick: { show: false },
            axisLabel: { interval: 0, width: 118, overflow: 'break', lineHeight: 16, fontSize: 12.5, fontWeight: 600, color: '#1b3838' },
          },
          yAxis: {
            type: 'category',
            inverse: true,
            data: ys,
            axisLine: { show: false },
            axisTick: { show: false },
            axisLabel: { interval: 0, width: 132, overflow: 'break', lineHeight: 16, fontSize: 12.5, color: '#1b3838' },
          },
          series: [
            {
              type: 'heatmap',
              data: gridRows.map((r) => {
                const ratio = Math.sqrt((Number(r.n) || 0) / maxN);
                const bg = `rgb(${Math.round(232 - 213 * ratio)},${Math.round(246 - 126 * ratio)},${Math.round(242 - 132 * ratio)})`;
                const showBalance = op === 'compare' && xs.length <= 4;
                return {
                  value: [xs.indexOf(String(r[field])), ys.indexOf(String(r.theme)), r.n],
                  point: r.point,
                  tip: formatTip(r),
                  itemStyle: { color: bg, borderColor: '#ffffff', borderWidth: 3, borderRadius: 4 },
                  label: {
                    show: true,
                    formatter: () =>
                      `${r.n}${r.base ? ' / ' + r.base : ''}${showBalance ? `\n支持 ${r.pro ?? 0} · 质疑 ${r.con ?? 0}` : ''}`,
                    lineHeight: 18,
                    color: ratio > 0.62 ? '#ffffff' : '#143d40',
                    fontWeight: 650,
                    fontSize: showBalance ? 11.5 : 13,
                  },
                };
              }),
            },
          ],
        };
        return {
          primaryOption: option,
          chartHeight: Math.max(220, 74 + (op === 'compare' ? 58 : 48) * ys.length),
          activeRows: rows.slice(0, amount),
          pairedRows: paired,
          hintText:
            '颜色越深表示提及讨论串越多。' +
            (op === 'needs' ? '数字为去重讨论串数。' : '显示提及串数 / 该列样本串数。') +
            '点击任意单元格即刻展开原声证据抽屉。',
          hasBespokeChart: true,
        };
      }
      return { ...empty, activeRows: rows.slice(0, amount), pairedRows: paired };
    }

    // 2. Tripartite Relational Network ('network') & Action-Outcome Flow Sankey ('paths')
    if (op === 'network' || op === 'paths') {
      const isFlow = op === 'paths';
      const entryMap = new Map<string, { name: string; text: string; col: number; weight: number; point?: Row }>();
      const edgeMap = new Map<string, { source: string; target: string; value: number; point?: Row }>();

      const addNode = (text: string, col: number, r: Row) => {
        const cleanLabel = text || '未交代';
        const id = `${col}|${cleanLabel}`;
        const existing = entryMap.get(id);
        if (!existing) {
          entryMap.set(id, { name: id, text: cleanLabel, col, weight: Number(r.n) || 1, point: r.point });
        } else {
          existing.weight += Number(r.n) || 1;
        }
        return id;
      };
      const addEdge = (source: string, target: string, r: Row) => {
        const id = `${source}>${target}`;
        const existing = edgeMap.get(id);
        if (!existing) {
          edgeMap.set(id, { source, target, value: Number(r.n) || 1, point: r.point });
        } else {
          existing.value += Number(r.n) || 1;
        }
      };

      let subset: Row[];
      if (isFlow) {
        subset = allRows.slice(0, Math.min(amount, 16));
        for (const r of subset) {
          const mid = addNode(r.action, 1, r);
          addEdge(addNode(r.trigger, 0, r), mid, r);
          addEdge(mid, addNode(r.outcome || '未交代结果', 2, r), r);
        }
      } else {
        const objRows = allRows.filter((r) => r.sourceType === 'object');
        const themes = uniq(objRows.map((r) => r.right)).slice(0, 8);
        const objs = uniq(objRows.map((r) => r.left)).slice(0, 6);
        const tailRows = allRows.filter((r) => r.sourceType === 'theme' && (!themes.length || themes.includes(r.left))).slice(0, 12);
        const headRows = objRows.filter((r) => objs.includes(r.left) && themes.includes(r.right)).slice(0, 18);
        subset = headRows.length || tailRows.length ? [...headRows, ...tailRows] : allRows.slice(0, 20);
        for (const r of subset) {
          const sCol = r.sourceType === 'object' ? 0 : 1;
          const tCol = r.targetType === 'theme' ? 1 : 2;
          addEdge(addNode(r.left, sCol, r), addNode(r.right, tCol, r), r);
        }
      }

      const nodes = [...entryMap.values()];
      const links = [...edgeMap.values()];
      if (nodes.length >= 2 && links.length >= 1) {
        const colCounts = [0, 1, 2].map((c) => nodes.filter((n) => n.col === c).length);
        const height = Math.max(360, ...colCounts.map((cnt) => cnt * 48 + 56));
        const colColors = [PALETTE[2], PALETTE[0], PALETTE[1]];

        const formattedNodes = nodes.map((n) => {
          const peers = nodes.filter((p) => p.col === n.col);
          const idx = peers.indexOf(n);
          return {
            name: n.name,
            x: n.col * 340,
            y: ((idx + 0.5) / Math.max(1, peers.length)) * (height - 72),
            symbolSize: 13 + Math.min(28, Math.sqrt(n.weight) * 3.2),
            point: n.point,
            tip: `${n.text}\n累计关联 ${n.weight} 串 · 点击核查原声`,
            itemStyle: { color: colColors[n.col] ?? PALETTE[0] },
            label: {
              show: true,
              formatter: () => truncateText(n.text, 18),
              position: (isFlow && n.col === 2) || (!isFlow && n.col === 0) ? 'left' : 'right',
              fontSize: 12.5,
              color: '#112e36',
              backgroundColor: 'rgba(255,255,255,0.9)',
              borderRadius: 4,
              padding: [2, 5],
              width: 136,
              overflow: 'break',
            },
          };
        });

        const formattedLinks = links.map((l) => {
          const sText = entryMap.get(l.source)?.text ?? l.source;
          const tText = entryMap.get(l.target)?.text ?? l.target;
          return {
            source: l.source,
            target: l.target,
            value: l.value,
            point: l.point,
            tip: `${sText} ${isFlow ? '→' : '↔'} ${tText}\n${l.value} 串 · 点击核查原声`,
            lineStyle: isFlow
              ? undefined
              : { width: Math.min(11, 1.4 + Math.sqrt(l.value) * 1.1), opacity: 0.42, color: 'source', curveness: 0.1 },
          };
        });

        const option = {
          tooltip: {
            confine: true,
            renderMode: 'richText',
            formatter: (p: { data?: { tip?: string } }) => p.data?.tip ?? '',
          },
          series: [
            isFlow
              ? {
                  type: 'sankey',
                  data: formattedNodes,
                  links: formattedLinks,
                  left: 18,
                  right: 18,
                  top: 20,
                  bottom: 20,
                  nodeWidth: 14,
                  nodeGap: 20,
                  draggable: false,
                  emphasis: { focus: 'adjacency' },
                  lineStyle: { color: 'gradient', opacity: 0.36 },
                }
              : {
                  type: 'graph',
                  layout: 'none',
                  roam: 'move',
                  draggable: true,
                  left: 156,
                  right: 156,
                  top: 30,
                  bottom: 30,
                  data: formattedNodes,
                  links: formattedLinks,
                  emphasis: { focus: 'adjacency' },
                },
          ],
        };
        return {
          primaryOption: option,
          chartHeight: height,
          activeRows: subset,
          pairedRows: [],
          hintText: isFlow
            ? '从左到右依次为：触发场景/议题 → 已执行动作 → 明示结果。取前 16 条路径，带宽反映去重讨论串数，点击连线或节点核查原声。'
            : '三列结构化关系网络（对象 → 核心属性 → 场景/动作），节点大小与边宽对应讨论串数。支持拖拽节点，点击节点或连线核查原声。',
          hasBespokeChart: true,
        };
      }
      return empty;
    }

    // 3. Timeline Evolution ('timeline')
    if (op === 'timeline') {
      const buckets = uniq(allRows.map((r) => String(r.bucket || ''))).filter(Boolean).sort();
      const rows = allRows.filter((r) => !activeSlice || r.theme === activeSlice).sort((a, b) => String(a.bucket).localeCompare(String(b.bucket)));
      const option = {
        tooltip: {
          confine: true,
          renderMode: 'richText',
          formatter: (p: { data?: { tip?: string } }) => p.data?.tip ?? '',
        },
        grid: { top: 38, left: 52, right: 20, bottom: 38 },
        xAxis: { type: 'category', data: buckets, axisLine: { lineStyle: { color: '#cbd5e1' } } },
        yAxis: { type: 'value', minInterval: 1, splitLine: { lineStyle: { color: '#e5ecea' } } },
        series: [
          {
            type: 'bar',
            barMaxWidth: 74,
            itemStyle: { color: PALETTE[0], borderRadius: [6, 6, 0, 0] },
            data: buckets.map((b) => {
              const r = rows.find((item) => item.bucket === b);
              return r
                ? {
                    value: r.n,
                    point: r.point,
                    tip: formatTip(r),
                    label: { show: true, position: 'top', formatter: () => `${r.n} / ${r.base} 串`, color: '#143d40', fontWeight: 600 },
                  }
                : { value: 0 };
            }),
          },
        ],
      };
      return {
        primaryOption: option,
        chartHeight: 280,
        activeRows: rows,
        pairedRows: [],
        hintText: '按发言月份展示所选议题的去重讨论串变化；柱顶显示「提及串 / 当月样本串」。点击柱体回查当月原声。',
        hasBespokeChart: true,
      };
    }

    // 4. Stances / Opportunities / Signals (Bespoke interactive cards)
    if (op === 'stances') {
      const rows = allRows.filter((r) => !activeSlice || activeSlice === '全部对象' || r.object === activeSlice).slice(0, amount);
      return {
        ...empty,
        activeRows: rows,
        hintText: '按去重讨论串展示对象与核心议题的正反论据交锋。点击任意立场卡片核查原声。',
        hasBespokeChart: true,
      };
    }
    if (op === 'opportunities') {
      return {
        ...empty,
        activeRows: allRows.slice(0, amount),
        hintText: '按亲历摩擦讨论串数与跨社区广度排序，同时保留正向对照样本以验证适用边界。',
        hasBespokeChart: true,
      };
    }
    if (op === 'signals') {
      return {
        ...empty,
        activeRows: allRows.slice(0, amount),
        hintText: '汇总明确反例、相反取向、低分亲历、单串长尾及旁证线索，点击任意卡片核对原始语境。',
        hasBespokeChart: true,
      };
    }

    return empty;
  }, [op, allRows, amount, activeSlice, includeOtherSubjects, subjects, part.pairs]);

  if (!allRows.length) {
    return <p className="ax-empty-msg">当前条件没有满足要求的记录。可切换到「证据构成」或放宽上方筛选条件。</p>;
  }

  const fallbackCharts = atlasCharts(part, undefined, amount);
  const tableChart = fallbackCharts.find((c) => c.kind === 'table' && c.table);

  const exportCsv = () => {
    const cols: string[] = tableChart?.table?.columns ?? ['条件', '讨论串', '发言'];
    const dataRows: Array<Array<string | number>> =
      tableChart?.table?.rows ?? activeRows.map((r) => [atlasLabel(r), r.n ?? 0, r.point?.total ?? 0]);
    const escCsv = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = ['\uFEFF' + cols.map(escCsv).join(','), ...dataRows.map((row) => row.map(escCsv).join(','))].join('\n');
    triggerBlobDownload(`siftline-atlas-${op}.csv`, csv, 'text/csv;charset=utf-8');
  };

  const exportPng = () => {
    const file = `siftline-atlas-${op}.png`;
    if (primaryOption && chartInstRef.current && !chartInstRef.current.isDisposed()) {
      const dataUrl = chartInstRef.current.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: '#ffffff' });
      triggerDataUrlDownload(file, dataUrl);
      return;
    }
    if (visualWrapRef.current) {
      const cols: ExportTableColumn[] = [
        { key: 'label', label: '分组条件' },
        { key: 'threads', label: '讨论串' },
        { key: 'posts', label: '发言' },
      ];
      const flatRows = activeRows.slice(0, 12).map((r) => ({
        label: atlasLabel(r),
        threads: r.n ?? 0,
        posts: r.point?.total ?? 0,
      }));
      const meta: ExportTraceMetadata = {
        projectName: studyTitle,
        analysisId: `atlas_${op}`,
        analysisTitle: `${opTitle} · ${studyTitle.slice(0, 42)}`,
        methodVersion: '2.1+',
        dataVersion: 'atlas',
        keywords: [],
        batchesCount: 1,
        timeRangeLabel: `筛选范围内 ${part.denominator} 个去重讨论串`,
        coverageLabel: 'AtlasLab 智能精读结构化证据',
        methodologyNote: (part.notes ?? []).join(' '),
        generatedAt: new Date().toISOString(),
      };
      void exportDomVisualToPng(visualWrapRef.current, file, meta, cols, flatRows, (part.notes ?? []).join(' '));
    }
  };

  const maxOppN = op === 'opportunities' && activeRows.length ? Math.max(...activeRows.map((r) => Number(r.n) || 1), 1) : 1;

  return (
    <div className="ax-viz-card">
      <div className="ax-viz-head">
        <div>
          <h3>{opTitle}</h3>
          <small>
            筛选范围内 {part.denominator} 个去重讨论串 · 展示 {activeRows.length} / {allRows.length} 组
          </small>
        </div>
        <div className="ax-viz-tools">
          {slices.length > 1 && (
            <select
              className="ax-viz-select"
              aria-label="切换分析切片"
              value={activeSlice}
              onChange={(e) => setSelectedSlice(e.target.value)}
            >
              {slices.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          )}
          {op === 'compare' && subjects.length >= 2 && (
            <Button type="button" size="xs" variant="outline" onClick={() => setIncludeOtherSubjects((v) => !v)}>
              {includeOtherSubjects ? '仅看主研究对象' : '包含其他对象'}
            </Button>
          )}
          {hasBespokeChart && tableChart && (
            <Button type="button" size="xs" variant="outline" onClick={() => setShowTable((v) => !v)}>
              {showTable ? '收起明细表' : '查看明细表'}
            </Button>
          )}
          <Button type="button" size="xs" variant="outline" onClick={exportCsv}>
            <Download size={12} />
            CSV
          </Button>
          <Button type="button" size="xs" variant="outline" onClick={exportPng}>
            <Download size={12} />
            PNG
          </Button>
        </div>
      </div>

      {pin ? (
        <div className="ax-pin-bar is-active" role="status">
          <Pin size={14} />
          <span>
            已固定对照基线：<strong>{pin.label || '已选证据'}</strong> — 点击下方任意图元或条目，即可核查<strong>共同发言交集</strong>。
          </span>
          <Button type="button" size="xs" variant="ghost" onClick={onClearPin}>
            <PinOff size={12} />
            取消对照
          </Button>
        </div>
      ) : (
        <div className="ax-pin-bar">
          <Pin size={13} />
          <span>{hintText || '点击下方图表节点、单元格或数据行可回查原声，并在右侧抽屉中一键固定为交叉对照基线。'}</span>
        </div>
      )}

      {part.notes?.length > 0 && <p className="ax-viz-notes">{part.notes.join(' ')}</p>}

      <div ref={visualWrapRef}>
        {primaryOption && (
          <div className="ax-graph-box">
            <Chart
              option={primaryOption}
              height={chartHeight}
              ariaLabel={opTitle}
              onChartReady={(inst) => {
                chartInstRef.current = inst;
              }}
              onEvents={{
                click: (p: unknown) => {
                  const point = (p as Row)?.data?.point;
                  if (point) open(point);
                },
              }}
            />
          </div>
        )}

        {/* Compare: Same-thread head-to-head paired comparison cards */}
        {op === 'compare' && pairedRows.length > 0 && (
          <div className="ax-paired-block">
            <h4>同一讨论串中的两方直接对照</h4>
            <div className="ax-paired-list">
              {pairedRows.map((pr, idx) => (
                <div key={`${pr.theme}-${idx}`} className="ax-paired-row">
                  <div className="ax-paired-head">
                    <strong>{pr.theme}</strong>
                    <button type="button" className="ax-chip-btn" onClick={() => pr.point && open(pr.point)}>
                      {pr.n} 个共同串{pr.sameSource ? ` · ${pr.sameSource} 条同发言` : ''} <ArrowUpRight size={12} />
                    </button>
                  </div>
                  <div className="ax-paired-sides">
                    {(pr.sides ?? []).map((side: Row) => (
                      <button
                        key={side.object}
                        type="button"
                        className="ax-side-pill"
                        onClick={() => pr.point && open(pr.point)}
                      >
                        <b>{side.object}</b>
                        <span className="is-pro">支持 {side.pro}</span>
                        <span className="is-con">质疑 {side.con}</span>
                        {side.acted > 0 && <span className="is-act">行动 {side.acted}</span>}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Stances: Debate Cards */}
        {op === 'stances' && (
          <div className="ax-debate-list">
            {activeRows.map((r, idx) => (
              <div key={`${r.theme}-${r.object}-${idx}`} className="ax-debate-card">
                <div className="ax-debate-head">
                  <div>
                    <strong>{r.theme}</strong>
                    <small>{r.object}</small>
                  </div>
                  <button type="button" className="ax-chip-btn" onClick={() => r.point && open(r.point)}>
                    全部 {r.n} 串 <ArrowUpRight size={12} />
                  </button>
                </div>
                <div className="ax-debate-positions">
                  {Object.entries((r.positions ?? {}) as Record<string, Row>).map(([st, box]) => (
                    <button
                      key={st}
                      type="button"
                      className={`ax-stance-pill ${st === '质疑' ? 'is-con' : st === '支持' ? 'is-pro' : 'is-neutral'}`}
                      onClick={() => r.point && open(r.point)}
                    >
                      <b>
                        {st} · {box.n} 串
                      </b>
                      <span>{box.examples?.[0]?.argument || '查看该立场原声'}</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Opportunities: Friction Priority Bars */}
        {op === 'opportunities' && (
          <div className="ax-opp-list">
            {activeRows.map((r, idx) => (
              <div key={`${r.theme}-${idx}`} className="ax-opp-row">
                <div className="ax-opp-top">
                  <strong>{r.theme}</strong>
                  <div className="ax-opp-meta">
                    <span>
                      亲历摩擦 <b>{r.n}</b> / {r.base} 串 · {r.communities} 个社区
                    </span>
                    {r.acted > 0 && <span>已行动 {r.acted} 串</span>}
                    {r.counterN > 0 && <span className="is-pro">正向对照 {r.counterN} 串</span>}
                  </div>
                </div>
                <div className="ax-opp-bar-track">
                  <i style={{ width: `${Math.max(6, Math.round(((Number(r.n) || 1) / maxOppN) * 100))}%` }} />
                </div>
                <div className="ax-opp-foot">
                  <small>
                    {[...Object.keys(r.contexts ?? {}), ...Object.keys(r.actions ?? {})].slice(0, 6).join(' · ') || '点击右侧查看亲历原声'}
                  </small>
                  <button type="button" className="ax-chip-btn" onClick={() => r.point && open(r.point)}>
                    核查原声 <ArrowUpRight size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Signals: Counter-examples, Split Views, Minority & Long-tail Cards */}
        {op === 'signals' && (
          <div className="ax-signal-grid">
            {activeRows.map((r, idx) => (
              <button
                key={`${r.theme}-${r.kind}-${idx}`}
                type="button"
                className={`ax-signal-card ${signalTone(r.kind)}`}
                onClick={() => r.point && open(r.point)}
              >
                <div className="ax-signal-head">
                  <span className="ax-signal-tag">{r.kind || '少数线索'}</span>
                  <small>{r.n} 串 · {r.point?.total ?? 0} 条</small>
                </div>
                <strong>{r.theme}</strong>
                <div className="ax-signal-meta">
                  <span>支持 {r.pro ?? 0} · 质疑 {r.con ?? 0}</span>
                  <span>亲历 {r.first ?? 0} <ArrowUpRight size={12} /></span>
                </div>
              </button>
            ))}
          </div>
        )}

        {/* Fallback standard charts (e.g., audit or when user expands detail table) */}
        {(!hasBespokeChart || showTable) &&
          fallbackCharts
            .filter((c) => !hasBespokeChart || c.kind === 'table')
            .map((chart) => (
              <div key={chart.id} className={chart.kind === 'table' ? 'ax-table' : ''}>
                <ReportChartRenderer
                  chart={chart}
                  language="zh"
                  onSelectPoint={open}
                  onSelectEvidence={() => {}}
                />
              </div>
            ))}
      </div>

      <div className="ax-viz-foot">
        {activeRows.length < allRows.length && (
          <Button type="button" size="xs" variant="outline" onClick={() => setAmount((n) => n + 24)}>
            再看 24 组
          </Button>
        )}
        <small>按讨论串数降序排列；串可跨组，支持与质疑可在同一讨论串内同时出现。</small>
      </div>
    </div>
  );
}
