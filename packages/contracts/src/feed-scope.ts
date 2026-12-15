import type { ReportFeedSelection } from "./reports";

export const SOURCE_GROUPS = {
  'ai-firsthand': { zh: 'AI 一手与研发', en: 'AI Firsthand' },
  'dev-infra': { zh: '工程与基础', en: 'Dev & Infra' },
  'tech-media': { zh: '科技与数码', en: 'Tech Media' },
  science: { zh: '科研与科普', en: 'Science' },
  'public-affairs': { zh: '公共与文化', en: 'Public Affairs' },
  'design-visual': { zh: '设计与视觉', en: 'Design & Visual' },
  lifestyle: { zh: '生活与旅行', en: 'Lifestyle' },
  'social-trends': { zh: '热榜与趋势', en: 'Social Trends' },
} as const;

function groupLabel(key?:string) {
  return key && Object.hasOwn(SOURCE_GROUPS,key) ? SOURCE_GROUPS[key as keyof typeof SOURCE_GROUPS].zh : key;
}

/** A card can acquire new engagement while keeping its ordered content selection. */
export function feedVersionParts(version?:string) {
  const match=/^feed:(latest|hot|digest|stream|hot-v2):[\dT:.Z-]+:([a-f0-9]{20})(?::metrics:([a-f0-9]{20}))?$/.exec(version??"");
  return match ? {selection:match[2],metrics:match[3]} : null;
}

export type BulletinView = "latest" | "hot" | "digest";
export interface BulletinScope {
  storyView: BulletinView;
  customWindow?: {from:string; to:string};
  topicLabel?: string;
  storyDate?: string | null;
  sourceGroup?: string;
  feedSelection?: ReportFeedSelection;
}

const textFields = ["channelScope","platform","sourceId","language","tier","term","topicId","bucketFrom","bucketTo",
  "insightTier","insightSourceGroup","insightLanguage","insightSourceId","asOf"] as const;

/** The topic field is always a user-specified search. Channel names are display metadata. */
export function bulletinPath({storyView,storyDate,sourceGroup,feedSelection}: BulletinScope) {
  const sp = new URLSearchParams({template:"industry",from:"feed",storyView});
  if (storyView === "digest" && storyDate) sp.set("storyDate",storyDate);
  if (sourceGroup) sp.set("sourceGroup",sourceGroup);
  if (feedSelection) {
    for (const key of textFields) {
      const value = feedSelection[key];
      if (value) sp.set("feed."+key,value);
    }
    for (const key of ["includeTrends","diverse"] as const) {
      if (typeof feedSelection[key] === "boolean") sp.set("feed."+key,String(feedSelection[key]));
    }
  }
  return "/reports/new?" + sp;
}

export function readBulletinPath(sp: URLSearchParams): BulletinScope & {topic:string} {
  const incoming = sp.get("from")==="feed";
  const legacy = incoming && !sp.has("storyView");
  const raw = sp.get("storyView") || (legacy ? sp.get("view") : "");
  const storyView = raw === "hot" || raw === "digest" ? raw : "latest";
  const storyDate = storyView === "digest" ? sp.get("storyDate") || (legacy ? sp.get("date") : null) : null;
  const sourceGroup = sp.get("sourceGroup") || undefined;
  const topic = sp.get("topic") || "";
  if (!incoming) return {storyView,storyDate,sourceGroup,topic};
  const selection:Record<string, string | boolean> = {};
  for (const key of textFields) {
    const value = sp.get("feed."+key);
    if (value) selection[key]=value;
  }
  for (const key of ["includeTrends","diverse"]) {
    const value = sp.get("feed."+key);
    if (value==="true" || value==="false") selection[key]=value==="true";
  }
  if (legacy && sp.get("language")) selection.language=sp.get("language")!;
  selection.channelScope ||= "info";
  const labels = sourceGroup && Object.hasOwn(SOURCE_GROUPS,sourceGroup)
    ? Object.values(SOURCE_GROUPS[sourceGroup as keyof typeof SOURCE_GROUPS]) : [sourceGroup];
  return {storyView,storyDate,sourceGroup,feedSelection:selection,
    topic:legacy && sourceGroup && labels.some(label => topic === label + " 行业简报") ? "" : topic};
}

/** No page ids, absolute cutoff, temporary cluster id or account credentials in an automation link. */
export function feedPlanPath(scope:BulletinScope,hours?:number) {
  const selection = scope.feedSelection ?? {};
  const sp = new URLSearchParams(bulletinPath({
    storyView:scope.storyView==="hot" || selection.cards?.kind==="hot-v2" ? "hot" : "latest",
    sourceGroup:scope.sourceGroup,
    feedSelection:{...selection,cards:undefined,asOf:undefined,bucketFrom:undefined,bucketTo:undefined,topicId:undefined},
  }).split("?")[1]);
  sp.set("tab","automation");
  sp.set("source","stories");
  sp.set("hours",String(hours ?? (selection.cards ? feedHours(selection.cards) :
    scope.storyView==="digest" ? 24 : scope.storyView==="hot" ? 48 : 168)));
  if(selection.cards || selection.topicId || selection.bucketFrom || selection.bucketTo) sp.set("rollingScope","true");
  return "/settings?"+sp;
}

export function feedHours(cards: NonNullable<ReportFeedSelection["cards"]>) {
  if (cards.kind === "stream") return cards.mode === "explore" ? 120 : 72;
  return cards.window === "7d" ? 168 : cards.window === "24h" ? 24 : cards.window === "6h" ? 6 : 48;
}

export function describeBulletin({storyView,storyDate,sourceGroup,customWindow,topicLabel,feedSelection:s}: BulletinScope, filtersOnly = false) {
  const cards = s?.cards;
  const mode = cards?.mode === "hot" ? "热门讨论推荐" : cards?.mode === "explore" ? "探索推荐" : cards?.mode === "following" ? "关注推荐" : "个性化推荐";
  const stamp = (s:string) => s.replace("T"," ").slice(0,16);
  const view = cards ? (cards.kind === "hot-v2" ? "互动热榜" : mode) + " · " + feedHours(cards) + " 小时 · 当前页 " + cards.ids.length + " 条" :
    storyView === "digest" ? (storyDate ?? "最近一期") + " 日报 · 上海时间 08:00 截止，前 24 小时" :
    customWindow ? (storyView === "hot" ? "事件热榜" : "精选") + " · " + stamp(customWindow.from) + " 至 " + stamp(customWindow.to) + " UTC（截止不含）" :
    storyView === "hot" ? "事件热榜 · 48 小时" : "精选 · 7 天";
  const channel = s?.channelScope === "social" ? "社媒" : s?.channelScope === "all" ? "跨平台" : "资讯";
  const utc = (value:string) => Number.isFinite(Date.parse(value)) ? stamp(new Date(value).toISOString()) : value;
  const bucket = s?.bucketFrom && s.bucketTo ? utc(s.bucketFrom) + " 至 " + utc(s.bucketTo) + " UTC（截止不含）" : "";
  const platform = s?.platform && ({x:"X",bluesky:"Bluesky",reddit:"Reddit",web:"Web"})[s.platform];
  const tier = (value?:string) => value === "T1_5" ? "T1.5" : value;
  const name = topicLabel || (s?.topicId === "other" ? "其他" : s?.topicId?.replace(/^(?:cooc|topic)-/,"第 ")?.replace(/^第 (\d+)$/,"第 $1 组"));
  const lang = (value?:string) => value === "en" ? "英文" : value === "zh" ? "中文" : value;
  return [channel,!filtersOnly && view,platform,groupLabel(sourceGroup),tier(s?.tier),lang(s?.language),
    cards?.kind === "stream" && (cards.includeNews ? "包含新闻稿" : "排除新闻稿"),
    s?.sourceId && "指定来源",s?.term && "关键词 " + s.term,s?.topicId && "主题 " + name,
    tier(s?.insightTier),lang(s?.insightLanguage),groupLabel(s?.insightSourceGroup),
    s?.insightSourceId && "指定代表来源",bucket].filter(Boolean).join(" · ");
}
