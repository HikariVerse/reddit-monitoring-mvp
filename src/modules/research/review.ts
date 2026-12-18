type Row=Record<string,any>
const good=(r:Row)=>!r.exclude&&!r.duplicateOf
// Keep independent R4 samples and Atlas denominators separate.
export function review(doc:Row,consumer?:Row) {
 const accepted=new Map<string,Row>(doc.facts.filter(good).map((f:Row)=>[f.id,f]))
 const notes=new Set<string>(doc.quality.warnings)
 const actions:Row[]=[]
 for(const f of accepted.values()){
   if(f.mode!=='已行动')continue
   const evidence=doc.evidence.find((e:Row)=>e.ref===f.ref)
   const own=evidence.body||evidence.title
   if(!f.step||!/\b(i|me|my|we|us|our|mine)\b/i.test(own)||/\b(if|might|would|plan to|going to|never|haven't|store clerk|seller|agent)\b/i.test(f.quote))
     actions.push({id:f.id,reason:'动作主语、时态或是否已经完成需要核对'})
 }
 if(actions.length)notes.add('部分动作需要核对主语或时态')
 const findings=doc.report.findings.map((f:Row)=>{
   const rows=f.support.map((id:string)=>accepted.get(id))
   const threads=new Set(rows.map((r:Row)=>r.thread)).size
   const numbers=[...new Set<string>((f.title+' '+f.why).match(/\d+(?:\.\d+)?\s*(?:%|人|例|串|条|倍|次)/g)||[])]
   const unsupported=numbers.filter(k=>!(k===threads+'串'||rows.some((r:Row)=>r.quote.includes(k))))
   if(unsupported.length)notes.add('部分数字缺少对应的计量记录')
   return {threads,quotes:rows.length,opposing:f.against.length,unsupported}
 })
 if(/导致|主因|显著|必然|普遍|大部分|大多数|主要|最常见|市场份额|市占率|%/.test([doc.report.headline,doc.report.summary,...doc.report.findings.map((f:Row)=>f.title+f.why)].join(' ')))notes.add('含总括、比较或归因用语，需检查样本是否支持')
 const independent=consumer?{posts:consumer.posts,comments:consumer.comments,task:consumer.task,
  conflicts:consumer.examples.filter((e:Row)=>e.check==='conflict').length,
  signals:consumer.examples.filter((e:Row)=>e.check==='conflict'||e.check==='uncertain').map((e:Row)=>({day:e.day,topic:e.topic,kind:e.kind,status:e.check,product:e.product})).slice(0,8)}:null
 if(independent?.conflicts)notes.add('独立检索样本存在冲突信号，需回查来源')
 return {actions,findings,notes:[...notes],independent}
}
export function windows(doc:Row,text:string,offset:number,month?:string){
 const q=text.trim().toLowerCase()
 const accepted=new Set(doc.facts.filter(good).map((x:Row)=>x.ref))
 const selected=doc.evidence.filter((e:Row)=>(!month||e.date.startsWith(month))&&(e.body||e.title).toLowerCase().includes(q))
 return {total:selected.length,threads:new Set(selected.map((r:Row)=>r.thread)).size,offset,
  items:selected.slice(offset,offset+8).map((e:Row)=>({title:e.title,group:e.sub,day:e.date,text:e.body||e.title,role:e.role,
    inherited:e.round===0,indexed:accepted.has(e.ref)}))}
}
