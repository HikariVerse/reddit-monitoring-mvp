import type { ExploreAnalyzeResponse } from "../../../packages/contracts/src/explore";
import { synthesizeSources } from "../../../packages/contracts/src/source-synthesis";

type Response = ExploreAnalyzeResponse;
type Audit = NonNullable<Response["sourceOverlap"]>[number];
type RecordOfCounts = Pick<Audit,"complete"|"exact"|"near"|"linked"> & {checked:number[];threads:number[]};

/** Called only on server-selected references from authorized child studies, never on client-provided IDs. */
export async function verifySourceOverlap(
  studies:NonNullable<Response["platformStudies"]>,
  question:string | undefined,
  request:(body:object)=>Promise<unknown>,
):Promise<Response["sourceOverlap"]>{
  if(studies.filter(s=>s.study && s.study.sourceProfile.engine!=="pg_builtin_fast").length<2) return;
  const checks=synthesizeSources(studies,question||studies.find(s=>s.study?.retrieval?.purpose)?.study?.retrieval?.purpose);
  const groups=checks.flatMap(({signals,coverageOnly})=>{
    if(coverageOnly || signals.length<2 || signals.length>3 || new Set(signals.map(s=>s.studyId)).size!==signals.length ||
        signals.some(s=>!s.evidenceId || s.kind==="change" ||
          studies.find(i=>i.study?.studyId===s.studyId)?.study?.sourceProfile.engine==="pg_builtin_fast")) return [];
    return [signals.map(({studyId,evidenceId,support})=>({studyId,evidenceId:evidenceId!,total:support}))];
  });
  if(!groups.length) return;
  try{
    const response=await request({groups}) as {method?:string;groups?:RecordOfCounts[]};
    if(response?.method!=="cross_source_v1" || !Array.isArray(response.groups) || response.groups.length!==groups.length) return;
    const checked=response.groups;
    const audits:Audit[]=groups.flatMap((refs,index)=>{
      const row=checked[index];
      if(!row || !Array.isArray(row.checked) || row.checked.length!==refs.length ||
         !Array.isArray(row.threads) || row.threads.length!==refs.length ||
         row.threads.some((n,i)=>!Number.isSafeInteger(n)||n<0||n>row.checked[i]) ||
         typeof row.complete!=="boolean" || [row.exact,row.near,row.linked].some(n=>!Number.isSafeInteger(n)||n<0) ||
         row.checked.some((n,i)=>!Number.isSafeInteger(n)||n<0||n>Math.min(refs[i].total,40))) return [];
      const members=refs.map((r,i)=>({...r,checked:row.checked[i],threads:row.threads[i]}));
      return [{method:"cross_source_v1",members,complete:row.complete && members.every(m=>m.checked===m.total),
        exact:row.exact,near:row.near,linked:row.linked}];
    });
    return audits.length ? audits : undefined;
  }catch{
    // A cache miss or an older R4 must never turn a tentative clue into confirmation.
    return;
  }
}
