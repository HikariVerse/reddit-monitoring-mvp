const fs=require('node:fs'),assert=require('node:assert/strict'),questions=require('./atlas-questions.json')
const origin=process.env.APP_ORIGIN,root=process.env.VITE_API_PROXY_TARGET+'/v1',mode=process.argv[2],base='output/atlas/'
let cookie=''
const sleep=t=>new Promise(r=>setTimeout(r,t))
async function call(path,body,key){
 const resp=await fetch(root+path,{method:body?'POST':'GET',headers:{origin,cookie,...body?{'Content-Type':'application/json'}:{},...key?{'Idempotency-Key':key}:{}},body:body?JSON.stringify(body):undefined})
 if(resp.headers.getSetCookie().length)cookie=resp.headers.getSetCookie().map(t=>t.split(';')[0]).join('; ')
 const d=await resp.json()
 if(!resp.ok)throw Error(path+' '+resp.status+' '+JSON.stringify(d).slice(0,215))
 return d
}
async function trial(n,pay){
 const [depth,question]=questions[n]
 const key=(pay?'frozen-v1-':'smoke-')+n+(pay?'':'-'+Date.now())
 const intent={question,depth,objective:'report',template:(n>=6&&n<8||n>=16)?'social':'commerce',modelPolicy:pay?'approved':'off',maxTokens:pay?1100000:0,strategy:'fresh',scope:{sourceMode:'archive',includeComments:true}}
 const plan=await call('/research/plans',intent)
 const file=base+key+'.json'
 let record={intent,key,plan:plan.plan,started:new Date(),events:[]}
 const persist=()=>fs.writeFileSync(file,JSON.stringify(record,null,1))
 const req={intent,planToken:plan.planToken}
 const run=await call('/research/runs',req,key)
 record.run=run;persist()
 assert.equal((await call('/research/runs',req,key)).runId,run.runId)
 let last=''
 for(let j=0;j<800;j++){
  const {run:r}=await call('/reports/runs/'+run.runId)
  const stage=r.state+' '+r.stageLabel
  if(last!==stage){last=stage;console.log(n,run.runId,stage,r.errorCode||'',r.errorMessage||'');record.events.push({stage,at:new Date(),error:r.errorCode});persist()}
  if(['ready','failed','needs_action','pure_data_ready','canceled'].includes(r.state)){
   record.final=r;persist()
   if(r.stepProgress?.studyId){
    const d=await call('/research/studies/'+r.stepProgress.studyId)
    record.result=d;persist()
    console.log('result',n,d.quality.retained,d.report.headline,d.usage)
   }
   return r
  }
  await sleep(5000)
 }
 throw Error('timeout')
}
async function main(){
 const login=await call('/auth/login',{email:process.env.ADMIN_BOOTSTRAP_EMAIL,password:process.env.ADMIN_BOOTSTRAP_PASSWORD})
 console.log('role',login.user?.role)
 console.log('existing',(await call('/research/studies')).items.length)
 if(mode==='rollback'){
  const x=JSON.parse(fs.readFileSync(base+'frozen-v1-2.json'))
  const caps=await call('/research/studies')
  assert(!caps.modelEnabled&&!caps.canWrite&&!caps.canSchedule)
  const d=await call('/research/studies/'+x.result.id+'?fields=quality')
  assert.equal(d.quality.retained,x.result.quality.retained)
  await assert.rejects(call('/research/plans',{...x.intent,modelPolicy:'off',maxTokens:0}),/403/)
  const {report}=await call('/reports/'+JSON.parse(fs.readFileSync(base+'channels.json')).report2.report)
  assert.equal(report.provenance.atlasStudyId,d.id)
  fs.writeFileSync(base+'rollback.json',JSON.stringify({study:d.id,report:report.id,read:true,write:false,models:false,schedules:false,delivery:false}))
  console.log('PASS read-only rollback')
 }
 if(mode==='recover'){
  const frozen=JSON.parse(fs.readFileSync(base+'frozen-v1-14.json'))
  assert.equal(frozen.final.errorMessage,'invalid_json_extract')
  assert.equal(frozen.intent.question,questions[14][1])
  const path='/reports/runs/'+frozen.run.runId
  let {run}=await call(path)
  if(run.state==='failed'&&run.errorMessage==='invalid_json_extract'){
   await call(path+'/action',{action:'retry_analysis'})
   await sleep(5500)
  }
  const receipt={original:frozen.final,events:[]}
  for(let i=0;i<650;i++){
   const {run:r}=await call(path)
   if(r.stageLabel!==receipt.events.at(-1)?.stage)receipt.events.push({stage:r.stageLabel,at:new Date()})
   const done=['failed','ready','needs_action','canceled','pure_data_ready'].includes(r.state)
   if(done){
    receipt.final=r
    if(r.stepProgress.studyId)receipt.result=await call('/research/studies/'+r.stepProgress.studyId)
   }
   fs.writeFileSync(base+'recovery-14.json',JSON.stringify(receipt,null,1))
   if(done){console.log(r.state,r.errorMessage,receipt.result?.quality?.retained);break}
   await sleep(5500)
  }
 }
 if(mode==='exports'){
  const summaries=[]
  const {records}=JSON.parse(fs.readFileSync(base+'results.json'))
  for(const item of records){
   const res=await fetch(root+'/reports/'+item.report+'/export',{headers:{cookie,origin}})
   assert(res.ok,'export status '+res.status)
   const html=await res.text()
   assert(html.includes('<html')&&html.includes(item.headline)&&!html.includes(process.env.ADMIN_BOOTSTRAP_PASSWORD))
   fs.writeFileSync(base+'report-'+item.n+'.html',html)
   summaries.push({n:item.n,id:item.report,study:item.study,bytes:Buffer.byteLength(html)})
   fs.writeFileSync(base+'exports.json',JSON.stringify(summaries,null,2))
  }
  console.log('native HTML',summaries.length)
 }
 if(['gate','bench','machine'].includes(mode))await require('./atlas-gate.cjs')({mode,call,base,sleep,root,origin,cookie})
 if(mode==='increment')await require('./atlas-increment.cjs')({call,base,sleep})
 if(mode==='channels')await require('./atlas-channels.cjs')({call,root,origin,cookie,base})
 if(mode==='demo')await trial(0,true)
 if(mode==='smoke')await trial(0,false)
 if(mode==='accept'){
  const todo=questions.map((_,n)=>n).filter(n=>n>=10&&!fs.existsSync(base+'frozen-v1-'+n+'.json'))
  async function work(){while(todo.length){const i=todo.shift();try{await trial(i,true)}catch(e){console.log('STOP',i,e.message.slice(0,120));process.exitCode=1}}}
  await Promise.all([work(),work()])
 }
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
