import { Type as T, type Static } from '@sinclair/typebox'
const text=(n=128)=>T.String({minLength:1,maxLength:n})
const strict={additionalProperties:false}
export const operatorNames=['compare','paths','needs','opportunities','stances','timeline','network','signals','segments','audit'] as const
const op=T.Union(operatorNames.map(k=>T.Literal(k)))
export const researchIntent=T.Object({
 question:T.String({minLength:2,maxLength:600}), topic:T.Optional(text(256)),
 aliases:T.Optional(T.Array(text(80),{maxItems:8,uniqueItems:true})),
 excludeTerms:T.Optional(T.Array(text(80),{maxItems:8,uniqueItems:true})),
 maxMicroCny:T.Optional(T.Integer({minimum:100000,maximum:15000000})),
 depth:T.Union([T.Literal('quick'),T.Literal('standard'),T.Literal('deep')]),
 strategy:T.Union([T.Literal('fresh'),T.Literal('reuse'),T.Literal('extend')]),
 objective:T.Union([T.Literal('analysis'),T.Literal('report')]),baseStudyId:T.Optional(text()),
 modelPolicy:T.Union([T.Literal('approved'),T.Literal('off')]),maxTokens:T.Optional(T.Integer({minimum:0,maximum:2400000})),
 template:T.Optional(T.Union([T.Literal('industry'),T.Literal('commerce'),T.Literal('social'),T.Literal('custom')])),
 operators:T.Optional(T.Array(op,{uniqueItems:true,maxItems:10})),
 outputs:T.Optional(T.Array(T.Union(['brief','panels','evidence','knowledge','report'].map(k=>T.Literal(k))),{uniqueItems:true,minItems:1,maxItems:5})),
 scope:T.Object({sourceMode:T.Union([T.Literal('archive'),T.Literal('library')]),
 platforms:T.Optional(T.Array(T.Union([T.Literal('web'),T.Literal('reddit'),T.Literal('x')]),{minItems:1,maxItems:3,uniqueItems:true})),
 projectId:T.Optional(T.String({format:'uuid'})),documentIds:T.Optional(T.Array(T.String({format:'uuid'}),{minItems:1,maxItems:100,uniqueItems:true})),
 includeComments:T.Boolean(),communities:T.Optional(T.Array(text(64),{maxItems:32})),
 fromUtc:T.Optional(T.String({format:'date-time'})),toExclusiveUtc:T.Optional(T.String({format:'date-time'}))},strict)
},strict)
const choices=T.Optional(T.Array(text(128),{maxItems:50,uniqueItems:true}))
const day=T.Optional(T.String({format:'date'}))
export const researchFilters=T.Object({
 text:T.Optional(T.String({maxLength:200})),objects:choices,themes:choices,scenes:choices,modes:choices,stances:choices,communities:choices,
 start:day,end:day,direct:T.Optional(T.Boolean()),niche:T.Optional(T.Boolean()),min_threads:T.Optional(T.Integer({minimum:1,maximum:100000}))
},strict)
export type ResearchFilter=Static<typeof researchFilters>
export type ResearchPoint={studyId:string,evidenceId:string,total:number,factCount:number}
export type ResearchPlanResponse={plan:ResearchIntent & {start:string,end:string,source:string,version:string,limit:number},expiresAt:number,planToken:string,limits:number[]}
export type ResearchRunResponse={runId:string,pollUrl:string,state:string}
export type ResearchIntent=Static<typeof researchIntent>
export const submitResearch=T.Object({intent:researchIntent,planToken:text(256)},strict)
export const limits={quick:[180,80,1],standard:[520,300,2],deep:[1400,1350,3]}
