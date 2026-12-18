import { rankedTerms, topicContributions, observedAlerts, demandZh } from "../../../packages/contracts/src/panel-comparisons";
import { timeline as observationTimeline, studyQuestion } from "../../../packages/contracts/src/explore-intent";
import { synthesizeSources, sourceCheckText } from "../../../packages/contracts/src/source-synthesis";
import { applyBreakdowns, prepareBreakdowns } from "./research-breakdowns";
import { evidenceUse } from "./evidence-bindings";
import { exploreEvidenceUrl } from "../../connectors/reddit/evidence-link";
import type { Pool } from "pg";
import type { Actor } from "../../../packages/contracts/src/access";
import type { ExploreAnalyzeResponse, ExploreMetricResult, ExplorePanelResult } from "../../../packages/contracts/src/explore";
import type { ReportRunCreateInputType, ReportWindow } from "../../../packages/contracts/src/reports";
import type { ArchiveRuntimeFacade } from "../archive-analysis/index";
import { aiBulletin } from "./ai-bulletin";
import { selectBulletin } from "./bulletin-selection";
import { adaptCardPage, activityRange, savedPoint } from "./bulletin-page";
import { getMonitorOverview, listMonitorPosts, listResearchTasks, runL2ResearchComparison } from "../intelligence/index";
import { runL1ResearchOverview } from "../projects/index";
import { contextualEvidenceText } from '../../shared/text/research-evidence';
import { resolutionGroup } from '../../../packages/contracts/src/resolution-groups';
import { modelLink } from '../../../packages/contracts/src/model-links';
import { priceCohortLabel, pricePeriodLabel, priceAmountRoleLabel } from '../../../packages/contracts/src/price-presentation';
import type {
  AdaptedAnalysisBundle,
  ModuleAvailabilityState,
  ReportEvidenceItem,
  ReportScopeSummary,
  ReportSectionData,
} from "./types";

export type { AdaptedAnalysisBundle } from "./types";

const reportAmountLimit = 20;
const newsExploreModules = new Set(["scope_overview", "discussion_trend", "lexical_features", "topic_clusters",
  "temporal_rhythm", "anomaly_events"]);

function asArray<T = Record<string, unknown>>(val: unknown): T[] {
  return Array.isArray(val) ? (val as T[]) : [];
}

function asNum(val: unknown): number {
  return typeof val === "number" && Number.isFinite(val) ? val : 0;
}

function fmtInt(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}

function fmtPct(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`;
}

function mapMetricState(state: string | undefined): ModuleAvailabilityState {
  if (state === "ready" || state === "exploratory" || state === "insufficient_data" || state === "unsupported_source" || state === "missing_fields" || state === "unavailable_dependency" || state === "failed") {
    return state;
  }
  return "insufficient_data";
}

function friendlyStateMessage(state: ModuleAvailabilityState, fallbackReason: string): string {
  if (state === "ready") return "已完成统计。";
  if (state === "exploratory") return "基于当前样本完成探索性统计，请结合代表原文解读。";
  if (state === "unavailable_dependency") return "当前分析模型尚未就绪，暂无法生成此模块，可先查看其他章节。";
  if (state === "unsupported_source") return "当前来源缺少本节所需字段。";
  if (state === "missing_fields") return "样本缺少该分析所需的完整字段。";
  if (state === "failed") return "该模块计算未完成，可稍后重试。";
  return /[\u3400-\u9fff]/u.test(fallbackReason) ? fallbackReason : "符合该指标条件的语料不足或未形成有效结果，可先查看原文和基础统计。";
}

// ---------------- 1. Stories / StoryInsights Adapter (F01 Industry Briefing) ----------------

export async function adaptStoriesAnalysis(
  pool: Pool,
  actor: Actor,
  req: ReportRunCreateInputType,
): Promise<AdaptedAnalysisBundle> {
  if (req.aiFilters) return aiBulletin(pool, {...req,aiFilters:req.aiFilters});
  if (req.feedSelection?.cards) return adaptCardPage(pool, actor, req);
  const {view, win, stories: effectiveStories, list, matches, insights, keywordStoryKeys, topicStoryKeys,
    sourceIds, dates, version, label, capped, count} = await selectBulletin(pool, actor, req);
  const supplementary = !req.feedSelection && !req.sourceGroup;

  // Query published AI release events in window (if any) from ai_release_event
  const aiEventsRaw = !supplementary ? {rows: []} : await pool
    .query<{
      id: string;
      title: string;
      vendor_slug: string;
      event_type: string;
      published_date: string | null;
      summary_zh: string | null;
      primary_url: string | null;
    }>(
      `SELECT e.id, e.title, v.slug AS vendor_slug, e.event_type,
              e.event_date::text AS published_date, e.summary_zh, ref.url AS primary_url
       FROM ai_release_event e
       JOIN ai_vendor v ON v.id = e.vendor_id
       LEFT JOIN LATERAL (
         SELECT r.url FROM ai_event_reference r
         WHERE r.event_id = e.id
         ORDER BY r.is_primary DESC, r.created_at ASC
         LIMIT 1
       ) ref ON true
       WHERE e.publication_status = 'published'
         AND e.event_date >= $1::date AND e.event_date < $2::date
       ORDER BY e.event_date DESC NULLS LAST, e.updated_at DESC
       LIMIT 40`, [win.from, win.to],
    )
    .catch((err: unknown) => {
      if ((err as { code?: string })?.code === "42P01") return { rows: [] };
      console.warn("[reports/adapters] ai_release_event query failed:", err);
      return { rows: [] };
    });
  const aiEventsRes = {
    rows: aiEventsRaw.rows.filter(ev => matches(`${ev.title} ${ev.vendor_slug} ${ev.summary_zh ?? ""}`)).slice(0, 8),
  };

  const scopeId = "S1";
  const scope: ReportScopeSummary = {
    id: scopeId,
    sourceKind: "stories",
    sourceLabel: label,
    query: req.topic || "当前列表",
    requestedWindow: {from: win.from, to: win.to},
    range: activityRange(dates),
    dataVersion: version,
    matchedCount: effectiveStories.length,
    matchedUnit: "去重事件",
    matchedStatus: capped ? "truncated" : "exact",
    analyzedCount: effectiveStories.length,
    analyzedUnit: "去重事件",
    samplingNote: `${label}。列表中有 ${list.length} 个候选，关键词排除 ${list.length - effectiveStories.length} 个。` +
      (capped ? `原窗口共有 ${win.totalRankedCount} 个事件，按列表上限从前 ${count} 个中筛选。` : "") +
      `按事件最后活动时间统计，覆盖 ${sourceIds.size} 个参与来源。保存前 ${Math.min(12, effectiveStories.length)} 篇代表稿。`,
    engineLabel: "事件合并与来源分析",
    researchAccess: { onlineDocumentIds: [...new Set(effectiveStories.flatMap((story) =>
      [story.representative.id, ...story.related.map((item) => item.id)]))] },
  };

  const evidence: ReportEvidenceItem[] = [];
  const addEv = (item: Omit<ReportEvidenceItem, "id">): string => {
    const id = `E-${String(evidence.length + 1).padStart(2, "0")}`;
    evidence.push({ id, ...item });
    return id;
  };

  // Snapshot the displayed events and a small, explicit set of related records.
  // Each measurement links only to its members, including after sorting or export.
  const eventEvidenceIds: string[] = [];
  const eventIds = new Map<string, string>();
  for (const st of effectiveStories.slice(0, 12)) {
    const eid = addEv({
      scopeId, moduleId: "industry_events", groupLabel: st.representative.sourceLabel,
      title: st.representative.title, excerpt: (st.excerpt ?? st.representative.title).slice(0, 420),
      sourceLabel: st.representative.sourceLabel, platform: st.representative.platform, author: st.representative.author,
      publishedAt: st.representative.publishedAt, url: st.representative.url, documentId: st.representative.id,
      reason: (st.representative.titleFromLink ? "链接卡片标题，原帖无正文。" : "") + `事件代表稿，${st.sourceCount} 个来源跟进` +
        (st.representative.publishedAt ? "" : "。发布时间未知，按首次收录时间纳入"),
    });
    eventEvidenceIds.push(eid);
    eventIds.set(st.storyKey, eid);
  }
  const lead = effectiveStories[0];
  const leadIds = eventEvidenceIds.slice(0,1);
  for (const item of lead?.related.slice(0, 3) ?? []) {
    const id = addEv({
      scopeId, moduleId: "industry_events", groupLabel: "相关报道", title: item.title, excerpt: item.title,
      sourceLabel: item.sourceLabel, platform: item.platform, author: item.author, publishedAt: item.publishedAt,
      url: item.url, documentId: item.id, reason: (item.titleFromLink ? "链接卡片标题，原帖无正文。" : "") + "与首条事件归为同组，核查是否为同一原稿的转载。",
    });
    eventEvidenceIds.push(id);
    leadIds.push(id);
  }
  const maxHeat = Math.max(0, ...effectiveStories.map(s => s.heat48h));
  const multiple = effectiveStories.filter(s => s.sourceCount >= 2);
  const point = (key: string, name: string, count: number, member?: Set<string>) => {
    if (!member || !count || member.size !== count) return null;
    const ids = [...member].flatMap(id => eventIds.get(id) ?? []);
    return ids.length ? savedPoint(version, key, name, count, ids) : null;
  };
  const byStory = (key: string, name: string, count: number, matches: (s: typeof lead) => boolean) =>
    point(key, name, count, new Set(effectiveStories.filter(matches).map(s => s.storyKey)));

  for (const aiEv of aiEventsRes.rows.slice(0, 4)) {
    const eid = addEv({
      scopeId,
      moduleId: "industry_events",
      groupLabel: `AI发布 · ${aiEv.vendor_slug}`,
      title: aiEv.title,
      excerpt: (aiEv.summary_zh || aiEv.title).slice(0, 320),
      sourceLabel: `已发布 AI 情报 (${aiEv.vendor_slug})`,
      platform: "web",
      publishedAt: aiEv.published_date,
      url: aiEv.primary_url,
      documentId: aiEv.id,
      reason: "平台已公开发布的 AI 官方事件台账",
    });
    eventEvidenceIds.push(eid);
  }

  const sectionsById = new Map<string, ReportSectionData>();

  sectionsById.set("scope_overview", {
    id: "scope_overview",
    moduleId: "scope_overview",
    title: "研究范围与本期概况",
    description: "窗口覆盖、参与来源数量与去重事件统计",
    scopeId,
    state: effectiveStories.length > 0 ? "ready" : "insufficient_data",
    stateMessage: effectiveStories.length > 0 ? `本期共汇总 ${effectiveStories.length} 个去重事件，覆盖 ${sourceIds.size} 个参与来源。` : "当前窗口内暂无已入库资讯事件。",
    engineSource: "StoryInsights",
    unit: "事件",
    denominatorLabel: "窗口内去重事件",
    sampleCount: effectiveStories.length,
    metrics: [
      { id: "M_EVENTS", label: "去重事件", value: effectiveStories.length, formatted: fmtInt(effectiveStories.length), unit: "件" },
      { id: "M_SOURCES", label: "参与来源", value: sourceIds.size, formatted: fmtInt(sourceIds.size), unit: "个" },
      { id: "M_TEXT_COV", label: "文本有效覆盖率", value: insights.quality.textCoveragePct, formatted: `${insights.quality.textCoveragePct.toFixed(1)}%`, unit: "" },
      ...(supplementary ? [{ id: "M_AI_EVENTS", label: "附录中的 AI 发布动态", value: aiEventsRes.rows.length, formatted: fmtInt(aiEventsRes.rows.length), unit: "项" }] : []),
    ],
    charts: [],
    evidenceIds: eventEvidenceIds.slice(0, 4),
    method: "按标准化标题与链接合并同一事件。参与来源按来源编号去重，转载可能来自同一原稿。",
    warnings: effectiveStories.length < 5 ? ["当前窗口内资讯事件偏少，趋势与主题区分度有限。"] : [],
    pinned: true,
  });

  sectionsById.set("industry_events", {
    id: "industry_events",
    moduleId: "industry_events",
    title: req.feedSelection?.channelScope === "social" ? "社媒重点讨论" : "重点行业事件与动态",
    description: view === "latest" ? "按精选列表顺序保留" : "按事件热度和列表的来源排序保留",
    scopeId,
    state: effectiveStories.length > 0 ? "ready" : "insufficient_data",
    stateMessage: effectiveStories.length > 0 ? `已筛选前 ${Math.min(12, effectiveStories.length)} 个事件的原稿。` : "当前窗口无重点事件。",
    engineSource: "StoryFeed",
    unit: "事件",
    denominatorLabel: "窗口内去重事件",
    sampleCount: effectiveStories.length,
    metrics: [
      ...(lead ? [{
        id: "M_LEAD_EVENT", label: "本期首条事件", value: lead.representative.title, formatted: lead.representative.sourceLabel, unit: "",
        denominator: `列表中 ${effectiveStories.length} 个事件之一`,
        evidenceIds: leadIds, population: savedPoint(version, "lead", "同组原稿", 1 + lead.relatedCount, leadIds),
        observation: {
          labelEn: "First event in scope",
          zh: `「${lead.representative.title.slice(0, 108)}」` + (lead.sourceCount >= 2
            ? `有 ${lead.sourceCount} 个来源跟进。多处发布可能沿用相同原稿。`
            : `仅见 ${lead.representative.sourceLabel} 这一处来源，先作为个案核查。`),
          en: `“${lead.representative.title.slice(0, 108)}” appears in ${lead.sourceCount} source(s). Coverage may include syndication.`,
          checkZh: lead.sourceCount >= 2 ? "对照发布日期与最初出处，区分独立进展和转载，再判断是否影响你的业务。" :
            "核对原稿日期和适用地区，并查找当事方公告或其他独立来源。",
          checkEn: "Check the first publication date, affected markets and primary announcement before acting.",
        },
      }] : []),
      { id: "M_TOP_HEAT", label: "最高事件热度", value: maxHeat, formatted: maxHeat.toFixed(1), unit: "",
        note: view === "digest" ? "仅计当期 24 小时内的来源贡献" : "最近 48 小时内的来源贡献，按时间衰减",
        evidenceIds: effectiveStories.filter(s => s.heat48h === maxHeat).flatMap(s => eventIds.get(s.storyKey) ?? []) },
      { id: "M_MULTI_SRC", label: "多来源跟进事件", value: multiple.length, formatted: fmtInt(multiple.length), unit: "件",
        evidenceIds: multiple.flatMap(s => eventIds.get(s.storyKey) ?? []) },
    ],
    charts: [
      {
        id: "C_EVENTS_TABLE",
        title: "本期重点事件清单",
        kind: "table",
        unit: "事件",
        xLabels: [],
        series: [],
        table: {
          columns: ["事件标题", "代表来源", "等级", "跟进来源数", "发布时间 (UTC)"],
          rows: effectiveStories.slice(0, 12).map((st) => [
            st.representative.title.slice(0, 72),
            st.representative.sourceLabel,
            st.representative.tier,
            st.sourceCount,
            st.representative.publishedAt?.slice(0, 16).replace("T", " ") ?? "—",
          ]),
        },
        pointEvidence: effectiveStories.slice(0, 12).map(st => savedPoint(version, "story:" + st.storyKey,
          st.representative.title, 1, [eventIds.get(st.storyKey)!])),
        evidenceIds: eventEvidenceIds.slice(0, 12),
      },
    ],
    evidenceIds: eventEvidenceIds,
    method: "跟进数量按来源主体去重。事件热度是来源等级与时间衰减的加权值，不能推断销量或赞同率。",
    warnings: [],
  });

  const hotItems = insights.hotKeywords.items;
  const risingItems = insights.risingTerms.mode==="rising" ? insights.risingTerms.items : [];
  const split=Date.parse(insights.risingTerms.splitAt);
  const termHalf=(term:string,second:boolean)=>new Set([...keywordStoryKeys.get(term)??[]].filter(key=>{
    const ts=win.metaByStoryKey.get(key)?.eventTimeMs;
    return ts!==undefined && (second ? ts>=split : ts<split);
  }));
  const topicItems = insights.topics.items;
  sectionsById.set("industry_topics", {
    id: "industry_topics",
    moduleId: "industry_topics",
    title: "资讯主题与热词升温",
    description: "本期高频关键词、前后窗口升温词与主题聚簇",
    scopeId,
    state: hotItems.length >= 2 ? "ready" : "insufficient_data",
    stateMessage: hotItems.length >= 2 ? `识别出 ${hotItems.length} 个高频热词、${risingItems.length} 个升温词与 ${topicItems.length} 个主题簇。` : "有效文本词频不足以形成稳定主题分布。",
    engineSource: "StoryInsights (NMF + DF)",
    unit: "事件数",
    denominatorLabel: "含有效文本去重事件",
    sampleCount: effectiveStories.length,
    metrics: [
      { id: "M_HOT_TOP", label: "首要热词", value: hotItems[0]?.displayTerm ?? "—", formatted: hotItems[0]?.displayTerm ?? "—", unit: hotItems[0] ? `(${hotItems[0].eventCount}件)` : "" },
      { id: "M_RISING_CNT", label: "达到升温门槛的词", value: risingItems.length, formatted: fmtInt(risingItems.length), unit: "个" },
      { id: "M_TOPICS_CNT", label: "识别主题数", value: topicItems.length, formatted: fmtInt(topicItems.length), unit: "个" },
    ],
    charts: [
      ...(hotItems.length
        ? [
            {
              id: "C_HOT_KW",
              title: "本期资讯高频关键词（去重事件提及数）",
              kind: "horizontal_bar" as const,
              unit: "件",
              denominator: `有效文本事件 N=${insights.quality.textReadyCount}`,
              pointEvidence: hotItems.map(h => point("term:" + h.term, h.displayTerm, h.eventCount, keywordStoryKeys.get(h.term))),
              xLabels: hotItems.map((h) => h.displayTerm),
              series: [{ name: "提及事件数", data: hotItems.map((h) => h.eventCount), color: "#0f766e" }],
              evidenceIds: eventEvidenceIds.slice(0, 6),
            },
          ]
        : []),
      ...(risingItems.length ? [{
        id:"C_RISING_KW",title:"升温词在两个时段的提及事件数",kind:"bar" as const,unit:"件",
        denominator:`前半段 ${insights.risingTerms.previousWindowCount} 个事件，后半段 ${insights.risingTerms.currentWindowCount} 个事件。分界 ${insights.risingTerms.splitAt}。`,
        xLabels:risingItems.map(item=>item.displayTerm),
        series:[false,true].map(second=>({
          name:second?"后半段":"前半段",color:second?"#0f766e":"#64748b",
          data:risingItems.map(item=>second?item.currentCount:item.previousCount),
          pointEvidence:risingItems.map(item=>point("term:"+(second?"recent:":"earlier:")+item.term,
            item.displayTerm+(second?" · 后半段":" · 前半段"),second?item.currentCount:item.previousCount,termHalf(item.term,second))),
        })),
      }] : []),
      ...(topicItems.length
        ? [
            {
              id: "C_TOPICS_TBL",
              title: "主题聚簇概览",
              pointEvidence: topicItems.map(t => point("topic:" + t.topicId, t.label, t.docCount, topicStoryKeys.get(t.topicId))),
              kind: "table" as const,
              unit: "事件",
              xLabels: [],
              series: [],
              table: {
                columns: ["主题标签", "事件数", "占比", "代表事件"],
                rows: topicItems.map((tp) => [
                  tp.label,
                  tp.docCount,
                  `${tp.sharePct.toFixed(1)}%`,
                  (tp.sampleTitles[0] ?? tp.keywords.join(", ")).slice(0, 60),
                ]),
              },
            },
          ]
        : []),
    ],
    evidenceIds: eventEvidenceIds.slice(0, 8),
    method: "每个事件按词干去重计次。升温词按后半段与前半段的事件提及率差筛选，图中保留两段各自的事件数。",
    warnings: risingItems.length === 0 ? [insights.risingTerms.comparabilityNote] : [],
  });

  const trendBuckets = insights.activityTrend.buckets;
  const compSources = insights.composition.bySource;
  sectionsById.set("industry_trend", {
    id: "industry_trend",
    moduleId: "industry_trend",
    title: "资讯发布趋势与来源构成",
    description: "分时段事件发布节奏与独立来源分布",
    scopeId,
    state: trendBuckets.some((b) => b.count > 0) ? "ready" : "insufficient_data",
    stateMessage: insights.activityTrend.summaryText,
    engineSource: "StoryInsights",
    unit: "事件",
    denominatorLabel: "窗口内去重事件",
    sampleCount: effectiveStories.length,
    metrics: [
      { id: "M_BUCKETS", label: "活跃时段数", value: trendBuckets.filter((b) => b.count > 0).length, formatted: fmtInt(trendBuckets.filter((b) => b.count > 0).length), unit: "段" },
      { id: "M_TOP_SRC", label: "最活跃来源", value: compSources[0]?.label ?? "—", formatted: compSources[0]?.label ?? "—", unit: compSources[0] ? `(${compSources[0].count}件)` : "" },
    ],
    charts: [
      ...(trendBuckets.length
        ? [
            {
              id: "C_NEWS_TREND",
              title: `资讯事件发布趋势（粒度：${insights.activityTrend.bucketGranularity}）`,
              kind: "line" as const,
              unit: "事件",
              xLabels: trendBuckets.map((b) => b.bucket),
              pointEvidence: trendBuckets.map(b => byStory("bucket:" + b.from, b.bucket, b.count,
                s => s.updatedAt >= b.from && s.updatedAt < b.to)),
              series: [{ name: "去重事件数", data: trendBuckets.map((b) => b.count), color: "#0f766e" }],
            },
          ]
        : []),
      ...(compSources.length
        ? [
            {
              id: "C_SRC_COMP",
              title: "代表稿来源分布",
              kind: "horizontal_bar" as const,
              unit: "事件",
              xLabels: compSources.map((s) => s.label),
              pointEvidence: compSources.map(source => byStory("source:" + source.key, source.label, source.count,
                s => source.isOther ? !compSources.some(c => c.key === s.representative.sourceId) : s.representative.sourceId === source.key)),
              series: [{ name: "事件数", data: compSources.map((s) => s.count), color: "#2563eb" }],
            },
          ]
        : []),
    ],
    evidenceIds: eventEvidenceIds.slice(0, 4),
    method: "每个事件按最后一条更新的发布时间或首次收录时间计入一个 UTC 时段。",
    warnings: [],
  });

  return {
    scopes: [scope],
    sectionsById,
    evidence,
    dataVersion: scope.dataVersion,
  };
}

// ---------------- 2. Explore P01–P12 Adapter (F02/F06/F07 Commerce & Social) ----------------

function findMetric(panel: ExplorePanelResult | undefined, id: string): ExploreMetricResult | undefined {
  return panel?.metrics.find((m) => m.metric_id === id);
}

export type ExploreScopeMetadata = {
  projectId?: string | null;
  archiveRefId?: string | null;
  sourceIds?: string[];
  batchIds?: string[];
  requestedWindow?: ReportWindow;
  researchAccess?: ReportScopeSummary["researchAccess"];
};

export function reportScopeForStudy(explore:ExploreAnalyzeResponse,scopeId:string,extraScopeMeta?:ExploreScopeMetadata):ReportScopeSummary{
  const sp=explore.sourceProfile;
  return {
    id: scopeId,
    sourceKind: sp.sourceMode === "archive" || sp.coverage?.archive === "used" ? "archive" : sp.sourceMode === "project_content" ? "project" : "pg_content",
    sourceLabel: sp.sourceLabel,
    query: explore.query || "全范围",
    range: sp.timeRange,
    requestedWindow: extraScopeMeta?.requestedWindow,
    dataVersion: explore.dataVersion,
    matchedCount: sp.rawDocuments,
    matchedUnit: sp.sourceMode === "archive" ? "讨论串" : sp.sampleUnit === "article_event" ? "资讯文章" : "记录",
    matchedStatus: sp.isSampled ? "truncated" : sp.coverage?.countIsLowerBound ? "candidate" : "exact",
    analyzedCount: sp.analyzedDocuments,
    analyzedUnit: sp.sampleUnit === "article_event" ? "去重资讯事件" : "核心有效样本",
    samplingNote: sp.coverage
      ? `截止 ${sp.coverage.cutoff}，归档读取 ${sp.coverage.archiveRetrieved} 条，站内读取 ${sp.coverage.onlineRetrieved} 条，按身份合并 ${sp.coverage.duplicateIdentities} 条重复记录。实际用于分析 ${sp.analyzedDocuments} 条。覆盖以可用样本为准。`
      : sp.isSampled
      ? `命中超出本次明细上限（${sp.sampleCap.toLocaleString()}）。${sp.engine === "duckdb_potion_worker" ? "归档按日分层抽样" : "站内按近期发表取样"}，有效样本 ${sp.analyzedDocuments.toLocaleString()} 条。`
      : `检索读取 ${sp.rawDocuments.toLocaleString()} 条候选记录，按本次相关性与样本规则准入 ${sp.analyzedDocuments.toLocaleString()} 条核心有效样本。候选与核心数量之差不等于重复移除量。`,
    engineLabel: sp.engineLabel,
    projectId: extraScopeMeta?.projectId ?? null,
    archiveRefId: extraScopeMeta?.archiveRefId ?? null,
    sourceIds: extraScopeMeta?.sourceIds,
    batchIds: extraScopeMeta?.batchIds,
    studyId: explore.studyId,
    researchAccess: extraScopeMeta?.researchAccess,
  };
}

export async function adaptExploreAnalysis(
  explore: ExploreAnalyzeResponse,
  actor: Actor,
  archiveRuntime: ArchiveRuntimeFacade | undefined,
  extraScopeMeta?:ExploreScopeMetadata,
  scopeId = "S1",
  comparisonRefs: Array<{id:string; title:string; summary:string; total:number}> = [],
): Promise<AdaptedAnalysisBundle> {
  if (explore.platformStudies) {
    const inputs=explore.platformStudies;
    const question=explore.retrieval?.purpose || inputs.find(p=>p.study?.retrieval?.purpose)?.study?.retrieval?.purpose;
    const comparisons=synthesizeSources(inputs,question,explore.sourceOverlap);
    // Resolve the exact members of the displayed cross-source groups even if
    // these groups are below the source's own chapter preview cutoff.
    const bundles = await Promise.all(inputs.flatMap(({ study,platform }, index) => study
      ? [adaptExploreAnalysis(study, actor, archiveRuntime, extraScopeMeta, `S${index + 1}`,
          comparisons.flatMap(c=>c.signals.flatMap(s=>s.platform===platform && s.studyId===study.studyId && s.evidenceId
            ? [{id:s.evidenceId,title:c.title,summary:s.summary,total:s.support}] : [])))]
      : []));
    const sectionsById = new Map<string, ReportSectionData>();
    const evidence: ReportEvidenceItem[] = [];
    for (const bundle of bundles) {
      const scope = bundle.scopes[0];
      scope.rootStudyId = explore.studyId;
      const source = explore.platformStudies[Number(scope.id.slice(1))-1]?.study;
      const sentimentTarget = source?.panels.flatMap(p=>p.metrics).find(m=>m.metric_id==="SL09")?.data.target;
      for (const section of bundle.sectionsById.values()) {
        // Preserve coverage of empty sources once. Their placeholder metrics
        // must not own another platform's calculation method or headline.
        const empty = scope.analyzedCount === 0;
        const census = section.denominatorLabel === "归档主检索全量命中";
        if (empty && !census && section.id !== "scope_overview") continue;
        const metrics = (empty && !census ? [] : section.metrics).map((metric) => ({ ...metric, id: `${scope.id}-${metric.id}` }));
        const charts = (empty && !census ? [] : section.charts).map((chart) => ({ ...chart, id: `${scope.id}-${chart.id}` }));
        const group = {
          scopeId: scope.id, sourceLabel: scope.sourceLabel, state:section.state,
          method:section.method,engineLabel:scope.engineLabel,sampleUnit:source?.sourceProfile.sampleUnit,
          target:section.id==="sentiment_reputation" ? String(sentimentTarget??"unknown") : undefined,
          stateMessage: [section.stateMessage, section.method].filter(Boolean).join(" "),
          sampleCount: section.sampleCount, denominatorLabel: section.denominatorLabel,
          metricIds: metrics.map(({ id }) => id), chartIds: charts.map(({ id }) => id), evidenceIds: section.evidenceIds,
        };
        const existing = sectionsById.get(section.id);
        if (!existing) {
          sectionsById.set(section.id, {
            ...section, warnings: section.warnings.map(w=>scope.sourceLabel+" · "+w),
            stateMessage: "各来源分别计算。", unit: "", method:"按来源独立计算，详见各组口径。",
            denominatorLabel: "各来源独立计算", sampleCount: 0, metrics, charts, scopeBreakdown: [group],
          });
          continue;
        }
        if (section.state === "ready" || (section.state === "exploratory" && existing.state !== "ready")) existing.state = section.state;
        existing.metrics.push(...metrics);
        existing.charts.push(...charts);
        existing.evidenceIds = [...new Set([...existing.evidenceIds, ...section.evidenceIds])];
        existing.warnings = [...new Set([...existing.warnings, ...section.warnings.map(w=>scope.sourceLabel+" · "+w)])];
        existing.scopeBreakdown!.push(group);
      }
      evidence.push(...bundle.evidence);
    }
    const missing=explore.platformStudies.filter(p=>!p.study).map(p=>p.platform+" · "+(p.reason||"本次分析未完成"));
    for(const section of sectionsById.values()) {
      const groups=section.scopeBreakdown??[];
      const states=new Set(groups.map(g=>g.state));
      if(groups.length>1) {
        if(section.id==="sentiment_reputation" && new Set(groups.map(g=>g.target)).size>1) {
          section.title="各来源评价与讨论情绪";
          section.description="各来源的评价对象和分母不同，不能直接比较负面比例。";
        }
        if(section.id==="discussion_trend") section.description="分来源核查每日变化。归档主检索命中与入选样本分布分别计算。";
        section.engineSource=[...new Set(groups.map(g=>g.engineLabel).filter(Boolean))].join(" / ");
      }
      if(states.size>1 && section.state==="ready") section.state="exploratory";
      if(missing.length) {
        section.warnings.push(...missing);
        section.stateMessage+=" 部分来源不可用，未按零计入。";
      }
    }
    const overview=sectionsById.get("scope_overview");
    if(overview && inputs.length>1) {
      overview.sourceChecks=comparisons.map(check=>({
        text:sourceCheckText(check),
        proofs:check.signals.flatMap(({platform,studyId,evidenceId,summary,support})=>{
          if(!evidenceId) return [];
          const scopeId="S"+(inputs.findIndex(p=>p.platform===platform && p.study?.studyId===studyId)+1);
          const ids=evidence.filter(e=>e.scopeId===scopeId && e.uses?.some(u=>u.moduleId==="scope_overview" && u.evidenceId===evidenceId)).map(e=>e.id);
          return ids.length ? [{summary,evidenceId,ids,total:support}] : [];
        }),
        expected:check.signals.filter(s=>s.evidenceId).length,
      }));
    }
    return { scopes: bundles.flatMap((bundle) => bundle.scopes), sectionsById, evidence, accounts:bundles.flatMap(bundle=>bundle.accounts??[]),
      dataVersion: explore.dataVersion, studyId: explore.studyId };
  }
  const sp = explore.sourceProfile;
  const panelById = new Map<string, ExplorePanelResult>(explore.panels.map((p) => [p.panel_id, p]));

  const scope = reportScopeForStudy(explore,scopeId,extraScopeMeta);

  // Harvest durable representative evidence from Explore panels while study cache is live!
  const evidence: ReportEvidenceItem[] = [];
  const storedByDocument = new Map<string, ReportEvidenceItem>();
  const evidenceByModule = new Map<string, string[]>();
  const savedEvidenceByRef = new Map<string, string[]>();
  const pages = new Map<string, ReturnType<ArchiveRuntimeFacade["resolveEvidence"]>>();
  const missingRefs = new Set<string>();
  const pointsFor = (moduleId: string, rows: Record<string, unknown>[], label: (row: Record<string, unknown>, index: number) => string) => rows.map((row, index) => {
    const ref = row.evidence_ref as { id?: string; member_count?: number } | undefined;
    const docs=row.documents ?? row.co_documents ?? row.df;
    if (row.documents===null || (typeof docs==='number' && docs!==ref?.member_count)) return null;
    return ref?.id && typeof ref.member_count === 'number' && ref.member_count > 0 ? { studyId: explore.studyId, evidenceId: ref.id, label: label(row, index),
      total: ref.member_count, savedEvidenceIds: savedEvidenceByRef.get(`${moduleId}:${ref.id}`) ?? [] } : null;
  });

  const pullEvidenceRef = async (moduleId: string, refId: string, reason: string, groupLabel?: string, maxTake = 4, expected?:number) => {
    if (!archiveRuntime) return;
    try {
      const page = pages.get(refId) ?? archiveRuntime.resolveEvidence(actor, {
        studyId: explore.studyId, evidenceId: refId, offset: 0, limit: 6,
      });
      pages.set(refId, page);
      const res = await page;
      if(expected!==undefined && (res.total!==expected || res.id!==refId)) {
        missingRefs.add(moduleId);
        return;
      }
      // Store after the batch resolves. Completion order must not change E-numbers.
      return () => {
        const modList = evidenceByModule.get(moduleId) ?? [];
        const refList: string[] = [];
        let taken = 0;
        for (const item of res.items) {
          if (taken >= maxTake) break;
          const key = String(item.document_id);
          if (refList.includes(storedByDocument.get(key)?.id ?? "")) continue;
          const use = evidenceUse(item, moduleId, refId, reason, groupLabel);
          const existing = storedByDocument.get(key);
          if (existing) {
            if (!modList.includes(existing.id)) modList.push(existing.id);
            if (!existing.uses?.some((u) => u.moduleId === moduleId && u.evidenceId === refId && u.reason === reason && u.label === groupLabel)) {
              existing.uses?.push(use);
            }
            refList.push(existing.id);
            taken++;
            continue;
          }
          const id = scopeId === "S1" ? `E-${String(evidence.length + 1).padStart(2, "0")}`
            : `${scopeId}-E-${String(evidence.length + 1).padStart(2, "0")}`;
          const resolvedUrl = exploreEvidenceUrl(item);
          const urlReason = resolvedUrl
            ? undefined
            : item.source_type === "reddit_archive"
              ? "归档缺少可核验的原帖链接或 Reddit 编号"
              : "上游来源未提供原文链接";
          const entry: ReportEvidenceItem = {
            uses: [use],
            id,
            scopeId,
            moduleId,
            groupLabel: groupLabel ?? item.group,
            title: item.title ?? "",
            excerpt: contextualEvidenceText(item),
            sourceLabel: sp.sourceMode === "archive" ? "Reddit 历史讨论归档" : item.source_type || sp.sourceLabel,
            platform: item.source_type === "reddit_archive" ? "reddit" : item.source_type || "unknown",
            community: item.group ?? null,
            author: item.author_key ?? null,
            publishedAt: typeof item.created_utc === "number" ? new Date(item.created_utc * 1000).toISOString() : null,
            url: resolvedUrl,
            urlReason,
            documentId: item.document_id,
            threadId: item.thread_id ?? null,
            engagement: item.engagement_channels,
            reason,
          };
          evidence.push(entry);
          modList.push(id);
          storedByDocument.set(key, entry);
          refList.push(id);
          taken++;
        }
        evidenceByModule.set(moduleId, modList);
        const key = `${moduleId}:${refId}`;
        savedEvidenceByRef.set(key, [...new Set([...(savedEvidenceByRef.get(key) ?? []), ...refList])]);
      };
    } catch {
      missingRefs.add(moduleId);
    }
  };

  // Extract evidence_ref IDs across key panels in parallel (bounded)
  const p01 = panelById.get("P01");
  const p02 = panelById.get("P02");
  const p03 = panelById.get("P03");
  const p04 = panelById.get("P04");
  const p05 = panelById.get("P05");
  const p06 = panelById.get("P06");
  const p07 = panelById.get("P07");
  const p08 = panelById.get("P08");
  const p09 = panelById.get("P09");
  const p10 = panelById.get("P10");
  const p11 = panelById.get("P11");
  const p12 = panelById.get("P12");
  const p13 = panelById.get("P13");
  const p14 = panelById.get("P14");

  const refJobs: Array<() => Promise<(() => void) | undefined>> = [];
  for (const ref of comparisonRefs) {
    refJobs.push(()=>pullEvidenceRef("scope_overview",ref.id,ref.title,ref.summary,2,ref.total));
  }
  const queueRef = (moduleId: string, obj: unknown, reason: string, groupLabel?: string, maxTake = 3) => {
    if (sp.sampleUnit==="article_event" && !newsExploreModules.has(moduleId)) return;
    const ref = (obj as { evidence_ref?: { id?: string; member_count?: number } } | undefined)?.evidence_ref;
    if (ref?.member_count === 0) return;
    const refId = ref?.id;
    if (refId) refJobs.push(() => pullEvidenceRef(moduleId, refId, reason, groupLabel, maxTake));
  };
  const breakdowns = prepareBreakdowns(explore);
  for (const row of breakdowns.readings) {
    queueRef(row.section, row, row.label, row.label, 2);
    for (const supporting of row.supporting ?? []) queueRef(row.section, supporting, supporting.label, supporting.label, 1);
  }
  for (const table of breakdowns.tables) {
    for (const row of table.items.slice(0, 12)) queueRef(table.section, row, table.title, row.label, 1);
  }
  queueRef("active_demand", findMetric(p10, "PR02")?.data, "主动需求原文", "主动需求", 2);
  if (explore.semanticContext?.relatedEvidence) {
    queueRef("scope_overview", { evidence_ref: explore.semanticContext.relatedEvidence },
      "本条原文支持关联研究线索，核心指标继续按各自分母计算", "关联资料", 3);
  }

  const sentLabelZh: Record<string, string> = {
    positive: "正向评价",
    negative: "负向评价",
    neutral: "中性/客观",
    non_opinion: "客观信息型",
    mixed: "正负混合",
    unclassified: "未判情感",
    unknown: "待判定",
  };
  const formatTopicLabel = (tr: Record<string, unknown>, idx: number): string => {
    if (tr.naming && typeof tr.name==="string" && tr.name.trim())return tr.name.trim();
    if (typeof tr.label === "string" && tr.label.trim() && !/^[a-f0-9]{16,}:topic:/i.test(tr.label.trim())) {
      return tr.label.trim().slice(0, 32);
    }
    const rawTerms = Array.isArray(tr.top_terms)
      ? tr.top_terms
      : Array.isArray(tr.keywords)
        ? tr.keywords
        : Array.isArray(tr.terms)
          ? tr.terms
          : [];
    const termStr = rawTerms
      .map((item) => (typeof item === "string" ? item : typeof (item as { term?: unknown })?.term === "string" ? String((item as { term: string }).term) : ""))
      .filter(Boolean)
      .slice(0, 3)
      .join(" / ");
    return termStr ? `话题 ${idx + 1}：${termStr}`.slice(0, 32) : `讨论话题 ${idx + 1}`;
  };

  const sortTopicsDesc = (rows: Record<string, unknown>[]) =>
    [...rows].sort((a, b) => {
      const diff = asNum(b.documents ?? b.size ?? b.count) - asNum(a.documents ?? a.size ?? a.count);
      if (diff !== 0) return diff;
      return String(a.topic_id ?? a.topic_label ?? "").localeCompare(String(b.topic_id ?? b.topic_label ?? ""));
    });

  // P05 topics (sorted descending by document volume so top topics always lead evidence & KPI)
  const sortedP05Topics = sortTopicsDesc(asArray(findMetric(p05, "SR08")?.data.topics));
  for (const [idx, row] of sortedP05Topics.slice(0, 4).entries()) {
    const label = formatTopicLabel(row, idx);
    queueRef("topic_clusters", row, `主题代表讨论（${label}）`, label, 2);
  }
  // P01 peak day evidence
  const sl01Days = asArray(findMetric(p01, "SL01")?.data.days ?? findMetric(p01, "SL01")?.data.series);
  const timeline = findMetric(p01,"SL01")?.data;
  const ledger=timeline?.archive as Record<string,unknown> | undefined;
  const census=timeline?.basis==="archive_matches" && Array.isArray(ledger?.days);
  const coverageTimeline=observationTimeline(new Map([["SL01",timeline??{}]]));
  const completeDate=(day:Record<string,unknown>)=>coverageTimeline.calendar.has(String(day.period??day.date));
  const eligiblePeak=(day:Record<string,unknown>)=>!coverageTimeline.calendar.size || completeDate(day);
  const peakDayRow = census ? undefined : [...sl01Days].filter(d=>eligiblePeak(d) && asNum(d.count??d.documents)>0)
    .sort((a, b) => asNum(b.count ?? b.documents) - asNum(a.count ?? a.documents))[0];
  if (peakDayRow) {
    const dayStr = String(peakDayRow.period ?? peakDayRow.day ?? peakDayRow.date ?? "");
    queueRef("discussion_trend", peakDayRow, `讨论峰值日代表讨论（${dayStr}）`, dayStr, 2);
  }
  // P04 top lexical terms evidence
  const sr04 = findMetric(p04, "SR04");
  const terms = rankedTerms(asArray(sr04?.data.terms ?? sr04?.data.top_terms)).slice(0,15);
  for (const row of terms.slice(0, 3)) {
    const termStr = String(row.term ?? row.word ?? "");
    queueRef("lexical_features", row, `高频特征词代表讨论（${termStr}）`, termStr, 2);
  }
  const sr24 = findMetric(p06,"SR24");
  const compare = (coverage:"complete"|"partial")=>topicContributions(
    asArray(sr24?.data.day_totals),asArray(sr24?.data.cells),asArray(sr24?.data.topics),coverage);
  const completeChanges=compare("complete");
  const changes=(completeChanges.length?completeChanges:compare("partial")).filter(r=>r.delta!==0);
  const contributions=changes.slice(0,12).map(row=>{
    const id=row.delta>0?row.currentId:row.previousId;
    return {...row, evidence_ref:id?{id,member_count:row.delta>0?row.after:row.before}:undefined};
  });
  for(const row of contributions.slice(0,3)){
    queueRef("temporal_rhythm",row,"按主题核对相邻两日样本变化",row.name,1);
  }
  const sr25=findMetric(p06,"SR25");
  for(const row of asArray(sr25?.data.hour_totals).slice(0,2))queueRef("temporal_rhythm",row,"主题活跃时段",String(row.hour)+"h UTC",1);
  // P07 anomalies
  const sl04 = findMetric(p07, "SL04");
  const sl15 = findMetric(p07, "SL15");
  const sl30 = findMetric(p08, "SL30");
  const censusAlerts=sl04?.data.basis==="archive_matches";
  const observed=observedAlerts(asArray(sl04?.data.days),sl04?.data);
  const alertDays=observed.days;
  const byDay=!!alertDays.length || typeof sl04?.data.eligible_days==="number";
  const evaluated=(row:Record<string,unknown>)=>Number.isFinite(row.z);
  const eligible=alertDays.length?observed.eligible:asNum(sl04?.data.eligible_days);
  const allAlerts=byDay ? alertDays.length ? observed.anomalies :
    eligible>0 ? asArray(sl04?.data.anomalies) : [] :
    asArray(sl15?.data.events ?? sl30?.data.events ?? sl04?.data.anomalies);
  for (const row of censusAlerts?[]:allAlerts.slice(0,2)) {
    if(evaluated(row))queueRef("anomaly_events",{evidence_ref:row.history_evidence},"滚动历史基线原文",String(row.date),1);
    const windowLabel = String(row.date ?? row.start_day ?? (row.start && row.end && row.end !== row.start ? `${String(row.start)} ~ ${String(row.end)}` : row.start ?? ""));
    queueRef("anomaly_events", row, `异常波动窗口代表讨论`, windowLabel, 2);
  }
  // P09 sentiment: prioritize negative & positive polarities first so core opinions always have evidence
  const sentPriority: Record<string, number> = { negative: 0, positive: 1, mixed: 2, neutral: 3, non_opinion: 4, unclassified: 5, unknown: 6 };
  const sortedSentRows = [...asArray(findMetric(p09, "SL07")?.data.labels ?? findMetric(p09, "SL07")?.data.distribution)]
    .sort((a, b) => (sentPriority[String(a.label ?? "")] ?? 9) - (sentPriority[String(b.label ?? "")] ?? 9));
  for (const row of sortedSentRows.filter(r => asNum(r.documents ?? r.count) > 0).slice(0, 4)) {
    const rawKey = String(row.label ?? "");
    const label = sentLabelZh[rawKey] ?? rawKey;
    queueRef("sentiment_reputation", row, `情感态度代表讨论（${label}）`, label, 2);
  }
  // P10 active demand (cover all PR02 demand states, falling back to OD03/OD04)
  const p10DemandStates = asArray(
    findMetric(p10, "PR02")?.data.states ?? findMetric(p10, "OD03")?.data.states ?? findMetric(p10, "OD04")?.data.states,
  );
  for (const row of p10DemandStates.slice(0, 7)) {
    const stateLabel = String(row.state ?? row.label ?? "");
    queueRef("active_demand", row, `主动需求诉求代表原文（${stateLabel}）`, stateLabel, 2);
  }
  // P11 pain points (sorted descending by volume)
  const issueData = findMetric(p11, "OD06")?.data;
  const allAttempts = asArray(issueData?.resolution_groups);
  // Keep counterexamples beside the corresponding attempts, even when the report is condensed.
  const attempts = [...allAttempts].sort((a,b)=> {
    const rank = (row:typeof a)=>allAttempts.findIndex(r=>r.issue===row.issue && r.method===row.method);
    return rank(a)-rank(b);
  }).slice(0, 12);
  for (const row of attempts) {
    const {label}=resolutionGroup(row);
    queueRef('pain_points',row,'咨询与尝试原文（'+label+'）',label,2);
  }
  const ruleGroups = asArray(issueData?.issue_groups);
  const ruleBased = ruleGroups.length > 0 || (issueData?.diagnostics as { method?: string } | undefined)?.method === 'product_issue_rules';
  const sortedOd06 = [...(ruleGroups.length ? ruleGroups : asArray(issueData?.clusters))]
    .sort((a, b) => asNum(b.documents ?? b.size ?? b.count) - asNum(a.documents ?? a.size ?? a.count));
  for (const row of sortedOd06.slice(0, 4)) {
    const clusterLabel = String(row.name ?? row.label ?? "");
    queueRef("pain_points", row, `产品痛点/未满足需求代表原文（${clusterLabel}）`, clusterLabel, 2);
  }
  const sortedOd05 = [...asArray(findMetric(p11, 'OD05')?.data.clusters)]
    .sort((a, b) => asNum(b.documents ?? b.size ?? b.count) - asNum(a.documents ?? a.size ?? a.count));
  for (const row of sortedOd05.slice(0, 3)) {
    queueRef('pain_points', row, '需求语义簇代表原文', String(row.name ?? row.label ?? ''), 2);
  }
  for (const row of asArray(findMetric(p11, 'OD30')?.data.contexts)) {
    queueRef('pain_points', row, '需求与痛点文档中的语境原文；同篇共现并非因果', String(row.context ?? ''), 1);
  }
  // P12 price / stages
  const allCohorts = asArray(findMetric(p12, 'MI24')?.data.cohorts);
  const priceOrder: Record<string, number> = {实付: 0, 标价: 1, 促销价: 2, 订阅: 3, 预算: 4};
  const cohorts = (allCohorts.some(row => row.publication_month)
    ? [...allCohorts].sort((a,b) =>
        (priceOrder[String(a.kind)] ?? 5) - (priceOrder[String(b.kind)] ?? 5) ||
        asNum(b.threads) - asNum(a.threads) || asNum(b.documents) - asNum(a.documents))
    : allCohorts).slice(0, reportAmountLimit);
  for (const cohort of cohorts) {
    const label = priceCohortLabel(cohort);
    queueRef('price_purchase', cohort, `明确报价原文（${label}）`, label, 1);
  }
  const distributions=cohorts.flatMap((cohort,index)=>{
    const buckets=asArray(cohort.buckets);
    const mentions=cohort.observations ?? cohort.mentions ?? cohort.n;
    if (buckets.length<2 || buckets.filter(b=>asNum(b.mentions)>0).length<2 ||
      buckets.some(b=>!Number.isInteger(b.mentions) || asNum(b.mentions)<0 || !Number.isFinite(b.lower) || !Number.isFinite(b.upper)) ||
      (typeof mentions==="number" && buckets.reduce((n,b)=>n+asNum(b.mentions),0)!==mentions)) return [];
    return [{index,label:priceCohortLabel(cohort),buckets}];
  });
  for(const group of distributions.slice(0,3)){
    for(const bucket of group.buckets.filter(b=>asNum(b.mentions)>0).slice(0,2)){
      queueRef("price_purchase",bucket,"组内金额分布",group.label,1);
    }
  }
  const ungrouped = asArray(findMetric(p12, "MI24")?.data.omitted_examples)
    .filter(row => typeof row.raw === "string" && row.raw.length <= 80).slice(0, 6);
  for (const quote of ungrouped) {
    queueRef("price_purchase", quote, "该金额的币种、用途或商品归属需核查，未纳入比价", String(quote.raw), 1);
  }
  queueRef("price_purchase", findMetric(p12, "PR24")?.data, "价格关注代表原文", "价格讨论", 3);
  for (const row of asArray(findMetric(p12, "MI28")?.data.stages).slice(0, 2)) {
    queueRef("price_purchase", row, `购买决策阶段代表原文（${String(row.stage ?? "")}）`, String(row.stage ?? ""), 2);
  }
  // P03 top group fallback evidence (sorted descending by volume)
  const sortedP03Groups = [...asArray(findMetric(p03, "SR01")?.data.groups)].sort(
    (a, b) => asNum(b.documents ?? b.count) - asNum(a.documents ?? a.count),
  );
  for (const row of sortedP03Groups.slice(0, 2)) {
    queueRef("community_audience", row, `高频社区代表讨论（${String(row.group ?? "")}）`, String(row.group ?? ""), 2);
  }
  // P13 brand competition evidence (MI05/MI14)
  for (const row of asArray(findMetric(p13, "MI05")?.data.brands).slice(0, 3)) {
    queueRef("brand_competition", row, `品牌讨论代表原文（${String(row.brand ?? "")}）`, String(row.brand ?? ""), 2);
  }
  for (const row of asArray(findMetric(p13, "MI14")?.data.pairs).slice(0, 3)) {
    const pairLbl = `${String(row.brand_a ?? "")} vs ${String(row.brand_b ?? "")}`;
    queueRef("brand_competition", row, `直接竞品对比代表原文（${pairLbl}）`, pairLbl, 2);
  }
  const linked = findMetric(p13, "MI14")?.data;
  const allModelLinks = asArray(linked?.model_links ?? linked?.model_pairs);
  const modelLinks = allModelLinks.slice(0, 10);
  for (const row of modelLinks) {
    const {label} = modelLink(row);
    queueRef("brand_competition", row, "型号关系原文（" + label + "）", label, 2);
  }
  // P14 attribute sentiment / matrix / scenarios / workarounds evidence (PR07/MI19/PR13/OD16)
  for (const row of asArray(findMetric(p14, "PR07")?.data.attributes).slice(0, 3)) {
    queueRef("brand_attribute_matrix", row, `属性负面口碑代表原文（${String(row.attribute ?? "")}）`, String(row.attribute ?? ""), 2);
  }
  for (const row of asArray(findMetric(p14, "MI19")?.data.cells)
    .filter(row=>Number.isFinite(row.net_sentiment)&&asNum(row.opinion_denominator)>0).slice(0, 3)) {
    const cellLbl = `${String(row.brand ?? "")} × ${String(row.attribute ?? "")}`;
    queueRef("brand_attribute_matrix", row, `品牌属性反馈代表原文（${cellLbl}）`, cellLbl, 2);
  }
  for (const row of asArray(findMetric(p14, "PR13")?.data.scenarios).slice(0, 3)) {
    if(asNum(row.demand_documents)>0)queueRef("scenario_workaround",{evidence_ref:row.demand_evidence_ref},"场景主动需求原文",String(row.scenario),1);
    queueRef("scenario_workaround", row, `使用场景需求代表原文（${String(row.scenario ?? "")}）`, String(row.scenario ?? ""), 2);
  }
  for (const row of asArray(findMetric(p14, "OD16")?.data.categories).slice(0, 2)) {
    queueRef("scenario_workaround", row, `用户变通方案代表原文（${String(row.category ?? "")}）`, String(row.category ?? ""), 2);
  }
  for (const metric of explore.semanticContext?.opportunityMetrics ?? []) {
    if (!['PR02', 'PR13', 'OD16'].includes(metric.metric_id)) continue;
    const rows = metric.metric_id === 'PR13' ? asArray(metric.data.scenarios) : metric.metric_id === 'OD16' ? asArray(metric.data.categories) : asArray(metric.data.states);
    for (const row of rows.slice(0, 3)) queueRef('scenario_workaround', row,
      '关联样本中的需求或变通线索；不计入核心口碑和声量', `关联资料 · ${String(row.scenario ?? row.category ?? '')}`, 2);
  }

  // Run evidence pulls in small batches of 4
  for (let i = 0; i < refJobs.length; i += 4) {
    const commits = await Promise.all(refJobs.slice(i, i + 4).map((fn) => fn()));
    for (const commit of commits) commit?.();
  }

  const sectionsById = new Map<string, ReportSectionData>();

  // Scope Overview (P01 + P02)
  const sl03 = findMetric(p01, "SL03");
  const sl26 = findMetric(p02, "SL26");
  const distinctAuthors = asNum(sl03?.data.distinct_authors ?? sl03?.data.authors);
  const distinctThreads = asNum(sl03?.data.distinct_threads ?? sl03?.data.threads);
  const identityOnly = sl26?.data.dedupe_mode==="identity";
  const sl26Before = asNum(sl26?.data.before);
  const sl26DupCount = asNum(sl26?.data.exact) + asNum(sl26?.data.near);
  const dupRatio = typeof sl26?.data.duplicate_rate === "number"
    ? sl26.data.duplicate_rate
    : typeof sl26?.data.template_rate === "number"
      ? sl26.data.template_rate
      : sl26Before > 0
        ? sl26DupCount / sl26Before
        : 0;
  const categoryScale = findMetric(p14, 'PR01');

  sectionsById.set("scope_overview", {
    id: "scope_overview",
    moduleId: "scope_overview",
    title: "研究范围与样本概况",
    description: "样本规模、去重质量、时间覆盖与引擎口径",
    scopeId,
    state: sp.analyzedDocuments > 0 ? "ready" : "insufficient_data",
    stateMessage: sp.analyzedDocuments > 0
      ? `本次读取候选 ${fmtInt(sp.rawDocuments)} 条，准入核心有效样本 ${fmtInt(sp.analyzedDocuments)} 条，覆盖 ${sp.timeRange.activeDays} 个活跃日。候选缩减不等于去重，活跃日期数不等于连续窗口长度。`
      : "当前检索条件下有效样本为 0，请调整检索词或扩大范围。",
    engineSource: sp.engineLabel,
    unit: "条",
    denominatorLabel: "有效去重样本",
    sampleCount: sp.analyzedDocuments,
    metrics: [
      { id: "M_RAW", label: "读取候选记录", value: sp.rawDocuments, formatted: fmtInt(sp.rawDocuments), unit: scope.matchedUnit },
      { id: "M_ANALYZED", label: "核心有效样本", value: sp.analyzedDocuments, formatted: fmtInt(sp.analyzedDocuments), unit: "条" },
      ...(['ready', 'exploratory'].includes(categoryScale?.state ?? '') ? [
        { id: 'M_ACTUAL_POSTS', label: '实际取得的帖子', value: asNum(categoryScale?.data.posts), formatted: fmtInt(asNum(categoryScale?.data.posts)), unit: '篇' },
        {
          id: 'M_ACTUAL_COMMENTS',
          label: '实际取得的评论',
          value: asNum(categoryScale?.data.comments),
          formatted: fmtInt(asNum(categoryScale?.data.comments)),
          unit: '条',
          note: asNum(categoryScale?.data.comments) === 0
            ? '当前样本未包含评论正文（未请求评论或所选来源仅含主帖）；区别于平台原帖报告的评论总数'
            : '实际纳入分析的评论记录数，区别于平台原帖报告的评论总数',
        },
      ] : []),
      ...(distinctThreads > 0 ? [{ id: "M_THREADS", label: "独立讨论串", value: distinctThreads, formatted: fmtInt(distinctThreads), unit: "串" }] : []),
      ...(distinctAuthors > 0 ? [{ id: "M_AUTHORS", label: "参与独立作者", value: distinctAuthors, formatted: fmtInt(distinctAuthors), unit: "人" }] : []),
      { id: "M_DUP", label: identityOnly?"内容重复估计（未按内容剔除）":"重复/模板占比", value: dupRatio, formatted: fmtPct(dupRatio), unit: "" },
    ],
    charts: [],
    evidenceIds: evidenceByModule.get("scope_overview") ?? [],
    method: `${sp.engineLabel}；${scope.samplingNote}`,
    warnings: [...(identityOnly?["按记录身份合并。内容相似度用于检查模板重复，不会缩小本次分析分母。"]:[]), ...sp.impactNotes],
    pinned: true,
  });

  // P01 Discussion Trend
  const sl01 = findMetric(p01, "SL01");
  const sl02 = findMetric(p01, "SL02");
  const archiveShare = sl02?.data.rate ?? sl02?.data.overall_share;
  const dayPoints = census ? asArray(ledger?.days) : sl01Days;
  const population = census ? asNum(ledger?.total) : sl01?.selected_documents ?? sp.analyzedDocuments;
  const dayCounts = dayPoints.map((day) => {
    const value = day.count ?? day.documents;
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  });
  const activeDays = dayCounts.filter((count) => count !== null && count > 0).length;
  const measuredCounts = dayCounts.filter((count,index): count is number => count !== null && eligiblePeak(dayPoints[index]));
  const peak = measuredCounts.length ? Math.max(...measuredCounts) : null;
  const peakDays = peak !== null && peak > 0 ? dayPoints.flatMap((day, index) => eligiblePeak(day) && dayCounts[index] === peak
    ? [String(day.period ?? day.day ?? day.date ?? '')].filter(Boolean) : []) : [];
  const p01State = mapMetricState(sl01?.state);
  // A commerce report can include the trend chapter without the separate
  // event timeline. Keep the statistical conclusion with its own daily series.
  const dailyAlerts=findMetric(p07,"SL04")?.data;
  const verifiedBasis=dailyAlerts?.basis===timeline?.basis && typeof dailyAlerts?.eligible_days==="number";
  const daysEligible=eligible;
  const dates=allAlerts.map(row=>String(row.date));
  const dateList=dates.slice(0,4).join(", ")+(dates.length>4?"…":"");
  const peakLabel=peakDays.slice(0,3).join(", ")+(peakDays.length>3?"…":"");
  const weeks=coverageTimeline.latestWeeks();
  const purpose=studyQuestion(explore.retrieval?.purpose,explore.query);
  const weekly=weeks && (weeks.before || weeks.after) && !/峰值|哪天|peak day/i.test(purpose) ? weeks : undefined;
  const peakScope=coverageTimeline.calendar.size?"完整观测日":"有记录日";
  const dailyNote=verifiedBasis && peakLabel && peak!==null ? {
    labelEn:census?"Peak daily archive matches":"Peak daily sample count",
    zh:(census?"归档主检索全量命中":"入选分析样本")+"（仅比较"+peakScope+"）在 "+peakLabel+" 达到单日峰值 "+fmtInt(peak)+" 条。"+
      (daysEligible?daysEligible+" 个可判定日中，"+(dates.length?dates.length+" 天出现异常波动（"+dateList+"）":"未发现异常波动"):"尚未形成有效异常基线"),
    en:(census?"Archive matches":"Selected items")+" peaked at "+fmtInt(peak)+" on "+peakLabel+". "+
      (daysEligible?dates.length+" alerts across "+daysEligible+" eligible days"+(dateList?" ("+dateList+")":""):"Insufficient observations for a baseline"),
    checkZh:"先对照完整日期和同期事件。"+(census?"命中量未经语义准入，不能直接推断需求。":"样本构成可能变化，不能外推为平台总量。"),
    checkEn:"Check coverage and concurrent events before inferring a change in demand.",
  }:undefined;
  sectionsById.set("discussion_trend", {
    id: "discussion_trend",
    moduleId: "discussion_trend",
    title: "讨论规模与时间分布",
    description: census ? "主检索命中与有效样本分别按日统计，峰值按"+peakScope+"的全部命中计算。" : sp.isSampled
      ? "入选样本按日时间分布（受抽样上限约束）与全库检索命中率"
      : "按日讨论声量走势与归档检索命中率（适用时）",
    scopeId,
    state: p01State,
    stateMessage: friendlyStateMessage(p01State, sl01?.reason ?? ""),
    engineSource: "Explore P01 (SL01/SL02/SL03)",
    unit: "条",
    denominatorLabel: census ? "归档主检索全量命中" : "入选分析样本",
    sampleCount: population,
    metrics: [
      ...(weekly ? [{id:"M_P01_WEEK_CHANGE",label:(census?"归档主帖命中":"入选样本")+" · 后七日与前七日之差",
        detailOnly:!!dailyNote && /异常|突发|波动|spike|anomal|surge/i.test(purpose),
        value:weekly.after-weekly.before,formatted:fmtInt(weekly.after-weekly.before),unit:"条",
        denominator:weekly.from+" – "+weekly.end+" UTC · 连续完整观测",
        observation:{labelEn:"Change across two seven-day windows",
          zh:(census?"归档主帖命中":"入选样本")+"从 "+weekly.from+" 至 "+weekly.through+" 的 "+weekly.before+
            " 条，变为 "+weekly.since+" 至 "+weekly.end+" 的 "+weekly.after+" 条",
          en:(census?"Archive matches":"Selected items")+" totaled "+weekly.before+" from "+weekly.from+" to "+weekly.through+
            " and "+weekly.after+" from "+weekly.since+" to "+weekly.end,
          checkZh:census?"按抽样、准入前的主帖命中统计，需核对同期事件和命中内容":"仅比较完整日的入选材料，不能外推为全平台趋势",
          checkEn:census?"Verify concurrent events and match relevance before inferring demand.":"Selected items cannot establish a platform-wide trend."}}] : []),
      { id: "M_P01_DAYS", label: "活跃天数", value: activeDays, formatted: fmtInt(activeDays), unit: "天" },
      { id: "M_P01_PEAK", observation:dailyNote,
        denominator:dailyNote ? (census?"主检索命中":"入选样本")+" n="+fmtInt(population)+" · UTC" : undefined,
        label: (census?"归档命中":"入选样本")+" · "+peakScope+"峰值", value: peak, formatted: peak === null ? "暂无观测" : fmtInt(peak), unit: "条" },
      { id: "M_P01_PEAK_DAY", label: "峰值日期（UTC，可能并列）", value: peakDays.length ? peakDays.join('、') : null,
        formatted: peakDays.length ? peakDays.join('、') : '暂无观测', unit: '' },
      ...(sl02?.state === "ready" && typeof archiveShare === "number"
        ? [{ id: "M_SL02_SHARE", label: "全归档检索命中率", value: archiveShare, formatted: `${(archiveShare * 10000).toFixed(2)}‱`,
          unit: "万分比", denominator: `同范围归档讨论串（n=${fmtInt(asNum(sl02.data.denominator))}）`,
          note: `分子为归档检索台账命中 ${fmtInt(asNum(sl02.data.numerator))} 条，未经过本研究逐篇语义核心准入；不能替代核心有效样本占比或市场份额` }]
        : []),
    ],
    charts: dayPoints.length
      ? [
          {
            id: "C_P01_TREND", pointEvidence: census ? undefined : pointsFor('discussion_trend', dayPoints, (row) => String(row.period ?? row.day ?? row.date ?? '')),
            title: census ? "每日归档检索命中（抽样、准入前）" : "入选样本按日分布（非全平台真实声量）",
            kind: "line",
            unit: "条",
            xLabels: dayPoints.map((d) => String(d.period ?? d.day ?? d.date ?? "")),
            series: [{ name: census ? "主检索命中" : "入选样本数", data: dayCounts, color: "#1f7471" }],
          },
          ...(census && sl01Days.length ? [{
            id:"C_P01_SAMPLE",title:"入选分析样本的时间分布（受抽样、准入及来源合并影响）",kind:"line" as const,
            pointEvidence:pointsFor("discussion_trend",sl01Days,row=>String(row.period??row.date??"")),
            unit:"条",xLabels:sl01Days.map(d=>String(d.period??d.date??"")),
            series:[{name:"入选样本",data:sl01Days.map(d=>typeof d.documents==="number"? d.documents:null),color:"#64748b"}],
          }] : []),
        ]
      : [],
    evidenceIds: evidenceByModule.get("discussion_trend") ?? [],
    method: census ? "按 UTC 汇总主检索命中，不含补充召回及在线合并。命中不等同于有效评价或用户人数，未覆盖日期保留断点。" : sp.isSampled
      ? "按发布日期（UTC）聚合入选样本；因触发样本上限，日分布反映抽样后的样本覆盖而非全库真实声量波动。缺测保留断点，已观测零值保留为零。"
      : "按发布日期（UTC）聚合去重样本；活跃天数仅计有实际内容的日期。缺测保留断点，已观测零值保留为零。",
    warnings: !census && sp.isSampled ? ["当前已触发抽样上限，按日分布受选样策略影响，解读趋势时请结合全归档检索命中数。"] : [],
  });

  // P03 Community & Audience
  const sr01 = findMetric(p03, "SR01");
  const allGroups = asArray(sr01?.data.groups);
  const groups = [...allGroups]
    .sort((a, b) => asNum(b.documents ?? b.count) - asNum(a.documents ?? a.count))
    .slice(0, 12);
  const p03State = mapMetricState(sr01?.state);
  sectionsById.set("community_audience", {
    id: "community_audience",
    moduleId: "community_audience",
    title: "受众社区与互动分布",
    description: "主要讨论社区声量排名与分组覆盖",
    scopeId,
    state: p03State,
    stateMessage: friendlyStateMessage(p03State, sr01?.reason ?? ""),
    engineSource: "Explore P03 (SR01/SR03/SR17)",
    unit: "条",
    denominatorLabel: "有效去重样本",
    sampleCount: sr01?.selected_documents ?? sp.analyzedDocuments,
    metrics: [
      { id: "M_GROUPS", label: "覆盖社区/分组", value: allGroups.length, formatted: fmtInt(allGroups.length), unit: "个" },
      ...(groups[0] ? [{ id: "M_TOP_GROUP", label: "首要社区", value: String(groups[0].group ?? ""), formatted: String(groups[0].group ?? ""), unit: `(${fmtInt(asNum(groups[0].documents ?? groups[0].count))}条)` }] : []),
    ],
    charts: groups.length
      ? [
          {
            id: "C_P03_GROUPS", pointEvidence: pointsFor('community_audience', groups, (row) => String(row.group ?? row.name ?? '')),
            title: "高频讨论社区分布",
            kind: "horizontal_bar",
            unit: "条",
            xLabels: groups.map((g) => String(g.group ?? g.name ?? "")),
            series: [{ name: "样本数", data: groups.map((g) => asNum(g.documents ?? g.count)), color: "#0f766e" }],
            evidenceIds: evidenceByModule.get("community_audience") ?? [],
          },
        ]
      : [],
    evidenceIds: evidenceByModule.get("community_audience") ?? [],
    method: "按社区/来源分组统计去重文档量；跨平台互动分列不混合相加。",
    warnings: [],
  });

  // P04 Lexical Features
  const sr06 = findMetric(p04, "SR06");
  const termValue = (row:Record<string,unknown>) => {
    const value=row.documents ?? row.df;
    return typeof value==="number" ? value : null;
  };
  const rawPhrases = asArray(sr06?.data.phrases ?? sr06?.data.ngrams);
  const phrases = (rawPhrases.length
    ? rawPhrases
    : [
        ...asArray(sr06?.data.bigrams),
        ...asArray(sr06?.data.trigrams),
        ...asArray(sr06?.data.noun_phrases),
      ].sort((a, b) => asNum(b.documents ?? b.count) - asNum(a.documents ?? a.count))
  ).slice(0, 12);
  const p04State = mapMetricState(sr04?.state);
  sectionsById.set("lexical_features", {
    id: "lexical_features",
    moduleId: "lexical_features",
    title: "核心特征词与高频短语",
    description: "高区分度词汇与高频多词搭配",
    scopeId,
    state: p04State,
    stateMessage: friendlyStateMessage(p04State, sr04?.reason ?? ""),
    engineSource: "Explore P04 (SR04/SR05/SR06)",
    unit: "频次/得分",
    denominatorLabel: "有效去重样本",
    sampleCount: sr04?.selected_documents ?? sp.analyzedDocuments,
    metrics: [
      { id: "M_TERMS", label: "显著特征词", value: terms.length, formatted: fmtInt(terms.length), unit: "个" },
      { id: "M_PHRASES", label: "高频短语", value: phrases.length, formatted: fmtInt(phrases.length), unit: "个" },
    ],
    charts: [
      ...(terms.length
        ? [
            {
              id: "C_P04_TERMS", pointEvidence: pointsFor('lexical_features', terms, (row) => String(row.term ?? row.word ?? row.text ?? '')),
              title: "核心特征词 · 命中文档数",
              subtitle: "沿用特征提取顺序，柱长为命中文档数。",
              kind: "horizontal_bar" as const,
              unit: "篇",
              xLabels: terms.map((t) => String(t.term ?? t.word ?? t.text ?? "")),
              series: [{
                name: "命中文档数",
                data: terms.map(termValue),
                color: "#527bc5",
              }],
            },
          ]
        : []),
      ...(phrases.length
        ? [
            {
              id: "C_P04_PHRASES", pointEvidence: pointsFor('lexical_features', phrases, (row) => String(row.phrase ?? row.ngram ?? row.term ?? row.text ?? '')),
              title: "高频多词搭配",
              kind: "table" as const,
              unit: "次",
              xLabels: [],
              series: [],
              table: {
                columns: ["高频短语", "出现次数", "命中文档数"],
                rows: phrases.map((ph) => [String(ph.phrase ?? ph.ngram ?? ph.term ?? ph.text ?? ""),
                  typeof (ph.occurrences ?? ph.count)==="number" ? fmtInt(asNum(ph.occurrences ?? ph.count)) : "—",
                  typeof ph.documents==="number" ? fmtInt(ph.documents) : "—"]),
              },
            },
          ]
        : []),
    ],
    evidenceIds: evidenceByModule.get("lexical_features") ?? [],
    method: "按分析引擎的特征权重顺序展示，缺少权重的旧记录按文档数排序。短语另按文档频次排列。",
    warnings: [],
  });

  // P05 Topics (sorted descending by volume; preserve low-support clusters in an explicit tail bucket when corpus >= 40)
  const sr08 = findMetric(p05, "SR08");
  const rawTopicRows = sortTopicsDesc(asArray(sr08?.data.topics));
  const minMainCluster = sp.analyzedDocuments >= 60 ? Math.max(3, Math.min(5, Math.floor(sp.analyzedDocuments * 0.006))) : 1;
  const mainTopics = rawTopicRows.filter((tr) => asNum(tr.documents ?? tr.size ?? tr.count) >= minMainCluster);
  const tailTopics = rawTopicRows.filter((tr) => asNum(tr.documents ?? tr.size ?? tr.count) < minMainCluster);
  const tailDocs = tailTopics.reduce((sum, tr) => sum + asNum(tr.documents ?? tr.size ?? tr.count), 0);
  const topicRows = (mainTopics.length > 0 ? mainTopics : rawTopicRows).slice(0, 10);
  const chartLabels = topicRows.map((tr, idx) => formatTopicLabel(tr, idx));
  const chartCounts = topicRows.map((tr) => asNum(tr.documents ?? tr.size ?? tr.count));
  if (mainTopics.length > 0 && tailDocs > 0) {
    chartLabels.push(`其他零散讨论（${tailTopics.length} 个小簇）`);
    chartCounts.push(tailDocs);
  }
  const topTopicCount = topicRows[0] ? asNum(topicRows[0].documents ?? topicRows[0].size ?? topicRows[0].count) : 0;
  const p05State = mapMetricState(sr08?.state);
  sectionsById.set("topic_clusters", {
    id: "topic_clusters",
    moduleId: "topic_clusters",
    title: "核心关注话题与代表观点",
    description: "基于语义聚类的核心讨论话题构成（按文档数降序排列）",
    scopeId,
    state: p05State,
    stateMessage: friendlyStateMessage(p05State, sr08?.reason ?? ""),
    engineSource: "Explore P05 (SR08/SR29)",
    unit: "条",
    denominatorLabel: "有效去重样本",
    sampleCount: sr08?.selected_documents ?? sp.analyzedDocuments,
    metrics: [
      { id: "M_TOPIC_CNT", label: "核心主题簇", value: topicRows.length, formatted: fmtInt(topicRows.length), unit: "个" },
      ...(topicRows[0] ? [{ id: "M_TOP_TOPIC", label: "最大话题规模", value: topTopicCount, formatted: fmtInt(topTopicCount), unit: "条" }] : []),
    ],
    charts: topicRows.length
      ? [
          {
            id: "C_P05_TOPICS", pointEvidence: pointsFor('topic_clusters', topicRows, (row) => String(row.name ?? row.label ?? row.topic_id ?? '话题')),
            title: rawTopicRows.some(row=>row.naming)?"相似讨论分组（整组篇数）":"核心话题分布",
            kind: "horizontal_bar",
            unit: "条",
            xLabels: chartLabels,
            series: [{ name: "样本数", data: chartCounts, color: "#0f766e" }],
            evidenceIds: evidenceByModule.get("topic_clusters") ?? [],
          },
        ]
      : [],
    evidenceIds: evidenceByModule.get("topic_clusters") ?? [],
    method: sp.potionModelReady ? "语义向量聚类 + c-TF-IDF 主题词抽取（按文档量降序）。" : "基于词项分布的话题聚类（未加载语义向量模型）。",
    warnings: [
      ...(!sp.potionModelReady ? ["语义向量模型未就绪，已降级为词频主题分析。"] : []),
      ...(mainTopics.length > 0 && tailDocs > 0 ? [`已将 ${tailTopics.length} 个低支持微簇（共 ${tailDocs} 条）归入「其他零散讨论」，保留完整分母与成员证据。`] : []),
    ],
  });

  // P06 Temporal Rhythm
  // SR25 cells are topic-specific. Use the same population as the exploration overview.
  const hasTotals = Array.isArray(sr25?.data.hour_totals);
  const rawHours = asArray(hasTotals ? sr25?.data.hour_totals : sr25?.data.cells ?? sr25?.data.matrix);
  const hours = new Map<number, Record<string,unknown>>();
  for (const row of rawHours) {
    const weekday = row.weekday ?? row.day_of_week, hour = row.hour, documents = row.documents ?? row.count;
    if (typeof weekday !== 'number' || !Number.isInteger(weekday) || weekday < 0 || weekday > 6 ||
        typeof hour !== 'number' || !Number.isInteger(hour) || hour < 0 || hour > 23 ||
        typeof documents !== 'number' || !Number.isInteger(documents) || documents <= 0) continue;
    const key = weekday * 24 + hour;
    hours.set(key, hasTotals ? row : { weekday, hour, documents:documents + asNum(hours.get(key)?.documents) });
  }
  const cells = [...hours.values()];
  const p06State = mapMetricState(cells.length ? sr25?.state : contributions.length ? sr24?.state : sr25?.state);
  const weekdayLabels = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
  const hourLabels = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, "0")}:00`);
  const rhythmValues: Array<[number, number, number]> = cells
    .map((c) => {
      const wd = asNum(c.weekday ?? c.day_of_week);
      const hr = asNum(c.hour);
      const cnt = asNum(c.documents ?? c.count);
      return [hr, wd, cnt] as [number, number, number];
    })
    .filter(([hr, wd, cnt]) => hr >= 0 && hr < 24 && wd >= 0 && wd < 7 && cnt > 0);
  sectionsById.set("temporal_rhythm", {
    id: "temporal_rhythm",
    moduleId: "temporal_rhythm",
    title: "话题时间分布与活跃节律",
    description: "星期×小时活跃时段分布（UTC）",
    scopeId,
    state: p06State,
    stateMessage: friendlyStateMessage(p06State, sr25?.reason ?? ""),
    engineSource: "Explore P06 (SR24/SR25)",
    unit: "条",
    denominatorLabel: "含发布时间样本",
    sampleCount: sr25?.selected_documents ?? sp.analyzedDocuments,
    metrics: [{ id: "M_RHYTHM_CELLS", label: "活跃时段格", value: cells.length, formatted: fmtInt(cells.length), unit: "格" }],
    charts: [...(rhythmValues.length
      ? [
          {
            id: "C_P06_RHYTHM",
            pointEvidence:pointsFor("temporal_rhythm",cells,(r)=>weekdayLabels[asNum(r.weekday ?? r.day_of_week)]+" "+hourLabels[asNum(r.hour)]+" UTC"),
            title: "星期×小时活跃时段热力图（UTC）",
            kind: "heatmap" as const,
            unit: "条",
            xLabels: hourLabels,
            series: [],
            heatmap: { xLabels: hourLabels, yLabels: weekdayLabels, values: rhythmValues },
          },
        ]
      : []),
      ...(contributions.length ? [{
        id:"C_P06_CHANGE", title:"已归类样本变化贡献 · "+changes[0].from+" → "+changes[0].to+" UTC",
        subtitle:(changes[0].coverage==="partial"?"两日均为部分覆盖，仅比较已观测样本。":"完整覆盖日。")+
          "按相邻两日样本净变化绝对值选日，净变化 "+changes.reduce((sum,row)=>sum+row.delta,0)+" 条。展示变化最大的 "+contributions.length+" 项。增加回查后日，减少回查前日。不能用于全量异常归因。",
        kind:"table" as const, unit:"条", xLabels:[],series:[],
        pointEvidence:pointsFor("temporal_rhythm",contributions,r=>String(r.name)+" · "+String(asNum(r.delta)>0?r.to:r.from)),
        table:{columns:["主题",changes[0].from,changes[0].to,"净变化"],rows:contributions.map(r=>[r.name,r.before,r.after,r.delta])},
      }]:[]),
    ],
    evidenceIds: evidenceByModule.get("temporal_rhythm") ?? [],
    method: "按发布时间 UTC 星期（0–6）× 小时（0–23）统计已归属主题的样本。变化贡献只比较覆盖状态一致且合计可核的相邻日期。",
    warnings: [],
  });

  // P07 & P08 Anomaly Events
  const anomalyEvents=allAlerts.slice(0,30);
  const hasBaseline=byDay ? eligible>0 : allAlerts.length>0;
  const p07State = hasBaseline ? mapMetricState(sl04?.state ?? sl15?.state) : "insufficient_data";
  const alertBasis=sl04?.data.basis==="archive_matches" ? "归档主检索全量命中":"入选分析样本";
  const diagnosis=!hasBaseline ? "尚未形成有效基线。"+(sl04?.reason||"需要连续完整观测。") :
    (byDay ? eligible+" 天可判定。" : "") + (allAlerts.length ? "异常不说明具体原因。" : "可判定范围内未发现异常。");
  sectionsById.set("anomaly_events", {
    id: "anomaly_events",
    moduleId: "anomaly_events",
    title: "声量异常波动与事件时间线",
    description: "根据完整观测日计算滚动基线",
    scopeId,
    state: p07State,
    stateMessage: alertBasis+" · "+diagnosis,
    engineSource: "Explore P07/P08 (SL04/SL15/SL17/SL30)",
    unit: "次",
    denominatorLabel: alertBasis,
    sampleCount: alertBasis==="归档主检索全量命中" ? population : sp.analyzedDocuments,
    metrics: [{ id:"M_ANOMALIES",label:byDay?"异常日期":"异常事件",value:hasBaseline?allAlerts.length:null,
      formatted:hasBaseline?fmtInt(allAlerts.length):"基线不足",unit:byDay?"天":"个"}],
    charts: [
      ...(alertDays.length && hasBaseline ? [{
        id:"C_P07_TIMELINE",title:alertBasis+" · 每日观测与滚动基线（UTC）",
        subtitle:"断线表示当日缺测或尚不具备基线条件。"+(censusAlerts?"全量计数无可回查的逐日成员。":"历史基线回查此前连续完整日内的样本。"),
        kind:"line" as const,unit:"条",xLabels:alertDays.map(day=>String(day.date)),
        pointEvidence:censusAlerts?undefined:pointsFor("anomaly_events",alertDays,r=>String(r.date)+" · 当日"),
        series:[
          {name:"实际声量",data:alertDays.map(day=>typeof day.documents==="number"?day.documents:null),color:"#1f7471"},
          {name:"历史基线",data:alertDays.map(day=>evaluated(day)?Number(asNum(day.baseline).toFixed(1)):null),color:"#687467",
           pointEvidence:censusAlerts?undefined:pointsFor("anomaly_events",alertDays.map(day=>({date:day.date,evidence_ref:evaluated(day)?day.history_evidence:undefined})),r=>String(r.date)+" · 历史基线")},
        ],
      }]:[]),
      ...(anomalyEvents.length
      ? [
          {
            id: "C_P07_EVENTS", pointEvidence: censusAlerts ? undefined : pointsFor('anomaly_events', anomalyEvents, (row) => String(row.date ?? row.start_day ?? row.start ?? '异常窗口')),
            title: "异常清单"+(allAlerts.length>30?"（前 30 项）":""),
            kind: "table" as const,
            unit: "条",
            xLabels: [],
            series: [],
            table: {
              columns: byDay ? ["日期（UTC）","声量","历史基线","历史天数","异常强度 (Z)"] : ["日期/时段", "声量", "异常强度 (Z)", "摘要/关键词"],
              rows: anomalyEvents.map((ev) => {
                const startStr = typeof ev.start === "string" ? ev.start : "";
                const endStr = typeof ev.end === "string" ? ev.end : "";
                const dateLabel = String(
                  ev.date ?? ev.start_day ?? (startStr && endStr && endStr !== startStr ? `${startStr} ~ ${endStr}` : startStr) ?? ev.window ?? "—",
                ) || "—";
                const zVal = typeof ev.z==="number"?ev.z:typeof ev.z_score === "number" ? ev.z_score : typeof ev.peak_abs_z === "number" ? ev.peak_abs_z : null;
                const termsList = Array.isArray(ev.terms)
                  ? ev.terms.map((item) => (typeof item === "string" ? item : String((item as Record<string, unknown>)?.term ?? ""))).filter(Boolean)
                  : Array.isArray(ev.keywords)
                    ? ev.keywords.map(String)
                    : [];
                const summaryLabel = String(ev.summary ?? ev.label ?? (termsList.length ? termsList.join(", ") : "—")).slice(0, 64);
                if(byDay)return [dateLabel,fmtInt(asNum(ev.documents)),typeof ev.baseline==="number"?ev.baseline.toFixed(1):"—",
                  String(ev.observed_history_days ?? "—"),zVal!==null?zVal.toFixed(2):"—"];
                return [
                  dateLabel,
                  fmtInt(asNum(ev.documents ?? ev.count)),
                  zVal !== null ? zVal.toFixed(2) : "—",
                  summaryLabel,
                ];
              }),
            },
            evidenceIds: evidenceByModule.get("anomaly_events") ?? [],
          },
        ]
      : []),
    ],
    evidenceIds: evidenceByModule.get("anomaly_events") ?? [],
    method: alertBasis+"。使用此前最多 30 天、至少 7 天的连续完整观测，缺测或部分日期重置基线。|Z| ≥ 3 标记异常。在线完整日限于未截断的授权库内快照。",
    warnings: !hasBaseline || !allAlerts.length ? [diagnosis] : [],
  });

  // P09 Sentiment (SL07 + SL09 + SL08 Net Sentiment Index)
  const sl07 = findMetric(p09, "SL07");
  const sl09 = findMetric(p09, "SL09");
  const sl08 = findMetric(p09, "SL08");
  const sentDist = asArray(sl07?.data.labels ?? sl07?.data.distribution);
  const polarityN = asNum(sl09?.data.denominator);
  const rawNegRate = sl09?.data.negative_rate ?? sl09?.data.rate;
  const negRate = polarityN > 0 && typeof rawNegRate === "number" ? rawNegRate : null;
  const rawNetSent = sl09?.data.net_sentiment ?? sl08?.data.net_sentiment;
  const netSent = polarityN > 0 && typeof rawNetSent === "number" ? rawNetSent : null;
  const targeted = sl09?.data.target === "product_clauses";
  const scopedDiscussion = sl09?.data.target==="in_scope_discussion";
  const discussionOnly = !targeted;
  const sentimentBasis=targeted?"商品反馈与分歧":scopedDiscussion?"相关讨论情绪":sl09?.data.target==="discussion_only"?"整篇讨论情绪":"讨论情绪（评价对象未确认）";
  const polarityDenominator = `${targeted ? "仅单向正负评价" : "明确单向讨论情绪"}（n=${fmtInt(polarityN)}）`;
  const sentRuntime = (sl07?.data.runtime as { device?: string; model?: string; weightFile?: string } | undefined) ?? undefined;
  const p09State = mapMetricState(sl07?.state);
  // Reuse sentLabelZh declared above for P09 sentiment labels
  sectionsById.set("sentiment_reputation", {
    id: "sentiment_reputation",
    moduleId: "sentiment_reputation",
    title: sentimentBasis,
    description: "正负情感构成、净情感指数（SL08）、负面率与代表观点（未判情感单列）",
    scopeId,
    state: p09State,
    stateMessage: friendlyStateMessage(p09State, sl07?.reason ?? ""),
    engineSource: "Explore P09 (SL07/SL08/SL09)",
    unit: "条",
    denominatorLabel: "有效去重样本",
    sampleCount: sl07?.selected_documents ?? sp.analyzedDocuments,
    metrics: [
      { id: "M_NEG_RATE", label: targeted ? "单向评价中的负面占比" : "明确单向讨论中的负向占比", detailOnly: discussionOnly || polarityN<5,
        evidenceIds: pointsFor("sentiment_reputation", sentDist.filter(row => row.label === "negative"), () => "")[0]?.savedEvidenceIds ?? [],
        value: negRate, formatted: negRate === null ? "—" : fmtPct(negRate), unit: "", denominator: polarityDenominator },
      ...(netSent !== null
        ? [{ id: "M_NET_SENTIMENT", label: "净情感指数", detailOnly:polarityN<5, value: netSent, formatted: netSent >= 0 ? `+${netSent.toFixed(2)}` : netSent.toFixed(2), unit: "", denominator: polarityDenominator }]
        : []),
      ...sentDist.map((row) => ({
        id: `M_SENT_${String(row.label ?? "x").toUpperCase()}`,
        evidenceIds: pointsFor("sentiment_reputation", [row], () => "")[0]?.savedEvidenceIds ?? [],
        label: sentLabelZh[String(row.label ?? "")] ?? String(row.label ?? ""),
        value: asNum(row.documents ?? row.count),
        formatted: fmtInt(asNum(row.documents ?? row.count)),
        unit: "条",
      })),
    ],
    charts: sentDist.length
      ? [
          {
            id: "C_P09_SENT", pointEvidence: pointsFor('sentiment_reputation', sentDist, (row) => sentLabelZh[String(row.label)] ?? String(row.label)),
            title: "样本情感分布（未判情感单列）",
            kind: "horizontal_bar",
            unit: "条",
            xLabels: sentDist.map((row) => sentLabelZh[String(row.label ?? "")] ?? String(row.label ?? "")),
            series: [{ name: "样本数", data: sentDist.map((row) => asNum(row.documents ?? row.count)), color: "#0f766e" }],
            evidenceIds: evidenceByModule.get("sentiment_reputation") ?? [],
          },
        ]
      : [],
    evidenceIds: evidenceByModule.get("sentiment_reputation") ?? [],
    method: targeted
      ? "按产品、型号和属性定位评价分句。同一篇同时含正负反馈时单列为混合评价。单向负面占比与净情感指数只使用单向正负评价。"
      : sentimentBasis+"。"+(sentRuntime?.model ? "使用上下文情感模型，" : "")+"单向分母不含未判、中性或正负并存。未验证评价对象。",
    warnings: discussionOnly ? ["未验证评价对象，请勿把讨论情绪用作产品口碑。"] :
      targeted && polarityN < 5 ? ["明确单向评价不足 5 篇，比例仅供核对计算。优先查看具体体验与混合评价。"] : [],
  });

  // P10 Active Demand
  const pr02 = findMetric(p10, "PR02");
  const od03 = findMetric(p10, "OD03");
  const od04 = findMetric(p10, "OD04");
  const demandStates = asArray(pr02?.data.states ?? od03?.data.states ?? od04?.data.states).filter(row => asNum(row.documents ?? row.count) > 0);
  const activeDemandCount = asNum(pr02?.data.documents ?? pr02?.data.hits ?? pr02?.data.count);
  const demandN = asNum(pr02?.data.denominator ?? pr02?.selected_documents);
  const demandRate = demandN > 0 ? activeDemandCount / demandN : null;
  const p10State = mapMetricState(pr02?.state ?? od03?.state);
  sectionsById.set("active_demand", {
    id: "active_demand",
    moduleId: "active_demand",
    title: "主动需求与显式诉求",
    description: "求推荐、找平替、功能请求与未满足需求分布（多标签可重叠）",
    scopeId,
    state: p10State,
    stateMessage: friendlyStateMessage(p10State, pr02?.reason ?? od03?.reason ?? ""),
    engineSource: "Explore P10 (PR02/OD03/OD04)",
    unit: "条",
    denominatorLabel: "需求指标合格样本",
    sampleCount: demandN,
    metrics: [
      { id: "M_DEMAND_DOCS", label: "主动需求文档", value: activeDemandCount, formatted: fmtInt(activeDemandCount), unit: "条" },
      { id: "M_DEMAND_RATE", label: "主动需求密度", value: demandRate, formatted: demandRate === null ? "—" : fmtPct(demandRate), unit: "",
        denominator: `需求指标合格样本（n=${demandN}）` },
    ],
    charts: demandStates.length
      ? [
          {
            id: "C_P10_DEMAND", pointEvidence: pointsFor('active_demand', demandStates, (row) => demandZh[String(row.state)] ?? String(row.state)),
            title: "显式诉求类型分布（单条讨论可同时命中多项）",
            kind: "horizontal_bar",
            unit: "条",
            xLabels: demandStates.map((s) => demandZh[String(s.state ?? s.label ?? "")] ?? String(s.state ?? s.label ?? "")),
            series: [{ name: "命中文档数", data: demandStates.map((s) => asNum(s.documents ?? s.count)), color: "#2563eb" }],
            evidenceIds: evidenceByModule.get("active_demand") ?? [],
          },
        ]
      : [],
    evidenceIds: evidenceByModule.get("active_demand") ?? [],
    method: "多标签需求意图规则与语义识别；单条内容可归属多个诉求维度，不直接相加。",
    warnings: [],
  });

  // P11: keep need clusters, pain clusters and document-level contexts distinct.
  const od06 = findMetric(p11, "OD06");
  const od05 = findMetric(p11, "OD05");
  const od30 = findMetric(p11, 'OD30');
  const painClusters = sortedOd06.slice(0, 10);
  const painSampleCount = od06?.selected_documents ?? sp.analyzedDocuments;
  const needClusters = [...asArray(od05?.data.clusters)]
    .sort((a, b) => asNum(b.documents ?? b.size ?? b.count) - asNum(a.documents ?? a.size ?? a.count))
    .slice(0, 10);
  const contexts = asArray(od30?.data.contexts);
  const contextLabels: Record<string, string> = { usage: '需求/痛点中的使用语境', price: '需求/痛点中的价格语境', alternatives_and_workarounds: '替代与变通语境' };
  const p11Metric = [od06, od05, od30].find((metric) => metric?.state === 'ready')
    ?? [od06, od05, od30].find((metric) => metric?.state === 'exploratory') ?? od06 ?? od05 ?? od30;
  const p11State = mapMetricState(p11Metric?.state);
  const painZh: Record<string, string> = {
    reliability_bug: "故障与稳定性问题",
    performance_latency: "性能与体验延迟",
    cost_pricing: "价格与付费顾虑",
    usability_ux: "易用性与佩戴/操作体验",
  };
  sectionsById.set("pain_points", {
    id: "pain_points",
    moduleId: "pain_points",
    title: "未满足需求与产品痛点",
    description: "分别呈现需求簇、痛点簇及同篇文档中的使用、价格与替代语境",
    scopeId,
    state: p11State,
    stateMessage: friendlyStateMessage(p11State, p11Metric?.reason ?? ""),
    engineSource: "Explore P11 (OD05/OD06/OD30)",
    unit: "条",
    denominatorLabel: "有效去重样本",
    sampleCount: painSampleCount,
    metrics: [
      { id: "M_PAIN_CLUSTERS", label: ruleBased ? "反馈主题" : "识别痛点簇", value: sortedOd06.length, formatted: fmtInt(sortedOd06.length), unit: "类" },
      { id: 'M_NEED_CLUSTERS', label: '识别需求语义簇', value: needClusters.length, formatted: fmtInt(needClusters.length), unit: '类' },
      ...contexts.map((row, index) => ({ id: `M_NEED_CONTEXT_${index + 1}`, label: contextLabels[String(row.context)] ?? String(row.context),
        value: asNum(row.documents), formatted: fmtInt(asNum(row.documents)), unit: '篇',
        denominator: `${row.context === 'alternatives_and_workarounds' ? '本研究有效样本' : '需求/痛点合格文档'}（n=${asNum(row.denominator)}）`,
        note: '同篇文档共现，语境可重叠，不代表因果或购买转化' })),
      ...(painClusters[0] ? (() => {
        const topPainCount = asNum(painClusters[0].documents ?? painClusters[0].size ?? painClusters[0].count);
        const tiedTopPains = painClusters
          .filter((c) => asNum(c.documents ?? c.size ?? c.count) === topPainCount)
          .map((c) => painZh[String(c.label ?? "")] ?? String(c.label ?? c.name ?? "未命名痛点"));
        return [{
          id: "M_TOP_PAIN",
          label: (ruleBased ? "反馈线索" : "痛点主题") + (tiedTopPains.length > 1 ? "（并列）" : " · " + tiedTopPains[0]),
          value: topPainCount,
          formatted: fmtInt(topPainCount),
          unit: "条",
          denominator: `本范围有效样本（n=${painSampleCount}）`,
          note: [tiedTopPains.length > 1 ? tiedTopPains.join("、") + "分别计数，样本可能重叠" : "",
            ruleBased ? "按反馈用语归类，需复核原文" : "按语义相近的片段归类"].filter(Boolean).join("，"),
          evidenceIds: pointsFor("pain_points", painClusters.slice(0, tiedTopPains.length), () => "")
            .flatMap(point => point?.savedEvidenceIds ?? []),
        }];
      })() : []),
    ],
    charts: [
      ...(attempts.length ? [{
        id: "C_P11_ATTEMPTS", pointEvidence: pointsFor("pain_points", attempts, row => resolutionGroup(row).label),
        title: "咨询与尝试（展示 " + attempts.length + " / " + allAttempts.length + " 组，成本仅列原文示例，组间可重叠）",
        kind: "table" as const, unit: "篇", xLabels: [], series: [],
        table: {
          columns: ["障碍 · 尝试 · 结果","成本片段","原文篇数","已知串","缺串号篇数","有日期讨论串的跨度","跨期情况"],
          rows: attempts.map(row => {
            const {label,cost,period,observation}=resolutionGroup(row);
            return [label,cost,fmtInt(asNum(row.documents)),fmtInt(asNum(row.known_threads)),
              fmtInt(asNum(row.missing_thread_documents)),period,observation];
          }),
        },
        evidenceIds:evidenceByModule.get("pain_points") ?? [],
      }] : []),
      ...(painClusters.length ? [
          {
            id: "C_P11_PAIN", pointEvidence: pointsFor('pain_points', painClusters, (row) => String(row.label ?? row.name ?? '痛点簇')),
            title: ruleBased ? "产品体验线索（同一条可涉及多个主题）" : "核心产品痛点分布",
            kind: "horizontal_bar" as const,
            unit: "条",
            xLabels: painClusters.map((c) => painZh[String(c.label ?? "")] ?? String(c.label ?? c.name ?? "").slice(0, 32)),
            series: [{ name: "提及样本数", data: painClusters.map((c) => asNum(c.documents ?? c.size ?? c.count)), color: "#d97706" }],
            evidenceIds: evidenceByModule.get("pain_points") ?? [],
          },
        ] : []),
      ...(needClusters.length ? [{ id: 'C_P11_NEED', pointEvidence: pointsFor('pain_points', needClusters, (row) => String(row.label ?? row.name ?? '需求簇')), title: '主动需求语义簇', kind: 'horizontal_bar' as const, unit: '篇',
        xLabels: needClusters.map((row) => String(row.label ?? row.name ?? '需求簇')),
        series: [{ name: '支撑文档', data: needClusters.map((row) => asNum(row.documents ?? row.support)) }],
        evidenceIds: evidenceByModule.get('pain_points') ?? [] }] : []),
      ...(contexts.length ? [{ id: 'C_P11_CONTEXT', pointEvidence: pointsFor('pain_points', contexts, (row) => contextLabels[String(row.context)] ?? String(row.context)), title: '需求/痛点与使用、价格及替代语境', kind: 'table' as const, unit: '篇', xLabels: [], series: [],
        table: { columns: ['语境', '命中文档', '本行合格分母', '本行占比'], rows: contexts.map((row) => [contextLabels[String(row.context)] ?? String(row.context),
          fmtInt(asNum(row.documents)), fmtInt(asNum(row.denominator)), typeof row.rate === 'number' ? fmtPct(row.rate) : '—']) },
        evidenceIds: evidenceByModule.get('pain_points') ?? [] }] : []),
    ],
    evidenceIds: evidenceByModule.get("pain_points") ?? [],
    method: ruleBased ? "按中英文反馈用语识别体验线索，按主题分别去重。同一原文可涉及多个主题，不能由此推算缺陷率或退货率。"
      : "分别聚类需求与痛点片段，并统计同篇文档的语境共现。使用/价格语境分母为需求或痛点合格文档；替代/变通为有效样本，不能混合分母。",
    warnings: [],
  });

  // P12 Price & Purchase Stages
  const pr24 = findMetric(p12, "PR24");
  const mi24 = findMetric(p12, "MI24");
  const mi28 = findMetric(p12, "MI28");
  const priceDocs = asNum(pr24?.data.documents);
  const priceN = asNum(pr24?.data.denominator);
  const priceRate = priceN > 0 && typeof pr24?.data.rate === "number" ? pr24.data.rate : null;
  const stages = asArray(mi28?.data.stages).filter(row => asNum(row.documents ?? row.count) > 0);
  const omitted = asNum(mi24?.data.omitted_mentions);
  const ungroupedPoints = pointsFor('price_purchase', ungrouped, row => String(row.raw));
  const quoteExamples = [...new Set(ungrouped.map(row => String(row.raw)))].slice(0, 3).join('、');
  const pricePrecision = (amount: number) => Number.isInteger(amount * 10) ? amount.toFixed(1) : amount.toFixed(2);
  const priceStateMetric = [pr24, mi24, mi28].find((metric) => metric?.state === 'ready')
    ?? [pr24, mi24, mi28].find((metric) => metric?.state === 'exploratory') ?? mi28 ?? pr24 ?? mi24;
  const p12State = mapMetricState(priceStateMetric?.state);
  const stageZh: Record<string, string> = {
    need: "需求萌生",
    research: "调研评估",
    compare: "竞品对比",
    budget: "预算考量",
    intent: "购买意向",
    purchased: "已购买/订阅",
    use: "使用体验",
    return_intent: "考虑退换",
    returned: "已退货/退款或取消",
  };
  sectionsById.set("price_purchase", {
    id: "price_purchase",
    moduleId: "price_purchase",
    title: "价格关注与购买决策阶段",
    description: "价格提及比例、币种价位带与消费者购买阶段文本信号",
    scopeId,
    state: p12State,
    stateMessage: friendlyStateMessage(p12State, priceStateMetric?.reason ?? ""),
    engineSource: "Explore P12 (PR24/MI24/MI28)",
    unit: "条",
    denominatorLabel: "有效去重样本",
    sampleCount: pr24?.selected_documents ?? sp.analyzedDocuments,
    metrics: [
      { id: "M_PRICE_DOCS", label: "价格关注文本", value: priceDocs, formatted: fmtInt(priceDocs), unit: "条" },
      { id: "M_PRICE_RATE", label: "价格关注占比", value: priceRate, formatted: priceRate === null ? "—" : fmtPct(priceRate), unit: "",
        denominator: `价格指标合格样本（n=${priceN}）` },
      { id: "M_PRICE_COHORTS", label: "识别价位组", value: allCohorts.length, formatted: fmtInt(allCohorts.length), unit: "组" },
      ...(omitted > 0 ? [{
        id: "M_PRICE_UNGROUPED", label: "未纳入比价的金额提及", value: omitted, formatted: fmtInt(omitted), unit: "次",
        note: [quoteExamples && "原文示例 " + quoteExamples, "币种、用途或商品归属需核实"].filter(Boolean).join("，"),
        evidenceIds: ungroupedPoints.flatMap(p => p?.savedEvidenceIds ?? []),
      }] : []),
      ...cohorts.map((cohort, index) => ({ id: `M_PRICE_COHORT_${index + 1}`,
        evidenceIds: pointsFor('price_purchase', [cohort], () => priceCohortLabel(cohort))[0]?.savedEvidenceIds ?? [],
        label: `${String(cohort.target_label ?? cohort.target ?? '未绑定目标')} · ${String(cohort.kind ?? '价格提及')}${asNum(cohort.observations ?? cohort.n) === 1 ? "（单条）" : "中位金额"}`,
        value: typeof cohort.median === 'number' ? cohort.median : null,
        formatted: typeof cohort.median === 'number' ? pricePrecision(cohort.median) : '—', unit: String(cohort.currency ?? ''),
        denominator: `同组金额提及（n=${asNum(cohort.observations ?? cohort.n ?? cohort.count ?? cohort.mentions)}）`,
        note: [cohort.publication_month && "发布于 " + String(cohort.publication_month),
          cohort.specification === "unspecified" ? "规格未确认" : String(cohort.specification ?? ""),
          cohort.market === "unknown" ? "市场未明" : String(cohort.market ?? ""),
          pricePeriodLabel(String(cohort.period ?? 'unspecified')), priceAmountRoleLabel(String(cohort.amount_role ?? '')),
          '原文报价不等于实际成交价格'].filter(Boolean).join('，'),
      })),
    ],
    charts: [
      ...(stages.length
        ? [
            {
              id: "C_P12_STAGES", pointEvidence: pointsFor('price_purchase', stages, (row) => stageZh[String(row.stage)] ?? String(row.stage)),
              title: "购买决策阶段信号分布（文本信号，非真实成交）",
              kind: "horizontal_bar" as const,
              unit: "条",
              xLabels: stages.map((st) => stageZh[String(st.stage ?? "")] ?? String(st.stage ?? "")),
              series: [{ name: "样本数", data: stages.map((st) => asNum(st.documents ?? st.count)), color: "#7c3aed" }],
              evidenceIds: evidenceByModule.get("price_purchase") ?? [],
            },
          ]
        : []),
      ...(cohorts.length
        ? [
            {
              id: "C_P12_PRICES", pointEvidence: pointsFor('price_purchase', cohorts, (row) => priceCohortLabel(row)),
              title: "按商品和币种核对金额",
              subtitle: "列出 "+cohorts.length+" / "+allCohorts.length+" 组，分开核对商品、币种、用途与发布月份。",
              kind: "table" as const,
              unit: "次",
              xLabels: [],
              series: [],
              table: {
                columns: ["商品、发布月份与金额用途", "提及次数", "单条金额或中位数", "最小至最大金额", "已知讨论串", "原文篇数"],
                rows: cohorts.map((c) => [
                  priceCohortLabel(c),
                  fmtInt(asNum(c.observations ?? c.n ?? c.count ?? c.mentions)),
                  typeof c.median === "number" ? pricePrecision(c.median) : "—",
                  asNum(c.observations ?? c.n) > 1 && typeof c.min === "number" && typeof c.max === "number"
                    ? `${pricePrecision(c.min)}–${pricePrecision(c.max)}` : "—",
                  typeof c.known_threads === "number" ? fmtInt(c.known_threads) : "—",
                  typeof c.documents==="number" ? fmtInt(c.documents) : "—",
                ]),
              },
            },
          ]
        : []),
      ...distributions.map(({index,label,buckets})=>{
        const intervals=buckets.map(b=>"["+String(b.lower)+", "+String(b.upper)+(b.inclusive_upper?"]":")"));
        return {id:"C_P12_DISTRIBUTION_"+(index+1),title:"组内金额分布 · "+label,
          subtitle:"按金额提及次数分组，同一篇原文可在多个区间出现。不能据此推断典型成交价格。",
          kind:"horizontal_bar" as const,unit:"次",xLabels:intervals,
          pointEvidence:pointsFor("price_purchase",buckets,(_,i)=>label+" · "+intervals[i]),
          series:[{name:"金额提及次数",data:buckets.map(b=>asNum(b.mentions)),color:"#997214"}]};
      }),
      ...(ungrouped.length ? [{
        id: "C_P12_UNGROUPED", kind: "table" as const, title: "原文金额示例 · 待核实，未纳入比价", unit: "次",
        xLabels: [], series: [], pointEvidence: ungroupedPoints,
        table: { columns: ["原文金额", "核查要点"], rows: ungrouped.map(row => [
          String(row.raw), /^(?:\$|¥|￥)/u.test(String(row.raw)) ? "仅有货币符号，请核实币种" : "请核实商品、币种和价格用途",
        ]) },
        evidenceIds: ungroupedPoints.flatMap(p => p?.savedEvidenceIds ?? []),
      }] : []),
    ],
    evidenceIds: evidenceByModule.get("price_purchase") ?? [],
    method: mi24?.data.price_groups ? "按币种、市场、型号或品类、规格、金额用途、周期和发布月分组。发布月是原文日期，实际交易日可能不同。同篇同组相同金额只计一次。"
      : "价格提及按币种和计费周期拆分，购买阶段来自文本表述。",
    warnings: ["文本中的价格与购买意向信号不等同于实际电商销量或成交价格。", ...(allCohorts.length > cohorts.length ? [`本节展示 ${cohorts.length}/${allCohorts.length} 组金额，优先列出实付与标价。其余分组见探索结果。`] : [])],
  });

  // P13 Brand Competition & Direct Comparison (MI05, MI06, MI07, MI14, MI13)
  const mi05 = findMetric(p13, "MI05");
  const mi06 = findMetric(p13, "MI06");
  const mi07 = findMetric(p13, "MI07");
  const mi14 = findMetric(p13, "MI14");
  const mi13 = findMetric(p13, "MI13");
  const brandRows = asArray(mi06?.data.brands ?? mi05?.data.brands).slice(0, 10);
  const compPairs = asArray(mi14?.data.pairs).slice(0, 10);
  const coEdges = asArray(mi13?.data.edges).slice(0, 8);
  const brandCovRate = asNum(mi07?.data.coverage_rate);
  const brandUnmatchedRate = asNum(mi07?.data.unmatched_rate);
  const p13State = mapMetricState(mi05?.state ?? mi07?.state);
  const relZh: Record<string, string> = { switch: "切换/替换", alternative: "平替/优劣对比", compare: "直接对比" };
  sectionsById.set("brand_competition", {
    id: "brand_competition",
    moduleId: "brand_competition",
    title: "品牌格局与竞品比较",
    description: "样本品牌声量份额（MI05/MI06）、品牌提及覆盖率（MI07）与同句直接竞品对比（MI14）",
    scopeId,
    state: p13State,
    stateMessage: friendlyStateMessage(p13State, mi05?.reason ?? ""),
    engineSource: "Explore P13 (MI05/MI06/MI07/MI14/MI13)",
    unit: "篇",
    denominatorLabel: "有效去重样本",
    sampleCount: mi05?.selected_documents ?? sp.analyzedDocuments,
    metrics: [
      { id: "M_BRAND_COUNT", label: "识别品牌数", value: asNum(mi07?.data.distinct_brands) || brandRows.length, formatted: fmtInt(asNum(mi07?.data.distinct_brands) || brandRows.length), unit: "个" },
      { id: "M_BRAND_COV", label: "品牌提及覆盖率", value: brandCovRate, formatted: fmtPct(brandCovRate), unit: "", denominator: "有效去重样本" },
      ...(brandRows[0]
        ? [{ id: "M_TOP_BRAND_SOV", label: `声量份额 Top1 (${String(brandRows[0].brand)})`, value: asNum(brandRows[0].sov_share), formatted: fmtPct(asNum(brandRows[0].sov_share)), unit: "", denominator: "已识别品牌提及总量" }]
        : []),
      { id: "M_DIRECT_COMP_EDGES", label: "直接竞品对比对", value: compPairs.length, formatted: fmtInt(compPairs.length), unit: "组" },
    ],
    charts: [
      ...(brandRows.length
        ? [
            {
              id: "C_P13_BRAND_SOV", pointEvidence: pointsFor('brand_competition', brandRows, (row) => String(row.brand)),
              title: "样本品牌声量排行（MI05/MI06）",
              subtitle: `品牌提及覆盖率 ${fmtPct(brandCovRate)} · 未匹配品牌 ${fmtPct(brandUnmatchedRate)}`,
              kind: "horizontal_bar" as const,
              unit: "篇",
              xLabels: brandRows.map((b) => `${String(b.brand)} (${fmtPct(asNum(b.sov_share))})`),
              series: [{ name: "提及篇数", data: brandRows.map((b) => asNum(b.documents)), color: "#0f766e" }],
              evidenceIds: evidenceByModule.get("brand_competition") ?? [],
            },
          ]
        : []),
      ...(compPairs.length
        ? [
            {
              id: "C_P13_DIRECT_COMP", pointEvidence: pointsFor('brand_competition', compPairs, (row) => `${String(row.brand_a)} vs ${String(row.brand_b)}`),
              title: "同句直接竞品对比与切换关系（MI14，已与普通共提分层）",
              kind: "table" as const,
              unit: "篇",
              xLabels: [],
              series: [],
              table: {
                columns: ["竞品关系", "比较类型", "命中篇数"],
                rows: compPairs.map((p) => [
                  p.direction === "directed" ? `${String(p.brand_a)} → ${String(p.brand_b)}` : `${String(p.brand_a)} vs ${String(p.brand_b)}`,
                  relZh[String(p.relation_type ?? "")] ?? String(p.relation_type ?? ""),
                  fmtInt(asNum(p.documents)),
                ]),
              },
              evidenceIds: evidenceByModule.get("brand_competition") ?? [],
            },
          ]
        : []),
      ...(modelLinks.length ? [{
        id: "C_P13_MODEL_LINKS",
        title: "型号关系与语境（列出 " + modelLinks.length + " / " + allModelLinks.length + " 组，箭头仅标示原句方向）",
        pointEvidence: pointsFor("brand_competition", modelLinks, row => modelLink(row).label),
        kind: "table" as const, unit: "篇", xLabels: [], series: [],
        table: {
          columns: ["型号关系", "篇数", "已知讨论串", "缺串号篇数"],
          rows: modelLinks.map(row => [modelLink(row).label, fmtInt(asNum(row.documents)),
            typeof row.known_threads === "number" ? fmtInt(row.known_threads) : "—",
            typeof row.missing_thread_documents === "number" ? fmtInt(row.missing_thread_documents) : "—"]),
        },
        evidenceIds: evidenceByModule.get("brand_competition") ?? [],
      }] : []),
      ...(!compPairs.length && coEdges.length
        ? [
            {
              id: "C_P13_COOCCUR", pointEvidence: pointsFor('brand_competition', coEdges, (row) => `${String(row.brand_a)} × ${String(row.brand_b)}`),
              title: "文档级品牌共提关联（MI13，非直接比较）",
              kind: "table" as const,
              unit: "篇",
              xLabels: [],
              series: [],
              table: {
                columns: ["共提品牌对", "共提篇数", "Lift", "NPMI"],
                rows: coEdges.map((e) => [
                  `${String(e.brand_a)} × ${String(e.brand_b)}`,
                  fmtInt(asNum(e.co_documents)),
                  typeof e.lift === "number" ? e.lift.toFixed(2) : "—",
                  typeof e.npmi === "number" ? e.npmi.toFixed(2) : "—",
                ]),
              },
            },
          ]
        : []),
    ],
    evidenceIds: evidenceByModule.get("brand_competition") ?? [],
    method: "按品牌与原文去重。同篇可有多个品牌和角色，提及份额的分母是全部品牌与原文组合。仅有共提、计划或否认换牌的材料不计入已发生的换牌。",
    warnings: [
      "样本品牌声量份额仅反映当前检索语料中的讨论分布，不等同于真实市场销量份额；未识别品牌的讨论不可直接推断为未决定购买。",
    ],
  });

  // P14 Brand × Attribute Sentiment Matrix & Attribute Negative Rate (MI19, PR07, SL08)
  const pr07 = findMetric(p14, "PR07");
  const mi19 = findMetric(p14, "MI19");
  const attrRows = asArray(pr07?.data.attributes);
  const ratedAttrs = attrRows.filter((a) => Number.isFinite(a.negative_rate) && asNum(a.opinion_denominator)>0);
  const minAttrSupport = sp.analyzedDocuments >= 60 ? Math.max(10, Math.min(20, Math.floor(sp.analyzedDocuments * 0.01))) : 3;
  const supportedAttrs = ratedAttrs.filter((a) => asNum(a.opinion_denominator) >= minAttrSupport);
  const prioritizedAttrs = [
    ...[...supportedAttrs].sort((a, b) => asNum(b.negative_rate) - asNum(a.negative_rate) || asNum(b.opinion_denominator) - asNum(a.opinion_denominator)),
    ...[...ratedAttrs.filter((a) => asNum(a.opinion_denominator) < minAttrSupport)].sort((a, b) => asNum(b.negative_rate) - asNum(a.negative_rate) || asNum(b.opinion_denominator) - asNum(a.opinion_denominator)),
  ];
  const topNegativeAttribute = prioritizedAttrs.find(row => asNum(row.negative_rate) > 0);
  const hmBrands = asArray<string>(mi19?.data.brands);
  const hmAttrs = asArray<string>(mi19?.data.attributes);
  const hmCells = asArray(mi19?.data.cells);
  const hmValues: Array<[number, number, number]> = [];
  const hmPointRows: Record<string, unknown>[] = [];
  for (const c of hmCells) {
    const xi = hmAttrs.indexOf(String(c.attribute ?? ""));
    const yi = hmBrands.indexOf(String(c.brand ?? ""));
    if (xi >= 0 && yi >= 0 && typeof c.net_sentiment === "number" && asNum(c.opinion_denominator)>0) {
      hmValues.push([xi, yi, Number(c.net_sentiment.toFixed(2))]);
      hmPointRows.push(c);
    }
  }
  const p14AttrState = mapMetricState(hmValues.length ? mi19?.state : ratedAttrs.length ? pr07?.state : mi19?.state ?? pr07?.state);
  sectionsById.set("brand_attribute_matrix", {
    id: "brand_attribute_matrix",
    moduleId: "brand_attribute_matrix",
    title: "品牌属性口碑与净情感",
    description: "基于分句目标归属的品牌×属性净情感热力矩阵（MI19）与品类属性负面率（PR07）",
    scopeId,
    state: p14AttrState,
    stateMessage: friendlyStateMessage(p14AttrState, mi19?.reason ?? pr07?.reason ?? ""),
    engineSource: "Explore P14 (MI19/PR07/SL08)",
    unit: "净情感",
    denominatorLabel: "研究样本篇数，各属性按本项明确正负评价计算",
    sampleCount: pr07?.selected_documents ?? sp.analyzedDocuments,
    metrics: [
      ...(netSent !== null
        ? [{ id: "M_OVERALL_NSI", label: "样本净情感指数 (SL08)", value: netSent, formatted: netSent >= 0 ? `+${netSent.toFixed(2)}` : netSent.toFixed(2), unit: "", denominator: polarityDenominator }]
        : []),
      ...(topNegativeAttribute
        ? [{
            id: "M_TOP_NEG_ATTR",
            label: `最高负面率属性 (${String(topNegativeAttribute.attribute)}${asNum(topNegativeAttribute.opinion_denominator) < minAttrSupport ? "·待验证" : ""})`,
            value: asNum(topNegativeAttribute.negative_rate),
            formatted: fmtPct(asNum(topNegativeAttribute.negative_rate)),
            unit: "",
            denominator: `n=${asNum(topNegativeAttribute.opinion_denominator)}`,
            note: asNum(topNegativeAttribute.opinion_denominator) < minAttrSupport
              ? `明确评价样本不足 ${minAttrSupport} 条，属小分母待验证线索`
              : `优先从明确评价 n≥${minAttrSupport} 的属性中按负面率排序`,
          }]
        : []),
      { id: "M_MATRIX_CELLS", label: "有效品牌×属性格", value: hmValues.length, formatted: fmtInt(hmValues.length), unit: "格" },
    ],
    charts: [
      ...(hmValues.length >= 2
        ? [
            {
              id: "C_P14_BRAND_ATTR_HEATMAP", pointEvidence: pointsFor('brand_attribute_matrix', hmPointRows, (row) => `${String(row.brand)} · ${String(row.attribute)}`),
              title: "品牌 × 属性净情感热力矩阵（MI19，范围 -1 至 +1）",
              subtitle: "按分句目标归属聚合，绿色偏正向、红色偏负向",
              kind: "heatmap" as const,
              unit: "NSI",
              xLabels: hmAttrs,
              series: [],
              heatmap: {
                xLabels: hmAttrs,
                yLabels: hmBrands,
                values: hmValues,
              },
              evidenceIds: evidenceByModule.get("brand_attribute_matrix") ?? [],
            },
          ]
        : []),
      ...(hmValues.length>0 ? [{
        id:"C_P14_CELL_COUNTS",title:"品牌与属性评价依据",kind:"table" as const,unit:"篇",xLabels:[],series:[],
        pointEvidence:pointsFor("brand_attribute_matrix",hmPointRows,r=>String(r.brand)+" · "+String(r.attribute)),
        table:{columns:["品牌","属性","正 / 负","净情感","样本提示"],rows:hmPointRows.map(r=>[String(r.brand),String(r.attribute),
          String(r.positive ?? "—")+" / "+String(r.negative ?? "—"),asNum(r.net_sentiment).toFixed(2),r.low_support?"低样本":"—"])},
      }]:[]),
      ...(prioritizedAttrs.length
        ? [
            {
              id: "C_P14_ATTR_NEG_RATE", pointEvidence: pointsFor('brand_attribute_matrix', prioritizedAttrs.slice(0, 8), (row) => String(row.attribute)),
              title: "品类属性负面率排行（PR07，%）",
              subtitle: `负面评价 / (正面评价 + 负面评价)；优先展示明确评价 n≥${minAttrSupport}，小分母标注待验证`,
              kind: "horizontal_bar" as const,
              unit: "%",
              xLabels: prioritizedAttrs.slice(0, 8).map((a) => {
                const n = asNum(a.opinion_denominator);
                return `${String(a.attribute)} (n=${n}${n < minAttrSupport ? "·待验证" : ""})`;
              }),
              series: [{ name: "属性负面率 (%)", data: prioritizedAttrs.slice(0, 8).map((a) => Number((asNum(a.negative_rate) * 100).toFixed(1))), color: "#a43837" }],
              evidenceIds: evidenceByModule.get("brand_attribute_matrix") ?? [],
            },
          ]
        : []),
    ],
    evidenceIds: evidenceByModule.get("brand_attribute_matrix") ?? [],
    method: "按转折与标点拆句，在同分句内绑定品牌与属性极性（避免同帖夸 A 贬 B 串味）；净情感指数 = (正-负)/(正+负)。",
    warnings: hmCells.some((c) => c.low_support)
      ? ["部分品牌×属性单元格明确正负评价少于 3 条（低支持量），解读时请结合代表原文。"]
      : [],
  });

  // P14 Usage Scenarios & User Workarounds (PR13, OD16)
  const pr13 = findMetric(p14, "PR13");
  const od16 = findMetric(p14, "OD16");
  const scenRows = asArray(pr13?.data.scenarios).slice(0, 10);
  const demandScenarios=scenRows.slice(0,8).filter(row=>asNum(row.demand_documents)>0)
    .map(row=>({scenario:row.scenario,documents:row.demand_documents,evidence_ref:row.demand_evidence_ref}));
  const workCases = asArray(od16?.data.cases).slice(0, 8);
  const workDocs = asNum(od16?.data.documents);
  const p14ScenState = mapMetricState(pr13?.state ?? od16?.state);
  sectionsById.set("scenario_workaround", {
    id: "scenario_workaround",
    moduleId: "scenario_workaround",
    title: "使用场景需求与用户变通方案",
    description: "区分全部场景提及与场景内主动需求（PR13），并提取用户自制/替代变通方案（OD16）",
    scopeId,
    state: p14ScenState,
    stateMessage: friendlyStateMessage(p14ScenState, pr13?.reason ?? ""),
    engineSource: "Explore P14 (PR13/OD16)",
    unit: "篇",
    denominatorLabel: "有效去重样本",
    sampleCount: pr13?.selected_documents ?? sp.analyzedDocuments,
    metrics: [
      { id: "M_SCEN_COVERED", label: "命中场景文档", value: asNum(pr13?.data.covered_documents), formatted: fmtInt(asNum(pr13?.data.covered_documents)), unit: "篇" },
      ...(scenRows[0]
        ? [{ id: "M_TOP_SCENARIO", label: `核心场景 (${String(scenRows[0].scenario)})`, value: asNum(scenRows[0].documents), formatted: fmtInt(asNum(scenRows[0].documents)), unit: "篇" }]
        : []),
      {
        id: "M_WORKAROUND_DOCS",
        label: "用户变通方案",
        value: workDocs,
        formatted: fmtInt(workDocs),
        unit: "篇",
        denominator: `本研究有效样本（n=${fmtInt(sp.analyzedDocuments)}）`,
        note: `占比 ${fmtPct(asNum(od16?.data.rate))}`,
      },
    ],
    charts: [
      ...(scenRows.length
        ? [
            {
              id: "C_P14_SCENARIOS", pointEvidence: pointsFor('scenario_workaround', scenRows.slice(0, 8), (row) => String(row.scenario)),
              title: "高频使用场景与主动需求分布（PR13，多标签可重叠）",
              kind: "horizontal_bar" as const,
              unit: "篇",
              xLabels: scenRows.slice(0, 8).map((s) => `${String(s.scenario)} (需求 ${asNum(s.demand_documents)})`),
              series: [{ name: "场景提及篇数", data: scenRows.slice(0, 8).map((s) => asNum(s.documents)), color: "#2563eb" }],
              evidenceIds: evidenceByModule.get("scenario_workaround") ?? [],
            },
          ]
        : []),
      ...(demandScenarios.length?[{
        id:"C_P14_SCENARIO_DEMAND",title:"场景中明确提出需求的原文",kind:"table" as const,unit:"篇",xLabels:[],series:[],
        pointEvidence:pointsFor("scenario_workaround",demandScenarios,r=>String(r.scenario)+" · 需求"),
        table:{columns:["场景","主动需求篇数"],rows:demandScenarios.map(r=>[String(r.scenario),asNum(r.documents)])},
      }]:[]),
      ...(workCases.length
        ? [
            {
              id: "C_P14_WORKAROUNDS", pointEvidence: pointsFor('scenario_workaround', workCases, (row) => String(row.category ?? '变通方案')),
              title: "典型用户变通与自制替代方案（OD16，可验证产品机会线索）",
              kind: "table" as const,
              unit: "条",
              xLabels: [],
              series: [],
              table: {
                columns: ["变通类别", "解决状态", "用户做法摘录"],
                rows: workCases.map((w) => [
                  String(w.category ?? ""),
                  w.resolution_status === "resolved" ? "用户自述有效（待验证）" : "绕行使用中（未确认效果）",
                  String(w.excerpt ?? "").slice(0, 120),
                ]),
              },
              evidenceIds: evidenceByModule.get("scenario_workaround") ?? [],
            },
          ]
        : []),
    ],
    evidenceIds: evidenceByModule.get("scenario_workaround") ?? [],
    method: "多标签场景识别区分「普通提及」与「场景内明确需求/痛点」；变通方案基于 DIY、第三方配件与绕行规则抽取，产品改进建议均以「可验证线索」呈现。",
    warnings: ["多标签场景不可直接相加；变通方案属于定性机会线索，建议结合后续用户访谈或小规模测试验证。"],
  });

  const relatedN = explore.semanticContext?.opportunityDocuments;
  const relatedScenarios = explore.semanticContext?.opportunityMetrics?.find((metric) => metric.metric_id === 'PR13');
  const relatedWorkarounds = explore.semanticContext?.opportunityMetrics?.find((metric) => metric.metric_id === 'OD16');
  if (relatedN && relatedScenarios && relatedWorkarounds) {
    const section = sectionsById.get('scenario_workaround')!;
    const denominator = `独立关联样本 N=${relatedN}；不计入核心口碑和声量`;
    section.metrics.push({ id: 'M_RELATED_SAMPLE', label: '机会研究关联样本', value: relatedN, formatted: fmtInt(relatedN), unit: '篇', denominator });
    const needs = explore.semanticContext?.opportunityMetrics?.find((metric) => metric.metric_id === 'PR02');
    if (typeof needs?.data.documents === 'number') section.metrics.push({ id: 'M_RELATED_ACTIVE_NEEDS', label: '关联资料中的主动需求',
      value: needs.data.documents, formatted: fmtInt(needs.data.documents), unit: '篇', denominator });
    const relatedRows = asArray(relatedScenarios.data.scenarios);
    if (relatedRows.length) section.charts.push({ id: 'C_RELATED_SCENARIOS', pointEvidence: pointsFor('scenario_workaround', relatedRows, (row) => String(row.scenario)), title: `关联需求场景（${denominator}）`, kind: 'table', unit: '篇', xLabels: [], series: [],
      table: { columns: ['场景', '提及文档', '明确需求文档', '痛点文档'], rows: relatedRows.map((row) =>
        [String(row.scenario), asNum(row.documents), asNum(row.demand_documents), asNum(row.pain_documents)]) }, evidenceIds: section.evidenceIds });
    const relatedCases = asArray(relatedWorkarounds.data.cases);
    if (relatedCases.length) section.charts.push({ id: 'C_RELATED_WORKAROUNDS', pointEvidence: pointsFor('scenario_workaround', relatedCases.slice(0, 8), (row) => String(row.category ?? '关联变通方案')), title: `关联变通方案（${denominator}）`, kind: 'table', unit: '条', xLabels: [], series: [],
      table: { columns: ['变通类别', '原文做法'], rows: relatedCases.slice(0, 8).map((row) => [String(row.category), String(row.excerpt)]) }, evidenceIds: section.evidenceIds });
    section.warnings.push(denominator);
    section.method += ' 关联样本复用相同场景和变通算子，单独列示分母，保持核心样本指标不变。';
  }

  const bind = (sectionId: string, id: string, row: Record<string, unknown> | undefined) => {
    const metric = sectionsById.get(sectionId)?.metrics.find(m => m.id === id);
    if (!metric || !row) return;
    const point = pointsFor(sectionId, [row], () => metric.label)[0];
    if (point) {
      metric.population = point;
      metric.evidenceIds = point.savedEvidenceIds;
    }
  };
  bind("scope_overview", "M_ANALYZED", {evidence_ref: explore.semanticContext?.roles?.core});
  bind("community_audience", "M_TOP_GROUP", groups[0]);
  bind("topic_clusters", "M_TOP_TOPIC", topicRows[0]);
  bind("discussion_trend", "M_P01_PEAK", peakDayRow);
  bind("discussion_trend", "M_P01_PEAK_DAY", peakDayRow);
  for (const id of ["M_DEMAND_DOCS", "M_DEMAND_RATE"]) bind("active_demand", id, pr02?.data);
  for (const id of ["M_PRICE_DOCS", "M_PRICE_RATE"]) bind("price_purchase", id, pr24?.data);
  cohorts.forEach((row, i) => bind("price_purchase", "M_PRICE_COHORT_" + (i + 1), row));
  bind("brand_competition", "M_BRAND_COV", mi07?.data);
  bind("brand_competition", "M_TOP_BRAND_SOV", brandRows[0]);
  bind("brand_attribute_matrix", "M_TOP_NEG_ATTR", topNegativeAttribute);
  bind("scenario_workaround", "M_TOP_SCENARIO", scenRows[0]);
  applyBreakdowns(sectionsById, breakdowns, (id, row) => pointsFor(id, [{...row}], () => row.label)[0]);
  // A chapter may contain disjoint populations. Chart-level evidence is the
  // union of its own plotted points, never every saved item in the chapter.
  for (const section of sectionsById.values()) for(const chart of section.charts){
    if (!chart.pointEvidence && !chart.series.some(series=>series.pointEvidence)) continue;
    const refs=[...(chart.pointEvidence ?? []),...chart.series.flatMap(series=>series.pointEvidence ?? [])];
    chart.evidenceIds=[...new Set(refs.flatMap(point=>point?.savedEvidenceIds ?? []))];
  }
  if(sp.sampleUnit==="article_event") {
    for(const [id, section] of sectionsById) if(!newsExploreModules.has(section.moduleId)) sectionsById.delete(id);
  }
  const review=explore.semanticContext?.consumer;
  const accounts:NonNullable<AdaptedAnalysisBundle['accounts']>=[];
  if(review && archiveRuntime){
    const examples=[];
    for(let start=0;start<review.examples.length;start+=4){
      const batch=review.examples.slice(start,start+4);
      const resolved=await Promise.all(batch.map(e=>pullEvidenceRef('consumer',e.ref.id,'消费者经历 · '+e.day,e.product||e.community,2,e.ref.member_count)));
      for(const [index,save] of resolved.entries()){
        save?.();
        const event=batch[index];
        const saved=savedEvidenceByRef.get('consumer:'+event.ref.id);
        if(saved?.length) examples.push({...event,saved});
      }
    }
    const trace=review.trace?{...review.trace,matches:review.trace.matches.map(m=>({...m})),clusters:review.trace.clusters.map(c=>({...c}))}:undefined;
    const comparison=review.comparison?{...review.comparison,factors:review.comparison.factors.map(f=>({...f}))}:undefined;
    if(trace){
      const rows=[...trace.matches,...trace.clusters,...(comparison?.factors??[])];
      for(let start=0;start<rows.length;start+=4){
        const group=rows.slice(start,start+4);
        const resolved=await Promise.all(group.map(m=>pullEvidenceRef('consumer',('example' in m?m.example:m.ref).id,'跨案例语义核查',undefined,1,1)));
        group.forEach((m,i)=>{
          resolved[i]?.();
          m.saved=savedEvidenceByRef.get('consumer:'+('example' in m?m.example:m.ref).id);
        });
      }
      trace.matches=trace.matches.filter(m=>m.saved?.length);
      trace.clusters=trace.clusters.filter(m=>m.saved?.length);
    }
    if(comparison)comparison.factors=comparison.factors.filter(f=>f.saved?.length);
    accounts.push({scopeId,review:{...review,comparison,trace,examples}});
  }
  for (const id of missingRefs) {
    sectionsById.get(id)?.warnings.push("部分原文暂未取回，已保留统计口径。可在恢复访问后重新核查成员。");
  }
  return {
    scopes: [scope],
    sectionsById, accounts,
    evidence,
    dataVersion: explore.dataVersion,
    studyId: explore.studyId,
  };
}

// ---------------- 3. Project L1/L2/L3 Adapter ----------------

export async function adaptProjectL1L2L3Analysis(
  pool: Pool,
  actor: Actor,
  projectId: string,
  lang: "zh" | "en",
): Promise<AdaptedAnalysisBundle> {
  const [l1, l2, l3Res] = await Promise.all([
    runL1ResearchOverview(pool, actor, projectId, { lang }),
    runL2ResearchComparison(pool, actor, projectId, { lang }).catch(() => null),
    listResearchTasks(pool, actor, projectId).catch(() => ({ dataVersion: "", tasks: [] })),
  ]);
  const l3Tasks = l3Res.tasks;

  const scopeId = "S_PROJ";
  const scale = l1.analyses.scale.data;
  const scope: ReportScopeSummary = {
    id: scopeId,
    sourceKind: "project",
    sourceLabel: `研究项目：${l1.projectName}`,
    query: l1.scope.selectedTargetKeys.join(", ") || "项目有效研究范围",
    range: {
      from: l1.scope.from,
      to: l1.scope.to,
      activeDays: l1.analyses.trend.data.points.length,
    },
    dataVersion: l1.dataVersion,
    matchedCount: scale.deduplicatedContentCount,
    matchedUnit: "去重内容",
    matchedStatus: "exact",
    analyzedCount: scale.deduplicatedContentCount,
    analyzedUnit: "去重内容",
    samplingNote: `主帖 ${scale.postsCount} 条 + 已采评论 ${scale.commentsCount} 条 + 文章 ${scale.articlesCount} 条（平台报告评论 ${scale.reportedPlatformCommentsSum} 条单列）。`,
    engineLabel: "项目 L1/L2/L3 分析引擎",
    projectId,
  };

  const evidence: ReportEvidenceItem[] = [];
  for (const item of l1.analyses.topContent.data.items.slice(0, 10)) {
    evidence.push({
      id: `E-${String(evidence.length + 1).padStart(2, "0")}`,
      scopeId,
      moduleId: "scope_overview",
      groupLabel: item.communityName ?? item.platform,
      title: item.title ?? "",
      excerpt: (item.cleanExcerpt ?? item.title ?? "").slice(0, 420),
      sourceLabel: item.platform.toUpperCase(),
      platform: item.platform,
      community: item.communityName,
      author: item.authorHandle,
      publishedAt: item.publishedAt,
      url: item.url,
      documentId: item.id,
      reason: "项目内高互动代表内容",
    });
  }

  const sectionsById = new Map<string, ReportSectionData>();

  const objRows = l1.analyses.keywords.data.rows;
  if (objRows.length > 0) {
    sectionsById.set("competitor_comparison", {
      id: "competitor_comparison",
      moduleId: "competitor_comparison",
      title: "多对象与竞品声量对比",
      description: "基于项目 L1/L2 引擎的对象声量、独占讨论与重叠分析",
      scopeId,
      state: objRows.length >= 2 ? "ready" : "exploratory",
      stateMessage: objRows.length >= 2 ? `已对比 ${objRows.length} 个研究对象的声量与独占比例。` : "当前项目仅包含单一对象，展示基础声量分布。",
      engineSource: l2 ? "Project L2 Comparison" : "Project L1 Objects",
      unit: "条",
      denominatorLabel: "项目去重样本",
      sampleCount: scale.deduplicatedContentCount,
      metrics: objRows.slice(0, 4).map((r, i) => ({
        id: `M_L2_OBJ_${i + 1}`,
        label: r.label,
        value: r.contentCount,
        formatted: fmtInt(r.contentCount),
        unit: `条（独占 ${fmtInt(r.exclusiveCount)}）`,
      })),
      charts: [
        {
          id: "C_L2_OBJECTS",
          title: "研究对象声量对比",
          kind: "horizontal_bar",
          unit: "条",
          xLabels: objRows.map((r) => r.label),
          series: [
            { name: "总声量", data: objRows.map((r) => r.contentCount), color: "#0f766e" },
            { name: "独占讨论", data: objRows.map((r) => r.exclusiveCount), color: "#2563eb" },
          ],
        },
      ],
      evidenceIds: evidence.slice(0, 4).map((e) => e.id),
      method: "基于项目 L1/L2 采集目标/批次分组去重对比，含独占讨论与差异分析。",
      warnings: [],
    });
  }

  // Also include completed L3 sentiment/topic summary if available
  const latestSent = l3Tasks.find((t) => t.taskType === "sentiment" && t.status === "succeeded" && t.summary);
  if (latestSent?.summary && "distribution" in latestSent.summary) {
    const dist = asArray<{ label: string; count: number; sharePct: number }>(
      (latestSent.summary as { distribution?: unknown }).distribution,
    );
    sectionsById.set("sentiment_reputation", {
      id: "sentiment_reputation",
      moduleId: "sentiment_reputation",
      title: "消费者口碑与情感态度（项目 L3）",
      description: "基于项目 L3 情感分析任务的极性分布",
      scopeId,
      state: "ready",
      stateMessage: `复用项目 L3 情感分析结果（有效样本 ${latestSent.sampleCount} 条）。`,
      engineSource: "Project L3 Sentiment",
      unit: "条",
      denominatorLabel: `L3 任务样本 N=${latestSent.sampleCount}`,
      sampleCount: latestSent.sampleCount,
      metrics: dist.map((d) => ({
        id: `M_L3_SENT_${d.label.toUpperCase()}`,
        label: d.label,
        value: d.count,
        formatted: fmtInt(d.count),
        unit: `条 (${d.sharePct.toFixed(1)}%)`,
      })),
      charts: [
        {
          id: "C_L3_SENT",
          title: "项目 L3 情感分布",
          kind: "horizontal_bar",
          unit: "条",
          xLabels: dist.map((d) => d.label),
          series: [{ name: "样本数", data: dist.map((d) => d.count), color: "#0f766e" }],
        },
      ],
      evidenceIds: evidence.slice(0, 4).map((e) => e.id),
      method: `项目 L3 情感任务（算法 ${latestSent.algorithmVersion}，未判情感单列）。`,
      warnings: [],
    });
  }

  return {
    scopes: [scope],
    sectionsById,
    evidence,
    dataVersion: l1.dataVersion,
  };
}

// ---------------- 4. Intel Monitor Adapter (F04 Continuous Tracking) ----------------

export async function adaptMonitorAnalysis(
  pool: Pool,
  actor: Actor,
  monitorId: string,
  days = 14,
): Promise<AdaptedAnalysisBundle> {
  const [ov, postsRes] = await Promise.all([
    getMonitorOverview(pool, actor, monitorId, { days }),
    listMonitorPosts(pool, actor, monitorId, { days, limit: 12 }),
  ]);

  const scopeId = "S_MON";
  const scope: ReportScopeSummary = {
    id: scopeId,
    sourceKind: "monitor",
    sourceLabel: `持续监测器：${ov.monitor.name}`,
    query: ov.monitor.name,
    range: { from: ov.window.from, to: ov.window.to, activeDays: ov.timeline.length },
    dataVersion: `monitor:${monitorId}:${ov.window.to.slice(0, 13)}`,
    matchedCount: ov.coverage.sampleSize,
    matchedUnit: "监测样本",
    matchedStatus: "exact",
    analyzedCount: ov.coverage.sampleSize,
    analyzedUnit: "监测样本",
    samplingNote: `覆盖 ${ov.coverage.activeSources}/${ov.coverage.totalSources} 个活跃来源，窗口 ${days} 天。`,
    engineLabel: "Intel 监测与 Rollup 分析引擎",
    monitorId,
    projectId: ov.monitor.projectId,
  };

  const evidence: ReportEvidenceItem[] = postsRes.items.slice(0, 8).map((p, idx) => ({
    id: `E-${String(idx + 1).padStart(2, "0")}`,
    scopeId,
    moduleId: "monitor_tracking",
    groupLabel: p.communityName ?? p.platform,
    title: p.title ?? "",
    excerpt: (p.cleanExcerpt ?? p.title ?? "").slice(0, 420),
    sourceLabel: `${p.platform.toUpperCase()} 监测样本`,
    platform: p.platform,
    community: p.communityName,
    author: p.authorHandle,
    publishedAt: p.publishedAt,
    url: p.url,
    documentId: p.id,
    reason: "监测窗口高热代表帖",
  }));

  const sectionsById = new Map<string, ReportSectionData>();
  sectionsById.set("monitor_tracking", {
    id: "monitor_tracking",
    moduleId: "monitor_tracking",
    title: "持续监测窗口与外链意图",
    description: "监测窗口规模、环比趋势、意图分布与高频外链域名",
    scopeId,
    state: ov.coverage.sampleSize > 0 ? "ready" : "insufficient_data",
    stateMessage: ov.coverage.sampleSize > 0
      ? `监测窗口内累计 ${fmtInt(ov.kpis.posts.current)} 篇主帖与 ${fmtInt(ov.kpis.comments.current)} 条评论。`
      : "当前监测窗口暂无已入库样本，请核查监测器调度与来源状态。",
    engineSource: "Intel Rollup & Analytics",
    unit: "条",
    denominatorLabel: `${days} 天监测窗口`,
    sampleCount: ov.coverage.sampleSize,
    metrics: [
      { id: "M_MON_POSTS", label: "窗口主帖数", value: ov.kpis.posts.current, formatted: fmtInt(ov.kpis.posts.current), unit: "篇" },
      { id: "M_MON_COMMENTS", label: "窗口评论数", value: ov.kpis.comments.current, formatted: fmtInt(ov.kpis.comments.current), unit: "条" },
      { id: "M_MON_ENG", label: "总互动量", value: ov.kpis.totalEngagement.current, formatted: fmtInt(ov.kpis.totalEngagement.current), unit: "" },
      { id: "M_MON_DEPTH", label: "平均讨论深度", value: ov.kpis.discussionDepth, formatted: ov.kpis.discussionDepth.toFixed(2), unit: "评/帖" },
    ],
    charts: [
      ...(ov.timeline.length
        ? [
            {
              id: "C_MON_TREND",
              title: "监测窗口讨论趋势",
              kind: "line" as const,
              unit: "篇",
              xLabels: ov.timeline.map((t) => t.bucketAt.slice(5, 16).replace("T", " ")),
              series: [{ name: "主帖数", data: ov.timeline.map((t) => t.postCount), color: "#0f766e" }],
            },
          ]
        : []),
      ...(ov.geoCitedDomains.length
        ? [
            {
              id: "C_MON_DOMAINS",
              title: "高频引用外链域名",
              kind: "horizontal_bar" as const,
              unit: "次",
              xLabels: ov.geoCitedDomains.slice(0, 10).map((d) => d.domain),
              series: [{ name: "引用次数", data: ov.geoCitedDomains.slice(0, 10).map((d) => d.count), color: "#2563eb" }],
            },
          ]
        : []),
    ],
    evidenceIds: evidence.map((e) => e.id),
    method: "基于监测器关联来源与 Rollup 聚合，作者统计仅反映样本内活跃账号。",
    warnings: [],
  });

  return {
    scopes: [scope],
    sectionsById,
    evidence,
    dataVersion: scope.dataVersion,
  };
}
