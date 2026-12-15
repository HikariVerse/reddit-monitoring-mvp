import { appleMeanings, type QueryMeanings } from "../../../packages/contracts/src/search-meanings";

export type QueryForms = QueryMeanings & {
  version: string;
  archiveExpression: string;
  boundary: string;
};

// Equivalents can expand a balanced query. Context words can only narrow
// already admitted evidence. Never send them as source search terms.
const equivalents: QueryForms[] = [
  {
    version: "bilingual-apple-v1", ...appleMeanings,
    archiveExpression: "apple OR apples", boundary: "(^|[^a-z0-9])apples?([^a-z0-9]|$)|苹果",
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
