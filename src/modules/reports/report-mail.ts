import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { Actor } from "../../../packages/contracts/src/access";
import { AppError, fail } from "../../shared/errors";
import { transaction } from "../../storage/db";
import { consumeEntitlement, getEffectiveEntitlements, scheduleBlock, sendPlainEmail, verifiedAccountEmail } from "../access/index";
import { assertBrowserExportAllowed } from "../collection/index";
import type { ReportOrchestratorDeps } from "./orchestrator";
import { hydrateActorByUserId } from "./report-actor";
import { getRunForActor, getReportForActor, type ReportScheduleRow } from "./sql";

const TEMPLATE = 2;
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const digest = (...fields: unknown[]) => hash(JSON.stringify(fields));
const transport = () => {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.AUTH_EMAIL_FROM?.trim();
  return process.env.REPORT_EMAIL_ENABLED === "true" && apiKey && from ? { apiKey, from } : null;
};

export function mailQuality(count: number, latest: number, now = Date.now()) {
  if (!count) return "empty";
  if (!Number.isFinite(latest) || latest > now) return "undated";
  return latest < now - 7 * 86400000 ? "stale" : "ready";
}

// Bind to this verification, not just the address. Changing back to the same
// address after a verification reset must not restore a prior authorization.
async function identity(db: Pool | PoolClient, userId: string) {
  const user = await verifiedAccountEmail(db, userId);
  const to = user?.email ?? null;
  return {
    to, recipient: hash(to?.toLowerCase() ?? ""),
    binding: to && user ? digest(userId, to, user.stamp) : null,
  };
}

// Called inside the report admission transaction, after the owner lock.
// A manual execution can supply an example email, never automatic delivery.
export async function bindScheduleRun(client: PoolClient, runId: string, schedule: ReportScheduleRow, dueSlot?: string) {
  const { rows: [current] } = await client.query<ReportScheduleRow & {eligible: boolean}>(
    `SELECT *, mail_authorized_at <= next_run_at AS eligible FROM report_schedule
     WHERE id=$1 AND owner_user_id=$2 AND revision=$3
       AND ($4::timestamptz IS NULL OR (enabled AND next_run_at=$4))
     FOR NO KEY UPDATE`, [schedule.id, schedule.owner_user_id, schedule.revision, dueSlot ?? null]);
  if (!current) fail(409, "计划已修改或暂停，请刷新后重试。");
  const plan = await getEffectiveEntitlements(client, current.owner_user_id);
  const blocked = scheduleBlock(plan, current.id, current.cadence, current.interval_minutes);
  if (blocked) fail(403, blocked);
  const grant = dueSlot && current.eligible && current.mail_binding && !String((current.config_json as Record<string,unknown>)?.reuseStudyId??'').startsWith('atlas_') ? current.mail_nonce : null;
  await client.query(
    `UPDATE report_run SET schedule_revision=$2, mail_grant=$3,
       delivery_status=CASE WHEN $3::uuid IS NOT NULL THEN 'pending' END,
       delivery_check_at=CASE WHEN $3::uuid IS NOT NULL THEN now() END WHERE id=$1`,
    [runId, current.revision, grant]);
}

async function loadMessage(deps: ReportOrchestratorDeps, actor: Actor, runId: string) {
  const { pool, archiveRuntime } = deps;
  const run = await getRunForActor(pool, actor, runId, archiveRuntime);
  if (run.dataAccess === "unavailable") fail(503, "暂时无法核对资料权限");
  if (!run.scheduleId || run.dataAccess !== "available" || !run.reportId) fail(409, "当前无法读取计划结果");
  const report = await getReportForActor(pool, actor, run.reportId, archiveRuntime);
  if (report.provenance?.atlasStudyId) fail(409,'开放研究自动稿仅供站内复核，未开放邮件投递')
  if (report.runId !== runId || report.scheduleId !== run.scheduleId) fail(409, "计划结果已变更");
  const account = await identity(pool, actor.userId);
  const latest = report.evidence.reduce((latest, item) => {
    const published = Date.parse(item.publishedAt ?? "");
    return Number.isFinite(published) ? Math.max(latest,published) : latest;
  }, -Infinity);
  const now = Date.now();
  const quality = mailQuality(report.analyzedCount ?? report.evidenceCount, latest, now);
  const subject = "SIFTLINE · " + report.title.replace(/[\r\n]/g, " ").slice(0, 160);
  const text = [report.primarySourceLabel, report.sampleSummary, report.summary.slice(0, 3000),
    ...report.evidence.slice(0, 5).map((item, i) => `[${i+1}] ${item.title} · ${item.sourceLabel} ${item.publishedAt?.slice(0, 10) ?? ""}`),
    "登录 SIFTLINE，在自动化中心查看本次运行和引用，或撤回自动邮件授权。"].filter(Boolean).join("\n\n");
  // Scope-relative E-01 etc. and moving time windows cannot identify new evidence.
  const evidenceKeys = [...new Set(report.evidence
    .filter(item => mailQuality(1, Date.parse(item.publishedAt ?? ""), now) === "ready")
    .map(item => digest(item.platform, item.documentId || item.url || [item.sourceLabel, item.title, item.publishedAt])))];
  const token = digest(TEMPLATE, runId, account.binding, report.id, report.reportVersion, subject, text, evidenceKeys);
  return { ...account, runId, scheduleId: run.scheduleId, report, quality, subject, text, evidenceKeys, token };
}
type Message = Awaited<ReturnType<typeof loadMessage>>;

type Context = ReportScheduleRow & {
  schedule_revision: string | null;
  mail_grant: string | null;
  delivery_status: string | null;
};
async function context(db: Pool | PoolClient, actor: Actor, message: Message, lock: boolean) {
  const { rows: [current] } = await db.query<Context>(
    `SELECT s.*, r.schedule_revision, r.mail_grant, r.delivery_status
     FROM report_schedule s JOIN report_run r ON s.id=r.schedule_id
       JOIN report_document d ON d.id=r.report_id AND d.run_id=r.id AND d.schedule_id=s.id
     WHERE s.owner_user_id=$1 AND r.owner_user_id=$1 AND d.owner_user_id=$1
       AND s.id=$2 AND r.id=$3 AND d.id=$4 AND d.report_version=$5
       AND date_trunc('milliseconds',d.updated_at)=$6 AND d.deleted_at IS NULL
       AND r.state IN ('ready','pure_data_ready')
     ${lock ? "FOR NO KEY UPDATE OF s, r FOR SHARE OF d" : ""}`,
    [actor.userId, message.scheduleId, message.runId, message.report.id, message.report.reportVersion, message.report.updatedAt]);
  if (!current) fail(409, "报告或计划已变更，请重新预览。");
  return current;
}

function consentToken(msg: Message, schedule: Context) {
  if (!schedule.enabled || !msg.binding || schedule.mail_binding ||
      schedule.schedule_revision !== schedule.revision || (schedule.config_json.kind ?? "report") !== "report") return null;
  return digest("authorize-future", msg.scheduleId, msg.token, schedule.revision, schedule.mail_nonce);
}

export async function authorizeReportMail(deps: ReportOrchestratorDeps, actor: Actor, id: string, runId: string, confirm: string) {
  const msg = await loadMessage(deps, actor, runId);
  if (!transport() || !msg.to || msg.scheduleId !== id) fail(409, "请先启用邮件服务并验证本人邮箱。");
  await assertBrowserExportAllowed(deps.pool, actor);
  await transaction(deps.pool, async client => {
    const plan = await getEffectiveEntitlements(client, actor.userId, true);
    const schedule = await context(client, actor, msg, true);
    const block = scheduleBlock(plan, id, schedule.cadence, schedule.interval_minutes);
    if (block || !plan.features.email.limit) fail(403, block || plan.features.email.reason || "邮件权益不可用");
    if (consentToken(msg, schedule) !== confirm || (await identity(client, actor.userId)).binding !== msg.binding)
      fail(409, "计划、报告或邮箱已变更，请重新预览并授权。");
    await client.query(
      `UPDATE report_schedule SET mail_nonce=gen_random_uuid(),mail_binding=$2,
       mail_authorized_at=clock_timestamp(),mail_template_version=$3 WHERE id=$1`, [id, msg.binding, TEMPLATE]);
  });
  return { authorized: true };
}

export async function revokeReportMail(pool: Pool, actor: Actor, id: string) {
  const result = await pool.query(
    `UPDATE report_schedule SET mail_nonce=gen_random_uuid(),mail_binding=NULL,
       mail_authorized_at=NULL,mail_template_version=NULL WHERE id=$1 AND owner_user_id=$2`, [id, actor.userId]);
  if (!result.rowCount) fail(404, "未找到计划");
  return { authorized: false };
}

// The owner lock serializes quota and novelty checks across scheduler processes.
// Commit the reservation before network I/O. An indeterminate transport outcome
// stays unknown, never resubmitted automatically after a crash or timeout.
async function reserve(pool: Pool, actor: Actor, msg: Message, automatic: boolean) {
  await assertBrowserExportAllowed(pool, actor);
  return transaction(pool, async client => {
    const plan = await getEffectiveEntitlements(client, actor.userId, true);
    const schedule = await context(client, actor, msg, true);
    const binding = (await identity(client, actor.userId)).binding;
    if (automatic) {
      if (schedule.delivery_status !== "pending") return "duplicate";
      if (!schedule.enabled || !schedule.mail_grant || schedule.mail_grant !== schedule.mail_nonce ||
          schedule.schedule_revision !== schedule.revision || !schedule.mail_binding) return "revoked";
      if (schedule.mail_binding !== binding || schedule.mail_template_version !== TEMPLATE) {
        await client.query(
          `UPDATE report_schedule SET mail_nonce=gen_random_uuid(),mail_binding=NULL,
           mail_authorized_at=NULL,mail_template_version=NULL WHERE id=$1`, [schedule.id]);
        return schedule.mail_binding !== binding ? "address_changed" : "template_changed";
      }
      if (scheduleBlock(plan, schedule.id, schedule.cadence, schedule.interval_minutes)) return "plan_blocked";
      if (msg.quality !== "ready") return msg.quality;
    }
    if (!binding || binding !== msg.binding) fail(409, "本人邮箱已更改，请重新预览。");
    if (automatic) {
      const { rows: [novelty] } = await client.query<{fresh: boolean}>(
        `SELECT EXISTS (
           SELECT unnest($3::text[])
           EXCEPT SELECT unnest(m.evidence_keys)
             FROM report_mail m JOIN report_run r ON m.run_id=r.id
             WHERE r.schedule_id=$1 AND m.recipient_hash=$2 AND m.status IN ('accepted','sending','unknown')
         ) AS fresh`, [schedule.id, msg.recipient, msg.evidenceKeys]);
      if (!novelty.fresh) return "unchanged";
      if (!plan.features.email.available) return plan.features.email.limit === 0 ? "plan_blocked" : "quota";
    }
    const claim = await client.query(
      `INSERT INTO report_mail(run_id,recipient_hash,report_version,template_version,preview_hash,status,evidence_keys)
       VALUES ($1,$2,$3,$4,$5,'sending',$6) ON CONFLICT DO NOTHING RETURNING run_id`,
      [msg.runId, msg.recipient, msg.report.reportVersion, TEMPLATE, msg.token, msg.evidenceKeys]);
    if (!claim.rowCount) return "duplicate";
    const gate = await consumeEntitlement(client, actor.userId, "email", "report:"+msg.runId+":"+msg.recipient);
    if (gate.duplicate) fail(409, "本次邮件已提交");
    await client.query("UPDATE report_run SET delivery_status='sending' WHERE id=$1", [msg.runId]);
    return "reserved";
  });
}

async function submit(pool: Pool, actor: Actor, msg: Message, automatic: boolean) {
  const service = transport();
  if (!service) return "disabled";
  const status = await reserve(pool, actor, msg, automatic);
  if (status !== "reserved") return status;
  const result = await sendPlainEmail({
    ...service, to: msg.to!, subject: msg.subject, text: msg.text, requestKey: "report-"+msg.token,
  }).catch(() => null);
  const outcome = !result ? "unknown" : result.accepted ? "accepted" : "failed";
  await pool.query(
    `WITH receipt AS (
       UPDATE report_mail SET status=$3, receipt=$4, updated_at=now()
         WHERE run_id=$1 AND recipient_hash=$2 AND status='sending' RETURNING run_id
     ) UPDATE report_run SET delivery_status=$3 WHERE id IN (SELECT run_id FROM receipt)`,
    [msg.runId, msg.recipient, outcome, result?.receipt ?? null]);
  return outcome;
}

export async function reportMail(deps: ReportOrchestratorDeps, actor: Actor, runId: string, confirm?: string) {
  const {pool} = deps;
  const msg = await loadMessage(deps, actor, runId);
  const {quality, subject, text, token, to} = msg;
  if (confirm !== undefined) {
    if (!transport() || !to || quality !== "ready" || confirm !== token)
      fail(409, "服务、内容或邮箱已更改，请重新预览。");
    await submit(pool, actor, msg, false);
  }
  const schedule = await context(pool, actor, msg, false);
  const {rows:[record]} = await pool.query(
    "SELECT status,receipt,report_version,template_version,updated_at FROM report_mail WHERE run_id=$1 AND recipient_hash=$2",
    [runId, msg.recipient]);
  const plan = await getEffectiveEntitlements(pool, actor.userId);
  return {
    subject, text, to, quality, token, enabled: !!transport(), record: record ?? null,
    authorized: !!schedule.mail_binding, consentToken: consentToken(msg, schedule),
    currentRevision: schedule.revision === schedule.schedule_revision,
    quota: plan.features.email, templateVersion: TEMPLATE,
  };
}

type Candidate = {
  id: string; owner_user_id: string; state: string; error_code: string | null;
  canceled: boolean; expired: boolean;
};
async function processCandidate(deps: ReportOrchestratorDeps, row: Candidate) {
  if (row.canceled) return "revoked";
  if (row.expired) return "expired";
  if (row.error_code === "research_no_usable_material") return "empty";
  if (row.state === "canceled") return "canceled";
  if (!["ready","pure_data_ready"].includes(row.state)) return "generation_failed";
  const actor = await hydrateActorByUserId(deps.pool, row.owner_user_id);
  if (!actor) return "access_denied";
  const msg = await loadMessage(deps, actor, row.id);
  return submit(deps.pool, actor, msg, true);
}

export async function tickReportMail(deps: ReportOrchestratorDeps) {
  const {pool} = deps;
  // A receipt may have been lost on process exit. Do not re-enter the queue.
  await pool.query(
    `WITH unresolved AS (
      UPDATE report_mail SET status='unknown', updated_at=now()
      WHERE status='sending' AND updated_at<now()-interval '10 minutes' RETURNING run_id
    ) UPDATE report_run SET delivery_status='unknown'
      WHERE id IN (SELECT run_id FROM unresolved) AND delivery_status='sending'`);
  const {rows} = await pool.query<Candidate>(
    `SELECT r.id,r.owner_user_id,r.state,r.error_code,
       s.mail_nonce IS DISTINCT FROM r.mail_grant AS canceled,
       r.created_at<now()-interval '24 hours' AS expired
     FROM report_run r LEFT JOIN report_schedule s ON s.id=r.schedule_id
     WHERE r.delivery_status='pending' AND r.delivery_check_at<=now()
       AND (r.state IN ('ready','pure_data_ready','needs_action','failed','canceled')
          OR s.mail_nonce IS DISTINCT FROM r.mail_grant OR r.created_at<now()-interval '24 hours')
     ORDER BY r.created_at,r.id LIMIT 12`);
  for (const row of rows) {
    let status: string;
    try {
      status = await processCandidate(deps, row);
    } catch (error) {
      if (error instanceof AppError && error.statusCode < 500) {
        status = error.statusCode === 429 ? "quota" : "access_denied";
      } else {
        // Only retry the checks before reservation, never the transport.
        deps.logError?.(error, "Report delivery preflight failed");
        await pool.query(
          `UPDATE report_run SET delivery_attempts=delivery_attempts+1,
             delivery_status=CASE WHEN delivery_attempts>=2 THEN 'check_failed' ELSE 'pending' END,
             delivery_check_at=now()+interval '2 minutes'
           WHERE id=$1 AND delivery_status='pending' AND delivery_check_at<=now()`, [row.id]);
        continue;
      }
    }
    await pool.query(
      "UPDATE report_run SET delivery_status=$2 WHERE id=$1 AND delivery_status='pending'", [row.id, status]);
  }
  return rows.length;
}
