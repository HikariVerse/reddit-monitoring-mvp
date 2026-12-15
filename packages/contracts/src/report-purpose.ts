export type ReportPurpose = 'returns'|'remedies'|'return_rate'|'purchase'|'issues'|'open'|'digest';
export type PurposeReading = {kind:ReportPurpose; label:string; ambiguity?:string; choices?:string[]};
export const purposeLabels:Record<ReportPurpose,string>={
  returns:'已发生的退货',remedies:'买家尝试与效果',return_rate:'退货率变化',purchase:'购买取舍',
  issues:'使用障碍',open:'研究问题',digest:'检索简报',
};
const reading=(kind:ReportPurpose):PurposeReading=>({kind,label:purposeLabels[kind]});

/** Interpret the business question, independently from the topic used to retrieve records. */
export function inferReportPurpose(question:string):PurposeReading{
  const q=question.normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
  if(/只(?:要|需|用|想|做|给|看)?.{0,10}(?:原文|检索|搜索|导出|列表|简报)|(?:导出|整理)(?:本次|当前|所选|这批)?(?:检索|搜索|查询|匹配)(?:结果|清单)|(?:不要|无需|不必)(?:扩写|分析|完整报告)|(?:search results?|sources?) only|\bexport (?:the )?(?:search )?results?\b/.test(q))return reading('digest');
  if(/退(?:换)?货率|退款率|退货(?:占比|比例)|订单.{0,6}退回比例|(?:return|refund) rates?\b|ratio of returns/.test(q))return reading('return_rate');
  const returns=/退回|退[了掉]?货|退换|退单|退款|退掉|退了|退鞋|退到店|退单|\breturn(?:s|ed|ing)?\b|\b(?:sent|send) .{0,18}back\b|\brefund(?:s|ed)?\b/.test(q);
  const remedy=/补救|变通|替代办法|应对|解决(?:办法|方法|方案)|修复|调整.{0,7}(?:后|结果|效果)|试(?:了|过|用|穿|换)|尝试|自救|奏效|管用|有(?:没|什).*效果|改善了|怎么处理|workarounds?|\b(?:tried|attempted|fix(?:es|ed)?|remedies|worked|effective)\b/.test(q);
  const caused=/原因|导致|造成|为何|为什么|因为|什么问题|诱因|理由|归因|\bwhy\b|\bcaus(?:ed|e|es)\b|reasons? for/.test(q);
  if(returns&&remedy&&caused&&!/避免|防止|不用退|退货前|退回前|instead of/.test(q)){
    return {...reading('open'),ambiguity:'这次优先核对哪一种经历？',choices:['什么问题导致了已观察到的退货？','买家实际试过什么补救办法，效果如何？']};
  }
  if(remedy)return reading('remedies');
  if(returns){
    if(!caused && /^(?:看(?:下|看)?|分析|研究|了解)?(?:一下)?(?:[^\s]{0,12}的)?退(?:换)?货(?:情况|分析|表现|趋势|变化)?[?。!]*$|^returns?(?: trend)?$/.test(q))
      return {...reading('open'),ambiguity:'更想看买家退货的原因，还是核对订单退货率？',choices:['什么问题导致了已观察到的退货？','订单退货率有没有上升？']};
    return reading('returns');
  }
  if(/取舍|决定买|购买|价格|入手|选购|值得买|愿意付|成本|预算|选品|\b(?:buy|purchase|price|cost|pay)\b/.test(q))return reading('purchase');
  if(/问题|痛点|缺点|投诉|反馈|障碍|不满意|不适|困扰|缺陷|故障|\b(?:problems?|issues?|complaints?|defects?)\b/.test(q))return reading('issues');
  return reading('open');
}

export type DecisionStatus='supported'|'partial'|'insufficient'|'not_detected'|'missing_data'|'results';
export type NoteTone='observed'|'helped'|'limited'|'mixed'|'unknown'|'context'|'counter';
export type ReportCase={
  evidenceId:string; title:string; quote:string; reason:string; tone:NoteTone; label:string;
  /** Short, exact phrases from the excerpt for visual orientation only. */
  highlights:string[];
};
export type DecisionGroup={title:string; description:string; items:ReportCase[]};
export type DecisionCoverage={
  scopeId:string; label:string; reviewed:number; available:number; matched:number; complete:boolean;
  basis:string;
};
export type DecisionReport={
  version:1; purpose:ReportPurpose; question:string; status:DecisionStatus;
  headline:string; basis:string; action:string; missing:string;
  groups:DecisionGroup[]; coverage:DecisionCoverage[]; method:string[];
  nextSteps:string[]; limitations:string[];
};
