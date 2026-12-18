import {review} from './review'
import type {AdaptedAnalysisBundle,ReportSectionData,ReportScopeSummary} from '../reports/types'
type Row=Record<string,any>
export function atlasBundle(a:Row,access:ReportScopeSummary['researchAccess']):AdaptedAnalysisBundle{
 const d=a.knowledge,m=a.manifest,q=d.quality,id=a.study_id
 const scope:ReportScopeSummary={id,studyId:id,rootStudyId:id,researchAccess:access,sourceKind:'archive',sourceLabel:'Reddit · AtlasLab',
  query:m.question,range:{from:m.start+'T00:00:00Z',to:m.end+'T23:59:59Z',activeDays:new Set(d.evidence.map((e:Row)=>e.date)).size},
  dataVersion:m.version,matchedCount:null,matchedUnit:'发言',matchedStatus:'unavailable',analyzedCount:q.evidence,analyzedUnit:'发言',
  samplingNote:'检索与语义重排样本。以发言为精读单位，以讨论串为分组计数单位。',engineLabel:'AtlasLab 2.1',sourceIds:[m.source]}
 const evidence:AdaptedAnalysisBundle['evidence']=[]
 const byId=new Map<string,Row>(d.facts.map((x:Row)=>[x.id,x]))
 const byRef=new Map<string,Row>(d.evidence.map((x:Row)=>[x.ref,x]))
 const store=(k:string)=>{
  const key='ax_'+k
  if(!evidence.some(x=>x.id===key)){
   const f=byId.get(k)!,e=byRef.get(f.ref)!
   evidence.push({id:key,scopeId:id,moduleId:'atlas',title:e.title,excerpt:f.quote,sourceLabel:'Atlas · Reddit',platform:'reddit',
    publishedAt:e.date,url:null,documentId:e.source,threadId:e.thread,community:e.sub,reason:f.argument})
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
 for(const f of d.report.findings){
   const ids=[...f.support,...f.against].map(store)
   top.evidenceIds.push(...ids)
   top.narrative!.findings.push({title:f.title,text:[f.why,f.boundary,f.action,f.test].filter(Boolean).join(' '),kind:'interpretation',scopeIds:[id],metricIds:[],evidenceIds:ids})
 }
 for(const chart of d.charts){
   const part=d.analysis[chart.key],rows:Row[]=part.rows.slice(0,10)
   if(!rows.length)continue
   const s=section('atlas_'+chart.key,chart.title,part.notes.join(' '),[])
   const labels=rows.map(r=>[r.object,r.scene,r.theme,r.trigger,r.action,r.outcome,r.left,r.right,r.kind,r.bucket,r.mode].filter(Boolean).join(' · '))
   const points=rows.map((r,j)=>{
    const seen=new Set()
    const savedEvidenceIds=r.refs.filter((k:string)=>{const ref=byId.get(k)?.ref;if(seen.has(ref))return false;seen.add(ref);return true}).slice(0,3).map(store)
    s.evidenceIds.push(...savedEvidenceIds)
    return {...r.point,label:labels[j],savedEvidenceIds}
   })
   s.charts.push({id:s.id,title:s.title,kind:'horizontal_bar',unit:'讨论串',denominator:s.denominatorLabel,xLabels:labels,series:[{name:'讨论串',data:rows.map(r=>r.n),pointEvidence:points}],pointEvidence:points})
   s.charts.push({id:s.id+'_detail',title:'口径与原声',kind:'table',unit:'讨论串',denominator:s.denominatorLabel,xLabels:[],series:[],pointEvidence:points,
     table:{columns:['条件','讨论串','组内分母','发言','已行动','支持','质疑'],rows:rows.map((r,j)=>[labels[j],r.n,r.base??part.denominator,r.point.total,r.acted,r.pro,r.con])}})
   s.evidenceIds=[...new Set(s.evidenceIds)]
 }
 if(checks.notes.length) section('atlas_review','自动稿复核',checks.notes.join('。'),['未核实的意向、主体和原因不得直接用于决策。'])
 if(d.report.next)section('business_actions','下一步验证',d.report.next,[])
 return {studyId:id,scopes:[scope],evidence,dataVersion:scope.dataVersion,sectionsById:sections}
}
