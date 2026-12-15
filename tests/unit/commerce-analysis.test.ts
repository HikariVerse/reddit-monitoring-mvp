import assert from "node:assert/strict";
import test from "node:test";
import { exploreFindings } from "../../apps/web/src/components/explore/exploreFindings";
import { buildDynamicGuidance } from "../../src/modules/archive-analysis/explore-guidance";
import purchaseCases from "../../plugins/zst-archive/tests/purchase-signals.json";
import corpus from "../../plugins/zst-archive/tests/commerce-feedback.json";
import { resolveBuiltinEvidence, runBuiltinExploreAnalysis } from "../../src/modules/archive-analysis/explore-fallback";

function analyze(texts: string[], legacyCommerce = false, discussionOnly = false) {
  const result = runBuiltinExploreAnalysis(texts.map((text, i) => ({
    source_id: "pg:x", source_type: "x", dataset_id: "commerce",
    document_id: String(i), thread_id: String(i), parent_id: "", author_key: String(i),
    group: "x", kind: "post", created_utc: 1795900000 + i, observed_at: 1795900001 + i,
    title: "", url: "", language: "en", text, engagement_channels: {},
  })), { groupBy: "group", query: "Auraloop", dataVersion: "sample", legacyCommerce, discussionOnly });
  const metric = (id: string) => result.panels.flatMap(p => p.metrics).find(m => m.metric_id === id)!.data;
  const members = (ref: { id: string }) => resolveBuiltinEvidence(result.studyId, ref.id, 0, 100)!.items.map(i => Number(i.document_id));
  const panelMap = Object.fromEntries(result.panels.map(p => [p.panel_id, p]));
  const findings = exploreFindings(panelMap, result.analyzedDocuments, (_, zh) => zh);
  const guidance = buildDynamicGuidance("Auraloop", {
    sourceMode: "x_api", sourceLabel: "X", engine: "pg_builtin_fast", engineLabel: "内置", potionModelReady: false,
    rawDocuments: texts.length, analyzedDocuments: result.analyzedDocuments, isSampled: false, sampleCap: 2000,
    timeRange: result.timeRange, platformBreakdown: result.platformBreakdown, impactNotes: [],
  }, result.panels, false);
  return { metric, members, findings, guidance, id: result.studyId };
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

test("purchase inquiries, actual orders, return intent and refunds stay distinct with exact source sets", () => {
  const { metric, members } = analyze(purchaseCases.map(row => String(row[0])));
  const stages = metric("MI28").stages as Array<{stage:string; documents:number; evidence_ref:{id:string}}>;
  for (const stage of ["purchased", "intent", "research", "budget", "return_intent", "returned"]) {
    const group = stages.find(s => s.stage === stage)!;
    const expected = purchaseCases.flatMap(([, labels], i) => labels.includes(stage) ? [i] : []);
    assert.ok(group, stage);
    assert.deepEqual(members(group.evidence_ref), expected, stage);
    assert.equal(group.documents, expected.length);
  }
  const states = metric("PR02").states as Array<{state:string; evidence_ref:{id:string}}>;
  for (const state of ["purchase_inquiry", "feature_request", "recommendation_request", "alternative_search"]) {
    assert.deepEqual(members(states.find(s => s.state === state)!.evidence_ref),
      purchaseCases.flatMap(([, , label], i) => label === state ? [i] : []), state);
  }
});

test("Explore highlights match the underlying evidence and use the correct denominator", () => {
  const { findings, members, guidance } = analyze(corpus.slice(0, 12).map(row => row[0]));
  const issue = findings.find(row => row.label === "产品体验线索")!;
  assert.equal(issue.value, "6");
  assert.deepEqual(members({ id: issue.evidenceId! }), [0, 1, 2, 3, 4, 5]);
  const prices = findings.find(row => row.label === "价格讨论")!;
  assert.deepEqual(members({ id: prices.evidenceId! }), [0, 2, 4]);
  assert.match(prices.lines.join(""), /3 次金额待核实/);
  assert.equal(guidance.find(g => g.category === "price")?.targetPanelId, "P12");
  assert.equal(guidance.find(g => g.id === "guide-issues")?.targetPanelId, "P11");
  assert.doesNotMatch(JSON.stringify(guidance), /转化率|漏斗|显著共现/);
  const opinions = findings.find(row => row.label === "负面评价")!;
  assert.match(opinions.lines[0], /明确正负评价 7 条，负面 4 条/);
  assert.equal(opinions.value, "57.1");
  const single = analyze([corpus[0][0]]);
  assert.equal(single.findings.length, 1);
  assert.equal(single.findings[0].label, "个案线索");
  assert.deepEqual(single.members({ id: single.findings[0].evidenceId! }), [0]);
  assert.ok(analyze([corpus[0][0], corpus[1][0]]).findings.every(f => f.unit !== "%"));
  assert.deepEqual(exploreFindings({}, 0, (_, zh) => zh), []);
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

test("basic engine labels discussion-level sentiment and keeps unverified quotes out of comparisons", () => {
  const texts = ["I paid USD 70 for Auraloop.", "Auraloop cost USD 90.", "I hate the late delivery for Auraloop."];
  const current = analyze(texts, false, true);
  assert.notEqual(current.id, analyze(texts).id);
  assert.equal(current.metric("SL09").target, "discussion_only");
  assert.equal(current.metric("MI24").target, "discussion_only");
  assert.deepEqual(current.metric("MI24").cohorts, []);
  assert.ok(Number(current.metric("PR24").documents) > 0);
  assert.ok(current.guidance.every(step => step.id !== "guide-negative-voice"));
});

test("built-in keyword and phrase evidence uses the exact scored input rows and clause boundaries",()=>{
  const {metric,members}=analyze([
    "Auraloop wireless headphones sound clear on trains.",
    "These Auraloop wireless headphones have wireless headphones controls.",
    "Auraloop supports wireless. Headphones are not included.",
    "Auraloop portable speaker lasts six hours.",
  ]);
  type Phrase={term:string;documents:number;evidence_ref:{id:string;member_count:number}};
  const terms=metric("SR04").terms as Phrase[];
  const pairs=metric("SR06").bigrams as Phrase[];
  assert.ok(terms.length && pairs.length);
  for(const row of [...terms,...pairs]){
    assert.equal(row.documents,row.evidence_ref.member_count,row.term);
    assert.equal(members(row.evidence_ref).length,row.documents,row.term);
  }
  const pair=pairs.find(row=>row.term==="wireless headphone");
  assert.ok(pair);
  assert.deepEqual(members(pair.evidence_ref),[0,1]);
});
