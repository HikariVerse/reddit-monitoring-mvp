import type { ExplorePanelResult } from "./explore";
import type { ReportObservation } from "./reports";
import { intent } from "./explore-intent";

type Row = Record<string, unknown>;
type Reference = {id: string; member_count: number};
interface ModelSignal {
  product: string;
  direction: "positive" | "negative" | "mixed";
  documents: number;
  threads: number;
  evidence_ref: Reference;
}
interface ModelComparison {
  attribute: string;
  attributeEn: string;
  rows: ModelSignal[];
  coverage?: { documents: number; threads: number; missing: number; shared?: number };
  truncated: boolean;
}
export interface ResearchReading {
  id: string;
  section: string;
  label: string;
  value: number;
  unit: string;
  denominator: string;
  observation: ReportObservation;
  priority: number;
  comparison?: ModelComparison;
  needs?: { total: number; rows: Array<{ attribute:string; attributeEn:string; documents:number;
    threads:number; direct:number; evidence_ref:Reference }> };
  amounts?: Array<{kind:string; currency:string; documents:number; example:string; evidence_ref:Reference}>;
  evidence_ref?: Reference;
  supporting?: Array<{label: string; evidence_ref?: Reference}>;
}

const list = (v: unknown): Row[] => Array.isArray(v) ? v : [];
const number = (v: unknown) => typeof v === "number" && Number.isFinite(v) ? v : 0;
const item = (v: unknown) => v && typeof v === "object" ? v as Row : undefined;
function reference(row?: Row) {
  const ref = item(row?.evidence_ref);
  return ref && typeof ref.id === "string" && typeof ref.member_count === "number"
    ? {id: ref.id, member_count: ref.member_count} : undefined;
}

const attributes: Record<string, [RegExp, string, string, string]> = {
  "鞋楦与宽度": [/舒适|鞋楦|楦宽|宽度|尺码|挤脚|宽脚|窄脚|宽楦|脚宽|comfort|\bfit\b|width|siz(e|ing)|toe box|\b(?:wide|narrow) (?:feet|foot|toe|forefoot)/i, "width and toe room", "同尺码下的前掌空间和鞋楦宽度", "forefoot space and width in the same size"],
  "尺码与贴合": [/尺码|大小|鞋码|合脚|comfort|\bfit\b|siz(e|ing)/i, "sizing and fit", "同一尺码的跟脚度与前掌余量", "heel fit and toe room in the same size"],
  "支撑与稳定": [/支撑|稳定|舒适|stability|support|comfort/i, "support and stability", "路面、跑量与足弓支撑", "surface, mileage and arch support"],
  "缓震与脚感": [/缓震|脚感|舒适|cushion|comfort/i, "cushioning", "相同配速下的落地感与缓震衰减", "impact and cushioning at matched pace"],
  "耐用与磨损": [/耐用|磨损|寿命|durabil|wear|mileage/i, "wear and durability", "相近里程和路面条件下的鞋底磨损", "sole wear at similar mileage on the same surface"],
  "穿着舒适度": [/舒适|磨脚|透气|comfort|breathab/i, "comfort", "相同距离下的摩擦与压迫位置", "friction and pressure over the same distance"],
  "抓地与防滑": [/打滑|防滑|抓地|grip|traction/i, "grip", "相同路面和干湿条件下的抓地表现", "grip on comparable wet and dry surfaces"],
  "佩戴与舒适度": [/佩戴|舒适|夹耳|comfort|\bfit\b/i, "wearing comfort", "相同时长下的佩戴压迫感", "pressure over the same wear time"],
  "续航与电池": [/电池|续航|掉电|battery|runtime|playtime/i, "battery life", "相同负载和设置下的使用时长", "runtime under a matched load and settings"],
  "充电与补能": [/充电|补电|快充|charging|recharge/i, "charging", "同一充电设备和初始电量下的充电时长", "charge time with the same adapter and initial charge"],
  "降噪与通透": [/降噪|通透模式|耳压|\banc\b|noise cancel|transparency mode|ambient mode/i, "noise control", "同一噪声环境下的降噪或通透设置", "noise control modes in the same environment"],
  "漏音与隔音": [/漏音|隔音|sound leakage|isolation/i, "sound isolation", "相同佩戴条件下的漏音和隔音表现", "leakage and isolation with the same fit"],
  "连接与蓝牙": [/蓝牙|断连|配对|多点连接|bluetooth|wireless connection|pairing|disconnect|multipoint/i, "connectivity", "相同设备和版本下的连接稳定性", "reliability on the same device and version"],
  "清洁与避障": [/清洁效果|避障|吸力|拖地|地毯|obstacle avoidance|suction|mopping|carpet/i, "cleaning and navigation", "同一地面材质、障碍和清洁模式", "flooring, obstacles and cleaning mode"],
  "研磨与调节": [/研磨|研磨刻度|\bgrind(?:ing|s)?\b/i, "grind consistency", "同一豆种与刻度下的出粉均匀度", "consistency with the same beans and grind setting"],
  "音质表现": [/音质|sound|audio/i, "sound quality", "同音源和音量下的听感", "listening conditions with the same source and volume"],
  "软件与App": [/软件|\bapps?\b|software/i, "software", "相同版本下的复现步骤", "reproduction steps on the same version"],
  "价格与性价比": [/价格|价位|price|value/i, "value for money", "同一规格的实付记录", "receipts for the same specification"],
};

/** Use the same attribute set for picking an answer and measuring additional evidence. */
export function requestedFeedbackAttributes(question:string) {
  const entries=Object.entries(attributes).filter(([name])=>name!=="价格与性价比");
  const exact=entries.filter(([name])=>question.includes(name));
  return (exact.length?exact:entries.filter(([, [rx]])=>rx.test(question))).map(([name])=>name);
}

export function attributePhraseMatch(question:string, phrase:string):boolean | undefined {
  const requested=Object.values(attributes).filter(([rx])=>rx.test(question));
  if(!requested.length) return undefined;
  return requested.some(([rx])=>rx.test(phrase)) ||
    (/鞋楦|宽度|挤脚|width/i.test(question) && /wide|narrow|forefoot|midfoot|toe ?box/i.test(phrase));
}

export function purposeOrder(purpose: string) {
  const priorities: Array<[string, RegExp]> = [
    ["brand_attribute_matrix", /反馈|体验|舒适|鞋楦|尺码|耐用|属性|缓震|review|comfort|attribute|durab|feedback/i],
    ["price_purchase", /促销|折扣|discount|promotion|价格|预算|多少钱|成本|购买价|成交价|实付|报价|定价|price|pricing|budget|paid|cost/i],
    ["brand_competition", /品牌|竞品|竞对|替代|换牌|竞争|brand|compet|alternativ|switch/i],
    ["community_audience", /社区|渠道|受众|来源|communit|audience|channel/i],
    ["topic_clusters", /主题|话题|用词|topic|theme|vocab/i],
    ["scope_overview", /重复|去重|样本质量|dedup|duplicate/i],
    ["discussion_trend", /异常|突发|波动|spike|anomal|趋势|热度|周期|季节|增长|同比|环比|trend|season|growth/i],
    ["active_demand", /需求|求助|新手|明确诉求|痛点|场景|机会|求购|选购|推荐前|先问|购买条件|求推荐|demand|needs?|pain|use cases?|buying guide|what to ask|\b(?:beginners?|help|advice)\b/i],
    ["sentiment_reputation", /口碑|情感|差评|负面|sentiment|opinion|complaint/i],
  ];
  const attrIndex = Math.min(...Object.entries(attributes).filter(([name]) => name !== "价格与性价比")
    .map(([, [rx]]) => purpose.search(rx)).filter(i => i >= 0));
  const ordered=priorities.map(([section, rx]) => {
    const index = purpose.search(rx);
    return {section, index: section === "brand_attribute_matrix" && Number.isFinite(attrIndex)
      ? Math.min(attrIndex, index < 0 ? Infinity : index) : index};
  })
    .filter(({index}) => index >= 0).sort((a, b) => a.index - b.index).map(({section}) => section);
  const kind=intent(purpose);
  const primary=kind==="pain"?"pain_points":kind==="promotion"?"price_purchase":
    kind==="trend"?"discussion_trend":kind==="need" && !ordered.length?"active_demand":
    kind==="compare" && !ordered.length?"brand_competition":undefined;
  return primary?[primary,...ordered.filter(section=>section!==primary)]:ordered;
}

// A general pain-point or usage study need not be a request for buying advice.
export function isSelectionQuestion(purpose: string) {
  return /如何选购|选购时|怎么选购|购买前先问|求推荐|what to ask/i.test(purpose) || /选购|求购|推荐前|先问|购买条件|求推荐|buying guide|what to ask/i.test(purpose) &&
    purposeOrder(purpose)[0] === "active_demand";
}

const directionNames = {positive: ["正面", "positive"], negative: ["负面", "negative"], mixed: ["正负并存", "mixed"]};

/** Compare only named models on one attribute within this study. Row counts overlap. */
function modelComparison(cells: Row, purpose: string): ModelComparison | undefined {
  const groups = new Map<string, ModelSignal[]>();
  const requested=requestedFeedbackAttributes(purpose);
  const feedback = list(cells.feedback).filter(r=>!requested.length || requested.includes(String(r.attribute)));
  for (const row of feedback) {
    const ref = reference(row);
    const direction = row.polarity;
    if (!ref?.id || ref.member_count <= 0 || ref.member_count !== row.documents ||
        !number(row.threads) || typeof row.attribute !== "string" || !row.attribute ||
        typeof row.brand !== "string" || !row.brand.trim() || typeof row.model !== "string" || !row.model.trim() ||
        (direction !== "positive" && direction !== "negative" && direction !== "mixed")) continue;
    const rows = groups.get(row.attribute) ?? [];
    rows.push({product: row.brand.trim() + " " + row.model.trim(), direction, documents:ref.member_count,
      threads:number(row.threads), evidence_ref:ref});
    groups.set(row.attribute, rows);
  }
  const matches = (attr: string) => purpose.includes(attr) ? 2 : Number(!!attributes[attr]?.[0].test(purpose));
  const candidates = [...groups].map(([attribute, rows]) => ({
    attribute, rows, models:new Set(rows.map(r => r.product)).size,
  })).filter(g => g.models > 1).sort((a,b) =>
    matches(b.attribute) - matches(a.attribute) || b.models - a.models);
  const selected = candidates[0];
  // Keep a directly requested single-model observation ahead of an unrelated comparison.
  if (!selected || (!matches(selected.attribute) && feedback.some(r => matches(String(r.attribute))))) return;
  const {attribute, rows} = selected;
  const coverage = list(cells.feedback_coverage).find(r => r.attribute === attribute);
  const complete = rows.length === feedback.filter(r => r.model && r.attribute === attribute).length;
  return {
    attribute, attributeEn:attributes[attribute]?.[1] ?? attribute, rows, truncated:cells.feedback_truncated === true,
    coverage: complete && coverage && number(coverage.documents) > 0 ? {
      documents:number(coverage.documents), threads:number(coverage.known_threads), missing:number(coverage.missing_thread_documents),
      ...(typeof coverage.shared_documents === "number" ? {shared:coverage.shared_documents} : {}),
    } : undefined,
  };
}

function selectionReading(plan: Row, core:number): ResearchReading | undefined {
  const total = number(plan.total);
  if (plan.method !== "selection_conditions_v1" || !Number.isInteger(total) || total < 2 || total > core) return;
  const rows = list(plan.rows).flatMap(row => {
    const ref = reference(row);
    const attribute = String(row.attribute ?? "");
    const documents = number(row.documents);
    const direct = number(row.direct);
    const threads = number(row.threads);
    if (![row.documents, row.direct, row.threads].every(Number.isInteger) || threads < 0 ||
        !attribute || !ref?.id || ref.member_count !== documents || documents <= 0 || documents > total ||
        direct < 0 || direct > documents || threads > documents) return [];
    const same = reference({evidence_ref:row.direct_ref});
    return [{ attribute, attributeEn:attributes[attribute]?.[1] ?? attribute, documents, direct, threads, evidence_ref:ref,
      same: same?.id && same.member_count === direct && Number.isInteger(row.direct_threads) &&
        number(row.direct_threads) >= 2 && number(row.direct_threads) <= Math.min(threads, direct) ? same : undefined }];
  });
  const top = rows.filter(row => row.direct >= 2 && row.same).slice(0, 2);
  if (!top.length) return;
  const describe = top.map(r => `${r.attribute}（${r.direct} 篇）`).join("、");
  const describeEn = top.map(r => `${r.attributeEn} (${r.direct})`).join(", ");
  const checks = top.map(r => r.attribute === "价格与性价比" ? "能接受的价格上限和币种" :
    attributes[r.attribute]?.[2] ?? r.attribute).join("、");
  return {
    id:"M_NEED_CONDITIONS", section:"active_demand", priority:0, needs:{total,rows},
    label:top[0].attribute + " · 与选购咨询同句", unit:"篇", value:top[0].direct,
    denominator:`核心 ${core} 篇中识别 ${total} 篇选购咨询，含求推荐标题，独立于主动需求指标`,
    evidence_ref:top[0].same,
    supporting:top.slice(1).map(r => ({label:r.attribute + " · 与咨询同句",evidence_ref:r.same})),
    observation:{
      labelEn:"Questions to ask before recommending",
      zh:`${total} 篇选购咨询中，与求助表达同句出现较多的条件有${describe}。仅在同篇其他位置出现的条件作为背景，不计入以上篇数`,
      en:`In ${total} selection requests, conditions often mentioned in the request sentence included ${describeEn}. Mentions elsewhere in a post count as context only`,
      checkZh:`推荐前先确认${checks}。用后续咨询验证这些问题能否缩小候选范围`,
      checkEn:`Ask about ${top.map(r=>r.attributeEn).join(" and ")} before suggesting options. Check whether the answers narrow the shortlist`,
    },
  };
}

/** One calculation for Explore, pure-data prose, and the snapshot's offline findings. */
export function researchReadings(panels: readonly ExplorePanelResult[], purpose: string, total: number): ResearchReading[] {
  if (!total) return [];
  const metrics = new Map(panels.flatMap(p => p.metrics.map(m => [m.metric_id, m] as const)));
  const data = (id: string) => {
    const metric = metrics.get(id);
    return metric && ["ready", "exploratory", "insufficient_data"].includes(metric.state) ? metric.data : undefined;
  };
  const readings: ResearchReading[] = [];
  const order = purposeOrder(purpose);
  const plan = item(data("PR02")?.selection_conditions);
  const needs = plan && isSelectionQuestion(purpose) ? selectionReading(plan, total) : undefined;
  if (needs) readings.push(needs);
  const rank = (section: string, fallback: number) => order.includes(section) ? order.indexOf(section) : order.length + fallback;
  const sentiment = data("SL09");
  const brandData = data("MI05");
  const cells = data("MI19");
  const attrs = list(data("PR07")?.attributes);
  const prices = data("MI24");
  const n = total.toLocaleString("en-US");
  if (sentiment?.target === "product_clauses") {
    const single = number(sentiment.denominator);
    const mixed = number(sentiment.mixed);
    const negative = item(sentiment.negative_signals);
    const complaints = number(negative?.documents);
    const positive = number(sentiment.positive);
    readings.push({
      id: "M_PRODUCT_OPINIONS", section: "sentiment_reputation", label: "含负面体验的原文", value: complaints, unit: "篇",
      denominator: `核心样本 n=${n}，含正负并存的反馈`, priority: rank("sentiment_reputation", 5),
      evidence_ref: reference(negative),
      supporting: [{label:"单向正面评价", evidence_ref:reference({evidence_ref:sentiment.positive_evidence})},
        {label:"单向负面评价", evidence_ref:reference({evidence_ref:sentiment.negative_evidence})},
        {label:"正负并存", evidence_ref:reference(list(data("SL07")?.labels).find(row => row.label === "mixed"))}],
      observation: {
        labelEn: "Product sentiment and coverage",
        checkZh: "同时阅读正负并存的评价，分清称赞和不满分别针对哪项体验。补充同场景的独立评价后再判断口碑",
        checkEn: "Identify which features each mixed review praises or criticizes. Check independent reviews under similar conditions before drawing conclusions.",
        zh: `${n} 篇中，${positive} 篇仅有正面评价，${number(sentiment.negative)} 篇仅有负面评价，${mixed} 篇正负并存` +
          (single < 5 ? "。单向评价太少，暂不判断总体口碑" : `。单向评价覆盖 ${single}/${n}`),
        en: `Of ${n} items, ${positive} were positive only, ${number(sentiment.negative)} negative only and ${mixed} mixed` +
          (single < 5 ? ". Too few one-sided opinions to judge overall sentiment" : `. One-sided coverage was ${single}/${n}`),
      },
    });
  }
  if (cells?.feedback && sentiment?.target === "product_clauses") {
    const requested=requestedFeedbackAttributes(purpose);
    const feedback = list(cells.feedback).filter(r=>!requested.length || requested.includes(String(r.attribute)));
    const comparison = modelComparison(cells, purpose);
    const relevance = (row: Row) =>
      (attributes[String(row.attribute)]?.[0].test(purpose) ? 8 : 0) +
      (row.polarity === "negative" ? 4 : 0) + (row.model ? 1 : 0) + (/\d/.test(String(row.model)) ? 1 : 0);
    const ordered = [...feedback].sort((a,b) => relevance(b) - relevance(a) || number(b.threads) - number(a.threads));
    const lead = ordered[0];
    const durability = attrs.filter(row => /耐用|磨损/.test(String(row.attribute)));
    const weakWear = /耐用|磨损|寿命|durabil|longevity/i.test(purpose) && data("PR07") &&
      durability.every(row => !number(row.opinion_denominator) && !number(row.mixed));
    if (comparison) {
      const {attribute, attributeEn, rows, coverage} = comparison;
      const first = rows[0];
      const second = rows.find(row => row.product !== first.product)!;
      const pair = rows.filter(r => r.product === first.product || r.product === second.product);
      const describe = (product: string, lang: 0 | 1) => {
        const text = pair.filter(r => r.product === product).map(r => lang
          ? r.documents + " " + directionNames[r.direction][1]
          : directionNames[r.direction][0] + " " + r.documents + " 篇");
        return product + (lang ? " (" : "（") + text.join(lang ? ", " : "、") + (lang ? ")" : "）");
      };
      const [, , checkZh, checkEn] = attributes[attribute] ?? [null, null, "相同场景下的使用反馈", "feedback in the same setting"];
      const limited = pair.every(r => r.threads === 1);
      const shared = coverage?.shared ? `，其中 ${coverage.shared} 篇涉及多款` : "";
      readings.push({
        id:"M_MODEL_FEEDBACK", section:"brand_attribute_matrix", priority:rank("brand_attribute_matrix",3),
        label:first.product + " · " + attribute + " · " + directionNames[first.direction][0], unit:"篇", value:first.documents,
        denominator: `核心样本 n=${n}，按型号和方向分别计篇` + (coverage ? `，该属性表共 ${coverage.documents} 篇去重原文${shared}` : ""),
        comparison, evidence_ref:first.evidence_ref,
        supporting:pair.slice(1).map(r => ({label:[r.product,attribute,directionNames[r.direction][0]].join(" · "), evidence_ref:r.evidence_ref})),
        observation:{
          labelEn:"Model feedback on " + attributeEn,
          zh:`${attribute}方面，${describe(first.product, 0)}、${describe(second.product, 0)}。原文可重叠` +
            (limited ? "，各项仅见个案，不能据此排名" : "，使用条件尚未对齐") +
            (weakWear ? "。尚无足够的耐用性评价" : ""),
          en:`Feedback on ${attributeEn} includes ${describe(first.product, 1)} and ${describe(second.product, 1)}. Sources may overlap` +
            (limited ? ". Each signal is an individual case, insufficient for a ranking" : ". Conditions may differ") +
            (weakWear ? ". Durability remains unconfirmed" : ""),
          checkZh:`对照试用这两款，核对${checkZh}，再收集其他用户的不同体验`,
          checkEn:`Test both models for ${checkEn}. Seek contrasting experiences from other users`,
        },
      });
    } else if (lead) {
      const attr = String(lead.attribute);
      const product = [lead.brand, lead.model].filter(Boolean).join(" ");
      const threads = number(lead.threads);
      const count = number(lead.documents);
      const quality = lead.polarity === "positive" ? ["正面", "positive"] :
        lead.polarity === "negative" ? ["负面", "negative"] : ["正负并存的", "mixed"];
      const [, en, verify, check] = attributes[attr] ?? [null, attr, "相同场景下的使用反馈", "performance under matched conditions"];
      readings.push({
        id:"M_MODEL_FEEDBACK", section:"brand_attribute_matrix", priority:rank("brand_attribute_matrix", 3),
        label: `${product} · ${attr}`, unit:"篇", value:count, denominator: `核心样本 n=${n}，来自 ${threads} 个讨论串`,
        evidence_ref: reference(lead),
        observation: {
          labelEn: `${product} · ${en}`,
          zh: `${product} 的${attr}有 ${count} 篇${quality[0]}反馈` +
              (threads <= 1 ? "，目前仅为个案" : `，来自 ${threads} 个讨论串`) +
              (weakWear ? "。尚无足够的耐用性评价" : ""),
          en: `${product} received ${count} ${quality[1]} observation${count === 1 ? "" : "s"} about ${en} in ${threads} thread${threads === 1 ? "" : "s"}` +
              (threads <= 1 ? ". Treat this as an individual case" : "") + (weakWear ? ". Durability remains unconfirmed" : ""),
          checkZh: `核对 ${product}，重点看${verify}。结合不同用户的试用和退换记录确认反馈能否复现` +
            (weakWear ? "。另按实际使用时长或里程跟踪磨损" : ""),
          checkEn: `Verify ${check} for ${product}. Look for recurrence in separate users' trials and returns` +
            (weakWear ? ". Track wear by hours or distance separately" : ""),
        },
      });
    }
  }
  if (Array.isArray(prices?.price_groups) && number(prices.fact_documents)) {
    const eligible = list(prices.cohorts).filter(c => c.kind === "实付" && c.amount_role === "point" &&
      number(c.threads) > 1 && number(c.documents) >= number(c.threads) && number(c.documents) === number(c.observations) &&
      typeof c.median === "number" && Number.isFinite(c.median) && /^[A-Z]{3}$/.test(String(c.currency)) &&
      c.target_label && (!c.target || String(c.target).startsWith("model:")) &&
      c.market && c.market !== "unknown" && c.publication_month && c.publication_month !== "unknown");
    const paid = [...eligible].sort((a,b) => number(b.documents) - number(a.documents))[0];
    const priceRows = list(prices.price_groups);
    const amounts = priceRows.flatMap(row => {
      const ref = reference(row);
      if (!ref?.id || ref.member_count <= 0 || ref.member_count !== row.documents) return [];
      return [{kind:String(row.kind), currency:String(row.currency), documents:ref.member_count,
        example:String(list(row.examples)[0]?.raw ?? "").slice(0,42), evidence_ref:ref}];
    }).sort((a,b) => Number(b.kind === "实付") - Number(a.kind === "实付"));
    const budget = priceRows.find(c => c.kind === "预算" && !String(c.currency).startsWith("unknown") && reference(c)?.member_count);
    const example = list(budget?.examples)[0];
    const quoted = example && budget ? String(example.raw ?? "").trim().slice(0, 42) : "";
    const currency = paid ? String(paid.currency) : "";
    const amount = paid ? Number(paid.median).toLocaleString("en-US", {maximumFractionDigits:2}) : "";
    const spec = paid?.specification && !["unspecified","unknown"].includes(String(paid.specification)) ? paid.specification : undefined;
    const label = [paid?.target_label, spec, paid?.market].filter(Boolean).join(" · ");
    const docs = paid ? number(paid.documents) : number(prices.fact_documents);
    const month = paid?.publication_month && paid.publication_month !== "unknown" ? String(paid.publication_month) : "";
    readings.push({
      id:"M_PAID_SUPPORT", section:"price_purchase", priority:rank("price_purchase",4),
      label: paid ? "自述实付线索" : "含金额的原文", value:docs, unit:"篇", denominator: `核心样本 n=${n}`,
      evidence_ref: reference(paid ?? prices), amounts,
      supporting: budget ? [{label:"用户预算", evidence_ref:reference(budget)}] : [],
      observation: {
        labelEn: paid ? "Reported payments" : "Items mentioning amounts",
        zh: paid ? `${month} 发布的 ${docs} 篇原文自述购买 ${label}，自述实付中位数为 ${currency} ${amount}。用订单核对${spec ? "套装与运费" : "尚未确认的规格、套装与运费"}` :
          `${docs} 篇提到金额${quoted ? "，其中「"+quoted+"」是预算" : ""}。同款实付证据不足，暂不能确定成交价区间`,
        en: paid ? `${docs} posts published in ${month} reported paying a median of ${currency} ${amount} for ${label}. ${spec ? "" : "Specification unknown. "}Check bundles and shipping against orders` :
          `${docs} items mention amounts${quoted ? ". “"+quoted+"” was a budget" : ""}. Too few comparable purchases to estimate a paid range`,
        checkZh: "先按市场、月份、币种和型号归集实际订单，剔除运费和套装差异。同款实付能在独立来源复现后，再与预算对照",
        checkEn: "Check orders by market, month, currency and model. Separate shipping and bundles before comparing independent receipts with budgets",
      },
    });
  }
  const top = list(brandData?.brands)[0];
  if (top?.roles && brandData) {
    const name = String(top.brand);
    const count = number(top.documents);
    const covered = number(brandData.covered_documents);
    const used = number(item(item(top.roles)?.used)?.documents);
    readings.push({
      id:"M_BRAND_USAGE", section:"brand_competition", priority:rank("brand_competition",6),
      label:`${name} · 品牌提及`, unit:"篇", value:count, denominator:`核心样本 n=${n}，其中 ${covered} 篇提到已识别品牌`,
      evidence_ref:reference(top),
      supporting:[{label:name+" · 使用或购买", evidence_ref:reference(item(item(top.roles)?.used))},
        {label:"品牌提及覆盖", evidence_ref:reference(data("MI07"))}],
      observation:{
        labelEn:`${name} mentions`,
        zh:`${covered}/${n} 篇可识别品牌。${count} 篇提及 ${name}，其中 ${used} 篇有明确使用或购买表述。提及量不能推算销量`,
        en:`Brands were identified in ${covered}/${n} items. Of ${count} mentioning ${name}, ${used} report use or purchase. Mentions do not measure sales`,
        checkZh:`把 ${name} 的备选咨询与使用反馈分开，核实是否有明确的双方对比，再选择竞品做同条件试用`,
        checkEn:`Separate queries about ${name} from reported use and verify direct comparisons before choosing a benchmark`,
      },
    });
  }
  return readings.sort((a, b) => a.priority - b.priority);
}
