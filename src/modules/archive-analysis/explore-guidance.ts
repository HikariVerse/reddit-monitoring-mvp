import { explorePlan } from "../../../packages/contracts/src/explore-plan";
import type {
  ExploreGuidedStep,
  ExploreAnalyzeResponse,
  ExplorePanelId,
  ExplorePanelResult,
  ExploreScenarioId,
  ExploreSourceMode,
  ExploreSourceProfile,
} from "../../../packages/contracts/src/explore";

export const PANEL_SCENARIO_MAP: Record<ExplorePanelId, ExploreScenarioId> = {
  P01: "pulse",
  P02: "pulse",
  P07: "pulse",
  P08: "pulse",
  P03: "audience",
  P04: "audience",
  P05: "topics",
  P06: "topics",
  P09: "voice",
  P10: "voice",
  P11: "voice",
  P12: "voice",
  P13: "commercial",
  P14: "commercial",
};

export const EXPLORE_SCENARIOS: Array<{
  id: ExploreScenarioId;
  title: string;
  description: string;
  panels: ExplorePanelId[];
}> = [
  {
    id: "pulse",
    title: "市场热度与讨论全局",
    description: "评估声量趋势、归档检索命中率、讨论活跃度、声量异常波动与语料质量。",
    panels: ["P01", "P07", "P08", "P02"],
  },
  {
    id: "audience",
    title: "受众社区与语言特征",
    description: "拆解不同社区/渠道的声量分布、独立互动分位数、特征词与高频多词搭配。",
    panels: ["P03", "P04"],
  },
  {
    id: "topics",
    title: "主题聚类与时空节律",
    description: "通过语义向量聚类发现核心子话题、代表性原帖与日历/星期小时发布节律。",
    panels: ["P05", "P06"],
  },
  {
    id: "voice",
    title: "口碑、用户需求与商业机会",
    description: "识别观点情感与正负口碑、主动需求与功能请求、痛点簇、价格带与购买阶段。",
    panels: ["P09", "P10", "P11", "P12"],
  },
  {
    id: "commercial",
    title: "商业竞品、属性口碑与场景",
    description: "拆解品牌声量份额、直接竞品比较与共提网络、品牌×属性情感矩阵、使用场景需求及用户变通方案。",
    panels: ["P13", "P14"],
  },
];

export const SOURCE_MODE_LABELS: Record<ExploreSourceMode, string> = {
  platforms: "跨平台研究",
  reddit_pool: "Reddit 研究资料",
  archive: "Reddit 已归档资料",
  live_content: "站内全部已入库数据（信息流 + Reddit + X）",
  info_stream: "站内资讯信息流（RSS / Web）",
  reddit_api: "站内 Reddit API 采集数据",
  x_api: "站内 X (Twitter) API 采集数据",
  project_content: "指定研究项目已采集样本",
};

export function buildSourceImpactNotes(
  sourceMode: ExploreSourceMode,
  engine: ExploreSourceProfile["engine"],
  opts: {
    potionModelReady: boolean;
    isSampled: boolean;
    sampleCap: number;
    analyzedDocuments: number;
    platformCount: number;
  },
): string[] {
  const notes: string[] = [];
  if (sourceMode === "platforms") {
    notes.push("各平台结果、证据与分母可单独查看。平台间的互动量不合并计算。");
  } else if (sourceMode === "reddit_pool") {
    notes.push("按 Reddit 帖子和评论的原始身份合并授权归档与站内样本。互动数取现有观测，覆盖取决于本次可访问的数据。");
  } else if (sourceMode === "archive") {
    notes.push(
      "数据来自所选月份中当前可访问的 Reddit 归档记录，可用于历史讨论、社区对比与语义研究。已归档范围不等于 Reddit 全平台完整覆盖。",
    );
    notes.push(
      "Reddit 归档的互动字段包含帖子 score 与原帖报告评论数（reported_comments），评论数口径可能包含未归档或已删除评论。",
    );
  } else if (sourceMode === "info_stream") {
    notes.push(
      "数据来源于系统已入库的资讯信息流（Web/RSS），侧重媒体与官方资讯口径；原生评论线程与社媒互动字段通常缺失，相关互动/线程指标会按规则降级或折叠。",
    );
    notes.push("归档检索命中率（SL02）仅对具备完整归档分母账本的 R4 归档有效，信息流数据源将诚实标记为不适用。");
  } else if (sourceMode === "reddit_api" || sourceMode === "x_api" || sourceMode === "live_content") {
    notes.push(
      "数据来源于系统 PostgreSQL 中当前账号有权访问的已入库实时/增量采集内容，反映已配置来源的观测结果，而非对应平台全网普查。",
    );
    notes.push(
      "各平台互动通道（Reddit score/comments、X likes/reposts/replies）按平台量纲独立统计，不进行跨平台直接相加。",
    );
  } else if (sourceMode === "project_content") {
    notes.push(
      "数据严格限定在所选研究项目的已采集批次与范围内，结果可直接与「研究」工作台口径互相印证。",
    );
  }

  if (opts.isSampled) {
    notes.push(
      sourceMode === "reddit_pool"
        ? `归档按日选样，站内按近期发表读取。合并两边实际读到的资料后，${opts.analyzedDocuments.toLocaleString()} 条有效样本进入明细分析。`
        : sourceMode === "archive"
        ? `当前全库命中总量超过单次探索明细样本上限（${opts.sampleCap.toLocaleString()} 条），全归档日检索命中率（SL02）基于真实全量命中计数计算，其余明细面板基于按日分层等比抽样的 ${opts.analyzedDocuments.toLocaleString()} 条有效去重样本计算；建议通过时间区间或更精确关键词收窄范围以获得全量明细精度。`
        : `当前匹配总量超过单次探索计算上限（${opts.sampleCap.toLocaleString()} 条），本次基于按时间最新的 ${opts.analyzedDocuments.toLocaleString()} 条有效去重样本计算；建议通过时间区间或更精确关键词收窄范围以获得全量精度。`,
    );
  }

  if (engine === "pg_builtin_fast") {
    notes.push(
      "当前由主线内置快速分析引擎计算（外置 Python Potion 分析服务未连接）。可先核对趋势、词汇和原文。主题聚类和商品归因需连接完整分析服务后重新运行。",
    );
  } else if (!opts.potionModelReady) {
    notes.push(
      "外置 Python 分析服务已连接，但尚未检测到本地 Potion INT8 模型权重，语义聚类相关面板（P05/P06/P11）将显示恢复条件。",
    );
  }

  if (opts.platformCount > 1) {
    notes.push(
      `本次分析跨 ${opts.platformCount} 个数据源平台；对比词频与情感时请注意媒体资讯与社媒讨论的文体差异，可在上方按单一来源拆分验证。`,
    );
  }
  return notes;
}

export function buildDynamicGuidance(
  query: string,
  sourceProfile: ExploreSourceProfile,
  panels: readonly ExplorePanelResult[],
  archiveAvailable: boolean,
  retrieval?: ExploreAnalyzeResponse["retrieval"],
): ExploreGuidedStep[] {
  const plan = explorePlan({query, sourceProfile, panels:[...panels], retrieval});
  const categories: Partial<Record<ExplorePanelId, ExploreGuidedStep["category"]>> = {
    P04:"lexical", P07:"anomaly", P09:"pain", P10:"demand", P11:"pain", P12:"price",
  };
  const steps:ExploreGuidedStep[] = (retrieval ? plan.findings : plan.rankedFindings)
    .map((f,i)=>({
      id: f.panel==="P11"?"guide-issues":"guide-"+f.panel, priority:i===0?"high":"medium",
      category:categories[f.panel]??"topic", title:f.title, description:f.detail,
      actionLabel:f.action,targetScenario:PANEL_SCENARIO_MAP[f.panel],targetPanelId:f.panel,
      evidenceRefId:f.evidenceId,
    }));
  const term = plan.terms[0];
  if(term && plan.question && query.trim() && !/\b(AND|OR|NOT)\b|["()]/i.test(query+term) && query.length+term.length<240) {
    steps.splice(1,0,{ id:"guide-refine", priority:"medium",category:"lexical",
      title:"缩小范围 · "+term,description:"保留当前对象，加入候选表达后重新核查命中和原文。",
      suggestedQuery:query.trim()+" "+term,actionLabel:"编辑检索条件" });
  }

  // 7. Cross-source comparison / upgrade guidance
  if (sourceProfile.sourceMode !== "archive" && archiveAvailable) {
    steps.push({
      id: "guide-switch-archive",
      priority: "info",
      category: "source",
      title: "查看历史归档中的讨论基线",
      description: "可查看已归档月份的讨论趋势与同范围归档讨论占比。实际可用月份和覆盖范围以当前资料为准。",
      actionLabel: "查看历史归档",
      suggestedSourceMode: "archive",
    });
  } else if (sourceProfile.sourceMode === "archive") {
    steps.push({
      id: "guide-switch-live",
      priority: "info",
      category: "source",
      title: "对照站内已入库的资讯和讨论",
      description: "先核对站内最新样本的发表日期，再比较不同时段的口碑与话题。",
      actionLabel: "对照站内资料",
      suggestedSourceMode: "live_content",
    });
  }

  return steps;
}
