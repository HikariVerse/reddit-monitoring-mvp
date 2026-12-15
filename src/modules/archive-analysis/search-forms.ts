import type { QuickSubject } from "../../../packages/contracts/src/quick-search";

type Context = { id: Exclude<QuickSubject["id"], "all">; label: string; match: RegExp };
export type QueryForms = {
  version: string;
  names: string[];
  variants: string[];
  archiveExpression: string;
  boundary: string;
  meanings: Context[];
};

// Equivalents can expand a balanced query. Context words can only narrow
// already admitted evidence. Never send them as source search terms.
const equivalents: QueryForms[] = [
  {
    version: "bilingual-apple-v1", names: ["Apple","苹果"], variants: ["apples"],
    archiveExpression: "apple OR apples", boundary: "(^|[^a-z0-9])apples?([^a-z0-9]|$)|苹果",
    meanings: [
      { id:"company", label:"苹果公司", match:/\b(?:iphone\d*|ipad|imac|m[1-9] mac|macbook|macos|ios\d*|watchos|airpods|icloud|apple (?:watch|inc|store|pay|music|tv|silicon|intelligence|id)|app store|tim cook|cupertino)\b|苹果(?:公司|手机|手表|电脑|商店|系统|股价|新品|发布会|笔记本)|库克|果粉/iu },
      { id:"fruit", label:"水果", match:/\b(?:orchards?|fruits?|cider|apple (?:juice|pie|trees?|sauce|picking)|granny smith|honeycrisp|applesauce)\b|水果|果园|果肉|果树|果汁|果农|红富士|苹果(?:派|醋|酱|干|味|采摘|保鲜|产地|脆片|冷藏)/iu },
    ],
  },
];

export function queryForms(query: string) {
  const normalized = query.normalize("NFKC").toLowerCase().trim();
  return equivalents.find(entry=>entry.names.some(name=>name.toLowerCase()===normalized));
}

export function formsByVersion(version?: string) {
  return equivalents.find(entry=>entry.version===version);
}

export function matchBoundary(forms: QueryForms | undefined, values: unknown[]) {
  return forms ? "AND doc.search_text ~ $" + values.push(forms.boundary) : "";
}
