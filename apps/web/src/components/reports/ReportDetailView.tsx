import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { chapterGroups, evidenceContexts, readingBrief, readingPurpose, repeatsDecision, sameObservations, shouldCollapse } from '../../../../../packages/contracts/src/report-reading';
import { ReportBrief, EvidenceLinks, EvidencePassages, type InspectEvidence } from './ReportBrief';
import './reader.css';
import { evidenceExcerpt, evidenceSource, reportCoverageLine } from '../../../../../packages/contracts/src/report-presentation';
import { Dialog, DialogContent, DialogTitle } from '../ui/dialog';
import { formatReportWindow, summarizeReportScopes } from '../../../../../packages/contracts/src/reports';
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  ExternalLink,
  FolderKanban,
  ListTree,
  Printer,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import {
  reportsApi,
  useReportDetailQuery,
  useReportRunActionMutation,
  type ReportEvidenceItem,
  type ReportChartSpec,
} from '../../api/reports';
import { formatApiError } from '../../api/hooks';
import { safeHttpUrl } from '../../lib/sourceLabels';
import { ReportChartRenderer } from './ReportChartRenderer';
import { ExploreEvidenceModal } from '../explore/ExploreEvidenceModal';
import './evidence-breakdown.css';

function EvidenceBreakdown({items, open}: {items: ReportEvidenceItem[]; open: InspectEvidence}) {
  const sources = new Map<string, string[]>();
  for (const item of items) {
    const label = evidenceSource(item) || '来源未标注';
    const ids = sources.get(label) ?? [];
    ids.push(item.id);
    sources.set(label, ids);
  }
  if (sources.size < 2) return null;
  const ranked = [...sources.entries()].sort((a,b)=>b[1].length-a[1].length);
  const visible = ranked.length > 6
    ? [...ranked.slice(0,5), [`其余 ${ranked.length-5} 个来源`,ranked.slice(5).flatMap(([,ids])=>ids)] as const]
    : ranked;
  return <details className="rw-split">
    <summary>原文快照分布 · {sources.size} 个来源或社区</summary>
    <p>按保存的快照条数分组，同一讨论可能有多条引用。点击来源核查原文。此处占比仅描述引用构成。</p>
    {visible.map(([label,ids],i)=><button key={i} type="button" onClick={()=>open(ids, label+' · 引用快照')}>
      <span title={label}>{label}</span>
      <svg width="100%" height="10" aria-hidden="true">
        <rect width="100%" height="10" rx="3" fill="currentColor" opacity=".08"/>
        <rect width={100*ids.length/items.length+'%'} height="10" rx="3" fill="currentColor"/>
      </svg>
      <b>{ids.length} 条</b>
      <span>{(100*ids.length/items.length).toFixed(1)}%</span>
    </button>)}
  </details>
}

const KIND_LABELS: Record<string, { label: string; color: string; bg: string }> = {
  observation: { label: '观察事实', color: '#0f766e', bg: '#f0fdfa' },
  interpretation: { label: '分析解读', color: '#2563eb', bg: '#eff6ff' },
  hypothesis: { label: '待验证假设', color: '#b45309', bg: '#fffbeb' },
  recommendation: { label: '业务建议', color: '#7c3aed', bg: '#f5f3ff' },
};

const TEMPLATE_LABELS: Record<string, string> = {
  industry: '行业情报简报',
  commerce: '电商市场研究',
  social: '社媒舆情洞察',
  custom: '自定义研究报告',
};

function splitReadableParagraphs(text: string): string[] {
  const cleaned = text.trim();
  if (!cleaned) return [];
  const explicit = cleaned.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  if (explicit.length > 1) return explicit;
  if (cleaned.length <= 180) return [cleaned];
  const sentences = cleaned.split(/(?<=[。！？!?])\s*/).filter(Boolean);
  if (sentences.length <= 2) return [cleaned];
  const chunks: string[] = [];
  let buf = '';
  for (const s of sentences) {
    if (buf && buf.length + s.length > 165) {
      chunks.push(buf);
      buf = s;
    } else {
      buf += s;
    }
  }
  if (buf) chunks.push(buf);
  return chunks;
}

export function ReportDetailView({
  reportId,
  onNavigate,
}: {
  reportId: string;
  onNavigate: (path: string) => void;
}) {
  return <Reader key={reportId} reportId={reportId} onNavigate={onNavigate} />;
}

function Reader({reportId,onNavigate}: {reportId:string; onNavigate:(path:string)=>void}) {
  const detailQuery = useReportDetailQuery(reportId);
  const runActionMut = useReportRunActionMutation();
  const [drawerState, setDrawerState] = useState<{ title: string; items: ReportEvidenceItem[]; refs?: string[]; sectionId?: string } | null>(null);
  const [pointEvidence, setPointEvidence] = useState<NonNullable<NonNullable<ReportChartSpec['pointEvidence']>[number]> | null>(null);
  const [drawerSearch, setDrawerSearch] = useState('');
  const [regenNotice, setRegenNotice] = useState<string | null>(null);
  const [kindFilter, setKindFilter] = useState<'all' | 'observation' | 'interpretation' | 'hypothesis' | 'recommendation'>('all');
  const [findingQuery, setFindingQuery] = useState('');
  const [copyFallback, setCopyFallback] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [tocOpen, setTocOpen] = useState(() => (typeof window === 'undefined' ? true : window.innerWidth >= 960));

  const report = detailQuery.data?.report;
  const [fold, setFold] = useState<Record<string,boolean>>(() =>
    location.hash.startsWith("#report-sec-") ? {[location.hash.slice("#report-sec-".length)]:false} : {});
  const [printing, setPrinting] = useState(false);
  const [dark,setDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches);
  const drawerTrigger = useRef<HTMLElement | null>(null);
  const [activeSection, setActive] = useState(() => location.hash.slice('#report-sec-'.length));
  useEffect(() => {
    const narrow = window.matchMedia('(max-width: 959px)');
    const resize = () => setTocOpen(!narrow.matches);
    const before = () => setPrinting(true);
    const after = () => setPrinting(false);
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    narrow.addEventListener('change', resize);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
      narrow.removeEventListener('change', resize);
    };
  }, []);
  const jump = useCallback((id: string) => {
    if (window.innerWidth < 960) setTocOpen(false);
    setKindFilter('all');
    setFindingQuery('');
    setActive(id);
    setFold(prev => ({...prev,[id]:false}));
    history.replaceState(history.state, "", "#report-sec-" + id);
    requestAnimationFrame(() => {
      const target = document.getElementById('report-sec-' + id);
      target?.focus({preventScroll:true});
      target?.scrollIntoView({block:'start'});
    });
  },[]);
  const loaded = Boolean(report);
  useEffect(() => {
    if (!loaded) return;
    const followAnchor = () => {
      if (location.hash.startsWith("#report-sec-") && document.getElementById(location.hash.slice(1))) {
        jump(location.hash.slice("#report-sec-".length));
      }
    };
    const frame = requestAnimationFrame(followAnchor);
    window.addEventListener("hashchange",followAnchor);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("hashchange",followAnchor);
    };
  },[loaded,jump]);
  const evidenceMap = useMemo(
    () => new Map((report?.evidence ?? []).map((e) => [e.id, e])),
    [report?.evidence],
  );
  useEffect(() => {
    const follow = () => {
      const id = new URLSearchParams(location.hash.slice(1)).get('evidence');
      const item = id && evidenceMap.get(id);
      if (!item) return;
      setDrawerSearch('');
      setPointEvidence(null);
      setDrawerState({title: '引用快照 · '+id, items: [item]});
    };
    const frame = requestAnimationFrame(follow);
    window.addEventListener('hashchange',follow);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('hashchange',follow);
    };
  },[evidenceMap]);

  const openEvidence: InspectEvidence = (ids, title, refs, sectionId) => {
    drawerTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const items = ids.map((id) => evidenceMap.get(id)).filter((x): x is ReportEvidenceItem => Boolean(x));
    setDrawerSearch('');
    setPointEvidence(null);
    setDrawerState({ title, items, refs, sectionId });
  };

  const filteredDrawerItems = useMemo(() => {
    if (!drawerState) return [];
    const q = drawerSearch.trim().toLowerCase();
    if (!q) return drawerState.items;
    return drawerState.items.filter((ev) =>
      `${ev.id} ${ev.title} ${ev.excerpt} ${ev.community ?? ''} ${ev.sourceLabel} ${ev.documentId} ${evidenceContexts(ev.uses, drawerState.refs, drawerState.sectionId).map(row => [row.title,row.reason,row.passage].join(' ')).join(' ')}`.toLowerCase().includes(q),
    );
  }, [drawerSearch, drawerState]);

  const totalFindingsCount = useMemo(
    () => (report?.sections ?? []).reduce((sum, s) => sum + (s.narrative?.findings?.length ?? 0), 0),
    [report?.sections],
  );

  const matchedFindingsCount = useMemo(() => {
    const q = findingQuery.trim().toLowerCase();
    return (report?.sections ?? []).reduce(
      (sum, s) =>
        sum +
        (s.narrative?.findings ?? []).filter(
          (f) =>
            (kindFilter === 'all' || f.kind === kindFilter) &&
            (!q || `${f.title} ${f.text}`.toLowerCase().includes(q)),
        ).length,
      0,
    );
  }, [findingQuery, kindFilter, report?.sections]);

  if (detailQuery.isPending) {
    return (
      <div className="ds-page">
        <div className="ds-card" style={{ padding: 32, textAlign: 'center', color: 'var(--muted)' }}>
          正在加载研究报告快照…
        </div>
      </div>
    );
  }

  if (detailQuery.isError || !report) {
    return (
      <div className="ds-page">
        <div className="ds-card" style={{ padding: 24, display: 'grid', gap: 12 }}>
          <div className="wb-alert wb-alert--error">
            {detailQuery.isError ? formatApiError(detailQuery.error) : '无法打开该报告（可能已被删除或数据源访问权限已变更）。'}
          </div>
          <div>
            <button type="button" className="ds-btn ds-btn--ghost" onClick={() => onNavigate('/reports?view=list')}>
              返回我的报告
            </button>
          </div>
        </div>
      </div>
    );
  }

  const provenance = report.provenance as {
    model?: string | null;
    usage?: { totalTokens?: number; callCount?: number; requestIds?: string[]; hasUnknownUsage?: boolean };
  };
  const brief = readingBrief(report);
  const {en} = brief;
  const t = (zh:string, english:string) => en ? english : zh;
  const showBrief = brief.notes.length > 0 && !findingQuery.trim() && kindFilter === 'all';
  const purpose = readingPurpose(report.provenance,report.title);
  const coverage = summarizeReportScopes(report.scopes);
  const coverageLine = reportCoverageLine(report.scopes) || report.subtitle;
  const copyText = [report.title, purpose, coverageLine, '', brief.executive?.narrative?.summary || report.summary,
    ...brief.notes.flatMap(note=>note.next ? [note.next] : [])].join('\n');
  const studyId = report.scopes.find((scope) => scope.rootStudyId)?.rootStudyId ?? report.scopes[0]?.studyId;

  const handleCopySummary = async () => {
    try {
      await navigator.clipboard.writeText(copyText);
      setCopyFallback(false);
      setCopiedSummary(true);
      window.setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      setCopyFallback(true);
    }
  };

  return (
    <div className="ds-page rw-reader" data-reading-dark={dark || undefined} id="report-top" tabIndex={-1} style={{ display: 'grid', gap: 16 }}>
      {/* Top Action Bar */}
      <div
        className="ds-card rw-reader-actions"
        style={{
          padding: '10px 14px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="ds-btn ds-btn--ghost" onClick={() => onNavigate('/reports?view=list')}>
            <ArrowLeft size={13} />
            <span>返回我的报告</span>
          </button>
          <button type="button" className="ds-btn ds-btn--ghost" aria-controls="report-toc" aria-expanded={tocOpen} onClick={() => setTocOpen(v => !v)}>
            <ListTree size={14} />{tocOpen ? '收起目录' : '展开目录'}
          </button>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {report.projectId && (
            <button
              type="button"
              className="ds-btn ds-btn--ghost"
              onClick={() => onNavigate(`/projects?view=summary&projectId=${encodeURIComponent(report.projectId!)}`)}
            >
              <FolderKanban size={13} />
              <span>继续研究</span>
            </button>
          )}
          {studyId && (
            <button
              type="button"
              className="ds-btn ds-btn--ghost"
              onClick={() =>
                onNavigate(
                  `/explore?studyId=${encodeURIComponent(studyId)}${report.projectId ? `&projectId=${encodeURIComponent(report.projectId)}` : ''}`,
                )
              }
            >
              <Search size={13} />
              <span>回到探索结果</span>
            </button>
          )}
          <button type="button" className="ds-btn ds-btn--ghost" onClick={() => void handleCopySummary()}>
            {copiedSummary ? <Check size={13} /> : <Copy size={13} />}
            <span>{copiedSummary ? '已复制摘要' : '复制摘要'}</span>
          </button>
          <button type="button" className="ds-btn ds-btn--ghost" onClick={() => window.print()}>
            <Printer size={13} />
            <span>打印</span>
          </button>
          <a className="ds-btn" href={reportsApi.exportUrl(report.id)} download style={{ textDecoration: 'none' }}>
            <Download size={13} />
            <span>导出交互 HTML</span>
          </a>
        </div>
      </div>

      {copyFallback && <div className="wb-alert" role="status">
        浏览器无法访问剪贴板。请选中以下摘要复制。
        <textarea readOnly aria-label="可复制的报告摘要" value={copyText} onFocus={e => e.target.select()} className="wb-input" rows={5} />
        <button type="button" className="ds-btn ds-btn--ghost" onClick={() => setCopyFallback(false)}>收起摘要</button>
      </div>}
      {regenNotice && <div className="wb-alert wb-alert--success">{regenNotice}</div>}

      {/* Main Layout: Sticky TOC + Editorial Research Document */}
      <div className={tocOpen ? 'rw-reader-grid' : 'rw-reader-grid is-wide'}>
        <aside id="report-toc" hidden={!tocOpen} className="ds-card rw-reader-toc">
          <strong className="rw-reader-overline">报告目录</strong>
          <nav aria-label="报告目录" style={{ display: 'grid', gap: 3 }}>
            {report.sections.map((sec, idx) => (
              <a
                key={sec.id}
                href={`#report-sec-${sec.id}`}
                  aria-current={sec.id === activeSection ? "location" : undefined}
                onClick={event => {
                  event.preventDefault();
                    jump(sec.id);
                }}
                style={{
                  display: 'flex',
                  gap: 8,
                  padding: '6px 8px',
                  borderRadius: 6,
                  fontSize: 12.5,
                  color: 'var(--ink)',
                  textDecoration: 'none',
                }}
              >
                <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--wb-purple-deep)', fontWeight: 700 }}>
                  {String(idx + 1).padStart(2, '0')}
                </span>
                <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{sec.title}</span>
              </a>
            ))}
          </nav>
              <div style={{ borderTop: '1px solid var(--line)', marginTop: 12, paddingTop: 10, fontSize: 12, color: 'var(--muted)', display: 'grid', gap: 4 }}>
                <div>生成时间：{report.createdAt.slice(0, 16).replace('T', ' ')} UTC</div>
                <div>保存证据：{report.evidence.length} 条</div>
                <button
                  type="button"
                  className="ds-btn ds-btn--ghost"
                  style={{ marginTop: 6, width: '100%', justifyContent: 'center', fontSize: 12 }}
                  onClick={() => {
                    openEvidence(report.evidence.map(e=>e.id), '本报告全部代表性原文证据');
                  }}
                >
                  查看全部证据清单 →
                </button>
              </div>
        </aside>

        <article className="ds-card rw-reader-article">
          {/* Editorial Publication Header */}
          <header className="rw-cover">
            <div className="rw-reader-overline">
              <span>{TEMPLATE_LABELS[report.template] ?? report.template}</span>
              <span>{report.mode === 'llm_verified' ? 'AI 归纳已校验' : report.mode === 'partial_llm' ? '部分章节已归纳' : '纯数据统计版'}</span>
              <span>{t("快照","Snapshot")} v{report.reportVersion}</span>
              <button className="rw-mode-toggle" type="button" aria-pressed={dark} onClick={()=>setDark(!dark)}>{t("深色阅读","Dark mode")}</button>
            </div>
            <h1>{report.title}</h1>
            {purpose && <p className="rw-question">{purpose}</p>}
            <p className="rw-cover-sources">{coverageLine}</p>
            <details>
              <summary>
                <span>发表时间 {coverage.range.from || coverage.range.to ? formatReportWindow(coverage.range) : '未知'}</span>
                <span>{report.sections.length} 章 · {report.evidence.length} 条原文快照</span>
                <span className="rw-cover-link">范围与口径</span>
              </summary>
              <p>按来源独立计算。报告保留生成时的资料快照，后续项目变更不影响原报告。</p>
              <ul>
                {report.scopes.map(scope => <li key={scope.id}>{scope.sourceLabel} · {scope.analyzedCount.toLocaleString()} {scope.analyzedUnit}
                  {(scope.range.from || scope.range.to) && ` · ${formatReportWindow(scope.range)}`}
                  {scope.requestedWindow && (scope.requestedWindow.from || scope.requestedWindow.to) && <div>研究窗口（截止不含） {formatReportWindow(scope.requestedWindow)}</div>}
                </li>)}
              </ul>
            </details>
            {typeof report.provenance.parentReportId === 'string' && <button type="button" className="ds-btn ds-btn--ghost"
              onClick={() => onNavigate(`/reports/${encodeURIComponent(String(report.provenance.parentReportId))}`)}>查看原报告</button>}
            {report.projectDeleted && <span>关联研究已删除，快照仍完整保留</span>}
          </header>

          {showBrief && <ReportBrief brief={brief} open={openEvidence} jump={jump} expand={() => jump("executive_summary")}/>}
          <EvidenceBreakdown items={report.evidence} open={openEvidence}/>
          {/* Finding Filter & Search Toolbar */}
          {totalFindingsCount > 0 && (
            <div className="rw-filter"
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 10,
                flexWrap: 'wrap',
                paddingBottom: 12,
                borderBottom: '1px solid var(--line)',
              }}
            >
              <div className="seg rw-reader-kinds" role="group" aria-label="按观点类型筛选">
                {(
                  [
                    ['all', '全部观点'],
                    ['observation', '观察事实'],
                    ['interpretation', '分析解读'],
                    ['hypothesis', '待验证假设'],
                    ['recommendation', '业务建议'],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={kindFilter === k}
                    className={kindFilter === k ? 'on' : ''}
                    onClick={() => setKindFilter(k)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input
                  type="search"
                  className="wb-input"
                  style={{ width: 220, height: 32, fontSize: 12 }}
                  value={findingQuery}
                  onChange={(e) => setFindingQuery(e.target.value)}
                  placeholder="检索章节、摘要或观点…"
                  aria-label="检索章节、摘要或观点"
                />
                {(kindFilter !== 'all' || findingQuery.trim()) && (
                  <button type="button" className="ds-btn ds-btn--ghost" onClick={() => { setKindFilter('all'); setFindingQuery(''); }}>
                    清空筛选 · {matchedFindingsCount}/{totalFindingsCount}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Sections */}
          {(() => {
            const q = findingQuery.trim().toLowerCase();
            const isFiltering = Boolean(q) || kindFilter !== 'all';
            const renderedSections = report.sections
              .map((sec, idx) => {
                const isExec = sec.id === 'executive_summary';
                const summaryText = sec.narrative?.summary || sec.stateMessage || '';
                const paragraphs = splitReadableParagraphs(summaryText);
                const visibleFindings = (sec.narrative?.findings ?? []).filter(
                  (f) =>
                    (kindFilter === 'all' || f.kind === kindFilter) &&
                    (!q || `${f.title} ${f.text}`.toLowerCase().includes(q)),
                );
                const sectionMatchesQuery =
                  !q ||
                  `${sec.title} ${summaryText}`.toLowerCase().includes(q) ||
                  sec.sourceChecks?.some(check=>check.text.toLowerCase().includes(q)) ||
                  visibleFindings.length > 0;
                const sectionMatches = sectionMatchesQuery && (kindFilter === 'all' || visibleFindings.length > 0);
                return { sec, idx, isExec, paragraphs, visibleFindings, sectionMatches };
              })
              .filter((item) => !isFiltering || item.sectionMatches);

            if (isFiltering && renderedSections.length === 0) {
              return (
                <div
                  className="ds-card"
                  style={{ padding: '20px 18px', textAlign: 'center', display: 'grid', gap: 10, justifyItems: 'center', background: 'var(--wb-side)' }}
                >
                  <div style={{ fontSize: 13.5, color: 'var(--ink-2)' }}>未找到匹配「{findingQuery.trim() || (kindFilter === "all" ? "全部观点" : KIND_LABELS[kindFilter].label)}」的章节或观点。</div>
                  <button
                    type="button"
                    className="ds-btn ds-btn--ghost"
                    onClick={() => {
                      setKindFilter('all');
                      setFindingQuery('');
                    }}
                  >
                    清空筛选条件
                  </button>
                </div>
              );
            }

            return renderedSections.map(({ sec, idx, isExec, paragraphs, visibleFindings }) => {
              const groups = chapterGroups(sec, report.evidence, en);
              const remaining = visibleFindings.filter(f => !repeatsDecision(f, groups));
              const collapsed = !isFiltering && !printing && (fold[sec.id] ?? (isExec && showBrief ||
                (!groups.some(g => g.decision) && shouldCollapse(sec, report.provenance.detailLevel === 'compact'))));
              const duplicateText = sameObservations(sec.narrative?.summary ?? "", visibleFindings);
              const state = (report.provenance.sectionStatuses as Record<string,string> | undefined)?.[sec.id];
              const available = ["ready","exploratory"].includes(sec.state);
              return (
              <section
                key={sec.id}
                id={`report-sec-${sec.id}`} className="rw-chapter" tabIndex={-1}
                style={{ borderBottom: '1px solid var(--line)', paddingBottom: 24, display: 'grid', gap: 12 }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: '0.07em', color: 'var(--wb-purple-deep)' }}>
                      {t(`第 ${idx + 1} 章`,`Chapter ${idx + 1}`)}
                      {state && <span> · {state === 'ok' ? t("AI 归纳","AI reviewed") : t("数据版","Data only")}</span>}
                    </div>
                    <h2 style={{ fontSize: 19, fontWeight: 750, margin: '3px 0 0' }}>
                      <button type="button" aria-expanded={!collapsed} aria-controls={"body-" + sec.id}
                        disabled={isFiltering} onClick={() => setFold(prev=>({...prev,[sec.id]:!collapsed}))}>
                        {sec.narrative?.heading || sec.title}
                        <span aria-hidden="true">{collapsed ? '＋' : '−'}</span>
                      </button>
                    </h2>
                  </div>
                  <div className="rw-section-tools" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    {sec.evidenceIds.length > 0 && (
                      <button
                        type="button"
                        className="ds-btn ds-btn--ghost"
                        style={{ fontSize: 11.5 }}
                        onClick={() => openEvidence(sec.evidenceIds, `${sec.title} · 关联原文证据`, undefined, sec.id)}
                      >
                        查看本节证据 ({sec.evidenceIds.length})
                      </button>
                    )}
                    {report.runId && !sec.pinned && (
                      <button
                        type="button"
                        className="ds-btn ds-btn--quiet"
                        style={{ fontSize: 11.5 }}
                        disabled={runActionMut.isPending}
                        onClick={async () => {
                          const usage = report.provenance.usage as { hasUnknownUsage?: boolean; hasUnconfirmedOutcome?: boolean } | undefined;
                          const unknownUsage = Boolean(usage?.hasUnknownUsage || usage?.hasUnconfirmedOutcome);
                          if (!window.confirm(`${unknownUsage ? '原任务存在结果或用量未确认的模型请求，重新调用可能重复计费。' : ''}将基于原分析快照重新整理本节和核心摘要，并生成一份新报告；旧报告保留。可能按实际模型用量产生费用，是否继续？`)) return;
                          setRegenNotice(null);
                          try {
                            const result = await runActionMut.mutateAsync({
                            id: report.runId!,
                            body: { action: 'regenerate_section', sectionId: sec.id, acknowledgeUnknownUsage: unknownUsage || undefined },
                            });
                            setRegenNotice('已基于原快照启动新报告，原报告保留。');
                            onNavigate(`/reports/runs/${encodeURIComponent(result.run.id)}`);
                          } catch (error) { setRegenNotice(formatApiError(error)); }
                        }}
                      >
                        <RefreshCw size={11} />
                        <span>重新整理本节 · 新报告</span>
                      </button>
                    )}
                  </div>
                </div>

                {sec.sourceChecks?.map(({text,proofs,expected},index)=><div className="text-sm leading-relaxed wrap-anywhere" key={index}>
                  <strong>{t("跨来源核查","Source comparison")} · </strong>{text}
                  {expected!==undefined && expected>proofs.length && <small>{t("部分来源未保存对应摘录。","Some excerpts were unavailable.")}</small>}
                  {proofs.map(p=><button key={p.summary} type="button" className="ds-btn ds-btn--ghost"
                    onClick={()=>openEvidence(p.ids,p.summary,[p.evidenceId])}>
                    {p.summary} · {t("已存","Saved")} {p.ids.length}{p.total ? '/'+p.total : ''}
                  </button>)}
                </div>)}
                {collapsed && <p className="rw-preview">
                  {!available ? sec.stateMessage : isExec ? t("查看完整摘要和引用","Read summary and references") :
                    sec.narrative?.findings[0]?.text || sec.narrative?.summary || sec.stateMessage}
                </p>}
                <div id={"body-" + sec.id} className="rw-chapter-body" hidden={collapsed}>
                {!duplicateText && <div
                  style={
                    isExec
                      ? {
                          background: 'var(--ds-selected)',
                          borderLeft: '4px solid var(--ds-signal)',
                          borderRadius: '0 10px 10px 0',
                          padding: '14px 18px',
                          display: 'grid',
                          gap: 8,
                          fontSize: 14.5,
                          lineHeight: 1.78,
                          color: 'var(--ink)',
                        }
                      : {
                          display: 'grid',
                          gap: 8,
                          fontSize: 14.5,
                          lineHeight: 1.78,
                          color: 'var(--ink-2, var(--ink))',
                          maxWidth: '76ch',
                        }
                  }
                >
                  {paragraphs.map((p, pi) => (
                    <p key={pi} style={{ margin: 0 }}>
                      {p}
                    </p>
                  ))}
                </div>

                }
                {/* Named Topic Labels Pills */}
                {sec.narrative?.topicLabels && sec.narrative.topicLabels.length > 0 && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <span style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 600 }}>核心主题归纳：</span>
                    {sec.narrative.topicLabels.map((tl, ti) => (
                      <button
                        key={ti}
                        type="button"
                        className="tag tag--lilac"
                        style={{ cursor: 'pointer', fontSize: 12 }}
                        onClick={() => openEvidence(tl.evidenceIds, `主题「${tl.label}」关联证据`)}
                      >
                        {tl.label}
                      </button>
                    ))}
                  </div>
                )}

                {groups.map(({group, decision, metrics, charts}) => (
                  <div key={group?.scopeId ?? sec.id} style={{ display: 'grid', gap: 12, minWidth: 0 }}>
                    {group && <div>
                      <h3 style={{ marginBottom: 4 }}>{group.sourceLabel}</h3>
                      <p style={{ margin: 0 }}>{group.sampleCount > 0 && <>{group.denominatorLabel} · {group.sampleCount.toLocaleString()} · </>}{group.stateMessage}</p>
                      {!!group.evidenceIds.length && <button type="button" className="ds-btn ds-btn--ghost"
                        onClick={() => openEvidence(group.evidenceIds, group.sourceLabel)}>查看来源证据 ({group.evidenceIds.length})</button>}
                    </div>}
                {decision && <div className="decision-question">
                  <p>{decision.text}</p>
                  <div className="rw-metric-note">{decision.metric.denominator}</div>
                  {decision.proofs.map(point => <div key={point.evidenceId}>{point.label} <EvidenceLinks point={point} live={setPointEvidence} open={openEvidence} en={en}/></div>)}
                  <ReportChartRenderer chart={decision.table} onSelectEvidence={openEvidence}
                    onSelectPoint={point => { setDrawerState(null); setPointEvidence(point); }} />
                  {decision.examples.map(item => <blockquote key={item.id}>
                    <button type="button" className="ds-btn ds-btn--ghost"
                      onClick={() => openEvidence([item.id], item.label, [item.ref], sec.id)}>{item.label} · {item.id} ↗</button>
                    <p>{item.passage}</p>
                  </blockquote>)}
                  {decision.check && <p className="rw-next"><b>{t("下一步","Next")}</b> {decision.check}</p>}
                  {(metrics.length > 0 || charts.length > 0) && <strong>{decision.supplement}</strong>}
                </div>}
                {metrics.length > 0 && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
                    {metrics.map((m) => (
                      <div
                        key={m.id}
                        style={{
                          padding: '11px 14px',
                          background: 'var(--wb-side)',
                          border: '1px solid var(--line)',
                          borderTop: '3px solid var(--ds-signal)',
                          borderRadius: 9,
                        }}
                      >
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>{m.label}</div>
                        <div style={{ fontSize: 20, fontWeight: 750, marginTop: 3, fontVariantNumeric: 'tabular-nums' }}>
                          {m.formatted}
                          {m.unit && <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--muted)', marginLeft: 4 }}>{m.unit}</span>}
                        </div>
                        {m.denominator && <div className="rw-metric-note">{m.denominator}</div>}
                        {m.note && <div className="rw-metric-note">{m.note}</div>}
                        {m.population && <EvidenceLinks point={m.population} live={setPointEvidence} open={openEvidence} en={en}/>}
                        {m.supporting?.map(p => <div key={p.evidenceId} className="rw-metric-note">{p.label}
                          <EvidenceLinks point={p} live={setPointEvidence} open={openEvidence} en={en}/></div>)}
                      </div>
                    ))}
                  </div>
                )}

                {/* Charts */}
                {charts.map((ch) => {
                  const mappedChart =
                    ch.id === 'C_P05_TOPICS' && sec.narrative?.topicLabels?.length && ch.xLabels?.length
                      ? {
                          ...ch,
                          xLabels: ch.xLabels.map((raw, i) => {
                            if (raw.startsWith('其他零散讨论')) return raw;
                            const found =
                              sec.narrative?.topicLabels?.find((tl) => tl.groupId === raw || tl.groupId === `T${i + 1}`) ??
                              sec.narrative?.topicLabels?.[i];
                            return found?.label?.trim() ? found.label.trim() : raw;
                          }),
                        }
                      : ch;
                  return <ReportChartRenderer key={ch.id} chart={mappedChart} onSelectEvidence={openEvidence} onSelectPoint={(point) => {
                    setDrawerState(null); setPointEvidence(point);
                  }} />;
                })}
                  </div>
                ))}

                {/* Verified Findings */}
                {remaining.length > 0 && (
                  <div style={{ display: 'grid', gap: 10, marginTop: 4 }}>
                    {remaining.map((f, fi) => {
                      const meta = KIND_LABELS[f.kind] ?? { label: f.kind, color: '#475569', bg: '#f1f5f9' };
                      return (
                        <div
                          key={fi}
                          style={{
                            padding: '12px 16px',
                            border: '1px solid var(--line)',
                            borderLeft: `4px solid ${meta.color}`,
                            borderRadius: 9,
                            background: 'var(--reading-surface, #fcfefd)',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, flexWrap: 'wrap' }}>
                            <span
                              style={{
                                fontSize: 11,
                                fontWeight: 650,
                                padding: '2px 8px',
                                borderRadius: 5,
                                color: meta.color,
                                background: meta.bg,
                              }}
                            >
                              {meta.label}
                            </span>
                            <strong style={{ fontSize: 14, color: 'var(--ink)' }}>{f.title}</strong>
                          </div>
                          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--ink-3)', lineHeight: 1.68 }}>{f.text}</p>
                          {f.evidenceIds.length > 0 && (
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8, alignItems: 'center' }}>
                              <span style={{ fontSize: 11, color: 'var(--muted)' }}>溯源证据：</span>
                              {f.evidenceIds.map((eid) => (
                                <button
                                  key={eid}
                                  type="button"
                                  className="tag tag--mint"
                                  style={{ cursor: 'pointer', fontSize: 10.5, fontFamily: 'var(--font-mono)' }}
                                  onClick={() => {
                                  const source = report.sections.find(s => s.metrics.some(m => f.metricIds.includes(m.id)));
                                  const refs = source?.metrics.filter(m => f.metricIds.includes(m.id))
                                    .flatMap(m => [m.population, ...(m.supporting ?? [])]).flatMap(p => p?.savedEvidenceIds.includes(eid) ? [p.evidenceId] : []);
                                  openEvidence([eid], f.title, refs, source?.id ?? sec.id);
                                }}
                                >
                                  {eid}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Limitations */}
                {(sec.warnings.length > 0 || (sec.narrative?.limitations?.length ?? 0) > 0) && (
                  <div style={{ fontSize: 12, color: '#92400e', background: '#fffbeb', border: '1px solid #fde68a', padding: '9px 13px', borderRadius: 8 }}>
                    <b>口径与局限：</b>
                    {[...new Set([...(sec.narrative?.limitations ?? []), ...sec.warnings])].slice(0, 4).map(text => text.replace(/[；。]$/, '')).join('；')}
                  </div>
                )}
                <footer className="rw-chapter-foot">
                  {sec.method && <details><summary>{t("方法与口径","Method")}</summary><p>{sec.method}</p></details>}
                  <a href="#report-top">{t("回到报告开头","Back to top")} ↑</a>
                </footer>
                </div>
              </section>
            );
            });
          })()}

          {/* Collapsible Methodology & Technical Diagnostics */}
          <details style={{ border: '1px solid var(--line)', borderRadius: 8, padding: '10px 14px', background: 'var(--wb-side)' }}>
            <summary style={{ cursor: 'pointer', fontSize: 12.5, fontWeight: 600, color: 'var(--muted)' }}>
              展开研究方法与技术诊断（引擎、数据版本与模型记录）
            </summary>
            <div style={{ marginTop: 10, fontSize: 12, color: 'var(--muted)', display: 'grid', gap: 6 }}>
              <div>报告编号：{report.id} · 模式：{report.mode} · 模型：{provenance.model ?? '纯数据统计'}</div>
              {provenance.usage && (
                <div>
                  模型调用：{provenance.usage.callCount ?? 0} 次 · {provenance.usage.hasUnknownUsage ? '已知 Token（另有未回报用量）' : '总 Token'}：{Number(provenance.usage.totalTokens ?? 0).toLocaleString()}
                </div>
              )}
              {report.scopes.map((sc) => (
                <div key={sc.id}>
                  范围 {sc.id}：{sc.sourceLabel} · 引擎 {sc.engineLabel} · 版本 {sc.dataVersion} · 匹配 {sc.matchedCount ?? '—'} {sc.matchedUnit} / 有效 {sc.analyzedCount} {sc.analyzedUnit}
                </div>
              ))}
            </div>
          </details>
        </article>
      </div>

      {/* Slide-over Evidence Drawer with Search */}
      {pointEvidence && <ExploreEvidenceModal studyId={pointEvidence.studyId} evidenceId={pointEvidence.evidenceId}
        title={`${pointEvidence.label} · 本数据点全部证据（${pointEvidence.total}）`}
        sampleCount={report.scopes.find((scope) => scope.studyId === pointEvidence.studyId)?.analyzedCount}
        onClose={() => setPointEvidence(null)} />}
      {drawerState && (
        <Dialog open onOpenChange={open => { if (!open) setDrawerState(null); }}>
          <DialogContent placement="right" finalFocus={drawerTrigger} data-reading-dark={dark || undefined} className="rw-evidence-panel" showCloseButton={false}>
            <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--line)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--wb-purple-deep)' }}>EVIDENCE SNAPSHOT · 原文证据快照</div>
                <DialogTitle>{drawerState.title}</DialogTitle>
              </div>
              <button type="button" className="ds-btn ds-btn--quiet" aria-label="关闭证据快照" onClick={() => setDrawerState(null)}>
                <X size={16} />
              </button>
            </div>
            <div style={{ padding: '10px 16px', borderBottom: '1px solid var(--line)', background: 'var(--wb-side)', display: 'flex', gap: 8 }}>
              <input
                type="search"
                className="wb-input"
                style={{ flex: 1, height: 30, fontSize: 12 }}
                value={drawerSearch}
                onChange={(e) => setDrawerSearch(e.target.value)}
                placeholder="在当前证据中搜索关键词或社区…"
                aria-label="搜索证据快照"
              />
              <button
                type="button"
                className="ds-btn ds-btn--ghost"
                style={{ height: 30, fontSize: 11.5 }}
                onClick={() => {
                  setDrawerSearch('');
                  setDrawerState({ title: `本报告全部原文证据（${report.evidence.length} 条）`, items: report.evidence });
                }}
              >
                全部 ({report.evidence.length})
              </button>
            </div>
            <div style={{ flex: 1, overflowY: 'auto', padding: 16, display: 'grid', gap: 10, alignContent: 'start' }}>
              {filteredDrawerItems.length === 0 ? (
                <div style={{ padding: 20, textAlign: 'center', color: 'var(--muted)', fontSize: 13 }}>
                  暂无匹配的原文证据快照。
                </div>
              ) : (
                filteredDrawerItems.map((ev) => {
                  const href = safeHttpUrl(ev.url);
                  return (
                    <div key={ev.id} style={{ border: '1px solid var(--line)', borderRadius: 8, padding: 12, display: 'grid', gap: 6 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: 'var(--muted)' }}>
                        <span>
                          <b style={{ fontFamily: 'var(--font-mono)', color: 'var(--wb-purple-deep)' }}>{ev.id}</b> · {evidenceSource(ev)}
                        </span>
                        <span>{ev.publishedAt ? ev.publishedAt.slice(0, 16).replace('T', ' ') + ' UTC' : ''}</span>
                      </div>
                      <EvidencePassages uses={ev.uses} refs={drawerState.refs} sectionId={drawerState.sectionId} />
                      {ev.title && <div style={{ fontWeight: 600, fontSize: 13 }}>{ev.title}</div>}
                      <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ink-3)', lineHeight: 1.55, whiteSpace: 'pre-wrap' }}>
                        {evidenceExcerpt(ev)}
                      </p>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11.5, color: 'var(--faint)' }}>
                        <span>{!ev.uses?.length && ev.reason} {!href && (ev.urlReason || t('暂无原文链接','Link unavailable'))}</span>
                        {href && (
                          <a href={href} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--wb-purple-deep)', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                            <span>原文链接</span>
                            <ExternalLink size={11} />
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
