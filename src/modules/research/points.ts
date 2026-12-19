import {displayArgument} from './wording'
import type {Pool} from 'pg'
import {fail} from '../../shared/errors'
import type {ExploreEvidenceRequest,ExploreEvidenceResponse} from '../../../packages/contracts/src/explore'
export async function pointEvidence(pool:Pool,owner:string,body:ExploreEvidenceRequest,archive:{available:boolean,sourceId?:string,version?:string}):Promise<ExploreEvidenceResponse>{
 const {studyId,evidenceId,offset=0,limit=20}=body
 const keys=[...new Set([evidenceId,...body.intersectEvidenceIds||[]])]
 const {rows:[row]}=await pool.query(`SELECT r.manifest,r.knowledge->'evidence' windows,r.knowledge->'facts' facts FROM research_artifact r
 JOIN report_explore_study s USING(study_id) WHERE s.study_id=$1 AND s.owner_user_id=$2 AND s.expires_at>now()`,[studyId,owner])
 if(!row)fail(404,'evidence_not_found')
 if(!archive.available||!archive.sourceId||archive.sourceId!==row.manifest.source||archive.version!==row.manifest.version)fail(403,'archive_access_changed')
 const {rows}=await pool.query('SELECT source_keys,fact_keys FROM research_point WHERE study_id=$1 AND evidence_id=ANY($2::text[])',[studyId,keys])
 if(rows.length!==keys.length)fail(404,'evidence_not_found')
 const groups=rows.map(x=>new Set(x.source_keys)),ids=new Set(rows.flatMap(x=>x.fact_keys))
 const selected=row.windows.filter((x:any)=>groups.every(g=>g.has(x.ref)))
 const items=selected.slice(offset,offset+limit).map((x:any)=>{
  const text=x.body||x.title
  const facts=row.facts.filter((f:any)=>f.ref===x.ref&&ids.has(f.id)).map((f:any)=>{
    const end=f.at+Array.from(f.quote).length
    if(Array.from(text).slice(f.at,end).join('')!==f.quote)fail(409,'evidence_span_changed')
    return {id:f.id,raw:f.quote,start:f.at,end,coordinate_space:'focus',mode:f.mode,argument:displayArgument(f),relation:f.relation}
  })
  return {source_id:archive.sourceId,source_type:x.platform||'archive',dataset_id:x.date.slice(0,7),document_id:x.documentId||x.source,thread_id:x.thread,group:x.sub,
   day:x.date,created_utc:null,kind:x.platform==='web'?'article':x.role==='主帖'?'post':'comment',title:x.title,text,focus:text,claim:{facts,context:x.context,offset:x.offset}}
 })
 return {id:evidenceId,state:'ready',total:selected.length,offset,has_more:offset+items.length<selected.length,
  predicate:{unit:'source',threads:new Set(selected.map((x:any)=>x.thread)).size},items}
}
