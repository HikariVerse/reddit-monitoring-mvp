import { ArrowUpRight } from 'lucide-react';
import { useI18n } from '@/i18n/translations';

export type SignalTone = 'teal' | 'coral' | 'amber' | 'indigo' | 'slate';

export interface RankedSignalItem {
  label: string;
  count: number;
  shareText?: string;
  subtext?: string;
  evidenceId?: string;
}

const TONE_FILL: Record<SignalTone, string> = {
  teal: 'linear-gradient(90deg, #1f7471 0%, #34a096 100%)',
  coral: 'linear-gradient(90deg, #c94a48 0%, #e47864 100%)',
  amber: 'linear-gradient(90deg, #b97318 0%, #e5a33c 100%)',
  indigo: 'linear-gradient(90deg, #4b6cb7 0%, #7492d6 100%)',
  slate: 'linear-gradient(90deg, #64748b 0%, #94a3b8 100%)',
};

export function RankedSignalBars({
  items,
  tone = 'teal',
  unitLabel,
  kpis,
  onOpenEvidence,
}: {
  items: RankedSignalItem[];
  tone?: SignalTone;
  unitLabel?: string;
  kpis?: { label: string; value: string; tone?: 'positive' | 'negative' | 'default' }[];
  onOpenEvidence?: (evidenceId: string, title: string) => void;
}) {
  const { t } = useI18n();
  const max = Math.max(1, ...items.map((item) => item.count));

  return (
    <div className="ex-viz-stack">
      {kpis && kpis.length > 0 && (
        <div className="ex-viz-kpi-row">
          {kpis.map((kpi) => (
            <div key={kpi.label} className={`ex-viz-kpi is-${kpi.tone ?? 'default'}`}>
              <span>{kpi.label}</span>
              <strong className="tabular-nums">{kpi.value}</strong>
            </div>
          ))}
        </div>
      )}

      <div className="ex-viz-bars">
        {items.map((item) => {
          const pct = Math.max(item.count > 0 ? 4 : 0, Math.round((item.count / max) * 100));
          const clickable = Boolean(item.evidenceId && onOpenEvidence);
          return (
            <div key={item.label} className={`ex-viz-bar-row ${clickable ? 'is-clickable' : ''}`}>
              <div className="ex-viz-bar-top">
                <span className="ex-viz-bar-label" title={item.label}>
                  {item.label}
                </span>
                <div className="ex-viz-bar-meta">
                  <strong className="tabular-nums">
                    {item.count.toLocaleString()}
                    {unitLabel ? <small> {unitLabel}</small> : null}
                  </strong>
                  {item.shareText && <span className="ex-viz-share tabular-nums">{item.shareText}</span>}
                  {clickable && (
                    <button
                      type="button"
                      className="ex-viz-ev-btn"
                      onClick={() => onOpenEvidence!(item.evidenceId!, item.label)}
                    >
                      <span>{t('Originals', '原文')}</span>
                      <ArrowUpRight size={11} aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
              <div className="ex-viz-track" aria-hidden="true">
                <div className="ex-viz-fill" style={{ width: `${pct}%`, background: TONE_FILL[tone] }} />
              </div>
              {item.subtext && <p className="ex-viz-subtext">{item.subtext}</p>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export interface SentimentBucket {
  key: 'positive' | 'negative' | 'neutral' | string;
  label: string;
  count: number;
  shareText: string;
  evidenceId?: string;
}

export function SentimentVisualCard({
  totalDocs,
  explicitCount,
  positiveCount,
  negativeCount,
  netSentiment,
  buckets,
  onOpenEvidence,
}: {
  totalDocs: number;
  explicitCount: number;
  positiveCount: number;
  negativeCount: number;
  netSentiment?: number;
  buckets: SentimentBucket[];
  onOpenEvidence?: (evidenceId: string, title: string) => void;
}) {
  const { t } = useI18n();
  const posPct = explicitCount > 0 ? Math.round((positiveCount / explicitCount) * 1000) / 10 : 0;
  const negPct = explicitCount > 0 ? Math.round((negativeCount / explicitCount) * 1000) / 10 : 0;

  return (
    <div className="ex-sent-card">
      {/* Focused Explicit Polarity Split (never drowned out by 97% neutral gray) */}
      <div className="ex-sent-split">
        <div className="ex-sent-split-head">
          <div>
            <span className="ex-sent-kicker">
              {explicitCount > 0
                ? t(`Explicit opinions (${explicitCount.toLocaleString()} / ${totalDocs.toLocaleString()})`, `明确正负评价对比（${explicitCount.toLocaleString()} / ${totalDocs.toLocaleString()} 篇）`)
                : t('No explicit positive/negative polarity detected', '暂无明确单向正负评价')}
            </span>
          </div>
          {typeof netSentiment === 'number' && explicitCount > 0 && (
            <span className={`ex-sent-net tabular-nums ${netSentiment > 0.05 ? 'is-pos' : netSentiment < -0.05 ? 'is-neg' : ''}`}>
              {t('Net', '净情感')} {netSentiment > 0 ? `+${netSentiment.toFixed(2)}` : netSentiment.toFixed(2)}
            </span>
          )}
        </div>

        {explicitCount > 0 && (
          <>
            <div className="ex-sent-meter" aria-label={t('Positive vs negative share', '正面与负面占比对比')}>
              {posPct > 0 && (
                <div className="ex-sent-seg is-pos" style={{ width: `${posPct}%` }}>
                  {posPct >= 14 ? `${posPct}%` : ''}
                </div>
              )}
              {negPct > 0 && (
                <div className="ex-sent-seg is-neg" style={{ width: `${negPct}%` }}>
                  {negPct >= 14 ? `${negPct}%` : ''}
                </div>
              )}
            </div>
            <div className="ex-sent-meter-legend">
              <span className="is-pos">
                <i /> {t('Positive', '正面')} <b>{posPct}%</b> ({positiveCount.toLocaleString()})
              </span>
              <span className="is-neg">
                <i /> {t('Negative', '负面')} <b>{negPct}%</b> ({negativeCount.toLocaleString()})
              </span>
            </div>
          </>
        )}
      </div>

      {/* 3 Clickable Polarity KPI Tiles */}
      <div className="ex-sent-tiles">
        {buckets.map((b) => {
          const tone = b.key === 'positive' ? 'pos' : b.key === 'negative' ? 'neg' : 'neu';
          const clickable = Boolean(b.evidenceId && onOpenEvidence && b.count > 0);
          return (
            <button
              key={b.key}
              type="button"
              disabled={!clickable}
              onClick={() => clickable && onOpenEvidence!(b.evidenceId!, b.label)}
              className={`ex-sent-tile is-${tone}`}
            >
              <div className="ex-sent-tile-top">
                <span>{b.label}</span>
                {clickable && <ArrowUpRight size={12} className="ex-sent-tile-ic" aria-hidden="true" />}
              </div>
              <strong className="tabular-nums">{b.count.toLocaleString()}</strong>
              <small className="tabular-nums">
                {t('Of total', '占总样本')} {b.shareText}
              </small>
            </button>
          );
        })}
      </div>
    </div>
  );
}
