/** Retain the speaker and intent when a focused match omits opening context. */
export function contextualEvidenceText(item: { title?: string; text?: string; focus?: string }): string {
  const normalize = (value: string) => value.replace(/\s+/g, ' ').trim();
  const focus = normalize(item.focus ?? '');
  const title = normalize(item.title ?? '');
  const rawBody = normalize(item.text ?? '');
  const body = title && rawBody.startsWith(title) ? rawBody.slice(title.length).trim() : rawBody;
  const excerpt = (value: string, limit: number) => {
    if (value.length <= limit) return value;
    const head = value.slice(0, limit);
    const ends = [...head.matchAll(/[.!?。！？](?:\s|$)/gu)];
    const end = ends.at(-1);
    const stop = end && end.index + end[0].length >= limit * .4 ? end.index + end[0].length : head.lastIndexOf(' ');
    return `${head.slice(0, stop > 0 ? stop : limit).trim()} […]`;
  };
  // Short posts fit as complete utterances. For longer sources retain both
  // opening intent and the match, with visible omission markers rather than a
  // cut-off sentence that can change a question into an asserted experience.
  if (body && body.length <= 1400 && (!focus || body.includes(focus) || focus === rawBody)) return `[Title] ${excerpt(title, 140)}\n[Opening context] ${body}`;
  return focus && body && focus !== body
    ? `[Title] ${excerpt(title, 140)}\n[Opening context] ${excerpt(body, 650)}\n[Matched passage] ${excerpt(focus, 600)}`
    : excerpt(body || focus || title, 1500);
}
