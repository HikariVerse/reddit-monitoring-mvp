import type { ComponentProps } from 'react';
import type { ExploreCapabilitiesResponse } from '../../../../../packages/contracts/src/explore';
import { useI18n } from '@/i18n/translations';
import type { ExploreResearchPlatform } from '../explore/exploreSources';
import { PlatformCards, TimeRangePicker } from '../explore/ScopeSelectors';
import { Field } from '../ui/field';
import { Input } from '../ui/input';
import { Select } from '../ui/select';

export function ResearchKeywordsInput(props: ComponentProps<typeof Input>) {
  const { t } = useI18n();
  return <Input aria-label={t('Research keywords', '研究关键词')} maxLength={300} {...props} />;
}

/**
 * 研究范围：补充目标与深度 + 研究平台 + 时间范围。
 *
 * 平台与时间两块直接复用智能探索的控件（ScopeSelectors），
 * 保证「报告新建」和「智能探索」在同一件事上长得一样、行为一样。
 */
export function ResearchScopeFields({
  purpose, onPurposeChange, platforms, onTogglePlatform, fromDate, onFromDateChange, toDate, onToDateChange,
  profile, onProfileChange, disabled, capabilities, fixedDates,
}: {
  purpose: string; onPurposeChange: (value: string) => void;
  platforms?: readonly ExploreResearchPlatform[]; onTogglePlatform?: (platform: ExploreResearchPlatform) => void;
  fromDate: string; onFromDateChange: (value: string) => void;
  toDate: string; onToDateChange: (value: string) => void;
  fixedDates?: boolean;
  profile?: string; onProfileChange: (value: 'fast' | 'deep') => void;
  disabled?: boolean;
  capabilities?: ExploreCapabilitiesResponse;
}) {
  const { t } = useI18n();

  return (
    <div className="grid gap-[18px] text-sm">
      {/* 研究目标与分析深度是补充项，收进可展开区域，
          让首屏的视觉重心留在关键词输入与平台/时间范围上。 */}
      {!profile ? <Field label={t('Research purpose (optional)', '研究目的（可选）')}>
        <Input value={purpose} maxLength={600} onChange={e => onPurposeChange(e.target.value)} placeholder={t('What will you use this for?', '这组内容与哪项业务决定有关？')}/>
      </Field> : <details className="explore-scope-more">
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
              aria-label={t('Research purpose', '研究目的')}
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
      </details>}

      {platforms && onTogglePlatform && (
        <section className="explore-block explore-block--split">
          <div className="explore-block-head">
            <h2 className="explore-block-title">
              {t('Research platforms', '研究平台')}
              <small>{t('Multi-select · data sources for this study', '可多选 · 选择本次研究的数据来源')}</small>
            </h2>
          </div>
          <PlatformCards
            platforms={platforms}
            onToggle={onTogglePlatform}
            capabilities={capabilities}
            disabled={disabled}
          />
        </section>
      )}

      {!fixedDates && <section className="explore-block">
        <TimeRangePicker
          fromDate={fromDate}
          toDate={toDate}
          onFromDateChange={onFromDateChange}
          onToDateChange={onToDateChange}
          disabled={disabled}
          allHint={profile ? t('Covers all available dates for the selected sources', '不限日期，自动覆盖所选平台全部可用时间') : t('Use the selected edition window', '留空沿用简报周期，指定日期后以自选范围为准')}
        />
      </section>}
    </div>
  );
}
