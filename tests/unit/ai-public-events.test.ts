import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import type { Pool } from 'pg';
import { aiRoutes } from '../../src/modules/ai/ai-routes.js';

test('public AI calendar sends release status and the chosen date window to SQL before limiting', async () => {
  const app = Fastify();
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const pool = {query: async (sql: string, params: unknown[]) => {
    calls.push({sql, params});
    return {rows: []};
  }} as unknown as Pool;

  try {
    await aiRoutes(app, pool);
    const url = '/v1/ai/events?from=2026-01-01&to=2026-06-30&limit=150';
    for (const query of ['eventStatus=released', 'status=released', 'eventStatus=released&status=retired']) {
      const response = await app.inject({url: url + '&' + query});
      assert.equal(response.statusCode, 200);
      const call = calls.at(-1)!;
      assert.match(call.sql, /e\.publication_status = 'published'/);
      assert.match(call.sql, /e\.event_status = \$1 AND e\.event_date >= \$2::date AND e\.event_date <= \$3::date/);
      assert.deepEqual(call.params, ['released', '2026-01-01', '2026-06-30', 150, 0]);
    }
    assert.equal((await app.inject({url: url + '&eventStatus=invalid'})).statusCode, 400);
    assert.equal(calls.length, 3);
    assert.equal((await app.inject({url: '/v1/ai/events?limit=4'})).statusCode, 200);
    assert.deepEqual(calls.at(-1)?.params, [4, 0]);
  } finally {
    await app.close();
  }
});
