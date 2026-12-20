import { Type, type Static } from "@sinclair/typebox";
import type { Pool } from "pg";
import type { Actor } from "../../../packages/contracts/src/access";
import { transaction } from "../../storage/db";
import { fail } from "../../shared/errors";
import { Limits, getEffectiveEntitlements } from "./subscriptions";

export const Preference = Type.Object({
  action: Type.Union([Type.Literal("request"),Type.Literal("withdraw"),Type.Literal("end")]),
  targetTier: Type.Optional(Type.Union([Type.Literal("pro"), Type.Literal("team")])),
  billingCycle: Type.Optional(Type.Union([Type.Literal("monthly"), Type.Literal("yearly")])),
  paymentMethod: Type.Optional(Type.Union([Type.Literal("wechat"), Type.Literal("alipay"), Type.Literal("bank")])),
  needInvoice: Type.Optional(Type.Boolean()),
  note: Type.Optional(Type.String({ maxLength: 500 })),
}, {additionalProperties:false});

export async function changePreference(pool:Pool, actor:Actor, input:Static<typeof Preference>) {
  const { action, targetTier, billingCycle, paymentMethod, needInvoice, note } = input;
  if (actor.clientKind !== "browser") fail(403,"Browser required");
  return transaction(pool,async db=>{
    const plan = await getEffectiveEntitlements(db,actor.userId,true);
    const isTeamInquiry = action === "request" && targetTier === "team";
    if (action==="request" && !isTeamInquiry && plan.tier==="pro" && !plan.expiresAt) fail(409,"长期 Pro 无需续期");
    if (action==="end" && (plan.tier!=="pro" || !plan.expiresAt)) fail(409,"当前没有限期 Pro");
    if ((!isTeamInquiry && action==="request" && plan.renewalRequestedAt) ||
        (action==="withdraw" && !plan.renewalRequestedAt) ||
        (action==="end" && plan.endRequested && !plan.renewalRequestedAt)) return {changed:false};
    await db.query(`UPDATE app_user SET
      renewal_requested_at = CASE WHEN $2='request' THEN now() ELSE NULL END,
      plan_end_requested = CASE WHEN $2='withdraw' THEN plan_end_requested ELSE $2='end' END
      WHERE id=$1`, [actor.userId,action]);
    await db.query(`INSERT INTO app_audit_log(id,actor_user_id,action,resource_type,resource_id,meta_json)
      VALUES(gen_random_uuid(),$1,'subscription.preference','app_user',$1::uuid::text,$2)`,
      [actor.userId,{action,tier:plan.tier,expiry:plan.expiresAt,targetTier:targetTier??'pro',billingCycle:billingCycle??null,paymentMethod:paymentMethod??null,needInvoice:Boolean(needInvoice),note:note?.trim()||null}]);
    return {changed:true};
  });
}

export const TemplateChange = Type.Object({
  target:Type.Union([Type.Literal("group"),Type.Literal("plan")]),
  name:Type.String({minLength:1,maxLength:64}),
  revision:Type.Integer({minimum:1}),
  limits:Type.Partial(Limits,{minProperties:1,additionalProperties:false}),
  note:Type.String({minLength:1,maxLength:300}),
},{additionalProperties:false});

export async function updateTemplate(pool:Pool, actor:Actor, input:Static<typeof TemplateChange>) {
  if (actor.clientKind!=="browser" || actor.role!=="owner") fail(403,"Owner browser required");
  const {name,revision,target,limits,note} = input;
  if(!note.trim()) fail(422,"请填写变更原因");
  if(target==="plan" && Object.keys(Limits.properties).some(key=>!Object.hasOwn(limits,key))) fail(422,"基础套餐需填写所有额度");
  return transaction(pool,async db=>{
    const previous=(await db.query(target==="plan"
      ? "SELECT revision,report_limits AS limits FROM plan_collection_policy WHERE plan_tier=$1 FOR UPDATE"
      : "SELECT revision,limits FROM subscription_group WHERE name=$1 FOR UPDATE", [name])).rows[0];
    if(!previous) fail(404,"找不到此套餐或组");
    if(previous.revision!==revision) fail(409,"额度已被修改，请刷新后重试");
    if(target==="plan") {
      await db.query(`UPDATE plan_collection_policy SET report_limits=$2,updated_by=$3,
        updated_at=now(), revision=revision+1 WHERE plan_tier=$1`,[name,limits,actor.userId]);
    } else {
      await db.query("UPDATE subscription_group SET limits=$2,revision=revision+1 WHERE name=$1",[name,limits]);
    }
    await db.query(`INSERT INTO app_audit_log(id,actor_user_id,action,resource_type,resource_id,meta_json)
      VALUES(gen_random_uuid(),$1,'subscription.template',$2,$3,$4)`,
      [actor.userId,"subscription_"+target,name,{revision,previousLimits:previous.limits,limits,note}]);
    return {revision:revision+1};
  });
}

export async function subscriptionAdminData(pool:Pool, actor:Actor) {
  const [groups,plans,pending,history] = await Promise.all([
    pool.query(`SELECT g.name,g.revision,g.limits,
      coalesce(array_agg(u.id ORDER BY u.id) FILTER (WHERE m.expires_at>now() AND u.status='active'), '{}') AS ids
      FROM subscription_group g LEFT JOIN subscription_member m ON g.name=m.group_name
      LEFT JOIN app_user u ON u.id=m.user_id GROUP BY g.name ORDER BY g.name`),
    pool.query("SELECT plan_tier AS name,report_limits AS limits,revision FROM plan_collection_policy ORDER BY plan_tier"),
    pool.query(`SELECT id,renewal_requested_at AS "requestedAt" FROM app_user
      WHERE status='active' AND renewal_requested_at IS NOT NULL AND $1::boolean ORDER BY renewal_requested_at`,[actor.role==="owner"]),
    pool.query(`SELECT a.id,a.created_at AS "createdAt",a.action,a.resource_type AS type,
      a.resource_id AS target,u.email AS actor,a.meta_json AS meta FROM app_audit_log a
      LEFT JOIN app_user u ON u.id=a.actor_user_id
      WHERE a.action IN ('subscription.changed','subscription.template','subscription.preference')
      ORDER BY a.created_at DESC LIMIT 30`),
  ]);
  return {groups:groups.rows,plans:plans.rows,pending:pending.rows,history:history.rows};
}
