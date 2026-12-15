import { useState } from 'react';
import { BarChart3, ExternalLink, Info } from 'lucide-react';
import { useAiRankingsQuery } from '../../api/ai-client';
import { useI18n } from '../../i18n/translations';
import { safeHttpUrl } from '../../lib/sourceLabels';

type RankCategory = 'general' | 'coding' | 'reasoning' | 'speed_price';

const CATEGORIES: Array<{ id: RankCategory; en: string; zh: string }> = [
  { id: 'general', en: 'General Intelligence', zh: '综合能力' },
  { id: 'coding', en: 'Coding', zh: '代码能力' },
  { id: 'reasoning', en: 'Reasoning / Math', zh: '推理与数学' },
  { id: 'speed_price', en: 'Throughput & Pricing', zh: '速度与吞吐' },
];

export function AiRankingsSection() {
  const { t } = useI18n();
  const [category, setCategory] = useState<RankCategory>('general');
  const rankingsQ = useAiRankingsQuery(category);

  const snapshots = rankingsQ.data?.items ?? [];
  const configured = rankingsQ.data?.configured ?? false;
  const publicAllowed = rankingsQ.data?.publicRedistributionAllowed ?? false;
  const internalCount = rankingsQ.data?.internalSnapshotCount ?? 0;

  return (
    <section className="ai-section" id="rankings" aria-label={t('AI Model Rankings', '模型能力榜单')}>
      <div className="ai-section__head">
        <div>
          <h2 className="ai-section__title">{t('Licensed Model Benchmarks', '第三方评测榜单')}</h2>
          <p className="ai-section__sub">{t('Compare models within one metric and snapshot.', '仅在同一指标、同一快照内比较。')}</p>
        </div>

        <div className="ai-inline-actions" role="group" aria-label={t('Benchmark categories', '榜单分类')}>
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={category === c.id}
              className={`ai-pill-btn ${category === c.id ? 'is-active' : ''}`}
              onClick={() => setCategory(c.id)}
            >
              {t(c.en, c.zh)}
            </button>
          ))}
        </div>
      </div>

      <div className="ai-card-surface">
        {rankingsQ.isLoading ? (
          <p style={{ color: 'var(--ds-text-secondary)', fontSize: 13.5, margin: 0 }}>{t('Loading benchmark snapshots...', '正在加载评测快照...')}</p>
        ) : rankingsQ.isError ? (
          <div role="alert">{t('Rankings unavailable. ', '榜单加载失败。')}
            <button type="button" className="ai-pill-btn" onClick={() => void rankingsQ.refetch()}>{t('Retry', '重试')}</button>
          </div>
        ) : snapshots.length === 0 ? (
          <div className="ai-empty-box">
            <BarChart3 size={24} style={{ marginBottom: 8, color: 'var(--ds-signal)' }} />
            <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--ds-text)', marginBottom: 6 }}>
              {internalCount > 0 && !publicAllowed
                ? t('Benchmark snapshots synced for internal use only', '外部评测快照已内部同步（暂未开启公开再分发授权）')
                : configured
                  ? t('No benchmark snapshot in this category yet', '当前分类暂无已同步评测快照')
                  : t('External benchmark feed not configured', '外部授权评测数据源尚未配置')}
            </div>
            {!configured && <p>{t('You can still browse official releases and updates.', '仍可查看发布日历和官方公告。')}</p>}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
            {snapshots.map((snap) => {
              const visible=snap.entries.slice(0,15);
              const max=Math.max(0,...visible.map(e=>e.score));
              const showBars=max>0 && visible.every(e=>e.score>=0);
              return (
              <div key={snap.id} className="ai-benchmark">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
                  <div>
                    <h3 style={{ margin: '0 0 2px', fontSize: 16, fontWeight: 700 }}>
                      {snap.metricName}{' '}
                      {snap.metricVersion && (
                        <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--ds-text-secondary)' }}>({snap.metricVersion})</span>
                      )}
                    </h3>
                    <div style={{ fontSize: 12, color: 'var(--ds-text-secondary)', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <Info size={12} />
                      <span>{snap.attributionText}</span>
                      <time dateTime={snap.capturedAt}>{snap.capturedAt.slice(0, 10)}</time>
                      <b>{snap.metricDirection === 'lower' ? t('Lower is better', '越低越好') : t('Higher is better', '越高越好')}</b>
                      {snap.attributionUrl && safeHttpUrl(snap.attributionUrl) && (
                        <a
                          href={safeHttpUrl(snap.attributionUrl)!}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ color: 'var(--ds-signal)', display: 'inline-flex', alignItems: 'center', gap: 3 }}
                        >
                          {t('Methodology', '评测说明')} <ExternalLink size={11} />
                        </a>
                      )}
                    </div>
                  </div>
                </div>

                <div className="ai-table-wrap">
                  <table className="ai-rank-table" aria-label={snap.metricName}>
                    <thead>
                      <tr>
                        <th style={{ width: 56 }}>#</th>
                        <th>{t('Model', '模型')}</th>
                        <th>{t('Vendor', '厂商')}</th>
                        <th style={{ textAlign: 'right' }}>
                          {snap.unit ? `${t('Score', '指标值')} (${snap.unit})` : t('Score', '指标值')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {visible.map((e) => (
                        <tr key={e.id}>
                          <td style={{ fontWeight: 700, color: 'var(--ds-text-secondary)' }}>{String(e.rank).padStart(2, '0')}</td>
                          <td style={{ fontWeight: 600 }}>{e.modelName}</td>
                          <td style={{ color: 'var(--ds-text-secondary)' }}>{e.vendorName || '—'}</td>
                          <td style={{ textAlign: 'right', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                            <span className="ai-score">
                              {showBars && <span className="ai-score__bar" aria-hidden="true"><i style={{width: (100 * e.score / max) + '%'}} /></span>}
                              <span>{String(e.score)}</span>
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
