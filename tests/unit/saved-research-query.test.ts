import assert from 'node:assert/strict';
import test from 'node:test';
import { Value } from '@sinclair/typebox/value';
import { SavedResearchQuery, resolveSavedResearchWindow } from '../../packages/contracts/src/explore';

const query: SavedResearchQuery = { kind: 'research', query: 'Headphones', purpose: '', platforms: ['x'],
  fromDate: '2026-01-01', toDate: '2026-01-31', profile: 'fast' };

test('saved research keeps fixed dates and resolves relative windows against the execution UTC day', () => {
  const relative: SavedResearchQuery = { ...query, timeWindow: { mode: 'relative', days: 7 } };
  assert.deepEqual(resolveSavedResearchWindow(query, new Date('2026-12-01T01:00:00+08:00')), { fromDate: '2026-01-01', toDate: '2026-01-31' });
  assert.deepEqual(resolveSavedResearchWindow(relative, new Date('2026-12-01T01:00:00+08:00')), { fromDate: '2026-11-24', toDate: '2026-11-30' });
  assert.deepEqual(resolveSavedResearchWindow(relative, new Date('2026-12-01T09:00:00+08:00')), { fromDate: '2026-11-25', toDate: '2026-12-01' });
});

test('saved research rejects invalid relative windows and ephemeral run/cutoff fields', () => {
  assert.equal(Value.Check(SavedResearchQuery, { ...query, timeWindow: { mode: 'relative', days: 0 } }), false);
  assert.equal(Value.Check(SavedResearchQuery, { ...query, timeWindow: { mode: 'relative', days: 7.5 } }), false);
  assert.equal(Value.Check(SavedResearchQuery, { ...query, request: { sourceMode: 'x_api', query: 'Headphones', runId: 'run-old' } }), false);
});
