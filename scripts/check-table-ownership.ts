import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

// Static guard for credentials and identity changes. Ordinary business tables are unrestricted.
const SENSITIVE_READ_OWNERS: Record<string, string> = {
  app_user_password: "access",
  app_session: "access",
  app_auth_challenge: "access",
  app_auth_mfa: "access",
  app_auth_mfa_login: "access",
  source_provider_credential: "collection",
  ai_provider_credential: "ai",
};

const SENSITIVE_WRITE_OWNERS: Record<string, string> = {
  ...SENSITIVE_READ_OWNERS,
  app_user: "access",
  app_invite: "access",
  app_audit_log: "access",
};

const SQL_WRITE_REGEX = /\b(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+(?:ONLY\s+)?(?:public\.)?([a-z][a-z0-9_]+)\b/gi;
const SQL_READ_REGEX = /\b(?:FROM|JOIN)\s+(?:ONLY\s+)?(?:public\.)?([a-z][a-z0-9_]+)\b/gi;
function stripNonSqlText(source: string): string {
  return source
    .replace(/^import\b[\s\S]*?from\s+["'][^"']+["'];?/gm, "")
    .replace(/^export\b[\s\S]*?from\s+["'][^"']+["'];?/gm, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "");
}

function walkTs(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walkTs(full));
    else if (entry.endsWith(".ts") && !entry.endsWith(".d.ts")) out.push(full);
  }
  return out;
}

function auditSensitiveSql(root: string, action: "read" | "write") {
  const modules = join(root, "src", "modules");
  const pattern = action === "read" ? SQL_READ_REGEX : SQL_WRITE_REGEX;
  const owners = action === "read" ? SENSITIVE_READ_OWNERS : SENSITIVE_WRITE_OWNERS;
  const checked = new Set<string>();
  const violations: string[] = [];
  for (const file of walkTs(modules)) {
    const rel = relative(modules, file).replaceAll("\\", "/");
    const domain = rel.split("/")[0];
    for (const match of stripNonSqlText(readFileSync(file, "utf8")).matchAll(pattern)) {
      const table = match[1].toLowerCase();
      if (!Object.hasOwn(owners, table)) continue;
      checked.add(table);
      if (domain !== owners[table]) {
        violations.push(`Unauthorized SQL ${action} on ${table} in src/modules/${rel} (owner: ${owners[table]})`);
      }
    }
  }
  return { tablesChecked: checked.size, violations };
}

export const auditTableWriteOwnership = (root: string) => auditSensitiveSql(root, "write");
export const auditTableReadOwnership = (root: string) => auditSensitiveSql(root, "read");

if (require.main === module) {
  const root = resolve(__dirname, "..");
  const writes = auditTableWriteOwnership(root);
  const reads = auditTableReadOwnership(root);
  const allViolations = [...writes.violations, ...reads.violations];
  if (allViolations.length > 0) {
    console.error("Table ownership check failed:");
    for (const v of allViolations) console.error(`  - ${v}`);
    process.exit(1);
  }
  console.log(
    `Table ownership check passed: ${writes.tablesChecked} protected write targets and ${reads.tablesChecked} sensitive read targets verified across src/modules/.`,
  );
}
