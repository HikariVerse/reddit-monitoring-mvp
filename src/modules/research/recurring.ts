import type {Actor} from '../../../packages/contracts/src/access'
import type {ReportOrchestratorDeps} from '../reports/orchestrator'
import {fail} from '../../shared/errors'
import {catalog} from './catalog'
import {readArtifact,prepare} from './service'

// Watermarks are taken from committed study snapshots. Failed attempts cannot advance them.
export async function nextWindow(deps:ReportOrchestratorDeps,actor:Actor,scheduleId:string,studyId:string):Promise<Record<string,any>|null>{
 if(process.env.ATLAS_SCHEDULE!=='1'||process.env.ATLAS_WRITE!=='1')fail(403,'research_read_only')
 const root=await readArtifact(deps,actor,studyId)
 const {rows:[last]}=await deps.pool.query(`SELECT a.study_id FROM research_artifact a
   JOIN report_run r ON r.id=a.origin_run_id
   WHERE r.schedule_id=$1 AND r.owner_user_id=$2 AND r.state='ready'
   AND a.manifest->>'monitorRoot'=$3 ORDER BY a.created_at DESC LIMIT 1`,[scheduleId,actor.userId,studyId])
 const base=last?await readArtifact(deps,actor,last.study_id):root
 const current=await catalog()
 const p=base.manifest
 if(p.version!==current.version||root.manifest.version!==current.version)fail(409,'archive_version_changed')
 const finalMonth=current.months.at(-1)!
 const end=new Date(Date.parse(finalMonth+'-01')+32*86400000).toISOString().slice(0,7)+'-01T00:00:00Z'
 if(Date.parse(p.end)+86400000>=Date.parse(end))return null
 const intent=await prepare(deps,actor,{strategy:'extend',baseStudyId:base.study_id,depth:p.depth,
  question:p.question,topic:p.topic,template:p.template,scope:{...p.scope,fromUtc:p.start+'T00:00:00Z',toExclusiveUtc:end},
  excludeTerms:p.excludeTerms,aliases:p.aliases,objective:'analysis',modelPolicy:'off',maxTokens:0})
 if(intent.version!==p.version)fail(409,'archive_version_changed')
 return {...intent,monitorRoot:studyId}
}
