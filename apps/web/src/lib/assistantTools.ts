import { type AgentTurn, type AssistantTool } from '../../../../packages/contracts/src/assistant'
import type { ExploreEvidenceResponse } from '../../../../packages/contracts/src/explore'
import { liveFetch, apiClient } from '../api/client'
import { reportsApi } from '../api/reports'
import { compareReports } from './compareReports'
import { aiApi } from '../api/ai-client'
import type { Plan as Subscription } from './subscription'
import { cardScope, selectedFeed, resolveTurn, type Answer, type Brief, type Turn } from './assistant'

export const labels:Record<AssistantTool,string>={
  guide:'查阅使用指南',projects:'列出项目',news:'汇总资讯',ai:'核对 AI 动态',reports:'查看近期报告',runs:'跟踪任务',
  schedules:'查看计划',quota:'核对额度',settings:'定位设置',compare:'对照报告',brief:'读取简报',search:'检索已有资料',
  analyze:'分析样本',evidence:'查找原文',save:'保存项目',generate:'生成报告',schedule:'准备周期计划',
}

export const studyPath=(id:string)=>'/explore?studyId='+encodeURIComponent(id)
export function targetOf(turn:AgentTurn,studyId?:string) {
  const reportId=turn.plan.reportIds?.[0]
  return studyId?{kind:'study',id:studyId,path:studyPath(studyId)}:
    reportId?{kind:'report',id:reportId,path:'/reports/'+reportId}:undefined
}

const noObject:Answer={
  title:'先选择研究结果',body:'打开已完成的研究或报告，再通过页面助手提问。也可以直接输入「调研 “机械键盘”」。',
  links:[{label:'打开探索',href:'/explore'},{label:'选择报告',href:'/reports?view=list'}],
}

async function compare(turn:AgentTurn,signal:AbortSignal):Promise<Answer>{
  const ids=turn.plan.reportIds??[]
  if(ids.length<2) return {title:'还需要一份报告',body:'当前能读取的报告不足两份。',links:[{label:'查看报告库',href:'/reports?view=list'}]}
  const reports=await Promise.all(ids.map(async id=>(await reportsApi.getReport(id,signal)).report))
  const [a,b]=reports
  const {sameScope,pairs}=compareReports(a,b)
  const scope=sameScope?'来源、查询、时间范围和抽样说明相同。请再核对版本和去重口径。':
    '口径或资料范围存在差异，请按来源分别阅读。样本量的差异不能直接解释为趋势。'
  const measures=pairs.slice(0,3).map(({first,second,aligned})=>[
    first.scope.sourceLabel,first.metric.label,first.metric.formatted+' / '+second.metric.formatted,
    aligned?first.basis:'检索、抽样或窗口不同或不完整',
  ].join(' · '))
  return {title:'两份报告的资料范围',body:[scope,...measures].join('\n'),
    links:[{label:'打开报告对照',href:'/reports?view=list&compare='+ids.join(','),detail:pairs.length+' 个同口径指标'},
      ...reports.map(r=>({label:r.title,href:'/reports/'+r.id,detail:[
      r.createdAt.slice(0,10)+' · '+r.evidenceCount+' 条证据',
      ...r.scopes.map(s=>s.sourceLabel+' · '+(s.range.from?.slice(0,10)??'起点未知')+' 至 '+(s.range.to?.slice(0,10)??'终点未知')+' · 分析 '+s.analyzedCount+' '+s.analyzedUnit),
      r.summary.slice(0,230),
    ].join('\n')}))]}
}

async function evidence(turn:AgentTurn, studyId:string|undefined,signal:AbortSignal):Promise<Answer>{
  const target=targetOf(turn,studyId)
  if(!target)return noObject
  let evidenceId=turn.plan.evidenceId
  const rank=Number(turn.question.match(/第\s*(\d{1,3})\s*(?:条|个|份|项|处)/)?.[1]??1)-1
  if(target.kind==='report'){
    const {report}=await reportsApi.getReport(target.id)
    const rows=evidenceId?report.evidence.filter(e=>e.id===evidenceId):report.evidence.slice(rank,rank+3)
    return {title:'报告引文',body:rows.length?'打开引用定位正文，核对该段的来源和使用位置。':'这里没有可用引文，请核对序号或返回报告。',
      links:[...rows.map(e=>({label:e.title||e.sourceLabel,detail:e.sourceLabel+' · '+e.excerpt,href:target.path+'#evidence='+encodeURIComponent(e.id)})),
        {label:'返回报告',href:target.path}]}
  }
  let sourceStudy=turn.plan.evidenceStudyId??studyId!
  if(!evidenceId){
    const brief=await liveFetch<Brief>('/research/brief/study/'+encodeURIComponent(studyId!),{signal,cache:'no-store'})
    const ref=brief.references[rank]
    evidenceId=ref?.id
    sourceStudy=ref?.studyId??sourceStudy
  }
  if(!evidenceId)return {title:'未找到对应的证据组',body:'请核对序号，或在探索中选择一组证据。',links:[{label:'查看所有证据',href:target.path}]}
  const {items}=await liveFetch<ExploreEvidenceResponse>('/explore/evidence',{signal,method:'POST',body:JSON.stringify({studyId:sourceStudy,evidenceId,limit:3})})
  const href=studyPath(sourceStudy)+'&evidenceId='+encodeURIComponent(evidenceId)
  return {title:'原文摘录',body:items.length?'来自所选证据组，最多展示 3 条。点击可核对上下文。':'当前没有可读取的原文。',
    links:[...items.map(e=>({label:e.title||e.group||e.document_id,detail:e.source_type+' · '+e.text.slice(0,260),href:e.url||href})),{label:'打开证据组',href}]}
}

export async function readTool(turn:AgentTurn,tool:AssistantTool,studyId:string|undefined,signedIn:boolean,signal:AbortSignal):Promise<Answer>{
  const {path,question,plan}=turn
  const params=new URLSearchParams(path.split('?')[1])
  const target=targetOf(turn,studyId)
  if(!signedIn&&!['news','ai','guide','settings'].includes(tool))return {title:'需要登录',body:'登录后可以使用自己的研究资料和任务。',links:[{label:'前往工作台登录',href:'/reports'}]}
  const param=(key:string)=>params.get(key)||undefined
  if(tool==='brief'&&!target)return noObject
  if(tool==='settings')return {title:'账户工具',body:'根据需要选择设置项。请在凭据管理页操作，勿把密钥或验证码发到对话中。',links:[
    {label:'个人 MCP 接入',href:'/settings?tab=mcp'},{label:'订阅与用量',href:'/settings?tab=quota'},
    {label:'管理自动化',href:'/settings?tab=automation'},{label:'账户设置',href:'/settings'},
  ]}
  if(tool==='quota'){
    const p=await liveFetch<Subscription>('/access/subscription',{signal})
    return {title:p.tier.toUpperCase()+' · 当前用量',body:[
      '今日研究任务 '+p.reportsUsed+' / '+p.dailyReports+'，助手请求 '+p.features.assistant.used+' / '+p.dailyAssistant,
      'MCP 写入 '+p.features.mcpWrite.used+' / '+p.dailyMcpWrites+'，自动邮件 '+p.features.email.used+' / '+p.dailyEmails,
      '已启用计划 '+p.enabled.length+' / '+p.maxSchedules,
      '每日额度重置于 '+new Date(p.resetsAt).toLocaleString(),
    ].join('\n'),links:[{label:'查看额度来源与有效期',href:'/settings?tab=quota'}]}
  }
  if(tool==='schedules'){
    const {schedules,total}=await reportsApi.listSchedules(plan.projectId,{status:'all',q:'',limit:6,offset:0})
    return {title:'自动化计划',body:(plan.projectId?'本项目':'当前账户')+'共 '+total+' 个计划。时间根据设备时区显示。',
      links:[...schedules.map(s=>({label:s.name,href:'/settings?tab=automation',detail:s.enabled?'下次运行 '+new Date(s.nextRunAt).toLocaleString():'已暂停'})),{label:'管理计划',href:'/settings?tab=automation'}]}
  }
  if(tool==='search'){
    if(!plan.topic)return {title:'缺少关键词',body:'请提供要查找的主题，例如「搜索 “户外电源”」。',links:[]}
    const {items,nextCursor}=await apiClient.listContent({query:plan.topic,platform:plan.platform,projectId:plan.projectId,limit:6,sort:'recent'})
    return {title:'已有资料 · '+plan.topic,body:items.length?'按时间展示当前可见的已收录资料'+(nextCursor?'，还有更多结果。':'。'):'当前资料中没有找到匹配内容。可尝试更短的关键词。',
      links:[...items.map(item=>({label:item.title||item.text?.slice(0,72)||item.platform,href:item.url||'/content',detail:[item.platform,item.publishedAt?.slice(0,10),item.text?.slice(0,125)].filter(Boolean).join(' · ')})),
      {label:'在探索中继续',href:'/explore?query='+encodeURIComponent(plan.topic)}]}
  }
  if(tool==='ai'){
    const id=param('event')
    const events=id?[await aiApi.getEventDetail(id)]:(await aiApi.listEvents({
      vendor:param('vendor'),q:param('q'),eventType:param('eventType'),eventStatus:param('eventStatus'),precision:param('precision')==='day'?'day':undefined,from:param('from'),to:param('to'),limit:30,
    })).items
    const items=/官方/.test(question)?events.filter(e=>e.sourceTier==='official'):events
    const range=[param('from'),param('to')].filter(Boolean).join(' 至 ')
    return {title:id?'AI 事件与来源':'AI 发布动态',body:[range,param('vendor'),items.length?'在返回的 '+events.length+' 条事件中选取前 '+Math.min(6,items.length)+' 条'+(/官方/.test(question)?'官方记录':'')+'。':'当前范围未找到匹配事件。'].filter(Boolean).join(' · '),
      links:[...items.slice(0,6).flatMap(e=>[{label:e.title,href:'/ai?event='+encodeURIComponent(e.id),detail:[e.vendorName,e.eventDate,e.sourceTier==='official'?'官方':'已核验',e.summaryZh||e.summaryEn].filter(Boolean).join(' · ')},
      ...e.references.slice(0,id?5:1).map(r=>({label:r.title||'查看来源',href:r.url}))]),{label:'打开 AI 日历',href:'/ai'}]}
  }
  if(tool==='news'&&/^\/(?:app\/feed|focus)(?:\?|$)/.test(path)){
    const view=param('view'),sourceGroup=param('sourceGroup')||param('channel')
    const selection=selectedFeed(params)
    if(view==='hot-v2'||view==='stream'){
      const cards=cardScope(params)
      const title=view==='hot-v2'?'互动热榜选摘':'推荐流选摘'
      if(signedIn && cards.ids.length && selection.asOf) {
        const {storiesChannel:s}=await reportsApi.discoverResources({template:'industry',topic:'',sourceGroup,
          feedSelection:{...selection,cards},useModelTerms:false,includeSamples:true},signal)
        return {title,body:s.status==='unavailable'?'暂时无法复核本页来源，请刷新后再试。':
          '按打开助手时的页面顺序核对前 '+cards.ids.length+' 条，当前可读 '+s.eventCount+' 条。'+
          (s.unavailable? s.unavailable+' 条已失效或不再可见。':'')+'展示前 '+s.samples.length+' 条。',
          links:s.samples.map(item=>({label:item.title,href:item.url||path,detail:[item.sourceLabel,item.publishedAt?.slice(0,10)].filter(Boolean).join(' · ')}))}
      }
      const {channelScope,platform,language,tier,sourceId,asOf}=selection
      const common={channelScope,platform,language,tier,sourceId,topic:sourceGroup,limit:6}
      const items=cards.kind==='hot-v2'?(await apiClient.getFeedHot({...common,asOf,window:cards.window,
        orderVersion:param('orderVersion'),offset:Number(param('offset'))||0})).items.map(entry=>entry.card)
        :(await apiClient.getFeedStream({...common,mode:cards.mode,includeNews:cards.includeNews})).items
      return {title,body:(cards.kind==='stream'?'按相同偏好重新取样，顺序可能变化。':'按当前热榜时间窗与页码读取。')+
        '本次选取 '+items.length+' 条。',links:items.map(item=>({label:item.headline,href:item.url||path,
          detail:[item.source.label,item.publishedAt?.slice(0,10),item.tldr?.slice(0,125)].filter(Boolean).join(' · ')}))}
    }
    const data=await apiClient.getStories({limit:6,view:view==='hot'||view==='digest'?view:'latest',
      ...selection,sourceGroup,date:view==='digest'?param('date'):undefined})
    return {title:'当前资讯选摘',body:data.from.slice(0,10)+' 至 '+data.to.slice(0,10)+' · 已收录 '+data.totalCount+' 个故事，最多列出前 6 个。',
      links:data.items.map(({representative:r,excerpt,sourceCount})=>({label:r.title,href:r.url||path,detail:[r.sourceLabel,sourceCount+' 个来源',excerpt?.slice(0,150)].filter(Boolean).join(' · ')}))}
  }
  if(tool==='compare')return compare(turn,signal)
  if(tool==='evidence')return evidence(turn,studyId,signal)
  const intent:Turn['intent']=tool==='guide'?'help':tool==='schedule'?'plan':tool==='brief'||tool==='projects'||tool==='news'||tool==='reports'||tool==='runs'?tool:'help'
  const source=(intent==='brief'||intent==='plan')&&target?target.path:path
  return resolveTurn({path:source,question,intent},signedIn,signal)
}
