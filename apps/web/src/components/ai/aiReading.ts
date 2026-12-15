import { useMemo, useState } from 'react';

export type TimelineZoom = '6m' | '12m' | 'year' | 'month' | 'week';
export const eventLimit = 100;

export const eventTypes = {
  model_release: ['Model release', '新模型发布'],
  model_update: ['Model update', '模型更新'],
  api_release: ['API release', 'API 发布'],
  preview: ['Preview', '预览'],
  ga: ['General availability', '全面开放'],
  pricing_change: ['Pricing change', '价格调整'],
  deprecation: ['Deprecation', '弃用'],
  retirement: ['Retirement', '下线'],
  other: ['Other', '其他'],
} as const;

export const eventStatuses = {
  released: ['Released', '已发布'],
  announced_future: ['Upcoming', '已官宣待发布'],
  deprecated: ['Deprecated', '已弃用'],
  retired: ['Retired', '已下线'],
} as const;

export const sourceTiers = {
  official: ['Official', '官方来源'],
  historical_verified: ['Verified archive', '已核验历史资料'],
  manual_verified: ['Manually checked', '人工核验'],
} as const;

type Text = (en: string, zh: string) => string;
export function aiLabel(labels: Record<string, readonly [string, string]>, key: string, t: Text) {
  return Object.hasOwn(labels, key) ? t(...labels[key]) : key;
}

export function displayEventDate(item: {eventDate: string; datePrecision: string}, t: Text) {
  return item.datePrecision === 'day' ? item.eventDate : item.datePrecision === 'month'
    ? item.eventDate.slice(0, 7) : t('Date unconfirmed', '日期未确认');
}

interface TimeBucket {
  key: string;
  label: string;
  startIso: string;
  endIso: string;
  isCurrent: boolean;
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function toIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function buildTimeBuckets(zoom: TimelineZoom, anchor: Date, todayIso: string): TimeBucket[] {
  const y = anchor.getUTCFullYear();
  const m = anchor.getUTCMonth();
  const buckets: TimeBucket[] = [];

  if (zoom === 'week') {
    for (let w = -3; w <= 0; w++) {
      const start = new Date(Date.UTC(y, m, anchor.getUTCDate() + w * 7 - 6));
      const end = new Date(Date.UTC(y, m, anchor.getUTCDate() + w * 7));
      const startIso = toIsoDate(start);
      const endIso = toIsoDate(end);
      buckets.push({
        key: `${startIso}_${endIso}`,
        label: `${startIso.slice(5)} ~ ${endIso.slice(5)}`,
        startIso,
        endIso,
        isCurrent: todayIso >= startIso && todayIso <= endIso,
      });
    }
    return buckets;
  }

  const monthOffsets =
    zoom === 'month' ? [-2, -1, 0] :
    zoom === '6m' ? [-5, -4, -3, -2, -1, 0] :
    zoom === '12m' ? Array.from({ length: 12 }, (_, i) => i - 11) :
    Array.from({ length: 12 }, (_, i) => i - m);

  for (const offset of monthOffsets) {
    const start = new Date(Date.UTC(y, m + offset, 1));
    const end = new Date(Date.UTC(y, m + offset + 1, 0));
    const startIso = toIsoDate(start);
    const endIso = toIsoDate(end);
    const yr = start.getUTCFullYear();
    const mo = start.getUTCMonth();
    buckets.push({
      key: `${yr}-${String(mo + 1).padStart(2, '0')}`,
      label: MONTH_SHORT[mo],
      startIso,
      endIso,
      isCurrent: todayIso >= startIso && todayIso <= endIso,
    });
  }
  return buckets;
}

export function calendarScope(search:string) {
  const q = new URLSearchParams(search);
  const zoom=q.get('zoom');
  const anchor=q.get('anchor')||'';
  const offset=Number(q.get('offset'));
  const vendor=q.get('vendor')||'';
  return {
    zoom:(['6m','12m','year','week','month'].includes(zoom||'')?zoom:'12m') as TimelineZoom,
    anchor:/^(19|20)\d\d-\d\d-\d\d$/.test(anchor)&&Number.isFinite(Date.parse(anchor))?new Date(anchor):new Date(),
    vendor:/^[a-z0-9][a-z0-9_-]{0,47}$/.test(vendor)?vendor:'',
    eventType:Object.hasOwn(eventTypes,q.get('eventType')||'')?q.get('eventType')!:'',
    eventStatus:Object.hasOwn(eventStatuses,q.get('eventStatus')||'')?q.get('eventStatus')!:'',
    q:(q.get('q')||'').slice(0,120), offset:offset>0&&offset<=5000&&offset%eventLimit===0?offset:0,
  };
}

export function useTimelineWindow(initial=calendarScope('')) {
  const [zoom, setZoom] = useState<TimelineZoom>(initial.zoom);
  const [anchor, setAnchor] = useState(initial.anchor);
  const todayIso = toIsoDate(new Date());
  const buckets = useMemo(() => buildTimeBuckets(zoom, anchor, todayIso), [zoom, anchor, todayIso]);

  function shift(direction: -1 | 0 | 1) {
    if (!direction) return setAnchor(new Date());
    const monthStep = {year:12, '12m':12, '6m':6, month:3, week:0}[zoom];
    setAnchor(prev => {
      const year = prev.getUTCFullYear();
      const month = prev.getUTCMonth() + direction * monthStep;
      // Keep the anchor in the selected month even when the month ends before the 31st.
      const day = zoom === 'week' ? prev.getUTCDate() + direction * 28 :
        Math.min(prev.getUTCDate(), new Date(Date.UTC(year, month + 1, 0)).getUTCDate());
      return new Date(Date.UTC(year, month, day));
    });
  }

  return {zoom, setZoom, shift, anchor:toIsoDate(anchor),setAnchor, buckets, from:buckets[0].startIso, to:buckets[buckets.length - 1].endIso};
}
