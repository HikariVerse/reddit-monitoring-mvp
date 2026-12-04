import type { ExploreAnalyzeResponse, ExplorePanelResult } from '../../packages/contracts/src/explore';

function makeEmptyPanel(panelId: ExplorePanelResult['panel_id'], title: string, reason: string): ExplorePanelResult {
  return {
    panel_id: panelId,
    title,
    topic: 'overview',
    state: 'insufficient_data',
    metrics: [
      {
        schema_version: '1.0',
        metric_id: 'SL01',
        title,
        state: 'insufficient_data',
        reason,
        selected_documents: 0,
        denominator: 0,
        data: {},
      },
    ],
  };
}

export const SIMULATED_EMPTY_RESPONSE: ExploreAnalyzeResponse = {
  studyId: 'sim-empty-001',
  query: '模拟边界样本：零命中查询',
  purpose: '验证空结果提示与零数据状态（模拟数据）',
  sourceMode: 'platforms',
  generatedAt: '2026-12-04T00:00:00Z',
  elapsedMs: 120,
  cached: true,
  sourceProfile: {
    sourceMode: 'platforms',
    sourceLabel: '模拟边界样本 · Reddit（零命中）',
    engine: 'design-lab-mock',
    dataVersion: 'sim-v1',
    analyzedDocuments: 0,
    matchedTotal: 0,
    sampled: false,
    limit: 2000,
    dateRange: { from: '2026-08-01', to: '2026-10-31' },
    impactNotes: ['[模拟数据] 用于验证零命中或日期范围无匹配样本时的提示与引导交互。'],
  },
  panels: [
    makeEmptyPanel('P01', '讨论规模与覆盖', '当前筛选条件下未命中任何可分析样本。'),
    makeEmptyPanel('P09', '情感观点结构与正负口碑', '样本数为 0，无法计算正负情感结构。'),
  ],
};

export const SIMULATED_PARTIAL_MISSING_RESPONSE: ExploreAnalyzeResponse = {
  studyId: 'sim-partial-002',
  query: '模拟边界样本：部分指标缺失',
  purpose: '验证部分模块 missing_fields / unavailable_dependency 降级展示（模拟数据）',
  sourceMode: 'platforms',
  generatedAt: '2026-12-04T00:00:00Z',
  elapsedMs: 310,
  cached: true,
  sourceProfile: {
    sourceMode: 'platforms',
    sourceLabel: '模拟边界样本 · 缺失字段降级',
    engine: 'design-lab-mock',
    dataVersion: 'sim-v1',
    analyzedDocuments: 48,
    matchedTotal: 48,
    sampled: false,
    limit: 500,
    dateRange: { from: '2026-10-01', to: '2026-10-31' },
    impactNotes: ['[模拟数据] P06 / P12 / P13 刻意置为缺失/不可用状态，用于验证自适应折叠与降级文案。'],
  },
  panels: [
    {
      panel_id: 'P01',
      title: '讨论规模与覆盖',
      topic: 'overview',
      state: 'ready',
      metrics: [
        {
          schema_version: '1.0',
          metric_id: 'SL01',
          title: '讨论声量',
          state: 'ready',
          reason: 'ok',
          selected_documents: 48,
          denominator: 48,
          data: {
            documents: 48,
            threads: 48,
            authors: 41,
            effective_rate: 0.92,
            daily_series: [
              { date: '2026-10-15', count: 19 },
              { date: '2026-10-16', count: 29 },
            ],
          },
        },
      ],
    },
    {
      panel_id: 'P06',
      title: '讨论时间节律与活跃时段',
      topic: 'topics',
      state: 'missing_fields',
      metrics: [
        {
          schema_version: '1.0',
          metric_id: 'SR23',
          title: '小时分布',
          state: 'missing_fields',
          reason: '[模拟数据] 样本缺少精确 UTC 小时时间戳，无法绘制星期×小时热力图。',
          selected_documents: 48,
          denominator: 48,
          data: {},
        },
      ],
    },
    {
      panel_id: 'P12',
      title: '价格关注带与购买决策阶段',
      topic: 'opportunities',
      state: 'insufficient_data',
      metrics: [
        {
          schema_version: '1.0',
          metric_id: 'MI24',
          title: '价格分布',
          state: 'insufficient_data',
          reason: '[模拟数据] 仅 1 条样本提及价格，不足以形成有效分币种价格带。',
          selected_documents: 48,
          denominator: 48,
          data: { cohorts: [] },
        },
      ],
    },
    {
      panel_id: 'P13',
      title: '品牌格局与竞品比较',
      topic: 'brands',
      state: 'unavailable_dependency',
      metrics: [
        {
          schema_version: '1.0',
          metric_id: 'OD08',
          title: '品牌声量',
          state: 'unavailable_dependency',
          reason: '[模拟数据] 模拟品牌实体词典未启用状态。',
          selected_documents: 48,
          denominator: 48,
          data: {},
        },
      ],
    },
  ],
};

export const SIMULATED_LONG_LABELS_RESPONSE: ExploreAnalyzeResponse = {
  studyId: 'sim-long-003',
  query: '模拟边界样本：超长标签与多语言混排',
  purpose: '验证超长品牌名、属性名与社区标签在窄卡片下的截断与换行（模拟数据）',
  sourceMode: 'platforms',
  generatedAt: '2026-12-04T00:00:00Z',
  elapsedMs: 280,
  cached: true,
  sourceProfile: {
    sourceMode: 'platforms',
    sourceLabel: '模拟边界样本 · 长标签压力测试',
    engine: 'design-lab-mock',
    dataVersion: 'sim-v1',
    analyzedDocuments: 320,
    matchedTotal: 320,
    sampled: false,
    limit: 1000,
    dateRange: { from: '2026-09-01', to: '2026-10-31' },
    impactNotes: ['[模拟数据] 包含超长中英文品牌名、社区名与多词短语，用于测试图表坐标轴、图例与卡片自适应换行。'],
  },
  panels: [
    {
      panel_id: 'P03',
      title: '社区分布与互动表现',
      topic: 'market',
      state: 'ready',
      metrics: [
        {
          schema_version: '1.0',
          metric_id: 'SL03',
          title: '社区分布',
          state: 'ready',
          reason: 'ok',
          selected_documents: 320,
          denominator: 320,
          data: {
            groups: [
              { group: 'r/OpenEarAudioAndWearableTechEnthusiasts', documents: 142, share: 0.4438 },
              { group: 'r/PortablePowerStationAndSolarOffGridLiving', documents: 96, share: 0.3 },
              { group: 'r/CrossBorderEcommerceHardwareSupplyChain', documents: 54, share: 0.1688 },
              { group: 'r/MinimalistRunningAndOutdoorEnduranceGear', documents: 28, share: 0.0875 },
            ],
          },
        },
      ],
    },
    {
      panel_id: 'P13',
      title: '品牌格局与竞品比较',
      topic: 'brands',
      state: 'ready',
      metrics: [
        {
          schema_version: '1.0',
          metric_id: 'OD08',
          title: '品牌声量',
          state: 'ready',
          reason: 'ok',
          selected_documents: 320,
          denominator: 320,
          data: {
            brands: [
              { brand: 'Shokz OpenFit Pro Titanium Edition (AfterShokz)', documents: 138, share: 0.431 },
              { brand: 'Anker Soundcore AeroFit Pro Spatial Audio', documents: 92, share: 0.288 },
              { brand: 'Cleer ARC II Sport Open-Ear Wireless', documents: 55, share: 0.172 },
              { brand: 'Bose Ultra Open Earbuds (2026 Gen)', documents: 35, share: 0.109 },
            ],
          },
        },
      ],
    },
    {
      panel_id: 'P09',
      title: '情感观点结构与正负口碑',
      topic: 'needs',
      state: 'ready',
      metrics: [
        {
          schema_version: '1.0',
          metric_id: 'SL07',
          title: '情感分布',
          state: 'ready',
          reason: 'ok',
          selected_documents: 320,
          denominator: 320,
          data: {
            labels: [
              { label: 'positive', documents: 112, share: 0.35 },
              { label: 'negative', documents: 84, share: 0.2625 },
              { label: 'neutral', documents: 32, share: 0.1 },
              { label: 'mixed', documents: 18, share: 0.05625 },
              { label: 'non_opinion', documents: 50, share: 0.15625 },
              { label: 'unknown', documents: 24, share: 0.075 },
            ],
          },
        },
        {
          schema_version: '1.0',
          metric_id: 'SL08',
          title: '净情感指数',
          state: 'ready',
          reason: 'ok',
          selected_documents: 320,
          denominator: 196,
          data: { net_sentiment: 0.14 },
        },
        {
          schema_version: '1.0',
          metric_id: 'SL09',
          title: '明确正负比例',
          state: 'ready',
          reason: 'ok',
          selected_documents: 320,
          denominator: 196,
          data: { positive_rate: 0.571, negative_rate: 0.429, denominator: 196 },
        },
      ],
    },
  ],
};
