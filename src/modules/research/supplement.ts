import {randomUUID} from 'node:crypto'
import type {Actor} from '../../../packages/contracts/src/access'
import type {ReportOrchestratorDeps as Deps} from '../reports/orchestrator'
import {hydrateActorByUserId} from '../reports/report-actor'
import {fail} from '../../shared/errors'
import {readArtifact} from './service'

export async function supplement(d:Deps, studyId:string) {
 const {rows:[row]}=await d.pool.query(`SELECT
    CASE WHEN a.state='running' AND a.updated_at < now()-interval '8 minutes' THEN 'failed'
      WHEN a.state='ready' AND b.study_id IS NULL THEN 'expired' ELSE a.state END AS state,
    (b.response_json#>>'{sourceProfile,sourceLabel}'='精读样本统计') AS paired,
    b.study_id AS "studyId", a.updated_at AS "updatedAt", a.error_code AS error,
    (b.response_json#>>'{sourceProfile,analyzedDocuments}')::integer AS documents
    FROM research_supplement a LEFT JOIN report_explore_study b
    ON a.linked_study=b.study_id AND b.expires_at>now() WHERE a.study_id=$1`,[studyId])
 return row??{state:'idle'}
}

export async function startSupplement(d:Deps,actor:Actor,studyId:string){
 if(process.env.ATLAS_WRITE!=='1')fail(403,'research_read_only')
 const entry=await readArtifact(d,actor,studyId)
 const arg=entry.manifest
 const key=randomUUID()
 const result=await d.pool.query(`INSERT INTO research_supplement(study_id,state,request_id)
   VALUES($1,'running',$2) ON CONFLICT(study_id) DO UPDATE SET
   request_id=$2,state='running',error_code=NULL,updated_at=now(),linked_study=NULL
   WHERE research_supplement.state='failed'
   OR (research_supplement.state='running' AND research_supplement.updated_at < now()-interval '8 minutes')
   OR (research_supplement.state='ready' AND EXISTS
    (SELECT 1 FROM report_explore_study WHERE study_id=research_supplement.linked_study
      AND data_version LIKE 'atlas-windows:%' AND data_version NOT LIKE 'atlas-windows:v3:%'))
   OR (research_supplement.state='ready' AND NOT EXISTS
    (SELECT 1 FROM report_explore_study WHERE study_id=research_supplement.linked_study AND expires_at>now()))`,[studyId,key])
 if(!result.rowCount)return supplement(d,studyId)
 async function compute(){
   const rt=d.archiveRuntime!
   const library=arg.source==='library'
   const snapshot=await rt.loadStudy(actor,studyId)
   const access=snapshot.request.researchAccess
   if(!rt.runWindowStats||!access)fail(409,'study_input_snapshot_unavailable')
   const docs=entry.knowledge.evidence.map((e:Record<string,any>)=>({
     source_id:library?'pg:'+e.platform:arg.source,source_type:e.platform||'reddit',dataset_id:arg.version,
     document_id:e.documentId||e.source,thread_id:e.thread,parent_id:e.parent||'',author_key:'',
     group:e.sub,kind:e.platform==='web'?'article':e.role==='主帖'?'post':'comment',created_day:e.date,created_utc:e.timestamp??null,observed_at:null,
     title:e.title||'',text:e.body||e.title,url:'',language:'',engagement_channels:{}
   }))
   if(!docs.length)fail(422,'study_no_material')
   const study=await rt.runWindowStats(actor,{query:(entry.knowledge.plan.terms[0]||arg.topic).slice(0,256),
    sourceMode:library?arg.scope.projectId?'project_content':'live_content':'archive',refresh:true,
    platforms:arg.scope?.platforms,projectId:arg.scope?.projectId,purpose:arg.question.slice(0,240),profile:'fast',includeComments:arg.comments,
    subreddits:arg.communities,limit:Math.max(25,docs.length),useModelTerms:false,
    from:arg.start+'T00:00:00Z',to:new Date(Date.parse(arg.end)+86400000).toISOString()},
    {docs,rawCount:docs.length,isSampled:true,sampleCap:arg.limit,dataVersion:'atlas-windows:v3:'+studyId},access)
   const current=await hydrateActorByUserId(d.pool,actor.userId)
   if(!current)fail(403,'actor_revoked')
   await rt.assertStudyAccess(current,studyId)
   await rt.assertStudyAccess(current,study.studyId)
   await d.pool.query("UPDATE research_supplement SET state='ready',linked_study=$3,updated_at=now() WHERE study_id=$1 AND request_id=$2",[studyId,key,study.studyId])
 }
 void compute().catch(e=>{
   console.warn('paired_stats_failed',e.code??e.name,String(e.stack).split('\n').find(line=>line.trimStart().startsWith('at ')))
   return d.pool.query("UPDATE research_supplement SET state='failed',error_code='analysis_unavailable',updated_at=now() WHERE study_id=$1 AND request_id=$2",[studyId,key])}).catch(()=>{ /* stale lease is recoverable */ })
 return {state:'running'}
}
