import type { Pool } from 'pg';
import { transaction } from '../../storage/db';
import { fail } from '../../shared/errors';

export type BudgetContext = {
  purpose:'report'|'terms'|'evidence'|'assistant'|'probe';
  runId?:string;
  scheduleId?:string|null;
};
export type BudgetHold = {
  id?:string;
  release:()=>Promise<void>;
  settle:(tokens:number,unknown:boolean)=>Promise<void>;
};
export type TokenBudget={reserve:(amount:number,limit:number,timeoutMs:number)=>Promise<BudgetHold>};

// Include the prompt, role wrappers and the requested output ceiling. UTF-8 bytes
// intentionally overestimate typical tokenization. Only provider receipts are actual usage.
export function estimateMaximumTokens(messages:readonly {role:string;content:string}[],maxOutput:number) {
  return Buffer.byteLength(JSON.stringify(messages),'utf8')+messages.length*32+128+maxOutput;
}

const debited = `CASE WHEN status='settled' THEN reported_tokens
                       WHEN status='released' THEN 0
                       ELSE greatest(reserved_tokens,coalesce(reported_tokens,0)) END`;
const expire = `UPDATE report_model_usage SET status='unknown',finished_at=clock_timestamp()
                WHERE status='reserved' AND expires_at<=clock_timestamp()`;
export async function recoverModelHolds(pool:Pool) {
  return (await pool.query(expire)).rowCount??0;
}

export async function readScheduleDailyTokens(pool:Pool,scheduleId:string):Promise<number> {
  await pool.query(expire);
  const {rows:[row]}=await pool.query<{used:string}>(`
    SELECT coalesce(sum(${debited}),0)::text AS used
    FROM report_model_usage
    WHERE budget_day=(statement_timestamp() AT TIME ZONE 'UTC')::date AND schedule_id=$1::uuid`,[scheduleId]);
  return Number(row?.used ?? 0);
}

export function sharedModelBudget(pool:Pool,context:BudgetContext):TokenBudget {
  return {async reserve(amount,limit,timeoutMs){
    if(!Number.isSafeInteger(amount)||amount<1||!Number.isSafeInteger(limit)||limit<1)fail(422,'invalid_model_budget');
    const schedule=context.scheduleId??null;
    const id=await transaction(pool,async client=>{
      // This lock covers a short local check + INSERT only. Provider I/O never holds it.
      await client.query('SELECT pg_advisory_xact_lock(728419,85)');
      await client.query(expire);
      const {rows:[usage]}=await client.query<{day:string;total:string;scheduled:string}>(`
        SELECT (statement_timestamp() AT TIME ZONE 'UTC')::date::text AS day,
          coalesce(sum(${debited}),0)::text AS total,
          coalesce(sum(${debited}) FILTER (WHERE schedule_id=$1::uuid),0)::text AS scheduled
        FROM report_model_usage WHERE budget_day=(statement_timestamp() AT TIME ZONE 'UTC')::date`,[schedule]);
      if(Number(usage.total)+amount>limit)fail(429,'llm_daily_budget_exceeded');
      if(schedule){
        const {rows:[row]}=await client.query('SELECT max_daily_tokens FROM report_schedule WHERE id=$1 FOR SHARE',[schedule]);
        if(!row || Number(usage.scheduled)+amount>row.max_daily_tokens)fail(429,'llm_schedule_budget_exceeded');
      }
      const {rows:[entry]}=await client.query<{id:string}>(`
        INSERT INTO report_model_usage (budget_day,purpose,run_id,schedule_id,reserved_tokens,status,expires_at)
        VALUES ($1,$2,$3,$4,$5,'reserved',clock_timestamp()+$6*interval '1 millisecond') RETURNING id`,
        [usage.day,context.purpose,context.runId??null,schedule,amount,timeoutMs+60_000]);
      return entry.id;
    });
    return {
      id,
      async release(){
        // Only for a pre-dispatch cancellation or rejected permission check.
        await pool.query(`UPDATE report_model_usage SET status='released',finished_at=clock_timestamp()
          WHERE id=$1 AND status='reserved'`,[id]);
      },
      async settle(tokens,unknown){
        const valid=Number.isSafeInteger(tokens)&&tokens>=0;
        const status=unknown||!valid?'unknown':'settled';
        // Crash recovery may have marked the hold unknown before a late receipt arrives.
        await pool.query(`UPDATE report_model_usage SET status=$2,reported_tokens=$3,finished_at=clock_timestamp()
          WHERE id=$1 AND status IN ('reserved','unknown')`,[id,status,valid?tokens:null]);
      },
    };
  }};
}

export async function readModelBudget(pool:Pool,limit:number) {
  const {rows}=await pool.query<{purpose:string;settled:string;pending:string;unknown:string;unknownCalls:number;pendingCalls:number;calls:number;day:string}>(`
    WITH clock AS (SELECT (statement_timestamp() AT TIME ZONE 'UTC')::date AS today)
    SELECT today::text AS day,purpose,
      coalesce(sum(reported_tokens) FILTER (WHERE status='settled'),0)::text AS settled,
      coalesce(sum(reserved_tokens) FILTER (WHERE status='reserved' AND expires_at>statement_timestamp()),0)::text AS pending,
      coalesce(sum(${debited}) FILTER (WHERE status='unknown' OR (status='reserved' AND expires_at<=statement_timestamp())),0)::text AS unknown,
      count(*) FILTER (WHERE status='unknown' OR (status='reserved' AND expires_at<=statement_timestamp()))::int AS "unknownCalls",
      count(*) FILTER (WHERE status='reserved' AND expires_at>statement_timestamp())::int AS "pendingCalls",
      count(id)::int AS calls
    FROM clock LEFT JOIN report_model_usage ON budget_day=today AND status<>'released'
    GROUP BY today,purpose ORDER BY purpose`);
  const usage=rows.filter(r=>r.purpose).map(r=>({
    purpose:r.purpose,settled:Number(r.settled),pending:Number(r.pending),unknown:Number(r.unknown),
    calls:r.calls,pendingCalls:r.pendingCalls,unknownCalls:r.unknownCalls,
  }));
  const sum=(key:'settled'|'pending'|'unknown'|'unknownCalls'|'pendingCalls')=>usage.reduce((total,row)=>total+row[key],0);
  const settled=sum('settled'),pending=sum('pending'),unknown=sum('unknown');
  const resetsAt=new Date(Date.parse(rows[0].day+'T00:00:00Z')+86400000).toISOString();
  return {limit,resetsAt,day:rows[0].day,settled,pending,unknown,unknownCalls:sum('unknownCalls'),pendingCalls:sum('pendingCalls'),
    remaining:Math.max(0,limit-settled-pending-unknown),usage};
}
