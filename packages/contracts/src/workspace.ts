import { Type, type Static } from "@sinclair/typebox";
import { Id } from "./common";
import { ExploreEvidenceRequest } from "./explore";

export const ResearchAssetInput = Type.Object({
  kind: Type.Union([Type.Literal("evidence"), Type.Literal("finding")]),
  studyId: ExploreEvidenceRequest.properties.studyId,
  evidenceId: ExploreEvidenceRequest.properties.evidenceId,
  intersectEvidenceIds: ExploreEvidenceRequest.properties.intersectEvidenceIds,
  documentId: Type.Optional(Type.String({ minLength: 1, maxLength: 512 })),
  projectId: Type.Optional(Id),
}, { additionalProperties: false });
export type ResearchAssetInput = Static<typeof ResearchAssetInput>;
export interface ResearchAsset {
  id: string;
  kind: "evidence" | "finding";
  studyId: string;
  evidenceId: string;
  intersectEvidenceIds: string[];
  documentId: string | null;
  documentOffset: number;
  projectId: string | null;
  title: string;
  excerpt: string;
  count: number;
  dataVersion: string;
  result: { title: string; unit: string; method: string; values: Record<string, unknown> } | null;
  createdAt: string;
}
