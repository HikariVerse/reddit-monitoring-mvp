import { useContext, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { MessageSquare, Plus, Trash2 } from 'lucide-react'
import type {Conversation} from '../../../../../packages/contracts/src/assistant'
import { AssistantContext } from '../../lib/assistantContext'
import { liveFetch } from '../../api/client'
import { formatApiError } from '../../api/hooks'
import '../../styles/assistant-history.css'

export function AssistantHistory({onSelect,english=false}:{onSelect:()=>void;english?:boolean}){
  const context=useContext(AssistantContext)
  const cache=useQueryClient()
  const [removeId,setRemove]=useState<string>()
  const history=useQuery<{threads:Conversation[]}>({
    queryKey:['assistant-threads'],queryFn:({signal})=>liveFetch<{threads:Conversation[]}>('/assistant/threads',{signal,cache:'no-store'}),
    gcTime:0,retry:false,
    refetchInterval:q=>q.state.data?.threads.some(t=>t.running)&&!q.state.error?5000:false,
  })
  const remove=useMutation({
    mutationFn:(id:string)=>liveFetch('/assistant/threads/'+id,{method:'DELETE'}),
    onSuccess:(_,id)=>{
      if(context?.threadId===id)context.select()
      cache.removeQueries({queryKey:['assistant-thread',id]})
      void cache.invalidateQueries({queryKey:['assistant-threads']})
      setRemove(undefined)
    },
  })
  const select=(id?:string)=>{context?.select(id);setRemove(undefined);onSelect()}
  const list=history.data?.threads??[]
  return <div className="nav-group ast-history">
    <button className="nav-item" onClick={()=>select()}><Plus size={16}/>{english?'New conversation':'新建会话'}</button>
    <p className="nav-label">{english?'Recent conversations':'最近会话'}</p>
    {history.isPending&&<p role="status">{english?'Loading…':'正在加载…'}</p>}
    {history.error?<button onClick={()=>void history.refetch()}>{formatApiError(history.error)} · {english?'Retry':'重试'}</button>:
     !history.isPending&&!list.length?<p>{english?'Your first question will appear here.':'提问后可以在这里继续会话。'}</p>:
      list.map(t=><div className="ast-record" key={t.id}>
        <button type="button" title={t.question} className={'nav-item '+(t.id===context?.threadId?'is-active':'')} aria-current={t.id===context?.threadId?'page':undefined} onClick={()=>select(t.id)}>
          <MessageSquare size={14}/><span>{t.question}<small>{new Date(t.updatedAt).toLocaleDateString()} · {t.running?(english?'Running':'执行中'):t.count+(english?' turns':' 个问题')}</small></span>
        </button>
        <button className="ast-remove" aria-label={(english?'Delete ':'删除会话 ')+t.question} onClick={()=>{remove.reset();setRemove(t.id)}}><Trash2 size={14}/></button>
        {removeId===t.id&&<div className="ast-confirm">
          <p>{english?'Delete questions and stop future steps? Your projects and submitted tasks remain.':'删除会话并停止后续步骤？已创建的项目和提交的任务会保留。'}</p>
          <button onClick={()=>setRemove(undefined)}>{english?'Keep':'取消'}</button>
          <button disabled={remove.isPending} onClick={()=>remove.mutate(t.id)}>{english?'Delete':'确认删除'}</button>
          {remove.error&&<p role="alert">{formatApiError(remove.error)}</p>}
        </div>}
      </div>)}
  </div>
}
