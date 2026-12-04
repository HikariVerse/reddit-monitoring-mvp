import { useMemo, useState } from 'react';
import { formatReportWindow, summarizeReportScopes } from '../../../../../packages/contracts/src/reports';
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  ExternalLink,
  FolderKanban,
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
  const detailQuery = useReportDetailQuery(reportId);
  const runActionMut = useReportRunActionMutation();
  const [drawerState, setDrawerState] = useState<{ title: string; items: ReportEvidenceItem[] } | null>(null);
  const [pointEvidence, setPointEvidence] = useState<NonNullable<NonNullable<ReportChartSpec['pointEvidence']>[number]> | null>(null);
  const [drawerSearch, setDrawerSearch] = useState('');
  const [regenNotice, setRegenNotice] = useState<string | null>(null);
  const [kindFilter, setKindFilter] = useState<'all' | 'observation' | 'interpretation' | 'hypothesis' | 'recommendation'>('all');
  const [findingQuery, setFindingQuery] = useState('');
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [tocOpen, setTocOpen] = useState(() => (typeof window === 'undefined' ? true : window.innerWidth >= 960));

  const report = detailQuery.data?.report;
  const evidenceMap = useMemo(
    () => new Map((report?.evidence ?? []).map((e) => [e.id, e])),
    [report?.evidence],
  );

  const openEvidence = (ids: string[], title: string) => {
    const items = ids.map((id) => evidenceMap.get(id)).filter((x): x is ReportEvidenceItem => Boolean(x));
    setDrawerSearch('');
    setPointEvidence(null);
    setDrawerState({ title, items });
  };

  const filteredDrawerItems = useMemo(() => {
    if (!drawerState) return [];
    const q = drawerSearch.trim().toLowerCase();
    if (!q) return drawerState.items;
    return drawerState.items.filter((ev) =>
      `${ev.id} ${ev.title} ${ev.excerpt} ${ev.community ?? ''} ${ev.sourceLabel}`.toLowerCase().includes(q),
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
  const coverage = summarizeReportScopes(report.scopes);
  const requestedWindow = report.scopes.find((scope) => scope.requestedWindow)?.requestedWindow;
  const studyId = report.scopes.find((scope) => scope.rootStudyId)?.rootStudyId ?? report.scopes[0]?.studyId;

  const handleCopySummary = async () => {
    const execText = report.sections[0]?.narrative?.summary || report.summary;
    const text = `${report.title}\n${report.subtitle}\n\n${execText}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedSummary(true);
      window.setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      // ignore clipboard errors in restricted contexts
    }
  };

  return (
    <div className="ds-page" style={{ display: 'grid', gap: 16 }}>
      {/* Top Action Bar */}
      <div
        className="ds-card"
        style={{
          padding: '12px 16px',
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
          <span className="tag">{TEMPLATE_LABELS[report.template] ?? report.template}</span>
          <span className="tag tag--mint">
            {report.mode === 'llm_verified' ? 'AI 归纳已校验' : report.mode === 'partial_llm' ? '部分章节已归纳' : '纯数据统计版'}
          </span>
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

      {regenNotice && <div className="wb-alert wb-alert--success">{regenNotice}</div>}

      {/* Main Layout: Sticky TOC + Editorial Research Document */}
      <div className="rw-reader-grid">
        <aside className="ds-card rw-reader-toc">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: tocOpen ? 8 : 0 }}>
            <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: '0.06em', color: 'var(--muted)' }}>
              报告目录 · CONTENTS
            </div>
            <button
              type="button"
              className="ds-btn ds-btn--ghost"
              style={{ minHeight: 26, padding: '2px 8px', fontSize: 12 }}
              aria-expanded={tocOpen}
              onClick={() => setTocOpen((v) => !v)}
            >
              {tocOpen ? '收起' : '展开'}
            </button>
          </div>
          {tocOpen && (
            <>
              <nav aria-label="报告目录" style={{ display: 'grid', gap: 3 }}>
            {report.sections.map((sec, idx) => (
              <a
                key={sec.id}
                href={`#report-sec-${sec.id}`}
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
                    setDrawerSearch('');
                    setDrawerState({ title: '本报告全部代表性原文证据', items: report.evidence });
                  }}
                >
                  查看全部证据清单 →
                </button>
              </div>
            </>
          )}
        </aside>

        <article className="ds-card rw-reader-article">
          {/* Editorial Publication Header */}
          <header
            style={{
              borderBottom: '2px solid var(--ink)',
              paddingBottom: 18,
            }}
          >
            <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 30, fontWeight: 700, lineHeight: 1.32, margin: '0 0 8px' }}>
              {report.title}
            </h1>
            <p style={{ fontSize: 15, color: 'var(--ds-text-secondary, var(--ink-3))', margin: '0 0 10px', lineHeight: 1.65 }}>{report.subtitle}</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 18px', fontSize: 13, color: 'var(--ink-2)', paddingTop: 10, borderTop: '1px solid var(--line)' }}>
              <span>
                <span style={{ color: 'var(--muted)' }}>{coverage.analyzedCount === null ? '独立研究范围：' : '核心有效样本：'}</span>
                <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{coverage.analyzedCount === null ? `${coverage.scopeCount} 个（分开计算）` : `${coverage.analyzedCount.toLocaleString()} 条`}</strong>
              </span>
              <span>
                <span style={{ color: 'var(--muted)' }}>发表范围：</span>
                <strong>{coverage.range.from || coverage.range.to ? formatReportWindow(coverage.range) : '无可用日期'}</strong>
              </span>
              <span>
                <span style={{ color: 'var(--muted)' }}>章节：</span>
                <strong>{report.sections.length} 章</strong>
              </span>
              <span>
                <span style={{ color: 'var(--muted)' }}>可溯源证据：</span>
                <strong>{report.evidence.length} 条</strong>
              </span>
            </div>
            {requestedWindow && <p style={{ margin: '8px 0 0', fontSize: 12.5, color: 'var(--muted)' }}>研究窗口（截止不含）：{formatReportWindow(requestedWindow)}</p>}
            <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 13, color: 'var(--ink-2)' }}>
              {report.scopes.map((scope) => <li key={scope.id}>{scope.sourceLabel} · {scope.analyzedCount.toLocaleString()} {scope.analyzedUnit}
                {(scope.range.from || scope.range.to) && ` · ${formatReportWindow(scope.range)}`}</li>)}
            </ul>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 10, fontSize: 12, color: 'var(--muted)' }}>
              <span>版本 v{report.reportVersion}</span>
              <span>· 历史报告快照（项目后续变动不影响本报告内容）</span>
              {typeof report.provenance.parentReportId === 'string' && <button type="button" className="ds-btn ds-btn--ghost"
                onClick={() => onNavigate(`/reports/${encodeURIComponent(String(report.provenance.parentReportId))}`)}>查看原报告</button>}
              {report.projectDeleted && <span>· 关联研究已删除，快照仍完整保留</span>}
            </div>
          </header>

          {/* Finding Filter & Search Toolbar */}
          {totalFindingsCount > 0 && (
            <div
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
              <div className="seg" role="tablist" aria-label="按观点类型筛选">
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
                    role="tab"
                    aria-selected={kindFilter === k}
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
                />
                {(kindFilter !== 'all' || findingQuery.trim()) && (
                  <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                    {matchedFindingsCount} / {totalFindingsCount} 条
                  </span>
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
                  visibleFindings.length > 0;
                const sectionMatches = sectionMatchesQuery && (kindFilter === 'all' || visibleFindings.length > 0 || isExec);
                return { sec, idx, isExec, paragraphs, visibleFindings, sectionMatches };
              })
              .filter((item) => !isFiltering || item.sectionMatches);

            if (isFiltering && renderedSections.length === 0) {
              return (
                <div
                  className="ds-card"
                  style={{ padding: '20px 18px', textAlign: 'center', display: 'grid', gap: 10, justifyItems: 'center', background: 'var(--wb-side)' }}
                >
                  <div style={{ fontSize: 13.5, color: 'var(--ink-2)' }}>未找到匹配「{findingQuery.trim() || kindFilter}」的章节或观点。</div>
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
              return (
              <section
                key={sec.id}
                id={`report-sec-${sec.id}`}
                style={{ borderBottom: '1px solid var(--line)', paddingBottom: 24, display: 'grid', gap: 12 }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: '0.07em', color: 'var(--wb-purple-deep)' }}>
                      CHAPTER {String(idx + 1).padStart(2, '0')}
                    </div>
                    <h2 style={{ fontSize: 19, fontWeight: 750, margin: '3px 0 0' }}>
                      {sec.narrative?.heading || sec.title}
                    </h2>
                  </div>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    {sec.evidenceIds.length > 0 && (
                      <button
                        type="button"
                        className="ds-btn ds-btn--ghost"
                        style={{ fontSize: 11.5 }}
                        onClick={() => openEvidence(sec.evidenceIds, `${sec.title} · 关联原文证据`)}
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

                {/* Scannable Executive Callout / Readable Paragraphs */}
                <div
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

                {(sec.scopeBreakdown ?? [null]).map((group) => (
                  <div key={group?.scopeId ?? sec.id} style={{ display: 'grid', gap: 12, minWidth: 0 }}>
                    {group && <div>
                      <h3 style={{ marginBottom: 4 }}>{group.sourceLabel}</h3>
                      <p style={{ margin: 0 }}>{group.denominatorLabel} · {group.sampleCount.toLocaleString()} · {group.stateMessage}</p>
                      {!!group.evidenceIds.length && <button type="button" className="ds-btn ds-btn--ghost"
                        onClick={() => openEvidence(group.evidenceIds, group.sourceLabel)}>查看来源证据 ({group.evidenceIds.length})</button>}
                    </div>}
                {sec.metrics.some((m) => !group || group.metricIds.includes(m.id)) && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
                    {sec.metrics.filter((m) => !group || group.metricIds.includes(m.id)).map((m) => (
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
                        {m.denominator && <div style={{ fontSize: 12, color: 'var(--faint)', marginTop: 2 }}>口径：{m.denominator}</div>}
                      </div>
                    ))}
                  </div>
                )}

                {/* Charts */}
                {sec.charts.filter((ch) => !group || group.chartIds.includes(ch.id)).map((ch) => {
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
                {visibleFindings.length > 0 && (
                  <div style={{ display: 'grid', gap: 10, marginTop: 4 }}>
                    {visibleFindings.map((f, fi) => {
                      const meta = KIND_LABELS[f.kind] ?? { label: f.kind, color: '#475569', bg: '#f1f5f9' };
                      return (
                        <div
                          key={fi}
                          style={{
                            padding: '12px 16px',
                            border: '1px solid var(--line)',
                            borderLeft: `4px solid ${meta.color}`,
                            borderRadius: 9,
                            background: '#fcfefd',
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
                                  onClick={() => openEvidence(f.evidenceIds, f.title)}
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
                    {[...(sec.narrative?.limitations ?? []), ...sec.warnings].slice(0, 4).join('；')}
                  </div>
                )}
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
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.35)',
            zIndex: 60,
            display: 'flex',
            justifyContent: 'flex-end',
          }}
          onClick={() => setDrawerState(null)}
        >
          <div
            style={{
              width: 'min(540px, 94vw)',
              height: '100%',
              background: '#fff',
              boxShadow: '-8px 0 28px rgba(15,23,42,0.16)',
              display: 'flex',
              flexDirection: 'column',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--line)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--wb-purple-deep)' }}>EVIDENCE SNAPSHOT · 原文证据快照</div>
                <div style={{ fontWeight: 700, fontSize: 14, marginTop: 2 }}>{drawerState.title}</div>
              </div>
              <button type="button" className="ds-btn ds-btn--quiet" onClick={() => setDrawerState(null)}>
                <X size={16} />
              </button>
            </div>
            <div style={{ padding: '10px 16px', borderBottom: '1px solid var(--line)', background: '#f8fafc', display: 'flex', gap: 8 }}>
              <input
                type="search"
                className="wb-input"
                style={{ flex: 1, height: 30, fontSize: 12 }}
                value={drawerSearch}
                onChange={(e) => setDrawerSearch(e.target.value)}
                placeholder="在当前证据中搜索关键词或社区…"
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
                          <b style={{ fontFamily: 'var(--font-mono)', color: 'var(--wb-purple-deep)' }}>{ev.id}</b> · {ev.sourceLabel}
                          {ev.community ? ` · r/${ev.community}` : ''}
                        </span>
                        <span>{ev.publishedAt ? ev.publishedAt.slice(0, 16).replace('T', ' ') : ''}</span>
                      </div>
                      {ev.title && <div style={{ fontWeight: 600, fontSize: 13 }}>{ev.title}</div>}
                      <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ink-3)', lineHeight: 1.55, whiteSpace: 'pre-wrap' }}>
                        {ev.excerpt}
                      </p>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11.5, color: 'var(--faint)' }}>
                        <span>{ev.reason}</span>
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
          </div>
        </div>
      )}
    </div>
  );
}
