import { safeHttpUrl } from "./reddit-fields";

// Study.identity serializes [source, dataset, native key]. A numeric archive row
// pointer (YYYY-MM:row) is not a Reddit ID and must never be used as a URL.
function redditKey(value?: string | null): string {
  if (!value || value.length > 1024) return "";
  const text = value.trim();
  if (!text.startsWith("[")) return text;
  try {
    const parts: unknown = JSON.parse(text);
    if (Array.isArray(parts) && parts.length === 3 &&
        (parts[0] === "reddit" || parts[0] === "reddit_archive") &&
        typeof parts[1] === "string" && typeof parts[2] === "string") return parts[2];
  } catch { /* A broken historic key carries no usable identifier. */ }
  return "";
}

export function evidenceUrl(item: {
  url?: string | null;
  platform: string;
  threadId?: string | null;
  documentId?: string | null;
}): string | null {
  const explicit = safeHttpUrl(item.url);
  if (explicit || (item.platform !== "reddit" && item.platform !== "reddit_archive")) return explicit;
  const thread = /^(?:reddit:post:)?(?:t3_)?([a-z0-9]{4,12})$/i.exec(redditKey(item.threadId));
  if (!thread) return null;
  const root = `https://www.reddit.com/comments/${thread[1]}/`;
  const comment = /^(?:(?:\d{4}-\d{2}:c:|reddit:comment:)(?:t1_)?|t1_)([a-z0-9]{4,12})$/i.exec(redditKey(item.documentId));
  return comment ? root + "_/" + comment[1] + "/" : root;
}

export function exploreEvidenceUrl(item: {
  source_type: string; thread_id?: string; document_id: string; source_document_id?: string; url?: string;
}) {
  return evidenceUrl({ platform: item.source_type, threadId: item.thread_id,
    documentId: item.source_document_id || item.document_id, url: item.url });
}
