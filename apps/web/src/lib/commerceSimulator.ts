export type SalesChannelId = 'amazon_fba' | 'tiktok_shop' | 'dtc_shopify';

export interface ChannelMeta {
  id: SalesChannelId;
  labelZh: string;
  labelEn: string;
  commissionPct: number;
  fulfillmentNoteZh: string;
  fulfillmentNoteEn: string;
}

export const SALES_CHANNELS: readonly ChannelMeta[] = [
  {
    id: 'amazon_fba',
    labelZh: 'Amazon US (FBA)',
    labelEn: 'Amazon US (FBA)',
    commissionPct: 15,
    fulfillmentNoteZh: '含 Amazon 类目佣金（约 15%）与 FBA 尾程配送',
    fulfillmentNoteEn: 'Includes Amazon referral (~15%) & FBA fulfillment',
  },
  {
    id: 'tiktok_shop',
    labelZh: 'TikTok Shop US',
    labelEn: 'TikTok Shop US',
    commissionPct: 8,
    fulfillmentNoteZh: '含平台佣金（约 8%）及海外仓/达人带货履约',
    fulfillmentNoteEn: 'Includes platform fee (~8%) & fulfillment',
  },
  {
    id: 'dtc_shopify',
    labelZh: '海外独立站 (DTC)',
    labelEn: 'DTC Storefront',
    commissionPct: 3.2,
    fulfillmentNoteZh: '含支付通道费（约 3.2%）与 3PL 海外仓派送',
    fulfillmentNoteEn: 'Includes payment processing (~3.2%) & 3PL shipping',
  },
] as const;

export interface SimulatorInput {
  productName: string;
  researchQuery: string;
  painFocus: string;
  channel: SalesChannelId;
  priceUsd: number;
  cogsUsd: number;
  freightUsd: number;
  commissionPct: number;
  fulfillmentUsd: number;
  acosPct: number;
  returnRatePct: number;
  returnLossUsd: number;
  monthlyUnits: number;
  fxRate: number;
}

export interface OptimizationInput {
  returnReductionPctPts: number;
  conversionLiftPct: number;
  improvementCostUsd: number;
}

export interface SimulatorPreset {
  id: string;
  tagZh: string;
  tagEn: string;
  input: SimulatorInput;
  optimization: OptimizationInput;
  sampleCsv: string;
}

export const SIMULATOR_PRESETS: readonly SimulatorPreset[] = [
  {
    id: 'open-ear',
    tagZh: '声学穿戴 · Amazon FBA',
    tagEn: 'Audio · Amazon FBA',
    input: {
      productName: '开放式运动耳机 (Open-Ear)',
      researchQuery: 'open ear headphones',
      painFocus: '通勤漏音预期管理 & 长时佩戴耳挂贴合优化',
      channel: 'amazon_fba',
      priceUsd: 129,
      cogsUsd: 26,
      freightUsd: 4.5,
      commissionPct: 15,
      fulfillmentUsd: 6.8,
      acosPct: 22,
      returnRatePct: 8.5,
      returnLossUsd: 24,
      monthlyUnits: 600,
      fxRate: 7.2,
    },
    optimization: {
      returnReductionPctPts: 2.5,
      conversionLiftPct: 10,
      improvementCostUsd: 1200,
    },
    sampleCsv:
      'SKU,市场,渠道,下单月,订单数,退回订单数,核查原因,该原因退回订单数,单笔退货成本,币种\nOE-PRO-01,US,Amazon FBA,2026-09,600,51,佩戴舒适与漏音预期,19,24,USD\nOE-PRO-01,US,Amazon FBA,2026-10,660,40,佩戴舒适与漏音预期,9,24,USD',
  },
  {
    id: 'power-station',
    tagZh: '户外储能 · 高客单 FBA',
    tagEn: 'Power · High-AOV FBA',
    input: {
      productName: '便携式户外储能电源 (1kWh)',
      researchQuery: 'portable power station',
      painFocus: '详情页增补太阳能板电压兼容表 & 带载过热边界提示',
      channel: 'amazon_fba',
      priceUsd: 499,
      cogsUsd: 198,
      freightUsd: 34,
      commissionPct: 15,
      fulfillmentUsd: 28,
      acosPct: 16,
      returnRatePct: 6.8,
      returnLossUsd: 78,
      monthlyUnits: 220,
      fxRate: 7.2,
    },
    optimization: {
      returnReductionPctPts: 2.2,
      conversionLiftPct: 8,
      improvementCostUsd: 2400,
    },
    sampleCsv:
      'SKU,市场,渠道,下单月,订单数,退回订单数,核查原因,该原因退回订单数,单笔退货成本,币种\nPS-1000-US,US,Amazon FBA,2026-09,220,15,光伏接口兼容与带载保护,8,78,USD\nPS-1000-US,US,Amazon FBA,2026-10,238,11,光伏接口兼容与带载保护,3,78,USD',
  },
  {
    id: 'robot-vacuum',
    tagZh: '智能家居 · 独立站 DTC',
    tagEn: 'Smart Home · DTC',
    input: {
      productName: '智能自集尘扫地机器人',
      researchQuery: 'robot vacuum',
      painFocus: '长毛地毯适配说明 + 防缠绕主刷结构升级与清理视频',
      channel: 'dtc_shopify',
      priceUsd: 399,
      cogsUsd: 132,
      freightUsd: 26,
      commissionPct: 3.2,
      fulfillmentUsd: 22,
      acosPct: 26,
      returnRatePct: 10.5,
      returnLossUsd: 62,
      monthlyUnits: 320,
      fxRate: 7.2,
    },
    optimization: {
      returnReductionPctPts: 3.0,
      conversionLiftPct: 12,
      improvementCostUsd: 2800,
    },
    sampleCsv:
      'SKU,市场,渠道,下单月,订单数,退回订单数,核查原因,该原因退回订单数,单笔退货成本,币种\nRV-X40-DTC,US,DTC独立站,2026-09,320,34,毛发缠绕与避障误判,16,62,USD\nRV-X40-DTC,US,DTC独立站,2026-10,358,27,毛发缠绕与避障误判,8,62,USD',
  },
  {
    id: 'ergonomic-chair',
    tagZh: '家居办公 · TikTok Shop',
    tagEn: 'Home Office · TikTok Shop',
    input: {
      productName: '多维调节人体工学椅',
      researchQuery: 'ergonomic chair',
      painFocus: '腰托调节短视频引导 + 加强五金防损内包装',
      channel: 'tiktok_shop',
      priceUsd: 249,
      cogsUsd: 78,
      freightUsd: 24,
      commissionPct: 8,
      fulfillmentUsd: 25,
      acosPct: 20,
      returnRatePct: 9.0,
      returnLossUsd: 54,
      monthlyUnits: 400,
      fxRate: 7.2,
    },
    optimization: {
      returnReductionPctPts: 2.5,
      conversionLiftPct: 15,
      improvementCostUsd: 1800,
    },
    sampleCsv:
      'SKU,市场,渠道,下单月,订单数,退回订单数,核查原因,该原因退回订单数,单笔退货成本,币种\nEC-M8-TT,US,TikTok Shop,2026-09,400,36,安装与腰托适配落差,15,54,USD\nEC-M8-TT,US,TikTok Shop,2026-10,460,30,安装与腰托适配落差,7,54,USD',
  },
];

export interface UnitEconomicsResult {
  landedCostUsd: number;
  referralFeeUsd: number;
  fulfillmentUsd: number;
  adSpendUsd: number;
  returnCostPerUnitUsd: number;
  grossProfitPerUnitUsd: number;
  grossMarginPct: number;
  netProfitPerUnitUsd: number;
  netMarginPct: number;
  breakEvenAcosPct: number;
  monthlyRevenueUsd: number;
  monthlyNetProfitUsd: number;
  monthlyNetProfitCny: number;
  monthlyReturnLossUsd: number;
  roiPct: number;
}

export interface OptimizationImpactResult {
  before: UnitEconomicsResult;
  after: UnitEconomicsResult;
  newReturnRatePct: number;
  newMonthlyUnits: number;
  monthlyReturnSavingsUsd: number;
  monthlyTotalUpliftUsd: number;
  monthlyTotalUpliftCny: number;
  annualUpliftCny: number;
  paybackMonths: number | null;
}

function clampNonNegative(n: number): number {
  return Number.isFinite(n) ? Math.max(0, n) : 0;
}

export function computeUnitEconomics(raw: SimulatorInput): UnitEconomicsResult {
  const priceUsd = Math.max(0.01, clampNonNegative(raw.priceUsd));
  const cogsUsd = clampNonNegative(raw.cogsUsd);
  const freightUsd = clampNonNegative(raw.freightUsd);
  const commissionPct = Math.min(80, clampNonNegative(raw.commissionPct));
  const fulfillmentUsd = clampNonNegative(raw.fulfillmentUsd);
  const acosPct = Math.min(100, clampNonNegative(raw.acosPct));
  const returnRatePct = Math.min(100, clampNonNegative(raw.returnRatePct));
  const returnLossUsd = clampNonNegative(raw.returnLossUsd);
  const monthlyUnits = Math.round(clampNonNegative(raw.monthlyUnits));
  const fxRate = Math.max(1, clampNonNegative(raw.fxRate));

  const landedCostUsd = cogsUsd + freightUsd;
  const referralFeeUsd = priceUsd * (commissionPct / 100);
  const adSpendUsd = priceUsd * (acosPct / 100);
  const returnCostPerUnitUsd = (returnRatePct / 100) * returnLossUsd;

  const grossProfitPerUnitUsd = priceUsd - landedCostUsd - referralFeeUsd - fulfillmentUsd;
  const grossMarginPct = (grossProfitPerUnitUsd / priceUsd) * 100;

  const netProfitPerUnitUsd = grossProfitPerUnitUsd - adSpendUsd - returnCostPerUnitUsd;
  const netMarginPct = (netProfitPerUnitUsd / priceUsd) * 100;

  const breakEvenAcosPct = Math.max(
    0,
    ((grossProfitPerUnitUsd - returnCostPerUnitUsd) / priceUsd) * 100,
  );

  const monthlyRevenueUsd = priceUsd * monthlyUnits;
  const monthlyNetProfitUsd = netProfitPerUnitUsd * monthlyUnits;
  const monthlyNetProfitCny = monthlyNetProfitUsd * fxRate;
  const monthlyReturnLossUsd = returnCostPerUnitUsd * monthlyUnits;

  const capitalPerUnit = landedCostUsd + adSpendUsd;
  const roiPct = capitalPerUnit > 0 ? (netProfitPerUnitUsd / capitalPerUnit) * 100 : 0;

  return {
    landedCostUsd,
    referralFeeUsd,
    fulfillmentUsd,
    adSpendUsd,
    returnCostPerUnitUsd,
    grossProfitPerUnitUsd,
    grossMarginPct,
    netProfitPerUnitUsd,
    netMarginPct,
    breakEvenAcosPct,
    monthlyRevenueUsd,
    monthlyNetProfitUsd,
    monthlyNetProfitCny,
    monthlyReturnLossUsd,
    roiPct,
  };
}

export function computeOptimizationImpact(
  input: SimulatorInput,
  opt: OptimizationInput,
): OptimizationImpactResult {
  const before = computeUnitEconomics(input);
  const reduction = Math.min(clampNonNegative(input.returnRatePct), clampNonNegative(opt.returnReductionPctPts));
  const newReturnRatePct = Math.max(0, clampNonNegative(input.returnRatePct) - reduction);
  const liftPct = Math.min(200, clampNonNegative(opt.conversionLiftPct));
  const newMonthlyUnits = Math.round(clampNonNegative(input.monthlyUnits) * (1 + liftPct / 100));

  const after = computeUnitEconomics({
    ...input,
    returnRatePct: newReturnRatePct,
    monthlyUnits: newMonthlyUnits,
  });

  const monthlyReturnSavingsUsd =
    (before.returnCostPerUnitUsd - after.returnCostPerUnitUsd) * Math.round(clampNonNegative(input.monthlyUnits));
  const monthlyTotalUpliftUsd = after.monthlyNetProfitUsd - before.monthlyNetProfitUsd;
  const fx = Math.max(1, clampNonNegative(input.fxRate));
  const monthlyTotalUpliftCny = monthlyTotalUpliftUsd * fx;
  const annualUpliftCny = monthlyTotalUpliftCny * 12;

  const invest = clampNonNegative(opt.improvementCostUsd);
  const paybackMonths =
    invest === 0 ? 0 : monthlyTotalUpliftUsd > 0 ? invest / monthlyTotalUpliftUsd : null;

  return {
    before,
    after,
    newReturnRatePct,
    newMonthlyUnits,
    monthlyReturnSavingsUsd,
    monthlyTotalUpliftUsd,
    monthlyTotalUpliftCny,
    annualUpliftCny,
    paybackMonths,
  };
}

export function buildSimulatorMarkdown(
  input: SimulatorInput,
  opt: OptimizationInput,
  impact: OptimizationImpactResult,
): string {
  const ch = SALES_CHANNELS.find((c) => c.id === input.channel)?.labelZh ?? input.channel;
  const { before, after } = impact;
  const lines = [
    `# SIFTLINE 跨境单品经营模拟测算单`,
    ``,
    `> 说明：本测算单基于设定假设与消费者研究线索生成，用于电商模拟实践与经营可行性评估，不代表真实店铺成交销量。`,
    ``,
    `## 1. 选品与渠道假设`,
    `- **商品/品类**：${input.productName}`,
    `- **目标渠道**：${ch}`,
    `- **核心改善痛点（VOC 线索）**：${input.painFocus || '—'}`,
    `- **目标售价**：$${input.priceUsd.toFixed(2)}（汇率 1 USD = ¥${input.fxRate.toFixed(2)}）`,
    `- **成本结构**：采购 $${input.cogsUsd.toFixed(2)} + 头程 $${input.freightUsd.toFixed(2)} + 佣金 ${input.commissionPct}%（$${before.referralFeeUsd.toFixed(2)}）+ 尾程 $${input.fulfillmentUsd.toFixed(2)} + 广告 ACOS ${input.acosPct}%（$${before.adSpendUsd.toFixed(2)}）`,
    `- **退货假设**：退货率 ${input.returnRatePct.toFixed(1)}% · 单笔退货损耗 $${input.returnLossUsd.toFixed(2)}（摊薄 $${before.returnCostPerUnitUsd.toFixed(2)}/单）`,
    ``,
    `## 2. 基准单位经济（优化前 · ${input.monthlyUnits} 单/月）`,
    `- **单件毛利 / 毛利率**：$${before.grossProfitPerUnitUsd.toFixed(2)}（${before.grossMarginPct.toFixed(1)}%）`,
    `- **单件净利 / 净利率**：$${before.netProfitPerUnitUsd.toFixed(2)}（${before.netMarginPct.toFixed(1)}%）`,
    `- **盈亏平衡 ACOS 上限**：${before.breakEvenAcosPct.toFixed(1)}%`,
    `- **月度营收 / 月净利润**：$${before.monthlyRevenueUsd.toLocaleString('en-US', { maximumFractionDigits: 0 })} / $${before.monthlyNetProfitUsd.toLocaleString('en-US', { maximumFractionDigits: 0 })}（约 ¥${Math.round(before.monthlyNetProfitCny).toLocaleString()}）`,
    ``,
    `## 3. VOC 痛点优化增益模拟`,
    `- **设定动作**：预计退货率下降 ${opt.returnReductionPctPts.toFixed(1)} 个百分点（降至 ${impact.newReturnRatePct.toFixed(1)}%），Listing 优化带来月单量提升 +${opt.conversionLiftPct}%（至 ${impact.newMonthlyUnits} 单/月），一次性改版/品控投入 $${opt.improvementCostUsd.toFixed(0)}`,
    `- **优化后单件净利 / 净利率**：$${after.netProfitPerUnitUsd.toFixed(2)}（${after.netMarginPct.toFixed(1)}%）`,
    `- **月度净利净增**：+$${impact.monthlyTotalUpliftUsd.toLocaleString('en-US', { maximumFractionDigits: 0 })}（约 +¥${Math.round(impact.monthlyTotalUpliftCny).toLocaleString()}/月，年化约 +¥${Math.round(impact.annualUpliftCny).toLocaleString()}）`,
    `- **其中退货直降月节省**：+$${impact.monthlyReturnSavingsUsd.toLocaleString('en-US', { maximumFractionDigits: 0 })}/月`,
    `- **改版投入预计回本周期**：${impact.paybackMonths === null ? '当前方案未实现正增益' : impact.paybackMonths === 0 ? '即时回本' : `${impact.paybackMonths.toFixed(1)} 个月`}`,
  ];
  return lines.join('\n');
}
