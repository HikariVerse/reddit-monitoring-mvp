import type { Pool, PoolClient } from "pg";
import { Type } from "@sinclair/typebox";
import type { Actor } from "../../../packages/contracts/src/access";
import { loadEffectivePolicyForUser } from "../collection/index";
import { fail } from "../../shared/errors";
import { getEffectiveEntitlements } from "./subscriptions";

export const scopeNames = ["feed","study","report","project.save","report.create"] as const;
export const McpScopes = Type.Array(Type.Union(scopeNames.map(s => Type.Literal(s))),
  { minItems:1, maxItems:scopeNames.length, uniqueItems:true });
export const isWrite = (scope: string) => scope === "project.save" || scope === "report.create";

export function validScopes(scopes:string[]) {
  return !!scopes.length && scopes.every(scope => scopeNames.some(s=>s===scope)) &&
    new Set(scopes).size === scopes.length &&
    (!scopes.some(isWrite) || scopes.includes("study")) &&
    (!scopes.includes("report.create") || scopes.includes("report"));
}

export async function checkMcpGrant(db:Pool | PoolClient, actor: Pick<Actor,"userId"|"role"|"allowedSourceIds">,
  scopes:string[], confirmed:boolean) {
  const write = scopes.some(isWrite);
  if (!validScopes(scopes) || (write && !confirmed))
    fail(400, "请先授权对应读取范围，并单独确认写入权限。");
  if (write && !(await getEffectiveEntitlements(db, actor.userId)).features.mcpWrite.limit)
    fail(403, "当前账户未开放 MCP 写入。");
  const policy = await loadEffectivePolicyForUser(db, actor.userId);
  if (actor.role === "viewer" && !policy.exportEnabled) fail(403, "账户未开放导出");
  const current = actor.role === "viewer" ? policy.allowedSourceIds : null;
  const sources = current?.filter(id=>!actor.allowedSourceIds || actor.allowedSourceIds.includes(id)) ?? actor.allowedSourceIds;
  return { write, sources };
}
