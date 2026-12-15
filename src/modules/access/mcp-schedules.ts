import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { Type, type Static } from "@sinclair/typebox";
import { Value } from "@sinclair/typebox/value";
import type { Actor } from "../../../packages/contracts/src/access";
import { ReportScheduleCreateInput, ReportSchedulePatchInput } from "../../../packages/contracts/src/reports";
import { fail } from "../../shared/errors";
import { transaction } from "../../storage/db";
import type { ArchiveRuntimeFacade } from "../archive-analysis/index";
import { createSchedule, updateSchedule, listSchedules, listRuns, formatSchedule, type ReportScheduleRow } from "../reports/sql";
import { isPersonalPrincipal } from "./personal-principal";
import { currentActor, recordWrite } from "./research-actions";

const strict={additionalProperties:false};
const id=Type.String({pattern:"^[a-fA-F0-9]{8}-(?:[a-fA-F0-9]{4}-){3}[a-fA-F0-9]{12}$"});
const requestId=Type.String({maxLength:128,pattern:"\\S",description:"每次操作一个唯一标识，重试保留原参数"});
const version=Type.String({pattern:"^[0-9a-f]{64}$",description:"先用 schedule 获取当前版本，变更后必须重新核对"});
const target={id,version,requestId};
const settings={
  name:ReportScheduleCreateInput.properties.name,
  topic:Type.String({minLength:1,maxLength:120,pattern:"\\S"}),
  cadence:Type.Union([Type.Literal("daily"),Type.Literal("weekly"),Type.Literal("monthly")]),
  timezone:Type.Optional(Type.String({minLength:1,maxLength:64,description:"IANA 时区，默认 Asia/Shanghai"})),
  windowHours:Type.Optional(ReportScheduleCreateInput.properties.windowHours),
};
const schemas={
  schedules:Type.Object({offset:Type.Optional(Type.Integer({minimum:0,maximum:50000})),
    limit:Type.Optional(Type.Integer({minimum:1,maximum:20}))},strict),
  schedule:Type.Object({id},strict),
  create_schedule:Type.Object({requestId,...settings},strict),
  edit_schedule:Type.Object({...target,...Type.Partial(Type.Object(settings)).properties},strict),
  pause_schedule:Type.Object({...target,confirmPause:Type.Literal(true)},strict),
  resume_schedule:Type.Object({...target,confirmResume:Type.Literal(true)},strict),
};
type Action=keyof typeof schemas;
const descriptions:Record<Action,[string,string]>={
  schedules:["schedule.read","分页查看本人自动化计划的基本状态。请用 schedule 核对版本和允许的动作。"],
  schedule:["schedule.read","查看本人计划的当前版本、最近五次可读执行、网页入口及可执行操作。不会触发运行。"],
  create_schedule:["schedule.draft","新建暂停的纯数据资讯报告计划，首次启用需用户到网页确认。只用已有资料。"],
  edit_schedule:["schedule.draft","调整暂停中的纯数据资讯报告计划。修改后必须在网页重新启用。"],
  pause_schedule:["schedule.control","用户确认后暂停指定版本的纯数据资讯计划，不取消进行中的运行。"],
  resume_schedule:["schedule.control","用户确认后恢复 MCP 曾暂停且未改变的纯数据资讯计划，后续自动运行将占用报告额度。"],
};
export function scheduleTools(actor:Actor) {
  return (Object.keys(schemas) as Action[]).flatMap(name=>{
    const [scope,description]=descriptions[name];
    if (!actor.scopes.includes(scope) || actor.allowedSourceIds!==null) return [];
    const readOnlyHint=scope==="schedule.read";
    return [{name,description,inputSchema:schemas[name],annotations:{readOnlyHint,
      destructiveHint:!readOnlyHint && name!=="create_schedule",idempotentHint:true,openWorldHint:false}}];
  });
}
const hash=(text:string)=>createHash("sha256").update(text).digest("hex");
type Plan=ReturnType<typeof formatSchedule>;
function summary(plan:Plan) {
  return {id:plan.id,name:plan.name,revision:plan.revision,enabled:plan.enabled,cadence:plan.cadence,
    intervalMinutes:plan.intervalMinutes,timezone:plan.timezone,windowHours:plan.windowHours,
    nextRunAt:plan.enabled ? plan.nextRunAt : null,lastRunAt:plan.lastRunAt};
}

const editableKeys=new Set(["kind","primarySource","topic","language","storyView","sourceGroup","feedSelection",
  "windowMode","windowStart","windowEnd","sampleLimit","useModelTerms","skipLlm","aiFilters"]);
function localOnly(row:ReportScheduleRow) {
  const cfg=row.config_json;
  return !row.project_id && !row.monitor_id && !row.mail_binding && row.mail_authorized_at===null &&
    row.mail_template_version===null && row.last_status!=="project_removed" &&
    cfg.kind==="report" && cfg.primarySource==="stories" && cfg.skipLlm===true && cfg.useModelTerms===false &&
    Object.keys(cfg).every(key=>editableKeys.has(key));
}

// Configuration revisions alone don't change on pause, resume or mail opt-in.
// Bind the preview to the exact row image, including subsequent web changes.
async function inspect(db:Pool|PoolClient,actor:Actor,scheduleId:string,lock=false) {
  const {rows:[row]}=await db.query<ReportScheduleRow & {stamp:string}>(
    `SELECT *, xmin::text || ':' || extract(epoch from updated_at)::text AS stamp FROM report_schedule
     WHERE owner_user_id=$1 AND id=$2 ${lock?"FOR UPDATE":""}`,[actor.userId,scheduleId]);
  if (!row) fail(404,"Schedule not found");
  const plan=formatSchedule(row);
  const version=hash(JSON.stringify([row.id,row.stamp,row.revision,row.template,row.enabled,row.mail_nonce]));
  const safe=localOnly(row);
  const canResume=safe && !row.enabled && Boolean((await db.query(
    `SELECT 1 FROM personal_mcp_schedule_operation
     WHERE user_id=$1 AND schedule_id=$2 AND result_version=$3 AND action='pause_schedule'`,
    [actor.userId,row.id,version])).rowCount);
  const control=actor.scopes.includes("schedule.control"),draft=actor.scopes.includes("schedule.draft");
  return {plan,view:{...summary(plan),version,template:plan.template,
    topic:safe && typeof plan.config.topic==="string" ? plan.config.topic : undefined,
    actions:{edit:draft && safe && !plan.enabled,pause:control && safe && plan.enabled,resume:control && canResume},
    note:!safe ? "此计划只能在网页管理。" : !plan.enabled && !canResume ?
      "当前版本需在网页核对并启用。" : "使用已保存的资讯，不采集、不调用模型、不发送邮件。"}};
}

type Mutate=Exclude<Action,"schedules"|"schedule">;
type Edit=Static<typeof schemas.edit_schedule>;
type Create=Static<typeof schemas.create_schedule>;
type Change=Edit|Create|Static<typeof schemas.pause_schedule>|Static<typeof schemas.resume_schedule>;
async function apply(db:PoolClient,actor:Actor,action:Mutate,args:Change) {
  if (!("id" in args)) {
    const {name,topic,cadence,timezone,windowHours}=args;
    const input={name,template:"industry" as const,cadence,timezone,windowHours,enabled:false,
      config:{topic:topic.trim(),kind:"report",primarySource:"stories",windowMode:"rolling",skipLlm:true,useModelTerms:false}};
    if (!Value.Check(ReportScheduleCreateInput,input)) fail(400,"Invalid schedule");
    return createSchedule(db,actor,input);
  }
  const {plan,view}=await inspect(db,actor,args.id,true);
  if (args.version!==view.version) fail(409,"Schedule changed");
  const base={ifRevision:plan.revision};
  if (action==="edit_schedule") {
    if (!view.actions.edit) fail(403,"Cannot edit");
    const {name,topic,cadence,timezone,windowHours}=args as Edit;
    const patch={...base,name,cadence,timezone,windowHours,enabled:false,
      config:topic===undefined ? undefined : {...plan.config,topic:topic.trim()}};
    if (!Value.Check(ReportSchedulePatchInput,patch) || Object.keys(args).length===3) fail(400,"Invalid schedule patch");
    const changed=await updateSchedule(db,actor,args.id,patch);
    // A no-op must not consume quota or invalidate an earlier pause receipt.
    if (changed.revision===plan.revision) fail(400,"No schedule changes");
    return changed;
  }
  const enabled=action==="resume_schedule";
  if (!(enabled ? view.actions.resume : view.actions.pause)) fail(403,"Cannot control");
  return updateSchedule(db,actor,args.id,{...base,enabled});
}

export async function executeSchedule(pool:Pool,archive:ArchiveRuntimeFacade,caller:Actor,origin:string,
  name:string,input:Record<string,unknown>) {
  const action=name as Action;
  if (!isPersonalPrincipal(caller) || !scheduleTools(caller).some(t=>t.name===action)) fail(403,"Permission denied");
  if (!Value.Check(schemas[action],input)) fail(400,"Invalid schedule arguments");
  const url=origin+"/settings?tab=automation";
  if (action==="schedules" || action==="schedule") {
    const actor=await currentActor(pool,caller,"schedule.read");
    if (actor.allowedSourceIds!==null) fail(403,"Source access changed");
    if (action==="schedules") {
      const {limit=10,offset=0}=input as Static<typeof schemas.schedules>;
      const {schedules,total}=await listSchedules(pool,actor,{limit,offset});
      return {schedules:schedules.map(summary),total,offset,nextOffset:offset+limit<total?offset+limit:null,url};
    }
    const {view}=await inspect(pool,actor,(input as Static<typeof schemas.schedule>).id);
    const runs=await listRuns(pool,actor,{scheduleId:view.id,limit:5},archive);
    return {schedule:view,url,runs:runs.filter(r=>r.dataAccess==="available").map(r=>({
      id:r.id,state:r.state,updatedAt:r.updatedAt,
      reportId:actor.scopes.includes("report")?r.reportId:undefined,
    }))};
  }
  const args=input as Change;
  const permission=action==="edit_schedule" || action==="create_schedule" ? "schedule.draft" : "schedule.control";
  const key=hash("schedule:"+caller.sessionId+":"+args.requestId);
  const fingerprint=hash(JSON.stringify([action,Object.entries(args).sort(([a],[b])=>a.localeCompare(b))]));
  return transaction(pool,async db=>{
    // Same user lock order as the web schedule and subscription services.
    await db.query("SELECT id FROM app_user WHERE id=$1 FOR UPDATE",[caller.userId]);
    const actor=await currentActor(db,caller,permission,true);
    if (actor.allowedSourceIds!==null) fail(403,"Source access changed");
    const {rows:[receipt]}=await db.query(
      "SELECT * FROM personal_mcp_schedule_operation WHERE user_id=$1 AND operation_hash=$2",[actor.userId,key]);
    if (receipt) {
      if (receipt.input_hash!==fingerprint) fail(409,"Operation conflict");
      const {view}=await inspect(db,actor,receipt.schedule_id,true);
      if (view.version!==receipt.result_version) fail(409,"Schedule changed");
      return {schedule:view,url,replayed:true};
    }
    const updated=await apply(db,actor,action,args);
    await recordWrite(db,actor,permission,updated.id,"schedule:"+key);
    const {view}=await inspect(db,actor,updated.id,true);
    await db.query(
      `INSERT INTO personal_mcp_schedule_operation(user_id,operation_hash,input_hash,schedule_id,action,result_version)
       VALUES($1,$2,$3,$4,$5,$6)`,[actor.userId,key,fingerprint,updated.id,action,view.version]);
    return {schedule:action==="pause_schedule" ? (await inspect(db,actor,updated.id)).view : view,url,replayed:false};
  });
}
