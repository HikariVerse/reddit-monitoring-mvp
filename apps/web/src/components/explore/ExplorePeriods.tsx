import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { ArrowRight, CalendarRange, ChevronDown } from 'lucide-react';
import type { ExploreAnalyzeResponse } from '../../../../../packages/contracts/src/explore';
import { seriesForComparison, type PeriodComparison, type ComparisonSide, type ComparisonDay, type ChangeRow } from '../../../../../packages/contracts/src/period-comparison';
import { liveFetch } from '../../api/client';
import { formatApiError } from '../../api/hooks';
import { useI18n } from '../../i18n/translations';
import './periods.css';

type Props={study:ExploreAnalyzeResponse;onEvidence:(id:string,title:string)=>void};
export function ExplorePeriods({study,onEvidence}:Props) {
  const series=seriesForComparison(study);
  if(!series)return null;
  return <Periods key={study.studyId} study={study} onEvidence={onEvidence} dates={series.dates}/>;
}

function Periods({study,onEvidence,dates}:Props & {dates:string[]}) {
  const {t}=useI18n();
  const [renderNow]=useState(()=>Date.now());
  const [end,setEnd]=useState(dates.at(-1)!);
  const [days,setDays]=useState(dates.length>13?7:dates.length>5?3:1);
  const lifecycle=study.panels.flatMap(p=>p.metrics).find(metric=>metric.metric_id==='SL17')?.data.lifecycles;
  const peaks=Array.isArray(lifecycle)?[...new Set(lifecycle.map(row=>String(row?.peak)).filter(date=>dates.includes(date)))].sort().reverse().slice(0,5):[];
  const request=useMutation({mutationFn:(target:{days:number;end:string})=>liveFetch<PeriodComparison>('/explore/periods',{
    method:'POST',body:JSON.stringify({studyId:study.studyId,...target}),
  })});
  const data=request.data;
  const all=data?[...data.before.days,...data.after.days]:[];
  const peak=all.find(d=>d.date===data?.peak);
  const height=Math.max(1,...all.map(d=>d.count??0));
  const exact=data && data.before.total!=null && data.after.total!=null && (!data.sampled || data.basis==='archive');
  function inspect(day:ComparisonDay,label='') {
    if(day.evidenceId)onEvidence(day.evidenceId,day.date+' UTC · '+t('Day sample','当日样本')+(label?' · '+label:''));
  }
  function period(side:ComparisonSide,label:string) {
    return <section>
      <div className="ep-span"><strong>{label}</strong><span>{side.days[0].date}{side.days.length>1?' — '+side.days.at(-1)!.date:''}</span></div>
      <div className="ep-value"><b>{side.observed?.toLocaleString()??'—'}</b>
        {t('observed · ','已记录 · ')}{t('complete days ','完整天数 ')}{side.complete}/{side.days.length}
        {side.missing>0 && <em>{t('Missing ','缺测 ')}{side.missing}</em>}
      </div>
      <div className="ep-bars">
        {side.days.map(day=><button key={day.date} type="button" data-coverage={day.coverage}
          aria-label={day.date+' UTC · '+(day.count===null?t('Missing','缺测'):String(day.count))+(day.evidenceId?t(' · Open sample',' · 查看样本'):'')}
          disabled={!day.evidenceId} onClick={()=>inspect(day)}
          title={day.date+' UTC · '+(day.coverage==='complete'?t('Complete','完整'):day.coverage==='partial'?t('Partial','不完整'):t('Missing','缺测'))+
            ' · '+t('Sample','样本')+' '+(day.sample??'—')}>
          <span>{day.count?.toLocaleString()??'—'}</span>
          <i style={{height:day.count?Math.max(3,day.count/height*58):day.count===0?1:12}}/>
          <time dateTime={day.date}>{day.date.slice(5)}</time>
        </button>)}
      </div>
    </section>;
  }
  function rows(items:ChangeRow[],title:string) {
    if(!data || !items.length)return null;
    return <section className="ep-table"><h4>{title}</h4>{items.map(item=>{
      const a=data.before.days.find(d=>d.date===item.beforeDate),b=data.after.days.find(d=>d.date===item.afterDate);
      return <div key={item.label}><b>{item.label}</b>
        <button type="button" disabled={!a} onClick={()=>a&&inspect(a,item.label)}>{item.before}/{data.before.reviewed}</button>
        <ArrowRight size={13}/>
        <button type="button" disabled={!b} onClick={()=>b&&inspect(b,item.label)}>{item.after}/{data.after.reviewed}</button>
      </div>;
    })}</section>;
  }
  return <details className="explore-periods">
    <summary><CalendarRange size={17}/><strong>{t('Compare periods','比较前后两期')}</strong>
      <span>{study.sourceProfile.sourceLabel} · {t('Volume, sources and topics','数量、来源和话题变化')}</span><ChevronDown size={15}/></summary>
    <div className="ep-content">
      {peaks.length>0 && <div className="ep-lead">
        <span>{t('Start the later period at a detected peak','本期从异常峰值日开始')}</span>
        {peaks.map(peak=>{
          const target=[7,3,1].filter(n=>n<=days).find(n=>Date.parse(peak)+(n-1)*86400000<=Date.parse(dates.at(-1)!))??1;
          const until=new Date(Date.parse(peak)+(target-1)*86400000).toISOString().slice(0,10);
          return <button key={peak} type="button" disabled={request.isPending} onClick={()=>{
            setEnd(until);setDays(target);request.mutate({days:target,end:until});
          }}>{peak} · {t(target+'d each','各 '+target+' 天')}</button>;
        })}
      </div>}
      <form onSubmit={e=>{e.preventDefault();request.mutate({days,end})}}>
        <label>{t('Through (UTC)','截至日期（UTC）')}<input type="date" required value={end} min={dates[0]} max={dates.at(-1)}
          onChange={e=>{setEnd(e.target.value);request.reset()}}/></label>
        <label>{t('Days per period','每期天数')}<select value={days} onChange={e=>{setDays(Number(e.target.value));request.reset()}}>
          {[1,3,7].map(n=><option value={n} key={n}>{n} {t('days','天')}</option>)}
        </select></label>
        <button className="ds-btn" disabled={request.isPending}>{request.isPending?t('Comparing…','正在核对…'):t('Compare','开始对照')}</button>
      </form>
      {request.error && <p role="alert">{formatApiError(request.error)}</p>}
      {data && <>
        <div className="ep-caption" role="status">
          <strong>{data.basis==='archive'?t('Archive matches','归档命中帖'):t('Analyzed sample','分析样本')}</strong>
          {exact?t('Later minus earlier ','本期减上期 ')+(data.after.total!-data.before.total!):
            t('Partial coverage or sampling. Growth is not estimated.','存在缺测、部分覆盖或抽样，不推算增长率。')}
        </div>
        <div className="ep-pair">
          {period(data.before,t('Earlier','上期'))}{period(data.after,t('Later','本期'))}
        </div>
        <p>{t('Striped bars indicate partial data. Dashes indicate missing data. Open a bar to check the day’s sample.','斜纹表示部分覆盖，横线表示缺测。点击柱条回查当日样本。')}
          {data.basis==='archive'&&t(' The sample does not cover every archive match.','可回查样本不一定覆盖全部归档命中。')}</p>
        {peak && <div className="ep-lead">
          <strong>{peak.date} · {t('Most recorded in this comparison','对照期内记录最多')}</strong>
          {peak.evidenceId && <button type="button" onClick={()=>inspect(peak)}>{t('Read day sample','核对当日原文')}</button>}
          {Date.parse(peak.date)+86400000<=renderNow && <a target="_blank" rel="noopener noreferrer"
            href={'/app/feed?scope=info&view=digest&date='+new Date(Date.parse(peak.date)+86400000).toISOString().slice(0,10)}>
            {t('Check the same day’s news ↗','查同期资讯早报 ↗')}</a>}
        </div>}
        {peak && <p>{t('Check for a product update or repeat coverage. News is a separate source and cannot establish causality.',
          '可交叉核对产品更新、集中转载或渠道变化。同期早报使用独立来源，时间相近无法证明因果。')}</p>}
        {(!data.before.reviewed || !data.after.reviewed) && <p>{t('One period lacks evidence. Widen the time range before comparing sources or terms.',
          '至少一期没有可回查的样本。请扩大研究范围后再比较来源和词项。')}</p>}
        <p>{t('Reviewed samples','核对样本')} {data.before.reviewed} → {data.after.reviewed} · {t('Communities or domains','社区或域名')} {data.before.sources} → {data.after.sources}
          {' · '}{t('In both','两期共有')} {data.commonSources} · {t('Unassigned items','来源不明的样本')} {data.before.unassigned} → {data.after.unassigned}</p>
        {data.sourceMixChanged && <p>{t('Source membership differs. Check coverage before interpreting topic changes.','两期出现的来源不同。词项变化可能来自资料构成，请先核对渠道和收录范围。')}</p>}
        {!!data.before.reviewed && !!data.after.reviewed && <div className="ep-pair">{rows(data.sources,t('Community or domain','社区或域名'))}{rows(data.terms,t('Terms to investigate','待核对的词项'))}</div>}
        {!!data.before.reviewed && !!data.after.reviewed && <p>{t('Up to '+data.termLimit+' items per day in evidence order. Ratios count matching items among reviewed items. Select a ratio to check the latest matching day.',
          '按证据顺序每天最多取 '+data.termLimit+' 条。分数表示命中条数与核对样本数，点击可查最近一次命中当日的样本。')}</p>}
      </>}
    </div>
  </details>;
}
