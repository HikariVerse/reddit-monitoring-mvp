import { stableUuidFromString } from "../../src/shared/ids/stable-id";
import type { Pool } from "pg";
import { commitContentBatch, prepareContentBatch } from "../../src/modules/content/sql";
import { transaction } from "../../src/storage/db";
import { batchItem } from "./content-batch-fixtures";

// Synthetic records for isolated test and preview databases only. No live source or URL.
const examples = [
  ["Apple iPhone battery replacement", "I want to compare battery replacement costs before trading in my iPhone.", 0],
  ["Apple harvest at a local orchard", "The orchard tested cold storage for fresh apples after the harvest.", 0],
  ["苹果手机换电池，先看维修周期", "这台 iPhone 换电池要几天？我更关心维修期间是否有备用机。", 1],
  ["苹果采摘之后怎么保鲜", "果园把不同品种的苹果分箱，记录冷藏温度和果肉口感。", 1],
  ["Apple opens a repair counter", "A shorter queue for iPhone battery replacement would help local customers.", 2],
  ["Apple pie texture after baking", "The orchard offered a tart variety for baking. The slices stayed firm in the pie.", 3],
  ["苹果新款笔记本续航体验", "MacBook 的电池能否应付整天移动办公？我想比较不同使用场景的续航。", 5],
  ["苹果冷藏温度与口感", "这批红富士在冷藏两周后仍然清脆，果园计划继续观察保鲜效果。", 6],
  ["Apple Watch battery life", "After the watch update I compared battery usage with my previous Apple Watch.", 9],
  ["Apple orchard tests cold storage", "After harvest we stored apples in cold storage and checked the texture each week.", 10],
  ["Apple 讨论记录", "这条简短留言只提到了 Apple，没有更多可判断对象的上下文。", 11],
  ["Apple and iPhone cases", "I bought an iPhone case with a drawing of an apple from our orchard.", 12],
  ["Pineapple delivery", "A pineapple has a different texture.", 1],
] as const;

export async function seedApple(pool: Pool, now = new Date()) {
  return transaction(pool, async client => {
    const ids: string[] = [];
    const sources: string[] = [];
    for (const platform of ["web", "reddit"] as const) {
      const web = platform === "web";
      const provider = web ? "feed" : "kaix";
      const kind = web ? "article" : "post";
      const label = web ? "模拟资料 · 市场观察" : "模拟资料 · 社区讨论";
      const { rows: [source] } = await client.query(`
        INSERT INTO collection_source(id, platform_id, primary_provider, label, target, content_kind,
          delivery_mode, source_group, created_at, updated_at, tier, feed_lane)
        SELECT gen_random_uuid(), id, $2, $3, jsonb_build_object('type','search','query',$3::text), $4,
          'pull', 'tech-media', now(), now(), 'T2', $5 FROM source WHERE code = $1
        RETURNING id, platform_id`, [platform, provider, label, kind, web ? "news" : "discussion"]);
      sources.push(source.id);
      const items = examples.flatMap(([title, text, age], index) => {
        if ((index % 4 < 2) !== web) return [];
        const publishedAt = new Date(now.getTime() - age * 86400000).toISOString();
        const url = `https://apple-fixture.invalid/${platform}/${index}`;
        const item = batchItem(source.id, {
          platform, kind, externalId: web ? url : "t3_applefixture" + index,
          title: "【模拟】" + title, text, url: null, publishedAt, fetchedAt: publishedAt,
          language: /[\u4e00-\u9fff]/.test(text) ? "zh" : "en",
          platformDetails: web ? { platform, publisher: "apple-fixture.invalid", canonicalUrl: url, feedUrl: null }
            : { platform, community: "AppleFixture", flair: null, nsfw: false },
        });
        item.observation = { ...item.observation, provider, sourceObservedAt: null, fetchedAt: publishedAt, metrics: {} };
        ids[index] = stableUuidFromString(`${platform}:content:${kind}:${item.externalId}`);
        return [item];
      });
      await commitContentBatch(client, { id: source.id, platformId: source.platform_id, platform, provider, contentKinds: [kind] },
        prepareContentBatch(items), now.toISOString());
    }
    return { ids, sources };
  });
}
