import { useState } from 'react';
import { BookOpen, ExternalLink, Newspaper } from 'lucide-react';
import type { AiOfficialUpdateItem, AiVendorItem } from '../../api/ai-client';
import { useI18n } from '../../i18n/translations';
import { safeHttpUrl } from '../../lib/sourceLabels';

interface AiOfficialUpdatesProps {
  vendors: AiVendorItem[];
  updates: AiOfficialUpdateItem[];
  loading: boolean;
  onRetry?: () => void;
  calendarVendor?: string;
  selectedVendor: string;
  onSelectVendor: (slug: string) => void;
  onOpenEvent: (eventId: string) => void;
  onOpenContent: (contentId: string) => void;
}

export function AiOfficialUpdates({
  vendors,
  updates,
  loading,
  onRetry,
  calendarVendor,
  selectedVendor,
  onSelectVendor,
  onOpenEvent,
  onOpenContent,
}: AiOfficialUpdatesProps) {
  const { t } = useI18n();
  const [renderNow] = useState(() => Date.now());

  return (
    <section className="ai-section" id="official-updates" aria-label={t('Official AI Updates', '官方一手更新')}>
      <div className="ai-section__head">
        <div>
          <h2 className="ai-section__title">{t('Official First-Hand Updates', '官方一手动态与公告')}</h2>
          <p className="ai-section__sub">{t('Recent posts from vendor blogs, changelogs and research feeds.', '厂商博客、更新日志与研究频道的最新公告。')}</p>
        </div>

        {calendarVendor && calendarVendor!==selectedVendor && <button type="button" className="ai-pill-btn" onClick={()=>onSelectVendor(calendarVendor)}>
          {t('Match calendar vendor','沿用日历厂商')}
        </button>}
        <label className="ai-updates-filter">{t('Vendor', '公告厂商')}
          <select className="ai-dark-select" value={selectedVendor} onChange={e => onSelectVendor(e.target.value)}>
            <option value="">{t('All', '全部厂商')}</option>
            {vendors.map(v => <option key={v.id} value={v.slug}>{v.name}</option>)}
          </select>
        </label>
      </div>

      {loading ? (
        <div className="ai-card-surface">
          <p style={{ color: 'var(--ds-text-secondary)', fontSize: 13.5, margin: 0 }}>{t('Loading official updates...', '正在加载官方动态...')}</p>
        </div>
      ) : onRetry ? (
        <div className="ai-card-surface" role="alert">
          {t('Updates unavailable. ', '公告加载失败。')}
          <button type="button" className="ai-pill-btn" onClick={onRetry}>{t('Retry', '重试')}</button>
        </div>
      ) : updates.length === 0 ? (
        <div className="ai-card-surface">
          <div className="ai-empty-box">
            <Newspaper size={24} style={{ marginBottom: 8, color: 'var(--ds-signal)' }} />
            <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--ds-text)', marginBottom: 6 }}>
              {t('No official vendor updates collected yet', '暂无已采集的官方一手动态')}
            </div>
            {selectedVendor && <button type="button" className="ai-pill-btn" onClick={() => onSelectVendor('')}>{t('Show all vendors', '查看全部厂商')}</button>}
          </div>
        </div>
      ) : (
        <div className="ai-updates-grid">
          {updates.map((u) => (
            <article key={u.contentId} className="ai-update-card">
              <div>
                <div className="ai-update-byline">
                  <strong>{u.vendorName || u.sourceName}</strong>
                  {u.publishedAt && <time dateTime={u.publishedAt}>{u.publishedAt.slice(0, 10)}</time>}
                </div>
                <h3><button type="button" className="ai-update-title" onClick={() => onOpenContent(u.contentId)}>{u.title}</button></h3>
                {u.summary && (
                  <p className="ai-update-summary">{u.summary}{u.summary.length >= 255 ? '…' : ''}</p>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {u.publishedAt && renderNow-Date.parse(u.publishedAt)>30*86400000 &&
                  <span className="ai-old-note">{t('Over 30 days old · check the release calendar','已超过 30 天，请核对最新日历')}</span>}
                {u.linkedEvents.length > 0 && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {u.linkedEvents.map((ev) => (
                      <button
                        key={ev.id}
                        type="button"
                        className="ai-pill-btn"
                        style={{ padding: '4px 10px', fontSize: 11.5 }}
                        onClick={() => onOpenEvent(ev.id)}
                      >
                        {ev.title} ({ev.eventDate})
                      </button>
                    ))}
                  </div>
                )}

                <div className="ai-update-actions">
                  <button
                    type="button"
                    className="ai-pill-btn"
                    style={{ padding: '5px 11px', fontSize: 12 }}
                    onClick={() => onOpenContent(u.contentId)}
                  >
                    <BookOpen size={12} /> {t('Read', '快速阅读')}
                  </button>
                  {u.url && safeHttpUrl(u.url) && (
                    <a
                      href={safeHttpUrl(u.url)!}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ fontSize: 12, color: 'var(--ds-signal)', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4, textDecoration: 'none' }}
                    >
                      {t('Official Post', '官方原文')} <ExternalLink size={12} />
                    </a>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
