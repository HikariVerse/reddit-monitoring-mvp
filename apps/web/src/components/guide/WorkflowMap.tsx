import type { LucideIcon } from 'lucide-react'
import { ArrowRight,BookOpenCheck,Boxes,CalendarClock,ChartNoAxesCombined,ChartSpline,Check,ClipboardCheck,Clock3,Code2,Compass,
  Database,FileChartColumn,FileCheck2,FileDown,FileSearch,FolderOpenDot,GitCompareArrows,Globe2,Handshake,KeyRound,Layers3,Link2,
  ListChecks,MailCheck,MessageCircleQuestion,MousePointerClick,Newspaper,PanelRightOpen,RefreshCw,ScanSearch,Search,ShieldCheck,SlidersHorizontal,SquareCheckBig,UsersRound,Waypoints } from 'lucide-react'
import type { Lesson } from '../../lib/fieldGuide'
import './workflow-map.css'

const paths:Record<string,[LucideIcon,LucideIcon,LucideIcon]>={
  start:[MessageCircleQuestion,ScanSearch,FileCheck2],
  sources:[Database,SlidersHorizontal,Link2],
  explore:[Search,ChartSpline,FileSearch],
  projects:[FolderOpenDot,Layers3,RefreshCw],
  reports:[FileChartColumn,ClipboardCheck,FileDown],
  news:[Newspaper,Globe2,GitCompareArrows],
  ai:[CalendarClock,BookOpenCheck,ShieldCheck],
  assistant:[PanelRightOpen,ListChecks,Check],
  mcp:[KeyRound,Code2,ShieldCheck],
  automation:[Boxes,Clock3,MailCheck],
  quota:[UsersRound,ChartNoAxesCombined,Handshake],
  methods:[Database,SlidersHorizontal,ChartSpline],
  evidence:[Link2,FileSearch,SquareCheckBig],
  troubleshooting:[ScanSearch,Waypoints,MousePointerClick],
}
type Methods={id:string;name:string;steps:Lesson['steps']}
export function WorkflowMap({lesson,step,select}:{lesson:Methods;step:number;select:(index:number)=>void}){
  const icons=paths[lesson.id]??[Compass,MousePointerClick,FileCheck2]
  return <div className="fg-map workflow-map" role="group" aria-label={lesson.name}>
    <svg viewBox="0 0 600 80" preserveAspectRatio="none" aria-hidden="true" className="flow-track">
      {[100,300].map((x,i)=><path key={i} className={i<step?'is-past':''} d={'M'+x+' 40 H'+(x+200)} />)}
    </svg>
    {lesson.steps.map((name,index)=>{
      const Icon=icons[index]
      return <button type="button" key={name} aria-pressed={step===index} onClick={()=>select(index)}>
        <span className="flow-icon"><Icon size={21} strokeWidth={1.7}/></span>
        <span>{name}</span>
        {index<2&&<ArrowRight aria-hidden="true" size={17} className="flow-next"/>}
      </button>
    })}
  </div>
}
