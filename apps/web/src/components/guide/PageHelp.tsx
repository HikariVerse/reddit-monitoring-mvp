import {useState} from 'react'
import {ArrowUpRight,BookText,ChevronDown,Keyboard,Sparkles} from 'lucide-react'
import {Drawer,DrawerBody,DrawerContent,DrawerDescription,DrawerFooter,DrawerHeader,DrawerTitle} from '../ui/drawer'
import {useI18n} from '../../i18n/translations'
import {guideFor,guidePath,relatedLessons} from '../../lib/fieldGuide'
import {chapters} from '../../lib/guideChapters'
import {WorkflowMap} from './WorkflowMap'
import './page-help.css'

type Props={path:string;open:boolean;close:()=>void;go:(path:string)=>void;ask:()=>void}

export function PageHelp({path,open,close,go,ask}:Props){
  const {t}=useI18n()
  const [step,setStep]=useState(0)
  const lesson=guideFor(path)
  const reading=chapters[lesson.id]??[]
  const visit=(href:string)=>{close();go(href)}
  return <Drawer open={open} onOpenChange={visible=>{if(!visible)close()}}>
    <DrawerContent className="page-guide" closeLabel={t('Close help','关闭帮助')}>
      <DrawerHeader><div>
        <small>{t('Page guide','本页指南')} · {lesson.group}</small>
        <DrawerTitle>{lesson.name}</DrawerTitle>
        <DrawerDescription>{lesson.task}</DrawerDescription>
      </div></DrawerHeader>
      <DrawerBody>
        <WorkflowMap lesson={lesson} step={step} select={setStep}/>
        <div className="pg-step" aria-live="polite">
          <b>{lesson.steps[step]}</b><p>{lesson.notes[step]}</p>
        </div>
        <p>{lesson.limit}</p>
        {reading.map(c=><details key={c.id}>
          <summary>{c.title}<ChevronDown size={15}/></summary>
          <p>{c.answer}</p>
          <button type="button" className="pg-link" onClick={()=>visit(guidePath(lesson,c.id))}>
            {t('Read this section','打开对应段落')}<ArrowUpRight size={14}/>
          </button>
        </details>)}
        <details><summary><Keyboard size={16}/>{t('Keyboard shortcuts','键盘快捷键')}<ChevronDown size={15}/></summary>
          {[[t('Command palette','打开命令面板'),'Ctrl / ⌘ + K'],[t('Toggle sidebar','切换侧栏'),'['],[t('Page guide','打开本页指南'),'?'],[t('Close current overlay','关闭当前浮层'),'Esc']].map(([label,k])=>
            <div className="pg-key" key={k}>{label}<kbd>{k}</kbd></div>)}
        </details>
        <div className="pg-related"><b>{t('Related guides','相关指南')}</b>
          {relatedLessons(lesson).map(l=><button type="button" className="pg-link" key={l.id} onClick={()=>visit(guidePath(l))}>
            {l.name}<ArrowUpRight size={14}/></button>)}
        </div>
      </DrawerBody>
      <DrawerFooter>
        <button type="button" className="ds-btn ds-btn--ghost" onClick={()=>visit(guidePath(lesson))}><BookText size={15}/>{t('Full guide','完整指南')}</button>
        {path.split('?')[0]!=='/assistant'&&<button type="button" className="ds-btn ds-btn--brand" onClick={()=>{close();ask()}}><Sparkles size={15}/>{t('Ask assistant','问页面助手')}</button>}
      </DrawerFooter>
    </DrawerContent>
  </Drawer>
}
