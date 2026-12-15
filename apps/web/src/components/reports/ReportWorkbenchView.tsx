import { inferReportPurpose } from '../../../../../packages/contracts/src/report-purpose'
import { useRef, useState } from 'react'
import {
  ArrowRight, ArrowUpRight, BookOpen, Check, ChevronRight, CircleAlert, Clock3,
  FileBarChart2, FilePenLine, FolderOpen, ListFilter, PanelsTopLeft, Plus, RotateCw, Search, X,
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
    {id:'commerce',title:t('Market research','电商市场研究'),note:t('Needs, pricing and friction','需求、价格与购买顾虑'),tone:'#1f7471',examples:[t('Open-ear headphones','开放式耳机消费者需求'),t('Travel power banks','便携电源选购痛点')]},
    {id:'industry',title:t('Industry briefing','行业情报简报'),note:t('News and release timelines','资讯、发布与行业动向'),tone:'#426d9f',examples:[t('AI coding agents','AI 编程代理行业观察'),t('Retail news','海外零售行业周报')]},
    {id:'social',title:t('Social listening','社媒舆情洞察'),note:t('Mentions and sentiment','声量、口碑与异常波动'),tone:'#7667b0',examples:[t('Grok mentions','Grok 社媒讨论动态'),t('Smart home brands','智能家居品牌口碑对比')]},
    {id:'custom',title:t('Custom report','自定义研究报告'),note:t('Choose sources and chapters','自由选择来源和章节'),tone:'#996128',examples:[t('Mechanical keyboards','机械键盘价格带分析'),t('Trail running shoes','越野跑鞋尺码与磨损')]},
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
  const intent=inferReportPurpose(topic)
  const chosen=scene??(intent.kind==='digest'?'commerce':infer(topic))
  const brief=chosen==='commerce'&&!scene
  const questionOnly=/[?？]|^(什么|为什么|如何|哪些|买家|用户|是否|what |why |how |which )/i.test(topic)||!!intent.ambiguity||['returns','remedies','return_rate','digest'].includes(intent.kind)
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
      const qs=new URLSearchParams({template:chosen})
      if(brief){
        qs.set('delivery',intent.kind==='digest'?'results':'decision')
        if(topic)qs.set(questionOnly?'question':'topic',topic)
      }else if(topic)qs.set('topic',topic)
      go('/reports/new?'+qs)
    }}>
      <div className="rh-entry">
        <Search size={20} aria-hidden="true"/>
        <input type="text" ref={input} maxLength={300} aria-label={t('Research question or topic','研究问题或研究主题')}
          placeholder={chosen==='industry'?t('Topic, or leave blank for all channels','输入主题，留空汇总全部可用频道'):t('A product, market or research question','输入产品、市场或具体的研究问题')}
          value={question} aria-invalid={error} onChange={e=>{setQuestion(e.target.value);setError(false)}}/>
        {question&&<button type="button" aria-label={t('Clear topic','清除主题')} onClick={()=>{setQuestion('');setError(false);input.current?.focus()}}><X size={16}/></button>}
        <button type="submit" className="rh-submit">{t('Start research','开始研究')}<ArrowRight size={16}/></button>
      </div>
      {error&&<p role="alert">{t('Enter a topic or choose an industry briefing to include all available channels.','请填写研究问题。想汇总全部可用频道，可以选择行业情报简报。')}</p>}
      <div className="rh-example">
        {!topic?<><span>{t('Examples','试试')}</span>{template.examples.map(example=><button key={example} type="button" onClick={()=>{setQuestion(example);setError(false);input.current?.focus()}}>{example}</button>)}</>:
          <><span>{brief ? intent.kind==='digest'?t('Results only','检索简报'):t('Evidence brief','问题短报') : (scene?t('Selected','已选择'):t('Suggested','自动匹配'))+' · '+template.title}</span>
          {scene&&<button type="button" onClick={()=>setScene(undefined)}>{t('Auto select','恢复自动匹配')}</button>}</>}
      </div>
      <div className="rh-templates" role="group" aria-label={t('Report template','选择报告模板')}>
        {templates.map(s=><button type="button" key={s.id} aria-pressed={!brief&&s.id===chosen} onClick={()=>{
          setScene(s.id);setError(false);input.current?.focus({preventScroll:true})
        }}>
          <ReportThumbnail template={s.id} accent={s.tone}/>
          <span><b>{s.title}</b><small>{s.note}</small></span>
          {!brief&&s.id===chosen&&<Check className="rh-check" size={15} strokeWidth={2.3}/>}
        </button>)}
      </div>
    </form>
    <p className="rh-next">{brief?t('Ask a question or choose a template for a full report.','提问可直接生成问题短报。需要完整统计和章节时，选择上方模板。'):t('Review sources, samples and chapters in the next step. Nothing runs until you confirm.','下一步可核对资料来源、样本和章节，确认后才会生成报告。')}</p>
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
    {name:t('Browse news','阅读资讯'),body:t('Start from a story','从热点和原文中找选题'),link:'/app/feed',icon:PanelsTopLeft},
    {name:t('Explore evidence','探索样本'),body:t('Check sources before writing','按关键词和来源核查证据'),link:'/explore',icon:Search},
    {name:t('Schedule a report','安排周期报告'),body:t('Preview a recurring update','预览内容、时间和投递方式'),link:'/settings?tab=automation',icon:Clock3},
  ]
  const switchTab=(next:Tab)=>{setTab(next);setShowAll(false);setShowFilter(false);setFilter('')}
  return <PageContainer className="rh-home">
    <Launcher go={go}/>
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
              {row.kind?<ReportThumbnail template={row.kind} accent={scenes(t).find(s=>s.id===row.kind)?.tone??'#1f7471'}/>:<Icon size={19}/>}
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
