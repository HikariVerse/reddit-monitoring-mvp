import { Filter, Layers, Lock, RotateCcw, Sparkles } from 'lucide-react';
import type { ExploreAnalyzeResponse } from '../../../../../packages/contracts/src/explore';
import type { MeaningChoice } from '../../../../../packages/contracts/src/quick-search';
import { useI18n } from '@/i18n/translations';
import { EXPLORE_PLATFORMS, type ExploreResearchPlatform } from './exploreSources';
import type { Source } from './readingSources';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';

export function ExploreOverviewMatrix({
  research,
  sources,
  activePlatform,
  onSelectPlatform,
  onDrillMeaning,
  onClearMeaning,
}: {
  research: ExploreAnalyzeResponse;
  sources: Source[];
  activePlatform: ExploreResearchPlatform | null;
  onSelectPlatform: (platform: ExploreResearchPlatform | null) => void;
  onDrillMeaning?: (choice: MeaningChoice) => void;
  onClearMeaning?: () => void;
}) {
  const { t } = useI18n();
  const matrix = research.meaningMatrix;
  const rows = matrix?.rows ?? [];
  const totalAnalyzed = sources.reduce((sum, s) => sum + (s.study?.sourceProfile.analyzedDocuments ?? 0), 0);
  const platformList = sources.filter((s) => s.platform && s.study) as (Source & { platform: ExploreResearchPlatform })[];

  return (
    <section
      className="rounded-xl border border-border bg-card p-4 shadow-xs"
      aria-label={t('Interactive scope overview', '探索总览与交互筛选')}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <Filter size={15} className="text-primary" aria-hidden="true" />
          <h2 className="m-0 text-sm font-semibold text-foreground">
            {rows.length >= 2
              ? t('Meaning × Platform Overview (Click to filter)', '语义 × 平台总览（点击任意项即刻筛选下方结果）')
              : t('Platform Coverage Overview (Click to filter)', '多平台内容总览（点击平台即刻筛选下方结果）')}
          </h2>
          {matrix?.selectedMeaningLabel && (
            <Badge variant="secondary" className="gap-1 text-xs">
              <Lock size={11} aria-hidden="true" />
              <span>{t('Meaning isolated:', '词义已隔离：')}{matrix.selectedMeaningLabel}</span>
            </Badge>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {matrix?.selectedMeaningId && onClearMeaning && (
            <Button type="button" size="xs" variant="outline" onClick={onClearMeaning}>
              <RotateCcw size={12} />
              <span>{t('Compare all meanings', '切回全词义对比')}</span>
            </Button>
          )}
          {activePlatform && (
            <Button type="button" size="xs" variant="ghost" onClick={() => onSelectPlatform(null)}>
              <Layers size={12} />
              <span>{t('All platforms', '查看全部平台')}</span>
            </Button>
          )}
        </div>
      </div>

      {/* Platform interactive cards strip (always visible above the fold) */}
      {platformList.length > 1 && (
        <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4" role="group" aria-label={t('Filter by platform', '按平台筛选')}>
          <button
            type="button"
            aria-pressed={activePlatform === null}
            onClick={() => onSelectPlatform(null)}
            className={`flex flex-col gap-1 rounded-lg border p-2.5 text-left transition-colors ${
              activePlatform === null
                ? 'border-primary bg-primary/5 ring-1 ring-primary/30'
                : 'border-border/80 bg-background hover:bg-muted/50'
            }`}
          >
            <span className="text-xs font-medium text-muted-foreground">{t('All selected platforms', '全部已选平台')}</span>
            <strong className="text-base tabular-nums text-foreground">{totalAnalyzed.toLocaleString()}</strong>
            <span className="text-[11px] text-muted-foreground">{platformList.length} {t('sources ready', '个来源就绪')}</span>
          </button>
          {platformList.map((s) => {
            const count = s.study?.sourceProfile.analyzedDocuments ?? 0;
            const share = totalAnalyzed > 0 ? Math.round((count / totalAnalyzed) * 100) : 0;
            const isSelected = activePlatform === s.platform;
            const label = t(EXPLORE_PLATFORMS[s.platform][0], EXPLORE_PLATFORMS[s.platform][1]);
            const unit = s.study?.sourceProfile.sampleUnit === 'article_event' ? t('events', '个事件') : t('items', '条');
            return (
              <button
                key={s.platform}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onSelectPlatform(isSelected ? null : s.platform)}
                className={`flex flex-col gap-1 rounded-lg border p-2.5 text-left transition-colors ${
                  isSelected
                    ? 'border-primary bg-primary/5 ring-1 ring-primary/30'
                    : 'border-border/80 bg-background hover:bg-muted/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">{label}</span>
                  <span className="text-[11px] tabular-nums text-muted-foreground">{share}%</span>
                </div>
                <strong className="text-base tabular-nums text-foreground">
                  {count.toLocaleString()} <small className="text-xs font-normal text-muted-foreground">{unit}</small>
                </strong>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-primary/70" style={{ width: `${Math.max(count > 0 ? 4 : 0, share)}%` }} />
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Multi-meaning × Platform comparison matrix (when all meanings selected) */}
      {rows.length >= 2 && (
        <div className="overflow-x-auto rounded-lg border border-border/80">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-muted-foreground">
                <th className="px-3 py-2 font-medium">{t('Detected meaning', '识别语义')}</th>
                <th className="px-3 py-2 font-medium">{t('Key distinguishing terms', '典型特征词差异')}</th>
                <th className="px-2.5 py-2 text-right font-medium">{t('News', '资讯')}</th>
                <th className="px-2.5 py-2 text-right font-medium">Reddit</th>
                <th className="px-2.5 py-2 text-right font-medium">X</th>
                <th className="px-3 py-2 text-right font-medium">{t('Action', '下钻筛选')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b border-border/60 last:border-b-0 hover:bg-muted/30">
                  <td className="px-3 py-2 font-semibold text-foreground">
                    {row.label}
                    <span className="ml-1.5 text-[11px] font-normal tabular-nums text-muted-foreground">({row.total})</span>
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">
                    {row.topTerms.length > 0 ? row.topTerms.join(' · ') : '—'}
                  </td>
                  <td className="px-2.5 py-2 text-right tabular-nums">
                    <button
                      type="button"
                      disabled={row.byPlatform.web === 0}
                      onClick={() => onSelectPlatform('web')}
                      className="underline-offset-2 hover:text-primary hover:underline disabled:no-underline disabled:opacity-40"
                    >
                      {row.byPlatform.web}
                    </button>
                  </td>
                  <td className="px-2.5 py-2 text-right tabular-nums">
                    <button
                      type="button"
                      disabled={row.byPlatform.reddit === 0}
                      onClick={() => onSelectPlatform('reddit')}
                      className="underline-offset-2 hover:text-primary hover:underline disabled:no-underline disabled:opacity-40"
                    >
                      {row.byPlatform.reddit}
                    </button>
                  </td>
                  <td className="px-2.5 py-2 text-right tabular-nums">
                    <button
                      type="button"
                      disabled={row.byPlatform.x === 0}
                      onClick={() => onSelectPlatform('x')}
                      className="underline-offset-2 hover:text-primary hover:underline disabled:no-underline disabled:opacity-40"
                    >
                      {row.byPlatform.x}
                    </button>
                  </td>
                  <td className="px-3 py-2 text-right">
                    {onDrillMeaning && (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => onDrillMeaning({ id: row.id, label: row.label, includeTerms: row.topTerms })}
                      >
                        <Sparkles size={11} />
                        <span>{t('Isolate this meaning', '只看此词义')}</span>
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
