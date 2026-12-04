import { useState } from 'react';
import {
  Archive,
  Check,
  ChevronDown,
  ChevronUp,
  FolderKanban,
  Globe,
  Info,
  MessageSquare,
  Newspaper,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  ExploreCapabilitiesResponse,
  ExploreGroupBy,
  ExploreProfile,
  ExploreSourceMode,
} from '../../../../../packages/contracts/src/explore';
import { useI18n } from '@/i18n/translations';
import { Alert } from '../ui/alert';
import { Button } from '../ui/button';
import { Card, CardContent } from '../ui/card';
import { Checkbox } from '../ui/checkbox';
import { Input } from '../ui/input';
import { Select } from '../ui/select';
import { ResearchKeywordsInput, ResearchScopeFields } from '../research/ResearchScopeFields';
import {
  EXPLORE_QUICK_PROMPTS,
  EXPLORE_SOURCE_OPTIONS,
  type ExploreResearchPlatform,
  type ExploreSourceMeta,
  resolveSourceAvailability,
} from './exploreSources';

function SourceOptionIcon({ kind, active }: { kind: ExploreSourceMeta['icon']; active: boolean }) {
  const cls = `shrink-0 ${active ? 'text-primary' : 'text-muted-foreground'}`;
  if (kind === 'archive') return <Archive size={14} className={cls} />;
  if (kind === 'live') return <Globe size={14} className={cls} />;
  if (kind === 'info') return <Newspaper size={14} className={cls} />;
  if (kind === 'reddit') return <MessageSquare size={14} className={cls} />;
  if (kind === 'x') return <span className={`shrink-0 font-serif text-[13px] font-bold ${active ? 'text-primary' : 'text-muted-foreground'}`}>𝕏</span>;
  return <FolderKanban size={14} className={cls} />;
}

export interface ExploreControlPanelProps {
  queryText: string;
  onQueryChange: (val: string) => void;
  purpose: string;
  onPurposeChange: (purpose: string) => void;
  retrievalWidth: 'exact' | 'balanced' | 'broad';
  onRetrievalWidthChange: (width: 'exact' | 'balanced' | 'broad') => void;
  useModelTerms: boolean;
  onUseModelTermsChange: (checked: boolean) => void;
  sourceMode: ExploreSourceMode;
  onSourceModeChange: (mode: ExploreSourceMode) => void;
  platforms: readonly ExploreResearchPlatform[];
  onTogglePlatform: (platform: ExploreResearchPlatform) => void;
  projects: readonly { id: string; name: string }[];
  projectId: string;
  onProjectIdChange: (id: string) => void;
  subredditsText: string;
  onSubredditsChange: (val: string) => void;
  fromDate: string;
  onFromDateChange: (val: string) => void;
  toDate: string;
  onToDateChange: (val: string) => void;
  groupBy: ExploreGroupBy;
  onGroupByChange: (val: ExploreGroupBy) => void;
  profile: ExploreProfile;
  onProfileChange: (val: ExploreProfile) => void;
  includeComments?: boolean;
  onIncludeCommentsChange?: (val: boolean) => void;
  scopeLocked?: boolean;
  sampleLimitText: string;
  onSampleLimitChange: (val: string) => void;
  onSampleLimitBlur: () => void;
  showAdvanced: boolean;
  onToggleAdvanced: () => void;
  onResetFilters: () => void;
  capabilities?: ExploreCapabilitiesResponse;
  isAnalyzing: boolean;
  onSubmit: (overrideQuery?: string) => void;
  advancedChildren?: React.ReactNode;
}

export function ExploreControlPanel({
  queryText,
  onQueryChange,
  purpose,
  onPurposeChange,
  retrievalWidth,
  onRetrievalWidthChange,
  useModelTerms,
  onUseModelTermsChange,
  sourceMode,
  onSourceModeChange,
  platforms,
  onTogglePlatform,
  projects,
  projectId,
  onProjectIdChange,
  subredditsText,
  onSubredditsChange,
  fromDate,
  onFromDateChange,
  toDate,
  onToDateChange,
  groupBy,
  onGroupByChange,
  profile,
  onProfileChange,
  includeComments = false,
  onIncludeCommentsChange,
  scopeLocked = false,
  sampleLimitText,
  onSampleLimitChange,
  onSampleLimitBlur,
  showAdvanced,
  onToggleAdvanced,
  onResetFilters,
  capabilities,
  isAnalyzing,
  onSubmit,
  advancedChildren,
}: ExploreControlPanelProps) {
  const { t } = useI18n();
  const [showGranularSources, setShowGranularSources] = useState(
    () => !['platforms', 'archive', 'live_content', 'project_content'].includes(sourceMode),
  );

  const currentMeta = EXPLORE_SOURCE_OPTIONS.find((s) => s.mode === sourceMode) ?? EXPLORE_SOURCE_OPTIONS[0];
  const currentAvail = resolveSourceAvailability(sourceMode, capabilities, projects.length, t);
  const currentSourceEmpty = Boolean(capabilities) && !currentAvail.hasData;
  const projectMissing = sourceMode === 'project_content' && !projectId;
  const canSubmit = !isAnalyzing && !currentSourceEmpty && !projectMissing && (sourceMode !== 'platforms' || platforms.length > 0)
    && (!fromDate || !toDate || fromDate <= toDate);

  const primarySourceModes = new Set<ExploreSourceMode>(['platforms', 'archive', 'live_content', 'project_content']);
  const primarySources = EXPLORE_SOURCE_OPTIONS.filter((o) => primarySourceModes.has(o.mode));
  const granularSources = EXPLORE_SOURCE_OPTIONS.filter((o) => !primarySourceModes.has(o.mode));

  return (
    <>
      <Card className="explore-surface-card gap-0 py-0 shadow-xs">
        <CardContent className="p-0">
          {/* Search & Configuration Form */}
          <form
            className="grid gap-3.5 p-4 pb-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (canSubmit) onSubmit();
            }}
          >
            <div className="explore-search-row !m-0 !p-0">
              <div className="explore-search-box">
                <Search size={16} className="explore-search-icon" aria-hidden="true" />
                <ResearchKeywordsInput
                  type="text"
                  value={queryText}
                  onChange={(e) => onQueryChange(e.target.value)}
                  placeholder={t(
                    'Enter a brand, product, or topic (e.g. open-ear headphones, ChatGPT)…',
                    '输入品牌、产品或主题（例如：开放式耳机、便携储能、ChatGPT）…',
                  )}
                  className="explore-search-input"
                />
                {queryText && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => onQueryChange('')}
                    aria-label={t('Clear search', '清空关键词')}
                    className="h-6 w-6 p-0 text-muted-foreground"
                  >
                    <X size={14} />
                  </Button>
                )}
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={onToggleAdvanced}
                aria-expanded={showAdvanced}
                className={`explore-action-btn explore-action-btn--outline ${showAdvanced ? 'is-active' : ''}`}
              >
                <SlidersHorizontal size={14} />
                <span>{t('Advanced Settings', '高级设置')}</span>
                {showAdvanced ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </Button>
            </div>

            <ResearchScopeFields
              purpose={purpose}
              onPurposeChange={onPurposeChange}
              platforms={sourceMode === 'platforms' ? platforms : undefined}
              onTogglePlatform={onTogglePlatform}
              fromDate={fromDate}
              onFromDateChange={onFromDateChange}
              toDate={toDate}
              onToDateChange={onToDateChange}
              profile={profile}
              onProfileChange={onProfileChange}
              disabled={isAnalyzing}
            />

            {showAdvanced && (
              <div className="grid gap-4 rounded-lg border border-border bg-muted/25 p-4">
                {/* 1. Data Scope */}
                <div className="grid gap-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-[13px] font-semibold text-foreground">{t('Data Scope', '数据范围')}</div>
                      <p className="m-0 text-xs text-text-secondary">
                        {t('Choose whether to combine platforms, focus on historical archives, or inspect a saved study.', '选择按平台组合检索、深挖历史归档或限定已有研究项目。')}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => setShowGranularSources((v) => !v)}
                    >
                      {showGranularSources ? t('Hide single-source modes', '收起细分来源') : t('Single-source modes', '更多细分来源')}
                    </Button>
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                    {primarySources.map((opt) => {
                      const active = sourceMode === opt.mode;
                      const avail = resolveSourceAvailability(opt.mode, capabilities, projects.length, t);
                      return (
                        <button
                          key={opt.mode}
                          type="button"
                          disabled={avail.disabled || scopeLocked}
                          onClick={() => onSourceModeChange(opt.mode)}
                          className={`explore-source-card ${active ? 'is-active' : ''}`}
                        >
                          {active && (
                            <span className="explore-source-check" aria-hidden="true">
                              <Check size={10} strokeWidth={3} />
                            </span>
                          )}
                          <div>
                            <div className="explore-source-title">
                              <SourceOptionIcon kind={opt.icon} active={active} />
                              <span>{t(opt.titleEn, opt.titleZh)}</span>
                            </div>
                            <div className="explore-source-sub">{t(opt.subEn, opt.subZh)}</div>
                          </div>
                          <div className={`explore-source-count ${avail.hasData ? 'explore-source-count--has' : 'explore-source-count--empty'}`}>
                            <span className={`explore-dot ${avail.hasData ? 'explore-dot--ready' : 'explore-dot--muted'}`} />
                            <span>{avail.label}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {showGranularSources && (
                    <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                      {granularSources.map((opt) => {
                        const active = sourceMode === opt.mode;
                        const avail = resolveSourceAvailability(opt.mode, capabilities, projects.length, t);
                        return (
                          <button
                            key={opt.mode}
                            type="button"
                            disabled={avail.disabled || scopeLocked}
                            onClick={() => onSourceModeChange(opt.mode)}
                            className={`explore-source-card ${active ? 'is-active' : ''}`}
                          >
                            {active && (
                              <span className="explore-source-check" aria-hidden="true">
                                <Check size={10} strokeWidth={3} />
                              </span>
                            )}
                            <div>
                              <div className="explore-source-title">
                                <SourceOptionIcon kind={opt.icon} active={active} />
                                <span>{t(opt.titleEn, opt.titleZh)}</span>
                              </div>
                              <div className="explore-source-sub">{t(opt.subEn, opt.subZh)}</div>
                            </div>
                            <div className={`explore-source-count ${avail.hasData ? 'explore-source-count--has' : 'explore-source-count--empty'}`}>
                              <span className={`explore-dot ${avail.hasData ? 'explore-dot--ready' : 'explore-dot--muted'}`} />
                              <span>{avail.label}</span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Inline Project Sample Selector */}
                {sourceMode === 'project_content' && (
                  <div className="explore-project-bar !mx-0">
                    <div className="explore-project-bar-info">
                      <FolderKanban size={16} className="mt-0.5 shrink-0 text-primary" />
                      <div>
                        <div className="explore-project-bar-title">{t('Research Project', '研究项目')}</div>
                        <div className="explore-project-bar-desc">
                          {t('Scope includes only accessible samples within the selected project.', '分析范围仅包含该项目下可访问的样本。')}
                        </div>
                      </div>
                    </div>
                    <div className="explore-project-bar-control">
                      <Select value={projectId} disabled={scopeLocked} onChange={(e) => onProjectIdChange(e.target.value)}>
                        <option value="">{t('Select a study…', '请选择研究项目…')}</option>
                        {projects.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <span className={`explore-project-bar-status ${projectId ? 'explore-project-bar-status--ok' : 'explore-project-bar-status--pending'}`}>
                      {projectId ? t('Required · Selected', '必选 · 已选择') : t('Required · Select one', '必选 · 待选择')}
                    </span>
                  </div>
                )}

                {/* 2. Retrieval & Filter Options (uniform top-aligned grid) */}
                <div className="grid gap-3 border-t border-border/70 pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold text-foreground">{t('Retrieval & Filter Options', '检索与筛选条件')}</span>
                    <Button type="button" variant="ghost" size="xs" onClick={onResetFilters}>
                      {t('Reset to defaults', '恢复默认')}
                    </Button>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <label className="grid gap-1.5 text-sm">
                      <span className="text-[13px] font-medium text-foreground">{t('Sample limit (docs)', '分析样本上限（篇）')}</span>
                      <Input
                        type="number"
                        min={25}
                        max={10000}
                        step={500}
                        inputMode="numeric"
                        value={sampleLimitText}
                        onChange={(e) => onSampleLimitChange(e.target.value)}
                        onBlur={onSampleLimitBlur}
                        disabled={isAnalyzing}
                        aria-label={t('Sample limit (25 to 10000)', '分析样本上限（25 至 10000）')}
                      />
                    </label>

                    <label className="grid gap-1.5 text-sm">
                      <span className="text-[13px] font-medium text-foreground">{t('Group results by', '结果分组方式')}</span>
                      <Select value={groupBy} onChange={(e) => onGroupByChange(e.target.value as ExploreGroupBy)}>
                        <option value="group">{t('Default Group', '默认分组')}</option>
                        <option value="source">{t('Platform Source', '平台来源')}</option>
                        <option value="kind">{t('Content Kind', '内容形态')}</option>
                        <option value="language">{t('Language', '语种')}</option>
                      </Select>
                    </label>

                    {(sourceMode === 'platforms' || sourceMode === 'reddit_pool') && (
                      <label className="grid gap-1.5 text-sm">
                        <span className="text-[13px] font-medium text-foreground">{t('Keyword matching', '关键词匹配范围')}</span>
                        <Select value={retrievalWidth} onChange={(event) => onRetrievalWidthChange(event.target.value as typeof retrievalWidth)}>
                          <option value="exact">{t('Exact query only', '仅精确匹配原词')}</option>
                          <option value="balanced">{t('Balanced · Aliases & translations', '均衡 · 含别名与中英文译名')}</option>
                          <option value="broad">{t('Broad · Include related terms', '广泛 · 纳入相关延伸词')}</option>
                        </Select>
                      </label>
                    )}

                    {currentMeta.supportsSubreddits && (
                      <label className="grid gap-1.5 text-sm sm:col-span-2 lg:col-span-3">
                        <span className="text-[13px] font-medium text-foreground">
                          {t('Limit to specific communities / Subreddits (optional, comma-separated)', '限定社区 / Subreddit（可选，多个用逗号分隔）')}
                        </span>
                        <Input
                          value={subredditsText}
                          onChange={(e) => onSubredditsChange(e.target.value)}
                          placeholder="LocalLLaMA, programming, duckdb"
                        />
                      </label>
                    )}
                  </div>

                  {(sourceMode === 'archive' || sourceMode === 'reddit_pool' || (sourceMode === 'platforms' && platforms.includes('reddit'))) && onIncludeCommentsChange && (
                    <label className="inline-flex cursor-pointer items-center gap-2 pt-0.5 text-[13px] text-foreground">
                      <Checkbox
                        checked={includeComments}
                        onCheckedChange={(checked) => onIncludeCommentsChange(Boolean(checked))}
                      />
                      <span>{t('Include historical comments for deeper user feedback and pain points', '包含历史评论（获取更深入的用户原声与痛点）')}</span>
                    </label>
                  )}
                </div>

                {/* 3. Custom Term Rules & Material Precheck */}
                {advancedChildren && (
                  <div className="grid gap-3 border-t border-border/70 pt-3">
                    {advancedChildren}
                  </div>
                )}
              </div>
            )}

            {/* Submit Row (always at bottom of form) */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-3">
              {(sourceMode === 'platforms' || sourceMode === 'reddit_pool') ? (
                <label className="inline-flex cursor-pointer items-center gap-2 text-[13px] text-text-secondary">
                  <Checkbox
                    checked={useModelTerms}
                    disabled={retrievalWidth === 'exact' || isAnalyzing}
                    onCheckedChange={(checked) => onUseModelTermsChange(Boolean(checked))}
                  />
                  <span>{t('Use AI to expand synonyms & translations', '使用 AI 辅助扩展同义词与译名')}</span>
                </label>
              ) : <span />}

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={!canSubmit}
                  title={t('Analyze all available documents in the selected platform and date range without keyword filtering', '不限关键词，直接分析所选平台与时间范围内的全部可用资料')}
                  onClick={() => {
                    onQueryChange('');
                    onSubmit('');
                  }}
                >
                  {t('Analyze all (no keyword)', '分析全部可用（不限词）')}
                </Button>
                <Button type="submit" variant="brand" disabled={!canSubmit} loading={isAnalyzing}>
                  <Sparkles size={14} />
                  <span>{isAnalyzing ? t('Analyzing…', '分析中…') : t('Start Explore', '开始探索')}</span>
                </Button>
              </div>
            </div>
          </form>

          {/* Quick Prompts Row */}
          <div className="explore-prompts-row border-t border-border/60 bg-muted/15 px-4 py-2.5">
            <div className="explore-prompts-list">
              <span>{t('Try an example:', '示例研究：')}</span>
              {EXPLORE_QUICK_PROMPTS.map((term) => (
                <Button
                  key={term}
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={isAnalyzing}
                  title={t('Fill this research subject into the input', '点击填入该研究对象')}
                  className="explore-prompt-chip"
                  onClick={() => {
                    onQueryChange(term);
                  }}
                >
                  {term}
                </Button>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Data Availability Warning Alert */}
      {currentSourceEmpty && (
        <Alert className="explore-empty-banner" role="status">
          <Info size={16} className="mt-0.5 shrink-0" />
          <div>
            <div className="explore-empty-banner-title">
              {t(`No analyzable records in ${currentMeta.titleEn}`, `当前 ${currentMeta.shortZh} 数据源暂无可分析记录`)}
            </div>
            <p className="explore-empty-banner-desc">
              {t(
                'Collect data first or switch to another data source that already contains records.',
                '采集数据后再开始探索，或切换到已有数据的数据源。',
              )}
            </p>
          </div>
        </Alert>
      )}
    </>
  );
}
