import { useRef, useState } from 'react'
import {
  ArrowRight, ArrowUpRight, BookOpen, Calculator, Check, ChevronRight, CircleAlert, Clock3,
  FileBarChart2, FilePenLine, FolderOpen, ListFilter, PanelsTopLeft, Plus, RotateCw, Search, Sparkles, X,
} from 'lucide-react'
import { useReportDraftsQuery,useReportRunsQuery,useReportsListQuery,type ReportTemplateType } from '../../api/reports'
import { formatApiError,useProjectsQuery,useSessionQuery } from '../../api/hooks'
import { useI18n } from '../../i18n/translations'
import { useAssistantSelection } from '../../lib/assistantContext'
import { PageContainer } from '../ui/page-layout'
import { StartPaths } from '../guide/StartPaths'
import { ReportThumbnail } from './ReportThumbnail'
import './report-home.css'

type Navigate=(path:string)=>void
type T=(en:string,zh:string)=>string
type Tab='reports'|'projects'|'drafts'|'tasks'
const running=['discovering','preparing','collecting','analyzing','writing','cancel_requested']
const attention=['failed','needs_action','review']
const dateOf=(value?:string)=>value?new Date(value).toLocaleDateString(undefined,{month:'short',day:'numeric'}):''

function scenes(t:T) {
  return [
    {id:'commerce',title:t('Market research','电商市场研究'),note:t('Needs, pricing and friction','选品需求、价格带与退货顾虑'),tone:'var(--chart-1)',examples:[t('Open-ear headphones','开放式耳机消费者需求与退货痛点'),t('Travel power banks','便携储能电源价格带与选购顾虑')]},
    {id:'industry',title:t('Industry briefing','行业情报简报'),note:t('Category launches and retail trends','消费电子新品、跨境零售动向'),tone:'var(--chart-2)',examples:[t('Consumer hardware launches','海外消费电子新品趋势周报'),t('Cross-border retail news','欧美跨境零售行业动态')]},
    {id:'social',title:t('Social listening','社媒舆情洞察'),note:t('Brand mentions and return spikes','品牌口碑、差评波动与社媒声量'),tone:'var(--chart-4)',examples:[t('Robot vacuum returns','扫地机器人海外口碑与退货归因'),t('Smart home brands','智能家居品牌社媒口碑对比')]},
    {id:'custom',title:t('Custom report','自定义研究报告'),note:t('Choose sources and chapters','自由组合跨境选品与竞品章节'),tone:'var(--ds-warning)',examples:[t('Mechanical keyboards','客制化机械键盘价格带分析'),t('Ergonomic office chairs','人体工学椅欧美尺码与退换线索')]},
  ] as const
}

function playbooks(t:T) {
  return [
    {
      id: 'selection',
      badge: t('01 · Product Selection', '01 · 蓝海选品'),
      title: t('Demand & Pain Validation', '选品需求与痛点验证'),
      desc: t('Verify real buyer complaints & unmet needs on Reddit/X before sourcing.', '下单备货前，用海外真实讨论核对核心刚需与未满足诉求。'),
      cta: t('Explore open-ear audio', '验证开放式耳机'),
      href: '/explore?query=open-ear%20headphones',
    },
    {
      id: 'returns',
      badge: t('02 · Return Diagnosis', '02 · 退货归因'),
      title: t('Negative Reviews & Defect Audit', '竞品差评与退货诱因排查'),
      desc: t('Pinpoint recurring return reasons to fix QC & PDP expectation gaps.', '定位高频故障与使用落差，提前规避高退货红线。'),
      cta: t('Diagnose robot vacuums', '排查扫地机退货'),
      href: '/reports/new?template=commerce&topic=robot%20vacuum&question=%E6%8E%92%E6%9F%A5%E6%B5%B7%E5%A4%96%E4%B9%B0%E5%AE%B6%E9%AB%98%E9%A2%91%E5%B7%AE%E8%AF%84%E3%80%81%E6%95%85%E9%9A%9C%E7%BC%BA%E9%99%B7%E4%B8%8E%E9%80%80%E8%B4%A7%E8%AF%B1%E5%9B%A0',
    },
    {
      id: 'pricing',
      badge: t('03 · Pricing & Profit', '03 · 定价沙盘'),
      title: t('Unit Economics & Return Savings', '单品定价与降退货利润模拟'),
      desc: t('Model FBA/DTC margins, break-even ACOS & VOC improvement uplift.', '测算 FBA/独立站毛利、盈亏 ACOS 与优化痛点后的月增收。'),
      cta: t('Open profit simulator', '打开利润沙盘'),
      href: '/simulator?preset=power-station',
    },
    {
      id: 'listing',
      badge: t('04 · Listing Prep', '04 · Listing 筹备'),
      title: t('Hero Selling Points & FAQ Report', '新品 Listing 卖点与竞品报告'),
      desc: t('Generate an evidence-backed report with citations & exportable HTML.', '一键生成带原声引用的选品报告，提炼首屏卖点与避坑话术。'),
      cta: t('Build power station brief', '筹备储能电源报告'),
      href: '/reports/new?template=commerce&topic=portable%20power%20station&question=%E6%8F%90%E7%82%BC%E6%A0%B8%E5%BF%83%E8%B4%AD%E4%B9%B0%E5%8A%A8%E5%9B%A0%E3%80%81%E4%BB%B7%E6%A0%BC%E5%B8%A6%E9%94%9A%E7%82%B9%E4%B8%8E%E6%96%B0%E5%93%81%20Listing%20%E9%A6%96%E5%B1%8F%E5%8D%96%E7%82%B9',
    },
  ] as const
}

function infer(question:string):ReportTemplateType{
  if (/简报|日报|周报|行业|资讯|发布|release|brief|industry|news/i.test(question))return 'industry'
  if (/舆情|口碑|危机|热点|声量|品牌|mentions|sentiment|social/i.test(question))return 'social'
  if (/自定义|定制|custom/i.test(question))return 'custom'
  return 'commerce'
}

function Launcher({go}:{go:Navigate}){
  const {t}=useI18n()
  const [question,setQuestion]=useState('')
  const [scene,setScene]=useState<ReportTemplateType>()
  const [error,setError]=useState(false)
  const input=useRef<HTMLInputElement>(null)
  const templates=scenes(t)
  const topic=question.trim()
  const chosen=scene??infer(topic)
  const template=templates.find(s=>s.id===chosen)!
  useAssistantSelection('/reports',{topic})
  return <section className="rh-launch">
    <div className="rh-heading">
      <h1>{t('What would you like to research?', '你想研究什么？')}</h1>
      <button type="button" onClick={()=>go('/docs?guide=reports')}><BookOpen size={16}/>{t('Report guide','报告指南')}</button>
    </div>
    <form onSubmit={event=>{
      event.preventDefault()
      if(!topic&&chosen!=='industry'){setError(true);input.current?.focus();return}
      const qs=new URLSearchParams({template:chosen,delivery:'standard'})
      if(topic)qs.set('topic',topic)
      go('/reports/new?'+qs)
    }}>
      <div className="rh-entry">
        <Search size={20} aria-hidden="true"/>
        <input type="text" ref={input} maxLength={300} aria-label={t('Research question or topic','研究问题或研究主题')}
          placeholder={chosen==='industry'?t('Topic, or leave blank for all channels','输入跨境品类或行业主题，留空汇总全部可用频道'):t('A product, category, or e-commerce question','输入选品品类、竞品品牌或经营问题，如 开放式耳机退货原因')}
          value={question} aria-invalid={error} onChange={e=>{setQuestion(e.target.value);setError(false)}}/>
        {question&&<button type="button" aria-label={t('Clear topic','清除主题')} onClick={()=>{setQuestion('');setError(false);input.current?.focus()}}><X size={16}/></button>}
        <button type="submit" className="rh-submit">{t('Start research','开始创建报告')}<ArrowRight size={16}/></button>
      </div>
      {error&&<p role="alert">{t('Enter a topic or choose an industry briefing to include all available channels.','请填写研究主题。想汇总全部可用频道，可以选择行业情报简报。')}</p>}
      <div className="rh-example">
        {!topic?<><span>{t('Examples','试试')}</span>{template.examples.map(example=><button key={example} type="button" onClick={()=>{setQuestion(example);setError(false);input.current?.focus()}}>{example}</button>)}</>:
          <><span>{(scene?t('Selected','已选择'):t('Suggested','智能推荐'))+' · '+template.title}</span>
          {scene&&<button type="button" onClick={()=>setScene(undefined)}>{t('Auto select','恢复智能推荐')}</button>}</>}
      </div>
      <div className="rh-templates" role="group" aria-label={t('Report template','选择报告模板')}>
        {templates.map(s=><button type="button" key={s.id} aria-pressed={s.id===chosen} onClick={()=>{
          setScene(s.id);setError(false);input.current?.focus({preventScroll:true})
        }}>
          <ReportThumbnail template={s.id} accent={s.tone}/>
          <span><b>{s.title}</b><small>{s.note}</small></span>
          {s.id===chosen&&<Check className="rh-check" size={15} strokeWidth={2.3}/>}
        </button>)}
      </div>
    </form>
    <p className="rh-next">{t('Customize focus, suggested keywords, data sources and chapters in the next step. Nothing runs until you confirm.','下一步可补充侧重点、勾选拓展词、选择数据源与时间范围，确认后才会生成报告。')}</p>
  </section>
}

export function ReportWorkbenchView({onNavigate:go}:{onNavigate:Navigate}){
  const {t}=useI18n()
  const account=useSessionQuery().data?.user?.userId
  const reports=useReportsListQuery({limit:12})
  const projects=useProjectsQuery(true)
  const drafts=useReportDraftsQuery(true)
  const jobs=useReportRunsQuery({limit:12})
  const [tab,setTab]=useState<Tab>('reports')
  const [filter,setFilter]=useState('')
  const [showAll,setShowAll]=useState(false)
  const [showFilter,setShowFilter]=useState(false)
  const tasks=jobs.data?.runs??[]
  const active=tasks.filter(r=>running.includes(r.state)||attention.includes(r.state))
  const fresh=[reports,projects,drafts,jobs].every(q=>q.isSuccess)&&!reports.data?.reports.length&&
    !projects.data?.projects.length&&!drafts.data?.drafts.length&&!tasks.length
  const tabs=[
    {id:'reports',label:t('Reports','报告'),query:reports,icon:FileBarChart2,href:'/reports?view=list'},
    {id:'projects',label:t('Projects','研究项目'),query:projects,icon:FolderOpen,href:'/projects?view=list'},
    {id:'drafts',label:t('Drafts','草稿'),query:drafts,icon:FilePenLine,href:'/reports/new'},
    {id:'tasks',label:t('Tasks','任务记录'),query:jobs,icon:Clock3,href:'/projects?view=my-jobs'},
  ] as const
  const current=tabs.find(x=>x.id===tab)!
  const {query,icon:Icon}=current
  const entries=tab==='reports'?(reports.data?.reports??[]).map(r=>({
    id:r.id,title:r.title,data:r.sampleSummary||r.primarySourceLabel||'',date:r.createdAt,
    caption:r.evidenceCount+' '+t('citations','条引用'),href:'/reports/'+r.id,kind:r.template,
  })):tab==='projects'?(projects.data?.projects??[]).map(p=>({
    id:p.id,title:p.name,data:p.research_goal||p.description||p.data_summary?.source_labels?.join(' · ')||t('Open to see available sources','进入项目查看可用资料'),date:p.updated_at,
    caption:p.is_shared?t('Shared','共享'):t('Private','私有'),href:'/projects?view=summary&projectId='+p.id,kind:null,
  })):tab==='tasks'?tasks.map(r=>({
    id:r.id,title:r.dataAccess==='revoked'?t('Restricted task','已受限任务'):r.title,data:r.stageLabel,date:r.updatedAt,
    caption:running.includes(r.state)?t('Running','执行中'):attention.includes(r.state)?t('Needs review','需处理'):r.state==='canceled'?t('Canceled','已取消'):t('Details','详情'),
    href:'/reports/runs/'+r.id,kind:null,
  })):(drafts.data?.drafts??[]).map(d=>({
    id:d.id,title:d.title||String(d.input.topic||t('Untitled draft','未命名草稿')),data:scenes(t).find(s=>s.id===d.template)?.title||'',date:d.updatedAt,
    caption:t('Resume','继续编辑'),href:'/reports/new?draftId='+d.id,kind:d.template,
  }))
  const hits=entries.filter(r=>(r.title+' '+r.data).toLowerCase().includes(filter.trim().toLowerCase()))
  const tools=[
    {name:t('Profit & return simulator','单品利润与退货沙盘'),body:t('Model FBA/DTC margin & return-reduction uplift','测算单品毛利、ACOS 红线与降退货增益'),link:'/simulator',icon:Calculator},
    {name:t('Explore buyer voice','探索买家原声'),body:t('Check VOC evidence & price bands before writing','按关键词核查痛点、价格带与竞品口碑'),link:'/explore',icon:Search},
    {name:t('Browse market pulse','阅读行业聚焦'),body:t('Spot category shifts & product launches','从海外新品与行业热点中发掘选品线索'),link:'/app/feed',icon:PanelsTopLeft},
    {name:t('Schedule a report','安排周期复盘'),body:t('Preview a recurring competitor update','定期追踪竞品口碑变化并支持邮件投递'),link:'/settings?tab=automation',icon:Clock3},
  ]
  const switchTab=(next:Tab)=>{setTab(next);setShowAll(false);setShowFilter(false);setFilter('')}
  return <PageContainer className="rh-home">
    <Launcher go={go}/>
    <section className="rh-playbooks" aria-label={t('Cross-border e-commerce practice playbooks','跨境电商实战任务包')}>
      <div className="rh-heading">
        <h2><Sparkles size={16} style={{display:'inline',verticalAlign:'-2px',marginRight:6,color:'var(--rh-tone)'}}/>{t('Cross-border e-commerce practice playbooks','跨境电商模拟实战任务包')}</h2>
        <button type="button" onClick={()=>go('/simulator')}>{t('Open profit sandbox','进入经营利润沙盘')}<ArrowUpRight size={14}/></button>
      </div>
      <div className="rh-playbook-grid">
        {playbooks(t).map(item=><button key={item.id} type="button" className="rh-playbook-card" onClick={()=>go(item.href)}>
          <span className="rh-playbook-badge">{item.badge}</span>
          <b>{item.title}</b>
          <small>{item.desc}</small>
          <span className="rh-playbook-cta">{item.cta}<ArrowRight size={13}/></span>
        </button>)}
      </div>
    </section>
    {active.length>0&&<div className="rh-notice">
      <CircleAlert size={17}/><div><b>{active[0].dataAccess==='revoked'?t('Restricted task','已受限任务'):active[0].title}</b>
      <span>{active[0].stageLabel}</span></div>
      <button onClick={()=>active.length>1?switchTab('tasks'):go('/reports/runs/'+active[0].id)}>
        {active.length>1?t('Check tasks','查看任务')+' ('+active.length+')':t('View progress','查看进度')}<ChevronRight size={15}/>
      </button>
    </div>}
    <div className={'rh-body'+(fresh?' is-new':'')}>
      {!fresh&&<section className="rh-recent">
        <div className="rh-heading">
          <h2>{t('Continue your work','继续工作')}</h2>
          <button type="button" aria-pressed={showFilter} onClick={()=>{setShowFilter(!showFilter);setFilter('')}}><ListFilter size={15}/>{t('Filter','筛选')}</button>
        </div>
        <div className="rh-tabs" role="group" aria-label={t('Recent work','最近工作')}>
          {tabs.map(item=><button key={item.id} type="button" aria-pressed={tab===item.id} onClick={()=>switchTab(item.id)}>{item.label}
            {item.id==='drafts'&&!!drafts.data?.drafts.length&&<small>{drafts.data.drafts.length}</small>}
          </button>)}
        </div>
        {showFilter&&<input type="search" className="wb-input" aria-label={t('Filter loaded items','筛选近期记录')} value={filter} onChange={e=>setFilter(e.target.value)}
          placeholder={t('Filter the loaded items','在已加载的记录中筛选')}/>}
        {query.isPending?<p role="status">{t('Loading…','正在读入记录…')}</p>:query.error?
          <div role="alert"><p>{formatApiError(query.error)}</p><button onClick={()=>void query.refetch()}><RotateCw size={14}/>{t('Retry','重新读取')}</button></div>:
          !hits.length?<div className="rh-empty">
            <Icon size={20}/><p>{filter?t('No matches in recent items.','近期记录中没有匹配项。'):
            tab==='reports'?t('After generation, reports appear here with their sources.','报告生成后会在这里显示，可随时回查原文。'):
            tab==='projects'?t('Save a study from Explore to reuse it here.','在探索中保存研究后，可在这里继续分析。'):
            tab==='drafts'?t('Save your settings in the wizard to resume later.','在报告向导中保存草稿，下次可从这里继续。'):t('Follow active jobs and reopen completed results here.','提交研究后可在这里跟进进度或查看结果。')}</p>
            {filter?<button onClick={()=>setFilter('')}>{t('Clear filter','清除筛选')}</button>:
              <button onClick={()=>go(tab==='projects'?'/explore':'/reports/new')}><Plus size={14}/>{tab==='projects'?t('Explore','打开探索'):t('Create report','创建研究报告')}</button>}
          </div>:<>
            {hits.slice(0,showAll?hits.length:5).map(row=><button className="rh-row" key={row.id} onClick={()=>go(row.href)}>
              {row.kind?<ReportThumbnail template={row.kind} accent={scenes(t).find(s=>s.id===row.kind)?.tone??'var(--chart-1)'}/>:<Icon size={19}/>}
              <span><b>{row.title}</b><small>{row.data}</small></span>
              <span>{row.caption}<small>{dateOf(row.date)}</small></span><ChevronRight size={15}/>
            </button>)}
            <div className="rh-list-actions">
              {hits.length>5&&<button onClick={()=>setShowAll(!showAll)}>{showAll?t('Collapse','收起'):t('Show more','展开更多')}</button>}
              {(tab==='reports'||tab==='projects')&&<button onClick={()=>go(current.href)}>{tab==='projects'?t('All projects','全部研究'):t('All reports','全部报告')}<ArrowUpRight size={15}/></button>}
            </div>
          </>}
      </section>}
      {account&&<StartPaths key={account} go={go} account={account} initiallyOpen={fresh}/>}
      <section className="rh-more">
        <h2>{t('Research tools','研究工具')}</h2>
        {tools.map(({name,body,link,icon:Tool})=><button key={link} onClick={()=>go(link)}>
          <Tool size={18} strokeWidth={1.7}/><span><b>{name}</b><small>{body}</small></span><ArrowUpRight size={15}/>
        </button>)}
      </section>
    </div>
  </PageContainer>
}
