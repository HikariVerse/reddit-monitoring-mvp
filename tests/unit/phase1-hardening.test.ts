import assert from "node:assert/strict";
import test from "node:test";
import { createLoginThrottle } from "../../src/modules/access/login-throttle";
import { buildBoundedArchiveMeaningQuery } from "../../src/modules/archive-analysis/explore-routes";

test("login throttle evicts LRU instead of globally blocking legitimate users after 4096 random emails", () => {
  const check = createLoginThrottle("test-secret-key");
  // Flood beyond 4096 distinct emails
  for (let i = 0; i < 4200; i++) {
    assert.equal(check(`attacker-${i}@example.com`), 0);
  }
  // A fresh legitimate user must not be blocked
  assert.equal(check("legit-user@example.com"), 0);

  // Rapid brute-force against one account still trips at attempt 11
  for (let i = 0; i < 9; i++) {
    assert.equal(check("legit-user@example.com"), 0);
  }
  assert.ok(check("legit-user@example.com") > 0);
});

test("buildBoundedArchiveMeaningQuery strictly enforces 256-char archive query cap", () => {
  const short = buildBoundedArchiveMeaningQuery("apple", ["iphone", "macbook pro", "apple", "ios"], "apple", 256);
  assert.equal(short, '(apple) AND (iphone OR "macbook pro" OR ios)');
  assert.ok(short.length <= 256);

  const longBase = Array.from({ length: 18 }, (_, i) => `keyword${i}`).join(" OR ");
  const bounded = buildBoundedArchiveMeaningQuery(
    longBase,
    ["bluetooth headphones", "noise cancelling", "charging case", "battery life", "firmware update", "spatial audio"],
    "headphones",
    256,
  );
  assert.ok(bounded.length <= 256, `expected <= 256 chars, got ${bounded.length}: ${bounded}`);
  assert.ok(bounded.startsWith(`(${longBase}) AND (`) || bounded === longBase.slice(0, 256));

  const oversizedBase = "a".repeat(255);
  const fallback = buildBoundedArchiveMeaningQuery(oversizedBase, ["iphone", "ipad"], "apple", 256);
  assert.equal(fallback.length, 255);
  assert.equal(fallback, oversizedBase);
});
