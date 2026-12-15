import { createContext, useContext, useLayoutEffect } from 'react'
import { assistantPath } from '../../../../packages/contracts/src/assistant'

/** The mounted page owns its live selection. Only the allowlisted snapshot taken at open time leaves the page. */
type Selection = {route:string; params: Record<string,string|null|undefined>}
export const AssistantContext = createContext<{
  register:(value:Selection)=>(()=>void)
  threadId?:string
  select:(id?:string)=>void
} | null>(null)

export function useAssistantSelection(route:string, params:Selection['params']) {
  const register=useContext(AssistantContext)?.register
  const serialized=JSON.stringify(params,(_key,v)=>v===undefined?null:v)
  useLayoutEffect(()=>{
    return register?.({route,params:JSON.parse(serialized)})
  },[register,route,serialized])
}

export function snapshot(path:string, selection:Selection|null) {
  const [route,raw]=path.split('?')
  if(selection?.route!==route) return assistantPath(path)
  const q=new URLSearchParams(raw)
  for (const [key,value] of Object.entries(selection.params)) {
    if(value)q.set(key,value)
    else q.delete(key)
  }
  return assistantPath(route+'?'+q)
}
export type {Selection}
