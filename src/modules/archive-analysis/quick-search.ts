import type { Pool } from "pg";
import type { Actor } from "../../../packages/contracts/src/access";
import type { ContentPlatform } from "../../../packages/contracts/src/common";
import type {
  QuickAssociation, QuickDocument, QuickSearchRequest, QuickSearchResponse, QuickSubject,
} from "../../../packages/contracts/src/quick-search";
import { fail } from "../../shared/errors";
import { contentVisibility } from "../collection/index";
import { compileContentFilter, contentTables } from "../content/index";

const sampleLimit = 48;
const defaultPlatforms: ContentPlatform[] = ["web", "reddit", "x", "bluesky"];
const company = /\b(?:iphone\d*|ipad|imac|m[1-9] mac|macbook|macos|ios\d*|watchos|airpods|icloud|apple (?:watch|inc|store|pay|music|tv|silicon|intelligence|id)|app store|tim cook|cupertino)\b|苹果(?:公司|手机|手表|电脑|商店|系统|股价|新品|发布会|笔记本)|库克|果粉/iu;
const fruit = /\b(?:orchards?|fruits?|cider|apple (?:juice|pie|trees?|sauce|picking)|granny smith|honeycrisp|applesauce)\b|水果|果园|果肉|果树|果汁|果农|红富士|苹果(?:派|醋|酱|干|味|采摘|保鲜|产地|脆片|冷藏)/iu;
const stop = new Set(("apple apples 苹果 模拟 模拟资料 关于 这个 一些 他们 你们 我们 可以 一个 的是 还是 " +
  "with would could should from into about just some more than have then there when were which these those this that after " +
  "very also before how not only your their has are its get but for and the our you was out what been will all can " +
  "https www com reddit news").split(" "));
const words = new Intl.Segmenter("zh", { granularity: "word" });

type Row = Omit<QuickDocument, "publishedAt" | "collectedAt"> & { publishedAt: Date | null; collectedAt: Date };
type Hit = { doc: QuickDocument; context: string };

function subject(id: QuickSubject["id"], label: string, hits: Hit[], ignored: Set<string>): QuickSubject {
  // Each displayed term appears literally in the supporting excerpt or title.
  // Repeated mentions inside one document never count as additional evidence.
  const terms = new Map<string, QuickAssociation>();
  for (const { doc, context } of hits) {
    const unique = new Set<string>();
    for (const part of words.segment(context.replace(/https?:\/\/\S+/giu, " "))) {
      if (!part.isWordLike || part.segment.length > 32) continue;
      const term = part.segment;
      const key = term.toLowerCase();
      if (key.length < (/\p{Script=Han}/u.test(key) ? 2 : 3) || !/\p{L}/u.test(key) ||
          ignored.has(key) || stop.has(key) || unique.has(key)) continue;
      unique.add(key);
      const entry = terms.get(key) ?? { term, documentIds: [] };
      entry.documentIds.push(doc.id);
      terms.set(key, entry);
    }
  }
  const associations = [...terms.values()].filter(item => item.documentIds.length >= 2)
    .sort((a,b) => b.documentIds.length - a.documentIds.length)
    .slice(0, 10);
  return { id, label, documentIds: hits.map(hit => hit.doc.id), associations };
}

function day(raw: string | undefined) {
  if (raw === undefined) return null;
  const time = Date.parse(raw + "T00:00:00Z");
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== raw) fail(422, "invalid_research_window");
  return raw;
}

export async function quickSearch(
  pool: Pool, actor: Actor, input: QuickSearchRequest, options: { fullText?: boolean } = {},
): Promise<QuickSearchResponse> {
  const query = input.query.normalize("NFKC").trim().replace(/\s+/gu, " ");
  if (!query || query.length > 200) fail(422, "invalid_search_term");
  const fromDate = day(input.fromDate);
  const toDate = day(input.toDate);
  if (fromDate && toDate && fromDate > toDate) fail(422, "invalid_research_window");
  const platforms = input.platforms ?? defaultPlatforms;
  if (!platforms.length) fail(422, "invalid_research_platforms");
  const apple = /^(?:apple|苹果)$/i.test(query);
  const terms = apple ? ["apple", "苹果"] : [query];
  const compiled = compileContentFilter(actor, { platforms, anyTerms: terms }, undefined, {}, false, contentVisibility(actor));
  const bind = (date: string | null) => "$" + compiled.values.push(date);
  const start = bind(fromDate);
  const end = bind(toDate);
  // The same discovery predicate governs eligibility, source attribution and fallback time.
  const { rows } = await pool.query<Row>(`
    SELECT c.id, p.code AS platform, COALESCE(c.title,'') AS title, COALESCE(c.body_text,'') AS text,
      COALESCE(c.permalink,c.url) AS url, c.created_at_source AS "publishedAt",
      src.id AS "sourceId", src.label AS "sourceLabel", src.fetched AS "collectedAt"
    FROM ${contentTables}
    CROSS JOIN LATERAL (
      SELECT cs.id, cs.label, d.first_fetched_at AS fetched
      FROM content_discovery d JOIN collection_source cs ON cs.id=d.collection_source_id
      WHERE ${compiled.discovery}
      ORDER BY d.first_fetched_at, cs.id LIMIT 1
    ) src
    WHERE ${compiled.text} AND c.availability NOT IN ('deleted','removed')
      ${apple ? "AND doc.search_text ~ '(^|[^a-z0-9])apples?([^a-z0-9]|$)|苹果'" : ""}
      AND (${start}::date IS NULL OR COALESCE(c.created_at_source,src.fetched) >= ${start}::date::timestamp AT TIME ZONE 'UTC')
      AND (${end}::date IS NULL OR COALESCE(c.created_at_source,src.fetched) < (${end}::date + 1)::timestamp AT TIME ZONE 'UTC')
    ORDER BY COALESCE(c.created_at_source,src.fetched) DESC, c.id DESC LIMIT ${sampleLimit + 1}
  `, compiled.values);

  const hits = rows.slice(0, sampleLimit).map(row => {
    const lower = row.text.toLowerCase();
    const matches = terms.map(term => lower.indexOf(term.toLowerCase())).filter(i => i >= 0);
    const startAt = Math.max(0, (matches.length ? Math.min(...matches) : 0) - 130);
    const excerpt = row.text.slice(startAt, startAt + 460);
    const doc: QuickDocument = {
      ...row, text: options.fullText ? row.text : excerpt,
      collectedAt: row.collectedAt.toISOString(), publishedAt: row.publishedAt?.toISOString() ?? null,
    };
    return { doc, context: row.title + "\n" + excerpt };
  });
  const ignored = new Set([...words.segment(query)].map(part => part.segment.toLowerCase()));
  const subjects = [subject("all", "全部结果", hits, ignored)];
  if (apple) {
    // Conflicting or absent context stays in the original result only.
    subjects.push(subject("company", "苹果公司", hits.filter(h => company.test(h.context) && !fruit.test(h.context)), ignored));
    subjects.push(subject("fruit", "水果", hits.filter(h => fruit.test(h.context) && !company.test(h.context)), ignored));
  }
  return {query, fromDate, toDate, platforms, sampleLimit, hasMore: rows.length > sampleLimit,
    documents: hits.map(hit => hit.doc), subjects};
}
