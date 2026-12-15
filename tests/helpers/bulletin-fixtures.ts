import type { Pool } from "pg";
import { commitContentBatch, prepareContentBatch } from "../../src/modules/content/sql";
import { transaction } from "../../src/storage/db";
import { batchItem } from "./content-batch-fixtures";

/** Previous edition, one follow-up across the boundary, an unrelated item, and a social page. */
export async function seedBulletin(pool: Pool,options:{rising?:boolean}={}) {
  const hour = 3_600_000;
  const cutoff = Math.floor(Date.now() / 86_400_000) * 86_400_000 - 86_400_000;
  const at = (hours: number) => new Date(cutoff - hours * hour).toISOString();
  const date = at(0).slice(0, 10);
  const create = async (label: string, tier: string, group: string, key: string, hours: number, title: string, social = false, linkOnly = false) =>
    transaction(pool, async client => {
      const platform = social ? "reddit" : "web";
      const provider = social ? "kaix" : "feed";
      const kind = social ? "post" : "article";
      const publishedAt = social ? new Date(Date.now() - hours * hour).toISOString() : at(hours);
      const fetchedAt = new Date(Date.parse(publishedAt) + 1_000).toISOString();
      const {rows: [src]} = await client.query(
        `INSERT INTO collection_source(id,platform_id,primary_provider,label,target,content_kind,delivery_mode,source_group,
          created_at,updated_at,tier,feed_lane)
         SELECT gen_random_uuid(),id,$2,$3,jsonb_build_object('type','search','query',$3::text),$4,'pull',$5,$6,$6,$7,$8
         FROM source WHERE code=$1 RETURNING id,platform_id`,
        [platform, provider, label, kind, group, fetchedAt, tier, social ? "discussion" : "news"]);
      const url = social ? "https://www.reddit.com/r/solar/comments/" + key + "/" : "https://" + key + ".example/launch";
      const item = batchItem(src.id, {
        platform, kind, externalId: social ? "t3_" + key : url, title:linkOnly ? null : title, text:linkOnly ? null : title, url,
        media: linkOnly ? [{type:"link", url:"https://solar.example/pricing", previewUrl:null, durationSeconds:null, altText:title}] : [],
        language: "en", publishedAt, fetchedAt, platformDetails: social
          ? {platform:"reddit", community:"solar", flair:null, nsfw:false}
          : {platform:"web", publisher:key + ".example", canonicalUrl:url, feedUrl:null},
      });
      item.observation = {...item.observation, provider, fetchedAt, sourceObservedAt:null, metrics:social ? {"reddit.num_comments": hours === 4 ? 38 : hours} : {}};
      await commitContentBatch(client, {id:src.id, platformId:src.platform_id, platform, provider, contentKinds:[kind]},
        prepareContentBatch([item]), fetchedAt);
      return src.id as string;
    });
  const title = "Orbit introduces solar powered telescope kits";
  await create("Original wire", "T1", "tech-media", "oldnews", 28, title);
  const follow = await create("Local update", "T2", "tech-media", "edition", 4, title);
  await create("Trade press", "T2", "tech-media", "sensor", 24, "Solar sensor prices rise in Europe");
  await create("Late wire", "T2", "tech-media", "nextday", 0, "New solar panel launch at dawn");
  await create("Other channel", "T2", "science", "unrelated", 6, "Glacier sediment survey");
  await create("Panel discussions", "T2", "astronomy", "abc21", 4, "Budget for roof panels", true);
  await create("Solar community", "T2", "astronomy", "abc22", 6, "Battery usage in winter", true);
  await create("Energy notes", "T2", "astronomy", "abc23", 3, "Panel output in shade", true);
  const linkTitle = "SolarBright releases a revised pricing sheet";
  const linkSource = await create("Link news", "T2", "astronomy", "abc24", 8, linkTitle, true, true);
  if(options.rising){
    const titles=["Aurora telescope mirrors unveiled","Road bridges reach rural schools","Harvest survey in Poland","Public transport strike in Tokyo",
      "Aurora batteries improve range","Aurora announces electric scooter","Aurora compiler lowers memory footprint","Peach crop arrives early"];
    for(const [index,title] of titles.entries()) {
      await create("Research desk "+index,"T1","ai-firsthand","announcement"+index,23-index*3,title);
    }
  }
  return {date, follow, at, title, linkTitle, linkSource};
}

export async function addBoardPosts(pool:Pool,sourceId:string,size:number,start=0) {
  return transaction(pool, async client=>{
    const {rows:[src]}=await client.query("SELECT platform_id FROM collection_source WHERE id=$1",[sourceId]);
    const fetchedAt = new Date().toISOString();
    const items = Array.from({length:size},(_,i)=>{
      const key = "rank"+(i+start).toString(36);
      const title = "Comparison survey "+key;
      const item = batchItem(sourceId,{
        platform:"reddit",kind:"post",externalId:"t3_"+key,title,text:title,language:"en",
        url:"https://www.reddit.com/r/solar/comments/"+key+"/", fetchedAt,
        publishedAt:new Date(Date.now() - (60+i)*60_000).toISOString(),
        platformDetails:{platform:"reddit",community:"solar",flair:null,nsfw:false},
      });
      item.observation={...item.observation,provider:"kaix",fetchedAt,sourceObservedAt:null,metrics:{"reddit.num_comments":i+start+1}};
      return item;
    });
    await commitContentBatch(client,{id:sourceId,platformId:src.platform_id,platform:"reddit",provider:"kaix",contentKinds:["post"]},
      prepareContentBatch(items),fetchedAt);
  });
}
