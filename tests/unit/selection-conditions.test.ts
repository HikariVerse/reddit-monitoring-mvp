import assert from "node:assert/strict";
import test from "node:test";
import type { ExplorePanelResult } from "../../packages/contracts/src/explore";
import { purposeOrder, researchReadings } from "../../packages/contracts/src/research-readings";

const question = "需求研究：跑鞋选购时应先问哪些条件？";
const width = {
  attribute: "鞋楦与宽度", documents: 7, threads: 5, direct: 4, direct_threads: 3,
  evidence_ref: {id: "width", member_count: 7}, direct_ref: {id: "width-same", member_count: 4},
};
const price = {
  attribute: "价格与性价比", documents: 6, threads: 4, direct: 2, direct_threads: 2,
  evidence_ref: {id: "price", member_count: 6}, direct_ref: {id: "price-same", member_count: 2},
};
const plan = {method: "selection_conditions_v1", total: 10, rows: [width, price]};

function read(selection_conditions?: object, purpose = question, state = "ready") {
  const data = selection_conditions ? {selection_conditions} : {};
  const panels = [{metrics: [{metric_id: "PR02", state, data}]}] as unknown as ExplorePanelResult[];
  return researchReadings(panels, purpose, 18);
}

test("question order distinguishes a buying guide from a price or attribute comparison", () => {
  for (const prompt of [question, "选购跑鞋", "推荐前要核实什么", "先问什么", "Buying guide", "What to ask about fit"]) {
    assert.equal(purposeOrder(prompt)[0], "active_demand", prompt);
  }
  assert.deepEqual(purposeOrder("选购预算与尺码"), ["active_demand", "price_purchase", "brand_attribute_matrix"]);
  for (const prompt of ["预算与需求", "尺码反馈和选购", "跑鞋", "需求研究：哪些痛点是售后问题？"]) {
    assert.equal(read(plan, prompt).some(r => r.needs), false, prompt);
  }
});

test("the summary cites same-sentence requests while rows retain overlapping contextual mentions", () => {
  const [answer] = read(plan);
  assert.equal(answer.id, "M_NEED_CONDITIONS");
  assert.equal(answer.section, "active_demand");
  assert.equal(answer.needs?.total, 10);
  assert.equal(answer.value, 4);
  assert.deepEqual(answer.evidence_ref, width.direct_ref);
  assert.deepEqual(answer.supporting?.map(r => r.evidence_ref), [price.direct_ref]);
  assert.deepEqual(answer.needs?.rows.map(r => [r.documents, r.direct, r.threads, r.evidence_ref]),
    [[7, 4, 5, width.evidence_ref], [6, 2, 4, price.evidence_ref]]);
  assert.match(answer.observation.zh, /鞋楦与宽度（4 篇）.*价格与性价比（2 篇）/);
  assert.match(answer.observation.checkZh ?? "", /价格上限和币种/);
  assert.match(answer.observation.en, /width and toe room \(4\)/);
});

test("one discussion or a missing direct reference cannot promote contextual mentions", () => {
  for (const patch of [
    {direct_threads: 1}, {direct_threads: 5}, {direct_threads: 0, direct: 0, direct_ref: undefined},
    {direct_ref: undefined}, {direct_ref: width.evidence_ref}, {direct_ref: {id: "", member_count: 4}},
  ]) {
    const row = {...width, ...patch};
    assert.deepEqual(read({...plan, rows: [row]}), []);
    const [answer] = read({...plan, rows: [row, price]});
    assert.deepEqual(answer.evidence_ref, price.direct_ref);
    assert.equal(answer.supporting?.length, 0);
    assert.doesNotMatch(answer.observation.zh, /鞋楦/);
    assert.deepEqual(answer.needs?.rows[0].evidence_ref, width.evidence_ref);
  }
});

test("discard inconsistent rows without dropping a valid condition", () => {
  for (const patch of [
    {evidence_ref: undefined}, {evidence_ref: width.direct_ref}, {evidence_ref: {id: "", member_count: 7}},
    {direct: 8}, {direct: -1}, {threads: 8}, {attribute: ""},
    {documents: 11, evidence_ref: {id: "wrong", member_count: 11}},
  ]) {
    const [answer] = read({...plan, rows: [{...width, ...patch}, price]});
    assert.deepEqual(answer.needs?.rows.map(r => r.attribute), [price.attribute]);
    assert.deepEqual(answer.evidence_ref, price.direct_ref);
  }
});

test("legacy, unavailable and out-of-scope plans yield no selection advice", () => {
  for (const candidate of [undefined, {}, {...plan, method: "unknown"}, {...plan, total: 1},
    {...plan, total: 19}, {...plan, rows: []}]) {
    assert.deepEqual(read(candidate), []);
  }
  assert.deepEqual(read(plan, question, "failed"), []);
});
