import type { Actor } from "../../../packages/contracts/src/access";

// Internal marker. Machine Key scopes and deserialized data cannot grant personal project access.
const personal = Symbol("personal-mcp");
export function personalPrincipal(actor: Actor): Actor {
  return Object.assign(actor, { [personal]: true });
}

export function isPersonalPrincipal(actor: Actor): boolean {
  return actor.clientKind === "machine" && personal in actor;
}
