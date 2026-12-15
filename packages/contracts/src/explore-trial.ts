import { Type, type Static } from "@sinclair/typebox";
import { ResearchRetrievalPlan } from "./retrieval";

const strict = { additionalProperties: false };
const count = Type.Integer({ minimum: 0 });
const role = Type.Union([Type.Literal("related"), Type.Literal("alias")]);
const origin = Type.Union([Type.Literal("model"), Type.Literal("reviewed"), Type.Literal("automatic")]);
export const ExploreTrialTerm = Type.Object({term:Type.String(), role, origin}, strict);
export type ExploreTrialTerm = Static<typeof ExploreTrialTerm>;
const target=Type.Union([Type.Literal("incident"),Type.Literal("post_setup"),Type.Literal("model"),
  Type.Literal("price"),Type.Literal("offer"),Type.Literal("need"),Type.Literal("selection"),Type.Literal("feedback")]);
export type TrialTarget=Static<typeof target>;

export const ExploreTrialRequest = Type.Object({
  studyId: Type.String({ minLength: 1, maxLength: 128 }),
  term: Type.String({ minLength: 2, maxLength: 80, pattern: '^[^\\u0000-\\u001f]*$' }),
  role,
  isolate: Type.Optional(Type.Boolean()),
}, strict);

const cohort = Type.Object({
  candidates: count,
  core: count,
  context: count,
  sampled: Type.Boolean(),
  matchedPosts: Type.Union([count, Type.Null()]),
}, strict);

export const ExploreTrialResponse = Type.Object({
  term: Type.String(), role,
  // Before always omits the term. For isolation, the editable plan is the one without it.
  isolated: Type.Optional(origin),
  before: cohort, after: cohort,
  retained: count, gained: count, lost: count,
  priorCandidates: count, droppedCandidates: count,
  newThreads: count, newTexts: count, withTerm: count, newContext: count,
  newContextWithTerm: count, lostContext: count,
  signal: Type.Optional(Type.Object({
    target, before:count, after:count, added:count, lost:count, newDocuments:count,
    attributes:Type.Optional(Type.Array(Type.String())),
  },strict)),
  cutoff: Type.String(), limit: count, elapsedMs: count,
  // The count unit for news is the representative article of a story cluster.
  unit: Type.Union([Type.Literal("document"), Type.Literal("story_representative")]),
  archive: Type.Union([Type.Literal("none"), Type.Literal("primary"), Type.Literal("secondary"), Type.Literal("not_executed")]),
  plan: ResearchRetrievalPlan,
  locked: Type.Boolean(),
}, strict);

export type ExploreTrialRequest = Static<typeof ExploreTrialRequest>;
export type ExploreTrialResponse = Static<typeof ExploreTrialResponse>;
