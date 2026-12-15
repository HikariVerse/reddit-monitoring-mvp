import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Clock3, RefreshCw } from 'lucide-react';
import type { HistoryItems, HistoryItemsQuery, ProjectChangeQuery, ProjectChanges, ProjectHistoryItem } from '../../../../../packages/contracts/src/project-changes';
import type { Project } from '../../contracts/api';
import { liveFetch } from '../../api/client';
import { useI18n } from '../../i18n/translations';
import { utcLabel } from '../../lib/researchActivity';

type Props={project:Project;actorId:string;go:(path:string)=>void};
type Category=ProjectChangeQuery['category'];
const day=86400000;
const iso=(ms:number)=>new Date(ms).toISOString();

type Group=HistoryItemsQuery['group'];
type OpenItem={onOpen:(id:string)=>void};

function HistorySamples({projectId,actorId,from,to,counts,onOpen}:OpenItem & {
  projectId:string;actorId:string;from:string;to:string;counts:Record<Group,number>
}){
  const {t}=useI18n();
  const [group,select]=useState<Group>();
  const [offset,page]=useState(0);
  const labels:Record<Group,string>={added:t('Added','新增'),retained:t('Shared','重合'),absent:t('Left out','未再纳入')};
  const params=new URLSearchParams({from,to,group:group ?? 'added',offset:String(offset)});
  const query=useQuery({
    queryKey:['project-input-diff',actorId,projectId,params.toString()],
    queryFn:({signal})=>liveFetch<HistoryItems>('/explore/projects/'+projectId+'/history/items?'+params,{signal}),
    gcTime:0,retry:false,enabled:Boolean(group),refetchOnWindowFocus:'always',
  });
  const data=query.isError || query.isFetching?undefined:query.data;
  return <section aria-label={t('Online candidate changes','在线候选资料变化')}>
    <div className="ra-pills">
      {t('Online candidates','在线候选资料')}
      {(Object.keys(labels) as Group[]).map(k=><button type="button" key={k} disabled={!counts[k]} aria-pressed={group===k}
        onClick={()=>{select(k===group?undefined:k);page(0);}}>{labels[k]} {counts[k]}</button>)}
    </div>
    {group && (query.isError?<p role="alert">{t('Items unavailable. Reopen comparison to check access.','原文暂不可用，请重新打开对比以核对权限。')}</p>:
      !data?<p role="status">{t('Loading items…','正在读取原文…')}</p>:
      <>
        {data.items.map(item=><button key={item.id} type="button" className="ra-entry" onClick={()=>onOpen(item.id)}>
          {item.label || t('Open item','查看原文')} ↗
          <span>{item.platform.toUpperCase()} · {item.published?utcLabel(item.published)+' UTC':t('Date unknown','日期待核')}</span>
        </button>)}
        {data.count>5 && <div className="ra-pills">
          <button type="button" disabled={!offset} onClick={()=>page(offset-5)}>{t('Prev','上一页')}</button>
          {offset/5+1} / {Math.ceil(data.count/5)}
          <button type="button" disabled={offset+5>=data.count || offset+5>100000} onClick={()=>page(offset+5)}>{t('Next','下一页')}</button>
        </div>}
      </>)}
  </section>;
}

export function ProjectHistory({project,actorId,go,onOpen}:Props & OpenItem){
  const {t}=useI18n();
  const [open,setOpen]=useState(false);
  const [selected,select]=useState('');
  const history=useQuery({
    queryKey:['project-history',actorId,project.id,project.study_snapshot?.studyId],
    queryFn:({signal})=>liveFetch<{studies:ProjectHistoryItem[]}>('/explore/projects/'+project.id+'/history',{signal}),
    gcTime:0,retry:false,enabled:open,refetchOnWindowFocus:'always',
  });
  const [latest,...others]=open && !history.isError && !history.isFetching ? history.data?.studies ?? [] : [];
  const old=others.find(i=>i.studyId===selected) ?? others[0];
  const sampleText=(item:ProjectHistoryItem)=>item.scopes.map(s=>s.label.toUpperCase()+' · '+s.analyzed+' '+
    (s.unit==='article_event'?t('events','事件'):t('items','条'))+(s.sampled?t(' sampled','（抽样）'):'')).join(' / ');
  return <>
    <button type="button" className="ra-link" aria-expanded={open} onClick={()=>setOpen(!open)}>
      {open?t('Close comparison','收起对比'):t('Compare analyses','对比历史分析')}
    </button>
    {open && <div className="ra-comparison">
      {history.isError?<button type="button" className="ra-link" onClick={()=>void history.refetch()}>{t('Retry comparison','重试对比')}</button>:
      history.isFetching?<p role="status">{t('Checking access…','正在校验历史分析的可见范围…')}</p>:
      !old?<p>{t('No comparable analysis among your five latest unexpired snapshots.','最近五份未过期的分析中，暂无可供对照的历史快照。')}</p>:
      <>
        <label>{t('Compare latest with','选择对照分析')}
          <select value={old.studyId} onChange={e=>select(e.target.value)}>{others.map(item=>
            <option key={item.studyId} value={item.studyId}>{utcLabel(item.generatedAt)} UTC · {item.query || item.label}</option>)}</select>
        </label>
        {[old,latest].map((item,index)=><button key={item.studyId} type="button" className="ra-entry" onClick={()=>go('/explore?studyId='+encodeURIComponent(item.studyId))}>
          {index?t('Latest','最新'):t('Earlier','对照')} · {utcLabel(item.generatedAt)} UTC · {item.query || item.label} ↗
          <span>{sampleText(item) || t('No analyzed platforms','没有可用的平台样本')}</span>
        </button>)}
        {!old.samePlan && <p>{t('Analysis settings differ. Review the scope before comparing.','两次分析条件不同，请先核对范围。')}</p>}
        {old.overlap && <HistorySamples key={old.studyId+latest.studyId} from={old.studyId} to={latest.studyId}
          projectId={project.id} actorId={actorId} counts={old.overlap} onOpen={onOpen}/>}
        <p>{t('Samples describe coverage only. Input changes exclude archive documents and do not indicate changes in demand.',
          '样本量反映分析覆盖范围，无法单凭数量判断需求变化。候选资料对照不含归档。')}</p>
        <button type="button" className="ra-link" onClick={()=>go('/reports/new?'+new URLSearchParams({studyId:old.studyId,projectId:project.id}))}>
          {t('Draft report from earlier snapshot','用对照快照起草报告')} <ArrowUpRight size={13}/>
        </button>
      </>}
    </div>}
  </>;
}

function readCheckpoint(key:string){
  try {
    const saved=Number(localStorage.getItem(key));
    return Number.isSafeInteger(saved) && saved>0 && saved<=Date.now()?saved:0;
  } catch {return 0;}
}

export function ProjectArrivals({project,actorId,go,onOpen}:Props & OpenItem){
  const {t}=useI18n();
  const key='siftline:review:'+actorId+':'+project.id+':'+project.revision;
  const [checkpoint,setCheckpoint]=useState(()=>readCheckpoint(key));
  const [localOnly,setLocalOnly]=useState(false);
  const [to,endAt]=useState(()=>Date.now());
  const [requested,setRange]=useState('7');
  const [category,choose]=useState<Category>('all');
  const [offset,setOffset]=useState(0);
  const [expanded,expand]=useState(false);
  const snapshot=Date.parse(project.study_snapshot?.generatedAt ?? '');
  const valid=(time:number)=>time<=to && time>to-365*day;
  const range=(requested==='checkpoint' && !valid(checkpoint)) || (requested==='snapshot' && !valid(snapshot))?'7':requested;
  const from=range==='checkpoint'?checkpoint:range==='snapshot'?snapshot:to-Number(range)*day;
  const reset=(next:string)=>{setRange(next);endAt(Date.now());choose('all');setOffset(0);};
  const mark=(at:number)=>{
    try {
      if(at)localStorage.setItem(key,String(at));else localStorage.removeItem(key);
      setLocalOnly(false);
    } catch {setLocalOnly(true);}
    setCheckpoint(at);
    if(range==='checkpoint')reset(at?'checkpoint':'7');
  };
  const params=new URLSearchParams({from:iso(from),to:iso(to),category,offset:String(offset)});
  const query=useQuery({
    queryKey:['project-arrivals',actorId,project.id,project.revision,params.toString()],
    queryFn:({signal})=>liveFetch<ProjectChanges>('/projects/'+project.id+'/changes?'+params,{signal}),
    gcTime:0,retry:false,refetchOnWindowFocus:'always',enabled:from<to,
  });
  const data=query.isError ? undefined : query.data;
  const labels:Record<Category,string>={all:t('All new','本期新增'),published:t('Published this period','本期发布'),
    older:t('Earlier posts','补入旧文'),undated:t('Date uncertain','日期待核'),previous:t('Previous period','上期')};
  return <section className="ra-card ra-arrivals" aria-label={t('Material changes','资料变化')}>
    <div className="ra-top">
      <h2><Clock3 size={16}/>{t('Material changes','资料变化')}</h2>
      <div className="ra-line">
        <select aria-label={t('Review window','核对时段')} value={range} onChange={e=>reset(e.target.value)}>
          <option value="7">{t('Last 7 days','近 7 天')}</option><option value="30">{t('Last 30 days','近 30 天')}</option>
          {valid(snapshot) && <option value="snapshot">{t('Since latest analysis','最近分析以来')}</option>}
          {valid(checkpoint) && <option value="checkpoint">{t('Since last check','上次核对以来')}</option>}
        </select>
        <button type="button" className="ra-link" aria-label={t('Refresh changes','刷新资料变化')} onClick={()=>reset(range)}><RefreshCw size={14}/></button>
      </div>
    </div>
    {!data?<p role="status" className="ra-placeholder">{query.isError?t('Could not load changes. Refresh to retry.','资料变化暂不可用，请刷新重试。'):from>=to?t('No new time elapsed.','请稍后刷新。'):t('Checking materials…','正在核对资料…')}</p>:
      <>
        <div className="ra-count">
          <strong>{data.current.toLocaleString()}</strong> {t('new online items','条新增在线资料')}
          <span>{t('Previous equal window','上个等长时段')} {data.previous.toLocaleString()} {t('items','条')}</span>
          <button type="button" className="ra-link" aria-expanded={expanded} onClick={()=>expand(!expanded)}>
            {expanded?t('Collapse','收起明细'):t('Review items','核对原文')}
          </button>
        </div>
        {!expanded?<p className="ra-placeholder">{labels.published} {data.published} · {labels.older} {data.older} · {labels.undated} {data.undated}</p>:
          <>
            <p className="ra-placeholder">{utcLabel(data.from)} — {utcLabel(data.to)} UTC<br/>
              {t('Previous start','上期起点')} {utcLabel(data.previousFrom)} UTC · {data.batchMode?
                t('First inclusion in currently enabled, visible batches.','按当前可见的启用批次首次纳入时间去重。'):
                t('First discovery in currently visible sources.','按当前可见来源首次获取时间去重。')}
              {t(' Excludes archives.','不计归档。')}
            </p>
            {data.platforms.length>1 && <p className="ra-placeholder">{t('Current / previous','本期 / 上期')} · {data.platforms.map(p=>p.platform.toUpperCase()+' '+p.current+' / '+p.previous).join(' · ')}</p>}
            <div className="ra-pills">{(Object.keys(labels) as Category[]).map(k=><button key={k} type="button" aria-pressed={k===category}
              onClick={()=>{choose(k);setOffset(0);}}>{labels[k]} {data[k==='all'?'current':k]}</button>)}</div>
            {data.items.map(item=><button className="ra-entry" key={item.id} type="button" onClick={()=>onOpen(item.id)}>
              {item.label || t('Open item','查看原文')} ↗
              <span>{item.platform.toUpperCase()} · {t('Added','纳入')} {utcLabel(item.arrived)} · {t('Published','发布')} {item.published?utcLabel(item.published):'—'} UTC</span>
            </button>)}
            {!data.items.length && <p className="ra-placeholder">{t('No matching materials on this page.','本页暂无匹配资料。')}</p>}
            {(offset>0 || data.count>6) && <div className="ra-pills">
              <button type="button" disabled={!offset} onClick={()=>setOffset(offset-6)}>{t('Prev','上一页')}</button>
              {offset/6+1} / {Math.max(1,Math.ceil(data.count/6))}
              <button type="button" disabled={offset+6>=data.count || offset+6>100000} onClick={()=>setOffset(offset+6)}>{t('Next','下一页')}</button>
            </div>}
            <div className="ra-foot">
              <button type="button" className="ra-link" onClick={()=>mark(to)}>{t('Mark checked through ','标记已核对至 ')}{utcLabel(data.to)} UTC</button>
              <button type="button" className="ra-link" onClick={()=>go('/settings?tab=automation&'+new URLSearchParams({projectId:project.id,topic:project.name,hours:'168'}))}>{t('Plan recurring report','设置周期报告')} ↗</button>
              {!!checkpoint && <span>{localOnly?t('Session only','仅当前页面'):t('This browser','此浏览器')} · {utcLabel(iso(checkpoint))} UTC
                <button type="button" className="ra-link" onClick={()=>mark(0)}>{t('Clear checkpoint','清除核对记录')}</button>
              </span>}
            </div>
          </>}
      </>}
  </section>;
}
