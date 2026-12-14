import type { ExploreEvidenceResponse, ExplorePanelId } from '../../../../../packages/contracts/src/explore.js';
import { questionPanels } from '../../../../../packages/contracts/src/explore-plan.js';
import { topicExpressions } from '../../../../../packages/contracts/src/panel-comparisons.js';
import { intent, afterSetup, timeline } from '../../../../../packages/contracts/src/explore-intent.js';
import { attributePhraseMatch } from '../../../../../packages/contracts/src/research-readings.js';
import type { Source } from './readingSources.js';

type Row = Record<string,unknown>;
type Panel = ExplorePanelId;
type Translate = (en:string,zh:string)=>string;
const rows = (x:unknown):Row[]=>Array.isArray(x)?x.filter(r=>r && typeof r==='object'):[];
const clean = (x:unknown)=>typeof x==='string' ? x.trim() : '';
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
  identityCache.set(study,result);
  return result;
}

/** A concrete collection plan is kept separate from suggestions with evidence. */
export function nextGap(sources:Source[],t:Translate){
  const source=sources.find(s=>s.study && s.plan?.question);
  if(!source?.plan || !source.study)return;
  const kind=intent(source.plan.question);
  if(kind==='ambiguous')return {
    title:t('Identify the subject first','先明确要研究的对象'),
    why:t('Specify a product, event or use case before expanding a one-character question.','单字无法可靠区分研究方向。请在研究目的里补全产品、事件或使用场景，再核查相关原文。')
  };
  if(kind==='promotion')return {
    title:t('Verify an offer date before comparing volume','先补活动日期，再判断声量变化'),
    why:t('Check a dated offer for the same product and market. Compare complete seven-day windows around it, excluding the event day.','当前缺少可继续核查的活动证据。找同款同市场的活动公告，在原检索范围对照前后各 7 个完整日，排除当日。'),
    term:'coupon'
  };
  if(kind==='trend')return {
    title:t('Check the observation window','先核查时间覆盖'),
    why:t('Get the peak date and both seven-day windows. Keep the source and query unchanged.','当前没有可继续核查的完整窗口。保持检索词与来源不变，补齐峰值前后各 7 日和当日原文。')
  };
  if(kind==='pain' && afterSetup(source.plan.question))return {
    title:t('Verify what happened after setup','补查安装或配置完成后的实际故障'),
    why:t('Look for first-hand incidents after setup. Check the fix and recurrence in a separate thread.','缺少能定位到安装完成后的新个案。核对首次出现时间、已试方案和是否复发，再查其他独立讨论串。'),
    term:'after setup'
  };
  if(kind==='pain')return {
    title:t('Find first-hand failure accounts','补查实际使用中的失败描述'),
    why:t('Check the same symptom across independent threads and separate resolved issues.','尚无更多可核查的问题组。按症状找独立讨论串，核实使用条件、已尝试方案和是否解决。'),
    term:'stopped working'
  };
  if(kind==='compare')return {
    title:t('Find direct comparisons','查找同一用户直接对照的型号'),
    why:t('Collect two model names, then check comparisons in the same use case. Separate first-hand switches from purchase questions.','缺少新的直接对照。先从原文确认两个完整型号，再补查两者在同一场景下的比较，区分实际换用与购买前咨询。')
  };
}

// A successful page load is an exposure, not a claim that every member was read.
// Store only scoped IDs for the current workspace, never source text or author data.
export type Exposure = {study:string; key:string; members:string[]};
export function recordExposure(previous:Exposure[],study:string,ref:string,response:ExploreEvidenceResponse,filtered=false) {
  if(!response.items.length)return previous;
  // Count filtered originals in the lower bound without hiding an entire parent group.
  const key=filtered?JSON.stringify([study,ref,'subset']):keyOf(study,ref);
  const prior=previous.find(x=>x.key===key);
  const members=new Set(prior?.members);
  for(const item of response.items) members.add(JSON.stringify([item.dataset_id,item.source_id,item.document_id]));
  if(prior?.members.length===members.size)return previous;
  return [...previous.filter(x=>x.key!==key),{key,study,members:[...members]}];
}

export interface Suggestion {
  source:Source; key:string; membersKey:string; panel:Panel; ref:string; title:string; why:string;
  count:number; minimum:number; score:number; term?:string; threads?:number;
}
export type Rating = 'useful'|'irrelevant'|'skip';
export type Review = {key:string; panel:Panel; title:string; study:string; ref?:string};
export type Feedback = Review & {rating:Rating};
export type ReviewState = {votes:Feedback[]; pending?:Review};

const adjacent: Partial<Record<Panel,Panel[]>>={
  P01:['P07','P06','P03'],P07:['P01','P06','P03'],P05:['P04','P03'],
  P09:['P11','P14'],P10:['P11','P14','P12'],P11:['P10','P09','P14'],
  P13:['P14'],P14:['P13','P11'],P12:['P10']
};

/** Novelty interval is relative to previously displayed originals of the same study.
 * Without intersections the conservative lower bound is |group| - |displayed|.
 * No numerical claim about future collection, unseen thread independence or relevance.
 */
export function recommendations(sources:Source[],display:Panel[],history:Exposure[],votes:Feedback[],t:Translate){
  const pool:Suggestion[]=[];
  for(const source of sources){
    const {study,plan}=source;
    if(!study || !plan || !study.sourceProfile.analyzedDocuments)continue;
    const total=study.sourceProfile.analyzedDocuments;
    const opened=history.filter(h=>h.study===study.studyId);
    const seen=new Set(opened.flatMap(h=>h.members));
    const keys=identities(study);
    const groupKey=(key:string)=>keys.get(key)??key;
    const hidden=new Set([...opened,...votes].map(x=>groupKey(x.key)));
    for(const f of plan.findings){
      if(!display.includes(f.panel))continue;
      for(const id of [f.evidenceId,...(f.counts??[]).map(c=>c.evidenceId)]) {
        if(id)hidden.add(groupKey(keyOf(study.studyId,id)));
      }
    }
    const desired=questionPanels(plan.question);
    const focus=intent(plan.question);
    if(focus==='ambiguous')continue;
    if(focus==='compare' && !desired.length)desired.push('P13');
    if(focus==='need' && !desired.length)desired.push('P10');
    const metrics=new Map(study.panels.flatMap(p=>p.metrics.filter(m=>['ready','exploratory'].includes(m.state)).map(m=>[m.metric_id,m.data] as const)));
    const read=(id:string,field:string)=>rows(metrics.get(id)?.[field]);
    const add=(panel:Panel,row:Row,title:string,why:string,priority:number,term?:string)=>{
      if(focus==='compare' && panel!=='P13')return;
      const ref=row.evidence_ref as {id?:string;member_count?:number}|undefined;
      const count=ref?.member_count;
      if(!ref?.id || !count || !Number.isInteger(count) || count>total ||
        (typeof row.documents==='number' && row.documents!==count))return;
      const key=keyOf(study.studyId,ref.id);
      const membersKey=groupKey(key);
      if(hidden.has(membersKey) || (study.sourceProfile.sampleUnit==='article_event' && panel>'P08'))return;
      const direct=desired.includes(panel);
      if(desired[0]==='P14' && attributePhraseMatch(plan.question,'')===false &&
        !attributePhraseMatch(plan.question,term ?? title))return;
      if(desired[0]==='P11' && !['P11','P09','P04','P14'].includes(panel))return;
      if(desired[0]==='P09' && !['P09','P11','P04','P14'].includes(panel))return;
      const related=desired.some(d=>adjacent[d]?.includes(panel));
      if(desired.length && !direct && !related && !term && !['promotion','pain','trend'].includes(focus??''))return;
      const threads=typeof row.threads==='number' && row.thread_coverage===count ? row.threads : undefined;
      const minimum=Math.max(0,count-seen.size);
      const preference=votes.filter(v=>v.panel===panel && v.study===study.studyId)
        .reduce((acc,v)=>acc+(v.rating==='useful'?2:v.rating==='skip'?-2:-8),0);
      // Rank the support of each candidate within its own source. Generic
      // high-frequency words cannot outrank specific evidence just by volume.
      const support=Math.min(1,(threads??count)/total);
      const score=priority+(direct?12:related?5:0)+(desired[0]===panel?5:0)+Math.log2(1+Math.min(15,threads??count))
        +(panel==='P04'?0:Math.sqrt(support)*10)
        +2*minimum/count+preference-(count===1?3:0);
      if(score>0)pool.push({source,key,membersKey,panel,ref:ref.id,title,why,count,minimum,score,threads,term});
    };
    if(focus==='trend' || focus==='promotion'){
      const {archive,sample,compare,calendar}=timeline(metrics);
      const promo=focus==='promotion';
      const unit=archive?t('Full archive hits','全量归档命中'):t('Analyzed sample','有效分析样本');
      const anchorRows=promo ? read('PR24','promotion_days'):sample;
      const peak=Math.max(1,...[...calendar.values()].map(r=>r.total));
      const alertDates=new Set(read('SL04','anomalies').map(r=>r.date));
      for(const anchor of anchorRows){
        const date=clean(promo?anchor.date:anchor.period);
        const window=compare(date);
        if(!window || !Number(anchor.documents))continue;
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
    if(focus==='pain'){
      const pain=metrics.get('OD06') ?? (metrics.get('OD30')?.pain as Row|undefined);
      const setup=afterSetup(plan.question);
      const legacy=!setup && !Array.isArray(pain?.inspection_groups);
      const candidates=legacy?[...rows(pain?.issue_groups),...rows(pain?.clusters)]:
        rows(setup?pain?.post_setup_groups:pain?.inspection_groups);
      for(const r of candidates){
        const name=clean(r.name);
        if(!name)continue;
        const repeat=Number(r.threads)>1 && r.thread_coverage===r.documents;
        const question=setup?t('Does “','安装配置后「')+name+t('” recur after setup?','」会复发吗？'):
          t('Under what conditions does “','「')+name+t('” occur?','」在什么使用条件下发生？');
        add('P11',r,question,
          repeat?t('Compare separate threads for symptoms, failed workarounds and resolution.','对照独立讨论串里的症状、尝试过的方案和解决结果，先确认对象相同。'):
            t('Repetition is not established. Check the symptom and resolution before looking for a separate case.','尚不能确认重复发生。先核实症状与解决状态，再补查其他独立个案。'),repeat?14:6);
      }
      if(legacy && pain?.support)add('P11',pain.support as Row,t('Which reported issues remain unresolved?','哪些使用障碍在尝试解决后仍然存在？'),
        t('Review the problem passages before treating criticism as a failure.','回看问题语段，区分已解决、尚未解决和状态不明，不能只依据负面语气。'),2);
      continue;
    }
    const topics=read('SR08','topics');
    for(const phrase of topicExpressions(topics)){
      add('P05',phrase,t('What situation leads people to use','哪些使用场景下会提到')+' “'+phrase.phrase+'” '+t('?','？'),
        t('Read the exact matches. The expression occurs in only a subset of the group.',
          '核对出现这段表达的原文，区分共同需求与相似措辞。组内共 '+phrase.group+' 篇。'),phrase.distinct?7:4,phrase.phrase);
    }
    for(const topic of topics){
      if(topic.naming || Number(topic.documents)<2 || !clean(topic.name))continue;
      add('P05',topic,t('What connects','哪些场景把')+' “'+topic.name+'” '+t('in this cluster?','联系在一起？'),
        t('Read the cluster to distinguish a recurring need from similar wording.','从同组原文区分共同诉求和措辞相似。'),6);
    }
    for(const group of read('SR01','groups')){
      if(!clean(group.group) || ['all','unknown'].includes(String(group.group)) || Number(group.documents)>=total || Number(group.documents)<2)continue;
      add('P03',group,t('Does the pattern hold in ','在 ')+group.group+t('?',' 也能看到相同现象吗？'),
        t('Compare this community with the leading one before generalizing.','对照其他社区的表述，核实结论是否只在个别社区成立。'),3);
    }
    if(study.sourceProfile.sampleUnit!=='article_event'){
      const labels=read('SL07','labels');
      const negative=labels.find(r=>r.label==='negative');
      const positive=labels.find(r=>r.label==='positive');
      if(positive && negative && Number(negative.documents)>0 && Number(positive.documents)>0){
        const other=display.includes('P09') || Number(positive.documents)<Number(negative.documents)?positive:negative;
        add('P09',other,other===positive?t('What explains the positive accounts?','正向讨论中有哪些不同条件？'):t('What prompted the criticism?','负向讨论源于哪些体验？'),
          t('Positive ','正向 ')+positive.documents+t(', negative ',' 条，负向 ')+negative.documents+
          t('. Verify the target and context before attributing the opinion.',' 条。核对讨论对象和使用条件是否一致。'),6);
      }
      for(const r of read('PR02','states')){
        const state=clean(r.state);
        if(!['recommendation_request','explicit_need'].includes(state))continue;
        add('P10',r,state==='recommendation_request'?t('Which constraints shape the shortlist?','求推荐的人带了哪些筛选条件？'):t('Which needs are still unmet?','直接提出的需求中，哪些还没被满足？'),
          t('Inspect a stated need separately from general mentions or purchase claims.','核对直接诉求中的约束和已试方案，避免把咨询当作成交。'),7);
      }
      const amounts=read('MI24','cohorts');
      for(const r of read('PR24','roles')){
        const role=clean(r.role);
        if(!role || role==='未分类' || (!desired.includes('P12') && !amounts.some(a=>a.kind===role)))continue;
        add('P12',r,t('How should we interpret ','如何解释这组')+role+t(' amounts?','金额？'),
          t('Check currency, variant and payment period before comparing prices.','逐条核对币种、规格和计费周期，再判断能否作为价格依据。'),6);
      }
      for(const r of read('MI14','model_pairs')){
        if(!r.model_a || !r.model_b || r.state==='negated')continue;
        add('P13',r,String(r.model_a)+t(' vs ',' 和 ')+r.model_b+t(' — what tipped the decision?','，用户依据什么取舍？'),
          t('Read direct comparisons and separate consideration from actual switching.','原文直接比较两款型号，需区分备选、实际换用和最终偏好。'),10);
      }
      if(desired[0]==='P14')for(const r of read('MI19','feedback')){
        if(!clean(r.model) || !clean(r.attribute) || !clean(r.brand))continue;
        add('P14',r,r.brand+' '+r.model+t(' — under what conditions was ',' 的「')+r.attribute+t(' reported?','」反馈出现在哪些条件下？'),
          t('Read the target passage to distinguish first-hand use from consideration.','核对对象所在语段，区分亲身使用、转述和选购咨询。'),10);
      }
      for(const r of read('PR07','attributes')){
        const name=clean(r.attribute);
        const match=attributePhraseMatch(plan.question,name);
        if(!name || !Number(r.negative) || !Number(r.positive) || r.low_support || match===false)continue;
        // Broad discussions can match a generic attribute lexicon for an unrelated product.
        if(!match && metrics.get('SL07')?.target!=='product_clauses')continue;
        add('P14',r,t('Why are views mixed on ','为什么对「')+name+t('?','」的评价不一致？'),
          t('Check whether opposite opinions refer to the same model and context.','同一属性有正反评价，先确认型号和场景，再判断是否存在分歧。'),9);
      }
    }
    const lex=[...read('SR06','noun_phrases'),...read('SR06','bigrams'),...read('SR04','terms')];
    const related=new Set(study.retrieval?.relatedTerms?.map(x=>x.toLowerCase()));
    for(const term of plan.terms){
      const row=lex.find(r=>r.term===term && r.evidence_ref);
      if(!row || Number(row.documents)<2 || Number(row.documents)>=total)continue;
      const linked=related.has(term.toLowerCase());
      add('P04',row,t('Does “','「')+term+t('” narrow the question?','」能否缩小研究范围？'),
        linked?t('A related retrieval term appears in the sample. Check ambiguous uses first.','关联检索词在样本中出现，先核实歧义再补查。'):
          t('A repeated phrase may identify a subtopic. Check the original context first.','样本中反复出现的表达可能对应细分场景，先看上下文再补查。'),linked?8:3,term);
    }
  }
  // Greedy diversity: no duplicate question, group or evidence; reduce same-source repetition.
  const selected:Suggestion[]=[];
  while(pool.length && selected.length<3){
    const score=(x:Suggestion)=>x.score-(selected.some(other=>other.source===x.source)?2:0);
    pool.sort((a,b)=>score(b)-score(a));
    const next=pool.shift()!;
    if(!selected.some(other=>other.panel===next.panel || other.title===next.title || other.membersKey===next.membersKey))selected.push(next);
  }
  return selected;
}
