import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as echarts from 'echarts/core';
import type { ECharts } from 'echarts/core';
import { GraphChart, SankeyChart } from 'echarts/charts';
import {
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  Database,
  Download,
  FileChartColumn,
  FolderOpen,
  Layers3,
  Pin,
  PinOff,
  Printer,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import type { ExploreAnalyzeRequest } from '../../../../packages/contracts/src/explore';
import { atlasCharts, atlasLabel, atlasNames as names, type AtlasRecord as Row } from '../../../../packages/contracts/src/atlas-charts';
import { liveFetch } from '../api/client';
import { useProjectsQuery } from '../api/hooks';
import { reportsApi } from '../api/reports';
import Chart from '../components/charts/EChartCanvas';
import { ExploreInsightsWorkspace } from '../components/explore/ExploreInsightsWorkspace';
import type { MeaningChoice } from '../../../../packages/contracts/src/quick-search';
import {
  MethodIllustration,
  ResearchMethods,
  ResearchSteps,
  ResearchViews,
  StudyMeasures,
  StudyTrail,
} from '../components/explore/ResearchMethods';
import { ResearchWorkbench } from '../components/explore/ResearchWorkbench';
import { sections } from '../components/explore/researchSections';
import { ReportChartRenderer } from '../components/reports/ReportChartRenderer';
import { ResearchAssetButton } from '../components/explore/ResearchAssetButton';
import { Button } from '../components/ui/button';
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from '../components/ui/drawer';
import { ApiError } from '../contracts/api';
import { useI18n } from '../i18n/translations';
import { exportDomVisualToPng } from '../lib/exportVisualPng';
import { triggerBlobDownload, triggerDataUrlDownload, type ExportTableColumn, type ExportTraceMetadata } from '../lib/researchExport';
import './atlas.css';

echarts.use([GraphChart, SankeyChart]);

const goId = (id: string) => '/explore?view=atlas&studyId=' + encodeURIComponent(id);
const api = (path: string, body?: unknown, key?: string) =>
  liveFetch<Row>('/research/' + path, body ? { method: 'POST', body: JSON.stringify(body), headers: key ? { 'Idempotency-Key': key } : {} } : {});

function truncateNodeLabel(raw: string, maxLen = 16): string {
  const leaf = raw.split('丨').at(-1) ?? raw;
  return leaf.length > maxLen ? leaf.slice(0, maxLen - 1) + '…' : leaf;
}

function Visualization({
  part,
  studyTitle,
  pin,
  onClearPin,
  open,
}: {
  part: Row;
  studyTitle: string;
  pin?: Row;
  onClearPin: () => void;
  open: (p: Row) => void;
}) {
  const [amount, more] = useState(24);
  const chartInstRef = useRef<ECharts | null>(null);
  const visualWrapRef = useRef<HTMLDivElement | null>(null);
  const rows: Row[] = part.rows.slice(0, amount);
  const op = part.operator as string;
  const opTitle = names[op] ?? op;

  if (!rows.length) {
    return <p className="ax-empty-msg">当前条件没有满足要求的记录。可切换到「证据构成」或放宽上方筛选条件。</p>;
  }

  const charts = atlasCharts(part, undefined, amount);
  const graph = op === 'network';
  const flow = op === 'paths';
  const nodes = new Set<string>();
  const links: Row[] = [];
  if (graph || (flow && rows.some((r) => r.outcome !== '未交代结果'))) {
    for (const r of rows) {
      const path = graph ? [r.left, r.right] : [r.trigger, r.action, r.outcome];
      const tags = path.map((t, i) => (graph ? (i === 0 ? r.sourceType : r.targetType) : String(i)) + '丨' + (t || '未交代'));
      tags.forEach((t) => nodes.add(t));
      tags.slice(1).forEach((t, i) => links.push({ source: tags[i], target: t, value: r.n, point: r.point }));
    }
  }

  const useCircular = nodes.size > 10;
  const option = graph
    ? {
        color: ['#13786e', '#4879ac', '#d38c3e', '#945c8e'],
        tooltip: {
          trigger: 'item',
          renderMode: 'richText',
          formatter: (p: unknown) => {
            const d = p as { dataType?: string; name?: string; data?: { source?: string; target?: string; value?: number } };
            if (d.dataType === 'edge' && d.data) {
              const s = (d.data.source ?? '').split('丨').at(-1);
              const t = (d.data.target ?? '').split('丨').at(-1);
              return `${s} ↔ ${t} · ${d.data.value ?? 0} 个讨论串`;
            }
            return (d.name ?? '').split('丨').at(-1) ?? '';
          },
        },
        series: [
          {
            type: 'graph',
            layout: useCircular ? 'circular' : 'force',
            roam: true,
            circular: { rotateLabel: true },
            force: { repulsion: 260, edgeLength: [80, 145], gravity: 0.12 },
            top: 48,
            bottom: 48,
            left: '12%',
            right: '12%',
            data: [...nodes].map((name) => ({ name, symbolSize: 18 })),
            links,
            lineStyle: { color: '#639598', opacity: 0.56, width: 2.5, curveness: 0.18 },
            emphasis: { focus: 'adjacency' },
            label: {
              show: true,
              position: useCircular ? 'right' : 'top',
              fontSize: 11.5,
              formatter: (p: { name: string }) => truncateNodeLabel(p.name, 16),
            },
            labelLayout: { hideOverlap: true },
          },
        ],
      }
    : {
        color: ['#13786e', '#4879ac', '#d38c3e', '#945c8e'],
        tooltip: {
          trigger: 'item',
          renderMode: 'richText',
          formatter: (p: unknown) => {
            const d = p as { dataType?: string; name?: string; data?: { source?: string; target?: string; value?: number } };
            if (d.dataType === 'edge' && d.data) {
              const s = (d.data.source ?? '').split('丨').at(-1);
              const t = (d.data.target ?? '').split('丨').at(-1);
              return `${s} → ${t} · ${d.data.value ?? 0} 个讨论串`;
            }
            return (d.name ?? '').split('丨').at(-1) ?? '';
          },
        },
        series: [
          {
            type: 'sankey',
            nodeAlign: 'justify',
            layoutIterations: 32,
            top: 24,
            bottom: 24,
            left: 14,
            right: 128,
            data: [...nodes].map((name) => ({ name })),
            links,
            lineStyle: { color: 'gradient', opacity: 0.52, curveness: 0.42 },
            emphasis: { focus: 'adjacency' },
            label: {
              show: true,
              position: 'right',
              width: 112,
              overflow: 'truncate',
              fontSize: 11.5,
              formatter: (p: { name: string }) => truncateNodeLabel(p.name, 18),
            },
          },
        ],
      };

  const exportCsv = () => {
    const tableChart = charts.find((c) => c.kind === 'table' && c.table);
    const cols: string[] = tableChart?.table?.columns ?? ['条件', '讨论串', '发言'];
    const dataRows: Array<Array<string | number>> =
      tableChart?.table?.rows ?? rows.map((r) => [atlasLabel(r), r.n ?? 0, r.point?.total ?? 0]);
    const escCsv = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = ['\uFEFF' + cols.map(escCsv).join(','), ...dataRows.map((row) => row.map(escCsv).join(','))].join('\n');
    triggerBlobDownload(`siftline-atlas-${op}.csv`, csv, 'text/csv;charset=utf-8');
  };

  const exportPng = () => {
    const file = `siftline-atlas-${op}.png`;
    if ((flow || graph) && links.length > 1 && chartInstRef.current && !chartInstRef.current.isDisposed()) {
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
      const flatRows = rows.slice(0, 12).map((r) => ({
        label: atlasLabel(r),
        threads: r.n ?? 0,
        posts: r.point?.total ?? 0,
      }));
      const meta: ExportTraceMetadata = {
        projectName: studyTitle,
        analysisId: `atlas_${op}`,
        analysisTitle: `${opTitle} · ${studyTitle.slice(0, 42)}`,
        methodVersion: '2.1',
        dataVersion: 'atlas',
        keywords: [],
        batchesCount: 1,
        timeRangeLabel: `筛选范围内 ${part.denominator} 个去重讨论串`,
        coverageLabel: '智能精读结构化证据',
        methodologyNote: (part.notes ?? []).join(' '),
        generatedAt: new Date().toISOString(),
      };
      void exportDomVisualToPng(visualWrapRef.current, file, meta, cols, flatRows, (part.notes ?? []).join(' '));
    }
  };

  const props = { language: 'zh' as const, onSelectPoint: open, onSelectEvidence: () => {} };

  return (
    <div className="ax-viz-card">
      <div className="ax-viz-head">
        <div>
          <h3>{opTitle}</h3>
          <small>
            筛选范围内 {part.denominator} 个去重讨论串 · 展示前 {rows.length} / {part.rows.length} 组
          </small>
        </div>
        <div className="ax-viz-tools">
          <Button type="button" size="xs" variant="outline" onClick={exportCsv}>
            <Download size={12} />
            导出 CSV
          </Button>
          <Button type="button" size="xs" variant="outline" onClick={exportPng}>
            <Download size={12} />
            导出 PNG
          </Button>
        </div>
      </div>

      {pin ? (
        <div className="ax-pin-bar is-active" role="status">
          <Pin size={14} />
          <span>
            已固定对照基线：<strong>{pin.label || '已选证据'}</strong> — 现在点击下方任意图元或数据行，即可核查<strong>共同发言交集</strong>。
          </span>
          <Button type="button" size="xs" variant="ghost" onClick={onClearPin}>
            <PinOff size={12} />
            取消对照
          </Button>
        </div>
      ) : (
        <div className="ax-pin-bar">
          <Pin size={13} />
          <span>提示：点击下方图表节点、连线或表格行可回查原声，并在右侧抽屉中一键固定为「交叉对照」基线。</span>
        </div>
      )}

      {part.notes?.length > 0 && <p className="ax-viz-notes">{part.notes.join(' ')}</p>}

      <div ref={visualWrapRef}>
        {(flow || graph) && links.length > 1 && (
          <div className="ax-graph-box">
            <Chart
              option={option}
              height={390}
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
            <small>点击连线查原声。线条表示同条事实中的关联，不能据此推算转化率或因果。</small>
          </div>
        )}
        {charts.map((chart) => (
          <div key={chart.id} className={chart.kind === 'table' ? 'ax-table' : ''}>
            <ReportChartRenderer chart={chart} {...props} />
          </div>
        ))}
      </div>

      <div className="ax-viz-foot">
        {rows.length < part.rows.length && (
          <Button type="button" size="xs" variant="outline" onClick={() => more(amount + 24)}>
            再看 24 组
          </Button>
        )}
        <small>按讨论串数降序排列；串可跨组，支持与质疑可在同一讨论串内同时出现。</small>
      </div>
    </div>
  );
}

function Passage({ item }: { item: Row }) {
  const { claim, text, title } = item;
  const single = claim.facts.length === 1 ? claim.facts[0] : undefined;
  const quote = single?.raw || '';
  const start = quote ? text.indexOf(quote) : -1;
  const inline = start >= 0;
  return (
    <article className="ax-passage">
      <small>
        {item.day} · {item.source_type === 'archive' ? 'r/' : ''}
        {item.group}
      </small>
      {title !== text && <h3>{title}</h3>}
      {claim.context && claim.context !== text && <p className="rm-context">上文：{claim.context}</p>}
      <p>
        {inline ? (
          <>
            {text.slice(0, start)}
            <mark>{quote}</mark>
            {text.slice(start + quote.length)}
          </>
        ) : claim.facts.length ? (
          text
        ) : (
          <mark>{text}</mark>
        )}
      </p>
      {claim.facts.map((f: Row) => (
        <blockquote key={f.id}>
          {!inline && <mark>{f.raw}</mark>}
          <p>
            {f.relation?.role} {f.mode} {f.argument !== f.raw ? f.argument : null}
          </p>
          {f.relation && (
            <small>
              {f.relation.reason} {Object.values(f.relation.slots || {}).join(' · ')}
            </small>
          )}
        </blockquote>
      ))}
    </article>
  );
}

function SourceReview({ study, months, inspect }: { study: Row; months: string[]; inspect: (id: string) => void }) {
  const [term, setTerm] = useState('');
  const [month, setMonth] = useState('');
  const [results, setResults] = useState<Row>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const review = study.review;

  async function search(offset = 0) {
    setPending(true);
    setError('');
    const query = new URLSearchParams({ text: term.trim(), offset: String(offset) });
    if (month) query.set('month', month);
    try {
      setResults(await api('studies/' + study.id + '/windows?' + query));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }

  return (
    <details open>
      <summary>样本回查与自动稿复核 · {study.quality.evidence} 条</summary>
      {review?.actions.map((a: Row) => (
        <Button key={a.id} type="button" size="xs" variant="outline" style={{ marginRight: 6, marginBottom: 6 }} onClick={() => inspect(a.id)}>
          {a.reason} ↗
        </Button>
      ))}
      {review?.independent && (
        <p>
          数据分析另行检索了 {review.independent.posts} 篇帖子、{review.independent.comments} 条评论，其中复核样例有{' '}
          {review.independent.conflicts} 条冲突信号。两个样本的分母分开计算。
        </p>
      )}
      {review?.independent?.signals.map((s: Row, i: number) => (
        <small key={i}>
          {s.day} · {s.product} · {s.topic} · {s.status === 'conflict' ? '冲突' : '不确定'}
        </small>
      ))}
      <p>搜索全部精读窗口，匹配原文、已核验事实的中文标签和常见近义词。这里也包含未通过事实核验的材料，用于检查遗漏和反例。</p>
      <form
        className="ax-row"
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
      >
        <input
          className="wb-input"
          aria-label="原话关键词"
          placeholder="原话关键词（可留空）"
          maxLength={120}
          value={term}
          onChange={(e) => {
            setTerm(e.target.value);
            setResults(undefined);
          }}
        />
        <select
          className="wb-select"
          aria-label="发言月份"
          value={month}
          onChange={(e) => {
            setMonth(e.target.value);
            setResults(undefined);
          }}
        >
          <option value="">全部月份</option>
          {months.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        <Button type="submit" size="sm" disabled={pending}>
          检索样本
        </Button>
      </form>
      {error && <p role="alert">{error}</p>}
      {results && (
        <>
          <b>
            {results.total} 条发言 · {results.threads} 个不同讨论串
          </b>
          {results.items.map((r: Row, i: number) => (
            <article key={i} className="ax-passage">
              <small>
                {r.day} · {r.platform ? '' : 'r/'}
                {r.group} · {r.role} · {r.indexed ? '已索引' : '未计入'} {r.inherited ? ' · 沿用' : ''}
              </small>
              <b>{r.title}</b>
              <p>{r.text}</p>
            </article>
          ))}
          <div className="ax-row">
            {results.offset > 0 && (
              <Button type="button" size="xs" variant="outline" disabled={pending} onClick={() => void search(results.offset - 8)}>
                上一页
              </Button>
            )}
            {results.offset + 8 < results.total && (
              <Button type="button" size="xs" variant="outline" disabled={pending} onClick={() => void search(results.offset + 8)}>
                下一页
              </Button>
            )}
          </div>
        </>
      )}
    </details>
  );
}

export default function ResearchSession({ owner, search, go }: { owner: string; search: string; go: (s: string) => void }) {
  const { t } = useI18n();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const sid = params.get('studyId') || params.get('id') || '';
  const run = params.get('run') || '';
  const draftKey = 'atlas-draft:' + owner;

  const [draft] = useState<Row>(() => {
    if (search) return {};
    try {
      return JSON.parse(sessionStorage.getItem(draftKey) || '{}') || {};
    } catch {
      return {};
    }
  });
  const [tasks, setTasks] = useState<Row[]>([]);
  // Only enter smart mode by default when explicitly requested (?view=atlas or ?mode=smart|deep);
  // /explore?q=... from Feed/AI News stays in instant Data Analysis mode with polysemy picker.
  const [mode, setMode] = useState(() => {
    const explicitMode = params.get('mode');
    if (explicitMode) return explicitMode;
    return params.get('view') === 'atlas' ? 'smart' : 'data';
  });
  const data = mode === 'data';
  const [view, setView] = useState(0);
  const sectionView = sections[view];
  const [library, setLibrary] = useState(params.get('source') === 'library' || draft.library === true);

  const [projectId, setProject] = useState<string>(params.get('workspace') || draft.projectId || '');
  const [selection, setSelection] = useState<string[]>([]);
  const [options, setOptions] = useState<Row[]>();
  const projects = useProjectsQuery(!data && !sid && !run);
  const [scheduleMode, scheduleAs] = useState('snapshot');
  const [paid, setPaid] = useState(false);
  const [exclude, setExclude] = useState(draft.exclude || '');
  const [historySize, setHistorySize] = useState(5);
  const [caps, setCaps] = useState<Row>({});
  const [objective, setObjective] = useState(params.get('objective') || draft.objective || 'report');
  const [section, setSection] = useState(params.get('template') ?? draft.section ?? '');
  const [q, setQ] = useState(params.get('q') ?? params.get('query') ?? draft.q ?? '');
  const [topic, setTopic] = useState(params.get('topic') ?? draft.topic ?? '');
  const [depth, setDepth] = useState(draft.depth === 'quick' ? 'quick' : 'standard');
  const [items, setItems] = useState<Row[]>([]);
  const [study, setStudy] = useState<Row>();
  const [plan, setPlan] = useState<Row>();
  const [status, setStatus] = useState<Row>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const [op, setOp] = useState('');
  const [part, setPart] = useState<Row>();
  const [direct, setDirect] = useState(false);
  const [personal, setPersonal] = useState(false);
  const [word, setWord] = useState('');
  const [pin, setPin] = useState<Row>();
  const [minimum, setMinimum] = useState(1);
  const [page, setPage] = useState<Row>();
  const [evidence, setEvidence] = useState<Row>();
  const [until, setUntil] = useState(sid ? '' : params.get('to') ?? draft.until ?? '');
  const [start] = useState(params.get('from') ?? draft.start ?? '');
  const [comments] = useState(params.has('comments') ? params.get('comments') === 'true' : draft.comments ?? true);
  const [subs, setSubs] = useState(params.get('subs') ?? draft.subs ?? '');

  useEffect(() => {
    if (!sid && !run) {
      sessionStorage.setItem(
        draftKey,
        JSON.stringify({ q, topic, depth, section, objective, until, start, comments, subs, exclude, library, projectId }),
      );
    }
  }, [q, topic, depth, section, objective, until, start, comments, subs, exclude, library, projectId, draftKey, sid, run]);

  const report = study?.report;
  const qual = study?.quality;
  const current = items.find((x) => x.id === sid);
  const fail = useCallback((e: unknown) => setError(e instanceof Error ? e.message : '请求失败'), []);

  const action = useCallback(
    (fn: () => Promise<void>) => {
      setBusy(true);
      setError('');
      setNotice('');
      fn().catch(fail).finally(() => setBusy(false));
    },
    [fail],
  );

  const open = useCallback(
    (p: Row, offset = 0) => {
      action(async () => {
        const d = await liveFetch<Row>('/explore/evidence', {
          method: 'POST',
          body: JSON.stringify({
            studyId: sid,
            evidenceId: p.evidenceId,
            intersectEvidenceIds: pin && p.evidenceId !== pin.evidenceId ? [pin.evidenceId] : undefined,
            offset,
            limit: 10,
          }),
        });
        setPage(d);
        setEvidence(p);
      });
    },
    [action, sid, pin],
  );

  const inspect = useCallback(
    (id: string) => {
      action(async () => {
        const d = await api('studies/' + sid + '/knowledge?fact=' + encodeURIComponent(id));
        setPage({
          offset: 0,
          total: d.total,
          items: d.items.map(({ fact: f, window: e }: Row) => ({
            title: e.title,
            day: e.date,
            group: e.sub,
            source_type: e.platform || 'archive',
            text: e.body || e.title,
            claim: { facts: [{ ...f, raw: f.quote }], context: e.context },
          })),
        });
        setEvidence(undefined);
      });
    },
    [action, sid],
  );

  const goRef = useRef(go);
  const openRef = useRef(open);
  const inspectRef = useRef(inspect);
  useEffect(() => {
    goRef.current = go;
    openRef.current = open;
    inspectRef.current = inspect;
  });

  useEffect(() => {
    let cancel = false;
    const sp = new URLSearchParams(search);
    if (!run && !sid) {
      reportsApi
        .listRuns({ limit: 15 })
        .then(({ runs }) => {
          if (!cancel) setTasks(runs.filter((r) => !['ready', 'pure_data_ready', 'canceled'].includes(r.state)).slice(0, 4));
        })
        .catch(() => setTasks([]));
    }
    if (!run) {
      api('studies')
        .then((d) => {
          if (!cancel) {
            setItems(d.items);
            setCaps(d);
          }
        })
        .catch((e) => {
          if (!sid && !run && e instanceof ApiError && [403, 404].includes(e.status)) setMode('data');
          else fail(e);
        });
    }
    if (sid) {
      api('studies/' + sid + '?fields=manifest,parent,disposition,plan,quality,coverage,report,analysis,charts,usage,review,basic,relations')
        .then((s) => {
          if (cancel) return;
          setStudy(s);
          setQ(s.manifest.question);
          setTopic(s.manifest.topic);
          setDepth(s.manifest.depth);
          const k = s.analysis.audit?.rows.length ? 'audit' : s.charts[0]?.key || Object.keys(s.analysis)[0] || '';
          setOp(k);
          setPart(s.analysis[k]);
          const point = sp.get('point') || sp.get('evidenceId');
          if (point) openRef.current({ evidenceId: point }, Math.max(0, Number(sp.get('offset') || sp.get('evidenceOffset')) || 0));
          else if (sp.has('window')) {
            const offset = Math.max(0, Number(sp.get('window')) || 0);
            api('studies/' + sid + '/windows?offset=' + offset)
              .then((d) => {
                if (cancel || !d.items.length) return;
                const x = d.items[0];
                setPage({ offset, total: 1, items: [{ ...x, claim: { context: '', facts: [] } }] });
              })
              .catch(fail);
          } else if (sp.get('fact')) {
            inspectRef.current(sp.get('fact')!);
          }
        })
        .catch(fail);
    }
    async function poll() {
      if (cancel) return;
      let r: Row;
      try {
        r = (await liveFetch<Row>('/reports/runs/' + run)).run;
      } catch (e) {
        if (e instanceof ApiError && [429, 503].includes(e.status)) {
          if (cancel) return;
          setStatus((prev: Row | undefined) => ({ ...prev, stageLabel: '暂时无法读取进度，稍后自动重试' }));
          setTimeout(() => poll().catch(fail), Math.max(5, e.retryAfterSeconds || 10) * 1000);
          return;
        }
        throw e;
      }
      if (cancel) return;
      setStatus(r);
      if (['ready', 'pure_data_ready'].includes(r.state) && r.stepProgress?.studyId) goRef.current(goId(r.stepProgress.studyId));
      else if (!['ready', 'pure_data_ready', 'failed', 'canceled', 'needs_action'].includes(r.state)) {
        setTimeout(() => poll().catch(fail), 2500);
      }
    }
    if (run) poll().catch(fail);
    return () => {
      cancel = true;
    };
  }, [sid, run, search, fail]);

  const rights = caps.rights;
  const hasDeep = rights && rights.dailyDeep > rights.usage.deep && rights.studyWindows >= 1350;

  useEffect(() => {
    if (study?.basic?.state !== 'running') return;
    let canceled = false;
    let timer: number;
    async function refresh() {
      try {
        const basic = await api('studies/' + sid + '/basic');
        if (!canceled) setStudy((prev: Row | undefined) => (prev ? { ...prev, basic } : prev));
        if (!canceled && basic.state === 'running') timer = window.setTimeout(refresh, 3000);
      } catch (e) {
        if (!canceled) {
          fail(e);
          timer = window.setTimeout(refresh, 12000);
        }
      }
    }
    timer = window.setTimeout(refresh, 2500);
    return () => {
      canceled = true;
      clearTimeout(timer);
    };
  }, [study?.basic?.state, sid, fail]);

  function switchView(index: number) {
    generation.current++;
    const k = sections[index].operators.find((item) => study?.analysis[item]?.rows.length);
    setMinimum(1);
    setView(index);
    setDirect(false);
    setPersonal(false);
    setWord('');
    setPart(k ? study?.analysis[k] : undefined);
    setOp(k || '');
  }

  function preview(strategy = 'fresh', browse = false, req?: ExploreAnalyzeRequest) {
    const platforms = req?.platforms;
    const online = library || (!!platforms && (platforms.length !== 1 || !platforms.includes('reddit')));
    if (req && req.sourceMode !== 'platforms' && req.sourceMode !== 'archive' && req.sourceMode !== 'project_content') {
      setError('请先切回按平台选择，或使用数据分析保留高级来源。');
      return;
    }
    const question = req ? [req.query.trim(), req.purpose?.trim()].filter(Boolean).join(' · ') : q;
    if (online && !sid && !rights?.multiSource) {
      setError('当前账号未开通已入库资料精读，请改选 Reddit 归档或前往方案中心升级。');
      return;
    }
    if (question.length > 600) {
      setError('研究主题与目标合计请控制在 600 字内。');
      return;
    }
    const scope = {
      sourceMode: online ? 'library' : 'archive',
      platforms: online ? platforms : undefined,
      projectId: (online && (req?.projectId || projectId)) || undefined,
      documentIds: online && !browse && selection.length ? selection : undefined,
      includeComments: req?.includeComments ?? comments,
      communities: subs.split(/[,， ]+/).filter(Boolean),
      fromUtc: req?.from || undefined,
      toExclusiveUtc: req?.to || (until ? new Date(Date.parse(until) + (sid ? 0 : 86400000)).toISOString() : undefined),
    };
    const split = (s: string) => s.split(/[,，]/).map((x) => x.trim()).filter(Boolean).slice(0, 8);
    const aliases = split(topic);
    const model = paid && !sid;
    const intent = {
      question,
      topic: sid ? topic : aliases[0],
      aliases: sid ? study?.manifest.aliases : aliases,
      excludeTerms: sid ? study?.manifest.excludeTerms : split(exclude),
      depth,
      strategy,
      objective: sid ? 'report' : objective,
      template: study?.manifest.template || section || undefined,
      modelPolicy: model ? 'approved' : 'off',
      maxTokens: model ? 1200000 : 0,
      maxMicroCny: model ? caps.modelLimit : undefined,
      scope: sid ? { ...study?.manifest.scope, toExclusiveUtc: scope.toExclusiveUtc || study?.manifest.scope.toExclusiveUtc } : scope,
      baseStudyId: sid || undefined,
    };
    if (browse) {
      action(async () => {
        const r = await api('materials', {
          ...intent,
          question: question.trim().length >= 2 ? question : '全部资料',
          depth: 'quick',
          modelPolicy: 'off',
          maxTokens: 0,
          maxMicroCny: undefined,
        });
        setOptions(r.items);
        setSelection([]);
        setPlan(undefined);
      });
      return;
    }
    action(async () => {
      const p = await api('plans', intent);
      setPlan({ ...p, intent, key: crypto.randomUUID() });
    });
  }

  function submit() {
    if (plan) {
      action(async () => {
        const x = await api('runs', { intent: plan.intent, planToken: plan.planToken }, plan.key);
        setPlan(undefined);
        go('/explore?view=atlas&run=' + x.runId);
      });
    }
  }

  function choose(k: string, overrides?: { min?: number; dir?: boolean; pers?: boolean; text?: string }) {
    const currentView = generation.current;
    const filters = {
      min_threads: overrides?.min ?? minimum,
      direct: overrides?.dir ?? direct,
      modes: (overrides?.pers ?? personal) ? ['亲测', '已行动'] : [],
      text: overrides?.text ?? word,
    };
    action(async () => {
      const d = await api('studies/' + sid + '/analysis/' + k, { filters });
      if (currentView !== generation.current) return;
      setOp(k);
      setPart(d);
    });
  }

  const resetFilters = () => {
    setMinimum(1);
    setDirect(false);
    setPersonal(false);
    setWord('');
    if (op) choose(op, { min: 1, dir: false, pers: false, text: '' });
  };

  const hasActiveFilters = minimum > 1 || direct || personal || Boolean(word.trim());
  const invalidate = () => {
    setPlan(undefined);
    setOptions(undefined);
    setSelection([]);
    setError('');
  };

  const applyMeaning = (choice: MeaningChoice | null) => {
    invalidate();
    if (!choice) return;
    if (choice.includeTerms?.length) setTopic(choice.includeTerms.slice(0, 6).join(', '));
    if (choice.excludeTerms?.length) setExclude(choice.excludeTerms.slice(0, 6).join(', '));
  };

  const lockedPlatforms =
    !data && !rights?.multiSource
      ? {
          web: '当前套餐精读仅开放 Reddit 归档，升级可解锁资讯入库精读',
          x: '当前套餐精读仅开放 Reddit 归档，升级可解锁 X 入库精读',
        }
      : undefined;

  // Dedicated Right-Hand Confirmation Drawer (P1: never buried at page bottom)
  const planDrawer = (
    <Drawer open={Boolean(plan)} onOpenChange={(next) => { if (!next) setPlan(undefined); }}>
      <DrawerContent side="right" className="w-[460px] max-w-[94vw] overflow-y-auto p-6">
        <DrawerTitle className="flex items-center gap-2 text-base font-bold">
          <FileChartColumn size={17} style={{ color: 'var(--ds-signal-strong)' }} />
          <span>确认研究范围与执行计划</span>
        </DrawerTitle>
        <DrawerDescription className="mt-1 mb-4 text-xs text-muted-foreground">
          {plan?.plan.intent} · {plan?.intent.strategy === 'reuse' ? '复用固定快照' : plan?.intent.strategy === 'extend' ? '追加新日期' : '新研究'} ·{' '}
          {plan?.plan.source === 'library' ? '资料版本' : '归档版本'} {plan?.plan.version?.slice(0, 10)}
        </DrawerDescription>

        {plan && (
          <div className="ax ax-drawer-body">
            <div className="rm-plan-head">
              <MethodIllustration index={plan.plan.depth === 'deep' ? 2 : 1} />
              <div>
                <h2 style={{ fontSize: 16, margin: 0 }}>{plan.plan.question}</h2>
              </div>
            </div>
            <div className="rm-plan-facts">
              <p>
                <BookOpen size={15} />
                对象：{plan.plan.terms?.join('、') || '授权后自动生成英文检索方案'}
              </p>
              <p>
                <CalendarClock size={15} />
                {plan.plan.start} 至 {plan.plan.end} · {plan.plan.comments ? '含评论' : '仅帖子'} ·{' '}
                {plan.plan.communities?.join(' / ') || '全部社区'}
              </p>
              {plan.plan.inventory && (
                <p>
                  <Database size={15} />
                  已授权候选：{plan.plan.inventory.map((r: Row) => r.platform + ' ' + r.count + (r.limited ? '（截断）' : '')).join(' / ')}
                </p>
              )}
              {plan.intent.strategy !== 'reuse' && (
                <p>
                  <Layers3 size={15} />
                  {plan.plan.source === 'library' ? '每平台候选上限' : '每月候选上限'} {plan.limits[0]} · 精读上限 {plan.limits[1]} 条 · 最多{' '}
                  {plan.intent.modelPolicy === 'approved' ? plan.limits[2] : 1} 轮
                </p>
              )}
            </div>
            {plan.intent.modelPolicy === 'approved' ? (
              <div className="ax-note">
                <b>DeepSeek Flash · 单题费用上限 ¥{plan.plan.maxMicroCny / 1e6}</b>
                <p>
                  本次将问题、{plan.plan.source === 'library' ? '已入库材料' : '归档'}短摘录（每条至多 710 字符，含标题与上下文）发送至 api.deepseek.com，按实际用量记账、超限自动中止。
                </p>
              </div>
            ) : (
              <p className="rm-no-cost">
                <ShieldCheck size={16} />
                本地执行 · ¥0 · 不向外部大模型发送原文
              </p>
            )}
            <div className="rm-actions" style={{ marginTop: 18 }}>
              <Button type="button" variant="outline" onClick={() => setPlan(undefined)}>
                返回调整
              </Button>
              <Button type="button" variant="brand" disabled={!caps.canWrite || busy} onClick={submit}>
                <FileChartColumn size={14} />
                {plan.intent.modelPolicy === 'approved'
                  ? '授权本次研究并开始'
                  : plan.intent.objective === 'analysis'
                    ? '确认并创建快照'
                    : '确认并生成报告'}
              </Button>
            </div>
          </div>
        )}
      </DrawerContent>
    </Drawer>
  );

  // Unified Right-Hand Evidence Drawer (P1: replaces native <dialog className="ax-dialog">)
  const evidenceDrawer = (
    <Drawer
      open={Boolean(page)}
      onOpenChange={(next) => {
        if (!next) {
          setPage(undefined);
          setEvidence(undefined);
        }
      }}
    >
      <DrawerContent side="right" className="w-[560px] max-w-[95vw] overflow-y-auto p-6">
        <DrawerTitle className="text-base font-bold">
          原声核对 · {page?.total ?? 0} 条发言{(page?.offset ?? 0) > 0 ? ' · 第 ' + ((page?.offset ?? 0) + 1) + ' 条起' : ''}
        </DrawerTitle>
        <DrawerDescription className="mt-1 mb-3 text-xs text-muted-foreground">
          {evidence
            ? `${pin && pin.evidenceId !== evidence.evidenceId ? '交叉对照共同发言 · ' : ''}${page?.predicate?.threads ?? 0} 个去重讨论串`
            : '事实原话与上下文溯源'}
        </DrawerDescription>

        {evidence && (
          <div className="ax-drawer-toolbar">
            {pin ? (
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => {
                  setPin(undefined);
                  setPage(undefined);
                }}
              >
                <PinOff size={13} />
                取消交叉对照
              </Button>
            ) : (
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => {
                  setPin({ ...evidence, label: evidence.label || names[op] });
                  setPage(undefined);
                }}
              >
                <Pin size={13} />
                固定为交叉对照基线
              </Button>
            )}
            {sid && evidence.evidenceId && (
              <ResearchAssetButton
                input={{
                  kind: 'evidence',
                  studyId: sid,
                  evidenceId: evidence.evidenceId,
                }}
              />
            )}
          </div>
        )}

        <div className="ax ax-drawer-passages">
          {page?.total === 0 && <p>没有共同发言。同一个讨论串的不同发言也会被排除。</p>}
          {page?.items?.map((x: Row, i: number) => (
            <Passage key={i} item={x} />
          ))}
        </div>

        {evidence && page && (page.offset > 0 || page.has_more) && (
          <div className="ax-row" style={{ marginTop: 14 }}>
            {page.offset > 0 && (
              <Button type="button" size="xs" variant="outline" onClick={() => open(evidence, Math.max(0, page.offset - 10))}>
                上一页
              </Button>
            )}
            {page.has_more && (
              <Button type="button" size="xs" variant="outline" onClick={() => open(evidence, page.offset + 10)}>
                下一页
              </Button>
            )}
          </div>
        )}
      </DrawerContent>
    </Drawer>
  );

  const modeControl: NonNullable<React.ComponentProps<typeof ExploreInsightsWorkspace>['researchEngine']>['mode'] = (
    platforms,
    pick,
    empty,
  ) => (
    <ResearchMethods
      value={mode}
      smart={!!caps.canWrite && !!rights?.studyWindows}
      deep={!!hasDeep && !!caps.canWrite}
      remaining={rights?.dailyDeep ? rights.dailyDeep - rights.usage.deep : -1}
      change={(key) => {
        if (key !== 'data' && caps.archiveAvailable && (!rights?.multiSource || (empty && platforms.length === 3 && !library))) {
          pick(['reddit']);
          setLibrary(false);
        }
        invalidate();
        setMode(key);
        setDepth(key === 'deep' ? 'deep' : rights?.studyWindows < 300 ? 'quick' : 'standard');
        setPaid(false);
      }}
    />
  );

  if (!sid && !run) {
    return (
      <>
        <ExploreInsightsWorkspace
          onNavigate={go}
          initialQuery={q}
          initialRequest={{
            query: q,
            purpose: params.get('focus') || undefined,
            sourceMode: 'platforms',
            platforms:
              (params.get('channels') || params.get('platform'))
                ?.split(',')
                .filter((p): p is 'web' | 'reddit' | 'x' => ['web', 'reddit', 'x'].includes(p)) ||
              (!data && !library ? ['reddit'] : undefined),
            includeComments: params.has('comments') ? comments : undefined,
            from: start || null,
            to: until ? new Date(Date.parse(until) + 86400000).toISOString() : null,
          }}
          researchEngine={{
            active: !data,
            busy,
            lockedPlatforms,
            applyMeaning,
            invalidate,
            mode: modeControl,
            updateDraft: setQ,
            submit: (req) => {
              setQ(req.query);
              preview('fresh', false, req);
            },
            options: (req, platforms, pick) => {
              const online = library || platforms.length !== 1 || !platforms.includes('reddit');
              return (
                <div className="rm-settings" onChange={() => setPlan(undefined)}>
                  <div className="rm-option">
                    <b>
                      <Database size={15} />
                      资料范围
                    </b>
                    <div>
                      <label>
                        <input
                          type="radio"
                          name="scope"
                          checked={!online}
                          disabled={!caps.archiveAvailable}
                          onChange={() => {
                            invalidate();
                            setLibrary(false);
                            pick(['reddit']);
                          }}
                        />
                        Reddit 归档
                      </label>
                      <label>
                        <input
                          type="radio"
                          name="scope"
                          checked={online}
                          disabled={!rights?.multiSource}
                          onChange={() => {
                            invalidate();
                            setLibrary(true);
                          }}
                        />
                        已入库资料
                      </label>
                      {online && (
                        <>
                          <label className="rm-project">
                            <FolderOpen size={14} />
                            <select
                              aria-label="限定项目"
                              value={projectId}
                              onChange={(e) => {
                                setProject(e.target.value);
                                invalidate();
                              }}
                            >
                              <option value="">全部有权访问的资料</option>
                              {projects.data?.projects.map((p) => (
                                <option value={p.id} key={p.id}>
                                  {p.name}
                                </option>
                              ))}
                            </select>
                          </label>
                          <button type="button" disabled={!platforms.length || busy || !rights?.multiSource} onClick={() => preview('fresh', true, req)}>
                            选择材料{selection.length ? ' · ' + selection.length : ''}
                          </button>
                        </>
                      )}
                      <small>{online ? '仅使用上方所选平台的已入库材料' : '仅 Reddit · ' + caps.months?.[0] + ' 至 ' + caps.months?.at(-1)}</small>
                    </div>
                  </div>
                  {online && options && (
                    <div className="ax-pick">
                      <small>每个平台最多预览 30 项，勾选后仅精读所选材料。未勾选时按对象词检索。</small>
                      {options.length === 0 && <p>当前范围内暂无匹配材料。</p>}
                      {options.map((row) => (
                        <label key={row.id}>
                          <input
                            type="checkbox"
                            checked={selection.includes(row.id)}
                            onChange={() =>
                              setSelection(selection.includes(row.id) ? selection.filter((x) => x !== row.id) : [...selection, row.id])
                            }
                          />{' '}
                          {row.platform} · {row.date} · {row.title}
                        </label>
                      ))}
                    </div>
                  )}
                  <div className="rm-option">
                    <b>
                      <BookOpen size={15} />
                      精读
                    </b>
                    <div>
                      {mode === 'smart' && (
                        <>
                          <label>
                            <input type="radio" name="size" checked={depth === 'quick'} onChange={() => setDepth('quick')} />
                            快速 · 80 条
                          </label>
                          <label>
                            <input
                              type="radio"
                              name="size"
                              checked={depth === 'standard'}
                              disabled={rights?.studyWindows < 300}
                              onChange={() => setDepth('standard')}
                            />
                            标准 · 300 条
                          </label>
                        </>
                      )}
                      {mode === 'deep' && <span>最多 1,350 条</span>}
                      <label>
                        <input type="radio" name="provider" checked={!paid} onChange={() => setPaid(false)} />
                        本地检索
                      </label>
                      <label>
                        <input type="radio" name="provider" disabled={!caps.modelEnabled} checked={paid} onChange={() => setPaid(true)} />
                        智能抽取
                      </label>
                      <small>
                        {caps.modelEnabled
                          ? paid
                            ? '单题上限 ¥' + caps.modelLimit / 1e6
                            : '不外发资料'
                          : !rights?.dailySmart
                            ? '当前套餐未授权智能抽取'
                            : caps.providerAvailable
                              ? '本期额度不足'
                              : '模型服务未启用'}
                      </small>
                    </div>
                  </div>
                  <div className="rm-option">
                    <b>
                      <FileChartColumn size={15} />
                      交付
                    </b>
                    <div>
                      <label>
                        <input type="radio" name="objective" checked={objective === 'analysis'} onChange={() => setObjective('analysis')} />
                        仅保存研究
                      </label>
                      <label>
                        <input type="radio" name="objective" checked={objective === 'report'} onChange={() => setObjective('report')} />
                        同时生成报告
                      </label>
                      {objective === 'report' && (
                        <label>
                          报告分类
                          <select aria-label="报告分类" value={section} onChange={(e) => setSection(e.target.value)}>
                            <option value="">自动识别</option>
                            <option value="commerce">电商选品</option>
                            <option value="industry">行业调研</option>
                            <option value="social">舆情观察</option>
                            <option value="custom">自定义</option>
                          </select>
                        </label>
                      )}
                    </div>
                  </div>
                  <details>
                    <summary>
                      <SlidersHorizontal size={14} />
                      对象词、排除词与社区
                    </summary>
                    <div className="rm-fields">
                      <label>
                        {online ? '对象词或别名' : '英文对象或别名'}
                        <input value={topic} placeholder="多个词组用逗号分隔" onChange={(e) => setTopic(e.target.value)} />
                      </label>
                      <label>
                        排除词
                        <input value={exclude} placeholder="可选，逗号分隔" onChange={(e) => setExclude(e.target.value)} />
                      </label>
                      <label>
                        社区
                        <input placeholder="默认全部" value={subs} onChange={(e) => setSubs(e.target.value)} />
                      </label>
                    </div>
                  </details>
                  <small>
                    {rights?.tier?.toUpperCase()} · 运行中 {rights?.usage.active}/{rights?.parallelStudies} ·{' '}
                    {paid ? '确认计划后才会发送摘录并计费' : '本地执行，不外发。可在上方词义选择或此处补充' + (online ? '对象词。' : '英文对象词。')}
                  </small>
                </div>
              );
            },
            bottom: (
              <>
                {error && (
                  <div className="ax ax-embedded">
                    <p role="alert" className="ax-note" ref={(el) => el?.scrollIntoView({ block: 'nearest' })}>
                      {error}
                    </p>
                  </div>
                )}
                {tasks.length > 0 && (
                  <section className="rm-recent">
                    <div>
                      <Layers3 size={16} />
                      <strong>研究与报告任务</strong>
                    </div>
                    {tasks.map((r) => (
                      <button onClick={() => go('/reports/runs/' + r.id)} key={r.id}>
                        <span>{r.title}</span>
                        <small>{r.stageLabel || r.state}</small>
                        <ChevronRight size={16} />
                      </button>
                    ))}
                  </section>
                )}
                {items.length > 0 && (
                  <StudyTrail
                    items={items.slice(0, historySize) as React.ComponentProps<typeof StudyTrail>['items']}
                    more={items.length > historySize ? () => setHistorySize(historySize + 8) : undefined}
                    open={(id, isData) => go(isData ? '/explore?studyId=' + encodeURIComponent(id) : goId(id))}
                  />
                )}
              </>
            ),
          }}
        />
        {planDrawer}
      </>
    );
  }

  if (!study) {
    return (
      <>
        <div className="ax ds-page rm-progress">
          <div className="ax-grid">
            <main>
              {error && (
                <p role="alert" className="ax-note">
                  {error}
                </p>
              )}
              {!run && !error && <section role="status">正在读取研究与证据…</section>}
              {run && (
                <section aria-live="polite">
                  <div className="rm-plan-head">
                    <MethodIllustration index={1} />
                    <div>
                      <small>研究任务{status?.title ? ' · ' + status.title : ''}</small>
                      <h1>{status?.stageLabel || '正在恢复进度'}</h1>
                    </div>
                  </div>
                  <ResearchSteps percent={status?.stepProgress?.percent} />
                  <progress aria-label="研究进度" max={100} value={status?.stepProgress?.percent} />
                  <div className="ax-row">
                    {status?.stepProgress?.studyId && (
                      <Button type="button" size="sm" variant="brand" onClick={() => go(goId(status.stepProgress.studyId))}>
                        打开已保存的快照
                      </Button>
                    )}
                    <Button type="button" size="sm" variant="outline" onClick={() => go('/reports/runs/' + run)}>
                      管理任务
                    </Button>
                  </div>
                  <p>{status?.errorMessage || '可离开此页面，返回任务链接继续查看。'}</p>
                </section>
              )}
            </main>
          </div>
        </div>
        {planDrawer}
      </>
    );
  }

  const edit = () => {
    const m = study.manifest;
    const query = new URLSearchParams({
      view: 'atlas',
      mode: 'smart',
      q: m.question,
      topic: m.topic,
      channels: m.scope?.platforms?.join(',') || 'reddit',
      source: m.source === 'library' ? 'library' : 'archive',
      from: m.start,
      to: m.end,
      comments: String(!!m.comments),
      subs: m.communities?.join(',') || '',
    });
    if (m.scope?.projectId) query.set('workspace', m.scope.projectId);
    go('/explore?' + query);
  };

  const compute = () =>
    action(async () => {
      const basic = await api('studies/' + sid + '/basic', study.basic.state === 'running' ? undefined : {});
      setStudy({ ...study, basic });
    });

  const running = study.basic?.state === 'running' || busy;

  return (
    <ResearchWorkbench
      compute={caps.canWrite && !busy && ['idle', 'expired'].includes(study.basic?.state) ? compute : undefined}
      id={sid}
      linked={study.basic?.studyId}
      go={go}
      view={view}
      change={switchView}
      edit={edit}
      ask={() => go('/assistant?' + new URLSearchParams({ path: goId(sid) }))}
      report={() => (current?.report ? go('/reports/' + current.report) : preview('reuse'))}
      reportLabel={current?.report ? '阅读报告' : '生成报告'}
      save={
        caps.canWrite && !busy && !current?.linked
          ? () =>
              action(async () => {
                const p = await api('studies/' + sid + '/project', {});
                go('/projects?view=overview&projectId=' + p.projectId);
              })
          : undefined
      }
      pending={
        <div className="ax ax-embedded">
          <div className="ax-grid">
            <main>
              <section className="rm-compute" role="status">
                <MethodIllustration index={0} />
                <div>
                  <h2>{running ? '正在统计精读样本' : study.basic?.state === 'failed' ? '统计未完成' : '精读样本统计'}</h2>
                  <p>使用本次精读的 {qual.evidence} 条原文片段，去重后计算 14 类统计面板。仅在本地处理。</p>
                  {running ? (
                    <progress aria-label="正在统计" />
                  ) : caps.canWrite ? (
                    <Button type="button" size="sm" variant="brand" onClick={compute}>
                      {study.basic?.state === 'failed' ? '重试统计' : '计算统计面板'}
                    </Button>
                  ) : (
                    <small>当前为只读模式</small>
                  )}
                </div>
              </section>
              {error && <p role="alert">{error}</p>}
            </main>
          </div>
        </div>
      }
    >
      <div className="ax ax-embedded ax-reading">
        <div className="ax-grid">
          <main>
            {notice && (
              <p role="status" className="ax-status">
                <CheckCircle2 size={15} />
                <span>{notice}</span>
              </p>
            )}
            {error && (
              <p role="alert" className="ax-note">
                {error}
              </p>
            )}

            <section>
              <small>
                {study.manifest.start} — {study.manifest.end} / {({ quick: '快速', standard: '标准', deep: '深入' } as Row)[study.manifest.depth]} /{' '}
                {study.disposition === 'approved' ? '自动研究稿' : '部分结果 · 待复核'}
              </small>
              {study.manifest.inventory && (
                <small>入库候选 · {study.manifest.inventory.map((r: Row) => r.platform + ' ' + r.count).join(' / ')}</small>
              )}
              <h1>{view === 0 ? report.headline : sectionView.question}</h1>
              {(view !== 0 || report.headline !== study.manifest.question) && <p>{study.manifest.question}</p>}
              {view === 0 && <StudyMeasures quality={qual} coverage={report.findings.length} />}
              {view === 0 && (
                <>
                  <p className="ax-lead">{report.summary}</p>
                  {!qual.retained && <p>{report.next}</p>}
                  {study.review?.notes?.length > 0 && (
                    <div className="ax-note">
                      <b>审阅提示：</b>
                      {study.review.notes.join(' · ')}
                    </div>
                  )}
                  {study.relations?.length > 0 && (
                    <div className="ax-row ax-relations">
                      {study.relations.map((r: Row) => (
                        <Button type="button" size="xs" variant="outline" key={r.role} onClick={() => open(r.point)}>
                          {r.role} · {r.point.total} 条发言 ↗
                        </Button>
                      ))}
                    </div>
                  )}
                  <div className="ax-row rm-tools">
                    <Button type="button" size="xs" variant="outline" disabled={!caps.canWrite || busy} onClick={() => preview('reuse')}>
                      <RefreshCw size={13} />
                      {t('Reuse snapshot', '复用快照成文')}
                    </Button>
                    <Button type="button" size="xs" variant="outline" onClick={() => window.print()}>
                      <Printer size={13} />
                      打印研究稿
                    </Button>
                    {study.parent && (
                      <Button type="button" size="xs" variant="ghost" onClick={() => go(goId(study.parent))}>
                        查看父研究
                      </Button>
                    )}
                  </div>
                  <details>
                    <summary>
                      <CalendarClock size={15} />
                      {t('Weekly updates', '周计划与增量更新')}
                    </summary>
                    <p>
                      {scheduleMode === 'snapshot'
                        ? '按当前快照重新成文，不追加样本。'
                        : '仅检索同版本归档中未覆盖的日期，没有新增日期时跳过。'}{' '}
                      草稿默认暂停，不调用模型或发邮件。
                    </p>
                    {scheduleMode === 'snapshot' && study.disposition !== 'approved' && <small>当前快照需要复核，暂不能安排重复成文。</small>}
                    {caps.canSchedule ? (
                      <div className="ax-row">
                        <select
                          className="wb-select"
                          aria-label="周计划更新方式"
                          value={scheduleMode}
                          onChange={(e) => scheduleAs(e.target.value)}
                        >
                          <option value="snapshot">固定快照成文</option>
                          <option value="incremental" disabled={study.manifest.source === 'library'}>
                            追加新日期 · 本地
                          </option>
                        </select>
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          disabled={
                            caps.canSchedule !== true ||
                            !caps.canWrite ||
                            busy ||
                            (scheduleMode === 'snapshot' && study.disposition !== 'approved')
                          }
                          onClick={() =>
                            action(async () => {
                              const result = await liveFetch<Row>('/reports/schedules', {
                                method: 'POST',
                                body: JSON.stringify({
                                  name: (scheduleMode === 'snapshot' ? '复核 · ' : '增量 · ') + study.manifest.question.slice(0, 110),
                                  template: study.manifest.template || 'commerce',
                                  cadence: 'weekly',
                                  enabled: false,
                                  config: {
                                    kind: 'report',
                                    atlasMode: scheduleMode,
                                    topic: study.manifest.topic,
                                    primarySource: 'explore_study',
                                    reuseStudyId: sid,
                                    skipLlm: true,
                                  },
                                }),
                              });
                              setNotice('已保存未启用的周计划「' + result.schedule.name + '」，可前往自动化中心启用管理。');
                            })
                          }
                        >
                          保存周计划草稿
                        </Button>
                      </div>
                    ) : (
                      <small>当前部署未启用周计划。</small>
                    )}
                  </details>

                  <details>
                    <summary>
                      <ShieldCheck size={15} />
                      方法、用量与增量研究
                    </summary>
                    <p>{study.plan.terms.join(' · ')}</p>
                    <p>{study.plan.required}</p>
                    <p>
                      请求 {study.usage.calls} 次 · {study.usage.tokens || 0} tokens · 按账本估算 ¥
                      {(Number(study.usage.micro_cny) / 1e6).toFixed(4)}
                    </p>
                    {qual.delta && (
                      <p>
                        新增 {qual.delta.added} · 沿用 {qual.delta.same} · 移除 {qual.delta.removed}
                      </p>
                    )}
                    {study.coverage.map((c: Row) => (
                      <p key={c.round}>
                        第 {c.round} 轮 · 选取 {c.selected} · {c.facts} 条候选事实 {c.stop}
                      </p>
                    ))}
                    {study.manifest.source === 'library' ? (
                      <p>资料库使用固定样本，请重新检索以获取更新。</p>
                    ) : caps.months?.length && new Date(Date.parse(study.manifest.end) + 86400000).toISOString().slice(0, 7) > caps.months.at(-1) ? (
                      <p>已覆盖当前归档末尾，等待下一期数据。</p>
                    ) : (
                      <div className="ax-row">
                        <span>扩展至（不含）</span>
                        <input
                          className="wb-input"
                          type="date"
                          value={until}
                          onChange={(e) => {
                            setUntil(e.target.value);
                            setPlan(undefined);
                          }}
                        />
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          disabled={!caps.canWrite || busy || !until || until <= study.manifest.end}
                          onClick={() => preview('extend')}
                        >
                          增量检索 · 本地
                        </Button>
                      </div>
                    )}
                  </details>
                </>
              )}
              {view === 6 && <SourceReview study={study} months={study.manifest.source === 'library' ? [] : caps.months || []} inspect={inspect} />}
            </section>

            {view === 0 &&
              report.findings.map((f: Row, i: number) => (
                <section className="ax-finding" key={i}>
                  <small>
                    {String(i + 1).padStart(2, '0')} / {f.section} · {f.threads} 串
                  </small>
                  <h2>{f.title}</h2>
                  {f.modes && (
                    <small>
                      {qual.pending ? '示例按讨论串列举' : '支持材料按事实计'} ·{' '}
                      {Object.entries(f.modes)
                        .map(([label, n]) => label + ' ' + n)
                        .join(' · ')}
                    </small>
                  )}
                  <p>{f.why}</p>
                  {f.boundary && <p className="ax-note">{f.boundary}</p>}
                  {(f.action || f.test) && (
                    <div className="ax-verify">
                      {f.action && (
                        <div>
                          <small>{qual.pending ? '核查任务' : '业务建议'}</small>
                          <p>{f.action}</p>
                        </div>
                      )}
                      {f.test && (
                        <div>
                          <small>验证方法</small>
                          <p>{f.test}</p>
                        </div>
                      )}
                    </div>
                  )}
                  <div className="ax-row">
                    {[...f.support, ...f.against].map((k: string, j: number) => (
                      <Button key={k} type="button" size="xs" variant="outline" onClick={() => inspect(k)}>
                        {f.support.includes(k) ? (qual.pending ? '例句' : '支持') : '反例'} {j + 1} ↗
                      </Button>
                    ))}
                  </div>
                </section>
              ))}

            {qual.retained > 0 && (op || !qual.pending) ? (
              <section id="ax-panel">
                <h2>精读证据 · {names[op] || '请选择分析维度'}</h2>
                <ResearchViews
                  items={Object.entries(names)
                    .filter(([k]) => (sectionView.operators.includes(k) && (!qual.pending || study.analysis[k]?.rows.length)) || k === op)
                    .map(([k, label]) => [k, label, !!study.analysis[k]])}
                  current={op}
                  disabled={busy}
                  change={(k) => choose(k)}
                />
                <form
                  className="ax-row rm-filter"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (op) choose(op);
                  }}
                >
                  <label>
                    最少讨论串
                    <select className="wb-select" value={minimum} onChange={(e) => setMinimum(Number(e.target.value))}>
                      {[1, 2, 3, 5, 10].map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </label>
                  <input
                    className="wb-input"
                    aria-label="限定对象或场景"
                    placeholder="限定对象或场景（回车筛选）"
                    value={word}
                    onChange={(e) => setWord(e.target.value)}
                  />
                  <label>
                    <input type="checkbox" checked={direct} onChange={(e) => setDirect(e.target.checked)} /> 直接匹配
                  </label>
                  <label>
                    <input type="checkbox" checked={personal} onChange={(e) => setPersonal(e.target.checked)} /> 亲历或已行动
                  </label>
                  <div style={{ display: 'inline-flex', gap: 6, marginLeft: 'auto' }}>
                    {hasActiveFilters && (
                      <Button type="button" size="xs" variant="ghost" disabled={busy} onClick={resetFilters}>
                        <RotateCcw size={13} />
                        重置
                      </Button>
                    )}
                    <Button type="submit" size="xs" variant="outline" disabled={busy || !op}>
                      <SlidersHorizontal size={13} />
                      应用筛选
                    </Button>
                  </div>
                </form>

                {hasActiveFilters && (
                  <div className="ax-filter-chips" aria-label="已生效筛选条件">
                    {minimum > 1 && <span>最少 ≥ {minimum} 串</span>}
                    {word.trim() && <span>限定词：{word.trim()}</span>}
                    {direct && <span>仅直接匹配</span>}
                    {personal && <span>仅亲历/已行动</span>}
                  </div>
                )}

                {busy && <p role="status">正在读取已保存的材料…</p>}
                {part && (
                  <Visualization
                    key={op + JSON.stringify(part.filters)}
                    part={part}
                    studyTitle={study.manifest.question}
                    pin={pin}
                    onClearPin={() => setPin(undefined)}
                    open={open}
                  />
                )}
              </section>
            ) : (
              view !== 0 &&
              view !== 6 && <p className="ax-note">当前精读样本缺少这一视角所需的结构化事实，可查阅 14 维统计面板或原声。缺少信息不等于没有需求。</p>
            )}

            {view === 0 && report.next && qual.retained > 0 && (
              <section>
                <small>下一步验证</small>
                <h2>{report.next}</h2>
              </section>
            )}
          </main>
        </div>
        {planDrawer}
        {evidenceDrawer}
      </div>
    </ResearchWorkbench>
  );
}
