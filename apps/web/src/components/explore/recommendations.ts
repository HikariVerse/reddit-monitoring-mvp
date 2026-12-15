import { resolutionGroup } from '../../../../../packages/contracts/src/resolution-groups.js';
import type { ExploreEvidenceResponse, ExplorePanelId } from '../../../../../packages/contracts/src/explore.js';
import { questionPanels } from '../../../../../packages/contracts/src/explore-plan.js';
import { observedAlerts, topicExpressions } from '../../../../../packages/contracts/src/panel-comparisons.js';
import { directSignals, intent, afterSetup, timeline } from '../../../../../packages/contracts/src/explore-intent.js';
import { attributePhraseMatch, requestedFeedbackAttributes } from '../../../../../packages/contracts/src/research-readings.js';
import type { SourceCheck } from '../../../../../packages/contracts/src/source-synthesis.js';
import type { Source } from './readingSources.js';

type Row = Record<string,unknown>;
type Panel = ExplorePanelId;
type Translate = (en:string,zh:string)=>string;
const rows = (x:unknown):Row[]=>Array.isArray(x)?x.filter(r=>r && typeof r==='object'):[];
const clean = (x:unknown)=>typeof x==='string' ? x.trim() : '';
const isPositiveCount=(n:unknown):n is number=>typeof n==='number' && Number.isSafeInteger(n) && n>0;
const metricRows=(study:Study,includeSparse=false)=>new Map(study.panels.flatMap(p=>p.metrics
  .filter(m=>['ready','exploratory'].includes(m.state) || (includeSparse && m.state==='insufficient_data')).map(m=>[m.metric_id,m.data] as const)));
const keyOf=(study:string,ref:string)=>JSON.stringify([study,ref]);
type Study=NonNullable<Source['study']>;
const identityCache=new WeakMap<Study,Map<string,string>>();

// Predicate-specific IDs may differ even when two buttons open exactly the same originals.
// Group only within the child study. Legacy snapshots still work with reference IDs.
function identities(study:Study){
  const cached=identityCache.get(study);
  if(cached)return cached;
  const result=new Map<string,string>();
  function visit(value:unknown){
    if(!value || typeof value!=='object')return;
    if(Array.isArray(value)){value.forEach(visit);return;}
    const row=value as Row;
    if(typeof row.id==='string' && typeof row.membership_key==='string' && row.membership_key){
      result.set(keyOf(study.studyId,row.id),keyOf(study.studyId,'members:'+row.membership_key));
      return;
    }
    for(const child of Object.values(row))if(typeof child==='object')visit(child);
  }
  visit(study.panels);
  visit(study.semanticContext);
  identityCache.set(study,result);
  return result;
}

interface Gap {title:string; why:string; term?:string; panel?:Panel; studyId:string}

/** An empty queue may simply mean the matching evidence was already offered.
 * A follow-up plan must not contradict the answer shown above it. */
export function nextGap(sources:Source[],t:Translate):Gap|undefined{
  const available=sources.filter(s=>s.study && s.plan?.question);
  const source=available.find(s=>s.study?.sourceProfile.analyzedDocuments)??available[0];
  if(!source?.plan || !source.study)return;
  const {studyId}=source.study;
  const question=source.plan.question;
  const kind=intent(question);
  const focus=questionPanels(question)[0];
  if(kind==='ambiguous')return {studyId,
    title:t('Identify the subject first','先明确要研究的对象'),
    why:t('Specify a product, event or use case before expanding a one-character question.','单字无法可靠区分研究方向。请在研究目的里补全产品、事件或使用场景，再核查相关原文。')
  };
  const metrics=metricRows(source.study,true);
  const time=timeline(metrics);
  const {anchor,around,issue,pair,repeated,setup}=directSignals(metrics,question,time);
  if(kind==='promotion' && anchor)return {studyId,panel:around?'P12':'P01',
    title:around?t('Check the actual campaign dates','核对活动实际起止日期'):t('Complete the time window','先补齐活动前后的观测日期'),
    why:String(anchor.date)+t(' · Offer mentions in ',' 有 ')+anchor.documents+t(' items. ',' 篇原文提及促销价。')+
      (around?t('Check the same market and variant before attributing any change to the offer.',
        '对照同款同市场的活动公告和真实起止日期，排除同期上新或其他事件。'):
        t('Keep the query fixed. Both seven-day windows around this date need complete observations.',
          '保持检索范围不变，补齐提及日前后各 7 个完整观测日，再对照讨论量。')),
  };
  if(kind==='promotion')return {studyId,
    title:t('Verify an offer date before comparing volume','先补活动日期，再判断声量变化'),
    why:t('Check a dated offer for the same product and market. Compare complete seven-day windows around it, excluding the event day.','当前缺少可继续核查的活动证据。找同款同市场的活动公告，在原检索范围对照前后各 7 个完整日，排除当日。'),
    term:'coupon'
  };
  if(kind==='trend' || focus==='P01' || focus==='P07'){
    const complete=[...time.calendar.keys()].some(date=>time.compare(date));
    return {studyId,panel:complete && focus==='P07'?'P07':'P01',
      title:complete?t('Check for changes in coverage','核对观测范围是否变化'):t('Check the observation window','先核查时间覆盖'),
      why:complete?t('Compare the collection scope and concurrent events on the dates in question. A change alone does not identify its cause.',
        '对照关注日期的采集范围与同期事件。仅凭当日样本无法归因，还需核实是否存在来源调整或集中转载。'):
        t('Keep the query and source fixed. Check the day and seven complete days on either side.',
          '尚无前后各 7 天连续完整的窗口。保持检索词与来源不变，核对缺测日和日期边界。')
    };
  }
  if(kind==='pain' && issue)return {studyId,panel:'P11',
    title:t('Check resolution of ','追查「')+issue.name+t('','」的解决情况'),
    why:(repeated?t('The symptom spans ','该症状涉及 ')+issue.threads+t(' threads. ',' 个独立讨论串。'):
      t('Independent recurrence remains unconfirmed. ','尚未确认不同讨论串里重复发生。'))+
      t('Match the model and conditions, then separate resolved cases from recurrences.','先对齐型号和使用条件，分开核对已解决、仍复发和后续不明的个案。')
  };
  if(kind==='pain' && setup)return {studyId,
    title:t('Verify what happened after setup','补查安装或配置完成后的实际故障'),
    why:t('Look for first-hand incidents after setup. Check the fix and recurrence in a separate thread.','缺少能定位到安装完成后的新个案。核对首次出现时间、已试方案和是否复发，再查其他独立讨论串。'),
    term:'after setup'
  };
  if(kind==='pain')return {studyId,
    title:t('Find first-hand failure accounts','补查实际使用中的失败描述'),
    why:t('Check the same symptom across independent threads and separate resolved issues.','尚无更多可核查的问题组。按症状找独立讨论串，核实使用条件、已尝试方案和是否解决。'),
    term:'stopped working'
  };
  if(focus==='P12')return {studyId,panel:'P12',
    title:t('Separate buyer budgets from paid amounts','先分清预算和实付'),
    why:t('Check actual payments for a single variant, currency, market and billing period. Do not infer a transaction from a quoted price.',
      '限定同款、同一币种、市场和计费周期，寻找实际付款记录。仅有预算或标价时，无法推断成交区间。')
  };
  if(kind==='compare' && pair)return {studyId,panel:'P13',
    title:String(pair.model_a)+' / '+pair.model_b+t(' · Check actual use',' · 核对实际使用经历'),
    why:t('Separate purchase questions from use and switching accounts. Compare the same attribute in a shared scenario.',
      '已有直接对照。下一步区分购买前咨询、使用过两款的经历和实际换用，再按同一场景核对具体属性。')
  };
  if(kind==='compare')return {studyId,
    title:t('Find direct comparisons','查找同一用户直接对照的型号'),
    why:t('Collect two model names, then check comparisons in the same use case. Separate first-hand switches from purchase questions.','缺少新的直接对照。先从原文确认两个完整型号，再补查两者在同一场景下的比较，区分实际换用与购买前咨询。')
  };
  if(focus==='P10')return {studyId,panel:'P10',
    title:t('Which constraints rule out a purchase?','哪些条件会直接排除备选？'),
    why:t('Look for a stated budget, setting or requirement in the request itself. Check whether the poster later reported a choice.',
      '先找与诉求同句的预算、使用条件或功能要求，再对照同一讨论串中是否给出了最终选择。')
  };
}

// A successful page load is an exposure, not a claim that every member was read.
// Store only scoped IDs for the current workspace, never source text or author data.
export type Exposure = {study:string; key:string; members:string[]; subsetOf?:string[]};
export function recordExposure(previous:Exposure[],study:string,ref:string,response:ExploreEvidenceResponse,
  filtered:boolean|readonly string[]=false) {
  if(!response.items.length)return previous;
  // A filtered page proves membership in each participating set. Keep the
  // intersection separate so A∩B cannot be mistaken for A∩C as filters change.
  const filters=typeof filtered==='boolean' ? [] : filtered;
  const subsetOf=filtered===true || filters.length
    ? [...new Set([ref,...filters].map(id=>keyOf(study,id)))].sort() : undefined;
  const key=subsetOf?JSON.stringify([study,'subset',subsetOf]):keyOf(study,ref);
  const prior=previous.find(x=>x.key===key);
  const members=new Set(prior?.members);
  for(const item of response.items) members.add(JSON.stringify([item.dataset_id,item.source_id,item.document_id]));
  if(prior?.members.length===members.size)return previous;
  return [...previous.filter(x=>x.key!==key),{key,study,members:[...members],subsetOf}];
}

export interface Suggestion {
  source:Source; key:string; membersKey:string; panel:Panel; ref:string; title:string; why:string;
  count:number; minimum:number; maximum:number; score:number; term?:string; threads?:number;
  comparison?:readonly [Measure,Measure];
}
type Measure={label:string;value:number};
const contrast=(label:string,value:number,other:string,base:number):Suggestion['comparison']=>[{label,value},{label:other,value:base}];
const normalize=(term:unknown)=>clean(term).normalize('NFKC').toLowerCase().replace(/\s+/g,' ');
const brandParts=(term:unknown)=>normalize(term).split(/\s*[/|]\s*/).filter(Boolean);
const studySubjects=(study:Study)=>[study.query,...(study.retrieval?.coreTerms??[]),...(study.semanticContext?.coreAliases??[]),
  ...(study.retrieval?.trialTerms??[]).filter(r=>r.role==='alias').map(r=>r.term)].flatMap(brandParts);

// Retrieval aliases, brand names and generated cluster labels are not questions.
// A single term can still answer a requested attribute, e.g. “wear” for durability.
function expressionFilter(subjects:string[],brands:Row[],question:string){
  const names=[...subjects,...brands.flatMap(r=>[r.brand,...rows(r.models).map(m=>m.model)]).flatMap(brandParts)];
  const entities=new Set(names);
  const entityTokens=new Set(names.flatMap(term=>term.split(/[^\p{L}\p{N}]+/u)));
  return (value:unknown)=>{
    const phrase=normalize(value);
    if(!phrase || phrase.length>80 || /\s\/\s|https?:\/\//u.test(phrase) || entities.has(phrase))return false;
    const words=phrase.match(/[\p{L}\p{N}]+/gu)??[];
    if(!words.some(word=>/\p{L}/u.test(word) && !entityTokens.has(word)))return false;
    return attributePhraseMatch(question,phrase)===true || words.length>=2 || /\p{Script=Han}{3}/u.test(phrase);
  };
}
export type Rating = 'useful'|'irrelevant'|'skip';
export type Review = {key:string; panel:Panel; title:string; study:string; ref?:string};
export type Feedback = Review & {rating:Rating};
export type ReviewState = {votes:Feedback[]; pending?:Review; recent?:Review[]};

const adjacent: Partial<Record<Panel,Panel[]>>={
  P01:['P07','P06','P03'],P07:['P01','P06','P03'],P05:['P04','P03'],
  P09:['P11','P14'],P10:['P11','P14','P12'],P11:['P10','P09','P14'],
  P13:['P14'],P14:['P13','P11'],P12:['P10']
};

/** References already offered on the current screen, including decision rows
 * and supporting excerpts which do not appear in the high-level finding. */
function presented(source:Source,display:Panel[],checks:SourceCheck[]){
  const ids=new Set<string>();
  const add=(id?:string)=>{if(id)ids.add(id);};
  for(const f of source.plan?.findings??[]){
    if(!display.includes(f.panel))continue;
    add(f.evidenceId);
    f.counts?.forEach(c=>add(c.evidenceId));
  }
  const {decision,decisionPanel}=source;
  if(decision && decisionPanel && display.includes(decisionPanel)){
    add(decision.evidence_ref?.id);
    decision.supporting?.forEach(row=>add(row.evidence_ref?.id));
    for(const row of decision.needs?.rows ?? decision.comparison?.rows ?? decision.amounts ?? [])add(row.evidence_ref.id);
  }
  for(const check of checks)for(const signal of check.signals){
    if(signal.studyId===source.study?.studyId)add(signal.evidenceId);
  }
  return ids;
}

/** Within one study, each unseen range deducts all seen originals at the
 * lower end and only proven overlaps at the upper end. It estimates potential
 * additions to the reading queue, never how many items a new search will find.
 */
export function recommendations(sources:Source[],display:Panel[],history:Exposure[],votes:Feedback[],t:Translate,checks:SourceCheck[]=[]){
  const pool:Suggestion[]=[];
  const outcomes=new Map<string,{method:string;resolved:boolean}>();
  for(const source of sources){
    const {study,plan}=source;
    if(!study || !plan || !study.sourceProfile.analyzedDocuments)continue;
    const total=study.sourceProfile.analyzedDocuments;
    const opened=history.filter(h=>h.study===study.studyId);
    const seen=new Set(opened.flatMap(h=>h.members));
    const keys=identities(study);
    const groupKey=(key:string)=>keys.get(key)??key;
    const ratings=votes.filter(v=>v.study===study.studyId);
    const hidden=new Set([...opened,...ratings].map(x=>groupKey(x.key)));
    for(const id of presented(source,display,checks))hidden.add(groupKey(keyOf(study.studyId,id)));
    const rejected=new Set(ratings.filter(v=>v.rating!=='useful').map(v=>v.title));
    const overlaps=new Map<string,Set<string>>();
    for(const page of opened){
      for(const key of page.subsetOf??[]){
        const group=groupKey(key);
        const seenInGroup=overlaps.get(group)??new Set<string>();
        page.members.forEach(m=>seenInGroup.add(m));
        overlaps.set(group,seenInGroup);
      }
    }
    const desired=questionPanels(plan.question);
    const focus=intent(plan.question);
    if(focus==='ambiguous')continue;
    if(focus==='compare' && !desired.length)desired.push('P13');
    if(focus==='need' && !desired.length)desired.push('P10');
    const modelQuestion=focus==='compare' && (desired[0]==='P13'||desired[0]==='P14');
    const metrics=metricRows(study);
    const read=(id:string,field:string)=>rows(metrics.get(id)?.[field]);
    const openEnded=!desired.length && !plan.question.trim();
    const add=(panel:Panel,row:Row,title:string,why:string,priority:number,term?:string,comparison?:Suggestion['comparison'])=>{
      if(modelQuestion && panel!=='P13' && !(desired[0]==='P14' && panel==='P14'))return;
      if(rejected.has(title))return;
      const ref=row.evidence_ref as {id?:string;member_count?:number}|undefined;
      const count=ref?.member_count;
      if(typeof ref?.id!=='string' || !ref.id.trim() || !isPositiveCount(count) || count>total ||
        (row.documents!==undefined && row.documents!==count))return;
      const key=keyOf(study.studyId,ref.id);
      const membersKey=groupKey(key);
      if(hidden.has(membersKey) || (study.sourceProfile.sampleUnit==='article_event' && panel>'P08'))return;
      const direct=desired.includes(panel);
      if(desired[0]==='P14' && attributePhraseMatch(plan.question,'')===false &&
        !attributePhraseMatch(plan.question,term ?? title))return;
      if(desired[0]==='P11' && !['P11','P09','P04','P14'].includes(panel))return;
      if(desired[0]==='P09' && !['P09','P11','P04','P14'].includes(panel))return;
      // Do not follow chains of secondary matches (e.g. buying criteria →
      // attributes → an unrelated one-off comparison of two models).
      const related=adjacent[desired[0]]?.includes(panel);
      if(desired.length && !direct && !related && !(term && plan.terms.includes(term)) && !['promotion','pain','trend'].includes(focus??''))return;
      const threads=isPositiveCount(row.threads) && row.threads<=count && row.thread_coverage===count ? row.threads : undefined;
      const maximum=count-(overlaps.get(membersKey)?.size??0);
      if(maximum<=0) return;
      const minimum=Math.max(0,count-seen.size);
      const preference=ratings.filter(v=>v.panel===panel)
        .reduce((acc,v)=>acc+(v.rating==='useful'?2:v.rating==='skip'?-2:-8),0);
      // Rank the support of each candidate within its own source. Generic
      // high-frequency words cannot outrank specific evidence just by volume.
      const support=Math.min(1,(threads??count)/total);
      const score=priority+(direct?12:related?5:0)+(desired[0]===panel?5:0)+Math.log2(1+Math.min(15,threads??count))
        +(panel==='P04'?0:Math.sqrt(support)*10)
        +2*minimum/count-5*(1-maximum/count)+preference-(count===1?3:0);
      if(panel==='P11' && (row.status==='resolved'||row.status==='unresolved') && row.method && row.issue)
        outcomes.set(key,{method:JSON.stringify([study.studyId,row.issue,row.method]),resolved:row.status==='resolved'});
      if(score>0)pool.push({source,key,membersKey,panel,ref:ref.id,title,why,count,minimum,maximum,score,threads,term,comparison});
    };
    if(focus==='trend' || focus==='promotion' || desired[0]==='P01' || desired[0]==='P07'){
      const {archive,sample,compare,calendar}=timeline(metrics);
      const promo=focus==='promotion';
      const unit=archive?t('Full archive hits','全量归档命中'):t('Analyzed sample','有效分析样本');
      const anchorRows=promo ? read('PR24','promotion_days'):sample;
      const peak=Math.max(1,...[...calendar.values()].map(r=>r.total));
      const alerts=metrics.get('SL04');
      const alertDates=new Set(alerts && alerts.basis===metrics.get('SL01')?.basis ?
        observedAlerts(rows(alerts.days),alerts).anomalies.map(r=>r.date):[]);
      for(const anchor of anchorRows){
        const date=clean(promo?anchor.date:anchor.period??anchor.date);
        const window=compare(date);
        if(!window || !isPositiveCount(anchor.documents))continue;
        if(!promo && !alertDates.has(date) && window.before===window.after && window.before===7*window.anchor)continue;
        const title=promo?t('Did volume change around the offer mention on ','促销价提及日 ')+date+t('?',' 前后讨论量有变化吗？'):
          date+t(' — did volume persist?',' 当日的讨论量在随后一周持续了吗？');
        const why=unit+t(' · Prior 7 days ',' · 前 7 日 ')+window.before+t(', day ', '，当日 ')+window.anchor+
          t(', following 7 days ','，后 7 日 ')+window.after+t('. ','。')+
          (promo?t('Verify the actual offer date. A mention cannot prove causality.','核对样本中的实际活动日期，提及时间无法证明因果。'):
            t('Inspect the sample for that day. It cannot explain the entire series.','核对当日样本原文，不用个例解释整体变化。'));
        const rank=promo?Number(anchor.documents)/total:
          (alertDates.has(date)?30:0)+20*window.anchor/peak;
        add(promo?'P12':'P01',anchor,title,why,50+rank);
      }
      if(promo && !Array.isArray(metrics.get('PR24')?.promotion_days)){
        for(const role of read('PR24','roles').filter(r=>r.role==='促销价')){
          add('P12',role,t('When did this promotion actually run?','这组促销价对应的活动在哪几天？'),
            t('No complete window. Verify the offer date and compare seven full days before and after.','当前缺少完整对照窗口。先核实活动日期和市场，再以同一检索条件比较前后各 7 个完整日。'),10);
        }
      }
      continue;
    }
    if(focus==='pain' || openEnded || desired[0]==='P09'){
      const pain=metrics.get('OD06') ?? (metrics.get('OD30')?.pain as Row|undefined);
      const setup=afterSetup(plan.question);
      if(!setup)for(const r of rows(pain?.resolution_groups)){
        const issue=clean(r.issue), method=clean(r.method);
        if(!issue || !method || !['unresolved','resolved','mixed'].includes(String(r.status)))continue;
        const repeat=resolutionGroup(r).repeat;
        if(r.status==='resolved'){
          add('P11',r,t('When did ','哪些条件下「')+method+t(' resolve ','」解决了「')+issue+t('?','」？'),
            t('Check the reported fix and conditions before generalizing.','对照已解决的反例，核对型号和使用条件，不把个案解释为普遍有效。'),12);
        }else if(r.status==='mixed'){
          add('P11',r,issue+t(' · Was the fix temporary?',' · 处理后是否复发？'),
            t('Check the timeline for ','同句出现不同结果，先核对「')+method+t('.','」前后的时间顺序。'),11);
        }else{
          add('P11',r,method+t(' · Why did ','后为何仍有「')+issue+t(' persist?','」？'),
            (repeat?t('Reports span distinct threads at least a week apart. ','不同讨论串相隔至少 7 天。'):
              t('Cross-week recurrence is unconfirmed. ','尚不能确认跨周重复。'))+
              t('Verify the attempted fix and cost, then look for resolved cases under comparable conditions.','核实实际尝试和成本，再找同条件下已解决的反例。'),repeat?17:13);
        }
      }
      const legacy=!setup && !Array.isArray(pain?.inspection_groups);
      const candidates=legacy?[...rows(pain?.issue_groups),...rows(pain?.clusters)]:
        rows(setup?pain?.post_setup_groups:pain?.inspection_groups);
      for(const r of candidates){
        const name=clean(r.name);
        if(!name)continue;
        const repeat=!legacy && isPositiveCount(r.threads) && r.threads>1 && isPositiveCount(r.documents) &&
          r.threads<=r.documents && r.thread_coverage===r.documents;
        if(focus!=='pain' && !repeat)continue;
        const question=setup?t('Does “','安装配置后「')+name+t('” recur after setup?','」会复发吗？'):
          t('Under what conditions does “','「')+name+t('” occur?','」在什么使用条件下发生？');
        add('P11',r,question,
          repeat?t('Check the same version and setup across threads. Which fixes worked and when did the problem return?','按版本和使用条件对照不同讨论串，找出哪些处理办法有效、哪些情况仍会复发。'):
            t('Repetition is not established. Check the symptom and resolution before looking for a separate case.','尚不能确认重复发生。先核实症状与解决状态，再补查其他独立个案。'),repeat?14:6);
      }
      if(focus==='pain' && legacy && pain?.support)add('P11',pain.support as Row,t('Which reported issues remain unresolved?','哪些使用障碍在尝试解决后仍然存在？'),
        t('Review the problem passages before treating criticism as a failure.','回看问题语段，区分已解决、尚未解决和状态不明，不能只依据负面语气。'),2);
      if(focus==='pain')continue;
    }
    const brands=read('MI05','brands');
    const subjects=studySubjects(study);
    const informative=expressionFilter(subjects,brands,plan.question);
    const topics=read('SR08','topics');
    for(const phrase of topicExpressions(topics)){
      if(!informative(phrase.phrase))continue;
      add('P05',phrase,t('Do mentions of “','提到「')+phrase.phrase+t('” describe the same use case?','」的人在解决同一个问题吗？'),
        t('Only exact matches open here. Compare what people tried and why.','仅回查出现该表达的原文，核对使用目的和已试过的办法。'),
        phrase.distinct?6:3,phrase.phrase,contrast(t('Exact phrase','出现该表达'),phrase.documents,t('In this topic','话题组内'),phrase.group));
    }
    for(const topic of topics){
      if(topic.naming || Number(topic.documents)<2 || !informative(topic.name))continue;
      add('P05',topic,t('What needs recur in “','「')+topic.name+t('”?','」这组讨论里有哪些重复诉求？'),
        t('Check the original requests and separate similar wording from a shared need.','核实发帖人想完成的事情，排除只在措辞上相似的个案。'),2);
    }
    for(const group of read('SR01','groups')){
      if(desired[0]!=='P03')continue;
      if(!clean(group.group) || ['all','unknown'].includes(String(group.group)) || Number(group.documents)>=total || Number(group.documents)<2)continue;
      add('P03',group,t('Which topics recur in ','在 ')+group.group+t('?','，哪些话题反复被提起？'),
        t('Check whether several independent posters raised the issue or one thread drove the count.','对照作者和讨论串，区分多个用户的共同关注与单个热门讨论。'),3);
    }
    if(study.sourceProfile.sampleUnit!=='article_event'){
      const labels=read('SL07','labels');
      const negative=labels.find(r=>r.label==='negative');
      const positive=labels.find(r=>r.label==='positive');
      if(positive && negative && isPositiveCount(negative.documents) && isPositiveCount(positive.documents) &&
        positive.documents+negative.documents<=total){
        const other=display.includes('P09') || Number(positive.documents)<Number(negative.documents)?positive:negative;
        add('P09',other,other===positive?t('What did people praise, and under which conditions?','哪些体验得到肯定，有什么使用前提？'):t('What prompted the criticism?','负面讨论指向什么具体问题？'),
          t('Read the opinion in context. Check who or what it describes before comparing use cases.','先核对评价对象，再对照具体任务和使用条件，排除对其他产品或事件的评价。'),
          4,undefined,contrast(t('Positive','正向讨论'),positive.documents,t('Negative','负向讨论'),negative.documents));
      }
      const selection=metrics.get('PR02')?.selection_conditions as Row|undefined;
      if((desired[0]==='P10' || openEnded) && selection?.method==='selection_conditions_v1' &&
        isPositiveCount(selection.total) && selection.total<=total){
        for(const condition of rows(selection.rows)){
          if(!isPositiveCount(condition.direct) || condition.direct>selection.total || !isPositiveCount(condition.direct_threads)
            || condition.direct_threads>condition.direct)continue;
          for(const cue of rows(condition.direct_topics)){
            const name=clean(cue.label);
            if(!name || !isPositiveCount(cue.documents) || cue.documents>condition.direct || !isPositiveCount(cue.threads) ||
              cue.threads<2 || cue.threads>cue.documents || cue.threads>condition.direct_threads)continue;
            const title=name==='预算'?t('Is the stated budget a hard cap or a range?','提到的预算是硬上限，还是可调整的范围？'):
              name==='价格'?t('Does the price rule out an alternative?','是否有备选因为价格被排除？'):
              t('Is “','「')+name+t('” a requirement or a preference?','」是必选条件，还是偏好？');
            add('P10',cue,title,
              t('The request and this criterion occur in the same sentence in ','有 ')+cue.documents+
              t(' items across ',' 篇咨询在诉求同句提到这项条件，涉及 ')+cue.threads+
              t(' threads. Check which alternatives were ruled out.',' 个讨论串。回看哪些备选因此被排除。'),15);
          }
        }
      }
      const requests=metrics.get('PR02')?.documents;
      for(const r of read('PR02','states')){
        const state=clean(r.state);
        if(!['recommendation_request','explicit_need'].includes(state))continue;
        if(state==='recommendation_request' && display.includes('P10') && source.decision?.needs)continue;
        const asking=state==='recommendation_request';
        const split=isPositiveCount(requests) && requests<=total && isPositiveCount(r.documents) && r.documents<requests ?
          contrast(asking?t('Requests for advice','求推荐'):t('Stated needs','明确需求'),r.documents,t('All requests','全部诉求'),requests) : undefined;
        add('P10',r,asking?t('What rules out a choice before purchase?','求推荐的人会因为什么放弃一个备选？'):t('What are users trying to do, and where do current options fall short?','用户想完成什么，现有方案还差哪一步？'),
          asking?t('Check stated budgets and use cases. Look for a reason an option was ruled out.','从求推荐的原文里找预算和用途，再看发帖人是否明确排除了某个选项。'):
            t('Check the stated request and what the author has tried. Separate missing functions from configuration questions.','核对发帖人的直接诉求和已试方案，区分功能缺口与使用方法问题。'),8,undefined,split);
      }
      const amounts=read('MI24','cohorts');
      for(const r of read('MI24','price_groups')){
        const role=clean(r.kind);
        const currency=clean(r.currency);
        if(!['预算','实付'].includes(role) || !/^[A-Z]{3}$/.test(currency) || !isPositiveCount(r.documents) || r.documents<2)continue;
        const paid=role==='实付';
        add('P12',r,currency+' · '+(paid?t('Do these payments cover the same thing?','这些自述实付买到的是同一种规格吗？'):
          t('What does the budget need to cover?','预算里需要包含哪些项目？')),
          paid?t('Match product, market and billing period. Check for bundles or extra fees.','先对齐产品、市场和计费周期，再核对是否包含套装或额外费用。'):
            t('Check the spending cap, billing period and inclusions. These are requests, not payment records.','逐条核对最高可接受金额、计费周期与包含项目。预算无法证明成交价。'),10);
      }
      for(const r of read('PR24','roles')){
        const role=clean(r.role);
        if(!role || role==='未分类' || (!desired.includes('P12') && !amounts.some(a=>a.kind===role)))continue;
        add('P12',r,t('Which ','哪些「')+role+t(' amounts refer to comparable options?','」金额对应同款、同一计费周期？'),
          t('Check currency, variant and payment period before comparing prices.','逐条核对币种、规格和计费周期，再判断能否作为价格依据。'),6);
      }
      // A use or shortlisting claim needs its own original passages. Never
      // interpret a brand mention, or the complement of a role, as a choice.
      if(!modelQuestion && (openEnded || desired[0]==='P13')){
        for(const brand of brands){
          const name=clean(brand.brand);
          if(!name || !isPositiveCount(brand.documents) || brand.documents>total || !brand.roles)continue;
          const anchored=brandParts(name).some(alias=>subjects.includes(alias));
          if(openEnded && !anchored)continue;
          for(const role of ['used','considered']){
            const r=(brand.roles as Row)[role] as Row|undefined;
            if(!r || !isPositiveCount(r.documents) || r.documents<2 || r.documents>brand.documents)continue;
            const used=role==='used';
            add('P13',r,used?t('How are people using ','人们具体用 ')+name+t(' in practice?',' 做什么？'):
              t('What would lead someone to choose ','什么条件会让用户选择 ')+name+t('?','？'),
              used?t('Read the first-person accounts. Separate a purchase or brief trial from repeated use.','回看自述使用或购买的原文，区分刚入手、短期试用和持续使用，找出实际用途。'):
                t('Check stated alternatives and trade-offs. Considering a product does not confirm a purchase.','核对咨询里同时考虑的备选和取舍理由。列入备选不代表最终购买。'),
              used?12:10,undefined,contrast(used?t('Use or purchase','使用或购买'):t('Considering','列为备选'),r.documents,t('Brand mentions','提及该品牌'),brand.documents));
          }
        }
      }
      for(const r of read('MI14','model_pairs')){
        if(!clean(r.model_a) || !clean(r.model_b) || r.state==='negated' ||
          (openEnded && (!isPositiveCount(r.documents) || r.documents<2)) ||
          [r.brand_a,r.model_a].join(' ').toLowerCase()===[r.brand_b,r.model_b].join(' ').toLowerCase())continue;
        add('P13',r,String(r.model_a)+t(' vs ',' 和 ')+r.model_b+t(' — what tipped the decision?','，用户依据什么取舍？'),
          t('Read direct comparisons and separate consideration from actual switching.','原文直接比较两款型号，需区分备选、实际换用和最终偏好。'),10);
      }
      if(desired[0]==='P14' || openEnded)for(const r of read('MI19','feedback')){
        if(!clean(r.model) || !clean(r.attribute) || !clean(r.brand))continue;
        const used=(r.experience as Row|undefined)?.usedDocuments;
        if(openEnded && !(isPositiveCount(used) && used>=2 && isPositiveCount(r.documents) && used<=r.documents &&
          isPositiveCount(r.threads) && r.threads>1 && r.threads<=r.documents))continue;
        add('P14',r,r.brand+' '+r.model+t(' — under what conditions was ',' 的「')+r.attribute+t(' reported?','」反馈出现在哪些条件下？'),
          t('Read the target passage to distinguish first-hand use from consideration.','核对对象所在语段，区分亲身使用、转述和选购咨询。'),10);
      }
      for(const r of read('PR07','attributes')){
        const name=clean(r.attribute);
        const match=attributePhraseMatch(plan.question,name);
        if(!name || !isPositiveCount(r.negative) || !isPositiveCount(r.positive) || !isPositiveCount(r.documents) ||
          r.positive+r.negative>r.documents || r.low_support || match===false)continue;
        // Broad discussions can match a generic attribute lexicon for an unrelated product.
        if(!match && metrics.get('SL07')?.target!=='product_clauses')continue;
        add('P14',r,t('Why are views mixed on ','为什么对「')+name+t('?','」的评价不一致？'),
          t('Check whether opposite opinions refer to the same model and context.','先确认评价针对同一型号，再对照使用场景，找出体验差异来自哪里。'),
          10,undefined,contrast(t('Positive','正向评价'),r.positive,t('Negative','负向评价'),r.negative));
      }
    }
    const lex=[...read('SR06','noun_phrases'),...read('SR06','bigrams'),...read('SR04','terms')];
    const related=new Set(study.retrieval?.relatedTerms?.map(x=>x.toLowerCase()));
    for(const term of plan.terms){
      if(!informative(term))continue;
      const row=lex.find(r=>r.term===term && r.evidence_ref);
      if(!row || Number(row.documents)<2 || Number(row.documents)>=total)continue;
      const linked=related.has(term.toLowerCase());
      const attribute=requestedFeedbackAttributes(plan.question).find(name=>attributePhraseMatch(name,term));
      const why=linked?t('Related search term. ','关联检索词。'):'';
      add('P04',row,attribute?t('Does “','提到「')+term+t('” refer to ','」时，讨论的确实是「')+attribute+t('?','」吗？'):
        t('What are people trying to do when they say “','提到「')+term+t('”?','」时，用户想完成什么任务？'),
        why+(attribute?t('Check the exact sentence and target before counting it as feedback.','核对原句指向的产品和具体表现，排除同词不同义的用法。'):
          t('Check exact occurrences for shared goals before expanding the search.','先核对原句中的目的和限制，确认多篇原文指向相同任务后再补查。')),attribute?5:2,term);
    }
  }
  // Greedy diversity: no duplicate question, group or evidence; reduce same-source repetition.
  const selected:Suggestion[]=[];
  while(pool.length && selected.length<3){
    const score=(x:Suggestion)=>x.score-(selected.some(other=>other.source===x.source)?2:0);
    pool.sort((a,b)=>score(b)-score(a));
    const next=pool.shift()!;
    const attempt=outcomes.get(next.key);
    if(!selected.some(other=>{
      const existing=outcomes.get(other.key);
      const counterexample=existing && attempt && existing.method===attempt.method && existing.resolved!==attempt.resolved;
      return (other.panel===next.panel && !counterexample) || other.title===next.title || other.membersKey===next.membersKey;
    }))selected.push(next);
  }
  return selected;
}
