import type { Pool, PoolClient } from "pg";
import { Type } from "@sinclair/typebox";
import type { Actor } from "../../../packages/contracts/src/access";
import { loadEffectivePolicyForUser } from "../collection/index";
import { fail } from "../../shared/errors";
import { getEffectiveEntitlements } from "./subscriptions";

export const scopeNames = ["feed","study","report","project.save","report.create","schedule.read","schedule.draft","schedule.control"] as const;
export const McpScopes = Type.Array(Type.Union(scopeNames.map(s => Type.Literal(s))),
  { minItems:1, maxItems:scopeNames.length, uniqueItems:true });
export const isWrite = (scope: string) => ["project.save","report.create","schedule.draft","schedule.control"].includes(scope);

export function validScopes(scopes:string[]) {
  return !!scopes.length && scopes.every(scope => scopeNames.some(s=>s===scope)) &&
    new Set(scopes).size === scopes.length &&
    (!scopes.includes("project.save") && !scopes.includes("report.create") || scopes.includes("study")) &&
    (!scopes.includes("schedule.draft") && !scopes.includes("schedule.control") || scopes.includes("schedule.read")) &&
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
  if (sources!==null && scopes.includes("schedule.read")) fail(403,"来源受限时请在网页自动化中心管理计划。");
  return { write, sources };
}
