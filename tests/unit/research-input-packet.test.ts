import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boundedResearchPacket } from '../../src/modules/reports/input-packet';

test('model input remains valid JSON within budget and preserves measures, source identities and complete review claims', () => {
  const input = { scopes: [{ id: 'x', analyzed: { value: 24, unit: 'posts' } }, { id: 'web', analyzed: { value: 2, unit: 'articles' } }],
    charts: [{ xLabels: ['a', 'b'], series: [{ data: [1, 2] }] }],
    samples: Array.from({ length: 24 }, (_, number) => ({ number: number + 1, text: 'Long source text. '.repeat(100) })),
    metrics: [{ id: 'M1', value: 100.1234, denominator: 'Distinct core X posts', unit: '%' }],
    narrative: { summary: 'A complete claim must never be cut halfway.'.repeat(4), findings: [] } };
  const original = structuredClone(input);
  const packet = boundedResearchPacket(input, 4000);
  assert.ok(packet);
  assert.ok(packet.json.length <= 4000);
  assert.deepEqual(JSON.parse(packet.json), packet.value);
  assert.deepEqual(packet.value.scopes, input.scopes);
  assert.deepEqual(packet.value.metrics, input.metrics);
  assert.deepEqual(packet.value.narrative, input.narrative);
  assert.ok(packet.value.samples.some(({ number }) => number > 12), 'input must not become the first page only');
  assert.ok(packet.value.samples.every(({ text }) => text === input.samples[0].text), 'keep source context intact while reducing whole records');
  assert.deepEqual(input, original, 'compaction must not mutate cached evidence');
  assert.equal(boundedResearchPacket({ narrative: { summary: 'x'.repeat(5000) } }, 4000), null);
  assert.equal(boundedResearchPacket(input, 4000, { preserveRecords: true }), null,
    'review cannot silently remove a cited source or measured row to fit the budget');
  assert.equal(boundedResearchPacket({ charts: [{ data: 'x'.repeat(5000) }] }, 4000, { preserveRecords: true }), null,
    'rankings may depend on chart values; semantic review cannot silently discard them either');
});
