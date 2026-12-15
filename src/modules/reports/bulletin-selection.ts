import { createHash } from "node:crypto";
import type { Pool } from "pg";
import type { Actor } from "../../../packages/contracts/src/access";
import type { ReportRunCreateInputType, ResourceDiscoverRequestType } from "../../../packages/contracts/src/reports";
import { describeBulletin, feedHours } from "../../../packages/contracts/src/feed-scope";
import { canonical } from "../../shared/canonical";
import { fail } from "../../shared/errors";
import { matchesResearchTerm, parseResearchQuery } from "../../shared/text/research-query";
import { contentVisibility } from "../collection/index";
import { readStoryWindow, computeStoryInsights, selectStoryFeed, storyDrilldown, queryFeedCandidates } from "../content/index";

type Request = ReportRunCreateInputType | ResourceDiscoverRequestType;

export function bulletinSearch(req: Request) {
  const raw = req.topic?.trim() ?? "";
  const terms = req.retrievalPlan ? [
    ...parseResearchQuery({ topic: raw, retrievalPlan:req.retrievalPlan }).coreTerms, ...req.retrievalPlan.aliases,
  ] : req.retrievalWidth === "exact" && raw ? [raw] : raw.split(/[\s,，/：:·]+/).filter(Boolean);
  const exclusions = req.retrievalPlan?.exclusions ?? [];
  const matches = (text:string) => (!terms.length || terms.some(term => matchesResearchTerm(text,term))) &&
    !exclusions.some(term => matchesResearchTerm(text,term));
  return {terms, exclusions, matches};
}

function cutoff(req:Request) {
  if (!req.feedSelection?.asOf) return Date.now();
  const time = Date.parse(req.feedSelection.asOf);
  if (!Number.isFinite(time) || time > Date.now()) fail(422,"invalid_feed_cutoff");
  return time;
}

export function selectionVersion(kind:string, from:string, to:string, req:Request, items:unknown[]) {
  // report_run.plan_json is JSONB. Insertion order is deliberately not part of the version.
  const hash = createHash("sha256").update(canonical({from, to, group:req.sourceGroup || undefined,
    topic:req.topic?.trim() || "", retrieval:req.retrievalPlan, width:req.retrievalWidth ?? "balanced",
    selection:req.feedSelection ? {...req.feedSelection, asOf:undefined} : undefined, items})).digest("hex").slice(0,20);
  return "feed:" + kind + ":" + to + ":" + hash;
}

/** Use the same ordered event universe and insight predicates as the public list. */
export async function selectBulletin(pool:Pool, actor:Actor, req:Request) {
  const view = req.storyView ?? "latest";
  const selection = req.feedSelection;
  if (selection?.cards || selection?.channelScope==="social" && view==="digest") fail(422,"invalid_story_view");
  if (view==="digest" && (req.from || req.to)) fail(422,"digest_has_fixed_window");
  const now = view === "digest" ? Date.now() : cutoff(req);
  const query = {
    channelScope:selection?.channelScope ?? "info", view, ...selection,
    sourceGroup:req.sourceGroup || undefined, date:view==="digest" ? req.storyDate ?? undefined : undefined,
    language:selection?.language ?? ("languages" in req ? req.languages?.[0] : undefined),
  } as const;
  const win = await readStoryWindow(pool,actor,query,now,contentVisibility,
    req.from || req.to ? {from:req.from,to:req.to} : undefined);
  const topics = query.topicId || query.term ? computeStoryInsights(win,query,now) : undefined;
  const size = view==="latest" ? win.latest.length : win.hottest.length;
  const drill = storyDrilldown(query,topics);
  const list = selectStoryFeed(win,view,size,0,query.diverse!==false && !query.sourceId,drill).items;
  const {terms,exclusions,matches}=bulletinSearch(req);
  const stories = list.filter(story=>matches(story.representative.title + " " + (story.excerpt ?? "")));
  const keys = new Set(stories.map(s=>s.storyKey));
  const window = {...win, latest:win.latest.filter(s=>keys.has(s.storyKey)), hottest:win.hottest.filter(s=>keys.has(s.storyKey)),
    totalRankedCount: stories.length};
  const {insights,keywordStoryKeys,topicStoryKeys}=computeStoryInsights(window,{view,sourceGroup:query.sourceGroup,lang:"language" in req && req.language==="en"?"en":"zh"},now);
  const sourceIds = new Set(stories.flatMap(s=>win.metaByStoryKey.get(s.storyKey)?.participatingSourceIds ?? [s.representative.sourceId]));
  const dates = stories.map(s=>new Date(win.metaByStoryKey.get(s.storyKey)?.eventTimeMs ?? Date.parse(s.updatedAt)).toISOString()).sort();
  const label = describeBulletin({storyView:view,storyDate:view==="digest"?win.to.slice(0,10):null,
    customWindow: req.from || req.to ? {from:win.from,to:win.to} : undefined,
    topicLabel:topics?.insights.topics.items.find(t=>t.topicId===query.topicId)?.label,
    sourceGroup:req.sourceGroup,feedSelection:selection});
  const version = selectionVersion(view,win.from,win.to,req,stories.map(s=>[s.storyKey,s.representative,s.related,s.excerpt,s.updatedAt,s.sourceCount,s.heat48h,
    win.metaByStoryKey.get(s.storyKey)?.participatingSourceIds.slice().sort()]));
  return {view,win,stories,list,terms,exclusions,matches,insights,keywordStoryKeys,topicStoryKeys,sourceIds,dates,label,version,
    capped:win.totalRankedCount > size, count:size, filtered:!!drill || Boolean(terms.length || exclusions.length)};
}

/** A feed refresh marks cards seen. Re-check the selected records, never rank
 * a second personalized list or accept client-supplied text, ranks or scores. */
export async function selectCardPage(pool:Pool,actor:Actor,req:Request) {
  const selection = req.feedSelection;
  const page = selection?.cards;
  if (!page || !selection?.asOf || req.from || req.to || req.storyView === "digest" || selection.term || selection.topicId ||
      selection.bucketFrom || selection.bucketTo || selection.insightSourceGroup || selection.insightTier ||
      selection.insightSourceId || selection.insightLanguage) fail(422,"invalid_card_selection");
  const toMs = cutoff(req);
  const hours = feedHours(page);
  const from = new Date(toMs - hours * 3_600_000).toISOString();
  const to = new Date(toMs).toISOString();
  const rows = await queryFeedCandidates(pool,actor,{
    onlyIds:page.ids, limit:page.ids.length, cutoff:new Date(toMs), lookbackHours:hours,
    topic:req.sourceGroup, language:selection.language, tier:selection.tier, sourceId:selection.sourceId,
    channelScope:selection.channelScope, platform:selection.platform,
    includeNews:page.kind==="stream" && page.includeNews===true,
    visibility:contentVisibility(actor,{publicOnly:true}),
  });
  const byId = new Map(rows.map(row=>[row.id,row]));
  const {matches}=bulletinSearch(req);
  const selected = page.ids.flatMap(id=>{
    const row=byId.get(id);
    return row && matches([row.title,row.cleanExcerpt].filter(Boolean).join(" ")) ? [row] : [];
  });
  const members = selectionVersion(page.kind,from,to,req,selected.map(row=>[row.id,row.sourceId,row.publishedAt,
    row.title,row.cleanExcerpt,row.url,row.titleFromLink,row.sourceLabel,row.author?.handle,row.communityName]));
  const engagement = createHash("sha256").update(canonical(selected.map(row=>[
    row.metricScore,row.metricLikes,row.metricComments,row.metricReposts,row.metricViews,
  ]))).digest("hex").slice(0,20);
  return {
    from,to,selected,scope:describeBulletin({storyView:"latest",sourceGroup:req.sourceGroup,feedSelection:selection}),
    sourceCount:new Set(selected.map(row=>row.sourceId)).size,
    unavailable:page.ids.length-rows.length, excluded:rows.length-selected.length,
    version:members+":metrics:"+engagement,
  };
}

// Membership, source grants, content and order remain strict. Changing only
// interaction counters refreshes the observation without blocking generation.
export function onlyFeedMetricsChanged(before?: string, after?: string) {
  const suffix = /:metrics:[a-f0-9]{20}$/;
  return Boolean(before && after && before !== after && suffix.test(before) && suffix.test(after) &&
    before.replace(suffix, "") === after.replace(suffix, ""));
}
