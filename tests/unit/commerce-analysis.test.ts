import assert from "node:assert/strict";
import test from "node:test";
import corpus from "../../plugins/zst-archive/tests/commerce-feedback.json";
import { resolveBuiltinEvidence, runBuiltinExploreAnalysis } from "../../src/modules/archive-analysis/explore-fallback";

function analyze(texts: string[], legacyCommerce = false) {
  const result = runBuiltinExploreAnalysis(texts.map((text, i) => ({
    source_id: "pg:x", source_type: "x", dataset_id: "commerce",
    document_id: String(i), thread_id: String(i), parent_id: "", author_key: String(i),
    group: "x", kind: "post", created_utc: 1795900000 + i, observed_at: 1795900001 + i,
    title: "", url: "", language: "en", text, engagement_channels: {},
  })), { groupBy: "group", query: "Auraloop", dataVersion: "sample", legacyCommerce });
  const metric = (id: string) => result.panels.flatMap(p => p.metrics).find(m => m.metric_id === id)!.data;
  const members = (ref: { id: string }) => resolveBuiltinEvidence(result.studyId, ref.id, 0, 100)!.items.map(i => Number(i.document_id));
  return { metric, members, id: result.studyId };
}

test("commerce pain tags use unique documents, precise evidence and grounded complaints in both languages", () => {
  const { metric, members } = analyze(corpus.map(([text]) => text));
  const groups = metric("OD06").clusters as Array<{ name: string; documents: number; evidence_ref: { id: string } }>;
  const expected = corpus.flatMap(([, ...labels]) => labels);
  assert.deepEqual(groups.map(g => g.name).sort(), [...new Set(expected)].sort());
  for (const group of groups) {
    const ids = corpus.flatMap(([, ...labels], i) => labels.includes(group.name) ? [i] : []);
    assert.deepEqual(members(group.evidence_ref), ids, group.name);
    assert.equal(group.documents, ids.length);
  }
  assert.equal(groups[0].name, "续航与充电");
  assert.equal(metric("OD30").pain, corpus.filter(row => row.length > 1).length);
});

test("the original twelve reviews retain all six battery complaints and do not claim $ is a currency", () => {
  const texts = corpus.slice(0, 12).map(row => row[0]);
  const current = analyze(texts);
  const old = analyze(texts, true);
  assert.notEqual(current.id, old.id);
  assert.deepEqual(old.metric("OD06").clusters, []);
  assert.equal((old.metric("MI24").cohorts as { median: number }[])[0].median, 89);
  assert.equal(current.metric("OD30").pain, 6);
  const prices = current.metric("MI24");
  assert.equal(current.metric("PR24").documents, 3);
  assert.equal(prices.omitted_mentions, 3);
  assert.deepEqual(prices.cohorts, []);
  assert.deepEqual(current.members(prices.omitted_evidence as { id: string }), [0, 2, 4]);
  assert.deepEqual((prices.omitted_examples as { raw: string }[]).map(r => r.raw), ["$79", "$89", "$99"]);
});

test("amounts respect currency, decimals, role, period, omitted fees and range boundaries", () => {
  const { metric, members } = analyze([
    "I paid EUR 19,99 for Auraloop.", "I bought Auraloop for €39.99.",
    "Budget for Auraloop is EUR 30–50.", "Auraloop costs US$1,299.50.",
    "I paid EUR 8/mo for Auraloop.", "运费 19 元，Auraloop 另算。",
    "Auraloop 实付 299元。", "Auraloop costs ¥500.", "The shipping fee for Auraloop was USD 15.",
    "Auraloop costs EUR 1.299,50.", "This unrelated shirt costs EUR 12.", "My budget for Auraloop is CAD 90 per year.",
  ]);
  type Ref = { id: string };
  const groups = metric("MI24").cohorts as Array<{
    currency: string; kind: string; period: string; amount_role: string; median: number; observations: number;
    evidence_ref: Ref; buckets: Array<{ mentions: number; evidence_ref: Ref }>;
  }>;
  const rows = groups.map(g => [g.currency, g.kind, g.period, g.amount_role, Number(g.median.toFixed(2)), members(g.evidence_ref)]);
  assert.deepEqual(rows.sort(), [
    ["EUR", "实付", "unspecified", "point", 29.99, [0, 1]],
    ["EUR", "预算", "unspecified", "low", 30, [2]], ["EUR", "预算", "unspecified", "high", 50, [2]],
    ["USD", "标价", "unspecified", "point", 1299.5, [3]], ["EUR", "实付", "monthly", "point", 8, [4]],
    ["CNY", "实付", "unspecified", "point", 299, [6]], ["EUR", "标价", "unspecified", "point", 1299.5, [9]],
    ["CAD", "预算", "annual", "point", 90, [11]],
  ].sort());
  for (const group of groups) {
    assert.equal(group.observations, group.buckets.reduce((n, b) => n + b.mentions, 0));
    assert.deepEqual(group.buckets.flatMap(b => members(b.evidence_ref)).sort(), members(group.evidence_ref).sort());
  }
  assert.equal(metric("MI24").omitted_mentions, 4);
});
