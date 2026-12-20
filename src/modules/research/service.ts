import {libraryScope} from './library'
import {displayArgument} from './wording'
import {getEffectiveEntitlements} from '../access/subscriptions'
import {checkAccess,researchUsage} from '../access/research-limits'
import {catalog} from './catalog'
import {startSupplement,supplement} from './supplement'
import type {ExploreAnalyzeResponse} from '../../../packages/contracts/src/explore'
import {review,windows,readingCopy} from './review'
import {createHmac,randomUUID} from 'node:crypto'
import {Type as T} from '@sinclair/typebox'
import type {FastifyInstance} from 'fastify'
import type {TypeBoxTypeProvider} from '@fastify/type-provider-typebox'
import type {Actor} from '../../../packages/contracts/src/access'
import {researchFilters,researchIntent,submitResearch,limits,operatorNames,type ResearchIntent} from '../../../packages/contracts/src/research-engine'
import {startOrReuseReportRun,type ReportOrchestratorDeps as Deps} from '../reports/orchestrator'
import {hydrateActorByUserId} from '../reports/report-actor'
import {transaction} from '../../storage/db'
import {AppError,fail} from '../../shared/errors'
import {inferIntent} from './intent'
import {compute,hash,paidAllowed,modelReady,modelReadyAsync,budgetLimit} from './worker'
type Row=Record<string,any>
const enabled=()=>process.env.ATLAS_ENABLED==='1'
async function source(d:Deps,a:Actor){
 if(!enabled()||!d.archiveRuntime)fail(404,'research_unavailable')
 const sourceId=process.env.ARCHIVE_ANALYSIS_SOURCE_ID?.toLowerCase()
 if(!sourceId)fail(503,'archive_unconfigured')
 await d.archiveRuntime.reverifyResearchAccess(a,{archiveSourceId:sourceId,onlineDocumentIds:[]})
 return sourceId
}
async function status(d:Deps,a:Actor){
 const sourceId=await source(d,a)
 return {sourceId,...await catalog()}
}
export async function readArtifact(d:Deps,a:Actor,id:string){
 if(!enabled()||!d.archiveRuntime)fail(404,'research_unavailable')
 await d.archiveRuntime.assertStudyAccess(a,id)
 const {rows:[r]}=await d.pool.query(`SELECT r.*,s.data_version,s.request_json#>>'{researchAccess,archiveSourceId}' AS grant_id FROM research_artifact r JOIN report_explore_study s USING(study_id)
 WHERE s.owner_user_id=$1 AND s.study_id=$2 AND s.expires_at>now()`,[a.userId,id])
 if(!r)fail(404,'research_not_found')
 const sourceId=r.manifest.source==='library'?'library':await source(d,a)
 if((sourceId!=='library'&&r.grant_id!==sourceId)||sourceId!==r.manifest.source||(!r.manifest.r4Study&&r.data_version!==r.manifest.version))fail(409,'archive_version_changed')
 const checks=review(r.knowledge,r.consumer)
 if(r.disposition==='approved'&&!checks.canApprove)r.disposition='partial'
 r.knowledge.report=readingCopy(r.knowledge,checks)
 return r
}
export async function prepare(d:Deps,a:Actor,i:ResearchIntent):Promise<Row>{
 if((i.strategy==='fresh')===!!i.baseStudyId||i.strategy==='reuse'&&i.modelPolicy!=='off')fail(422,'invalid_strategy')
 if(process.env.ATLAS_WRITE!=='1')fail(403,'research_read_only')
 if(i.modelPolicy==='off'&&i.maxTokens||i.modelPolicy==='approved'&&!i.maxTokens)fail(422,'token_limit_required')
 if(i.modelPolicy==='approved'&&i.strategy!=='fresh')fail(403,'research_not_approved')
 const base = i.baseStudyId?await readArtifact(d,a,i.baseStudyId):null
 if(i.strategy==='reuse'&&base&&i.question.trim()!==base.manifest.question)fail(409,'reuse_question_changed')
 if(i.strategy==='reuse'&&base)return {...base.manifest,strategy:'reuse',baseStudyId:i.baseStudyId,objective:i.objective,modelPolicy:'off',maxTokens:0,maxMicroCny:0,template:i.template||base.manifest.template}
 const lib=i.scope.sourceMode==='library'
 if(!enabled()||!d.archiveRuntime)fail(404,'research_unavailable')
 if(!lib&&(i.scope.documentIds||i.scope.platforms||i.scope.projectId))fail(422,'invalid_archive_scope')
 if(i.strategy==='extend'&&(lib||base?.manifest.source==='library'))fail(422,'资料库更新请创建新研究')
 const {terms,intent,template,anchors,strictHint,recommendedOperators,strategySummary}=inferIntent(i.question.trim(),i.topic,i.aliases)
 if(lib&&!terms.length&&!i.scope.documentIds)fail(422,'请输入已入库资料的对象词或勾选材料')
 const entitlements=await getEffectiveEntitlements(d.pool,a.userId)
 checkAccess(entitlements,i)
 const frame=lib?await libraryScope(d.pool,a,i,terms):null
 const s=frame??await status(d,a)
 const start=i.scope.fromUtc||(frame?.start??s.months.slice().sort()[0]+'-01')+'T00:00:00Z'
 const end=i.scope.toExclusiveUtc||(frame?new Date(Date.parse(frame.end!)+86400000).toISOString():new Date(Date.parse(s.months.slice().sort().at(-1)+'-01T00:00:00Z')+32*86400000).toISOString().slice(0,7)+'-01T00:00:00Z')
 if(!(Date.parse(end)>Date.parse(start))||Date.parse(start)%86400000||Date.parse(end)%86400000)fail(422,'whole_utc_days_required')
 const q=i.question.trim()
 if(q.length<2)fail(422,'invalid_question')
 if(!lib&&i.strategy==='fresh'&&i.modelPolicy==='off'&&!terms.some(t=>/[a-z]/i.test(t)))fail(422,'本地索引需要英文对象词，请补充别名或选择智能研究自动规划')
 const defaultStudyBudget=Math.min(budgetLimit(),entitlements.studyCents*10000,i.depth==='deep'?10000000:3000000)
 const maxMicroCny=i.modelPolicy==='approved'?Math.min(i.maxMicroCny??defaultStudyBudget,entitlements.studyCents*10000):0
 const arg={...i,...(frame?{inventory:frame.summary}:{}),terms,anchors,intent,strictHint,recommendedOperators,strategySummary,template:i.template||template,maxMicroCny,
   topic:(i.topic?.trim()||terms.join(' / ')||q).slice(0,256),question:q,version:s.version,source:s.sourceId,
   start:new Date(start).toISOString().slice(0,10),end:new Date(Date.parse(end)-1).toISOString().slice(0,10),
   comments:i.scope.includeComments,communities:lib?[]:i.scope.communities||[],limit:limits[i.depth][1]}
 if(!lib&&i.strategy!=='reuse'&&(!s.months.includes(arg.start.slice(0,7))||!s.months.includes(arg.end.slice(0,7))))fail(422,'outside_archive')
 checkAccess(entitlements,arg)
 if(i.modelPolicy==='approved'&&!paidAllowed(arg))fail(403,'research_not_approved')
 if(i.modelPolicy==='approved'&&maxMicroCny>budgetLimit())fail(429,'research_allowance')
 if(base&&i.strategy==='extend'&&base.manifest.version!==s.version)fail(409,'archive_version_changed')
 if(base&&i.strategy==='extend'&&(hash(arg.excludeTerms||[])!==hash(base.manifest.excludeTerms||[])||hash(arg.aliases||[])!==hash(base.manifest.aliases||[])))fail(409,'extend_scope_changed')
 if(base&&i.strategy==='extend'&&(arg.start!==base.manifest.start||arg.end<=base.manifest.end||arg.end.slice(0,7)>s.months.slice().sort().at(-1)!))fail(409,'请选择现有归档中更晚的结束日期')
 if(base&&i.strategy==='extend'&&(arg.topic!==base.manifest.topic||arg.depth!==base.manifest.depth||arg.question!==base.manifest.question||arg.comments!==base.manifest.comments||hash(arg.communities)!==hash(base.manifest.communities)))fail(409,'extend_scope_changed')
 return arg
}
function seal(a:Actor,p:Row,until:number){
 return until+'.'+createHmac('sha256',process.env.SESSION_SECRET!).update(JSON.stringify([a.userId,p,until])).digest('hex')
}
const valid=(f:Row)=>!f.duplicateOf&&(!f.exclude||f.admission==='counter'||f.admission==='contextual')
export function findingPoints(id:string,doc:Row){
 const index=new Map(doc.facts.filter(valid).map((f:Row)=>[f.id,f.thread]))
 return doc.report.findings.map((f:Row)=>{
  const refs=[...new Set(f.support)] as string[]
  const n=new Set(refs.map(k=>index.get(k)).filter(Boolean)).size
  return {n,refs}
 })
}
export async function registerPoints(db:Pick<Deps['pool'],'query'>,id:string,doc:Row,parts:Row){
 const facts=new Map<string,Row>(doc.facts.filter((f:Row)=>!f.duplicateOf).map((f:Row)=>[f.id,f]))
 const points:Row[]=[]
 for(const part of Object.values(parts)){
  const digest=hash(part.filters)
  for(const row of [...part.rows,...(part.pairs||[])]){
   const ids:string[]=[...new Set<string>(row.refs)]
   const block=ids.map(k=>facts.get(k)!)
   const sources=[...new Set(block.map(f=>f.ref))]
   if(!ids.length||new Set(block.map(f=>f.thread)).size!==row.n)throw Error('point_alignment')
   const cell=hash({...row,point:undefined})
   const key='ax_'+hash([id,part.operator,digest,cell]).slice(0,32)
   row.point={studyId:id,evidenceId:key,total:sources.length,factCount:ids.length}
   points.push({key,cell,op:part.operator,digest,n:row.n,sources,ids})
  }
 }
 await db.query(`INSERT INTO research_point(study_id,evidence_id,operator,cell_key,filter_digest,thread_count,source_keys,fact_keys)
 SELECT $1,p.key,p.op,p.cell,p.digest,p.n,p.sources,p.ids FROM jsonb_to_recordset($2::jsonb)
 AS p(key text,op text,cell text,digest text,n int,sources text[],ids text[]) ON CONFLICT DO NOTHING`,[id,JSON.stringify(points)])
}
export async function executeResearch(d:Deps,actor:Actor,id:string,arg:Row,progress:(p:number,m:string)=>Promise<void>){
 const {pool}=d
 const lib=arg.source==='library'
 const library=lib&&arg.strategy!=='reuse'?await libraryScope(pool,actor,arg as ResearchIntent,arg.terms):undefined
 const verify=async()=>{
  const a=await hydrateActorByUserId(pool,actor.userId)
  if(process.env.ATLAS_WRITE!=='1')fail(403,'research_read_only')
  if(!a||a.role!==actor.role)fail(403,'actor_revoked')
  if(!enabled()||!d.archiveRuntime)fail(404,'research_unavailable')
  if(library){
   await d.archiveRuntime.reverifyResearchAccess(a,{onlineDocumentIds:library.ids})
   if(arg.scope.projectId)await (await import('../projects/index.js')).resolveProjectScope(pool,a,arg.scope.projectId)
  }
  const s=lib?{sourceId:'library',version:library?.version??arg.version}:arg.strategy==='reuse'?{sourceId:await source(d,a),version:arg.version}:await status(d,a)
  if(s.version!==arg.version||s.sourceId!==arg.source)fail(409,'archive_version_changed')
  const run=(await pool.query('SELECT cancel_requested,state FROM report_run WHERE id=$1 AND owner_user_id=$2',[id,a.userId])).rows[0]
  if(!run||run.cancel_requested||run.state==='canceled')fail(409,'research_canceled')
  if(arg.monitorRoot&&process.env.ATLAS_SCHEDULE!=='1')fail(403,'research_schedule_disabled')
  checkAccess(await getEffectiveEntitlements(pool,a.userId),arg)
 }
 await verify()
 const previous=(await pool.query('SELECT study_id from research_artifact where origin_run_id=$1',[id])).rows[0]
 if(previous)return readArtifact(d,actor,previous.study_id)
 const parent=arg.baseStudyId?await readArtifact(d,actor,arg.baseStudyId):null
 if(arg.strategy==='reuse')return parent
 await progress(1,'核对来源与资料范围')
 const saved=(await pool.query("SELECT payload FROM research_step WHERE run_id=$1 AND step_key='assembled' AND input_digest=$2",[id,hash(arg)])).rows[0]
 const doc=saved?.payload??await compute(d,id,{intent:arg,base:parent?.knowledge,library},verify,progress)
 await verify()
 if(!saved)await pool.query("INSERT INTO research_step(run_id,step_key,state,input_digest,payload) VALUES($1,'assembled','succeeded',$2,$3) ON CONFLICT DO NOTHING",[id,hash(arg),doc])
 await verify()
 await progress(96,'保存研究、原话与证据索引')
 const {rows:[loss]}=await pool.query("SELECT count(*) batches,coalesce(sum(cardinality(sent_keys)),0) fragments FROM research_step WHERE run_id=$1 AND state='rejected'",[id])
 if(+loss.batches>0){
   doc.disposition='partial'
   doc.quality.warnings.push('已隔离 '+loss.batches+' 批格式无效的返回，涉及 '+loss.fragments+' 条材料，结论不覆盖这些批次。')
   doc.quality.quarantine=loss
 }
 const check=review(doc)
 if(!check.canApprove){
   doc.quality.warnings=check.notes
   doc.disposition='partial'
 }
 const sid='atlas_'+randomUUID()
 const from=arg.start+'T00:00:00Z',to=arg.end+'T23:59:59Z'
 const query=(doc.plan.terms[0]||arg.topic).slice(0,256)
 if(library){
   const lookup=new Map(library.rows.map(row=>[row.id,row]))
   for(const e of doc.evidence){
    const row=lookup.get(e.source)
    if(!row)fail(409,'research_document_mismatch')
    Object.assign(e,{platform:row.platform,documentId:row.documentId})
   }
 }
 const sourceMode=library?arg.scope.projectId?'project_content':'live_content':'archive'
 const request={query,sourceMode,projectId:arg.scope.projectId,platforms:arg.scope.platforms,documentIds:library?.ids,purpose:arg.question,includeComments:arg.comments,
   subreddits:arg.communities,limit:arg.limit,useModelTerms:false,from,to,
   researchAccess:library?{onlineDocumentIds:library.ids}:{archiveSourceId:arg.source,onlineDocumentIds:[]}}
 const n=doc.quality.evidence
 const response:ExploreAnalyzeResponse={
   studyId:sid,dataVersion:arg.version,query,generatedAt:new Date().toISOString(),
   elapsedMs:Math.round(doc.metrics.elapsed*1000),panels:[],guidedNextSteps:[],
   retrieval:{purpose:arg.question,archiveQuery:query,onlineTerms:[],coreTerms:doc.plan.terms,
      warnings:doc.quality.warnings,method:'atlas'},
   sourceProfile:{sourceMode,sourceLabel:lib?'已入库资料 · Atlas':'Reddit · Atlas',engine:'atlas',engineLabel:'AtlasLab',
     potionModelReady:false,rawDocuments:n,analyzedDocuments:n,sampleCap:arg.limit,isSampled:true,
     timeRange:{from,to,activeDays:new Set(doc.evidence.map((w:Row)=>w.date)).size},
     platformBreakdown:library?library.summary.map(({platform})=>{
       const documents=doc.evidence.filter((e:Row)=>e.platform===platform).length
       return {platform,documents,sharePct:n?100*documents/n:0}
     }):[{platform:'reddit',documents:n,sharePct:n?100:0}],impactNotes:doc.quality.warnings}}

 await verify()
 await transaction(pool,async c=>{
  const current=(await c.query('SELECT cancel_requested FROM report_run WHERE id=$1 FOR UPDATE',[id])).rows[0]
  if(current.cancel_requested)fail(409,'research_canceled')
  const duplicate=await c.query('SELECT 1 FROM research_artifact WHERE origin_run_id=$1',[id])
  if(duplicate.rowCount)return
  await c.query(`INSERT INTO report_explore_study(study_id,owner_user_id,source_mode,scope_hash,data_version,request_json,response_json,expires_at,project_id)
    VALUES ($1,$2,$7,$3,$4,$5,$6,'infinity',$8)`,[sid,actor.userId,hash(['atlas',arg]),arg.version,request,response,sourceMode,arg.scope.projectId??null])

  for(const chart of doc.charts)delete chart.data
  await c.query(`INSERT INTO research_artifact(study_id,origin_run_id,parent_study_id,schema_version,engine_version,acl_digest,input_digest,result_digest,disposition,manifest,knowledge)
    VALUES($1,$2,$3,'1','atlas-2.1',$4,$5,$6,$7,$8,$9)`,[sid,id,arg.baseStudyId,hash([actor.userId,arg.source]),hash(arg),hash(doc),doc.disposition,arg,doc])
  const proof=findingPoints(sid,doc)
  const makePoint=(refs:string[])=>({refs,n:new Set(refs.map(k=>byId.get(k)!.thread)).size})
  const byId=new Map<string,Row>(doc.facts.filter((f:Row)=>!f.duplicateOf).map((f:Row)=>[f.id,f]))
  const counter:Row[]=doc.report.findings.map((f:Row)=>makePoint(f.against))
  doc.relations=['支持','旁证','反向','待核'].map(role=>({role,...makePoint([...byId.values()].filter(f=>f.relation?.role===role).map(f=>f.id))})).filter(r=>r.n)
  await registerPoints(c,sid,doc,{...doc.analysis,finding:{operator:'finding',rows:proof,filters:{}},
   against:{operator:'against',rows:counter.filter(r=>r.n),filters:{}},relation:{operator:'relation',rows:doc.relations,filters:{}}})
  doc.report.findings.forEach((f:Row,j:number)=>{if(counter[j].point)f.againstPoint=counter[j].point})
  doc.report.findings.forEach((f:Row,j:number)=>{f.point=proof[j].point})
  await c.query("UPDATE research_step SET payload=NULL WHERE run_id=$1 AND state='succeeded'",[id])
  await c.query('UPDATE research_artifact SET knowledge=$2,result_digest=$3 WHERE study_id=$1',[sid,doc,hash(doc)])
 })
 const committed=await pool.query('SELECT study_id FROM research_artifact WHERE origin_run_id=$1',[id])
 return readArtifact(d,actor,committed.rows[0].study_id)
}
export function registerResearch(app:FastifyInstance,d:Deps){
 const api=app.withTypeProvider<TypeBoxTypeProvider>()
 const read={auth:{access:'authenticated',browserOnly:true}} as const
 const write={auth:{access:'viewer_write',browserOnly:true}} as const
 const params=T.Object({id:T.String({maxLength:128})})
 api.get('/v1/research/studies/:id/delivery-preview',{config:read,schema:{params}},async r=>{
   const x=await readArtifact(d,r.actor!,r.params.id)
   const checks=review(x.knowledge,x.consumer)
   return {transport:'disabled',delivered:false,subject:x.manifest.question,body:x.knowledge.report.summary,
     reasons:['自动稿仅限站内复核',...checks.notes],studyId:x.study_id}
 })
 api.post('/v1/research/materials',{config:read,schema:{body:researchIntent}},async r=>{
  const input=r.body
  if(!enabled()||input.scope.sourceMode!=='library')fail(422,'invalid_source')
  checkAccess(await getEffectiveEntitlements(d.pool,r.actor!.userId),input)
  const terms=inferIntent(input.question,input.topic,input.aliases).terms
  const frame=await libraryScope(d.pool,r.actor!,input,terms,true)
  return {items:frame.rows.map(row=>({id:row.documentId,date:row.date,platform:row.platform,title:row.title||row.text.slice(0,96)}))}
 })
 api.post('/v1/research/plans',{config:read,schema:{body:researchIntent}},async r=>{
  const p=await prepare(d,r.actor!,r.body),until=Date.now()+600000
  return {plan:p,limits:limits[p.depth as keyof typeof limits],expiresAt:until,planToken:seal(r.actor!,p,until)}
 })
 api.post('/v1/research/runs',{config:write,schema:{body:submitResearch}},async(r,res)=>{
  const actor=r.actor!,p=await prepare(d,actor,r.body.intent)
  const until=Number(r.body.planToken.split('.')[0])
  if(!Number.isSafeInteger(until)||until<Date.now()||seal(actor,p,until)!==r.body.planToken)fail(409,'plan_changed')
  const k=r.headers['idempotency-key']
  if(typeof k!=='string'||!/^[a-zA-Z0-9_-]{4,110}$/.test(k))fail(400,'idempotency_required')
  let resolvedProjectId=p.scope?.projectId
  if(!resolvedProjectId&&p.baseStudyId){
   const {rows:[savedStudy]}=await d.pool.query<{project_id:string|null}>('SELECT project_id FROM report_explore_study WHERE study_id=$1 AND owner_user_id=$2',[p.baseStudyId,actor.userId])
   if(savedStudy?.project_id)resolvedProjectId=savedStudy.project_id
  }
  const run=await startOrReuseReportRun(d,actor,{title:p.question.slice(0,100),topic:p.topic,question:p.question,
    template:p.template||'commerce',primarySource:p.source==='library'?'pg_content':'archive',projectId:resolvedProjectId,idempotencyKey:'atlas_'+(p.modelPolicy==='approved'?hash(r.body.planToken):k),skipLlm:true,useModelTerms:false},
    {executionKind:p.objective,atlas:p})
  return res.code(202).send({runId:run.id,state:run.state,pollUrl:'/v1/reports/runs/'+run.id})
 })
 api.get('/v1/research/studies',{config:read},async r=>{
   if(!enabled()||!d.archiveRuntime)fail(404,'research_unavailable')
   const a=r.actor!,sourceId=await source(d,a).catch(()=>null)
   const current=sourceId?await catalog().catch(()=>null):null
   const {rows}=await d.pool.query(`SELECT (s.project_id IS NOT NULL OR x.manifest->>'source'='library') AS linked,x.study_id as id,x.manifest->>'question' as question,x.disposition,x.created_at,x.origin_run_id as run,d.id as report
   FROM research_artifact x JOIN report_explore_study s USING(study_id) LEFT JOIN LATERAL (SELECT id FROM report_document WHERE owner_user_id=$1 AND deleted_at IS NULL
     AND provenance_json->>'atlasStudyId'=x.study_id ORDER BY created_at DESC LIMIT 1) d ON true
   WHERE s.owner_user_id=$1 AND s.expires_at>now() AND (x.manifest->>'source'='library' OR (x.manifest->>'source'=$2 AND s.request_json#>>'{researchAccess,archiveSourceId}'=$2)) ORDER BY x.created_at DESC LIMIT 50`,[a.userId,sourceId])
   const recent=await d.pool.query(`SELECT s.study_id AS id,COALESCE(NULLIF(s.request_json->>'purpose',''),s.request_json->>'query') AS question,
   'data' AS disposition,s.created_at FROM report_explore_study s
   WHERE s.owner_user_id=$1 AND s.expires_at>now() AND s.study_id NOT LIKE 'atlas_%' AND s.data_version NOT LIKE 'atlas-windows:%'
   AND NOT EXISTS (SELECT 1 FROM research_supplement a WHERE a.linked_study=s.study_id)
   ORDER BY s.created_at DESC LIMIT 12`,[a.userId])
   const items=[]
   for(const item of recent.rows){
     if(!item.question)continue
     try{await d.archiveRuntime!.assertStudyAccess(a,item.id);items.push(item)}
     catch(err){if(!(err instanceof AppError&&[403,404].includes(err.statusCode)))throw err}
   }
   for(const {linked,...item} of rows){
     // The source grant is shared. Linked studies also depend on live project visibility.
     if(linked)try{await d.archiveRuntime!.assertStudyAccess(a,item.id)}
     catch(err){if(err instanceof AppError&&[403,404].includes(err.statusCode))continue;throw err}
     items.push({...item,linked})
   }
   const plan=await getEffectiveEntitlements(d.pool,a.userId)
   const usage=await researchUsage(d.pool,a.userId)
   const {dailySmart,dailyDeep,studyCents,monthCents,parallelStudies,studyWindows,multiSource,tier}=plan
   const modelLimit=Math.min(budgetLimit(),15000000,studyCents*10000,Math.max(0,monthCents*10000-usage.spent))
   const providerReady=await modelReadyAsync(d)
   items.sort((x,y)=>+y.created_at - +x.created_at)
   return {items,rights:{dailySmart,dailyDeep,studyCents,monthCents,parallelStudies,studyWindows,multiSource,tier,usage},providerAvailable:providerReady,canWrite:process.env.ATLAS_WRITE==='1',modelEnabled:providerReady&&dailySmart>usage.smart&&modelLimit>=100000,modelLimit,canSchedule:process.env.ATLAS_SCHEDULE==='1',months:current?.months??[],archiveAvailable:!!current}
 })
 api.post('/v1/research/studies/:id/project',{config:write,schema:{params}},async r=>{
   if(process.env.ATLAS_WRITE!=='1')fail(403,'research_read_only')
   const x=await readArtifact(d,r.actor!,r.params.id)
   const {saveResearchProject}=await import('../access/research-actions.js')
   return saveResearchProject(d.pool,d.archiveRuntime!,r.actor!,{studyId:x.study_id,name:x.manifest.question.slice(0,80)})
 })
 api.post('/v1/research/studies/:id/basic',{config:write,schema:{params}},async r=>startSupplement(d,r.actor!,r.params.id))
 api.get('/v1/research/studies/:id/basic',{config:read,schema:{params}},async r=>{
  await readArtifact(d,r.actor!,r.params.id)
  return supplement(d,r.params.id)
 })
 api.get('/v1/research/studies/:id',{config:read,schema:{params}},async r=>{
   const x=await readArtifact(d,r.actor!,r.params.id),doc=x.knowledge
   const {rows:[usage]}=await d.pool.query('SELECT count(*) calls,sum(tokens) tokens,sum(micro_cny) micro_cny FROM research_step WHERE run_id=$1 AND usage_id IS NOT NULL',[x.origin_run_id])
   const requested=(r.query as Row)?.fields
   const select:Record<string,string>={brief:'quality,plan,report,review',panels:'analysis,charts',report:'report',knowledge:'manifest,quality',evidence:'coverage'}
   const fields=new Set(String(requested??x.manifest.outputs?.map((k:string)=>select[k]).join(',')??'').split(',').filter(Boolean))
   const result:Row={relations:doc.relations||[],basic:await supplement(d,x.study_id),review:review(doc,x.consumer),id:x.study_id,parent:x.parent_study_id,manifest:x.manifest,disposition:x.disposition,plan:doc.plan,quality:doc.quality,coverage:doc.coverage,report:doc.report,analysis:doc.analysis,charts:doc.charts,usage}
   return fields.size?Object.fromEntries(Object.entries(result).filter(([k])=>k==='id'||fields.has(k))):result
 })
 api.get('/v1/research/studies/:id/windows',{config:read,schema:{params,querystring:T.Object({text:T.Optional(T.String({maxLength:120})),month:T.Optional(T.String({pattern:'^[0-9]{4}-[0-9]{2}$'})),offset:T.Optional(T.Integer({minimum:0}))},{additionalProperties:false})}},async r=>{
   const x=await readArtifact(d,r.actor!,r.params.id)
   return windows(x.knowledge,r.query.text||'',r.query.offset||0,r.query.month)
 })
 api.get('/v1/research/studies/:id/knowledge',{config:read,schema:{params,querystring:T.Object({text:T.Optional(T.String({maxLength:120})),offset:T.Optional(T.Integer({minimum:0})),fact:T.Optional(T.String({maxLength:50}))})}},async r=>{
   const x=await readArtifact(d,r.actor!,r.params.id),q=r.query,n=q.offset||0
   const a=x.knowledge.facts.filter((f:Row)=>valid(f)&&(!q.fact||f.id===q.fact)&&(!q.text||JSON.stringify(f).toLowerCase().includes(q.text.toLowerCase())))
   return {total:a.length,items:a.slice(n,n+40).map((f:Row)=>({fact:{...f,argument:displayArgument(f)},window:x.knowledge.evidence.find((e:Row)=>e.ref===f.ref)}))}
 })
 api.post('/v1/research/studies/:id/analysis/:op',{config:read,schema:{params:T.Object({...params.properties,op:T.String()}),body:T.Object({filters:T.Optional(researchFilters)},{additionalProperties:false})}},async r=>{
  const a=r.actor!,{id,op}=r.params
  if(!operatorNames.some(x=>x===op))fail(404,'unknown_operator')
  const x=await readArtifact(d,a,id)
  const filters=r.body.filters||{}
  if(filters.start&&filters.end&&filters.start>filters.end)fail(422,'filter_range_invalid')
  const cached=x.knowledge.analysis[op]
  const hasActiveFilter=Object.entries(filters).some(([k,v])=>{
   if(k==='min_threads')return typeof v==='number'&&v>1
   if(Array.isArray(v))return v.length>0
   return Boolean(v)
  })
  if(cached&&!hasActiveFilter){
   return {...cached,chart:x.knowledge.charts.find((c:Row)=>c.key===op)?.type}
  }
  const result=await compute(d,'',{operation:op,intent:x.manifest,base:{plan:x.knowledge.plan,facts:x.knowledge.facts},filters:r.body.filters},async()=>{},async()=>{})
  await readArtifact(d,a,id)
  await registerPoints(d.pool,id,x.knowledge,result.analysis)
  return {...result.analysis[op],chart:result.charts[0]?.type}
 })
}
