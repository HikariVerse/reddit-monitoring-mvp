import { randomUUID } from 'node:crypto';
import { PassThrough } from 'node:stream';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { Type } from '@sinclair/typebox';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import type { Pool,PoolClient } from 'pg';
import { fields, sequenceRunner, startSequence, stopSequence } from './execution';
import {readPack,rankPassages} from './passages';
import {investigate} from './investigate';
import { Id, ParamsId } from '../../../packages/contracts/src/common';
import type { Actor } from '../../../packages/contracts/src/access';
import {
  assistantPath, pageTarget, parseSuggestion, planTurn,
  type AgentTurn, type AssistantWrite, type Plan, type Receipt, type Suggestion,
} from '../../../packages/contracts/src/assistant';
import { AppError, fail } from '../../shared/errors';
import { transaction } from '../../storage/db';
import type { ArchiveRuntimeFacade } from '../archive-analysis/index';
import { consumeEntitlement, recordAssistantUsage, saveResearchProject, startResearchReport } from '../access/index';
import { readBrief } from '../access/personal-mcp';
import { listProjects } from '../projects/index';
import {
  createPgExploreStudyStore, getRunForActor, listReports, planAssistantActions, readReportLlmConfig,
  startOrReuseReportRun, summarizeExploreEvidence, sharedModelBudget, type ReportLlmConfig, type ReportLlmCredentialResolver,
} from '../reports/index';

type Dependencies = {
  pool:Pool; archive:ArchiveRuntimeFacade; origin:string;
  resolveReportLlm:ReportLlmCredentialResolver;
  refresh:(req:FastifyRequest)=>Promise<Actor>;
};

const read = { auth:{ access:'authenticated',browserOnly:true } } as const;
const write = { auth:{ access:'viewer_write',browserOnly:true } } as const;
const question = Type.String({ minLength:1, maxLength:600, pattern:'\\S' });
const EvidenceInput={
  kind:Type.Union([Type.Literal('study'),Type.Literal('report')]),
  id:Type.String({minLength:1,maxLength:128}),question,
};
const TurnInput = Type.Object({
  id:Id,threadId:Id,question,path:Type.String({maxLength:4096}),useModel:Type.Boolean(),
  previousId:Type.Optional(Id),
}, {additionalProperties:false});
const Action=Type.Union([Type.Literal('analyze'),Type.Literal('save'),Type.Literal('generate')]);
const Confirm = Type.Object({
  action:Action,
  confirmed:Type.Literal(true),
}, {additionalProperties:false});
const Sequence=Type.Object({
  actions:Type.Array(Action,{minItems:2,maxItems:3,uniqueItems:true}),
  confirmed:Type.Literal(true),
},{additionalProperties:false});

async function lookup(pool:Pool, userId:string, turnId:string) {
  const {rows:[row]}=await pool.query<AgentTurn>(
    'SELECT '+fields+' FROM assistant_turn WHERE owner_user_id=$1 AND id=$2',[userId,turnId]);
  return row;
}

async function studyFrom(pool:Pool, actor:Actor, archive:ArchiveRuntimeFacade, turn:AgentTurn) {
  const runId=turn.receipts.analyze?.runId;
  if (!runId) return turn.plan.studyId;
  const run=await getRunForActor(pool,actor,runId,archive);
  if (run.dataAccess!=='available') fail(403,'研究范围已不可用');
  const study=(run.stepProgress as Record<string,unknown>).studyId;
  return run.state==='ready' && typeof study==='string' ? study : undefined;
}

/** Pin which objects a relative request refers to, never the private contents of those objects. */
async function bindTargets(deps:Dependencies,actor:Actor,plan:Plan,prior?:AgentTurn) {
  const {pool,archive}=deps;
  if (plan.tools.includes('analyze')) return;
  const needsObject = plan.tools.some(t=>['brief','evidence','generate','save','compare'].includes(t));
  if (!needsObject) return;
  if (!plan.studyId && !plan.reportIds && plan.projectId) {
    if (!/^[a-f\d-]{36}$/i.test(plan.projectId) || !(await listProjects(pool,actor,plan.projectId)).length) fail(404,'项目不可用');
    plan.studyId=await createPgExploreStudyStore(pool).latestProjectStudyId(plan.projectId,actor.userId)??undefined;
  }
  if (!plan.studyId && !plan.reportIds && !plan.projectId && prior && !plan.tools.includes('reports')) {
    plan.studyId=await studyFrom(pool,actor,archive,prior);
    plan.reportIds=prior.plan.reportIds;
    if(!plan.studyId && prior.receipts.generate?.runId){
      const run=await getRunForActor(pool,actor,prior.receipts.generate.runId,archive);
      if(run.dataAccess==='available'&&run.reportId)plan.reportIds=[run.reportId];
    }
  }
  if ((plan.tools.includes('compare') && plan.reportIds?.length!==2) || (!plan.studyId && !plan.reportIds && plan.tools.includes('reports'))) {
    const reports=await listReports(pool,actor,{limit:6},archive);
    plan.reportIds=Array.from(new Set([...(plan.reportIds??[]),...reports.map(r=>r.id)])).slice(0,plan.tools.includes('compare')?2:1);
  }
}

async function executeWrite(deps:Dependencies,actor:Actor,turn:AgentTurn,action:AssistantWrite,
  guard?:(client:PoolClient)=>Promise<void>):Promise<Receipt>{
  const {pool,archive}=deps;
  if(!turn.plan.tools.includes(action)) fail(409,'此步骤不在当前任务中');
  const current=turn.receipts[action];
  if(current) return current;
  if(action==='analyze'){
    const {topic,platform,days}=turn.plan;
    if (!topic?.trim()) fail(422,'请提供研究关键词');
    const cutoff=new Date(turn.createdAt);
    const run=await startOrReuseReportRun({pool,archiveRuntime:archive},actor,{
      idempotencyKey:'agent-analysis-'+turn.id, template:'commerce', primarySource:'platforms',
      title:topic.slice(0,160)+' · 资料分析', topic, platforms:platform?[platform]:['web','reddit','x'],
      from:days?new Date(cutoff.getTime()-days*86400000).toISOString():undefined,
      to:cutoff.toISOString(), profile:'fast',sampleLimit:500, skipLlm:true, useModelTerms:false,
    },{executionKind:'analysis',onInserted:guard});
    return {runId:run.id};
  }
  const studyId=await studyFrom(pool,actor,archive,turn);
  if(!studyId)fail(409,'尚无可用研究，请先完成分析');
  if(action==='save'){
    const saved=await saveResearchProject(pool,archive,actor,{studyId},guard);
    return {projectId:saved.projectId};
  }
  const run=await startResearchReport(pool,archive,actor,{studyId,requestId:'turn-'+turn.id},guard);
  return {runId:run.runId};
}

export function registerAssistant(app:FastifyInstance,deps:Dependencies){
  const {pool,archive,origin,refresh,resolveReportLlm}=deps;
  const api=app.withTypeProvider<TypeBoxTypeProvider>();
  const inFlight = new Set<string>();
  const processBatch=sequenceRunner(pool,archive,(actor,turn,step,guard)=>executeWrite(deps,actor,turn,step,guard));
  let working:Promise<void>|undefined;
  let timer:NodeJS.Timeout|undefined;
  function kick(){
    if(working)return;
    working=processBatch().catch(()=>app.log.warn('Assistant sequence worker unavailable')).finally(()=>{working=undefined;});
  }
  app.addHook('onListen',async()=>{
    kick();
    timer=setInterval(kick,2500);
    timer.unref();
  });
  app.addHook('onClose',async()=>{clearInterval(timer);await working;});

  // Reserve once per explicit request, immediately before the first provider call.
  // A support-check pass is part of the same operation. Unknown usage stays unknown.
  async function withModel<T>(request:FastifyRequest, operation:string, use:(cfg:ReportLlmConfig)=>Promise<T>,
    before?:()=>Promise<void>):Promise<T>{
    const actor=await refresh(request);
    if(inFlight.has(actor.userId))fail(429,'请等待您的上一条助手请求完成');
    if(inFlight.size>=3)fail(429,'当前助手并发繁忙，请几秒后重试');
    inFlight.add(actor.userId);
    let reserved=false;
    let tokens=0;
    let unknown=false;
    let blocked:unknown;
    try{
      const config=readReportLlmConfig(await resolveReportLlm());
      if(!config.enabled)fail(503,'报告模型尚未启用，可使用标准模式');
      const budget=sharedModelBudget(pool,{purpose:'assistant'});
      config.budget={reserve:async(...args)=>{
        try{return await budget.reserve(...args);}
        catch(e){
          if(e instanceof AppError&&e.statusCode===429)blocked=new AppError(429,'平台模型今日可用额度不足，请使用标准模式');
          throw e;
        }
      }};
      config.beforeRequest=async()=>{
        try{
          await refresh(request);
          await before?.();
          if(!reserved){
            const quota=await consumeEntitlement(pool,actor.userId,'assistant',operation);
            if(quota.duplicate) fail(409,'此请求已提交，请刷新会话，避免重复调用');
            reserved=true;
          }
        }catch(e){blocked=e;throw e;}
      };
      config.onUsage=n=>{if(n===null)unknown=true;else tokens+=n;};
      const result=await use(config);
      if(blocked)throw blocked;
      await refresh(request);
      return result;
    }catch(e){
      if(blocked) throw blocked;
      if(e instanceof AppError) throw e;
      return fail(503,'模型请求未完成，未自动重试。可使用标准模式继续。');
    }finally{
      inFlight.delete(actor.userId);
      if(reserved)await recordAssistantUsage(pool,actor.userId,operation,unknown||!tokens?null:tokens);
    }
  }

  api.get('/v1/assistant/threads',{config:read},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    const {rows}=await pool.query(`
      SELECT t.id,t.updated_at AS "updatedAt",q.question,q.count,q.running FROM assistant_thread t
      JOIN LATERAL (SELECT question,count(*) OVER()::int AS count,
        count(*) FILTER (WHERE execution_due_at IS NOT NULL) OVER()::int AS running FROM assistant_turn
        WHERE thread_id=t.id ORDER BY created_at ASC LIMIT 1) q ON true
      WHERE t.owner_user_id=$1 ORDER BY t.updated_at DESC LIMIT 50`,[request.actor!.userId]);
    return {threads:rows};
  });
  api.get('/v1/assistant/threads/:id',{config:read,schema:{params:ParamsId}},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    const {rows}=await pool.query<AgentTurn>('SELECT '+fields+
      ' FROM assistant_turn WHERE owner_user_id=$1 AND thread_id=$2 ORDER BY created_at DESC LIMIT 50',
      [request.actor!.userId,request.params.id]);
    if(!rows.length)fail(404,'会话不存在或已删除');
    return {turns:rows.reverse()};
  });
  api.delete('/v1/assistant/threads/:id',{config:write,schema:{params:ParamsId}},async request=>{
    const deleted=await pool.query('DELETE FROM assistant_thread WHERE id=$1 AND owner_user_id=$2',[request.params.id,request.actor!.userId]);
    if(!deleted.rowCount)fail(404,'会话不存在或已删除');
    return {deleted:true};
  });
  api.post('/v1/assistant/turns',{config:write,schema:{body:TurnInput}},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    const actor=request.actor!;
    const {id,threadId,previousId,useModel}=request.body;
    const path=assistantPath(request.body.path);
    const prompt=request.body.question.trim();
    const existing=await lookup(pool,actor.userId,id);
    if(existing){
      if(existing.threadId!==threadId||existing.path!==path||existing.question!==prompt)fail(409,'消息编号冲突');
      return {turn:existing};
    }
    const prior=previousId?await lookup(pool,actor.userId,previousId):undefined;
    if(previousId && prior?.threadId!==threadId) fail(404,'上一条消息已不可用');
    const page=pageTarget(path);
    let suggestion:Suggestion|undefined;
    if(useModel){
      const raw=await withModel(request,'plan:'+id,cfg=>planAssistantActions({
        question:prompt,page:page.route.startsWith('/reports/')?'/reports':page.route,
        hasStudy:Boolean(page.studyId||prior?.plan.studyId),hasReport:Boolean(page.reportId||page.reportPair||prior?.plan.reportIds?.length),
      },cfg));
      suggestion=parseSuggestion(raw)??undefined;
      if(!suggestion)fail(502,'无法核验模型返回的步骤。请用标准模式重试。');
    }
    const plan=planTurn(prompt,path,suggestion,!!prior &&
      Boolean(prior.plan.studyId||prior.plan.reportIds?.length||prior.receipts.analyze?.runId||prior.receipts.generate?.runId));
    await bindTargets(deps,actor,plan,prior);
    const turn=await transaction(pool,async client=>{
      if(!previousId) await client.query('INSERT INTO assistant_thread(id,owner_user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',[threadId,actor.userId]);
      const thread=await client.query('UPDATE assistant_thread SET updated_at=now() WHERE id=$1 AND owner_user_id=$2',[threadId,actor.userId]);
      if(!thread.rowCount) fail(404,'会话不可用');
      const result=await client.query<AgentTurn>(`INSERT INTO assistant_turn(id,thread_id,owner_user_id,question,page_path,plan)
        VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING `+fields,[id,threadId,actor.userId,prompt,path,plan]);
      if(!result.rowCount)fail(409,'消息已提交，请重新读取会话');
      return result.rows[0];
    });
    return {turn};
  });
  api.post('/v1/assistant/turns/:id/confirm',{config:write,schema:{params:ParamsId,body:Confirm}},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    const actor=await refresh(request);
    const turn=await lookup(pool,actor.userId,request.params.id);
    if(!turn)fail(404,'消息已不可用');
    if(turn.execution?.state==='running')fail(409,'已在连续执行中，请先停止后续步骤');
    const {action}=request.body;
    const result=await executeWrite(deps,actor,turn,action);
    const {rows:[updated]}=await pool.query<AgentTurn>(
      "UPDATE assistant_turn SET receipts=receipts || $3::jsonb WHERE id=$1 AND owner_user_id=$2 RETURNING "+fields,
      [turn.id,actor.userId,{[action]:result}]);
    if(!updated)fail(409,'会话已删除，请在研究或报告中核对执行结果');
    return {turn:updated};
  });
  api.post('/v1/assistant/turns/:id/execute',{config:write,schema:{params:ParamsId,body:Sequence}},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    const actor=await refresh(request);
    const turn=await lookup(pool,actor.userId,request.params.id);
    if(!turn)fail(404,'消息已不可用');
    const updated=await startSequence(pool,actor,turn,request.body.actions);
    kick();
    return {turn:updated};
  });
  api.post('/v1/assistant/turns/:id/stop',{config:write,schema:{params:ParamsId}},async request=>{
    return {turn:await stopSequence(pool,await refresh(request),request.params.id)};
  });
  api.post('/v1/assistant/passages',{
    config:{...write,rateLimit:{max:20,timeWindow:'1 minute'}},
    schema:{body:Type.Object(EvidenceInput,{additionalProperties:false})},
  },async(request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    const pack=await readPack(deps,await refresh(request),request.body,request.body.question);
    const direct=rankPassages(pack.passages,request.body.question,'relevant',6);
    const extra=rankPassages(pack.passages,request.body.question,'alternative',3,new Set(direct.map(p=>p.number)));
    return {samples:direct,more:extra,catalog:pack.passages.length,sampled:pack.sampled};
  });
  api.post('/v1/assistant/investigate',{
    config:{...write,rateLimit:{max:4,timeWindow:'1 minute'}},
    schema:{body:Type.Object({...EvidenceInput,operationId:Id,confirmed:Type.Literal(true)},{additionalProperties:false})},
  },async(request,reply)=>{
    const {question,operationId}=request.body;
    const load=async()=>readPack(deps,await refresh(request),request.body,question);
    const pack=await load();
    const check=async()=>{if((await load()).fingerprint!==pack.fingerprint)fail(409,'资料已更新，请重新读取。');};
    const controller=new AbortController();
    const stream=new PassThrough();
    const emit=(event:unknown)=>{if(!stream.destroyed)stream.write(JSON.stringify(event)+'\n');};
    reply.header('Cache-Control','private, no-store, no-transform').header('X-Accel-Buffering','no')
      .type('application/x-ndjson; charset=utf-8');
    const stop=()=>controller.abort();
    reply.raw.once('close',stop);
    stream.once('close',stop);
    emit({stage:'catalog',count:pack.passages.length});
    // Progress is intentionally ephemeral. Re-read the selected private object before
    // every outbound request and before revealing any text, including on a retry.
    void (async()=>{
      try{
        const result=await withModel(request,'investigate:'+operationId,
          cfg=>investigate(pack,question,{...cfg,signal:controller.signal},emit),check);
        emit({stage:'check'});
        await check();
        emit({stage:'complete',result});
      }catch(error){
        const message=error instanceof AppError&&[409,422,429,502,503].includes(error.statusCode)?error.message:
          error instanceof AppError&&[401,403,404].includes(error.statusCode)?'登录或资料访问权限已变化，请重新读取。':
          '解读未完成，请检查模型与资料可用性。';
        emit({stage:'error',message});
      }finally{
        reply.raw.off('close',stop);
        stream.end();
      }
    })();
    return reply.send(stream);
  });
  api.post('/v1/assistant/interpret',{
    config:{...write,rateLimit:{max:5,timeWindow:'1 minute'}},
    schema:{body:Type.Object({
      ...EvidenceInput,operationId:Type.Optional(Id),
    },{additionalProperties:false})},
  },async(request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    const {kind,id,question,operationId}=request.body;
    const load=async()=>readBrief(pool,archive,await refresh(request),origin,kind,id);
    const brief=await load();
    const samples=brief.text.split('\n').slice(2).map(line=>line.replace(/https?:\/\/\S+/g,'').trim())
      .filter(line=>line.length>=10).slice(0,24).map((line,i)=>({number:i+1,text:line.slice(0,480)}));
    if(!samples.length)fail(422,'可用于解读的材料不足');
    const check=async()=>{if((await load()).text!==brief.text)fail(409,'资料已变更，请重新读取');};
    const result=await withModel(request,'interpret:'+(operationId||randomUUID()),cfg=>
      summarizeExploreEvidence({language:'zh',topic:brief.title,purpose:question,samples},cfg),check);
    if(!result?.points.length)fail(503,'未获得可核查的解读，请查看原始简报');
    await check();
    return {points:result.points,samples:samples.filter(s=>result.points.some(p=>p.sources.includes(s.number)))};
  });
}
