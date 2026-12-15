import assert from "node:assert/strict";
import test from "node:test";
import { verificationScope } from "./ci-scope.mjs";

const enabled = (files, options) => Object.entries(
  verificationScope(files, { event: "pull_request", ...options }),
).filter(([, value]) => value).map(([key]) => key).sort();

test("documentation and isolated checks avoid unrelated services", () => {
  assert.deepEqual(enabled(["docs/status.md", "DESIGN.md", "design-lab/README.md", "tests/browser/explore-panels/README.md"]), []);
  assert.deepEqual(enabled(["design-lab/src/adapters/mockFetch.ts"]), ["lab", "project"]);
  assert.deepEqual(enabled(["tests/browser/explore-panels/verify.mjs"]), ["panels", "project"]);
  assert.deepEqual(enabled(["tests/unit/feed.test.ts"]), ["api", "project"]);
  assert.deepEqual(enabled(["scripts/ci-scope.mjs"]), ["workflow"]);
  assert.deepEqual(enabled(["apps/web/src/style.css"], { event: "push" }), ["project", "web"]);
});

test("mixed changes retain each relevant consumer", () => {
  assert.deepEqual(enabled(["docs/README.md", "src/modules/access/session.ts"]), ["api", "postgres", "project"]);
  assert.deepEqual(enabled(["apps/web/src/new-feature.tsx"]), ["project", "web"]);
  assert.deepEqual(enabled(["tests/browser/workbench.test.ts"]), ["browser", "project"]);
  assert.deepEqual(enabled(["plugins/zst-archive/zst_archive/service.py"]), ["archive"]);
  assert.deepEqual(enabled(["plugins/zst-archive/analytics_core/analysis_core/product-feedback-v4.json"]), ["api", "archive", "project"]);
  assert.deepEqual(enabled(["deploy/local.compose.yml"]), ["docker"]);
  assert.deepEqual(enabled(["packages/contracts/src/new.ts", "new-config"]), ["api", "postgres", "project", "web"]);
  assert.deepEqual(enabled(["docs/status.md"], { forceBrowser: true }), ["browser", "project"]);
});

test("main push runs integrated browser checks, while manual/release runs integrated checks", () => {
  assert.deepEqual(enabled(["docs/development.md"], { event: "push" }), []);
  assert.deepEqual(enabled(["src/modules/feed/sql.ts"], { event: "push" }), ["api", "postgres", "project"]);
  assert.deepEqual(enabled(["apps/web/src/new-feature.tsx"], { event: "push" }), ["browser", "project", "web"]);
  const full = ["api", "archive", "browser", "postgres", "project", "web", "workflow"];
  assert.deepEqual(enabled([], { event: "workflow_dispatch", full: true }), [...full.slice(0, 2), "docker", ...full.slice(2)].sort());
  assert.deepEqual(enabled([], { event: "push", full: true, release: true }), full);
});
