/**
 * The executive prompt already binds each measured value to its source, label,
 * unit and denominator. Keep column membership but do not pay to repeat them in
 * every chapter. Never remove an unbound measurement or a source attribution.
 */
export function referenceBoundMetrics<M extends {id:string;evidenceIds?:readonly string[]}, C extends {
  sectionId:string; metrics:readonly M[];
}>(chapters:readonly C[],bindings:Readonly<Record<string,string>>){
  return chapters.map(chapter=>({
    ...chapter,
    metrics:chapter.metrics.map(metric=>{
      const key=chapter.sectionId+':'+metric.id;
      if(!Object.hasOwn(bindings,key)||!bindings[key])return metric;
      return {id:metric.id,...(metric.evidenceIds?.length?{evidenceIds:metric.evidenceIds}:{})};
    }),
  }));
}

/** Bound structured model input without splitting JSON, numbers, chart axes or claims under review. */
export function boundedResearchPacket<T>(input: T, maxChars: number, options?: { preserveRecords?: boolean }): { value: T; json: string } | null {
  const value = structuredClone(input) as T;
  const root = value as Record<string, unknown>;
  let json = JSON.stringify(value);
  if (json.length <= maxChars) return { value, json };
  const protectedKeys = new Set(['narrative', 'points', 'findings']);
  // Source excerpts already carry a bounded opening and matched passage. Keep
  // that record intact; reduce whole source records below instead of severing
  // the subject, hypothetical context or the actual supporting sentence.
  const prose = new Set(['summary', 'topic', 'question', 'purpose', 'focus', 'title', 'reason', 'method', 'sampling', 'query', 'stateMessage', 'note']);
  const visit = (node: unknown, action: (object: Record<string, unknown>, key: string) => void) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach((item) => visit(item, action)); return; }
    const object = node as Record<string, unknown>;
    for (const key of Object.keys(object)) {
      if (protectedKeys.has(key)) continue;
      action(object, key);
      visit(object[key], action);
    }
  };
  root.packetTruncated = true;
  // Charts are redundant with measured metrics; removing whole charts preserves axis/value alignment.
  if (!options?.preserveRecords) visit(value, (object, key) => { if (key === 'charts') delete object[key]; });
  json = JSON.stringify(value);
  if (json.length <= maxChars) return { value, json };
  for (const limit of [600, 360, 220, 120]) {
    visit(value, (object, key) => {
      if (prose.has(key) && typeof object[key] === 'string' && object[key].length > limit) object[key] = `${object[key].slice(0, limit)}…`;
    });
    json = JSON.stringify(value);
    if (json.length <= maxChars) return { value, json };
  }
  // Keep whole records spread over the selected input, rather than falling back to the first page.
  // A claim review must see every supplied measurement and cited source. If the
  // complete context cannot fit, fail explicitly instead of judging a claim
  // against a silently sampled subset of its supporting records.
  if (options?.preserveRecords) return null;
  for (const cap of [12, 8, 4, 2, 1]) {
    visit(value, (object, key) => {
      if (!['samples', 'evidence', 'metrics', 'verifiedChapters'].includes(key) || !Array.isArray(object[key])) return;
      const rows = object[key] as unknown[];
      if (rows.length > cap) object[key] = Array.from({ length: cap }, (_, index) => rows[Math.floor((index + .5) * rows.length / cap)]);
    });
    json = JSON.stringify(value);
    if (json.length <= maxChars) return { value, json };
  }
  return null;
}
