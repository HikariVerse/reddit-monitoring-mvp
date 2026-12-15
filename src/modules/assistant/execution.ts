import type { Pool,PoolClient } from 'pg';
import type { Actor } from '../../../packages/contracts/src/access';
import { writes, type AgentTurn,type AssistantWrite,type Execution,type Receipt } from '../../../packages/contracts/src/assistant';
import { AppError,fail } from '../../shared/errors';
import { continuingSession,getEffectiveEntitlements } from '../access/index';
import { loadEffectivePolicyForUser } from '../collection/index';
import type { ArchiveRuntimeFacade } from '../archive-analysis/index';
import { getRunForActor } from '../reports/index';

type Effects = (actor:Actor,turn:AgentTurn,step:AssistantWrite,guard:(client:PoolClient)=>Promise<void>)=>Promise<Receipt>;
type Lease=AgentTurn&{sessionId:string;userId:string;role:Actor['role'];sourceIds:string[]|null;lease:string;expired:boolean};
export const fields='id,thread_id AS "threadId",question,page_path AS path,plan,receipts,execution,created_at AS "createdAt"';

function state(status:Execution['state'],message:string,step?:AssistantWrite):Execution{
  return {state:status,message,step,updatedAt:new Date().toISOString()};
}
function actionsFor(turn:AgentTurn){
  return writes.filter(w=>turn.plan.tools.includes(w));
}
export async function startSequence(pool:Pool,actor:Actor,turn:AgentTurn,actions:AssistantWrite[]){
  const ordered=actionsFor(turn);
  if(ordered.length<2||ordered.join()!==actions.join()||(!ordered.includes('analyze')&&!turn.plan.studyId)){
    fail(409,'请重新核对执行范围与步骤');
  }
  if(turn.execution?.state==='running'||turn.execution?.state==='completed')return turn;
  const quota=await getEffectiveEntitlements(pool,actor.userId);
  const needed=ordered.filter(step=>step!=='save'&&!turn.receipts[step]).length;
  if(quota.reportsUsed+needed>quota.dailyReports)fail(429,'今日研究额度不足以完成整条流程，可改为分步执行');
  const result=state('running','已确认执行范围，正在准备',ordered.find(step=>!turn.receipts[step]));
  const {rows:[row]}=await pool.query<AgentTurn>(`UPDATE assistant_turn
    SET execution=$3,execution_session_id=$4,execution_role=$5,execution_sources=$6,
        execution_due_at=clock_timestamp(),execution_expires_at=clock_timestamp()+interval '24 hours',execution_lease=NULL
    WHERE id=$1 AND owner_user_id=$2 AND (execution IS NULL OR execution->>'state' IN ('paused','stopped'))
    RETURNING `+fields,[turn.id,actor.userId,result,actor.sessionId,actor.role,actor.allowedSourceIds]);
  if(!row)fail(409,'执行状态已变化，请刷新会话');
  return row;
}

export async function stopSequence(pool:Pool,actor:Actor,id:string){
  const {rows:[row]}=await pool.query<AgentTurn>(`UPDATE assistant_turn
    SET execution=$3,execution_session_id=NULL,execution_role=NULL,execution_sources=NULL,
        execution_due_at=NULL,execution_expires_at=NULL,execution_lease=NULL
    WHERE id=$1 AND owner_user_id=$2 AND execution->>'state' IN ('running','paused') RETURNING `+fields,
    [id,actor.userId,state('stopped','已停止后续步骤。已提交的任务仍可单独查看和取消。')]);
  if(!row)fail(409,'当前没有可停止的步骤');
  return row;
}

async function actorFor(db:Pool|PoolClient,task:Lease,lock=false){
  const actor=await continuingSession(db,task,lock);
  if(actor.role==='viewer'){
    const policy=await loadEffectivePolicyForUser(db,actor.userId);
    const allowed=policy.allowedSourceIds;
    if(allowed!==null)actor.allowedSourceIds=actor.allowedSourceIds?.filter(id=>allowed.includes(id))??allowed;
  }
  if(actor.allowedSourceIds?.length===0)fail(403,'assistant_source_revoked');
  return actor;
}

// Claims are short and replay-safe. Each effect uses its own stable business key.
// The final permission check participates in the same transaction as the write.
export function sequenceRunner(pool:Pool,archive:ArchiveRuntimeFacade,effect:Effects){
  async function claim(){
    const {rows:[row]}=await pool.query<Lease>(`UPDATE assistant_turn SET
        execution_lease=gen_random_uuid(),execution_due_at=clock_timestamp()+interval '2 minutes'
      WHERE id=(SELECT id FROM assistant_turn WHERE execution_due_at<=statement_timestamp()
        ORDER BY execution_due_at LIMIT 1 FOR UPDATE SKIP LOCKED)
      RETURNING `+fields+`,owner_user_id AS "userId", execution_lease AS lease,
        execution_session_id AS "sessionId",execution_role AS role,execution_sources AS "sourceIds",
        execution_expires_at<=statement_timestamp() AS expired`);
    return row;
  }
  async function finish(task:Lease,status:Execution,result:AgentTurn['receipts']={},delay=0) {
    await pool.query(`UPDATE assistant_turn SET execution=$3,receipts=receipts||$4::jsonb,execution_lease=NULL,
      execution_due_at=CASE WHEN $5 THEN clock_timestamp()+$6*interval '1 millisecond' END,
      execution_session_id=CASE WHEN $5 THEN execution_session_id END,
      execution_role=CASE WHEN $5 THEN execution_role END,execution_sources=CASE WHEN $5 THEN execution_sources END,
      execution_expires_at=CASE WHEN $5 THEN execution_expires_at END
      WHERE id=$1 AND execution_lease=$2`,[task.id,task.lease,status,result,status.state==='running',delay]);
  }
  async function advance(task:Lease){
    if(task.expired)fail(401,'assistant_confirmation_expired');
    const actor=await actorFor(pool,task);
    const guard=async(client:PoolClient)=>{
      const fresh=await actorFor(client,task,true);
      if(JSON.stringify(fresh.allowedSourceIds)!==JSON.stringify(actor.allowedSourceIds))fail(403,'assistant_scope_changed');
      const live=await client.query(`SELECT 1 FROM assistant_turn WHERE id=$1 AND owner_user_id=$2
        AND execution_lease=$3 AND execution_expires_at>clock_timestamp() FOR SHARE`,[task.id,actor.userId,task.lease]);
      if(!live.rowCount)fail(409,'assistant_consent_withdrawn');
    };
    for(const step of actionsFor(task)){
      const receipt=task.receipts[step];
      if(!receipt){
        const result=await effect(actor,task,step,guard);
        return finish(task,state('running',step==='save'?'研究已保存':step==='analyze'?'分析已提交':'报告已提交',step),{[step]:result},result.runId?1000:0);
      }
      if(receipt.runId){
        const run=await getRunForActor(pool,actor,receipt.runId,archive);
        if(run.dataAccess!=='available')fail(403,'assistant_scope_changed');
        if(['failed','needs_action','canceled','review','draft'].includes(run.state)){
          return finish(task,state('paused','请先在任务详情中处理未完成的步骤，再继续执行。',step));
        }
        if(!['ready','pure_data_ready'].includes(run.state)){
          return finish(task,state('running',step==='analyze'?'等待研究结果':'等待报告生成',step),{},2400);
        }
      }
    }
    return finish(task,state('completed','已完成所有确认的操作'));
  }
  return async function processBatch(){
    for(let i=0;i<8;i++){
      const task=await claim();
      if(!task)break;
      try{await advance(task);}
      catch(error){
        const status=error instanceof AppError?error.statusCode:500;
        const message=status===401?'登录或执行授权已过期，请登录后重新确认。':
          status===403||status===404?'资料或来源权限已变化，请核对访问范围。':
          status===429?'研究额度不足，请在额度重置后继续。':
          '未能继续。请核对已提交任务的状态，再尝试继续。';
        await finish(task,state('paused',message,task.execution?.step));
      }
    }
  };
}
