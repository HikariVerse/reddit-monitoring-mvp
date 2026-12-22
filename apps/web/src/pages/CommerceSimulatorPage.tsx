import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Calculator,
  Check,
  Copy,
  Download,
  FileBarChart2,
  FileSpreadsheet,
  Info,
  Search,
  Sparkles,
  TrendingUp,
  Upload,
} from 'lucide-react';
import { compareOrders, orderTemplate } from '../../../../packages/contracts/src/order-check';
import { useI18n } from '../i18n/translations';
import {
  SALES_CHANNELS,
  SIMULATOR_PRESETS,
  buildSimulatorMarkdown,
  computeOptimizationImpact,
  type OptimizationInput,
  type SalesChannelId,
  type SimulatorInput,
} from '../lib/commerceSimulator';
import '../styles/simulator.css';

interface CommerceSimulatorPageProps {
  search?: string;
  embedded?: boolean;
  onNavigate: (path: string) => void;
}

function downloadBlob(content: string, filename: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 3000);
}

function parseNumberParam(params: URLSearchParams, key: string, min: number, max: number): number | null {
  const raw = params.get(key);
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
}

function initialFromSearch(search: string): {
  presetId: string;
  input: SimulatorInput;
  optimization: OptimizationInput;
  originStudyId: string | null;
  originReportId: string | null;
  fromResearch: boolean;
} {
  const sp = new URLSearchParams(search);
  const requestedPreset = sp.get('preset');
  const basePreset = SIMULATOR_PRESETS.find((p) => p.id === requestedPreset) ?? SIMULATOR_PRESETS[0];
  const topic = sp.get('topic')?.trim();
  const pain = sp.get('pain')?.trim();
  const price = parseNumberParam(sp, 'price', 5, 5000);
  const returnRate = parseNumberParam(sp, 'returnRate', 0.5, 45);
  const channelParam = sp.get('channel') as SalesChannelId | null;
  const validChannel = SALES_CHANNELS.find((c) => c.id === channelParam);
  const originStudyId = sp.get('studyId');
  const originReportId = sp.get('reportId');

  const input: SimulatorInput = {
    ...basePreset.input,
    ...(topic ? { productName: topic, researchQuery: topic } : {}),
    ...(pain ? { painFocus: pain } : {}),
    ...(price !== null ? { priceUsd: price, cogsUsd: Math.round(price * 0.28 * 10) / 10, returnLossUsd: Math.round(price * 0.18) } : {}),
    ...(returnRate !== null ? { returnRatePct: returnRate } : {}),
    ...(validChannel ? { channel: validChannel.id, commissionPct: validChannel.commissionPct } : {}),
  };

  return {
    presetId: topic ? 'custom' : basePreset.id,
    input,
    optimization: { ...basePreset.optimization },
    originStudyId,
    originReportId,
    fromResearch: Boolean(topic || pain || price !== null || originStudyId || originReportId),
  };
}

export function CommerceSimulatorPage({
  search = '',
  embedded = false,
  onNavigate,
}: CommerceSimulatorPageProps) {
  const { lang, t } = useI18n();
  const init = useMemo(() => initialFromSearch(search), [search]);

  const [activePresetId, setActivePresetId] = useState(init.presetId);
  const [input, setInput] = useState<SimulatorInput>(init.input);
  const [opt, setOpt] = useState<OptimizationInput>(init.optimization);
  const [copied, setCopied] = useState(false);

  const [csvOutcome, setCsvOutcome] = useState<{ ok: boolean; lines: string[] } | null>(null);
  const [sameCohortConfirmed, setSameCohortConfirmed] = useState(true);

  const impact = useMemo(() => computeOptimizationImpact(input, opt), [input, opt]);
  const { before, after } = impact;
  const activeChannel = SALES_CHANNELS.find((c) => c.id === input.channel) ?? SALES_CHANNELS[0];

  const applyPreset = (id: string) => {
    const found = SIMULATOR_PRESETS.find((p) => p.id === id);
    if (!found) return;
    setActivePresetId(found.id);
    setInput({ ...found.input });
    setOpt({ ...found.optimization });
    setCsvOutcome(null);
  };

  const switchChannel = (channelId: SalesChannelId) => {
    const ch = SALES_CHANNELS.find((c) => c.id === channelId);
    if (!ch) return;
    setInput((prev) => ({ ...prev, channel: ch.id, commissionPct: ch.commissionPct }));
  };

  const evaluateCsvText = (rawText: string) => {
    try {
      const { a, b, change, delta } = compareOrders(rawText);
      const lossDelta = b.loss - a.loss;
      setCsvOutcome({
        ok: true,
        lines: [
          `${b.sku} · ${b.market} · ${b.channel}（${a.month} → ${b.month}）`,
          `总退货率：${a.rate.toFixed(2)}% → ${b.rate.toFixed(2)}%（变化 ${change >= 0 ? '+' : ''}${change.toFixed(2)} 个百分点）`,
          `目标原因「${b.cause}」退回：${a.k}/${a.n}（${a.specific.toFixed(2)}%）→ ${b.k}/${b.n}（${b.specific.toFixed(2)}%），占比变化 ${delta >= 0 ? '+' : ''}${delta.toFixed(2)} 个百分点`,
          `该原因月退货损耗：${a.loss.toFixed(0)} → ${b.loss.toFixed(0)} ${b.currency}（${lossDelta <= 0 ? `节约 ${Math.abs(lossDelta).toFixed(0)}` : `增加 ${lossDelta.toFixed(0)}`} ${b.currency}/月）`,
          '口径提示：两期汇总变化用于运营复盘，需保持同款、同市场、同渠道且两个退货窗口均已结束。',
        ],
      });
    } catch (err) {
      setCsvOutcome({
        ok: false,
        lines: [err instanceof Error ? err.message : '无法解析 CSV 文件，请检查格式。'],
      });
    }
  };

  const handleCsvUpload = async (file?: File) => {
    if (!file) return;
    if (file.size > 12000) {
      setCsvOutcome({ ok: false, lines: ['仅支持两行月度汇总 CSV（≤12KB），请勿上传订单明细。'] });
      return;
    }
    evaluateCsvText(await file.text());
  };

  const handleCopyMarkdown = async () => {
    const md = buildSimulatorMarkdown(input, opt, impact);
    try {
      await navigator.clipboard.writeText(md);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      downloadBlob(md, `SIFTLINE-单品经营模拟-${input.researchQuery || 'sku'}.md`, 'text/markdown;charset=utf-8');
    }
  };

  const barSegments = useMemo(() => {
    const base = Math.max(1, input.priceUsd);
    const segs = [
      { label: t('Landed (COGS+Freight)', '采购与头程'), value: before.landedCostUsd, color: '#2b5876' },
      { label: t('Platform & Fulfillment', '佣金与尾程'), value: before.referralFeeUsd + before.fulfillmentUsd, color: '#5b8ea8' },
      { label: t('Ads (ACOS)', '站内广告'), value: before.adSpendUsd, color: '#d48b3b' },
      { label: t('Return Loss', '退货摊薄'), value: before.returnCostPerUnitUsd, color: '#c45643' },
      {
        label: before.netProfitPerUnitUsd >= 0 ? t('Net Profit', '单件净利') : t('Loss', '单件亏损'),
        value: Math.max(0, before.netProfitPerUnitUsd),
        color: '#1f7471',
      },
    ];
    return segs.map((s) => ({
      ...s,
      pct: Math.max(0, Math.min(100, (s.value / base) * 100)),
    }));
  }, [before, input.priceUsd, t]);

  const currentPreset = SIMULATOR_PRESETS.find((p) => p.id === activePresetId) ?? SIMULATOR_PRESETS[0];

  return (
    <div className={`sim-page ${embedded ? 'is-embedded' : ''}`}>
      <header className="sim-hero">
        <div className="sim-hero-top">
          <div className="sim-eyebrow">
            <Calculator size={14} />
            <span>{t('Cross-Border E-Commerce Operations Sandbox', '跨境电商模拟实践 · 选品定价与降退货利润沙盘')}</span>
          </div>
          <div className="sim-actions-row">
            <button
              type="button"
              className="ds-btn ds-btn--ghost"
              onClick={() => onNavigate(`/explore?query=${encodeURIComponent(input.researchQuery || input.productName)}`)}
            >
              <Search size={14} />
              <span>{t('Verify VOC in Explore', '核查该品类真实原声')}</span>
            </button>
            <button
              type="button"
              className="ds-btn ds-btn--ghost"
              onClick={() =>
                onNavigate(
                  `/reports/new?template=commerce&topic=${encodeURIComponent(input.researchQuery || input.productName)}`,
                )
              }
            >
              <FileBarChart2 size={14} />
              <span>{t('Create Market Report', '生成选品研究报告')}</span>
            </button>
            <button
              type="button"
              className="ds-btn ds-btn--brand"
              onClick={() =>
                downloadBlob(
                  buildSimulatorMarkdown(input, opt, impact),
                  `SIFTLINE-单品经营模拟-${input.researchQuery || 'sku'}.md`,
                  'text/markdown;charset=utf-8',
                )
              }
            >
              <Download size={14} />
              <span>{t('Export Brief (.md)', '导出测算单 (.md)')}</span>
            </button>
          </div>
        </div>

        <h1>{t('Unit Economics & Return-Reduction Simulator', '跨境单品定价、利润与降退货增益沙盘')}</h1>
        <p>
          {t(
            'Translate buyer pain points and price anchors from SIFTLINE research into concrete Amazon FBA, TikTok Shop, or DTC unit economics — and quantify how fixing top return drivers lifts monthly profit.',
            '将 SIFTLINE 消费者原声研究中的价格带锚点、差评与退货线索，转化为可量化的 Amazon FBA / TikTok Shop / 独立站单品盈亏模型，直观测算优化 Listing 与品控带来的利润增量。',
          )}
        </p>

        <div className="sim-guardrail" role="note">
          <Info size={15} style={{ flexShrink: 0, color: 'var(--brand)' }} />
          <span>
            {t(
              'Simulation notice: figures below are computed locally from your operating assumptions and research clues for e-commerce practice modeling; they do not represent actual store sales.',
              '口径声明：本页为电商经营模拟测算沙盘，所有结果均在浏览器本地基于输入假设与研究线索实时计算，用于选品定价与降退货策略演练，不代表真实店铺成交销量。',
            )}
          </span>
        </div>

        {init.fromResearch && (
          <div className="sim-origin-banner" role="status">
            <span>
              <Sparkles size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} />
              {t(
                `Loaded clues from research: "${input.productName}"`,
                `已从研究快照带入参数：「${input.productName}」${input.painFocus ? ` · 聚焦痛点：${input.painFocus}` : ''}`,
              )}
            </span>
            <div style={{ display: 'flex', gap: 8 }}>
              {init.originStudyId && (
                <button
                  type="button"
                  className="ds-btn ds-btn--ghost"
                  onClick={() => onNavigate(`/explore?studyId=${encodeURIComponent(init.originStudyId!)}`)}
                >
                  <ArrowLeft size={13} />
                  <span>{t('Back to Study', '返回探索快照')}</span>
                </button>
              )}
              {init.originReportId && (
                <button
                  type="button"
                  className="ds-btn ds-btn--ghost"
                  onClick={() => onNavigate(`/reports/${encodeURIComponent(init.originReportId!)}`)}
                >
                  <ArrowLeft size={13} />
                  <span>{t('Back to Report', '返回研究报告')}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      {/* 1. Category Presets */}
      <section className="sim-presets" aria-label={t('Cross-border category presets', '跨境典型品类预设')}>
        {SIMULATOR_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className={`sim-preset-btn ${activePresetId === preset.id ? 'is-active' : ''}`}
            aria-pressed={activePresetId === preset.id}
            onClick={() => applyPreset(preset.id)}
          >
            <span className="sim-preset-tag">{lang === 'zh' ? preset.tagZh : preset.tagEn}</span>
            <span className="sim-preset-title">{preset.input.productName}</span>
            <span className="sim-preset-sub">
              ${preset.input.priceUsd} · {t('Return', '退货率')} {preset.input.returnRatePct}% · {preset.input.monthlyUnits} {t('units/mo', '单/月')}
            </span>
          </button>
        ))}
      </section>

      {/* 2. Main Interactive Grid */}
      <div className="sim-grid">
        {/* Left: Operating Assumptions */}
        <section className="sim-card" aria-label={t('Operating parameters', '经营参数设定')}>
          <div className="sim-card-head">
            <h2>
              <span>① {t('Channel & Cost Structure', '渠道与成本结构假设')}</span>
            </h2>
            <small>{lang === 'zh' ? activeChannel.fulfillmentNoteZh : activeChannel.fulfillmentNoteEn}</small>
          </div>

          <div className="sim-channel-tabs" role="group" aria-label={t('Sales channel', '销售渠道')}>
            {SALES_CHANNELS.map((ch) => (
              <button
                key={ch.id}
                type="button"
                aria-pressed={input.channel === ch.id}
                className={`sim-channel-btn ${input.channel === ch.id ? 'is-active' : ''}`}
                onClick={() => switchChannel(ch.id)}
              >
                {lang === 'zh' ? ch.labelZh : ch.labelEn}
              </button>
            ))}
          </div>

          <div className="sim-field-row">
            <div className="sim-field">
              <label htmlFor="sim-product">
                <span>{t('SKU / Category', '选品名称')}</span>
              </label>
              <input
                id="sim-product"
                className="wb-input"
                value={input.productName}
                onChange={(e) => setInput((p) => ({ ...p, productName: e.target.value }))}
              />
            </div>
            <div className="sim-field">
              <label htmlFor="sim-fx">
                <span>{t('USD / CNY Rate', '结算汇率 (USD/CNY)')}</span>
                <span className="sim-val">¥{input.fxRate.toFixed(2)}</span>
              </label>
              <input
                id="sim-fx"
                type="number"
                step="0.05"
                min={5}
                max={10}
                className="wb-input"
                value={input.fxRate}
                onChange={(e) => setInput((p) => ({ ...p, fxRate: Number(e.target.value) || 7.2 }))}
              />
            </div>
          </div>

          <div className="sim-field">
            <label htmlFor="sim-pain">
              <span>{t('Target VOC Pain Point / Improvement Focus', '对应消费者原声痛点（拟优化项）')}</span>
            </label>
            <input
              id="sim-pain"
              className="wb-input"
              value={input.painFocus}
              onChange={(e) => setInput((p) => ({ ...p, painFocus: e.target.value }))}
              placeholder={t('e.g. Sizing clarity, battery compatibility, brush tangle', '例如：尺码说明不清、配件电压兼容、滚刷缠毛')}
            />
          </div>

          <div className="sim-field-row">
            <div className="sim-field">
              <label htmlFor="sim-price">
                <span>{t('Target Retail Price', '目标定价 (USD)')}</span>
                <span className="sim-val">${input.priceUsd}</span>
              </label>
              <input
                id="sim-price"
                type="range"
                min={19}
                max={899}
                step={5}
                value={input.priceUsd}
                onChange={(e) => setInput((p) => ({ ...p, priceUsd: Number(e.target.value) }))}
              />
              <small>{t('Reference P12 buyer price cohorts', '建议对照探索 P12 消费者价格带分布')}</small>
            </div>

            <div className="sim-field">
              <label htmlFor="sim-units">
                <span>{t('Monthly Sales Volume', '月目标单量')}</span>
                <span className="sim-val">{input.monthlyUnits} {t('units', '单')}</span>
              </label>
              <input
                id="sim-units"
                type="range"
                min={50}
                max={2000}
                step={20}
                value={input.monthlyUnits}
                onChange={(e) => setInput((p) => ({ ...p, monthlyUnits: Number(e.target.value) }))}
              />
              <small>{t('Monthly GMV', '月预估 GMV')}：${before.monthlyRevenueUsd.toLocaleString('en-US', { maximumFractionDigits: 0 })}</small>
            </div>
          </div>

          <div className="sim-field-row">
            <div className="sim-field">
              <label htmlFor="sim-cogs">
                <span>{t('Unit COGS', '单件采购成本 (USD)')}</span>
                <span className="sim-val">${input.cogsUsd}</span>
              </label>
              <input
                id="sim-cogs"
                type="number"
                min={1}
                max={2000}
                step={1}
                className="wb-input"
                value={input.cogsUsd}
                onChange={(e) => setInput((p) => ({ ...p, cogsUsd: Number(e.target.value) || 0 }))}
              />
            </div>

            <div className="sim-field">
              <label htmlFor="sim-freight">
                <span>{t('Intl Freight + Tariff', '头程物流与关税 (USD)')}</span>
                <span className="sim-val">${input.freightUsd}</span>
              </label>
              <input
                id="sim-freight"
                type="number"
                min={0}
                max={500}
                step={0.5}
                className="wb-input"
                value={input.freightUsd}
                onChange={(e) => setInput((p) => ({ ...p, freightUsd: Number(e.target.value) || 0 }))}
              />
            </div>
          </div>

          <div className="sim-field-row">
            <div className="sim-field">
              <label htmlFor="sim-comm">
                <span>{t('Platform Commission', '平台佣金 / 支付费率')}</span>
                <span className="sim-val">{input.commissionPct}%</span>
              </label>
              <input
                id="sim-comm"
                type="number"
                min={0}
                max={40}
                step={0.5}
                className="wb-input"
                value={input.commissionPct}
                onChange={(e) => setInput((p) => ({ ...p, commissionPct: Number(e.target.value) || 0 }))}
              />
            </div>

            <div className="sim-field">
              <label htmlFor="sim-fulfill">
                <span>{t('Last-Mile / FBA Fee', '尾程 FBA / 履约费 (USD)')}</span>
                <span className="sim-val">${input.fulfillmentUsd}</span>
              </label>
              <input
                id="sim-fulfill"
                type="number"
                min={0}
                max={300}
                step={0.5}
                className="wb-input"
                value={input.fulfillmentUsd}
                onChange={(e) => setInput((p) => ({ ...p, fulfillmentUsd: Number(e.target.value) || 0 }))}
              />
            </div>
          </div>

          <div className="sim-field-row">
            <div className="sim-field">
              <label htmlFor="sim-acos">
                <span>{t('Advertising ACOS', '站内广告费率 (ACOS)')}</span>
                <span className="sim-val">{input.acosPct}%</span>
              </label>
              <input
                id="sim-acos"
                type="range"
                min={0}
                max={50}
                step={1}
                value={input.acosPct}
                onChange={(e) => setInput((p) => ({ ...p, acosPct: Number(e.target.value) }))}
              />
              <small>
                {t('Break-even ACOS ceiling:', '盈亏平衡 ACOS 红线：')}
                <b>{before.breakEvenAcosPct.toFixed(1)}%</b>
              </small>
            </div>

            <div className="sim-field">
              <label htmlFor="sim-return">
                <span>{t('Current Return Rate', '当前预估退货率')}</span>
                <span className="sim-val">{input.returnRatePct.toFixed(1)}%</span>
              </label>
              <input
                id="sim-return"
                type="range"
                min={0}
                max={30}
                step={0.5}
                value={input.returnRatePct}
                onChange={(e) => setInput((p) => ({ ...p, returnRatePct: Number(e.target.value) }))}
              />
              <small>
                {t('Loss per return:', '单笔退货损耗 $')}
                <input
                  aria-label={t('Return loss USD', '单笔退货损耗美元')}
                  type="number"
                  min={0}
                  max={500}
                  style={{ width: 64, marginLeft: 4, padding: '1px 5px', border: '1px solid var(--wb-border)', borderRadius: 5 }}
                  value={input.returnLossUsd}
                  onChange={(e) => setInput((p) => ({ ...p, returnLossUsd: Number(e.target.value) || 0 }))}
                />
              </small>
            </div>
          </div>
        </section>

        {/* Right: Real-Time KPI + VOC Optimization Impact */}
        <div style={{ display: 'grid', gap: 18 }}>
          <section className="sim-card" aria-label={t('Baseline unit economics', '基准单品盈亏测算')}>
            <div className="sim-card-head">
              <h2>
                <span>② {t('Baseline Unit Economics', '基准单品盈亏表现')}</span>
              </h2>
              <button type="button" className="ds-btn ds-btn--ghost" onClick={() => void handleCopyMarkdown()}>
                {copied ? <Check size={13} /> : <Copy size={13} />}
                <span>{copied ? t('Copied', '已复制摘要') : t('Copy Brief', '复制测算摘要')}</span>
              </button>
            </div>

            <div className="sim-kpis">
              <div className={`sim-kpi ${before.netProfitPerUnitUsd >= 0 ? 'is-positive' : 'is-negative'}`}>
                <span className="sim-kpi-label">{t('Net Profit / Unit', '单件净利润 / 净利率')}</span>
                <strong className="sim-kpi-value">
                  ${before.netProfitPerUnitUsd.toFixed(2)}
                </strong>
                <span className="sim-kpi-sub">
                  {t('Net Margin', '净利率')} {before.netMarginPct.toFixed(1)}% · {t('Gross', '毛利率')} {before.grossMarginPct.toFixed(1)}%
                </span>
              </div>

              <div className={`sim-kpi ${before.monthlyNetProfitUsd >= 0 ? 'is-positive' : 'is-negative'}`}>
                <span className="sim-kpi-label">{t('Estimated Monthly Profit', '基准月净利润估算')}</span>
                <strong className="sim-kpi-value">
                  ¥{Math.round(before.monthlyNetProfitCny).toLocaleString()}
                </strong>
                <span className="sim-kpi-sub">
                  ≈ ${before.monthlyNetProfitUsd.toLocaleString('en-US', { maximumFractionDigits: 0 })} / {t('mo', '月')} · ROI {before.roiPct.toFixed(0)}%
                </span>
              </div>

              <div className="sim-kpi">
                <span className="sim-kpi-label">{t('Break-Even ACOS', '盈亏平衡 ACOS 红线')}</span>
                <strong className="sim-kpi-value">{before.breakEvenAcosPct.toFixed(1)}%</strong>
                <span className="sim-kpi-sub">
                  {input.acosPct <= before.breakEvenAcosPct
                    ? t(`Safe buffer +${(before.breakEvenAcosPct - input.acosPct).toFixed(1)}%`, `安全缓冲 +${(before.breakEvenAcosPct - input.acosPct).toFixed(1)} 个百分点`)
                    : t(`Over ceiling by ${(input.acosPct - before.breakEvenAcosPct).toFixed(1)}%`, `超出红线 ${(input.acosPct - before.breakEvenAcosPct).toFixed(1)} 个百分点`)}
                </span>
              </div>

              <div className="sim-kpi">
                <span className="sim-kpi-label">{t('Monthly Return Drag', '当前月退货直接损耗')}</span>
                <strong className="sim-kpi-value" style={{ color: '#a8462f' }}>
                  -${before.monthlyReturnLossUsd.toLocaleString('en-US', { maximumFractionDigits: 0 })}
                </strong>
                <span className="sim-kpi-sub">
                  ${before.returnCostPerUnitUsd.toFixed(2)} / {t('sold unit', '每售出一单摊薄')}
                </span>
              </div>
            </div>

            <div className="sim-bar-wrap">
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 600 }}>
                <span>{t('Retail Price Breakdown ($100% = Retail)', '单件售价成本结构拆解')}</span>
                <span>${input.priceUsd.toFixed(2)}</span>
              </div>
              <div className="sim-stacked-bar" role="img" aria-label={t('Unit cost breakdown bar', '单件成本占比条')}>
                {barSegments.map((seg) => (
                  <div
                    key={seg.label}
                    className="sim-bar-seg"
                    style={{ width: `${seg.pct}%`, background: seg.color }}
                    title={`${seg.label}: $${seg.value.toFixed(2)} (${seg.pct.toFixed(1)}%)`}
                  />
                ))}
              </div>
              <div className="sim-bar-legend">
                {barSegments.map((seg) => (
                  <span key={seg.label}>
                    <i style={{ background: seg.color }} />
                    {seg.label} ${seg.value.toFixed(1)} ({seg.pct.toFixed(0)}%)
                  </span>
                ))}
              </div>
            </div>
          </section>

          {/* VOC Pain-Point Improvement Simulation */}
          <section className="sim-card" aria-label={t('VOC optimization sensitivity', 'VOC 痛点改善与降退货增益模拟')}>
            <div className="sim-card-head">
              <h2>
                <TrendingUp size={16} style={{ color: 'var(--brand)' }} />
                <span>③ {t('VOC Listing & QC Improvement Impact', '痛点改善 → 降退货与转化增益模拟')}</span>
              </h2>
            </div>

            <div className="sim-field-row">
              <div className="sim-field">
                <label htmlFor="sim-opt-return">
                  <span>{t('Return Rate Reduction', '预期退货率压降')}</span>
                  <span className="sim-val">-{opt.returnReductionPctPts.toFixed(1)} pp</span>
                </label>
                <input
                  id="sim-opt-return"
                  type="range"
                  min={0}
                  max={Math.min(15, Math.max(1, input.returnRatePct))}
                  step={0.5}
                  value={Math.min(opt.returnReductionPctPts, input.returnRatePct)}
                  onChange={(e) => setOpt((p) => ({ ...p, returnReductionPctPts: Number(e.target.value) }))}
                />
                <small>
                  {input.returnRatePct.toFixed(1)}% → <b>{impact.newReturnRatePct.toFixed(1)}%</b>
                </small>
              </div>

              <div className="sim-field">
                <label htmlFor="sim-opt-cvr">
                  <span>{t('Listing Conversion Lift', '详情页卖点优化单量提升')}</span>
                  <span className="sim-val">+{opt.conversionLiftPct}%</span>
                </label>
                <input
                  id="sim-opt-cvr"
                  type="range"
                  min={0}
                  max={30}
                  step={2}
                  value={opt.conversionLiftPct}
                  onChange={(e) => setOpt((p) => ({ ...p, conversionLiftPct: Number(e.target.value) }))}
                />
                <small>
                  {input.monthlyUnits} → <b>{impact.newMonthlyUnits} {t('units/mo', '单/月')}</b>
                </small>
              </div>
            </div>

            <div className="sim-field">
              <label htmlFor="sim-opt-cost">
                <span>{t('One-Time Listing / Packaging / QC Investment (USD)', '一次性改版/拍摄/品控投入估算 (USD)')}</span>
                <span className="sim-val">${opt.improvementCostUsd}</span>
              </label>
              <input
                id="sim-opt-cost"
                type="number"
                min={0}
                max={50000}
                step={100}
                className="wb-input"
                value={opt.improvementCostUsd}
                onChange={(e) => setOpt((p) => ({ ...p, improvementCostUsd: Number(e.target.value) || 0 }))}
              />
            </div>

            <div className="sim-uplift-box">
              <div className="sim-uplift-top">
                <span>
                  {t('Estimated Monthly Net Profit Uplift', '优化后预计每月净利增量')}
                  {' · '}
                  {t('Post-opt unit net', '优化后单件净利')} ${after.netProfitPerUnitUsd.toFixed(2)} ({after.netMarginPct.toFixed(1)}%)
                </span>
                <strong>
                  {impact.monthlyTotalUpliftCny >= 0 ? '+' : ''}¥{Math.round(impact.monthlyTotalUpliftCny).toLocaleString()} / 月
                </strong>
              </div>
              <div className="sim-uplift-metrics">
                <div>
                  <span>{t('Direct Return Savings', '降退货直接省回')}</span>
                  <b>+${impact.monthlyReturnSavingsUsd.toLocaleString('en-US', { maximumFractionDigits: 0 })}/mo</b>
                </div>
                <div>
                  <span>{t('Annualized Uplift', '年化净利增量')}</span>
                  <b>
                    {impact.annualUpliftCny >= 0 ? '+' : ''}¥{Math.round(impact.annualUpliftCny).toLocaleString()}
                  </b>
                </div>
                <div>
                  <span>{t('Estimated Payback', '改版回本周期')}</span>
                  <b>
                    {impact.paybackMonths === null
                      ? t('N/A', '未实现正增益')
                      : impact.paybackMonths === 0
                        ? t('Immediate', '即时回本')
                        : `${impact.paybackMonths.toFixed(1)} ${t('months', '个月')}`}
                  </b>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>

      {/* 3. Post-Launch Two-Period SKU Return Check (Reusing real order-check.ts contract) */}
      <section className="sim-card sim-csv-section" aria-label={t('Two-period SKU return audit', '两期 SKU 退货复盘核查')}>
        <div className="sim-card-head">
          <h2>
            <FileSpreadsheet size={16} style={{ color: 'var(--brand)' }} />
            <span>④ {t('Post-Optimization Two-Period Return Audit (Local CSV)', '优化落地复盘：两期 SKU 退货率本地核查')}</span>
          </h2>
          <small>{t('Computed 100% locally in browser · zero order-level PII uploaded', '纯本地浏览器计算 · 不上传订单明细')}</small>
        </div>

        <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)', lineHeight: 1.6 }}>
          {t(
            'After updating your Listing or QC based on SIFTLINE insights, compare two closed monthly cohorts to verify whether the target return cause dropped.',
            '当运营团队根据洞察完成 Listing 改版或品控优化后，可导入优化前后的两行月度汇总 CSV（或一键加载当前品类模拟样例），核算目标原因的退货占比与退货成本变化。',
          )}
        </p>

        <div className="sim-actions-row">
          <button
            type="button"
            className="ds-btn ds-btn--brand"
            onClick={() => evaluateCsvText(currentPreset.sampleCsv)}
          >
            <Sparkles size={14} />
            <span>{t('Run Sample Two-Month Audit', '一键运行当前品类两期复盘样例')}</span>
          </button>
          <button
            type="button"
            className="ds-btn ds-btn--ghost"
            onClick={() => downloadBlob(orderTemplate, 'SIFTLINE-月度退货核查模板.csv', 'text/csv;charset=utf-8')}
          >
            <Download size={14} />
            <span>{t('Download CSV Template', '下载汇总模板 (.csv)')}</span>
          </button>
          <label className="sim-file-label">
            <Upload size={14} />
            <span>{t('Upload Local CSV', '本机读取 CSV 核查')}</span>
            <input
              type="file"
              accept=".csv"
              onChange={(e) => {
                void handleCsvUpload(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>
          <button
            type="button"
            className="ds-btn ds-btn--ghost"
            style={{ marginLeft: 'auto' }}
            onClick={() => onNavigate('/pricing')}
          >
            <span>{t('Scale Team Research (SaaS Plans & ROI)', '团队规模化调研方案与 ROI')}</span>
            <ArrowUpRight size={14} />
          </button>
        </div>

        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'var(--muted)', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={sameCohortConfirmed}
            onChange={(e) => setSameCohortConfirmed(e.target.checked)}
          />
          <span>{t('Confirm same SKU, market, channel and closed return windows for both cohorts', '确认两期数据为同款、同市场、同渠道，且两个退货窗口均已结束')}</span>
        </label>

        {csvOutcome && (
          <div
            className="sim-csv-result"
            role="status"
            style={!csvOutcome.ok ? { background: '#fdf1ee', borderColor: 'rgba(168,70,47,0.3)', color: '#a8462f' } : undefined}
          >
            {!sameCohortConfirmed && csvOutcome.ok ? (
              <span>请先勾选上方「确认两期可比口径」后查看核查结论。</span>
            ) : (
              csvOutcome.lines.map((line) => <div key={line}>{line}</div>)
            )}
          </div>
        )}
      </section>
    </div>
  );
}

export default CommerceSimulatorPage;
