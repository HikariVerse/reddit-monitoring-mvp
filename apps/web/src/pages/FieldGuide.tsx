import {useEffect,useRef,useState} from 'react'
import {ArrowRight,BookOpen,Check,ChevronRight,Compass,Copy,FileText,Library,Link2,Menu,Search,Sparkles,X} from 'lucide-react'
import {guideFor,guidePath,guideSection,lessons,relatedLessons,searchLessons,type Lesson,type LessonHit} from '../lib/fieldGuide'
import {chapters,type Chapter} from '../lib/guideChapters'
import {WorkflowMap} from '../components/guide/WorkflowMap'
import {renderMarkdown} from '../lib/markdown'
import {useAssistantSelection} from '../lib/assistantContext'
import '../styles/field.css'
import '../styles/guide-reader.css'

type Go=(path:string,options?:{replace?:boolean})=>void

function CopySample({code}:{code:NonNullable<Chapter['code']>}) {
  const [result,setResult]=useState<'copied'|'manual'>()
  const source=code.source.replace('{origin}',location.origin)
  return <div className="gr-code">
    <div><span>{code.label}</span>
      <button type="button" onClick={async()=>{
        try{await navigator.clipboard.writeText(source);setResult('copied')}catch{setResult('manual')}
      }}>{result==='copied'?<Check size={15}/>:<Copy size={15}/>} {result==='copied'?'已复制':'复制示例'}</button>
    </div>
    <pre tabIndex={0}><code>{source}</code></pre>
    {result==='manual'&&<span role="status">未能写入剪贴板，请在上方选中并复制。</span>}
  </div>
}

function GuideNav({current,choose,go}:{current:Lesson;choose:(hit:LessonHit)=>void;go:Go}) {
  const [query,setQuery]=useState('')
  const [menu,setMenu]=useState(false)
  const search=useRef<HTMLInputElement>(null)
  const q=query.trim()
  const hits=searchLessons(q)
  const open=(hit:LessonHit)=>{setQuery('');setMenu(false);choose(hit)}
  useEffect(()=>{
    const shortcut=(event:KeyboardEvent)=>{
      if(event.key!=='/'||event.ctrlKey||event.altKey||event.metaKey||
        (event.target as Element)?.closest('input,textarea,[contenteditable],dialog,[role=dialog]'))return
      event.preventDefault()
      search.current?.focus()
    }
    window.addEventListener('keydown',shortcut)
    return ()=>window.removeEventListener('keydown',shortcut)
  },[])
  return <aside className={'gr-nav'+(menu||q?' is-open':'')}>
    <h2><Compass size={19}/>使用指南</h2>
    <div className="gr-tools">
      <button type="button" className="gr-menu" aria-label="文章目录" aria-expanded={menu} onClick={()=>setMenu(!menu)}>
        {menu?<X size={18}/>:<Menu size={18}/>}
      </button>
      <label className="fg-search"><Search size={16}/>
        <input type="search" ref={search} value={query} onChange={e=>setQuery(e.target.value)} placeholder="搜索任务或术语"
          aria-label="搜索使用指南" maxLength={120} onKeyDown={e=>{
            if(e.nativeEvent.isComposing)return
            if(e.key==='Enter'&&q&&hits[0])open(hits[0])
            if(e.key==='Escape'){setQuery('');setMenu(false)}
          }}/>
        {!query&&<kbd>/</kbd>}
      </label>
    </div>
    {q&&<small role="status">{hits.length?'相关主题 · '+hits.length:'没有匹配内容。试试「配额」或「报告」。'}</small>}
    <div className="gr-index">
      <nav aria-label="使用指南">{hits.map((hit,i)=>{
        const l=hit.lesson
        return <div key={l.id}>
          {!q&&hits[i-1]?.lesson.group!==l.group&&<small>{l.group}</small>}
          <button type="button" aria-current={current===l?'page':undefined} onClick={()=>open(hit)}>
            <span>{l.name}{q&&hit.part&&<small>{hit.heading}</small>}</span>
            {current===l&&<ChevronRight size={14}/>}
          </button>
        </div>
      })}</nav>
      <button type="button" onClick={()=>go('/docs?library=1')}><Library size={15}/>功能说明、公告与条款</button>
      <button type="button" onClick={()=>go('/guide')}><BookOpen size={15}/>图解操作手册</button>
    </div>
  </aside>
}

function Article({lesson,part,go,ask}:{lesson:Lesson;part?:string;go:Go;ask:()=>void}){
  const [active,setActive]=useState(part||'step-1')
  const [copied,copy]=useState<'yes'|'manual'>()
  const [step,setStep]=useState(part?.startsWith('step-')?Number(part.slice(5))-1:0)
  const main=useRef<HTMLElement>(null)
  const reading=chapters[lesson.id]??[]
  const related=relatedLessons(lesson)
  const sections=[...lesson.steps.map((title,i)=>({id:'step-'+(i+1),title})),...reading]
  const next=lessons[(lessons.indexOf(lesson)+1)%lessons.length]
  useAssistantSelection('/docs',{part:active})
  const pick=(id:string)=>{
    copy(undefined)
    if(id===part)document.getElementById('gr-'+id)?.scrollIntoView({block:'start'})
    else go(guidePath(lesson,id),{replace:true})
  }
  useEffect(()=>{
    const target=part&&document.getElementById('gr-'+part)
    if(!target)return
    const frame=requestAnimationFrame(()=>{
      setActive(part)
      if(part.startsWith('step-'))setStep(Number(part.slice(5))-1)
      const bounds=target.getBoundingClientRect()
      if(!part.startsWith('step-') || bounds.top<82 || bounds.bottom>window.innerHeight)target.scrollIntoView({block:'start'})
      target.focus({preventScroll:true})
    })
    return ()=>cancelAnimationFrame(frame)
  },[part])
  useEffect(()=>{
    const nodes=main.current?.querySelectorAll<HTMLElement>('[data-section]')
    if(!nodes?.length)return
    const observer=new IntersectionObserver(entries=>{
      const hit=entries.find(entry=>entry.isIntersecting)
      if(hit)setActive((hit.target as HTMLElement).dataset.section!)
    },{rootMargin:'-12% 0px -62% 0px'})
    nodes.forEach(node=>observer.observe(node))
    return ()=>observer.disconnect()
  },[])
  const link=new URL(guidePath(lesson,active),location.origin).href
  const copySection=async()=>{try{await navigator.clipboard.writeText(link);copy('yes')}catch{copy('manual')}}
  return <>
    <article ref={main}>
      <header><span>{lesson.group} <ChevronRight size={14}/> 使用指南</span>
        <button type="button" onClick={ask}><Sparkles size={15}/>问助手</button>
      </header>
      <h1>{lesson.name}</h1>
      <p>{lesson.task}</p>
      <div className="gr-flow">
        <WorkflowMap lesson={lesson} step={step} select={i=>pick('step-'+(i+1))}/>
      </div>
      {lesson.notes.map((note,i)=>
        <section key={i} data-active={step===i} className="gr-step" data-section={'step-'+(i+1)} id={'gr-step-'+(i+1)} tabIndex={-1}>
          <h3><span>0{i+1}</span>{lesson.steps[i]}</h3><p>{note}</p>
        </section>)}
      <div className="fg-tip">{lesson.limit}</div>
      <div className="gr-primary">
        <button type="button" className="fg-main" onClick={()=>go(lesson.path)}>
          {lesson.id==='start'?'试用跑鞋检索':lesson.id==='troubleshooting'?'查看任务记录':'前往操作'}<ArrowRight size={16}/>
        </button>
        <button type="button" onClick={copySection}>{copied==='yes'?<Check size={15}/>:<Link2 size={15}/>}{copied==='yes'?'链接已复制':'复制段落链接'}</button>
      </div>
      {copied==='manual'&&<input className="gr-manual" aria-label="段落链接" readOnly value={link} onFocus={e=>e.target.select()}/>}
      <div className="gr-reading">
        {reading.map(item=><section id={'gr-'+item.id} data-section={item.id} key={item.id} tabIndex={-1}>
          <h2>{item.title}</h2><p>{item.answer}</p>
          {item.details&&<div className="gr-markdown" dangerouslySetInnerHTML={{__html:renderMarkdown(item.details)}}/>}
          {item.code&&<CopySample code={item.code}/>}
          {item.action&&<button type="button" className="gr-action" onClick={()=>go(item.action![1])}>{item.action[0]}<ArrowRight size={15}/></button>}
        </section>)}
      </div>
      <div className="gr-related"><h2>相关指南</h2>
        {related.map(l=><button type="button" key={l.id} onClick={()=>go(guidePath(l))}>
          <FileText size={17}/><span>{l.name}<small>{l.task}</small></span><ChevronRight size={16}/>
        </button>)}
      </div>
      <footer>
        <button type="button" onClick={()=>window.scrollTo({top:0})}>回到顶部</button>
        <button type="button" onClick={()=>go(guidePath(next))}>下一篇 · {next.name}<ChevronRight size={15}/></button>
      </footer>
    </article>
    <div className="gr-toc" role="navigation" aria-label="文章内导航">
      <b>本文目录</b>
      {sections.map(s=><button key={s.id} type="button" aria-current={s.id===active?'location':undefined} onClick={()=>pick(s.id)}>{s.title}</button>)}
      <button type="button" className="gr-copy" onClick={copySection}><Link2 size={14}/>{copied==='yes'?'链接已复制':'复制段落链接'}</button>
      {copied==='manual'&&<input aria-label="复制当前段落" readOnly value={link} onFocus={e=>e.target.select()}/>}
    </div>
  </>
}

export function FieldGuide({search,go,ask}:{search:string;go:Go;ask:()=>void}) {
  const current=guideFor('/docs?'+search)
  const {part}=guideSection(current,new URLSearchParams(search).get('part'))
  return <div className="fg-root gr-reader">
    <GuideNav current={current} choose={hit=>go(guidePath(hit.lesson,hit.part))} go={go}/>
    <Article key={current.id} lesson={current} part={part} go={go} ask={ask}/>
  </div>
}
