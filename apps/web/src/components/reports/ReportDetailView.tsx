import { feedVersionParts } from '../../../../../packages/contracts/src/feed-scope';
import { useSnapshotAccess } from '../../api/useSnapshotAccess';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { DecisionReader } from './DecisionReader';
import { BriefExport } from '../BriefExport';
import { chapterGroups, chapterLimitations, distinctFindings, evidenceContexts, findingContext, readingBrief, readingPurpose, repeatsDecision, sameObservations, shouldCollapse } from '../../../../../packages/contracts/src/report-reading';
import { ConsumerBoard } from '../ConsumerBoard';
import { CommerceActionCard } from '../explore/CommerceActionCard';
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
import { reportReturnPath } from '../../lib/reportLibrary';
import type { ReadingTheme } from '../charts/chartUtils';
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
  observation: { label: '观察事实', color: 'var(--ds-success)', bg: 'var(--ds-success-surface)' },
  interpretation: { label: '分析解读', color: 'var(--ds-info)', bg: 'var(--ds-info-surface)' },
  hypothesis: { label: '待验证假设', color: 'var(--ds-warning)', bg: 'var(--ds-warning-surface)' },
  recommendation: { label: '业务建议', color: 'var(--ds-signal-strong)', bg: 'var(--ds-selected)' },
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
  const {denied,verifyExport}=useSnapshotAccess('report',reportId);
  const [exportBlocked,setExportBlocked]=useState(false);
  const runActionMut = useReportRunActionMutation();
  const [drawerState, setDrawerState] = useState<{ title: string; items: ReportEvidenceItem[]; refs?: string[]; sectionId?: string } | null>(null);
  const [pointEvidence, setPointEvidence] = useState<NonNullable<NonNullable<ReportChartSpec['pointEvidence']>[number]> | null>(null);
  const [drawerSearch, setDrawerSearch] = useState('');
  const [drawerSource, setDrawerSource] = useState('');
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
  const [theme,setTheme] = useState<ReadingTheme>(() => window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');
  const dark=theme==='dark';
  const drawerTrigger = useRef<HTMLElement | null>(null);
  const [activeSection, setActive] = useState(() => location.hash.slice('#report-sec-'.length));
  useEffect(() => {
    const narrow = window.matchMedia('(max-width: 959px)');
    const resize = () => setTocOpen(!narrow.matches);
    const before = () => flushSync(()=>setPrinting(true));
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
      setDrawerSource('');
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
    const items = [...new Set(ids)].map((id) => evidenceMap.get(id)).filter((x): x is ReportEvidenceItem => Boolean(x));
    setDrawerSource('');
    setDrawerSearch('');
    setPointEvidence(null);
    setDrawerState({ title, items, refs, sectionId });
  };

  const drawerSources = useMemo(()=>[...new Set(drawerState?.items.map(item=>evidenceSource(item)||'—'))],[drawerState]);
  const filteredDrawerItems = useMemo(() => {
    if (!drawerState) return [];
    const q = drawerSearch.trim().toLowerCase();
    const items = drawerSource ? drawerState.items.filter(ev=>(evidenceSource(ev)||'—')===drawerSource) : drawerState.items;
    if (!q) return items;
    return items.filter((ev) =>
      `${ev.id} ${ev.title} ${ev.excerpt} ${ev.community ?? ''} ${ev.sourceLabel} ${ev.documentId} ${evidenceContexts(ev.uses, drawerState.refs, drawerState.sectionId).map(row => [row.title,row.reason,row.passage].join(' ')).join(' ')}`.toLowerCase().includes(q),
    );
  }, [drawerSearch, drawerSource, drawerState]);

  const totalFindingsCount = useMemo(
    () => (report?.sections ?? []).reduce((sum, s) => sum + distinctFindings(s.narrative?.findings??[]).length, 0),
    [report?.sections],
  );

  const matchedFindingsCount = useMemo(() => {
    const q = findingQuery.trim().toLowerCase();
    return (report?.sections ?? []).reduce(
      (sum, s) =>
        sum +
        distinctFindings(s.narrative?.findings ?? []).filter(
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

  if (denied || detailQuery.isError || !report) {
    return (
      <div className="ds-page">
        <div className="ds-card" style={{ padding: 24, display: 'grid', gap: 12 }}>
          <div className="wb-alert wb-alert--error">
            {detailQuery.isError ? formatApiError(detailQuery.error) : '无法打开该报告（可能已被删除或数据源访问权限已变更）。'}
          </div>
          <div>
            <button type="button" className="ds-btn ds-btn--ghost" onClick={() => onNavigate(reportReturnPath(location.search))}>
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
  const showBrief = brief.notes.length > 0 && (printing || (!findingQuery.trim() && kindFilter === 'all'));
  const purpose = readingPurpose(report.provenance,report.title);
  const coverage = summarizeReportScopes(report.scopes);
  const coverageLine = reportCoverageLine(report.scopes) || report.subtitle;
  const decision=report.sections.find(section=>section.id==='executive_summary')?.decision;
  const mismatch=decision?.groups.some(g=>g.items.some(item=>{
    const source=evidenceMap.get(item.evidenceId);
    return !source || !item.quote.trim() || !(source.excerpt.includes(item.quote) || source.title===item.quote);
  }));
  if(mismatch)return <div className="ds-page">
    <div className="wb-alert wb-alert--error" role="alert">部分引用与保存的原文不一致或已无法查看。请重新核对资料权限。</div>
    <button type="button" className="ds-btn ds-btn--ghost" onClick={()=>void detailQuery.refetch()}>重新核对</button>
    <button type="button" className="ds-btn ds-btn--quiet" onClick={()=>onNavigate(reportReturnPath(location.search))}>返回我的报告</button>
  </div>;
  const copyText=decision ? [...new Set([report.title,decision.question,decision.headline,decision.basis,
    decision.missing,decision.action,...decision.limitations].filter(Boolean))].join('\n') :
    [report.title, purpose, coverageLine, '', brief.executive?.narrative?.summary || report.summary,
    ...brief.notes.flatMap(note=>note.next ? [note.next] : [])].join('\n');
  const studyId = report.scopes.find((scope) => scope.rootStudyId)?.rootStudyId ?? report.scopes[0]?.studyId;

  const allowExport = async () => {
    const ok=await verifyExport();
    setExportBlocked(!ok);
    if (!ok) setCopyFallback(false);
    return ok;
  };

  const handleCopySummary = async () => {
    if (!await allowExport()) return;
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
    <div className="ds-page rw-reader" data-reading-dark={dark || undefined} data-reading-theme={theme} id="report-top" tabIndex={-1} style={{ display: 'grid', gap: 16 }}>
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
          <button type="button" className="ds-btn ds-btn--ghost" onClick={() => onNavigate(reportReturnPath(location.search))}>
            <ArrowLeft size={13} />
            <span>{t("返回我的报告","Back to reports")}</span>
          </button>
          {decision?<button type="button" className="ds-btn ds-btn--ghost dr-tools-toggle"
            aria-expanded={tocOpen} aria-controls="dr-tools" onClick={()=>setTocOpen(v=>!v)}>
            {tocOpen?'收起工具':'阅读与导出'}
          </button>:
          <button type="button" className="ds-btn ds-btn--ghost" aria-controls="report-toc" aria-expanded={tocOpen} onClick={() => setTocOpen(v => !v)}>
            <ListTree size={14} />{tocOpen ? t('收起目录','Hide contents') : t('展开目录','Show contents')}
          </button>}
        </div>

        <div id={decision?'dr-tools':undefined} style={{ display: decision && !tocOpen ? 'none':'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
          {decision && <div role="group" className="rw-themes" aria-label="阅读主题">
            {([['light','浅色'],['sepia','纸感'],['dark','深色阅读']] as const).map(([value,label])=>
              <button key={value} className="rw-mode-toggle" type="button" aria-pressed={theme===value} onClick={()=>setTheme(value)}>{label}</button>)}
          </div>}
          {report.projectId && (
            <button
              type="button"
              className="ds-btn ds-btn--ghost"
              onClick={() => onNavigate(`/projects?view=summary&projectId=${encodeURIComponent(report.projectId!)}`)}
            >
              <FolderKanban size={13} />
              <span>{t("继续研究","Continue research")}</span>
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
              <span>{t("回到探索结果","Explore results")}</span>
            </button>
          )}
          {decision && studyId && <button type="button" className="ds-btn ds-btn--ghost" onClick={()=>{
            const params=new URLSearchParams({studyId,question:''});
            if(report.projectId && !report.projectDeleted)params.set('projectId',report.projectId);
            onNavigate('/reports/new?'+params.toString());
          }}>用这份研究换个问题</button>}
          <BriefExport kind="report" id={reportId}/>
          <button type="button" className="ds-btn ds-btn--ghost" onClick={() => void handleCopySummary()}>
            {copiedSummary ? <Check size={13} /> : <Copy size={13} />}
            <span>{copiedSummary ? t('已复制摘要','Copied') : t('复制摘要','Copy summary')}</span>
          </button>
          <button type="button" className="ds-btn ds-btn--ghost" onClick={async () => { if (await allowExport()) window.print(); }}>
            <Printer size={13} />
            <span>{t("打印完整报告","Print full report")}</span>
          </button>
          <a className="ds-btn" href={reportsApi.exportUrl(report.id)} download style={{ textDecoration: 'none' }}>
            <Download size={13} />
            <span>{t("导出交互 HTML","Export interactive HTML")}</span>
          </a>
        </div>
      </div>

      {exportBlocked && <div className="wb-alert wb-alert--error" role="alert">
        {t('无法确认导出权限，请核对登录状态、资料权限和导出权益。','Unable to verify export permission. Check session and access.')}
      </div>}
      {copyFallback && <div className="wb-alert" role="status">
        浏览器无法访问剪贴板。请选中以下摘要复制。
        <textarea readOnly aria-label="可复制的报告摘要" value={copyText} onFocus={e => e.target.select()} className="wb-input" rows={5} />
        <button type="button" className="ds-btn ds-btn--ghost" onClick={() => setCopyFallback(false)}>收起摘要</button>
      </div>}
      {regenNotice && <div className="wb-alert wb-alert--success">{regenNotice}</div>}

      {/* Main Layout: Sticky TOC + Editorial Research Document */}
      {decision ? <DecisionReader decision={decision} report={report} evidence={evidenceMap} printing={printing} open={openEvidence} allowCopy={allowExport}/> :
      <div className={tocOpen ? 'rw-reader-grid' : 'rw-reader-grid is-wide'}>
        <aside id="report-toc" hidden={!tocOpen} className="ds-card rw-reader-toc">
          <strong className="rw-reader-overline">{t("报告目录","Contents")}</strong>
          <nav aria-label={t("报告目录","Contents")} style={{ display: 'grid', gap: 3 }}>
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
                <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{sec.narrative?.heading || sec.title}</span>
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
                  {t("查看全部证据清单 →","All sources →")}
                </button>
              </div>
        </aside>

        <article className="ds-card rw-reader-article">
          {/* Editorial Publication Header */}
          <header className="rw-cover">
            <div className="rw-reader-overline">
              <span>{en ? ({industry:"Industry brief",commerce:"Commerce research",social:"Social listening report",custom:"Custom research"})[report.template] : TEMPLATE_LABELS[report.template] ?? report.template}</span>
              <span>{report.mode === 'llm_verified' ? t('AI 归纳已校验','Verified AI summary') : report.mode === 'partial_llm' ? t('部分章节已归纳','Partial AI summary') : t('纯数据统计版','Data report')}</span>
              <span>{t("快照","Snapshot")} v{report.reportVersion}</span>
              <div role="group" className="rw-themes" aria-label={t('阅读主题','Reading theme')}>
                {([['light','浅色','Light'],['sepia','纸感','Paper'],['dark','深色阅读','Dark mode']] as const).map(([value,zh,english])=>
                  <button key={value} className="rw-mode-toggle" type="button" aria-pressed={theme===value} onClick={()=>setTheme(value)}>{t(zh,english)}</button>)}
              </div>
            </div>
            {studyId?.startsWith('atlas_') ? <>
              <h1>{report.sections.find(section=>section.id==='executive_summary')?.title || report.title}</h1>
              <p className="rw-question">{report.title}</p>
              {report.sections.find(s=>s.id==='atlas_review')?.narrative?.summary && <p role="note" style={{color:'var(--ds-warning)',fontWeight:600}}>{t('Review required','待复核')} · {report.sections.find(s=>s.id==='atlas_review')?.narrative?.summary}</p>}
              <p style={{lineHeight:1.85,padding:'14px 18px',borderInlineStart:'3px solid currentColor',background:'color-mix(in srgb,currentColor 5%,transparent)'}}>{brief.executive?.narrative?.summary||report.summary}</p>
            </> : <h1>{report.title}</h1>}
            {purpose && !studyId?.startsWith('atlas_') && <p className="rw-question">{purpose}</p>}
            <p className="rw-cover-sources">{coverageLine}</p>
            <details>
              <summary>
                <span>{t("发表时间","Publication dates")} {coverage.range.from || coverage.range.to ? formatReportWindow(coverage.range) : t('未知','Unknown')}</span>
                <span>{report.sections.length} {t('章',report.sections.length===1?'chapter':'chapters')} · {report.evidence.length} {t('条原文快照',report.evidence.length===1?'saved source':'saved sources')}</span>
                <span className="rw-cover-link">{t("范围与口径","Scope")}</span>
              </summary>
              <p>{t("按来源独立计算。报告保留生成时的资料快照，后续项目变更不影响原报告。","Each source is counted independently. Later updates do not change this snapshot.")}</p>
              <ul>
                {report.scopes.map(scope => <li key={scope.id}>{scope.sourceLabel} · {scope.analyzedCount.toLocaleString()} {scope.analyzedUnit}
                  {(scope.range.from || scope.range.to) && ` · ${formatReportWindow(scope.range)}`}
                  {feedVersionParts(scope.dataVersion) && <div>{t("资料指纹","Selection fingerprint")} <code>{feedVersionParts(scope.dataVersion)?.selection}</code></div>}
                  {scope.requestedWindow && (scope.requestedWindow.from || scope.requestedWindow.to) && <div>研究窗口（截止不含） {formatReportWindow(scope.requestedWindow)}</div>}
                </li>)}
              </ul>
            </details>
            {typeof report.provenance.parentReportId === 'string' && <button type="button" className="ds-btn ds-btn--ghost"
              onClick={() => onNavigate(`/reports/${encodeURIComponent(String(report.provenance.parentReportId))}`)}>查看原报告</button>}
            {report.projectDeleted && <span>关联研究已删除，快照仍完整保留</span>}
          </header>

          {report.sections.flatMap(section=>section.accounts??[]).map(({scopeId,review})=>
            <ConsumerBoard key={scopeId} review={review} source={report.scopes.find(s=>s.id===scopeId)?.sourceLabel??scopeId}
              onOpen={(_,title,e)=>openEvidence(e.saved??[],title)} archived/>)}
          {!printing && (report.template === 'commerce' || report.template === 'custom' || report.template === 'social') && (
            <CommerceActionCard report={report} onNavigate={onNavigate} />
          )}
          {showBrief && <ReportBrief brief={brief} open={openEvidence} jump={jump} expand={() => jump("executive_summary")}/>}
          <EvidenceBreakdown items={report.evidence} open={openEvidence}/>
          {/* Finding Filter & Search Toolbar */}
          {report.sections.length > 0 && (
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
                    {en ? (k==='all'?'All findings':k) : lbl}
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
                  placeholder={t("检索章节、摘要或观点…","Search chapters, tables or findings…")}
                  aria-label={t("检索章节、摘要或观点","Search report")}
                />
                {(kindFilter !== 'all' || findingQuery.trim()) && (
                  <button type="button" className="ds-btn ds-btn--ghost" onClick={() => { setKindFilter('all'); setFindingQuery(''); }}>
                    {t("清空筛选","Clear filters")}{totalFindingsCount>0 && ` · ${matchedFindingsCount}/${totalFindingsCount}`}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Sections */}
          {(() => {
            const q = printing?'':findingQuery.trim().toLowerCase();
            const kind = printing?'all':kindFilter;
            const isFiltering = Boolean(q) || kind !== 'all';
            const renderedSections = report.sections
              .map((sec, idx) => {
                const isExec = sec.id === 'executive_summary';
                const summaryText = sec.narrative?.summary || sec.stateMessage || '';
                const paragraphs = splitReadableParagraphs(summaryText);
                const visibleFindings = distinctFindings(sec.narrative?.findings ?? []).filter(
                  (f) =>
                    (kind === 'all' || f.kind === kind) &&
                    (!q || `${f.title} ${f.text}`.toLowerCase().includes(q)),
                );
                const sectionMatchesQuery =
                  !q ||
                  `${sec.title} ${sec.narrative?.heading??''} ${summaryText}`.toLowerCase().includes(q) ||
                  sec.charts.some(c=>c.title.toLowerCase().includes(q)||c.table?.rows.some(row=>row.some(cell=>String(cell).toLowerCase().includes(q)))) ||
                  sec.sourceChecks?.some(check=>check.text.toLowerCase().includes(q)) ||
                  visibleFindings.length > 0;
                const sectionMatches = sectionMatchesQuery && (kind === 'all' || visibleFindings.length > 0);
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
                    {t("清空筛选条件","Clear filters")}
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
              const limitations = chapterLimitations(sec.warnings,sec.narrative?.limitations);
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
                        onClick={() => openEvidence(sec.evidenceIds, `${sec.narrative?.heading||sec.title} · ${t("关联原文证据","Chapter sources")}`, undefined, sec.id)}
                      >
                        {t("查看本节证据","Chapter sources")} ({sec.evidenceIds.length})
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
                    <span style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 600 }}>{t("核心主题归纳：","Topics")}</span>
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
                  <div className="rw-scope-results" key={group?.scopeId ?? sec.id} style={{ display: 'grid', gap: 12, minWidth: 0 }}>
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
                  <ReportChartRenderer readingTheme={printing ? 'light' : theme} chart={decision.table} language={en?'en':'zh'} onSelectEvidence={openEvidence}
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
                  return <ReportChartRenderer readingTheme={printing ? 'light' : theme} key={ch.id} language={en?'en':'zh'} chart={mappedChart} onSelectEvidence={openEvidence} onSelectPoint={(point) => {
                    setDrawerState(null); setPointEvidence(point);
                  }} />;
                })}
                  </div>
                ))}

                {/* Verified Findings */}
                {remaining.length > 0 && (
                  <div style={{ display: 'grid', gap: 10, marginTop: 4 }}>
                    {remaining.map((f, fi) => {
                      const meta = KIND_LABELS[f.kind] ?? { label: f.kind, color: 'var(--ds-text-secondary)', bg: 'var(--ds-surface-subtle)' };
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
                              {en?f.kind:meta.label}
                            </span>
                            <strong style={{ fontSize: 14, color: 'var(--ink)' }}>{f.title}</strong>
                          </div>
                          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--ink-3)', lineHeight: 1.68 }}>{f.text}</p>
                          {f.evidenceIds.length > 0 && (
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8, alignItems: 'center' }}>
                              <span style={{ fontSize: 11, color: 'var(--muted)' }}>{t("溯源证据：","Sources")}</span>
                              {[...new Set(f.evidenceIds)].map((eid) => (
                                <button
                                  key={eid}
                                  type="button"
                                  className="tag tag--mint"
                                  style={{ cursor: 'pointer', fontSize: 10.5, fontFamily: 'var(--font-mono)' }}
                                  onClick={() => {
                                  const {refs,sectionId}=findingContext(report.sections,f,eid,sec.id);
                                  openEvidence([eid], f.title, refs, sectionId);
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
                {!!limitations.length && (
                  <div style={{ fontSize: 12, color: 'var(--ds-warning)', background: 'var(--ds-warning-surface)', border: '1px solid var(--ds-border)', padding: '9px 13px', borderRadius: 8 }}>
                    <b>{t('口径与局限','Limitations')} </b>
                    {limitations.join(t('；',' · '))}
                  </div>
                )}
                {printing && sec.method && <p className="rw-metric-note">{t("方法与口径","Method")} · {sec.method}</p>}
                <footer className="rw-chapter-foot">
                  {sec.method && <details><summary>{t("方法与口径","Method")}</summary><p>{sec.method}</p></details>}
                  {report.sections[idx+1] && <a href={'#report-sec-'+report.sections[idx+1].id}
                    onClick={event=>{event.preventDefault();jump(report.sections[idx+1].id)}}>
                    {t('下一章','Next')} · {report.sections[idx+1].narrative?.heading || report.sections[idx+1].title} →
                  </a>}
                  <a href="#report-top">{t("回到报告开头","Back to top")} ↑</a>
                </footer>
                </div>
              </section>
            );
            });
          })()}

          {/* Collapsible Methodology & Technical Diagnostics */}
          <details className="rw-diagnostics" style={{ border: '1px solid var(--line)', borderRadius: 8, padding: '10px 14px', background: 'var(--wb-side)' }}>
            <summary style={{ cursor: 'pointer', fontSize: 12.5, fontWeight: 600, color: 'var(--muted)' }}>
              {t('展开研究方法与技术诊断（引擎、数据版本与模型记录）','Methods, data versions and model information')}
            </summary>
            <div style={{ marginTop: 10, fontSize: 12, color: 'var(--muted)', display: 'grid', gap: 6 }}>
              <div>{t('报告编号','Report')} {report.id} · {t('模式','Mode')} {report.mode} · {t('模型','Model')} {provenance.model ?? (report.mode==='pure_data'?t('纯数据统计','Data only'):t('未记录','Not recorded'))}</div>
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
          {printing && <footer className="rw-metric-note">SIFTLINE · {report.id} · {report.createdAt.slice(0,16).replace('T',' ')} UTC</footer>}
        </article>
      </div>}

      {/* Slide-over Evidence Drawer with Search */}
      {pointEvidence && <ExploreEvidenceModal studyId={pointEvidence.studyId} evidenceId={pointEvidence.evidenceId}
        title={`${pointEvidence.label} · 本数据点全部证据（${pointEvidence.total}）`}
        sampleCount={report.scopes.find((scope) => scope.studyId === pointEvidence.studyId)?.analyzedCount}
        onClose={() => setPointEvidence(null)} />}
      {drawerState && (
        <Dialog open onOpenChange={open => { if (!open) setDrawerState(null); }}>
          <DialogContent placement="right" finalFocus={drawerTrigger} data-reading-dark={dark || undefined} data-reading-theme={theme} className="rw-evidence-panel" showCloseButton={false}>
            <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--line)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--wb-purple-deep)' }}>{t("EVIDENCE SNAPSHOT · 原文证据快照","Evidence snapshot")}</div>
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
                placeholder={t("在当前证据中搜索关键词或社区…","Search text or community…")}
                aria-label={t("搜索证据快照","Search snapshots")}
              />
              <button
                type="button"
                className="ds-btn ds-btn--ghost"
                style={{ height: 30, fontSize: 11.5 }}
                onClick={() => {
                  setDrawerSearch('');
                  setDrawerSource('');
                  setDrawerState({ title: t('本报告全部原文证据','All sources'), items: report.evidence });
                }}
              >
                {t("全部","All")} ({report.evidence.length})
              </button>
            </div>
            <div className="rw-source-pick">
              {drawerSources.length>1&&<select aria-label={t('按来源筛选快照','Filter snapshots by source')} value={drawerSource} onChange={e=>setDrawerSource(e.target.value)}>
                <option value="">{t('全部来源','All sources')}</option>
                {drawerSources.map(s=><option key={s} value={s}>{s}</option>)}
              </select>}
              <span role="status">{filteredDrawerItems.length} / {drawerState.items.length} {t('条快照','snapshots')}</span>
            </div>
            <div key={drawerSource+drawerSearch} style={{ flex: 1, overflowY: 'auto', padding: 16, display: 'grid', gap: 10, alignContent: 'start' }}>
              {filteredDrawerItems.length === 0 ? (
                <div style={{ padding: 20, textAlign: 'center', color: 'var(--muted)', fontSize: 13 }}>
                  {t("暂无匹配的原文证据快照。","No matching snapshots.")}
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
                      {!evidenceContexts(ev.uses,drawerState.refs,drawerState.sectionId).some(row=>row.passage?.trim()===evidenceExcerpt(ev).trim())&&<p style={{ margin: 0, fontSize: 12.5, color: 'var(--ink-3)', lineHeight: 1.55, whiteSpace: 'pre-wrap' }}>
                        {evidenceExcerpt(ev)}
                      </p>}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11.5, color: 'var(--faint)' }}>
                        <span>{!ev.uses?.length && ev.reason} {!href && (ev.urlReason || t('暂无原文链接','Link unavailable'))}</span>
                        {href && (
                          <a href={href} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--wb-purple-deep)', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                            <span>{t("原文链接","Original")}</span>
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
