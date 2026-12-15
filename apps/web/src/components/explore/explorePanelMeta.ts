import type {
  ExploreMetricResult,
  ExplorePanelId,
  ExplorePanelResult,
  ExploreScenarioId,
} from '../../../../../packages/contracts/src/explore';
import type { PanelPolicyRule, TranslateFn } from '../research/panelRegistry';

export type ExploreTopicId = 'overview' | 'market' | 'topics' | 'needs' | 'brands' | 'opportunities';

export interface ExploreScenarioMeta {
  id: ExploreTopicId;
  titleEn: string;
  titleZh: string;
  descEn: string;
  descZh: string;
  panels: readonly ExplorePanelId[];
}

export const EXPLORE_SCENARIO_LIST: readonly ExploreScenarioMeta[] = [
  { id: 'overview', titleEn: 'Research overview', titleZh: '研究总览', descEn: 'Volume, deduplication and opinion coverage.', descZh: '核对讨论规模、去重和明确评价的覆盖范围。', panels: ['P01', 'P02', 'P09'] },
  { id: 'market', titleEn: 'Market & trends', titleZh: '市场与趋势', descEn: 'Communities, time and events.', descZh: '比较不同社区、时间窗口与异常事件。', panels: ['P03', 'P06', 'P07', 'P08'] },
  { id: 'topics', titleEn: 'Topics & viewpoints', titleZh: '主题与表达', descEn: 'Core discussion topics and distinctive language.', descZh: '核心话题聚类与差异化表达。', panels: ['P05', 'P04'] },
  { id: 'needs', titleEn: 'Needs & experience', titleZh: '需求与体验', descEn: 'Review explicit requests and themes in the original passages.', descZh: '核对主动需求、痛点与使用语境，区分核心样本和关联资料。', panels: ['P10', 'P11'] },
  { id: 'brands', titleEn: 'Brands & competition', titleZh: '品牌与竞争', descEn: 'Check direct comparisons, attributes, use cases and workarounds.', descZh: '查看直接对比、属性口碑、使用场景与变通方案。', panels: ['P13', 'P14'] },
  { id: 'opportunities', titleEn: 'Pricing & opportunities', titleZh: '价格与机会', descEn: 'Compare price cohorts and purchase stages.', descZh: '按用途区分金额，核对购买阶段和待验证的价格机会。', panels: ['P12'] },
];

export const GUIDED_TOPIC: Record<ExploreScenarioId, ExploreTopicId> = {
  pulse: 'market', audience: 'market', topics: 'topics', voice: 'needs', commercial: 'brands',
};

export interface ExplorePanelMeta {
  id: ExplorePanelId;
  scenario: ExploreScenarioId;
  titleEn: string;
  titleZh: string;
  subtitleEn: string;
  subtitleZh: string;
  priority: number;
  defaultSpan: 'full' | 'half';
  fieldGlossary: readonly { field: string; meaning: string }[];
}

export const EXPLORE_SHORT_NAMES:Record<ExplorePanelId,string> = {
  P01:'讨论规模与覆盖',P02:'去重与质量',P03:'社区与互动',P04:'关键词与短语',P05:'主题与代表帖',
  P06:'活跃时段',P07:'异常波动',P08:'事件生命周期',P09:'情感与口碑',P10:'主动需求',P11:'体验与问题',
  P12:'价格与购买',P13:'品牌提及与比较',P14:'属性口碑与场景',
};

export const EXPLORE_PANEL_META: Record<ExplorePanelId, ExplorePanelMeta> = {
  P01: {
    id: 'P01',
    scenario: 'pulse',
    titleEn: 'Discussion Volume & Coverage',
    titleZh: '讨论规模与覆盖',
    subtitleEn: 'Daily/weekly volume trajectory, archive query hit rate, and meaningful discussion density.',
    subtitleZh: '按发表日期统计。归档全量命中与进入分析的核心样本分别核对。',
    priority: 100,
    defaultSpan: 'full',
    fieldGlossary: [
      { field: 'documents', meaning: '归档曲线统计检索命中主帖，样本曲线统计进入分析的材料。缺测不补零。' },
      { field: 'threads / authors', meaning: '去重独立讨论线程数与独立作者数（仅统计带标识的记录）' },
      { field: 'meaningful_rate', meaning: '有效讨论率（正文 ≥20 字符且 ≥12 字母/数字字符的占比）' },
      { field: 'per_million (SL02)', meaning: '每百万条全库归档线程中的命中数（仅历史归档全量账本支持）' },
    ],
  },
  P02: {
    id: 'P02',
    scenario: 'pulse',
    titleEn: 'Corpus Deduplication & Quality',
    titleZh: '语料去重与质量',
    subtitleEn: 'Exact and near-duplicate text breakdown to keep reposts from skewing findings.',
    subtitleZh: '统计精确重复与近似模板重复占比，避免高频转发与搬运扭曲分析结论。',
    priority: 72,
    defaultSpan: 'half',
    fieldGlossary: [
      { field: 'before / kept', meaning: '内容诊断范围与文本代表数。按身份统计时重复文本仍进入核心。' },
      { field: 'exact / near', meaning: '完全相同与近似重复的文本数量，是否合并取决于当前统计方式。' },
    ],
  },
  P03: {
    id: 'P03',
    scenario: 'audience',
    titleEn: 'Group Share & Platform Engagement',
    titleZh: '社区分布与互动表现',
    subtitleEn: 'Community/source share dynamics and per-platform engagement percentiles.',
    subtitleZh: '对比各社区与来源的讨论占比，并按平台原量纲独立统计互动中位数与分位分布。',
    priority: 95,
    defaultSpan: 'half',
    fieldGlossary: [
      { field: 'share', meaning: '该分组文档占当前总去重样本的比例' },
      { field: 'p25 / median / p75 / p90', meaning: '同平台同互动通道（如 score、likes）的分位数分布，不跨平台混加' },
      { field: 'zeros / coverage', meaning: '真实零互动数量与该字段非空覆盖率' },
    ],
  },
  P04: {
    id: 'P04',
    scenario: 'audience',
    titleEn: 'Distinctive Terms & Collocations',
    titleZh: '核心特征词与高频短语',
    subtitleEn: 'Distinctive keywords, group-specific terms, and recurring multi-word phrases.',
    subtitleZh: '提炼最具区分度的核心特征词、社区间差异词以及高频多词搭配。',
    priority: 90,
    defaultSpan: 'half',
    fieldGlossary: [
      { field: 'documents (df)', meaning: '包含该词条/短语的独立文档数' },
      { field: 'tfidf / log_odds', meaning: '词条在当前语料或特定分组中的显著性权重' },
    ],
  },
  P05: {
    id: 'P05',
    scenario: 'topics',
    titleEn: 'Semantic Topic Space & Representatives',
    titleZh: '核心主题聚类与代表原帖',
    subtitleEn: 'Semantic topic clusters with representative core discussions.',
    subtitleZh: '自动归纳高频讨论主题簇，并为每个主题选出最具代表性的独立原帖。',
    priority: 95,
    defaultSpan: 'half',
    fieldGlossary: [
      { field: 'documents / share', meaning: '归属该语义主题的文档量与占比' },
      { field: 'noise', meaning: '未归入显著聚类的离散讨论占比' },
      { field: 'similarity', meaning: '代表帖子与该主题语义质心的余弦相似度' },
    ],
  },
  P06: {
    id: 'P06',
    scenario: 'topics',
    titleEn: 'Topic Temporal Rhythm',
    titleZh: '话题时间分布与活跃节律',
    subtitleEn: 'Daily topic activity and UTC weekday × hour posting rhythm.',
    subtitleZh: '观察各核心话题的逐日活跃走势，以及星期×小时发帖节律热力分布。',
    priority: 85,
    defaultSpan: 'full',
    fieldGlossary: [
      { field: 'weekday × hour (UTC)', meaning: '按 UTC 星期（周一至周日）与小时（0–23）聚合的主题发帖频次' },
    ],
  },
  P07: {
    id: 'P07',
    scenario: 'pulse',
    titleEn: 'Volume Anomalies & Alert Events',
    titleZh: '声量异常波动与突发事件',
    subtitleEn: 'Rolling historical baseline anomaly detection and alert event windows.',
    subtitleZh: '基于历史滚动基线识别声量异常峰值，自动归并连续突发讨论窗口。',
    priority: 90,
    defaultSpan: 'half',
    fieldGlossary: [
      { field: 'baseline', meaning: '仅基于此前历史窗口计算的滚动均值基线' },
      { field: 'z (Z-score)', meaning: '当日声量偏离历史基线的标准差倍数，显著高于阈值即标为异常' },
    ],
  },
  P08: {
    id: 'P08',
    scenario: 'pulse',
    titleEn: 'Event Lifecycle & Evidence Summary',
    titleZh: '突发事件生命周期与摘要',
    subtitleEn: 'Observed anomaly phases, peak dates, and key event terms.',
    subtitleZh: '展示突发事件的起止时间、峰值日与持续天数，并提炼核心关键词与代表原帖。',
    priority: 78,
    defaultSpan: 'half',
    fieldGlossary: [
      { field: 'start / peak / end', meaning: '异常事件窗口的起始日、峰值日与结束日（UTC）' },
      { field: 'terms', meaning: '该异常事件期间显著富集的核心关键词' },
    ],
  },
  P09: {
    id: 'P09',
    scenario: 'voice',
    titleEn: 'Sentiment Structure & Reputation',
    titleZh: '情感观点结构与正负口碑',
    subtitleEn: 'Opinion polarity breakdown and positive/negative reputation balance.',
    subtitleZh: '区分明确正负评价与客观中性陈述，追踪整体正负口碑结构与净情感指数。',
    priority: 98,
    defaultSpan: 'half',
    fieldGlossary: [
      { field: 'positive_rate / negative_rate', meaning: '正面或负面观点在「正面 + 负面」明确观点总量中的占比' },
      { field: 'coverage', meaning: '含明确情感极性的文档占全部有效样本的比例' },
    ],
  },
  P10: {
    id: 'P10',
    scenario: 'voice',
    titleEn: 'Active Demand & Explicit Requests',
    titleZh: '主动需求规模与显式诉求',
    subtitleEn: 'Recommendation requests, alternative searches, feature requests, and unmet needs.',
    subtitleZh: '量化求推荐、寻找替代品、显式功能诉求与明确未满足需求的讨论规模与密度。',
    priority: 94,
    defaultSpan: 'half',
    fieldGlossary: [
      { field: 'hits / denominator', meaning: '命中主动需求规则的独立文档数与当前总样本分母' },
      { field: 'rate', meaning: '需求密度（命中文档数 / 当前有效样本总数）' },
    ],
  },
  P11: {
    id: 'P11',
    scenario: 'voice',
    titleEn: 'Need & Pain Point Clusters',
    titleZh: '需求与产品体验线索',
    subtitleEn: 'Grounded active-need clusters, recurring pain clusters, and usage/price contexts.',
    subtitleZh: '查看体验问题和需求主题。按篇统计，同篇可涉及多个问题。',
    priority: 88,
    defaultSpan: 'half',
    fieldGlossary: [
      { field: 'clusters', meaning: '按语义或规则聚合的独立痛点/需求簇及其支撑文档数' },
    ],
  },
  P12: {
    id: 'P12',
    scenario: 'voice',
    titleEn: 'Price Attention & Purchase Stages',
    titleZh: '价格与购买决策',
    subtitleEn: 'Price sensitivity, currency-isolated price cohorts, and purchase journey stages.',
    subtitleZh: '核对用户提到的金额、购买阶段和退换意向。',
    priority: 86,
    defaultSpan: 'half',
    fieldGlossary: [
      { field: 'cohort (MI24)', meaning: '按币种与计费周期（如 USD/month）独立分列的金额区间，不跨币种混算' },
      { field: 'stages (MI28)', meaning: '需求、调研、对比、预算、购买意向、已购、使用与退货等多标签阶段（可重叠）' },
    ],
  },
  P13: {
    id: 'P13',
    scenario: 'commercial',
    titleEn: 'Brand Landscape & Direct Competition',
    titleZh: '品牌格局与竞品比较',
    subtitleEn: 'Brand share of voice, direct comparisons & switching, and co-mention network.',
    subtitleZh: '统计归一化品牌声量份额与提及覆盖率，并分层展示直接竞品对比/切换与共提网络。',
    priority: 99,
    defaultSpan: 'full',
    fieldGlossary: [
      { field: 'sov_share (MI06)', meaning: '品牌去重提及数 / 全部已识别品牌提及总数（严格加总为 100%）' },
      { field: 'coverage_rate (MI07)', meaning: '至少提及 1 个已识别品牌的文档占全部有效样本比例；未命中不等于未决定购买' },
      { field: 'MI14 vs MI13', meaning: '直接比较/切换/替代关系与文档级共提网络分层展示' },
    ],
  },
  P14: {
    id: 'P14',
    scenario: 'commercial',
    titleEn: 'Brand × Attribute Matrix, Scenarios & Workarounds',
    titleZh: '品牌属性口碑、场景需求与变通机会',
    subtitleEn: 'Clause-bound brand × attribute reputation, attribute negative rate, usage scenarios, and user workarounds.',
    subtitleZh: '展示品牌×属性口碑热力矩阵与属性机会矩阵，拆解使用场景需求及用户自制变通方案。',
    priority: 97,
    defaultSpan: 'full',
    fieldGlossary: [
      { field: 'net_sentiment (SL08/MI19)', meaning: '(正面 - 负面) / (正面 + 负面)，范围 [-1, +1]；低支持量单元格自动标注' },
      { field: 'negative_rate (PR07)', meaning: '属性级负面评价 / 同属性明确正负评价，仅统计具备明确极性的属性句段' },
      { field: 'PR13 / OD16', meaning: '区分场景提及与场景内明确需求；抽取问题—变通做法—结果的用户自制/替代方案' },
    ],
  },
};

function hasUsableMetric(metrics: readonly ExploreMetricResult[]): boolean {
  return metrics.some((m) => m.state === 'ready' || m.state === 'exploratory');
}

function summarizeReason(metrics: readonly ExploreMetricResult[], t: TranslateFn): {
  state: 'full' | 'collapsed' | 'unavailable';
  reason?: string;
  recoveryHint?: string;
} {
  if (hasUsableMetric(metrics)) {
    // Auto-collapse low-signal panels so users stay focused on high-value insights
    const first = metrics[0];
    if (first?.metric_id === 'SL26') {
      const exact = Number(first.data?.exact ?? 0);
      const near = Number(first.data?.near ?? 0);
      if (exact === 0 && near === 0) {
        return {
          state: 'collapsed',
          reason: t('Zero duplicate documents found; corpus is already clean.', '当前语料无重复文档（精确/近似去重均为 0），已自动折叠以突出高价值洞察。'),
          recoveryHint: t('Expand manually anytime to inspect corpus counts.', '可随时在底部「其他分析」中手动展开查看。'),
        };
      }
    }
    if (first?.metric_id === 'SL04') {
      const anomalies = Array.isArray(first.data?.anomalies) ? first.data.anomalies : [];
      const days = Array.isArray(first.data?.days) ? first.data.days : [];
      if (anomalies.length === 0 && days.length < 4) {
        return {
          state: 'collapsed',
          reason: t('Time span is short and no significant volume spikes were detected.', '当前时间跨度较短且未检测到显著声量异常峰值，已自动折叠。'),
          recoveryHint: t('Broaden the date window or switch to full archive to detect spikes.', '扩大时间窗口或切换全量归档后将自动展开异常检测。'),
        };
      }
    }
    if (first?.metric_id === 'SL17') {
      const lifecycles = Array.isArray(first.data?.lifecycles) ? first.data.lifecycles : [];
      if (lifecycles.length === 0) {
        return {
          state: 'collapsed',
          reason: t('No anomaly events detected for lifecycle breakdown.', '当前未命中异常事件窗口，生命周期面板已自动折叠。'),
          recoveryHint: t('Appears automatically when SL04/SL15 detects at least 1 anomaly event.', '当检测到至少 1 个异常事件窗口时自动展开。'),
        };
      }
    }
    return { state: 'full' };
  }

  const depMissing = metrics.find((m) => m.state === 'unavailable_dependency');
  if (depMissing) {
    return {
      state: 'unavailable',
      reason: depMissing.reason || t('Requires external Potion analytics worker.', '该面板依赖外置 Python Potion 语义分析引擎。'),
      recoveryHint: t('Start the R4 / Explore Python service with Potion INT8 weights to unlock.', '启动外置 R4/Explore Python 服务并挂载本地 Potion INT8 模型后自动解锁。'),
    };
  }
  const unsupported = metrics.find((m) => m.state === 'unsupported_source');
  if (unsupported) {
    return {
      state: 'unavailable',
      reason: unsupported.reason || t('Not supported for the selected data source.', '当前数据源不支持该口径。'),
      recoveryHint: t('Switch to the full R4 Reddit archive data source.', '切换至全量离线 Reddit 归档数据源后可用。'),
    };
  }
  const primary = metrics[0];
  return {
    state: 'collapsed',
    reason: primary?.reason || t('Insufficient matching documents for this panel.', '当前筛选范围内有效样本不足，已自动折叠。'),
    recoveryHint: t('Try broader keywords, a longer time range, or another data source.', '尝试放宽关键词、扩大时间窗口或切换数据源。'),
  };
}

export function buildExplorePanelRules(
  scenario: ExploreTopicId,
): readonly PanelPolicyRule<Record<ExplorePanelId, ExplorePanelResult | undefined>>[] {
  const scenarioMeta = EXPLORE_SCENARIO_LIST.find((s) => s.id === scenario);
  const panelIds = scenarioMeta?.panels ?? [];
  return panelIds.map((pid) => {
    const meta = EXPLORE_PANEL_META[pid];
    return {
      id: `explore.${pid}`,
      layer: 'l1' as const,
      section: scenario,
      titleEn: meta.titleEn,
      titleZh: meta.titleZh,
      priority: meta.priority,
      defaultSpan: meta.defaultSpan,
      compactCapable: pid !== 'P05' && pid !== 'P06' && pid !== 'P14',
      dependencies: [pid],
      evaluate: (panelMap, t) => {
        const panel = panelMap[pid];
        if (!panel) {
          return {
            autoState: 'unavailable',
            autoReason: t('Panel data was not returned.', '未返回该面板数据。'),
          };
        }
        const evaluated = summarizeReason(panel.metrics, t);
        let preferredSpan = meta.defaultSpan;
        if (pid === 'P01' && evaluated.state === 'full') {
          const sl01 = panel.metrics.find((m) => m.metric_id === 'SL01');
          const sl03 = panel.metrics.find((m) => m.metric_id === 'SL03');
          const days = Array.isArray(sl01?.data?.days) ? sl01.data.days : [];
          if (days.length > 0 && days.length <= 2) {
            return {
              autoState: 'compact',
              autoReason: t('Only 1–2 active dates in range; displayed as compact summary instead of a wide area chart.', '当前时间窗口仅含 1–2 个活跃日，已自动转为精简摘要卡，避免空旷趋势大图。'),
              recoveryHint: t('Expand to full chart or widen the date window.', '可点击「展开图表」或扩大时间范围。'),
              preferredSpan: 'half',
              compactMetrics: [
                { label: t('Documents', '去重文档'), value: String(sl01?.selected_documents ?? 0) },
                { label: t('Active Days', '活跃天数'), value: String(days.length) },
                { label: t('Meaningful Rate', '有效讨论率'), value: typeof sl03?.data?.meaningful_rate === 'number' ? `${(sl03.data.meaningful_rate * 100).toFixed(1)}%` : '—' },
              ],
            };
          }
          if (days.length > 2 && days.length < 7) preferredSpan = 'half';
        }
        if (pid === 'P02') {
          const sl26 = panel.metrics.find((m) => m.metric_id === 'SL26');
          const kept = Number(sl26?.data?.kept ?? sl26?.selected_documents ?? 0);
          const before = Number(sl26?.data?.before ?? kept);
          if (evaluated.state === 'collapsed' && before > 0) {
            return {
              autoState: 'compact',
              autoReason: t('Zero duplicate documents found; corpus is already clean.', '当前语料无重复文档（精确/近似去重均为 0），以精简指标卡展示。'),
              preferredSpan: 'half',
              compactMetrics: [
                { label: t('Before Dedup', '去重前'), value: before.toLocaleString() },
                { label: t('Kept', '保留样本'), value: kept.toLocaleString() },
                { label: t('Duplicates', '重复数'), value: '0' },
              ],
            };
          }
        }
        if (pid === 'P03' && evaluated.state === 'full') {
          const sr01 = panel.metrics.find((m) => m.metric_id === 'SR01');
          const groups = Array.isArray(sr01?.data?.groups) ? (sr01.data.groups as Array<{ group?: string; documents?: number; share?: number }>) : [];
          if (groups.length === 1) {
            return {
              autoState: 'compact',
              autoReason: t('Single community/source detected; shown as a direct fact summary.', '当前仅命中单一社区/来源，已转为精简事实摘要。'),
              preferredSpan: 'half',
              compactMetrics: [
                { label: t('Source', '唯一分组'), value: String(groups[0]?.group ?? '—') },
                { label: t('Documents', '文档数'), value: String(groups[0]?.documents ?? 0) },
                { label: t('Share', '占比'), value: '100%' },
              ],
            };
          }
          if (groups.length > 8) preferredSpan = 'full';
        }
        if (pid === 'P05' && evaluated.state === 'full') {
          const sr08 = panel.metrics.find((m) => m.metric_id === 'SR08');
          const topics = Array.isArray(sr08?.data?.topics) ? sr08.data.topics : [];
          if (topics.length <= 3) preferredSpan = 'half';
        }
        if (pid === 'P13' && evaluated.state === 'full') {
          const mi05 = panel.metrics.find((m) => m.metric_id === 'MI05');
          const mi14 = panel.metrics.find((m) => m.metric_id === 'MI14');
          const brands = Array.isArray(mi05?.data?.brands) ? (mi05.data.brands as Array<{ brand?: string; documents?: number; sov_share?: number }>) : [];
          const pairs = [mi14?.data?.pairs,mi14?.data?.model_links ?? mi14?.data?.model_pairs].flatMap(v=>Array.isArray(v) ? v : []);
          if (brands.length <= 1 && pairs.length === 0) {
            return {
              autoState: 'compact',
              autoReason: t('Only one brand detected with no direct comparison pairs.', '当前样本仅识别出单一品牌且无直接竞品对比，已转为精简事实摘要。'),
              recoveryHint: t('Expand anytime to inspect single-brand mention counts.', '可点击「展开图表」查看单品牌统计。'),
              preferredSpan: 'half',
              compactMetrics: [
                { label: t('Brand', '识别品牌'), value: String(brands[0]?.brand ?? '暂无') },
                { label: t('Mentions', '提及篇数'), value: String(brands[0]?.documents ?? 0) },
                { label: t('Direct Compares', '直接对比'), value: '0' },
              ],
            };
          }
        }
        return {
          autoState: evaluated.state,
          autoReason: evaluated.reason,
          recoveryHint: evaluated.recoveryHint,
          preferredSpan,
        };
      },
    };
  });
}
