import { createHash } from "node:crypto";
import { Type, type Static } from "@sinclair/typebox";
import type { Pool, PoolClient } from "pg";
import { fail } from "../../shared/errors";
import { transaction } from "../../storage/db";
import type { Actor } from "../../../packages/contracts/src/access";

export const Limits = Type.Object({
  dailySmart: Type.Integer({minimum:0,maximum:5000}),
  dailyDeep: Type.Integer({minimum:0,maximum:5000}),
  studyCents: Type.Integer({minimum:0,maximum:1500}),
  monthCents: Type.Integer({minimum:0,maximum:1000000}),
  studyWindows: Type.Integer({minimum:0,maximum:1350}),
  parallelStudies: Type.Integer({minimum:0,maximum:20}),
  multiSource: Type.Integer({minimum:0,maximum:1}),
  maxSchedules: Type.Integer({minimum:0, maximum:500}),
  dailyReports: Type.Integer({minimum:0, maximum:5000}),
  minMinutes: Type.Integer({minimum:60, maximum:1440}),
  dailyAssistant: Type.Integer({minimum:0, maximum:5000}),
  dailyMcpWrites: Type.Integer({minimum:0, maximum:5000}),
  dailyEmails: Type.Integer({minimum:0, maximum:1000}),
}, {additionalProperties:false});
type Limits = Static<typeof Limits>;
type Grant = {name:string; limits: Partial<Limits>; expiresAt:Date};
const GroupName = Type.String({minLength:1,maxLength:64});
export const PlanChange = Type.Object({
  ids: Type.Array(Type.String({format:"uuid"}), {minItems:1,maxItems:100,uniqueItems:true}),
  action: Type.Union(["trial","activate","renew","cancel","end","join","leave","exception","clear","dismiss"].map(x=>Type.Literal(x))),
  days: Type.Optional(Type.Integer({minimum:1,maximum:3650})),
  group: Type.Optional(GroupName),
  groups: Type.Optional(Type.Array(GroupName,{minItems:1,maxItems:20,uniqueItems:true})),
  limits: Type.Optional(Type.Partial(Limits,{additionalProperties:false,minProperties:1})),
  note: Type.Optional(Type.String({maxLength:300})),
}, {additionalProperties:false});

export function mergeLimits(base:Limits, groups:Grant[], exception:Grant|null, now:Date) {
  const limits = {...base};
  const sources = Object.fromEntries(Object.keys(Limits.properties).map(key => [key, "plan"]));
  const active = groups.filter(g=>g.expiresAt>now);
  const override = exception && exception.expiresAt>now ? exception : null;
  for (const grant of [...active,...(override?[override]:[])]) {
    for (const key of Object.keys(Limits.properties) as (keyof Limits)[]) {
      const value = grant.limits[key];
      if(value !== undefined && (grant===override || (key==="minMinutes"?value<limits[key]:value>limits[key]))) {
        limits[key]=value;
        sources[key]=grant===override?"exception":"group/"+grant.name;
      }
    }
  }
  return {...limits,sources,groups:active,exception:override};
}

// statement_timestamp (not transaction start) also handles time spent waiting on a user lock.
export const effectiveTierSql = "CASE WHEN plan_expires_at <= statement_timestamp() THEN 'free' ELSE plan_tier END";

const features = {
  assistant: ["dailyAssistant", "助手解读与规划"],
  mcpWrite: ["dailyMcpWrites", "MCP 写入"],
  email: ["dailyEmails", "自动邮件"],
} as const;
type Feature = keyof typeof features;

function featureGates(plan: ReturnType<typeof mergeLimits>, usage: Record<Feature,number>, tier:string) {
  function gate(feature:Feature) {
    const [key, label] = features[feature];
    const limit = plan[key], used = usage[feature], source = plan.sources[key];
    const remaining = Math.max(0, limit - used);
    const grant = source === "plan" ? tier.toUpperCase() : source === "exception" ? "个人例外" : "用户组 " + source.slice(6);
    const reason = limit === 0 ? `${grant} 未开通${label}` : remaining === 0
      ? `${label}今日额度已用完（${grant} · ${used}/${limit}），UTC 零点重置` : null;
    return {limit, used, remaining, available:remaining > 0, source, reason};
  }
  return {assistant:gate("assistant"), mcpWrite:gate("mcpWrite"), email:gate("email")};
}

export async function getEffectiveEntitlements(db:Pool|PoolClient,userId:string, lock=false) {
  if(lock) await db.query("SELECT id FROM app_user WHERE id=$1 FOR UPDATE",[userId]);
  const row=(await db.query(`
    WITH account AS (SELECT *, ${effectiveTierSql} AS tier FROM app_user WHERE id=$1 AND status='active')
    SELECT u.tier,u.plan_source,u.plan_started_at,u.plan_expires_at,u.plan_end_requested,u.renewal_requested_at,
      consumption.*,
      u.plan_exception,u.plan_exception_until, p.report_limits,statement_timestamp() AS at_time,
      date_trunc('day',statement_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' + interval '24 hours' AS resets,
      (SELECT count(*)::int FROM report_run WHERE owner_user_id=$1
        AND created_at >= date_trunc('day',statement_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') AS used,
      ARRAY(SELECT id FROM report_schedule WHERE owner_user_id=$1 AND enabled ORDER BY created_at,id) AS enabled,
      (SELECT json_agg(json_build_object('name',name,'limits',limits,'expiresAt',expires_at) ORDER BY name)
        FROM subscription_member JOIN subscription_group ON name=group_name WHERE user_id=$1) AS grants
    FROM account u JOIN plan_collection_policy p ON p.plan_tier=u.tier
    CROSS JOIN (
      SELECT count(*) FILTER (WHERE feature='assistant')::int AS assistant,
        count(*) FILTER (WHERE feature='mcpWrite')::int AS "mcpWrite",
        count(*) FILTER (WHERE feature='email')::int AS email,
        coalesce(sum(tokens),0)::float8 AS known_tokens,
        count(*) FILTER (WHERE feature='assistant' AND tokens IS NULL)::int AS unknown_tokens
      FROM subscription_usage WHERE user_id=$1
        AND used_at >= date_trunc('day',statement_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
    ) consumption`,[userId])).rows[0];
  if(!row) fail(403,"Account unavailable");
  const groups: Grant[]=(row.grants??[]).map((g:Grant)=>({...g,expiresAt:new Date(g.expiresAt)}));
  const exception=row.plan_exception ? {name:"exception",limits:row.plan_exception,expiresAt:row.plan_exception_until}:null;
  const merged = mergeLimits(row.report_limits,groups,exception,row.at_time);
  return {
    tier:row.tier as "free"|"pro",source:row.plan_source as string,
    status:row.plan_source==="canceled"?"canceled":row.plan_expires_at && row.plan_expires_at<=row.at_time?"expired":row.plan_source==="trial"?"trialing":"active",
    startedAt:row.plan_started_at as Date,expiresAt:row.plan_expires_at as Date|null,endRequested:Boolean(row.plan_end_requested),
    reportsUsed:row.used as number,resetsAt:row.resets as Date,enabled:row.enabled as string[],
    evaluatedAt:row.at_time as Date,
    renewalRequestedAt:row.renewal_requested_at as Date|null,
    features:featureGates(merged, {assistant:row.assistant,mcpWrite:row.mcpWrite,email:row.email}, row.tier),
    assistantTokens:{known:row.known_tokens as number,unknownRequests:row.unknown_tokens as number},
    ...merged,
  };
}

function operationHash(id:string) {
  if(!id.trim()) fail(422,"A stable operation ID is required");
  return createHash("sha256").update(id).digest("hex");
}

// Call once per authorized operation. A supplied client must already be in the
// business transaction; rollback then frees the slot as well. Never re-dispatch
// an external operation on duplicate. Its earlier outcome might be unknown.
export async function consumeEntitlement(db:Pool|PoolClient, userId:string, feature:Feature, operationId:string) {
  const hash = operationHash(operationId);
  async function consume(client:PoolClient) {
    const plan = await getEffectiveEntitlements(client, userId, true);
    const gate = plan.features[feature];
    const args = [userId, feature, hash];
    const duplicate = await client.query(
      "SELECT 1 FROM subscription_usage WHERE user_id=$1 AND feature=$2 AND operation_hash=$3",args,
    );
    if (duplicate.rowCount) return { duplicate:true, remaining:gate.remaining };
    if (!gate.available) fail(gate.limit === 0 ? 403 : 429, gate.reason!);
    await client.query(
      "INSERT INTO subscription_usage(user_id,feature,operation_hash,used_at) VALUES($1,$2,$3,$4)",
      [...args,plan.evaluatedAt],
    );
    return {duplicate:false, remaining:gate.remaining - 1};
  }
  return "release" in db ? consume(db) : transaction(db,consume);
}

export async function recordAssistantUsage(db:Pool|PoolClient,userId:string,operationId:string,tokens:number|null) {
  if (tokens === null) return;
  if (!Number.isSafeInteger(tokens) || tokens < 0 || tokens > 2147483647) fail(422,"Invalid token count");
  await db.query(`UPDATE subscription_usage SET tokens=$3
    WHERE user_id=$1 AND feature='assistant' AND operation_hash=$2 AND tokens IS NULL`,
    [userId, operationHash(operationId), tokens]);
}

export function scheduleBlock(plan:Pick<Awaited<ReturnType<typeof getEffectiveEntitlements>>,"enabled"|"minMinutes"|"maxSchedules">,id:string,cadence:string,minutes?:number|null) {
  if(cadence==="custom_interval" && (minutes??5)<plan.minMinutes) return "当前权益要求计划间隔至少 "+plan.minMinutes+" 分钟，请修改频率或续期后恢复。";
  const rank=plan.enabled.indexOf(id);
  if((rank<0?plan.enabled.length:rank)>=plan.maxSchedules) return "当前权益允许 "+plan.maxSchedules+" 个启用计划，请暂停其他计划或续期后恢复。";
  return null;
}

export async function changePlans(pool:Pool,actor:Actor,input:Static<typeof PlanChange>) {
  const {action,ids,days,limits}=input;
  if(actor.clientKind!=="browser" || actor.role==="viewer") fail(403,"Administrator browser required");
  if(actor.role!=="owner" && !["join","leave","exception","clear"].includes(action)) fail(403,"Owner access required to change plan tiers");
  if(["trial","activate","renew","join","exception"].includes(action) && !days) fail(422,"需要期限");
  const names = (input.groups ?? (input.group ? [input.group] : [])).map(n=>n.trim()).sort();
  if(["join","leave"].includes(action)) {
    if(!names.length || names.some(n=>!n) || names.length !== new Set(names).size || (input.group && input.groups))
      fail(422,"请选择不重复的用户组");
    if (limits && names.length !== 1) fail(422,"一次只能定义一个新组");
  }
  if(action==="exception" && !limits) fail(422,"请输入个人例外");
  return transaction(pool,async db=>{
    const users=(await db.query(`SELECT id,role,plan_tier,plan_expires_at,plan_expires_at>now() AS current_term,
      plan_exception,plan_exception_until,renewal_requested_at FROM app_user WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE`,[ids])).rows;
    if(users.length!==ids.length) fail(404,"账户不存在或重复");
    if(actor.role!=="owner" && users.some(u=>u.role!=="viewer")) fail(403,"Only owners can manage staff subscriptions");
    if(actor.role!=="owner" && (limits||action==="join")){
      const {rows:[ceiling]}=await db.query("SELECT report_limits FROM plan_collection_policy WHERE plan_tier='pro' FOR SHARE");
      const grants=action==="join"?(await db.query("SELECT limits FROM subscription_group WHERE name=ANY($1::text[]) FOR SHARE",[names])).rows:[];
      for(const grant of [limits,...grants.map(g=>g.limits)])for(const k of ["dailySmart","dailyDeep","studyCents","monthCents","studyWindows","parallelStudies","multiSource"]){
        if(grant?.[k]!==undefined && grant[k]>(ceiling?.report_limits?.[k]??0))fail(403,"超过所有者配置的 Pro 授权上限");
      }
    }
    if(action==="join"){
      if(limits) await db.query("INSERT INTO subscription_group(name,limits) VALUES($1,$2) ON CONFLICT DO NOTHING",[names[0],limits]);
      const existing=(await db.query("SELECT 1 FROM subscription_group WHERE name=ANY($1::text[]) AND ($2::jsonb IS NULL OR limits=$2::jsonb) ORDER BY name FOR SHARE",[names,limits??null])).rowCount;
      if(existing!==names.length) fail(409,"新组需要额度，同名组须沿用已有额度");
    }
    let changed=0;
    for(const u of users){
      const params=[u.id,days];
      const previousGroups = ["join","leave"].includes(action) ? (await db.query(
        "SELECT group_name,expires_at FROM subscription_member WHERE user_id=$1 AND group_name=ANY($2::text[])",
        [u.id,names])).rows : undefined;
      if(action==="join") await db.query(`INSERT INTO subscription_member(user_id,expires_at,group_name)
        SELECT $1,now()+make_interval(days=>$2),unnest($3::text[])
        ON CONFLICT(user_id,group_name) DO UPDATE SET expires_at=greatest(subscription_member.expires_at,excluded.expires_at)`,[...params,names]);
      else if(action==="leave"){
        if(!previousGroups?.length) continue;
        await db.query("DELETE FROM subscription_member WHERE user_id=$1 AND group_name=ANY($2::text[])",[u.id,names]);
      }
      else if(action==="dismiss"){
        if(!u.renewal_requested_at) continue;
        await db.query("UPDATE app_user SET renewal_requested_at=NULL WHERE id=$1",[u.id]);
      }
      else if(action==="exception" || action==="clear") await db.query("UPDATE app_user SET plan_exception=$3,plan_exception_until=now()+make_interval(days=>$2) WHERE id=$1",[u.id,action==="clear"?null:days,action==="clear"?null:limits]);
      else if(action==="end"){
        if(!u.current_term || u.plan_tier!=="pro") fail(422,"仅适用于有期限的 Pro");
        await db.query("UPDATE app_user SET plan_end_requested=true WHERE id=$1",[u.id]);
      } else {
        if(action==="renew" && u.plan_tier==="pro" && !u.plan_expires_at) fail(409,"长期 Pro 无需续期");
        await db.query(`UPDATE app_user SET plan_tier=CASE WHEN $3='cancel' THEN 'free' ELSE 'pro' END,
          plan_source=CASE WHEN $3='cancel' THEN 'canceled' WHEN $3='trial' THEN 'trial' ELSE 'manual' END,
          plan_end_requested=false,renewal_requested_at=NULL,
          plan_started_at=CASE WHEN $3='renew' AND plan_expires_at>now() THEN plan_started_at ELSE now() END,updated_at=now(),
          plan_expires_at=CASE WHEN $3='cancel' THEN now() ELSE
            (CASE WHEN $3='renew' THEN greatest(now(),plan_expires_at) ELSE now() END)+make_interval(days=>$2) END
          WHERE id=$1`,[...params,action]);
      }
      changed++;
      await db.query(`INSERT INTO app_audit_log(id,actor_user_id,action,resource_type,resource_id,meta_json)
        SELECT gen_random_uuid(),$1,'subscription.changed','app_user',id::text,
          $3::jsonb || jsonb_build_object('tier',plan_tier,'expiry',plan_expires_at,'endRequested',plan_end_requested)
        FROM app_user WHERE id=$2`,[actor.userId,u.id,{
          action,days,note:input.note,limits,previousGroups,groups:previousGroups ? names : undefined,
          previousTier:u.plan_tier,previousExpiry:u.plan_expires_at,previousRequest:u.renewal_requested_at,
          previousException:["clear","exception"].includes(action)?u.plan_exception:undefined,
        }]);
    }
    return {changed};
  });
}
