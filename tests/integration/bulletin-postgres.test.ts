import { feedVersionParts } from "../../packages/contracts/src/feed-scope";
import { randomUUID } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import { buildApp } from "../../apps/api/src/app";
import { bootstrapOwner } from "../../src/modules/access/sql";
import type { StoryFeed, StoryInsights } from "../../packages/contracts/src/content-stories";
import type { ReportSectionData } from "../../src/modules/reports/types";
import { seedBulletin, addBoardPosts } from "../helpers/bulletin-fixtures";
import { testDatabase } from "../helpers/database";

test("historical edition, insight filters and social card selections preserve authorized members from preflight to report", async t => {
  const db = await testDatabase();
  t.after(db.close);
  const origin = "http://bulletin.test";
  const credentials = {email:"owner@example.test", password:"fixture-password-123"};
  await bootstrapOwner(db.pool, credentials.password, credentials.email);
  const app = await buildApp({pool:db.pool, origin, secureCookies:false, publicRead:true, publicRegistration:true, rateLimitMax:500, sessionSecret:"bulletin-test".repeat(5)});
  await app.ready();
  t.after(() => app.close());
  const login = await app.inject({method:"POST", url:"/v1/auth/login", headers:{origin}, payload:credentials});
  assert.equal(login.statusCode, 200, login.body);
  const headers = {cookie: login.headers["set-cookie"]!.toString().split(";")[0], origin};
  const get = async (url: string) => {
    const res = await app.inject({url, headers});
    assert.equal(res.statusCode, 200, res.body);
    return res.json();
  };
  const post = async (url: string, payload: object, code = 200) => {
    const res = await app.inject({method:"POST", url, headers, payload});
    assert.equal(res.statusCode, code, res.body);
    return res.json();
  };
  const discover = "/v1/research/resources/discover";
  const run = async (payload: object, expectedFeedVersion: string, changed = false, actualVersion = expectedFeedVersion) => {
    const {run} = await post("/v1/reports/runs", {
      ...payload, title:"所选范围简报", primarySource:"stories", skipLlm:true, expectedFeedVersion,
    });
    for (let i=0; i<180; i++) {
      const state = (await get("/v1/reports/runs/" + run.id)).run;
      if (changed && state.state === "needs_action") {
        assert.equal(state.errorCode, "feed_selection_changed");
        assert.equal(state.reportId, null);
        return;
      }
      assert.ok(!["failed","needs_action"].includes(state.state), JSON.stringify([state.state,state.errorCode,state.errorMessage]));
      if (state.state === "ready") {
        assert.ok(!changed);
        const report = (await get("/v1/reports/" + state.reportId)).report;
        const sections = report.sections as ReportSectionData[];
        assert.equal(report.scopes[0].dataVersion, actualVersion);
        const chapter = sections.find(s => s.id === "industry_events")!;
        const first = chapter.metrics.find(m => m.id.startsWith("M_LEAD"))!;
        assert.ok(first.population?.snapshotOnly);
        assert.ok(chapter.charts[0].pointEvidence!.some(p => p?.savedEvidenceIds.includes(first.evidenceIds![0])));
        assert.ok(sections.find(s => s.id === "executive_summary")!.narrative?.findings.some(f => f.metricIds.includes(first.id)));
        return report;
      }
      await new Promise(resolve => setTimeout(resolve, 40));
    }
    assert.fail("bulletin report timed out");
  };
  const {date, at, follow, title, linkTitle, linkSource} = await seedBulletin(db.pool,{rising:true});
  const query = "?view=digest&channelScope=info&sourceGroup=tech-media&date=" + date;
  const list: StoryFeed = await get("/v1/content/stories" + query);
  assert.equal(list.totalCount, 2);
  assert.deepEqual([list.from, list.to], [at(24),at(0)]);
  const continued=list.items.find(s=>s.representative.title===title)!;
  assert.equal(continued.representative.sourceId,follow);
  assert.equal(continued.relatedCount,0);
  assert.equal(continued.continuity?.previous[0].sourceLabel,'Original wire');
  assert.equal(continued.continuity?.boundary,at(24));
  assert.equal(continued.continuity?.currentCount,1);
  assert.equal(continued.continuity?.previousCount,1);
  assert.equal(continued.continuity?.sharedSources,0);
  const restricted:StoryFeed=await get('/v1/content/stories'+query+'&tier=T2');
  assert.equal(restricted.items.find(s=>s.representative.title===title)?.continuity,undefined);
  const insights: StoryInsights = await get("/v1/content/stories/insights" + query);
  for (const term of insights.hotKeywords.items) {
    const filtered: StoryFeed = await get("/v1/content/stories" + query + "&term=" + encodeURIComponent(term.term));
    assert.equal(filtered.totalCount, term.eventCount);
  }
  const filters = {topic:"", template:"industry", storyView:"digest", storyDate:date, sourceGroup:"tech-media",
    feedSelection:{channelScope:"info", tier:"T2", insightSourceId:follow, asOf:list.to}};
  const preflight = await post(discover, filters);
  const preview = preflight.storiesChannel;
  assert.deepEqual(preflight.platforms, []);
  assert.equal(preview.eventCount, 1);
  assert.equal(preview.samples[0].title, title);
  assert.deepEqual([preview.windowFrom,preview.windowTo], [at(24), at(0)]);
  const report = await run(filters, preview.dataVersion);
  const risingRequest={...filters,sourceGroup:"ai-firsthand",feedSelection:{channelScope:"info",asOf:list.to}};
  const risingScope=(await post(discover,risingRequest)).storiesChannel;
  const risingReport=await run(risingRequest,risingScope.dataVersion);
  const chart=(risingReport.sections as ReportSectionData[]).find(s=>s.id==="industry_topics")?.charts.find(c=>c.id==="C_RISING_KW");
  assert.ok(chart);
  const position=chart.xLabels.indexOf("aurora");
  assert.ok(position>=0);
  assert.deepEqual(chart.series.map(series=>series.data[position]),[1,3]);
  const bindings=chart.series.map(series=>series.pointEvidence?.[position]?.savedEvidenceIds??[]);
  assert.deepEqual(bindings.map(ids=>ids.length),[1,3]);
  assert.equal(new Set(bindings.flat()).size,4);
  assert.equal(report.evidence[0].title, title);
  assert.equal(report.scopes[0].range.activeDays, 1);
  assert.deepEqual(report.scopes[0].requestedWindow, {from:at(24), to:at(0)});
  assert.ok(!JSON.stringify(report).includes("Original wire"));
  assert.equal((await post(discover, {...filters, topic:"glacier"})).storiesChannel.excluded, 1);
  await post(discover, {...filters, storyDate:"2026-02-30"}, 422);
  await post(discover, {...filters, feedSelection:{...filters.feedSelection,channelScope:"social"}}, 422);

  const social: StoryFeed = await get("/v1/content/stories?view=latest&channelScope=social&platform=reddit");
  assert.equal(social.totalCount, 4);
  const links = social.items.filter(s => s.representative.titleFromLink);
  assert.equal(links.length, 1);
  assert.equal(links[0].representative.title, linkTitle);
  assert.equal(links[0].representative.sourceId, linkSource);
  assert.match(links[0].representative.url!, /abc24/);
  assert.equal(links[0].excerpt, null);
  const pref = "/v1/feed/preferences";
  const patch = async (payload:object) => {
    const res = await app.inject({method:"PATCH", url:pref, headers, payload});
    assert.equal(res.statusCode, 200, res.body);
    return res.json();
  };
  const stream = (scope:string, extra="") => get("/v1/feed/stream?mode=explore&channelScope=" + scope + extra);
  assert.equal((await get(pref)).newsByChannel, true);
  assert.equal((await stream("info")).includeNews, true);
  assert.equal((await stream("social")).includeNews, false);
  const following = () => get("/v1/feed/stream?channelScope=social&mode=following");
  assert.equal((await following()).items.length,0);
  await patch({followedTopics:["tech-media"]});
  assert.equal((await following()).items.length,0);
  await patch({followedTopics:["astronomy"]});
  assert.deepEqual((await following()).meta.channelMix,{following:4});
  const shared = (await stream("social","&sourceId=" + linkSource)).items[0];
  assert.equal(shared.headline, linkTitle);
  assert.equal(shared.titleFromLink, true);
  assert.equal(shared.url, links[0].representative.url);
  await Promise.all([patch({exploreRatio:0.35}),patch({mutedKeywords:["SolarBright"]})]);
  const after = await get(pref);
  assert.equal(after.exploreRatio, 0.35);
  assert.equal(after.newsByChannel, true);
  assert.equal((await stream("social","&sourceId=" + linkSource)).items.length, 0);
  await patch({mutedKeywords:[],includeNewsLane:false});
  assert.equal((await stream("info")).includeNews, false);
  assert.equal((await stream("info","&includeNews=true")).includeNews, true);
  await patch({includeNewsLane:true});
  assert.equal((await stream("social")).includeNews, true);
  assert.equal((await stream("social","&includeNews=false")).includeNews, false);
  assert.equal((await patch({newsByChannel:true})).newsByChannel,true);
  assert.equal((await stream("info")).includeNews, true);
  assert.equal((await stream("social")).includeNews, false);
  assert.equal((await get("/v1/content/stories?offset=575&limit=25")).items.length, 0);
  const ids = [social.items.find(s => s.representative.title.includes("winter"))!.representative.id,
    social.items.find(s => s.representative.title.includes("Budget"))!.representative.id];
  const selection = {channelScope:"social", platform:"reddit", asOf:social.to,
    cards:{kind:"hot-v2", window:"24h", ids:[...ids,randomUUID(),list.items[0].representative.id]}};
  const cards = {topic:"", template:"industry", feedSelection:selection};
  const page = (await post(discover, cards)).storiesChannel;
  assert.equal(page.eventCount, 2, JSON.stringify(page));
  assert.equal(page.unavailable, 2);
  assert.deepEqual(page.samples.map((s:{storyKey:string}) => s.storyKey), ids);
  const socialReport = await run(cards, page.dataVersion);
  assert.deepEqual(socialReport.evidence.map((s:{documentId:string}) => s.documentId), ids);
  const peak = (socialReport.sections as ReportSectionData[]).find(s=>s.id==="industry_events")!.metrics[0];
  assert.equal(peak.value,38);
  assert.match(peak.observation!.zh,/中位数为 22/);
  assert.equal(peak.population?.savedEvidenceIds[0],socialReport.evidence[1].id);
  assert.equal(peak.supporting![0].total,2);
  await db.pool.query("UPDATE content SET metric_comments=51,metrics_updated_at=now() WHERE id=$1",[ids[1]]);
  const freshPage = (await post(discover,cards)).storiesChannel;
  assert.notEqual(freshPage.dataVersion,page.dataVersion);
  const before=feedVersionParts(page.dataVersion),afterVersion=feedVersionParts(freshPage.dataVersion);
  assert.ok(before && afterVersion && before.metrics && afterVersion.metrics);
  assert.equal(before.selection,afterVersion.selection);
  assert.notEqual(before.metrics,afterVersion.metrics);
  const reordered=(await post(discover,{...cards,feedSelection:{...selection,cards:{...selection.cards,ids:[...selection.cards.ids].reverse()}}})).storiesChannel;
  assert.notEqual(feedVersionParts(reordered.dataVersion)?.selection,before.selection);
  const brief=await get("/v1/research/brief/report/"+socialReport.id+"?format=json");
  assert.equal(brief.windows[0].selectionFingerprint,before.selection);
  const exported=await app.inject({url:"/v1/reports/"+socialReport.id+"/export",headers});
  assert.equal(exported.statusCode,200);
  assert.ok(exported.body.includes(page.dataVersion));
  const fresh = await run(cards,page.dataVersion,false,freshPage.dataVersion);
  assert.match(fresh.scopes[0].samplingNote,/预检后互动数已变化/);
  assert.equal(fresh.evidence[1].engagement.replies,51);
  await run({...cards,topic:"winter"}, page.dataVersion, true);
  await post(discover, {...cards,feedSelection:{...selection,cards:{kind:"stream",ids:[ids[0],ids[0]]}}}, 400);
  await post("/v1/reports/runs", {...cards,title:"冲突范围",primarySource:"platforms",skipLlm:true},422);

  const schedule = {name:"Solar discussions",template:"industry",cadence:"daily",windowHours:24,enabled:false,
    config:{kind:"report",primarySource:"stories",topic:"",skipLlm:true,feedSelection:{
      channelScope:"social",platform:"reddit",sourceId:linkSource,language:"en"}}};
  const plans = "/v1/reports/schedules";
  await post(plans,{...schedule,config:{...schedule.config,feedSelection:selection}},422);
  const savedPlan = (await post(plans,schedule)).schedule;
  const scheduled = await post(plans+"/"+savedPlan.id+"/trigger",{});
  for(let i=0; i<160; i++){
    const result = (await get("/v1/reports/runs/"+scheduled.runId)).run;
    if(result.reportId){
      const document = (await get("/v1/reports/"+result.reportId)).report;
      assert.equal(document.scopes[0].analyzedCount,1);
      assert.ok(document.evidence.some((e:{documentId:string})=>e.documentId===shared.id));
      break;
    }
    assert.ok(!["failed","needs_action"].includes(result.state),JSON.stringify(result.errorCode));
    assert.ok(i<159,"scheduled filtered report timed out");
    await new Promise(resolve=>setTimeout(resolve,40));
  }

  const annotations = "/v1/workspace/annotations";
  const annotation = annotations+"/"+shared.id;
  const unfavorite = async (revision:number) => {
    const res = await app.inject({method:"PUT",url:annotation,headers,payload:{note:"Price check",revision,favorite:false}});
    assert.equal(res.statusCode,200,res.body);
    return res.json().revision;
  };
  const save = (sourceId=linkSource,code=200) => post("/v1/feed/events",
    {events:[{contentId:shared.id,eventType:"bookmark",meta:{sourceId}}]},code);
  const savedOnCard = async () => (await get("/v1/feed/hot?channelScope=social&window=24h")).items
    .find((item:{card:{id:string}})=>item.card.id===shared.id).card.viewerState.bookmarked;
  const initialRev = await unfavorite(0);
  await save(randomUUID(),404);
  assert.equal(await savedOnCard(),false);
  await Promise.all([save(),save(),save()]);
  assert.equal(await savedOnCard(),true);
  assert.deepEqual((await get(annotation)).annotation,{favorite:true,note:"Price check",revision:initialRev+1});
  assert.equal((await get(annotations)).annotations[0].title,linkTitle);
  const nextRev = await unfavorite(initialRev+1);
  assert.equal(await savedOnCard(),false);
  await save();
  assert.deepEqual((await get(annotation)).annotation,{favorite:true,note:"Price check",revision:nextRev+1});
  const drafts = "/v1/reports/drafts";
  const body = {template:"industry", title:"Test draft", input:cards, plan:{primarySource:"stories"}};
  const {draft} = await post(drafts,body);
  for (let n=0; n<20; n++) await post(drafts,{...body,title:"Newer " + n});
  assert.ok(!(await get(drafts)).drafts.some((d:{id:string}) => d.id===draft.id));
  assert.deepEqual((await get(drafts+"?id="+draft.id)).drafts[0].input,cards);
  const second = await app.inject({method:"POST",url:"/v1/auth/register",headers:{origin},
    payload:{email:"other@example.test",password:randomUUID()}});
  assert.equal(second.statusCode,200);
  const other = {origin,cookie:second.headers["set-cookie"]!.toString().split(";")[0]};
  assert.deepEqual((await app.inject({url:annotations,headers:other})).json().annotations,[]);
  const hidden = await app.inject({url:drafts+"?id="+draft.id,headers:other});
  assert.equal(hidden.statusCode,200);
  assert.deepEqual(hidden.json().drafts,[]);
  const edit = {...body,id:draft.id,revision:draft.revision,title:"Edited"};
  const {draft:updated} = await post(drafts,edit);
  await post(drafts,edit,409);
  const request = {...cards,title:"Submit once",primarySource:"stories",skipLlm:true,expectedFeedVersion:page.dataVersion,
    draftId:draft.id,draftRevision:draft.revision};
  await post("/v1/reports/runs",request,409);
  const submit = (who:typeof headers) => app.inject({method:"POST",url:"/v1/reports/runs",headers:who,
    payload:{...request,draftRevision:updated.revision,idempotencyKey:randomUUID()}});
  const foreign = await submit(other);
  assert.equal(foreign.statusCode,409);
  const results = await Promise.all([submit(headers),submit(headers)]);
  assert.deepEqual(results.map(r=>r.statusCode).sort(),[200,409],JSON.stringify(results.map(r=>r.statusCode)));
  assert.equal((await get(drafts+"?id="+draft.id)).drafts.length,0);
  const result = results.find(r=>r.statusCode===200)!.json().run;
  for (let i=0; i<160; i++) {
    const state = (await get("/v1/reports/runs/"+result.id)).run.state;
    if (state==="ready") return;
    assert.ok(!["failed","needs_action"].includes(state),state);
    await new Promise(resolve=>setTimeout(resolve,40));
  }
  assert.fail("draft run timed out");
});

test("hot board ranks only the first 300 candidates and keeps page windows stable on new arrivals", async t=>{
  const db = await testDatabase();
  t.after(db.close);
  const app=await buildApp({pool:db.pool,origin:"http://board.test",secureCookies:false,publicRead:true,
    sessionSecret:"board-test".repeat(6)});
  await app.ready();
  t.after(()=>app.close());
  const {linkSource}=await seedBulletin(db.pool);
  const url="/v1/feed/hot?platform=reddit&window=24h&limit=60";
  const get=async(offset=0,asOf?:string) => {
    const res=await app.inject({url:url+"&offset="+offset+(asOf ? "&asOf="+encodeURIComponent(asOf) : "")});
    assert.equal(res.statusCode,200,res.body);
    return res.json();
  };
  await addBoardPosts(db.pool,linkSource,296);
  const exact=await get();
  assert.equal(exact.totalCount,300);
  assert.equal(exact.candidateLimitReached,false);
  await addBoardPosts(db.pool,linkSource,32,296);
  const newer=await get();
  assert.equal(newer.totalCount,300);
  assert.equal(newer.candidateLimitReached,true);
  const ids:string[]=[];
  for(let i=0;i<5;i++){
    const page=await get(i*60,exact.to);
    assert.equal(page.candidateLimitReached,false);
    assert.equal(page.from,exact.from);
    assert.equal(page.to,exact.to);
    assert.equal(page.nextOffset,i===4?null:60*(i+1));
    for (const item of page.items) {
      assert.equal(item.rank,ids.length+1);
      ids.push(item.card.id);
    }
  }
  assert.equal(new Set(ids).size,300);
  assert.deepEqual(exact.items.map((it:{card:{id:string}})=>it.card.id),ids.slice(0,60));
  // A huge engagement change moves the last post to the front on refresh,
  // without changing the page boundaries of the existing ranking.
  await db.pool.query("UPDATE content SET engagement_score=1e6, velocity_score=1e6 WHERE id=$1",[ids[299]]);
  const pinned = await get(240,exact.to);
  assert.equal(pinned.orderVersion,exact.orderVersion);
  assert.equal(pinned.items[59].card.id,ids[299]);
  const refresh = await get();
  assert.ok(refresh.items.some((entry:{card:{id:string}})=>entry.card.id===ids[299]));
  const cursor = url+"&asOf="+encodeURIComponent(exact.to)+"&orderVersion="+exact.orderVersion;
  assert.equal((await app.inject({url:cursor})).statusCode,200);
  assert.equal((await app.inject({url:cursor+'&language=zh'})).statusCode,409);
  await db.pool.query("UPDATE content SET availability='removed' WHERE id=$1",[ids[299]]);
  assert.equal((await app.inject({url:cursor})).statusCode,409);
  assert.equal((await app.inject({url:url+"&asOf=2199-10-10T10:00:00Z"})).statusCode,422);
});
