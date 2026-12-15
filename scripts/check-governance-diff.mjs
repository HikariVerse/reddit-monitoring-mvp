import { execFileSync } from "node:child_process";

// A focused test can silently exclude unrelated regression cases.
const base = process.env.MIGRATION_BASE_SHA || process.env.GITHUB_BASE_SHA;
if (base) {
  const diff = execFileSync("git", [
    "diff", "--unified=0", `${base}...HEAD`, "--", "tests/",
  ], { encoding: "utf8", maxBuffer: 20 * 1024 * 1024 });
  if (/^\+(?!\+\+).*\b(?:test|describe|it)\.only\s*\(/m.test(diff)) {
    console.error("Remove newly focused tests before merging.");
    process.exitCode = 1;
  }
}
