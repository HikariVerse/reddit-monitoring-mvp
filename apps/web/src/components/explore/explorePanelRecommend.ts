import type { ExplorePanelId, ExplorePanelResult } from '../../../../../packages/contracts/src/explore';

export interface RecommendedPanelPlan {
  themeLabel: string;
  reason: string;
  panels: ExplorePanelId[];
}

function hasUsableData(panel?: ExplorePanelResult): boolean {
  if (!panel) return false;
  return panel.metrics.some((m) => m.state === 'ready' || m.state === 'exploratory');
}

/**
 * Predicts the Top 3-4 most relevant Explore panels based on the user's keyword,
 * isolated meaning, and actual non-empty analytical signals — avoiding dumping
 * all 14 panels at once into a maze.
 */
export function recommendExplorePanels(
  query: string,
  selectedMeaningId: string | undefined,
  panelMap: Record<ExplorePanelId, ExplorePanelResult | undefined>,
  isNewsOnly: boolean,
): RecommendedPanelPlan {
  const q = query.toLowerCase();

  let themeLabel = '综合市场与口碑';
  let reason = '优先展示讨论规模、核心话题、正负口碑与用户痛点';
  let candidates: ExplorePanelId[] = ['P01', 'P05', 'P09', 'P11', 'P10', 'P13', 'P12', 'P03'];

  if (isNewsOnly) {
    themeLabel = '资讯事件与趋势';
    reason = '资讯源以事件归并为主，优先推荐趋势、异常高峰、核心话题与媒体分布';
    candidates = ['P01', 'P07', 'P05', 'P03', 'P08', 'P04'];
  } else if (selectedMeaningId === 'fruit' || selectedMeaningId === 'domain_lifestyle' || selectedMeaningId === 'rainforest' || /水果|果园|食品|饮料|美食|旅游|露营|fruit|food|recipe|travel/.test(q)) {
    themeLabel = '消费生活与话题趋势';
    reason = '生活/食品类主题更关注讨论热度、主流话题、真实评价与价格带';
    candidates = ['P01', 'P05', 'P09', 'P12', 'P03', 'P04', 'P11'];
  } else if (selectedMeaningId === 'company' || selectedMeaningId === 'nintendo' || selectedMeaningId === 'ev_company' || /iphone|macbook|apple|tesla|chatgpt|claude|headphone|earbud|keyboard|vacuum|camera|watch|phone|laptop|耳机|键盘|电源|手机|电脑|汽车|相机|模型/.test(q)) {
    themeLabel = '产品口碑、痛点与竞品';
    reason = '数码/产品类主题优先推荐正负口碑、使用痛点、竞品型号对比与价格购买阶段';
    candidates = ['P09', 'P11', 'P13', 'P12', 'P14', 'P10', 'P01', 'P05'];
  } else if (/price|cost|budget|deal|discount|价格|预算|性价比|优惠|退货|refund|return/.test(q)) {
    themeLabel = '价格带与购买决策';
    reason = '价格与购买相关主题优先推荐金额分布、主动需求、口碑与体验问题';
    candidates = ['P12', 'P10', 'P09', 'P11', 'P13', 'P01'];
  } else if (/vs|compare|alternative|竞品|对比|替代|哪个好/.test(q)) {
    themeLabel = '品牌对比与替代评估';
    reason = '对比类主题优先推荐品牌格局、属性口碑矩阵、正负评价与购买顾虑';
    candidates = ['P13', 'P14', 'P09', 'P12', 'P11', 'P05'];
  }

  const usable = candidates.filter((id) => hasUsableData(panelMap[id]));
  const fallback = (Object.keys(panelMap) as ExplorePanelId[]).filter(
    (id) => !usable.includes(id) && hasUsableData(panelMap[id]),
  );
  const picked = [...usable, ...fallback].slice(0, 4);
  return { themeLabel, reason, panels: picked };
}
