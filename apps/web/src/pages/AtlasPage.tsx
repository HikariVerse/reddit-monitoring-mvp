import {useState,useEffect,useRef} from 'react'
import * as echarts from 'echarts/core'
import {GraphChart,SankeyChart} from 'echarts/charts'
import Chart from '../components/charts/EChartCanvas'
import {ReportChartRenderer} from '../components/reports/ReportChartRenderer'
import {sections} from '../components/explore/researchSections'
import {ResearchNav,Statistics} from '../components/explore/ResearchWorkbench'
import {ExploreProgressPanel} from '../components/explore/ExploreProgressPanel'
import {useProjectsQuery} from '../api/hooks'
import {reportsApi} from '../api/reports'
import {ApiError} from '../contracts/api'
import {liveFetch} from '../api/client'
import {useI18n} from '../i18n/translations'
import './atlas.css'
echarts.use([GraphChart,SankeyChart])
import {type AtlasRecord as Row,atlasCharts,atlasNames as names} from '../../../../packages/contracts/src/atlas-charts'
import {Orbit,ArrowRight,ChevronRight} from 'lucide-react'
const goId=(id:string)=>'/explore?view=atlas&studyId='+encodeURIComponent(id)
const api=(path:string,body?:unknown,key?:string)=>liveFetch<Row>('/research/'+path,body?{method:'POST',body:JSON.stringify(body),headers:key?{'Idempotency-Key':key}:{}}:{})
function Visualization({part,open}:{part:Row,open:(p:Row)=>void}){
 const [amount,more]=useState(24)
 const rows:Row[]=part.rows.slice(0,amount),op=part.operator
 if(!rows.length)return <p>当前条件没有满足要求的记录。可切换到证据构成或放宽筛选。</p>
 const charts=atlasCharts(part,undefined,amount)
 const graph=op==='network',flow=op==='paths'
 const nodes=new Set<string>(),links:Row[]=[]
 if(graph||flow&&rows.some(r=>r.outcome!=='未交代结果'))for(const r of rows){
  const path=graph?[r.left,r.right]:[r.trigger,r.action,r.outcome]
  const tags=path.map((t,i)=>(graph?(i===0?r.sourceType:r.targetType):String(i))+'丨'+(t||'未交代'))
  tags.forEach(t=>nodes.add(t))
  tags.slice(1).forEach((t,i)=>links.push({source:tags[i],target:t,value:r.n,point:r.point}))
 }
 const option={color:['#13786e','#4879ac','#d38c3e','#945c8e'],tooltip:{trigger:'item',renderMode:'richText'},series:[{type:graph?'graph':'sankey',layout:graph?'circular':'none',roam:graph,
 top:38,bottom:38,left:'15%',right:'20%',data:[...nodes].map(name=>({name,symbolSize:20})),links,
 lineStyle:{color:graph?'#639598':'gradient',opacity:0.58,width:3,curveness:.2},emphasis:{focus:'adjacency'},label:{show:true,position:'right',formatter:(p:{name:string})=>p.name.split('丨').at(-1)}}]}
 const props={language:'zh' as const,onSelectPoint:open,onSelectEvidence:()=>{}}
 return <>
 {(flow||graph)&&links.length>1&&<><Chart option={option} height={365} ariaLabel={names[op]} onEvents={{click:(p:unknown)=>{const point=(p as Row)?.data?.point;if(point)open(point)}}}/><small>点击连线查原声。线条表示同条事实中的关联，不能据此推算转化率或因果。</small></>}
 {charts.map(chart=><div key={chart.id} className={chart.kind==='table'?'ax-table':''}><ReportChartRenderer chart={chart} {...props}/></div>)}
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
 return <details open>
 <summary>样本回查与自动稿复核 · {study.quality.evidence} 条</summary>
 {review?.actions.map((a:Row)=><button key={a.id} onClick={()=>inspect(a.id)}>{a.reason} ↗</button>)}
 {review?.independent&&<p>数据分析另行检索了 {review.independent.posts} 篇帖子、{review.independent.comments} 条评论，其中复核样例有 {review.independent.conflicts} 条冲突信号。两个样本的分母分开计算。</p>}
 {review?.independent?.signals.map((s:Row,i:number)=><small key={i}>{s.day} · {s.product} · {s.topic} · {s.status==='conflict'?'冲突':'不确定'}</small>)}
 <p>搜索全部精读窗口，匹配原文、已核验事实的中文标签和常见近义词。未命中仅代表当前样本。这里也包含未通过事实核验的材料，仅用于检查遗漏和反例。</p>
 <form className="ax-row" onSubmit={e=>{e.preventDefault();search()}}>
 <input aria-label="原话关键词" placeholder="原话关键词（可留空）" maxLength={120} value={term} onChange={e=>{setTerm(e.target.value);setResults(undefined)}}/>
 <select aria-label="发言月份" value={month} onChange={e=>{setMonth(e.target.value);setResults(undefined)}}><option value="">全部月份</option>{months.map(m=><option key={m}>{m}</option>)}</select>
 <button disabled={pending}>检索样本</button></form>
 {error&&<p role="alert">{error}</p>}
 {results&&<><b>{results.total} 条发言 · {results.threads} 个不同讨论串</b>
 {results.items.map((r:Row,i:number)=><article key={i}><small>{r.day} · {r.platform?'':'r/'}{r.group} · {r.role} · {r.indexed?'已索引':'未计入'} {r.inherited?' · 沿用':''}</small><b>{r.title}</b><p>{r.text}</p></article>)}
 <div className="ax-row">{results.offset>0&&<button disabled={pending} onClick={()=>search(results.offset-8)}>上页</button>}{results.offset+8<results.total&&<button disabled={pending} onClick={()=>search(results.offset+8)}>下页</button>}</div></>}
 </details>
}
export default function AtlasPage({search,go,owner}:{owner:string,search:string,go:(s:string)=>void}){
 const {t}=useI18n()
 const params=new URLSearchParams(search),sid=params.get('studyId')||params.get('id')||'',run=params.get('run')||''
 const draftKey='atlas-draft:'+owner
 const [draft]=useState<Row>(()=>{if(params.has('q'))return {};try{return JSON.parse(sessionStorage.getItem(draftKey)||'{}')||{}}catch{return {}}})
 const [dataRun,setDataRun]=useState(''),[tasks,setTasks]=useState<Row[]>([])
 const [mode,setMode]=useState(params.get('mode')||'smart')
 const data=mode==='data'
 const [view,setView]=useState(0)
 const sectionView=sections[view]
 const [library,setLibrary]=useState(params.get('source')==='library'||draft.library===true)
 const [platforms,setPlatforms]=useState<string[]>(draft.platforms||['web','reddit','x'])
 const [projectId,setProject]=useState<string>(draft.projectId||'')
 const [selection,setSelection]=useState<string[]>([]),[options,setOptions]=useState<Row[]>()
 const projects=useProjectsQuery(library)
 const [scheduleMode,scheduleAs]=useState('snapshot')
 const [paid,setPaid]=useState(false),[exclude,setExclude]=useState(draft.exclude||''),[historySize,setHistorySize]=useState(5)
 const [caps,setCaps]=useState<Row>({}),[objective,setObjective]=useState(params.get('objective')||draft.objective||'report'),[section,setSection]=useState(params.get('template')??draft.section??'')
 const [q,setQ]=useState(params.get('q')??draft.q??''),[topic,setTopic]=useState(params.get('topic')??draft.topic??''),[depth,setDepth]=useState(draft.depth==='quick'?'quick':'standard')
 const [items,setItems]=useState<Row[]>([]),[study,setStudy]=useState<Row>(),[plan,setPlan]=useState<Row>(),[status,setStatus]=useState<Row>(),[error,setError]=useState(''),[busy,setBusy]=useState(false)
 const [op,setOp]=useState(''),[part,setPart]=useState<Row>(),[direct,setDirect]=useState(false),[personal,setPersonal]=useState(false),[word,setWord]=useState('')
 const [pin,setPin]=useState<Row>(),[minimum,setMinimum]=useState(1)
 const [page,setPage]=useState<Row>(),[evidence,setEvidence]=useState<Row>(),modal=useRef<HTMLDialogElement>(null)
 const [until,setUntil]=useState(sid?'':params.get('to')??draft.until??''),[start,setStart]=useState(params.get('from')??draft.start??''),[comments,setComments]=useState(params.has('comments')?params.get('comments')==='true':draft.comments??true),[subs,setSubs]=useState(params.get('subs')??draft.subs??'')
 useEffect(()=>{if(!sid&&!run)sessionStorage.setItem(draftKey,JSON.stringify({q,topic,depth,section,objective,until,start,comments,subs,exclude,platforms,library,projectId}))},[q,topic,depth,section,objective,until,start,comments,subs,exclude,platforms,library,projectId,draftKey,sid,run])
 const report=study?.report,qual=study?.quality,current=items.find(x=>x.id===sid)
 const fail=(e:unknown)=>setError(e instanceof Error?e.message:'请求失败')
 function action(fn:()=>Promise<void>){setBusy(true);setError('');fn().catch(fail).finally(()=>setBusy(false))}
 function open(p:Row,offset=0){
   action(async()=>{const d=await liveFetch<Row>('/explore/evidence',{method:'POST',body:JSON.stringify({studyId:sid,evidenceId:p.evidenceId,intersectEvidenceIds:pin&&p.evidenceId!==pin.evidenceId?[pin.evidenceId]:undefined,offset,limit:10})})
    setPage(d);setEvidence(p);modal.current?.showModal();modal.current?.scrollTo(0,0)})
 }
 function inspect(id:string){
  action(async()=>{const d=await api('studies/'+sid+'/knowledge?fact='+encodeURIComponent(id))
   setPage({offset:0,total:d.total,items:d.items.map(({fact:f,window:e}:Row)=>({title:e.title,day:e.date,group:e.sub,source_type:e.platform||'archive',text:e.body||e.title,claim:{facts:[{...f,raw:f.quote}],context:e.context}}))});setEvidence(undefined);modal.current?.showModal()})
 }
 useEffect(()=>{
  let cancel=false
  if(!run&&!sid)reportsApi.listRuns({limit:15}).then(({runs})=>{if(!cancel)setTasks(runs.filter(r=>!['ready','pure_data_ready','canceled'].includes(r.state)).slice(0,4))}).catch(()=>setTasks([]))
  api('studies').then(d=>{setItems(d.items);setCaps(d)}).catch(e=>{if(!sid&&!run&&e instanceof ApiError&&[403,404].includes(e.status))go('/explore?view=basic');else fail(e)})
  if(sid)api('studies/'+sid+'?fields=manifest,parent,disposition,plan,quality,coverage,report,analysis,charts,usage,review,basic,relations').then(s=>{
    if(cancel)return
    setStudy(s);setQ(s.manifest.question);setTopic(s.manifest.topic);setDepth(s.manifest.depth)
    const k=s.analysis.audit?.rows.length?'audit':s.charts[0]?.key||Object.keys(s.analysis)[0];setOp(k);setPart(s.analysis[k])
    const point=params.get('point')||params.get('evidenceId')
    if(point)open({evidenceId:point},Math.max(0,Number(params.get('offset')||params.get('evidenceOffset'))||0))
    else if(params.has('window')){
      const offset=Math.max(0,Number(params.get('window'))||0)
      api('studies/'+sid+'/windows?offset='+offset).then(d=>{
        if(cancel||!d.items.length)return
        const x=d.items[0]
        setPage({offset,total:1,items:[{...x,claim:{context:'',facts:[]}}]})
        modal.current?.showModal()
      }).catch(fail)
    }
    else if(params.get('fact'))inspect(params.get('fact')!)
  }).catch(fail)
  async function poll(){
   if(cancel)return
   const {run:r}=await liveFetch<Row>('/reports/runs/'+run)
   if(cancel)return
   setStatus(r)
   if(['ready','pure_data_ready'].includes(r.state)&&r.stepProgress?.studyId)go(goId(r.stepProgress.studyId))
   else if(!['ready','pure_data_ready','failed','canceled','needs_action'].includes(r.state))setTimeout(()=>poll().catch(fail),2500)
  }
  if(run)poll().catch(fail)
  return ()=>{cancel=true}
 },[sid,run])
 const rights=caps.rights
 const hasDeep=rights&&rights.dailyDeep>rights.usage.deep&&rights.studyWindows>=1350
 const subject=topic.split(/[,，]/)[0].trim()||q.match(/[a-z][a-z0-9.+-]*(?: +[a-z0-9.+-]+)*/i)?.[0]||q.trim()
 function analyze(){
  const runId=crypto.randomUUID().replace(/-/g,'')
  const payload={query:subject.slice(0,256),purpose:q.slice(0,240),sourceMode:library?projectId?'project_content':'live_content':'archive',platforms:library?platforms:undefined,documentIds:library&&selection.length?selection:undefined,projectId:library&&projectId||undefined,useModelTerms:false,profile:'fast',limit:300,runId,includeComments:comments,
    subreddits:subs.split(/[,， ]+/).filter(Boolean),from:start?start+'T00:00:00Z':null,to:until?new Date(Date.parse(until)+86400000).toISOString():null}
  setDataRun(runId)
  window.history.replaceState(window.history.state,'','/explore?runId='+runId)
  action(async()=>{
   try{
    const result=await liveFetch<Row>('/explore/analyze',{method:'POST',body:JSON.stringify(payload)})
    if(new URLSearchParams(window.location.search).get('runId')===runId)go('/explore?view=workbench&studyId='+encodeURIComponent(result.studyId))
   }catch(e){
    setDataRun('')
    if(new URLSearchParams(window.location.search).get('runId')===runId)window.history.replaceState(window.history.state,'','/explore')
    throw e
   }
  })
 }
 useEffect(()=>{
   if(study?.basic?.state!=='running')return
   let canceled=false,timer:number
   async function refresh(){
    try{
     const basic=await api('studies/'+sid+'/basic')
     if(!canceled)setStudy((prev:Row|undefined)=>prev?{...prev,basic}:prev)
     if(!canceled&&basic.state==='running')timer=window.setTimeout(refresh,3000)
    }catch(e){if(!canceled)fail(e)}
   }
   timer=window.setTimeout(refresh,2500)
   return ()=>{canceled=true;clearTimeout(timer)}
 },[study?.basic?.state,sid])
 function switchView(index:number){
   const k=sections[index].operators.find(k=>study?.analysis[k]?.rows.length)
   setMinimum(1);setView(index);setDirect(false);setPersonal(false);setWord('')
   setPart(k?study?.analysis[k]:undefined);setOp(k||'')
 }
 function preview(strategy='fresh',browse=false){
  const scope={sourceMode:library?'library':'archive',platforms:library?platforms:undefined,projectId:library&&projectId||undefined,documentIds:library&&!browse&&selection.length?selection:undefined,includeComments:comments,communities:subs.split(/[,， ]+/).filter(Boolean),fromUtc:start?start+'T00:00:00Z':undefined,toExclusiveUtc:until?new Date(Date.parse(until)+(sid?0:86400000)).toISOString():undefined}
  const split=(s:string)=>s.split(/[,，]/).map(x=>x.trim()).filter(Boolean).slice(0,8)
  const aliases=split(topic),model=paid&&!sid
  const intent={question:q,topic:sid?topic:aliases[0],aliases:sid?study?.manifest.aliases:aliases,excludeTerms:sid?study?.manifest.excludeTerms:split(exclude),
   depth,strategy,objective:sid?'report':objective,template:study?.manifest.template||section||undefined,
   modelPolicy:model?'approved':'off',maxTokens:model?1200000:0,maxMicroCny:model?caps.modelLimit:undefined,
   scope:sid?{...study?.manifest.scope,toExclusiveUtc:scope.toExclusiveUtc||study?.manifest.scope.toExclusiveUtc}:scope,baseStudyId:sid||undefined}
  if(browse){
   action(async()=>{const r=await api('materials',{...intent,question:q.trim().length>=2?q:'全部资料',depth:'quick',modelPolicy:'off',maxTokens:0,maxMicroCny:undefined});setOptions(r.items);setSelection([]);setPlan(undefined)})
   return
  }
  action(async()=>{const p=await api('plans',intent);setPlan({...p,intent,key:crypto.randomUUID()})})
 }
 function submit(){if(plan)action(async()=>{const x=await api('runs',{intent:plan.intent,planToken:plan.planToken},plan.key);go('/explore?view=atlas&run='+x.runId)})}
 function choose(k:string){
  const filters={min_threads:minimum,direct,modes:personal?['亲测','已行动']:[],text:word}
  action(async()=>{const data=await api('studies/'+sid+'/analysis/'+k,{filters});setOp(k);setPart(data)})
 }
 return <div className="ax ds-page">
 <div className="ax-head"><span className="ax-brand"><Orbit size={20}/> {t('Explore','智能探索')}</span><div className="ax-row">
 {rights&&<small>{rights.tier.toUpperCase()} · 运行中 {rights.usage.active}/{rights.parallelStudies} · 本月模型 ¥{(rights.usage.spent/1e6).toFixed(2)} / {rights.monthCents/100}</small>}
 {(sid||run)&&<button className="primary" onClick={()=>go('/explore?view=atlas')}>＋ {t('New research','新研究')}</button>}</div></div>
 <div className="ax-grid"><main>{error&&<p role="alert" className="ax-note">{error}</p>}
 {dataRun&&<ExploreProgressPanel runId={dataRun} query={subject} sourceLabel="数据分析"/>}
 {!dataRun&&!sid&&!run&&<><header className="ax-welcome"><h1>{t('What do you want to verify?', '你想验证什么？')}</h1><p>{t('Find first-hand experiences, counterexamples and testable opportunities in the Reddit archive.', '先了解市场规模与分布，或从真实经历中寻找需求和反例。')}</p></header>
 <section className="ax-create" onChange={()=>setPlan(undefined)}>
 {caps.canWrite===false&&<p>当前只读，仍可浏览已保存的研究。</p>}
 {caps.archiveAvailable===false&&!library&&<p role="alert">归档暂不可用。已有研究和证据仍可回查，稍后刷新重试。</p>}
 <textarea aria-label="研究问题" rows={3} maxLength={600} value={q} onChange={e=>setQ(e.target.value)} placeholder="例如，长途旅行中，用户因为什么问题放弃原来的背包？区分已经换包与仅有意愿的情况。"/>
 <div className="ax-options" aria-label="分析方式">
 {([['data','数据分析','14 类统计 · 无模型费用'],['smart','智能研究','精读样本 · 证据与报告'],['deep','深度研究',hasDeep?'最多 1,350 条 · 多轮抽取可选':rights?.dailyDeep?'今日额度或窗口不足':'需开通深度权限']]).map(([key,label,hint])=>
 <button key={key} disabled={key==='deep'&&!hasDeep} aria-pressed={mode===key} className={mode===key?'chosen':''} onClick={()=>{setPlan(undefined);setMode(key);setDepth(key==='deep'?'deep':'standard');if(key==='data')setPaid(false)}}><strong>{label}</strong><small>{hint}</small></button>)}
 </div>
 <div className="ax-row ax-sources">
 <label>资料范围 <select aria-label="资料范围" value={library?'library':'archive'} onChange={e=>{setLibrary(e.target.value==='library');setOptions(undefined);setSelection([])}}>
 <option value="archive">Reddit 归档</option><option value="library" disabled={!data&&!rights?.multiSource}>已入库资料{!data&&!rights?.multiSource?' · 未授权':''}</option>
 </select></label>
 {library&&<>{['web','reddit','x'].map(p=><label key={p}><input type="checkbox" checked={platforms.includes(p)} onChange={()=>{setOptions(undefined);setSelection([]);setPlatforms(platforms.includes(p)?platforms.filter(x=>x!==p):[...platforms,p])}}/> {p==='web'?'网页与资讯':p==='reddit'?'Reddit':'X'}</label>)}
 <select aria-label="限定项目" value={projectId} onChange={e=>{setProject(e.target.value);setOptions(undefined);setSelection([])}}><option value="">全部有权访问的资料</option>{projects.data?.projects.map(p=><option value={p.id} key={p.id}>{p.name}</option>)}</select>
 <button disabled={!platforms.length||busy||!rights?.multiSource} onClick={()=>preview('fresh',true)}>选择材料{selection.length?' · '+selection.length:''}</button></>}
 </div>
 {library&&options&&<div className="ax-pick"><small>每个平台最多预览 30 项，勾选后仅精读所选材料。未勾选时按对象词检索。</small>
 {options.length===0&&<p>当前范围内暂无匹配材料。</p>}
 {options.map(row=><label key={row.id}><input type="checkbox" checked={selection.includes(row.id)} onChange={()=>setSelection(selection.includes(row.id)?selection.filter(x=>x!==row.id):[...selection,row.id])}/> {row.platform} · {row.date} · {row.title}</label>)}</div>}
 {data?<div className="ax-row"><span>统计对象 · {subject||'请填写问题或对象词'}</span><button onClick={()=>go('/explore?view=basic&query='+encodeURIComponent(subject))}>高级配置与分平台分析</button></div>:<div className="ax-row ax-controls">
 {mode==='smart'&&<label>精读上限<select aria-label="精读上限" value={depth} onChange={e=>setDepth(e.target.value)}><option value="quick">快速 · 80 条</option><option value="standard" disabled={rights?.studyWindows<300}>标准 · 300 条</option></select></label>}
 <label>研究方式<select aria-label="研究方式" value={paid?'paid':'local'} onChange={e=>setPaid(e.target.value==='paid')}><option value="local">本地检索 · 免费</option><option value="paid" disabled={!caps.modelEnabled}>智能抽取 · DeepSeek{caps.modelEnabled?'':!rights?.dailySmart?'（未授权）':!caps.providerAvailable?'（服务未启用）':'（额度不足）'}</option></select></label>
 <label>交付内容<select aria-label="交付内容" value={objective} onChange={e=>setObjective(e.target.value)}><option value="report">研究与报告</option><option value="analysis">仅研究快照</option></select></label>
 {objective==='report'&&<label>报告分类<select aria-label="报告分类" value={section} onChange={e=>setSection(e.target.value)}><option value="">自动识别</option><option value="commerce">电商选品</option><option value="industry">行业调研</option><option value="social">舆情观察</option><option value="custom">自定义</option></select></label>}
 </div>}
 <details><summary>检索范围与别名 · {start||(library?'最早入库':caps.months?.[0])} — {until||(library?'最新':caps.months?.at(-1))} {comments?'含评论':'仅主帖'}</summary>
 <div className="ax-row ax-controls"><label>开始日期<input type="date" value={start} onChange={e=>setStart(e.target.value)}/></label><label>结束日期（含）<input type="date" value={until} onChange={e=>setUntil(e.target.value)}/></label><label><input type="checkbox" checked={comments} onChange={e=>setComments(e.target.checked)}/> 包含评论</label></div>
 <div className="ax-row ax-controls"><label>{library?'对象词或别名':'英文对象或别名'}<input value={topic} placeholder="多个词组用逗号分隔" onChange={e=>setTopic(e.target.value)}/></label><label>排除词<input value={exclude} placeholder="可选，逗号分隔" onChange={e=>setExclude(e.target.value)}/></label><label>社区<input placeholder="默认全部" value={subs} onChange={e=>setSubs(e.target.value)}/></label></div></details>
 <div className="ax-row ax-foot"><span>{data?'按对象词统计，样本上限 300 条。':paid?'预览免费，确认后才会外发材料并计费。':library?'仅分析已入库且有来源日期的资料，不触发外部采集。':'只找线索，需英文对象词。智能抽取支持纯中文提问。'}</span>
 <button disabled={(!data&&(!caps.canWrite||!rights?.parallelStudies||!rights?.studyWindows))||(library?!platforms.length||!data&&!rights?.multiSource:!caps.archiveAvailable)||busy||q.trim().length<2} className="primary" onClick={()=>data?analyze():preview()}>{data?'开始数据分析':t('Preview plan','预览计划')} <ArrowRight size={16}/></button></div></section></>}
  {run&&<section aria-live="polite"><small>研究任务</small><h1>{status?.stageLabel||'正在恢复进度'}</h1><progress max={100} value={status?.stepProgress?.percent}/>{status?.stepProgress?.studyId&&<button onClick={()=>go(goId(status.stepProgress.studyId))}>打开已保存的快照</button>}<p>{status?.errorMessage||'可离开此页面，返回任务链接继续查看。'}</p>
 <button onClick={()=>go('/reports/runs/'+run)}>管理任务</button></section>}
 {plan&&<section className="ax-preview" ref={el=>{if(el&&!el.dataset.shown){el.dataset.shown='yes';el.scrollIntoView({block:'nearest'})}}}>
 <small>{plan.plan.intent} · {plan.intent.strategy==='reuse'?'复用固定快照':plan.intent.strategy==='extend'?'追加新日期':'新研究'} · {plan.plan.source==='library'?'资料版本':'归档版本'} {plan.plan.version.slice(0,10)}</small>
 <h2>{plan.plan.question}</h2>
 <p>对象 {plan.plan.terms?.join('、')||'授权后自动生成英文检索方案'}</p>
 <p>{plan.plan.start} 至 {plan.plan.end} · {plan.plan.comments?'含评论':'仅帖子'} · {plan.plan.communities?.join(' / ')||'全部社区'}</p>
 {plan.plan.inventory&&<p>已授权候选 · {plan.plan.inventory.map((r:Row)=>r.platform+' '+r.count+(r.limited?'（截断）':'')).join(' ／ ')}</p>}
 {plan.intent.strategy!=='reuse'&&<p>{plan.plan.source==='library'?'每平台候选上限':'每月候选上限'} {plan.limits[0]} · 精读上限 {plan.limits[1]} 条 · 最多 {plan.intent.modelPolicy==='approved'?plan.limits[2]:1} 轮</p>}
 {plan.intent.modelPolicy==='approved'?<div className="ax-note"><b>DeepSeek Flash · 单题费用上限 ¥{plan.plan.maxMicroCny/1e6}</b><p>本次将问题、{plan.plan.source==='library'?'已入库材料':'归档'}短摘录（每条至多 710 字符，含标题和上下文，另含日期和角色）及研究中间结果发送至 api.deepseek.com。可能包含发言人自述。按用量记账，超限中止。</p></div>:<p>本地执行 · ¥0 · 不发给模型</p>}
 <div className="ax-row"><button disabled={!caps.canWrite||busy} className="primary" onClick={submit}>{plan.intent.modelPolicy==='approved'?'授权本次研究并开始':plan.intent.objective==='analysis'?'确认并创建快照':'确认并生成报告'}</button><button onClick={()=>setPlan(undefined)}>返回调整</button></div></section>}
 {!sid&&!run&&!dataRun&&tasks.length>0&&<div className="ax-history"><h2>研究与报告任务</h2>{tasks.map(r=><button onClick={()=>go('/reports/runs/'+r.id)} key={r.id}><span>{r.title}</span><small>{r.stageLabel||r.state}</small><ChevronRight size={16}/></button>)}</div>}
 {!sid&&!run&&!dataRun&&items.length>0&&<div className="ax-history"><h2>{t('Recent studies','最近研究')}</h2>{items.slice(0,historySize).map(i=><button onClick={()=>go(i.disposition==='data'?'/explore?view=workbench&studyId='+encodeURIComponent(i.id):goId(i.id))} key={i.id}><span>{i.question}</span><small>{i.created_at.slice(0,10)} · {i.disposition==='data'?'数据分析':i.disposition==='approved'?'自动研究稿':'待复核'}</small><ChevronRight size={16}/></button>)}{items.length>historySize&&<button onClick={()=>setHistorySize(historySize+8)}>显示更多研究</button>}</div>}
  {study&&<><ResearchNav value={view} change={i=>{if(!busy)switchView(i)}}/><section><small>{study.manifest.start} — {study.manifest.end} / {({quick:'快速',standard:'标准',deep:'深入'} as Row)[study.manifest.depth]} / {study.disposition==='approved'?'自动研究稿':'部分结果 · 待复核'}</small>
 {study.manifest.inventory&&<small>入库候选 · {study.manifest.inventory.map((r:Row)=>r.platform+' '+r.count).join(' / ')}</small>}
 <h1>{view===0?report.headline:sectionView.question}</h1><p>{study.manifest.question}</p>{qual.retained>0&&<div className="ax-stats">{[['精读发言',qual.evidence],[qual.pending?'可检索条目':'保留事实',qual.retained],[qual.pending?'已索引发言':'有事实的发言',qual.sources],['不同讨论串',qual.threads]].map(([name,n])=><div key={name}><strong>{n}</strong><small>{name}</small></div>)}</div>}
 {view===0&&<><p className="ax-lead">{report.summary}</p>{!qual.retained&&<p>{report.next}</p>}
 {study.review?.notes?.length>0&&<div className="ax-note"><b>审阅提示</b> {study.review.notes.join(' · ')}</div>}
 {study.relations?.length>0&&<div className="ax-row ax-relations">{study.relations.map((r:Row)=><button key={r.role} onClick={()=>open(r.point)}>{r.role} · {r.point.total} 条发言 ↗</button>)}</div>}
 <div className="ax-row">{current?.report&&<button className="primary" onClick={()=>go('/reports/'+current.report)}>{t('Read report','阅读报告')} ↗</button>}
 <button disabled={!caps.canWrite||busy} onClick={()=>action(async()=>{const p=await api('studies/'+sid+'/project',{});go('/projects?view=overview&projectId='+p.projectId)})}>{t('Save to workspace','保存至研究空间')}</button>
 <button onClick={()=>go('/assistant?'+new URLSearchParams({path:goId(sid)}))}>{t('Ask assistant','追问助手')}</button>
 <button disabled={!caps.canWrite||busy} onClick={()=>preview('reuse')}>{t('Reuse snapshot','复用快照成文')}</button>
 <button onClick={()=>window.print()}>打印研究稿</button>{study.parent&&<button onClick={()=>go(goId(study.parent))}>父研究</button>}</div>
 <details><summary>{t('Weekly updates','周计划与增量更新')}</summary>
 <p>{scheduleMode==='snapshot'?'按当前快照重新成文，不追加样本。':'仅检索同版本归档中未覆盖的日期，没有新增日期时跳过。'} 草稿默认暂停，不调用模型或发邮件。</p>
 {scheduleMode==='snapshot'&&study.disposition!=='approved'&&<small>当前快照需要复核，暂不能安排重复成文。</small>}
 {caps.canSchedule?<div className="ax-row"><select aria-label="周计划更新方式" value={scheduleMode} onChange={e=>scheduleAs(e.target.value)}><option value="snapshot">固定快照成文</option><option value="incremental" disabled={study.manifest.source==="library"}>追加新日期 · 本地</option></select>
 <button disabled={caps.canSchedule!==true||!caps.canWrite||busy||(scheduleMode==='snapshot'&&study.disposition!=='approved')} onClick={()=>action(async()=>{
   const result=await liveFetch<Row>('/reports/schedules',{method:'POST',body:JSON.stringify({name:(scheduleMode==='snapshot'?'复核 · ':'增量 · ')+study.manifest.question.slice(0,110),template:study.manifest.template||'commerce',cadence:'weekly',enabled:false,config:{kind:'report',atlasMode:scheduleMode,topic:study.manifest.topic,primarySource:'explore_study',reuseStudyId:sid,skipLlm:true}})})
   setError('已保存未启用的周计划 · '+result.schedule.name+'，可在自动化中心管理。')
 })}>保存周计划草稿</button></div>:<small>当前部署未启用周计划。</small>}</details>

 <details><summary>方法、用量与增量研究</summary><p>{study.plan.terms.join(' · ')}</p><p>{study.plan.required}</p><p>请求 {study.usage.calls} 次 · {study.usage.tokens||0} tokens · 按账本估算 ¥{(Number(study.usage.micro_cny)/1e6).toFixed(4)}</p>
 {qual.delta&&<p>新增 {qual.delta.added} · 沿用 {qual.delta.same} · 移除 {qual.delta.removed}</p>}
 {study.coverage.map((c:Row)=><p key={c.round}>第 {c.round} 轮 · 选取 {c.selected} · {c.facts} 条候选事实 {c.stop}</p>)}
 {study.manifest.source==='library'?<p>资料库使用固定样本，请重新检索以获取更新。</p>:caps.months?.length&&new Date(Date.parse(study.manifest.end)+86400000).toISOString().slice(0,7)>caps.months.at(-1)?<p>已覆盖当前归档末尾，等待下一期数据。</p>:<div className="ax-row">扩展至（不含）<input type="date" value={until} onChange={e=>{setUntil(e.target.value);setPlan(undefined)}}/><button disabled={!caps.canWrite||busy||!until||until<=study.manifest.end} onClick={()=>preview('extend')}>增量检索 · 本地</button></div>}</details></>}
 {view===6&&<SourceReview study={study} months={study.manifest.source==='library'?[]:caps.months||[]} inspect={inspect}/>}</section>
 {view===0&&<div className="ax-row"><button className="chosen" onClick={()=>switchView(6)}>检索原声与反例</button>
 <button onClick={()=>document.getElementById('ax-stats-panel')?.scrollIntoView()}>查看统计面板 ↓</button></div>}
 {view===0&&<>
 {report.findings.map((f:Row,i:number)=><section className="ax-finding" key={i}><small>0{i+1} / {f.section} · {f.threads} 串</small><h2>{f.title}</h2>{f.modes&&<small>支持材料按事实计 · {Object.entries(f.modes).map(([label,n])=>label+' '+n).join(' · ')}</small>}<p>{f.why}</p>
 {f.boundary&&<p className="ax-note">{f.boundary}</p>}{(f.action||f.test)&&<div className="ax-verify">{f.action&&<div><small>{qual.pending?'核查任务':'业务建议'}</small><p>{f.action}</p></div>}{f.test&&<div><small>验证方法</small><p>{f.test}</p></div>}</div>}<div className="ax-row">{[...f.support,...f.against].map((k:string,j:number)=><button key={k} onClick={()=>inspect(k)}>{f.support.includes(k)?qual.pending?'例句':'支持':'反例'} {j+1} ↗</button>)}</div></section>)}
 </>}
 {qual.retained>0&&(op||!qual.pending)?<section id="ax-panel"><h2>精读证据 · {names[op]||'请选择分析维度'}</h2><div className="ax-row">{Object.entries(names).filter(([k])=>sectionView.operators.includes(k)&&(!qual.pending||study.analysis[k]?.rows.length)||k===op).map(([k,t])=><button disabled={busy} key={k} onClick={()=>choose(k)} className={op===k?'chosen':''}>{t}{study.analysis[k]?'':' · 按需计算'}</button>)}</div>
 {pin&&<div className="ax-note">正在对照「{pin.label||'固定证据'}」 · 点击图表查看共同发言 <button onClick={()=>setPin(undefined)}>取消对照</button></div>}
 <div className="ax-row"><label>最少讨论串 <select value={minimum} onChange={e=>setMinimum(Number(e.target.value))}>{[1,2,3,5,10].map(n=><option key={n}>{n}</option>)}</select></label><input aria-label="限定对象或场景"  placeholder="限定对象或场景" value={word} onChange={e=>setWord(e.target.value)}/><label><input type="checkbox" checked={direct} onChange={e=>setDirect(e.target.checked)}/> 直接匹配</label><label><input type="checkbox" checked={personal} onChange={e=>setPersonal(e.target.checked)}/> 亲历或已行动</label><button disabled={busy||!op} onClick={()=>choose(op)}>应用筛选</button></div>
 {busy&&<p role="status">正在读取已保存的材料…</p>}{part&&<><p>{part.notes.join(' ')}</p><Visualization key={op+JSON.stringify(part.filters)} part={part} open={open}/></>}</section>:view!==0&&view!==6&&<p className="ax-note">当前精读样本缺少这一视角所需的结构化事实，可查阅统计面板和原声。缺少信息不等于没有需求。</p>}
 <section id="ax-stats-panel">
 {study.basic?.state==='ready'?<Statistics id={study.basic.studyId} view={view} go={go}/>:<>
 <h2>数据分析 · {sectionView.label}</h2><p>按相同主题独立抽样，计算统计面板。精读与统计样本不能合并计数。</p>
 <button disabled={busy||!caps.canWrite} onClick={()=>action(async()=>{const basic=await api('studies/'+sid+'/basic',study.basic.state==='running'?undefined:{});setStudy({...study,basic})})}>{study.basic?.state==='running'?'正在计算 · 刷新进度':study.basic?.state==='failed'?'重试统计':'计算统计面板'}</button></>}</section>
 {view===0&&report.next&&qual.retained>0&&<section><small>下一步验证</small><h2>{report.next}</h2></section>}</>}
 </main></div>
 <dialog ref={modal} className="ax-dialog"><div className="ax-head"><b>原声核对 · {page?.total} 条发言{page?.offset>0?' · 从第 '+(page?.offset+1)+' 条开始':''}</b><button onClick={()=>modal.current?.close()}>关闭</button></div>
 {evidence&&<div className="ax-row"><span>{pin&&pin.evidenceId!==evidence.evidenceId?'共同发言 · ':''}{page?.predicate?.threads} 个讨论串</span>
 {pin?<button onClick={()=>{setPin(undefined);modal.current?.close()}}>取消对照</button>:<button onClick={()=>{setPin({...evidence,label:evidence.label||names[op]});modal.current?.close()}}>固定这组，与其他图表交叉核对</button>}</div>}
 {page?.total===0&&<p>没有共同发言。同一个讨论串的不同发言也会被排除。</p>}
 {page?.items.map((x:Row,i:number)=><article key={i}><small>{x.day} · {x.source_type==='archive'?'r/':''}{x.group}</small><h3>{x.title}</h3>{x.claim.context&&<p>上文 {x.claim.context}</p>}<p>{x.claim.facts.length?x.text:<mark>{x.text}</mark>}</p>{x.claim.facts.map((f:Row)=><blockquote key={f.id}><mark>{f.raw}</mark><p>{f.relation?.role} {f.mode} {f.argument}</p>{f.relation&&<small>{f.relation.reason} {Object.values(f.relation.slots||{}).join(' · ')}</small>}</blockquote>)}</article>)}
 <div className="ax-row">{evidence&&page&&page.offset>0&&<button onClick={()=>open(evidence,Math.max(0,page.offset-10))}>上一页</button>}{evidence&&page?.has_more&&<button onClick={()=>open(evidence,page.offset+10)}>下一页</button>}</div></dialog>
 </div>
}
