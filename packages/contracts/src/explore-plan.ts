import type { ExploreAnalyzeResponse, ExplorePanelId } from "./explore";
import { attributePhraseMatch, purposeOrder, researchReadings } from "./research-readings";
import { directSignals, intent as questionIntent, studyQuestion, timeline } from "./explore-intent";
import { demandZh, observedAlerts, topicContributions, topicExpressions } from "./panel-comparisons";

type Row = Record<string, unknown>;
type Id = ExplorePanelId;
export interface ExploreFinding {
  panel: Id; title: string; detail: string; evidenceId?: string; action: string;
  /** Display the same evidence as aligned rows without parsing the narrative. */
  counts?: { label:string; value:number; evidenceId?:string }[];
  status: "supported"|"lead"|"gap";
  strength: number;
  membership?:string;
  support?:number;
  anomaly?:{basis:string; date:string; observed:number; baseline:number; history:number; days:number};
  weeks?:NonNullable<ReturnType<ReturnType<typeof timeline>["latestWeeks"]>>;
}
const rows = (x: unknown): Row[] => Array.isArray(x) ? x.filter(r=>r && typeof r==="object") : [];
const obj = (x: unknown): Row => x && typeof x === "object" ? x as Row : {};
const num = (x: unknown) => typeof x === "number" && Number.isFinite(x) ? x : 0;
const count = (r: Row) => num(r.documents ?? r.df ?? r.count ?? r.size);
const rank = (x: unknown) => rows(x).filter(count).sort((a,b)=>count(b)-count(a));
export function matchingReference(row?:Row){
  const ref=obj(row?.evidence_ref);
  return typeof ref.id==="string" && num(ref.member_count)>0 &&
      (row?.documents==null || row.documents===ref.member_count) ? ref.id : undefined;
}
const countsFor = (items:Row[], field:string, limit=3) =>
  items.slice(0,limit).map(item=>({label:String(item[field]),value:count(item),evidenceId:matchingReference(item)}));
const intentPanels: Record<string, Id[]> = {
  discussion_trend:["P01","P07","P08","P06"], active_demand:["P10","P11","P14"], pain_points:["P11","P10"],
  brand_competition:["P13","P14"], brand_attribute_matrix:["P14","P13","P11"],
  price_purchase:["P12","P10"], sentiment_reputation:["P09","P11"],
  community_audience:["P03","P04"], topic_clusters:["P05","P04","P06"], scope_overview:["P02","P01"]
};
export function questionPanels(question:string): Id[] {
  const focus=questionIntent(question);
  const ranked=purposeOrder(question).flatMap(k=>intentPanels[k]??[]);
  const direct:Id[]=focus==="promotion"?["P12","P01","P07"]:focus==="pain"?["P11","P10"]:
    focus==="trend"?(/异常|突发|波动|峰值|高峰|spike|anomal|surge/i.test(question)?["P07","P01","P08","P06"]:["P01","P07","P06"]):
    (focus==="need" && ranked[0]==="P10") || /推荐前|先问|what to ask/i.test(question)?["P10"]:
    focus==="compare" && !["P12","P03","P09","P05","P01"].includes(ranked[0])?
      ranked[0]==="P14"?["P14","P13"]:["P13","P14"]:[];
  return [...new Set([...direct,...ranked])];
}

// Fuse independent rankings, not counts from different populations.
export function explorePlan(study: Pick<ExploreAnalyzeResponse,"query"|"retrieval"|"panels"|"sourceProfile"|"semanticContext">) {
  const question=studyQuestion(study.retrieval?.purpose,study.query);
  const focus=questionIntent(question);
  const desired=questionPanels(question);
  const total=study.sourceProfile.analyzedDocuments;
  const metrics=new Map(study.panels.flatMap(p=>p.metrics.map(m=>[m.metric_id,m] as const)));
  function data(key:string):Row {
    const m=metrics.get(key);
    return m && ["ready","exploratory","insufficient_data"].includes(m.state) ? m.data : {};
  }
  const candidates=new Map<Id,{finding:ExploreFinding; relevance:number}>();
  function add(panel:Id, title:string, detail:string, action:string, relevance:number, row?:Row,
    counts?:ExploreFinding['counts'], status?:ExploreFinding["status"], chart?:Pick<ExploreFinding,"weeks"|"anomaly">) {
    const ref=obj(row?.evidence_ref);
    const evidenceId=matchingReference(row);
    const score=relevance+(evidenceId?1:0);
    const membership=evidenceId && typeof ref.membership_key==="string" ? ref.membership_key : undefined;
    const support=evidenceId ? num(ref.member_count) : undefined;
    if (score>(candidates.get(panel)?.relevance??-1)) candidates.set(panel,{finding:{panel,title,detail,action,evidenceId,
      counts, membership, support, ...chart, strength:score, status:status ?? (evidenceId && (support??0)>1?"supported":"lead")},relevance:score});
  }
  const trend=data("SL01");
  const time=timeline(new Map([["SL01",trend]]));
  const signals=directSignals(new Map(["OD06","MI14","PR24"].map(id=>[id,data(id)])),question,time);
  const archive=time.archive;
  const days=rows(archive?obj(trend.archive).days:trend.days).filter(d=>typeof d.documents==="number");
  const complete=days.filter(d=>time.calendar.has(String(d.period ?? d.date)));
  const peak=rank(complete.length ? complete : days)[0];
  const anomalies=data("SL04");
  const verified=observedAlerts(rows(anomalies.days),anomalies);
  const alerts=verified.anomalies.sort((a,b)=>Math.abs(num(b.z))-Math.abs(num(a.z)));
  const basis=archive?"归档主帖命中":study.sourceProfile.sampleUnit==="article_event"?"入选事件":"入选样本";
  const weeks=time.latestWeeks();
  const unit=archive?" 帖": " 条";
  if(weeks && (weeks.before || weeks.after) && !/峰值|哪天|peak day/i.test(question)){
    const change=weeks.after-weeks.before;
    const comparison=!change?"持平":(change>0?"增加 ":"减少 ")+Math.abs(change)+unit;
    add("P01",basis+" · 后 7 天"+comparison,
      weeks.from+" 至 "+weeks.end+"，连续两个完整七日窗口。"+(archive?"按主检索全量统计。":"仅比较入选材料。"),
      "查看日分布",focus==="trend"?9:5,undefined,undefined,"supported",{weeks});
  } else if(peak) {
    const tied=(complete.length?complete:days).filter(r=>count(r)===count(peak)).length;
    const single=(complete.length || days.length)===1;
    add("P01",basis+(single?" · "+(complete.length?"仅一个完整日":"仅一天有记录")+" ":(complete.length?"完整日":"有记录日")+"峰值 ")+count(peak)+unit,
      String(peak.period??peak.date??"")+(tied>1?" 等 "+tied+" 天并列":"")+" · "+(single?"不足以判断升降，":"")+(archive?"主检索全量，未经样本准入":"受覆盖、抽样与准入影响"),
      "核对每日分布",days.length>=7?3:0,archive?undefined:peak,undefined,complete.length>=2?"supported":"lead");
  }
  if(alerts.length || desired.includes("P07") && metrics.has("SL04")){
    const first=alerts[0];
    const basisName=anomalies.basis==="archive_matches"?"归档主帖命中":study.sourceProfile.sampleUnit==="article_event"?"入选事件":"入选样本";
    const signal=first ? String(first.date)+" · "+(num(first.z)>0?"异常上升":"异常回落") : "";
    const baseline=first ? basisName+" "+count(first)+"，此前 "+num(first.observed_history_days)+" 个完整日均值 "+
      (Math.round(num(first.baseline)*10)/10)+"。共 "+alerts.length+" 个异常日，需核对同期事件。":"";
    add("P07",first?signal:verified.eligible?"未发现异常日":"尚未形成有效基线",
      first?baseline:verified.eligible?verified.eligible+" 个可判定日期，其余日期未参与判断":"需连续完整观测和足够历史，缺测不能当作零",
      "检查异常基线",first?10:0,anomalies.basis==="archive_matches"?undefined:first,undefined,first||verified.eligible?"supported":"gap",
      first ? {anomaly:{basis:basisName,date:String(first.date),observed:count(first),baseline:num(first.baseline),
        history:num(first.observed_history_days),days:alerts.length}} : undefined);
  }
  if(!archive && alerts.length) {
    const life=rows(data("SL17").lifecycles).find(l=>l.peak===alerts[0].date);
    if(life && matchingReference(life)) add("P08","异常期 "+life.start+" 至 "+life.end,
      "样本中波动最强的一天为 "+life.peak+"。事件起点是首次观测日期，无法由此确定真实发生时间。","核查事件经过",5,life);
  }
  if(desired.includes("P06")){
    const daily=data("SR24");
    const args=[rows(daily.day_totals),rows(daily.cells),rows(daily.topics)] as const;
    const change=topicContributions(...args)[0] ?? topicContributions(...args,"partial")[0];
    if(change && change.delta && (change.previousId || change.currentId)){
      add("P06","样本构成变化 · "+change.name,change.from+" 至 "+change.to+"，该话题 "+change.before+" → "+change.after+
        " 条。按样本量变动最大的相邻两天对照，不能用来解释全量变化。","核对话题贡献",5,undefined,
        [{label:change.from,value:change.before,evidenceId:change.previousId},{label:change.to,value:change.after,evidenceId:change.currentId}],"lead");
    }
  }
  const audience=rank(data("SR01").groups).filter(r=>r.group && !["unknown","all"].includes(String(r.group)));
  if(audience.length){
    const displayed=audience.slice(0,3);
    const n=displayed.reduce((sum,r)=>sum+count(r),0);
    // SR01 groups are mutually exclusive. Only show concentration when the source confirms the denominator.
    const verifiedShare=n<=total && displayed.every(r=>typeof r.share==="number" && Math.abs(r.share-count(r)/total)<1e-6);
    const portion=(n/Math.max(total,1)).toLocaleString("zh-CN",{style:"percent",maximumFractionDigits:1});
    const title=verifiedShare ? (displayed.length>1?"前 "+displayed.length+" 组":"单组")+"占样本 "+portion : "讨论较多的来源 · "+audience[0].group;
    add("P03",title,displayed.map(r=>r.group+" "+count(r)+" 条").join(" · ")+"，仅限本次样本",
      "比较来源构成",audience.length>1?5:1,audience[0],countsFor(audience,"group"));
  }
  const topics=rank(data("SR08").topics).filter(r=>r.name);
  const named=topicExpressions(topics);
  const phrase=named[0];
  if(phrase) add("P05",(phrase.distinct?"组内突出表达":"组内重复表达")+" · "+phrase.phrase,
    "同组 "+phrase.group+" 篇中有 "+phrase.documents+" 篇出现这段用语。"+(phrase.distinct?
      "相较其他组更集中，需核对使用场景。":"也可能在其他组出现，需回看上下文。"),
    "核对这段表达",phrase.distinct?7:4,phrase,undefined,phrase.distinct?"supported":"lead");
  else if(topics.some(r=>r.naming) && desired.includes("P05")) add("P05","讨论分散，暂不能归纳共同主题",
    "已按相似度分组，代表原文中未找到有足够支持的连续表达。","看分组与原文",0,undefined,undefined,"gap");
  else if(topics.length && !topics.some(r=>r.naming)) add("P05","讨论分组 · "+topics[0].name,
    topics.slice(0,2).map(r=>r.name+" "+count(r)+" 条").join(" · "),"看代表讨论",topics.length>1?Math.min(6,3+6*count(topics[0])/Math.max(1,total)):3,topics[0],countsFor(topics,"name",2));
  const promo=study.semanticContext?.roles?.promotion;
  const promotionIntent=focus==="promotion";
  if(promotionIntent) {
    const {anchor,around}=signals;
    if (anchor) add("P12",String(anchor.date)+" · "+count(anchor)+" 篇提及促销价",
      (around ? basis+"前 7 日 "+around.before+"，当日 "+around.anchor+"，后 7 日 "+around.after+"。":"缺少前后各 7 个完整观测日。")+
      "需核对实际活动时间，不能由提及日推断促销效果。","核对促销价",20,anchor,undefined,around?"supported":"lead");
    else add("P12","暂缺可定位到日期的促销证据",
      (promo?.member_count??0)+" 条候选被标为促销。需核对同款同市场活动时间，预算或标价不能证明效果。",
      "核查价格与用途",20,promo?.member_count ? {evidence_ref:promo}:undefined,undefined,"gap");
  }
  const price=data("MI24");
  const groups=rows(price.cohorts);
  const priceDocs=count(data("PR24"));
  if(priceDocs || desired.includes("P12") && metrics.has("PR24")) add("P12",groups.length?groups.length+" 组金额可分别核对":"暂无可比金额组",
    priceDocs+" 条资料提及价格或消费，"+num(price.omitted_mentions)+" 次金额待核实。预算与成交分开看","核对金额用途",groups.length?6:0,data("PR24"),undefined,groups.length?"supported":"gap");
  const demand=data("PR02");
  const demandRows=rank(demand.states).filter(r=>count(r)<=count(demand) && typeof r.state==="string" &&
    Object.hasOwn(demandZh,r.state)).map(r=>({...r,label:demandZh[String(r.state)]}));
  const requests=count(demand);
  if(requests && requests<=total){
    const leading=demandRows[0];
    const share=100*requests/total<0.1?"不足 0.1":(100*requests/total).toLocaleString("zh-CN",{maximumFractionDigits:1});
    const context=leading ? leading.label+" "+count(leading)+" 条，意图可重叠。" : "";
    add("P10",requests+" 条明确诉求 · 占样本 "+share+"%",context+"求助不等于购买。",
      "核对具体诉求",Math.min(9,2+24*requests/total)+(leading && count(leading)>=2?2:0),demand,
      leading ? countsFor(demandRows,"label") : undefined);
  }
  const {issue,setup:postSetup,repeated}=signals;
  if(issue){
    add("P11",(postSetup?"配置后":"")+(repeated?"多串出现的症状":"待核问题线索")+" · "+issue.name,
      count(issue)+" 条相关材料。"+(repeated?issue.threads+" 个独立讨论串，仍需核实对象与场景。":"未确认独立使用经历，不按重复故障计。"),
      "检查问题原文",Math.min(8,2+20*count(issue)/Math.max(total,1)),issue,undefined,repeated?"supported":"lead");
  }
  else if(desired[0]==="P11" && metrics.has("OD06")) add("P11","还不能归纳出共同痛点",
    "没有形成可核验的问题组。可从求助原文核对对象、场景和使用障碍。","检查体验线索",5,undefined,undefined,"gap");
  const brands=rank(data("MI05").brands).filter(b=>b.brand);
  if(brands.length) add("P13","品牌提及 · "+brands[0].brand,brands.slice(0,3).map(b=>b.brand+" "+count(b)+" 条").join(" · ")+"，提及不代表偏好","查品牌语境",brands.length>1?4:1,brands[0],countsFor(brands,"brand"),"lead");
  const comparison=signals.pair;
  if(comparison) add("P13",String(comparison.model_a)+" 与 "+comparison.model_b+" 被直接比较",
    count(comparison)+" 篇提及对照。需核实提问、已使用或偏好，不能据此判定优劣。","核对型号关系",focus==="compare"?10:count(comparison)>1?8:4,comparison,undefined,"supported");
  const sentiment=data("SL09");
  const neg=rows(data("SL07").labels).find(r=>r.label==="negative");
  const den=num(sentiment.denominator);
  if(den && neg && count(neg)) add("P09",sentiment.target==="product_clauses"?"含明确负向评价":"含负向讨论",
    "明确单向评价 "+den+" 条，其中负向 "+count(neg)+" 条。全组 "+total+" 条","核对负向原文",den>=5?Math.min(7,2+12*count(neg)/Math.max(1,total)):0,neg,
    [{label:sentiment.target==="product_clauses"?"负向产品评价":"负向讨论",value:count(neg),evidenceId:matchingReference(neg)},{label:"明确单向评价",value:den},{label:"全部样本",value:total}]);
  for(const reading of researchReadings(study.panels,question,total)){
    const panel=intentPanels[reading.section]?.[0];
    if(reading.amounts && !groups.length && !desired.includes("P12")) continue;
    const single=reading.id==="M_MODEL_FEEDBACK" && !reading.comparison && desired[0]==="P14";
    if(!panel || !reading.evidence_ref || (!single && !reading.comparison && !reading.needs && !reading.amounts)) continue;
    add(panel,reading.label,reading.observation.zh+(single && focus==="compare"?"。尚无同属性的另一款可对照。":""),
      "核对判断依据",desired.includes(panel)?12:5,reading as unknown as Row,undefined,single?"lead":undefined);
  }
  const quality=data("SL26");
  if(quality.kept!=null && desired.includes("P02"))add("P02","核对重复与独立性","内容代表数 "+quality.kept+"，本次分析 "+total+" 条","查看去重口径",3);
  const tokens=(s:string)=>new Set(s.toLowerCase().match(/[a-z0-9]{2,}|[\u3400-\u9fff]/g)??[]);
  const phrases=data("SR06");
  const expressions=[...rows(phrases.noun_phrases),...rows(phrases.bigrams),...rows(data("SR04").terms)];
  const lex=rank(expressions).filter(r=>count(r)>=2 && typeof r.term==="string" && r.term.length>=2 &&
    !/^(pair|pairs|one|other|really|than|only|there|much|these|some|time|good|also|just|need|very|this|with|that|what|from|more|have|would|just|they|your|like|about|been|when|http|https|www)$/i.test(r.term) &&
    !study.query.toLowerCase().includes(r.term.toLowerCase()));
  const modelTerms=study.retrieval?.relatedTerms??[];
  const context=tokens([question,...modelTerms].join(" "));
  const overlap=(s:string)=>[...tokens(s)].filter(t=>context.has(t)).length;
  // Only suggest observed expressions connected to this question, or an
  // explicitly accepted expansion. Corpus frequency alone is not relevance.
  const topical:Partial<Record<Id,RegExp>>={
    P01:/launch|release|update|weekly|trend|season|growth|spike/i,
    P07:/launch|release|update|after|before|spike/i,
    P09:/差评|负面|negative/i.test(question)?/hate|bad|poor|disappoint|issue|regret|return|broken/i:/love|hate|bad|poor|disappoint|recommend|prefer|great|issue/i,
    P10:/help|advice|looking|beginner|first|recommend|budget|fit|need/i,
    P11:/pain|hurt|issue|problem|break|broken|fail|return|defect|tight|warranty/i,
    P12:promotionIntent?/discount|promo|deal|coupon|sale|offer/i:/price|cost|paid|budget|worth|cheap|expensive|deal/i,
    P13:/compared?|versus|switch|alternative|better/i,
    P14:/wide|width|narrow|fit|size|comfort|durab|battery|quality|weight/i,
  };
  const intent=desired[0];
  const linked=(t:string)=>overlap(t)>0 ||
    (intent==="P14" ? attributePhraseMatch(question,t) ?? topical[intent]?.test(t) : topical[intent]?.test(t)) ||
    (intent==="P13" && brands.some(b=>String(b.brand).toLowerCase()===t.toLowerCase())) ||
    (intent==="P03" && audience.some(a=>String(a.group).toLowerCase()===t.toLowerCase()) && !brands.some(b=>String(b.brand).toLowerCase()===t.toLowerCase()));
  const fused=data("SR04").phrase_order;
  const ranks=new Map((Array.isArray(fused)?fused:[]).map((term,i)=>[term,i]));
  const termScore=(r:Row)=>overlap(String(r.term))*10+35/(7+(ranks.get(r.term)??100))+Math.log1p(count(r))*(String(r.term).includes(" ")?1.5:1);
  const rankedTerms=lex.filter(r=>linked(String(r.term)) || (!intent && count(r)>=3 && count(r)<total*0.65))
    .sort((a,b)=>termScore(b)-termScore(a));
  const seenTerms=new Set<string>();
  const uniqueTerms=rankedTerms.filter(r=>{
    const key=String(r.term).trim().toLowerCase();
    if(seenTerms.has(key)) return false;
    seenTerms.add(key);
    return true;
  });
  const terms=[...new Set([...named.map(r=>r.phrase).filter(t=>!intent || linked(t) || intent==="P05"),
    ...uniqueTerms.map(t=>String(t.term)),...modelTerms.filter(linked)])]
    .filter(t=>t.trim() && t.length<=80 && !study.query.toLowerCase().includes(t.toLowerCase())).slice(0,8);
  if(uniqueTerms.length) add("P04","可追查的表达 · "+uniqueTerms[0].term,
    uniqueTerms.slice(0,3).map(r=>r.term+" "+count(r)+" 条").join(" · "),"查看用词语境",intent?4:Math.min(6,2+24*count(uniqueTerms[0])/Math.max(1,total)),uniqueTerms[0],countsFor(uniqueTerms,"term"),"lead");
  const allowed=(id:Id)=>study.sourceProfile.sampleUnit!=="article_event" || /^P0[1-8]$/.test(id);
  const available=study.panels.filter(p=>allowed(p.panel_id) && p.metrics.some(m=>["ready","exploratory"].includes(m.state))).map(p=>p.panel_id);
  const ranked=[...candidates].filter(([id])=>allowed(id)).map(([panel,{finding,relevance}])=>{
    const i=desired.indexOf(panel);
    return {finding,score:relevance+Math.min(3,overlap(finding.title))+(i<0?0:100/(i+1))};
  }).sort((a,b)=>b.score-a.score);
  const findings=ranked.filter(x=>x.score>=3 || desired.includes(x.finding.panel)).map(x=>x.finding);
  const panels=[...new Set([...desired.filter(id=>allowed(id) && (available.includes(id)||candidates.has(id))),...findings.map(f=>f.panel),...available])];
  return {panels,rankedFindings:ranked.map(x=>x.finding),findings:total || archive ? findings : [],question,terms};
}
