import { Type, type Static } from '@sinclair/typebox';

const check=Type.Optional(Type.Union([Type.Literal('support'),Type.Literal('uncertain'),Type.Literal('conflict')]));
const ref=Type.Object({id:Type.String(),member_count:Type.Integer({minimum:1})});
export const ConsumerReviewSchema=Type.Object({
  version:Type.Literal(1),task:Type.String(),posts:Type.Integer(),comments:Type.Integer(),merged:Type.Integer(),
  trace:Type.Optional(Type.Object({
   version:Type.String(),model:Type.String(),elapsedMs:Type.Integer(),passages:Type.Integer(),screened:Type.Integer(),reranked:Type.Integer(),
   reused:Type.Optional(Type.Integer()),probes:Type.Optional(Type.Integer()),device:Type.Optional(Type.String()),densePassages:Type.Optional(Type.Integer()),inferenceDevice:Type.Optional(Type.String()),
   inference:Type.Optional(Type.String()),checked:Type.Optional(Type.Integer()),fallback:Type.Optional(Type.String()),
   matches:Type.Array(Type.Object({route:Type.String(),check,opposite:check,quote:Type.String(),day:Type.String(),ref,saved:Type.Optional(Type.Array(Type.String()))})),
   clusters:Type.Array(Type.Object({term:Type.String(),threads:Type.Integer(),quote:Type.String(),ref,example:ref,saved:Type.Optional(Type.Array(Type.String()))}))
  })),
  comparison:Type.Optional(Type.Object({
   totals:Type.Array(Type.Integer()),removed:Type.Integer(),tested:Type.Optional(Type.Integer()),
   factors:Type.Array(Type.Object({term:Type.String(),counts:Type.Array(Type.Integer()),quote:Type.String(),ref,example:ref,saved:Type.Optional(Type.Array(Type.String()))}))
  })),
  population:Type.Optional(Type.Object({
   threads:Type.Integer(),considered:Type.Integer(),eligible:Type.Integer(),read:Type.Integer(),baseline:Type.Integer(),
   additional:Type.Integer(),contextual:Type.Integer(),ref:Type.Optional(ref)
  })),
  patterns:Type.Optional(Type.Array(Type.Object({topic:Type.String(),kind:Type.String(),threads:Type.Integer(),authors:Type.Integer(),explicit:Type.Integer(),months:Type.Integer(),communities:Type.Integer(),remaining:Type.Integer(),ref}))),
  conditions:Type.Optional(Type.Record(Type.String(),Type.Record(Type.String(),Type.Integer()))),
  additionalCounts:Type.Optional(Type.Record(Type.String(),Type.Integer())),
  counts:Type.Record(Type.String(),Type.Integer()),
  examples:Type.Array(Type.Object({
    additional:Type.Optional(Type.Boolean()),check,cause:Type.Optional(Type.String()),kind:Type.String(),topic:Type.String(),product:Type.String(),quote:Type.String(),day:Type.String(),
    role:Type.String(),reason:Type.Boolean(),duration:Type.String(),money:Type.String(),
    community:Type.String(),stages:Type.Array(Type.String()),ref,context:Type.Optional(ref),
    journey:Type.Optional(Type.Array(Type.Object({kind:Type.String(),day:Type.String(),product:Type.String()}))),
    saved:Type.Optional(Type.Array(Type.String()))
  }),{maxItems:32})
});
export type ConsumerReview=Static<typeof ConsumerReviewSchema>;
export type Account=ConsumerReview['examples'][number];
export const consumerQuestion=(text:string)=>/市场研究|市场分析|舆情|口碑监测|market analysis|market research|reputation|退[货换回款]|寄回|退掉|买单|换掉|舍弃|劝退|踩雷|放弃|留用|不再用|选购|复购|选它|下单|掏钱|替换|花费|值不值|如何选|选哪|满意|改进|不满|困扰|解决办法|抱怨|缺点|吐槽|障碍|失效|退了|返修|投诉|迁移|放弃|值得买|se(?:nd|nt) (?:(?:it|them) )?back|money back|replac(?:e|ed)|why did|why do|fault|unhappy|disappoint|switched|migrat|defect|broken|frustrat|purchased|bought|buying|workarounds|alternatives|选品|新品|付费|购买|选购|售后|痛点|故障|需求|文案|预期|价格|兼容|问题|体验|地区|竞品|风险|详情页|卖点|替代|流失|解决|机会|溢价|换品牌|补救|维修|使用障碍|为什么买|取舍|多少钱|未满足|跨境|预算|修复|\b(?:returns?|returned|returning|refund|switch|workaround|buy|unmet|failure|problems?|issues?|pricing|price|repair|purchase|paid|compatibility)\b/i.test(text);
export const actions:Record<string,string>={
 returned:'自述已退回',exchange:'退回换新',refund:'退款结果',requested:'申请或等待退款',intent:'退换意向或尝试',
 switch:'更换产品',relapse:'问题复发',failed:'尝试无效',helped:'报告有效',workaround:'额外措施',paid:'支出陈述',
 bought:'购买经历',need:'表达需求',problem:'使用障碍'
};
export const tasks:Record<string,[string,string[],string]>={
 pulse:['舆情与复发',['problem','relapse','failed','returned'],'区分独立反馈、复发与持续转述。缺少连续覆盖时无法确认舆情升温。'],
 market:['市场与替代',['switch','paid','bought'],'购买陈述只能解释个案选择，不能推算销量或市场份额。'],
 returns:['退货原因',['returned'],'把商品退回、换新与退款分开。缺少订单分母，不能推断退货率。'],
 rate:['退货率核验',[],'需要同一市场、同一商品、观察窗口已结束的订单和退件数。'],
 repair:['解决办法与效果',['helped','failed','relapse','workaround'],'分别核对成功、失败和复发条件。个案无法证明普遍有效。'],
 switch:['替代与流失',['switch'],'只按当事人叙述核对前后产品。比较、咨询不代表已经转投其他品牌。'],
 opportunity:['产品机会',['workaround','switch','paid'],'优先调查已额外付出时间或金钱的场景。仍需核实需求规模及可行性。'],
 price:['价格与支付',['paid'],'核对币种、型号和实付对象，预算不能当作成交价。'],
 buy:['购买取舍',['bought','paid','switch'],'购买记录和求推荐分开。不能从讨论量估算销量。'],
 listing:['详情页与预期',['returned','intent','problem'],'先复现使用限制，再决定详情页需要说明的适用条件。'],
 issues:['使用障碍',['problem','failed','relapse','returned'],'按使用条件复现，不把症状当成工程根因。'],
 risk:['兼容与风险',['problem','failed','relapse'],'单个高影响案例也值得验证，不能推断发生率。']
};
// A proposed verification is intentionally distinct from any observed outcome.
export const topics:Record<string,[string,string,string,string]>={
 region:['地区限制','按销售地、设备版本、账号地区交叉测试绑定与升级','列出实测可用地区和离线功能','记录地区、系统与固件，复查升级前后差异'],
 app:['软件与连接','在不同系统上复测首次连接、断线恢复和升级','写明系统要求及离线限制','收集版本、错误码和最后成功时间'],
 navigation:['通行与避障','对低矮家具、窄道和障碍做重复通行测试','标注实测净空高度与障碍条件','记录卡困位置、地图和人工干预次数'],
 floor:['地面适配','对长短绒地毯、门槛和硬地交界分别测试','说明适用材质和切换限制','收集材质、厚度、模式与失败位置'],
 hair:['毛发与缠绕','按长短毛、地材记录残留与人工清理时间','说明需要人工清洁的部件与频率','记录毛发类型及缠绕位置'],
 fit:['佩戴与合脚','按尺寸和运动场景测试压迫、摩擦与滑脱','附尺寸对照和实际佩戴方法','记录接触点、使用时长和已试尺寸'],
 dock:['集尘与清空','连续清扫后记录回站清空次数、残留与堵塞','说明尘盒容量、耗材与手动清空条件','核对尘袋、吸口、回站状态和异常提示'],
 power:['供电与续航','按负载、温度、使用周期复测运行和充电','标注续航测试负载及环境','核对负载、配件和电源状态'],
 sound:['声音表现','比较通话、运动与环境噪声下的清晰度','区分使用环境和声音模式','记录音源、设备、环境和设置'],
 leak:['泄漏','记录静置与正常运行时的漏点和密封状态','说明装配与检查步骤','核对漏点、装配状态和使用时长'],
 care:['维护负担','测量连续使用后的清理频次、耗时和耗材','列明维护步骤和耗材更换条件','区分堵塞和清洁后复发'],
 failure:['停机或损坏','按首次使用与长期使用拆分，记录失效部件和复现条件','写清保修范围和换新条件','按首次异常时间分流，避免重复要求相同排查'],
 support:['售后处理','模拟报修至换新的完整流程，记录等待与重复操作','列出退换所需材料和渠道','记录已做排查，未解决时升级处理'],
 cost:['成本与支出','对齐同款、市场、币种与套装后核价','拆出必要配件和持续支出','核对订单、优惠与额外费用'],
 other:['条件待核','补齐具体型号和使用条件后再立项','核实消费者原先预期和实际差异','补问触发条件、已尝试措施与最终结果']
};
export function consumerSections(ids:string[],question:string){
 if(!consumerQuestion(question))return ids;
 const chosen=/市场分析|市场研究|替代|竞品|流失|换品牌|switch/i.test(question)?['brand_competition','brand_attribute_matrix']:
 /预算|价格|支付|溢价|price|paid/i.test(question)?['price_purchase','brand_competition']:
 /购买|需求|新品|机会|选品|开发|buy|opportunit/i.test(question)?['active_demand','scenario_workaround','price_purchase']:
 ['pain_points','scenario_workaround','brand_attribute_matrix'];
 const subset=['executive_summary','scope_overview',...chosen,'business_actions','sources_appendix'].filter(id=>ids.includes(id));
 return subset.length>=5?subset:ids;
}
export function scopedConsumer(review:ConsumerReview):ConsumerReview{
 const specific=new Set(['hair','floor','navigation','dock'])
 const examples=review.examples.map(e=>specific.has(e.topic)&&!/vacuum|robovac|roomba|roborock|dreame|ecovacs|suction|brush roll|吸尘|扫地|清扫|扫拖/i.test(e.product+' '+e.quote)?{...e,topic:'other'}:e)
 return {...review,examples,patterns:review.patterns?.filter(p=>!specific.has(p.topic)||examples.some(e=>e.topic===p.topic))}
}
export function readConsumer(input:ConsumerReview){
 const review=scopedConsumer(input);
 const [title,primary,note]=tasks[review.task]??tasks.issues;
 const count=primary.reduce((n,key)=>n+(review.counts[key]??0),0);
 const direct=review.examples.filter(e=>primary.includes(e.kind)&&e.check!=='conflict').sort((a,b)=>Number(b.check==='support')-Number(a.check==='support'));
 const leads=direct.filter(e=>e.reason&&e.topic!=='other'&&e.check!=='uncertain');
 const lead=leads[0]??direct.find(e=>e.topic!=='other');
 const subject=lead?.product||'型号待核';
 const theme=topics[lead?.topic??'other']??topics.other;
 const headline=review.task==='rate'?'讨论样本无法计算退货率':!count?'没有找到足够的直接经历':review.task==='returns'?
  count+' 条退回候选记录'+(leads.length?'，案例涉及「'+theme[0]+'」':'，退回原因仍需核对'):
  title+' · '+count+' 条相关行为记录';
 const detail=!lead?'目前无法判断主要原因或排序。建议补充带有使用经过和最终结果的原文。':
  subject+' · '+(lead.day||'日期待核')+' · '+actions[lead.kind]+'。'+
  (lead.reason?'同句提及「'+theme[0]+'」，请核对因果关系。':'仅作场景线索，尚未确认因果。');
 const pattern=review.patterns?.find(p=>p.topic===lead?.topic&&p.kind===lead?.kind);
 const counterpart=lead&&review.examples.find(e=>e.ref.id!==lead.ref.id&&e.topic===lead.topic&&e.topic!=='other'&&e.check!=='conflict'&&
  (lead.kind==='helped'?['failed','relapse','returned']:['helped']).includes(e.kind));
 const plan=lead&&lead.topic!=='other'?{
   target:[lead.product,theme[0]].filter(Boolean).join(' · '),
   action:review.task==='listing'?theme[2]:review.task==='repair'?theme[3]:theme[1],
   evidence:pattern?pattern.threads+' 个讨论串，'+pattern.explicit+' 条含明确原因连接词。'+
     (pattern.remaining?'移除最大分组后仍有 '+pattern.remaining+' 串。':'来源集中，优先补证。'):'当前仅有代表摘录。',
   decision:counterpart?'同一场景另有不同结果。先对齐型号、操作和版本，再做成对复测。':
    review.task==='listing'?'复现后标明适用条件。无法复现时先收集用户的预期与配置。':
    review.task==='repair'?'记录处理前后状态，约定复查时间。再次出现就转人工升级。':
    review.task==='price'?'先剔除不同币种和套装，再用成交单核实价格区间。':
    review.task==='opportunity'?'对照现用替代方案，只有确认额外成本与重复需求后才进入打样。':
    '在相同条件下复测改动前后的表现。未复现时保留为线索，暂缓批量改动。'
 }:undefined;
 return {title,primary,note,count,direct,headline,detail,lead,theme,plan,counterpart};
}
