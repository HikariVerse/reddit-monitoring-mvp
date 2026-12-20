import {atlasCharts} from '../../../packages/contracts/src/atlas-charts'
import {displayArgument} from './wording'
import {review} from './review'
import type {AdaptedAnalysisBundle,ReportSectionData,ReportScopeSummary} from '../reports/types'
type Row=Record<string,any>

export function atlasBundle(a:Row,access:ReportScopeSummary['researchAccess']):AdaptedAnalysisBundle{
 const d=a.knowledge,m=a.manifest,q=d.quality,id=a.study_id
 const scope:ReportScopeSummary={
  id,studyId:id,rootStudyId:id,researchAccess:access,
  sourceKind:m.source==='library'?'pg_content':'archive',
  sourceLabel:m.source==='library'?'已入库资料 · AtlasLab':'Reddit · AtlasLab',
  query:m.question,
  range:{from:m.start+'T00:00:00Z',to:m.end+'T23:59:59Z',activeDays:new Set(d.evidence.map((e:Row)=>e.date)).size},
  dataVersion:m.version,matchedCount:null,matchedUnit:'发言',matchedStatus:'unavailable',
  analyzedCount:q.evidence,analyzedUnit:'发言',
  samplingNote:'检索与多轮语义重排样本。以发言为精读单位，以讨论串为分组计数单位；主支持、反例与旁证分轨核验。',
  engineLabel:'AtlasLab 2.1+',sourceIds:m.source==='library'?[]:[m.source]
 }
 const evidence:AdaptedAnalysisBundle['evidence']=[]
 const byId=new Map<string,Row>(d.facts.map((x:Row)=>[x.id,x]))
 const byRef=new Map<string,Row>(d.evidence.map((x:Row)=>[x.ref,x]))
 const store=(k:string)=>{
  const key='ax_'+k
  if(!evidence.some(x=>x.id===key)){
   const f=byId.get(k)
   if(!f)return key
   const e=byRef.get(f.ref)
   if(!e)return key
   const roleTag=f.relation?.role?`[${f.relation.role}] `:''
   evidence.push({
    id:key,scopeId:id,moduleId:'atlas',title:e.title,excerpt:f.quote,
    sourceLabel:'Atlas · '+(e.platform||'Reddit'),platform:e.platform||'reddit',
    publishedAt:e.date,url:null,documentId:e.documentId||e.source,threadId:e.thread,
    community:e.sub,reason:roleTag+displayArgument(f)
   })
  }
  return key
 }

 const sections=new Map<string,ReportSectionData>()
 function section(key:string,title:string,summary:string,notes:string[]):ReportSectionData{
  const s:ReportSectionData={
   id:key,moduleId:key,title,scopeId:id,description:summary,
   state:q.retained?'ready':'exploratory',stateMessage:'',
   engineSource:scope.engineLabel,unit:'讨论串',denominatorLabel:'当前范围内去重的讨论串',
   sampleCount:q.threads,metrics:[],charts:[],evidenceIds:[],
   method:scope.samplingNote,warnings:notes,
   narrative:{sectionId:key,heading:title,summary,findings:[],limitations:notes,verified:false}
  }
  sections.set(key,s)
  return s
 }

 const checks=review(d,a.consumer)
 const top=section('executive_summary',d.report.headline,d.report.summary,['按讨论串去重，不代表市场总体。',...checks.notes])
 top.metrics.push(
  {id:'atlas_meta_evidence',label:'精读发言',value:q.evidence,formatted:String(q.evidence),unit:'条',denominator:'多轮语义重排入选发言',evidenceIds:[]},
  {id:'atlas_meta_threads',label:'覆盖讨论串',value:q.threads,formatted:String(q.threads),unit:'串',denominator:'含有效事实的去重讨论串',evidenceIds:[]},
  {id:'atlas_meta_retained',label:'主核验事实',value:q.retained,formatted:String(q.retained),unit:'条',denominator:'直接支撑业务判断的原子事实',evidenceIds:[]},
 )
 if((q.counterCount??0)>0){
  top.metrics.push({id:'atlas_meta_counter',label:'核实反例',value:q.counterCount,formatted:String(q.counterCount),unit:'条',denominator:'明确反向/反例记录',evidenceIds:[]})
 }

 // Dynamically group findings by their LLM-induced business `section` so formal reports reflect actual discoveries!
 const groupedFindings=new Map<string,Array<{j:number;f:Row}>>()
 for(const [j,f] of d.report.findings.entries()){
  const secTitle=(f.section||'核心发现').trim()
  const list=groupedFindings.get(secTitle)??[]
  list.push({j,f})
  groupedFindings.set(secTitle,list)
 }

 let secIdx=0
 const attachedCharts=new Set<string>()
 for(const [secTitle,entries] of groupedFindings.entries()){
  secIdx++
  const target=groupedFindings.size<=1?top:section('atlas_theme_'+secIdx,secTitle,`围绕「${secTitle}」整理的 ${entries.length} 项核心判断、反例边界与业务建议。`,[])
  for(const {j,f} of entries){
   const support=f.support.map(store),against=f.against.map(store),metric='atlas_claim_'+j
   const n=checks.findings[j]?.threads??f.threads??support.length
   target.metrics.push({
    id:metric,label:f.title,value:n,formatted:String(n),unit:'串',
    denominator:'支持该判断的去重讨论串',evidenceIds:support,
    population:{...(f.point ?? { studyId: id, evidenceId: metric, total: support.length }),label:f.title,savedEvidenceIds:support},detailOnly:true
   })
   target.evidenceIds.push(...support,...against)
   const bind={scopeIds:[id],metricIds:[metric],evidenceIds:support}
   target.narrative!.findings.push({...bind,title:f.title,text:f.why,kind:q.pending?'hypothesis':'interpretation'})
   if(f.boundary){
    const counter=metric+'_counter'
    if(against.length&&f.againstPoint){
     target.metrics.push({
      id:counter,label:'反例 · '+f.title,value:f.againstPoint.total,formatted:String(f.againstPoint.total),
      unit:'条',denominator:'反向发言',evidenceIds:against,
      population:{...f.againstPoint,label:'反例 · '+f.title,savedEvidenceIds:against},detailOnly:true
     })
    }
    target.narrative!.findings.push({
     ...bind,title:against.length?'反例与边界':'适用边界',text:f.boundary,kind:'observation',
     metricIds:against.length?(f.againstPoint?[counter]:[]):[metric],
     evidenceIds:against.length?against:support
    })
   }
   if(f.action)target.narrative!.findings.push({...bind,title:(q.pending?'核查任务 · ':'业务建议 · ')+secTitle,text:f.action,kind:'recommendation'})
   if(f.test)target.narrative!.findings.push({...bind,title:'验证方案 · '+secTitle,text:f.test,kind:'hypothesis'})

   // Attach the matching dynamic operator chart directly into this thematic section if available!
   if(f.chartKey&&!attachedCharts.has(f.chartKey)&&d.analysis?.[f.chartKey]?.rows?.length){
    const part=d.analysis[f.chartKey]
    const ch=atlasCharts(part,(r)=>{
     const seen=new Set()
     const saved=r.refs.filter((k:string)=>{const ref=byId.get(k)?.ref;if(seen.has(ref))return false;seen.add(ref);return true}).map(store)
     target.evidenceIds.push(...saved)
     return saved
    })
    if(ch.length){
     target.charts.push(...ch)
     attachedCharts.add(f.chartKey)
    }
   }
  }
  target.evidenceIds=[...new Set(target.evidenceIds)]
 }

 // Also highlight concise summary bullet per finding inside executive_summary when thematic sections are split out
 if(groupedFindings.size>1){
  for(const [j,f] of d.report.findings.entries()){
   const support=f.support.map(store)
   top.evidenceIds.push(...support)
   top.narrative!.findings.push({
    scopeIds:[id],metricIds:[],evidenceIds:support,
    title:`${(f.section||'核心发现').trim()} · ${f.title}`,
    text:f.action?`${f.why} 建议：${f.action}`:f.why,
    kind:'interpretation'
   })
  }
  top.evidenceIds=[...new Set(top.evidenceIds)]
 }

 // Remaining operator visualizations become dedicated visual analysis sections
 for(const chart of d.charts){
  if(attachedCharts.has(chart.key))continue
  const part=d.analysis[chart.key]
  if(!part?.rows?.length||(q.pending&&chart.key==='audit'))continue
  const s=section('atlas_'+chart.key,chart.title,part.notes.join(' '),[])
  s.charts=atlasCharts(part,(r)=>{
   const seen=new Set()
   const saved=r.refs.filter((k:string)=>{const ref=byId.get(k)?.ref;if(seen.has(ref))return false;seen.add(ref);return true}).map(store)
   s.evidenceIds.push(...saved)
   return saved
  })
  s.evidenceIds=[...new Set(s.evidenceIds)]
 }

 if(checks.notes.length)section('atlas_review','自动稿复核与核验边界',checks.notes.join(' · '),['未核实的意向、主体和原因不得直接用于总体推断。'])
 if(d.report.next)section('business_actions','下一步验证与行动计划',d.report.next,[])
 return {studyId:id,scopes:[scope],evidence,dataVersion:scope.dataVersion,sectionsById:sections}
}
