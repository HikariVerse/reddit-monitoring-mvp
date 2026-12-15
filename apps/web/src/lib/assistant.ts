import type { ReportFeedSelection } from '../../../../packages/contracts/src/reports'
import { feedPlanPath } from '../../../../packages/contracts/src/feed-scope'
import { guideFor, guideSection, guidePath, searchLessons } from './fieldGuide'
import { apiClient, liveFetch } from '../api/client'
import { aiPlanPath } from './automationScope'
import { reportsApi } from '../api/reports'

export type Turn = { question:string; path:string; intent: 'help'|'brief'|'projects'|'reports'|'news'|'plan'|'create'|'runs' }
export type Brief = {
  kind?:'study'|'report'; title:string; text:string; url:string;
  references:{id:string;title:string;url:string;studyId?:string;source?:string}[];
  windows?:{studyId?:string;source:string;unit:string;analyzed:number;raw?:number;sampled?:boolean;range?:{from?:string|null;to?:string|null};
    findings?:{title:string;detail:string;reference?:string}[]}[];
  limitations?:string[];
}
type Link = {label:string;href:string;detail?:string}
export type Answer = {title:string;body:string;links:Link[];brief?:Brief;running?:boolean}

export function objectFor(path:string) {
  const [route,q]=path.split('?')
  const report=/^\/reports\/([a-f0-9-]{36})$/i.exec(route)
  const study=route==='/explore' && new URLSearchParams(q).get('studyId')
  if(report) return {kind:'report',id:report[1]}
  if(study) return {kind:'study',id:study}
}

export function makeTurn(question:string,path:string):Turn {
  const intent = /^(我的项目|最近项目|列出项目|my projects)/i.test(question)?'projects':
    /任务进度|运行进度|最近任务|生成到哪|report runs/i.test(question)?'runs':
    /最近.*报告|我的报告|报告列表|recent reports/i.test(question)?'reports':
    /资讯简报|最新资讯|新闻简报|news brief/i.test(question)?'news':
    /^(创建|新建|安排|设置).*(计划|自动化|定时)/.test(question)?'plan':
    /^(生成|新建|制作|创建).*报告/.test(question)?'create':
    objectFor(path)&& !/怎么|如何|帮助|操作|用途|指南|本页能/.test(question)?'brief':'help'
  return {question,path,intent}
}

export function selectedFeed(params:URLSearchParams):ReportFeedSelection {
  const value=(key:string)=>params.get(key)||undefined
  const tier=(key:string)=>{
    const t=value(key)
    return t==='T1'||t==='T1_5'||t==='T2'?t:undefined
  }
  const platform=value('platform'), scope=value('scope')
  const cards=['hot-v2','stream'].includes(value('view')||'')
  return {
    channelScope:scope==='social'||scope==='info'||scope==='all'?scope:cards?'social':value('sourceId')?'all':'info',
    platform:platform==='reddit'||platform==='x'||platform==='bluesky'||platform==='web'?platform:undefined,
    sourceId:value('sourceId'),language:value('language'),tier:tier('tier'),asOf:value('asOf'),
    ...(cards?{}:{
      term:value('storyTerm')||value('q'),topicId:value('storyTopic'),
      bucketFrom:value('storyFrom'),bucketTo:value('storyTo'),insightTier:tier('drillTier'),
      insightSourceGroup:value('drillGroup'),insightSourceId:value('drillSourceId'),insightLanguage:value('drillLang'),
      includeTrends:params.has('includeTrends')?value('includeTrends')==='true':undefined,
      diverse:value('diverse')==='false'?false:undefined,
    }),
  }
}

export function cardScope(params:URLSearchParams) {
  const mode=params.get('mode'), window=params.get('window')
  const ids=params.get('feedIds')?.split(',') ?? []
  return params.get('view')==='stream'
    ? {kind:'stream',mode:mode==='following'||mode==='hot'||mode==='explore'?mode:'foryou',
        includeNews:params.has('includeNews')?params.get('includeNews')==='true':undefined,ids} as const
    : {kind:'hot-v2',window:window==='6h'||window==='24h'||window==='7d'?window:'48h',ids} as const
}

export function planPath(path:string) {
  const [route,query]=path.split('?')
  const params=new URLSearchParams(query)
  if(route==='/ai')return aiPlanPath(Object.fromEntries(params))
  if(route==='/app/feed'){
    const view=params.get('view')
    const selection=selectedFeed(params)
    if(view==='hot-v2'||view==='stream')selection.cards=cardScope(params)
    return feedPlanPath({storyView:view==='digest'||view==='hot'?view:'latest',
      sourceGroup:params.get('sourceGroup')||undefined,feedSelection:selection})
  }
  const out=new URLSearchParams({tab:'automation'})
  for(const key of ['projectId','monitorId','sourceGroup','studyId','savedQuery']) {
    const val=params.get(key)
    if(val)out.set(key,val)
  }
  const topic=params.get('storyTerm')||params.get('query')||params.get('q')||params.get('topic')
  if(route==='/focus'&&params.get('channel'))out.set('sourceGroup',params.get('channel')!)
  if(topic)out.set('topic',topic)
  if(out.has('monitorId'))out.set('source','monitor')
  else if(out.has('projectId'))out.set('source','project')
  else if(['/focus','/app/feed','/explore'].includes(route))out.set('source','stories')
  if(params.get('view')==='hot')out.set('storyView','hot')
  return '/settings?'+out
}

export async function resolveTurn({path,question,intent}:Turn, signedIn:boolean,signal:AbortSignal):Promise<Answer> {
  const guide=guideFor(path)
  const obj=objectFor(path)
  const params=new URLSearchParams(path.split('?')[1])
  if(intent==='plan'||intent==='create') {
    const plan=intent==='plan'
    if(plan&&obj&&signedIn){
      const link = new URLSearchParams()
      if(obj.kind==='report'){
        const {report}=await reportsApi.getReport(obj.id)
        if(report.projectId&&!report.projectDeleted)link.set('projectId',report.projectId)
        else link.set('topic',report.title.slice(0,300))
      }else{
        const study=await liveFetch<{response:{query:string};projectId?:string}>('/explore/studies/'+encodeURIComponent(obj.id),{signal})
        link.set('studyId',obj.id)
        if(study.projectId)link.set('projectId',study.projectId)
        link.set('topic',study.response.query.slice(0,300))
      }
      return {title:'创建新的周期报告',
        body:link.has('studyId')?'可按原研究条件重新取样，也可锁定原研究成员。请核对检索范围和执行时间。':link.has('projectId')?'沿用关联项目，按新窗口重新取样。请核对主题和执行时间。':'已带入关键词或报告标题，用作资讯检索起点。请先调整关键词、核对来源，新计划不会重复发送原快照。',
        links:[{label:'检查计划草稿',href:planPath('/explore?'+link)}]}
    }
    const scope=new URLSearchParams()
    for(const k of ['studyId','projectId','monitorId'])if(params.get(k))scope.set(k,params.get(k)!)
    return {title:plan?'安排周期任务':'准备报告',body:plan?'请核对来源、主题和时间窗口，确认后再启用。':'在向导中核对输入资料和章节。确认生成前不会执行任务。',links:[{label:plan?'设置计划':'打开向导',href:plan?planPath(path):'/reports/new?'+scope}]}
  }
  if(!signedIn && ['projects','brief','reports','runs'].includes(intent)) return {title:'需要登录',body:'请先登录自己的账户，再查看私有结果。',links:[{label:'前往报告库登录',href:'/reports?view=list'}]}
  if(intent==='runs'){
    const {runs}=await liveFetch<{runs:{id:string;title:string;state:string;stage:string;updatedAt:string;url:string;reportId:string|null}[]}>('/research/recent-runs',{signal})
    const running=runs.some(r=>['discovering','preparing','collecting','analyzing','writing','cancel_requested'].includes(r.state))
    return {title:'报告任务进度',running,body:running?'有任务运行中，每 5 秒检查一次。':runs.length?'最近十次任务中可读取的结果。':'暂无可读取的近期任务。',
      links:runs.map(r=>({label:r.title||'报告任务',href:r.reportId?'/reports/'+r.reportId:r.url,
        detail:[r.stage||r.state,new Date(r.updatedAt).toLocaleString(),r.reportId?'打开报告':'运行详情'].join(' · ')}))}
  }
  if(intent==='reports') {
    const {reports}=await reportsApi.listReports({limit:6})
    return {title:'最近报告',body:reports.length?'选择报告阅读正文，打开助手可继续追问。':'还没有可读报告，可从一份研究开始。',links:reports.length?reports.map(r=>({label:r.title,href:'/reports/'+r.id,detail:r.createdAt.slice(0,10)+' · '+r.evidenceCount+' 条证据'})):[{label:'开始探索',href:'/explore'}]}
  }
  if(intent==='projects'){
    const {projects}=await apiClient.getProjects()
    return {title:'我的项目',body:projects.length?'当前可访问 '+projects.length+' 个项目，最多展示前 8 个。':'尚无可见项目。',links:projects.length?projects.slice(0,8).map(p=>({label:p.name,href:'/projects?projectId='+p.id,detail:p.research_goal??undefined})):[{label:'管理项目',href:'/projects'}]}
  }
  if(intent==='news'){
    const data=await liveFetch<{from:string;to:string;limitation:string;references:{title:string;url:string;source:string;summary?:string}[]}>('/content/news-brief',{signal})
    return {title:'近期资讯选摘',body:data.from.slice(0,10)+' — '+data.to.slice(0,10)+' · '+data.limitation+(data.references.length?'':' 当前没有可读条目。'),links:data.references.slice(0,6).map(r=>({label:r.title,href:r.url||'/app/feed',detail:[r.source,r.summary].filter(Boolean).join(' · ')}))}
  }
  if(intent==='brief'&&obj){
    const brief=await liveFetch<Brief>('/research/brief/'+obj.kind+'/'+encodeURIComponent(obj.id),{signal,cache:'no-store'})
    return {title:brief.title,body:'以下摘自已保存的结果，可展开全文或按问题请求模型解读。',brief,links:brief.references.slice(0,8).map(r=>({label:r.title,href:r.studyId?'/explore?'+new URLSearchParams({studyId:r.studyId,evidenceId:r.id}):r.url}))}
  }
  const current=guideSection(guide,params.get('part'))
  const hits=/本页能做什么|这个页面|当前页面|这里能|本页用途/.test(question)?[current]:searchLessons(question)
  const {lesson,part,heading,answer}=hits[0]??current
  return {title:part?heading:lesson.name,body:(hits.length?'':'没有完全匹配的说明。\n')+
      (part?answer:lesson.task+'\n'+lesson.notes[0]),
    links:[{label:'打开指南 · '+lesson.name,href:guidePath(lesson,part)},{label:'前往操作',href:lesson.path},
      ...hits.slice(1,3).map(hit=>({label:'相关 · '+hit.heading,href:guidePath(hit.lesson,hit.part)}))]}
}
