const fs=require('fs'),assert=require('node:assert/strict')
module.exports=async({call,base,sleep,root,origin,cookie,mode})=>{
 const json=name=>JSON.parse(fs.readFileSync(base+name+'.json','utf8'))
 const x=json('frozen-v1-2'), id=x.result.id, path='/research/studies/'+id
 const receipt=mode==='machine'?json('gate'):{}
 if(mode==='machine')receipt.unconfirmed=receipt.machine
 const check=async(name,f)=>{
  if(mode==='machine'&&name!=='machine')return
  try{receipt[name]=await f();console.log('PASS',name)}
  catch(e){receipt[name]={error:e.message.slice(0,200)};process.exitCode=1;console.log('FAIL',name,e.message.slice(0,200))}
  fs.writeFileSync(base+(mode==='machine'?'gate':mode)+'.json',JSON.stringify(receipt,null,2))
 }
 if(mode==='bench'){
  const poll=async (name,fn,n)=>check(name,async()=>{
   const ms=[]
   for(let i=0;i<n;i++){
    const start=performance.now()
    await fn()
    ms.push(Math.round(performance.now()-start))
    await sleep(250)
   }
   const q=[...ms].sort((a,b)=>a-b)
   return {n,p50:q[Math.floor(n*.5)],p95:q[Math.ceil(n*.95)-1],ms}
  })
  await poll('study',()=>call(path+'?fields=quality,report,review'),30)
  await poll('point',()=>call('/explore/evidence',{studyId:id,evidenceId:x.result.analysis.compare.rows[0].point.evidenceId,limit:5}),30)
  await poll('filteredWorker',()=>call(path+'/analysis/stances',{filters:{direct:true}}),30)
  return
 }
 const intent={...x.intent,strategy:'reuse',baseStudyId:id,modelPolicy:'off',maxTokens:0}
 await check('contract',async()=>{
  const policy=await call('/research/studies')
  assert(!policy.modelEnabled)
  const plans=[]
  for(const depth of ['quick','standard','deep']){
   const req={...x.intent,depth,modelPolicy:'off',maxTokens:0}
   const p=await call('/research/plans',req)
   assert.equal(p.plan.depth,depth)
   assert.equal(p.plan.question,req.question)
   plans.push(p.limits)
  }
  for(const i of [x.intent,{...intent,question:'另一项研究'},{...intent,baseStudyId:undefined},{...intent,depth:'balanced'},{...intent,maxTokens:22},{...intent,scope:{...intent.scope,fromUtc:'2026-09-23T10:30:00Z'}}]){
   await assert.rejects(call('/research/plans',i),/40[039]|422/)
  }
  const p=await call('/research/plans',{...intent,template:'custom'})
  await assert.rejects(call('/research/runs',{intent:{...intent,template:'custom'},planToken:p.planToken},'reissue-3-2'),/409/)
  const selected=await call(path+'?fields=report,quality')
  assert.deepEqual(Object.keys(selected).sort(),['id','quality','report'])
  const s=await call(path+'/windows?text=sony')
  assert(s.total&&s.items.every(i=>i.text.toLowerCase().includes('sony')))
  return {plans,invalidRejected:6,idempotencyConflict:true,selected:true,search:s.total}
 })
 await check('simulator',async()=>{
  const sim=await call(path+'/delivery-preview')
  assert(!sim.delivered&&sim.transport==='disabled')
  const schedule=json('schedule')
  await assert.rejects(call('/reports/runs/'+schedule.runId+'/mail'),/409/)
  return {subject:sim.subject,reasons:sim.reasons,transport:sim.transport,sent:0}
 })
 await check('regenerate',async()=>{
   const first=json('channels').report2
   const {report:a}=await call('/reports/'+first.report)
   const sec=a.sections.find(s=>s.id.startsWith('atlas_')&&s.charts.length)
   const {run}=await call('/reports/runs/'+first.run+'/action',{action:'regenerate_section',sectionId:sec.id})
   for(let i=0;i<24;i++){
    const {run:r}=await call('/reports/runs/'+run.id)
    if(r.state==='ready'){
      const {report:b}=await call('/reports/'+r.reportId)
      assert.notEqual(r.reportId,first.report)
      assert.equal(b.provenance.atlasStudyId,id)
      assert.equal(b.provenance.parentReportId,first.report)
      const {report:c}=await call('/reports/'+first.report)
      assert.deepEqual(c.sections,a.sections)
      assert.notEqual(b.sections.find(s=>s.id===sec.id).narrative.summary,sec.narrative.summary)
      return {original:first.report,child:r.reportId,section:sec.id}
    }
    if(r.errorMessage)throw Error(r.errorMessage)
    await sleep(1250)
   }
   throw Error('timeout')
 })
 await check('machine',async()=>{
  const key=await call('/personal-mcp',{label:'Atlas local write check',days:1,confirmWrites:true,scopes:['study','report','report.create']})
  try{
   const requestId=crypto.randomUUID()
   const run=async()=>{
    const res=await fetch(root+'/mcp',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream',Authorization:'Bearer '+key.token},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'create_report',arguments:{studyId:id,requestId}}})})
    const r=await res.json()
    if(r.error||r.result.isError)throw Error(JSON.stringify(r.error||r.result).slice(0,125))
    return (r.result.structuredContent||JSON.parse(r.result.content[0].text)).runId
   }
   const a=await run()
   assert(a)
   assert.equal(await run(),a)
   for(let i=0;i<20;i++){
    const {run:r}=await call('/reports/runs/'+a)
    if(r.state==='ready'){
     const {report}=await call('/reports/'+r.reportId)
     assert.equal(report.provenance.atlasStudyId,id)
     return {runId:a,report:r.reportId,replayed:true}
    }
    if(r.errorMessage)throw Error(r.errorMessage)
    await sleep(1800)
   }
   throw Error('worker timeout')
  }finally{const response=await fetch(root+'/personal-mcp/'+key.id,{method:'DELETE',headers:{origin,cookie}});assert(response.ok)}
 })
 await check('cancellation',async()=>{
   const i={...x.intent,modelPolicy:'off',maxTokens:0,depth:'quick',objective:'analysis'}
   const p=await call('/research/plans',i)
   const created=await call('/research/runs',{intent:i,planToken:p.planToken},crypto.randomUUID())
   await call('/reports/runs/'+created.runId+'/action',{action:'cancel'})
   for(let j=0;j<24;j++){
    const {run}=await call('/reports/runs/'+created.runId)
    if(run.state==='canceled')return {id:created.runId,state:run.state}
    await sleep(1200)
   }
   throw Error('cancel timeout')
 })
}
