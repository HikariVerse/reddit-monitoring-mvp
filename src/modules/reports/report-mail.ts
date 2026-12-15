import { createHash } from "node:crypto";
import type { Actor } from "../../../packages/contracts/src/access";
import { fail } from "../../shared/errors";
import { sendPlainEmail, verifiedAccountEmail } from "../access/index";
import { assertBrowserExportAllowed } from "../collection/index";
import type { ReportOrchestratorDeps } from "./orchestrator";
import { getRunForActor, getReportForActor } from "./sql";

const hash = (s: string) => createHash("sha256").update(s).digest("hex");

export function mailQuality(count: number, latest: number, now = Date.now()) {
  if (!count) return "empty";
  if (!Number.isFinite(latest) || latest > now) return "undated";
  return latest < now - 7 * 86400000 ? "stale" : "ready";
}

export async function reportMail({pool, archiveRuntime}: ReportOrchestratorDeps, actor: Actor, runId: string, confirm?: string) {
  const run = await getRunForActor(pool, actor, runId, archiveRuntime);
  if (!run.scheduleId || run.dataAccess !== "available" || !run.reportId) fail(409,"schedule_result_unavailable");
  const report = await getReportForActor(pool, actor, run.reportId, archiveRuntime);
  if (report.runId !== runId) fail(409,"schedule_result_changed");
  const to = await verifiedAccountEmail(pool, actor.userId);
  const recipient = hash(to?.toLowerCase() ?? "");
  const latest = Math.max(...report.evidence.map(item => Date.parse(item.publishedAt ?? "")).filter(Number.isFinite));
  const quality = mailQuality(report.analyzedCount ?? report.evidenceCount, latest);
  const subject = "SIFTLINE · " + report.title.replace(/[\r\n]/g," ").slice(0,160);
  const text = [report.primarySourceLabel, report.sampleSummary, report.summary.slice(0,3000),
    ...report.evidence.slice(0,5).map((item,i) => `[${i+1}] ${item.title}`),
    "登录 SIFTLINE，在自动化中心查看本次运行和引用。"].filter(Boolean).join("\n\n");
  const token = hash(JSON.stringify([runId, recipient, report.reportVersion, subject, text]));
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.AUTH_EMAIL_FROM?.trim();
  const enabled = process.env.REPORT_EMAIL_ENABLED === "true" && !!apiKey && !!from;
  if (confirm !== undefined) {
    if (!enabled || !to || !from || !apiKey || quality !== "ready" || confirm !== token) fail(409,"mail_preview_changed_or_disabled");
    await assertBrowserExportAllowed(pool,actor);
    const claim = await pool.query(
      `INSERT INTO report_mail(run_id,recipient_hash,report_version,template_version,preview_hash,status)
       VALUES ($1,$2,$3,1,$4,'sending') ON CONFLICT DO NOTHING RETURNING run_id`,
      [runId,recipient,report.reportVersion,token]);
    if (claim.rowCount) {
      const result = await sendPlainEmail({to,from,apiKey,subject,text,requestKey:"report-"+token}).catch(() => null);
      await pool.query("UPDATE report_mail SET status=$3, receipt=$4, updated_at=NOW() WHERE run_id=$1 AND recipient_hash=$2",
        [runId, recipient, !result ? "unknown" : result.accepted ? "accepted" : "failed", result?.receipt ?? null]);
    }
  }
  const {rows:[record]} = await pool.query(
    "SELECT status,receipt,report_version,updated_at FROM report_mail WHERE run_id=$1 AND recipient_hash=$2", [runId,recipient]);
  return {subject,text,to,quality,token,enabled,record:record ?? null};
}
