import type { ComponentProps } from 'react';
import { useI18n } from '@/i18n/translations';
import { cn } from '@/lib/utils';
import { EXPLORE_PLATFORMS, type ExploreResearchPlatform } from '../explore/exploreSources';
import { Checkbox } from '../ui/checkbox';
import { Field } from '../ui/field';
import { Input } from '../ui/input';
import { Select } from '../ui/select';

function matchesQuickDays(fromDate: string, toDate: string, days: number | null): boolean {
  if (days === null) return !fromDate && !toDate;
  if (!fromDate || !toDate) return false;
  const end = new Date();
  const expectedTo = end.toISOString().slice(0, 10);
  const expectedFrom = new Date(end.getTime() - days * 86_400_000).toISOString().slice(0, 10);
  return fromDate === expectedFrom && toDate === expectedTo;
}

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
  const isAllAvailable = !fromDate && !toDate;

  return (
    <div className="grid gap-3 text-sm">
      {/* 研究目标与分析深度是补充项，收进可展开区域，
          让首屏的视觉重心留在关键词输入与平台/时间范围上。 */}
      <details className="explore-scope-more" open={false}>
        <summary>
          <span>{t('Research goal & analysis depth', '补充研究目标与分析深度')}</span>
          <span className="explore-scope-more-hint">
            {purpose.trim()
              ? purpose.trim().slice(0, 26) + (purpose.trim().length > 26 ? '…' : '')
              : profile === 'fast'
                ? t('Quick overview', '快速分析')
                : t('Deep analysis', '深度分析')}
          </span>
        </summary>
        <div className="grid gap-3 pt-3 sm:grid-cols-[1fr_180px]">
          <Field label={t('Research goal (optional)', '补充研究目标（可选）')}>
            <Input
              value={purpose}
              onChange={(event) => onPurposeChange(event.target.value)}
              maxLength={600}
              placeholder={t('e.g. Compare recurring customer complaints', '例如：比较不同产品反复出现的消费者痛点')}
              disabled={disabled}
            />
          </Field>
          <Field label={t('Analysis depth', '分析深度')}>
            <Select
              value={profile === 'fast' ? 'fast' : 'deep'}
              disabled={disabled}
              onChange={(event) => onProfileChange(event.target.value === 'fast' ? 'fast' : 'deep')}
              className="w-full"
            >
              <option value="fast">{t('Quick overview', '快速分析')}</option>
              <option value="deep">{t('Deep analysis', '深度分析')}</option>
            </Select>
          </Field>
        </div>
      </details>
      {platforms && onTogglePlatform && (
        <fieldset className="min-w-0 space-y-1.5" disabled={disabled}>
          <legend className="text-[13px] font-medium leading-[1.4] text-foreground">
            {t('Platforms', '研究平台')}
          </legend>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(EXPLORE_PLATFORMS) as ExploreResearchPlatform[]).map((platform) => {
              const checked = platforms.includes(platform);
              return (
                <label
                  key={platform}
                  className={cn(
                    'inline-flex h-9 cursor-pointer items-center gap-2 rounded-md border px-3 text-[13px] font-medium transition-colors duration-140',
                    checked
                      ? 'border-signal bg-selected text-signal-strong'
                      : 'border-control-border bg-card text-foreground hover:bg-muted/60',
                    disabled && 'cursor-not-allowed opacity-60',
                  )}
                >
                  <Checkbox
                    checked={checked}
                    disabled={disabled}
                    onCheckedChange={() => onTogglePlatform(platform)}
                  />
                  <span>{t(EXPLORE_PLATFORMS[platform][0], EXPLORE_PLATFORMS[platform][1])}</span>
                </label>
              );
            })}
          </div>
        </fieldset>
      )}
      <div className="grid gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-text-secondary">{t('Time range:', '时间范围：')}</span>
            {([
              { label: t('Last 7d', '近7天'), days: 7 },
              { label: t('Last 30d', '近30天'), days: 30 },
              { label: t('Last 90d', '近90天'), days: 90 },
              { label: t('All available', '全部可用'), days: null },
            ] as const).map((preset) => {
              const active = matchesQuickDays(fromDate, toDate, preset.days);
              return (
                <button
                  key={preset.label}
                  type="button"
                  disabled={disabled}
                  aria-pressed={active}
                  className={cn(
                    'h-7 rounded-md border px-2.5 text-xs font-medium transition-colors duration-140 disabled:opacity-50',
                    active
                      ? 'border-signal bg-selected text-signal-strong'
                      : 'border-border bg-card text-text-secondary hover:border-control-border hover:text-foreground',
                  )}
                  onClick={() => {
                    if (preset.days === null) {
                      onFromDateChange('');
                      onToDateChange('');
                      return;
                    }
                    const end = new Date();
                    const start = new Date(end.getTime() - preset.days * 86_400_000);
                    onFromDateChange(start.toISOString().slice(0, 10));
                    onToDateChange(end.toISOString().slice(0, 10));
                  }}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
          {isAllAvailable && (
            <span className="text-text-secondary">
              {t('Covers all available dates for the selected sources', '不限日期，自动覆盖所选平台全部可用时间')}
            </span>
          )}
        </div>
        {/* 日期输入保持紧凑宽度：两个日期框各占 180px 即可，不随表单宽度拉伸 */}
        {/* 日期输入只在选定具体范围时出现。「全部可用」时显示两个空日期框是冗余控件。 */}
        {!isAllAvailable && (
        <div className="grid gap-3 sm:grid-cols-[180px_180px]">
          <Field label={t('Start date (UTC)', '开始日期（UTC）')}>
            <Input
              type="date"
              value={fromDate}
              max={toDate || undefined}
              disabled={disabled}
              onChange={(event) => onFromDateChange(event.target.value)}
            />
          </Field>
          <Field label={t('End date (UTC)', '结束日期（UTC）')}>
            <Input
              type="date"
              value={toDate}
              min={fromDate || undefined}
              disabled={disabled}
              onChange={(event) => onToDateChange(event.target.value)}
            />
          </Field>
        </div>
        )}
      </div>
    </div>
  );
}
