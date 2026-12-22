import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUp, ArrowUpRight, BookOpen, Expand, History, Plus, Sparkles, X } from 'lucide-react'
import { pageTarget, planTurn, type AgentTurn } from '../../../../packages/contracts/src/assistant'
import { liveFetch } from '../api/client'
import { formatApiError } from '../api/hooks'
import { ToolResults } from '../components/assistant/ToolResults'
import { UpgradeNudgeBanner } from '../components/UpgradeNudgeBanner'
import { guideFor } from '../lib/fieldGuide'
import '../styles/field.css'
import '../styles/assistant.css'

type Props = {
  path:string; signedIn:boolean; threadId?:string; select:(id?:string)=>void
  guest:AgentTurn[]; setGuest:(items:AgentTurn[])=>void
  go:(url:string)=>void; close?:()=>void
}
type HistoryData={turns:AgentTurn[]}

export function AssistantPage({path,signedIn,threadId,guest,setGuest,select,go,close}:Props) {
  const dialog=useRef<HTMLDialogElement>(null)
  const scroll=useRef<HTMLDivElement>(null)
  const cache=useQueryClient()
  const [draft,setDraft]=useState('')
  const [model,setModel]=useState(false)
  const [picked,setPicked]=useState<string>()
  const [history,setHistory]=useState(false)
  const thread=useQuery<HistoryData>({
    queryKey:['assistant-thread',threadId],enabled:signedIn&&!!threadId,gcTime:0,retry:false,refetchOnWindowFocus:'always',
    refetchInterval:q=>q.state.data?.turns.some(t=>t.execution?.state==='running')&&!q.state.error?2500:false,
    queryFn:({signal})=>liveFetch<HistoryData>('/assistant/threads/'+threadId,{signal,cache:'no-store'}),
  })
  const turns=signedIn?(!thread.error&&thread.data?.turns||[]):guest
  const latestTurn=turns.at(-1)
  const lesson=guideFor(path)
  const target=pageTarget(path)
  const object=target.reportId||target.reportPair||target.studyId||target.projectId
  const awaiting=!!threadId&&thread.isPending
  const replace=(turn:AgentTurn)=>{
    void cache.cancelQueries({queryKey:['assistant-thread',turn.threadId]})
    if(turn.execution)void cache.invalidateQueries({queryKey:['assistant-threads']})
    cache.setQueryData<HistoryData>(['assistant-thread',turn.threadId],data=>{
      const items=data?.turns??[]
      const idx=items.findIndex(t=>t.id===turn.id)
      if(idx<0)return {turns:[...items.slice(-49),turn]}
      return {turns:items.map(t=>t.id!==turn.id?t:{...turn,receipts:{...t.receipts,...turn.receipts}})}
    })
  }
  const ask=useMutation({
    mutationFn:async({question,useModel}:{question:string;useModel:boolean})=>{
      const id=crypto.randomUUID()
      const payload={id,threadId:threadId??crypto.randomUUID(),path,question,useModel,previousId:latestTurn?.id}
      if(!signedIn)return {...payload,createdAt:new Date().toISOString(),plan:planTurn(question,path),receipts:{}} as AgentTurn
      return (await liveFetch<{turn:AgentTurn}>('/assistant/turns',{method:'POST',body:JSON.stringify(payload)})).turn
    },
    retry:false,gcTime:0,
    onSuccess:(turn)=>{
      if(!signedIn)setGuest([...guest.slice(-11),turn])
      else{
        replace(turn)
        if(!threadId)select(turn.threadId)
        void cache.invalidateQueries({queryKey:['assistant-threads']})
        void cache.invalidateQueries({queryKey:['subscription']})
      }
      setPicked(turn.id)
      setHistory(false)
      setDraft('')
      setModel(false)
    },
  })
  const send=(s:string,useModel=false)=>{
    if(!s.trim()||ask.isPending||awaiting)return
    ask.mutate({question:s.trim(),useModel})
  }
  useEffect(()=>{
    const node=dialog.current
    if(node&&!node.open)node.showModal()
  },[])
  useEffect(()=>{if(scroll.current)scroll.current.scrollTop=scroll.current.scrollHeight},[turns.length,ask.isPending])
  const prompts=[target.reportPair?'对照已选报告':lesson.id==='explore'&&target.studyId?'总结当前探索结论':object?'读取本页简报':'本页能做什么？']
  if(target.evidenceId||object||latestTurn?.plan.studyId||latestTurn?.plan.reportIds?.length||latestTurn?.receipts.analyze)prompts.push('查看证据')
  if(lesson.id==='ai')prompts.push('AI 动态')
  else prompts.push('资讯简报')
  if(signedIn) {
    prompts.push('最近报告','任务进度')
    if(['reports','projects','news','ai','explore'].includes(lesson.id))prompts.push('创建计划')
    if(target.studyId||target.projectId||latestTurn?.receipts.analyze)prompts.push('保存到项目','生成报告')
    else if(!object)prompts.push('我的项目')
  }
  const actions=target.reportPair?['比较两份选品报告的痛点与指标差异','如何核对原始买家证据？']:lesson.id==='explore'&&target.studyId?['总结当前探索结论并列出 Listing 改进重点','把本次探索保存为研究并生成电商报告']:object?['读取本页简报并列出核心买家证据','查看任务进度和剩余额度']:
    !signedIn?['如何开展跨境选品与痛点研究？','近期行业聚焦简报','商业化套餐与配额说明']:
    lesson.id==='ai'?['列出本页的官方来源','AI 动态并创建计划']:
    ['调研「开放式耳机」，保存到项目并生成报告','对比最近两份选品研究报告','查看我的定时复盘和剩余额度']
  const panel=<div className="fg-chat">
    <header>
      <strong><Sparkles size={17}/>{close?'研究助手':threadId?'研究会话':'新会话'}</strong>
      {turns.length>1&&<button title="当前会话的问题" aria-label="当前会话的问题" aria-pressed={history} onClick={()=>setHistory(!history)}><History size={16}/>{turns.length}</button>}
      {(turns.length>0||thread.isError)&&<button aria-label="另起会话" title="另起会话" disabled={ask.isPending} onClick={()=>{select();setHistory(false);setPicked(undefined);ask.reset()}}><Plus size={17}/></button>}
      {close&&<><button aria-label="展开完整会话" onClick={()=>go('/assistant')}><Expand size={16}/></button><button aria-label="关闭助手" onClick={close}><X size={18}/></button></>}
    </header>
    <div className="fg-scroll" ref={scroll}>
      <button className="fg-context" onClick={()=>go('/docs?guide='+lesson.id)}><BookOpen size={14}/>{lesson.name}{target.topic?' · '+target.topic.slice(0,48):''}</button>
      {history&&turns.length>1?<div className="ast-turns"><h3>按当前权限重新读取</h3>
        {[...turns].reverse().map(t=><button key={t.id} className="fg-link" onClick={()=>{
          setPicked(t.id);
          setHistory(false);
          requestAnimationFrame(()=>document.getElementById('ast-turn-'+t.id)?.scrollIntoView({behavior:'smooth',block:'start'}));
        }}><span>{t.question}<small>{guideFor(t.path).name} · {new Date(t.createdAt).toLocaleString()}</small></span><ArrowUpRight size={15}/></button>)}
      </div>:awaiting?<p role="status">正在打开会话…</p>:thread.error?<div role="alert"><p>{formatApiError(thread.error)}</p><button onClick={()=>void thread.refetch()}>重新打开</button></div>:
        !turns.length&&!ask.isPending?<div className="ast-start">
          <h2>{target.reportPair?'这两份报告有哪些差异？':object?'这份资料能支持什么判断？':'想研究什么？'}</h2>
          <p>{target.reportPair?'我可以核对你选中的两份报告，匹配相同口径的指标。':object?'我可以读取已保存的结果，找出引用，或把研究整理成报告。':signedIn?'从已有资料开始。你可以一次提出多个要求，保存和生成前再确认。':'可以先了解产品用法或查看公开资讯。登录后可继续研究。'}</p>
          <div>{actions.map(s=><button className="fg-link" key={s} onClick={()=>send(s,model)}><span>{s}</span><ArrowUpRight size={15}/></button>)}</div>
        </div>:
        <div className="space-y-4">
          {turns.map((turnItem) => (
            <div key={turnItem.id} id={'ast-turn-'+turnItem.id} className={`space-y-2 border-b border-border/50 pb-3 last:border-b-0 ${picked===turnItem.id?'rounded-md ring-1 ring-signal/40 px-2 pt-2':''}`}>
              <div className="fg-question">{turnItem.question}</div>
              {turnItem.path!==path&&<small className="ast-prior">这条回答来自{guideFor(turnItem.path).name}。新问题会优先使用当前页面的资料。</small>}
              <ToolResults key={turnItem.id} turn={turnItem} go={go} signedIn={signedIn} replace={replace}/>
            </div>
          ))}
          {ask.isPending && (
            <div className="space-y-2">
              <div className="fg-question">{ask.variables.question}</div>
              <p role="status">{ask.variables.useModel?'正在向模型请求执行步骤…':'正在核对研究范围…'}</p>
            </div>
          )}
        </div>}
    </div>
    <div className="fg-composer">
      {ask.error && (
        <div role="alert">
          <p>{formatApiError(ask.error)}{ask.variables.useModel && <button onClick={() => send(ask.variables.question)}>改用标准模式</button>}</p>
          {signedIn && /(额度|配额|上限|权益|429|403|limit|quota)/i.test(formatApiError(ask.error)) && (
            <UpgradeNudgeBanner
              title="助手调用额度已触顶"
              description="升级 Pro 可将每日智能助手解读与规划额度提升 10 倍（50 次/日）。"
              onNavigate={go}
            />
          )}
        </div>
      )}
      <div className="ast-prompts">{signedIn&&draft.trim().length>=2&&<button type="button" disabled={ask.isPending||awaiting} onClick={()=>go('/explore?'+new URLSearchParams({view:'atlas',q:draft.trim()}))}>以此问题发起智能研究 ↗</button>}{prompts.map(s=><button key={s} disabled={ask.isPending||awaiting} onClick={()=>send(s,model)}>{s}</button>)}</div>
      <form onSubmit={e=>{e.preventDefault();send(draft,model)}}>
        <textarea rows={2} maxLength={600} value={draft} aria-label="问题" disabled={ask.isPending}
          placeholder={object?'例如，列出前三条退货相关原文依据':'输入选品或研究任务，例如「搜索 开放式耳机退货痛点」'} onChange={e=>setDraft(e.target.value)}
          onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();send(draft,model)}}}/>
        <button type="submit" className="fg-main" disabled={!draft.trim()||ask.isPending||awaiting} aria-label="发送"><ArrowUp size={18}/></button>
      </form>
      {signedIn?<footer>
        <button className="ast-toggle" role="switch" aria-checked={model} onClick={()=>setModel(!model)}><i/>模型规划</button>
        <small>{model?'发送输入框中的问题和页面类型给模型，消耗 1 次助手额度。':'标准模式不调用模型。问题和任务记录随账户保存。'}</small>
      </footer>:<small>访客仅在此窗口保留最近 12 个问题</small>}
    </div>
  </div>
  return close?<dialog className="fg-drawer" aria-label="研究助手" ref={dialog} onCancel={close} onClick={e=>{if(e.target===dialog.current)close()}}>{panel}</dialog>:<div className="fg-work">{panel}</div>
}
