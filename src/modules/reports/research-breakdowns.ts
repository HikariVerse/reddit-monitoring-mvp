import type { ExploreAnalyzeResponse } from "../../../packages/contracts/src/explore";
import type { ReportEvidencePopulation } from "../../../packages/contracts/src/reports";
import { researchReadings } from "../../../packages/contracts/src/research-readings";
import { directSignals, intent, studyQuestion, timeline } from "../../../packages/contracts/src/explore-intent";
import { topicExpressions } from "../../../packages/contracts/src/panel-comparisons";
import type { ReportSectionData } from "./types";

type Row = Record<string, unknown>;
type Item = {label: string; values: Array<string | number>; evidence_ref?: unknown};
interface Breakdown { section: string; id: string; title: string; columns: string[]; items: Item[] }
const list = (value: unknown): Row[] => Array.isArray(value) ? value : [];
const n = (value: unknown) => typeof value === "number" ? value : 0;
const roleLabels: Record<string, string> = {
  core: "核心样本", adjacent: "相邻使用场景", promotion: "促销", channel: "渠道与交付", incidental: "偶然提及",
  related: "关联线索", background: "背景材料", rejected: "排除或重复", unknown: "未判定",
};
const names: Record<string,string> = {positive:"正面",negative:"负面", mixed:"正负并存",
  planned:"计划中",negated:"已否认",unspecified:"未确认", unknown:"币种未标注", unknown_dollar:"美元符号，地区未明",
  unknown_yen_yuan:"日元或人民币未明",unknown_rupee:"卢比地区未明",unknown_mixed:"币种冲突"};

/** Create display rows and request their own members before persisting the snapshot. */
export function prepareBreakdowns(study: ExploreAnalyzeResponse) {
  const metric = new Map(study.panels.flatMap(p => p.metrics.map(m => [m.metric_id, m.data] as const)));
  const question=studyQuestion(study.retrieval?.purpose,study.query);
  const kind=intent(question);
  const readings = researchReadings(study.panels, question, study.sourceProfile.analyzedDocuments);
  const tables: Breakdown[] = [];
  const eligible=new Map(study.panels.flatMap(p=>p.metrics.filter(m=>
    ["ready","exploratory","insufficient_data"].includes(m.state)).map(m=>[m.metric_id,m.data] as const)));
  const time=timeline(eligible);
  const {setup,legacy,groups,issue,repeated,offers,anchor,around,pair}=directSignals(eligible,question,time);
  const denominator="核心样本 n="+study.sourceProfile.analyzedDocuments.toLocaleString("en-US");
  const phrases=topicExpressions(list(eligible.get("SR08")?.topics));
  if(phrases.length){
    tables.push({section:"topic_clusters",id:"C_TOPIC_EXPRESSIONS",title:"代表表达在组内的实际出现篇数",
      columns:["代表表达","组内出现篇数","整组篇数","表达特征"],
      items:phrases.map(row=>({label:row.phrase,values:[row.phrase,row.documents,row.group,
        row.distinct?"本组更集中":"组内重复"],evidence_ref:row.evidence_ref}))});
    const first=phrases[0];
    readings.push({id:"M_TOPIC_EXPRESSION",section:"topic_clusters",priority:1,label:"「"+first.phrase+"」组内出现篇数",
      value:first.documents,unit:"篇",denominator:"同组原文 n="+first.group,evidence_ref:first.evidence_ref,
      observation:{labelEn:"Items containing the expression",
        zh:"同组 "+first.group+" 篇中有 "+first.documents+" 篇出现「"+first.phrase+"」"+(first.distinct?"，相较其他组更集中":""),
        en:first.documents+" of "+first.group+" items in this cluster contain “"+first.phrase+"”",
        checkZh:"回到原文核对共同场景。整组篇数不能代替这段表达的出现篇数",
        checkEn:"Review the matching items for a shared use case. The cluster can include other expressions."}});
  }
  if((setup || !legacy) && groups.length){
    const prefix=setup?"配置后":"";
    tables.push({section:"pain_points",id:"C_ISSUE_CHECKS",title:prefix+"症状原文（各组可重叠）",
      columns:["症状","相关篇数","已知独立讨论串","缺讨论串标识的原文"],
      items:groups.map(row=>({label:String(row.name),values:[String(row.name),row.documents,n(row.threads),
        Math.max(0,row.documents-n(row.thread_coverage))],evidence_ref:row.evidence_ref}))});
    if(issue)readings.push({id:"M_ISSUE_CHECK",section:"pain_points",priority:0,label:prefix+"症状 · "+issue.name,
      value:issue.documents,unit:"篇",denominator,evidence_ref:issue.evidence_ref,
      observation:{labelEn:"Symptom reports",zh:issue.documents+" 篇原文描述"+prefix+"「"+issue.name+"」"+
        (repeated?"，来自 "+issue.threads+" 个独立讨论串":"，尚不能确认在不同讨论串重复出现"),
        en:issue.documents+" items describe “"+issue.name+"”"+(setup?" after setup":"")+
          (repeated?" in "+issue.threads+" separate threads":". Independent recurrence remains unverified"),
        checkZh:"先确认型号、使用场景和解决状态。讨论串数不能推算故障率",
        checkEn:"Verify the model, conditions and resolution. Thread counts cannot establish a failure rate."}});
  }
  if(kind==="promotion" && anchor){
    tables.push({section:"price_purchase",id:"C_OFFER_MENTIONS",title:"按原文发布日期核查促销记录",
      columns:["发布日期（UTC）","提及促销价的原文"],items:[anchor,...offers.filter(r=>r!==anchor)].map(row=>({
        label:String(row.date),values:[String(row.date),row.documents],evidence_ref:row.evidence_ref}))});
    readings.push({id:"M_OFFER_MENTIONS",section:"price_purchase",priority:0,label:"促销价提及 · "+anchor.date,
      value:anchor.documents,unit:"篇",denominator,evidence_ref:anchor.evidence_ref,observation:{
        labelEn:"Items mentioning promotions",zh:anchor.date+" 有 "+anchor.documents+" 篇原文提及促销价。"+
          (around?(time.archive?"归档主帖命中":"入选样本")+"前 7 日 "+around.before+"，当日 "+around.anchor+"，后 7 日 "+around.after:"缺少前后各 7 个完整观测日"),
        en:anchor.documents+" items mention a promotional price on "+anchor.date+". "+
          (around?(time.archive?"Archive matches":"Selected items")+" in the prior week, on the day and next week were "+
            [around.before,around.anchor,around.after].join(", "):"The two seven-day windows are incomplete"),
        checkZh:"先核实活动日期和商品规格，提及日的声量不能证明促销效果",
        checkEn:"Check the campaign dates and product variant before assessing impact."}});
  }
  const needs = readings.find(row => row.needs)?.needs;
  if (needs?.rows.length) tables.push({
    section:"active_demand", id:"C_NEED_CONDITIONS", title:`${needs.total} 篇选购咨询原文中的条件（各行可重叠）`,
    columns:["选购条件","提及篇数","与诉求同句","仅同篇","已知讨论串"],
    items:needs.rows.map(row => ({
      label:row.attribute, values:[row.attribute,row.documents,row.direct,row.documents - row.direct,row.threads],
      evidence_ref:row.evidence_ref,
    })),
  });
  const roles = study.semanticContext?.roles;
  if (roles) tables.push({
    section:"scope_overview", id:"C_SCOPE_ROLES", title:"候选材料去了哪里", columns:["资料归类","篇数","计入核心指标"],
    items:Object.entries(roleLabels).flatMap(([key,label]) => roles[key]?.member_count ? [{
      label, values:[label,roles[key].member_count,key === "core" ? "是" : "否"], evidence_ref:roles[key],
    }] : []),
  });

  const pairs=list(metric.get("MI14")?.model_pairs);
  if(pairs.length) tables.push({
    section:"brand_competition",id:"C_MODEL_PAIRS",title:"同句直接比较的型号（含同品牌，出现不等于胜出）",
    columns:["型号一","型号二","关系","篇数"],
    items:pairs.map(row=>{
      const left=[row.brand_a,row.model_a].join(" "), right=[row.brand_b,row.model_b].join(" ");
      return {label:left+" vs "+right,values:[left,right,row.state==="negated"?"否定比较":"直接比较",n(row.documents)],evidence_ref:row.evidence_ref};
    }),
  });
  if(pair && kind==="compare"){
    const label=String(pair.model_a)+" / "+pair.model_b;
    readings.push({id:"M_COMPARED_MODELS",section:"brand_competition",priority:0,label:"直接比较 · "+label,
      value:pair.documents,unit:"篇",denominator,evidence_ref:pair.evidence_ref,observation:{
        labelEn:"Direct comparisons",zh:pair.documents+" 篇原文直接比较 "+label+"，尚不能据此判断哪款胜出",
        en:pair.documents+" items directly compare "+label+". This alone cannot identify a winner",
        checkZh:"分开核对提问、实际使用与偏好，再对齐使用场景和属性",
        checkEn:"Distinguish questions from experience and preferences, then match attributes and conditions."}});
  }
  const modelFeedback = [...list(metric.get("MI19")?.feedback)];
  const comparison = readings.find(row => row.comparison)?.comparison;
  if (comparison) {
    // Prioritize the same attribute when allocating the report's saved excerpts.
    const order = new Map(comparison.rows.map((r, i) => [r.evidence_ref.id, i]));
    const rank = (row: Row) => order.get(String((row.evidence_ref as Row | undefined)?.id)) ?? order.size;
    modelFeedback.sort((a,b) => rank(a) - rank(b));
  }
  if (modelFeedback.length) tables.push({
    section:"brand_attribute_matrix", id:"C_MODEL_FEEDBACK", title:comparison
      ? `逐款核对体验反馈 · 先看${comparison.attribute}（原文可重叠）` : "逐款核对体验反馈", columns:["品牌与型号","属性","方向","原文","讨论串","单例状态与条件（仅此例）"],
    items:modelFeedback.map(row => {
      const model = [row.brand, row.model].filter(Boolean).join(" ");
      const direction = names[String(row.polarity)] ?? "待核实";
      const example=list(row.examples)[0];
      const usage:Record<string,string>={used:"已使用",considered:"考虑中",recommended:"推荐",mentioned:"提及"};
      const extra=example?[usage[String(example.usage_state)]??"未判定",...list(example.conditions).map(c=>String(c.raw))].join(" · "):"—";
      return {label: [model,row.attribute,direction].join(" · "), values:[model,String(row.attribute),direction,n(row.documents),n(row.threads),extra],
        evidence_ref: row.evidence_ref};
    }),
  });
  const brands = list(metric.get("MI05")?.brands).filter(row => row.roles);
  if (brands.length) tables.push({
    section:"brand_competition",id:"C_BRAND_ROLES",title:"品牌出现在哪些讨论中",columns:["品牌","提及","使用或购买","考虑中","主动推荐","识别到的型号"],
    items:brands.map(row => {
      const role = row.roles as Record<string, Row>;
      const models = list(row.models).slice(0, 4).map(m => String(m.model)).join("、");
      return {label:String(row.brand), values:[String(row.brand), n(row.documents), n(role.used?.documents), n(role.considered?.documents),
        n(role.recommended?.documents), models || "—"], evidence_ref:row.evidence_ref};
    }),
  });
  const tentative = list(metric.get("MI14")?.unconfirmed);
  if (tentative.length) tables.push({
    section:"brand_competition",id:"C_TENTATIVE",title:"未确认的比较与换牌线索",columns:["涉及品牌","状态","原文"],
    items:tentative.map(row => {
      const label = [row.brand_a,row.brand_b].join(row.relation_type === "switch" ? " → " : " / ");
      return {label, values:[label,names[String(row.state)] ?? "未确认",n(row.documents)],evidence_ref:row.evidence_ref};
    }),
  });
  const prices = metric.get("MI24");
  const amounts = [...list(prices?.price_groups), ...list(prices?.context_amounts)];
  if (amounts.length) tables.push({
    section:"price_purchase",id:"C_PRICE_ROLES",title:"按金额用途核对原文",columns:["样本范围","金额用途","币种","篇数","原文金额示例"],
    items:amounts.map(row => {
      const role = roleLabels[String(row.scope_role)] ?? "原文";
      const label = [role,row.kind,names[String(row.currency)] ?? row.currency].join(" · ");
      return {label, values:[role, String(row.kind), names[String(row.currency)] ?? String(row.currency),
        n(row.documents), [...new Set(list(row.examples).map(x => String(x.raw)))].join("、")], evidence_ref:row.evidence_ref};
    }),
  });
  return {readings, tables};
}

export function applyBreakdowns(
  sections: Map<string,ReportSectionData>,
  data: ReturnType<typeof prepareBreakdowns>,
  population: (section: string, row: {label:string; evidence_ref?:unknown}) => ReportEvidencePopulation | null,
) {
  for (const table of data.tables) {
    const section = sections.get(table.section);
    if (!section || !table.items.length) continue;
    const points = table.items.map(row => population(section.id,row));
    if (table.id === "C_NEED_CONDITIONS") {
      section.title = "选购时应先问哪些条件？";
      section.method = "选购条件表按选购咨询原文去重，包括标题中的简短求推荐。下方主动需求统计沿用意图分类，范围可能不同。条件与诉求同句的联系更直接，仅在同篇其他位置出现的条件需回读核实。各行可重叠，已知讨论串不含缺少标识的原文。";
    }
    section.charts.unshift({id:table.id, title:table.title, kind:"table", unit:"篇", xLabels:[], series:[],
      table:{columns:table.columns, rows:table.items.map(row => row.values)},pointEvidence:points,
      evidenceIds:[...new Set(points.flatMap(p => p?.savedEvidenceIds ?? []))]});
  }
  for (const reading of data.readings) {
    const section = sections.get(reading.section);
    if (!section) continue;
    const point = population(section.id, reading) ?? undefined;
    const supporting = (reading.supporting ?? []).flatMap(item => {
      const ref = population(section.id, item);
      return ref?.total ? [ref] : [];
    });
    const saved = [point, ...supporting].flatMap(ref => ref?.savedEvidenceIds ?? []);
    section.metrics.unshift({id:reading.id,label:reading.label,value:reading.value,unit:reading.unit,
      formatted:reading.value.toLocaleString("en-US"),denominator:reading.denominator,observation:reading.observation,
      population:point,supporting,evidenceIds:[...new Set(saved)]});
    // Keep low-support diagnostics visible in the data table, out of the findings.
    for (const metric of section.metrics) {
      if (/^M_(?:TOP_NEG_ATTR|OVERALL_NSI|MATRIX_CELLS|NET_SENTIMENT|NEG_RATE|TOP_BRAND_SOV|PRICE_COHORT_\d+|SENT_.*)$/.test(metric.id)) {
        metric.detailOnly = true;
      }
    }
  }
}
