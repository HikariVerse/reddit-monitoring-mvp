import {createHash} from 'node:crypto';
import type {ReportRunCreateInputType} from '../../../packages/contracts/src/reports';
import {inferReportPurpose,purposeLabels,type DecisionReport,type ReportCase,type ReportPurpose} from '../../../packages/contracts/src/report-purpose';
import type {AdaptedAnalysisBundle,ReportSectionData} from './types';
import type {Material,ReadingScope} from './decision-material';
import type {DecisionReview} from './decision-review';
import {reviewReturns} from './decision-returns';
import {reviewRemedies} from './decision-remedies';

export const isBrief=(input:ReportRunCreateInputType)=>input.delivery==='decision'||input.delivery==='results';

function digest(rows:Material[]):DecisionReview{
  const items:ReportCase[]=rows.slice(0,100).map(({entry,body})=>({
    title:entry.title||entry.sourceLabel,evidenceId:entry.id,quote:body.slice(0,450),label:'原文摘录',
    reason:'',tone:'context',highlights:[],
  }));
  return {status:'results',headline:'检索结果 · '+items.length+' 条原文',
    basis:'按来源和研究快照中的顺序列出原文摘录，保留日期与出处。',
    missing:rows.length>items.length?'当前列出前 '+items.length+' 条，其他资料可回到原研究查看。':'',
    action:'',matchedIds:items.map(item=>item.evidenceId),
    groups:items.length?[{title:'原文与出处',description:'',items}]:[],
    method:['本次只整理检索结果，较长内容保留开头，完整上下文以原文为准。'],nextSteps:[]};
}

function assess(purpose:ReportPurpose,rows:Material[]):DecisionReview{
  if(purpose==='digest')return digest(rows);
  if(purpose==='returns')return reviewReturns(rows);
  if(purpose==='remedies')return reviewRemedies(rows);
  if(purpose==='return_rate')return {
    status:'missing_data',headline:'暂时无法判断退货率是否上升',
    basis:'这批材料记录的是讨论。发帖增加可能来自讨论热度变化，无法说明每百笔订单中有多少笔退货。',
    missing:'缺少两个可比时段的订单数和其中发生退货的订单数，还需统一商品范围与退货观察期。',
    action:'先从订单系统按下单月导出同一组商品的订单和退货记录，等两个时段的退货窗口都结束后再比较。',
    groups:[],matchedIds:[],method:['以订单为单位，同一订单多次退货只计一次。每期退货率 = 观察期内发生退货的订单数 ÷ 同批符合条件的订单数。分母为零时不计算。'],
    nextSteps:['分别核对各款、尺码和渠道，排除商品结构变化。','保留两期分子与分母，样本过少时先扩大观察范围。']};
  return {status:rows.length?'not_detected':'insufficient',headline:'现有证据还无法直接回答这个问题',
    basis:'核查范围内没有识别到足以支持判断的原文。',action:'回到原研究核对直接经历和出现结果的时间。',missing:'需要当事人说明发生了什么及后续结果。',
    groups:[],matchedIds:[],method:['未识别到直接证据不代表实际没有发生。'],nextSteps:[]};
}

export function buildDecisionReport(plan:ReportRunCreateInputType,scopes:ReadingScope[]):AdaptedAnalysisBundle{
  const question=plan.question?.trim()||plan.focus?.trim()||'只导出检索结果';
  const purpose=plan.delivery==='results'?'digest':inferReportPurpose(question).kind;
  const rows=scopes.flatMap(s=>s.rows);
  const {matchedIds,...review}=assess(purpose,rows);
  const matched=new Set(matchedIds);
  const coverage=scopes.map(({scope,rows,full,basis})=>({scopeId:scope.id,label:scope.sourceLabel,
    available:scope.analyzedCount,reviewed:rows.length,complete:full,basis,matched:rows.filter(r=>matched.has(r.entry.id)).length}));
  const limitations=[
    ...(rows.some(r=>/^【模拟】/.test(r.entry.title)||r.entry.sourceLabel.includes('模拟资料'))?['含模拟资料，仅供核对操作流程。']:[]),
    ...(coverage.some(c=>!c.complete)?['只核查了可回查的部分样本，结果不覆盖全部命中。']:[]),
    ...(purpose!=='digest'?['同一讨论中可能有多个发言。按原文记录计数，不能推算独立买家数、销量或发生率。']:[]),
  ];
  const decision:DecisionReport={version:1,purpose,question,...review,coverage,limitations};
  const byId=new Map(rows.map(r=>[r.entry.id,r]));
  const used=new Set<string>();
  const evidence=review.groups.flatMap(group=>group.items.map(item=>{
    const material=byId.get(item.evidenceId);
    if(!material||!item.quote.trim()||!material.body.includes(item.quote)||used.has(item.evidenceId))
      throw new Error('引文与研究原文不一致，请重新核对资料。');
    used.add(item.evidenceId);
    const {entry}=material;
    return {...entry,excerpt:entry.excerpt.includes(item.quote)?entry.excerpt:item.quote,
      reason:item.reason||entry.reason,groupLabel:group.title};
  }));
  const id='executive_summary';
  const section:ReportSectionData={
    decision,id,moduleId:id,title:purposeLabels[purpose],description:question,scopeId:scopes.length===1?scopes[0].scope.id:'all',
    state:review.status==='missing_data'?'missing_fields':review.status==='results'||review.status==='supported'?'ready':
      review.status==='partial'?'exploratory':'insufficient_data',
    stateMessage:review.headline,engineSource:'explore',unit:'条原文',denominatorLabel:'本次实际核查的原文',sampleCount:rows.length,
    metrics:coverage.map(c=>({id:c.scopeId+'-reviewed',label:c.label+' · 已核查',value:c.reviewed,formatted:String(c.reviewed),unit:'条',
      denominator:c.available+' 条研究样本'})),charts:[],evidenceIds:evidence.map(e=>e.id),
    method:review.method.join(' '),warnings:limitations,pinned:true,
    narrative:{sectionId:id,heading:review.headline,summary:[review.headline,review.basis].join('。'),verified:false,
      findings:review.groups.map(g=>({title:g.title,text:g.description||g.items[0].quote,kind:'observation',metricIds:[],
        scopeIds:[...new Set(g.items.map(i=>byId.get(i.evidenceId)!.entry.scopeId))],evidenceIds:g.items.map(i=>i.evidenceId)})),
      limitations:[review.missing,...limitations].filter(Boolean)},
  };
  return {scopes:scopes.map(s=>s.scope),sectionsById:new Map([[id,section]]),evidence,
    dataVersion:createHash('sha256').update(JSON.stringify(scopes.map(s=>s.scope.dataVersion))).digest('hex')};
}
