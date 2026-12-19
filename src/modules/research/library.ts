import type {Pool} from 'pg'
import {createHash} from 'node:crypto'
import type {Actor} from '../../../packages/contracts/src/access'
import {limits,type ResearchIntent} from '../../../packages/contracts/src/research-engine'
import {loadAuthorizedPgDocuments} from '../archive-analysis/index'
import {fail} from '../../shared/errors'

const digest=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
export async function libraryScope(pool:Pool,actor:Actor,input:ResearchIntent,terms:string[],preview=false){
 const {scope,excludeTerms=[]}=input
 const {platforms=['reddit','web','x'],projectId,documentIds}=scope
 const selected=new Set(documentIds?.map(id=>id.toLowerCase()))
 const cap=preview?30:limits[input.depth][0]
 const groups=await Promise.all(platforms.map(async platform=>{
  const result=await loadAuthorizedPgDocuments(pool,actor,{
    query:'',sourceMode:projectId?'project_content':'live_content',platforms:[platform],projectId,documentIds,
    limit:cap,from:scope.fromUtc,to:scope.toExclusiveUtc,
    subreddits:platform==='reddit'?scope.communities:undefined
  },documentIds?undefined:terms)
  const rows=result.docs.flatMap(d=>{
    const comment=['comment','reply'].includes(d.kind)
    if(comment&&!scope.includeComments||excludeTerms.some(k=>d.text.toLowerCase().includes(k.toLowerCase())))return []
    if(d.created_utc===null)return []
    const date=new Date(d.created_utc*1000).toISOString().slice(0,10)
    const id=digest([platform,d.document_id])
    // A root post and a reply use the same platform-scoped external thread key.
    const thread=digest([platform,d.thread_id===d.document_id?d.source_document_id||d.document_id:d.thread_id])
    const text=d.title&&d.text.startsWith(d.title)?d.text.slice(d.title.length).trim():d.text
    return [{id,thread,platform,date,timestamp:d.created_utc,documentId:d.document_id,title:d.title.slice(0,250),text:text.slice(0,5000),
       sub:platform+' · '+d.group,comments:[],role:platform==='web'?'网页报道':comment?'评论':'主帖',score:d.engagement_channels.score||0}]
  })
  return {platform,rows,limited:result.isSampled}
 }))
 const rows=groups.flatMap(g=>g.rows)
 if(selected.size&&rows.length!==selected.size)fail(403,'所选材料不在当前权限、日期或来源范围内，请重新选择')
 if(!rows.length&&!preview)fail(422,'没有匹配的已入库材料，请调整对象词、日期或平台')
 const days=rows.map(r=>r.date).sort()
 const summary=groups.map(g=>({platform:g.platform,count:g.rows.length,limited:g.limited}))
 return {groups,rows,summary,version:digest(groups),sourceId:'library',months:[...new Set(days.map(s=>s.slice(0,7)))],
   start:days[0],end:days.at(-1),ids:rows.map(r=>r.documentId)}
}
