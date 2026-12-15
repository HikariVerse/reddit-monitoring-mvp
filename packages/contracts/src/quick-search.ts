import { Type, type Static } from "@sinclair/typebox";
import { Platform, type ContentPlatform } from "./common";

const Day = Type.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" });

export const QuickSearchRequest = Type.Object({
  query: Type.String({ minLength: 1, maxLength: 200, pattern: "^[^\\u0000-\\u001f]*$" }),
  fromDate: Type.Optional(Day),
  toDate: Type.Optional(Day),
  platforms: Type.Optional(Type.Array(Platform, { minItems: 1, maxItems: 4, uniqueItems: true })),
}, { additionalProperties: false });

export type QuickSearchRequest = Static<typeof QuickSearchRequest>;
export interface QuickDocument {
  id: string;
  title: string;
  text: string;
  sourceId: string;
  sourceLabel: string;
  platform: ContentPlatform;
  publishedAt: string | null;
  collectedAt: string;
  url: string | null;
}
export interface QuickAssociation {
  term: string;
  documentIds: string[];
}
export interface QuickLead {
  id: string;
  /** An action or constraint found in the quoted text, e.g. battery replacement. */
  topic?: string;
  title: string;
  summary: string;
  documentIds: string[];
  evidence: { documentId: string; quote: string }[];
}
export interface QuickSubject {
  leads: QuickLead[];
  id: string;
  label: string;
  documentIds: string[];
  associations: QuickAssociation[];
}
export interface MeaningChoice {
  id: string;
  label: string;
  count?: number;
  includeTerms?: string[];
  excludeTerms?: string[];
}
export interface MeaningSuggestions {
  choices: MeaningChoice[];
}

export interface QuickSearchResponse {
  query: string;
  fromDate: string | null;
  toDate: string | null;
  platforms: ContentPlatform[];
  sampleLimit: number;
  hasMore: boolean;
  documents: QuickDocument[];
  subjects: QuickSubject[];
}

export const StudySearchRequest = Type.Object({
  studyId: Type.String({ minLength: 1, maxLength: 128 }),
  fromDate: QuickSearchRequest.properties.fromDate,
  toDate: QuickSearchRequest.properties.toDate,
  platforms: QuickSearchRequest.properties.platforms,
}, { additionalProperties: false });

export type StudySearchRequest = Static<typeof StudySearchRequest>;
export interface StudyDocument extends QuickDocument {
  studyId: string;
  evidenceId: string;
  offset: number;
  itemId: string;
  documentId: string;
}
export interface StudySearchResponse extends QuickSearchResponse {
  studyId: string;
  /** Effective study population, before applying local filters. */
  analyzedCount: number;
  /** Distinct documents examined before applying local filters. */
  examinedCount: number;
  coverage: "full" | "sample" | "evidence";
  documents: StudyDocument[];
}
