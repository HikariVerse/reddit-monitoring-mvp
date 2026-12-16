import { matchBoundary, queryForms } from "./search-forms";
import { quickLeads } from "./quick-leads";
import { GENERIC_DOMAIN_SENSES, queryMeanings } from "../../../packages/contracts/src/search-meanings";
import type { Pool } from "pg";
import type { Actor } from "../../../packages/contracts/src/access";
import type { ContentPlatform } from "../../../packages/contracts/src/common";
import type {
  MeaningSuggestions, QuickAssociation, QuickDocument, QuickSearchRequest, QuickSearchResponse, QuickSubject,
} from "../../../packages/contracts/src/quick-search";
import { isAnalysisStopword } from "../../shared/text/analysis";
import { fail } from "../../shared/errors";
import { contentVisibility } from "../collection/index";
import { compileContentFilter, contentTables } from "../content/index";

const sampleLimit = 48;
const defaultPlatforms: ContentPlatform[] = ["web", "reddit", "x", "bluesky"];
const stop = new Set(("模拟 模拟资料 资料 转载 详情 点击 阅读 全文 原文 查看 讨论 编辑 图片 来源 作者 记者 认为 最新 " +
  "news updated reports posted share hours days ago details subscribe submitted continue copyright login join follow " +
  "said says according deleted removed original source photo image video thread reply replies people first last years time").split(" "));
const words = new Intl.Segmenter("zh", { granularity: "word" });

type Row = Omit<QuickDocument, "publishedAt" | "collectedAt"> & { publishedAt: Date | null; collectedAt: Date };
type Hit = { doc: QuickDocument; preview: Pick<QuickDocument,"id"|"title"|"text">; context: string; mentions: ReturnType<typeof mentions> };

type Candidate = QuickAssociation & { titles: number; sources: Set<string>; parts: string[] };

function mentions(context: string, ignored: Set<string>) {
  const selected = new Map<string, { term: string; parts: string[] }>();
  // Keep literal spelling so highlighting a recommendation never requires a stemmer or translation.
  const clean = context.replace(/https?:\/\/\S+|<[^<>]*>|[\w.+-]+@[\w.-]+\.[a-z]{2,}/giu, "\n");
  let previous: { key: string; start: number; end: number } | undefined;
  const tokens = [...words.segment(clean)];
  for (let i = 0; i < tokens.length; i++) {
    const part = tokens[i];
    if (!part.isWordLike) continue;
    let term = part.segment;
    // ICU may split a name or compound into a single Han character and a following word.
    // Keep their original contiguous spelling, never joining across a particle or punctuation.
    const next = tokens[i + 1]?.segment;
    if (/^\p{Script=Han}$/u.test(term) && next && /^\p{Script=Han}{1,2}$/u.test(next)
        && !isAnalysisStopword(term) && !isAnalysisStopword(next) && !ignored.has(next)) {
      const compound = term + next;
      if (next.length > 1) {
        if (!ignored.has(compound) && !stop.has(compound) && !isAnalysisStopword(compound)) {
          selected.set(compound, {term: compound, parts:[term,next]});
        }
        previous = undefined;
        continue;
      }
      term = compound;
      i++;
    }
    const key = term.toLowerCase();
    const isShortName = /^[A-Z][A-Z0-9]$/.test(term);
    if (ignored.has(key) || stop.has(key) || isAnalysisStopword(key) || key.length > 32 ||
        (!isShortName && key.length < (/\p{Script=Han}/u.test(key) ? 2 : 3)) || !/\p{L}/u.test(key)) {
      previous = undefined;
      continue;
    }
    if (!selected.has(key)) selected.set(key, { term, parts: [key] });
    if (previous && previous.key !== key && /^ ?$/.test(clean.slice(previous.end, part.index))) {
      const phrase = clean.slice(previous.start, part.index + term.length);
      if (phrase.length <= 32 && !selected.has(phrase.toLowerCase())) {
        selected.set(phrase.toLowerCase(), { term: phrase, parts: [previous.key, key] });
      }
    }
    previous = { key, start: part.index, end: part.index + term.length };
  }
  return selected;
}

function subject(id: QuickSubject["id"], label: string, aliases: string[], hits: Hit[]): QuickSubject {
  // Documents are counted once per term. Reposted copies alone cannot establish a recommendation.
  const terms = new Map<string, Candidate>();
  const distinct = new Set<string>();
  for (const { doc, context, mentions } of hits) {
    const signature = context.toLowerCase().replace(/\s+/gu, " ").trim();
    if (distinct.has(signature)) continue;
    distinct.add(signature);
    const title = context.split("\n", 1)[0].toLowerCase();
    for (const [key, mention] of mentions) {
      const entry: Candidate = terms.get(key) ?? { ...mention, titles: 0, sources: new Set(), documentIds: [] };
      entry.documentIds.push(doc.id);
      entry.sources.add(doc.sourceId);
      if (title.includes(key)) entry.titles++;
      terms.set(key, entry);
    }
  }
  // A phrase subsumes a word only if that word has no additional supporting documents.
  const redundant = new Set<string>();
  const candidates = [...terms.entries()].filter(([, item]) => item.documentIds.length >= 2);
  for (const [, item] of candidates) {
    if (item.parts.length < 2) continue;
    for (const part of item.parts) {
      if (terms.get(part)?.documentIds.length === item.documentIds.length) redundant.add(part);
    }
  }
  const associations = candidates.filter(([key]) => !redundant.has(key))
    .map(([, item]) => item)
    .sort((a,b) => b.documentIds.length - a.documentIds.length || b.sources.size - a.sources.size ||
      b.titles - a.titles || b.parts.length - a.parts.length)
    .slice(0, 10).map(({term, documentIds}) => ({term, documentIds}));
  const leads = quickLeads(id, aliases[0], hits.filter(hit=>hit.preview.text.trim() &&
    hit.preview.text.trim()!==hit.preview.title.trim()).map(hit => hit.preview), aliases);
  return { id, label, documentIds: hits.map(hit => hit.doc.id), associations, leads };
}

export function day(raw: string | undefined) {
  if (raw === undefined) return null;
  const time = Date.parse(raw + "T00:00:00Z");
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== raw) fail(422, "invalid_research_window");
  return raw;
}

function normalizeScope(input:QuickSearchRequest) {
  const query = input.query.normalize("NFKC").trim().replace(/\s+/gu, " ");
  if (!query || query.length > 200) fail(422, "invalid_search_term");
  const fromDate = day(input.fromDate);
  const toDate = day(input.toDate);
  if (fromDate && toDate && fromDate > toDate) fail(422, "invalid_research_window");
  const platforms = input.platforms ?? defaultPlatforms;
  if (!platforms.length) fail(422, "invalid_research_platforms");
  const forms = queryForms(query);
  const terms = forms?.names.map(name=>name.toLowerCase()) ?? [query];
  return {query,fromDate,toDate,platforms,forms,terms};
}

function quickScope(actor:Actor,{platforms,terms,fromDate,toDate,forms}:ReturnType<typeof normalizeScope>) {
  const compiled = compileContentFilter(actor, { platforms, anyTerms: terms }, undefined, {}, false, contentVisibility(actor));
  const bind = (date: string | null) => "$" + compiled.values.push(date);
  const start = bind(fromDate);
  const end = bind(toDate);
  // The same discovery predicate governs eligibility, source attribution and fallback time.
  const sql = `
    FROM ${contentTables}
    CROSS JOIN LATERAL (
      SELECT cs.id, cs.label, d.first_fetched_at AS fetched
      FROM content_discovery d JOIN collection_source cs ON cs.id=d.collection_source_id
      WHERE ${compiled.discovery}
      ORDER BY d.first_fetched_at, cs.id LIMIT 1
    ) src
    WHERE ${compiled.text} AND c.availability NOT IN ('deleted','removed')
      ${matchBoundary(forms,compiled.values)}
      AND (${start}::date IS NULL OR COALESCE(c.created_at_source,src.fetched) >= ${start}::date::timestamp AT TIME ZONE 'UTC')
      AND (${end}::date IS NULL OR COALESCE(c.created_at_source,src.fetched) < (${end}::date + 1)::timestamp AT TIME ZONE 'UTC')
    ORDER BY COALESCE(c.created_at_source,src.fetched) DESC, c.id DESC`;
  return {sql,values:compiled.values};
}

// A context shared by two meanings cannot disambiguate the keyword.
function meaning(forms:ReturnType<typeof queryForms>,context:string){
  const matches=forms?.meanings.filter(choice=>choice.match.test(context));
  return matches?.length===1 ? matches[0].id : undefined;
}

export async function meaningSuggestions(pool:Pool,actor:Actor,input:QuickSearchRequest):Promise<MeaningSuggestions>{
  const normalized=normalizeScope(input);
  const {forms,terms,query}=normalized;
  const {sql,values}=quickScope(actor,normalized);
  // Return only matching context internally, never complete source rows or identities.
  // The limit, ordering and 130-character lead-in mirror the optional quick preview.
  const aliases=terms.map(term=>"$"+values.push(term));
  const context=(field:string)=>{
    const positions=aliases.map(term=>`NULLIF(strpos(lower(${field}),${term}),0)`);
    return `substring(COALESCE(${field},'') FROM greatest(1,least(${positions.join(',')})-130) FOR 460)`;
  };
  const {rows}=await pool.query<{title:string;text:string}>(`
    SELECT ${context('c.title')} AS title,${context('c.body_text')} AS text
    ${sql} LIMIT ${sampleLimit}
  `,values);
  if (forms?.meanings.length) {
    const counts = new Map<string, number>();
    for (const row of rows) {
      const m = meaning(forms, row.title + "\n" + row.text);
      if (m) counts.set(m, (counts.get(m) ?? 0) + 1);
    }
    const matched = forms.meanings.filter((choice) => (counts.get(choice.id) ?? 0) > 0);
    // If the headword is a known polyseme (e.g. Apple), always expose its canonical senses even if stored count is 0 on one side.
    const list = matched.length >= 2 ? matched : forms.meanings;
    return {
      choices: list.map(({ id, label, includeTerms, excludeTerms }) => ({
        id,
        label,
        count: counts.get(id) ?? 0,
        includeTerms,
        excludeTerms,
      })),
    };
  }
  if (rows.length < 4 || query.trim().length < 2) return { choices: [] };
  const domainCounts = new Map<string, number>();
  for (const row of rows) {
    const text = row.title + "\n" + row.text;
    const hits = GENERIC_DOMAIN_SENSES.filter((sense) => sense.match.test(text));
    if (hits.length === 1) {
      domainCounts.set(hits[0].id, (domainCounts.get(hits[0].id) ?? 0) + 1);
    }
  }
  const activeDomains = GENERIC_DOMAIN_SENSES
    .filter((sense) => (domainCounts.get(sense.id) ?? 0) >= 2)
    .sort((a, b) => (domainCounts.get(b.id) ?? 0) - (domainCounts.get(a.id) ?? 0));
  if (activeDomains.length < 2) return { choices: [] };
  return {
    choices: activeDomains.map(({ id, label, includeTerms, excludeTerms }) => ({
      id,
      label,
      count: domainCounts.get(id) ?? 0,
      includeTerms,
      excludeTerms,
    })),
  };
}

export function buildMeaningMatrix(
  query: string,
  documents: readonly { platform: string; title?: string; text: string }[],
) {
  const staticEntry = queryMeanings(query);
  const candidates = staticEntry?.meanings.length ? staticEntry.meanings : GENERIC_DOMAIN_SENSES;
  const rows = candidates
    .map((sense) => {
      const byPlatform = { web: 0, reddit: 0, x: 0 };
      const termCounts = new Map<string, number>();
      let total = 0;
      for (const doc of documents) {
        const ctx = `${doc.title ?? ""}\n${doc.text}`;
        const matchedSenses = candidates.filter((c) => c.match.test(ctx));
        if (matchedSenses.length !== 1 || matchedSenses[0].id !== sense.id) continue;
        total++;
        if (doc.platform === "web") byPlatform.web++;
        else if (doc.platform === "reddit") byPlatform.reddit++;
        else if (doc.platform === "x") byPlatform.x++;
        for (const t of sense.includeTerms) {
          if (ctx.toLowerCase().includes(t.toLowerCase())) {
            termCounts.set(t, (termCounts.get(t) ?? 0) + 1);
          }
        }
      }
      const topTerms = [...termCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([term]) => term);
      return {
        id: sense.id,
        label: sense.label,
        total,
        byPlatform,
        topTerms,
        ...(sense.excludeTerms.length ? { excludeTerms: sense.excludeTerms } : {}),
      };
    })
    .filter((row) => row.total > 0)
    .sort((a, b) => b.total - a.total);
  if (staticEntry) {
    return rows.length >= 2 ? rows : [];
  }
  const classifiedTotal = rows.reduce((sum, r) => sum + r.total, 0);
  if (classifiedTotal < 10) return [];
  const significant = rows.filter((r) => r.total >= 5 && r.total / classifiedTotal >= 0.15);
  return significant.length >= 2 ? significant : [];
}

export async function quickSearch(
  pool: Pool, actor: Actor, input: QuickSearchRequest, options: { fullText?: boolean } = {},
): Promise<QuickSearchResponse> {
  const normalized=normalizeScope(input);
  const {query,fromDate,toDate,platforms}=normalized;
  const {sql,values}=quickScope(actor,normalized);
  const { rows } = await pool.query<Row>(`
    SELECT c.id, p.code AS platform, COALESCE(c.title,'') AS title, COALESCE(c.body_text,'') AS text,
      COALESCE(c.permalink,c.url) AS url, c.created_at_source AS "publishedAt",
      src.id AS "sourceId", src.label AS "sourceLabel", src.fetched AS "collectedAt"
    ${sql} LIMIT ${sampleLimit + 1}
  `,values);

  const documents = rows.slice(0, sampleLimit).map(row => ({
    ...row, collectedAt: row.collectedAt.toISOString(), publishedAt: row.publishedAt?.toISOString() ?? null,
  }));
  const summarized = summarizeDocuments(query, documents, options.fullText);
  return {query, fromDate, toDate, platforms, sampleLimit, hasMore: rows.length > sampleLimit, ...summarized};
}

// Shared extraction only. The caller supplies the complete, already authorized population.
export function summarizeDocuments<T extends QuickDocument>(query: string, documents: T[], fullText = false) {
  const forms = queryForms(query);
  const terms = forms?.names.map(name=>name.toLowerCase()) ?? [query];
  const ignored = new Set(terms.flatMap(term => [...words.segment(term)].map(part => part.segment.toLowerCase())));
  ignored.add(query.toLowerCase());
  for (const variant of forms?.variants ?? []) ignored.add(variant);
  const hits = documents.map(row => {
    const preview = (field: string) => {
      if (field.length <= 460) return field;
      const lower = field.toLowerCase();
      const matches = terms.map(term => lower.indexOf(term.toLowerCase())).filter(i => i >= 0);
      const startAt = Math.max(0, (matches.length ? Math.min(...matches) : 0) - 130);
      return field.slice(startAt, startAt + 460);
    };
    const excerpt = preview(row.text);
    const headline = preview(row.title);
    const doc = fullText ? row : { ...row, title: headline, text: excerpt };
    const context = headline + "\n" + excerpt;
    return { doc, preview: { id: doc.id, title: headline, text: excerpt }, context, mentions: mentions(context, ignored) };
  });
  // Equivalent bilingual searches should reopen the same lead under either spelling.
  const subjects = [subject("all", "全部结果", terms, hits)];
  for (const choice of forms?.meanings ?? []) {
    // Conflicting or absent context stays in the original result only.
    const members=hits.filter(hit=>meaning(forms,hit.context)===choice.id);
    subjects.push(subject(choice.id,choice.label,terms,members));
  }
  return { documents: hits.map(hit => hit.doc), subjects };
}
