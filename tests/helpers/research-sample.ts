import type { Pool } from 'pg';
import { commitContentBatch, prepareContentBatch } from "../../src/modules/content/index";
import { transaction } from "../../src/storage/db";
import { batchItem } from "./content-batch-fixtures";

export async function researchSample(pool:Pool) {
  const from = "2026-01-01T00:00:00.000Z", to = "2026-02-01T00:00:00.000Z", fetchedAt = "2026-03-01T00:00:00.000Z";
  const sourceId = await transaction(pool, async client => {
    const { rows:[source] } = await client.query(
      `INSERT INTO collection_source(id,platform_id,primary_provider,label,target,content_kind,delivery_mode,created_at,updated_at)
       SELECT gen_random_uuid(),id,'twitterapis','MCP fixture','{"type":"search","query":"Headphones"}','post','pull',$1,$1
       FROM source WHERE code='x' RETURNING id,platform_id`,[fetchedAt]);
    const externalId = "550000001";
    const item = batchItem(source.id,{platform:"x",kind:"post",externalId,title:"Headphones for meetings",
      text:"Headphones vary in comfort and battery life.",url:"https://x.com/i/status/"+externalId,
      publishedAt:from,fetchedAt,platformDetails:{platform:"x",conversationId:externalId,isReply:false,isRepost:false,isQuote:false,sensitive:false}});
    item.observation = {...item.observation,provider:"twitterapis",fetchedAt,sourceObservedAt:null,metrics:{}};
    await commitContentBatch(client,{id:source.id,platformId:source.platform_id,platform:"x",provider:"twitterapis",contentKinds:["post"]},
      prepareContentBatch([item]),fetchedAt);
    return source.id;
  });
  return {sourceId,from,to};
}
