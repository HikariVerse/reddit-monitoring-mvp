import {createHash} from 'node:crypto';
import type {Pool} from 'pg';
import type {Actor} from '../../../packages/contracts/src/access';
import {evidenceExcerpt} from '../../../packages/contracts/src/report-presentation';
import type {ArchiveRuntimeFacade} from '../archive-analysis/index';
import {readBrief,evidencePage} from '../access/reading-brief';
import {fail} from '../../shared/errors';

export type Passage = {number:number;source:string;text:string;href:string;day?:string;matches?:string[];indexTerms?:string};
export type DocumentTarget={kind:'report'|'study';id:string};
export type EvidencePack={title:string;fingerprint:string;passages:Passage[];sampled:boolean;groups:number};
export type SearchPurpose='relevant'|'alternative'|'broaden';

export function cleanExcerpt(input:string,max=460){
  return input.replace(/https?:\/\/\S+|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b(?:sk|pk|api|token)[_-][\w-]{10,}\b/gi,'…')
    .replace(/(?:\+?\d[\d ()-]{8,}\d)/g,value=>/^\d{4}-\d\d-\d\d$/.test(value)?value:'…')
    .replace(/\s+/gu,' ').trim().slice(0,max);
}
const synonyms=[
  ['交通','通勤','地铁','列车','公交','subway','train','metro','transit','bus','commute'],
  ['关门','车门','关闭','夹住','door','doors','shut','closing','closed','stuck'],
  ['折叠','收纳','折起','fold','folded','folding','storage','compact'],
  ['旅行','航班','登机','飞机','机舱','flight','airplane','plane','cabin','travel','overhead'],
  ['更换','换成','改用','迁移','转用','换到','switched','moved','replaced','instead','went from'],
  ['退订','取消','停用','cancelled','canceled','cancel','unsubscribe','quit','dropped'],
  ['订阅','续费','续订','subscription','renew','subscribe','keep paying'],
  ['广告','ads','advertising','ad-free'],['图书','借阅','借书','library','libraries','borrow','libby'],
  ['分享','家人','家庭','family','household','sharing'],['否定','反例','never','didn’t',"didn't",'however','but'],
  ['研磨','磨豆','grind','grinder','grinding'],['清洁','清洗','clean','wash'],
  ['退货','退换','退款','return','refund','exchange'],
  ['不适','舒适','舒适度','佩戴','磨脚','fit','comfort','comfortable','pressure','hurt','blister'],
  ['尺码','尺寸','大小','size','sizing','narrow','wide'],
  ['价格','定价','预算','售价','报价','成本','实付','price','cost','budget','paid','expensive'],
  ['电池','续航','充电','battery','charge','charging'],
  ['问题','缺点','障碍','抱怨','痛点','problem','issue','broke','difficulty','failed'],
  ['好评','优点','喜欢','满意','great','excellent','prefer','love','recommend'],
];
export const words=(s:string)=>{
  const tokens=s.normalize('NFKC').toLowerCase().match(/[a-z0-9][a-z0-9-]+|[\u4e00-\u9fff]+/gu)??[];
  const terms=new Set(tokens.flatMap(t=>/[\u4e00-\u9fff]/.test(t)&&t.length>2?
    [...t.matchAll(/(?=([\u4e00-\u9fff]{2}))/g)].map(hit=>hit[1]):[t]));
  for(const item of ['这个','当前','情况','哪些','怎么','分析','查看','报告','研究','证据','本页','以下','and','the','for','of','with','in','to','what'])terms.delete(item);
  for(const group of synonyms)if(group.some(t=>terms.has(t)))for(const token of group)terms.add(token);
  return [...terms].slice(0,90);
};

// Index verified fact labels locally (including admitted counter-examples and contextual signals). Never add generated translations to the quoted text.
export function factLabels(facts:ReadonlyArray<{ref:string;object:string;theme:string;scene:string;argument:string;effect:string;exclude?:string;admission?:string;duplicateOf?:string}>){
  const labels=new Map<string,string>();
  for(const f of facts){
    const admitted=!f.exclude||f.admission==='counter'||f.admission==='contextual'||f.exclude==='反向'||f.exclude==='旁证';
    if(admitted&&!f.duplicateOf){
      labels.set(f.ref, [labels.get(f.ref),f.object,f.theme,f.scene,f.argument,f.effect].join(' ').toLowerCase());
    }
  }
  return labels;
}

// Prefer substantive overlap, then spread examples across sources. A marker of
// disagreement only affects retrieval and must never be presented as a conclusion.
export function rankPassages(items:readonly Passage[],q:string,goal:SearchPurpose,limit:number,seen:Set<number>=new Set()) {
  const terms=words(q);
  const candidates=items.filter(p=>!seen.has(p.number)).map(p=>{
    const body=p.text.normalize('NFKC').toLowerCase();
    const matches=terms.filter(word=>body.includes(word)||p.indexTerms?.includes(word)).slice(0,18);
    const overlap=matches.length;
    const alternative=/(?:\b(?:but|however|except|still|never|not|instead|unlike|although)\b|但|相反|并非|没有|仍然|未能|反而|却|也有)/iu.test(body);
    const score=goal==='broaden'?Math.min(overlap,1):overlap*2+(goal==='alternative'&&alternative?2.5:0);
    const {indexTerms,...passage}=p;
    return {p:{...passage,matches},score,linked:indexTerms!==undefined,overlap};
  }).filter(c=>!c.linked||goal==='broaden'||c.overlap);
  const picked:Passage[]=[];
  const counts=new Map<string,number>();
  const score=(x:(typeof candidates)[number])=>x.score-(counts.get(x.p.source)??0)*(goal==='broaden'?2:0.35);
  while(candidates.length && picked.length<limit){
    candidates.sort((a,b)=>score(b)-score(a)||a.p.number-b.p.number);
    const {p}=candidates.shift()!;
    picked.push(p);
    counts.set(p.source,(counts.get(p.source)??0)+1);
  }
  return picked;
}

type Reader={pool:Pool;archive:ArchiveRuntimeFacade;origin:string};
export async function readPack(deps:Reader,actor:Actor,doc:DocumentTarget,question:string):Promise<EvidencePack>{
  const {origin,pool,archive}=deps;
  const brief=await readBrief(pool,archive,actor,origin,doc.kind,doc.id);
  if(doc.kind==='study'&&doc.id.startsWith('atlas_')){
    const {readArtifact}=await import('../research/service.js')
    const item=await readArtifact({pool,archiveRuntime:archive},actor,doc.id)
    const labels=factLabels(item.knowledge.facts)
    const isLibrary = item.manifest?.source === 'library';
    const passages:Passage[]=item.knowledge.evidence.map((e:any,i:number)=>({
      indexTerms:labels.get(e.ref)??'',number:i+1,source:(isLibrary?(e.platform||'站内资料'):'Reddit')+' · '+e.role,text:cleanExcerpt([e.title,e.context,e.body].filter(Boolean).join(' · '),720),
      day:e.date,href:'/explore?view=atlas&studyId='+encodeURIComponent(doc.id)+'&window='+i
    }))
    return {title:cleanExcerpt(brief.title,120),passages,sampled:true,groups:new Set(item.knowledge.evidence.map((e:any)=>e.thread)).size,
      fingerprint:createHash('sha256').update(JSON.stringify([item.result_digest,passages])).digest('hex')}
  }
  const passages: Passage[]=[];
  const seen=new Set<string>();
  let sampled=false;
  const groups=new Set<string>();
  function add(id:string,source:string,title:string|undefined|null,text:string|undefined|null,href:string,day?:string|null){
    const excerpt=evidenceExcerpt({title:title??undefined,excerpt:text??''}).trim();
    const body=cleanExcerpt([title,excerpt&&excerpt!==title?excerpt:null].filter(Boolean).join(' · '));
    if(seen.has(id)||body.length<4)return;
    const url=new URL(href);
    if(url.origin!==new URL(origin).origin || !['/reports/','/explore'].some(p=>url.pathname.startsWith(p)))return;
    seen.add(id);
    groups.add(source);
    passages.push({number:passages.length+1,source:cleanExcerpt(source,100),text:body,href:url.pathname+url.search+url.hash,day:day?.slice(0,10)});
  }
  if(brief.kind==='report'){
    for(const r of brief.references){
      if(passages.length>=300){sampled=true;break;}
      add(r.id,r.source||'报告引用',r.title,r.excerpt,r.reviewUrl,r.publishedAt);
    }
  }else{
    const refs=brief.references;
    const ranked=rankPassages(refs.map((r,i)=>({number:i+1,source:r.source,text:r.title,href:r.url})),question,'relevant',4);
    sampled=refs.length>ranked.length;
    // Resolve only membership references already present in the authorized snapshot.
    for(const hit of ranked){
      const ref=refs[hit.number-1];
      const page=await evidencePage(archive,actor,origin,ref.studyId,ref.id,0,12);
      for(const r of page.references)add(r.id,ref.source||r.source||'研究资料',r.title,r.excerpt,r.reviewUrl,r.day);
      if(page.nextOffset!==null || page.total>page.references.length)sampled=true;
    }
  }
  if(!passages.length)fail(422,'该结果没有可引用的原文摘录。请核对研究范围，或在原页面打开完整简报。');
  return {title:cleanExcerpt(brief.title,120),passages,sampled,groups:groups.size,
    fingerprint:createHash('sha256').update(JSON.stringify([brief.version,brief.title,passages])).digest('hex')};
}
