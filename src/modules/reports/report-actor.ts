import type { Pool } from "pg";
import type { Actor } from "../../../packages/contracts/src/access";
import { getUserRoleStatus } from "../access/index";
import { loadEffectivePolicyForUser } from "../collection/index";

export async function hydrateActorByUserId(pool: Pool, userId: string): Promise<Actor | null> {
  const user = await getUserRoleStatus(pool, userId);
  if (!user || user.status !== "active") return null;
  const policy = user.role === "viewer" ? await loadEffectivePolicyForUser(pool, userId) : null;
  return {
    sessionId: "00000000-0000-0000-0000-000000000000",
    userId: user.id,
    email: "",
    role: user.role as Actor["role"],
    planTier: policy?.planTier ?? "free",
    clientKind: "browser",
    scopes: ["read", "export", "collect", "projects:write"],
    allowedSourceIds: policy ? policy.allowedSourceIds : null,
  };
}
