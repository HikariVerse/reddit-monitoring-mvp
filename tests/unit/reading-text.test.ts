import { test } from "node:test";
import assert from "node:assert/strict";
import { readingParagraphs } from "../../apps/web/src/components/stories/readingText.js";

test("sentence grouping preserves source text, UTF-16 quote offsets and author line breaks", () => {
  for (const sentence of [
    "在雨天跑步时，这双鞋的抓地力如何？我在 2.5 公里的路段上试过，弯道仍然打滑。🚴",
    "I tried both products on a 2.5 km wet road. How well does the sole grip after a few months? ",
  ]) {
    const text = "   Heading\r\n\n\t" + sentence.repeat(18) + "\n  Last line  \n";
    const parts = readingParagraphs(text);
    assert.ok(parts.length > 1);
    assert.equal(parts.join(""), text);
    let start = 0;
    for (const part of parts) {
      assert.equal(text.slice(start, start + part.length), part);
      start += part.length;
      assert.ok(!part.endsWith("2."), "a decimal is not a sentence boundary");
    }
  }
});

test("single long URLs, short post layout and literal markup remain untouched", () => {
  for (const text of ["\tline 1\r\nline 2  \n\nline 3", "https://example.test/" + "a".repeat(700) + "?foo=1&bar=3",
    "A &amp; B <b>notes</b>  ", "", "short. next line.\n".repeat(38)]) {
    assert.deepEqual(readingParagraphs(text), [text]);
  }
});
