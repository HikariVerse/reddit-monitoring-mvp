import type { ExploreAnalyzeResponse, ExplorePanelId } from "./explore";
import { studyQuestion } from "./explore-intent";
import { questionPanels } from "./explore-plan";
import { attributePhraseMatch } from "./research-readings";
import { priceCohortLabel } from "./price-presentation";
import { queryMeanings, type QueryMeanings } from "./search-meanings";

type Input = NonNullable<ExploreAnalyzeResponse["platformStudies"]>[number];
type Platform = Input["platform"];
type Row = Record<string,unknown>;
type Kind = "attribute" | "need" | "needCategory" | "comparison" | "amount" | "change" | "phrase" | "brand";
type Signal = {
  kind:Kind; label:string; panel:ExplorePanelId; platform:Platform; studyId:string;
  summary:string; evidenceId?:string; direction?:number; support:number; window:string;
  sourceName?:string; detail?:string; period?:{from:string; to:string};
  basis?:string; scenario?:string; community?:string; topic?:string;
  /** Core documents/events in this source. A hit series has no sample denominator. */
  total?:number;
};
export type SourceCheck = {
  status:"agreement"|"conflict"|"context"|"gap"; title:string;
  explanation:string; signals:Signal[]; coverageOnly?:true;
  interpretation?:string; verification?:string;
};
const names = {web:"资讯",reddit:"Reddit",x:"X"};
const rows = (x:unknown):Row[] => Array.isArray(x) ? x.filter(v=>v && typeof v==="object") : [];
const key = (v:unknown)=>typeof v==="string" ? v.normalize("NFKC").trim().replace(/\s+/g," ").toLowerCase() : "";
const positive = (v:unknown):v is number=>typeof v==="number" && Number.isSafeInteger(v) && v>0;
function day(v:string|null|undefined) {
  if(!v || !/^\d{4}-\d{2}-\d{2}(?:$|T)/.test(v)) return "";
  const d=Date.parse(v);
  return Number.isFinite(d) && new Date(d).toISOString().slice(0,10)===v.slice(0,10) ? v.slice(0,10) : "";
}
const titles = {attribute:"型号反馈",need:"选购条件",needCategory:"选购大类",comparison:"直接比较",amount:"同规格实付",change:"同日异常",phrase:"共同表达",brand:"品牌提及"};

// These keys only suppress restatements of the retrieval scope. Never use them
// to merge facts: two products from one catalog family can be very different.
const subjectKey=(value:unknown)=>key(value).replace(/^["“]|["”]$/g,"").replace(/[\s_-]+/g,"");
const demoMarker=/^(?:(?:模拟|演示|示例)(?:资料|数据|样本)?|demo|fixture|synthetic)$/u;
const filler=/^(?:资料|数据|消息|最新|内容|原文|来源|讨论|关于|新闻|转载|news|about|update|latest|the|and|for|of)$/u;

function informativePhrase(term:string,query:string,inScope:(part:string)=>boolean,forms?:QueryMeanings) {
  const words=term.match(/[\p{L}\p{M}\p{N}]+/gu)??[];
  if (!words.length || words.some(w=>demoMarker.test(w)) || subjectKey(words.join(""))===subjectKey(query)) return false;
  const content=words.filter(w=>!filler.test(w));
  if (!content.length || (!inScope(term) && content.every(inScope))) return false;
  // An unsegmented study can contain unrelated senses of a headword.
  // A shared attribute alone doesn't identify which one its evidence concerns.
  if (forms) {
    const text=words.join(" ").replace(/(\p{Script=Han}) (?=\p{Script=Han})/gu,"$1");
    return forms.meanings.filter(m=>m.match.test(text)).length===1;
  }
  return true;
}

function scopeNames(study:NonNullable<Input["study"]>,brands:Row[],forms?:QueryMeanings){
  const anchors=new Set([study.query,...(forms?.names??[]),...(forms?.variants??[]),
    ...(study.retrieval?.coreTerms??[]),...(study.semanticContext?.coreAliases??[])]
    .map(subjectKey).filter(Boolean));
  const names=new Set(anchors);
  for(const row of brands){
    const canonical=key(row.brand).split(/\s*[/|、]\s*/).map(subjectKey).filter(Boolean);
    const matched=Array.isArray(row.aliases_matched)?row.aliases_matched.map(subjectKey):[];
    if(anchors.has(subjectKey(row.brand)) || [...canonical,...matched].some(term=>anchors.has(term))){
      // Use only canonical names for an anchored brand, never all its
      // observed model aliases, expansion terms or competitors.
      canonical.forEach(term=>names.add(term));
      names.add(subjectKey(row.brand));
    }
  }
  return (label:string)=>{
    const parts=key(label).split(/[\s/|、]+/).filter(Boolean);
    return names.has(subjectKey(label)) || (parts.length>0 && parts.every(part=>names.has(subjectKey(part))));
  };
}

/** Compare keyed observations only. Never add sizes across sources or treat absence as a vote. */
export function synthesizeSources(inputs:readonly Input[], question="", audit?:ExploreAnalyzeResponse["sourceOverlap"]):SourceCheck[] {
  const queries=new Set(inputs.flatMap(input=>input.study?[key(input.study.query)]:[]));
  return compareScopes(inputs,studyQuestion(question,queries.size===1?[...queries][0]:undefined),audit);
}

/** Same-platform transfer uses real community identities. It must never count as multiple platforms. */
export function compareRedditCommunities(inputs:readonly {community:string;study:NonNullable<Input["study"]>}[],
  question:string,audit?:ExploreAnalyzeResponse["sourceOverlap"]):SourceCheck[]{
  if(inputs.some(s=>!/^[a-zA-Z0-9_]{2,32}$/.test(s.community)) ||
     new Set(inputs.map(s=>key(s.community))).size!==inputs.length) return [];
  return compareScopes(inputs.map(({study})=>({platform:"reddit",study})),question,audit,
    new Map(inputs.map(s=>[s.study.studyId,key(s.community)])));
}

function compareScopes(inputs:readonly Input[],question:string,audit?:ExploreAnalyzeResponse["sourceOverlap"],communities?:Map<string,string>):SourceCheck[]{
  const identify=(s:Input)=>communities?.get(s.study?.studyId??"")??s.platform;
  const sources=[...inputs].sort((a,b)=>identify(a).localeCompare(identify(b)));
  if(sources.length<2) return [];
  const wanted=questionPanels(question);
  const grouped=new Map<string,Signal[]>();
  const coverage=new Set<string>();
  const subjectPhrases=new Set<string>();
  const phraseMembers=new Map<Signal,string>();
  const reasons:string[]=[];
  for(const {platform,study,reason} of sources){
    const community=communities?.get(study?.studyId??"");
    const name=names[platform]+(community?" r/"+community:"");
    if(!study){ reasons.push(name+(reason==="platform_forbidden"?"无访问权限":"暂不可用")); continue; }
    const profile=study.sourceProfile;
    const {from,to}=profile.timeRange;
    const window=day(from) && day(to) && day(from)<=day(to) ? day(from)+" 至 "+day(to) : "";
    const news=platform==="web" || profile.sampleUnit==="article_event";
    if(!profile.analyzedDocuments) reasons.push(name+"无核心样本");
    else if(news) reasons.push(name+"仅作事件背景");
    const metrics=new Map(study.panels.flatMap(p=>p.metrics.map(m=>[m.metric_id,m] as const)));
    function data(id:string):Row {
      const m=metrics.get(id);
      return m && ["ready","exploratory"].includes(m.state) ? m.data : {};
    }
    const brands=news?[]:rows(data("MI05").brands);
    const forms=queryMeanings(study.query);
    const inScope=scopeNames(study,brands,forms);
    function add(kind:Kind,panel:ExplorePanelId,parts:string[],summary:string,support:number,ref:unknown,direction?:number,match=parts,scenario?:string){
      if(parts.some(p=>!key(p)) || (kind!=="change" && support>profile.analyzedDocuments)||
         (!key(study!.query) && kind!=="change")) return;
      const id=JSON.stringify([key(study!.query),kind,...match.map(key)]);
      const signals=grouped.get(id) ?? [];
      const proof=ref as Row | undefined;
      const evidenceId=typeof proof?.id==="string" && proof.id && proof.member_count===support && support>0 ? proof.id : undefined;
      if(!evidenceId && kind!=="change") return;
      if(signals.some(s=>s.platform===platform && s.community===community && s.direction===direction)) return;
      if((kind==="brand"||kind==="phrase") && inScope(parts[0]))coverage.add(id);
      if(kind==="phrase" && key(parts[0]).split(/\s+/).some(inScope))subjectPhrases.add(id);
      const signal:Signal={kind,panel,label:parts.join(" · "),platform,studyId:study!.studyId,
        sourceName:name,detail:summary,...(window?{period:{from:day(from),to:day(to)}}:{}),
        ...(community?{community}:{}),
        ...(kind==="need"?{topic:parts[1]}:{}),
        ...(kind==="change"?{basis:trend.basis==="archive_matches"?"archive":news?"events":"sample"}:{total:profile.analyzedDocuments}),
        ...(scenario?{scenario}:{}),summary:name+" "+summary,evidenceId,support,direction,window};
      if(kind==="phrase" && typeof proof?.membership_key==="string" && proof.membership_key)
        phraseMembers.set(signal,proof.membership_key);
      signals.push(signal);
      grouped.set(id,signals);
    }
    const trend=data("SL04");
    for(const r of rows(trend.anomalies)){
      if(!day(String(r.date)) || r.collection!=="complete" || !positive(r.observed_history_days) || r.observed_history_days<7 ||
        (r.alert!==1 && r.alert!==-1) || typeof r.documents!=="number" || !Number.isSafeInteger(r.documents) || r.documents<0) continue;
      const census=trend.basis==="archive_matches";
      add("change","P07",[String(r.date)],(census?"归档命中":news?"事件样本":"入选样本")+
        (r.alert===1?"上升":"下降")+"至 "+r.documents+(news?" 个事件":" 条"),r.documents,census?undefined:r.evidence_ref,r.alert);
    }
    if(!profile.analyzedDocuments) continue;
    const terms=data("SR06");
    for(const r of [...rows(terms.bigrams),...rows(terms.trigrams),...rows(terms.noun_phrases)]){
      const n=r.documents??r.df;
      const term=key(r.term);
      if(positive(n) && n>=2 && term && (inScope(term) || (term.length>=3 && /\s|\p{Script=Han}/u.test(term))) &&
          informativePhrase(term,study.query,inScope,forms))
        add("phrase","P04",[String(r.term)],n+(news?" 个事件":" 条"),n,r.evidence_ref);
    }
    if(news) continue;
    for(const r of rows(data("MI14").model_pairs)){
      if(r.relation_type!=="compare" || r.state!=="reported" || !positive(r.documents) ||
          ![r.brand_a,r.brand_b,r.model_a,r.model_b].every(key)) continue;
      const pair=[[String(r.brand_a),String(r.model_a)],[String(r.brand_b),String(r.model_b)]]
        .sort((a,b)=>key(a.join(" ")).localeCompare(key(b.join(" "))));
      if(key(pair[0].join(" "))===key(pair[1].join(" "))) continue;
      add("comparison","P13",[pair.map(p=>p.join(" ")).join(" 与 ")],r.documents+" 条直接比较",
        r.documents,r.evidence_ref,undefined,pair.flat());
    }
    for(const r of rows(data("MI19").feedback)){
      if(!key(r.brand)||!key(r.model)||!key(r.attribute)||!positive(r.documents)||!positive(r.threads)||
        r.threads>r.documents||!["positive","negative","mixed"].includes(String(r.polarity))) continue;
      const sign=r.polarity==="positive"?1:r.polarity==="negative"?-1:0;
      const experience=r.experience as Row|undefined;
      const conditions=Array.isArray(experience?.conditions)?experience.conditions.map(key).sort():[];
      const scenario=experience?.mixedConditions===false && conditions.length<=3 && conditions.every(Boolean)
        ? conditions.join(" / "):"";
      const used=experience?.usedDocuments;
      const detail=(typeof used==="number" && Number.isSafeInteger(used) && used>=0 && used<=r.documents
        ?"，明确使用 "+used+" 条":"，使用状态未知")+(scenario?" · "+scenario:experience?.mixedConditions?" · 多种条件":" · 条件未明");
      add("attribute","P14",[String(r.brand),String(r.model),String(r.attribute)],
        (sign>0?"正向":sign<0?"负向":"褒贬并存")+" "+r.documents+" 条"+detail,r.documents,r.evidence_ref,sign,undefined,
        used===r.documents?scenario:undefined);
    }
    const needs=data("PR02").selection_conditions as Row | undefined;
    if(needs?.method==="selection_conditions_v1" && positive(needs.total)) for(const r of rows(needs.rows)){
      if(needs.total>profile.analyzedDocuments||!key(r.attribute)||!positive(r.direct)||r.direct>needs.total||!positive(r.direct_threads)||
          r.direct_threads<2||r.direct_threads>r.direct) continue;
      add("needCategory","P10",[String(r.attribute)],r.direct+" / "+needs.total+" 篇咨询涉及该大类",r.direct,r.direct_ref);
      for(const cue of rows(r.direct_topics)){
        if(!key(cue.label)||!positive(cue.documents)||cue.documents>r.direct||!positive(cue.threads)||
           cue.threads<2||cue.threads>cue.documents||cue.threads>r.direct_threads) continue;
        add("need","P10",[String(r.attribute),String(cue.label)],cue.documents+" / "+needs.total+" 篇咨询同句提及",
          cue.documents,cue.evidence_ref);
      }
    }
    for(const r of rows(data("MI24").cohorts)){
      if(r.kind!=="实付"||r.amount_role!=="point"||!key(r.target).startsWith("model:")||
        !positive(r.threads)||r.threads<2||!positive(r.documents)||r.documents<r.threads||r.documents!==r.observations||
        !/^[A-Z]{3}$/.test(String(r.currency))||typeof r.median!=="number"||!Number.isFinite(r.median)||
        [r.market,r.publication_month,r.specification,r.period].some(v=>["","unknown","unspecified"].includes(key(v)))) continue;
      add("amount","P12",[priceCohortLabel({...r,target:String(r.target),currency:String(r.currency)})],
        "实付中位数 "+r.median+"（"+r.documents+" 条）",r.documents,r.evidence_ref,undefined,
        [r.target,r.specification,r.currency,r.market,r.publication_month,r.period].map(String));
    }
    for(const r of brands){
      if(key(r.brand)&&positive(r.documents)&&r.documents>=2 && !(forms && inScope(String(r.brand))))
        add("brand","P13",[String(r.brand)],r.documents+" 条提及",r.documents,r.evidence_ref);
    }
  }
  const results:Array<{check:SourceCheck;score:number}>=[];
  const scopeOnly:SourceCheck[]=[];
  for(const [id,signals] of grouped){
    const platforms=new Set(signals.map(s=>s.community??s.platform));
    if(platforms.size<2 || new Set(signals.map(s=>s.studyId)).size!==platforms.size) continue;
    const {kind,label,panel}=signals[0];
    // A series name alongside the anchor is useful context when a comparison
    // only finds the queried brand. A requested attribute must still match.
    const phraseForComparison=kind==="phrase" && (wanted[0]==="P13"||wanted[0]==="P14") &&
      (attributePhraseMatch(question,label)??subjectPhrases.has(id));
    if(wanted.length && !wanted.includes(panel) && !(kind==="change" && wanted.includes("P01")) &&
        !(kind==="attribute" && wanted.includes("P09")) &&
        !(kind==="phrase" && wanted.includes("P05")) && !phraseForComparison) continue;
    const aligned=kind==="change" || (signals[0].window && new Set(signals.map(s=>s.window)).size===1);
    if(coverage.has(id)){
      scopeOnly.push({status:"context",coverageOnly:true,title:"检索对象覆盖 · "+label,signals,
        explanation:(communities?"同平台社区对照。":"")+(aligned?"":"观察日期不同或未知。")+
          "仅核到检索对象或其别名，提及次数不能证明偏好或共识。可限定同一时期、型号和使用场景，再比较具体属性。"});
      continue;
    }
    const signs=new Set(signals.map(s=>s.direction));
    const uncertain=signs.has(0)||signals.length>platforms.size;
    const split=signs.has(-1)&&signs.has(1);
    const verified=audit?.find(a=>a.method==="cross_source_v1" && a.members.length===signals.length &&
      signals.every(s=>a.members.some(m=>m.studyId===s.studyId&&m.evidenceId===s.evidenceId&&m.total===s.support)));
    const overlap=verified && verified.exact+verified.near+verified.linked>0;
    const independent=verified && !overlap && verified.complete && verified.members.every(m=>m.checked===m.total && m.threads>=2);
    const mixedBasis=kind==="change" && new Set(signals.map(s=>s.basis)).size!==1;
    const comparable=signals.every(s=>s.scenario && s.scenario===signals[0].scenario);
    const strong=independent && ((kind==="attribute"&&comparable)||kind==="need"||kind==="comparison");
    const status:SourceCheck["status"]=!aligned||uncertain||!strong?"context":split?"conflict":"agreement";
    const observation=kind==="attribute" ? (uncertain?"同一属性有混合反馈":split?"同款同属性出现相反评价":"同款同属性出现同向评价")+
      (comparable?"，使用条件一致，仍需核对版本。":"，实际使用状态或场景缺失、混合或不同，仅并列核查。"):
      kind==="need"?(strong?"多处选购咨询直接提到该细项，可优先追问，未判定偏好方向。":"多个来源在咨询同句提到该细项。"):
      kind==="needCategory"?"只匹配到同一大类，无法确认具体要求一致。":
      kind==="comparison"?"双方都明确比较这两个型号，不能据此推断偏好或实际换购。":
      kind==="change"?(split?"相同日期的变化方向相反":"相同日期均出现同向异常")+"，各自相对历史基线，不能判定共同原因。":
      kind==="amount"?"可核对同条件实付记录，中位数差异不能证明价差原因。":
      kind==="brand"?"多个来源均提及该品牌，不能据此推断偏好。":
      phraseForComparison?"仅有共同用词，不能据此判定同款体验或购买偏好。":"多个来源使用相同表达，需回看语境确认是否同一件事。";
    const basis=aligned?observation:"观察日期不同或未知，只能并列核查。"+signals.map(s=>names[s.platform]+" "+(s.window||"日期未知")).filter((s,i,a)=>a.indexOf(s)===i).join("，")+"。"+
      (kind==="phrase"||kind==="brand"?observation:"");
    const note=kind==="change"?(mixedBasis?"统计总体不同，仅对照异常日期。":"事件及原文独立性未核对，只比较各自基线方向。"):
      !verified?"未核对跨源同文，不能作为独立印证。":
      overlap?"检出"+[verified.exact&&verified.exact+" 对同文",verified.near&&verified.near+" 对相似文本",verified.linked&&verified.linked+" 对共用链接"].filter(Boolean).join("、")+"，可能有转载，勿重复计证。":
      !verified.complete?"原文仅部分可核，未确认独立性。":
      !independent?"排除同文后，可核实的独立讨论串不足。":"已核对组内原文，未检出跨源同文或共链。";
    const explanation=(communities?"同平台社区对照。":"")+basis+note;
    const requested=wanted.indexOf(panel);
    const boost=requested<0 ? 0 : 45/(requested+1);
    const topic=key(signals[0].topic);
    const asksAboutItem=key(question).includes(key(label)) || (kind==="attribute" && attributePhraseMatch(question,label)) ||
      (topic && key(question).includes(topic));
    const score=boost+(asksAboutItem?20:0)+
      ({attribute:12,need:10,needCategory:2,comparison:11,amount:9,change:8,phrase:6,brand:3}[kind])+(status==="conflict"?8:status==="agreement"?5:0)+
      Math.min(3,Math.log1p(Math.min(...signals.map(s=>s.support))));
    const interpretation=aligned ? observation : (signals.every(s=>s.period)?"各来源观察期不同。":"部分来源缺少观察日期。")+
      (kind==="phrase"||kind==="brand"?observation:"仅可分别核查，不能直接判断方向是否一致。");
    results.push({score,check:{status,title:titles[kind]+" · "+label,explanation,signals,interpretation,verification:note}});
  }
  const detailed=results.some(({check})=>check.signals[0].kind==="need");
  // A brand mention is background even when all documents contain it. Use
  // this same shortlist before the bounded overlap call and in both readers.
  const seenPhrases=new Set<string>();
  const ranked=results.filter(({check})=>!detailed||check.signals[0].kind!=="needCategory")
    .sort((a,b)=>Number(a.check.signals[0].kind==="brand")-Number(b.check.signals[0].kind==="brand")||
      b.score-a.score||a.check.title.localeCompare(b.check.title))
    .filter(({check:{signals}})=>{
      if(signals[0].kind!=="phrase")return true;
      const group=JSON.stringify(signals.map(s=>[s.studyId,phraseMembers.get(s)??s.evidenceId]));
      if(seenPhrases.has(group))return false;
      seenPhrases.add(group);
      return true;
    });
  if(!ranked.length) {
    if(scopeOnly.length)return scopeOnly.sort((a,b)=>b.signals.length-a.signals.length||
      Number(b.signals[0].kind==="brand")-Number(a.signals[0].kind==="brand")||a.title.localeCompare(b.title)).slice(0,1);
    const required:Partial<Record<ExplorePanelId,string>>={
      P01:"同日达到各自完整基线阈值的异常",P07:"同日达到各自完整基线阈值的异常",
      P10:"与求助同句出现的同一条件，每个来源至少两条独立讨论串",
      P12:"同型号、规格、市场、币种与月份的可核实实付记录",
      P14:"同款同属性的评价原文",P09:"可定位到同款同属性的评价原文",
      P05:"相同的多词表达",P04:"相同的多词表达",P13:"同一品牌的提及记录",
    };
    const needed=required[wanted[0]] ?? "与本题匹配的同项记录";
    return [{status:"gap",title:"暂未找到可交叉核对的依据",
      explanation:[...reasons,"需至少两个来源提供"+needed+"。缺失不能视为反对。"].join("，"),signals:[]}];
  }
  return ranked.slice(0,3).map(r=>r.check);
}
export const checkStatus={agreement:"相互印证",conflict:"方向冲突",context:"并列线索",gap:"依据不足"};
export function sourceCheckText(check:SourceCheck) {
  return [checkStatus[check.status]+" · "+check.title,check.signals.map(s=>s.summary).join("，"),check.explanation].filter(Boolean).join("。");
}
