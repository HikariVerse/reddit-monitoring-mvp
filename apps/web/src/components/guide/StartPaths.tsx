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
    {key:'start',name:t('Product & pain validation','跨境选品与痛点验证'),example:'start',stages:[
      [t('Choose a category','选定品类'),t('Start with “open-ear headphones”. This example only fills the search box so you can adjust platforms and dates first.','用「open-ear headphones」查找海外讨论。示例只会预填关键词，你可以先核对平台与日期窗口。'),t('Try a search','试用耳机选品检索'),'/explore?q=open-ear%20headphones'],
      [t('Review buyer evidence','核查买家原声'),t('Read threads in context. Separate pre-purchase questions from real post-purchase complaints or returns.','打开讨论，区分购买前咨询与使用后吐槽/退货。再查看反例，避免被单条极端评论误导。'),t('How to read charts','查看读图与决策卡'),'/docs?guide=explore'],
      [t('Simulate & report','利润沙盘与报告'),t('Send price anchors and top pain points to the Profit Simulator, then generate an evidence-backed commerce report.','将价格带和核心痛点一键带入单品利润沙盘测算增益，再生成带引用的电商研究报告。'),t('Open profit simulator','打开单品利润沙盘'),'/simulator?preset=open-ear'],
    ]},
    {key:'pricing',name:t('Pricing & return audit','定价模拟与退货复盘'),example:'simulator',stages:[
      [t('Model unit economics','核算单品盈亏'),t('Pick Amazon FBA, TikTok Shop or DTC, then test retail price, COGS, freight, ACOS and return drag.','选择 Amazon FBA / TikTok Shop / 独立站，测算售价、采购、物流、ACOS 红线与退货损耗。'),t('Launch simulator','进入经营模拟沙盘'),'/simulator'],
      [t('Simulate VOC uplift','模拟降退货增益'),t('Estimate how fixing top listing or QC pain points lowers return rate and lifts monthly profit.','输入改善痛点后预期的退货率压降与转化提升，直观计算月净利增量与改版回本周期。'),t('Try robot vacuum case','体验扫地机退货模拟'),'/simulator?preset=robot-vacuum'],
      [t('Audit two cohorts','两期退货 CSV 复盘'),t('Compare two closed order months locally in your browser to verify whether target return causes dropped.','优化上线后，在浏览器本地比对两期月度退货汇总 CSV，复盘目标退货原因是否下降。'),t('View SaaS plans & ROI','查看商业方案与 ROI'),'/pricing'],
    ]},
    {key:'automation',name:t('Recurring tracking','定期复盘与自动化'),example:'automation',stages:[
      [t('Save a study scope','固化监测范围'),t('Turn a verified exploration into a project or recurring schedule so your team compares apples to apples.','将验证好的选品探索保存为项目或周期计划，按统一口径持续跟踪竞品口碑变化。'),t('Create commerce report','创建选品研究报告'),'/reports/new?template=commerce'],
      [t('Preview schedule','预览推送节奏'),t('Preview upcoming runs and verify your email before enabling automated digests.','在自动化中心预览未来三次执行窗口，并按需完成本人邮箱授权。'),t('Open automation center','打开自动化中心'),'/settings?tab=automation'],
      [t('Connect personal MCP','按需连接外部助手'),t('Optional: grant narrow read/write tokens so Claude or Cursor can query your saved studies.','可选：为可信 AI 客户端配置最小权限的个人 MCP 令牌，辅助整理选品资料。'),t('Configure MCP','配置个人 MCP'),'/settings?tab=mcp'],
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
