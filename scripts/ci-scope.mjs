import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export function verificationScope(files, { event, full = false, forceBrowser = false }) {
  const scope = {
    api: full, web: full, postgres: full, browser: full || forceBrowser,
    docker: event === "workflow_dispatch", workflow: full, archive: full,
    lab: false, panels: false,
  };
  for (const file of files) {
    if (/\.(md|mdc|markdown)$/i.test(file) || /^docs\/|^\.github\/(CODEOWNERS$|ISSUE_TEMPLATE\/)/.test(file)) continue;
    if (/^\.github\/workflows\/|^scripts\/ci-scope\.(mjs|test\.mjs)$/.test(file)) {
      scope.workflow = true;
    } else if (/^(Dockerfile|\.dockerignore|docker-compose\.yml|scripts\/verify-container-build\.sh)$|^deploy\//.test(file)) {
      scope.docker = true;
    } else if (file.startsWith("plugins/zst-archive/")) {
      scope.archive = true;
      if (file.endsWith("/product-feedback-v4.json")) scope.api = true;
    } else if (file.startsWith("design-lab/")) {
      scope.lab = true;
    } else if (file.startsWith("tests/browser/explore-panels/")) {
      scope.panels = true;
    } else if (file.startsWith("tests/browser/")) {
      scope.browser = true;
    } else if (file.startsWith("apps/web/") || file === "scripts/check-web-bundle.mjs") {
      scope.web = true;
      if (event === "push" && !/\.css$/.test(file)) scope.browser = true;
    } else if (/^tests\/unit\/|^scripts\/check-.*\.ts$|^(eslint\.config\.mjs|\.dependency-cruiser\.cjs)$/.test(file)) {
      scope.api = true;
    } else if (/^(src|apps\/api|data|tests)\//.test(file)) {
      scope.api = scope.postgres = true;
    } else {
      scope.api = scope.web = scope.postgres = true;
    }
  }
  return { ...scope, project: scope.api || scope.web || scope.browser || scope.lab || scope.panels };
}

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8" }).trimEnd();
}

function main() {
  const event = process.env.GITHUB_EVENT_NAME;
  const payload = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
  const release = process.env.GITHUB_REF?.startsWith("refs/tags/") === true;
  if (release) git("merge-base", "--is-ancestor", "HEAD", "origin/main");
  const pr = event === "pull_request" ? payload.pull_request : undefined;
  const base = pr ? git("rev-parse", "HEAD^1") : event === "push" && !release ? payload.before : "";
  const hasBase = /^[0-9a-f]{40}$/.test(base ?? "") && !/^0+$/.test(base);
  if (hasBase) git("merge-base", "--is-ancestor", base, "HEAD");
  const files = hasBase ? git("diff", "--name-only", "--no-renames", "-z", base, "HEAD").split("\0").filter(Boolean) : [];
  const scope = verificationScope(files, {
    event, full: !hasBase, forceBrowser: pr?.labels.some(({ name }) => name === "run-e2e"),
  });
  const output = JSON.stringify(scope);
  console.log(output);
  appendFileSync(process.env.GITHUB_OUTPUT, `base=${hasBase ? base : ""}\nscope=${output}\n`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) main();
