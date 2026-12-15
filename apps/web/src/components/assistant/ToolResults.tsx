import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUpRight, Check, ChevronDown, FileSearch, RefreshCw, Sparkles } from 'lucide-react'
import { writes, type AssistantTool, type AssistantWrite, type AgentTurn } from '../../../../../packages/contracts/src/assistant'
import { liveFetch } from '../../api/client'
import { reportsApi } from '../../api/reports'
import { formatApiError } from '../../api/hooks'
import { labels, readTool, studyPath, targetOf } from '../../lib/assistantTools'
import type { Answer } from '../../lib/assistant'

type Props={turn:AgentTurn;signedIn:boolean;go:(url:string)=>void;replace:(t:AgentTurn)=>void}
type Reading={points:{text:string;sources:number[]}[];samples:{number:number;text:string}[]}
const activeStates=['discovering','preparing','collecting','analyzing','writing','cancel_requested']

function Links({answer,go}:Pick<Props,'go'>&{answer:Answer}){
  return answer.links.map(({href,label,detail},i)=>{
    const link=<><span>{label}{detail&&<small>{detail}</small>}</span><ArrowUpRight size={15}/></>
    return /^https?:\/\//i.test(href)?<a className="fg-link" href={href} target="_blank" rel="noreferrer" key={i}>{link}</a>
      : /^\/(?![\\/])/.test(href)?<button key={i} className="fg-link" onClick={()=>go(href)}>{link}</button>:null
  })
}

function BriefReader({turn,studyId,answer,go}:Pick<Props,'turn'|'go'>&{studyId?:string;answer:Answer}){
  const obj=targetOf(turn,studyId)!
  const model=useMutation({
    mutationFn:()=>liveFetch<Reading>('/assistant/interpret',{method:'POST',body:JSON.stringify({kind:obj.kind,id:obj.id,question:turn.question,operationId:crypto.randomUUID()})}),
    retry:false,gcTime:0,
  })
  const brief=answer.brief!
  const windows=brief.windows??[]
  const usable=windows.filter(w=>w.analyzed>0)
  const findings=usable.flatMap(w=>(w.findings??[]).filter(f=>f.reference).slice(0,2).map(f=>({...f,source:w.source}))).slice(0,3)
  return <>
    {brief.kind==='study'&&windows.length>0?<div className="ast-sources">
      {usable.map(w=>{
        const unit=w.unit==='article_event'?'个资讯事件':w.unit==='document'?'篇资料':w.unit
        const range=[w.range?.from?.slice(0,10),w.range?.to?.slice(0,10)].filter(Boolean).join(' 至 ')
        return <button key={w.studyId??w.source} onClick={()=>go(w.studyId?studyPath(w.studyId):obj.path)}>
          <span>{w.source}<small>{range||'无可用日期'}{w.sampled?' · 抽样':''}</small></span>
          <span>分析 {w.analyzed.toLocaleString()} {unit}</span><ArrowUpRight size={14}/>
        </button>
      })}
      {usable.length<windows.length&&<small>没有有效样本的来源 · {windows.filter(w=>!w.analyzed).map(w=>w.source).join('、')}</small>}
      {findings.map(f=><p key={f.source+f.title+f.reference}><b>{f.title}</b> · {f.detail}<small>{f.source}</small></p>)}
      {brief.limitations?.[0]&&<small>{brief.limitations[0]}</small>}
    </div>:<p className="ast-abstract">{brief.text.split('\n').slice(2).filter(line=>!/^\[.*?\].*https?:\/\//.test(line)).slice(0,5).join('\n')}</p>}
    <details><summary>查看完整简报</summary><p>{brief.text}</p></details>
    <button className="fg-link" onClick={()=>go(obj.path)}><span>打开{studyId?'研究':'报告'}核对范围</span><ArrowUpRight size={15}/></button>
    {answer.links.length>0&&<details><summary>{answer.links.length} 组可追溯引用</summary><Links answer={answer} go={go}/></details>}
    <div className="ast-model">
      <button disabled={model.isPending} onClick={()=>model.mutate()}><Sparkles size={15}/>{model.isPending?'正在核验解读…':'按问题解读'}</button>
      <small>将问题和最多 24 段简报交给已配置的报告模型。会消耗 1 次助手额度和模型用量。</small>
      {model.isError&&<p role="alert">{formatApiError(model.error)}</p>}
      {model.data&&<><b>模型解读 · 请对照摘录</b>{model.data.points.map((p,i)=><details key={i}>
        <summary>{p.text} {p.sources.map(n=>'['+n+']').join(' ')}</summary>
        {model.data.samples.filter(s=>p.sources.includes(s.number)).map(s=><p key={s.number}>[{s.number}] {s.text}</p>)}
      </details>)}</>}
    </div>
  </>
}

function ReadResult({turn,tool,go,signedIn,studyId}:Pick<Props,'turn'|'go'|'signedIn'>&{tool:AssistantTool;studyId?:string}){
  const query=useQuery({
    queryKey:['assistant-result',turn.id,tool,studyId,signedIn],queryFn:({signal})=>readTool(turn,tool,studyId,signedIn,signal),
    retry:false,gcTime:0,refetchOnMount:'always',refetchOnWindowFocus:'always',
    refetchInterval:q=>q.state.data?.running&&!q.state.error?5000:false,
  })
  const result=query.data
  if(query.isPending) return <p role="status" className="ast-wait">正在{labels[tool]}…</p>
  if(query.isError||!result)return <div role="alert"><p>{formatApiError(query.error)}</p><button onClick={()=>void query.refetch()}><RefreshCw size={14}/>重新读取</button></div>
  return <div aria-live="polite">
    <h3>{result.title}</h3><p>{result.body}</p>
    {result.brief?<BriefReader answer={result} go={go} turn={turn} studyId={studyId}/>:<Links answer={result} go={go}/>}
  </div>
}

function useJob(id?:string){
  return useQuery({
    queryKey:['assistant-job',id],queryFn:()=>reportsApi.getRun(id!),enabled:Boolean(id),
    gcTime:0,retry:false,refetchOnMount:'always',refetchOnWindowFocus:'always',
    refetchInterval:q=>!q.state.error&&activeStates.includes(q.state.data?.run.state??'')?2400:false,
  })
}

function RunStatus({job,go}:{job:ReturnType<typeof useJob>;go:Props['go']}){
  const run=job.data?.run
  const cancel=useMutation({mutationFn:()=>reportsApi.actOnRun(run!.id,{action:'cancel'}),onSuccess:()=>job.refetch()})
  if(job.error)return <div role="alert"><p>{formatApiError(job.error)}</p><button onClick={()=>void job.refetch()}>重新读取任务</button></div>
  if(!run)return <p role="status">正在查询任务进度…</p>
  const studyId=typeof run.stepProgress.studyId==='string'?run.stepProgress.studyId:undefined
  const running=activeStates.includes(run.state)
  const accessible=run.dataAccess==='available'
  return <div className="ast-job">
    <strong role="status">{running?<RefreshCw size={15}/>:['ready','pure_data_ready'].includes(run.state)?<Check size={16}/>:null}{run.stageLabel||run.state}</strong>
    {run.errorMessage&&<p>{run.errorMessage}</p>}
    {!accessible&&<p>资料已不可访问，仅显示任务状态。</p>}
    {accessible&&studyId&&run.state==='ready'&&!run.reportId&&<button onClick={()=>go(studyPath(studyId))}>打开研究结果<ArrowUpRight size={15}/></button>}
    {accessible&&run.reportId&&<button className="fg-main" onClick={()=>go('/reports/'+run.reportId)}>阅读报告<ArrowUpRight size={15}/></button>}
    <button onClick={()=>go('/reports/runs/'+run.id)}>查看任务详情</button>
    {running&&!run.cancelRequested&&<button disabled={cancel.isPending} onClick={()=>cancel.mutate()}>取消任务</button>}
    {cancel.error&&<p role="alert">{formatApiError(cancel.error)}</p>}
  </div>
}

function Approval({turn,action,studyId,go,replace}:Pick<Props,'turn'|'go'|'replace'>&{action:AssistantWrite;studyId?:string}){
  const cache=useQueryClient()
  const {plan}=turn
  const confirm=useMutation({
    mutationFn:()=>liveFetch<{turn:AgentTurn}>('/assistant/turns/'+turn.id+'/confirm',{method:'POST',body:JSON.stringify({action,confirmed:true})}),
    retry:false,onSuccess:data=>{
      replace(data.turn)
      for(const key of ['projects','reportRuns','subscription'])void cache.invalidateQueries({queryKey:[key]})
    },
  })
  if(action!=='analyze'&&!studyId)return <div>
    <h3>需要已完成的研究</h3>
    <p>请在探索中打开一份研究，再保存或生成报告。</p>
    <button onClick={()=>go('/explore')}>前往探索<ArrowUpRight size={15}/></button>
  </div>
  const text=action==='analyze'?
    ['分析「'+plan.topic+'」',(plan.platform||'网站、Reddit 和 X')+' · '+(plan.days?'近 '+plan.days+' 天':'不限起始时间')+' · 截至 '+new Date(turn.createdAt).toLocaleString()+'。快速分析现有资料，样本上限 500，使用 1 次研究任务额度。']:
    action==='save'?['保存这份研究','已关联项目时沿用原项目，否则以研究主题新建私有项目。不会移动或重命名已有项目。']:
      ['从研究生成纯数据报告','使用这份快照生成电商研究报告，不发起采集或模型请求。使用 1 次研究任务额度。']
  return <div className="ast-approval">
    <h3>{text[0]}</h3><p>{text[1]}</p>
    {action!=='analyze'&&studyId&&<button onClick={()=>go(studyPath(studyId))}><FileSearch size={14}/>核对研究范围</button>}
    <button disabled={confirm.isPending} className="fg-main" onClick={()=>confirm.mutate()}>{confirm.isPending?'提交中…':'确认'+labels[action]}</button>
    {confirm.error&&<div role="alert"><p>{formatApiError(confirm.error)}</p><button onClick={()=>go('/settings?tab=quota')}>查看权益与用量</button></div>}
  </div>
}

export function ToolResults({turn,go,signedIn,replace}:Props){
  const [expanded,setExpanded]=useState(true)
  const analysis=useJob(turn.receipts.analyze?.runId)
  const generated=useJob(turn.receipts.generate?.runId)
  const run=!analysis.error?analysis.data?.run:undefined
  const {tools}=turn.plan
  const studyId=tools.includes('analyze')?
    run?.dataAccess==='available'&&run.state==='ready'&&typeof run.stepProgress.studyId==='string'?run.stepProgress.studyId:undefined:turn.plan.studyId
  const saved=turn.receipts.save?.projectId
  const delivered=!generated.error&&generated.data?.run.dataAccess==='available'?generated.data.run.reportId:undefined
  const actions=writes.filter(t=>tools.includes(t))
  const pending=actions.filter(t=>!turn.receipts[t]).length
  const running=turn.execution?.state==='running'
  const canRun=actions.length>1&&(!!turn.plan.studyId||actions.includes('analyze'))
  const [preview,setPreview]=useState(false)
  const sequence=useMutation({
    mutationFn:(action:'stop'|'execute')=>liveFetch<{turn:AgentTurn}>('/assistant/turns/'+turn.id+'/'+action,{
      method:'POST',body:JSON.stringify(action==='stop'?{}:{actions,confirmed:true}),
    }),
    retry:false,onSuccess:({turn:t})=>{replace(t);setPreview(false)},
  })
  const cost=actions.filter(t=>t!=='save'&&!turn.receipts[t]).length
  const hidden=(tool:AssistantTool)=>tools.includes('analyze')&&!studyId&&['brief','evidence','save','generate','schedule'].includes(tool)
  return <>
    {tools.length>1&&<div className="ast-plan">
      <button aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>{turn.plan.strategy==='model'?'模型规划':'执行步骤'} · {tools.length} 步{pending>0&&signedIn&&!running?' · '+pending+' 项需确认':''}<ChevronDown size={14}/></button>
      {expanded&&<ol>{tools.map(t=><li key={t} aria-current={running&&turn.execution?.step===t?'step':undefined}>{labels[t]}</li>)}</ol>}
      {signedIn&&canRun&&<div className="ast-sequence">
        {turn.execution&&<p role="status">{turn.execution.message}</p>}
        {delivered&&<button className="fg-main" onClick={()=>go('/reports/'+delivered)}>阅读报告<ArrowUpRight size={15}/></button>}
        {delivered&&saved&&<button onClick={()=>go('/projects?projectId='+saved)}>打开项目<ArrowUpRight size={15}/></button>}
        {running?<button disabled={sequence.isPending} onClick={()=>sequence.mutate('stop')}>停止后续步骤</button>:
          turn.execution?.state!=='completed'&&(pending>0||turn.execution?.state==='paused')&&<>
            {!preview?<button onClick={()=>setPreview(true)}>{turn.execution?'核对并继续':'一次确认连续执行'}</button>:
              <div className="ast-approval">
                <h3>确认执行{turn.plan.topic?'「'+turn.plan.topic+'」':''}</h3>
                {actions.includes('analyze')&&!turn.receipts.analyze&&<p>分析{turn.plan.platform||'网站、Reddit 和 X'}已有资料，{turn.plan.days?'近 '+turn.plan.days+' 天':'不限起始时间'}，截至 {new Date(turn.createdAt).toLocaleString()}。快速分析，上限 500。</p>}
                {studyId&&<button onClick={()=>go(studyPath(studyId))}>核对研究范围<ArrowUpRight size={14}/></button>}
                {actions.includes('save')&&!turn.receipts.save&&<p>沿用已关联项目，未关联时按研究主题新建私有项目。</p>}
                {actions.includes('generate')&&!turn.receipts.generate&&<p>从快照生成纯数据电商研究报告。</p>}
                <p>共需 {cost} 次研究任务额度。不会采集新数据、调用模型或发送邮件。关闭页面后仍会运行，退出登录或授权超过 24 小时后暂停。</p>
                <button className="fg-main" disabled={sequence.isPending} onClick={()=>sequence.mutate('execute')}>确认并连续执行</button>
                <button disabled={sequence.isPending} onClick={()=>setPreview(false)}>改为分步执行</button>
              </div>}
          </>}
        {sequence.error&&<p role="alert">{formatApiError(sequence.error)}</p>}
      </div>}
    </div>}
    {tools.filter(t=>!hidden(t)).map(tool=><section className="ast-step" key={tool}>
      {signedIn&&writes.includes(tool as AssistantWrite)?
        tool==='analyze'&&turn.receipts.analyze?<RunStatus job={analysis} go={go}/>:
        tool==='generate'&&turn.receipts.generate?delivered&&canRun?null:<RunStatus job={generated} go={go}/>:
        tool==='save'&&saved?delivered&&canRun?null:<button onClick={()=>go('/projects?projectId='+saved)}><Check size={16}/>已保存 · 打开项目<ArrowUpRight size={15}/></button>:
        running||preview||sequence.isPending?null:
        <Approval action={tool as AssistantWrite} turn={turn} studyId={studyId} go={go} replace={replace}/>:
        <ReadResult tool={tool} turn={turn} go={go} studyId={studyId} signedIn={signedIn}/>}
    </section>)}
  </>
}
