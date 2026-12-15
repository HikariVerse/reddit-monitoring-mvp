import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { ArrowUp, ArrowUpRight, BookOpen, Expand, RefreshCw, Sparkles, X } from 'lucide-react'
import { liveFetch } from '../api/client'
import { formatApiError } from '../api/hooks'
import { guideFor } from '../lib/fieldGuide'
import { makeTurn, objectFor, resolveTurn, type Turn } from '../lib/assistant'
import '../styles/field.css'

type Props = {
  path:string; signedIn:boolean; turns:Turn[]; update:(t:Turn[])=>void
  go:(url:string)=>void; close?:()=>void
}
type Reading = {points:{text:string;sources:number[]}[];samples:{number:number;text:string}[]}

function Response({turn,go,signedIn}:{turn:Turn;go:Props['go'];signedIn:boolean}) {
  const query=useQuery({
    queryKey:['assistant',signedIn,turn],queryFn:({signal})=>resolveTurn(turn,signedIn,signal),
    retry:false,gcTime:0,refetchOnMount:'always',refetchOnWindowFocus:'always',
    refetchInterval:q=>q.state.data?.running&&!q.state.error?5000:false
  })
  const model=useMutation({
    mutationFn:()=>liveFetch<Reading>('/assistant/interpret',{method:'POST',body:JSON.stringify({...objectFor(turn.path),question:turn.question})}),
    retry:false,gcTime:0
  })
  const result=query.data
  if(query.isFetching&&!result) return <p role="status">正在读取{guideFor(turn.path).name}相关资料…</p>
  if(query.isError||!result)return <div role="alert"><p>{formatApiError(query.error)}</p><button onClick={()=>void query.refetch()}><RefreshCw size={14}/>重新读取</button></div>
  return <div aria-live="polite">
    <h3>{result.title}</h3><p>{result.body}</p>
    {result.brief&&<>
      <p>{result.brief.text.split('\n').slice(2).filter(line=>!/^\[.*?\].*https?:\/\//.test(line)).slice(0,4).join('\n')}</p>
      <details><summary>查看完整简报</summary><p>{result.brief.text}</p></details>
      <div className="fg-tip">
        <button disabled={model.isPending} onClick={()=>model.mutate()}><Sparkles size={15}/>{model.isPending?'正在核验解读…':'按问题解读'}</button>
        <small>将问题和最多 24 段简报发送给已配置的报告模型，可能产生用量。</small>
        {model.isError&&<p role="alert">{formatApiError(model.error)}</p>}
        {model.data&&<><b>模型解读 · 请对照摘录</b>{model.data.points.map((p,i)=><details key={i}>
          <summary>{p.text} {p.sources.map(n=>'['+n+']').join(' ')}</summary>
          {model.data.samples.filter(s=>p.sources.includes(s.number)).map(s=><p key={s.number}>[{s.number}] {s.text}</p>)}
        </details>)}</>}
      </div>
    </>}
    {result.links.map(({href,label,detail},i)=>{
      const link=<><span>{label}{detail&&<small>{detail}</small>}</span><ArrowUpRight size={15}/></>
      return /^https?:\/\//i.test(href)?<a className="fg-link" href={href} target="_blank" rel="noreferrer" key={i}>{link}</a>
        : /^\/(?!\/)/.test(href)?<button key={i} className="fg-link" onClick={()=>go(href)}>{link}</button>:null
    })}
  </div>
}

export function AssistantPage({path,signedIn,turns,update,go,close}:Props) {
  const dialog=useRef<HTMLDialogElement>(null)
  const [draft,setDraft]=useState('')
  const active=turns.at(-1)
  const lesson=guideFor(path)
  const target=objectFor(path)
  const ask=(s:string)=>{
    if(!s.trim())return
    update([...turns.slice(-11),makeTurn(s.trim(),path)])
    setDraft('')
  }
  useEffect(()=>{
    const node=dialog.current
    if(node&&!node.open)node.showModal()
  },[])
  const scroll=useRef<HTMLDivElement>(null)
  useEffect(()=>{if(scroll.current)scroll.current.scrollTop=0},[active])
  const prompts=[target?'读取本页简报':'本页能做什么？','资讯简报',...(signedIn?['最近报告','任务进度','我的项目']:[])]
  if(['reports','projects','news','ai','explore'].includes(lesson.id))prompts.push('创建计划')
  if(target?.kind==='study'||lesson.id==='projects')prompts.push('生成报告')
  const panel=<div className="fg-chat">
    <header><strong><Sparkles size={17}/>研究助手</strong>
      {turns.length>0&&<button onClick={()=>update([])}>清空</button>}
      {close&&<><button aria-label="展开完整会话" onClick={()=>go('/assistant')}><Expand size={16}/></button><button aria-label="关闭助手" onClick={close}><X size={18}/></button></>}
    </header>
    <div className="fg-scroll" ref={scroll}>
      <button className="fg-context" onClick={()=>go('/docs?guide='+lesson.id)}><BookOpen size={14}/>{lesson.name}</button>
      {!active?<><h2>{target?'先看这份资料的依据':'想从哪里开始？'}</h2>
        <p>{lesson.task} 可以询问操作方法，或选择下方任务读取平台资料。</p></>:
        <><div className="fg-question">{active.question}</div>
        <Response key={JSON.stringify(active)} turn={active} go={go} signedIn={signedIn}/></>}
      {turns.length>1&&<details><summary>之前的问题 · 按当前权限重新读取</summary>
        {turns.slice(0,-1).reverse().map((t,i)=><button key={i} className="fg-link" onClick={()=>update([...turns.filter(x=>x!==t),t])}>{guideFor(t.path).name} · {t.question}</button>)}</details>}
    </div>
    <div className="fg-composer">
      <div>{prompts.map(s=><button key={s} onClick={()=>ask(s)}>{s}</button>)}</div>
      <form onSubmit={e=>{e.preventDefault();ask(draft)}}>
        <input maxLength={180} value={draft} aria-label="问题" placeholder={target?'例如，样本中有哪些相反观点？':'搜索指南，或输入“资讯简报”'} onChange={e=>setDraft(e.target.value)}/>
        <button className="fg-main" disabled={!draft.trim()} aria-label="发送"><ArrowUp size={18}/></button>
      </form>
      <small>本次会话保留最近 12 个问题 · 仅在主动解读时调用模型</small>
    </div>
  </div>
  return close?<dialog className="fg-drawer" aria-label="研究助手" ref={dialog} onCancel={close} onClick={e=>{if(e.target===dialog.current)close()}}>{panel}</dialog>:<div className="fg-work">{panel}</div>
}
