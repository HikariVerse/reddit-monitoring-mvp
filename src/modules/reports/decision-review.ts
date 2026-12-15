import type { DecisionReport } from '../../../packages/contracts/src/report-purpose';

/** The count covers all qualifying records, even when only a few are shown. */
export type DecisionReview = Pick<DecisionReport,
  'status'|'headline'|'basis'|'missing'|'action'|'groups'|'method'|'nextSteps'> & {matchedIds:string[]};
