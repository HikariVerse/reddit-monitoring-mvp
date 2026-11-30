import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseResearchQuery } from '../../src/shared/text/research-query';
import { validateScheduleConfig } from '../../src/modules/reports/sql';

test('reviewed retrieval replaces automatic terms, preserves exclusions and rejects overlong archive conditions', () => {
  const plan = { aliases: ['Google Gemini'], related: ['AI coding'], exclusions: ['astrology', 'crypto'], archiveQuery: 'gemini AND google' };
  const parsed = parseResearchQuery({ topic: 'Gemini', retrievalPlan: plan });
  assert.deepEqual(parsed.aliases, ['Google Gemini']);
  assert.deepEqual(parsed.coreTerms, ['Gemini']);
  assert.deepEqual(parsed.expandedTerms, ['AI coding']);
  assert.match(parsed.englishQuery, /AND NOT \("astrology" OR "crypto"\)/);
  assert.ok(!parsed.englishQuery.includes('Gemini CLI'));
  assert.throws(() => parseResearchQuery({ topic: 'Gemini', retrievalPlan: { ...plan, archiveQuery: 'x'.repeat(250) } }), /research_archive_query_too_long/);
  assert.throws(() => validateScheduleConfig({ retrievalPlan: { ...plan, exclusions: ['x'.repeat(81)] } }), /invalid_schedule_retrieval_plan/);
  assert.doesNotThrow(() => validateScheduleConfig({ primarySource: 'platforms', retrievalPlan: plan, retrievalWidth: 'balanced', useModelTerms: true }));
});
