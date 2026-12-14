import assert from "node:assert/strict";
import test from "node:test";
import { formatReportDetail } from "../../src/modules/reports/sql";

function fromSnapshot(threadId: string, documentId = "local:1", url: string | null = null, platform = "reddit") {
  const stored = Object.freeze({ url, platform, documentId, threadId, urlReason: "unavailable" });
  const row = { scope_json: { scopes: [] }, evidence_json: [stored], created_at: new Date(), updated_at: new Date() };
  const first = formatReportDetail(row as unknown as Parameters<typeof formatReportDetail>[0]).evidence[0]!;
  assert.equal(stored.url, url);
  return first;
}

test("reports resolve canonical Reddit threads and archive comments without rewriting snapshots", () => {
  const root = "https://www.reddit.com/comments/abc193/";
  for (const key of ["abc193", "t3_abc193", '["reddit","platform","reddit:post:abc193"]',
    '["reddit_archive","open-corpus-v1:x","t3_abc193"]']) {
    const result = fromSnapshot(key);
    assert.equal(result.url, root);
    assert.equal(result.urlReason, undefined);
  }
  assert.equal(fromSnapshot("reddit:post:abc193", '["reddit_archive","set","2026-09:c:t1_zyx194"]').url, root + "_/zyx194/");
  assert.equal(fromSnapshot("t3_abc193", "local", "https://old.reddit.com/x").url, "https://old.reddit.com/x");
});

test("missing or ambiguous thread keys never become invented links", () => {
  for (const key of ["", "[]", "[broken", "2026-10:184839", "t1_abc193", "reddit:post:../abc",
    '["x","platform","reddit:post:abc193"]', '["reddit","platform",{"x":1}]']) {
    const missing = fromSnapshot(key);
    assert.equal(missing.url, null);
    assert.ok(missing.urlReason);
  }
  assert.equal(fromSnapshot("t3_abc193", "local", "javascript:alert(1)", "x").url, null);
});
