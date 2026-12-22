import {chapters} from './guideChapters.js'
export type Lesson = {
  id: string; group: string; name: string; task: string; path: string; terms: string;
  steps: [string, string, string]; notes: [string, string, string]; limit: string
}
export const lessons: Lesson[] = [
  {id:'start',group:'开始使用',name:'跨境电商选品与模拟实践',task:'从海外买家原声检索、痛点归因到单品利润沙盘与报告交付。',path:'/explore?q=open-ear%20headphones',terms:'入门 快速 开始 注册 选品 跨境 电商 模拟 实践 耳机 新手 示例',
   steps:['验证需求与痛点','带入利润沙盘','交付证据报告'],
   notes:['登录后从「open-ear headphones」或任意跨境品类开始，核对来源、日期与样本量，查看痛点簇、价格带和竞品口碑。','在结果页打开「跨境电商落地决策卡」，复制 Listing 优化清单，并一键带入「单品利润与退货沙盘」测算毛利、ACOS 红线和降退货收益。','保存研究并生成带原声引用的电商市场研究报告，可导出离线交互 HTML 用于团队评审或实践汇报。'],
   limit:'示例只预填关键词；沙盘测算基于设定经营假设，不代表真实平台销量。'},
  {id:'simulator',group:'开始使用',name:'单品利润与降退货沙盘',task:'把价格带与退货线索转化为 Amazon FBA / TikTok Shop / DTC 盈亏测算。',path:'/simulator',terms:'沙盘 利润 定价 毛利 ACOS FBA 退货 成本 ROI 模拟 测算 CSV',
   steps:['设定渠道与成本','模拟痛点降退货','两期 CSV 复盘'],
   notes:['选择渠道预设（Amazon US FBA、TikTok Shop 或独立站）或从探索/报告一键带入价格与痛点，核对单件净利与盈亏平衡 ACOS。','调节「预期退货率压降」与「详情页优化单量提升」，查看月净利净增、年化增收与一次性改版投入的预计回本周期。','优化落地后，在页面底部使用本地两期退货汇总 CSV 核查器（或运行示例），在浏览器本地复盘目标退货原因是否下降。'],
   limit:'所有模拟计算与 CSV 核查均在浏览器本地完成，不上传订单明细，亦不作为真实成交承诺。'},
  {id:'sources',group:'研究与交付',name:'来源与原文',task:'判断一则信息来自哪里，能回答什么问题。',path:'/content',terms:'数据 接入 权限 内容 搜索 归档 Reddit 采集',
   steps:['选择来源','限定范围','回到原文'],notes:['产品体验可先查社区讨论，发布事实优先查官方公告。已有归档适合追溯历史，近期动态先查资讯。','在内容检索中按关键词和时间缩小范围。需要补充来源时，请有运维权限的成员检查来源配置与任务状态。','对照发布时间、作者与上下文。相同声明的多次转发只能作为传播线索。'],limit:'没有结果时先放宽筛选并确认来源权限。采集时间和发布时间可能不同。'},
  {id:'explore',group:'研究与交付',name:'读懂探索图表',task:'从趋势变化定位到具体讨论，判断信号是否可信。',path:'/explore',terms:'分析 情绪 扩词 趋势 峰值 分布 占比 指标 样本',
   steps:['设定检索','比较趋势','核查证据'],notes:['输入产品名或品类词，选择可用来源和时段。先试算同义词，排除名称相同的其他产品。','先读总样本与覆盖期，再看逐日变化。比较两段时间时保持来源、过滤条件和时长一致。','进入变化明显的日期检查原文，留意活动、转载和少数高频作者。保存研究快照，保留当时的分析范围。'],limit:'讨论量反映收录样本中的活跃度。小样本占比波动很大，不能直接推算销量或市场份额。'},
  {id:'projects',group:'研究与交付',name:'持续研究一个主题',task:'把多批资料围绕同一个业务问题组织起来。',path:'/projects',terms:'项目 监测 批次 保存 工作区 研究',
   steps:['建立项目','组织资料','复查变化'],notes:['用产品、市场和问题给项目命名，例如「北美跑鞋 · 尺码反馈」。记录要验证的假设。','选择项目关联的数据，核对批次日期、平台和范围。记录检索词，方便复用。','按同一范围重复分析。将新增证据与上次研究对照，再从项目开始制作报告。'],limit:'项目资料会变化。分享结论时同时标明快照、日期和筛选条件。'},
  {id:'reports',group:'研究与交付',name:'生成与复核报告',task:'把研究快照变成可交付、可追溯的结论。',path:'/reports/new',terms:'报告 导出 下载 引用 原文 失败 进度',
   steps:['选择输入','组织章节','核对引用'],notes:['从已保存的探索研究进入报告可沿用快照。新建报告时也可选择项目，检查范围和日期。','选择适合业务问题的模板与章节，确认后生成。运行页显示处理状态，可返回报告库查找结果。','先读摘要和范围，再检查关键结论对应的证据。导出前打开引用，确认接收人有相应访问权限。'],limit:'模型不可用时请看报告标注的生成方式。离线副本不会随在线权限变化自动收回。'},
  {id:'news',group:'跟踪动态',name:'资讯与热点',task:'从一条热点追踪到独立消息源。',path:'/app/feed?view=hot',terms:'新闻 信息流 热榜 最新 动态 快讯',
   steps:['切换榜单','对照来源','延伸检索'],notes:['最新适合检查新收录消息，热榜用于发现集中讨论。用日期和来源缩小范围。','展开相关报道，对照各家发布时间，优先核验最早的原始声明。','提取产品或公司名称，在探索中检索真实反馈。需要持续跟踪时，在自动化中心选择资讯主题。'],limit:'热度基于已有样本，受收录频率和来源覆盖影响。'},
  {id:'ai',group:'跟踪动态',name:'AI 情报与日历',task:'核对模型发布消息，区分发布日期与媒体跟进。',path:'/ai',terms:'模型 日历 发布 人工智能 AI 情报',
   steps:['选择日期','查看事件','确认变化'],notes:['按日期寻找目标厂商或模型。','查看对应事件和公开出处，确认是新版本、预告还是后续报道。','核对官方说明中的对象、地区和开放条件。需要跟踪后续进展时记录准确的模型名。'],limit:'缺少事件可能是来源尚未更新。请同时检查原始公告。'},
  {id:'assistant',group:'工具与账户',name:'页面助手',task:'用当前页面的资料查原文、分析样本和生成报告。',path:'/assistant',terms:'Agent 智能 帮助 对话 怎么用 模型 规划 执行 上下文 追问',
   steps:['带入当前选择','核对步骤','继续会话'],notes:['在报告、探索或 AI 日历打开助手，提问「读取本页简报」或「查看证据」。切换对象后重新打开，新的问题优先使用当前页面的资料。','试试「调研“机械键盘”，保存到项目并生成报告」。核对来源和用量后确认操作。分析和生成各消耗一次研究任务额度，关闭页面后可在任务进度中查看。','展开完整会话，在左侧切换或删除历史。点击问题列表可按当前权限重新读取资料。标准模式不调用模型，模型规划和解读都要主动发起。'],limit:'登录后保存问题、筛选条件、执行步骤和回执。删除会话会保留已经创建的研究和报告。请勿在问题中输入凭据。访客仅在当前页面保留最近 12 个问题。'},
  {id:'mcp',group:'工具与账户',name:'个人 MCP 接入',task:'让可信客户端读取资料、保存研究或生成纯数据报告。',path:'/settings?tab=mcp',terms:'开发者 客户端 令牌 连接 token 授权 撤销 写入 项目 报告',
   steps:['限定授权','连接客户端','核验与撤销'],notes:['为每个客户端选择读取范围和期限。默认只读。保存到私有项目和生成纯数据报告需要另行授权，客户端可直接执行。','使用支持 Streamable HTTP 和自定义 Authorization 请求头的客户端。在安全配置中保存令牌，运行连接自检。不要把令牌粘贴到对话或报告。','从探索链接取 studyId，调用 save_study 或 create_report。提交报告超时后，使用相同凭据、requestId 和参数重试。按 runId 查询 report_run，完成后用 reportId 读取 report。设备停用或凭据泄露时立即吊销。'],limit:'每次新保存或新建报告消耗一次 MCP 写入额度，新建报告还占一次报告额度。吊销不会取消已提交的任务，客户端保留的数据需另行清理。'},
  {id:'automation',group:'工具与账户',name:'自动化与邮件',task:'安排周期任务，在运行前核对内容与节奏。',path:'/settings?tab=automation',terms:'定时 计划 自动化 邮件 推送 每日 周报 暂停',
   steps:['预览并启用','确认本人邮箱','查看结果与撤回'],notes:['从研究、项目、已保存查询、资讯或 AI 发布日历带入条件。固定研究成员复用原快照，固定日期会重新检索。预览下次范围内已收录的样本，再保存。默认暂停，点「恢复」启用。','在「运行与邮件」中打开当前版本的报告，预览邮件并勾选本人邮箱授权。仅发送本次不会开启自动邮件。','定时报告有新增引用且最近七天有可核实的引用时，才会尝试投递。修改或暂停计划会撤回授权，也可直接点「撤回授权」。'],limit:'需后台持续运行，调度或邮件检查延迟时请联系管理员。历史中可查看生成、跳过、受理与失败状态。服务受理后仍需确认送达。授权撤回后无法收回已经提交的邮件。'},
  {id:'quota',group:'工具与账户',name:'订阅与配额',task:'定位功能受限的原因，分清角色、来源和额度。',path:'/settings?tab=quota',terms:'用户组 权益 升级 免费 限制 用量 订阅 额度 到期',
   steps:['核对权益来源','查看用量','申请开通或续期'],notes:['在我的订阅里比较 Free、Pro 和当前有效额度。多个组按最高额度和最短间隔合并，限时个人例外优先。','研究任务、助手解读与规划、MCP 写入和自动邮件每天在 UTC 零点重置。启用计划按当前数量计算。若仅一条引用打不开，先核对来源授权。','申请将交给账户所有者处理，不会自动扣款。到期后按 Free 权益运行，超额计划执行时会暂停。续期后可在自动化中心手动恢复。'],limit:'订阅和用户组不会授予管理角色、扩大机器令牌范围或绕过系统预算。历史报告按原访问权限保留。'},
  {id:'methods',group:'研究与交付',name:'统计口径与分析方法',task:'读懂命中、入选、有效样本和图表分母。',path:'/explore',terms:'样本 命中 总体 分母 归档 情感 情绪 有效 置信度 抽样 覆盖率 CPU GPU',
   steps:['界定总体','核对分母','评估局限'],notes:['先看总命中的单位及状态。候选数表示仍需筛选的资料，精确命中依赖本次检索计划与归档覆盖。','每张图可能只使用一部分样本。检查有效字段、时间范围、对象和单位，再阅读百分比。','核对来源构成、缺测和重复发言。小样本中的单条意见可能明显改变比例，先找原文和反例。'],limit:'自动分类和情绪分析可能受到否定、假设、转述、语言和计算精度影响。重要结论请人工复核。'},
  {id:'evidence',group:'研究与交付',name:'证据与模型可读结果',task:'让一条结论可以回到对应研究、引用和原始资料。',path:'/reports?view=list',terms:'引用 导出 JSON Markdown 证据编号 标注 下载 公开 私有 结果 模型可读',
   steps:['从结论定位','核对原文','导出与分享'],notes:['打开报告章节中的引用编号或探索图上的数据点。先看引用对应的指标、日期与对象。','对照摘录前后文、原帖与讨论串。区分作者的实际体验、假设和转述。','选择 Markdown、JSON 或独立 HTML。先确认接收人可以看到原文，导出时记录研究范围和数据版本。'],limit:'报告保存的证据条数可少于引用出现次数。已删除、撤权或过期的内容可能不再允许在线回查。'},
  {id:'workspace',group:'研究与交付',name:'收藏、笔记与保存查询',task:'保存值得重用的原文和筛选条件，在下一次研究继续。',path:'/workspace',terms:'收藏 标注 笔记 已保存查询 资料夹 资产 发现 工作区 查询条件',
   steps:['保留线索','整理问题','再次检索'],notes:['在业务页面保存有价值的研究发现、原文或检索条件。需要核对具体判断时记下对应的证据。','在收藏与查询中切换研究发现、已保存查询或内容笔记。按关键词定位要继续处理的记录。','运行已保存查询前核对时间和来源。需要定期复查时，可在自动化中心复用支持的查询。'],limit:'保存查询会保留检索条件。资料更新或权限变化后，再次运行得到的结果可能不同。'},
  {id:'tasks',group:'研究与交付',name:'任务进度与恢复',task:'查找离开页面前提交的工作，判断能否安全重试。',path:'/projects?view=my-jobs',terms:'任务 进度 恢复 取消 重试 排队 卡住 缓慢 失败 断开 超时',
   steps:['找到任务','确认状态','恢复工作'],notes:['打开任务记录，结合标题、提交时间和任务类型查找。助手的连续任务还可以在原会话查看每一步回执。','已提交不等于完成。先确认当前正在检索、分析、生成还是等待确认。取消请求生效前仍可能有步骤正在结束。','已完成任务可打开结果。遇到错误先查看原因，修复来源、权限或范围后，再使用页面提供的重试与恢复入口。'],limit:'刷新或断开网络后不要急于重复提交。先回到任务记录核对，避免创建重复任务或多次占用额度。'},
  {id:'account',group:'工具与账户',name:'账户与安全验证',task:'核对当前身份，处理登录、验证和凭据管理。',path:'/settings?tab=account',terms:'登录 账号 邀请 MFA 口令 验证码 二次验证 设备 退出 安全 授权',
   steps:['核对账户','验证身份','管理凭据'],notes:['在设置查看当前登录邮箱、角色和会话。受邀加入时请使用邀请对应的邮箱。','按验证窗口提示完成二次验证。只有本人发起的操作才应继续。若会话失效，请重新登录并核实当前页面。','定期检查授权客户端和有效期。设备停用时吊销对应凭据。复制失败时先确认安全存储成功再关闭一次性展示。'],limit:'管理员机器凭据与个人 MCP 是两类独立授权。请勿把密钥、验证码或邀请链接写进助手问题、笔记或截图。'},
  {id:'operations',group:'团队与支持',name:'来源和任务运维',task:'从数据缺失追到采集记录、渠道配置和可恢复操作。',path:'/sources?tab=jobs',terms:'管理员 运维 采集 来源 渠道 供应商 模型 预算 诊断 API Key 健康 队列',
   steps:['定位来源','检查诊断','处理作业'],notes:['有运维权限的成员可以从来源历史打开对应采集任务，核对实际请求范围、最近成功时间与错误。','根据提示查看供应商配置、来源状态、渠道预算和任务诊断。完成身份验证后，仅对需要的配置做修改。','重试前核对费用、已有入库结果和原任务参数。已完成或不支持重放的作业不可重复提交。'],limit:'部分运维操作需要管理员或所有者角色。不要将真实供应商凭据发送给其他用户或助手。'},
  {id:'members',group:'团队与支持',name:'成员、用户组与权益',task:'区分团队角色、资料范围和可用功能，为成员调整计划。',path:'/settings?tab=members',terms:'管理 团队 邀请 用户组 成员 权限 角色 续期 例外 批量 Pro',
   steps:['确认成员','配置权益','复核生效值'],notes:['先确认成员邮箱、角色与来源访问。为人员分配管理角色前，核对所需管理能力。','具备操作权限的账户可管理订阅申请，按套餐或用户组配置额度。仅对少数例外指定个人限额和期限。','操作完成后核对实际生效的权益、来源和到期时间。若提示记录已更新，重新读取后再确认。'],limit:'套餐和用户组决定产品限额，管理权限和来源授权单独生效。套餐调整没有真实扣款。'},
  {id:'troubleshooting',group:'团队与支持',name:'常见问题与故障处理',task:'区分无资料、无权限、额度不足与服务异常。',path:'/projects?view=my-jobs',terms:'为什么 无法 打不开 错误 故障 失败 排查 不可用 没有结果 401 403 409 429 503',
   steps:['识别现象','核对条件','安全重试'],notes:['记录出现问题的页面、操作、时间、任务状态和错误提示。不要复制令牌、验证码或包含私有数据的请求。','若无法访问，先核对当前账户和来源权限。若结果为空，检查时间范围、筛选和样本。若无法提交，检查对应额度。','确认服务恢复和上次提交状态后，再按页面提示重试。仍未解决时，可将任务编号和脱敏后的提示交给管理员。'],limit:'提交结果不确定时，先检查运行记录。不要连续点击生成、重试或发送邮件。'},
]
const groups=['开始使用','研究与交付','跟踪动态','工具与账户','团队与支持']
lessons.sort((a,b)=>groups.indexOf(a.group)-groups.indexOf(b.group))

export function guideFor(path:string){
  const [route, query]=path.split('#')[0].split('?')
  const p=new URLSearchParams(query)
  const tab=p.get('tab')
  const view=p.get('view')
  const key=route==='/docs'?p.get('guide'):route==='/settings'?
      tab==='members'||tab==='keys'?'members':tab==='mcp'||tab==='automation'||tab==='quota'?tab:'account'
    :route==='/sources'||route==='/admin/queue'?'operations'
    :route==='/projects'&&view==='reports'?'reports'
    :route.startsWith('/reports/runs/')||route==='/projects'&&view==='my-jobs'?'tasks'
    :route.startsWith('/reports')?'reports'
    :route==='/explore'&&p.has('evidenceId')?'evidence'
    :route==='/simulator'?'simulator'
    :['/focus','/app/feed'].includes(route)?'news'
    :route==='/content'||route==='/projects'&&view==='resources'?'sources':route.slice(1)
  return lessons.find(l=>l.id===key)??lessons[0]
}

export function guidePath(lesson:Lesson,part?:string) {
  return '/docs?guide='+lesson.id+(part?'&part='+encodeURIComponent(part):'')
}

const normalize=(s:string)=>s.normalize('NFKC').toLowerCase().trim()
const index=lessons.map(l=>{
  const parts=[
    ...l.steps.map((heading,i)=>({id:'step-'+(i+1),heading,answer:l.notes[i],extra:''})),
    ...(chapters[l.id]??[]).map(c=>({id:c.id,heading:c.title,answer:c.answer,extra:[c.details,c.code?.source].join(' ')})),
  ]
  return {l,title:normalize(l.name),terms:normalize(l.terms+' '+l.id),intro:normalize(l.task+' '+l.limit),
    parts:parts.map(p=>({...p,name:normalize(p.heading),body:normalize(p.answer),extra:normalize(p.extra)}))}
})
export type LessonHit={lesson:Lesson;part?:string;heading:string;answer:string}

export function searchLessons(input:string):LessonHit[]{
  const q=normalize(input).slice(0,250)
  if(!q)return lessons.map(lesson=>({lesson,heading:lesson.name,answer:lesson.task}))
  const tokens=[...new Set([...(q.match(/[a-z0-9]+(?:[._-][a-z0-9]+)*/g)??[]),
    ...Array.from(q.matchAll(/(?=([\u4e00-\u9fff]{2}))/g),m=>m[1])])]
    .filter(w=>!['怎么','怎样','什么','如何','为何','可以','能否','这个','办法','我的','使用','的话','帮我','应该','为什么'].includes(w))
  const score=(text:string)=> (text.includes(q)?16:0)+tokens.reduce((n,w)=>n+(text.includes(w)?(w.length>2?3:1):0),0)
  return index.map(({l,title,terms,intro,parts})=>{
    const primary=score(title)*8+score(terms)*3+score(intro)
    const best=parts.map(p=>({p,points:score(p.name)*6+score(p.body)*2+score(p.extra)})).sort((a,b)=>b.points-a.points)[0]
    const selected=best.points>0 && (!title.includes(q)||best.p.name.includes(q)) ? best.p:undefined
    return {lesson:l,score:primary+best.points,part:selected?.id,heading:selected?.heading??l.name,answer:selected?.answer??l.task}
  }).filter(x=>x.score>0).sort((a,b)=>b.score-a.score)
}
export function findLessons(input:string) {
  return searchLessons(input).map(hit=>hit.lesson)
}

export function guideSection(lesson:Lesson,part:string|null):LessonHit{
  const section=index.find(x=>x.l===lesson)?.parts.find(p=>p.id===part)
  return {lesson,part:section?.id,heading:section?.heading??lesson.name,answer:section?.answer??lesson.notes[0]}
}

export function relatedLessons(lesson:Lesson){
  const related:Record<string,string[]>={
    start:['simulator','explore','reports'],simulator:['explore','reports','quota'],sources:['explore','methods','operations'],
    explore:['methods','projects','reports'],projects:['workspace','reports','automation'],reports:['evidence','tasks','automation'],
    methods:['explore','evidence','reports'],evidence:['reports','mcp','methods'],tasks:['reports','automation','troubleshooting'],
    workspace:['projects','automation','evidence'],news:['ai','explore','automation'],ai:['news','automation','evidence'],
    assistant:['reports','quota','mcp'],mcp:['evidence','quota','account'],automation:['news','quota','tasks'],
    quota:['members','account','automation'],account:['quota','mcp','members'],members:['quota','account','operations'],
    operations:['sources','tasks','troubleshooting'],troubleshooting:['tasks','account','quota'],
  }
  return (related[lesson.id]??['start']).map(id=>lessons.find(l=>l.id===id)!)
}
