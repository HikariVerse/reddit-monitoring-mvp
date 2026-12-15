import { useState } from 'react'
import { ArrowRight,BookOpen,Check,ChevronRight,X } from 'lucide-react'
import { useI18n } from '../../i18n/translations'
import { WorkflowMap } from './WorkflowMap'

type RouteStep=[string,string,string,string]
type Route={
  key:string; name:string; example:string; stages:[RouteStep,RouteStep,RouteStep]
}
function routes(t:(en:string,zh:string)=>string):Route[]{
  return [
    {key:'start',name:t('Market research','市场研究'),example:'start',stages:[
      [t('Choose a topic','确定选题'),t('Start with “running shoes”. This example only fills the search box. Results depend on your available sources.','用「running shoes」查找跑鞋讨论。示例只会预填关键词，你可以先调整时间和来源。'),t('Try a search','试用跑鞋检索'),'/explore?q=running%20shoes'],
      [t('Review evidence','核查样本'),t('Read a thread in context. Check whether a question about sizing comes from a buyer or a prospective customer.','打开讨论，区分购买前咨询和使用后评价。再找一条相反的意见，检查它们是否来自同一个讨论串。'),t('How to read charts','查看读图示例'),'/docs?guide=explore'],
      [t('Create a report','生成报告'),t('Save a snapshot and use its report action to keep the same sample. Check evidence links before sharing.','在探索结果里保存快照，再用同一份样本生成报告。分享前请抽查引用能否回到原文。'),t('Report guide','查看报告指南'),'/docs?guide=reports'],
    ]},
    {key:'ai',name:t('Track AI releases','追踪 AI 动态'),example:'ai',stages:[
      [t('Choose a vendor','选择厂商'),t('Filter the calendar by vendor and date. A future announcement does not imply availability.','按厂商和日期筛选日历。先区分预告、已发布和计划停用，再判断是否需要跟进。'),t('Open AI calendar','打开 AI 日历'),'/ai'],
      [t('Verify a release','核对发布'),t('Read the source announcement and compare its date with coverage by other publishers.','查看事件的原始公告，再对照资讯中的独立报道。多次转载同一声明只能算一条来源线索。'),t('Browse news','阅读资讯'),'/app/feed'],
      [t('Plan updates','定期接收'),t('Create a plan from the filtered calendar. Preview its schedule, then enable it. Email requires a separate confirmation.','从日历带入筛选条件，预览执行时间并启用计划。自动邮件需要已验证的本人邮箱和单独授权。'),t('Automation guide','了解自动化'),'/docs?guide=automation'],
    ]},
    {key:'mcp',name:t('Connect an agent','连接外部助手'),example:'mcp',stages:[
      [t('Limit access','限定权限'),t('Choose the narrowest read scopes for this client and set an expiry date.','为每个外部助手单独授权。先选择需要的读取范围和期限，只有确实需要保存或创建任务时才开放写入。'),t('Set up personal MCP','配置个人 MCP'),'/settings?tab=mcp'],
      [t('Connect','连接客户端'),t('Use Streamable HTTP with a private bearer token, or register an OAuth callback for a compatible client.','通过 Streamable HTTP 连接。支持请求头的客户端可使用个人令牌，需要 OAuth 的客户端请先登记固定回调。'),t('Connection examples','查看配置示例'),'/docs?guide=mcp'],
      [t('Verify','核验结果'),t('Check the tools the client can see and compare the cited sources with your own report. Revoke unused connections.','核对客户端实际发现的工具，再打开一条返回的报告引用。设备停用时请及时吊销授权。'),t('Manage connections','管理授权'),'/settings?tab=mcp'],
    ]},
  ]
}

export function StartPaths({go,account,initiallyOpen}:{go:(path:string)=>void;account:string;initiallyOpen:boolean}){
  const {t}=useI18n()
  const key='siftline-start-v2:'+account
  const [manual,setManual]=useState<boolean|undefined>()
  const [dismissed,setDismissed]=useState(()=>{try{return localStorage.getItem(key)==='done'}catch{return false}})
  const [choice,setChoice]=useState(0)
  const [step,setStep]=useState(0)
  const choices=routes(t)
  const scene=choices[choice]
  const [label,details,action,path]=scene.stages[step]
  const open=manual??(initiallyOpen&&!dismissed)
  const toggle=()=>{
    setManual(!open)
    setDismissed(open)
    try{if(open)localStorage.setItem(key,'done');else localStorage.removeItem(key)}catch{ /* Session-only preference */ }
  }
  return <section className={'rh-start'+(open?' is-open':'')}>
    <div className="rh-start-header">
      <button aria-expanded={open} onClick={toggle}>
        <BookOpen size={16}/>{t('Quick start','快速入门')}{!open&&<ChevronRight size={15}/>}
      </button>
      {open&&<button onClick={toggle}><X size={15}/>{t('Dismiss','收起指引')}</button>}
    </div>
    {open&&<>
      <div className="rh-goals" role="group" aria-label={t('What would you like to do?','选择入门场景')}>
        {choices.map((item,index)=><button key={item.key} aria-pressed={index===choice} onClick={()=>{setChoice(index);setStep(0)}}>{index===choice&&<Check size={14}/>}{item.name}</button>)}
      </div>
      <WorkflowMap lesson={{id:scene.key,name:scene.name,steps:[scene.stages[0][0],scene.stages[1][0],scene.stages[2][0]]}} step={step} select={setStep}/>
      <div className="rh-prompt" aria-live="polite">
        <p>{details}</p>
        <button aria-label={label+' · '+action} onClick={()=>go(path)}>{action}<ArrowRight size={15}/></button>
      </div>
      <button className="rh-readmore" onClick={()=>go('/docs?guide='+scene.example)}>{t('Read the full guide','阅读完整指南')}<ChevronRight size={14}/></button>
    </>}
  </section>
}
