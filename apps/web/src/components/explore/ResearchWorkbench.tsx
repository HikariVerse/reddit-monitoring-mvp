import {useState} from 'react'
import {useExploreStudy} from '../../api/exploreStudy'
import {ExplorePanelCard} from './ExplorePanelCard'
import {ExploreEvidenceModal} from './ExploreEvidenceModal'
import {EXPLORE_SHORT_NAMES} from './explorePanelMeta'
import type {ExplorePanelId} from '../../../../../packages/contracts/src/explore'
import './explore-modern.css'

type Section={label:string,question:string,panels:ExplorePanelId[],operators:string[]}
export const sections:Section[]=[
 {label:'研究总览',question:'这份研究覆盖了多少讨论？',panels:['P01','P02'],operators:['audit']},
 {label:'市场与趋势',question:'讨论集中在哪些社区和时段？',panels:['P03','P06','P07','P08'],operators:['timeline','segments']},
 {label:'用户与需求',question:'用户在什么情境中提出需求？',panels:['P10','P04','P05'],operators:['needs','segments']},
 {label:'品牌与竞品',question:'哪些产品在同一场景下被比较？',panels:['P13','P14'],operators:['compare','network']},
 {label:'行为与决策',question:'从考虑到实际行动，用户经历了什么？',panels:['P12','P11'],operators:['paths','network']},
 {label:'机会与风险',question:'哪些线索值得验证，哪些存在分歧？',panels:['P09','P11'],operators:['opportunities','signals','stances']},
 {label:'证据中心',question:'判断来自哪些原话，有没有反例？',panels:['P02'],operators:['audit','stances']}
]
export function ResearchNav({value,change}:{value:number,change:(index:number)=>void}){
 return <nav className="ax-nav" aria-label="研究视角">{sections.map(({label},i)=>
  <button key={label} aria-current={i===value?'page':undefined} onClick={()=>change(i)}>{label}</button>)}</nav>
}
export function Statistics({id,view,go}:{id:string,view:number,go:(url:string)=>void}){
 const query=useExploreStudy(id),base=query.data?.response
 const [active,select]=useState(''),[selected,show]=useState<{evidenceId:string,title:string}>()
 const [source,pick]=useState('')
 if(!base)return <p role="status">{query.isPending?'读取统计样本…':'该样本已过期或来源权限已变更。'}</p>
 const choices=base.platformStudies?.filter(p=>p.study)??[]
 const data=choices.find(x=>x.platform===source)?.study??choices[0]?.study??base
 const panels=sections[view].panels
 const visible=panels.flatMap(pid=>data.panels.filter(p=>p.panel_id===pid))
 const panel=visible.find(p=>p.panel_id===active)??visible[0]
 return <div className="ax-stat-panel">
 <div className="ax-row"><strong>数据分析 · {data.sourceProfile.analyzedDocuments} 篇</strong>
 <small>{data.sourceProfile.sourceLabel} · 统计样本单独计数</small>
 <button onClick={()=>go('/explore?view=basic&studyId='+encodeURIComponent(id))}>全部面板与高级工具 ↗</button></div>
 {choices.length>1&&<div className="ax-row">{choices.map(x=><button key={x.platform} aria-pressed={data===x.study} onClick={()=>pick(x.platform)}>{x.platform}</button>)}</div>}
 {panel?<><div className="ax-row">{visible.map(p=><button key={p.panel_id} className={panel===p?'chosen':''} onClick={()=>select(p.panel_id)}>{EXPLORE_SHORT_NAMES[p.panel_id]}</button>)}</div>
 <div className="ex-bento-grid"><div className="ex-bento-item ex-bento-wide">
 <ExplorePanelCard key={data.studyId+panel.panel_id} panel={panel} query={data.query} sourceProfile={data.sourceProfile} generatedAt={data.generatedAt}
  calendar={data.panels.find(p=>p.panel_id==='P01')?.metrics.find(m=>m.metric_id==='SL01')?.data}
  studyId={data.studyId} onOpenEvidence={(evidenceId,title)=>show({evidenceId,title})}/>
 </div></div></>:<p>该来源没有生成当前视角的统计项。可查看其他视角或完整样本。</p>}
 {selected&&<ExploreEvidenceModal {...selected} studyId={data.studyId} panels={data.panels} sampleCount={data.sourceProfile.analyzedDocuments} onClose={()=>show(undefined)}/>}
 </div>
}
