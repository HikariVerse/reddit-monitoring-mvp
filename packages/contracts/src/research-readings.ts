import type { ExplorePanelResult } from "./explore";
import type { ReportObservation } from "./reports";

type Row = Record<string, unknown>;
type Reference = {id: string; member_count: number};
export interface ResearchReading {
  id: string;
  section: string;
  label: string;
  value: number;
  unit: string;
  denominator: string;
  observation: ReportObservation;
  priority: number;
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
  "鞋楦与宽度": [/舒适|鞋楦|楦宽|宽度|尺码|挤脚|comfort|fit|width|siz(e|ing)|toe box/i, "width and toe room", "同尺码下的前掌空间和鞋楦宽度", "forefoot space and width in the same size"],
  "尺码与贴合": [/尺码|大小|鞋码|合脚|comfort|fit|siz(e|ing)/i, "sizing and fit", "同一尺码的跟脚度与前掌余量", "heel fit and toe room in the same size"],
  "支撑与稳定": [/支撑|稳定|舒适|stability|support|comfort/i, "support and stability", "路面、跑量与足弓支撑", "surface, mileage and arch support"],
  "缓震与脚感": [/缓震|脚感|舒适|cushion|comfort/i, "cushioning", "相同配速下的落地感与缓震衰减", "impact and cushioning at matched pace"],
  "耐用与磨损": [/耐用|磨损|寿命|durabil|wear|mileage/i, "wear and durability", "相近里程和路面条件下的鞋底磨损", "sole wear at similar mileage on the same surface"],
  "穿着舒适度": [/舒适|磨脚|透气|comfort|breathab/i, "comfort", "相同距离下的摩擦与压迫位置", "friction and pressure over the same distance"],
  "抓地与防滑": [/打滑|防滑|抓地|grip|traction/i, "grip", "相同路面和干湿条件下的抓地表现", "grip on comparable wet and dry surfaces"],
  "佩戴与舒适度": [/佩戴|舒适|夹耳|comfort|fit/i, "wearing comfort", "相同时长下的佩戴压迫感", "pressure over the same wear time"],
  "续航与电池": [/电池|续航|battery/i, "battery life", "相同负载和设置下的使用时长", "runtime under a matched load and settings"],
  "研磨与调节": [/研磨|调节|grind/i, "grind consistency", "同一豆种与刻度下的出粉均匀度", "consistency with the same beans and grind setting"],
  "音质表现": [/音质|sound|audio/i, "sound quality", "同音源和音量下的听感", "listening conditions with the same source and volume"],
  "软件与App": [/软件|app|software/i, "software", "相同版本下的复现步骤", "reproduction steps on the same version"],
  "价格与性价比": [/价格|价位|price|value/i, "value for money", "同一规格的实付记录", "receipts for the same specification"],
};

export function purposeOrder(purpose: string) {
  const priorities: Array<[string, RegExp]> = [
    ["brand_attribute_matrix", /反馈|体验|舒适|鞋楦|尺码|耐用|属性|缓震|review|comfort|attribute|durab|feedback/i],
    ["price_purchase", /价格|预算|多少钱|成本|购买价|报价|定价|price|pricing|budget|paid|cost/i],
    ["brand_competition", /品牌|竞品|竞对|替代|换牌|竞争|brand|compet|alternativ|switch/i],
    ["discussion_trend", /趋势|热度|周期|季节|增长|同比|环比|trend|season|growth/i],
    ["active_demand", /需求|痛点|场景|机会|求购|demand|needs?|pain|use cases?/i],
    ["sentiment_reputation", /口碑|情感|差评|负面|sentiment|opinion|complaint/i],
  ];
  return priorities.map(([section, rx]) => ({section, index: purpose.search(rx)}))
    .filter(({index}) => index >= 0).sort((a, b) => a.index - b.index).map(({section}) => section);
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
  const rank = (section: string, fallback: number) => order.includes(section) ? order.indexOf(section) : fallback;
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
    const feedback = list(cells.feedback);
    const relevance = (row: Row) =>
      (attributes[String(row.attribute)]?.[0].test(purpose) ? 8 : 0) +
      (row.polarity === "negative" ? 4 : 0) + (row.model ? 1 : 0) + (/\d/.test(String(row.model)) ? 1 : 0);
    const ordered = [...feedback].sort((a,b) => relevance(b) - relevance(a) || number(b.threads) - number(a.threads));
    const lead = ordered[0];
    if (lead) {
      const attr = String(lead.attribute);
      const product = [lead.brand, lead.model].filter(Boolean).join(" ");
      const threads = number(lead.threads);
      const count = number(lead.documents);
      const quality = lead.polarity === "positive" ? ["正面", "positive"] :
        lead.polarity === "negative" ? ["负面", "negative"] : ["正负并存的", "mixed"];
      const [, en, verify, check] = attributes[attr] ?? [null, attr, "相同场景下的使用反馈", "performance under matched conditions"];
      const durability = attrs.filter(row => /耐用|磨损/.test(String(row.attribute)));
      const weakWear = /耐用|磨损|寿命|durabil|longevity/i.test(purpose) && data("PR07") &&
        durability.every(row => !number(row.opinion_denominator) && !number(row.mixed));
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
      number(c.threads) > 1 && number(c.documents) === number(c.observations) && typeof c.median === "number" &&
      c.market && c.market !== "unknown" && c.publication_month && c.publication_month !== "unknown");
    const paid = [...eligible].sort((a,b) => number(b.documents) - number(a.documents))[0];
    const priceRows = list(prices.price_groups);
    const budget = priceRows.find(c => c.kind === "预算" && !String(c.currency).startsWith("unknown"));
    const example = list(budget?.examples)[0];
    const quoted = example && budget ? String(example.raw ?? "").trim().slice(0, 42) : "";
    const currency = paid ? String(paid.currency) : "";
    const amount = paid ? Number(paid.median).toLocaleString("en-US", {maximumFractionDigits:2}) : "";
    const label = [paid?.target_label, paid?.specification !== "unspecified" && paid?.specification, paid?.market].filter(Boolean).join(" · ");
    const docs = paid ? number(paid.documents) : number(prices.fact_documents);
    const month = paid?.publication_month && paid.publication_month !== "unknown" ? String(paid.publication_month) : "";
    readings.push({
      id:"M_PAID_SUPPORT", section:"price_purchase", priority:rank("price_purchase",4),
      label: paid ? "同款实付线索" : "含金额的原文", value:docs, unit:"篇", denominator: `核心样本 n=${n}`,
      evidence_ref: reference(paid ?? prices),
      supporting: budget ? [{label:"用户预算", evidence_ref:reference(budget)}] : [],
      observation: {
        labelEn: paid ? "Reported payments" : "Items mentioning amounts",
        zh: paid ? `${month ? month+" 发布的 " : ""}${docs} 篇原文自述购买 ${label}，同组实付中位金额为 ${currency} ${amount}，仍需订单复核` :
          `${docs} 篇提到金额${quoted ? "，其中「"+quoted+"」是预算" : ""}。同款实付证据不足，暂不能确定成交价区间`,
        en: paid ? `${docs} posts${month ? " published in "+month : ""} reported paying a median of ${currency} ${amount} for ${label}. Verify against orders` :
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
