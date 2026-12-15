import {useEffect,useRef,useState} from 'react';
import type {StudyDocument,StudySearchResponse} from '../../../../../packages/contracts/src/quick-search';
import {StudyDocumentReader} from './StudyDocumentReader';
import {useQuery} from '@tanstack/react-query';
import {ArrowLeft,ArrowUpRight,Bookmark,ChevronRight,FileText,SlidersHorizontal,X} from 'lucide-react';
import type {SelectedReportScope} from '../../../../../packages/contracts/src/report-selection';
import type {QuickDocument,QuickLead,QuickSearchRequest,QuickSearchResponse,QuickSubject} from '../../../../../packages/contracts/src/quick-search';
import {liveFetch} from '@/api/client';
import {useBookmarkMutation,useBookmarkStates,useContentDetailQuery,useSessionQuery} from '@/api/hooks';
import {useI18n} from '@/i18n/translations';
import {openSelectedReport} from '../../lib/selectedReport';
import {safeHttpUrl} from '../../lib/sourceLabels';
import {Button} from '../ui/button';
import {Dialog,DialogContent,DialogTitle} from '../ui/dialog';
import './quick-explore.css';

function Mark({text,term}:{text:string;term?:string}){
  if(!term)return text;
  const escaped=term.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&');
  return text.split(new RegExp('('+escaped+')','iu')).map((part,i)=>i%2?<mark key={i}>{part}</mark>:part);
}
type SubjectChoice={initialSubject?:QuickSubject['id'];onSubject?:(subject:QuickSubject['id'])=>void};
type Props=SubjectChoice & {restore?:SelectedReportScope;request:QuickSearchRequest;onNavigate:(path:string)=>void};
const platformName=(p:string)=>p==='x'?'X':p==='reddit'?'Reddit':p==='web'?'Web':'Bluesky';

export function QuickExplore(props:Props){
  // A changed search destroys the old selection immediately, before the debounce.
  return <Search key={JSON.stringify(props.request)} {...props}/>;
}
function Search({request,onNavigate,restore,initialSubject,onSubject}:Props){
  const {t}=useI18n();
  const user=useSessionQuery().data?.user?.userId;
  const [ready,setReady]=useState(false);
  const [collapsed,setCollapsed]=useState(false);
  useEffect(()=>{
    const timer=setTimeout(()=>setReady(true),280);
    return ()=>clearTimeout(timer);
  },[]);
  const results=useQuery({
    queryKey:['explore-quick',user,request],gcTime:0,retry:false,
    enabled:ready && !!user,refetchOnWindowFocus:false,
    queryFn:({signal})=>liveFetch<QuickSearchResponse>('/explore/quick-search',{
      method:'POST',signal,cache:'no-store',body:JSON.stringify(request),
    }),
  });
  const data=results.data;
  return <section className="qx" aria-label={t('Keyword results','关键词结果')}>
    <div className="qx-line">
      <span role="status">{results.isError?t('Search unavailable','暂时无法读取结果'):
        !data?t('Searching stored sources…','正在查找站内资料…'):
        t('Preview · Stored matches','预览 · 站内匹配')+' · '+(data.hasMore?t('Showing ','显示前 '):'')+data.documents.length+t(' items',' 条')}</span>
      <button type="button" className="qx-action" onClick={e=>{
        const controls=e.currentTarget.closest('form')?.querySelector<HTMLButtonElement>('.explore-platform-card');
        controls?.scrollIntoView({block:'center'});
        controls?.focus({preventScroll:true});
      }}><SlidersHorizontal size={13}/>{request.platforms?.map(platformName).join(' / ')} · {request.fromDate||request.toDate?
        (request.fromDate||'…')+' – '+(request.toDate||'…')+' UTC':t('All dates','全部日期')}</button>
      {results.isError?<button className="qx-action" type="button" onClick={()=>void results.refetch()}>{t('Retry','重试')}</button>:
       data && <button className="qx-action" type="button" aria-expanded={!collapsed} onClick={()=>setCollapsed(!collapsed)}>
        {collapsed?t('Show matches','展开匹配'):t('Collapse preview','收起预览')}</button>}
    </div>
    {data && user && !results.isError && <div hidden={collapsed}>
      {data.documents.length?<Matches initialSubject={initialSubject} onSubject={onSubject} preview={{request,onNavigate}} restore={restore && request.query===restore.request.query &&
        request.fromDate===restore.request.fromDate && request.toDate===restore.request.toDate &&
        request.platforms?.join()===restore.request.platforms?.join()?restore:undefined} data={data} user={user}/>:
        <p>{t('No stored matches. Check the spelling, dates or platforms.','站内没有匹配原文。可更换关键词、扩大日期或增加平台。')}</p>}
    </div>}
  </section>;
}

type MatchProps=SubjectChoice & {user:string} & (
  {data:StudySearchResponse;preview?:undefined;restore?:undefined} |
  {data:QuickSearchResponse;preview:Pick<Props,'request'|'onNavigate'>;restore?:SelectedReportScope}
);
/** Share rendering, never eligibility. A submitted study has its own evidence keys and reader. */
export function Matches({data,user,preview,restore,initialSubject,onSubject}:MatchProps){
  const {t}=useI18n();
  const [subjectId,setSubject]=useState<QuickSubject['id']>(restore?.subject ?? initialSubject ?? 'all');
  const [term,setTerm]=useState<string|undefined>(restore?.term);
  const [savedOnly,setSavedOnly]=useState(false);
  const [page,setPage]=useState(0);
  const [raw,setRaw]=useState(Boolean(restore && !restore.leadId));
  const [expanded,expand]=useState(restore?.leadId);
  const [more,showMore]=useState(Boolean(restore?.leadId));
  const [selectedLead,setSelectedLead]=useState(restore?.leadId);
  const origin=useRef<HTMLButtonElement|null>(null);
  const [sourceLead,setSourceLead]=useState<QuickLead>();
  const [chosen,choose]=useState<string[]>(()=>{
    if(!restore)return [];
    const match=data.subjects.find(s=>s.id===restore.subject);
    if(!match)return [];
    const ids=restore.leadId ? match.leads?.find(l=>l.id===restore.leadId)?.documentIds : restore.term ? match.associations.find(a=>a.term===restore.term)?.documentIds : match.documentIds;
    return restore.documentIds.filter(id=>ids?.includes(id) && match.documentIds.includes(id));
  });
  const [detail,open]=useState<string>();
  const studyDocs=new Map<string,StudyDocument>();
  if(!preview)for(const d of data.documents) studyDocs.set(d.id,d);
  const bookmarkIds=data.documents.filter(d=>preview || d.sourceId.startsWith('pg:') &&
    /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(d.id)).map(d=>d.id);
  const bookmarks=useBookmarkStates(user,bookmarkIds);
  const mutation=useBookmarkMutation();
  const states=new Map(bookmarks.data?.map(s=>[s.content_id,s]));
  const subject=data.subjects.find(s=>s.id===subjectId) ?? data.subjects[0];
  if(!subject)return null;
  const clear=()=>{choose([]);setSelectedLead(undefined);};
  const reset=()=>{setPage(0);open(undefined);clear();expand(undefined);setSourceLead(undefined);};
  const documents=data.documents.filter(d=>subject.documentIds.includes(d.id) && (!savedOnly || states.get(d.id)?.favorite));
  const allowed=new Set(documents.map(d=>d.id));
  const links=subject.associations.map(a=>({...a,documentIds:a.documentIds.filter(id=>allowed.has(id))})).filter(a=>a.documentIds.length);
  // A legacy response may have only terms. Never turn a token into a finding.
  const leads=savedOnly?[]:(subject.leads??[]).filter(l=>l.documentIds.length && l.documentIds.every(id=>allowed.has(id)) &&
    l.evidence.some(e=>e.quote.trim() && l.documentIds.includes(e.documentId)));
  const visible=more?leads:leads.slice(0,3);
  const simulated=(doc:QuickDocument)=>doc.title.trimStart().startsWith('【模拟】');
  const allSimulated=documents.length>0 && documents.every(simulated);
  const selectedStory=leads.find(l=>l.id===selectedLead);
  const active=links.find(a=>a.term===term);
  const matches=active?documents.filter(d=>active.documentIds.includes(d.id)):documents;
  const selected=chosen.filter(id=>selectedLead?selectedStory?.documentIds.includes(id):matches.some(d=>d.id===id));
  const current=(sourceLead?documents:matches).find(d=>d.id===detail);
  const original=current?studyDocs.get(current.id):undefined;
  const quote=sourceLead?sourceLead.evidence.find(e=>e.documentId===current?.id)?.quote:active?.term;
  const close=()=>{open(undefined);requestAnimationFrame(()=>origin.current?.focus({preventScroll:true}));};
  const showRaw=!leads.length||raw;
  const check=(id:string,title:string,leadId?:string)=>{
    if(!preview)return null;
    const otherScope=leadId!==selectedLead && selected.length>0;
    const collection=otherScope?[]:selected;
    return <input type="checkbox" aria-label={t('Include in brief ','加入简报 ')+title} checked={collection.includes(id)}
      title={otherScope?t('Clear your current selection first','请先清除另一组已选原文'):t('Select for brief','勾选加入简报')}
      disabled={otherScope || collection.length>=48 && !collection.includes(id)}
      onChange={e=>{
        setSelectedLead(leadId);
        choose(e.target.checked?[...collection,id]:collection.filter(i=>i!==id));
      }}/>;
  };
  const save=(id:string,title:string)=>{
    if(!bookmarkIds.includes(id))return null;
    const mark=states.get(id);
    const favorite=!!mark?.favorite;
    return <button type="button" className="qx-save" aria-label={(favorite?t('Remove bookmark ','取消收藏 '):t('Bookmark ','收藏 '))+title}
      aria-pressed={favorite} disabled={!bookmarks.isSuccess||mutation.isPending}
      onClick={()=>mutation.mutate({contentId:id,revision:mark?.revision??0,favorite:!favorite})}>
      <Bookmark size={16} fill={favorite?'currentColor':'none'}/>
    </button>;
  };
  const brief=preview && selected.length>0 && <div className="qx-selection">
    <Button type="button" size="xs" onClick={()=>openSelectedReport({
    request:preview.request,subject:subject.id,...(selectedLead?{leadId:selectedLead}:{term:active?.term}),documentIds:selected,
  },preview.onNavigate)}><FileText/>{t('Brief selected items','从所选原文做简报')} · {selected.length}</Button>
    <button type="button" className="qx-action" onClick={clear}>{t('Clear selection','清除勾选')}</button>
    <small>{t('Select within one group at a time.','每份简报选自同一组原文。')}</small>
  </div>;
  const pages=Math.ceil(matches.length/4);
  const index=Math.max(0,Math.min(page,pages-1));
  const saved=subject.documentIds.filter(id=>states.get(id)?.favorite).length;
  return <>
    <div className="qx-tabs" role="group" aria-label={t('Interpretation','查询对象')}>
      {data.subjects.map(item=><button type="button" key={item.id} aria-pressed={item.id===subject.id}
        onClick={()=>{if(subject.id!==item.id){reset();setRaw(false);setSubject(item.id);onSubject?.(item.id);setTerm(undefined);}}}>
        {item.id==='all'?t('Original results','原始结果'):item.label}
        <b>{item.documentIds.length}</b>
      </button>)}
      {bookmarkIds.length>0 && <button type="button" className="qx-bookmarks" disabled={!bookmarks.isSuccess} aria-pressed={savedOnly}
        onClick={()=>{reset();setRaw(false);setSavedOnly(!savedOnly);setTerm(undefined);}}>
        <Bookmark size={13}/>{t('Saved','已收藏')} <b>{bookmarks.isSuccess?saved:'…'}</b>
      </button>}
    </div>
    {bookmarks.isError && <p role="alert">{t('Bookmarks unavailable.','暂时无法读取收藏。')}</p>}
    {mutation.isError && <p role="alert">{t('Could not change bookmark. Check current state.','收藏状态更新失败，请核对最新状态。')}</p>}
    {data.subjects.length>1 && !leads.length && <small className="qx-note">{t('Based on nearby words. Ambiguous items stay in Original results.','按标题和命中附近的词区分对象，含义不明或同时涉及两者的内容仅保留在原始结果。')}</small>}
    {leads.length>0 && <section className="qx-leads" aria-label={t('Discussion leads','讨论线索')}>
      <h3><span>{t('Discussion leads in these results','这批结果里的讨论线索')}
        {allSimulated && <span className="qx-sim">{t('Sample data','模拟资料')}</span>}
        </span>{data.subjects.length>1 && <small>{t('Ambiguous items stay in Original results.','含义不明的材料仅保留在原始结果')}</small>}
      </h3>
      {visible.map(lead=>{
        const evidence=lead.documentIds.flatMap(id=>{
          const document=documents.find(d=>d.id===id);
          const quote=lead.evidence.find(e=>e.documentId===id)?.quote;
          return document?[{document,quote:quote||document.title||document.text}]:[];
        });
        const all=expanded===lead.id;
        return <section key={lead.id} className="qx-lead" data-lead={lead.id}>
          <div>
            <h4>{lead.title}</h4>
            {lead.summary!==evidence[0]?.quote && <p>{lead.summary}</p>}
            {evidence.length===1?<small>{t('Single source','单条原文')}</small>:
              <button type="button" className="qx-action" aria-expanded={all}
                onClick={()=>expand(all?undefined:lead.id)}>
                {all?t('Collapse sources','收起支撑原文'):t('See all sources','展开支撑原文')} · {evidence.length}<ChevronRight size={14}/>
              </button>}
          </div>
          <div>
            {evidence.slice(0,all?undefined:1).map(({document:d,quote})=><div className="qx-quote" key={d.id} data-content-id={d.id}>
              {check(d.id,d.title || quote,lead.id)}
              <button type="button" className="qx-open" onClick={e=>{
                origin.current=e.currentTarget;
                setSourceLead(lead);open(d.id);
              }}>
                <span>{quote}</span>
                <small><span>{!allSimulated && simulated(d) && <em className="qx-sim">{t('Sample data','模拟资料')}</em>}
                  {platformName(d.platform)} · {(d.publishedAt??d.collectedAt).slice(0,10) || t('Undated','日期未知')}</span><b>{t('Read original','核对原文')} →</b></small>
              </button>
              {save(d.id,d.title||quote)}
            </div>)}
            {selectedLead===lead.id && brief}
          </div>
        </section>;
      })}
      <div className="flex flex-wrap items-center gap-x-5">
      {leads.length>3 && <button type="button" className="qx-action qx-toggle" aria-expanded={more}
        disabled={Boolean(selectedStory && leads.indexOf(selectedStory)>=3 && selected.length)}
        onClick={()=>showMore(!more)}><ChevronRight size={14}/>
        {more?t('Show less','收起其他线索'):t('More leads','其余讨论线索')+' · '+(leads.length-3)}
      </button>}
      <button type="button" className="qx-action qx-toggle" aria-expanded={raw}
        disabled={!selectedLead && selected.length>0} onClick={()=>setRaw(!raw)}>
        <ChevronRight size={14}/>{raw?t('Hide list','收起原始列表'):preview?t('Originals and term counts','查看原始列表和词频'):t('Review all sources','查看全部原文')} · {documents.length}
      </button></div>
    </section>}
    {showRaw && <div className={preview?'qx-body':'qx-body qx-body-study'}>
      {preview && <section className="qx-terms" aria-label={t('Associations','关联词')}>
        <h3>{t('Co-occurring terms','同篇词频')}<small>{t('Items','篇数')}</small></h3>
        <div>{links.map(link=><button type="button" key={link.term} aria-pressed={link===active}
          onClick={()=>{setPage(0);if(!selectedLead)clear();setTerm(active===link?undefined:link.term);}}>
          <span>{link.term}</span><b>{link.documentIds.length}</b><ChevronRight size={13}/>
          <i aria-hidden="true" style={{width:100*link.documentIds.length/documents.length+'%'}}/>
        </button>)}</div>
        <small>{links.length?t('Items can appear under several terms.','同一篇可包含多个词。'):t('Not enough context to suggest related terms.','暂无可核对的关联词。')}</small>
      </section>}
      <section className="qx-evidence" aria-label={t('Supporting documents','支撑原文')}>
        <h3 aria-live="polite">
          <span>{active?<button type="button" className="qx-action" onClick={()=>{setPage(0);if(!selectedLead)clear();setTerm(undefined);}}>{active.term}<X size={13}/></button>:subject.label}
          {' · '}{matches.length}{t(' sources',' 篇原文')}</span>
          {!selectedLead && brief}
        </h3>
        {!matches.length && <p>{savedOnly?t('No bookmarks in this selection. Turn off Saved to see all.','当前范围没有已收藏的原文。再次点击已收藏可返回。'):
          t('No matching context here. View the original results.','该对象暂未找到相关语境，可返回原始结果。')}</p>}
        {matches.slice(index*4,index*4+4).map(d=>{
          const title=d.title || d.text.slice(0,72) || d.sourceLabel;
          return <article key={d.id} data-content-id={d.id}>
            {check(d.id,title)}
            <button type="button" className="qx-read" onClick={e=>{origin.current=e.currentTarget;setSourceLead(undefined);open(d.id);}}>
              <small>{platformName(d.platform)}{d.sourceLabel && d.sourceLabel.toLowerCase()!==d.platform?' · '+d.sourceLabel:''} · {d.publishedAt?.slice(0,10) ?? (d.collectedAt?t('Collected ','收录 ')+d.collectedAt.slice(0,10):t('Undated','日期未知'))}</small>
              <strong><Mark text={title} term={active?.term}/></strong>
              {d.title && d.text!==d.title && <span><Mark text={d.text} term={active?.term}/></span>}
              {!preview && <b className="qx-read-link">{t('Read original','核对原文')} →</b>}
            </button>
            {save(d.id,title)}
          </article>;
        })}
        {pages>1 && <div className="qx-line">
          <Button type="button" size="xs" variant="ghost" disabled={!index} onClick={()=>setPage(index-1)}>{t('Previous','上一页')}</Button>
          {index+1} / {pages}
          <Button type="button" size="xs" variant="ghost" disabled={index+1>=pages} onClick={()=>setPage(index+1)}>{t('Next','下一页')}</Button>
        </div>}
      </section>
    </div>}
    {original ? <StudyDocumentReader key={original.id} item={original} label={subject.label} lead={sourceLead?.title}
      quote={quote} close={close}/> : current && preview && <DocumentReader key={current.id} item={current}
      term={quote} label={subject.label} lead={sourceLead?.title} close={close}/>}
  </>;
}

function DocumentReader({item,term,label,lead,close}:{item:QuickDocument;lead?:string;term?:string;label:string;close:()=>void}){
  const {t}=useI18n();
  const detail=useContentDetailQuery(item.id);
  const doc=detail.data?.content;
  const url=safeHttpUrl(doc?.url);
  return <Dialog open onOpenChange={show=>{if(!show)close();}}>
    <DialogContent placement="right" className="qx-reader w-[640px] gap-3 p-5" aria-describedby={undefined}>
      <button className="qx-action" type="button" onClick={close}><ArrowLeft size={16}/>{t('Back to results','返回结果')}</button>
      <small>{label}{lead?' / '+lead:term?' / '+term:''} · {item.sourceLabel} · {item.publishedAt?.slice(0,10) ?? (t('Collected ','收录 ')+item.collectedAt.slice(0,10))}</small>
      <DialogTitle><Mark text={item.title || t('View original','查看原文')} term={term}/></DialogTitle>
      {detail.isError||doc?.availability==='removed'||doc?.availability==='deleted'?<p role="alert">{t('Original unavailable','当前无法访问原文。')}</p>:
        !doc?<p role="status">{t('Loading…','正在读取原文…')}</p>:<>
        <div className="min-h-0 overflow-y-auto whitespace-pre-wrap">
          {doc.textState==='summary' && <p>{t('Stored summary','站内保存的是摘要。')}</p>}
          <Mark text={doc.text||t('No body stored','未保存正文。')} term={term}/>
        </div>
        {url && <a className="qx-action" href={url} rel="noopener noreferrer" target="_blank">{t('Visit source','前往原始页面')}<ArrowUpRight size={15}/></a>}
      </>}
    </DialogContent>
  </Dialog>;
}
