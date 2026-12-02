/** Retain the speaker and intent when a focused match omits opening context. */
export function contextualEvidenceText(item: { title?: string; text?: string; focus?: string }): string {
  const normalize = (value: string) => value.replace(/\s+/g, ' ').trim();
  const focus = normalize(item.focus ?? '');
  const body = normalize(item.text ?? '');
  return focus && body && focus !== body
    ? `[Title] ${normalize(item.title ?? '').slice(0, 140)}\n[Opening context] ${body.slice(0, 300)}\n[Matched passage] ${focus.slice(0, 400)}`
    : (body || focus || normalize(item.title ?? '')).slice(0, 900);
}
