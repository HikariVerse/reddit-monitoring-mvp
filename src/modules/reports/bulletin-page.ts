import type { Pool } from "pg";
import type { Actor } from "../../../packages/contracts/src/access";
import type { ReportEvidencePopulation, ReportRunCreateInputType } from "../../../packages/contracts/src/reports";
import type { AdaptedAnalysisBundle, ReportEvidenceItem, ReportMetricDatum, ReportScopeSummary, ReportSectionData } from "./types";
import { selectCardPage, onlyFeedMetricsChanged } from "./bulletin-selection";

export function savedPoint(studyId: string, evidenceId: string, label: string, total: number, ids: string[]): ReportEvidencePopulation {
  return {snapshotOnly: true, studyId, evidenceId, label, total, savedEvidenceIds: ids};
}

export function activityRange(times: string[]) {
  const dates = times.slice().sort();
  return {from: dates[0] ?? null, to: dates.at(-1) ?? null, activeDays: new Set(dates.map(d => d.slice(0, 10))).size};
}

// Work inside a platform. A current feed page is a selected set, not an
// estimate of reach. Preserve the entire comparator set for offline checks.
function discussionLead(
  rows: Awaited<ReturnType<typeof selectCardPage>>["selected"],
  evidence: ReportEvidenceItem[], version: string,
): ReportMetricDatum | undefined {
  const byPlatform = new Map<string, Array<{n: number; entry: ReportEvidenceItem}>>();
  for (const [index, row] of rows.entries()) {
    if (row.metricComments == null || row.metricComments < 0) continue;
    const members = byPlatform.get(row.platform) ?? [];
    members.push({n:row.metricComments,entry:evidence[index]});
    byPlatform.set(row.platform,members);
  }
  const group = [...byPlatform.values()].filter(items => items.length > 1)
    .sort((a,b) => b.length - a.length)[0];
  if (!group) return;
  const sorted = group.slice().sort((a,b) => b.n - a.n);
  const {n,entry} = sorted[0];
  if (n === sorted.at(-1)!.n) return;
  const middle = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[middle].n : (sorted[middle].n + sorted[middle-1].n) / 2;
  const name = ({reddit:"Reddit",x:"X",bluesky:"Bluesky",web:"Web"} as Record<string,string>)[entry.platform] ?? entry.platform;
  const peers = rows.filter(r => r.platform === entry.platform).length;
  const ties = sorted.filter(r => r.n === n).length;
  const ids = sorted.map(m => m.entry.id);
  const cohort = `${name} 有回复记录的 ${sorted.length}/${peers} 条`;
  return {
    id:"M_LEAD_CARD", label:name + " · 单条最高回复数", value:n, formatted:String(n), unit:"条",
    denominator:cohort, evidenceIds:ids, population:savedPoint(version,"replies:peak",entry.title,1,[entry.id]),
    supporting:[savedPoint(version,"replies:cohort",cohort,sorted.length,ids)],
    observation:{
      labelEn:name + " · most replies on this page",
      zh:`本页 ${name} 有 ${sorted.length}/${peers} 条记录了回复数，中位数为 ${median}。` +
        `「${entry.title.slice(0,96)}」收录时有 ${n} 条回复，${ties > 1 ? "与另 " + (ties - 1) + " 条并列" : ""}为本组最高。讨论量不代表认同。`,
      en:`Reply counts were available for ${sorted.length} of ${peers} ${name} posts on this page (median ${median}). “${entry.title.slice(0,96)}” ` +
        `had ${n} replies at collection, ${ties > 1 ? "tied for " : ""}the most in this group. Replies do not imply agreement.`,
      checkZh:"先读高回复帖，区分用户在咨询、反对还是分享经验。再与同平台、相近发布时间的帖子和售前咨询记录交叉核实。",
      checkEn:"Check whether replies are questions, objections or experiences. Compare posts of a similar age and sales enquiries.",
    },
  };
}

export async function adaptCardPage(pool: Pool, actor: Actor, req: ReportRunCreateInputType): Promise<AdaptedAnalysisBundle> {
  const { selected, from, to, scope, sourceCount, excluded, unavailable, version } = await selectCardPage(pool, actor, req);
  const hot = req.feedSelection?.cards?.kind === "hot-v2";
  const update = onlyFeedMetricsChanged(req.expectedFeedVersion,version)
    ? (req.language === "en" ? "Engagement changed after preview. The report uses updated counts for the same posts." :
        "预检后互动数已变化，本报告使用同一批条目的最新收录值。") : "";
  const title = (row: typeof selected[number]) => row.title || row.cleanExcerpt?.slice(0, 120) || "无标题";
  const n = selected.length;
  const missing = selected.filter(row => !row.publishedAt).length;
  const page: ReportScopeSummary = {
    id: "S1", sourceKind: "stories", sourceLabel: scope, query: req.topic || "所选页面",
    requestedWindow: {from, to}, range: activityRange(selected.map(row => row.publishedAt ?? row.firstFetchedAt)),
    dataVersion: version, matchedCount: n, matchedUnit: "条", matchedStatus: "exact", analyzedCount: n, analyzedUnit: "条",
    samplingNote: update + `按本页顺序核对，纳入 ${n} 条，关键词排除 ${excluded} 条，失效或不可见 ${unavailable} 条。` +
      (missing ? `${missing} 条无发布时间，使用首次收录时间。` : "") +
      (hot ? "互动量随时间更新，跨平台不可直接比较。" : "页面受个人偏好和已读记录影响。"),
    engineLabel: hot ? "互动热榜 · 本页快照" : "推荐流 · 本页快照",
    researchAccess: {onlineDocumentIds: selected.map(row => row.id)},
  };
  const evidence: ReportEvidenceItem[] = selected.map((row, i) => ({
    id: "E-" + String(i + 1).padStart(2, "0"), scopeId: page.id, moduleId: "industry_events", groupLabel: row.platform,
    title: title(row), excerpt: (row.cleanExcerpt || title(row)).slice(0, 640), sourceLabel: row.sourceLabel,
    platform: row.platform, community: row.communityName, author: row.author?.handle, publishedAt: row.publishedAt,
    ...(row.metricComments != null ? {engagement:{replies:row.metricComments}} : {}),
    url: row.url, documentId: row.id, reason: (row.titleFromLink ? "链接卡片标题，原帖无正文。" : "") + `当前页第 ${req.feedSelection!.cards!.ids.indexOf(row.id) + 1} 条，按页面顺序保留。` +
      (row.metricsFetchedAt && row.metricComments != null ? "回复数采集于 " + row.metricsFetchedAt + "。" : ""),
  }));
  const ids = evidence.map(e => e.id);
  const platforms = [...new Set(selected.map(r => r.platform))];
  const common = {
    scopeId: page.id, state: n ? "ready" as const : "insufficient_data" as const, engineSource: page.engineLabel,
    unit: "条", denominatorLabel: "本页可见且匹配的内容", sampleCount: n,
    warnings: [...(update ? [update] : []), "当前页仅用于线索核查，无法据此推断全平台的排名或偏好。"],
  };
  const overview: ReportSectionData = {
    ...common, id: "scope_overview", moduleId: "scope_overview", pinned: true,
    title: "本页覆盖范围", description: scope,
    stateMessage: `纳入 ${n} 条内容，涉及 ${sourceCount} 个来源。`,
    metrics: [
      {id: "M_PAGE_ITEMS", label: "本页纳入", value: n, formatted: String(n), unit: "条"},
      {id: "M_SOURCES", label: "来源", value: sourceCount, formatted: String(sourceCount), unit: "个"},
    ],
    charts: platforms.length < 2 ? [] : [{
      id: "C_PAGE_PLATFORMS", title: "纳入条目所属平台", kind: "horizontal_bar", unit: "条", denominator: `本页 N=${n}`,
      xLabels: platforms, series: [{name: "条数", data: platforms.map(p => selected.filter(r => r.platform === p).length)}],
      pointEvidence: platforms.map(p => {
        const members = evidence.filter(e => e.platform === p).map(e => e.id);
        return savedPoint(version, "platform:" + p, p, members.length, members);
      }),
    }],
    evidenceIds: ids, method: page.samplingNote,
  };
  const lead = evidence[0];
  const points = evidence.map((e, i) => savedPoint(version, "card:" + i, e.title, 1, [e.id]));
  const chapter: ReportSectionData = {
    ...common, id: "industry_events", moduleId: "industry_events",
    title: hot ? "互动热榜中的讨论" : "推荐页中的线索", description: "按入选条目逐一复核原文及互动记录",
    stateMessage: "保留页面顺序，互动数以生成时已收录的数据为准。",
    metrics: lead ? [discussionLead(selected, evidence, version) ?? {
      id: "M_LEAD_CARD", label: "首条可核查线索", value: lead.title, formatted: lead.sourceLabel, unit: "",
      evidenceIds: [lead.id], population: points[0], denominator: `本页 ${n} 条中的 1 条`,
      observation: {
        labelEn: "First selected item",
        zh: `${lead.sourceLabel} 的「${lead.title.slice(0, 100)}」是本页首条纳入的内容。` +
          (selected[0].titleFromLink ? "这是外链标题，未附发帖者评论。" : "") +
          (selected[0].metricComments != null ? `收录时记录了 ${selected[0].metricComments} 条回复，回复量无法说明赞同程度。` : "暂缺回复数。"),
        en: `The first selected item was “${lead.title.slice(0, 100)}” from ${lead.sourceLabel}. Its position only describes this page.`,
        checkZh: "阅读原帖和不同立场的回复，再在同平台、相近发布时间的帖子中核对是否反复出现。",
        checkEn: "Read the thread and contrasting replies. Check similar posts on the same platform over the same period.",
      },
    }] : [],
    charts: [{
      id: "C_PAGE_MEMBERS", title: "原文和收录时的互动", kind: "table", unit: "条", xLabels: [], series: [],
      table: {
        columns: ["内容", "平台", "来源", "发布 (UTC)", "回复", "赞", "分数"],
        rows: selected.map(row => [title(row), row.platform, row.sourceLabel, row.publishedAt?.slice(0, 16).replace("T", " ") ?? "—",
          row.metricComments ?? "—", row.metricLikes ?? "—", row.metricScore ?? "—"]),
      }, evidenceIds: ids, pointEvidence: points,
    }],
    evidenceIds: ids, method: "回复比较选取本页有回复记录最多的平台，样本至少两条且回复数有差异时展示。帖子发布时长不同，回复、点赞与平台分数是不同指标。横线表示未收录，零为实际记录值。",
  };
  return {scopes: [page], dataVersion: version, evidence, sectionsById: new Map([[overview.id, overview], [chapter.id, chapter]])};
}
