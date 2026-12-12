// Errors can originate outside the app. Protect both new failures and old rows
// when rendering source, job and report diagnostics. Billing decisions always
// use the provider outcome, never the text returned here.
export function collectionDiagnostic(error: string): string;
export function collectionDiagnostic(error: string | null): string | null;
export function collectionDiagnostic(error: string | null): string | null {
  if (!error) return error;
  const message = error.replace(/\s+/g, " ").trim();
  const sensitive = /\b(?:authorization|cookie|proxy-authorization|bearer|x-api-key|api[_ -]?key|(?:access|refresh)[_ -]?token|token|secret|password|signature)\b["']?\s*(?::|=|\s)|https?:\/\/|\bsk-[\w-]{12,}/i;
  if (sensitive.test(message)) {
    const status = message.match(/\bHTTP\s+([45]\d\d)\b/i)?.[1];
    if (status) return "Provider returned HTTP " + status;
    if (/\b(?:unauthorized|invalid (?:api key|credential)|bad credentials)\b/i.test(message)) return "Invalid credential";
    return "Provider request failed";
  }
  return message.slice(0, 400);
}
