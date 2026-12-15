import type { ExploreAnalyzeRequest, SavedResearchQuery } from '../../../../packages/contracts/src/explore';

export function aiPlanPath(filter: {vendor?:string;eventType?:string;eventStatus?:string;precision?:string;q?:string;from?:string;to?:string}) {
  const params = new URLSearchParams({tab:'automation',source:'ai_events'});
  for(const key of ['vendor','eventType','eventStatus','precision','q'] as const){
    const value = filter[key]?.trim();
    if (value) params.set(key==='q'?'topic':key,value);
  }
  if (filter.from && filter.to && Number.isFinite(Date.parse(filter.from)) && Number.isFinite(Date.parse(filter.to))) {
    params.set('from',new Date(filter.from).toISOString());
    params.set('to',new Date(Date.parse(filter.to)+86400000).toISOString());
  }
  return '/settings?'+params;
}

export function researchPlanSeed(options: {
  request?: ExploreAnalyzeRequest;
  saved?: SavedResearchQuery;
  projectId?:string|null;
  studyId?:string;
  count?:number;
}) {
  const {saved,request:original} = options;
  const r = original ?? saved?.request;
  const mode = r?.sourceMode ?? 'platforms';
  const source = mode==='project_content'?'project':mode==='platforms'||mode==='reddit_pool'||mode==='archive'?mode:'pg_content';
  const projectId = r?.projectId ?? options.projectId ?? undefined;
  const topic = r?.query ?? saved?.query ?? '';
  const relative = saved?.timeWindow?.mode==='relative' ? saved.timeWindow.days : null;
  const from = saved?.fromDate ? saved.fromDate+'T00:00:00.000Z':r?.from;
  const to = saved?.toDate && Number.isFinite(Date.parse(saved.toDate)) ?
    new Date(Date.parse(saved.toDate)+86400000).toISOString():r?.to;
  const platforms = r?.platforms ?? saved?.platforms ?? (mode==='reddit_api'?['reddit']:mode==='x_api'?['x']:mode==='info_stream'?['web']:undefined);
  const blocked = !!r?.supplementalMaterial?.length || (source==='project' || r?.archiveRefId) && !projectId ||
    (!relative && !!from!==!!to) || (r?.limit??0)>10000 || !['platforms','project_content','archive','reddit_pool','live_content'].includes(mode);
  return {
    projectId, studyId:options.studyId, count:options.count, blocked,
    config:{
      topic,primarySource:source,question:r?.purpose ?? saved?.purpose,
      platforms,subreddits:r?.subreddits,archiveRefId:r?.archiveRefId,sourceIds:r?.sourceIds,batchIds:r?.batchIds,
      retrievalPlan:r?.retrievalPlan,retrievalWidth:r?.retrievalWidth,groupBy:r?.groupBy,analysisFocus:r?.analysisFocus,profile:r?.profile??saved?.profile,
      useV2Sentiment:r?.useV2Sentiment,accelMode:r?.accelMode,includeComments:r?.includeComments,sampleLimit:r?.limit,
      windowMode:relative?'recent_days':from&&to?'fixed':'rolling',
      windowDays:relative??undefined,windowStart:relative?undefined:from,windowEnd:relative?undefined:to,
    },
  };
}
export type ResearchSeed = ReturnType<typeof researchPlanSeed>;
