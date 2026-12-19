import { ConsumerReviewSchema } from './consumer';
import { Type, type Static } from "@sinclair/typebox";
import { Id, Platform } from "./common";
import { ResearchRetrievalPlan, ResearchSupplementalMaterial } from './retrieval';
import { ExploreTrialTerm } from './explore-trial';

const strict = { additionalProperties: false };

export const ExploreSourceMode = Type.Union([
  Type.Literal("platforms"),
  Type.Literal("reddit_pool"),
  Type.Literal("archive"),
  Type.Literal("live_content"),
  Type.Literal("info_stream"),
  Type.Literal("reddit_api"),
  Type.Literal("x_api"),
  Type.Literal("project_content"),
]);

export const ExploreGroupBy = Type.Union([
  Type.Literal("group"),
  Type.Literal("source"),
  Type.Literal("dataset"),
  Type.Literal("kind"),
  Type.Literal("language"),
]);

export const ExploreProfile = Type.Union([
  Type.Literal("fast"),
  Type.Literal("balanced"),
  Type.Literal("standard"),
  Type.Literal("deep"),
]);

export const ExploreAccelMode = Type.Union([
  Type.Literal("off"),
  Type.Literal("auto"),
  Type.Literal("prefer_gpu"),
]);

export const ExplorePanelId = Type.Union([
  Type.Literal("P01"),
  Type.Literal("P02"),
  Type.Literal("P03"),
  Type.Literal("P04"),
  Type.Literal("P05"),
  Type.Literal("P06"),
  Type.Literal("P07"),
  Type.Literal("P08"),
  Type.Literal("P09"),
  Type.Literal("P10"),
  Type.Literal("P11"),
  Type.Literal("P12"),
  Type.Literal("P13"),
  Type.Literal("P14"),
]);

export const ExploreScenarioId = Type.Union([
  Type.Literal("pulse"),
  Type.Literal("audience"),
  Type.Literal("topics"),
  Type.Literal("voice"),
  Type.Literal("commercial"),
]);

export const ExploreMetricState = Type.Union([
  Type.Literal("ready"),
  Type.Literal("exploratory"),
  Type.Literal("insufficient_data"),
  Type.Literal("unsupported_source"),
  Type.Literal("missing_fields"),
  Type.Literal("unavailable_dependency"),
  Type.Literal("running"),
  Type.Literal("failed"),
]);

// Presets include the shared time series and quality checks. P10 computes
// purchase signals used by P11/P12. A missing preset retains full analysis.
export const ExploreFocus = Type.Union([Type.Literal('price'), Type.Literal('feedback'), Type.Literal('events')]);
export type ExploreFocus = Static<typeof ExploreFocus>;
export function explorePanels(focus?: ExploreFocus): ExplorePanelId[] | undefined {
  switch (focus) {
    case 'price': return ['P01','P02','P10','P12'];
    case 'feedback': return ['P01','P02','P09','P10','P11','P13','P14'];
    case 'events': return ['P01','P02','P07','P08'];
  }
}

export const ExploreAnalyzeRequest = Type.Object(
  {
    runId: Type.Optional(Type.String({ minLength: 4, maxLength: 80, pattern: "^[a-zA-Z0-9_-]+$" })),
    query: Type.String({ maxLength: 256 }),
    purpose: Type.Optional(Type.String({ maxLength: 600 })),
    retrievalWidth: Type.Optional(Type.Union([Type.Literal("exact"), Type.Literal("balanced"), Type.Literal("broad")])),
    useModelTerms: Type.Optional(Type.Boolean()),
    retrievalPlan: Type.Optional(ResearchRetrievalPlan),
    supplementalMaterial: Type.Optional(ResearchSupplementalMaterial),
    sourceMode: ExploreSourceMode,
    projectId: Type.Optional(Id),
    archiveRefId: Type.Optional(Id),
    documentIds: Type.Optional(Type.Array(Id, { minItems:1, maxItems: 4200, uniqueItems:true })),
    batchIds: Type.Optional(Type.Array(Id, { maxItems: 100 })),
    sourceIds: Type.Optional(Type.Array(Id, { maxItems: 100 })),
    cutoff: Type.Optional(Type.String({ format: "date-time" })),
    platforms: Type.Optional(Type.Array(Platform, { maxItems: 6 })),
    subreddits: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 64 }), { maxItems: 32 })),
    from: Type.Optional(Type.Union([Type.String({ maxLength: 35 }), Type.Null()])),
    to: Type.Optional(Type.Union([Type.String({ maxLength: 35 }), Type.Null()])),
    groupBy: Type.Optional(ExploreGroupBy),
    profile: Type.Optional(ExploreProfile),
    analysisFocus: Type.Optional(ExploreFocus),
    selectedMeaning: Type.Optional(Type.Object({
      id: Type.String({ minLength: 1, maxLength: 64 }),
      label: Type.String({ minLength: 1, maxLength: 120 }),
      includeTerms: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 80 }), { maxItems: 16 })),
      excludeTerms: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 80 }), { maxItems: 16 })),
    }, strict)),
    refresh: Type.Optional(Type.Boolean()),
    accelMode: Type.Optional(ExploreAccelMode),
    useV2Sentiment: Type.Optional(Type.Boolean()),
    includeComments: Type.Optional(Type.Boolean()),
    limit: Type.Optional(Type.Integer({ minimum: 25, maximum: 15000 })),
  },
  strict,
);

export const ExploreMetricResult = Type.Object({
  schema_version: Type.String(),
  metric_id: Type.String(),
  requested_metric: Type.Optional(Type.String()),
  title: Type.String(),
  state: ExploreMetricState,
  reason: Type.String(),
  unit: Type.String(),
  method: Type.String(),
  study_id: Type.String(),
  data_version: Type.String(),
  selected_documents: Type.Integer({ minimum: 0 }),
  sample_unit: Type.Optional(Type.String()),
  elapsed_seconds: Type.Number(),
  data: Type.Record(Type.String(), Type.Unknown()),
});

export const ExplorePanelResult = Type.Object({
  schema_version: Type.String(),
  panel_id: ExplorePanelId,
  scenario: ExploreScenarioId,
  title: Type.String(),
  chart: Type.String(),
  study_id: Type.String(),
  metrics: Type.Array(ExploreMetricResult),
});

export const ExploreSourceProfile = Type.Object({
  sourceMode: ExploreSourceMode,
  sourceLabel: Type.String(),
  engine: Type.Union([
    Type.Literal("duckdb_potion_worker"),
    Type.Literal("python_potion_worker"),
    Type.Literal("pg_builtin_fast"),
    Type.Literal("atlas"),
  ]),
  engineLabel: Type.String(),
  potionModelReady: Type.Boolean(),
  rawDocuments: Type.Integer({ minimum: 0 }),
  analyzedDocuments: Type.Integer({ minimum: 0 }),
  sampleUnit: Type.Optional(Type.Union([Type.Literal("document"), Type.Literal("article_event")])),
  isSampled: Type.Boolean(),
  sampleCap: Type.Integer({ minimum: 0 }),
  timeRange: Type.Object({
    from: Type.Union([Type.String(), Type.Null()]),
    to: Type.Union([Type.String(), Type.Null()]),
    activeDays: Type.Integer({ minimum: 0 }),
  }),
  platformBreakdown: Type.Array(
    Type.Object({
      platform: Type.String(),
      documents: Type.Integer({ minimum: 0 }),
      sharePct: Type.Number(),
    }),
  ),
  impactNotes: Type.Array(Type.String()),
  coverage: Type.Optional(Type.Object({
    cutoff: Type.String(),
    archive: Type.Union([Type.Literal("used"), Type.Literal("unavailable"), Type.Literal("forbidden"), Type.Literal("out_of_window"), Type.Literal("query_unsupported")]),
    archiveMatchedPosts: Type.Union([Type.Integer({ minimum: 0 }), Type.Null()]),
    archiveRetrieved: Type.Integer({ minimum: 0 }),
    onlineRetrieved: Type.Integer({ minimum: 0 }),
    duplicateIdentities: Type.Integer({ minimum: 0 }),
    candidateCount: Type.Integer({ minimum: 0 }),
    countIsLowerBound: Type.Boolean(),
  })),
});

export const ExploreGuidedStep = Type.Object({
  id: Type.String(),
  priority: Type.Union([Type.Literal("high"), Type.Literal("medium"), Type.Literal("info")]),
  category: Type.Union([
    Type.Literal("anomaly"),
    Type.Literal("pain"),
    Type.Literal("demand"),
    Type.Literal("price"),
    Type.Literal("lexical"),
    Type.Literal("topic"),
    Type.Literal("source"),
  ]),
  title: Type.String(),
  description: Type.String(),
  actionLabel: Type.String(),
  targetScenario: Type.Optional(ExploreScenarioId),
  targetPanelId: Type.Optional(ExplorePanelId),
  suggestedQuery: Type.Optional(Type.String()),
  suggestedSourceMode: Type.Optional(ExploreSourceMode),
  evidenceRefId: Type.Optional(Type.String()),
});

export const ExploreStudyResult = Type.Object({
  studyId: Type.String(),
  dataVersion: Type.String(),
  query: Type.String(),
  generatedAt: Type.String(),
  elapsedMs: Type.Integer({ minimum: 0 }),
  sourceProfile: ExploreSourceProfile,
  panels: Type.Array(ExplorePanelResult),
  guidedNextSteps: Type.Array(ExploreGuidedStep),
  retrieval: Type.Optional(Type.Object({
    purpose: Type.Optional(Type.String()),
    archiveQuery: Type.Optional(Type.String()),
    onlineTerms: Type.Array(Type.String()),
    coreTerms: Type.Array(Type.String()),
    relatedTerms: Type.Optional(Type.Array(Type.String())),
    trialTerms: Type.Optional(Type.Array(ExploreTrialTerm)),
    warnings: Type.Array(Type.String()),
    method: Type.String(),
    model: Type.Optional(Type.String()),
    passes: Type.Optional(Type.Array(Type.Object({
      source: Type.Union([Type.Literal("pg"), Type.Literal("r4")]),
      terms: Type.Array(Type.String()),
      read: Type.Integer({ minimum: 0 }),
      added: Type.Integer({ minimum: 0 }),
    }))),
  })),
  semanticContext: Type.Optional(Type.Object({
    consumer: Type.Optional(ConsumerReviewSchema),
    coreAliases: Type.Optional(Type.Array(Type.String())),
    state: Type.Union([Type.Literal("sampled_embedding"), Type.Literal("lexical_only"), Type.Literal("insufficient_anchors")]),
    scoredCandidates: Type.Integer({ minimum: 0 }),
    backgroundCandidates: Type.Integer({ minimum: 0 }),
    unscoredCandidates: Type.Integer({ minimum: 0 }),
    relatedCandidates: Type.Optional(Type.Integer({ minimum: 0 })),
    relatedEvidence: Type.Optional(Type.Object({ id: Type.String(), member_count: Type.Integer({ minimum: 0 }) })),
    roles: Type.Optional(Type.Record(Type.String(), Type.Object({ id: Type.String(), member_count: Type.Integer({ minimum: 0 }) }))),
    opportunityDocuments: Type.Optional(Type.Integer({ minimum: 0 })),
    opportunityMetrics: Type.Optional(Type.Array(ExploreMetricResult)),
  })),
});

export const ExploreAnalyzeResponse = Type.Object({
  ...ExploreStudyResult.properties,
  sourceOverlap: Type.Optional(Type.Array(Type.Object({
    method: Type.Literal("cross_source_v1"),
    members: Type.Array(Type.Object({
      studyId: Type.String(), evidenceId: Type.String(),
      total: Type.Integer({ minimum: 1 }), checked: Type.Integer({ minimum: 0 }),
      threads: Type.Integer({ minimum: 0 }),
    }), { minItems: 2, maxItems: 3 }),
    complete: Type.Boolean(),
    exact: Type.Integer({ minimum: 0 }), near: Type.Integer({ minimum: 0 }), linked: Type.Integer({ minimum: 0 }),
  }), { maxItems: 3 })),
  platformStudies: Type.Optional(Type.Array(Type.Object({
    platform: Type.Union([Type.Literal("web"), Type.Literal("reddit"), Type.Literal("x")]),
    study: Type.Union([ExploreStudyResult, Type.Null()]),
    reason: Type.Optional(Type.String()),
  }))),
  meaningMatrix: Type.Optional(Type.Object({
    selectedMeaningId: Type.Optional(Type.String()),
    selectedMeaningLabel: Type.Optional(Type.String()),
    sampledCount: Type.Optional(Type.Integer({ minimum: 0 })),
    rows: Type.Array(Type.Object({
      id: Type.String(),
      label: Type.String(),
      total: Type.Integer({ minimum: 0 }),
      byPlatform: Type.Object({
        web: Type.Integer({ minimum: 0 }),
        reddit: Type.Integer({ minimum: 0 }),
        x: Type.Integer({ minimum: 0 }),
      }),
      topTerms: Type.Array(Type.String()),
      excludeTerms: Type.Optional(Type.Array(Type.String())),
    })),
  })),
});

export const ExploreEvidenceRequest = Type.Object(
  {
    studyId: Type.String({ minLength: 1, maxLength: 128 }),
    evidenceId: Type.String({ minLength: 1, maxLength: 128 }),
    intersectEvidenceIds: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 128 }), { maxItems: 8, uniqueItems: true })),
    offset: Type.Optional(Type.Integer({ minimum: 0, maximum: 50000 })),
    limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
  },
  strict,
);

export const ExploreEvidenceItem = Type.Object({
  source_id: Type.String(),
  source_type: Type.String(),
  dataset_id: Type.String(),
  document_id: Type.String(),
  source_document_id: Type.Optional(Type.String()),
  thread_id: Type.Optional(Type.String()),
  author_key: Type.Optional(Type.String()),
  group: Type.Optional(Type.String()),
  kind: Type.Optional(Type.String()),
  created_utc: Type.Union([Type.Integer(), Type.Null()]),
  day: Type.Optional(Type.Union([Type.String(), Type.Null()])),
  title: Type.Optional(Type.String()),
  url: Type.Optional(Type.String()),
  text: Type.String(),
  focus: Type.Optional(Type.String()),
  engagement_channels: Type.Optional(Type.Record(Type.String(), Type.Number())),
  claim: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
});

export const ExploreEvidenceResponse = Type.Object({
  id: Type.String(),
  state: Type.String(),
  total: Type.Integer({ minimum: 0 }),
  offset: Type.Integer({ minimum: 0 }),
  has_more: Type.Boolean(),
  predicate: Type.Record(Type.String(), Type.Unknown()),
  items: Type.Array(ExploreEvidenceItem),
  reason: Type.Optional(Type.String()),
  selection: Type.Optional(Type.String()),
  positions: Type.Optional(Type.Array(Type.Integer({ minimum: 0 }))),
});

export const ExploreEvidenceSummaryRequest = Type.Object({
  studyId: ExploreEvidenceRequest.properties.studyId,
  evidenceId: ExploreEvidenceRequest.properties.evidenceId,
  intersectEvidenceIds: ExploreEvidenceRequest.properties.intersectEvidenceIds,
  language: Type.Union([Type.Literal("zh"), Type.Literal("en")]),
}, strict);

export const ExploreEvidenceSummaryResponse = Type.Object({
  state: Type.Union([Type.Literal("ready"), Type.Literal("unavailable"), Type.Literal("empty")]),
  sampled: Type.Integer({ minimum: 0, maximum: 24 }),
  total: Type.Optional(Type.Integer({ minimum: 0 })),
  selection: Type.Optional(Type.String()),
  sources: Type.Optional(Type.Array(Type.Object({ number: Type.Integer({ minimum: 1 }), item: ExploreEvidenceItem }), { maxItems: 24 })),
  points: Type.Array(Type.Object({
    kind: Type.Union([Type.Literal("view"), Type.Literal("difference"), Type.Literal("workaround")]),
    text: Type.String({ maxLength: 300 }),
    sources: Type.Array(Type.Integer({ minimum: 1, maximum: 50000 }), { minItems: 1, maxItems: 6 }),
  }), { maxItems: 6 }),
});
export type ExploreEvidenceSummaryResponse = Static<typeof ExploreEvidenceSummaryResponse>;

export const ExploreResearchSummaryRequest = Type.Object({
  studyId: ExploreEvidenceRequest.properties.studyId,
  panelIds: Type.Optional(Type.Array(ExplorePanelId, { minItems: 1, maxItems: 14, uniqueItems: true })),
  language: Type.Union([Type.Literal("zh"), Type.Literal("en")]),
}, strict);

export interface ExploreSummaryContext {
  consumerTask?: string;
  studyId: string;
  dataVersion: string;
  platform: string;
  from: string | null;
  to: string | null;
  selected?: Record<string, unknown>;
  metrics: Array<{ id: string; title: string; state: string; method: string; unit: string; sample: number; data: unknown }>;
}

export const ExploreCapabilitiesResponse = Type.Object({
  archiveAvailable: Type.Boolean(),
  archiveState: Type.String(),
  archiveMonths: Type.Array(Type.String()),
  poolCoverage: Type.Optional(Type.Array(Type.Object({
    platform: Type.String(), onlineDocuments: Type.Integer({ minimum: 0 }),
    earliest: Type.Union([Type.String(), Type.Null()]), latest: Type.Union([Type.String(), Type.Null()]),
  }))),
  pythonWorkerReady: Type.Boolean(),
  potionModelReady: Type.Boolean(),
  balancedReady: Type.Optional(Type.Boolean()),
  v2Runtime: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
  liveContentCounts: Type.Object({
    total: Type.Integer({ minimum: 0 }),
    infoStream: Type.Integer({ minimum: 0 }),
    reddit: Type.Integer({ minimum: 0 }),
    x: Type.Integer({ minimum: 0 }),
    bluesky: Type.Integer({ minimum: 0 }),
  }),
  scenarios: Type.Array(
    Type.Object({
      id: ExploreScenarioId,
      title: Type.String(),
      description: Type.String(),
      panels: Type.Array(ExplorePanelId),
    }),
  ),
});

export const ExploreProgressParams = Type.Object({
  runId: Type.String({ minLength: 4, maxLength: 80, pattern: "^[a-zA-Z0-9_-]+$" }),
});

const progressFields = {
  timing: Type.Optional(Type.Object({
    onlineMs: Type.Optional(Type.Integer({minimum:0})),
    workerMs: Type.Optional(Type.Integer({minimum:0})),
    busyWaitMs: Type.Optional(Type.Integer({minimum:0})),
    builtinMs: Type.Optional(Type.Integer({minimum:0})),
    saveMs: Type.Optional(Type.Integer({minimum:0})),
  })),
  activity: Type.Optional(Type.String()),
  archiveCandidates: Type.Optional(Type.Integer({ minimum: 0 })),
  archiveMatches: Type.Optional(Type.Integer({ minimum: 0 })),
  selectedPosts: Type.Optional(Type.Integer({ minimum: 0 })),
  cached: Type.Optional(Type.Boolean()),
  stage: Type.String(),
  stageLabel: Type.String(),
  percent: Type.Integer({ minimum: 0, maximum: 100 }),
  completedPanels: Type.Array(Type.String()),
  totalPanels: Type.Integer({ minimum: 1 }),
  currentPanel: Type.Union([Type.String(), Type.Null()]),
  rawDocuments: Type.Union([Type.Integer({ minimum: 0 }), Type.Null()]),
  analyzedDocuments: Type.Union([Type.Integer({ minimum: 0 }), Type.Null()]),
  elapsedMs: Type.Integer({ minimum: 0 }),
};
const SourceProgress = Type.Object({
  platform: Type.Union([Type.Literal("web"), Type.Literal("reddit"), Type.Literal("x")]),
  ...progressFields,
});
export type ExploreSourceProgress = Static<typeof SourceProgress>;
export const ExploreProgressResponse = Type.Object({
  runId: Type.String(),
  tracked: Type.Optional(Type.Boolean()),
  studyId: Type.Optional(Type.String()),
  ...progressFields,
  sources: Type.Optional(Type.Array(SourceProgress, { maxItems: 3 })),
});

export const SavedResearchQuery = Type.Object({
  kind: Type.Literal("research"),
  query: Type.String({ maxLength: 300 }),
  purpose: Type.String({ maxLength: 600 }),
  platforms: Type.Array(Type.Union([Type.Literal("web"), Type.Literal("reddit"), Type.Literal("x")]), { minItems: 1, maxItems: 3, uniqueItems: true }),
  fromDate: Type.String({ pattern: "^(?:[0-9]{4}-[0-9]{2}-[0-9]{2})?$" }),
  toDate: Type.String({ pattern: "^(?:[0-9]{4}-[0-9]{2}-[0-9]{2})?$" }),
  profile: Type.Union([Type.Literal("fast"), Type.Literal("deep")]),
  request: Type.Optional(Type.Omit(ExploreAnalyzeRequest, ['runId', 'cutoff'])),
  timeWindow: Type.Optional(Type.Union([
    Type.Object({ mode: Type.Literal('fixed') }, strict),
    Type.Object({ mode: Type.Literal('relative'), days: Type.Integer({ minimum: 1, maximum: 3650 }) }, strict),
  ])),
}, { additionalProperties: false });
export type SavedResearchQuery = Static<typeof SavedResearchQuery>;

/** Inclusive UTC dates for the UI. The API receives the next midnight as its exclusive end. */
export function recentResearchWindow(days: number, now = new Date()) {
  const toDate = now.toISOString().slice(0, 10);
  const fromDate = new Date(Date.parse(`${toDate}T00:00:00Z`) - (days - 1) * 86_400_000).toISOString().slice(0, 10);
  return { fromDate, toDate };
}

export function resolveSavedResearchWindow(query: SavedResearchQuery, now = new Date()) {
  if (query.timeWindow?.mode !== 'relative') return { fromDate: query.fromDate, toDate: query.toDate };
  return recentResearchWindow(query.timeWindow.days, now);
}

export type ExploreSourceMode = Static<typeof ExploreSourceMode>;
export type ExploreGroupBy = Static<typeof ExploreGroupBy>;
export type ExploreProfile = Static<typeof ExploreProfile>;
export type ExplorePanelId = Static<typeof ExplorePanelId>;
export type ExploreScenarioId = Static<typeof ExploreScenarioId>;
export type ExploreMetricState = Static<typeof ExploreMetricState>;
export type ExploreAnalyzeRequest = Static<typeof ExploreAnalyzeRequest>;
export type ExploreMetricResult = Static<typeof ExploreMetricResult>;
export type ExplorePanelResult = Static<typeof ExplorePanelResult>;
export type ExploreSourceProfile = Static<typeof ExploreSourceProfile>;
export type ExploreGuidedStep = Static<typeof ExploreGuidedStep>;
export type ExploreAnalyzeResponse = Static<typeof ExploreAnalyzeResponse>;
export type ExploreEvidenceRequest = Static<typeof ExploreEvidenceRequest>;
export type ExploreEvidenceItem = Static<typeof ExploreEvidenceItem>;
export type ExploreEvidenceResponse = Static<typeof ExploreEvidenceResponse>;
export type ExploreCapabilitiesResponse = Static<typeof ExploreCapabilitiesResponse>;
export type ExploreProgressResponse = Static<typeof ExploreProgressResponse>;
