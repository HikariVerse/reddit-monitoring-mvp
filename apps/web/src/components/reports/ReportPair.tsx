import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {ArrowLeft,ArrowRightLeft,ArrowUpRight,ChevronDown,ChevronUp,FileText,RotateCw} from 'lucide-react';
import {formatApiError} from '../../api/hooks';
import {reportsApi,type ReportDetailDto} from '../../api/reports';
import {useI18n} from '../../i18n/translations';
import {compareReports,type Comparison} from '../../lib/compareReports';
import {libraryPath,openFromLibrary,type LibraryState} from '../../lib/reportLibrary';

type T=(en:string,zh:string)=>string;
type Navigate=(to:string)=>void;
const formatDate=(value:string|null,t:T)=>value?value.replace('T',' ').replace(/(:00)?(\.\d+)?Z$/,' UTC'):t('Unspecified','未指定');

function ScopeColumn({report:r,mark,open}:{report:ReportDetailDto;mark:string;open:()=>void}) {
  const {t}=useI18n();
  return <section className={'rl-scope is-'+mark}>
    <button type="button" onClick={open}>
      <span className="rl-mark">{mark}</span><strong>{r.title}</strong><ArrowUpRight size={16}/>
    </button>
    <small>{new Date(r.createdAt).toLocaleString()} · {r.sectionCount} {t('sections','章')} · {r.evidenceCount} {t('saved sources','条保存证据')}</small>
    <p>{r.summary || r.subtitle}</p>
    {r.scopes.length===0&&<p>{t('No saved scope.','报告未保存研究范围。')}</p>}
    {r.scopes.map(s=><div key={s.id} className="rl-scope-row">
      <b>{s.sourceLabel}</b><strong>{s.analyzedCount?.toLocaleString()??'—'} {s.analyzedUnit}</strong>
      <span>{s.query||t('No search term','未限定关键词')}</span>
      <small>{s.requestedWindow?t('Requested','设定窗口'):t('Coverage','资料覆盖')} · {formatDate((s.requestedWindow??s.range)?.from,t)} – {formatDate((s.requestedWindow??s.range)?.to,t)}</small>
      {s.samplingNote&&<small>{s.samplingNote}</small>}
    </div>)}
  </section>;
}

function Measures({data,visit}:{data:Comparison;visit:(index:number,hash:string)=>void}){
  const {t}=useI18n();
  const [all,setAll]=useState(false);
  const {pairs}=data;
  return <section className="rl-measures">
    <h3>{t('Matched measures','同口径指标')} <small>{pairs.length}</small></h3>
    <p>{pairs.length?t('Source, measure, unit, calculation and denominator must match. Bars also require matching queries, sampling notes and window length. Select a value to check its source.','来源、指标、单位、计算方法与分母一致才列入对照。检索词、抽样说明和窗口长度相同时才画同尺度条形。点击数值可回到引用或章节。')
      :t('No measures can be safely paired. Check the sources and methods in each report.','两份报告没有能按同一口径配对的指标。可打开各自报告核对来源、方法和章节。')}</p>
    {pairs.slice(0,all?undefined:6).map(({key,first,second,scale,aligned})=>
      <div key={key} className="rl-measure">
        <div>
          <strong>{first.metric.label}</strong>
          <small>{first.scope.sourceLabel} · {first.basis}</small>
          {!aligned&&<small>{t('Different scope or window','检索、抽样或窗口不同或不完整')}</small>}
        </div>
        {[first,second].map((row,i)=>{
          const mark=i?'B':'A';
          const formatted=row.metric.formatted||row.value.toLocaleString();
          const text=formatted+(row.unit&&!formatted.includes(row.unit)?' '+row.unit:'');
          const hint=row.evidenceId?t('View cited evidence','核对引用'):t('Read the source chapter','回到原章节');
          return <button type="button" key={mark} className={'is-'+mark} title={hint+' · '+row.section}
            aria-label={mark+' '+row.metric.label+' '+text+' '+hint}
            onClick={()=>visit(i,row.evidenceId?'#evidence='+encodeURIComponent(row.evidenceId):'#report-sec-'+row.sectionId)}>
            <span><b>{mark}</b> {text}<ArrowUpRight size={14}/></span>
            {!!scale&&<i aria-hidden="true"><i style={{width:row.value/scale*100+'%'}}/></i>}
            <small>{row.section} · n={row.count?.toLocaleString()??'—'}</small>
          </button>;
        })}
      </div>)}
    {pairs.length>6&&<button type="button" className="rl-link" onClick={()=>setAll(!all)}>
      {all?<ChevronUp size={16}/>:<ChevronDown size={16}/>}{all?t('Show fewer','收起指标'):t('All matched measures','查看全部可比指标')}
    </button>}
  </section>;
}

export function ReportPair({state,go}:{state:LibraryState;go:Navigate}){
  const {t}=useI18n();
  const ids=state.compare!.split(',');
  const pair=useQuery({
    queryKey:['reportPair',state.projectId,...ids], retry:false,gcTime:0,staleTime:0,
    queryFn:async({signal})=>{
      const reports=await Promise.all(ids.map(id=>reportsApi.getReport(id,signal).then(data=>data.report)));
      if(state.projectId&&reports.some(r=>r.projectId!==state.projectId)) throw new Error(t('Select two reports in this project.','请选择本项目内的两份报告。'));
      return {reports,comparison:compareReports(reports[0],reports[1])};
    },
  });
  const result=pair.data;
  const visit=(index:number,hash='')=>go(openFromLibrary(ids[index],state,hash));
  return <div className="rl-pair">
    <header className="rl-head">
      <div>
        <button type="button" className="rl-link" onClick={()=>go(libraryPath({...state,compare:undefined}))}><ArrowLeft size={15}/>{t('Back to list','返回报告列表')}</button>
        <h2>{t('Compare reports','报告对照')}</h2>
      </div>
      {result&&!pair.isError&&<button type="button" className="ds-btn" onClick={()=>go(libraryPath({...state,compare:ids.slice().reverse().join(',')}))}>
        <ArrowRightLeft size={15}/>{t('Swap sides','交换顺序')}
      </button>}
    </header>
    {pair.isError?<div className="rl-empty" role="alert"><FileText size={22}/>
      <b>{t('Both reports must be accessible','需同时拥有两份报告的读取权限')}</b>
      <p>{formatApiError(pair.error)}</p>
      <button className="ds-btn" onClick={()=>void pair.refetch()}><RotateCw size={15}/>{t('Retry','重新读取')}</button>
    </div>:!result?<p role="status">{t('Checking data access and matching measures…','正在复核资料访问权限并匹配指标…')}</p>:<>
      <p className="rl-note">{result.comparison.sameScope?t('The recorded scope matches. Check the data versions and sampling before drawing conclusions.','两份报告保存的来源和范围相同。判断变化前请再核对数据版本及抽样条件。')
        :t('The recorded scope differs. Read each sample separately. A difference in size alone does not establish a trend.','两份报告的资料范围不同或不完整。请分开阅读各自样本，数量差异不足以判断趋势。')}</p>
      <div className="rl-columns">
        {result.reports.map((r,i)=><ScopeColumn key={r.id} report={r} mark={i?'B':'A'} open={()=>visit(i)}/>)}
      </div>
      <Measures data={result.comparison} visit={visit}/>
    </>}
  </div>;
}
