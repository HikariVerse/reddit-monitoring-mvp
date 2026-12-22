import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Calculator,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ShoppingBag,
  Sparkles,
  Tag,
  Trophy,
} from 'lucide-react';
import type { ExploreAnalyzeResponse, ExplorePanelId } from '../../../../../packages/contracts/src/explore';
import type { ReportDetailDto } from '../../api/reports';
import { useI18n } from '../../i18n/translations';
import './commerce-action-card.css';

type Row = Record<string, unknown>;

function asRows(value: unknown): Row[] {
  return Array.isArray(value) ? (value.filter((x): x is Row => Boolean(x && typeof x === 'object'))) : [];
}

function rowLabel(row: Row): string {
  for (const key of ['label', 'name', 'brand', 'attribute', 'topic', 'category']) {
    const v = row[key];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return '';
}

function rowCount(row: Row): number {
  for (const key of ['documents', 'size', 'count', 'mentions']) {
    const v = row[key];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
  }
  return 0;
}

interface ExtractedDecision {
  topic: string;
  sampleNote: string;
  sellingPoints: string[];
  painRedlines: string[];
  priceAnchors: string[];
  competitors: string[];
  suggestedUsdPrice?: number;
  topPain?: string;
}

function extractFromExplore(study: ExploreAnalyzeResponse): ExtractedDecision {
  const byPanel = new Map(study.panels.map((p) => [p.panel_id, p]));
  const metricData = (panelId: ExplorePanelId, metricId: string): Row | undefined => {
    const m = byPanel.get(panelId)?.metrics.find((x) => x.metric_id === metricId);
    return m?.data as Row | undefined;
  };

  // 1. Selling points / demand (P10 OD05 + P14 positive attributes)
  const sellingPoints: string[] = [];
  const od05 = metricData('P10', 'OD05');
  for (const r of asRows(od05?.clusters ?? od05?.groups).sort((a, b) => rowCount(b) - rowCount(a)).slice(0, 3)) {
    const lbl = rowLabel(r);
    if (lbl) sellingPoints.push(`${lbl}（${rowCount(r)} 条主动诉求）`);
  }
  const mi19 = metricData('P14', 'MI19');
  for (const r of asRows(mi19?.attributes ?? mi19?.items)
    .filter((x) => Number(x.positive ?? 0) > Number(x.negative ?? 0))
    .sort((a, b) => Number(b.positive ?? 0) - Number(a.positive ?? 0))
    .slice(0, 2)) {
    const lbl = rowLabel(r);
    if (lbl && sellingPoints.length < 4) sellingPoints.push(`正向属性：${lbl}（正面 ${Number(r.positive ?? 0)} 条）`);
  }
  const pr02 = metricData('P10', 'PR02');
  if (!sellingPoints.length && typeof pr02?.documents === 'number' && pr02.documents > 0) {
    sellingPoints.push(`主动选购/推荐诉求共 ${pr02.documents} 条，可优先回查原声提炼首屏卖点`);
  }

  // 2. Pain redlines (P11 OD06 + P09 SL09)
  const painRedlines: string[] = [];
  let topPain: string | undefined;
  const od06 = metricData('P11', 'OD06');
  const painRows = asRows(od06?.issue_groups ?? od06?.clusters).sort((a, b) => rowCount(b) - rowCount(a));
  for (const r of painRows.slice(0, 3)) {
    const lbl = rowLabel(r);
    if (lbl) {
      if (!topPain) topPain = lbl;
      painRedlines.push(`${lbl}（${rowCount(r)} 条提及）`);
    }
  }
  const sl09 = metricData('P09', 'SL09');
  if (typeof sl09?.negative_rate === 'number' && typeof sl09?.denominator === 'number' && sl09.denominator >= 5) {
    painRedlines.push(`明确评价负面占比 ${(sl09.negative_rate * 100).toFixed(1)}%（分母 ${sl09.denominator} 条）`);
  }

  // 3. Price anchors (P12 MI24)
  const priceAnchors: string[] = [];
  let suggestedUsdPrice: number | undefined;
  const mi24 = metricData('P12', 'MI24');
  for (const c of asRows(mi24?.cohorts).slice(0, 3)) {
    const currency = typeof c.currency === 'string' ? c.currency : '';
    const median = typeof c.median === 'number' ? c.median : undefined;
    const p25 = typeof c.p25 === 'number' ? c.p25 : undefined;
    const p75 = typeof c.p75 === 'number' ? c.p75 : undefined;
    const cnt = rowCount(c);
    const role = typeof c.role === 'string' ? c.role : typeof c.label === 'string' ? c.label : '';
    if (median !== undefined) {
      if (!suggestedUsdPrice && (!currency || currency.toUpperCase() === 'USD') && median >= 10 && median <= 3000) {
        suggestedUsdPrice = Math.round(median);
      }
      const range = p25 !== undefined && p75 !== undefined ? `（P25–P75: ${p25.toFixed(0)}–${p75.toFixed(0)}）` : '';
      priceAnchors.push(`${currency || '金额'} 中位 ${median.toFixed(0)}${range}${role ? ` · ${role}` : ''}${cnt ? ` · ${cnt} 条` : ''}`);
    }
  }

  // 4. Competitors (P13 MI05)
  const competitors: string[] = [];
  const mi05 = metricData('P13', 'MI05');
  for (const b of asRows(mi05?.brands).sort((a, b2) => rowCount(b2) - rowCount(a)).slice(0, 4)) {
    const lbl = rowLabel(b);
    if (lbl) competitors.push(`${lbl}（${rowCount(b)} 条讨论）`);
  }

  return {
    topic: study.query || study.sourceProfile.sourceLabel,
    sampleNote: `${study.sourceProfile.sourceLabel} · ${study.sourceProfile.analyzedDocuments.toLocaleString()} 条有效样本`,
    sellingPoints,
    painRedlines,
    priceAnchors,
    competitors,
    suggestedUsdPrice,
    topPain,
  };
}

function extractFromReport(report: ReportDetailDto): ExtractedDecision {
  const sellingPoints: string[] = [];
  const painRedlines: string[] = [];
  const priceAnchors: string[] = [];
  const competitors: string[] = [];
  let suggestedUsdPrice: number | undefined;
  let topPain: string | undefined;

  for (const sec of report.sections) {
    const findings = sec.narrative?.findings ?? [];
    for (const f of findings) {
      const line = `${f.title}${f.text ? `：${f.text.slice(0, 72)}${f.text.length > 72 ? '…' : ''}` : ''}`;
      if (f.kind === 'recommendation' && sellingPoints.length < 4) {
        sellingPoints.push(line);
      } else if (/退货|痛点|负面|差评|抱怨|缺陷|故障|问题|return|pain|complaint|defect/i.test(`${sec.title} ${f.title} ${f.text}`)) {
        if (!topPain) topPain = f.title;
        if (painRedlines.length < 4) painRedlines.push(line);
      } else if (/价格|预算|定价|金额|\$|USD|price|budget/i.test(`${sec.title} ${f.title} ${f.text}`)) {
        if (priceAnchors.length < 3) priceAnchors.push(line);
        if (!suggestedUsdPrice) {
          const match = `${f.title} ${f.text}`.match(/\$\s?(\d{2,4})/);
          if (match) suggestedUsdPrice = Number(match[1]);
        }
      } else if (/品牌|竞品|对比|brand|competitor/i.test(`${sec.title} ${f.title}`)) {
        if (competitors.length < 4) competitors.push(f.title);
      }
    }
    if (sec.metrics?.length) {
      for (const m of sec.metrics) {
        if (/品牌|竞品/i.test(m.label) && competitors.length < 4 && m.formatted) {
          competitors.push(`${m.label}：${m.formatted}`);
        } else if (/价格|中位价/i.test(m.label) && priceAnchors.length < 3 && m.formatted) {
          priceAnchors.push(`${m.label}：${m.formatted}`);
        }
      }
    }
  }

  const scopeTopic = report.scopes[0]?.query || report.title;
  const scopeSample = report.scopes
    .map((s) => `${s.sourceLabel} ${s.analyzedCount.toLocaleString()} ${s.analyzedUnit}`)
    .join(' · ');

  return {
    topic: scopeTopic,
    sampleNote: scopeSample || report.subtitle,
    sellingPoints,
    painRedlines,
    priceAnchors,
    competitors,
    suggestedUsdPrice,
    topPain,
  };
}

function toListingMarkdown(data: ExtractedDecision): string {
  const fmt = (items: string[], fallback: string) =>
    items.length ? items.map((x) => `- ${x}`).join('\n') : `- ${fallback}`;
  return [
    `# 跨境电商 Listing 优化与选品决策清单 · ${data.topic}`,
    ``,
    `> 数据来源：${data.sampleNote}（社区讨论样本用于运营线索与预期管理，不直接等同平台销量或退货率）`,
    ``,
    `## 1. Listing 首屏核心卖点参考`,
    fmt(data.sellingPoints, '当前样本中暂未提取到足够显式正向诉求，建议核查原声补采。'),
    ``,
    `## 2. 差评与退货避坑红线（详情页预期管理 / 品控）`,
    fmt(data.painRedlines, '当前样本中暂未发现集中痛点簇，建议结合反例继续复核。'),
    ``,
    `## 3. 消费者价格锚点参考`,
    fmt(data.priceAnchors, '当前样本未检出可比价格组，请在单品利润沙盘中结合类目竞品手动设定售价。'),
    ``,
    `## 4. 主要对标竞品`,
    fmt(data.competitors, '当前样本中品牌共现较少，可拓展竞品名称检索。'),
  ].join('\n');
}

export function CommerceActionCard({
  study,
  report,
  onNavigate,
}: {
  study?: ExploreAnalyzeResponse;
  report?: ReportDetailDto;
  onNavigate?: (path: string) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(true);
  const [copied, setCopied] = useState(false);

  const data = useMemo(() => {
    if (study) return extractFromExplore(study);
    if (report) return extractFromReport(report);
    return null;
  }, [study, report]);

  if (!data) return null;
  const hasAnySignal =
    data.sellingPoints.length > 0 ||
    data.painRedlines.length > 0 ||
    data.priceAnchors.length > 0 ||
    data.competitors.length > 0;
  if (!hasAnySignal && study && study.sourceProfile.analyzedDocuments < 2) return null;

  const simulatorHref = (() => {
    const qs = new URLSearchParams();
    if (data.topic) qs.set('topic', data.topic.slice(0, 80));
    if (data.topPain) qs.set('pain', data.topPain.slice(0, 80));
    if (data.suggestedUsdPrice) qs.set('price', String(data.suggestedUsdPrice));
    if (study?.studyId) qs.set('studyId', study.studyId);
    if (report?.id) qs.set('reportId', report.id);
    return `/simulator?${qs.toString()}`;
  })();

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(toListingMarkdown(data));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure silently
    }
  };

  return (
    <section className="cac-card" aria-label={t('Cross-border e-commerce action card', '跨境电商落地决策卡')}>
      <div className="cac-head">
        <div className="cac-title-wrap">
          <div className="cac-icon" aria-hidden="true">
            <ShoppingBag size={16} />
          </div>
          <div>
            <h3>{t('E-Commerce Listing & Pricing Action Brief', '跨境电商落地决策卡 · Listing 卖点、避坑红线与定价衔接')}</h3>
            <small>{data.sampleNote}</small>
          </div>
        </div>
        <div className="cac-actions">
          <button type="button" className="ds-btn ds-btn--ghost" onClick={() => void handleCopy()}>
            {copied ? <Check size={13} /> : <Copy size={13} />}
            <span>{copied ? t('Copied checklist', '已复制清单') : t('Copy Listing Checklist (.md)', '复制 Listing 优化清单')}</span>
          </button>
          {onNavigate && (
            <button type="button" className="ds-btn ds-btn--brand" onClick={() => onNavigate(simulatorHref)}>
              <Calculator size={13} />
              <span>{t('Simulate Profit & Returns', '一键带入利润沙盘')}</span>
              <ArrowUpRight size={13} />
            </button>
          )}
          <button
            type="button"
            className="ds-btn ds-btn--quiet"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        </div>
      </div>

      {open && (
        <>
          <div className="cac-grid">
            <div className="cac-col">
              <div className="cac-col-head">
                <span><Sparkles size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />{t('Hero Selling Points', 'Listing 首屏卖点参考')}</span>
              </div>
              {data.sellingPoints.length ? (
                <ul className="cac-list">
                  {data.sellingPoints.map((item) => <li key={item}>{item}</li>)}
                </ul>
              ) : (
                <p className="cac-empty">{t('No explicit demand clusters extracted in this slice. Check P10/P14 panels or original passages.', '当前切面暂未聚合出显式正向诉求簇，可查看 P10/P14 面板或回查原声。')}</p>
              )}
            </div>

            <div className="cac-col">
              <div className="cac-col-head is-warn">
                <span><AlertTriangle size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />{t('Pain & Return Redlines', '差评与退货避坑红线')}</span>
              </div>
              {data.painRedlines.length ? (
                <ul className="cac-list">
                  {data.painRedlines.map((item) => <li key={item}>{item}</li>)}
                </ul>
              ) : (
                <p className="cac-empty">{t('No concentrated defect cluster detected. Verify counter-examples before finalizing QC.', '暂未检出集中缺陷主题，建议查看 P11 面板与反例核实潜在风险。')}</p>
              )}
            </div>

            <div className="cac-col">
              <div className="cac-col-head">
                <span><Tag size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />{t('Buyer Price Anchors', '消费者价格锚点')}</span>
              </div>
              {data.priceAnchors.length ? (
                <ul className="cac-list">
                  {data.priceAnchors.map((item) => <li key={item}>{item}</li>)}
                </ul>
              ) : (
                <p className="cac-empty">{t('No comparable price cohort in this sample. Set your target retail price directly in the Profit Simulator.', '当前样本未检出可比价格组，可点击右上角进入利润沙盘手动设定目标定价。')}</p>
              )}
            </div>

            <div className="cac-col">
              <div className="cac-col-head">
                <span><Trophy size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />{t('Benchmarked Competitors', '主要对标竞品')}</span>
              </div>
              {data.competitors.length ? (
                <ul className="cac-list">
                  {data.competitors.map((item) => <li key={item}>{item}</li>)}
                </ul>
              ) : (
                <p className="cac-empty">{t('Few competitor brands co-mentioned here. Try adding rival brand names in search.', '样本中品牌共现较少，可在检索条件中补充头部竞品词进行横向对标。')}</p>
              )}
            </div>
          </div>

          <div className="cac-foot">
            <span>{t('Derived strictly from the current sample. Verify original passages before updating listings or pricing.', '以上清单均自动映射自当前有效样本与章节结论，正式修改 Listing 或定价前请回查原文证据。')}</span>
            {data.suggestedUsdPrice && (
              <span>{t(`Detected USD anchor ~$${data.suggestedUsdPrice} ready for simulator`, `已识别 USD 参考价格锚点约 $${data.suggestedUsdPrice}，点击右上角可自动带入沙盘`)}</span>
            )}
          </div>
        </>
      )}
    </section>
  );
}
