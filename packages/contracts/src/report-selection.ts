import {Type,type Static} from '@sinclair/typebox';
import {Id} from './common';
import {QuickSearchRequest} from './quick-search';

export const SelectedReportScope=Type.Object({
  request:QuickSearchRequest,
  subject:Type.String({minLength:1,maxLength:64}),
  term:Type.Optional(Type.String({minLength:1,maxLength:200})),
  leadId:Type.Optional(Type.String({pattern:'^[a-f0-9]{24}$'})),
  documentIds:Type.Array(Id,{minItems:1,maxItems:48,uniqueItems:true}),
},{additionalProperties:false});
export type SelectedReportScope=Static<typeof SelectedReportScope>;
