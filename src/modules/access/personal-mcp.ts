import { randomBytes, randomUUID } from "node:crypto";
import type { Pool } from "pg";
import type { FastifyInstance } from "fastify";
import { Type } from "@sinclair/typebox";
import type { TypeBoxTypeProvider } from "@fastify/type-provider-typebox";
import type { Actor } from "../../../packages/contracts/src/access";
import { ParamsId } from "../../../packages/contracts/src/common";
import { explorePlan } from "../../../packages/contracts/src/explore-plan";
import type { ArchiveRuntimeFacade } from "../archive-analysis/index";
import { getReportForActor, listReports, listRuns } from "../reports/sql";
import { readFeedStream } from "../feed/sql";
import { contentVisibility, loadEffectivePolicyForUser } from "../collection/index";
import { AppError, fail } from "../../shared/errors";
import { tokenHash } from "./sql";
import { personalPrincipal } from "./personal-principal";
import { getEffectiveEntitlements } from "./subscriptions";
import { readResearchRun, saveResearchProject, startResearchReport } from "./research-actions";

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const studyKey = /^[a-zA-Z0-9_-]{1,128}$/;
const link = (url?: string | null) => url && /^https?:\/\//i.test(url) ? url : "";
const range = ({ from, to }: { from: string | null; to: string | null }) =>
  `${from ?? "未知"} 至 ${to ?? "未知"}`;

export async function readBrief(pool: Pool, archive: ArchiveRuntimeFacade, actor: Actor,
  origin: string, kind: "study" | "report", id: string) {
  if (kind === "report") {
    if (!uuid.test(id)) fail(400, "Invalid report ID");
    const report = await getReportForActor(pool, actor, id, archive);
    const url = origin + "/reports/" + id;
    const references = report.evidence.map(e => ({
      id: e.id, title: e.title, url: link(e.url) || url + "#evidence=" + encodeURIComponent(e.id),
      source: e.sourceLabel, publishedAt: e.publishedAt,
    }));
    const text = [
      report.title, url, report.summary,
      ...report.scopes.map(s => `${s.sourceLabel} · ${range(s.range)} · ${s.analyzedCount} ${s.analyzedUnit} · ${s.samplingNote}`),
      ...report.sections.flatMap(s => [
        s.title, s.stateMessage, s.narrative?.summary,
        ...(s.narrative?.findings ?? []).map(f => `${f.title} · ${f.text} ${f.evidenceIds.map(i=>"["+i+"]").join(" ")}`),
        ...s.metrics.slice(0, 8).map(m => `${m.label} ${m.formatted} ${m.denominator ?? ""}`),
        ...s.warnings, ...(s.narrative?.limitations ?? []),
      ]),
      "摘要仅覆盖所列样本，完整指标和口径见报告。",
      ...references.map(e => `[${e.id}] ${e.title} · ${e.source} ${e.url}`),
    ].filter(Boolean).join("\n");
    return { title: report.title, url, text, references };
  }
  if (kind !== "study" || !studyKey.test(id)) fail(400, "Invalid study ID");
  const saved = await archive.loadStudy(actor, id);
  if (!saved.request.researchAccess && actor.allowedSourceIds !== null) fail(403, "Study access unverifiable");
  const result = saved.response;
  const url = origin + "/explore?studyId=" + encodeURIComponent(id);
  const title = result.retrieval?.purpose || result.query;
  const studies = result.platformStudies?.flatMap(s => s.study ? [s.study] : []) ?? [];
  if (!studies.length) studies.push(result);
  const references: { id: string; title: string; url: string; studyId: string }[] = [];
  const text = [title, url, ...studies.flatMap(s => {
    const p = s.sourceProfile;
    const { findings } = explorePlan(s);
    return [`${p.sourceLabel} · ${range(p.timeRange)} · 分析 ${p.analyzedDocuments} / ${p.rawDocuments} · ${p.isSampled ? "抽样" : "未抽样"}`,
      ...p.impactNotes, ...(s.retrieval?.warnings ?? []),
      ...findings.map(f => {
        if (f.evidenceId) references.push({ id: f.evidenceId, title: f.title,
          url: url + "&evidenceId=" + encodeURIComponent(f.evidenceId), studyId: s.studyId });
        return `${f.status} · ${f.title} ${f.detail} ${f.evidenceId ? "[" + f.evidenceId + "]" : ""}`;
      })];
  }), "结论仅描述已分析样本，不代表市场总体。"].join("\n");
  return { title, url, text, references };
}

async function news(pool: Pool, actor: Actor, topic?: string) {
  const { from, to, items } = await readFeedStream(pool, actor,
    { mode: "explore", channelScope: "info", includeNews: true, topic, limit: 12 }, [], contentVisibility);
  return { from, to, limitation: "公开资讯选摘，受来源权限、偏好和已读状态影响。",
    references: items.map(i => ({ id: i.id, title: i.headline, url: link(i.url),
      source: i.source.label, publishedAt: i.publishedAt, summary: i.tldr?.slice(0, 360) })) };
}

const tools = [
  ["news", "feed", "读取近期资讯摘要及原文链接，可按主题组筛选", [], ["topic"]],
  ["reports", "report", "列出最近十份可访问报告", [], []],
  ["report", "report", "按报告 ID 读取摘要、限制及引用", ["id"], []],
  ["report_runs", "report", "查询最近十次可读报告任务的阶段、状态与结果入口", [], []],
  ["report_run", "report", "按任务 ID 获取当前进度，完成后用 reportId 调用 report 读取结果", ["runId"], []],
  ["study", "study", "按研究 ID 读取研究发现和引用", ["id"], []],
  ["evidence", "study", "按研究 ID 和引用 ID 核查最多五条证据", ["id", "evidenceId"], []],
  ["save_study", "project.save", "保存到自己的私有项目。省略 projectId 时复用已绑定项目或新建私有项目。重复调用不会移动或重命名项目。", ["studyId"], ["projectId", "name"]],
  ["create_report", "report.create", "从现有快照生成纯数据报告，消耗一次报告和 MCP 写入额度。每次新建使用唯一 requestId，重试保持全部参数不变。不会采集或调用模型。", ["studyId","requestId"], ["title"]],
] as const;

const isWrite = (scope: string) => scope === "project.save" || scope === "report.create";
const fields: Record<string, {description: string; maxLength?: number; format?: string}> = {
  studyId: { description: "研究链接中 studyId 参数的值" },
  projectId: { description: "自己的私有项目 ID", format: "uuid" },
  runId: { description: "create_report 返回的 runId 或 report_runs 中的 id", format: "uuid" },
  name: { description: "新建私有项目的名称", maxLength: 80 },
  requestId: { description: "此客户端生成的幂等请求标识，例如 UUID" },
  title: { description: "报告标题", maxLength: 200 },
};

async function execute(pool: Pool, archive: ArchiveRuntimeFacade, actor: Actor, origin: string,
  name: string, args: Record<string, string>) {
  const { id, evidenceId, topic } = args;
  if (name === "save_study") {
    const saved = await saveResearchProject(pool, archive, actor, {
      studyId:args.studyId, projectId:args.projectId, name:args.name,
    });
    return { ...saved, url: origin + "/explore?studyId=" + encodeURIComponent(saved.studyId) };
  }
  if (name === "create_report" || name === "report_run") {
    const run = name === "create_report"
      ? await startResearchReport(pool, archive, actor, {studyId:args.studyId, requestId:args.requestId, title:args.title})
      : await readResearchRun(pool, archive, actor, args.runId);
    return { ...run, url: origin + (run.reportId ? "/reports/" + run.reportId : "/reports/runs/" + run.runId) };
  }
  if (name === "news") return news(pool, actor, topic);
  if (name === "report_runs") return recentRuns(pool, archive, actor, origin);
  if (name === "reports") return { reports: (await listReports(pool, actor, { limit: 10 }, archive))
    .map(({ id, title, createdAt }) => ({ id, title, createdAt, url: origin + "/reports/" + id })) };
  if (name === "report" || name === "study") return readBrief(pool, archive, actor, origin, name, id);
  if (name !== "evidence" || !studyKey.test(id)) fail(400, "Invalid arguments");
  const saved = await archive.loadStudy(actor, id);
  if (!saved.request.researchAccess && actor.allowedSourceIds !== null) fail(403, "Study access unverifiable");
  const result = await archive.resolveEvidence(actor, { studyId: id, evidenceId, limit: 5 });
  return { studyId: id, evidenceId, references: result.items.map(e => ({
    id: e.document_id, title: e.title, source: e.source_type, day: e.day, url: link(e.url), excerpt: e.text.slice(0, 400),
  })) };
}

async function authenticate(pool: Pool, authorization?: string): Promise<Actor> {
  const token = /^Bearer (sift_[a-zA-Z0-9_-]{43})$/.exec(authorization ?? "")?.[1];
  if (!token) fail(401, "Personal MCP token required");
  const { rows: [row] } = await pool.query(
    `SELECT k.id,k.user_id,k.scopes,k.allowed_source_ids,u.email,u.role
     FROM personal_mcp_key k JOIN app_user u ON u.id=k.user_id
     WHERE k.token_hash=$1 AND k.expires_at>now() AND u.status='active'
       AND k.credential_version=u.credential_version`, [tokenHash(token)]);
  if (!row) fail(401, "Invalid or expired MCP token");
  const policy = await loadEffectivePolicyForUser(pool, row.user_id);
  if (row.role === "viewer" && !policy.exportEnabled) fail(403, "Export disabled");
  const current = row.role === "viewer" ? policy.allowedSourceIds : null;
  return personalPrincipal({ userId: row.user_id, sessionId: row.id, email: row.email, role: row.role,
    scopes: row.scopes, clientKind: "machine", planTier: policy.planTier,
    allowedSourceIds: current === null ? row.allowed_source_ids : current.filter(id =>
      row.allowed_source_ids === null || row.allowed_source_ids.includes(id)) });
}

async function recentRuns(pool: Pool, archive: ArchiveRuntimeFacade, actor: Actor, origin: string) {
  const runs = await listRuns(pool, actor, { limit: 10 }, archive);
  return { runs: runs.filter(r => r.dataAccess === "available").map(r => ({
    id: r.id, title: r.title, state: r.state, stage: r.stageLabel, updatedAt: r.updatedAt,
    url: origin + "/reports/runs/" + r.id, reportId: r.reportId,
  })) };
}

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const browser = { auth: { access: "viewer_write", browserOnly: true } } as const;
const keyPath = "/v1/personal-mcp";
const Create = Type.Object({
  label: Type.String({ minLength: 1, maxLength: 60, pattern: "\\S" }),
  days: Type.Integer({ minimum: 1, maximum: 90 }),
  scopes: Type.Array(Type.Union([Type.Literal("feed"), Type.Literal("study"), Type.Literal("report"),
    Type.Literal("project.save"), Type.Literal("report.create")]), { minItems: 1, maxItems: 5, uniqueItems: true }),
  confirmWrites: Type.Optional(Type.Literal(true)),
}, { additionalProperties: false });

export function registerPersonalMcp(app: FastifyInstance, pool: Pool, archive: ArchiveRuntimeFacade, origin: string) {
  const api = app.withTypeProvider<TypeBoxTypeProvider>();
  api.get("/v1/research/recent-runs", {
    config: { auth: { access: "authenticated", browserOnly: true } },
  }, (req, reply) => {
    reply.header("Cache-Control", "private, no-store");
    return recentRuns(pool, archive, req.actor!, "");
  });
  api.get("/v1/research/brief/:kind/:id", {
    config: { auth: { access: "authenticated", browserOnly: true } },
    schema: { params: Type.Object({ kind: Type.Union([Type.Literal("report"), Type.Literal("study")]), id: Type.String() }) },
  }, (req, reply) => {
    reply.header("Cache-Control", "private, no-store");
    return readBrief(pool, archive, req.actor!, origin, req.params.kind, req.params.id);
  });
  api.get("/v1/content/news-brief", { config: { auth: { access: "public_read", browserOnly: true } } },
    req => news(pool, req.actor!));
  api.get(keyPath, { config: browser }, async req => {
    const { rows } = await pool.query(
      `SELECT k.id,k.label,k.scopes,k.expires_at AS "expiresAt",k.last_write_at AS "lastWriteAt",
              k.credential_version=u.credential_version AND k.expires_at>now() AS active
       FROM personal_mcp_key k JOIN app_user u ON u.id=k.user_id WHERE k.user_id=$1 ORDER BY k.created_at DESC`,
      [req.actor!.userId]);
    const plan = await getEffectiveEntitlements(pool, req.actor!.userId);
    return { keys: rows, writes: plan.features.mcpWrite, reportsRemaining: Math.max(0, plan.dailyReports-plan.reportsUsed) };
  });
  api.post(keyPath, { config: browser, schema: { body: Create } }, async (req,reply) => {
    reply.header("Cache-Control", "private, no-store");
    const actor = req.actor!;
    const { days, scopes, label } = req.body;
    const write = scopes.some(isWrite);
    if (write && (!req.body.confirmWrites || !scopes.includes("study") ||
        (scopes.includes("report.create") && !scopes.includes("report")))) {
      fail(400, "请先授权对应读取范围，并单独确认写入权限。");
    }
    if (write && !(await getEffectiveEntitlements(pool, actor.userId)).features.mcpWrite.limit)
      fail(403, "当前账户未开放 MCP 写入。");
    const token = "sift_" + randomBytes(32).toString("base64url");
    const policy = await loadEffectivePolicyForUser(pool, actor.userId);
    if (actor.role === "viewer" && !policy.exportEnabled) fail(403, "账户未开放导出");
    const { rows } = await pool.query(
      `INSERT INTO personal_mcp_key(id,user_id,credential_version,token_hash,label,scopes,expires_at,allowed_source_ids,write_confirmed_at)
       SELECT $1,u.id,u.credential_version,$2,$3,$4,now()+make_interval(days=>$5),$6,CASE WHEN $9 THEN now() END
       FROM app_user u JOIN app_session s ON s.user_id=u.id AND s.credential_version=u.credential_version
       WHERE u.id=$7 AND s.id=$8 AND u.status='active' AND s.client_kind='browser' RETURNING id`,
      [randomUUID(), tokenHash(token), label.trim(), scopes, days,
        actor.role === "viewer" ? policy.allowedSourceIds?.filter(id => !actor.allowedSourceIds || actor.allowedSourceIds.includes(id)) ?? actor.allowedSourceIds : actor.allowedSourceIds,
        actor.userId, actor.sessionId, write]);
    if (!rows.length) fail(401, "Session expired");
    return { id: rows[0].id, token };
  });
  api.delete(keyPath + "/:id", { config: browser, schema: { params: ParamsId } }, async req => {
    const result = await pool.query("DELETE FROM personal_mcp_key WHERE id=$1 AND user_id=$2", [req.params.id, req.actor!.userId]);
    if (!result.rowCount) fail(404, "Key not found");
    return { revoked: true };
  });

  // Stateless Streamable HTTP. Credential submission bypasses session parsing. Authenticate every message below.
  // A client may probe GET for a server-initiated event stream. This server only responds to POST.
  api.get("/v1/mcp", {
    config: { auth: { access: "authenticated" } },
    onRequest: async (_, reply) => reply.header("Allow", "POST").code(405).send(),
  }, async (_, reply) => reply.code(405).send());
  api.post("/v1/mcp", { config: { auth: { access: "authenticated", credentialSubmission: true } }, bodyLimit: 32768 },
    async (req, reply) => {
      reply.header("Cache-Control", "private, no-store");
      if (req.headers.origin && req.headers.origin !== origin) fail(403, "Invalid origin");
      const actor = await authenticate(pool, req.headers.authorization);
      const msg = req.body;
      const jsonrpc = "2.0";
      const id = object(msg) && (typeof msg.id === "string" || Number.isSafeInteger(msg.id)) ? msg.id : null;
      const error = (code: number, message: string) => ({ jsonrpc, id, error: { code, message } });
      const ok = (result: unknown) => ({ jsonrpc, id, result });
      if (!object(msg) || msg.jsonrpc !== jsonrpc) return error(-32600, "Invalid request");
      if (msg.id === undefined && String(msg.method).startsWith("notifications/")) return reply.code(202).send();
      if (id === null) return error(-32600, "Invalid request");
      const params = object(msg.params) ? msg.params : {};
      if (msg.method === "initialize") return ok({
        protocolVersion: params.protocolVersion === "2025-03-26" ? params.protocolVersion : "2025-06-18",
        capabilities: { tools: {} }, serverInfo: { name: "siftline", version: "1.0.0" },
      });
      if (msg.method === "ping") return ok({});
      const allowed = tools.filter(([, scope]) => actor.scopes.includes(scope));
      if (msg.method === "tools/list") return ok({ tools: allowed.map(([name, scope, description, required, optional]) => ({
        name, description, annotations: { readOnlyHint: !isWrite(scope), destructiveHint: false, idempotentHint: true, openWorldHint: false },
        inputSchema: { type: "object", required, additionalProperties: false,
          properties: Object.fromEntries([...required, ...optional].map(k => [k, { type: "string", minLength: 1, maxLength: 128, ...fields[k] }])) },
      })) });
      if (msg.method !== "tools/call") return error(-32601, "Method not found");
      const tool = allowed.find(([name]) => name === params.name);
      const args = params.arguments ?? {};
      if (!tool || !object(args) || tool[3].some(k => !Object.hasOwn(args, k))
        || Object.entries(args).some(([key, value]) => ![...tool[3], ...tool[4]].some(k => k === key)
          || typeof value !== "string" || !value.trim() || value.length > (fields[key]?.maxLength ?? 128))) return error(-32602, "Invalid tool or arguments");
      try {
        const data = await execute(pool, archive, actor, origin, tool[0], args as Record<string, string>);
        return ok({ content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data });
      } catch (e) {
        if (!(e instanceof AppError)) throw e;
        const text = e.statusCode === 409 ? "请求与已存在的任务或项目冲突，请核对原请求参数。"
          : e.statusCode === 429 ? e.message
          : e.statusCode === 400 ? "参数无效，请核对 ID、标题与项目名称。"
          : e.statusCode === 422 ? "研究没有可用于报告的样本。"
          : e.statusCode >= 500 ? "暂时无法完成，请使用相同参数重试。"
          : "内容不可用或权限已变更";
        return ok({ isError: true, content: [{ type: "text", text }] });
      }
    });
}
