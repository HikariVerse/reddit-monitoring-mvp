import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { matchesResearchTerm } from "../../src/shared/text/research-query";
import { resolveEnabledProviderForPlatform } from "../../src/modules/reports/collection-plan";
import { adaptExploreAnalysis } from "../../src/modules/reports/adapters";
import { resolveReportFactText } from "../../src/modules/reports/grounded-facts";
import { renderStandaloneReportHtml } from "../../src/modules/reports/html-export";
import type { ContentProvider } from "../../src/connectors/shared/content-provider.interface";
import type { ExploreAnalyzeResponse } from "../../packages/contracts/src/explore";

function stubProvider(platform: "x" | "reddit" | "bluesky", provider: string, enabled: boolean): ContentProvider {
  return {
    capability: {
      platform,
      provider,
      enabled,
      contentKinds: ["post"],
      targetTypes: ["search"],
      keywordSearch: "global",
      metrics: [],
      observationModel: "snapshot",
      limitations: [],
    },
    normalizeTarget: (target) => target,
    collectPage: async () => ({ items: [], nextCheckpoint: null, exhausted: true, coverage: "partial", warning: null }),
  };
}

describe("Wave 1 P0 regression guards", () => {
  it("matchesResearchTerm enforces word boundaries for Latin terms and keeps CJK substring match", () => {
    assert.equal(matchesResearchTerm("OpenAI releases new AI model", "AI"), true);
    assert.equal(matchesResearchTerm("AI-powered earbuds review", "AI"), true);
    assert.equal(matchesResearchTerm("The best Black Friday deals on AirPods and daily retail picks", "AI"), false);
    assert.equal(matchesResearchTerm("You can grab AA batteries available now", "AI"), false);
    assert.equal(matchesResearchTerm("2026年人工智能行业趋势报告", "人工智能"), true);
    assert.equal(matchesResearchTerm("Open-ear headphones for running", "open-ear"), true);
  });

  it("resolveEnabledProviderForPlatform falls back to any enabled provider for the platform", () => {
    const providers = [
      stubProvider("x", "twitterapis", false),
      stubProvider("x", "scrapebadger", true),
      stubProvider("reddit", "kaix", false),
      stubProvider("reddit", "red_crawler", true),
    ];
    assert.equal(resolveEnabledProviderForPlatform(providers, "x")?.capability.provider, "scrapebadger");
    assert.equal(resolveEnabledProviderForPlatform(providers, "reddit")?.capability.provider, "red_crawler");
    assert.equal(resolveEnabledProviderForPlatform(providers, "bluesky"), undefined);
  });

  it("adaptExploreAnalysis maps P02 dupRate, P03 descending groups, P04 phrases, P06 heatmap, P07 events", async () => {
    const mockExplore = {
      studyId: "study-wave1-test",
      dataVersion: "v-test",
      query: "headphones",
      generatedAt: "2026-12-02T00:00:00.000Z",
      elapsedMs: 120,
      sourceProfile: {
        sourceMode: "reddit_pool",
        sourceLabel: "Reddit",
        engine: "duckdb_potion_worker",
        engineLabel: "DuckDB + Potion",
        potionModelReady: true,
        rawDocuments: 50,
        analyzedDocuments: 40,
        isSampled: false,
        sampleCap: 500,
        timeRange: { from: "2026-10-01", to: "2026-10-10", activeDays: 5 },
        platformBreakdown: [{ platform: "reddit", documents: 40, sharePct: 100 }],
        impactNotes: [],
      },
      panels: [
        {
          panel_id: "P01",
          title: "P01",
          metrics: [
            { schema_version: "1", metric_id: "SL01", title: "SL01", state: "ready", reason: "", unit: "documents", method: "m", study_id: "study-wave1-test", data_version: "v-test", selected_documents: 40, elapsed_seconds: 0.01, data: { series: [{ period: "2026-10-01", documents: 40 }] } },
            { schema_version: "1", metric_id: "SL03", title: "SL03", state: "ready", reason: "", unit: "documents", method: "m", study_id: "study-wave1-test", data_version: "v-test", selected_documents: 40, elapsed_seconds: 0.01, data: { distinct_authors: 35, distinct_threads: 40 } },
          ],
        },
        {
          panel_id: "P02",
          title: "P02",
          metrics: [
            { schema_version: "1", metric_id: "SL26", title: "SL26", state: "ready", reason: "", unit: "documents", method: "m", study_id: "study-wave1-test", data_version: "v-test", selected_documents: 40, elapsed_seconds: 0.01, data: { before: 40, kept: 32, exact: 5, near: 3 } },
          ],
        },
        {
          panel_id: "P03",
          title: "P03",
          metrics: [
            {
              schema_version: "1", metric_id: "SR01", title: "SR01", state: "ready", reason: "", unit: "documents", method: "m", study_id: "study-wave1-test", data_version: "v-test", selected_documents: 40, elapsed_seconds: 0.01,
              data: { groups: [{ group: "3dprinting", documents: 1 }, { group: "headphones", documents: 28 }, { group: "running", documents: 11 }] },
            },
          ],
        },
        {
          panel_id: "P04",
          title: "P04",
          metrics: [
            { schema_version: "1", metric_id: "SR04", title: "SR04", state: "ready", reason: "", unit: "terms", method: "m", study_id: "study-wave1-test", data_version: "v-test", selected_documents: 40, elapsed_seconds: 0.01, data: { terms: [{ term: "open-ear", count: 18 }] } },
            { schema_version: "1", metric_id: "SR06", title: "SR06", state: "ready", reason: "", unit: "phrases", method: "m", study_id: "study-wave1-test", data_version: "v-test", selected_documents: 40, elapsed_seconds: 0.01, data: { bigrams: [{ phrase: "sound leakage", documents: 12 }], trigrams: [{ phrase: "open ear earbuds", documents: 9 }], noun_phrases: [] } },
          ],
        },
        {
          panel_id: "P06",
          title: "P06",
          metrics: [
            { schema_version: "1", metric_id: "SR25", title: "SR25", state: "ready", reason: "", unit: "documents", method: "m", study_id: "study-wave1-test", data_version: "v-test", selected_documents: 40, elapsed_seconds: 0.01, data: { cells: [{ weekday: 1, hour: 14, documents: 9 }] } },
          ],
        },
        {
          panel_id: "P07",
          title: "P07",
          metrics: [
            { schema_version: "1", metric_id: "SL04", title: "SL04", state: "ready", reason: "", unit: "documents", method: "m", study_id: "study-wave1-test", data_version: "v-test", selected_documents: 40, elapsed_seconds: 0.01, data: {} },
            { schema_version: "1", metric_id: "SL15", title: "SL15", state: "ready", reason: "", unit: "documents", method: "m", study_id: "study-wave1-test", data_version: "v-test", selected_documents: 40, elapsed_seconds: 0.01, data: { events: [{ start: "2026-10-03", end: "2026-10-05", documents: 19, peak_abs_z: 3.42, terms: [{ term: "recall" }, { term: "battery" }] }] } },
          ],
        },
      ],
    } as unknown as ExploreAnalyzeResponse;

    const bundle = await adaptExploreAnalysis(
      mockExplore,
      {
        clientKind: "browser",
        userId: "u-test",
        email: "owner@localhost",
        role: "owner",
        scopes: ["read", "write", "admin"],
        allowedSourceIds: null,
        sessionId: "sess-test",
      } as never,
      undefined,
    );

    const scopeSec = bundle.sectionsById.get("scope_overview")!;
    assert.equal(scopeSec.metrics.find((m) => m.id === "M_DUP")?.formatted, "20.0%");

    const commSec = bundle.sectionsById.get("community_audience")!;
    assert.equal(commSec.metrics.find((m) => m.id === "M_TOP_GROUP")?.formatted, "headphones");
    assert.deepEqual(commSec.charts[0]?.xLabels, ["headphones", "running", "3dprinting"]);

    const lexSec = bundle.sectionsById.get("lexical_features")!;
    assert.equal(lexSec.metrics.find((m) => m.id === "M_PHRASES")?.value, 2);
    assert.equal(lexSec.charts.some((c) => c.id === "C_P04_PHRASES"), true);

    const rhythmSec = bundle.sectionsById.get("temporal_rhythm")!;
    assert.equal(rhythmSec.charts[0]?.id, "C_P06_RHYTHM");
    assert.equal(rhythmSec.charts[0]?.kind, "heatmap");

    const anomSec = bundle.sectionsById.get("anomaly_events")!;
    assert.deepEqual(anomSec.charts[0]?.table?.rows[0], ["2026-10-03 ~ 2026-10-05", "19", "3.42", "recall, battery"]);
  });

  it("resolveReportFactText allows physical/technical spec units while still blocking unbound statistical counts", () => {
    const bindings = { "scope:S1:sample": "Reddit：40 核心有效样本" };
    const specOk = resolveReportFactText("用户提到支持 12V 车载供电、2.4GHz 连接和 24小时续航（{{fact:scope:S1:sample}}）。", bindings);
    assert.equal(specOk.ok, true);
    const unboundCount = resolveReportFactText("共有 40 条讨论提到该问题。", bindings);
    assert.equal(unboundCount.ok, false);
  });

  it("renderStandaloneReportHtml injects CSP script nonce when provided", () => {
    const html = renderStandaloneReportHtml(
      {
        id: "rep-1",
        title: "Test Report",
        subtitle: "Sub",
        template: "commerce",
        mode: "pure_data",
        createdAt: "2026-12-02T00:00:00.000Z",
        summary: "Summary",
        scopes: [],
        sections: [],
        evidence: [],
        provenance: {},
      },
      { scriptNonce: "nonceTest123" },
    );
    assert.equal(html.includes('<script nonce="nonceTest123">'), true);
  });
});
