import assert from 'node:assert/strict'

// Independent projections from the source metrics. No UI selectors or ranking helpers.
export function expected(study){
 const raw=Object.fromEntries(study.panels.flatMap(p=>p.metrics.map(m=>[m.metric_id,m.data])))
 const days=(raw.SL01?.basis==='archive_matches'?raw.SL01?.archive?.days:raw.SL01?.days)||[]
 const observed=new Map()
 for(const day of days){
  const n=Date.parse(day.period??day.date)/86400000
  if(day.collection==='complete'&&Number.isInteger(day.documents))observed.set(n,day.documents)
 }
 const end=Math.max(...observed.keys())
 const weeks=Array.from({length:14},(_,i)=>observed.get(end+i-13))
 const sum=a=>a.reduce((n,x)=>n+x,0)
 const weekly=weeks.every(Number.isInteger)&&sum(weeks)>0?sum(weeks.slice(7))-sum(weeks.slice(0,7)):null
 const valid=r=>r.documents>0&&r.evidence_ref?.id&&r.evidence_ref?.member_count===r.documents
 const topics=(raw.SR08?.topics||[]).flatMap(t=>{
   const n=t.naming
   if(!n||!['distinct','recurring'].includes(n.status)||!n.phrase||n.documents<2||n.documents>t.documents||!valid(n))return []
   return [{id:n.evidence_ref.id,values:[n.phrase,n.documents,t.documents,n.status==='distinct'?'本组更集中':'组内重复'],threads:n.threads||0,distinct:n.status==='distinct'}]
 }).sort((a,b)=>Number(b.distinct)-Number(a.distinct)||b.values[1]-a.values[1]||b.threads-a.threads)
 const setup=/安装后|配置后|设置后|after setup/.test(study.retrieval?.purpose||'')
 const groups=(raw.OD06?.[setup?'post_setup_groups':'inspection_groups']||[]).filter(valid)
 .sort((a,b)=>b.documents-a.documents)
 .map(r=>({id:r.evidence_ref.id,values:[r.name,r.documents,r.threads||0,Math.max(0,r.documents-(r.thread_coverage||0))]}))
 const offers=(raw.PR24?.promotion_days||[]).filter(valid).sort((a,b)=>b.documents-a.documents)
 const anchor=offers.find(r=>{
   const n=Date.parse(r.date)/86400000
   return Array.from({length:15},(_,i)=>observed.has(n+i-7)).every(Boolean)
 })
 if(anchor)offers.unshift(...offers.splice(offers.indexOf(anchor),1))
 return {weekly,views:[
  {id:'P05',title:'代表表达',chart:'C_TOPIC_EXPRESSIONS',rows:topics},
  {id:'P11',title:setup?'配置后症状':'具体症状',chart:'C_ISSUE_CHECKS',rows:groups},
  {id:'P12',title:'促销记录',chart:'C_OFFER_MENTIONS',rows:offers.map(r=>({id:r.evidence_ref.id,values:[r.date,r.documents]}))}
 ]}
}

export function assertRows(view,rows,refs){
 assert.equal(view.rows.length,rows.length,view.title)
 for(const [i,row] of view.rows.entries()){
  // Keep raw text and references out of failure logs.
  assert.ok(row.id===refs[i],view.title+' wrong members '+i)
  assert.ok(JSON.stringify(row.values)===JSON.stringify(rows[i]),view.title+' values mismatch '+i)
 }
}
