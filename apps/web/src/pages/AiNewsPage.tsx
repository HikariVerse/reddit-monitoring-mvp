import { aiPlanPath } from '../lib/automationScope';
import { useAssistantSelection } from '../lib/assistantContext';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Calendar, ChartNoAxesColumn, Newspaper, ShieldCheck } from 'lucide-react';
import { calendarScope, eventLimit, useTimelineWindow } from '../components/ai/aiReading';
import {
  useAiEventsQuery,
  useAiUpdatesQuery,
  useAiVendorsQuery,
} from '../api/ai-client';
import { AiEventDrawer } from '../components/ai/AiEventDrawer';
import { AiOfficialUpdates } from '../components/ai/AiOfficialUpdates';
import { AiRankingsSection } from '../components/ai/AiRankingsSection';
import { AiTimelineGrid } from '../components/ai/AiTimelineGrid';
import { ReaderDrawer } from '../components/stories/ReaderDrawer';
import {
  type ReaderPreview,
  evidenceToReaderPreview,
} from '../components/stories/readerTypes';
import type { Actor } from '../contracts/api';
import { useI18n } from '../i18n/translations';
import '../styles/ai-center.css';

interface AiNewsPageProps {
  actor?: Actor | null;
  search?: string;
  onNavigate?: (path: string) => void;
  onOpenAuth?: (tab?: 'login' | 'register', reason?: string, pendingTarget?: string) => void;
}

function readEventIdFromSearch(search: string): string | null {
  const sp = new URLSearchParams(search || window.location.search);
  return sp.get('event');
}

export function AiNewsPage({ actor = null, search = '', onNavigate, onOpenAuth }: AiNewsPageProps) {
  const { t } = useI18n();
  const isAdmin = actor?.role === 'owner' || actor?.role === 'admin';

  const [initial]=useState(()=>calendarScope(search||window.location.search));
  const [selectedVendor, setSelectedVendor] = useState(initial.vendor);
  const [selectedEventType, setSelectedEventType] = useState(initial.eventType);
  const [selectedStatus, setSelectedStatus] = useState(initial.eventStatus);
  const [searchQuery, setSearchQuery] = useState(initial.q);
  const [offset,setOffset] = useState(initial.offset);
  const [updatesVendor, setUpdatesVendor] = useState('');
  const [activeEventId, setActiveEventId] = useState<string | null>(() => readEventIdFromSearch(search));
  const [readerPreview, setReaderPreview] = useState<ReaderPreview | null>(null);

  const vendorsQ = useAiVendorsQuery();
  const timeline = useTimelineWindow(initial);
  const precision = timeline.zoom==='week'?'day':undefined;
  useEffect(()=>{
    if(window.location.pathname!=='/ai') return;
    const url=new URL(window.location.href);
    const values={vendor:selectedVendor,eventType:selectedEventType,eventStatus:selectedStatus,
      q:searchQuery.trim(),zoom:timeline.zoom,anchor:timeline.anchor,offset:offset?String(offset):''};
    for(const [key,value] of Object.entries(values)) {
      if(value)url.searchParams.set(key,value);
      else url.searchParams.delete(key);
    }
    window.history.replaceState(window.history.state,'',url);
  },[selectedVendor,selectedEventType,selectedStatus,searchQuery,timeline.zoom,timeline.anchor,offset]);
  useAssistantSelection('/ai', {
    vendor:selectedVendor,eventType:selectedEventType,eventStatus:selectedStatus,from:timeline.from,to:timeline.to,
    q:searchQuery.trim(),event:activeEventId,precision,
  });
  const eventsQ = useAiEventsQuery({
    vendor: selectedVendor || undefined,
    eventType: selectedEventType || undefined,
    eventStatus: selectedStatus || undefined,
    from: timeline.from,
    to: timeline.to,
    q: searchQuery.trim() || undefined,
    limit: eventLimit,offset,precision,
  });
  const updatesQ = useAiUpdatesQuery({
    vendor: updatesVendor || undefined,
    limit: 12,
  });

  const openEvent = useCallback((id: string | null) => {
    setActiveEventId(id);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set('event', id);
    else url.searchParams.delete('event');
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  }, []);

  const [prevSearch, setPrevSearch] = useState(search);
  if (search !== prevSearch) {
    setPrevSearch(search);
    setActiveEventId(readEventIdFromSearch(search));
  }

  useEffect(() => {
    const onPop = () => {
      if(window.location.pathname!=='/ai')return;
      const restored=calendarScope(window.location.search);
      setSelectedVendor(restored.vendor);setSelectedEventType(restored.eventType);
      setSelectedStatus(restored.eventStatus);setSearchQuery(restored.q);setOffset(restored.offset);
      timeline.setAnchor(restored.anchor);timeline.setZoom(restored.zoom);
      setActiveEventId(readEventIdFromSearch(window.location.search));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const vendors = vendorsQ.data?.items ?? [];
  const events = eventsQ.data?.items ?? [];
  const updates = useMemo(() => updatesQ.data?.items ?? [], [updatesQ.data?.items]);

  const openContentById = useCallback(
    (contentId: string) => {
      const matched = updates.find((u) => u.contentId === contentId);
      setReaderPreview({
        id: contentId,
        platform: 'web',
        title: matched?.title ?? t('Official Update', '官方一手更新'),
        url: matched?.url ?? null,
        author: matched?.vendorName ?? matched?.sourceName ?? null,
        excerpt: matched?.summary ?? null,
        thumbnail: null,
        sourceLabel: matched?.sourceName ?? 'AI Official',
        tier: matched?.sourceTier==='T2'||matched?.sourceTier==='T1_5'?matched.sourceTier:'T1',
        publishedAt: matched?.publishedAt ?? null,
        discoveredAt: matched?.publishedAt ?? new Date().toISOString(),
        related: [],
      });
    },
    [updates, t],
  );

  return (
    <div className="ai-page">
      <div className="ai-container">
        <header className="ai-hero">
          <div>
            <h1 className="ai-hero__title">
              {t('Verified AI Model Releases, Changelogs & Benchmarks', '官方可核验 AI 模型发布时间轴与情报中心')}
            </h1>
          </div>

          <nav className="ai-hero__nav" aria-label={t('AI sections', 'AI 情报栏目')}>
            <a href="#timeline" className="ai-pill-btn">
              <Calendar size={14} /> {t('Timeline', '发布日历')}
            </a>
            <a href="#rankings" className="ai-pill-btn">
              <ChartNoAxesColumn size={14} /> {t('Rankings', '能力榜单')}
            </a>
            <a href="#official-updates" className="ai-pill-btn">
              <Newspaper size={14} /> {t('Official Updates', '官方动态')}
              {updatesQ.isSuccess && <b>{updates.length}</b>}
            </a>
            {onNavigate && <button type="button" className="ai-pill-btn" onClick={()=>{
              const target = aiPlanPath({
                vendor:selectedVendor,eventType:selectedEventType,eventStatus:selectedStatus,q:searchQuery,from:timeline.from,to:timeline.to,precision,
              });
              if (!actor && onOpenAuth) {
                onOpenAuth('login', t('Sign in to schedule AI calendar reports.', '请先登录后订阅 AI 发布日历报告'), target);
                return;
              }
              onNavigate(target);
            }}>{t('Schedule calendar report','订阅日历报告')}</button>}
            {isAdmin && onNavigate && (
              <button
                type="button"
                className="ai-pill-btn is-active"
                onClick={() => onNavigate('/admin/queue')}
              >
                <ShieldCheck size={14} /> {t('Review Queue', '进入审核队列')}
              </button>
            )}
          </nav>
        </header>

        <AiTimelineGrid
          timeline={{...timeline,setZoom:value=>{setOffset(0);timeline.setZoom(value)},shift:value=>{setOffset(0);timeline.shift(value)}}}
          offset={offset} total={eventsQ.data?.total ?? 0} onPage={setOffset}
          onRetry={eventsQ.isError || vendorsQ.isError ? () => {
            if (eventsQ.isError) void eventsQ.refetch();
            if (vendorsQ.isError) void vendorsQ.refetch();
          } : undefined}
          vendors={vendors}
          events={events}
          loading={vendorsQ.isLoading || eventsQ.isLoading}
          selectedVendor={selectedVendor}
          onSelectVendor={value=>{setOffset(0);setSelectedVendor(value)}}
          selectedEventType={selectedEventType}
          onSelectEventType={value=>{setOffset(0);setSelectedEventType(value)}}
          selectedStatus={selectedStatus}
          onSelectStatus={value=>{setOffset(0);setSelectedStatus(value)}}
          searchQuery={searchQuery}
          onSearchQueryChange={value=>{setOffset(0);setSearchQuery(value)}}
          onSelectEvent={(id) => openEvent(id)}
        />

        <AiRankingsSection />

        <AiOfficialUpdates
          onRetry={updatesQ.isError ? () => void updatesQ.refetch() : undefined}
          vendors={vendors}
          updates={updates}
          loading={updatesQ.isLoading}
          calendarVendor={selectedVendor}
          selectedVendor={updatesVendor}
          onSelectVendor={setUpdatesVendor}
          onOpenEvent={(id) => openEvent(id)}
          onOpenContent={openContentById}
        />
      </div>

      <AiEventDrawer
        eventId={readerPreview ? null : activeEventId}
        onClose={() => openEvent(null)}
        onFollow={vendor=>{
          setSelectedVendor(vendor);setOffset(0);setSelectedEventType('');setSelectedStatus('');setSearchQuery('');
          setUpdatesVendor(vendor);openEvent(null);document.getElementById('timeline')?.scrollIntoView();
        }}
        onSelectEvent={(id) => openEvent(id)}
        onOpenContent={openContentById}
      />

      {readerPreview && (
        <ReaderDrawer
          preview={readerPreview}
          actor={actor}
          onOpenAuth={(tab, reason) => onOpenAuth?.(tab, reason, '/ai')}
          onSelectRelated={(ev) => setReaderPreview(evidenceToReaderPreview(ev))}
          onClose={() => setReaderPreview(null)}
        />
      )}
    </div>
  );
}
