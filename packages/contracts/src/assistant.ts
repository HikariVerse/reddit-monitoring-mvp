/** Tool identifiers are a closed set. Model output never supplies resource ids, URLs or credentials. */
export const toolNames = [
  'guide','news','ai','projects','reports','runs','quota','schedules','search',
  'brief','compare','evidence','analyze','save','generate','schedule','settings',
] as const;
export type AssistantTool = typeof toolNames[number];
export const writes = ['analyze','save','generate'] as const;
export type AssistantWrite = typeof writes[number];

export type Plan = {
  tools: AssistantTool[];
  /** Stable inputs, resolved on the server on the first request only. */
  topic?: string;
  days?: number;
  studyId?: string;
  reportIds?: string[];
  projectId?: string;
  evidenceId?: string;
  evidenceStudyId?: string;
  platform?: 'web'|'reddit'|'x';
  strategy: 'local'|'model';
};
export type Receipt = {runId?:string;projectId?:string};
export type Execution = {
  state:'running'|'paused'|'stopped'|'completed';
  step?:AssistantWrite;
  message:string;
  updatedAt:string;
};
export type AgentTurn = {
  id:string; threadId:string; question:string; path:string;
  plan: Plan;
  receipts: Partial<Record<AssistantWrite,Receipt>>;
  execution?:Execution|null;
  createdAt:string;
};
export type Conversation = {
  id:string; question:string; updatedAt:string; count:number; running:number;
};

const pages = new Set(['/','/focus','/product','/app/feed','/ai','/assistant','/content','/projects','/explore','/reports','/reports/new','/sources','/workspace','/settings','/docs','/guide','/admin/queue']);
const keys = ['view','scope','tab','guide','channel','studyId','evidenceId','evidenceStudyId','point','projectId','monitorId','window','mode','includeNews','compare',
  'feedIds','offset','orderVersion','storyTopic','storyFrom','storyTo','drillTier','drillSourceId','drillGroup','drillLang','includeTrends','diverse',
  'sourceGroup','storyTerm','query','q','sourceId','platform','event','vendor','eventType','eventStatus','precision','from','to','language','tier','date','asOf','panel','topic'];

/** Keep a small reviewable page reference. Do not persist the raw browser URL (auth flows, invite codes, etc.). */
export function assistantPath(raw: string) {
  const [route, input] = raw.split('#')[0].split('?');
  if (!pages.has(route) && !/^\/reports\/(?:runs\/)?[a-f0-9-]{36}$/i.test(route)) return '/assistant';
  const source = new URLSearchParams(input);
  const params = new URLSearchParams();
  for (const key of keys) {
    const value = source.get(key)?.trim();
    if (!value || value.length > 300 || /[\u0000-\u001f]/.test(value)) continue;
    if (key==='compare') {
      const ids=value.toLowerCase().split(',');
      if (!(route==='/reports'&&source.get('view')==='list'||route==='/projects'&&source.get('view')==='reports') ||
        ids.length!==2 || ids[0]===ids[1] || !ids.every(id=>/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(id))) continue;
    }
    if (key==='feedIds' && !/^[a-f0-9-]{36}(?:,[a-f0-9-]{36}){0,5}$/i.test(value)) continue;
    if (key.endsWith('Id') && !/^[\w.:-]{1,128}$/.test(value)) continue;
    params.set(key,value);
  }
  const chapter=source.get('part');
  if (route==='/docs' && chapter && /^[a-z][a-z0-9-]{0,48}$/.test(chapter)) params.set('part',chapter);
  const query = params.toString();
  return query && query.length+route.length+1<=4096 ? route+'?'+query : route;
}

export function pageTarget(path: string) {
  const [route,input] = assistantPath(path).split('?');
  const params = new URLSearchParams(input);
  const reportId = /^\/reports\/([a-f0-9-]{36})$/i.exec(route)?.[1];
  const projectId = params.get('projectId') ?? undefined;
  const studyId = ['/explore','/projects','/reports/new'].includes(route) ? params.get('studyId') ?? undefined : undefined;
  const topic = params.get('storyTerm') || params.get('query') || params.get('q') || params.get('topic') || undefined;
  const platform = params.get('platform');
  return {route,projectId,reportId,reportPair:params.get('compare')?.split(','),studyId,topic:topic?.slice(0,256),
    platform: (platform==='reddit'||platform==='x'||platform==='web' ? platform : undefined) as Plan['platform'],
    evidenceId:params.get('evidenceId')??params.get('point')??undefined, evidenceStudyId:params.get('evidenceStudyId')??undefined};
}

function topicIn(question:string) {
  const quoted = question.match(/[「“"《]([^」”"》]{1,180})[」”"》]/u)?.[1];
  if (quoted) return quoted.trim();
  const plain = question.match(/(?:搜索|查找|检索|调研|研究一下|分析一下|分析|search for |research )\s*([^，。；、,;!?？]{2,100})/iu)?.[1]
    ?.split(/并|然后|之后|再保存|并生成|的(?:讨论|趋势|反馈|报告|研究|原文|口碑)/)[0].trim();
  return plain && !/^(一下|这|它|最近|当前|本页|上次|最新|已|我|结果|报告|研究|项目)/.test(plain) ? plain : undefined;
}

export type Suggestion = {tools:AssistantTool[];topic?:string;days?:number};
export function parseSuggestion(value:unknown):Suggestion|null {
  if (!value || typeof value!=='object') return null;
  const row=value as Record<string, unknown>;
  if (!Array.isArray(row.tools) || !row.tools.length || row.tools.length>6 ||
    row.tools.some(t=>!toolNames.includes(t)) ||
    Object.keys(row).some(k=>!['tools','topic','days'].includes(k))) return null;
  const topic=typeof row.topic==='string'?row.topic.trim().slice(0,180):undefined;
  const days=typeof row.days==='number'&&Number.isInteger(row.days)&&row.days>0&&row.days<=365?row.days:undefined;
  return {tools:[...new Set<AssistantTool>(row.tools)],topic,days};
}

/** Deterministic, free path and the same dependency rules for model-selected tools. */
export function planTurn(question:string, path:string, suggestion?:Suggestion, hasPrior=false): Plan {
  const q=question.toLowerCase();
  const target=pageTarget(path);
  const topic=suggestion?.topic||topicIn(question)||target.topic;
  const tools = new Set<AssistantTool>(suggestion?.tools??[]);
  const add = (name:AssistantTool)=>tools.add(name);
  const resource=Boolean(target.studyId||target.reportId||target.reportPair||target.projectId||hasPrior);
  const instructions= /怎么|如何|为什么|为何|是什么|什么意思|啥意思|有什么区别|帮助|操作步骤|用途|指南|本页能|使用说明|how (can|do|to)|what (?:does|is)|why (?:is|do)/i.test(q);
  if(!suggestion){
    if(instructions) add('guide');
    else {
      const scheduled=/创建计划|安排.*(?:计划|推送)|定时|每[日天周月]|订阅.*(?:报告|简报|资讯)|周期报告|设置.*推送|schedule (a|this)/.test(q);
      const compare=/对照|对比|比较|差异|compare/.test(q) && (target.reportPair||/报告|两份|reports/.test(q));
      const evidence=/证据|引用|原文|依据|支撑|出处|evidence|sources? for/.test(q);
      const generate=!scheduled && /(?:生成|新建|制作|创建|撰写|输出|出一份|写一份|整理成|转为|转成).{0,20}(?:报告|研究简报)|(?:make|create|generate|write).*report/.test(q);
      const save=/保存(?:到|为|这|当前|研究|项目|本次|并|结果)|加入项目|存入|存为|save (this|study|to)|^保存$/.test(q);
      const analyze=!target.studyId && !target.reportId && Boolean(topic) &&
        /开始研究|运行分析|分析一下|分析「|调研|开展研究|分析“|研究一下|analy[sz]e|research /.test(q);
      if (/套餐|用量|权益|配额|限额|quota|额度|剩余次数/.test(q)) add('quota');
      if (/我的自动化|自动化计划|计划列表|定时任务|我的计划|已启用计划|my schedules/.test(q)) add('schedules');
      if (/任务进度|运行进度|最近任务|生成到哪|当前任务|report runs/.test(q)) add('runs');
      if (/我的项目|最近项目|列出项目|my projects/.test(q)) add('projects');
      if (/我的报告|报告列表|最近.*报告|最新.*报告|recent reports|latest report/.test(q)) add('reports');
      if (/个人 mcp|mcp 连接|打开设置|账户设置|模型配置|管理用户|管理成员/.test(q)) add('settings');
      if (/ai (?:情报|日历|更新|模型|发布|动态)|模型(?:更新|发布|动态)|官方来源|ai releases?/.test(q) ||
          (target.route==='/ai'&&/简报|最新|更新|情报|本页|事件/.test(q))) add('ai');
      else if (/资讯简报|最新资讯|新闻简报|热点|热榜|新闻|news brief/.test(q) ||
          (['/app/feed','/focus'].includes(target.route)&&/简报|本页|最新/.test(q))) add('news');
      if (analyze) add('analyze');
      if (compare) add('compare');
      if (!compare && (resource||analyze||tools.has('reports')) &&
          (/简报|总结|概括|解读|摘要|读一下|打开最新|分析结果|summari[sz]e/.test(q)||evidence||save||generate)) add('brief');
      if (evidence && !tools.has('ai') && !tools.has('news')) add('evidence');
      if (save) add('save');
      if (generate) add('generate');
      if (scheduled) add('schedule');
      if (!analyze && topic && /检索|查找|搜索|search for/.test(q) && !tools.has('ai') && !tools.has('news')) add('search');
      if (!tools.size) add(resource?'brief':'guide');
    }
  }
  // A proposed action is a preview only. Writes have separate authenticated confirmation endpoints.
  if (tools.has('compare')&&!target.reportPair) add('reports');
  if (tools.has('evidence') && !tools.has('compare')) add('brief');
  if (tools.has('analyze') && !topic) { tools.delete('analyze'); add('guide'); }
  if (tools.has('analyze')) add('brief');
  if (tools.has('analyze') && target.studyId) tools.delete('analyze');
  if (tools.has('generate')||tools.has('save')) add('brief');
  const order: AssistantTool[]=['guide','settings','quota','schedules','projects','runs','reports','news','ai','search','analyze','compare','brief','evidence','save','generate','schedule'];
  const window=Number(q.match(/(?:近|过去)\s*(\d{1,3})\s*天/)?.[1]);
  const days = suggestion?.days ?? (window>=1&&window<=365?window:/(?:近|过去|最近)\s*(?:一周|七天|7天)|last week/.test(q)?7:
    /近一个月|最近一月/.test(q)?30:undefined);
  return {strategy:suggestion?'model':'local', tools:order.filter(t=>tools.has(t)),topic,days,
    studyId:target.studyId,reportIds:target.reportId?[target.reportId]:target.reportPair, projectId:target.projectId,
    evidenceId:target.evidenceId,evidenceStudyId:target.evidenceStudyId, platform:target.platform};
}
