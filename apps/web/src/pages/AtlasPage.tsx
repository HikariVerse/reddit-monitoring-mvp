import {useState,useEffect,useRef} from 'react'
import * as echarts from 'echarts/core'
import {GraphChart,SankeyChart} from 'echarts/charts'
import Chart from '../components/charts/EChartCanvas'
import {ReportChartRenderer} from '../components/reports/ReportChartRenderer'
import {liveFetch} from '../api/client'
import './atlas.css'
echarts.use([GraphChart,SankeyChart])
type Row=Record<string,any>
const names:Record<string,string>={compare:'条件对比',paths:'实际行为',needs:'场景需求',opportunities:'验证机会',stances:'观点交锋',timeline:'发言时间',network:'属性网络',segments:'社区切片',signals:'少数信号',audit:'证据构成'}
const goId=(id:string)=>'/explore?view=atlas&studyId='+encodeURIComponent(id)
const api=(path:string,body?:any,key?:string)=>liveFetch<any>('/research/'+path,body?{method:'POST',body:JSON.stringify(body),headers:key?{'Idempotency-Key':key}:{}}:{})
function label(r:Row){return [r.object,r.scene,r.theme,r.bucket,r.trigger,r.action,r.outcome,r.left,r.right,r.mode,r.kind].filter(Boolean).join(' · ')}
function Visualization({part,open}:{part:Row,open:(p:Row)=>void}){
 const [amount,more]=useState(24)
 const rows:Row[]=part.rows.slice(0,amount),op=part.operator
 if(!rows.length)return <p>当前条件没有满足要求的记录。可切换到证据构成或放宽筛选。</p>
 const columns=['对象与条件','讨论串','分母','发言','亲历','行动','支持','质疑','双方']
 const spec:any={id:op,title:names[op],unit:'串',denominator:'筛选后对应组的不同讨论串',xLabels:[],series:[],kind:'table',pointEvidence:rows.map(r=>({...r.point,label:label(r),savedEvidenceIds:[]})),table:{columns,rows:rows.map(r=>[label(r),r.n,r.base??part.denominator,r.point.total,r.first,r.acted,r.pro,r.con,r.both])}}
 const header=['compare','needs','segments','timeline'].includes(op)
 const matrix=rows.filter(r=>op!=='compare'||r.scene==='全部条件')
 const x=(r:Row)=>String(r.bucket||r.object&&op==='compare'&&r.object||r.scene||'')
 const xs=[...new Set(matrix.map(x))].slice(0,8),ys=[...new Set<string>(matrix.map(r=>r.theme))].slice(0,8)
 if(op==='timeline')xs.sort()
 const selected=matrix.filter(r=>xs.includes(x(r))&&ys.includes(r.theme))
 const heat:any={...spec,kind:'heatmap',table:undefined,pointEvidence:selected.map(r=>({...r.point,label:label(r),savedEvidenceIds:[]})),heatmap:{xLabels:xs,yLabels:ys,values:selected.map(r=>[xs.indexOf(x(r)),ys.indexOf(r.theme),r.n])}}
 const graph=op==='network',flow=op==='paths'
 const nodes=new Set<string>(),links:any[]=[]
 if(graph||flow)for(const r of rows.slice(0,12)){
  const path=graph?[r.left,r.right]:[r.trigger,r.action,r.outcome]
  const tags=path.map((t,i)=>String(i)+'丨'+(t||'未交代'))
  tags.forEach(t=>nodes.add(t))
  tags.slice(1).forEach((t,i)=>links.push({source:tags[i],target:t,value:r.n,point:r.point}))
 }
 const option={color:['#13786e','#4879ac','#d38c3e','#945c8e'],tooltip:{trigger:'item',renderMode:'richText'},series:[{type:graph?'graph':'sankey',layout:graph?'circular':'none',roam:graph,
 top:38,bottom:38,left:'15%',right:'20%',data:[...nodes].map(name=>({name,symbolSize:20})),links,
 lineStyle:{color:graph?'#639598':'gradient',opacity:0.58,width:3,curveness:.2},emphasis:{focus:'adjacency'},label:{show:true,position:'right',formatter:(p:any)=>p.name.slice(2)}}]}
 const props={language:'zh' as const,onSelectPoint:open,onSelectEvidence:()=>{}}
 return <>{header&&xs.length>1&&ys.length>1&&<ReportChartRenderer chart={heat} {...props}/>}
 {(flow||graph)&&links.length>1&&<><Chart option={option} height={365} ariaLabel={names[op]} onEvents={{click:(p:any)=>p.data?.point&&open(p.data.point)}}/><small>点击连线查原声。线条表示同条事实中的关联，不能据此推算转化率或因果。</small></>}
 {part.pairs?.length>0&&<div className="ax-row">{part.pairs.slice(0,5).map((r:Row)=><button key={r.point.evidenceId} onClick={()=>open(r.point)}>{r.theme} · {r.n} 个共同串 / {r.sameSource} 条同发言</button>)}</div>}
 <div className="ax-table"><ReportChartRenderer chart={spec} {...props}/></div>
 <details><summary>逐组核对原声</summary><div className="ax-row">{rows.map((r:Row)=><button key={r.point.evidenceId} onClick={()=>open(r.point)}>{label(r)} · {r.point.total} 条</button>)}</div></details>
 {rows.length<part.rows.length&&<button onClick={()=>more(amount+24)}>再看 24 组</button>}<small>按串数排列，展示前 {rows.length} 组，共 {part.rows.length} 组。串可跨组，支持与质疑可在同一串出现。</small></>
}
function SourceReview({study,months,inspect}:{study:Row,months:string[],inspect:(id:string)=>void}){
 const [term,setTerm]=useState(''),[month,setMonth]=useState(''),[results,setResults]=useState<Row>(),[pending,setPending]=useState(false),[error,setError]=useState('')
 const review=study.review
 async function search(offset=0){
  setPending(true);setError('')
  const query=new URLSearchParams({text:term.trim(),offset:String(offset)})
  if(month)query.set('month',month)
  try{setResults(await api('studies/'+study.id+'/windows?'+query))}
  catch(e){setError((e as Error).message)}finally{setPending(false)}
 }
 return <details open={!study.quality.retained||undefined}>
 <summary>样本回查与自动稿复核 · {study.quality.evidence} 条</summary>
 {review?.actions.map((a:Row)=><button key={a.id} onClick={()=>inspect(a.id)}>{a.reason} ↗</button>)}
 {review?.independent&&<p>基础分析另行检索了 {review.independent.posts} 篇帖子、{review.independent.comments} 条评论，其中复核样例有 {review.independent.conflicts} 条冲突信号。两个样本的分母分开计算。</p>}
 {review?.independent?.signals.map((s:Row,i:number)=><small key={i}>{s.day} · {s.product} · {s.topic} · {s.status==='conflict'?'冲突':'不确定'}</small>)}
 <p>搜索已精读发言中的连续英文原话。这里也包含未通过事实核验的材料，仅用于检查遗漏和反例。</p>
 <form className="ax-row" onSubmit={e=>{e.preventDefault();search()}}>
 <input placeholder="原话关键词（可留空）" maxLength={120} value={term} onChange={e=>{setTerm(e.target.value);setResults(undefined)}}/>
 <select aria-label="发言月份" value={month} onChange={e=>{setMonth(e.target.value);setResults(undefined)}}><option value="">全部月份</option>{months.map(m=><option key={m}>{m}</option>)}</select>
 <button disabled={pending}>检索样本</button></form>
 {error&&<p role="alert">{error}</p>}
 {results&&<><b>{results.total} 条发言 · {results.threads} 个不同讨论串</b>
 {results.items.map((r:Row,i:number)=><article key={i}><small>{r.day} · r/{r.group} · {r.role} · {r.indexed?'已索引':'未计入'} {r.inherited?' · 沿用':''}</small><b>{r.title}</b><p>{r.text}</p></article>)}
 <div className="ax-row">{results.offset>0&&<button disabled={pending} onClick={()=>search(results.offset-8)}>上页</button>}{results.offset+8<results.total&&<button disabled={pending} onClick={()=>search(results.offset+8)}>下页</button>}</div></>}
 </details>
}
export default function AtlasPage({search,go}:{search:string,go:(s:string)=>void}){
 const params=new URLSearchParams(search),sid=params.get('studyId')||params.get('id')||'',run=params.get('run')||''
 const [caps,setCaps]=useState<Row>({}),[objective,setObjective]=useState('report'),[section,setSection]=useState('commerce')
 const [q,setQ]=useState(params.get('q')||''),[topic,setTopic]=useState(''),[depth,setDepth]=useState('standard')
 const [items,setItems]=useState<Row[]>([]),[study,setStudy]=useState<Row>(),[plan,setPlan]=useState<Row>(),[status,setStatus]=useState<Row>(),[error,setError]=useState(''),[busy,setBusy]=useState(false)
 const [op,setOp]=useState(''),[part,setPart]=useState<Row>(),[direct,setDirect]=useState(false),[personal,setPersonal]=useState(false),[word,setWord]=useState('')
 const [page,setPage]=useState<Row>(),[evidence,setEvidence]=useState<Row>(),modal=useRef<HTMLDialogElement>(null)
 const [until,setUntil]=useState(''),[start,setStart]=useState(''),[comments,setComments]=useState(true),[subs,setSubs]=useState('')
 const report=study?.report,qual=study?.quality,current=items.find(x=>x.id===sid)
 const fail=(e:unknown)=>setError(e instanceof Error?e.message:'请求失败')
 function action(fn:()=>Promise<void>){setBusy(true);setError('');fn().catch(fail).finally(()=>setBusy(false))}
 function open(p:Row,offset=0){
   action(async()=>{const d=await liveFetch<any>('/explore/evidence',{method:'POST',body:JSON.stringify({studyId:sid,evidenceId:p.evidenceId,offset,limit:10})})
    setPage(d);setEvidence(p);modal.current?.showModal()})
 }
 function inspect(id:string){
  action(async()=>{const d=await api('studies/'+sid+'/knowledge?fact='+encodeURIComponent(id))
   setPage({offset:0,total:d.total,items:d.items.map(({fact:f,window:e}:Row)=>({title:e.title,day:e.date,group:e.sub,text:e.body||e.title,claim:{facts:[{...f,raw:f.quote}],context:e.context}}))});setEvidence(undefined);modal.current?.showModal()})
 }
 useEffect(()=>{
  let cancel=false
  api('studies').then(d=>{setItems(d.items);setCaps({canWrite:d.canWrite,canSchedule:d.canSchedule,months:d.months})}).catch(fail)
  if(sid)api('studies/'+sid+'?fields=manifest,parent,disposition,plan,quality,coverage,report,analysis,charts,usage,review').then(s=>{
    if(cancel)return
    setStudy(s);setQ(s.manifest.question);setTopic(s.manifest.topic);setDepth(s.manifest.depth)
    const k=s.charts[0]?.key||Object.keys(s.analysis)[0];setOp(k);setPart(s.analysis[k])
    if(params.get('point'))open({evidenceId:params.get('point')})
  }).catch(fail)
  async function poll(){
   if(cancel)return
   const {run:r}=await liveFetch<any>('/reports/runs/'+run)
   if(cancel)return
   setStatus(r)
   if(['ready','pure_data_ready'].includes(r.state)&&r.stepProgress?.studyId)go(goId(r.stepProgress.studyId))
   else if(!['ready','pure_data_ready','failed','canceled','needs_action'].includes(r.state))setTimeout(()=>poll().catch(fail),2500)
  }
  if(run)poll().catch(fail)
  return ()=>{cancel=true}
 },[sid,run])
 function preview(strategy='fresh'){
  const scope={sourceMode:'archive',includeComments:comments,communities:subs.split(/[,， ]+/).filter(Boolean),fromUtc:start?start+'T00:00:00Z':undefined,toExclusiveUtc:until?until+'T00:00:00Z':undefined}
  const intent={question:q,topic:topic||undefined,depth,strategy,objective:sid?'report':objective,template:study?.manifest.template||section,modelPolicy:'off',maxTokens:0,scope:sid?{...study?.manifest.scope,toExclusiveUtc:scope.toExclusiveUtc||study?.manifest.scope.toExclusiveUtc}:scope,baseStudyId:sid||undefined}
  action(async()=>{const p=await api('plans',intent);setPlan({...p,intent,key:crypto.randomUUID()})})
 }
 function submit(){if(plan)action(async()=>{const x=await api('runs',{intent:plan.intent,planToken:plan.planToken},plan.key);go('/explore?view=atlas&run='+x.runId)})}
 function choose(k:string){
  const filters={direct,modes:personal?['亲测','已行动']:[],text:word}
  action(async()=>{const data=await api('studies/'+sid+'/analysis/'+k,{filters});setOp(k);setPart(data)})
 }
 return <div className="ax ds-page">
 <div className="ax-head"><b>ATLASLAB　/　开放研究</b><div className="ax-row"><button onClick={()=>go('/explore')}>基础分析</button><button className="primary" onClick={()=>go('/explore?view=atlas')}>＋ 新研究</button></div></div>
 <div className="ax-grid"><aside><h3>我的研究</h3>{items.map(i=><button className={i.id===sid?'chosen':''} onClick={()=>go(goId(i.id))} key={i.id}>{i.question}<small>{i.created_at.slice(0,10)} · {i.disposition==='approved'?'已生成':'待复核'}</small></button>)}{!items.length&&<p>研究完成后保存在这里。</p>}</aside>
 <main>{error&&<p role="alert" className="ax-note">{error}</p>}
 {!sid&&!run&&<section onChange={()=>setPlan(undefined)}><small>REDDIT　/　只读历史归档</small><h1>你准备做什么决定？</h1>{caps.canWrite===false&&<p>当前为只读模式。可从研究列表进入已保存的成果。</p>}
 <textarea aria-label="研究问题" rows={4} maxLength={600} value={q} onChange={e=>setQ(e.target.value)} placeholder="描述对象、场景、想比较的选择，以及哪些证据会让你改变判断。"/>
 <div className="ax-row">{['快速','标准','深入'].map((name,i)=>{const key=['quick','standard','deep'][i];return <button key={key} className={depth===key?'chosen':''} onClick={()=>{setPlan(undefined);setDepth(key)}}>{name} · {['80','300','1,350'][i]} 条</button>})}</div>
 <details><summary>来源与时间</summary><div className="ax-row"><input value={topic} placeholder="英文检索主题" onChange={e=>setTopic(e.target.value)}/><input placeholder="社区，用逗号分隔" value={subs} onChange={e=>setSubs(e.target.value)}/><label>从 <input type="date" onChange={e=>setStart(e.target.value)}/></label><label>至（不含） <input type="date" onChange={e=>{setUntil(e.target.value);setPlan(undefined)}}/></label><label><input type="checkbox" checked={comments} onChange={e=>setComments(e.target.checked)}/> 评论</label></div></details>
 <div className="ax-row">{[['analysis','仅构建研究快照'],['report','研究并生成报告']].map(([k,v])=><button key={k} className={objective===k?'chosen':''} onClick={()=>{setObjective(k);setPlan(undefined)}}>{v}</button>)}
 {objective==='report'&&<select aria-label="报告分类" value={section} onChange={e=>setSection(e.target.value)}><option value="commerce">电商选品</option><option value="industry">行业调研</option><option value="social">舆情观察</option></select>}</div>
 <small>可用归档　{caps.months?.join(' · ')}　/　模型外发已关闭</small>
 <p>默认本地运行，中文问题请附英文主题。本地新检索仅提供待核线索，已有核验结果可免费复用。</p>
 <button disabled={!caps.canWrite||busy||q.trim().length<2} className="primary" onClick={()=>preview()}>预览计划 →</button></section>}
 {run&&<section aria-live="polite"><small>研究任务</small><h1>{status?.stageLabel||'正在恢复进度'}</h1><progress max={100} value={status?.stepProgress?.percent}/>{status?.stepProgress?.studyId&&<button onClick={()=>go(goId(status.stepProgress.studyId))}>打开已保存的快照</button>}<p>{status?.errorMessage||'可离开此页面，返回任务链接继续查看。'}</p>
 <button onClick={()=>go('/reports/runs/'+run)}>管理任务</button></section>}
 {plan&&<section><h2>确认执行范围</h2><small>{plan.intent.strategy==='reuse'?'复用现有研究，不重新检索':plan.intent.strategy==='extend'?'保留父研究并追加新日期':'新研究'} · {plan.plan.topic} · {plan.plan.comments?'含评论':'仅帖子'} · {plan.plan.communities?.join(' / ')||'全部可用社区'}</small><p>{plan.plan.question}</p><p>{plan.plan.start} 至 {plan.plan.end} · 候选 {plan.limits[0]} · 精读上限 {plan.limits[1]} · 最多 {plan.limits[2]} 轮</p>
 <b>{plan.intent.modelPolicy==='approved'?'DeepSeek · 单题上限 3 元':'不调用外部模型'}</b>　<button disabled={!caps.canWrite||busy} className="primary" onClick={submit}>{plan.intent.objective==='analysis'?'确认并创建快照':'确认并生成报告'}</button></section>}
 {study&&<><section><small>{study.manifest.start} — {study.manifest.end}　/　{({quick:'快速',standard:'标准',deep:'深入'} as Row)[study.manifest.depth]}　/　{study.disposition==='approved'?'自动研究稿':'部分结果 · 待复核'}</small>
 <h1>{report.headline}</h1><p>{study.manifest.question}</p><div className="ax-stats">{[['精读发言',qual.evidence],[qual.pending?'可检索条目':'保留事实',qual.retained],[qual.pending?'已索引发言':'有事实的发言',qual.sources],['不同讨论串',qual.threads]].map(([name,n])=><div key={name}><strong>{n}</strong><small>{name}</small></div>)}</div>
 <p className="ax-lead">{report.summary}</p>{(study.review?.notes||qual.warnings)?.map((w:string)=><p className="ax-note" key={w}>{w}</p>)}
 <div className="ax-row">{current?.report&&<button className="primary" onClick={()=>go('/reports/'+current.report)}>阅读报告 ↗</button>}
 <button disabled={!caps.canWrite||busy} onClick={()=>preview('reuse')}>复用快照成文</button><button disabled={!caps.canSchedule||!caps.canWrite||busy||study.disposition!=='approved'} onClick={()=>action(async()=>{
   const result=await liveFetch<any>('/reports/schedules',{method:'POST',body:JSON.stringify({name:'复核 · '+study.manifest.question.slice(0,110),template:'commerce',cadence:'weekly',enabled:false,config:{kind:'report',topic:study.manifest.topic,primarySource:'explore_study',reuseStudyId:sid,skipLlm:true}})})
   setError('已保存暂停的周计划 · '+result.schedule.name+'，可在自动化中心管理。')
 })}>保存周计划草稿</button><button onClick={()=>window.print()}>打印研究稿</button>{study.parent&&<button onClick={()=>go(goId(study.parent))}>父研究</button>}</div>
 <details><summary>邮件预览 · 未投递</summary><p><b>{study.manifest.question}</b></p><p>{study.report.summary}</p><small>自动稿仅限站内复核。周计划只复用固定快照，不会自动外发或产生模型费用。</small></details>
 <SourceReview study={study} months={caps.months||[]} inspect={inspect}/>
 <details><summary>方法、用量与增量研究</summary><p>{study.plan.terms.join(' · ')}</p><p>{study.plan.required}</p><p>请求 {study.usage.calls} 次 · {study.usage.tokens||0} tokens · 按账本估算 ¥{(Number(study.usage.micro_cny)/1e6).toFixed(4)}</p>
 {qual.delta&&<p>新增 {qual.delta.added} · 沿用 {qual.delta.same} · 移除 {qual.delta.removed}</p>}
 {study.coverage.map((c:Row)=><p key={c.round}>第 {c.round} 轮 · 选取 {c.selected} · {c.facts} 条候选事实　{c.stop}</p>)}
 {caps.months?.length&&new Date(Date.parse(study.manifest.end)+86400000).toISOString().slice(0,7)>caps.months.at(-1)?<p>已覆盖当前归档末尾，等待下一期数据。</p>:<div className="ax-row">扩展至（不含）<input type="date" value={until} onChange={e=>{setUntil(e.target.value);setPlan(undefined)}}/><button disabled={!caps.canWrite||busy||!until||until<=study.manifest.end} onClick={()=>preview('extend')}>增量检索 · 本地</button></div>}</details></section>
 {qual.retained>0&&<div className="ax-row"><button className="chosen" onClick={()=>document.getElementById('ax-panel')?.scrollIntoView()}>图表与分析算子 ↓</button><small>{study.charts.map((c:Row)=>names[c.key]).join(' · ')}</small></div>}
 {report.findings.map((f:Row,i:number)=><section key={i}><small>0{i+1}　/　{f.section}　·　{f.threads} 串</small><h2>{f.title}</h2><p>{f.why}</p>
 {f.boundary&&<p className="ax-note">{f.boundary}</p>}<p><b>{f.action}</b>　{f.test}</p><div className="ax-row">{[...f.support,...f.against].map((k:string,j:number)=><button key={k} onClick={()=>inspect(k)}>{f.support.includes(k)?'支持':'反例'} {j+1} ↗</button>)}</div></section>)}
 <section id="ax-panel"><h2>按问题探索证据</h2><div className="ax-row">{Object.entries(names).map(([k,t])=><button disabled={busy} key={k} onClick={()=>choose(k)} className={op===k?'chosen':''}>{t}</button>)}</div>
 <div className="ax-row"><input placeholder="限定对象或场景" value={word} onChange={e=>setWord(e.target.value)}/><label><input type="checkbox" checked={direct} onChange={e=>setDirect(e.target.checked)}/> 直接匹配</label><label><input type="checkbox" checked={personal} onChange={e=>setPersonal(e.target.checked)}/> 亲历或已行动</label><button disabled={busy||!op} onClick={()=>choose(op)}>应用筛选</button></div>
 {busy&&<p role="status">正在读取已保存的材料…</p>}{part&&<><p>{part.notes.join(' ')}</p><Visualization key={op+JSON.stringify(part.filters)} part={part} open={open}/></>}</section>
 {report.next&&<section><small>下一步验证</small><h2>{report.next}</h2></section>}</>}
 </main></div>
 <dialog ref={modal} className="ax-dialog"><div className="ax-head"><b>原声核对 · {page?.total} 条发言</b><button onClick={()=>modal.current?.close()}>关闭</button></div>
 {page?.items.map((x:Row,i:number)=><article key={i}><small>{x.day} · r/{x.group}</small><h3>{x.title}</h3>{x.claim.context&&<p>上文　{x.claim.context}</p>}<p>{x.text}</p>{x.claim.facts.map((f:Row)=><blockquote key={f.id}><mark>{f.raw}</mark><p>{f.mode}　{f.argument}</p></blockquote>)}</article>)}
 <div className="ax-row">{evidence&&page&&page.offset>0&&<button onClick={()=>open(evidence,page.offset-10)}>上一页</button>}{evidence&&page?.has_more&&<button onClick={()=>open(evidence,page.offset+10)}>下一页</button>}</div></dialog>
 </div>
}
