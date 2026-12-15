export type Lesson = {
  id: string; group: string; name: string; task: string; path: string; terms: string;
  steps: [string, string, string]; notes: [string, string, string]; limit: string
}
export const lessons: Lesson[] = [
  {id:'start',group:'开始使用',name:'第一次市场研究',task:'用一个产品问题，走完从检索到交付的路径。',path:'/explore?q=running%20shoes',terms:'入门 快速 开始 注册 市场 跑鞋 新手 示例',
   steps:['明确问题','检查样本','交付报告'],
   notes:['例如想知道跑鞋的退货原因。登录后从「running shoes」开始，先看来源、时间和样本数量，再收窄到尺码或磨损。','打开一条高相关讨论，区分购买前咨询和使用后反馈。检查是否有重复转载，再找一条相反的意见。','保存研究后从研究结果进入报告，确认引用仍能打开。把样本局限写进结论，方便团队复查。'],
   limit:'示例只预填关键词。结果取决于账户可见的资料和所选时间范围。'},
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
  {id:'assistant',group:'工具与账户',name:'页面助手',task:'在当前页面查操作步骤、读简报，继续追问。',path:'/assistant',terms:'Agent 智能 帮助 对话 怎么用',
   steps:['打开助手','读取资料','返回核查'],notes:['通过页面顶部的助手打开侧栏。切到完整会话可继续查看本次提问。','输入「最近报告」或「资讯简报」。在研究快照和报告详情，可直接读取该对象。','点击回答中的来源返回业务页面。模型解读需单独发起，重要判断应对照引用。'],limit:'会话只在本次页面使用期间保留。切换账户或刷新会清除，普通检索不调用模型。'},
  {id:'mcp',group:'工具与账户',name:'个人 MCP 接入',task:'让外部客户端按授权范围读取平台资料。',path:'/settings?tab=mcp',terms:'开发者 客户端 令牌 连接 token 授权 撤销',
   steps:['限定授权','连接客户端','核验与撤销'],notes:['在个人 MCP 页面按用途创建独立凭据，选择需要的范围和期限。','使用页面提供的地址与配置，将令牌放到客户端的安全配置中。不要粘贴到对话或报告。','先发现工具，再读取一份允许访问的资料。设备停用或凭据泄露时，立即在个人 MCP 页面撤销。'],limit:'客户端需要支持页面说明的传输和认证方式。外部客户端已保存的数据需另行清理。'},
  {id:'automation',group:'工具与账户',name:'自动化与邮件',task:'安排周期任务，在运行前核对内容与节奏。',path:'/settings?tab=automation',terms:'定时 计划 自动化 邮件 推送 每日 周报 暂停',
   steps:['选定内容','预览计划','查看运行'],notes:['为每个跟踪目标建立一个计划，先检查是否已有相同范围的计划。','检查主题、时间范围和下次执行时间。每日跟踪时，注意窗口重叠会带来重复内容。','在自动化中心查看历史结果。不再需要时暂停，并在恢复前核对当前配额。'],limit:'邮件预览仅用于检查内容。生成成功不代表邮件已送达。'},
  {id:'quota',group:'工具与账户',name:'订阅与配额',task:'定位功能受限的原因，分清角色、来源和额度。',path:'/settings?tab=quota',terms:'用户组 权益 升级 免费 限制 用量 订阅 额度 到期',
   steps:['确认账户','查看权益','排查限制'],notes:['确认登录的账户和角色。角色决定管理能力，来源权限决定可见资料。','在设置中检查有效权益、剩余额度和期限。需要调整时联系管理员核对分组和订阅。','用量达到上限时先检查已有任务和重置时间。若仅一条引用打不开，优先核对该来源的授权。'],limit:'提升订阅不会自动授予管理员角色或其他账户的研究访问权。'},
]
export function guideFor(path: string) {
  const [route, query] = path.split('?')
  const params = new URLSearchParams(query)
  const key = route === '/docs' ? params.get('guide') : route === '/settings' ? params.get('tab') || 'quota'
    : route.startsWith('/reports') ? 'reports' : ['/focus','/app/feed'].includes(route) ? 'news'
    : route === '/workspace' ? 'projects' : route === '/content' ? 'sources' : route.slice(1)
  return lessons.find(l => l.id === key) ?? lessons[0]
}
export function findLessons(input: string) {
  const q = input.toLowerCase().trim()
  if (!q) return lessons
  const tokens = Array.from(new Set(q.match(/[a-z0-9]+/g)??[]))
  const words = [...tokens, ...Array.from(q.matchAll(/(?=([\u4e00-\u9fff]{2}))/g), m => m[1])]
  return lessons.map(l => {
    const title = [l.name,l.terms].join(' ').toLowerCase()
    const body = [l.task,...l.steps,...l.notes,l.limit].join(' ').toLowerCase()
    const score = (title.includes(q)?20:body.includes(q)?10:0) + words.reduce((n,w)=>n+(title.includes(w)?4:body.includes(w)?1:0),0)
    return {l,score}
  }).filter(x=>x.score).sort((a,b)=>b.score-a.score).map(x=>x.l)
}
