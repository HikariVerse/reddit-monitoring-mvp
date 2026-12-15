import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFile, mkdir } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import Fastify from 'fastify';
import { buildApp } from '../../apps/api/src/app';
import { bootstrapOwner } from '../../src/modules/access/sql';
import { registerArchiveAnalysisModule } from '../../src/modules/archive-analysis/index';
import { commitContentBatch, prepareContentBatch } from '../../src/modules/content/index';
import { startReportScheduler } from '../../src/modules/reports/orchestrator';
import { createPgExploreStudyStore } from '../../src/modules/reports/sql';
import { transaction } from '../../src/storage/db';
import { testDatabase } from '../helpers/database';
import { batchItem } from '../helpers/content-batch-fixtures';

test('natural one-minute rolling and cumulative schedules include late arrivals without changing the prior report', { timeout: 130_000 }, async (t) => {
  const db = await testDatabase(); t.after(db.close);
  const started = Date.now(), email = 'periodic@v3.test', password = 'isolated-periodic-validation', origin = 'http://periodic-v3.test';
  await bootstrapOwner(db.pool, password, email);
  // This isolated timing fixture intentionally runs at one-minute cadence.
  await db.pool.query(`UPDATE plan_collection_policy SET report_limits=report_limits || '{"minMinutes":1}'::jsonb`);
  await db.pool.query('UPDATE source_provider_budget SET enabled=false');
  const source = (await db.pool.query(`INSERT INTO collection_source(id,platform_id,primary_provider,label,target,content_kind,delivery_mode,created_at,updated_at)
    SELECT gen_random_uuid(),id,'twitterapis','Late arrival fixture','{"type":"search","query":"Headphones"}','post','pull',NOW(),NOW() FROM source WHERE code='x' RETURNING id,platform_id`)).rows[0];
  const add = async (id: string, publishedAt: string, fetchedAt: string) => transaction(db.pool, async (client) => {
    const item = batchItem(source.id, { platform: 'x', kind: 'post', externalId: id, title: 'Headphones for office calls',
      text: 'I use headphones for office calls and need comfortable fit and long battery life.', publishedAt, fetchedAt,
      url: `https://x.com/i/status/${id}`, platformDetails: { platform: 'x', conversationId: id, isReply: false, isRepost: false, isQuote: false, sensitive: false } });
    item.observation = { ...item.observation, provider: 'twitterapis', fetchedAt, sourceObservedAt: null, metrics: {} };
    await commitContentBatch(client, { id: source.id, platformId: source.platform_id, platform: 'x', provider: 'twitterapis', contentKinds: ['post'] }, prepareContentBatch([item]), fetchedAt);
  });
  await add('555008001', new Date(started - 48 * 3600_000).toISOString(), new Date(started - 3600_000).toISOString());
  const app = await buildApp({ pool: db.pool, origin, providers: [], secureCookies: false, sessionSecret: 'isolated-periodic-session'.repeat(3) }); t.after(() => app.close());
  const analysisApp = Fastify(); t.after(() => analysisApp.close());
  const archiveRuntime = await registerArchiveAnalysisModule(analysisApp, db.pool, { studyStore: createPgExploreStudyStore(db.pool) });
  const login = await app.inject({ method: 'POST', url: '/v1/auth/login', headers: { origin }, payload: { email, password } }); assert.equal(login.statusCode, 200);
  const headers = { origin, cookie: login.headers['set-cookie']!.toString().split(';')[0] };
  const plans: Array<{ id: string; mode: string }> = [];
  for (const mode of ['rolling', 'cumulative']) {
    const result = await app.inject({ method: 'POST', url: '/v1/reports/schedules', headers, payload: {
      name: `Natural ${mode}`, template: 'commerce', cadence: 'custom_interval', intervalMinutes: 1, timezone: 'Asia/Shanghai', windowHours: 96,
      config: { kind: 'report', primarySource: 'platforms', platforms: ['x'], topic: 'Headphones', useModelTerms: false, skipLlm: true,
        windowMode: mode, windowStart: new Date(started - 96 * 3600_000).toISOString(), sections: ['scope_overview'] } } });
    assert.equal(result.statusCode, 200, result.body); plans.push({ id: result.json().schedule.id, mode });
  }
  // Only the initial due slot is brought forward. The second slot is generated
  // by the real scheduler and reached by the real wall clock, with no time mock.
  await db.pool.query("UPDATE report_schedule SET next_run_at=NOW()+INTERVAL '1 second' WHERE id=ANY($1::uuid[])", [plans.map((p) => p.id)]);
  const previousTick = process.env.REPORT_SCHEDULER_TICK_MS; process.env.REPORT_SCHEDULER_TICK_MS = '5000';
  const stop = startReportScheduler({ pool: db.pool, archiveRuntime });
  const ready = async (n: number) => {
    const deadline = Date.now() + 85_000;
    while (Date.now() < deadline) {
      const rows = (await db.pool.query(`SELECT r.id,r.schedule_id,r.schedule_slot,r.report_id,r.created_at FROM report_run r
        WHERE schedule_id=ANY($1::uuid[]) AND state IN ('ready','pure_data_ready') ORDER BY created_at,id`, [plans.map((p) => p.id)])).rows;
      if (rows.length >= n) return rows;
      await delay(100);
    }
    assert.fail(`Timed out waiting for ${n} naturally scheduled reports`);
  };
  try {
    const first = await ready(2);
    const nextSlots = (await db.pool.query('SELECT id,next_run_at::text,next_run_at>NOW() AS future FROM report_schedule WHERE id=ANY($1::uuid[])', [plans.map((p) => p.id)])).rows;
    assert.ok(nextSlots.every((slot) => slot.future), `scheduler must advance its due slots: ${JSON.stringify(nextSlots)}`);
    const snapshots = new Map<string, string>();
    const read = async (id: string) => (await app.inject({ url: `/v1/reports/${id}`, headers })).json().report;
    const hash = (report: any) => createHash('sha256').update(JSON.stringify([report.scopes, report.sections, report.evidence])).digest('hex');
    for (const run of first) {
      const report = await read(run.report_id); snapshots.set(run.report_id, hash(report));
      assert.ok(!report.evidence.some((entry: { url?: string }) => entry.url?.endsWith('/555008002')));
    }
    const lateArrivedAt = new Date().toISOString();
    await add('555008002', new Date(started - 24 * 3600_000).toISOString(), lateArrivedAt);
    const second = (await ready(4)).filter((run) => !first.some((prior) => prior.id === run.id));
    assert.equal(second.length, 2);
    for (const plan of plans) {
      const before = first.find((run) => run.schedule_id === plan.id)!, after = second.find((run) => run.schedule_id === plan.id)!;
      assert.ok(new Date(after.created_at).getTime() - new Date(before.created_at).getTime() >= 55_000, 'next natural minute was not accelerated');
      const report = await read(after.report_id);
      assert.ok(report.evidence.some((entry: { url?: string }) => entry.url?.endsWith('/555008002')), `${plan.mode} includes the late published record`);
      assert.equal(hash(await read(before.report_id)), snapshots.get(before.report_id), 'prior report remains immutable');
    }
    await db.pool.query('UPDATE report_schedule SET enabled=false WHERE id=ANY($1::uuid[])', [plans.map((p) => p.id)]);
    assert.equal(Number((await db.pool.query('SELECT count(*) n FROM source_collection_job')).rows[0].n), 0);
    const duplicateSlots = await db.pool.query('SELECT schedule_id,schedule_slot,count(*) FROM report_run GROUP BY 1,2 HAVING count(*)>1'); assert.equal(duplicateSlots.rowCount, 0);
    if (process.env.SIFTLINE_V3_CAPTURE_PERIODIC) {
      const root = 'output/validation/v3-takeover'; await mkdir(root, { recursive: true });
      const path = `${root}/natural-periodic-late-${started}.json`;
      await writeFile(path, JSON.stringify({ startedAt: new Date(started).toISOString(), finishedAt: new Date().toISOString(),
        method: 'real scheduler timer, real one-minute next slot; initial due slot only adjusted', data: 'isolated fixture, no paid provider or model',
        plans, first, second, lateArrivedAt, priorSnapshotsUnchanged: true, collectionCalls: 0, modelCalls: 0 }, null, 2), { flag: 'wx' });
      console.log(path);
    }
  } finally { stop(); if (previousTick === undefined) delete process.env.REPORT_SCHEDULER_TICK_MS; else process.env.REPORT_SCHEDULER_TICK_MS = previousTick; }
});
