type Row = Record<string,unknown>;
const rows = (x:unknown):Row[]=>Array.isArray(x)?x.filter(r=>r && typeof r==='object'):[];
const clean = (x:unknown)=>typeof x==='string' ? x.trim() : '';

/** Shared by reading order and follow-up selection. Never infer a product preference from mentions. */
export function intent(question:string){
  if(/促销|折扣|优惠券|特价|\b(?:discounts?|promo(?:tions?)?|coupons?|sales?|deals?)\b/i.test(question))return 'promotion';
  if(/痛点|使用障碍|故障|不便|失灵|卡顿|抱怨|踩坑|复发|障碍|\b(?:pain points?|problems?|issues?|failures?|defects?|malfunctions?|trouble)\b/i.test(question))return 'pain';
  if(/趋势|增长|异常|波动|峰值|高峰|暴增|下滑|骤降|声量变化|讨论量.{0,6}变化|\b(?:trends?|spikes?|surge|growth|anomal\w*|increase|decline|dropped)\b/i.test(question))return 'trend';
  if(/对比|比较|对照|哪款|型号.{0,12}取舍|\b(?:compar\w*|versus|vs)\b/i.test(question))return 'compare';
  if(/求助|新手|求推荐|选购|明确诉求|\b(?:beginners?|help|advice)\b/i.test(question))return 'need';
  if(/^[\p{L}\p{N}]$/u.test(question.trim()))return 'ambiguous';
}

export const afterSetup=(question:string)=>/安装后|配置后|设置后|\b(?:after|since)\b.{0,20}\b(?:set[ -]?up|installation|installing)\b/i.test(question);

export function studyQuestion(purpose?:string,query?:string){
  if (purpose?.trim()) return purpose.trim();
  const topic = query?.trim() ?? '';
  // Bare entities stay open ended. Support a question entered into the subject field.
  return /[?？]$|哪[些个款]|怎么|为何|为什么|是否|能否|对比|\b(?:vs|versus|compare)\b/i.test(topic) ? topic : '';
}

/** Used by the first reading and the saved report. Keep references with their own population. */
export function directSignals(metrics:Map<string,Row>, question:string, time=timeline(metrics)){
  function verified(input:unknown) {
    return rows(input).flatMap(row=>{
      const ref=row.evidence_ref as Row|undefined;
      if(!ref || typeof ref.id!=="string" || !ref.id || typeof row.documents!=="number" ||
        !Number.isSafeInteger(row.documents) || row.documents<=0 || ref.member_count!==row.documents) return [];
      return [Object.assign({},row,{documents:row.documents,evidence_ref:{...ref,id:ref.id,member_count:row.documents}})];
    }).sort((a,b)=>b.documents-a.documents);
  }
  const setup=afterSetup(question), pain=metrics.get("OD06");
  const legacy=!Array.isArray(pain?.inspection_groups);
  const groups=verified(setup?pain?.post_setup_groups:legacy?pain?.issue_groups??pain?.clusters:pain?.inspection_groups)
    .filter(row=>clean(row.name));
  const issue=groups.find(row=>row.documents>=2);
  const repeated=!!issue && (!legacy || setup) && Number(issue.threads)>1 &&
    Number(issue.threads)<=issue.documents && issue.thread_coverage===issue.documents;
  const pair=verified(metrics.get("MI14")?.model_pairs).find(row=>row.state!=="negated" &&
    clean(row.model_a) && clean(row.model_b) &&
    [row.brand_a,row.model_a].join(" ").toLowerCase()!==[row.brand_b,row.model_b].join(" ").toLowerCase());
  const offers=verified(metrics.get("PR24")?.promotion_days).filter(row=>/^\d{4}-\d\d-\d\d$/.test(clean(row.date)));
  const anchor=offers.find(row=>time.compare(String(row.date))) ?? offers[0];
  const around=anchor && time.compare(String(anchor.date));
  return {setup,legacy,groups,issue,repeated,pair,offers,anchor,around};
}

type CalendarPoint={total:number; index:number};
export function timeline(metrics:Map<string,Row>){
  const overview=metrics.get('SL01');
  const sample=rows(overview?.days);
  const archive=overview?.basis==='archive_matches';
  const series=archive?rows((overview?.archive as Row|undefined)?.days):sample;
  const calendar=new Map<string,CalendarPoint>();
  const seen=new Set<string>();
  for(const row of series){
    const date=clean(row.period ?? row.date);
    const index=Date.parse(date+'T00:00:00Z')/86400000;
    if(seen.has(date)){ calendar.delete(date); continue; }
    seen.add(date);
    if(row.collection==='complete' && Number.isInteger(index) && new Date(index*86400000).toISOString().slice(0,10)===date &&
      typeof row.documents==='number' && Number.isSafeInteger(row.documents) && row.documents>=0){
      calendar.set(date,{index,total:row.documents});
    }
  }
  const counts=new Map([...calendar.values()].map(x=>[x.index,x.total]));
  function compare(date:string){
    const anchor=calendar.get(date);
    if(!anchor)return;
    let before=0,after=0;
    for(let delta=1;delta<=7;delta++){
      const a=counts.get(anchor.index-delta), b=counts.get(anchor.index+delta);
      if(a===undefined || b===undefined)return;
      before+=a;after+=b;
    }
    return {before,after,anchor:anchor.total};
  }
  function latestWeeks(){
    const end=[...calendar.keys()].sort().at(-1);
    if(!end || series.some(row=>clean(row.period ?? row.date)>end && row.collection!=='partial'))return;
    const point=calendar.get(end)!;
    const date=(offset:number)=>new Date((point.index-offset)*86400000).toISOString().slice(0,10);
    const values=[];
    for(let delta=13;delta>=0;delta--){
      const n=counts.get(point.index-delta);
      if(n===undefined)return;
      values.push(n);
    }
    const sum=(v:number[])=>v.reduce((a,b)=>a+b,0);
    return {from:date(13),through:date(7),since:date(6),end,before:sum(values.slice(0,7)),after:sum(values.slice(7)),values};
  }
  return {sample,archive,calendar,compare,latestWeeks};
}
