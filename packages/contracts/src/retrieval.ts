import { Type, type Static } from '@sinclair/typebox';
import { Id } from './common';

const terms = Type.Array(Type.String({ minLength: 1, maxLength: 80, pattern: '^[^\\u0000-\\u001f]*$' }), { maxItems: 8 });
// Presence means the user has reviewed this plan; deleted proposals must not return.
export const ResearchRetrievalPlan = Type.Object({
  aliases: terms,
  related: terms,
  exclusions: terms,
  archiveQuery: Type.Optional(Type.String({ maxLength: 256, pattern: '^[^\\u0000-\\u001f]*$' })),
}, { additionalProperties: false });
export type ResearchRetrievalPlan = Static<typeof ResearchRetrievalPlan>;
export const ResearchSupplementalMaterial = Type.Array(Type.Object({ batchId: Id, query: Type.String({ maxLength: 200 }),
  role: Type.Union([Type.Literal('core'), Type.Literal('related')]) }, { additionalProperties: false }), { maxItems: 12 });
export type ResearchSupplementalMaterial = Static<typeof ResearchSupplementalMaterial>;
