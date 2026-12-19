import { useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Calendar, Check, LockKeyhole, MessageSquare, Newspaper } from 'lucide-react';
import { recentResearchWindow, type ExploreCapabilitiesResponse } from '../../../../../packages/contracts/src/explore';
import { liveFetch } from '@/api/client';
import { useI18n } from '@/i18n/translations';
import { EXPLORE_PLATFORMS, type ExploreResearchPlatform } from './exploreSources';
import { Input } from '../ui/input';

/**
 * 研究平台与时间范围的选择控件。
 *
 * 智能探索与报告新建共用同一套控件：两处的语义完全相同（多选平台、圈定时间），
 * 之前各写一份导致报告页是「勾选框一排」、探索页是「三张说明卡」。
 * 合并后视觉与交互只有一份实现，改一处两边同步。
 */

const PLATFORM_COPY: Record<ExploreResearchPlatform, [string, string]> = {
  web: ['Industry news, media coverage and product updates', '行业资讯、媒体报道与技术动态'],
  reddit: ['Community discussion, product reputation and user needs', '社区讨论、产品口碑与用户需求'],
  x: ['Trending events, public opinion and spread dynamics', '热点事件、公众观点与传播动态'],
};

const PRESETS = [
  { id: '7', en: 'Last 7 days', zh: '近 7 天' },
  { id: '30', en: 'Last 30 days', zh: '近 30 天' },
  { id: '90', en: 'Last 90 days', zh: '近 90 天' },
  { id: 'all', en: 'All available', zh: '全部可用' },
] as const;

function platformCoverageLabel(
  platform: ExploreResearchPlatform,
  cap: ExploreCapabilitiesResponse | undefined,
  t: (en: string, zh: string) => string,
) {
  if (!cap) return t('Coverage not verified', '资料量待核实');
  const count = cap.liveContentCounts[platform === 'web' ? 'infoStream' : platform].toLocaleString();
  const latest = cap.poolCoverage?.find(item => item.platform === platform)?.latest?.slice(0, 10);
  const archive = platform === 'reddit' && cap.archiveAvailable ? [...cap.archiveMonths].sort() : [];
  return [
    t(`${count} stored`, `站内 ${count} 条`) + (latest ? t(` · newest ${latest}`, ` · 最新 ${latest}`) : ''),
    archive.length ? t(`${archive.length} archive months · latest ${archive.at(-1)}`, `归档 ${archive.length} 个月 · 最新 ${archive.at(-1)}`) : '',
  ].filter(Boolean).join('\n');
}

/** 平台图标：资讯用报纸、Reddit 用对话气泡、X 用官方字形，三处共用一份映射。 */
export function PlatformLogo({ platformId, size = 20 }: { platformId: ExploreResearchPlatform; size?: number }) {
  if (platformId === 'web') return <Newspaper size={size} />;
  if (platformId === 'reddit') return <MessageSquare size={size} />;
  return (
    <svg width={size - 3} height={size - 3} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M18.9 2H22l-6.8 7.8L23.2 22H17l-4.9-7.4L5.6 22H2.4l7.3-8.4L2 2h6.4l4.5 6.8L18.9 2Zm-1.1 18h1.7L7.4 3.9H5.6L17.8 20Z" />
    </svg>
  );
}

export function PlatformCards({
  platforms,
  onToggle,
  capabilities,
  lockReddit = false,
  lockedPlatforms,
  disabled = false,
}: {
  platforms: readonly ExploreResearchPlatform[];
  onToggle: (platform: ExploreResearchPlatform) => void;
  capabilities?: ExploreCapabilitiesResponse;
  lockReddit?: boolean;
  lockedPlatforms?: Partial<Record<ExploreResearchPlatform, string>>;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  /* 报告新建页没有传 capabilities：这里按同一 queryKey 自行取一次，
     与探索页共享缓存，所以覆盖量在两处始终一致。 */
  const capabilitiesQuery = useQuery({
    queryKey: ['explore-capabilities'],
    queryFn: ({ signal }) => liveFetch<ExploreCapabilitiesResponse>('/explore/capabilities', { signal }),
    enabled: !capabilities,
    retry: false,
    staleTime: 60_000,
  });
  const cap = capabilities ?? capabilitiesQuery.data;
  const groupId = useId();

  return (
    <div className="explore-platform-grid">
      {(['web', 'reddit', 'x'] as const).map((platformId) => {
        const on = platforms.includes(platformId);
        const lockReason = lockedPlatforms?.[platformId];
        const isLocked = Boolean(lockReason);
        return (
          <button
            key={platformId}
            type="button"
            className={`explore-platform-card ${on ? 'is-on' : ''} ${isLocked ? 'opacity-65 cursor-not-allowed' : ''}`}
            role="checkbox"
            aria-checked={on}
            aria-label={t(EXPLORE_PLATFORMS[platformId][0], EXPLORE_PLATFORMS[platformId][1])}
            aria-describedby={`${groupId}-${platformId}-details ${groupId}-${platformId}-count`}
            title={lockReason}
            disabled={disabled || isLocked || (lockReddit && platformId === 'reddit' && on)}
            onClick={() => onToggle(platformId)}
          >
            <span className="explore-platform-icon" aria-hidden="true">
              <PlatformLogo platformId={platformId} />
            </span>
            <span className="explore-platform-copy">
              <strong>{t(EXPLORE_PLATFORMS[platformId][0], EXPLORE_PLATFORMS[platformId][1])}</strong>
              <span id={`${groupId}-${platformId}-details`} className="explore-platform-desc">{t(PLATFORM_COPY[platformId][0], PLATFORM_COPY[platformId][1])}</span>
              <span id={`${groupId}-${platformId}-count`} className="explore-platform-coverage">{lockReason ?? platformCoverageLabel(platformId, cap, t)}</span>
            </span>
            <span className={`selection-chk ${on ? 'is-on' : ''}`} aria-hidden="true">
              {isLocked ? <LockKeyhole size={11} /> : on && <Check size={12} strokeWidth={3} />}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function TimeRangePicker({
  fromDate,
  toDate,
  onFromDateChange,
  onToDateChange,
  disabled = false,
  allHint,
  bounds,
}: {
  fromDate: string;
  toDate: string;
  onFromDateChange: (value: string) => void;
  onToDateChange: (value: string) => void;
  disabled?: boolean;
  allHint?: string;
  bounds?: { first: string; last: string };
}) {
  const { t } = useI18n();
  const [customOpen, setCustomOpen] = useState(false);

  const now = bounds ? new Date(bounds.last + 'T00:00:00Z') : new Date();
  const todayIso = now.toISOString().slice(0, 10);
  const presetFrom = (days: number) => recentResearchWindow(days, now).fromDate;
  const matchedPreset = !fromDate && !toDate
    ? 'all'
    : PRESETS.filter((preset) => preset.id !== 'all').find(
        (preset) => presetFrom(Number(preset.id)) === fromDate && todayIso === toDate,
      )?.id;
  /* 手动展开「自定义」时不再让匹配到的区间保持高亮：
     两个按钮同时亮会让人不知道当前生效的到底是哪一个。 */
  const showCustom = customOpen || (Boolean(fromDate || toDate) && !matchedPreset);
  const activePreset = showCustom ? 'custom' : matchedPreset ?? 'all';
  const hint = !fromDate && !toDate
    ? allHint ?? t('Covers all time available on the selected platforms', '覆盖所选平台全部可用时间')
    : `${fromDate || '—'} ~ ${toDate || '—'} (UTC)`;

  return (
    <>
      <div className="explore-time-row">
        <b className="explore-time-label">{t('Time range', '时间范围')}</b>
        <div className="explore-time-buttons" role="group" aria-label={t('Time range', '时间范围')}>
          {PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={`explore-time-btn ${activePreset === preset.id ? 'is-on' : ''}`}
              aria-pressed={activePreset === preset.id}
              disabled={disabled || Boolean(bounds && preset.id !== 'all' && presetFrom(Number(preset.id)) < bounds.first)}
              onClick={() => {
                setCustomOpen(false);
                if (preset.id === 'all') {
                  onFromDateChange('');
                  onToDateChange('');
                  return;
                }
                onFromDateChange(presetFrom(Number(preset.id)));
                onToDateChange(todayIso);
              }}
            >
              {bounds && preset.id !== 'all'
                ? t(`Final ${preset.id} days`, `末 ${preset.id} 天`)
                : t(preset.en, preset.zh)}
            </button>
          ))}
          <button
            type="button"
            className={`explore-time-btn ${showCustom ? 'is-on' : ''}`}
            aria-pressed={showCustom}
            disabled={disabled}
            onClick={() => {
              setCustomOpen(true);
              if (!fromDate && !toDate) {
                onFromDateChange(bounds && presetFrom(30) < bounds.first ? bounds.first : presetFrom(30));
                onToDateChange(todayIso);
              }
            }}
          >
            <Calendar size={13} aria-hidden="true" />
            {t('Custom', '自定义')}
          </button>
        </div>
        <span className="explore-time-hint">{hint}</span>
      </div>

      {showCustom && (
        <div className="explore-date-fields">
          <label className="explore-field">
            <span className="explore-field-label">{t('Start date (UTC)', '开始日期（UTC）')}</span>
            <Input type="date" value={fromDate} min={bounds?.first} max={todayIso} disabled={disabled} onChange={(e) => onFromDateChange(e.target.value)} />
          </label>
          <label className="explore-field">
            <span className="explore-field-label">{t('End date (UTC)', '结束日期（UTC）')}</span>
            <Input type="date" value={toDate} min={bounds?.first} max={todayIso} disabled={disabled} onChange={(e) => onToDateChange(e.target.value)} />
          </label>
          {fromDate && toDate && fromDate > toDate
            ? <p role="alert" className="text-xs text-danger">{t('The end date must be on or after the start date.', '结束日期不能早于开始日期。')}</p>
            : <p className="explore-field-help">{t('Both dates are inclusive and interpreted as UTC days.', '起止日均包含在内，按 UTC 自然日计算。')}</p>}
        </div>
      )}
    </>
  );
}
