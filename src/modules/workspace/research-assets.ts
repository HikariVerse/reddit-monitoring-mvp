import { createHash, randomUUID } from "node:crypto";
import type { Pool } from "pg";
import type { Actor } from "../../../packages/contracts/src/access";
import type { ResearchAsset, ResearchAssetInput } from "../../../packages/contracts/src/workspace";
import type { ArchiveRuntimeFacade } from "../archive-analysis/index";
import { assertProjectWritable, resolveProjectScope } from "../projects/index";
import { AppError, fail } from "../../shared/errors";

export type AssetResearchRuntime = Pick<ArchiveRuntimeFacade, "loadStudy" | "resolveEvidence" | "retainStudy">;
type AssetRow = {
  id: string; kind: "evidence" | "finding"; study_id: string; evidence_id: string;
  intersection_ids: string[]; document_id: string | null; document_offset: number; project_id: string | null; created_at: Date;
};

async function describe(pool: Pool, runtime: AssetResearchRuntime, actor: Actor, row: AssetRow): Promise<ResearchAsset> {
  if (row.project_id) await resolveProjectScope(pool, actor, row.project_id);
  const study = await runtime.loadStudy(actor, row.study_id);
  const request = { studyId: row.study_id, evidenceId: row.evidence_id, intersectEvidenceIds: row.intersection_ids };
  let page = await runtime.resolveEvidence(actor, { ...request, offset: row.document_offset, limit: row.document_id ? 100 : 1 });
  let document = row.document_id ? page.items.find((item) => item.document_id === row.document_id) : null;
  // A bookmark is resolved from the exact original membership, never from a new keyword search.
  for (let offset = 100; row.document_id && !document && page.has_more; offset += 100) {
    page = await runtime.resolveEvidence(actor, { ...request, offset, limit: 100 });
    document = page.items.find((item) => item.document_id === row.document_id);
  }
  if (row.document_id && !document) fail(404, "saved_evidence_not_found");
  if (document) row.document_offset = page.offset + page.items.indexOf(document);
  const metric = [...study.response.panels.flatMap((panel) => panel.metrics), ...(study.response.semanticContext?.opportunityMetrics ?? [])]
    .find((metric) => JSON.stringify(metric.data).includes(JSON.stringify(row.evidence_id)));
  function selectedValues(value: unknown): Record<string, unknown> | null {
    if (!value || typeof value !== "object") return null;
    const obj = value as Record<string, unknown>;
    if (Object.values(obj).some((ref) => ref && typeof ref === "object" && "id" in ref && ref.id === row.evidence_id)) {
      return Object.fromEntries(Object.entries(obj).filter(([, item]) => item === null || ["string", "number", "boolean"].includes(typeof item)));
    }
    for (const child of Object.values(obj)) { const result = selectedValues(child); if (result) return result; }
    return null;
  }
  const dimensions = Object.entries(page.predicate).filter(([key, value]) => /^(brand|attribute|scenario|stage|period|sentiment|state|group|day|pain_theme)/.test(key) && typeof value === "string")
    .map(([, value]) => value).join(" · ");
  const firstDoc = document ?? page.items[0] ?? null;
  const selectionLabel = typeof (page as { selection?: { label?: unknown } }).selection?.label === "string"
    ? (page as { selection?: { label?: string } }).selection!.label : "";
  return {
    id: row.id, kind: row.kind, studyId: row.study_id, evidenceId: row.evidence_id,
    intersectEvidenceIds: row.intersection_ids, documentId: row.document_id, documentOffset: row.document_offset, projectId: row.project_id,
    title: document?.title || [study.response.query, metric?.title || selectionLabel, dimensions].filter(Boolean).join(" · ") || firstDoc?.title || "Research finding",
    excerpt: firstDoc ? (firstDoc.focus || firstDoc.text).slice(0, 800) : "",
    count: row.document_id ? 1 : page.total, dataVersion: study.dataVersion,
    result: row.kind === "finding" && metric ? { title: metric.title, unit: metric.unit, method: metric.method, values: selectedValues(metric.data) ?? {} } : null,
    createdAt: row.created_at.toISOString(),
  };
}

export async function saveResearchAsset(pool: Pool, runtime: AssetResearchRuntime, actor: Actor, input: ResearchAssetInput) {
  const isAtlasEvidencePoint = input.kind === "evidence" && input.studyId.startsWith("atlas_") && Boolean(input.evidenceId);
  if (!isAtlasEvidencePoint && (input.kind === "evidence") !== Boolean(input.documentId)) fail(422, "asset_document_required");
  if (input.projectId) await assertProjectWritable(pool, actor, input.projectId);
  const row: AssetRow = { id: randomUUID(), kind: input.kind, study_id: input.studyId, evidence_id: input.evidenceId,
    intersection_ids: [...(input.intersectEvidenceIds ?? [])].sort(), document_id: input.documentId ?? null,
    document_offset: 0, project_id: input.projectId ?? null, created_at: new Date() };
  const description = await describe(pool, runtime, actor, row);
  await runtime.retainStudy(actor, input.studyId);
  const key = createHash("sha256").update(JSON.stringify([row.kind, row.study_id, row.evidence_id, row.intersection_ids, row.document_id])).digest("hex");
  const { rows: [saved] } = await pool.query<{ id: string }>(`INSERT INTO workspace_research_asset
    (id,user_id,resource_key,kind,study_id,evidence_id,intersection_ids,document_id,project_id,document_offset,search_text)
    VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11)
    ON CONFLICT(user_id,resource_key) DO UPDATE SET project_id=COALESCE(EXCLUDED.project_id,workspace_research_asset.project_id)
    RETURNING id`, [row.id, actor.userId, key, row.kind, row.study_id, row.evidence_id,
    JSON.stringify(row.intersection_ids), row.document_id, row.project_id, row.document_offset,
    `${description.title}\n${description.excerpt}\n${JSON.stringify(description.result?.values ?? {})}`]);
  return saved;
}

export async function listResearchAssets(pool: Pool, runtime: AssetResearchRuntime, actor: Actor,
  options: { q?: string; kind?: 'evidence' | 'finding'; offset?: number; limit?: number } = {}) {
  const limit = options.limit ?? 50;
  const offset = options.offset ?? 0;
  const pattern = `%${(options.q ?? '').trim().replace(/[\\%_]/g, '\\$&')}%`;
  const assets: ResearchAsset[] = [];
  let unavailable = 0;
  let authorized = 0;
  for (let scanned = 0; ; scanned += 100) {
    const { rows } = await pool.query<AssetRow>(`SELECT * FROM workspace_research_asset WHERE user_id=$1
      AND ($2::text IS NULL OR kind=$2) AND search_text ILIKE $3
      ORDER BY created_at DESC,id LIMIT 100 OFFSET $4`, [actor.userId, options.kind ?? null, pattern, scanned]);
    for (const row of rows) {
      try {
        const asset = await describe(pool, runtime, actor, row);
        if (authorized++ < offset) continue;
        if (assets.length === limit) return { assets, unavailable, hasMore: true, offset, limit };
        assets.push(asset);
      } catch (error) {
        if (!(error instanceof AppError) || ![403, 404, 409, 503].includes(error.statusCode)) throw error;
        // Search and pagination never expose whether revoked previews match a term.
        if (!options.q && !options.kind && offset === 0) unavailable++;
      }
    }
    if (rows.length < 100) break;
  }
  return { assets, unavailable, hasMore: false, offset, limit };
}
