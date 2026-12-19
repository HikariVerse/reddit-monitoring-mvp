import type { ReactNode } from 'react';
import { ArrowRight, FileText, FolderPlus, Lock, Search, SlidersHorizontal, Sparkles } from 'lucide-react';
import type { ExploreAnalyzeResponse } from '../../../../../packages/contracts/src/explore';
import type { MeaningChoice } from '../../../../../packages/contracts/src/quick-search';
import { useI18n } from '@/i18n/translations';
import { EXPLORE_PLATFORMS, type ExploreResearchPlatform } from './exploreSources';
import type { Source } from './readingSources';
import { Button } from '../ui/button';

export function ExploreOverviewMatrix({
  research,
  sources,
  activePlatform,
  primaryDetailPlatform,
  dateControl,extraActions,extraTabs,reportLabel,
  canSaveProject,
  savingProject,
  onSelectPlatform,
  onDrillMeaning,
  onClearMeaning,
  onGenerateReport,
  onSaveProject,
  onEditScope,
  editLabel,
}: {
  research: ExploreAnalyzeResponse;
  sources: Source[];
  activePlatform: ExploreResearchPlatform | null;
  primaryDetailPlatform?: ExploreResearchPlatform;
  dateControl?: ReactNode;
  extraActions?:ReactNode;
  extraTabs?:ReactNode;
  reportLabel?:string;
  canSaveProject?: boolean;
  savingProject?: boolean;
  onSelectPlatform: (platform: ExploreResearchPlatform | null) => void;
  onDrillMeaning?: (choice: MeaningChoice) => void;
  onClearMeaning?: () => void;
  onGenerateReport?: () => void;
  onSaveProject?: () => void;
  onEditScope: () => void;
  editLabel: string;
}) {
  const { t } = useI18n();
  const matrix = research.meaningMatrix;
  const rows = matrix?.rows ?? [];
  const totalAnalyzed = sources.reduce((sum, s) => sum + (s.study?.sourceProfile.analyzedDocuments ?? 0), 0);
  const platformList = sources.filter((s) => s.platform && s.study) as (Source & { platform: ExploreResearchPlatform })[];
  const detailPlatformLabel = primaryDetailPlatform
    ? t(EXPLORE_PLATFORMS[primaryDetailPlatform][0], EXPLORE_PLATFORMS[primaryDetailPlatform][1])
    : null;

  return (
    <>
      {/* Single Unified Sticky Workspace Header (Identity + 2 Business Exits + Unified Platform Switcher) */}
      <header className="ex-sticky-bar" aria-label={t('Explore workspace bar', '探索结果控制栏')}>
        <div className="ex-sticky-top">
          <div className="ex-sticky-identity">
            <Search size={16} className="text-primary" aria-hidden="true" />
            <span className="ex-sticky-query">{research.query || t('Full scope', '全范围')}</span>
            <span className="ex-sticky-pill">
              {totalAnalyzed.toLocaleString()} {t('items', '条样本')}
              {platformList.length > 1 ? ` · ${platformList.length} ${t('platforms', '平台')}` : ''}
            </span>
            {matrix?.selectedMeaningLabel && (
              <span className="ex-sticky-pill ex-sticky-pill--meaning">
                <Lock size={11} aria-hidden="true" />
                <span>{t('Meaning:', '已隔离词义：')}{matrix.selectedMeaningLabel}</span>
                {onClearMeaning && (
                  <button
                    type="button"
                    onClick={onClearMeaning}
                    title={t('Compare all meanings', '取消隔离，对比全部词义')}
                    aria-label={t('Clear meaning filter', '清除词义隔离')}
                  >
                    ×
                  </button>
                )}
              </span>
            )}
          </div>

          <div className="ex-sticky-actions">
            {dateControl}{extraActions}
            {onGenerateReport && (
              <Button type="button" size="xs" onClick={onGenerateReport}>
                <FileText size={13} />
                <span>{reportLabel||t('Generate Report', '生成报告')}</span>
              </Button>
            )}
            {canSaveProject && onSaveProject && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={savingProject}
                aria-busy={savingProject}
                onClick={onSaveProject}
              >
                <FolderPlus size={13} />
                <span>{savingProject ? t('Saving…', '保存中…') : t('Save to Research', '保存到研究')}</span>
              </Button>
            )}
            <Button type="button" size="xs" variant="ghost" onClick={onEditScope}>
              <SlidersHorizontal size={12} />
              <span>{editLabel}</span>
            </Button>
          </div>
        </div>

        {platformList.length > 1 && (
          <div className="ex-sticky-platforms">
            <div className="ex-plat-tabs" role="tablist" aria-label={t('Switch source platform', '切换分析平台')}>
              <button
                type="button"
                role="tab"
                aria-selected={activePlatform === null}
                className={`ex-plat-tab ${activePlatform === null ? 'is-active' : ''}`}
                onClick={() => onSelectPlatform(null)}
              >
                <span>{t('All platforms', '全部平台')}</span>
                <span className="ex-plat-count">{totalAnalyzed.toLocaleString()}</span>
              </button>
              {platformList.map((s) => {
                const count = s.study?.sourceProfile.analyzedDocuments ?? 0;
                const share = totalAnalyzed > 0 ? Math.round((count / totalAnalyzed) * 100) : 0;
                const isSelected = activePlatform === s.platform;
                const label = t(EXPLORE_PLATFORMS[s.platform][0], EXPLORE_PLATFORMS[s.platform][1]);
                return (
                  <button
                    key={s.platform}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    className={`ex-plat-tab ${isSelected ? 'is-active' : ''}`}
                    onClick={() => onSelectPlatform(isSelected ? null : s.platform)}
                  >
                    <span>{label}</span>
                    <span className="ex-plat-count">{count.toLocaleString()}</span>
                    {share > 0 && <span className="ex-plat-share">{share}%</span>}
                  </button>
                );
              })}
            </div>

            <span className="ex-plat-note">
              {activePlatform === null && detailPlatformLabel
                ? t(
                    `Cross-source overview · detail charts below show primary source (${detailPlatformLabel})`,
                    `跨平台总览 · 下方明细默认展示主来源「${detailPlatformLabel}」，点击左侧标签可切换`,
                  )
                : t('Each platform maintains an independent statistical denominator.', '各平台保持独立统计分母，不跨平台混加')}
            </span>
          </div>
        )}
        {extraTabs}
      </header>

      {/* Polysemy × Platform Matrix: only displayed when multiple significant meanings exist */}
      {rows.length >= 2 && sources.filter(s=>s.study).length > 1 && (
        <section className="ex-meaning-card" aria-label={t('Meaning × Platform Comparison', '多词义 × 平台差异总览')}>
          <div className="ex-meaning-head">
            <h3>
              <Sparkles size={14} className="text-primary" aria-hidden="true" />
              <span>{t('Detected Meanings Across Platforms', '多词义跨平台分布对比（点击即可下钻隔离）')}</span>
            </h3>
            <span className="ex-plat-note">
              {matrix?.sampledCount && matrix.sampledCount < totalAnalyzed
                ? t(
                    `Estimated from ${matrix.sampledCount.toLocaleString()} sampled items; click Isolate to rerun all charts cleanly.`,
                    `基于前 ${matrix.sampledCount.toLocaleString()} 条抽样正文估算分布；点击「聚焦此词义」按全量范围纯净重算`,
                  )
                : t('Counts reflect disambiguated core items across authorized sources.', '按各词义特征自动区分样本，点击「聚焦此词义」可纯净重算全套图表')}
            </span>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="ex-meaning-table">
              <thead>
                <tr>
                  <th>{t('Meaning', '识别语义')}</th>
                  <th>{t('Distinguishing terms', '典型特征词')}</th>
                  <th className="is-num">{t('News', '资讯')}</th>
                  <th className="is-num">Reddit</th>
                  <th className="is-num">X</th>
                  <th className="is-num">{t('Drill down', '聚焦下钻')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <strong style={{ color: 'var(--ex-ink)' }}>{row.label}</strong>
                      <span style={{ marginLeft: 6, fontSize: 11.5, color: 'var(--ex-muted)' }} className="tabular-nums">
                        {row.total.toLocaleString()}
                      </span>
                    </td>
                    <td>
                      <div className="ex-meaning-terms">
                        {row.topTerms.length > 0
                          ? row.topTerms.map((term) => (
                              <span key={term} className="ex-meaning-chip">
                                {term}
                              </span>
                            ))
                          : <span style={{ color: 'var(--ex-muted)' }}>—</span>}
                      </div>
                    </td>
                    <td className="is-num">
                      <button
                        type="button"
                        className="ex-meaning-num-btn"
                        disabled={row.byPlatform.web === 0 || !platformList.some((p) => p.platform === 'web' && p.study)}
                        onClick={() => onSelectPlatform('web')}
                      >
                        {row.byPlatform.web.toLocaleString()}
                      </button>
                    </td>
                    <td className="is-num">
                      <button
                        type="button"
                        className="ex-meaning-num-btn"
                        disabled={row.byPlatform.reddit === 0 || !platformList.some((p) => p.platform === 'reddit' && p.study)}
                        onClick={() => onSelectPlatform('reddit')}
                      >
                        {row.byPlatform.reddit.toLocaleString()}
                      </button>
                    </td>
                    <td className="is-num">
                      <button
                        type="button"
                        className="ex-meaning-num-btn"
                        disabled={row.byPlatform.x === 0 || !platformList.some((p) => p.platform === 'x' && p.study)}
                        onClick={() => onSelectPlatform('x')}
                      >
                        {row.byPlatform.x.toLocaleString()}
                      </button>
                    </td>
                    <td className="is-num">
                      {onDrillMeaning && (
                        <button
                          type="button"
                          className="ex-meaning-drill"
                          onClick={() =>
                            onDrillMeaning({
                              id: row.id,
                              label: row.label,
                              includeTerms: row.topTerms,
                              ...(row.excludeTerms?.length ? { excludeTerms: row.excludeTerms } : {}),
                            })
                          }
                        >
                          <span>{t('Isolate', '聚焦此词义')}</span>
                          <ArrowRight size={11} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
