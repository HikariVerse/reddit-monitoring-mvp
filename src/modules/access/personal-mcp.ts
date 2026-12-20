import { randomBytes, randomUUID } from "node:crypto";
import type { Pool } from "pg";
import type { FastifyInstance, FastifyReply } from "fastify";
import { Type } from "@sinclair/typebox";
import type { TypeBoxTypeProvider } from "@fastify/type-provider-typebox";
import type { Actor } from "../../../packages/contracts/src/access";
import { ParamsId } from "../../../packages/contracts/src/common";
import { evidencePage, link, markdown, publicBrief, readBrief, recentStudies } from "./reading-brief";
export { readBrief } from "./reading-brief";
import type { ArchiveRuntimeFacade } from "../archive-analysis/index";
import { quickSearch } from "../archive-analysis/quick-search";
import { assertStoredReportAccess, listReports, listRuns } from "../reports/sql";
import { readFeedStream } from "../feed/sql";
import { assertBrowserExportAllowed, contentVisibility, loadEffectivePolicyForUser } from "../collection/index";
import { transaction } from "../../storage/db";
import { AppError, fail } from "../../shared/errors";
import { tokenHash } from "./sql";
import { personalPrincipal } from "./personal-principal";
import { checkMcpGrant, isWrite, McpScopes } from "./mcp-grants";
import { oauthConfig, registerMcpOAuth } from "./mcp-oauth";
import { getEffectiveEntitlements } from "./subscriptions";
import {prepare,readArtifact} from '../research/service'
import {hash} from '../research/worker'
import {windows} from '../research/review'
import {startOrReuseReportRun} from '../reports/orchestrator'
import { currentActor,recordWrite,readResearchRun, saveResearchProject, startResearchReport } from "./research-actions";
import { executeSchedule, scheduleTools } from "./mcp-schedules";

async function news(pool: Pool, actor: Actor, topic?: string) {
  const { from, to, items } = await readFeedStream(pool, actor,
    { mode: "explore", channelScope: "info", includeNews: true, topic, limit: 12 }, [], contentVisibility);
  return { from, to, limitation: "公开资讯选摘，受来源权限、偏好和已读状态影响。",
    references: items.map(i => ({ id: i.id, title: i.headline, url: link(i.url),
      source: i.source.label, publishedAt: i.publishedAt, summary: i.tldr?.slice(0, 360) })) };
}

const tools = [
  ["news", "feed", "读取近期资讯摘要及原文链接，可按主题组筛选", [], ["topic"]],
  ["news_item", "feed", "按 news 返回的资讯 ID 获取来源、发布时间和可回查摘录", ["id"], []],
  ["reports", "report", "列出最近十份可访问报告", [], []],
  ["report", "report", "按报告 ID 读取摘要、限制及引用", ["id"], []],
  ["report_runs", "report", "查询最近十次可读报告任务的阶段、状态与结果入口", [], []],
  ["report_run", "report", "按任务 ID 获取当前进度，完成后用 reportId 调用 report 读取结果", ["runId"], []],
  ["studies", "study", "查看最近十项研究中当前可读的快照、样本数和研究 ID", [], []],
  ["study", "study", "按 studies 返回的 ID 读取研究发现、口径和证据引用", ["id"], []],
  ["search_content", "study", "按关键词检索授权范围内的站内原始内容、词义分类与讨论线索", ["query"], ["limit"]],
  ["research", "report.create", "从自然语言问题创建 Atlas 本地研究和报告。仅检索英文对象词，不调用外部模型。需要 study 权限，纯中文可传 topic。", ["question","requestId"], ["topic"]],
  ["follow_up", "study", "按新问题检索授权研究全部精读窗口，返回可定位发言的链接。未命中不表示全库没有。", ["id","question"], ["offset"]],
  ["start_explore", "project.save", "按关键词发起一次多平台探索分析并保存快照（不调用模型扩词），返回 studyId、样本数与探索页面链接", ["query"], ["purpose"]],
  ["evidence", "study", "按 study 返回的引用分页核查原始证据。用引用中的 studyId 作为 id，引用 id 作为 evidenceId。", ["id", "evidenceId"], ["offset","limit"]],
  ["save_study", "project.save", "保存到自己的私有项目。省略 projectId 时复用已绑定项目或新建私有项目。重复调用不会移动或重命名项目。", ["studyId"], ["projectId", "name"]],
  ["create_report", "report.create", "从现有快照生成纯数据报告，消耗一次报告和 MCP 写入额度。每次新建使用唯一 requestId，重试保持全部参数不变。不会采集或调用模型。", ["studyId","requestId"], ["title"]],
] as const;

const fields: Record<string, {description: string; maxLength?: number; format?: string}> = {
  question: {description:"自然语言研究问题",maxLength:600},
  studyId: { description: "研究链接中 studyId 参数的值" },
  projectId: { description: "自己的私有项目 ID", format: "uuid" },
  runId: { description: "create_report 返回的 runId 或 report_runs 中的 id", format: "uuid" },
  name: { description: "新建私有项目的名称", maxLength: 80 },
  requestId: { description: "此客户端生成的幂等请求标识，例如 UUID" },
  title: { description: "报告标题", maxLength: 200 },
  query: { description: "要检索或探索的关键词/主题，如 Apple、ChatGPT", maxLength: 200 },
  purpose: { description: "可选的研究侧重点或分析目的", maxLength: 300 },
};
function toolField(key:string) {
  if (key==="offset") return {type:"integer",minimum:0,maximum:50000,default:0};
  if (key==="limit") return {type:"integer",minimum:1,maximum:20,default:5};
  return {type:"string",minLength:1,maxLength:128,...fields[key]};
}

function invalidParameter(key:string, value:unknown) {
  const field=toolField(key);
  if (field.minimum!==undefined)
    return typeof value!=="number" || !Number.isInteger(value) || value<field.minimum || value>field.maximum;
  return typeof value!=="string" || !value.trim() || value.length>field.maxLength;
}

async function execute(pool: Pool, archive: ArchiveRuntimeFacade, actor: Actor, origin: string,
  name: string, args: Record<string, string>) {
  const { id, evidenceId, topic } = args;
  if(name==='follow_up'){
    if(args.question.length>120)fail(400,'follow_up_too_long')
    const entry=await readArtifact({pool,archiveRuntime:archive},actor,id)
    const selected=windows(entry.knowledge,args.question,Number(args.offset)||0)
    return {...selected,scope:'只检索本次研究窗口，命中不代表核验通过',catalog:entry.knowledge.evidence.length,
      items:selected.items.map((e:any)=>({...e,url:origin+'/explore?view=atlas&studyId='+encodeURIComponent(id)+'&window='+e.index}))}
  }
  if(name==='research'){
    if(!actor.scopes.includes('study'))fail(403,'study_scope_required')
    const requester=await currentActor(pool,actor,'report.create')
    const deps={pool,archiveRuntime:archive}
    const plan=await prepare(deps,requester,{question:args.question,topic:args.topic,depth:'quick',strategy:'fresh',objective:'report',
     modelPolicy:'off',maxTokens:0,scope:{sourceMode:'archive',includeComments:true}})
    const key='mcp_atlas_'+hash([requester.sessionId,args.requestId])
    const run=await startOrReuseReportRun(deps,requester,{idempotencyKey:key,title:plan.question.slice(0,100),template:plan.template,
      question:plan.question,topic:plan.topic,primarySource:'archive',skipLlm:true,useModelTerms:false},
      {executionKind:'report',atlas:plan,onInserted:(client,runId)=>recordWrite(client,requester,'report.create',runId,key)})
    return {runId:run.id,state:run.state,model:'off',url:origin+'/explore?view=atlas&run='+run.id}
  }
  if (name === "save_study") {
    const saved = await saveResearchProject(pool, archive, actor, {
      studyId:args.studyId, projectId:args.projectId, name:args.name,
    });
    return { ...saved, url: origin + (saved.studyId.startsWith("atlas_")?"/explore?view=atlas&studyId=":"/explore?studyId=") + encodeURIComponent(saved.studyId) };
  }
  if (name === "create_report" || name === "report_run") {
    const run = name === "create_report"
      ? await startResearchReport(pool, archive, actor, {studyId:args.studyId, requestId:args.requestId, title:args.title})
      : await readResearchRun(pool, archive, actor, args.runId);
    return { ...run, url: origin + (run.reportId ? "/reports/" + run.reportId : "/reports/runs/" + run.runId) };
  }
  if (name === "news") return news(pool, actor, topic);
  if (name === "news_item") return publicBrief(pool,actor,origin,"news",id);
  if (name === "studies") return recentStudies(pool,archive,actor,origin);
  if (name === "report_runs") return recentRuns(pool, archive, actor, origin);
  if (name === "reports") return { reports: (await listReports(pool, actor, { limit: 10 }, archive))
    .map(({ id, title, createdAt }) => ({ id, title, createdAt, url: origin + "/reports/" + id })) };
  if (name === "report" || name === "study") return readBrief(pool, archive, actor, origin, name, id);
  if (name === "search_content") {
    const res = await quickSearch(pool, actor, { query: args.query });
    const limit = Math.min(20, Math.max(1, Number(args.limit ?? 5)));
    return {
      query: res.query,
      totalReturned: Math.min(limit, res.documents.length),
      hasMore: res.hasMore || res.documents.length > limit,
      meanings: res.subjects.filter((s) => s.id !== "all").map((s) => ({ id: s.id, label: s.label, count: s.documentIds.length })),
      documents: res.documents.slice(0, limit).map((d) => ({
        id: d.id, platform: d.platform, source: d.sourceLabel, title: d.title,
        publishedAt: d.publishedAt, url: link(d.url), excerpt: d.text.slice(0, 320),
      })),
    };
  }
  if (name === "start_explore") {
    const requester = await currentActor(pool, actor, "project.save");
    const study = await archive.runExplore(requester, {
      query: args.query.trim(),
      ...(args.purpose?.trim() ? { purpose: args.purpose.trim() } : {}),
      sourceMode: "platforms",
      platforms: ["web", "reddit", "x"],
      profile: "fast",
      useModelTerms: false,
      limit: 500,
    });
    const key = "mcp_explore_" + hash([requester.sessionId, study.studyId]);
    await transaction(pool, (client) => recordWrite(client, requester, "project.save", study.studyId, key));
    return {
      studyId: study.studyId,
      query: study.query,
      analyzedDocuments: study.sourceProfile.analyzedDocuments,
      url: origin + "/explore?studyId=" + encodeURIComponent(study.studyId),
      platforms: study.platformStudies?.map((p) => ({
        platform: p.platform,
        analyzedDocuments: p.study?.sourceProfile.analyzedDocuments ?? 0,
      })) ?? [],
    };
  }
  if (name !== "evidence") fail(400, "Invalid tool");
  return evidencePage(archive,actor,origin,id,evidenceId,Number(args.offset ?? 0),Number(args.limit ?? 5));
}

async function authenticate(pool: Pool, resource: string | null, authorization?: string): Promise<Actor> {
  const token = /^Bearer (sift_[a-zA-Z0-9_-]{43})$/.exec(authorization ?? "")?.[1];
  if (!token) fail(401, "Personal MCP token required");
  const { rows: [row] } = await pool.query(
    `SELECT k.id,k.user_id,k.scopes,k.allowed_source_ids,u.email,u.role
     FROM personal_mcp_key k JOIN app_user u ON u.id=k.user_id
     WHERE k.token_hash=$1 AND k.expires_at>now() AND u.status='active'
       AND k.credential_version=u.credential_version
       AND (k.oauth_client_id IS NULL OR k.oauth_resource=$2)`, [tokenHash(token),resource]);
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
const formatQuery = Type.Object({
  format:Type.Optional(Type.Union([Type.Literal("json"),Type.Literal("markdown")])),
},{additionalProperties:false});
function renderBrief(reply:FastifyReply, brief:Parameters<typeof markdown>[0], format?:"json"|"markdown") {
  reply.header("Cache-Control","private, no-store").header("X-Content-Type-Options","nosniff");
  if (!format) return brief;
  const suffix=format==="markdown" ? "md" : "json";
  reply.header("Content-Disposition",'attachment; filename="siftline-'+brief.kind+"-"+brief.id+"."+suffix+'"');
  if (format==="markdown") return reply.type("text/markdown; charset=utf-8").send(markdown(brief));
  return brief;
}
const Create = Type.Object({
  label: Type.String({ minLength: 1, maxLength: 60, pattern: "\\S" }),
  days: Type.Integer({ minimum: 1, maximum: 90 }),
  scopes: McpScopes,
  confirmWrites: Type.Optional(Type.Literal(true)),
}, { additionalProperties: false });

export function registerPersonalMcp(app: FastifyInstance, pool: Pool, archive: ArchiveRuntimeFacade, origin: string) {
  registerMcpOAuth(app,pool,origin);
  const oauth = oauthConfig(origin);
  const api = app.withTypeProvider<TypeBoxTypeProvider>();
  api.get("/v1/research/recent-runs", {
    config: { auth: { access: "authenticated", browserOnly: true } },
  }, (req, reply) => {
    reply.header("Cache-Control", "private, no-store");
    return recentRuns(pool, archive, req.actor!, "");
  });
  api.get("/v1/research/access/:kind/:id",{
    config:{auth:{access:"authenticated",browserOnly:true}},
    schema:{
      params:Type.Union([
        Type.Object({kind:Type.Literal("report"),id:ParamsId.properties.id}),
        Type.Object({kind:Type.Literal("study"),id:Type.String({pattern:"^[A-Za-z0-9_-]{1,128}$"})}),
      ]),
      querystring:Type.Object({purpose:Type.Optional(Type.Literal("export"))},{additionalProperties:false}),
    },
  },async(req,reply)=>{
    reply.header("Cache-Control","private, no-store");
    const {kind,id}=req.params;
    if (kind==="report") await assertStoredReportAccess(pool,req.actor!,id,archive);
    else await archive.assertStudyAccess(req.actor!,id);
    if (req.query.purpose==="export") await assertBrowserExportAllowed(pool,req.actor!);
    return {allowed:true};
  });
  api.get("/v1/research/brief/:kind/:id", {
    config: { auth: { access: "authenticated", browserOnly: true } },
    schema: { querystring:formatQuery,params: Type.Object({ kind: Type.Union([Type.Literal("report"), Type.Literal("study")]), id: Type.String() }) },
  }, async (req, reply) => {
    if (req.query.format) await assertBrowserExportAllowed(pool,req.actor!);
    return renderBrief(reply, await readBrief(pool, archive, req.actor!, origin, req.params.kind, req.params.id),req.query.format);
  });
  api.get("/v1/content/brief/:kind/:id",{
    config:{auth:{access:"public_read",browserOnly:true}},
    schema:{querystring:formatQuery,params:Type.Object({kind:Type.Union([Type.Literal("ai"),Type.Literal("news")]),id:ParamsId.properties.id})},
  },async(req,reply)=>{
    const actor=req.actor!;
    if (req.query.format && actor.userId!=="00000000-0000-0000-0000-000000000000") await assertBrowserExportAllowed(pool,actor);
    return renderBrief(reply, await publicBrief(pool,actor,origin,req.params.kind,req.params.id),req.query.format);
  });
  api.get("/v1/content/news-brief", { config: { auth: { access: "public_read", browserOnly: true } } },
    req => news(pool, req.actor!));
  api.get(keyPath, { config: browser }, async req => {
    const { rows } = await pool.query(
      `SELECT k.id,k.label,k.scopes,k.expires_at AS "expiresAt",k.last_write_at AS "lastWriteAt",k.oauth_client_id AS "oauthClientId",
              k.credential_version=u.credential_version AND k.expires_at>now()
                AND (k.oauth_client_id IS NULL OR k.oauth_resource IS NOT DISTINCT FROM $2::text) AS active
       FROM personal_mcp_key k JOIN app_user u ON u.id=k.user_id WHERE k.user_id=$1 ORDER BY k.created_at DESC`,
      [req.actor!.userId,oauth.enabled ? oauth.resource : null]);
    const plan = await getEffectiveEntitlements(pool, req.actor!.userId);
    return { keys: rows, writes: plan.features.mcpWrite, reportsRemaining: Math.max(0, plan.dailyReports-plan.reportsUsed) };
  });
  api.post(keyPath, { config: browser, schema: { body: Create } }, async (req,reply) => {
    reply.header("Cache-Control", "private, no-store");
    const actor = req.actor!;
    const { days, scopes, label } = req.body;
    const {write,sources} = await checkMcpGrant(pool,actor,scopes,Boolean(req.body.confirmWrites));
    const token = "sift_" + randomBytes(32).toString("base64url");
    const { rows } = await pool.query(
      `INSERT INTO personal_mcp_key(id,user_id,credential_version,token_hash,label,scopes,expires_at,allowed_source_ids,write_confirmed_at)
       SELECT $1,u.id,u.credential_version,$2,$3,$4,now()+make_interval(days=>$5),$6,CASE WHEN $9 THEN now() END
       FROM app_user u JOIN app_session s ON s.user_id=u.id AND s.credential_version=u.credential_version
       WHERE u.id=$7 AND s.id=$8 AND u.status='active' AND s.client_kind='browser' RETURNING id`,
      [randomUUID(), tokenHash(token), label.trim(), scopes, days,
        sources,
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
      if (req.headers.origin !== undefined && req.headers.origin !== origin) fail(403, "Invalid origin");
      const actor = await authenticate(pool, oauth.enabled ? oauth.resource : null, req.headers.authorization).catch(error=>{
        if (error instanceof AppError && error.statusCode === 401 && oauth.enabled)
          reply.header("WWW-Authenticate", `Bearer resource_metadata="${oauth.metadata}"`);
        throw error;
      });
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
      const allowed = tools.filter(([name, scope]) => actor.scopes.includes(scope)&&
        (name!=='follow_up'||process.env.ATLAS_ENABLED==='1')&&
        (name!=='research'||(actor.scopes.includes('study')&&process.env.ATLAS_ENABLED==='1'&&process.env.ATLAS_WRITE==='1')));
      const automation=scheduleTools(actor);
      if (msg.method === "tools/list") return ok({ tools: [...automation,...allowed.map(([name, scope, description, required, optional]) => ({
        name, description, annotations: { readOnlyHint: !isWrite(scope), destructiveHint: false, idempotentHint: name !== "start_explore", openWorldHint: false },
        inputSchema: { type: "object", required, additionalProperties: false,
          properties: Object.fromEntries([...required, ...optional].map(k => [k,toolField(k)])) },
      }))] });
      if (msg.method !== "tools/call") return error(-32601, "Method not found");
      const tool = allowed.find(([name]) => name === params.name);
      const schedule=automation.find(t=>t.name===params.name);
      const args = params.arguments ?? {};
      if (!object(args) || (!tool && !schedule)) return error(-32602, "Invalid tool or arguments");
      if (tool) {
        const keys:readonly string[]=[...tool[3],...tool[4]];
        if (tool[3].some(k=>!Object.hasOwn(args,k)) ||
          Object.entries(args).some(([key,value])=>!keys.includes(key)||invalidParameter(key,value)))
          return error(-32602,"Invalid tool or arguments");
      }
      try {
        const data = schedule ? await executeSchedule(pool,archive,actor,origin,schedule.name,args)
          : await execute(pool, archive, actor, origin, tool![0], args as Record<string, string>);
        return ok({ content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data });
      } catch (e) {
        if (!(e instanceof AppError)) throw e;
        if (schedule) {
          const reason=e.statusCode===409 ? "版本或请求已变化，先用 schedule 重新核对。"
            : e.statusCode===429 ? e.message : [400,422].includes(e.statusCode) ? "请核对时区、参数、确认项与计划版本。"
            : "计划不可用，或当前授权、额度不允许执行此操作。";
          return ok({isError:true,content:[{type:"text",text:reason+" 请前往 "+origin+"/settings?tab=automation"}]});
        }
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
