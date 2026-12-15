import { createHash } from "node:crypto";
import type { ContentPlatform } from "../../../packages/contracts/src/common";
import type { ExploreAnalyzeResponse, ExploreEvidenceItem, ExploreEvidenceRequest, ExploreEvidenceResponse } from "../../../packages/contracts/src/explore";
import type { StudyDocument, StudySearchRequest, StudySearchResponse } from "../../../packages/contracts/src/quick-search";
import { fail } from "../../shared/errors";
import { day, summarizeDocuments } from "./quick-search";
import { evidenceReferences } from "./explore-summary";

const batchSize = 100;
const pagesPerStudy = 2;
const platforms: ContentPlatform[] = ["web","reddit","x","bluesky"];

function manifest(study:ExploreAnalyzeResponse) {
  const total = study.sourceProfile.analyzedDocuments;
  const core = study.semanticContext?.roles?.core;
  const retained = study.panels.flatMap(p=>p.metrics).find(m=>m.metric_id==="SL26")?.data?.evidence_ref as
    {id?:string;member_count?:number}|undefined;
  // A role manifest takes priority over any superset of retained candidates.
  const ref = core ?? retained;
  if (ref?.id && typeof ref.member_count === "number" && ref.member_count<=total) {
    return { exact:ref.member_count===total, groups:[{id:ref.id,count:ref.member_count}] };
  }
  // Older focused studies may contain only metric proofs. Never enumerate
  // candidate/duplicate groups, related material or the search input manifest.
  const proofs = study.panels.flatMap(p=>p.metrics).filter(m=>m.metric_id!=="SL26")
    .map(m=>m.data?.evidence_ref);
  return {exact:false,groups:evidenceReferences(proofs).filter(r=>r.count<=total).sort((a,b)=>b.count-a.count).slice(0,2)};
}

function asDocument(study:ExploreAnalyzeResponse,item:ExploreEvidenceItem,evidenceId:string,offset:number):StudyDocument|null {
  const platform = item.source_type==="reddit_archive"?"reddit":item.source_type as ContentPlatform;
  if (!platforms.includes(platform) || !item.document_id) return null;
  const title = item.title?.trim() ?? "";
  const raw = item.text.trim();
  const text = title && raw.startsWith(title+"\n") ? raw.slice(title.length).trim() : raw;
  if(!title&&!text) return null;
  const date = item.created_utc != null ? new Date(item.created_utc*1000) : item.day ? new Date(item.day) : null;
  const publishedAt = date && Number.isFinite(date.getTime()) ? date.toISOString() : null;
  const id = item.source_id.startsWith("pg:") ? item.document_id :
    createHash("sha256").update(JSON.stringify([study.studyId,item.source_id,item.document_id])).digest("hex").slice(0,32);
  return {
    id,title,text,platform,publishedAt,collectedAt:"",sourceId:item.source_id,sourceLabel:item.group || study.sourceProfile.sourceLabel,
    url:item.url && /^https?:\/\//i.test(item.url)?item.url:null,
    studyId:study.studyId,evidenceId,offset,itemId:item.source_document_id || item.document_id,documentId:item.document_id,
  };
}

export async function studySearch(root:ExploreAnalyzeResponse,input:StudySearchRequest,
  read:(request:ExploreEvidenceRequest)=>Promise<ExploreEvidenceResponse>):Promise<StudySearchResponse> {
  const fromDate=day(input.fromDate),toDate=day(input.toDate);
  if(fromDate && toDate && fromDate>toDate)fail(422,"invalid_research_window");
  const parts=root.platformStudies?.flatMap(p=>p.study?[p.study]:[])??[root];
  const examined = new Map<string,StudyDocument>();
  let exact = true;
  for (const part of parts) {
    if(!part.sourceProfile.analyzedDocuments)continue;
    const lookup=manifest(part);
    exact &&= lookup.exact;
    for(const group of lookup.groups) {
      const pages=Math.ceil(group.count/batchSize);
      const count=Math.min(pages,lookup.exact?pagesPerStudy:1);
      for(let i=0;i<count;i++){
        const offset=pages===count?i*batchSize:Math.round(group.count*(i+.5)/count-batchSize/2);
        if(offset>50000)continue;
        const page=await read({studyId:part.studyId,evidenceId:group.id,offset,limit:batchSize});
        if(page.id!==group.id||page.total!==group.count||page.offset!==offset||page.items.length>Math.min(batchSize,group.count-offset)||
           page.positions?.some((position,index)=>position!==offset+index))
          fail(409,"study_evidence_snapshot_changed");
        for(const [index,item] of page.items.entries()){
          const doc=asDocument(part,item,group.id,offset+index);
          if(doc&&!examined.has(doc.id)) examined.set(doc.id,doc);
        }
      }
    }
  }
  const analyzedCount=root.sourceProfile.analyzedDocuments;
  const available=[...examined.values()].sort((a,b)=>(b.publishedAt??"").localeCompare(a.publishedAt??""));
  const selected=input.platforms??[...new Set(available.map(d=>d.platform))];
  const filtered=available.filter(doc=>{
    const date=doc.publishedAt?.slice(0,10);
    return selected.includes(doc.platform) && (!fromDate || !!date && date>=fromDate) && (!toDate || !!date && date<=toDate);
  });
  const coverage=!exact?"evidence":examined.size===analyzedCount?"full":"sample";
  return {
    query:root.query,studyId:root.studyId,analyzedCount,examinedCount:examined.size,coverage,
    fromDate,toDate,platforms:selected,sampleLimit:batchSize*pagesPerStudy*parts.length,hasMore:examined.size<analyzedCount,
    ...summarizeDocuments(root.query,filtered),
  };
}
