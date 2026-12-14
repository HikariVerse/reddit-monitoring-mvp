import type { ExploreEvidenceItem } from "../../../packages/contracts/src/explore";
import type { ReportEvidenceUse } from "../../../packages/contracts/src/reports";

type ClaimSpan = { start?: number; end?: number; coordinate_space?: string; raw?: string; sentence?: string; context?: string;
  direct?:boolean; attribute?:string; request_start?:number; request_end?:number };

/** Python intervals are Unicode scalar offsets, not JS UTF-16 code units. */
export function evidenceUse(item: ExploreEvidenceItem, moduleId: string, evidenceId: string, reason: string, label?: string): ReportEvidenceUse {
  const use = { moduleId, evidenceId, reason, label };
  const claim = item.claim;
  if (!claim) return use;
  const spans = claim.facts ?? claim.matches ?? claim.anchors;
  const span = (Array.isArray(spans) ? spans[0] : claim) as ClaimSpan | undefined;
  if (!span || typeof span !== "object") return use;
  const { start, end } = span;
  const space = span.coordinate_space === "normalized" ? "normalized" : "focus";
  const normalized: unknown = (item as {norm?: string}).norm;
  const body = space === "focus" ? item.focus : normalized;
  if (typeof body !== "string" || typeof start !== "number" || typeof end !== "number" ||
      !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= end) return use;
  const characters = Array.from(body);
  if (end > characters.length || (span.raw && characters.slice(start, end).join("") !== span.raw)) return use;
  if (moduleId === "active_demand" && span.attribute && typeof span.direct === "boolean" &&
      typeof span.request_start === "number" && typeof span.request_end === "number") {
    use.label = span.attribute + (span.direct ? " · 与诉求同句" : " · 仅同篇，待核对");
  }
  const from = Math.max(0, start - 76);
  const to = Math.min(characters.length, Math.max(end, start + 80) + 96, start + 470);
  const passage = (from > 0 ? "… " : "") + characters.slice(from, to).join("").replace(/\s+/gu, " ").trim() +
    (to < characters.length ? " …" : "");
  return { ...use, start, end, space, passage };
}
