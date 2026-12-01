import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ReportRunCreateInputType, ReportCollectionPlanItem } from '../../packages/contracts/src/reports';
import { summarizeCollectionItems, validateReportCollectionItems } from '../../src/modules/reports/collection-plan';

test('multi-item supplements require explicit approval, unique targets and IDs while refused items stay inactive', () => {
  const action: ReportCollectionPlanItem['action'] = { enabled: true, confirmed: true, platform: 'x', targetType: 'keyword', targetValue: 'Headphones', limit: 10 };
  const plan: ReportRunCreateInputType = { template: 'commerce', title: 'Test', topic: 'Headphones', primarySource: 'platforms', collectionActions: [
    { id: 'core', role: 'core', action }, { id: 'refused', role: 'related', action: { ...action, enabled: false, confirmed: false } },
  ] };
  assert.equal(validateReportCollectionItems(plan).length, 1);
  assert.throws(() => validateReportCollectionItems({ ...plan, collectionAction: action }), /collection_plan_ambiguous/);
  assert.throws(() => validateReportCollectionItems({ ...plan, collectionActions: [{ id: 'core', role: 'core', action: { ...action, confirmed: false } }] }), /collection_plan_unconfirmed/);
  assert.throws(() => validateReportCollectionItems({ ...plan, collectionActions: [{ id: 'core', role: 'core', action }, { id: 'second', role: 'related', action }] }), /collection_plan_duplicate_target/);
  const progress: Record<string, unknown> = {};
  summarizeCollectionItems(progress, [{ id: 'core', role: 'core', platform: 'x', target: 'Headphones', status: 'succeeded', batchId: 'B1', sourceId: 'S1', insertedCount: 2, processedCount: 3 },
    { id: 'related', role: 'related', platform: 'x', target: 'Ear comfort', status: 'timeout', sourceId: 'S2' }]);
  assert.equal(progress.collectionStatus, 'timeout');
  assert.deepEqual(progress.collectionBatchIds, ['B1']);
  assert.equal(progress.collectionProcessed, 3);
});
