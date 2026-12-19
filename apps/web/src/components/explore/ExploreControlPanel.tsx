import { useRef, useState } from 'react';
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
  Target,
  X,
} from 'lucide-react';
import type {
  ExploreCapabilitiesResponse,
  ExploreGroupBy,
  ExploreProfile,
  ExploreFocus,
  ExploreSourceMode,
} from '../../../../../packages/contracts/src/explore';
import { ExploreFocusPicker, FocusNote } from './ExploreFocusPicker';
import type { ArchiveReference } from '../../../../../packages/contracts/src/archive';
import { archiveWindows, overlapsArchive } from '@/lib/archiveRange';
import { useI18n } from '@/i18n/translations';
import { Alert } from '../ui/alert';
import { Button } from '../ui/button';
import { Card, CardContent } from '../ui/card';
import { Checkbox } from '../ui/checkbox';
import { RotatingHint } from '../ui/rotating-hint';
import { PlatformCards, TimeRangePicker } from './ScopeSelectors';
import { Input } from '../ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { Select } from '../ui/select';
import { ResearchKeywordsInput } from '../research/ResearchScopeFields';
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
  modelAvailable: boolean;
  customRules: boolean;
  quick?:React.ReactNode;
  researchMode?: React.ReactNode;
  researchOptions?: React.ReactNode;
  researchActive?: boolean;
  lockedPlatforms?: Partial<Record<ExploreResearchPlatform, string>>;
  searchFirst?:boolean;
  onPreview?: () => void;
  previewBusy?: boolean;
  previewContent?: React.ReactNode;
  onUseModelTermsChange: (checked: boolean) => void;
  sourceMode: ExploreSourceMode;
  onSourceModeChange: (mode: ExploreSourceMode) => void;
  platforms: readonly ExploreResearchPlatform[];
  onPlatformSet?:(items:ExploreResearchPlatform[])=>void;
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
  analysisFocus?: ExploreFocus;
  onFocusChange: (value?: ExploreFocus)=>void;
  onProfileChange: (val: ExploreProfile) => void;
  includeComments?: boolean;
  onIncludeCommentsChange?: (val: boolean) => void;
  scopeLocked?: boolean;
  linkedArchive?: ArchiveReference['scope'];
  checkingArchive?: boolean;
  sampleLimitText: string;
  onSampleLimitChange: (val: string) => void;
  onSampleLimitBlur: () => void;
  showAdvanced: boolean;
  onToggleAdvanced: () => void;
  onResetFilters: () => void;
  capabilities?: ExploreCapabilitiesResponse;
  isAnalyzing: boolean;
  onSubmit: () => void;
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
  modelAvailable,
  customRules,
  quick,
  researchMode, researchActive, researchOptions, lockedPlatforms,
  searchFirst,
  onPreview,
  previewBusy,
  previewContent,
  onUseModelTermsChange,
  sourceMode,
  onSourceModeChange,
  platforms,
  onTogglePlatform,onPlatformSet,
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
  analysisFocus,
  onFocusChange,
  includeComments = false,
  onIncludeCommentsChange,
  scopeLocked = false,
  linkedArchive,
  checkingArchive,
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
  const searchRef = useRef<HTMLInputElement>(null);
  const [showGranularSources, setShowGranularSources] = useState(
    () => !['platforms', 'archive', 'live_content', 'project_content'].includes(sourceMode),
  );

  const currentMeta = EXPLORE_SOURCE_OPTIONS.find((s) => s.mode === sourceMode) ?? EXPLORE_SOURCE_OPTIONS[0];
  const available = resolveSourceAvailability(sourceMode, capabilities, projects.length, t);
  const months = linkedArchive?.months ?? capabilities?.archiveMonths;
  const windows = sourceMode === 'archive' && months?.length
    ? archiveWindows(months, linkedArchive?.from, linkedArchive?.to) : null;
  const bounds = windows?.length ? { first: windows[0].from, last: windows[windows.length - 1].to } : undefined;
  const outsideArchive = windows && !overlapsArchive(windows, fromDate, toDate);
  const linkedLabel = linkedArchive && windows && available.hasData
    ? t(`${windows.length} linked month(s)`, `已关联 ${windows.length} 个月`) : undefined;
  const currentAvail = { ...available, label: linkedLabel ?? available.label };
  const currentSourceEmpty = Boolean(capabilities) && !currentAvail.hasData;
  const projectMissing = sourceMode === 'project_content' && !projectId;
  const canExpand = modelAvailable && retrievalWidth !== 'exact' && !customRules;
  const supportsExpansion = sourceMode === 'platforms' || sourceMode === 'reddit_pool' ||
    (sourceMode === 'archive' && !scopeLocked);
  const canSubmit = researchActive?Boolean(queryText.trim()&&!isAnalyzing&&!previewBusy&&(!fromDate||!toDate||fromDate<=toDate)&&(sourceMode!=='platforms'||platforms.length)):!checkingArchive && !outsideArchive && !isAnalyzing && !previewBusy && !currentSourceEmpty && !projectMissing && (sourceMode !== 'platforms' || platforms.length > 0)
    && (!fromDate || !toDate || fromDate <= toDate);

  const primarySourceModes = new Set<ExploreSourceMode>(['platforms', 'archive', 'live_content', 'project_content']);
  const primarySources = EXPLORE_SOURCE_OPTIONS.filter((o) => primarySourceModes.has(o.mode));
  const granularSources = EXPLORE_SOURCE_OPTIONS.filter((o) => !primarySourceModes.has(o.mode));

  /* 「补充研究目标」默认收起：它只影响分析组织方式，不改变检索范围。
     但若目标已有内容（从模板/历史查询带入），则自动展开，否则用户看不到被填进去的东西。 */
  const [goalOpen, setGoalOpen] = useState(false);
  const [goalDismissed, setGoalDismissed] = useState(false);
  const goalVisible = !goalDismissed && (goalOpen || purpose.trim().length > 0);
  const configSummary = sourceMode === 'platforms'
    ? t(`${platforms.length} platforms · limit ${sampleLimitText}`, `${platforms.length} 个平台 · 样本上限 ${sampleLimitText}`)
    : `${t(currentMeta.shortEn, currentMeta.shortZh)} · ${currentAvail.label}`;
  return (
    <>
      <Card className="explore-surface-card explore-input-surface gap-0 py-0 shadow-xs">
        <CardContent className="p-0">
          {/* Search & Configuration Form */}
          <div className="explore-config-form">
          <form
            className="explore-scope-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (canSubmit) onSubmit();
            }}
          >
            {/* ① 研究主题 —— 页面唯一的视觉起点，后面的平台、时间都是它的修饰 */}
            <section className="explore-block explore-topic">
              <div className="explore-block-head">
                <h2 className="explore-block-title">
                  {t('Research topic', '研究主题')}
                  <small>{t('Enter a brand, category, or research question', '输入品牌、品类或研究问题')}</small>
                </h2>
              </div>

              <div className="explore-search-box">
                <Search size={20} className="explore-search-icon" aria-hidden="true" />
                <div className="explore-search-field">
                  <ResearchKeywordsInput
                    ref={searchRef}
                    type="text"
                    disabled={isAnalyzing}
                    value={queryText}
                    onChange={(e) => onQueryChange(e.target.value)}
                    onKeyDown={e=>{
                      if(e.key!=='Enter' || e.nativeEvent.isComposing || e.keyCode===229) return;
                      if (!queryText.trim() && !searchFirst) return;
                      e.preventDefault();
                      if(canSubmit && queryText.trim() && !e.repeat) onSubmit();
                    }}
                    placeholder={searchFirst ? t('Enter a brand, category or research question', '搜索品牌、品类，或直接输入研究问题') : ''}
                    className="explore-search-input"
                  />
                  {/* 示例研究对象轮流出现在文字起点上，与下方「示例研究」同一来源；
                      点击只填入输入框、不直接开跑，避免滚动途中误触就触发一次分析。 */}
                  {!searchFirst && !queryText.trim() && (
                    <RotatingHint
                      items={EXPLORE_QUICK_PROMPTS}
                      onPick={(term) => {
                        onQueryChange(term);
                        searchRef.current?.focus();
                      }}
                      actionHint="点击填入输入框"
                    />
                  )}
                </div>
                {queryText && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => onQueryChange('')}
                    aria-label={t('Clear search', '清空关键词')}
                    className="h-7 w-7 p-0 text-muted-foreground"
                  >
                    <X size={15} />
                  </Button>
                )}
                {(searchFirst || quick) && !!queryText.trim() &&
                  <Button type="submit" size="sm" className="explore-keyword-submit" disabled={!canSubmit}>
                    {researchActive?t('Preview plan','预览计划'):t('Explore','搜索')} <kbd aria-hidden="true">↵</kbd>
                  </Button>}
              </div>

              {quick}
            </section>

            {/* ② 研究平台 —— 与报告新建共用同一套平台卡 */}
            <section className="explore-block explore-block--split">
              <div className="explore-block-head">
                <h2 className="explore-block-title">
                  {t('Research platforms', '研究平台')}
                  <small>
                    {sourceMode === 'platforms'
                      ? t('Stored totals before keyword and date filters', '站内总量，尚未按关键词和日期筛选')
                      : scopeLocked ? t('Limited to the selected study', '仅分析已选研究范围')
                      : t('Single source selected · change it in advanced settings', '已选单一来源 · 可在高级设置中更改')}
                  </small>
                </h2>
              </div>

              {sourceMode === 'platforms' && onPlatformSet && <div className="em-presets">
                <span>{t('Select','快捷选择')}</span>
                {([
                  {name:t('All three','全部平台'),ids:['web','reddit','x']},
                  {name:t('Social discussions','社区讨论'),ids:['reddit','x']},
                  {name:t('News only','仅看资讯'),ids:['web']},
                ] as {name:string;ids:ExploreResearchPlatform[]}[]).map(item=>
                  <button type="button" key={item.name}
                    disabled={isAnalyzing || (!!linkedArchive && !item.ids.includes('reddit')) || item.ids.some(id => Boolean(lockedPlatforms?.[id]))}
                    aria-pressed={item.ids.length===platforms.length && item.ids.every(id=>platforms.includes(id))}
                    onClick={()=>onPlatformSet(item.ids)}>{item.name}</button>)}
                <span>{platforms.includes('web') && platforms.length>1?
                  t('News events and posts are counted separately.','资讯按事件归并，社区帖子分别计数。'):
                  platforms[0]==='web'?t('Good for tracking events.','适合核对事件时间线。'):t('Check original feedback and offers.','适合回查用户反馈与报价。')}</span>
              </div>}
              {sourceMode === 'platforms' ? (
                <PlatformCards
                  platforms={platforms}
                  onToggle={onTogglePlatform}
                  lockReddit={Boolean(linkedArchive)}
                  lockedPlatforms={lockedPlatforms}
                  capabilities={capabilities}
                  disabled={isAnalyzing}
                />
              ) : (
                <div className="explore-single-source">
                  <div className="explore-single-source-main">
                    <span className="explore-single-source-label">{t('Current source', '当前来源')}</span>
                    <strong>{t(currentMeta.titleEn, currentMeta.titleZh)}</strong>
                    <span className="explore-single-source-status">{currentAvail.label}</span>
                  </div>
                  {!scopeLocked && <Button type="button" variant="outline" size="xs" onClick={() => onSourceModeChange('platforms')}>
                    {t('Back to platforms', '切回按平台')}
                  </Button>}
                </div>
              )}
            </section>

            {/* ③ 时间范围 —— 与报告新建共用同一套区间选择 */}
            <section className="explore-block">
              <TimeRangePicker
                fromDate={fromDate}
                toDate={toDate}
                onFromDateChange={onFromDateChange}
                onToDateChange={onToDateChange}
                disabled={isAnalyzing || checkingArchive}
                bounds={bounds}
                allHint={bounds ? t(`Archive window · ${bounds.first} – ${bounds.last} UTC`, `归档时段 · ${bounds.first} 至 ${bounds.last} UTC`) : undefined}
              />
              {outsideArchive && <p className="m-0 text-xs text-danger" role="alert">
                {t('These dates do not overlap the archive. Select an available month or clear the dates.', '所选日期不在可用归档时段内。请改选已关联月份或清除日期。')}
              </p>}
            </section>

            <section className="explore-block explore-extras">
              <div className="explore-inline-options">
                <div className="explore-inline-left">
                  {supportsExpansion && !canExpand && (
                    <span className="text-xs text-text-secondary">
                      {customRules ? t('Using reviewed search terms', '已应用自定义检索规则')
                        : retrievalWidth === 'exact' ? t('Exact keywords only', '仅精确匹配原词')
                        : t('Local matching · AI expansion unavailable', '使用本地检索词 · AI 扩词未连接')}
                    </span>
                  )}
                  {supportsExpansion && canExpand && (
                    <label className="explore-inline-check">
                      <Checkbox
                        className="size-[18px] rounded-[4px] data-checked:border-signal data-checked:bg-signal"
                        checked={useModelTerms}
                        disabled={isAnalyzing}
                        onCheckedChange={(checked) => onUseModelTermsChange(Boolean(checked))}
                      />
                      <span>{t('AI term expansion (may incur charges)', 'AI 扩展同义词与译名（可能收费）')}</span>
                    </label>
                  )}
                  {supportsExpansion && canExpand && (
                    <Popover>
                      <PopoverTrigger
                        render={<Button type="button" variant="ghost" size="xs" className="explore-help-dot" aria-label={t('What does AI expansion do?', '查看 AI 扩词说明')} />}
                      >
                        <Info size={13} />
                      </PopoverTrigger>
                      <PopoverContent align="start" className="w-72 space-y-1.5 text-xs">
                        <div className="font-semibold text-foreground">{t('AI expansion', 'AI 扩展同义词与译名')}</div>
                        <p className="m-0 text-muted-foreground">
                          {t(
                            'Adds synonyms, common aliases, and Chinese/English translations to the query so retrieval covers more of the same subject.',
                            '输入研究主题后，系统会补充同义词、常见别名与中英文译名，扩大检索覆盖范围；扩展词同时用于原文匹配。',
                          )}
                        </p>
                        <p className="m-0 text-muted-foreground">
                          {t('Checking or running sends your query and goal to the model and may incur charges. Select exact matching under advanced settings to exclude aliases.', '预检或分析时会将关键词和目标发给模型，可能产生费用。若只需原词，请在高级设置中选择精确匹配。')}
                        </p>
                      </PopoverContent>
                    </Popover>
                  )}
                </div>

                <button
                  type="button"
                  className={`explore-goal-toggle ${goalVisible ? 'is-open' : ''}`}
                  onClick={() => {
                    if (goalVisible) {
                      setGoalDismissed(true);
                      setGoalOpen(false);
                    } else {
                      setGoalDismissed(false);
                      setGoalOpen(true);
                    }
                  }}
                  aria-expanded={goalVisible}
                >
                  <Target size={14} aria-hidden="true" />
                  <span>{t('Add research goal', '补充研究目标')}</span>
                  <span className="explore-goal-optional">{t('(optional)', '（选填）')}</span>
                  <ChevronDown size={14} className="explore-goal-chev" aria-hidden="true" />
                </button>
              </div>

              {goalVisible && (
                <div className="explore-goal-body">
                  {sourceMode !== 'info_stream' && (
                    <div className="flex flex-wrap gap-1.5 mb-2" aria-label="快捷研究目的">
                      {['选品与未满足的需求', '舆情与复发', '市场分析与购买动机', '为什么退货', '售后处理是否有效', '换品牌的原因', '详情页预期落差', '地区兼容风险'].map((goal) => (
                        <button
                          key={goal}
                          type="button"
                          className="ds-btn ds-btn--quiet"
                          style={{ height: 26, padding: '0 9px', fontSize: 12 }}
                          disabled={isAnalyzing}
                          aria-pressed={purpose === goal}
                          onClick={() => onPurposeChange(purpose === goal ? '' : goal)}
                        >
                          {goal}
                        </button>
                      ))}
                    </div>
                  )}
                  <label className="explore-field explore-field-wide">
                    <span className="explore-field-label">{t('Research purpose', '研究目的')}</span>
                    <textarea
                      className="wb-textarea"
                      value={purpose}
                      onChange={(e) => onPurposeChange(e.target.value)}
                      maxLength={600}
                      rows={2}
                      disabled={isAnalyzing}
                      placeholder={t(
                        'e.g. usage scenarios, purchase concerns, and recurring pain points',
                        '例如：了解使用场景、购买顾虑与常见痛点。',
                      )}
                    />
                  </label>
                  <p className="explore-field-help">
                    {t('Describe the question you want to answer. Add required search terms to the topic above.', '可填写希望验证的问题。必须匹配的关键词请写在上方主题中。')}
                  </p>
                </div>
              )}
            </section>
            {(!showAdvanced||researchActive) && onIncludeCommentsChange && (sourceMode==='archive'||sourceMode==='reddit_pool'||(sourceMode==='platforms'&&platforms.includes('reddit'))) &&
              <label className="inline-flex items-center gap-2 text-[13px]"><Checkbox checked={includeComments} onCheckedChange={v=>onIncludeCommentsChange(Boolean(v))}/>
              {t('Include historical comments for deeper user feedback and pain points', '包含历史评论（获取更深入的用户原声与痛点）')}</label>}
            {analysisFocus && <FocusNote value={analysisFocus} eventsOnly={sourceMode==='info_stream'||(sourceMode==='platforms'&&platforms.length===1&&platforms[0]==='web')}/>}
            {researchMode}
            {researchOptions}
            {/* ④ 操作栏 —— 配置类动作靠左，唯一启动动作靠右 */}
            <div className="explore-actions">
              <div className="explore-actions-left">
                {!researchActive&&<>
                <button
                  type="button"
                  className={`explore-advanced-toggle ${showAdvanced ? 'is-active' : ''}`}
                  onClick={onToggleAdvanced}
                  aria-expanded={showAdvanced}
                >
                  <SlidersHorizontal size={14} aria-hidden="true" />
                  <span>{t('Advanced settings', '高级设置')}</span>
                  {showAdvanced ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
                </button>

                <label className="explore-depth">
                  <span>{t('Analysis depth', '分析深度')}</span>
                  <Select
                    controlSize="sm"
                    value={profile}
                    disabled={isAnalyzing}
                    onChange={(e) => onProfileChange(e.target.value as ExploreProfile)}
                  >
                    <option value="fast">{t('Quick analysis', '快速分析')}</option>
                    <option value="deep">{t('Deep analysis', '深入分析')}</option>
                  </Select>
                </label>

                <ExploreFocusPicker value={analysisFocus} change={onFocusChange}/>
                <span className="explore-config-summary">{configSummary}</span></>}
              </div>

              <div className="explore-actions-right">
              {!researchActive && onPreview && queryText.trim() && (
                <Button type="button" variant="outline" size="sm" disabled={!canSubmit} onClick={onPreview} loading={previewBusy}>
                  {previewBusy ? t('Checking…', '正在预检…') : t('Check available material', '预检可用资料')}
                </Button>
              )}
              <Button type="submit" variant="brand" className="explore-start-btn" disabled={!canSubmit} loading={isAnalyzing}>
                <Sparkles size={15} aria-hidden="true" />
                <span>{isAnalyzing ? t('Analyzing…', '分析中…') : researchActive?t('Preview plan','预览计划'):queryText.trim()
                  ? t('Start Explore', '开始探索') : t('Explore without keywords', '不限关键词探索')}</span>
              </Button>
              </div>
            </div>

            {sourceMode === 'platforms' && !platforms.length && (
              <p role="status" className="m-0 text-xs text-danger">{t('Select at least one platform.', '请至少选择一个研究平台。')}</p>
            )}
            {previewContent}
            {!researchActive && showAdvanced && (
              <div className="explore-advanced">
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
                            <span>{opt.mode === sourceMode ? currentAvail.label : avail.label}</span>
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
                              <span>{opt.mode === sourceMode ? currentAvail.label : avail.label}</span>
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
                        step={1}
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

                    {currentMeta.supportsSubreddits && (sourceMode !== 'platforms' || platforms.includes('reddit')) && (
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

              </div>
            )}
          </form>
          {showAdvanced && advancedChildren}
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
