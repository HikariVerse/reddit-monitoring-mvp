// Local acceptance only. Only the frozen fixture IDs are eligible for the evidence checks.
const fs=require('fs'),path=require('path'),assert=require('node:assert/strict')
const out='output/atlas/',read=f=>fs.readFileSync(out+f,'utf8'),json=f=>JSON.parse(read(f+'.json').replace(/^\uFEFF/,''))
const pool=new (require('pg').Pool)({host:'127.0.0.1',port:55528,user:'postgres',password:json('development').db,database:'postgres'})
const crypto=require('node:crypto')
const digest=x=>crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex')
const samples=[],pairs=[],key=[]
const records=[],receipts=json('channels')
async function check(n){
 const raw=json('frozen-v1-'+n),{intent}=raw,{result,final}=n===14?json('recovery-14'):raw,report=receipts['report'+n]||{study:result.id,report:final.reportId}
 assert.equal(intent.question,require('./atlas-questions.json')[n][1])
 assert.equal(result.id,report.study)
 const {rows:[{knowledge:d}]}=await pool.query('select knowledge from research_artifact where study_id=$1 and origin_run_id=$2',[result.id,final.id])
 assert.equal(d.report.summary,result.report.summary)
 const {rows:[cost]}=await pool.query("with sends as (select k,count(*) cnt from research_step s,unnest(sent_keys) k where run_id=$1 group by k) select count(*)::int calls,sum(micro_cny)::int micro,sum(tokens)::int tokens,count(*) filter(where state in ('uncertain','running'))::int unresolved, count(*) filter(where state='rejected')::int rejected,(select count(*)::int from sends) fragments,(select max(cnt)::int from sends) repeats from research_step where run_id=$1 and usage_id is not null",[final.id])
 assert(cost.fragments<=1350&&cost.repeats<=3&&cost.micro<=3000000)
 d.facts=d.facts.filter(x=>!x.exclude&&!x.duplicateOf)
 const refs=new Set(d.facts.map(x=>x.ref))
 d.evidence=d.evidence.filter(x=>refs.has(x.ref))
 const facts=new Map(d.facts.map(f=>[f.id,f]))
 assert.equal(facts.size,d.quality.retained)
 let rows=0,citations=0
 for(const f of d.facts){
  const e=d.evidence.find(x=>x.ref===f.ref)
  assert.equal(Array.from(e.body||e.title).slice(f.at,f.at+Array.from(f.quote).length).join(''),f.quote)
  f.month=f.date.slice(0,7)
 }
 for(const p of Object.values(d.analysis))for(const r of [...p.rows,...p.pairs||[]]){
  assert.equal(new Set(r.refs.map(k=>facts.get(k).thread)).size,r.n)
  assert.equal(new Set(r.refs.map(k=>facts.get(k).ref)).size,r.point.total)
  rows++
 }
 for(const f of d.report.findings){
  for(const k of [...f.support,...f.against]){assert(facts.has(k));citations++}
  assert.equal(f.threads,new Set(f.support.map(k=>facts.get(k).thread)).size)
 }
 d.id=result.id
 const {rows:[s]}=await pool.query("select response_json as baseline from report_explore_study where study_id=$1",[d.id])
 const previous=s.baseline
 const candidates=[...d.facts].sort((a,b)=>digest([n,a.id]).localeCompare(digest([n,b.id])))
 const modes=new Map()
 for(const item of candidates){
   if(!modes.has(item.mode))modes.set(item.mode,[])
   modes.get(item.mode).push(item)
 }
 const draw=[]
 while(draw.length<Math.min(20,candidates.length)){
   for(const group of modes.values())if(group.length&&draw.length<20)draw.push(group.pop())
 }
 for(const f of new Set([...draw,...candidates.filter(f=>f.mode==='已行动')])){
   const e=d.evidence.find(x=>x.ref===f.ref)
   samples.push({n,id:f.id,stratified:draw.includes(f),mode:f.mode,object:f.object,theme:f.theme,claim:f.claim,reason:f.argument,quote:f.quote,day:e.date,body:e.body||e.title,subject:null,condition:null,action:null,result:null})
 }
 const control={summary:previous.summary||previous.retrieval?.purpose||previous.query,findings:previous.findings||previous.insights||previous.summaryCards||previous.conclusions||previous.semanticContext?.consumer?.counts||previous.panels?.map(p=>({title:p.title,metrics:p.metrics}))||[]}
 const treatment={summary:d.report.summary,findings:d.report.findings.map(f=>({title:f.title,detail:f.why,action:f.action,limit:f.boundary}))}
 const flip=parseInt(digest([n,final.id]).slice(-1),16)%2
 pairs.push({n,question:intent.question,versions:flip?[control,treatment]:[treatment,control],score:null})
 key.push({n,atlas:flip,oldFields:Object.keys(previous),legacyQuery:previous.query,legacyAnalyzed:previous.sourceProfile?.analyzedDocuments,legacyMatched:previous.sourceProfile?.rawDocuments})
 const durationMs=Date.parse((n===14?json('recovery-14'):raw).events.at(-1).at)-Date.parse(raw.started)
 records.push({n,inputHash:digest(intent),outputHash:digest(result),durationMs,firstDurationMs:Date.parse(raw.events.at(-1).at)-Date.parse(raw.started),version:result.manifest.version,model:'deepseek-flash',question:intent.question,depth:intent.depth,run:final.id,state:raw.final.state,afterRecovery:final.state,study:d.id,report:report.report,headline:d.report.headline,summary:d.report.summary,windows:d.quality.evidence,threads:d.quality.threads,facts:facts.size,findings:d.report.findings.length,citations,rows,charts:d.charts.length,...cost})
 console.log(n,final.state,facts.size,rows,citations,cost.fragments,cost.repeats,cost.unresolved)
}
async function main(){
 for(let n=0;n<require("./atlas-questions.json").length;n++)await check(n)
 const total=Object.fromEntries(['facts','windows','rows','citations','charts','calls','micro','tokens','rejected','unresolved','findings','fragments'].map(k=>[k,records.reduce((x,r)=>x+r[k],0)]))
 console.log(total)
 const {rows:[meter]}=await pool.query("SELECT count(distinct run_id)::int runs, sum(micro_cny)::int micro FROM research_step where usage_id is not null")
 assert.equal(meter.micro,total.micro)
 assert.equal(meter.runs,records.length)
 const [first,child]=json('increment')
 const {rows:[delta]}=await pool.query("select count(*)::int added, min(e->>'date') earliest,max(e->>'date') latest from research_artifact a,jsonb_array_elements(a.knowledge->'evidence') e where study_id=$1 and (e->>'round')::int>0",[child.study])
 assert(delta.earliest>='2026-09-01'&&delta.latest<'2026-10-01'&&+delta.added===child.delta.added&&child.parent===first.study)
 for(const [name,data] of Object.entries({samples,pairs,key}))fs.writeFileSync(out+'review-'+name+'.json',JSON.stringify(data,null,2))
 fs.writeFileSync(out+'results.json',JSON.stringify({total,meter,delta,records},null,2))
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>pool.end())
