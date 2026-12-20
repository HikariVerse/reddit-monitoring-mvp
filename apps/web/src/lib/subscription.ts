export const fields = {
  dailySmart:['每日智能研究',0,5000],
  dailyDeep:['每日深入研究',0,5000],
  studyCents:['单题模型上限（分）',0,1500],
  monthCents:['每月模型上限（分）',0,1000000],
  studyWindows:['单题精读上限',0,1350],
  parallelStudies:['并发研究上限',0,20],
  multiSource:['多源精读（0 关、1 开）',0,1],
  dailyReports: ['每日研究任务', 0, 5000],
  dailyAssistant: ['助手解读与规划', 0, 5000],
  dailyMcpWrites: ['MCP 写入', 0, 5000],
  dailyEmails: ['自动邮件', 0, 1000],
  maxSchedules: ['启用计划', 0, 500],
  minMinutes: ['最短间隔（分钟）', 60, 1440],
} as const;
export type Key = keyof typeof fields;
export type Limits = Record<Key,number>;
export const keys = Object.keys(fields) as Key[];
export const date = (value:string)=>new Date(value).toLocaleString();
export const duration = (minutes:number)=>minutes%60===0 ? minutes/60+' 小时' : minutes+' 分钟';
export const labels:Record<string,string> = {active:'生效中',trialing:'试用中',expired:'已到期',canceled:'已终止'};
type Feature = {used:number; reason:string|null};
type Grant = {expiresAt:string; limits:Partial<Limits>};
export interface Plan extends Limits {
  catalog?:{tier:string;limits:Limits}[];
  tier:string; status:string; expiresAt:string|null; endRequested:boolean; renewalRequestedAt:string|null;
  evaluatedAt:string; reportsUsed:number; resetsAt:string; enabled:string[];
  sources:Record<Key,string>; groups:(Grant & {name:string})[]; exception:Grant|null;
  features:{assistant:Feature;email:Feature;mcpWrite:Feature};
  assistantTokens:{known:number;unknownRequests:number};
}

export function describe(limits:Partial<Limits>) {
  return keys.filter(key=>limits[key]!==undefined).map(key=>key==='minMinutes'
    ? '最短间隔 '+duration(limits[key]!) : fields[key][0]+' '+limits[key]).join(' · ');
}
