import { createHash } from "node:crypto";
import type { QuickLead, QuickSubject } from "../../../packages/contracts/src/quick-search";

interface Text {
  id: string;
  title: string;
  text: string;
}
interface Line {
  topic: string;
  object: string;
  quote: string;
  documentId: string;
  tags: string[];
  question: boolean;
}

// These are action and constraint cues, not topic-specific conclusions. A noun by itself
// cannot trigger a lead. Keep matching local to a short passage from the same author.
const themes = [
  ["换电池", /(?:换|更换|替换|维修).{0,4}电池|电池.{0,4}(?:更换|换新|维修)|\bbattery (?:replacement|swap|repair)|\b(?:replace|replacing|swap(?:ping)?)\b.{0,22}\bbatter(?:y|ies)\b/iu],
  ["续航", /续航|耗电|掉电|电池.{0,10}(?:整天|撑|能用|够用|小时)|\bbattery (?:life|drain|usage|runtime|lasts?)\b|\bon a single charge\b/iu],
  ["冷藏保鲜", /冷藏|低温储存|冷库|保鲜|\bcold storage\b|\brefrigerat(?:ed|ion|ing|or|e)\b/iu],
  ["烘焙口感", /烘[焙烤]|烤[制箱]|\bbak(?:ing|ed|e)\b/iu],
  ["佩戴体验", /佩戴|戴久|夹耳|压耳|耳痛|\b(?:wearing|comfort|ear fatigue|ear pain|fits? my ears)\b/iu],
  ["降噪", /降噪|隔音|\bnoise cancell?ation\b|\bANC\b/iu],
  ["充电", /充电|快充|\bcharg(?:ing|er|es?)\b/iu],
  ["兼容性", /兼容|适配|不支持|\bcompatib(?:le|ility)|\bworks? with\b/iu],
  ["退换货", /退款|退货|换货|\brefunds?\b|\breturn(?:ed|ing)? (?:it|my|the|policy|window)/iu],
  ["维修", /维修|返修|售后|保修|\brepairs?\b|\bwarranty\b/iu],
  ["配送", /配送|快递|运费|到货|\b(?:delivery|shipping|arrived)\b/iu],
  ["购买成本", /定价|涨价|降价|折扣|月费|订阅费|价格|\b(?:pricing|price|subscription|discount)\b/iu],
] as const;

const details = [
  ["费用", /费用|多少钱|价格|收费|预算|运费|月费|订阅费|\b(?:price|fee|budget|cost)s?\b|[$¥￥]\s?\d/iu],
  ["等待", /等待|排队|周期|(?:几|多[少])天|多久|几周|\b(?:queues?|wait(?:ing)?|turnaround|how long|delays?)\b/iu],
  ["备用机", /备用机|\bloaner\b/iu],
  ["办公", /办公|\b(?:workday|work day|office)\b/iu],
  ["全天", /整天|一整日|全天|\b(?:all.day|entire day|full day)\b/iu],
  ["更新", /更新|升级|\b(?:updates?|upgrades?)\b/iu],
  ["比较", /对比|比较|相比|\b(?:compar(?:e|ing|ed|ison)|versus|vs)\b/iu],
  ["温度", /温度|摄氏|\btemperature/iu],
  ["逐周", /每周|逐周|each week|weekly/iu],
  ["时间", /每周|每隔|[一二两三四五六七八九十\d]+(?:周|天|小时|分钟)|\b(?:hours?|weeks?|minutes?|each week)\b/iu],
  ["口感", /口感|清脆|酥脆|变软|脆度|\b(?:texture|firm|crisp|soggy|soft)\b/iu],
  ["旧款", /此前|旧款|上代|上一台|previous|older model/iu],
  ["不适", /压耳|夹耳|耳痛|不舒服|头疼|耳朵疼|ear fatigue|ear pain|uncomfortable/iu],
  ["故障", /故障|无法|发热|断开|失灵|坏了|不能|\b(?:broken|fail(?:ed|s)?|stopped working|overheat(?:ing|s)?)\b/iu],
] as const;
const inquiry = /[?？]|能否|是否|怎么|如何|关心|想知道|要不要|\b(?:wonder(?:ing)?|need to|want to|looking for|would help)\b/iu;
const observed = /记录|测试|试过|体验|观察|使用后|后仍|实测|抱怨|困扰|漏音|头疼|不舒服|\b(?:tested|tried|compared|noticed|checked|stayed|struggled|experienced)\b/iu;

function models(text: string) {
  const names = [...text.matchAll(/\b[A-Za-z][A-Za-z0-9-]{2,24}(?: (?:Pro|Max|Ultra|Mini|\d{1,3}))?\b/g)]
    .map(m => m[0]).filter(word => /[a-z][A-Z]|[A-Za-z]\d|\d[A-Za-z]/.test(word));
  return [...new Set(names)];
}

function namedObject(title: string, quote: string, query: string) {
  // Mixed-case names, numbered models and a capitalized product noun following
  // the query can distinguish two devices even if both discuss the same need.
  const explicit = models(quote);
  if (explicit.length === 1) return explicit[0];
  if (explicit.length > 1) return "";
  const headerNames = models(title);
  if (headerNames.length === 1) return headerNames[0];
  const heading = title.replace(/^【[^】]+】\s*/u,"");
  const prefix = heading.slice(0,query.length);
  if (query.toLowerCase() === prefix.toLowerCase()) {
    const noun = heading.slice(query.length).match(/^ ([A-Z][a-z]{2,})\b/)?.[1];
    if (noun && quote.toLowerCase().includes(noun.toLowerCase())) return prefix+" "+noun;
  }
  const product = /耳机|笔记本|智能手表|手表|手机|相机|平板|音箱|充电宝|洗衣机|空调|跑鞋|\b(?:laptop|headphones?|earbuds?|phone|watch|camera|tablet|speaker|power bank)\b/iu;
  return quote.match(product)?.[0] ?? heading.match(product)?.[0] ?? "";
}

function lineFor(doc: Text, query: string, aliases: string[]): Line | undefined {
  const raw = doc.text.trim() || doc.title.trim();
  if (!raw) return;
  const matches = (text: string) => aliases.some(alias => text.toLowerCase().includes(alias.toLowerCase()));
  const titleMatch = matches(doc.title);
  const headerModels = models(doc.title);
  const clauses = [...raw.matchAll(/[^。！？!?.\n]+(?:[。！？!?.]+|(?=\n|$))/gu)];
  for (const [topic,trigger] of themes) {
    for (const [index,clause] of clauses.entries()) {
      const sentence = clause[0].trim();
      if (!trigger.test(sentence) || sentence.length > 230 || sentence.length < 7) continue;
      // A remote mention, a model comparison or an unrelated paragraph cannot
      // support a claim about this object simply because it shares the page.
      if (!matches(sentence) && (!titleMatch || (clause.index ?? 0) > 120)) continue;
      const names = models(sentence);
      if (names.length > 1 || (!names.length && headerModels.length > 1)) continue;
      if (names.length && headerModels.length && !headerModels.includes(names[0])) continue;
      let quote = sentence;
      const next = clauses[index+1];
      if (next && clause.index !== undefined && next.index !== undefined) {
        const span = raw.slice(clause.index,next.index+next[0].length).trim();
        const nextNames = models(next[0]);
        const sameSpeaker = !/[\r\n]/u.test(span) && nextNames.every(name => (names.length ? names : headerModels).includes(name));
        if (sameSpeaker && span.length <= 185 && (trigger.test(next[0]) || /备用机|售后|维修期间|口感|果肉|\b(?:loaner|slices|texture)\b/iu.test(next[0]))) quote = span;
      }
      const tags = details.filter(([,pattern])=>pattern.test(quote)).map(([name])=>name);
      const question = inquiry.test(quote);
      if (!question && !observed.test(quote) && !tags.some(tag=>tag==="故障"||tag==="等待")) continue;
      if (!tags.length && !/(?:如何|怎么|能否|是否|可以|值得|想知道|\b(?:how|when|why|where|can|does|could|would)\b)/iu.test(quote) &&
          !(topic==="冷藏保鲜" && observed.test(quote))) continue;
      if (topic==="烘焙口感" && !tags.includes("口感")) continue;
      return {topic, object:namedObject(doc.title,quote,query), quote, documentId:doc.id, tags, question};
    }
  }
  // Keep explicit, concrete requests outside the action vocabulary verbatim.
  for (const [sentence] of clauses) {
    const quote = sentence.trim();
    if (models(quote).length > 1 || !/[?？]$/.test(quote) || quote.length < 10 || quote.length > 95 ||
        !details.some(([,pattern])=>pattern.test(quote)) ||
        !quote.toLowerCase().includes(query.toLowerCase())) continue;
    return {topic:quote, object:"", quote, documentId:doc.id, tags:[], question:true};
  }
}

function describe(lines:Line[]) {
  const {topic,object} = lines[0];
  const tags = new Set(lines.flatMap(line=>line.tags));
  const subject = (object ? object+" " : "")+topic;
  const has = (tag:string) => tags.has(tag);
  if (topic === lines[0].quote) return {title:topic,summary:"原文提出的问题，暂无更多资料交叉核对。"};
  const loanerQuestion = lines.some(l=>l.tags.includes("备用机") && /(?:能否|是否|有没有).{0,10}备用机|备用机.{0,10}[?？]|loaner.{0,18}\?/iu.test(l.quote));
  if (topic==="换电池" || topic==="维修") {
    if (has("费用") && has("等待")) {
      return {
        title:subject+"要花多少钱、等多久？",
        summary:loanerQuestion ? "除了费用和等待时间，还有人问维修期间能否提供备用机。" : "原文涉及费用和等待时间，具体报价和排期还需核实。",
      };
    }
    if (has("等待")) return {title:subject+"要等多久？",summary:loanerQuestion?"有人问维修期间有没有备用机。":lines[0].quote};
    if (has("费用")) return {title:subject+"要花多少钱？",summary:lines[0].quote};
  }
  if (topic==="续航" && lines.some(l=>l.tags.includes("全天")&&l.tags.includes("办公")&&l.question)) {
    const setting = lines.some(l=>l.quote.includes("移动办公")) ? "移动办公" : "办公";
    return {title:(object ? object + " " : "") + setting + "，续航够用一整天吗？",
      summary:lines.some(l=>l.tags.includes("比较")&&l.question&&/使用场景|usage scenarios/iu.test(l.quote))
        ? "有人想比较不同使用场景下的续航表现。" : lines[0].quote};
  }
  if (topic==="续航" && lines.some(l=>l.tags.includes("更新")&&l.tags.includes("比较"))) {
    return {
      title:(object ? object+" " : "")+"更新后，续航有变化吗？",
      summary:lines.some(l=>l.tags.includes("旧款")&&l.tags.includes("比较")&&/compared|做了对比/u.test(l.quote))
        ? "有人将更新后的耗电情况与之前使用的设备做了比较。" : lines[0].quote,
    };
  }
  if (topic==="冷藏保鲜" && has("口感")) {
    const compare = [has("温度")?"冷藏温度":"",has("时间")?"存放时间":""].filter(Boolean).join("和");
    if (compare) return {
      title:compare+"会影响口感吗？",
      summary:lines.some(l=>l.tags.includes("逐周")&&l.tags.includes("口感") &&
        lines.some(other=>other!==l && other.tags.includes("温度")&&other.tags.includes("口感")))
        ? "有记录同时跟踪冷藏温度和口感，另有记录每周检查一次质地。" : lines.find(l=>l.tags.includes("口感"))!.quote,
    };
  }
  if (topic==="烘焙口感") return {title:"烘烤后能保持怎样的口感？",summary:lines[0].quote};
  if (topic==="佩戴体验" && has("不适")) return {title:(object ? object+" " : "")+"戴着会不舒服吗？",summary:lines.find(l=>l.tags.includes("不适"))!.quote};
  if (topic==="续航" && (has("等待") || has("时间"))) return {title:subject+"能用多久？",summary:lines[0].quote};
  if (has("等待") && has("费用")) return {title:subject+"要花多少钱、等多久？",summary:lines[0].quote};
  if (has("等待")) return {title:subject+"要等多久？",summary:lines[0].quote};
  if (has("费用") && topic!=="购买成本") return {title:subject+"需要多少费用？",summary:lines[0].quote};
  if (has("故障")) return {title:subject+"遇到了什么问题？",summary:lines.find(l=>l.tags.includes("故障"))!.quote};
  return {title:subject+"有哪些实际体验？",summary:lines[0].quote};
}

export function quickLeads(subject: QuickSubject["id"], query: string, documents: Text[], aliases = [query]): QuickLead[] {
  const groups = new Map<string,Line[]>();
  const seen = new Set<string>();
  for (const doc of documents) {
    const line = lineFor(doc,query,aliases);
    if (!line) continue;
    const signature = line.quote.toLowerCase().replace(/\s+/g," ");
    if (seen.has(signature)) continue;
    seen.add(signature);
    const key = [line.object.toLowerCase(),line.topic].join("|");
    const group = groups.get(key) ?? [];
    group.push(line);
    groups.set(key,group);
  }
  return [...groups.entries()].filter(([,lines])=>lines.some(line=>line.tags.length || line.topic===line.quote))
    .sort(([,a],[,b])=>b.length-a.length ||
    Number(b.some(l=>l.question))-Number(a.some(l=>l.question)))
    .slice(0,5).map(([key,lines])=>{
      const references = lines.map(({documentId,quote})=>({documentId,quote}));
      // Presentation order is not part of the evidence identity. Prefer a concrete
      // constraint or observation while preserving source recency within each tier.
      const id = createHash("sha256").update(JSON.stringify([subject,query,key,references])).digest("hex").slice(0,24);
      const evidence = [...lines].sort((a,b)=>Number(!!b.tags.length)-Number(!!a.tags.length))
        .map(({documentId,quote})=>({documentId,quote}));
      const {object,topic,quote}=lines[0];
      const action=topic!==quote ? [object,topic].filter(Boolean).join(" ") : undefined;
      return {id,topic:action,...describe(lines),documentIds:evidence.map(row=>row.documentId),evidence};
    });
}
