import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, RotateCcw, Search } from 'lucide-react';
import type { AiReleaseEventItem, AiVendorItem } from '../../api/ai-client';
import { useI18n } from '../../i18n/translations';
import { AiVendorLogo } from './AiVendorLogo';
import { aiLabel, displayEventDate, eventLimit, eventStatuses, eventTypes, type useTimelineWindow } from './aiReading';

interface AiTimelineGridProps {
  timeline: ReturnType<typeof useTimelineWindow>;
  onRetry?: () => void;
  vendors: AiVendorItem[];
  events: AiReleaseEventItem[];
  loading: boolean;
  total:number; offset:number; onPage:(offset:number)=>void;
  selectedVendor: string;
  onSelectVendor: (slug: string) => void;
  selectedEventType: string;
  onSelectEventType: (t: string) => void;
  selectedStatus: string;
  onSelectStatus: (s: string) => void;
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
  onSelectEvent: (eventId: string) => void;
}

function compactEventLabel(ev: AiReleaseEventItem): string {
  return ev.modelName?.trim() || ev.title;
}

export function AiTimelineGrid({
  timeline,
  onRetry,
  vendors,
  events,
  loading,total,offset,onPage,
  selectedVendor,
  onSelectVendor,
  selectedEventType,
  onSelectEventType,
  selectedStatus,
  onSelectStatus,
  searchQuery,
  onSearchQueryChange,
  onSelectEvent,
}: AiTimelineGridProps) {
  const { t, lang } = useI18n();
  const { zoom, setZoom, buckets, from, to, shift } = timeline;
  const scroll = useRef<HTMLDivElement>(null);
  const [showEmptyPeriods, setShowEmptyPeriods] = useState(false);
  const [preview, setPreview] = useState<{
    ev: AiReleaseEventItem; x: number; y: number; window: typeof buckets; expanded: boolean;
  } | null>(null);
  const showPreview = (ev: AiReleaseEventItem, x: number, y: number) =>
    setPreview({ev, x, y, window:buckets, expanded:showEmptyPeriods});

  useLayoutEffect(() => {
    const element = scroll.current;
    if (element) element.scrollLeft = element.scrollWidth;
  }, [buckets, loading, showEmptyPeriods]);

  const visibleVendors = useMemo(() => {
    if (!selectedVendor) return vendors;
    return vendors.filter((v) => v.slug === selectedVendor);
  }, [vendors, selectedVendor]);

  // A month-only date cannot support a comparison by week.
  const visibleEvents = useMemo(() => events.filter(ev =>
    ev.eventDate >= from && ev.eventDate <= to && ev.datePrecision !== 'unknown' &&
    (zoom !== 'week' || ev.datePrecision === 'day') &&
    visibleVendors.some(v => v.slug === ev.vendorSlug)), [events, from, to, zoom, visibleVendors]);
  const hovered = !loading && preview?.window === buckets && preview.expanded === showEmptyPeriods &&
    visibleEvents.includes(preview.ev) ? preview : null;

  const eventsByVendorAndBucket = useMemo(() => {
    const map = new Map<string, AiReleaseEventItem[]>();
    for (const ev of visibleEvents) {
      const bucket = buckets.find((b) => ev.eventDate >= b.startIso && ev.eventDate <= b.endIso);
      if (!bucket) continue;
      const key = `${ev.vendorSlug}::${bucket.key}`;
      const list = map.get(key) ?? [];
      list.push(ev);
      map.set(key, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.eventDate.localeCompare(b.eventDate) || a.title.localeCompare(b.title));
    }
    return map;
  }, [visibleEvents, buckets]);

  const vendorCountsInWindow = useMemo(() => {
    const counts = new Map<string, number>();
    for (const [k, list] of eventsByVendorAndBucket.entries()) {
      const slug = k.split('::')[0];
      counts.set(slug, (counts.get(slug) ?? 0) + list.length);
    }
    return counts;
  }, [eventsByVendorAndBucket]);

  const bucketCounts = buckets.map(b => visibleVendors.reduce((sum, v) =>
    sum + (eventsByVendorAndBucket.get(`${v.slug}::${b.key}`)?.length ?? 0), 0));
  const maximum = Math.max(1, ...bucketCounts);
  const sparse = bucketCounts.filter(count => count === 0).length >= buckets.length / 2;
  const columns = buckets.map((bucket, i) => ({...bucket, count: bucketCounts[i]}))
    .filter(b => !sparse || showEmptyPeriods || b.count > 0);
  const colMinWidth = zoom === 'week' ? 180 : zoom === 'month' ? 210 : 148;
  const gridTrackColumns = `184px repeat(${columns.length}, minmax(${colMinWidth}px, 1fr))`;

  return (
    <section className="ai-section" id="timeline" aria-label={t('AI Release Timeline', 'AI 产品发布时间轴')}>
      <div className="ai-section__head">
        <div>
          <h2 className="ai-section__title">{t('Vendor × Time Release Matrix', '厂商 × 时间发布矩阵')}</h2>
          <p className="ai-section__sub">{t('Open an event for sources, changes and pricing.', '点击事件查看原始公告、规格和价格。')}</p>
        </div>
        <div className="ai-window" role="group" aria-label={t('Visible dates', '查看日期范围')}>
          <button type="button" className="ai-pill-btn" onClick={() => shift(-1)} aria-label={t('Earlier dates', '上一时段')}><ChevronLeft size={16} /></button>
          <span>{from} – {to}</span>
          <button type="button" className="ai-pill-btn" onClick={() => shift(1)} aria-label={t('Later dates', '下一时段')}><ChevronRight size={16} /></button>
        </div>
      </div>

      <div className="ai-timeline-shell">
        <div className="ai-timeline-toolbar">
          <div className="ai-timeline-toolbar__group">
            <div className="ai-zoom-segmented" role="group" aria-label={t('Time range', '时间缩放')}>
              {(['week', 'month', '6m', '12m', 'year'] as const).map((z) => (
                <button
                  key={z}
                  type="button"
                  className={`ai-dark-btn ${zoom === z ? 'is-active' : ''}`}
                  aria-pressed={zoom === z}
                  onClick={() => setZoom(z)}
                >
                  {{week:t('4 weeks', '4 周'), month:t('3 mo', '3 个月'), '6m':t('6 mo', '6 个月'), '12m':t('12 mo', '12 个月'), year:t('Year', '全年')}[z]}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="ai-dark-btn ai-today-reset-btn"
              onClick={() => shift(0)}
              title={t('Reset to today', '回到今天')}
            >
              <RotateCcw size={12} /> {t('Today', '回到今天')}
            </button>
          </div>

          <div className="ai-timeline-toolbar__group">
            <select
              aria-label={t('Vendor filter', '筛选厂商')}
              className="ai-dark-select"
              value={selectedVendor}
              onChange={(e) => onSelectVendor(e.target.value)}
            >
              <option value="">{t('All Vendors', '全部厂商')}</option>
              {selectedVendor && !vendors.some(v=>v.slug===selectedVendor) && <option value={selectedVendor}>{selectedVendor}</option>}
              {([true,false] as const).map(hasEvents=><optgroup key={String(hasEvents)}
                label={hasEvents?t('Published calendar entries','有公开日历记录'):t('No published events','尚无公开事件')}>
                {vendors.filter(v=>!!v.eventCount===hasEvents).map(v=><option key={v.id} value={v.slug}>{v.name}</option>)}
              </optgroup>)}
            </select>

            <select
              aria-label={t('Event type filter', '筛选事件类型')}
              className="ai-dark-select"
              value={selectedEventType}
              onChange={(e) => onSelectEventType(e.target.value)}
            >
              <option value="">{t('All Types', '全部类型')}</option>
              {Object.entries(eventTypes).map(([id, labels]) => <option key={id} value={id}>{t(labels[0],labels[1])}</option>)}
            </select>

            <select
              aria-label={t('Status filter', '筛选发布状态')}
              className="ai-dark-select"
              value={selectedStatus}
              onChange={(e) => onSelectStatus(e.target.value)}
            >
              <option value="">{t('All Statuses', '全部状态')}</option>
              {Object.entries(eventStatuses).map(([id, labels]) => <option key={id} value={id}>{t(labels[0],labels[1])}</option>)}
            </select>

            <div className="ai-search-wrap">
              <Search size={13} className="ai-search-icon" />
              <input
                type="search"
                maxLength={120}
                aria-label={t('Search models or events', '搜索模型或事件')}
                className="ai-dark-input"
                placeholder={t('Search model/event...', '搜索模型或事件...')}
                value={searchQuery}
                onChange={(e) => onSearchQueryChange(e.target.value)}
              />
            </div>
          </div>
        </div>

        <div className="ai-timeline-legend">
          <div className="ai-timeline-legend__items">
            {Object.entries(eventStatuses).map(([key,labels])=><span key={key}>
              <i className={'ai-legend-dot state-'+key}/>{t(labels[0],labels[1])}
            </span>)}
            <span>
              <i className="ai-legend-dot is-today" />
              {t('Current Period', '当前周期')}
            </span>
            {visibleEvents.some(e => e.datePrecision === 'month') && <span>{t('~ Month only', '~ 仅精确到月')}</span>}
            {sparse && visibleEvents.length > 0 && <label>
              <input type="checkbox" checked={showEmptyPeriods} onChange={e => setShowEmptyPeriods(e.target.checked)} />
              {t('Include empty periods', '显示没有事件的时段')}
            </label>}
          </div>
          <span className="ai-timeline-count" aria-live="polite">
            {!loading && !onRetry && t(`${visibleEvents.length} events across ${vendorCountsInWindow.size} vendors`, `${vendorCountsInWindow.size} 家厂商 · ${visibleEvents.length} 条事件`)}
          </span>
        </div>
        {(selectedVendor || selectedEventType || selectedStatus || searchQuery || zoom==='week') && <div className="ai-filter-note">
          <span>{zoom==='week'?t('Weekly view includes day-precision records only.','按周查看仅含日期精确到日的事件。'):
            t('Event dates in UTC. Calendar filters do not affect rankings or announcements.','按 UTC 日历日期筛选，榜单与下方公告单独筛选。')}</span>
          {(selectedVendor || selectedEventType || selectedStatus || searchQuery) &&
            <button type="button" className="ai-pill-btn" onClick={()=>{
              onSelectVendor('');onSelectStatus('');onSelectEventType('');onSearchQueryChange('');
            }}>{t('Reset filters','重置日历筛选')}</button>}
        </div>}
        {!loading && !onRetry && (offset>0 || total>eventLimit) && <nav className="ai-filter-note" aria-label={t('Event pages','事件分页')}>
          <button type="button" className="ai-pill-btn" disabled={!offset} onClick={()=>onPage(Math.max(0,offset-eventLimit))}>{t('Newer','较新事件')}</button>
          <span>{visibleEvents.length?offset+1+'–'+(offset+events.length)+' / '+total:t('No more entries','当前页已无记录')}
            {t(' · counts reflect this page',' · 图中仅统计本页')}</span>
          {offset+eventLimit<=5000?<button type="button" className="ai-pill-btn" disabled={offset+eventLimit>=total} onClick={()=>onPage(offset+eventLimit)}>{t('Older','较早事件')}</button>:
            <span>{t('Narrow the date range','请缩小日期范围')}</span>}
        </nav>}
        {visibleEvents.length < events.length && <p className="ai-window-note">
          {t(`${events.length-visibleEvents.length} events could not be placed in this window. Try a monthly view.`, `${events.length-visibleEvents.length} 条事件未能定位到当前时间窗，可切换至按月查看。`)}
        </p>}
        {loading ? (
          <div className="ai-timeline-empty" role="status">{t('Loading releases…', '正在加载发布日历…')}</div>
        ) : onRetry ? (
          <div className="ai-timeline-empty" role="alert">
            {t('The timeline is unavailable.', '发布日历加载失败。')}
            <button type="button" className="ai-pill-btn" onClick={onRetry}>{t('Retry', '重试')}</button>
          </div>
        ) : !visibleEvents.length ? (
          <div className="ai-timeline-empty">
            <Calendar size={24} aria-hidden="true" />
            <div className="ai-timeline-empty__title">{t('No releases match these dates and filters', '所选日期和筛选条件下暂无发布事件')}</div>
            <p className="ai-timeline-empty__desc">{t('Try another period or check official updates below.', '可切换时段，或查看下方官方动态。')}</p>
          </div>
        ) : (
          <>
            <div className="ai-timeline-scroll" ref={scroll} role="region" aria-label={t('Timeline by vendor', '按厂商查看发布时间轴')} tabIndex={0}>
              <div className="ai-timeline-grid" style={{ minWidth: `${184 + columns.length * colMinWidth}px` }}>
                <div className="ai-timeline-header-row" style={{ gridTemplateColumns: gridTrackColumns }}>
                  <div className="ai-timeline-vendor-col">{t('Vendor', '厂商')}</div>
                  {columns.map((b, i) => (
                    <div key={b.key} className={`ai-timeline-month-cell ${b.isCurrent ? 'is-current' : ''}`}>
                      <span>{lang === 'zh' && zoom !== 'week' ? Number(b.startIso.slice(5,7))+'月' : b.label}</span>
                      {zoom !== 'week' && (i === 0 || columns[i-1].startIso.slice(0,4) !== b.startIso.slice(0,4)) &&
                        <span className="ai-month-year">{b.startIso.slice(0,4)}</span>}
                      {b.count>0 && <span className="ai-period-count">{b.count}</span>}
                      <span aria-hidden="true" className="ai-period-bar" style={{width: (100 * b.count / maximum) + '%'}} />
                      {b.isCurrent && <span className="ai-current-pill">{t('Now', '当前')}</span>}
                    </div>
                  ))}
                </div>

                {visibleVendors.map((v) => {
                  const rowCount = vendorCountsInWindow.get(v.slug) ?? 0;
                  if (!rowCount) return null;
                  const brandColor = v.brandColor || 'var(--ds-signal)';
                  return (
                    <div key={v.id} className="ai-timeline-row" style={{ gridTemplateColumns: gridTrackColumns }}>
                      <div className="ai-timeline-vendor-col">
                        <span className="ai-vendor-identity">
                          <span className="ai-vendor-logo-badge" style={{ color: brandColor }}>
                            <AiVendorLogo slug={v.slug} size={18} color={brandColor} />
                          </span>
                          <span className="ai-vendor-name">{v.name}</span>
                        </span>
                        <span className="ai-vendor-count">{rowCount}</span>
                      </div>
                      {columns.map((b) => {
                        const cellEvents = eventsByVendorAndBucket.get(`${v.slug}::${b.key}`) ?? [];
                        return (
                          <div key={b.key} className={`ai-timeline-cell ${b.isCurrent ? 'is-current' : ''}`}>
                            {cellEvents.map((ev) => (
                              <button
                                key={ev.id}
                                type="button"
                                className={`ai-event-chip state-${ev.eventStatus} ${ev.eventStatus === 'announced_future' ? 'is-future' : ''} ${ev.datePrecision === 'month' ? 'is-month-precision' : ''}`}
                                onClick={() => onSelectEvent(ev.id)}
                                onMouseEnter={(e) => showPreview(ev, e.clientX, e.clientY)}
                                onMouseMove={(e) => showPreview(ev, e.clientX, e.clientY)}
                                onMouseLeave={() => setPreview(null)}
                                onFocus={(e) => {
                                  const r = e.currentTarget.getBoundingClientRect();
                                  showPreview(ev, r.left, r.bottom);
                                }}
                                onBlur={() => setPreview(null)}
                                aria-label={`${ev.title} · ${displayEventDate(ev,t)} · ${aiLabel(eventStatuses,ev.eventStatus,t)}`}
                              >
                                {ev.datePrecision === 'day' && <time dateTime={ev.eventDate}>{ev.eventDate.slice(8)}</time>}
                                <span className="ai-event-chip__text">{compactEventLabel(ev)}
                                  {ev.modelName && <small>{aiLabel(eventTypes,ev.eventType,t)}</small>}
                                </span>
                              </button>
                            ))}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Mobile Stacked Timeline List */}
            <div className="ai-timeline-mobile">
              {visibleEvents.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  className={'ai-mobile-event-card state-'+ev.eventStatus}
                  onClick={() => onSelectEvent(ev.id)}
                >
                  <div className="ai-mobile-event-card__meta">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <AiVendorLogo slug={ev.vendorSlug} size={14} />
                      <span>{ev.vendorName} · {aiLabel(eventTypes, ev.eventType, t)}</span>
                    </span>
                    <span>{displayEventDate(ev, t)} · {aiLabel(eventStatuses, ev.eventStatus, t)}</span>
                  </div>
                  <div className="ai-mobile-event-card__title">{ev.title}</div>
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      {hovered && (
        <div
          className="ai-hover-popover"
          role="tooltip"
          style={{
            left: Math.max(8, Math.min(window.innerWidth - 320, hovered.x + 14)),
            top: Math.max(8, Math.min(window.innerHeight - 160, hovered.y + 14)),
          }}
        >
          <div className="ai-hover-popover__meta">
            <AiVendorLogo slug={hovered.ev.vendorSlug} size={13} />
            <span>
              {hovered.ev.vendorName} · {displayEventDate(hovered.ev, t)} · {aiLabel(eventStatuses,hovered.ev.eventStatus,t)}
            </span>
          </div>
          <div className="ai-hover-popover__title">{hovered.ev.title}</div>
          {(hovered.ev.summaryZh || hovered.ev.summaryEn) && (
            <div className="ai-hover-popover__summary">
              {((lang === 'zh' ? hovered.ev.summaryZh : hovered.ev.summaryEn) || hovered.ev.summaryZh || hovered.ev.summaryEn || '').slice(0, 140)}
            </div>
          )}
          <div className="ai-hover-popover__cta">
            {t('Click to inspect official evidence & specs →', '点击查看官方主证据与规格变动 →')}
          </div>
        </div>
      )}
    </section>
  );
}
