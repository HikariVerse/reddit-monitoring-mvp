import type { Pool, PoolClient } from 'pg';
import type { Actor } from '../../../packages/contracts/src/access';
import type { ReportCollectionPlanItem, ReportRunCreateInputType } from '../../../packages/contracts/src/reports';
import type { ContentProvider } from '../../connectors/shared/content-provider.interface';
import { fail } from '../../shared/errors';
import { transaction } from '../../storage/db';
import { notifyChannel } from '../../platform/pg-notify';
import { enqueueOnDemandCollection, cancelUnstartedResearchCollection } from '../collection/index';

export interface CollectionOutcome { status: string; batchId: string | null; insertedCount: number; processedCount: number; error: string | null }
export interface CollectionItemProgress {
  id: string; role: 'core' | 'related'; platform: string; target: string;
  jobId?: string; sourceId?: string; status: string; batchId?: string | null;
  insertedCount?: number; processedCount?: number; error?: string | null;
}

export function validateReportCollectionItems(plan: ReportRunCreateInputType) {
  if (plan.collectionActions && plan.collectionAction) fail(422, 'collection_plan_ambiguous');
  const items = plan.collectionActions ?? [];
  if (new Set(items.map((item) => item.id)).size !== items.length) fail(422, 'collection_plan_duplicate_id');
  const selected = items.filter((item) => item.action.enabled);
  if (selected.some((item) => !['x', 'reddit', 'bluesky'].includes(item.action.platform))) fail(422, 'collection_plan_platform_unsupported');
  if (selected.some((item) => !item.action.targetValue.trim())) fail(422, 'collection_plan_empty_target');
  if (selected.some((item) => !item.action.confirmed)) fail(422, 'collection_plan_unconfirmed');
  const keys = selected.map(({ action }) => JSON.stringify([action.platform, action.targetType, action.targetValue.trim().toLowerCase()]));
  if (new Set(keys).size !== keys.length) fail(422, 'collection_plan_duplicate_target');
  return selected;
}

export function summarizeCollectionItems(progress: Record<string, unknown>, items: CollectionItemProgress[]) {
  progress.collectionItems = items;
  const canceled = items.some((item) => item.status === 'canceled');
  progress.collectionStatus = canceled ? 'canceled' : items.some((item) => item.status === 'timeout') ? 'timeout'
    : items.every((item) => ['succeeded', 'completed'].includes(item.status)) ? 'succeeded' : 'partial';
  progress.collectionBatchIds = [...new Set(items.flatMap((item) => item.batchId ? [item.batchId] : []))];
  progress.collectionSourceIds = [...new Set(items.flatMap((item) => item.sourceId ? [item.sourceId] : []))];
  progress.collectionInserted = items.reduce((sum, item) => sum + (item.insertedCount ?? 0), 0);
  progress.collectionProcessed = items.reduce((sum, item) => sum + (item.processedCount ?? 0), 0);
}

export async function cancelReportCollectionItems(db: Pool | PoolClient, progress: Record<string, unknown>, ownerUserId: string) {
  const items = Array.isArray(progress.collectionItems) ? progress.collectionItems as CollectionItemProgress[] : [];
  for (const item of items) if (item.jobId && await cancelUnstartedResearchCollection(db, item.jobId, ownerUserId)) item.status = 'cancelled';
  if (items.length) summarizeCollectionItems(progress, items);
}

export function resolveEnabledProviderForPlatform(providers: ContentProvider[], platform: string): ContentProvider | undefined {
  const preferred = platform === 'x' ? 'twitterapis' : platform === 'reddit' ? 'kaix' : platform === 'bluesky' ? 'bluesky_appview' : null;
  if (preferred) {
    const exact = providers.find((provider) => provider.capability.provider === preferred && provider.capability.enabled);
    if (exact) return exact;
  }
  return providers.find((provider) => provider.capability.platform === platform && provider.capability.enabled);
}

export async function executeCollectionItems(input: {
  pool: Pool; providers: ContentProvider[]; runId: string; items: ReportCollectionPlanItem[];
  createdAt: Date; projectId: string | null; from?: string | null; to?: string | null;
  progress: Record<string, unknown>; refreshActor: () => Promise<Actor | null>;
  wait: (jobId: string, deadline: number) => Promise<CollectionOutcome>;
}) {
  const { pool, runId, progress } = input;
  const saved = (progress.collectionItems ?? []) as CollectionItemProgress[];
  const items = input.items.map((item): CollectionItemProgress => saved.find((row) => row.id === item.id) ?? ({
    id: item.id, role: item.role, platform: item.action.platform, target: item.action.targetValue, status: 'pending',
  }));
  const deadline = typeof progress.collectionDeadline === 'number' ? progress.collectionDeadline : Date.now() + 120_000;
  progress.collectionDeadline = deadline;
  progress.collectionItems = items;
  const persist = (db: Pool | PoolClient) => db.query('UPDATE report_run SET step_progress_json=$2,updated_at=NOW() WHERE id=$1', [runId, progress]);
  // Validate every channel before enqueueing any item. Workers enforce permissions and budgets again.
  for (const [index, { action }] of input.items.entries()) {
    if (!items[index].jobId && !resolveEnabledProviderForPlatform(input.providers, action.platform)) fail(503, 'collection_provider_unavailable');
  }
  await persist(pool);
  const queuedItems = await transaction(pool, async (client) => {
    const { rows: [run] } = await client.query<{ cancel_requested: boolean }>('SELECT cancel_requested FROM report_run WHERE id=$1 FOR UPDATE', [runId]);
    if (!run || run.cancel_requested) return null;
    let created = false;
    // Consistent target lock order; all admissions commit together before any worker is notified.
    const pending = input.items.map((item, index) => ({ ...item, index })).filter(({ index }) => !items[index].jobId)
      .sort((left, right) => JSON.stringify([left.action.platform, left.action.targetType, left.action.targetValue.trim().toLowerCase()])
        .localeCompare(JSON.stringify([right.action.platform, right.action.targetType, right.action.targetValue.trim().toLowerCase()])));
    for (const { action, index } of pending) {
      const row = items[index];
      if (Date.now() >= deadline) { row.status = 'timeout'; row.error = 'Collection plan deadline reached before enqueue'; continue; }
      const actor = await input.refreshActor();
      if (!actor) fail(403, 'actor_revoked');
      const until = input.to ? Math.min(input.createdAt.getTime(), Date.parse(input.to)) : input.createdAt.getTime();
      const since = Math.max(until - (action.lookbackDays ?? 7) * 86400000, input.from ? Date.parse(input.from) : -Infinity);
      if (!Number.isFinite(since) || !Number.isFinite(until) || since >= until) fail(422, 'invalid_collection_window');
      const result = await enqueueOnDemandCollection(client, actor, input.providers, {
        platform: action.platform as 'reddit' | 'x' | 'bluesky', targetType: action.targetType === 'keyword' ? 'search' : action.targetType,
        targetValue: action.targetValue, projectId: input.projectId ?? undefined, limit: action.limit,
        from: new Date(since).toISOString(), to: new Date(until).toISOString(), includeComments: Boolean(action.includeComments),
        requestKey: `report-run:${runId}:collect:${row.id}`,
      });
      Object.assign(row, { jobId: result.jobId, sourceId: result.sourceId, status: 'running' });
      created ||= result.created;
    }
    await persist(client);
    return { created };
  });
  if (!queuedItems) return { canceled: true, items };
  if (queuedItems.created) await notifyChannel(pool, 'collection_jobs_ready');
  const outcomes = await Promise.all(items.map((row) => row.jobId ? input.wait(row.jobId, deadline) : Promise.resolve(null)));
  for (const [index, outcome] of outcomes.entries()) if (outcome) Object.assign(items[index], outcome);
  const canceled = items.some((item) => item.status === 'canceled');
  if (canceled) {
    const actor = await input.refreshActor();
    if (actor) for (const row of items) if (row.jobId) await cancelUnstartedResearchCollection(pool, row.jobId, actor.userId);
  }
  summarizeCollectionItems(progress, items);
  await persist(pool);
  return { canceled, items };
}
