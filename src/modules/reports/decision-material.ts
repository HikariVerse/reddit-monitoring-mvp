import {createHash} from 'node:crypto';
import type {Pool} from 'pg';
import type {Actor} from '../../../packages/contracts/src/access';
import type {ExploreAnalyzeResponse,ExploreEvidenceItem} from '../../../packages/contracts/src/explore';
import type {SelectedReportScope} from '../../../packages/contracts/src/report-selection';
import type {ReportRunCreateInputType} from '../../../packages/contracts/src/reports';
import {exploreEvidenceUrl} from '../../connectors/reddit/evidence-link';
import {fail} from '../../shared/errors';
import {quickSearch,type ArchiveRuntimeFacade} from '../archive-analysis/index';
import {evidenceReferences} from '../archive-analysis/explore-summary';
import {reportScopeForStudy,type ExploreScopeMetadata} from './adapters';
import type {ReportEvidenceItem,ReportScopeSummary} from './types';

export interface Material {
  entry:ReportEvidenceItem;
  body:string;
  kind:string;
}
export type ReadingScope={scope:ReportScopeSummary; rows:Material[]; full:boolean; basis:string};

function sourceUrl(url:string|null|undefined){
  try{
    if(!url)return null;
    const u=new URL(url);
    return /^https?:$/.test(u.protocol)&&!u.username&&!u.password ? u.href:null;
  }catch{return null;}
}

function threadKey(url:string|null,id:string){
  if(!url)return id;
  const parsed=new URL(url);
  const key=/(?:^|\.)reddit\.com$/i.test(parsed.hostname)&&parsed.pathname.match(/\/comments\/([a-z0-9]+)\b/i)?.[1];
  return key?'reddit:'+key:id;
}

const clean=(value:string)=>value.replace(/\s+/gu,' ').trim();
function material(item:ExploreEvidenceItem,scope:ReportScopeSummary,n:number):Material{
  const title=clean(item.title??'');
  const fullText=clean(item.text);
  // The PG adapter prepends the title. A question from the thread starter
  // must not be attributed to a different speaker who wrote a comment.
  const body=title&&fullText.startsWith(title)&&fullText.length>title.length?fullText.slice(title.length).trim():fullText;
  const url=sourceUrl(exploreEvidenceUrl(item));
  return {
    kind:item.kind??'document',body,
    entry:{
      id:scope.id+'-Q'+String(n).padStart(3,'0'),moduleId:'executive_summary',
      scopeId:scope.id,title,excerpt:body.slice(0,1500),sourceLabel:item.group||scope.sourceLabel,
      platform:item.source_type==='reddit_archive'?'reddit':item.source_type,
      community:item.group??null,publishedAt:item.created_utc!=null?new Date(item.created_utc*1000).toISOString():item.day??null,
      url,urlReason:url?undefined:'此条记录没有可用的外部原文链接。',documentId:item.document_id,
      threadId:threadKey(url,item.thread_id||item.document_id),reason:'问题核查所用的原文',
    },
  };
}

export function validateSelectionInput(input:ReportRunCreateInputType){
  if(!input.selectedScope)return;
  const allowed=new Set(['selectedScope','template','primarySource','delivery','topic','question','focus','title','language',
    'skipLlm','useModelTerms','mode','idempotencyKey','detailLevel']);
  if(input.primarySource!=='pg_content'||!['results','decision'].includes(input.delivery??'')||
    Object.keys(input).some(key=>!allowed.has(key))||input.mode==='continuous'||input.useModelTerms||input.skipLlm!==true||
    input.topic.trim()!==input.selectedScope.request.query.trim())
    fail(422,'所选原文只能用于当前查询的一次性简报。请回到探索重新选择。');
}

// Only document ids are accepted. Titles, excerpts, dates, subjects and
// association membership always come from the actor-scoped search.
export async function selectedMaterial(pool:Pool,actor:Actor,selected:SelectedReportScope):Promise<ReadingScope[]>{
  const found=await quickSearch(pool,actor,selected.request,{fullText:true});
  const subject=found.subjects.find(s=>s.id===selected.subject);
  if(selected.term&&selected.leadId)fail(422,'请仅选择讨论线索或关联词中的一项。');
  const lead=selected.leadId?subject?.leads?.find(a=>a.id===selected.leadId):undefined;
  const ids=selected.leadId?lead?.documentIds:
    selected.term?subject?.associations.find(a=>a.term===selected.term)?.documentIds:subject?.documentIds;
  const allowed=new Set(ids);
  const requested=new Set(selected.documentIds);
  const chosen=found.documents.filter(d=>requested.has(d.id)&&allowed.has(d.id));
  if(!chosen.length||chosen.length!==selected.documentIds.length||!subject)
    fail(409,'检索范围、所选原文或访问权限已变化。请回到探索重新选择。');
  const groups=new Map<string,typeof chosen>();
  for(const doc of chosen){
    const group=groups.get(doc.sourceId)??[];
    group.push(doc);
    groups.set(doc.sourceId,group);
  }
  const version=createHash('sha256').update(JSON.stringify(chosen)).digest('hex');
  return [...groups.values()].map((docs,i)=>{
    const from=found.fromDate?found.fromDate+'T00:00:00.000Z':null;
    const to=found.toDate?new Date(Date.parse(found.toDate+'T00:00:00Z')+86400000).toISOString():null;
    const dates=docs.map(d=>(d.publishedAt??d.collectedAt).slice(0,10)).sort();
    const scope:ReportScopeSummary={
      id:'S'+(i+1),sourceKind:'pg_content',sourceLabel:docs[0].sourceLabel,
      query:[found.query,subject.id==='all'?null:subject.label,selected.term||lead?.title].filter(Boolean).join(' · '),
      range:{from:dates[0],to:dates.at(-1)!,activeDays:new Set(dates).size},requestedWindow:{from,to},
      dataVersion:version,matchedCount:docs.length,matchedStatus:'exact',matchedUnit:'条所选资料',analyzedCount:docs.length,
      analyzedUnit:'条所选资料',samplingNote:'范围仅含在探索中勾选的可见原文。缺少发布时间时，用该来源首次收录时间筛选。',
      engineLabel:'站内原文',sourceIds:[docs[0].sourceId],researchAccess:{onlineDocumentIds:docs.map(d=>d.id)},
    };
    const rows:Material[]=docs.map((d,n)=>{
      const url=sourceUrl(d.url);
      return {body:clean(d.text||d.title),kind:'document',entry:{
        id:scope.id+'-Q'+String(n+1).padStart(3,'0'),scopeId:scope.id,moduleId:'executive_summary',
        title:clean(d.title),excerpt:clean(d.text||d.title).slice(0,1500),sourceLabel:d.sourceLabel,
        platform:d.platform,publishedAt:d.publishedAt,url,urlReason:url?undefined:'本地资料未提供外部链接。',
        documentId:d.id,threadId:threadKey(url,d.id),reason:'在探索中勾选的原文',
      }};
    });
    return {scope,rows,full:true,basis:'手动勾选'};
  });
}

function members(study:ExploreAnalyzeResponse){
  const core=study.semanticContext?.roles?.core;
  const retained=study.panels.flatMap(p=>p.metrics).find(m=>m.metric_id==='SL26')?.data?.evidence_ref as {id?:string;member_count?:number}|undefined;
  const exact=[core,retained].find(ref=>ref?.id&&ref.member_count===study.sourceProfile.analyzedDocuments);
  if(exact?.id&&exact.member_count)return {full:true,groups:[{id:exact.id,count:exact.member_count}]};
  // An older or topic-only snapshot may lack a complete member manifest.
  // Keep that limitation visible; never join raw candidates to infer membership.
  return {full:false,groups:evidenceReferences(study.panels).sort((a,b)=>b.count-a.count).slice(0,6)};
}

export async function studyMaterial(study:ExploreAnalyzeResponse,actor:Actor,archive:ArchiveRuntimeFacade,meta:ExploreScopeMetadata):Promise<ReadingScope[]>{
  const parts=study.platformStudies?.flatMap((part,i)=>part.study?[{source:part.study,id:'S'+(i+1)}]:[])??[{source:study,id:'S1'}];
  const output:ReadingScope[]=[];
  for(const {source,id} of parts){
    const scope=reportScopeForStudy(source,id,meta);
    if(source.studyId!==study.studyId)scope.rootStudyId=study.studyId;
    const lookup=members(source);
    const seen=new Set<string>();
    const rows:Material[]=[];
    for(const group of lookup.groups){
      const size=lookup.full?100:20;
      const pages=Math.ceil(group.count/size);
      const count=Math.min(pages,lookup.full?6:1);
      for(let i=0;i<count;i++){
        const offset=(count===pages?i:Math.floor((i+.5)*pages/count))*size;
        if(offset>50000)continue;
        const page=await archive.resolveEvidence(actor,{studyId:source.studyId,evidenceId:group.id,offset,limit:size});
        if(page.id!==group.id||page.total!==group.count||page.offset!==offset)
          fail(409,'研究成员已变化，请重新核对原始研究。');
        for(const item of page.items){
          if(seen.has(item.document_id))continue;
          const row=material(item,scope,rows.length+1);
          if(!row.body)continue;
          seen.add(item.document_id);
          rows.push(row);
        }
      }
    }
    const full=lookup.full&&rows.length===scope.analyzedCount;
    const basis=full?'逐条核查有效样本':lookup.full?'从有效样本分段选取':'仅核查快照中可回查的证据组';
    output.push({scope,rows,full,basis});
  }
  return output;
}
