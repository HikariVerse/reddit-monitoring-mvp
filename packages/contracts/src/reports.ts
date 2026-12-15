import { Type, type Static } from "@sinclair/typebox";
import { AiEventsQuery } from "./ai-catalog";
import { Id, Platform } from "./common";
import { StoryQuery } from "./content-stories";
import { FeedMode } from "./feed";
import { ResearchRetrievalPlan, ResearchSupplementalMaterial } from './retrieval';
import { ExploreGroupBy, ExploreFocus } from './explore';
import { SelectedReportScope } from './report-selection';

const strict = { additionalProperties: false };

export const ScheduledAiFilters = Type.Pick(AiEventsQuery, ["vendor","eventStatus","eventType","precision"],strict);
export type ScheduledAiFilters = Static<typeof ScheduledAiFilters>;

export const FeedSelection = Type.Object({
  ...Type.Omit(StoryQuery, ["date","view","sourceGroup","offset","limit"]).properties,
  cards: Type.Optional(Type.Object({
    kind: Type.Union([Type.Literal("stream"),Type.Literal("hot-v2")]),
    mode: Type.Optional(FeedMode),
    window: Type.Optional(Type.Union([Type.Literal("6h"),Type.Literal("24h"),Type.Literal("48h"),Type.Literal("7d")])),
    includeNews: Type.Optional(Type.Boolean()),
    ids: Type.Array(Id,{minItems:1,maxItems:60,uniqueItems:true}),
  },strict)),
},strict);
export type ReportFeedSelection = Static<typeof FeedSelection>;

// Only repeatable filters may cross from a reading session to a recurring plan.
// A topic cluster ID, a ranked page or a chart bucket belongs to one snapshot.
const sourceRef = Type.Optional(Type.String({pattern:"^[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$"}));
export const ScheduleFeedSelection = Type.Object({
  ...Type.Omit(FeedSelection, ["cards","asOf","topicId","bucketFrom","bucketTo","sourceId","insightSourceId"]).properties,
  sourceId: sourceRef,
  insightSourceId: sourceRef,
},strict);

export interface ReportWindow {
  from: string | null;
  to: string | null;
}

/** A measurement's actual population, independently of any excerpts shipped offline. */
export interface ReportEvidencePopulation {
  snapshotOnly?: boolean;
  studyId: string;
  evidenceId: string;
  label: string;
  total: number;
  savedEvidenceIds: string[];
}

export interface ReportSourceCheck {
  text:string;
  expected?:number;
  proofs:{summary:string; evidenceId:string; ids:string[]; total?:number}[];
}

export interface ReportEvidenceUse {
  moduleId: string;
  evidenceId: string;
  reason: string;
  label?: string;
  passage?: string;
  start?: number;
  end?: number;
  space?: 'focus' | 'normalized';
}

export interface ReportObservation {
  zh: string;
  en: string;
  labelEn: string;
  checkZh?: string;
  checkEn?: string;
}

export interface ReportSectionScope {
  state?: string;
  method?: string;
  engineLabel?: string;
  sampleUnit?: string;
  target?: string;
  scopeId: string;
  sourceLabel: string;
  stateMessage: string;
  sampleCount: number;
  denominatorLabel: string;
  metricIds: string[];
  chartIds: string[];
  evidenceIds: string[];
}

export interface ResearchPlatformAvailability {
  platform: "web" | "reddit" | "x";
  state: "ready" | "qualitative" | "recent_gap" | "empty" | "uncertain";
  onlineMatches: number | null;
  archiveThreads: number | null;
  latest: string | null;
  recentOnlineMatches: number | null;
  activeOnlineDays: number | null;
  datedMatches?: Array<{day:string;count:number}>;
  note: string;
  suggestedSearches: Array<{ role: "core" | "related"; query: string }>;
}

export function summarizeReportScopes(scopes: ReadonlyArray<{
  sourceLabel: string; analyzedCount: number; analyzedUnit: string; range: ReportWindow;
}>) {
  const starts = scopes.flatMap(({ range }) => range.from ? [range.from] : []).sort();
  const ends = scopes.flatMap(({ range }) => range.to ? [range.to] : []).sort();
  return {
    // Multiple scopes may overlap or use unlike units (events, posts, mentions).
    // Their union is unknown without membership; never present their sum as a sample.
    analyzedCount: scopes.length > 1 ? null : scopes[0]?.analyzedCount ?? 0,
    scopeCount: scopes.length,
    sourceLabel: [...new Set(scopes.map((scope) => scope.sourceLabel))].join(" / "),
    composition: scopes.map((scope) => `${scope.sourceLabel} ${scope.analyzedCount.toLocaleString()} ${scope.analyzedUnit}`).join(" / "),
    range: { from: starts[0] ?? null, to: ends.at(-1) ?? null },
  };
}

export function formatReportWindow(window: ReportWindow) {
  const display = (bound: string | null) => bound?.replace("T", " ").replace(/(?:\.\d+)?Z$/, " UTC") ?? "不限";
  return `${display(window.from)} 至 ${display(window.to)}`;
}

export const ReportTemplate = Type.Union([
  Type.Literal("industry"),
  Type.Literal("commerce"),
  Type.Literal("social"),
  Type.Literal("custom"),
]);

export const ResearchMode = Type.Union([
  Type.Literal("comprehensive"),
  Type.Literal("recent"),
  Type.Literal("continuous"),
]);

export const ReportRunState = Type.Union([
  Type.Literal("draft"),
  Type.Literal("discovering"),
  Type.Literal("review"),
  Type.Literal("preparing"),
  Type.Literal("collecting"),
  Type.Literal("analyzing"),
  Type.Literal("writing"),
  Type.Literal("ready"),
  Type.Literal("pure_data_ready"),
  Type.Literal("needs_action"),
  Type.Literal("failed"),
  Type.Literal("cancel_requested"),
  Type.Literal("canceled"),
]);

export const ReportScheduleCadence = Type.Union([
  Type.Literal("daily"),
  Type.Literal("weekly"),
  Type.Literal("monthly"),
  Type.Literal("custom_interval"),
]);

export const ResourceDiscoverRequest = Type.Object(
  {
    topic: Type.String({ maxLength: 300 }),
    useModelTerms: Type.Optional(Type.Boolean()),
    retrievalPlan: Type.Optional(ResearchRetrievalPlan),
    retrievalWidth: Type.Optional(Type.Union([Type.Literal("exact"), Type.Literal("balanced"), Type.Literal("broad")])),
    question: Type.Optional(Type.String({ maxLength: 600 })),
    template: Type.Optional(ReportTemplate),
    mode: Type.Optional(ResearchMode),
    aliases: Type.Optional(Type.Array(Type.String({ maxLength: 100 }), { maxItems: 16 })),
    englishQuery: Type.Optional(Type.String({ maxLength: 256 })),
    from: Type.Optional(Type.Union([Type.String({ maxLength: 35 }), Type.Null()])),
    to: Type.Optional(Type.Union([Type.String({ maxLength: 35 }), Type.Null()])),
    platforms: Type.Optional(Type.Array(Platform, { maxItems: 6 })),
    subreddits: Type.Optional(Type.Array(Type.String({ maxLength: 64 }), { maxItems: 32 })),
    languages: Type.Optional(Type.Array(Type.String({ maxLength: 16 }), { maxItems: 8 })),
    feedSelection: Type.Optional(FeedSelection),
    storyView: Type.Optional(Type.Union([Type.Literal("latest"), Type.Literal("hot"), Type.Literal("digest")])),
    storyDate: Type.Optional(Type.Union([Type.String({ maxLength: 16 }), Type.Null()])),
    sourceGroup: Type.Optional(Type.String({ maxLength: 64 })),
    projectId: Type.Optional(Id),
    archiveRefId: Type.Optional(Id),
    sourceIds: Type.Optional(Type.Array(Id, { maxItems: 100 })),
    batchIds: Type.Optional(Type.Array(Id, { maxItems: 100 })),
    verifyArchivePhrase: Type.Optional(Type.Boolean()),
    includeCommentsCount: Type.Optional(Type.Boolean()),
    includeSamples: Type.Optional(Type.Boolean()),
  },
  strict,
);

export const ReportDraftUpsertInput = Type.Object(
  {
    id: Type.Optional(Id),
    revision: Type.Optional(Type.Integer({ minimum: 1 })),
    template: ReportTemplate,
    title: Type.Optional(Type.String({ maxLength: 200 })),
    input: Type.Record(Type.String(), Type.Unknown()),
    discovery: Type.Optional(Type.Union([Type.Record(Type.String(), Type.Unknown()), Type.Null()])),
    plan: Type.Optional(Type.Union([Type.Record(Type.String(), Type.Unknown()), Type.Null()])),
    sections: Type.Optional(Type.Array(Type.String({ maxLength: 64 }), { maxItems: 32 })),
    projectId: Type.Optional(Type.Union([Id, Type.Null()])),
  },
  strict,
);

export const ReportCollectionAction = Type.Object({
  enabled: Type.Boolean(), confirmed: Type.Boolean(), platform: Platform,
  targetType: Type.Union([Type.Literal('keyword'), Type.Literal('community'), Type.Literal('account')]),
  targetValue: Type.String({ minLength: 1, maxLength: 200 }),
  limit: Type.Integer({ minimum: 10, maximum: 5000 }),
  lookbackDays: Type.Optional(Type.Integer({ minimum: 1, maximum: 365 })),
  includeComments: Type.Optional(Type.Boolean()),
}, strict);
export const ReportCollectionPlanItem = Type.Object({
  id: Type.String({ minLength: 1, maxLength: 40, pattern: '^[a-zA-Z0-9_-]+$' }),
  role: Type.Union([Type.Literal('core'), Type.Literal('related')]),
  action: ReportCollectionAction,
}, strict);
export type ReportCollectionPlanItem = Static<typeof ReportCollectionPlanItem>;

export const ReportRunCreateInput = Type.Object(
  {
    draftRevision: Type.Optional(Type.Integer({ minimum: 1 })),
    aiFilters: Type.Optional(ScheduledAiFilters),
    expectedFeedVersion: Type.Optional(Type.String({ maxLength: 128 })),
    draftId: Type.Optional(Id),
    idempotencyKey: Type.Optional(Type.String({ minLength: 4, maxLength: 120 })),
    template: ReportTemplate,
    title: Type.String({ minLength: 1, maxLength: 200 }),
    topic: Type.String({ maxLength: 300 }),
    retrievalPlan: Type.Optional(ResearchRetrievalPlan),
    supplementalMaterial: Type.Optional(ResearchSupplementalMaterial),
    question: Type.Optional(Type.String({ maxLength: 600 })),
    focus: Type.Optional(Type.String({ maxLength: 600 })),
    language: Type.Optional(Type.Union([Type.Literal("zh"), Type.Literal("en")])),
    detailLevel: Type.Optional(Type.Union([Type.Literal("full"), Type.Literal("compact")])),
    mode: Type.Optional(ResearchMode),
    tracking: Type.Optional(Type.Object({
      confirmed: Type.Literal(true),
      cadence: Type.Union([Type.Literal("daily"), Type.Literal("weekly")]),
    }, strict)),
    projectId: Type.Optional(Type.Union([Id, Type.Null()])),
    reuseStudyId: Type.Optional(Type.String({ maxLength: 128 })),
    delivery: Type.Optional(Type.Union([Type.Literal("decision"),Type.Literal("results"),Type.Literal("standard")])),
    selectedScope: Type.Optional(SelectedReportScope),
    primarySource: Type.Union([
      Type.Literal("platforms"),
      Type.Literal("stories"),
      Type.Literal("archive"),
      Type.Literal("reddit_pool"),
      Type.Literal("pg_content"),
      Type.Literal("project"),
      Type.Literal("monitor"),
      Type.Literal("explore_study"),
    ]),
    englishQuery: Type.Optional(Type.String({ maxLength: 256 })),
    subreddits: Type.Optional(Type.Array(Type.String({ maxLength: 64 }), { maxItems: 32 })),
    from: Type.Optional(Type.Union([Type.String({ maxLength: 35 }), Type.Null()])),
    to: Type.Optional(Type.Union([Type.String({ maxLength: 35 }), Type.Null()])),
    platforms: Type.Optional(Type.Array(Platform, { maxItems: 6 })),
    sourceGroup: Type.Optional(Type.String({ maxLength: 64 })),
    feedSelection: Type.Optional(FeedSelection),
    storyView: Type.Optional(Type.Union([Type.Literal("latest"), Type.Literal("hot"), Type.Literal("digest")])),
    storyDate: Type.Optional(Type.Union([Type.String({ maxLength: 16 }), Type.Null()])),
    batchIds: Type.Optional(Type.Array(Id, { maxItems: 100 })),
    sourceIds: Type.Optional(Type.Array(Id, { maxItems: 100 })),
    archiveRefId: Type.Optional(Type.Union([Id, Type.Null()])),
    monitorId: Type.Optional(Type.Union([Id, Type.Null()])),
    sampleLimit: Type.Optional(Type.Integer({ minimum: 25, maximum: 10000 })),
    profile: Type.Optional(Type.Union([Type.Literal("fast"), Type.Literal("balanced"), Type.Literal("deep")])),
    groupBy: Type.Optional(ExploreGroupBy),
    analysisFocus: Type.Optional(ExploreFocus),
    useV2Sentiment: Type.Optional(Type.Boolean()),
    retrievalWidth: Type.Optional(Type.Union([Type.Literal("exact"), Type.Literal("balanced"), Type.Literal("broad")])),
    useModelTerms: Type.Optional(Type.Boolean()),
    accelMode: Type.Optional(Type.Union([Type.Literal("off"), Type.Literal("auto"), Type.Literal("prefer_gpu")])),
    includeComments: Type.Optional(Type.Boolean()),
    sections: Type.Optional(Type.Array(Type.String({ maxLength: 64 }), { maxItems: 32 })),
    collectionAction: Type.Optional(ReportCollectionAction),
    collectionActions: Type.Optional(Type.Array(ReportCollectionPlanItem, { maxItems: 6 })),
    skipLlm: Type.Optional(Type.Boolean()),
  },
  strict,
);

export const ReportRunActionInput = Type.Object(
  {
    action: Type.Union([
      Type.Literal("cancel"),
      Type.Literal("retry_writing"),
      Type.Literal("retry_analysis"),
      Type.Literal("deliver_pure_data"),
      Type.Literal("continue_with_partial"),
      Type.Literal("regenerate_section"),
    ]),
    sectionId: Type.Optional(Type.String({ maxLength: 64 })),
    focusOverride: Type.Optional(Type.String({ maxLength: 600 })),
    acknowledgeUnknownUsage: Type.Optional(Type.Boolean()),
  },
  strict,
);

export const ReportListQuery = Type.Object(
  {
    template: Type.Optional(ReportTemplate),
    projectId: Type.Optional(Id),
    mode: Type.Optional(Type.Union([Type.Literal('pure_data'),Type.Literal('partial_llm'),Type.Literal('llm_verified')])),
    origin: Type.Optional(Type.Union([Type.Literal('scheduled'),Type.Literal('manual')])),
    before: Type.Optional(Id),
    after: Type.Optional(Id),
    search: Type.Optional(Type.String({ maxLength: 120 })),
    limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
  },
  strict,
);

export const ReportScheduleCreateInput = Type.Object(
  {
    name: Type.String({ minLength: 1, maxLength: 160 }),
    template: ReportTemplate,
    projectId: Type.Optional(Type.Union([Id, Type.Null()])),
    monitorId: Type.Optional(Type.Union([Id, Type.Null()])),
    cadence: ReportScheduleCadence,
    intervalMinutes: Type.Optional(Type.Integer({ minimum: 1, maximum: 43200 })),
    timezone: Type.Optional(Type.String({ maxLength: 64 })),
    windowHours: Type.Optional(Type.Integer({ minimum: 1, maximum: 8760 })),
    enabled: Type.Optional(Type.Boolean()),
    config: Type.Record(Type.String(), Type.Unknown()),
    maxDailyTokens: Type.Optional(Type.Integer({ minimum: 1000, maximum: 2000000 })),
  },
  strict,
);

export const ReportSchedulePatchInput = Type.Object(
  {
    ifRevision: Type.Optional(Type.String({pattern:"^[0-9]{1,19}$"})),
    name: Type.Optional(Type.String({ minLength: 1, maxLength: 160 })),
    cadence: Type.Optional(ReportScheduleCadence),
    intervalMinutes: Type.Optional(Type.Union([Type.Integer({ minimum: 1, maximum: 43200 }), Type.Null()])),
    timezone: Type.Optional(Type.String({ maxLength: 64 })),
    windowHours: Type.Optional(Type.Integer({ minimum: 1, maximum: 8760 })),
    enabled: Type.Optional(Type.Boolean()),
    config: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
    maxDailyTokens: Type.Optional(Type.Integer({ minimum: 1000, maximum: 2000000 })),
  },
  strict,
);

export type ReportTemplateType = Static<typeof ReportTemplate>;
export type ResearchModeType = Static<typeof ResearchMode>;
export type ReportRunStateType = Static<typeof ReportRunState>;
export type ResourceDiscoverRequestType = Static<typeof ResourceDiscoverRequest>;
export type ReportDraftUpsertInputType = Static<typeof ReportDraftUpsertInput>;
export type ReportRunCreateInputType = Static<typeof ReportRunCreateInput>;
export type ReportRunActionInputType = Static<typeof ReportRunActionInput>;
export type ReportScheduleCreateInputType = Static<typeof ReportScheduleCreateInput>;
export type ReportSchedulePatchInputType = Static<typeof ReportSchedulePatchInput>;
