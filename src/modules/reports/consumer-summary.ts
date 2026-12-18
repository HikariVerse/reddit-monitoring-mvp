import {actions,readConsumer,topics} from '../../../packages/contracts/src/consumer';
import type { ReportFinding,ReportSectionData,ReportScopeSummary } from './types';

// A generated narrative cannot promote general sentiment or a price point
// above an observed outcome. Only reference evidence saved in this report.
export function applyConsumerSummary(sections:ReportSectionData[],scopes:ReportScopeSummary[]){
 const executive=sections.find(s=>s.id==='executive_summary');
 if(!executive?.accounts?.length)return;
 const observations:ReportFinding[]=[],checks:ReportFinding[]=[],summaries:string[]=[];
 for(const {review,scopeId} of executive.accounts){
   const view=readConsumer(review);
   const name=scopes.find(s=>s.id===scopeId)?.sourceLabel??scopeId;
   summaries.push(name+' · '+view.headline+'。'+view.detail+' '+view.note+(view.plan?' 建议先'+view.plan.action+'。'+view.plan.decision:''));
   const seen=new Set<string>();
   for(const e of view.direct){
     if(e.check==='uncertain'||!e.saved?.length || seen.has(e.topic) || seen.size>=4)continue;
     seen.add(e.topic);
     const theme=topics[e.topic]??topics.other;
     const bind={scopeIds:[scopeId],metricIds:[],evidenceIds:e.saved};
     observations.push({...bind,title:name+' · '+actions[e.kind],kind:'observation',text:[e.product,e.day,e.quote].filter(Boolean).join(' · ')});
     checks.push({...bind,title:'验证建议 · '+theme[0],kind:'recommendation',text:'产品验收 · '+theme[1]+'。详情页 · '+theme[2]+'。售后 · '+theme[3]+'。'});
   }
 }
 for(const s of sections){
   if(s!==executive && s.id!=='business_actions')continue;
   const relevantIds=new Set(executive.accounts.flatMap(a=>[...a.review.examples,...(a.review.trace?.matches??[])].flatMap(e=>e.saved??[])));
   const reviewed=s.narrative?.verified?s.narrative.findings.filter(f=>f.evidenceIds.length&&f.evidenceIds.every(id=>relevantIds.has(id))):[];
   const findings=[...reviewed,...(s===executive?observations:checks)];
   s.evidenceIds=[...new Set(findings.flatMap(f=>f.evidenceIds))];
   s.narrative={sectionId:s.id,heading:s.title,summary:s===executive?summaries.join('\n'):
     checks.length?'以下是根据案例提出的验证任务，效果有待实测。':'证据不足，先补充消费者最终处理结果和对应订单，暂缓产品改动。',
     findings,limitations:['按本次可见材料识别，记录数不代表独立买家数或订单占比。'],verified:false};
 }
}
