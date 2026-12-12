import rules from "../../../plugins/zst-archive/analytics_core/analysis_core/product-feedback-v4.json";

// The archive worker reads the same immutable v4 rules. Keep v1–v3 on their old paths.
const clauseBoundary = new RegExp(rules.boundaries, "iu");
const skipSentence = new RegExp(rules.skipSentence, "iu");
const skipClause = new RegExp(rules.skipClause, "iu");
const themes = Object.entries(rules.themes).map(([name, source]) => ({ name, rx: new RegExp(source, "iu") }));

export const activeRequestStates = Object.keys(rules.requests);
const requestRules = Object.entries(rules.requests).map(([name, source]) => ({ name, rx: new RegExp(source, "iu") }));
const stageRules = Object.entries(rules.stages).map(([name, source]) => ({ name, rx: new RegExp(source, "iu") }));
const stageExclusion = new RegExp(rules.stageExclusion, "iu");
const unrelatedCharge = new RegExp(rules.unrelatedCharge, "iu");

export function purchaseSignals(text: string) {
  const requests = new Set<string>();
  const stages = new Set<string>();
  for (const sentence of text.replace(/[’‘]/gu, "'").split(/(?<=[!?。！？])\s*|\.(?!\d)|\n+/u)) {
    for (const clause of sentence.split(clauseBoundary)) {
      if (stageExclusion.test(clause)) continue;
      for (const { name, rx } of requestRules) if (rx.test(clause)) requests.add(name);
      for (const { name, rx } of stageRules) {
        if (name !== "budget" && /[?？]/.test(sentence)) continue;
        if (name === "purchased" && unrelatedCharge.test(clause)) continue;
        if (rx.test(clause)) stages.add(name);
      }
    }
  }
  if (requests.has("purchase_inquiry") || requests.has("recommendation_request")) stages.add("research");
  if (requests.has("explicit_need")) stages.add("need");
  if (requests.has("alternative_search")) stages.add("compare");
  return { requests, stages };
}

export function productIssues(text: string): Set<string> {
  const issues = new Set<string>();
  for (const sentence of text.replace(/[’‘]/gu, "'").split(/(?<=[.!?。！？])\s*|\n+/u)) {
    if (skipSentence.test(sentence)) continue;
    for (const clause of sentence.split(clauseBoundary)) {
      if (!clause.trim() || skipClause.test(clause)) continue;
      for (const { name, rx } of themes) {
        if (rx.test(clause)) issues.add(name);
      }
    }
  }
  return issues;
}

type Ref = { id: string; member_count: number; predicate: Record<string, unknown> };
type Register = (indices: number[], predicate: Record<string, unknown>) => Ref;
type Focus = { focus: string; document_id: string };

export function issueGroups(docs: Focus[], indices: number[], register: Register) {
  const matches = new Map<string, number[]>();
  const members: number[] = [];
  for (const i of indices) {
    const issues = productIssues(docs[i].focus);
    if (issues.size) members.push(i);
    for (const name of issues) {
      if (!matches.has(name)) matches.set(name, []);
      matches.get(name)!.push(i);
    }
  }
  const clusters = [...matches].map(([name, ids]) => ({
    cluster_id: "pain:" + name, name, documents: ids.length, rate: ids.length / indices.length,
    document_overlap_possible: true, evidence_ref: register(ids, { pain_theme: name }),
  })).sort((a, b) => b.documents - a.documents);
  return {
    clusters,
    support: { documents: members.length, denominator: indices.length, evidence_ref: register(members, { role: "pain" }) },
    diagnostics: { method: "product_issue_rules" },
  };
}

// Ambiguous symbols and unbound mentions still contribute to attention and have
// resolvable evidence. Never assign a currency just from the search term.
const units: Record<string, string> = {
  "US$": "USD", "CA$": "CAD", "AU$": "AUD", "HK$": "HKD", "NZ$": "NZD", "€": "EUR", "£": "GBP",
  RMB: "CNY", "元": "CNY", "人民币": "CNY", "美元": "USD", "欧元": "EUR", "英镑": "GBP", "日元": "JPY",
};
const symbol = /(?:US\$|CA\$|AU\$|HK\$|NZ\$|USD|CAD|AUD|EUR|GBP|CNY|JPY|HKD|NZD|RMB|人民币|[$€£¥￥])/i;
const suffix = /(?:USD|CAD|AUD|EUR|GBP|CNY|JPY|HKD|NZD|RMB|人民币|美元|欧元|英镑|日元|元)/i;
const number = /(?:\d{1,3}(?:,\d{3}){1,2}(?:\.\d{1,2})?|\d{1,3}(?:\.\d{3}){1,2}(?:,\d{1,2})?|\d{1,7}(?:[.,]\d{1,2})?)/;
const money = new RegExp(
  '(?<![A-Za-z0-9_.])(?:(' + symbol.source + ')\\s*)?(' + number.source + ')' +
  '(?:\\s*(?:–|—|-|\\bto\\b|至)\\s*(' + symbol.source + ')?\\s*(' + number.source + '))?' +
  '(?:[ \\t]*(' + suffix.source + '))?(?![A-Za-z0-9_]|[.,]\\d)', "giu",
);
const periods: Record<string, RegExp> = {
  monthly: /^\s*(?:(?:\/|per\s+|a\s*)\s*(?:mo(?:nth)?\b|月)|monthly\b|每月)/i,
  annual: /^\s*(?:(?:\/|per\s+|a\s*)\s*(?:yr\b|year\b|年)|annually\b|yearly\b|每年)/i,
  weekly: /^\s*(?:(?:\/|per\s+|a\s*)\s*(?:week\b|周)|weekly\b|每周)/i,
  daily: /^\s*(?:(?:\/|per\s+|a\s*)\s*(?:day\b|天)|daily\b|每天)/i,
};
const kinds: Record<string, RegExp> = {
  预算: /\b(?:budget|afford|under|up to|at most|willing to spend)\b|预算|以内/i,
  实付: /\b(?:paid|purchased|bought|spent|ordered|got (?:it|them) for)\b|实付|买了|到手价/i,
  折扣: /\b(?:sale|discount\w*|coupon|deal|down from)\b|打折|促销价/i,
  标价: /\b(?:costs?|msrp|list price|price is|retails? for|listed)\b|标价|售价|定价/i,
  订阅: /\b(?:subscription|subscribe|annual billing)\b|订阅/i,
};
const unrelated = /\b(?:shipping|postage|tax|delivery fee|service fee|customs|tip|adapter|cable|case|salary|off)\b|运费|税费|保护壳|充电线|转接头|优惠券/i;

function parseAmount(raw: string) {
  const decimal = /[.,](\d{1,2})$/.exec(raw);
  const whole = (decimal ? raw.slice(0, decimal.index) : raw).replace(/[.,]/g, "");
  return Number(decimal ? whole + "." + decimal[1] : whole);
}

type PriceGroup = { currency: string; kind: string; period: string; amount_role: string; target: string; target_label: string };
type Observation = { id: number; amount: number };

export function productPrices(docs: Focus[], indices: number[], terms: string[], register: Register,
  quantile: (sorted: number[], q: number) => number) {
  const anchors = terms.map(term => term.trim().replace(/^"|"$/gu, "").toLowerCase()).filter(term => term.length >= 2);
  const groups = new Map<string, { meta: PriceGroup; rows: Observation[] }>();
  const factIds: number[] = [];
  const omitted: number[] = [];
  const examples: { raw: string; document_id: string; evidence_ref: Ref }[] = [];
  for (const id of indices) {
    const doc = docs[id];
    for (const clause of doc.focus.split(/[;；，。!?！？\n]|[.,](?!\d)|\b(?:but|whereas)\b/iu)) {
      const quotes = [...clause.matchAll(money)].filter(m => m[1] || m[5]);
      if (!quotes.length) continue;
      const target = anchors.find(term => clause.toLowerCase().includes(term));
      const roles = Object.keys(kinds).filter(kind => kinds[kind].test(clause));
      for (const quote of quotes) {
        const [, prefix, lower, upperUnit, upper, post] = quote;
        const codes = [prefix, upperUnit, post].filter(Boolean).map(s => units[s.toUpperCase()] ?? s.toUpperCase());
        const currency = codes[0];
        const low = parseAmount(lower);
        const high = upper ? parseAmount(upper) : null;
        if (low <= 0 || low > 10_000_000 || (high !== null && (high < low || high > 10_000_000))) continue;
        factIds.push(id);
        if (!target || !/^[A-Z]{3}$/.test(currency) || codes.some(c => c !== currency) || unrelated.test(clause)
            || roles.length !== 1 || quotes.length !== 1) {
          omitted.push(id);
          if (examples.length < 6) examples.push({ raw: quote[0], document_id: doc.document_id,
            evidence_ref: register([id], { role: "unclassified_price", start: quote.index, raw: quote[0] }) });
          continue;
        }
        const after = clause.slice(quote.index + quote[0].length);
        const period = Object.keys(periods).find(key => periods[key].test(after)) ?? "unspecified";
        const points: [string, number][] = high === null ? [["point", low]] : [["low", low], ["high", high]];
        for (const [amount_role, amount] of points) {
          const meta = { currency, period, target, target_label: target + "（检索词共现）", kind: roles[0], amount_role };
          const key = JSON.stringify(meta);
          if (!groups.has(key)) groups.set(key, { meta, rows: [] });
          groups.get(key)!.rows.push({ id, amount });
        }
      }
    }
  }
  const cohorts = [...groups.values()].map(({ meta, rows }) => {
    const amounts = rows.map(row => row.amount).sort((a, b) => a - b);
    const min = amounts[0], max = amounts[amounts.length - 1];
    const count = min === max ? 1 : Math.min(20, Math.ceil(Math.sqrt(rows.length)));
    const width = (max - min) / count;
    const bins = Array.from({ length: count }, (): number[] => []);
    for (const { id, amount } of rows) bins[width ? Math.min(count - 1, Math.floor((amount - min) / width)) : 0].push(id);
    const buckets = bins.map((members, bucket) => ({
      lower: min + bucket * width, upper: bucket === count - 1 ? max : min + (bucket + 1) * width,
      inclusive_upper: bucket === count - 1, mentions: members.length, evidence_ref: register(members, { ...meta, bucket }),
    }));
    const ref = register(rows.map(r => r.id), meta);
    return { ...meta, observations: rows.length, documents: ref.member_count, min, max,
      median: quantile(amounts, 0.5), p25: quantile(amounts, 0.25), p75: quantile(amounts, 0.75), buckets, evidence_ref: ref };
  }).sort((a, b) => b.documents - a.documents || b.observations - a.observations);
  const facts = register(factIds, { role: "money_facts" });
  return { factIds, data: { cohorts, facts: factIds.length, fact_documents: facts.member_count,
    omitted_mentions: omitted.length, omitted_examples: examples, evidence_ref: facts,
    omitted_evidence: register(omitted, { role: "unclassified_price" }) } };
}
