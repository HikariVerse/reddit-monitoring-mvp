import { Type, type Static } from '@sinclair/typebox';

export const ProjectChangeQuery = Type.Object({
  from: Type.String({format:'date-time'}),
  to: Type.String({format:'date-time'}),
  category: Type.Union([Type.Literal('all'),Type.Literal('published'),Type.Literal('older'),Type.Literal('undated'),Type.Literal('previous')]),
  offset: Type.Integer({minimum:0, maximum:100000}),
}, {additionalProperties:false});
export type ProjectChangeQuery = Static<typeof ProjectChangeQuery>;

export interface ProjectChanges {
  from: string;
  to: string;
  previousFrom: string;
  batchMode: boolean;
  current: number;
  previous: number;
  published: number;
  older: number;
  undated: number;
  platforms: { platform:string; current:number; previous:number }[];
  items: { id:string; label:string; platform:string; kind:string; arrived:string; published:string|null }[];
  count: number;
}

export const HistoryItemsQuery=Type.Object({
  from:Type.String({minLength:1,maxLength:128}),
  to:Type.String({minLength:1,maxLength:128}),
  group:Type.Union([Type.Literal('added'),Type.Literal('retained'),Type.Literal('absent')]),
  offset:Type.Integer({minimum:0,maximum:100000}),
},{additionalProperties:false});
export type HistoryItemsQuery=Static<typeof HistoryItemsQuery>;
export interface HistoryItems {
  count:number;
  items:{id:string;label:string;platform:string;published:string|null}[];
}

export interface ProjectHistoryItem {
  studyId: string;
  query: string;
  generatedAt: string;
  from?: string | null;
  to?: string | null;
  label: string;
  sampled: boolean;
  samePlan: boolean;
  overlap?: { added:number; retained:number; absent:number };
  scopes: { label:string; analyzed:number; sampled:boolean; unit:string }[];
}
