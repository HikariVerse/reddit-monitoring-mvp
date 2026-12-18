import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { Actor } from "../../../packages/contracts/src/access";
import { fail } from "../../shared/errors";
import type { ArchiveRuntimeFacade } from "../archive-analysis/index";
import { loadEffectivePolicyForUser } from "../collection/index";
import { assertProjectWritable } from "../projects/index";
import { startOrReuseReportRun } from "../reports/orchestrator";
import { createPgExploreStudyStore, getRunForActor } from "../reports/sql";
import { writeAuditLog } from "./sql";
import { isPersonalPrincipal } from "./personal-principal";
import { consumeEntitlement } from "./subscriptions";

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const studyKey = /^[a-zA-Z0-9_-]{1,128}$/;
type Permission = "project.save" | "report.create" | "report" | "schedule.draft" | "schedule.control" | "schedule.read";

function intersect(a: string[] | null, b: string[] | null) {
  if (a === null || b === null) return a ?? b;
  return a.filter(id => b.includes(id));
}

// Never use the caller's role or cached source list to enlarge a live grant.
// On commit lock the credential so a concurrent revoke serializes with this write.
export async function currentActor(db: Pool | PoolClient, actor: Actor, permission: Permission, lock = false): Promise<Actor> {
  const machine = actor.clientKind === "machine";
  if (machine && !isPersonalPrincipal(actor)) fail(403, "Personal credential required");
  const { rows: [row] } = await db.query<{role: Actor["role"]; allowed_source_ids: string[] | null; scopes: string[]}>(
    `SELECT u.role,k.allowed_source_ids,k.scopes
     FROM ${machine ? "personal_mcp_key" : "app_session"} k JOIN app_user u ON u.id=k.user_id
     WHERE k.id=$1 AND k.user_id=$2 AND k.credential_version=u.credential_version
       AND u.status='active' AND k.expires_at>clock_timestamp()
       ${machine ? "" : "AND k.client_kind='browser'"} ${lock ? "FOR SHARE OF k,u" : ""}`,
    [actor.sessionId, actor.userId],
  );
  if (!row || row.role !== actor.role) fail(401, "Authorization changed");
  if (machine && (!row.scopes.includes(permission) || !actor.scopes.includes(permission))) fail(403, "MCP scope required");
  const policy = await loadEffectivePolicyForUser(db, actor.userId);
  if (machine && row.role === "viewer" && !policy.exportEnabled) fail(403, "Export disabled");
  const sources = intersect(actor.allowedSourceIds, row.allowed_source_ids);
  const allowedSourceIds = row.role === "viewer" ? intersect(sources, policy.allowedSourceIds) : sources;
  if (lock && JSON.stringify(allowedSourceIds) !== JSON.stringify(actor.allowedSourceIds)) fail(403, "Source access changed");
  return { ...actor, allowedSourceIds, planTier: policy.planTier };
}

export async function recordWrite(client: PoolClient, actor: Actor, permission: Exclude<Permission,"report"|"schedule.read">,
  resourceId: string, operationId: string) {
  const machine = actor.clientKind === "machine";
  if (machine) {
    const usage = await consumeEntitlement(client, actor.userId, "mcpWrite", operationId);
    if (usage.duplicate) fail(409, "Operation already applied");
  }
  await currentActor(client, actor, permission, true);
  if (machine) await client.query("UPDATE personal_mcp_key SET last_write_at=clock_timestamp() WHERE id=$1", [actor.sessionId]);
  await writeAuditLog(client, {
    actorUserId: actor.userId, actorType: machine ? "machine" : "session",
    action: (machine ? "mcp." : "assistant.") + permission,
    resourceType: permission.startsWith("schedule.") ? "report_schedule" : permission === "report.create" ? "report_run" : "project",
    resourceId, meta: machine ? { personalKeyId: actor.sessionId } : {},
  });
}

async function snapshot(archive: ArchiveRuntimeFacade, actor: Actor, studyId: string) {
  if (typeof studyId !== "string" || !studyKey.test(studyId)) fail(400, "Invalid study ID");
  const study = await archive.loadStudy(actor, studyId);
  if (!study.request.researchAccess && (actor.clientKind === "machine" || actor.allowedSourceIds !== null))
    fail(403, "Study access unverifiable");
  return study;
}

export async function saveResearchProject(pool: Pool, archive: ArchiveRuntimeFacade, caller: Actor,
  { studyId, projectId, name }: { studyId: string; projectId?: string; name?: string },
  guard?:(client:PoolClient)=>Promise<void>) {
  if (projectId !== undefined && !uuid.test(projectId)) fail(400, "Invalid project ID");
  if (name !== undefined && (!name.trim() || name.length > 80)) fail(400, "Invalid project name");
  const actor = await currentActor(pool, caller, "project.save");
  const study = await snapshot(archive, actor, studyId);
  const store = createPgExploreStudyStore(pool, async (client, target, alreadySaved) => {
    const project = await assertProjectWritable(client, actor, target);
    if (actor.clientKind === "machine" && (project.owner_user_id !== actor.userId || project.is_shared))
      fail(403, "Personal projects only");
    // The study row is locked inside saveAsProject. Retries observe its original project.
    if (!alreadySaved) await recordWrite(client, actor, "project.save", target, "save:" + studyId);
    await guard?.(client);
  });
  const saved = await store.saveAsProject(actor, studyId, name?.trim() || study.response.query.trim().slice(0,80) || "研究快照",
    projectId ?? study.projectId ?? undefined);
  return { studyId, projectId: saved.projectId };
}

export async function readResearchRun(pool: Pool, archive: ArchiveRuntimeFacade, caller: Actor, runId: string) {
  if (!uuid.test(runId)) fail(400, "Invalid run ID");
  const actor = await currentActor(pool, caller, "report");
  const run = await getRunForActor(pool, actor, runId, archive);
  if (run.dataAccess !== "available") fail(403, "Run access revoked");
  return { runId: run.id, state: run.state, stage: run.stageLabel, reportId: run.reportId };
}

export async function startResearchReport(pool: Pool, archive: ArchiveRuntimeFacade, caller: Actor,
  { studyId, requestId, title }: { studyId: string; requestId: string; title?: string },
  guard?:(client:PoolClient)=>Promise<void>) {
  if (typeof requestId !== "string" || !requestId.trim() || requestId.length > 128) fail(400, "Invalid request ID");
  if (title !== undefined && (!title.trim() || title.length > 200)) fail(400, "Invalid report title");
  const actor = await currentActor(pool, caller, "report.create");
  const study = await snapshot(archive, actor, studyId);
  const namespace = actor.clientKind === "machine" ? actor.sessionId : "assistant";
  const idempotencyKey = "study:" + createHash("sha256").update(JSON.stringify([namespace,requestId])).digest("hex");
  const entry=studyId.startsWith('atlas_')?await (await import('../research/service.js')).readArtifact({pool,archiveRuntime:archive},actor,studyId):null
  const topic = (entry?.manifest.question||study.response.query).trim().slice(0,300);
  // Replaying after the study was saved to a project must keep the original run's binding.
  const { rows: [previous] } = await pool.query(
    "SELECT plan_json->>'projectId' AS project_id FROM report_run WHERE owner_user_id=$1 AND idempotency_key=$2",
    [actor.userId,idempotencyKey]);
  const run = await startOrReuseReportRun({pool, archiveRuntime:archive}, actor, {
    idempotencyKey, template:entry?.manifest.template||"commerce", primarySource:"explore_study", reuseStudyId:studyId,
    projectId: previous ? previous.project_id : study.projectId, topic,
    title: title?.trim() || (topic || "研究").slice(0,180) + " · 数据报告",
    skipLlm:true, useModelTerms:false,
  }, { onInserted: async (client, id) => {
    await recordWrite(client, actor, "report.create", id, idempotencyKey);
    await guard?.(client);
  } });
  return readResearchRun(pool, archive, actor, run.id);
}
