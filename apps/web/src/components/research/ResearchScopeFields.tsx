import type { ComponentProps } from 'react';
import { useI18n } from '@/i18n/translations';
import { EXPLORE_PLATFORMS, type ExploreResearchPlatform } from '../explore/exploreSources';
import { Input } from '../ui/input';
import { Select } from '../ui/select';

export function ResearchKeywordsInput(props: ComponentProps<typeof Input>) {
  const { t } = useI18n();
  return <Input aria-label={t('Research keywords', '研究关键词')} maxLength={300} {...props} />;
}

export function ResearchScopeFields({
  purpose, onPurposeChange, platforms, onTogglePlatform, fromDate, onFromDateChange, toDate, onToDateChange,
  profile, onProfileChange, disabled,
}: {
  purpose: string; onPurposeChange: (value: string) => void;
  platforms?: readonly ExploreResearchPlatform[]; onTogglePlatform?: (platform: ExploreResearchPlatform) => void;
  fromDate: string; onFromDateChange: (value: string) => void;
  toDate: string; onToDateChange: (value: string) => void;
  profile: string; onProfileChange: (value: 'fast' | 'deep') => void;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  return (
    <div className="grid gap-3 text-sm">
      <label className="grid gap-1">
        <span>{t('Research purpose', '研究目的')}</span>
        <Input value={purpose} onChange={(event) => onPurposeChange(event.target.value)} maxLength={600}
          placeholder={t('e.g. Compare recurring customer complaints', '例如：比较不同产品反复出现的消费者痛点')} disabled={disabled} />
      </label>
      {platforms && onTogglePlatform && (
        <fieldset className="min-w-0" disabled={disabled}>
          <legend>{t('Platforms to research', '本次研究平台')}</legend>
          <div className="mt-1 flex flex-wrap gap-2">
            {(Object.keys(EXPLORE_PLATFORMS) as ExploreResearchPlatform[]).map((platform) => (
              <label key={platform} className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-md border px-3 has-[:checked]:border-primary has-[:checked]:bg-primary/10">
                <input type="checkbox" checked={platforms.includes(platform)} onChange={() => onTogglePlatform(platform)} />
                {t(EXPLORE_PLATFORMS[platform][0], EXPLORE_PLATFORMS[platform][1])}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="grid min-w-0 gap-1">
          <span>{t('Start date (UTC)', '开始日期（UTC）')}</span>
          <Input type="date" value={fromDate} max={toDate || undefined} disabled={disabled}
            onChange={(event) => onFromDateChange(event.target.value)} />
        </label>
        <label className="grid min-w-0 gap-1">
          <span>{t('End date (UTC)', '结束日期（UTC）')}</span>
          <Input type="date" value={toDate} min={fromDate || undefined} disabled={disabled}
            onChange={(event) => onToDateChange(event.target.value)} />
        </label>
        <label className="grid min-w-0 gap-1">
          <span>{t('Analysis depth', '分析深度')}</span>
          <Select value={profile === 'fast' ? 'fast' : 'deep'} disabled={disabled}
            onChange={(event) => onProfileChange(event.target.value === 'fast' ? 'fast' : 'deep')}>
            <option value="fast">{t('Quick', '快速')}</option>
            <option value="deep">{t('Deep', '深度')}</option>
          </Select>
        </label>
      </div>
    </div>
  );
}
