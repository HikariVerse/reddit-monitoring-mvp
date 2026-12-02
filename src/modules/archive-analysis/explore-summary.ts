import type { ExploreEvidenceItem, ExplorePanelResult, ExploreSummaryContext } from "../../../packages/contracts/src/explore";
import { contextualEvidenceText } from '../../shared/text/research-evidence';

export function evidenceReferences(value: unknown): Array<{ id: string; count: number; label: string }> {
  const refs = new Map<string, { id: string; count: number; label: string }>();
  function visit(node: unknown, label = "") {
    if (!node || typeof node !== "object") return;
    const obj = node as Record<string, unknown>;
    const name = [obj.brand, obj.attribute, obj.scenario, obj.stage, obj.period, obj.label, obj.name].filter((v) => typeof v === "string").join(" · ") || label;
    if (typeof obj.id === "string" && typeof obj.member_count === "number" && obj.member_count > 0) {
      refs.set(obj.id, { id: obj.id, count: obj.member_count, label: name });
    } else for (const child of Object.values(obj)) visit(child, name);
  }
  visit(value);
  return [...refs.values()];
}

// Preserve values and definitions, but never serialize whole member manifests or corpus text to a model.
export function summaryMetrics(panels: readonly ExplorePanelResult[]): ExploreSummaryContext["metrics"] {
  function compact(value: unknown, depth = 0): unknown {
    if (depth > 4) return undefined;
    if (Array.isArray(value)) return value.slice(0, 8).map((item) => compact(item, depth + 1));
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value)
      .filter(([key]) => !/evidence|examples|representatives|text|excerpt|predicate|model|population/i.test(key))
      .slice(0, 24).map(([key, child]) => [key, compact(child, depth + 1)]));
    return typeof value === "string" ? value.slice(0, 160) : value;
  }
  return panels.flatMap((panel) => panel.metrics.map((metric) => ({ id: metric.metric_id, title: metric.title,
    state: metric.state, method: metric.method, unit: metric.unit, sample: metric.selected_documents, data: compact(metric.data) })));
}

export function diverseEvidence(items: ReadonlyArray<{ number: number; item: ExploreEvidenceItem }>, limit = 24) {
  const seen = new Set<string>();
  const candidates = items.flatMap((entry) => {
    // Matched sentences alone can lose the subject, future tense, question or
    // sponsorship disclosure. Keep bounded context alongside the actual match.
    const text = contextualEvidenceText(entry.item);
    const key = text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
    if (key.length < 15 || seen.has(key)) return [];
    seen.add(key);
    return [{ ...entry, text, tokens: new Set(text.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? []) }];
  });
  const selected: typeof candidates = [];
  const groups = new Map<string, number>();
  while (candidates.length && selected.length < limit) {
    let best = 0;
    let bestScore = -Infinity;
    for (const [index, entry] of candidates.entries()) {
      let similarity = 0;
      for (const prior of selected) {
        const intersection = [...entry.tokens].filter((token) => prior.tokens.has(token)).length;
        similarity = Math.max(similarity, intersection / Math.max(1, entry.tokens.size + prior.tokens.size - intersection));
      }
      const group = entry.item.group || entry.item.source_id;
      const score = 1 - similarity - 0.12 * (groups.get(group) ?? 0);
      if (score > bestScore) { best = index; bestScore = score; }
    }
    const [next] = candidates.splice(best, 1);
    selected.push(next);
    const group = next.item.group || next.item.source_id;
    groups.set(group, (groups.get(group) ?? 0) + 1);
  }
  return selected.map(({ number, item, text }) => ({ number, item, text }));
}
