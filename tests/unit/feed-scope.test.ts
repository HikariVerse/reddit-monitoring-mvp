import test from "node:test";
import assert from "node:assert/strict";
import { Value } from "@sinclair/typebox/value";
import { bulletinPath, describeBulletin, feedHours, readBulletinPath } from "../../packages/contracts/src/feed-scope";
import { MAX_STORY_OFFSET, MAX_STORED_STORIES, StoryQuery } from "../../packages/contracts/src/content-stories";
import { MAX_STORY_OFFSET_LIMIT } from "../../apps/web/src/lib/homeFeedPresentation";
import { safeHttpUrl } from "../../apps/web/src/lib/sourceLabels";
import { bulletinSearch, selectionVersion } from "../../src/modules/reports/bulletin-selection";

const from = "2026-11-19T00:00:00.000Z";
const to = "2026-11-20T00:00:00.000Z";
test("chart, channel, language and digest cutoff round-trip without adding keywords", () => {
  const scope = {
    storyView:"digest", storyDate:"2026-11-20", sourceGroup:"tech-media",
    feedSelection:{channelScope:"info", tier:"T1_5", language:"en", includeTrends:false, diverse:false, asOf:to,
      term:"AI + sensors", topicId:"topic-1", bucketFrom:from, bucketTo:to},
  } as const;
  const query = new URL(bulletinPath(scope),"http://localhost").searchParams;
  assert.equal(query.has("topic"), false);
  assert.deepEqual(readBulletinPath(query),{...scope,topic:""});
  const desc = describeBulletin(scope);
  assert.match(desc,/科技与数码/);
  assert.match(desc,/08:00/);
  assert.doesNotMatch(desc,/T1_5|topic-1|tech-media/);
  const legacy = new URLSearchParams({from:"feed",view:"digest",date:scope.storyDate,
    language:"en",sourceGroup:"tech-media",topic:"科技与数码 行业简报"});
  assert.deepEqual(readBulletinPath(legacy),{...scope,topic:"",feedSelection:{channelScope:"info",language:"en"}});
  legacy.set("topic","显示器 行业简报");
  assert.equal(readBulletinPath(legacy).topic,"显示器 行业简报");
  const custom = describeBulletin({storyView:"latest",customWindow:{from,to}});
  assert.ok(custom.includes("11-19") && custom.includes("11-20") && !custom.includes("7 天"));
});

test("version follows ordered membership, not JSONB key order or a redundant asOf field", () => {
  const version = (ids:string[], asOf?:string) => selectionVersion("stream",from,to,
    {topic:"",feedSelection:{channelScope:"social",asOf,cards:{kind:"stream",ids}}},[{title:"A",n:4}]);
  const expected = selectionVersion("stream",from,to,
    {topic:"",feedSelection:{cards:{ids:["a","b"],kind:"stream"},channelScope:"social"}},[{n:4,title:"A"}]);
  assert.equal(version(["a","b"],to),expected);
  assert.notEqual(version(["b","a"],to),expected);
  assert.equal(feedHours({kind:"stream",mode:"explore",ids:[]}),120);
  assert.equal(feedHours({kind:"stream",mode:"following",ids:[]}),72);
  assert.equal(feedHours({kind:"hot-v2",window:"7d",ids:[]}),168);
  assert.equal(feedHours({kind:"hot-v2",window:"6h",ids:[]}),6);
  assert.equal(bulletinSearch({topic:"solar panel",retrievalWidth:"exact"}).matches("solar system"),false);
  assert.equal(bulletinSearch({topic:"solar panel"}).matches("solar system"),true);
});

test("every stored event is pageable, and broken or credentialed links are never used", () => {
  assert.equal(MAX_STORY_OFFSET,MAX_STORED_STORIES-1);
  assert.equal(MAX_STORY_OFFSET_LIMIT, MAX_STORY_OFFSET);
  for (const limit of [1,18,25,60,100]) {
    for (let offset=0; offset<MAX_STORED_STORIES; offset+=limit) {
      assert.equal(Value.Check(StoryQuery,{limit,offset}),true);
    }
  }
  assert.equal(Value.Check(StoryQuery,{offset:MAX_STORED_STORIES}),false);
  for (const url of ["https://","https://name@invalid.example","data:,broken","https://bad host"]) {
    assert.equal(safeHttpUrl(url),null);
  }
  assert.equal(safeHttpUrl("https://example.test/link?title=tea"),"https://example.test/link?title=tea");
});
