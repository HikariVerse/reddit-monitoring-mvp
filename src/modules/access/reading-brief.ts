import { feedVersionParts } from "../../../packages/contracts/src/feed-scope";
import type { Pool } from "pg";
import type { Actor } from "../../../packages/contracts/src/access";
import { explorePlan } from "../../../packages/contracts/src/explore-plan";
import type { ReportEvidencePopulation } from "../../../packages/contracts/src/reports";
import type { ArchiveRuntimeFacade } from "../archive-analysis/index";
import { evidenceReferences } from "../archive-analysis/explore-summary";
import { getReportForActor } from "../reports/sql";
import { getAiEventDetail } from "../ai/ai-sql";
import { compileContentFilter, contentSourceTables } from "../content/search";
import { contentVisibility } from "../collection/index";
import { AppError, fail } from "../../shared/errors";

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const studyKey = /^[a-zA-Z0-9_-]{1,128}$/;
export function link(value?: string | null) {
  if (!value || !URL.canParse(value)) return "";
  const url = new URL(value);
  return ["https:","http:"].includes(url.protocol) && !url.username && !url.password ? url.href : "";
}
const range = (period?: { from: string | null; to: string | null }) =>
  `${period?.from ?? "未知"} 至 ${period?.to ?? "未知"}`;
const explore = (origin:string,id:string,evidenceId?:string) =>
  origin+"/explore?studyId="+encodeURIComponent(id)+(evidenceId?"&evidenceId="+encodeURIComponent(evidenceId):"");

type Reference = {id:string; studyId?:string; title:string; url:string; reviewUrl?:string; source?:string; excerpt?: string};
type Brief = {kind:string; id:string; title:string; text:string; url:string; references:Reference[]; limitations:string[]};

// Stored titles and excerpts may contain HTML, image links or other active Markdown.
function literal(value:string) {
  return value.replace(/\s+/g," ").trim().replace(/[\\$`*_{}[\]()<>#!|~]/g,"\\$&");
}
export function markdown(brief:Brief) {
  const url = (value:string) => "<"+value.replaceAll(">","%3E").replaceAll("<","%3C")+">";
  const lines = brief.text.split("\n").slice(2);
  const refs = brief.references.map(r=>[
    "- "+literal("["+(r.studyId ? r.studyId+"/" : "")+r.id+"] "+r.title)+" "+url(r.url),
    r.source && "  "+literal(r.source),
    r.excerpt && "  "+literal(r.excerpt),
    r.reviewUrl && r.reviewUrl!==r.url && "  核查 "+url(r.reviewUrl),
  ].filter(Boolean).join("\n"));
  return [
    "# "+literal(brief.title),url(brief.url),literal(brief.kind+" / "+brief.id),
    ...lines.map(literal),
    "## 核查引用",refs.join("\n\n") || "此摘要没有可单独回查的原文，详见来源页。",
  ].filter(Boolean).join("\n\n")+"\n";
}

// A public brief is deliberately narrower than a signed-in reader's content detail.
// Use exactly the active public web discoveries, even for an administrator.
async function visibleWeb(pool:Pool, actor:Actor, ids:string[]) {
  const compiled = compileContentFilter(actor,{},undefined,{},true,contentVisibility(actor,{publicOnly:true}));
  const {rows} = await pool.query<{
    id:string; title:string; excerpt:string; url:string|null; label:string; published:Date|null;
    fetched:Date; completeness:string|null;
  }>(
    `SELECT DISTINCT ON(c.id) c.id,c.title,left(c.body_text,360) AS excerpt,COALESCE(c.permalink,c.url) AS url,
       cs.label,c.created_at_source AS published,d.first_fetched_at AS fetched,c.platform_details->>'textCompleteness' AS completeness
     FROM ${contentSourceTables} JOIN content_discovery d ON d.content_id=c.id
     JOIN collection_source cs ON cs.id=d.collection_source_id WHERE ${compiled.discovery}
       AND c.id=ANY($${compiled.values.length+1}::uuid[]) AND p.code='web' AND c.kind='article'
       AND cs.state='active' AND cs.feed_lane<>'monitor_only' AND c.availability='available'
     ORDER BY c.id,cs.tier,cs.id`,[...compiled.values,ids]);
  return rows;
}

export async function publicBrief(pool:Pool,actor:Actor,origin:string,kind:"news"|"ai",id:string) {
  if (!uuid.test(id)) fail(400,"Invalid content ID");
  const canonical = origin+"/api/v1/content/brief/"+kind+"/"+id;
  if (kind==="news") {
    const [row]=await visibleWeb(pool,actor,[id]);
    const url=link(row?.url);
    if (!row || !url || !(row.title?.trim() || row.excerpt?.trim())) fail(404,"News unavailable");
    const title=row.title?.trim() || row.excerpt.slice(0,90);
    const publishedAt=row.published?.toISOString() ?? null;
    const firstFetchedAt=row.fetched.toISOString();
    const limitations=[!row.excerpt ? "仅保存标题，没有可用正文。"
      : row.completeness==="summary" ? "取自来源摘要，并非全文。" : "最多摘录 360 字，完整上下文请核对原文。"];
    const references=[{id:row.id,title,url,source:row.label,reviewUrl:canonical,publishedAt}];
    const text=[title,url,row.label,"发布时间 "+(publishedAt ?? "未知"),"首次读取 "+firstFetchedAt,
      row.excerpt,...limitations].filter(Boolean).join("\n");
    return {kind,id:row.id,title,url,text,canonical,references,limitations,publishedAt,firstFetchedAt};
  }
  const ev=await getAiEventDetail(pool,id);
  // Never echo a linked private document's title, excerpt or derived summary.
  const sources: {id:string;title:string|null;url:string;contentId:string|null;sourceTier:string}[] = ev.references;
  const ids=[...new Set(sources.flatMap(r=>r.contentId?[r.contentId]:[]))];
  if (ids.length && (await visibleWeb(pool,actor,ids)).length!==ids.length) fail(404,"AI event unavailable");
  const url=origin+"/ai?event="+id;
  const references:Reference[]=sources.flatMap(r=>{
    const target=link(r.url);
    return target ? [{id:r.id,title:r.title || new URL(target).hostname,url:target,source:r.sourceTier,
      reviewUrl:r.contentId ? origin+"/api/v1/content/brief/news/"+r.contentId : url}] : [];
  });
  if (!references.length) fail(404,"AI event lacks public sources");
  const limitations=["仅记录已发布事件，公告日期、实际可用日期和生效日期可能不同。"];
  const dates={eventDate:ev.eventDate,datePrecision:ev.datePrecision,announced:ev.officialAnnouncedOn,
    availableFrom:ev.availableFrom,effectiveOn:ev.effectiveOn};
  const text=[ev.title,url,ev.vendorName+" · "+ev.eventType+" · "+ev.eventStatus,
    "事件日期 "+(ev.eventDate ?? "未知")+" · "+ev.datePrecision,
    dates.announced && "公告 "+dates.announced,dates.availableFrom && "可用 "+dates.availableFrom,
    dates.effectiveOn && "生效 "+dates.effectiveOn,ev.summaryZh || ev.summaryEn,...(ev.keyChanges ?? []),...limitations]
    .filter(Boolean).join("\n");
  return {kind,id:ev.id,title:ev.title,url,canonical,text,references,limitations,dates,status:ev.eventStatus};
}

async function checkedStudy(archive:ArchiveRuntimeFacade,actor:Actor,id:string) {
  if (!studyKey.test(id)) fail(400,"Invalid study ID");
  const saved=await archive.loadStudy(actor,id);
  if (!saved.request.researchAccess && actor.allowedSourceIds!==null) fail(403,"Study access unverifiable");
  return saved;
}

export async function recentStudies(pool:Pool,archive:ArchiveRuntimeFacade,actor:Actor,origin:string) {
  const {rows}=await pool.query<{study_id:string}>(
    `SELECT s.study_id FROM report_explore_study s WHERE s.owner_user_id=$1 AND s.expires_at>now()
      AND NOT EXISTS (SELECT 1 FROM research_artifact a WHERE a.manifest->>'r4Study'=s.study_id)
      AND NOT EXISTS (SELECT 1 FROM research_supplement a WHERE a.linked_study=s.study_id)
      ORDER BY s.created_at DESC,s.study_id LIMIT 10`,[actor.userId]);
  const studies=[];
  for (const {study_id:id} of rows) {
    try {
      const {response:r,projectId}=await checkedStudy(archive,actor,id);
      const atlas=id.startsWith('atlas_')?await (await import('../research/service.js')).readArtifact({pool,archiveRuntime:archive},actor,id):null
        studies.push({id,projectId,title:atlas?.manifest.question||r.retrieval?.purpose || r.query,generatedAt:r.generatedAt,url:atlas?origin+'/explore?view=atlas&studyId='+id:explore(origin,id),
        source:r.sourceProfile.sourceLabel,analyzed:atlas?.knowledge.quality.evidence??r.sourceProfile.analyzedDocuments});
    } catch (e) {
      if (!(e instanceof AppError && [403,404,409,503].includes(e.statusCode))) throw e;
    }
  }
  return {studies};
}

export async function evidencePage(archive:ArchiveRuntimeFacade, actor:Actor, origin:string, studyId:string,
  evidenceId:string, offset:number, limit:number) {
  await checkedStudy(archive,actor,studyId);
  const result=await archive.resolveEvidence(actor,{studyId,evidenceId,offset,limit});
  const url=studyId.startsWith('atlas_')?origin+'/explore?view=atlas&studyId='+encodeURIComponent(studyId)+'&point='+encodeURIComponent(evidenceId):explore(origin,studyId,evidenceId);
  return {studyId,evidenceId,state:result.state,reason:result.reason,total:result.total,offset:result.offset,
    nextOffset:result.has_more && result.items.length ? result.offset+result.items.length : null,
    selection:result.selection,url,limitation:"此页为证据集合的节选，数量以 total 为准。",
    references:result.items.map((e,i)=>{
      const position=result.positions?.[i] ?? result.offset+i;
      const reviewUrl=url+"&evidenceOffset="+position;
      return {id:e.document_id,source:e.source_type,title:e.title,day:e.day,position,reviewUrl,
        url:link(e.url)||reviewUrl,excerpt:e.text.slice(0,400)};
    })};
}

export async function readBrief(pool: Pool, archive: ArchiveRuntimeFacade, actor: Actor,
  origin: string, kind: "study" | "report", id: string) {
  const canonical=origin+"/api/v1/research/brief/"+kind+"/"+encodeURIComponent(id);
  if (kind==="report") {
    if (!uuid.test(id)) fail(400,"Invalid report ID");
    const r=await getReportForActor(pool,actor,id,archive);
    const url=origin+"/reports/"+id;
    const references=r.evidence.map(e=>{
      const reviewUrl=url+"#evidence="+encodeURIComponent(e.id);
      return {id:e.id,title:e.title,url:link(e.url)||reviewUrl,reviewUrl,source:e.sourceLabel,
        scopeId:e.scopeId,publishedAt:e.publishedAt,excerpt:e.excerpt?.slice(0,300),reason:e.reason};
    });
    const windows=r.scopes.map(s=>({
      scopeId:s.id,source:s.sourceLabel,range:s.range,requested:s.requestedWindow,dataVersion:s.dataVersion,
      selectionFingerprint:feedVersionParts(s.dataVersion)?.selection,
      matched:s.matchedCount,matchedStatus:s.matchedStatus,matchedUnit:s.matchedUnit,
      analyzed:s.analyzedCount,unit:s.analyzedUnit,sampling:s.samplingNote,
    }));
    const limitations=["报告摘录用于核查举例，指标计算范围见各自的分母和证据集合。"];
    const populations=new Map<string,ReportEvidencePopulation & {url?:string}>();
    function population(p?:ReportEvidencePopulation|null) {
      if (!p) return;
      const key=p.studyId+"/"+p.evidenceId;
      if (!populations.has(key)) populations.set(key,{...p,url:p.snapshotOnly ? undefined : (p.studyId.startsWith('atlas_') ? origin+'/explore?view=atlas&studyId='+encodeURIComponent(p.studyId)+'&point='+encodeURIComponent(p.evidenceId) : explore(origin,p.studyId,p.evidenceId))});
      return key;
    }
    const sections=r.sections.map(s=>{
      const metrics=s.metrics.map(m=>({
        id:m.id,label:m.label,value:m.formatted,denominator:m.denominator,note:m.note,evidenceIds:m.evidenceIds,
        population:population(m.population),supporting:m.supporting?.map(population),
      }));
      const charts=s.charts.map(chart=>({title:chart.title,points:chart.pointEvidence?.map(population),
        series:chart.series.filter(x=>x.pointEvidence).map(x=>({name:x.name,points:x.pointEvidence?.map(population)}))}));
      return {id:s.id,title:s.title,scopeId:s.scopeId,state:s.state,stateMessage:s.stateMessage,
        denominator:s.denominatorLabel,method:s.method,metrics,charts,
        summary:s.narrative?.summary,findings:s.narrative?.findings ?? [],
        warnings:[...(s.warnings??[]),...(s.narrative?.limitations??[])]};
    });
    const text=[r.title,url,r.summary,"版本 "+r.reportVersion+" · "+r.createdAt+" · "+r.mode,
      ...windows.map(w=>`${w.source} · ${range(w.range)} · 分析 ${w.analyzed} ${w.unit} · ${w.sampling}`),
      ...windows.filter(w=>w.selectionFingerprint).map(w=>"资料指纹 "+w.selectionFingerprint+" · 资料版本 "+w.dataVersion),
      ...sections.flatMap(s=>[
        s.title,s.stateMessage,s.summary,s.method,s.denominator,
        ...s.findings.map(f=>`${f.kind} · ${f.title} ${f.text} ${f.evidenceIds.map(i=>"["+i+"]").join(" ")}`),
        ...s.metrics.map(m=>[m.label,m.value,m.denominator,m.population && "["+m.population+"]"].filter(Boolean).join(" ")),
        ...s.warnings,
      ]),...limitations,...Array.from(populations,([key,p])=>`[${key}] ${p.label} · ${p.total} · ${p.url ?? "仅保留报告快照"}`),
    ].filter(Boolean).join("\n");
    return {kind,id:r.id,title:r.title,url,text,canonical,version:r.reportVersion,createdAt:r.createdAt,
      mode:r.mode,windows,limitations,sections,populations:Object.fromEntries(populations),references};
  }
  const saved=await checkedStudy(archive,actor,id);
  const result=saved.response, url=explore(origin,id);
  if(id.startsWith('atlas_')){
    const {readArtifact}=await import('../research/service.js')
    const entry=await readArtifact({pool,archiveRuntime:archive},actor,id)
    const doc=entry.knowledge,report=doc.report
    const link=origin+'/explore?view=atlas&studyId='+encodeURIComponent(id)
    const refs=new Map<string,{id:string;title:string;source:string;url:string;studyId:string;total:number}>()
    if(report.findings.some((f:any)=>!f.point)){
      const {findingPoints,registerPoints}=await import('../research/service.js')
      const rows=findingPoints(id,doc)
      await registerPoints(pool,id,doc,{finding:{operator:'finding',rows,filters:{}}})
      report.findings.forEach((f:any,j:number)=>{f.point=rows[j].point})
    }
    const isLibrary = entry.manifest?.source === 'library';
    const sourceLabel = isLibrary ? (result.sourceProfile?.sourceLabel || '站内资料') : 'Reddit';
    const findings=report.findings.map((f:any)=>{
      const eid=f.point?.evidenceId
      if(eid)refs.set(eid,{id:eid,title:f.title,source:sourceLabel,url:link+'&point='+eid,studyId:id,total:f.point.total})
      const counter=f.againstPoint
      if(counter)refs.set(counter.evidenceId,{id:counter.evidenceId,title:'反例 · '+f.title,source:sourceLabel,url:link+'&point='+counter.evidenceId,studyId:id,total:counter.total})
      return {status:'探索',title:f.title,detail:[f.why,f.boundary,f.action,f.test].filter(Boolean).join(' '),panel:f.section,reference:eid?id+'/'+eid:undefined,counts:[]}
    })
    const p=result.sourceProfile,title=entry.manifest.question
    const windows=[{studyId:id,source:sourceLabel,range:p.timeRange,raw:doc.quality.evidence,analyzed:doc.quality.sources,unit:'发言',sampled:true,engine:'AtlasLab 2.1',dataVersion:result.dataVersion,warnings:doc.quality.warnings,findings}]
    const limitations=[isLibrary?'仅限已选站内资料样本，发言与讨论串分开计数。':'仅限归档样本，发言与讨论串分开计数。',...doc.quality.warnings]
    const text=[title,report.headline,report.summary,...findings.map((f:any)=>f.title+' '+f.detail),...limitations].join('\n')
    return {kind,id,title,url:link,text,canonical,windows,limitations,references:[...refs.values()],createdAt:result.generatedAt,version:result.dataVersion}
  }
  const title=result.retrieval?.purpose || result.query;
  const studies=result.platformStudies?.flatMap(s=>s.study?[s.study]:[]) ?? [];
  if (!studies.length) studies.push(result);
  // Lead with sources that actually returned analyzable records. Keep the same
  // relative order within each group so reference numbers stay predictable.
  studies.sort((a,b)=>Number(b.sourceProfile.analyzedDocuments>0)-Number(a.sourceProfile.analyzedDocuments>0));
  const limitations=["结论仅描述已分析样本，不代表市场总体。不同来源独立计算，不直接相加。"];
  const refs=new Map<string,{id:string;title:string;source:string;url:string;studyId:string;total?:number}>();
  const windows=studies.map(s=>{
    const p=s.sourceProfile;
    function add(evidenceId:string|undefined,label:string,total?:number) {
      if (!evidenceId) return;
      const key=s.studyId+"/"+evidenceId;
      if (!refs.has(key)) refs.set(key,{id:evidenceId,title:label,source:p.sourceLabel,
        url:explore(origin,s.studyId,evidenceId),studyId:s.studyId,total});
      return key;
    }
    const findings=explorePlan(s).findings.map(f=>({
      status:f.status,title:f.title,detail:f.detail,panel:f.panel,
      reference:add(f.evidenceId,f.title,f.support),
      counts:f.counts?.map(c=>({label:c.label,value:c.value,reference:add(c.evidenceId,c.label)})),
    }));
    // A tiny sample may have no headline finding but still have a checkable metric.
    if (![...refs.values()].some(r=>r.studyId===s.studyId)) {
      for (const panel of s.panels) {
        const first=evidenceReferences(panel.metrics)[0];
        if (first) add(first.id,[panel.title,first.label].filter(Boolean).join(" · "),first.count);
      }
    }
    return {studyId:s.studyId,source:p.sourceLabel,range:p.timeRange,raw:p.rawDocuments,analyzed:p.analyzedDocuments,
      unit:p.sampleUnit??"document",sampled:p.isSampled,engine:p.engineLabel,dataVersion:s.dataVersion,
      warnings:[...(p.impactNotes??[]),...(s.retrieval?.warnings??[])],findings};
  });
  const references=[...refs.values()];
  const text=[title,url,...windows.flatMap(w=>[
    `${w.source} · ${range(w.range)} · 分析 ${w.analyzed} / ${w.raw} · ${w.unit} · ${w.sampled?"抽样":"未抽样"}`,
    ...w.findings.flatMap(f=>[
      `${f.status} · ${f.title} ${f.detail} ${f.reference?"["+f.reference+"]":""}`,
      ...(f.counts??[]).map(c=>`${c.label} · ${c.value} ${c.reference?"["+c.reference+"]":""}`),
    ]), ...w.warnings,
  ]),...limitations].join("\n");
  return {kind,id,title,url,text,canonical,windows,limitations,references,createdAt:result.generatedAt,version:result.dataVersion};
}
