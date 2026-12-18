const fs=require('fs'),assert=require('node:assert/strict')
module.exports=async function({call,root,origin,cookie,base}){
 const request=call;call=async(...args)=>{for(let i=0;;i++){try{return await request(...args)}catch(e){if(i>=2||!e.message.includes(' 429 '))throw e;await new Promise(resolve=>setTimeout(resolve,5000))}}}
 const receipt={},write=()=>fs.writeFileSync(base+'channels.json',JSON.stringify(receipt,null,2))
 const take=n=>JSON.parse(fs.readFileSync(base+'frozen-v1-'+n+'.json'))
 const d=take(2).result,id=d.id,study='/research/studies/'+id
 const check=async(name,fn)=>{try{receipt[name]=await fn();console.log('PASS',name)}catch(e){console.log('FAIL',name,e.message.slice(0,160));receipt[name]={error:e.message.slice(0,160)}}write()}
 const point=Object.values(d.analysis).flatMap(p=>p.rows)[0].point
 const ev={studyId:id,evidenceId:point.evidenceId,limit:5}
 await check('brief',async()=>{
   const b=await call('/research/brief/study/'+id)
   assert(JSON.stringify(b).includes(d.report.headline))
   return {linked:true}
 })
 await check('point',async()=>{
  const p=await call('/explore/evidence',ev);assert.equal(p.total,point.total)
  assert(p.items.every(x=>x.claim.facts.every(f=>Array.from(x.text).slice(f.start,f.end).join('')===f.raw)))
  await assert.rejects(call('/explore/evidence',{...ev,intersectEvidenceIds:['ax_unknown']}),/404/)
  return {total:p.total,threads:p.predicate.threads,returned:p.items.length,unknownRejected:true}
 })
 await check('assistant',async()=>{
  const {turn}=await call('/assistant/turns',{id:crypto.randomUUID(),threadId:crypto.randomUUID(),question:'总结当前探索结论并列出核心证据',path:'/explore?view=atlas&studyId='+id,useModel:false})
  assert.equal(turn.plan.studyId,id)
  const pack=await call('/assistant/passages',{kind:'study',id,question:'哪种耳机更舒适？'})
  assert(pack.samples.length>0)
  return {id:turn.id,tools:turn.plan.tools,studyId:turn.plan.studyId,passages:pack.catalog,selected:pack.samples.length}
 })
 await check('mcp',async()=>{
  const key=await call('/personal-mcp',{label:'Atlas smoke',days:1,scopes:['study']})
  async function tool(name,args){
    const res=await fetch(root+'/mcp',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream',Authorization:'Bearer '+key.token},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})})
    return res
  }
  let brief,evidence,denied
  try{
   brief=await (await tool('study',{id})).text()
   evidence=await (await tool('evidence',{id,evidenceId:point.evidenceId,limit:2})).text()
   denied=await (await tool('create_report',{studyId:id,requestId:'denied-111'})).json()
  }finally{const r=await fetch(root+'/personal-mcp/'+key.id,{method:'DELETE',headers:{origin,cookie}});assert(r.ok)}
  assert(brief.includes(d.report.headline),'brief missing')
  assert(evidence.includes(point.evidenceId),'point missing')
  assert(denied.error||denied.result?.isError)
  const revoked=await tool('study',{id})
  assert([401,403].includes(revoked.status))
  return {read:true,evidence:true,writeBlocked:true,revoked:revoked.status}
 })
 async function wait(id){
  for(let i=0;i<480;i++){
   const {run:r}=await call('/reports/runs/'+id)
   if(['ready','failed','needs_action','pure_data_ready','canceled'].includes(r.state))return r
   await new Promise(resolve=>setTimeout(resolve,2600))
  }
  throw Error('timeout')
 }
 if(!fs.existsSync(base+'schedule.json'))await check('schedule',async()=>{
  const previous=fs.existsSync(base+'quota-rejection.json')&&JSON.parse(fs.readFileSync(base+'quota-rejection.json')).schedule.error.match(/schedules\/([a-f0-9-]+)/)
  const {schedule:s}=previous?{schedule:{id:previous[1]}}:await call('/reports/schedules',{name:'Atlas 本机 · 仅复用已保存的竞品研究',template:'commerce',cadence:'weekly',enabled:false,config:{kind:'report',primarySource:'explore_study',topic:d.manifest.topic,reuseStudyId:id,skipLlm:true}})
  const t=await call('/reports/schedules/'+s.id+'/trigger',{})
  const r=await wait(t.runId)
  assert.equal(r.state,'ready',r.errorMessage)
  const res={id:s.id,runId:r.id,reportId:r.reportId,enabled:false}
  fs.writeFileSync(base+'schedule.json',JSON.stringify(res))
  return res
 })
 else receipt.schedule=JSON.parse(fs.readFileSync(base+'schedule.json'))
 for(let i=0;i<require("./atlas-questions.json").length;i++){
  if(!fs.existsSync(base+'frozen-v1-'+i+'.json'))continue
  const x=take(i)
  if(i===14&&fs.existsSync(base+'recovery-14.json'))x.result=JSON.parse(fs.readFileSync(base+'recovery-14.json')).result
  if(!x.result)continue
  await check('report'+i,async()=>{
   const intent={...x.intent,strategy:'reuse',baseStudyId:x.result.id,modelPolicy:'off',maxTokens:0}
   const plan=await call('/research/plans',intent)
   const key='reissue-3-'+i
   const body={intent,planToken:plan.planToken}
   const results=await Promise.all(Array.from({length:i===2?10:1},()=>call('/research/runs',body,key)))
   assert(new Set(results.map(r=>r.runId)).size===1)
   const r=await wait(results[0].runId)
   assert.equal(r.state,'ready',r.errorMessage)
   const {report}=await call('/reports/'+r.reportId)
   assert.equal(report.provenance.atlasStudyId,x.result.id)
   assert.equal(report.summary,x.result.report.summary)
   const html=await fetch(root+'/reports/'+r.reportId+'/export',{headers:{cookie,origin}})
   assert(html.ok,'export '+html.status)
   const text=await html.text()
   fs.writeFileSync(base+'report-'+i+'.html',text)
   return {run:r.id,report:r.reportId,study:x.result.id,sections:report.sections.length,evidence:report.evidence.length,bytes:Buffer.byteLength(text)}
  })
 }
 await check('operator',async()=>{
  const results=[]
  for(const op of ['compare','stances','paths','audit','timeline','network','segments','opportunities','signals','needs']){
   const p=await call(study+'/analysis/'+op,{filters:{direct:true,modes:['亲测','已行动']}})
   assert(p.rows.every(r=>r.n===r.first))
   if(p.rows.length){
    const ref=p.rows[0].point
    const docs=await call('/explore/evidence',{...ev,evidenceId:ref.evidenceId})
    assert.equal(docs.total,ref.total)
   }
   results.push([op,p.rows.length,p.denominator])
  }
  return results
 })
}
