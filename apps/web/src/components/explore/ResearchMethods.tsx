import {Check,LockKeyhole,CalendarRange,ChartLine,ChartNetwork,GitCompareArrows,Workflow,HandHeart,Lightbulb,Activity,MessageSquareQuote,ChartNoAxesCombined,FileCheck2,ScanSearch,Microscope,MessagesSquare,ArrowUpRight,BookOpenCheck,Network,Clock3} from 'lucide-react'
import {useI18n} from '../../i18n/translations'
import './research-methods.css'

export function MethodIllustration({index}:{index:number}){
 return <svg className="rm-figure" aria-hidden="true" viewBox="0 0 74 58" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
 {index===0?<g>
 <path d="M7 48h60M7 35h60M7 22h60" strokeDasharray="2 4" opacity=".32"/>
 {[12,22,14,28,37].map((h,i)=><rect key={i} x={11+i*11} y={48-h} width="7" height={h} rx="1.6" fill={i===4?'var(--rm-lime)':'currentColor'} fillOpacity={i===4?1:0.13} strokeOpacity=".6"/>)}
 <path d="m9 29 15-12 13 5L61 5m-8 0h8v8" strokeWidth="2.2"/>
 </g>:index===1?<g>
 <path d="M19 15h-6a3 3 0 0 0-3 3v31a3 3 0 0 0 3 3h29a3 3 0 0 0 3-3v-4" fill="currentColor" fillOpacity=".09"/>
 <rect x="17" y="6" width="37" height="39" rx="4" fill="var(--rm-bg)"/>
 <path d="M24 14h22M24 20h17M24 26h13M24 32h8"/>
 <circle cx="49" cy="33" r="13" fill="var(--rm-lime)"/><path d="m44 33 3 3 7-7m5 14 8 8" strokeWidth="2.6"/>
 </g>:<g>
 <path d="m11 18 24-9 26 9-4 24-25 8-21-13zM11 18l25 11 21 13M35 9l1 20-4 21M11 37l25-8 25-11" opacity=".7"/>
 {[[11,18],[35,9],[61,18],[57,42],[32,50],[11,37]].map(([cx,cy],i)=><circle key={i} cx={cx} cy={cy} r={i%2?4:3} fill="var(--rm-bg)"/>)}
 <circle cx="36" cy="29" r="10" fill="var(--rm-lime)"/><path d="M31 29h10m-5-5v10"/>
 </g>}
 </svg>
}

export function ResearchMethods({value,change,smart,deep,remaining}:{value:string,change:(value:string)=>void,smart:boolean,deep:boolean,remaining:number}){
 const {t}=useI18n()
 const methods=[
  {id:'data',title:t('Data analysis','数据分析'),desc:t('Volume, topics and sentiment','看规模、趋势与口碑'),icon:ChartNoAxesCombined,enabled:true,detail:t('14 statistical panels','14 类统计面板')},
  {id:'smart',title:t('Guided research','智能研究'),desc:t('Study reasons and exceptions','找原因、场景与反例'),icon:ScanSearch,enabled:smart,detail:t('Up to 300 excerpts','最多精读 300 条')},
  {id:'deep',title:t('Deep research','深度研究'),desc:t('Compare groups and decisions','跨组比较与决策验证'),icon:Microscope,enabled:deep,detail:t('Up to 1,350 excerpts','最多精读 1,350 条')}
 ]
 return <fieldset className="rm-methods">
 <legend className="explore-block-title">{t('Research method','研究方式')}</legend>
 <div className="rm-method-grid">{methods.map(({id,title,desc,detail,enabled},i)=>
  <label key={id} className={'rm-method'+(id===value?' is-picked':'')+(!enabled?' is-locked':'')}>
   <input type="radio" name="researchMethod" value={id} checked={id===value} disabled={!enabled} onChange={()=>change(id)}/>
   <MethodIllustration index={i}/>
   <span><strong>{title}</strong><span>{desc}</span><small>{enabled?detail:id==='deep'&&remaining===0?t('Limit reached','今日额度已用完'):t('Access required','需管理员开通')}</small></span>
   <i>{!enabled?<LockKeyhole size={14}/>:id===value?<Check size={13} strokeWidth={3}/>:null}</i>
  </label>)}</div></fieldset>
}

export function StudyTrail({items,more,open}:{items:{id:string;question:string;created_at:string;disposition:string}[],more?():void,open:(id:string,isData:boolean)=>void}){
 return <section className="rm-recent"><div><Clock3 size={16}/><strong>最近研究</strong></div>
 {items.map(s=>{
  const data=s.disposition==='data',ready=s.disposition==='approved',Icon=data?ChartNoAxesCombined:ready?FileCheck2:BookOpenCheck
  return <button key={s.id} type="button" onClick={()=>open(s.id,data)}><Icon size={16}/><span>{s.question}</span><small>{data?'数据分析':ready?'自动研究稿':'待复核'}</small><time>{s.created_at.slice(0,10)}</time><ArrowUpRight size={14}/></button>
 })}
 {more&&<button type="button" onClick={more}>显示更多研究</button>}</section>
}

export function StudyMeasures({quality,coverage}:{quality:{evidence:number;threads:number;sources:number;retained:number;pending?:number},coverage:number}){
 const values=[
  [MessagesSquare,'精读发言',quality.evidence,'含未通过核查的材料'],
  [Network,'独立讨论串',quality.threads,'同一串只计一次'],
  [BookOpenCheck,quality.pending?'已索引发言':'有事实的发言',quality.sources,'占精读发言 '+(quality.evidence?Math.round(quality.sources*100/quality.evidence)+'%':'—')],
  [quality.pending?ScanSearch:FileCheck2,quality.pending?'核查方向':'保留事实',quality.pending?coverage:quality.retained,quality.pending?'逐条核对原文':'一次发言可有多条事实']
 ] as const
 return <div className="rm-measures">{values.map(([Icon,label,n,sub])=><div key={label}><span><Icon size={16}/>{label}</span><strong>{n.toLocaleString()}</strong><small>{sub}</small></div>)}</div>
}

const views:Record<string,[typeof ChartLine,string]>={
 timeline:[CalendarRange,'按发言日期看分布'],segments:[ChartLine,'对照不同社区的讨论'],
 needs:[HandHeart,'按场景核查需求'],compare:[GitCompareArrows,'仅比较同一条件'],
 paths:[Workflow,'核对起因、行动与结果'],network:[ChartNetwork,'查看同条事实中的关联'],
 signals:[Activity,'查看分歧与反例'],stances:[MessageSquareQuote,'区分态度与亲历'],
 opportunities:[Lightbulb,'寻找值得验证的需求'],audit:[ScanSearch,'追溯证据与核验状态']
}
export function ResearchViews({items,current,change,disabled}:{items:[string,string,boolean][];current:string;change:(key:string)=>void;disabled:boolean}){
 if(items.length<2)return null
 return <div className="rm-views" role="group" aria-label="分析视角">{items.map(([key,label,ready])=>{
  const [Icon,caption]=views[key]||[ChartLine,'按讨论串查看']
  return <button key={key} type="button" aria-pressed={key===current} disabled={disabled} onClick={()=>change(key)}>
    <Icon size={22} strokeWidth={1.6}/><span><b>{label}</b><small>{ready?caption:'按需计算 · '+caption}</small></span>
  </button>
 })}</div>
}
export function ResearchSteps({percent}:{percent?:number}){
 const stages=[[0,'核对范围',ScanSearch],[6,'检索原声',MessagesSquare],[86,'分析与核验',ChartNetwork],[96,'保存成果',FileCheck2]] as const
 const n=percent??0
 return <ol className="rm-steps">{stages.map(([start,label,Icon],index)=>{
  const done=n>=(stages[index+1]?.[0]??100)
  return <li key={label} className={done?'is-done':n>=start?'is-current':''} aria-current={!done&&n>=start?'step':undefined}>
    {done?<Check size={21}/>:<Icon size={21}/>}<span>{label}</span></li>
 })}</ol>
}

