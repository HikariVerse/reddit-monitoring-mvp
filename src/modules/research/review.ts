import {conflictingIntent} from './wording'
import {factLabels,words} from '../assistant/passages'
type Row=Record<string,any>
const good=(r:Row)=>!r.duplicateOf&&(!r.exclude||r.admission==='counter'||r.admission==='contextual')
// Keep independent R4 samples and Atlas denominators separate.
export function review(doc:Row,consumer?:Row) {
 const accepted=new Map<string,Row>(doc.facts.filter(good).map((f:Row)=>[f.id,f]))
 const notes=new Set<string>(doc.quality.warnings)
 const actions:Row[]=[]
 const uncertain=new Set<string>()
 for(const f of accepted.values()){
   if(conflictingIntent(f)){
     const reason='意向与完成表述不一致，仅按意向核对'
     notes.add(reason)
     actions.push({id:f.id,reason})
     uncertain.add(f.id)
   }
   if(f.mode!=='已行动')continue
   const evidence=doc.evidence.find((e:Row)=>e.ref===f.ref)
   const own=evidence.body||evidence.title
   const verb=(f.relation?.action||f.quote||'').match(/\b(?:cancel(?:l?ed)?|return(?:ed)?|refund(?:ed)?|sold|unsubscribed from|dropped|replaced|stopped using)\s+(?:my |our |the )?([^.,;!?]+)/i)
   const target=verb?.[1].split(/\b(?:and|but|then|because|for|with|to|after|before|instead)\b/i)[0].trim()
   const labels=[f.object,f.entity].join(' ').toLowerCase().match(/[a-z0-9]{3,}/g)
   if(target&&labels&&!labels.some(k=>target.toLowerCase().match(/[a-z0-9]{3,}/g)?.includes(k))){
     const reason='动作原文指向「'+target.slice(0,55)+'」，无法确认是「'+f.object+'」，不据此统计已行动人数'
     uncertain.add(f.id)
     actions.push({id:f.id,reason})
     notes.add(reason)
   }else if(!f.step||!/\b(i|me|my|we|us|our|mine)\b/i.test(own)||/\b(if|might|would|plan to|going to|never|haven't|store clerk|seller|agent)\b/i.test(f.relation?.action||f.quote))
     actions.push({id:f.id,reason:'动作主语、时态或是否已经完成需要核对'})
 }
 if(actions.length>uncertain.size)notes.add('部分动作需要核对主语或时态')
 const findings=doc.report.findings.map((f:Row)=>{
   const rows=f.support.map((id:string)=>accepted.get(id)).filter(Boolean)
   const threads=new Set(rows.map((r:Row)=>r.thread)).size
   const numbers=[...new Set<string>(([f.title,f.why,f.action,f.test,f.boundary].join(' ')).match(/\d+(?:\.\d+)?\s*(?:%|人|例|串|条|倍|次)/g)||[])]
   const unsupported=numbers.filter(k=>!(k===threads+'串'||rows.some((r:Row)=>r.quote.includes(k))))
   if(unsupported.length)notes.add('部分数字缺少对应的计量记录')
   return {threads,quotes:new Set(rows.map((r:Row)=>r.ref)).size,opposing:f.against.length,unsupported}
 })
 if(/市占率|市场份额|绝大多数用户|必然导致|总体占比/.test([doc.report.headline,doc.report.summary,...doc.report.findings.map((f:Row)=>f.title+f.why)].join(' ')))notes.add('含总体外推或强因果用语，需检查样本是否支持')
 const summary=[doc.report.headline,doc.report.summary,doc.report.next].join(' ')
 const warnings=[...findings.flatMap((f:Row)=>f.unsupported)]
 const quoted=new Set(doc.report.findings.flatMap((f:Row)=>f.support))
 const supporting=[...accepted.values()].filter(x=>quoted.has(x.id))
 const sources=new Set(supporting.map(x=>x.ref)).size
 const threads=new Set(supporting.map(x=>x.thread)).size
 for(const k of summary.match(/(?:\d+(?:\.\d+)?|[一二三四五六七八九十两]+)\s*(?:个)?(?:用户|人|位|例|串|条|倍|次|%)/g)||[]){
  if(k!==threads+'串'&&k!==sources+'条'&&!/^\d+\s*条$/.test(k))warnings.push(k)
 }
 const text=[summary,...doc.report.findings.map((f:Row)=>[f.title,f.why,f.boundary,f.action,f.test].join(' '))].join(' ')
 if(warnings.length)notes.add('标题或内容含无法追溯的数量，按发言和讨论串核对，无法推断人数')
 if(/市占率|市场份额|绝大多数用户|必然导致|显著增长/.test(text))notes.add('需要独立验证因果或总体推断')
 if(/优于|高于|低于|胜过|领先|远超|多于|少于|更容易/.test(summary)&&
   !doc.analysis?.compare?.pairs?.some((p:Row)=>p.n>0))notes.add('缺少同条件比较，不能排序')
 const independent=consumer?{posts:consumer.posts,comments:consumer.comments,task:consumer.task,
  conflicts:consumer.examples.filter((e:Row)=>e.check==='conflict').length,
  signals:consumer.examples.filter((e:Row)=>e.check==='conflict'||e.check==='uncertain').map((e:Row)=>({day:e.day,topic:e.topic,kind:e.kind,status:e.check,product:e.product})).slice(0,8)}:null
 if(independent?.conflicts)notes.add('独立检索样本存在冲突信号，需回查来源')
 return {uncertain:[...uncertain],actions,findings,notes:[...notes],independent,canApprove:!notes.size&&findings.length>0,unsupported:warnings}
}
// Preserve historical snapshots. Suppress unsupported quantities in the reading copy only.
export function readingCopy(doc:Row,checks:ReturnType<typeof review>){
 const facts=new Map<string,Row>(doc.facts.map((x:Row)=>[x.id,x]))
 const prefixes=new Set(doc.facts.map((x:Row)=>x.id.slice(0,8)))
 const prose=(text:string)=>text?.replace(/[a-f0-9]{8}(?![a-f0-9])/g,k=>prefixes.has(k)?'一则发言':k)
 const touched=(keys:string[])=>keys.some(k=>checks.uncertain.includes(k))
 const findings=doc.report.findings.map((f:Row)=>{
   const affected=touched(f.support)
   const witnesses=f.support.map((k:string)=>facts.get(k)!).filter((r:Row)=>!checks.uncertain.includes(r.id)&&r.mode!=='待核')
   const direct=witnesses.slice(0,4).map((r:Row)=>r.mode+' · '+r.argument).join('。')
   return {...f,title:prose(f.title),why:affected?(direct||'证据不足，暂不判断。'):prose(f.why),
    boundary:affected||touched(f.against)?'部分材料存在动作归属或完成状态争议。请核对原话，暂不统计相关行动数量。':prose(f.boundary),
    action:prose(f.action),test:prose(f.test)}
 })
 const disputed=doc.report.findings.some((f:Row)=>touched(f.support)||touched(f.against))
 return {...doc.report,headline:prose(doc.report.headline),next:prose(doc.report.next),findings,
  summary:disputed?'行动对象或完成状态待核。以下仅列出可回查的记录，不据此统计人数或推断比例。':prose(doc.report.summary)}
}
export function windows(doc:Row,text:string,offset:number,month?:string){
 const q=text.trim().toLowerCase()
 const accepted=new Set(doc.facts.filter(good).map((x:Row)=>x.ref))
 const tokens=words(q)
 const labels=factLabels(doc.facts)
 const selected=doc.evidence.map((e:Row,index:number)=>{
  const body=[e.title,e.context,e.body].join(' ').toLowerCase()
  const exact=body.includes(q)
  const hits=tokens.filter(k=>body.includes(k)||labels.get(e.ref)?.includes(k))
  return {...e,index,score:exact?100:hits.length,hits}
 }).filter((e:Row)=>(!month||e.date.startsWith(month))&&e.score>0).sort((a:Row,b:Row)=>b.score-a.score)
 return {total:selected.length,threads:new Set(selected.map((r:Row)=>r.thread)).size,offset,
  items:selected.slice(offset,offset+8).map((e:Row)=>({index:e.index,hits:e.hits,title:e.title,group:e.sub,platform:e.platform,day:e.date,text:e.body||e.title,role:e.role,
    inherited:e.round===0,indexed:accepted.has(e.ref)}))}
}
