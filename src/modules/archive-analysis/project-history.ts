import type { ExploreStudyStore } from './explore-routes';
import type { ExploreSourceProfile } from '../../../packages/contracts/src/explore';
import type { ProjectHistoryItem } from '../../../packages/contracts/src/project-changes';

type Study = NonNullable<Awaited<ReturnType<ExploreStudyStore['loadStudyForOwner']>>>;
export type HistorySnapshot = Pick<Study,'projectId'|'studyId'|'archiveRefId'|'sourceMode'|'request'> & {
  response:Pick<Study['response'],'query'|'generatedAt'|'sourceProfile'> & {
    platformStudies?:{platform:string;sourceProfile:ExploreSourceProfile|null}[]|null;
  };
};

function summarize(profile:ExploreSourceProfile,label:string){
  return {label,analyzed:profile.analyzedDocuments,sampled:profile.isSampled,unit:profile.sampleUnit ?? 'document'};
}

// Input membership covers authorized online candidates only. It is not the
// analyzed sample and must never be pooled with archive events or platform totals.
export function historyComparison(){
  let latest:{ids:Set<string>;plan:string}|undefined;
  const studies:ProjectHistoryItem[]=[];
  return {
    studies,
    add({request,response,studyId}:HistorySnapshot){
      const {researchAccess,runId:_run,refresh:_refresh,cutoff:_cutoff,...params}=request;
      const plan=JSON.stringify(params);
      const ids=new Set(researchAccess?.onlineDocumentIds ?? []);
      const profile=response.sourceProfile;
      const scopes=response.platformStudies?.length
        ? response.platformStudies.flatMap(p=>p.sourceProfile?[summarize(p.sourceProfile,p.platform)]:[])
        : [summarize(profile,profile.platformBreakdown.length===1?profile.platformBreakdown[0].platform:profile.sourceLabel)];
      const summary:ProjectHistoryItem={
        studyId,query:response.query,generatedAt:response.generatedAt,label:profile.sourceLabel,
        from:request.from,to:request.to,scopes,sampled:profile.isSampled || scopes.some(s=>s.sampled),
        samePlan:!latest || plan===latest.plan,
      };
      if(latest?.ids.size && ids.size){
        let retained=0;
        for(const id of ids) if(latest.ids.has(id)) retained++;
        summary.overlap={added:latest.ids.size-retained,retained,absent:ids.size-retained};
      }
      latest ??= {ids,plan};
      studies.push(summary);
    },
  };
}
