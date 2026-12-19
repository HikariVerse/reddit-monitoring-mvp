import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type { ExploreOnlineInput } from '../archive-analysis/index';
import { stableUuidFromString } from '../../shared/ids/stable-id';
import { canonical } from '../../shared/canonical';
import { fail } from '../../shared/errors';

const digest = (value: unknown) => createHash('sha256').update(canonical(value)).digest('hex');

export async function saveStudyInput(client: PoolClient, studyId: string, input: ExploreOnlineInput) {
  const { docs, ...metadata } = input;
  const versions: string[] = [];
  const datasets: string[] = [];
  const documents = new Map<string, { version_id: string; content_id: string; document_json: unknown }>();
  for (const document of docs) {
    // Dataset namespaces describe the study scope, not a new version of the source text.
    const { dataset_id, ...payload } = document;
    const version = digest(payload);
    versions.push(version);
    datasets.push(dataset_id);
    // Archive hashes need an internal UUID. Keep the original evidence ID in the signed payload.
    const contentId = input.dataVersion?.startsWith('atlas-windows:') && !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(document.document_id)
      ? stableUuidFromString('reddit:content:atlas-archive:' + document.document_id) : document.document_id;
    documents.set(version, { version_id: version, content_id: contentId, document_json: payload });
  }
  const rows = [...documents.values()].sort((left, right) => left.version_id.localeCompare(right.version_id));
  for (let offset = 0; offset < rows.length; offset += 100) await client.query(
    `INSERT INTO report_explore_input_document(version_id,content_id,document_json)
     SELECT version_id,content_id,document_json FROM jsonb_to_recordset($1::jsonb)
       AS item(version_id text,content_id uuid,document_json jsonb) ORDER BY version_id
     ON CONFLICT(version_id) DO NOTHING`, [JSON.stringify(rows.slice(offset, offset + 100))]);
  const inputDigest = digest([metadata, versions, datasets]);
  await client.query(`INSERT INTO report_explore_study_input(study_id,input_digest,metadata_json,version_ids,dataset_ids)
    VALUES($1,$2,$3,$4,$5) ON CONFLICT(study_id) DO NOTHING`, [studyId, inputDigest, metadata, versions, datasets]);
  const { rows: [stored] } = await client.query<{ input_digest: string }>(
    'SELECT input_digest FROM report_explore_study_input WHERE study_id=$1', [studyId]);
  if (stored.input_digest !== inputDigest) fail(409, 'study_input_snapshot_conflict');
}

export async function loadStudyInput(pool: Pool, studyId: string, ownerUserId: string): Promise<ExploreOnlineInput | null> {
  const { rows: [manifest] } = await pool.query<{
    input_digest: string; metadata_json: Omit<ExploreOnlineInput, 'docs'>; version_ids: string[]; dataset_ids: string[];
  }>(`SELECT input_digest,metadata_json,version_ids,dataset_ids FROM report_explore_study_input input
    JOIN report_explore_study study USING(study_id)
    WHERE study_id=$1 AND study.owner_user_id=$2 AND study.expires_at>NOW()`, [studyId, ownerUserId]);
  if (!manifest) return null;
  const { metadata_json: metadata, version_ids: versions, dataset_ids: datasets } = manifest;
  if (manifest.input_digest !== digest([metadata, versions, datasets])) fail(409, 'study_input_snapshot_changed');
  const { rows } = await pool.query<{ version_id: string; document_json: Omit<ExploreOnlineInput['docs'][number], 'dataset_id'> }>(
    `SELECT saved.version_id,saved.document_json FROM unnest($1::text[]) WITH ORDINALITY AS item(version_id,position)
     JOIN report_explore_input_document saved USING(version_id) ORDER BY item.position`, [versions]);
  if (rows.length !== versions.length || rows.some((row, index) => row.version_id !== versions[index] || digest(row.document_json) !== row.version_id)) {
    fail(409, 'study_input_snapshot_changed');
  }
  return { ...metadata, docs: rows.map((row, index) => ({ ...row.document_json, dataset_id: datasets[index] })) };
}
