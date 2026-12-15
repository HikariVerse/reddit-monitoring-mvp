/**
 * Visual paragraphs are contiguous slices of the source. Keep line endings,
 * indentation, punctuation and UTF-16 offsets intact for quoting and selection.
 */
let segmenter: Intl.Segmenter | undefined;
export function readingParagraphs(text: string): string[] {
  if (text.length < 180 || !Intl.Segmenter) return [text];
  segmenter ??= new Intl.Segmenter(undefined, { granularity: 'sentence' });
  const chunks: string[] = [];
  let start = 0;
  // Preserve the author's own line breaks. Only subdivide dense, long lines.
  for (const line of text.matchAll(/[^\r\n]+/g)) {
    const raw = line[0];
    const limit = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(raw) ? 180 : 380;
    if (raw.length <= limit) continue;
    // Sentence breakers can mistake the query separator in a URL for an
    // actual question. Keep it one selectable run and let CSS wrap the URL.
    const urls = raw.matchAll(/https?:\/\/[^\s<>。！？]+/gi);
    let url = urls.next().value;
    let lineStart = 0;
    for (const { index, segment } of segmenter.segment(raw)) {
      if (index <= lineStart || index + segment.length - lineStart <= limit) continue;
      while (url && index >= url.index + url[0].length) url = urls.next().value;
      if (url && index > url.index) continue;
      const boundary = line.index + index;
      chunks.push(text.slice(start, boundary));
      start = boundary;
      lineStart = index;
    }
  }
  chunks.push(text.slice(start));
  return chunks;
}
