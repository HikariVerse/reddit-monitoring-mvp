import {useEffect,useRef,useState} from 'react';
import {
  ArrowRight,ArrowUpRight,BookOpen,CalendarClock,ChevronLeft,ChevronRight,Download,
  FileBarChart,Files,FilePenLine,FolderOpen,Plus,RotateCw,Search,Trash2,X,
} from 'lucide-react';
import {
  reportsApi,useDeleteReportMutation,useReportDraftsQuery,useReportsListQuery,
  type ReportSummaryDto,type ReportTemplateType,
} from '../../api/reports';
import {formatApiError} from '../../api/hooks';
import {useI18n} from '../../i18n/translations';
import {libraryPath,openFromLibrary,parseLibrary,type LibraryState} from '../../lib/reportLibrary';
import {useAssistantSelection} from '../../lib/assistantContext';
import {Dialog,DialogContent,DialogDescription,DialogFooter,DialogTitle} from '../ui/dialog';
import {ReportPair} from './ReportPair';
import {ReportThumbnail} from './ReportThumbnail';
import './report-library.css';

type Navigate=(path:string,options?:{replace?:boolean})=>void;
type T=(en:string,zh:string)=>string;
const colors={commerce:'#1f7471',industry:'#426d9f',social:'#7667b0',custom:'#996128'};
const templates=(t:T)=>({
  industry:t('Industry briefing','行业情报简报'),commerce:t('Market research','电商市场研究'),
  social:t('Social listening','社媒舆情洞察'),custom:t('Custom research','自定义研究报告'),
});
const modes=(t:T)=>({
  llm_verified:t('Validated AI summary','AI 归纳已校验'),partial_llm:t('Partial AI summary','部分 AI 归纳'),
  pure_data:t('Data only','纯数据统计版'),
});
const asDate=(value:string)=>new Date(value).toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'});

function SearchBox({value,apply}:{value:string;apply:(q:string)=>void}) {
  const {t}=useI18n();
  const [draft,setDraft]=useState(value);
  const [previous,setPrevious]=useState(value);
  if (value!==previous) {
    setPrevious(value);
    setDraft(value);
  }
  const [composing,setComposing]=useState(false);
  useEffect(()=>{
    if(composing || draft.trim()===value)return;
    const id=window.setTimeout(()=>apply(draft.trim()),350);
    return ()=>window.clearTimeout(id);
  },[apply,draft,value,composing]);
  return <form className="rl-search" role="search" onSubmit={e=>{e.preventDefault();if(!composing)apply(draft.trim());}}>
    <Search size={16}/>
    <input type="search" value={draft} maxLength={120} aria-label={t('Search reports','搜索研究报告')}
      placeholder={t('Search titles and summaries','搜索标题或摘要')}
      onCompositionStart={()=>setComposing(true)} onCompositionEnd={()=>setComposing(false)}
      onChange={e=>setDraft(e.target.value)}/>
    {draft&&<button type="button" aria-label={t('Clear search','清除搜索词')} onClick={()=>{setDraft('');apply('');}}><X size={15}/></button>}
  </form>;
}

function Drafts({go}:{go:Navigate}) {
  const {t}=useI18n();
  const drafts=useReportDraftsQuery(true);
  if(drafts.isError)return <button className="rl-link" onClick={()=>void drafts.refetch()}><RotateCw size={15}/>{t('Retry loading drafts','重新读取草稿')}</button>;
  if(!drafts.data?.drafts.length)return null;
  return <details className="rl-drafts">
    <summary><FilePenLine size={16}/>{t('Saved drafts','未完成的草稿')} ({drafts.data.drafts.length}) <ChevronRight size={16}/></summary>
    {drafts.data.drafts.map(d=><button key={d.id} onClick={()=>go('/reports/new?draftId='+d.id)}>
      <span>{d.title||t('Untitled draft','未命名草稿')}</span>
      <small>{templates(t)[d.template]} · {asDate(d.updatedAt)}</small>
      {t('Resume','继续编辑')}<ArrowRight size={15}/>
    </button>)}
  </details>;
}

function Library({state:s,go}:{state:LibraryState;go:Navigate}){
  const {t}=useI18n();
  const [selected,setSelected]=useState<string[]>([]);
  const [remove,setRemove]=useState<ReportSummaryDto|null>(null);
  const [deleted,setDeleted]=useState(false);
  const heading=useRef<HTMLHeadingElement>(null);
  const mutation=useDeleteReportMutation();
  const query=useReportsListQuery({template:s.template,search:s.search,projectId:s.projectId,mode:s.mode,
    origin:s.origin,before:s.before,after:s.after,limit:12});
  const reports=query.data?.reports??[];
  const create=s.projectId?'/reports/new?from=project&projectId='+s.projectId:'/reports/new';
  const filters=Boolean(s.search||s.template||s.mode||s.origin);
  const paging=Boolean(s.before||s.after);
  const change=(updates:Partial<LibraryState>)=>go(libraryPath({...s,before:undefined,after:undefined,...updates}),{replace:true});
  const seek=(updates:Partial<LibraryState>)=>{
    go(libraryPath({...s,before:undefined,after:undefined,...updates}));
    heading.current?.scrollIntoView({block:'start'});
    heading.current?.focus({preventScroll:true});
  };
  const reset=()=>go(libraryPath({projectId:s.projectId}),{replace:true});
  const pick=(id:string)=>setSelected(prev=>prev.includes(id)?prev.filter(x=>x!==id):prev.length<2?[...prev,id]:prev);
  const origin={scheduled:t('Scheduled','计划生成'),manual:t('On demand','按需生成')};
  const hasSelection=selected.length>0;
  useAssistantSelection(s.projectId?'/projects':'/reports',{
    q:s.search,projectId:s.projectId,compare:selected.length===2?selected.join(','):undefined,
  });

  return <>
    <header className="rl-head rl-library-head">
      <div>
        <h2 ref={heading} tabIndex={-1}>{s.projectId?t('Project reports','本项目研究报告'):t('My research reports','我的研究报告')}</h2>
        <p>{t('Choose two reports to compare measures and review the evidence.','勾选两份报告，可对照研究范围、指标和原始证据。')}</p>
      </div>
      <div>
        <button className="rl-link" type="button" onClick={()=>go('/docs?guide=reports')}><BookOpen size={15}/>{t('Guide','使用指南')}</button>
        <button className="ds-btn" type="button" onClick={()=>go(create)}><Plus size={16}/>{t('New report','新建报告')}</button>
      </div>
    </header>
    {!s.projectId&&<Drafts go={go}/>}
    <div className="rl-controls">
      <SearchBox value={s.search??''} apply={q=>change({search:q})}/>
      <select className="wb-select" aria-label={t('Report type','报告类型')} value={s.template??''}
        onChange={e=>change({template:e.target.value as ReportTemplateType})}>
        <option value="">{t('All templates','全部报告类型')}</option>
        {Object.entries(templates(t)).map(([value,label])=><option key={value} value={value}>{label}</option>)}
      </select>
      <select className="wb-select" aria-label={t('Analysis mode','分析方式')} value={s.mode??''}
        onChange={e=>change({mode:e.target.value as LibraryState['mode']})}>
        <option value="">{t('All analysis modes','全部分析方式')}</option>
        {Object.entries(modes(t)).map(([value,label])=><option key={value} value={value}>{label}</option>)}
      </select>
      <select className="wb-select" aria-label={t('Report origin','生成方式')} value={s.origin??''}
        onChange={e=>change({origin:e.target.value as LibraryState['origin']})}>
        <option value="">{t('All origins','全部生成方式')}</option>
        {Object.entries(origin).map(([value,label])=><option key={value} value={value}>{label}</option>)}
      </select>
      {filters&&<button type="button" className="rl-link" onClick={reset}>{t('Reset','重置')}</button>}
    </div>
    {deleted&&<div className="rl-banner" role="status">{t('Report deleted.','已删除报告。')}<button onClick={()=>setDeleted(false)}>{t('Dismiss','关闭')}</button></div>}
    {hasSelection&&<div className="rl-selected">
      <Files size={17}/><span aria-live="polite">{selected.length===1?
        t('Choose another report, even on a different page.','再选一份报告，可跨页选择。'):t('Two reports selected','已选择两份报告')}</span>
      <button type="button" className="rl-link" onClick={()=>setSelected([])}>{t('Clear','清空选择')}</button>
      <button type="button" className="ds-btn ds-btn--brand" disabled={selected.length!==2}
        onClick={()=>go(libraryPath({...s,compare:selected.join(',')}))}>{t('Compare','开始对照')}<ArrowRight size={14}/></button>
    </div>}
    {query.isPending?<p role="status" className="rl-empty">{t('Loading reports…','正在读取研究报告…')}</p>:query.isError?
      <div className="rl-empty" role="alert"><b>{formatApiError(query.error)}</b>
        <button className="ds-btn" onClick={()=>void query.refetch()}><RotateCw size={15}/>{t('Retry','重新读取')}</button></div>:
      !reports.length?<div className="rl-empty">
        <FileBarChart size={28}/>
        <b>{paging?t('There are no more reports here','这一页没有可读报告'):filters?t('No matching reports','没有符合筛选的报告'):
          s.projectId?t('This project has no reports yet','当前项目尚未生成研究报告'):t('Your first report will appear here','尚未保存任何研究报告')}</b>
        <p>{paging||filters?t('Try the first page or change your filters.','返回第一页，或调整搜索词和筛选条件。'):
          t('Choose material and review the plan. Each report links back to its sources.','选择研究资料并核对生成方案，成稿后可在这里回查引用和导出。')}</p>
        <button className="ds-btn" onClick={()=>paging?seek({}):filters?reset():go(create)}>
          {paging?t('First page','回到第一页'):filters?t('Clear filters','清除筛选'):t('Create a report','创建第一份报告')}</button>
      </div>:<div className="rl-list">
        {reports.map(r=>{
          const checked=selected.includes(r.id);
          const open=openFromLibrary(r.id,s);
          return <article className={'rl-item'+(checked?' is-picked':'')} key={r.id}>
            <input type="checkbox" aria-label={t('Compare ','对照 ')+r.title} checked={checked}
              disabled={selected.length>=2&&!checked} onChange={()=>pick(r.id)}/>
            <ReportThumbnail template={r.template} accent={colors[r.template]}/>
            <div className="rl-copy">
              <div className="rl-meta">
                <span>{templates(t)[r.template]}</span>
                <time dateTime={r.createdAt} title={new Date(r.createdAt).toLocaleString()}>{asDate(r.createdAt)}</time>
                <span>{modes(t)[r.mode]}</span>
                {r.scheduleId&&<span><CalendarClock size={13}/>{origin.scheduled}</span>}
              </div>
              <a href={open} onClick={e=>{if(!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey){e.preventDefault();go(open);}}}>
                <strong>{r.title}</strong><ArrowUpRight size={15}/>
              </a>
              {(r.summary||r.subtitle)&&<p>{r.summary||r.subtitle}</p>}
              <div className="rl-base">
                {r.sampleSummary&&<small title={r.sampleSummary}>{r.sampleSummary}</small>}
                <span>{r.sectionCount} {t('sections','章')} · {r.evidenceCount} {t('saved sources','条保存证据')}</span>
              </div>
            </div>
            <div className="rl-actions">
              {r.projectId&&!s.projectId&&<button type="button" className="rl-link" onClick={()=>go('/projects?view=summary&projectId='+r.projectId)}>
                <FolderOpen size={15}/>{t('Project','继续研究')}</button>}
              <a className="rl-link" href={reportsApi.exportUrl(r.id)} download><Download size={15}/>{t('Export HTML','导出 HTML')}</a>
              <button type="button" className="rl-remove" aria-label={t('Delete ','删除报告 ')+r.title} title={t('Delete report','删除报告')}
                onClick={()=>{mutation.reset();setRemove(r);}}><Trash2 size={15}/></button>
            </div>
          </article>;
        })}
      </div>}
    {!query.isError&&reports.length>0&&<footer className="rl-pages">
      <span>{t('Newest first','按生成时间倒序')} · {t('On this page','本页')} {reports.length} {t('reports','份')}</span>
      {paging&&<button className="rl-link" onClick={()=>seek({})}>{t('First','首页')}</button>}
      {(paging||query.data?.nextCursor)&&<>
        <button className="ds-btn" disabled={!query.data?.previousCursor} onClick={()=>seek({after:query.data!.previousCursor!})}><ChevronLeft size={14}/>{t('Newer','上一页')}</button>
        <button className="ds-btn" disabled={!query.data?.nextCursor} onClick={()=>seek({before:query.data!.nextCursor!})}>{t('Older','下一页')}<ChevronRight size={14}/></button>
      </>}
    </footer>}
    <Dialog open={Boolean(remove)} onOpenChange={open=>{if(!open&&!mutation.isPending)setRemove(null);}}>
      <DialogContent>
        <DialogTitle>{t('Delete report?','删除这份报告？')}</DialogTitle>
        <DialogDescription>
          {remove?.title} · {t('You will lose access to this report. Already downloaded files will remain on the device.','删除后将无法再打开这份报告。已经下载到设备的离线文件仍会保留。')}
        </DialogDescription>
        {mutation.isError&&<div role="alert">{formatApiError(mutation.error)}</div>}
        <DialogFooter>
          <button type="button" className="ds-btn" disabled={mutation.isPending} onClick={()=>setRemove(null)}>{t('Cancel','取消')}</button>
          <button type="button" className="ds-btn rl-confirm" disabled={mutation.isPending||!remove}
            onClick={()=>remove&&mutation.mutate(remove.id,{onSuccess:()=>{
              setSelected(prev=>prev.filter(x=>x!==remove.id));setRemove(null);setDeleted(true);
              if(paging&&reports.length===1)seek({});
            }})}>{mutation.isPending?t('Deleting…','删除中…'):t('Delete report','确认删除')}</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}

export function ReportLibraryView({projectId,onNavigate:go}:{projectId?:string;onNavigate:Navigate}) {
  const state=parseLibrary(window.location.search,projectId);
  return <div className="report-library">
    {state.compare?<ReportPair key={state.compare} state={state} go={go}/>:<Library key={projectId} state={state} go={go}/>}
  </div>;
}
