import { Type, type Static } from "@sinclair/typebox";
import type { Pool, PoolClient } from "pg";
import { fail } from "../../shared/errors";
import { transaction } from "../../storage/db";
import type { Actor } from "../../../packages/contracts/src/access";

const Limits = Type.Object({
  maxSchedules: Type.Integer({minimum:0, maximum:500}),
  dailyReports: Type.Integer({minimum:0, maximum:5000}),
  minMinutes: Type.Integer({minimum:60, maximum:1440}),
}, {additionalProperties:false});
type Limits = Static<typeof Limits>;
type Grant = {name:string; limits: Partial<Limits>; expiresAt:Date};
export const PlanChange = Type.Object({
  ids: Type.Array(Type.String({format:"uuid"}), {minItems:1,maxItems:100,uniqueItems:true}),
  action: Type.Union(["trial","activate","renew","cancel","end","join","leave","exception","clear"].map(x=>Type.Literal(x))),
  days: Type.Optional(Type.Integer({minimum:1,maximum:3650})),
  group: Type.Optional(Type.String({minLength:1,maxLength:64})),
  limits: Type.Optional(Type.Partial(Limits,{additionalProperties:false,minProperties:1})),
  note: Type.Optional(Type.String({maxLength:300})),
}, {additionalProperties:false});

export function mergeLimits(base:Limits, groups:Grant[], exception:Grant|null, now:Date) {
  const limits = {...base};
  const sources = {maxSchedules:"plan",dailyReports:"plan",minMinutes:"plan"};
  const active = groups.filter(g=>g.expiresAt>now);
  const override = exception && exception.expiresAt>now ? exception : null;
  for (const grant of [...active,...(override?[override]:[])]) {
    for (const key of Object.keys(base) as (keyof Limits)[]) {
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

export async function getEffectiveEntitlements(db:Pool|PoolClient,userId:string, lock=false) {
  if(lock) await db.query("SELECT id FROM app_user WHERE id=$1 FOR UPDATE",[userId]);
  const row=(await db.query(`
    WITH account AS (SELECT *, ${effectiveTierSql} AS tier FROM app_user WHERE id=$1 AND status='active')
    SELECT u.tier,u.plan_source,u.plan_started_at,u.plan_expires_at,u.plan_end_requested,
      u.plan_exception,u.plan_exception_until, p.report_limits,statement_timestamp() AS at_time,
      date_trunc('day',statement_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' + interval '24 hours' AS resets,
      (SELECT count(*)::int FROM report_run WHERE owner_user_id=$1
        AND created_at >= date_trunc('day',statement_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') AS used,
      ARRAY(SELECT id FROM report_schedule WHERE owner_user_id=$1 AND enabled ORDER BY created_at,id) AS enabled,
      (SELECT json_agg(json_build_object('name',name,'limits',limits,'expiresAt',expires_at) ORDER BY name)
        FROM subscription_member JOIN subscription_group ON name=group_name WHERE user_id=$1) AS grants
    FROM account u JOIN plan_collection_policy p ON p.plan_tier=u.tier`,[userId])).rows[0];
  if(!row) fail(403,"Account unavailable");
  const groups: Grant[]=(row.grants??[]).map((g:Grant)=>({...g,expiresAt:new Date(g.expiresAt)}));
  const exception=row.plan_exception ? {name:"exception",limits:row.plan_exception,expiresAt:row.plan_exception_until}:null;
  return {
    tier:row.tier as "free"|"pro",source:row.plan_source as string,
    status:row.plan_source==="canceled"?"canceled":row.plan_expires_at && row.plan_expires_at<=row.at_time?"expired":row.plan_source==="trial"?"trialing":"active",
    startedAt:row.plan_started_at as Date,expiresAt:row.plan_expires_at as Date|null,endRequested:Boolean(row.plan_end_requested),
    reportsUsed:row.used as number,resetsAt:row.resets as Date,enabled:row.enabled as string[],
    ...mergeLimits(row.report_limits,groups,exception,row.at_time),
  };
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
  const group=input.group?.trim();
  if(["join","leave"].includes(action) && !group) fail(422,"请输入用户组名称");
  if(action==="exception" && !limits) fail(422,"请输入个人例外");
  return transaction(pool,async db=>{
    const users=(await db.query("SELECT id,role,plan_tier,plan_expires_at,plan_expires_at>now() AS current_term FROM app_user WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE",[ids])).rows;
    if(users.length!==ids.length) fail(404,"账户不存在或重复");
    if(actor.role!=="owner" && users.some(u=>u.role!=="viewer")) fail(403,"Only owners can manage staff subscriptions");
    if(action==="join"){
      if(limits) await db.query("INSERT INTO subscription_group(name,limits) VALUES($1,$2) ON CONFLICT DO NOTHING",[group,limits]);
      const existing=(await db.query("SELECT 1 FROM subscription_group WHERE name=$1 AND ($2::jsonb IS NULL OR limits=$2::jsonb)",[group,limits??null])).rowCount;
      if(!existing) fail(409,"新组需要额度，同名组须沿用已有额度");
    }
    for(const u of users){
      const params=[u.id,days];
      if(action==="join") await db.query(`INSERT INTO subscription_member(user_id,expires_at,group_name) VALUES($1,now()+make_interval(days=>$2),$3)
        ON CONFLICT(user_id,group_name) DO UPDATE SET expires_at=excluded.expires_at`,[...params,group]);
      else if(action==="leave") await db.query("DELETE FROM subscription_member WHERE user_id=$1 AND group_name=$2",[u.id,group]);
      else if(action==="exception" || action==="clear") await db.query("UPDATE app_user SET plan_exception=$3,plan_exception_until=now()+make_interval(days=>$2) WHERE id=$1",[u.id,action==="clear"?null:days,action==="clear"?null:limits]);
      else if(action==="end"){
        if(!u.current_term || u.plan_tier!=="pro") fail(422,"仅适用于有期限的 Pro");
        await db.query("UPDATE app_user SET plan_end_requested=true WHERE id=$1",[u.id]);
      } else {
        if(action==="renew" && u.plan_tier==="pro" && !u.plan_expires_at) fail(409,"长期 Pro 无需续期");
        await db.query(`UPDATE app_user SET plan_tier=CASE WHEN $3='cancel' THEN 'free' ELSE 'pro' END,
          plan_source=CASE WHEN $3='cancel' THEN 'canceled' WHEN $3='trial' THEN 'trial' ELSE 'manual' END,
          plan_end_requested=false,plan_started_at=now(),updated_at=now(),
          plan_expires_at=CASE WHEN $3='cancel' THEN now() ELSE
            (CASE WHEN $3='renew' THEN greatest(now(),plan_expires_at) ELSE now() END)+make_interval(days=>$2) END
          WHERE id=$1`,[...params,action]);
      }
      await db.query(`INSERT INTO app_audit_log(id,actor_user_id,action,resource_type,resource_id,meta_json)
        VALUES(gen_random_uuid(),$1,'subscription.changed','app_user',$2,$3)`,[actor.userId,u.id,{...input,ids:undefined,previousTier:u.plan_tier,previousExpiry:u.plan_expires_at}]);
    }
    return {changed:users.length};
  });
}
