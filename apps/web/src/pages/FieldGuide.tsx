import { useState } from 'react'
import { ArrowRight, BookOpen, ChevronRight, Compass, Library, Search, Sparkles } from 'lucide-react'
import { findLessons, guideFor, lessons, type Lesson } from '../lib/fieldGuide'
import '../styles/field.css'

export function PathMap({lesson, step, select}: {lesson:Lesson;step:number;select:(i:number)=>void}) {
  return <div className="fg-map" aria-label="选择步骤查看说明">
    <svg viewBox="0 0 600 80" preserveAspectRatio="none" aria-hidden="true">
      <path d="M100 40H500" stroke="currentColor" strokeDasharray="4 5" fill="none"/>
      <path d={`M100 40 H${100+step*200}`} stroke="currentColor" strokeWidth="2"/>
      {[200,400].map(x=><path key={x} d={`M${x-5} 34l6 6-6 6`} fill="none" strokeWidth="2" stroke="currentColor"/>)}
    </svg>
    {lesson.steps.map((s,i)=><button key={s} aria-pressed={step===i} onClick={()=>select(i)}><b>0{i+1}</b>{s}</button>)}
  </div>
}

export function FieldGuide({search,go,ask}:{search:string;go:(s:string)=>void;ask:()=>void}) {
  const [query,setQuery]=useState('')
  const [step,setStep]=useState(0)
  const current=guideFor('/docs?'+search)
  const results=findLessons(query)
  const choose=(l:Lesson)=>{setStep(0);setQuery('');go('/docs?guide='+l.id)}
  const next=lessons[(lessons.indexOf(current)+1)%lessons.length]
  return <div className="fg-root">
    <aside>
      <h2><Compass size={19}/>使用指南</h2>
      <label className="fg-search"><Search size={16}/><input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="搜索任务或术语" aria-label="搜索使用指南" onKeyDown={e=>{if(e.key==='Enter'&&results[0])choose(results[0])}}/></label>
      <nav aria-label="使用指南">{results.map((l,i)=><div key={l.id}>
        {!query && results[i-1]?.group!==l.group && <small>{l.group}</small>}
        <button aria-current={current===l?'page':undefined} onClick={()=>choose(l)}>{l.name}{current===l&&<ChevronRight size={14}/>}</button>
      </div>)}{!results.length&&<p>没有匹配项。试试「配额」或「报告」。</p>}</nav>
      <button onClick={()=>go('/docs?library=1')}><Library size={15}/>功能说明、公告与条款</button>
      <button onClick={()=>go('/guide')}><BookOpen size={15}/>图解操作手册</button>
    </aside>
    <article key={current.id}>
      <header><span>{current.group} / {String(lessons.indexOf(current)+1).padStart(2,'0')}</span><button onClick={ask}><Sparkles size={15}/>问助手</button></header>
      <h1>{current.name}</h1>
      <p>{current.task}</p>
      <PathMap lesson={current} step={step} select={setStep}/>
      {current.notes.map((n,i)=><section key={n} data-active={i===step}>
        <h3>{current.steps[i]}</h3><p>{n}</p>
      </section>)}
      <div className="fg-tip">{current.limit}</div>
      <footer><button className="fg-main" onClick={()=>go(current.path)}>{current.id==='start'?'试用跑鞋检索':'打开'+current.name}<ArrowRight size={16}/></button>
      <button onClick={()=>choose(next)}>下一篇 · {next.name}<ChevronRight size={15}/></button></footer>
    </article>
  </div>
}
