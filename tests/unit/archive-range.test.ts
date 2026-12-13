import assert from 'node:assert/strict';
import test from 'node:test';
import { archiveWindows, overlapsArchive } from '../../apps/web/src/lib/archiveRange';

test('archive date picks use only the linked UTC coverage, including gaps and leap days', () => {
  const now = Date.parse('2024-06-20T14:00:00Z');
  const months = ['2024-05', '2024-04', '2024-02'];
  const windows = archiveWindows(months, '2024-02-25T14:30:00Z', '2024-05-01T00:00:00Z', now);
  assert.deepEqual(windows, [
    { from: '2024-02-25', to: '2024-02-29' },
    { from: '2024-04-01', to: '2024-04-30' },
  ]);
  assert.equal(overlapsArchive(windows, '2024-03-01', '2024-03-31'), false);
  assert.equal(overlapsArchive(windows, '2024-03-01', '2024-04-01'), true);
  assert.equal(overlapsArchive(windows, '2024-05-01', ''), false);
  assert.equal(overlapsArchive(windows, '', '2024-02-24'), false);
  assert.deepEqual(archiveWindows(['2024-06', '2024-07'], null, null, now), [{ from: '2024-06-01', to: '2024-06-20' }]);
  assert.equal(archiveWindows(['2024-04'], null, '2024-04-10T00:00:01Z', now)[0]?.to, '2024-04-10');
});
