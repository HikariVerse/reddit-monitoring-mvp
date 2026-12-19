import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  FileCheck2,
  LoaderCircle,
  Pause,
  Play,
  Sparkles,
} from 'lucide-react';
import { useI18n } from '@/i18n/translations';
import { Button } from '../ui/button';
import { EXPLORE_PANEL_META, EXPLORE_SHORT_NAMES } from './explorePanelMeta';
import { ExploreWalkthrough } from './ExploreWalkthrough';
import { MethodIllustration } from './ResearchMethods';
import './explore-progress.css';

type AtlasChapter = 'brief' | 'evidence' | 'views' | 'report';
const ATLAS_CHAPTERS: AtlasChapter[] = ['brief', 'evidence', 'views', 'report'];
const INK = 'var(--ds-signal)';
const FAINT = 'var(--ds-border)';
const ACCENT = 'var(--ds-brand-accent)';
const PAPER = 'var(--ds-surface)';
const SOFT = 'var(--ds-border-soft)';

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function ElapsedClock({ startedAt, active = true }: { startedAt?: string | null; active?: boolean }) {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    const now = Date.now();
    const parsed = startedAt ? Date.parse(startedAt) : NaN;
    const baseMs =
      Number.isFinite(parsed) && parsed <= now + 5000 && now - parsed < 6 * 3600 * 1000
        ? Math.min(parsed, now)
        : now;
    const sync = () => setSeconds(Math.max(0, Math.floor((Date.now() - baseMs) / 1000)));
    const initTimer = window.setTimeout(sync, 0);
    if (!active) return () => window.clearTimeout(initTimer);
    const timer = window.setInterval(sync, 1000);
    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(timer);
    };
  }, [startedAt, active]);

  return (
    <span className="xp-elapsed" title="已运行耗时">
      <Clock3 size={14} aria-hidden="true" />
      {formatClock(seconds)}
    </span>
  );
}

function AtlasGraphic({ chapter }: { chapter: AtlasChapter }) {
  const { t } = useI18n();
  return (
    <svg viewBox="0 0 408 154" className="walk-figure" aria-hidden="true" focusable="false">
      <rect x="0" y="0" width="408" height="154" rx="12" fill="var(--ds-selected)" opacity=".68" />

      {chapter === 'brief' && (
        <>
          <rect x="16" y="16" width="234" height="122" rx="9" fill={PAPER} stroke={FAINT} />
          <text x="32" y="40">{t('Key findings & balance', '核心判断与正反证据')}</text>
          {[
            { y: 56, support: 126, counter: 34, label: t('Support', '支持') },
            { y: 92, support: 96, counter: 58, label: t('Split', '分歧') },
          ].map((row, idx) => (
            <g key={row.y}>
              <rect x="32" y={row.y} width="198" height="24" rx="5" fill="var(--ds-surface-subtle)" />
              <rect className="walk-bar" x="38" y={row.y + 7} width={row.support} height="10" rx="3" fill={INK} opacity={idx ? 0.78 : 1} />
              <rect
                className="walk-bar"
                x={42 + row.support}
                y={row.y + 7}
                width={row.counter}
                height="10"
                rx="3"
                fill="var(--ds-danger, #c44a3a)"
                opacity=".72"
              />
            </g>
          ))}
          <rect x="260" y="16" width="132" height="122" rx="9" fill={PAPER} stroke={FAINT} />
          <text x="275" y="40">{t('Audit gate', '核验结论')}</text>
          <circle className="walk-halo" cx="326" cy="82" r="24" fill={INK} opacity=".14" />
          <circle cx="326" cy="82" r="18" fill={ACCENT} stroke={INK} strokeWidth="2.2" />
          <path className="walk-line" pathLength="1" d="M317 82 l6 6 12-13" fill="none" stroke={INK} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
          <text x="326" y="122" textAnchor="middle" fill={INK}>
            {t('Traceable', '逐条可溯源')}
          </text>
        </>
      )}

      {chapter === 'evidence' && (
        <>
          <rect x="16" y="22" width="144" height="110" rx="9" fill={PAPER} stroke={FAINT} />
          <text x="30" y="46">{t('Claim point', '研究结论')}</text>
          <rect x="28" y="58" width="120" height="26" rx="6" fill="var(--ds-selected)" stroke={INK} strokeOpacity=".35" />
          <rect x="38" y="67" width="76" height="8" rx="3" fill={INK} />
          <path d="M34 100h88 M34 114h62" stroke={FAINT} strokeLinecap="round" strokeWidth="5" />
          <path className="walk-line" pathLength="1" d="M148 71 H206 M199 64 l7 7 -7 7" fill="none" stroke={INK} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          <g className="walk-drawer">
            <rect x="218" y="12" width="174" height="130" rx="9" fill={PAPER} stroke={FAINT} />
            <text x="234" y="36">{t('Verbatim drawer', '原话抽屉核验')}</text>
            <rect x="234" y="46" width="54" height="18" rx="9" fill="var(--ds-selected)" />
            <text x="261" y="59" textAnchor="middle" fill={INK}>
              {t('Support', '支持')}
            </text>
            <rect x="294" y="46" width="54" height="18" rx="9" fill="var(--ds-surface-subtle)" />
            <text x="321" y="59" textAnchor="middle">
              {t('Counter', '反向')}
            </text>
            <rect className="walk-bar" x="234" y="75" width="142" height="22" rx="4" fill={ACCENT} />
            <text x="242" y="90" fill="var(--ds-on-brand-accent)">
              {t('“Switched after update…”', '“涨价后已正式取消订阅”')}
            </text>
            <path d="M236 112h112 M236 124h78" stroke={FAINT} strokeLinecap="round" strokeWidth="5" />
          </g>
          <path className="walk-pointer" d="M126 73l5 22 5-6 6 8 4-3-6-8 8-2Z" stroke={PAPER} strokeWidth="1.5" fill={INK} />
        </>
      )}

      {chapter === 'views' && (
        <>
          <rect x="16" y="16" width="184" height="122" rx="9" fill={PAPER} stroke={FAINT} />
          <text x="30" y="39">{t('Timeline & paths', '演进与路径')}</text>
          <path d="M30 62H184 M30 88H184 M30 114H184" stroke={SOFT} strokeDasharray="3 3" />
          <path d="M30 106 L58 92 86 98 114 70 144 79 180 54 V114 H30Z" fill={INK} opacity=".1" />
          <path className="walk-line" pathLength="1" d="M30 106 L58 92 86 98 114 70 144 79 180 54" fill="none" stroke={INK} strokeWidth="2.8" strokeLinejoin="round" strokeLinecap="round" />
          <circle className="walk-halo" cx="114" cy="70" r="10" fill={INK} opacity=".16" />
          <circle cx="114" cy="70" r="4.5" fill={ACCENT} stroke={INK} strokeWidth="2" />

          <rect x="210" y="16" width="182" height="122" rx="9" fill={PAPER} stroke={FAINT} />
          <text x="224" y="39">{t('Entity network', '关系与分歧网络')}</text>
          <path
            className="walk-line"
            pathLength="1"
            d="M250 76 L300 58 L352 72 L300 96 Z M300 58 L300 96 M250 76 L352 72 M300 96 L264 118 M300 96 L346 116"
            fill="none"
            stroke={INK}
            strokeWidth="1.8"
            strokeOpacity=".65"
          />
          {[
            [300, 58, 7, ACCENT],
            [250, 76, 6, PAPER],
            [352, 72, 6, PAPER],
            [300, 96, 8, INK],
            [264, 118, 5, PAPER],
            [346, 116, 5, PAPER],
          ].map(([cx, cy, r, fill], idx) => (
            <circle
              key={`${cx}-${cy}`}
              className="walk-node"
              style={{ animationDelay: `${idx * 110}ms` }}
              cx={cx as number}
              cy={cy as number}
              r={r as number}
              fill={fill as string}
              stroke={INK}
              strokeWidth="2"
            />
          ))}
        </>
      )}

      {chapter === 'report' && (
        <>
          {[
            t('Findings', '研究摘要'),
            t('Counter-cases', '原话反例'),
            t('14-dim stats', '14 维统计'),
          ].map((label, i) => (
            <g key={label}>
              <rect x="20" y={16 + 43 * i} width="132" height="34" rx="7" fill={PAPER} stroke={FAINT} />
              <circle cx="38" cy={33 + 43 * i} r="5.5" fill={i === 1 ? ACCENT : INK} stroke={INK} strokeWidth="1.5" opacity={i === 2 ? 0.65 : 1} />
              <text x="52" y={37 + 43 * i}>{label}</text>
            </g>
          ))}
          <path className="walk-line" pathLength="1" d="M160 33h14q10 0 10 10v66q0 10-10 10h-14 M160 76h50m-6-6 6 6-6 6" strokeWidth="2.2" stroke={INK} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="222" y="10" width="166" height="134" rx="9" fill={PAPER} stroke={FAINT} />
          <text x="238" y="36">{t('Verified report', '可溯源交付报告')}</text>
          <path d="M238 48h96" stroke={FAINT} strokeWidth="5" strokeLinecap="round" />
          {[18, 30, 22, 40, 28].map((h, i) => (
            <rect
              key={`${h}-${i}`}
              className="walk-bar"
              x={238 + 26 * i}
              y={104 - h}
              width="18"
              height={h}
              rx="2.5"
              fill={i === 3 ? ACCENT : INK}
              opacity={i === 3 ? 1 : 0.85}
            />
          ))}
          <path d="M238 118h122 M238 130h86" stroke={FAINT} strokeLinecap="round" strokeWidth="5" />
        </>
      )}
    </svg>
  );
}

export function AtlasWalkthrough() {
  const { t } = useI18n();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  const [hover, setHover] = useState(false);

  const tips: Record<AtlasChapter, [string, string]> = {
    brief: [
      t('Read conclusions with counter-evidence', '先看核心判断，再看正反分歧'),
      t(
        'Every conclusion separates supporting excerpts from counter-examples and marks whether evidence passes review.',
        '每条核心结论都会明确区分支持原话与反向反例，并标明是否通过证据充分性核验。',
      ),
    ],
    evidence: [
      t('Jump from any point to original posts', '点任意数据点，直达原话抽屉'),
      t(
        'Click any finding or chart cell to inspect exact passages, thread context and stance tags without losing your place.',
        '点击任意结论或图表单元格，右侧抽屉即刻展开原始发言、所属讨论串与立场标记，可一键收藏入库。',
      ),
    ],
    views: [
      t('Switch between 7 research views & 14 stats', '左侧自由切换 7 维研究与 14 维统计'),
      t(
        'Inspect timelines, causal paths, entity networks and commercial judgments, or compute 14 statistical panels on the same excerpts.',
        '可在时间演进、因果路径、关系网络与商业判断间切换，也可一键对同批精读样本计算 14 类统计面板。',
      ),
    ],
    report: [
      t('Export charts or generate a full report', '导出图表数据，或一键生成正式报告'),
      t(
        'Export any chart as PNG/CSV, save the study into Projects, or generate a traceable executive report directly.',
        '支持图表 PNG/CSV 导出、保存到研究项目持续追踪，或直接承接为带原文溯源的正式交付报告。',
      ),
    ],
  };

  const move = (by: number) => {
    setPaused(true);
    setIndex((i) => (i + by + ATLAS_CHAPTERS.length) % ATLAS_CHAPTERS.length);
  };

  useEffect(() => {
    if (paused || hover) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setIndex((i) => (i + 1) % ATLAS_CHAPTERS.length);
    }, 8000);
    return () => window.clearInterval(timer);
  }, [paused, hover]);

  const chapter = ATLAS_CHAPTERS[index];

  return (
    <section
      className="walkthrough"
      aria-label={t('Research reading guide', '智能研究阅读指南')}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={(e) => {
        if (e.target.matches(':focus-visible')) setPaused(true);
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          move(e.key === 'ArrowLeft' ? -1 : 1);
        }
      }}
    >
      <header>
        <strong>{t('Research guide', '智能研究阅读指南')}</strong>
        <span>{t('Animated guide', '动态指引')}</span>
        <div className="walk-controls">
          <button type="button" onClick={() => move(-1)} aria-label={t('Previous tip', '上一条指南')}>
            <ChevronLeft size={16} />
          </button>
          <small>
            {index + 1} / {ATLAS_CHAPTERS.length}
          </small>
          <button type="button" onClick={() => move(1)} aria-label={t('Next tip', '下一条指南')}>
            <ChevronRight size={16} />
          </button>
          <button
            type="button"
            aria-label={paused ? t('Play guide', '自动播放指南') : t('Pause guide', '暂停指南')}
            onClick={() => {
              setPaused(!paused);
              setHover(false);
            }}
          >
            {paused ? <Play size={13} /> : <Pause size={13} />}
          </button>
        </div>
      </header>
      <div key={chapter} className="walk-slide">
        <AtlasGraphic chapter={chapter} />
        <h3>{tips[chapter][0]}</h3>
        <p>{tips[chapter][1]}</p>
      </div>
      <div className="walk-tabs" role="group" aria-label={t('Choose a guide chapter', '选择指引章节')}>
        {[t('Brief', '看结论'), t('Quotes', '查原话'), t('Views', '切视角'), t('Report', '做报告')].map((name, i) => (
          <button type="button" key={name} aria-pressed={i === index} onClick={() => move(i - index)}>
            {name}
            {i === index && <ArrowRight aria-hidden="true" size={12} />}
          </button>
        ))}
      </div>
    </section>
  );
}

interface AtlasPhase {
  key: string;
  label: string;
  start: number;
  end: number;
  desc: string;
}

const ATLAS_PHASES: AtlasPhase[] = [
  { key: 'scope', label: '核对范围', start: 0, end: 6, desc: '核对来源权限、归档版本与研究检索规划' },
  { key: 'retrieve', label: '检索原声', start: 6, end: 72, desc: '多轮召回候选发言、去重并与原文逐批对齐' },
  { key: 'verify', label: '分析与核验', start: 72, end: 96, desc: '语义归并、条件路径对照及正反例充分性核验' },
  { key: 'save', label: '保存成果', start: 96, end: 100, desc: '写入研究快照、原话索引与可溯源证据点' },
];

function phasePercent(totalPercent: number, start: number, end: number): number {
  if (totalPercent >= end) return 100;
  if (totalPercent <= start) return 0;
  return Math.max(4, Math.min(99, Math.round(((totalPercent - start) / (end - start)) * 100)));
}

export interface AtlasRunProgressProps {
  title?: string;
  stageLabel?: string;
  state?: string;
  percent?: number;
  createdAt?: string | null;
  errorMessage?: string | null;
  studyId?: string | null;
  onOpenStudy?: (studyId: string) => void;
  onManageRun?: () => void;
}

export function AtlasRunProgress({
  title,
  stageLabel,
  state,
  percent: rawPercent,
  createdAt,
  errorMessage,
  studyId,
  onOpenStudy,
  onManageRun,
}: AtlasRunProgressProps) {
  const terminalFailed = state === 'failed' || state === 'canceled' || state === 'needs_action';
  const terminalReady = state === 'ready' || state === 'pure_data_ready';
  const isRunning = !terminalFailed && !terminalReady;
  const percent = terminalReady ? 100 : Math.max(0, Math.min(100, Math.round(rawPercent ?? 0)));
  const activeHeadline = stageLabel || (terminalReady ? '研究快照已就绪' : '正在恢复研究进度…');

  const [history, setHistory] = useState<Array<{ time: string; label: string; percent: number }>>([]);

  useEffect(() => {
    if (!stageLabel) return;
    const timer = window.setTimeout(() => {
      setHistory((prev) => {
        const last = prev.at(-1);
        if (last && last.label === stageLabel && last.percent === percent) return prev;
        const now = new Date();
        const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
        return [...prev.slice(-5), { time, label: stageLabel, percent }];
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [stageLabel, percent]);

  return (
    <div className="xp-container">
      <div className="xp-layout">
        <section className="xp-monitor" aria-label="智能研究进度" aria-live="polite">
          <header>
            <div>
              <small>正在开展智能研究 · Atlas 原声核验引擎</small>
              <h2>{title || '智能研究任务'}</h2>
            </div>
            <ElapsedClock startedAt={createdAt} active={isRunning} />
          </header>

          <div className="xp-headline">
            <strong role="status">
              {terminalReady ? (
                <CheckCircle2 size={17} aria-hidden="true" />
              ) : terminalFailed ? (
                <AlertCircle size={17} aria-hidden="true" />
              ) : (
                <LoaderCircle size={17} className="xp-spin" aria-hidden="true" />
              )}
              {activeHeadline}
            </strong>
            <b>{percent}%</b>
          </div>

          <div
            role="progressbar"
            aria-label="研究总体进度"
            aria-valuenow={percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuetext={`${percent}% · ${activeHeadline}`}
            className={`xp-track xp-main-track${isRunning ? ' is-animated' : ''}`}
          >
            <i style={{ width: `${Math.max(percent, isRunning ? 2 : 0)}%` }} />
            <span className="xp-tick" style={{ left: '6%' }} aria-hidden="true" />
            <span className="xp-tick" style={{ left: '72%' }} aria-hidden="true" />
            <span className="xp-tick" style={{ left: '96%' }} aria-hidden="true" />
          </div>

          <ol className="xp-steps">
            {ATLAS_PHASES.map((phase, idx) => {
              const done = terminalReady || percent >= phase.end;
              const active = !done && percent >= phase.start && !terminalFailed;
              const detail = done
                ? '已完成'
                : active
                  ? stageLabel && stageLabel.length <= 18
                    ? stageLabel
                    : '进行中'
                  : '等待中';
              return (
                <li key={phase.key} data-state={done ? 'done' : active ? 'active' : 'waiting'}>
                  <span>{done ? <Check aria-hidden="true" size={13} /> : idx + 1}</span>
                  <div>
                    <b>{phase.label}</b>
                    <small>{detail}</small>
                  </div>
                </li>
              );
            })}
          </ol>

          <ul className="xp-sources rp-phases" aria-label="研究阶段明细">
            {ATLAS_PHASES.map((phase) => {
              const subPct = terminalReady ? 100 : phasePercent(percent, phase.start, phase.end);
              const done = subPct >= 100;
              const active = !done && percent >= phase.start && !terminalFailed;
              return (
                <li key={phase.key} className="xp-source rp-phase-row" data-status={done ? 'done' : active ? 'busy' : 'waiting'}>
                  <div className="xp-source-head">
                    <b>{phase.label}</b>
                    <span>{active && stageLabel ? stageLabel : phase.desc}</span>
                    <strong>{done ? '100%' : active ? `${subPct}%` : '待开始'}</strong>
                  </div>
                  <div className={`xp-track${active ? ' is-animated' : ''}`} aria-hidden="true">
                    <i style={{ width: `${subPct}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>

          {history.length > 0 && (
            <div className="rp-log" aria-label="近期进度记录">
              <div className="rp-log-head">
                <Sparkles size={13} aria-hidden="true" />
                <span>实时执行动态</span>
              </div>
              <ul>
                {history.slice(-4).map((entry, idx) => (
                  <li key={`${entry.time}-${entry.label}-${idx}`}>
                    <time>{entry.time}</time>
                    <span>{entry.label}</span>
                    <b>{entry.percent}%</b>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {errorMessage && (
            <p role="alert" className="rp-error">
              <AlertCircle size={15} aria-hidden="true" />
              <span>{errorMessage}</span>
            </p>
          )}

          <div className="rp-footer">
            <small className="xp-caption">
              进度按实际检索轮次与核验步骤更新；可离开此页面，稍后通过任务链接继续查看。
            </small>
            <div className="rp-actions">
              {studyId && onOpenStudy && (
                <Button type="button" size="sm" variant="brand" onClick={() => onOpenStudy(studyId)}>
                  <FileCheck2 size={14} />
                  打开已保存的快照
                </Button>
              )}
              {onManageRun && (
                <Button type="button" size="sm" variant="outline" onClick={onManageRun}>
                  管理任务
                </Button>
              )}
            </div>
          </div>
        </section>

        <AtlasWalkthrough />
      </div>
    </div>
  );
}

const ALL_PANEL_ITEMS = Object.values(EXPLORE_PANEL_META);

export interface StatsComputeProgressProps {
  title?: string;
  evidenceCount: number;
  running: boolean;
  failed: boolean;
  canWrite: boolean;
  updatedAt?: string | null;
  error?: string | null;
  onStart?: () => void;
}

export function StatsComputeProgress({
  title,
  evidenceCount,
  running,
  failed,
  canWrite,
  updatedAt,
  error,
  onStart,
}: StatsComputeProgressProps) {
  return (
    <div className="xp-container">
      <div className="xp-layout">
        <section className="xp-monitor" aria-label="14 维统计计算进度" role="status" aria-live="polite">
          <header>
            <div>
              <small>精读样本统计 · 本地 14 维统计引擎</small>
              <h2>{running ? '正在计算 14 类统计面板' : failed ? '统计面板未完成' : '计算 14 类统计面板'}</h2>
            </div>
            {running && <ElapsedClock startedAt={updatedAt} active />}
          </header>

          {running ? (
            <>
              <div className="xp-headline">
                <strong>
                  <LoaderCircle size={17} className="xp-spin" aria-hidden="true" />
                  基于 {evidenceCount.toLocaleString()} 条精读原文去重并计算 14 维统计
                </strong>
                <span className="rp-pill">本地计算中</span>
              </div>
              <div
                role="progressbar"
                aria-label="正在计算 14 类统计面板"
                aria-valuetext="正在本地去重并计算 14 类统计面板"
                className="xp-track xp-main-track is-indeterminate"
              >
                <i />
              </div>
              <ol className="xp-steps">
                <li data-state="done">
                  <span>
                    <Check size={13} aria-hidden="true" />
                  </span>
                  <div>
                    <b>读入精读原文</b>
                    <small>{evidenceCount.toLocaleString()} 条片段</small>
                  </div>
                </li>
                <li data-state="active">
                  <span>2</span>
                  <div>
                    <b>去重与归一化</b>
                    <small>按主题与日期归档</small>
                  </div>
                </li>
                <li data-state="active">
                  <span>3</span>
                  <div>
                    <b>14 维指标统计</b>
                    <small>本地引擎并行计算</small>
                  </div>
                </li>
                <li data-state="waiting">
                  <span>4</span>
                  <div>
                    <b>关联原文证据</b>
                    <small>完成后自动展示</small>
                  </div>
                </li>
              </ol>
            </>
          ) : (
            <div className="rp-idle-body">
              <MethodIllustration index={0} />
              <div>
                <p>
                  使用{title ? `「${title}」` : '本次'}精读的 <b>{evidenceCount.toLocaleString()}</b>{' '}
                  条原文片段，在本地去重后计算完整的 14 类统计面板（含声量趋势、口碑极性、体验痛点、竞品比较与价格带）。
                </p>
                <div className="rp-actions">
                  {canWrite && onStart ? (
                    <Button type="button" size="sm" variant="brand" onClick={onStart}>
                      {failed ? '重试计算 14 维统计' : '开始计算 14 维统计面板'}
                    </Button>
                  ) : (
                    <small>当前为只读模式，无法发起新的统计计算。</small>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="rp-panel-block">
            <div className="rp-log-head">
              <Sparkles size={13} aria-hidden="true" />
              <span>{running ? '正在生成的 14 类统计维度' : '将生成的 14 类统计维度'}</span>
            </div>
            <ul className={`rp-panel-grid${running ? ' is-running' : ''}`}>
              {ALL_PANEL_ITEMS.map((meta, idx) => (
                <li key={meta.id} style={{ animationDelay: `${idx * 90}ms` }}>
                  {running ? <LoaderCircle size={12} className="xp-spin" aria-hidden="true" /> : <Check size={12} aria-hidden="true" />}
                  <span>{EXPLORE_SHORT_NAMES[meta.id]}</span>
                </li>
              ))}
            </ul>
          </div>

          {error && (
            <p role="alert" className="rp-error">
              <AlertCircle size={15} aria-hidden="true" />
              <span>{error}</span>
            </p>
          )}

          <small className="xp-caption">
            仅在本地对本次精读样本统计，不消耗模型额度；统计完成后将自动切换至交互式 14 维面板。
          </small>
        </section>

        <ExploreWalkthrough />
      </div>
    </div>
  );
}

export function ExploreLoadingCard({
  title,
  subtitle,
  compact = false,
}: {
  title: string;
  subtitle?: string;
  compact?: boolean;
}) {
  return (
    <div className={`rp-loading-card${compact ? ' is-compact' : ''}`} role="status" aria-live="polite">
      <div className="rp-loading-head">
        <LoaderCircle size={17} className="xp-spin" aria-hidden="true" />
        <div>
          <strong>{title}</strong>
          {subtitle && <small>{subtitle}</small>}
        </div>
      </div>
      <div className="xp-track is-indeterminate" aria-hidden="true">
        <i />
      </div>
    </div>
  );
}
