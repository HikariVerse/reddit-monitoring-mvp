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
   OR (research_supplement.state='ready' AND NOT EXISTS
    (SELECT 1 FROM report_explore_study WHERE study_id=research_supplement.linked_study AND expires_at>now()))`,[studyId,key])
 if(!result.rowCount)return supplement(d,studyId)
 async function compute(){
   const rt=d.archiveRuntime!
   const library=arg.source==='library'
   const snapshot=library?await rt.loadStudy(actor,studyId):null
   const status=library?{available:true,version:arg.version,sourceId:'library'}:await rt.checkStatus(actor)
   if(!status.available||status.version!==arg.version||status.sourceId!==arg.source)fail(409,'archive_version_changed')
   const study=await rt.runExplore(actor,{query:(entry.knowledge.plan.terms[0]||arg.topic).slice(0,256),
    sourceMode:library?arg.scope.projectId?'project_content':'live_content':'archive',documentIds:snapshot?.request.researchAccess?.onlineDocumentIds,
    platforms:arg.scope.platforms,projectId:arg.scope.projectId,purpose:arg.question.slice(0,240),profile:'fast',includeComments:arg.comments,
    subreddits:arg.communities,limit:Math.min(300,arg.limit),useModelTerms:false,
    from:arg.start+'T00:00:00Z',to:arg.end+'T23:59:59Z'})
   const current=await hydrateActorByUserId(d.pool,actor.userId)
   if(!current)fail(403,'actor_revoked')
   await rt.assertStudyAccess(current,studyId)
   await rt.assertStudyAccess(current,study.studyId)
   await d.pool.query("UPDATE research_supplement SET state='ready',linked_study=$3,updated_at=now() WHERE study_id=$1 AND request_id=$2",[studyId,key,study.studyId])
 }
 void compute().catch(()=>d.pool.query("UPDATE research_supplement SET state='failed',error_code='analysis_unavailable',updated_at=now() WHERE study_id=$1 AND request_id=$2",[studyId,key])).catch(()=>{ /* stale lease is recoverable */ })
 return {state:'running'}
}
