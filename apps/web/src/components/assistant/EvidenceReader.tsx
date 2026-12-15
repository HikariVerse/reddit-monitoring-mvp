import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowUpRight, Check, Search, Sparkles, Square } from 'lucide-react'
import { liveFetch, liveResponse } from '../../api/client'
import { formatApiError } from '../../api/hooks'
import { describeStep, highlightedWords, readInvestigation, type Catalog, type Passage, type Progress, type Reading } from '../../lib/evidenceReading'
import '../../styles/evidence-reader.css'

type Props={kind:string;id:string;question:string;go:(url:string)=>void}

function Excerpt({item,go}:{item:Passage;go:Props['go']}){
  return <figure>
    <figcaption>
      <span>[{item.number}] {item.source}{item.day?' · '+item.day:''}</span>
      <button type="button" onClick={()=>go(item.href)}>查看出处<ArrowUpRight size={13}/></button>
    </figcaption>
    <blockquote>{highlightedWords(item.text,item.matches).map((word,i)=>i%2?<mark key={i}>{word}</mark>:word)}</blockquote>
  </figure>
}
function LocalResults({data,go}:{data:Catalog;go:Props['go']}){
  return <div>
    <small>{data.sampled?'抽取的 ':''}{data.catalog} 段可见摘录 · {data.samples.some(s=>s.matches?.length)?'优先展示匹配词和近义表达，请结合上下文核对。':'未找到直接匹配，以下节选可帮助调整检索词。'}</small>
    {data.samples.slice(0,2).map(item=><Excerpt item={item} go={go} key={item.number}/>)}
    {data.samples.length>2&&<details>
      <summary>再看 {data.samples.length-2} 段摘录</summary>
      {data.samples.slice(2).map(item=><Excerpt item={item} go={go} key={item.number}/>)}
    </details>}
    {data.more.length>0&&<details>
      <summary>补充材料 · {data.more.length} 段</summary>
      <small>优先查看有转折或否定措辞的原话，判断是否存在不同体验。</small>
      {data.more.map(item=><Excerpt item={item} go={go} key={item.number}/>)}
    </details>}
  </div>
}

export function EvidenceReader({kind,id,question,go}:Props){
  const [draft,setDraft]=useState(question)
  const [catalog,setCatalog]=useState<Catalog>()
  const [consent,setConsent]=useState(false)
  const [answer,setAnswer]=useState<Reading>()
  const [steps,setSteps]=useState<Progress[]>([])
  const [error,setError]=useState('')
  const [busy,setBusy]=useState<'local'|'model'>()
  const current=useRef<AbortController|null>(null)
  const cache=useQueryClient()
  const valid=draft.trim().length>0
  useEffect(()=>()=>{current.current?.abort();current.current=null},[])
  function stop(){
    current.current?.abort()
    current.current=null
    setBusy(undefined)
    setError(busy==='model'?'已停止后续步骤。已提交的模型请求可能消耗用量。':'')
  }
  async function read(mode:'local'|'model'){
    if(current.current||!valid)return
    const controller=new AbortController()
    current.current=controller
    const {signal}=controller
    setBusy(mode)
    setSteps([])
    setError('')
    setConsent(false)
    setAnswer(undefined)
    const input={kind,id,question:draft.trim()}
    try{
      if(mode==='local'){
        const data=await liveFetch<Catalog>('/assistant/passages',{method:'POST',body:JSON.stringify(input),signal})
        if(!signal.aborted)setCatalog(data)
      }else{
        const response=await liveResponse('/assistant/investigate',{method:'POST',signal,body:JSON.stringify({...input,operationId:crypto.randomUUID(),confirmed:true})})
        const result=await readInvestigation(response,event=>{
          if(!signal.aborted)setSteps(all=>[...all,event])
        })
        if(!signal.aborted)setAnswer(result)
      }
    }catch(e){
      if(!signal.aborted){
        setCatalog(undefined)
        setError(formatApiError(e))
        void cache.invalidateQueries({queryKey:['assistant-result']})
      }
    }finally{
      if(mode==='model')void cache.invalidateQueries({queryKey:['subscription']})
      if(current.current===controller){current.current=null;setBusy(undefined)}
    }
  }
  return <div className="ast-reader">
    <label>在这份{kind==='study'?'研究':'报告'}中追问
      <input name="followup" disabled={!!busy} maxLength={600} value={draft} placeholder="例如，退货的原因有哪些？"
        onKeyDown={event=>{if(event.key==='Enter'&&!event.nativeEvent.isComposing){event.preventDefault();void read('local')}}}
        onChange={event=>{setDraft(event.target.value);setError('');setSteps([]);setCatalog(undefined);setAnswer(undefined);setConsent(false)}}/>
    </label>
    <div className="ast-reader-tools">
      {busy?<button onClick={stop}><Square size={13}/>停止{busy==='model'?'解读':'查找'}</button>:<>
        <button disabled={!valid} onClick={()=>void read('local')}><Search size={15}/>查找相关原文</button>
        <button aria-expanded={consent} disabled={!valid} onClick={()=>setConsent(!consent)}><Sparkles size={15}/>深读证据</button>
      </>}
    </div>
    {consent&&<div className="ast-approval">
      <strong>允许模型检索和核验这份材料？</strong>
      <p>将问题、标题和最多 12 段摘录提交给平台配置的报告模型。最多 4 次模型调用，共使用 1 次助手额度。请勿提交敏感内容。</p>
      <button className="fg-main" onClick={()=>void read('model')}>确认深读</button>
      <button onClick={()=>setConsent(false)}>取消</button>
    </div>}
    {busy==='local'&&<small role="status">正在按问题查找摘录…</small>}
    {busy==='model'&&<p role="status">{steps.length?describeStep(steps.at(-1)!):'检查资料和权限…'}</p>}
    {error&&<p role="alert">{error}</p>}
    {steps.length>0&&<details className="ast-trace">
      <summary>查看执行过程 · {steps.length} 条记录</summary>
      <ol>{steps.map((event,i)=><li key={i}>{describeStep(event)}</li>)}</ol>
    </details>}
    {answer&&<div className="ast-findings">
      <strong><Check size={15}/>模型解读 · 已由模型复核引用</strong>
      <small>依据 {answer.reviewed} / {answer.catalog} 段候选摘录{answer.sampled?' · 抽样结果不代表整体分布':''}。展开结论核对出处。</small>
      {answer.points.map((point,i)=><details key={i} open={i===0}>
        <summary>{point.text} <b>{point.sources.map(n=>'['+n+']').join(' ')}</b></summary>
        {answer.samples.filter(item=>point.sources.includes(item.number)).map(item=><Excerpt key={item.number} item={item} go={go}/>)}
      </details>)}
    </div>}
    {catalog&&!busy&&!answer&&<LocalResults data={catalog} go={go}/>}
    {!busy&&!consent&&!answer&&!catalog&&!error&&<small>查找原文只使用当前可见的资料，不消耗模型用量。</small>}
  </div>
}
