import {atlasCharts} from '../../../packages/contracts/src/atlas-charts'
import {displayArgument} from './wording'
import {review} from './review'
import type {AdaptedAnalysisBundle,ReportSectionData,ReportScopeSummary} from '../reports/types'
type Row=Record<string,any>
export function atlasBundle(a:Row,access:ReportScopeSummary['researchAccess']):AdaptedAnalysisBundle{
 const d=a.knowledge,m=a.manifest,q=d.quality,id=a.study_id
 const scope:ReportScopeSummary={id,studyId:id,rootStudyId:id,researchAccess:access,sourceKind:m.source==='library'?'pg_content':'archive',sourceLabel:m.source==='library'?'已入库资料 · AtlasLab':'Reddit · AtlasLab',
  query:m.question,range:{from:m.start+'T00:00:00Z',to:m.end+'T23:59:59Z',activeDays:new Set(d.evidence.map((e:Row)=>e.date)).size},
  dataVersion:m.version,matchedCount:null,matchedUnit:'发言',matchedStatus:'unavailable',analyzedCount:q.evidence,analyzedUnit:'发言',
  samplingNote:'检索与语义重排样本。以发言为精读单位，以讨论串为分组计数单位。',engineLabel:'AtlasLab 2.1',sourceIds:m.source==='library'?[]:[m.source]}
 const evidence:AdaptedAnalysisBundle['evidence']=[]
 const byId=new Map<string,Row>(d.facts.map((x:Row)=>[x.id,x]))
 const byRef=new Map<string,Row>(d.evidence.map((x:Row)=>[x.ref,x]))
 const store=(k:string)=>{
  const key='ax_'+k
  if(!evidence.some(x=>x.id===key)){
   const f=byId.get(k)!,e=byRef.get(f.ref)!
   evidence.push({id:key,scopeId:id,moduleId:'atlas',title:e.title,excerpt:f.quote,sourceLabel:'Atlas · '+(e.platform||'Reddit'),platform:e.platform||'reddit',
    publishedAt:e.date,url:null,documentId:e.documentId||e.source,threadId:e.thread,community:e.sub,reason:displayArgument(f)})
  }
  return key
 }
 const sections=new Map<string,ReportSectionData>()
 function section(key:string,title:string,summary:string,notes:string[]):ReportSectionData{
   const s:ReportSectionData={id:key,moduleId:key,title,scopeId:id,description:summary,state:q.retained?'ready':'exploratory',stateMessage:'',
    engineSource:scope.engineLabel,unit:'讨论串',denominatorLabel:'当前范围内去重的讨论串',sampleCount:q.threads,metrics:[],charts:[],evidenceIds:[],
    method:scope.samplingNote,warnings:notes,narrative:{sectionId:key,heading:title,summary,findings:[],limitations:notes,verified:false}}
   sections.set(key,s)
   return s
 }
 const checks=review(d,a.consumer)
 const top=section('executive_summary',d.report.headline,d.report.summary,['按讨论串去重，不代表市场总体。',...checks.notes])
 for(const [j,f] of d.report.findings.entries()){
   const support=f.support.map(store),against=f.against.map(store),metric='atlas_claim_'+j
   const n=checks.findings[j].threads
   top.metrics.push({id:metric,label:f.title,value:n,formatted:String(n),unit:'串',denominator:'支持该判断的去重讨论串',evidenceIds:support,population:{...f.point,label:f.title,savedEvidenceIds:support},detailOnly:true})
   top.evidenceIds.push(...support,...against)
   const bind={scopeIds:[id],metricIds:[metric],evidenceIds:support}
   top.narrative!.findings.push({...bind,title:f.title,text:f.why,kind:q.pending?'hypothesis':'interpretation'})
   if(f.boundary){
     const counter=metric+'_counter'
     if(against.length&&f.againstPoint)top.metrics.push({id:counter,label:'反例 · '+f.title,value:f.againstPoint.total,formatted:String(f.againstPoint.total),unit:'条',denominator:'反向发言',evidenceIds:against,population:{...f.againstPoint,label:'反例 · '+f.title,savedEvidenceIds:against},detailOnly:true})
     top.narrative!.findings.push({...bind,title:against.length?'反例与边界':'适用边界',text:f.boundary,kind:'observation',metricIds:against.length?(f.againstPoint?[counter]:[]):[metric],evidenceIds:against.length?against:support})
   }
   if(f.action)top.narrative!.findings.push({...bind,title:(q.pending?'核查任务 · ':'业务建议 · ')+f.section,text:f.action,kind:'recommendation'})
   if(f.test)top.narrative!.findings.push({...bind,title:'验证方案 · '+f.section,text:f.test,kind:'hypothesis'})
 }
 top.evidenceIds=[...new Set(top.evidenceIds)]
 for(const chart of d.charts){
   const part=d.analysis[chart.key]
   if(!part.rows.length||q.pending&&chart.key==='audit')continue
   const s=section('atlas_'+chart.key,chart.title,part.notes.join(' '),[])
   s.charts=atlasCharts(part,(r)=>{
     const seen=new Set()
     const saved=r.refs.filter((k:string)=>{const ref=byId.get(k)?.ref;if(seen.has(ref))return false;seen.add(ref);return true}).map(store)
     s.evidenceIds.push(...saved)
     return saved
   })
   s.evidenceIds=[...new Set(s.evidenceIds)]
 }
 if(checks.notes.length) section('atlas_review','自动稿复核',checks.notes.join(' · '),['未核实的意向、主体和原因不得直接用于决策。'])
 if(d.report.next)section('business_actions','下一步验证',d.report.next,[])
 return {studyId:id,scopes:[scope],evidence,dataVersion:scope.dataVersion,sectionsById:sections}
}
