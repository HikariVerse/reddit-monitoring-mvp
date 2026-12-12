import assert from "node:assert/strict";
import test from "node:test";
import { buildPureDataNarrative, readReportLlmConfig, synthesizeExecutiveSummary } from "../../src/modules/reports/llm";
import type { ReportScopeSummary, ReportSectionData } from "../../src/modules/reports/types";

function fixture(counts: number[]) {
  const scopes: ReportScopeSummary[] = counts.map((count, index) => ({
    id: 'S' + index, sourceLabel: ['资讯', 'Reddit', 'X'][index], sourceKind: 'pg_content', query: '耳机',
    range: { from: null, to: null, activeDays: count ? 1 : 0 }, dataVersion: 'v1', matchedCount: count,
    matchedStatus: 'exact', matchedUnit: '条', analyzedCount: count, analyzedUnit: '条', samplingNote: '', engineLabel: 'test',
  }));
  const data: ReportSectionData = {
    id: 'sentiment_reputation', moduleId: 'sentiment_reputation', state: 'ready', title: '口碑',
    scopeId: 'S0', description: '', stateMessage: '', engineSource: '', unit: '', denominatorLabel: '',
    sampleCount: 0, charts: [], evidenceIds: [], warnings: [], method: '',
    scopeBreakdown: scopes.map((s) => ({ scopeId: s.id, sourceLabel: s.sourceLabel, stateMessage: '',
      sampleCount: s.analyzedCount, denominatorLabel: '评价', metricIds: [s.id+'-M_NEG_RATE'], chartIds: [], evidenceIds: [] })),
    metrics: scopes.map((s) => ({ id: s.id+'-M_NEG_RATE', label: '负面评价占比', formatted: s.analyzedCount ? '0%' : '—',
      value: s.analyzedCount ? 0 : null, unit: '', denominator: '明确正负评价（n='+s.analyzedCount+'）' })),
  };
  return { scopes, data };
}

test('fallback highlights a measured zero, never an empty source, in any platform position', async () => {
  for (let i = 0; i < 3; i++) {
    const { scopes, data } = fixture([0, 1, 2].map((idx) => idx === i ? 12 : 0));
    data.narrative = buildPureDataNarrative(data, 'zh');
    assert.equal(data.narrative.findings.length, 1);
    assert.deepEqual(data.narrative.findings[0].scopeIds, [scopes[i].id]);
    const result = await synthesizeExecutiveSummary({ template: 'commerce', topic: '耳机', question: '', focus: '', language: 'zh',
      scopes, verifiedSections: [data], evidence: [], config: readReportLlmConfig({ source: 'disabled', enabled: false }) });
    assert.match(result.summaryNarrative.summary, /0%.*n=12/);
    assert.doesNotMatch(result.summaryNarrative.summary, /n=0|—/);
    assert.ok(result.actionsNarrative.findings.every(f => f.scopeIds.every(id => id === scopes[i].id)));
    assert.doesNotMatch(JSON.stringify(result.actionsNarrative), /高赞/);
  }
});

test('a scope with content but no accepted evaluations does not yield a ratio finding', () => {
  const { data } = fixture([40]);
  data.metrics[0].denominator = '明确正负评价（n=0）';
  assert.equal(buildPureDataNarrative(data,'zh').findings.length, 0);
});

test('single observation summary describes evidence limits before percentage claims', async () => {
  const { scopes, data } = fixture([0, 0, 1]);
  data.narrative = buildPureDataNarrative(data, 'zh');
  const result = await synthesizeExecutiveSummary({ template: 'commerce', topic: '耳机', question: '', focus: '', language: 'zh',
    scopes, verifiedSections: [data], evidence: [], config: readReportLlmConfig({ source: 'disabled', enabled: false }) });
  assert.match(result.summaryNarrative.summary, /个案/);
  assert.doesNotMatch(result.summaryNarrative.summary, /%/);
});
