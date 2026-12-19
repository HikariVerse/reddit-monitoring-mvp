import type {Pool,PoolClient} from 'pg'
import {fail} from '../../shared/errors'
import {getEffectiveEntitlements} from './subscriptions'
type DB=Pool|PoolClient
type Rights=Awaited<ReturnType<typeof getEffectiveEntitlements>>
type Intent={strategy?:string;depth?:string;modelPolicy?:string;maxMicroCny?:number;limit?:number;scope?:{sourceMode?:string}}
export async function researchUsage(db:DB,user:string){
 const {rows:[usage]}=await db.query(`WITH runs AS (
 SELECT id,created_at,plan_json->'atlas' AS a,state FROM report_run WHERE owner_user_id=$1 AND plan_json ? 'atlas'
 AND plan_json#>>'{atlas,strategy}' IS DISTINCT FROM 'reuse'
 ), today AS (
 SELECT * FROM runs WHERE created_at>=date_trunc('day',statement_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')
 SELECT (SELECT count(*)::int FROM today WHERE a->>'modelPolicy'='approved') AS smart,
 (SELECT count(*)::int FROM today WHERE a->>'depth'='deep') AS deep,
 (SELECT count(*)::int FROM runs WHERE state NOT IN ('failed','ready','pure_data_ready','canceled','needs_action')) AS active,
 (SELECT COALESCE(sum(micro_cny),0)::float8 FROM research_step JOIN runs ON runs.id=run_id WHERE usage_id IS NOT NULL AND
 reserved_at>=date_trunc('month',statement_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') AS spent`,[user])
 return usage as {smart:number;deep:number;active:number;spent:number}
}
export function checkAccess(plan:Rights,arg:Intent){
 if(arg.strategy==='reuse')return
 if(!plan.parallelStudies||!plan.studyWindows)fail(403,'当前权益未开通研究任务')
 if((arg.limit||0)>plan.studyWindows)fail(403,'精读上限不足，请选择较低深度')
 if(arg.depth==='deep'&&!plan.dailyDeep)fail(403,'当前权益未开通深度研究')
 if(arg.scope?.sourceMode==='library'&&!plan.multiSource)fail(403,'当前权益未开通多源精读')
 if(arg.modelPolicy==='approved'){
  if(!plan.dailySmart||!plan.studyCents||!plan.monthCents)fail(403,'当前权益未开通智能抽取')
  if((arg.maxMicroCny??0)>plan.studyCents*10000)fail(403,'超过单题费用上限')
 }
}
// Called after the idempotent insert while holding the user's row lock. Rollback frees the slot.
export async function checkInsertedStudy(db:DB,user:string,plan:Rights,arg:Intent){
 if(arg.strategy==='reuse')return
 checkAccess(plan,arg)
 const used=await researchUsage(db,user)
 if(used.active>plan.parallelStudies)fail(429,'已有研究运行中，请稍后重试')
 if(arg.depth==='deep'&&used.deep>plan.dailyDeep)fail(429,'今日深度研究额度已用完')
 if(arg.modelPolicy==='approved'&&(used.smart>plan.dailySmart||used.spent>=plan.monthCents*10000))fail(429,'今日智能研究次数或本月预算已用完')
}
export async function authorizeReservation(db:DB,id:string,arg:Intent,cap:number,cost:number){
 const {rows:[r]}=await db.query("SELECT owner_user_id FROM report_run WHERE id=$1 AND plan_json#>>'{atlas,modelPolicy}'='approved'",[id])
 if(!r)fail(403,'未授权的模型任务')
 const plan=await getEffectiveEntitlements(db,r.owner_user_id,true)
 checkAccess(plan,arg)
 const used=await researchUsage(db,r.owner_user_id)
 if(used.spent+cap>plan.monthCents*10000||cost+cap>plan.studyCents*10000)fail(429,'已达用户模型预算上限')
}
