import {useChartColors} from '../charts/chartUtils';
import {useState} from 'react';
import {CalendarRange,ChevronRight,Filter} from 'lucide-react';
import {useI18n} from '@/i18n/translations';
import type {ResourceDiscoveryResponse} from '@/api/reports';
import {EChartBox} from '../charts/EChartBox';
import {Button} from '../ui/button';
import {Select} from '../ui/select';
import {EXPLORE_PLATFORMS,type ExploreResearchPlatform} from './exploreSources';
import {PlatformLogo} from './ScopeSelectors';
import './material-check.css';

type Props={
  data: ResourceDiscoveryResponse;
  changeDay: (day:string)=>void;
  only: (platform:ExploreResearchPlatform)=>void;
  locked:boolean;
};
export function ExploreMaterialCheck({data,changeDay,only,locked}:Props){
  const {t}=useI18n();
  const colors=useChartColors();
  const entries=data.platforms ?? [];
  const [platform,setPlatform]=useState(()=>entries.find(r=>r.onlineMatches || r.archiveThreads)?.platform ?? entries[0]?.platform);
  const [day,setDay]=useState('');
  const current=entries.find(r=>r.platform===platform);
  if(!current)return <p>{data.recommendation.rationale}</p>;
  const days=current.datedMatches ?? [];
  const samples=data.pgChannel.samples.filter(s=>s.platform===platform);
  const archive=platform==='reddit'?data.archiveChannel.samples:[];
  const states={
    ready:t('Available','有可用资料'),qualitative:t('Limited','样本较少'),recent_gap:t('Recent gap','近期较少'),
    empty:t('No matches','暂无匹配'),uncertain:t('Partial check','部分待核实'),
  };
  const label=(id:ExploreResearchPlatform)=>t(EXPLORE_PLATFORMS[id][0],EXPLORE_PLATFORMS[id][1]);
  const candidate=data.archiveChannel.status==='candidate';
  const inspect=(value:unknown)=>{
    const index=(value as {dataIndex?:number}).dataIndex;
    if(index!==undefined && days[index])setDay(days[index].day);
  };
  return <div className="explore-material">
    <div className="em-platforms" role="group" aria-label={t('Check a platform','查看各平台预检')}>
      {entries.map(r=><button key={r.platform} aria-pressed={r.platform===platform} type="button"
        onClick={()=>{setPlatform(r.platform);setDay('');}}>
        <span>{r.platform!=='x' && <PlatformLogo platformId={r.platform} size={16}/>}{label(r.platform)}<small>{states[r.state]}</small></span>
        <span>{r.onlineMatches===null?t('Stored count unknown','站内数量待核实'):t('Stored ','站内命中 ')}
          {r.onlineMatches!==null && <b>{r.onlineMatches.toLocaleString()}</b>}
          {r.archiveThreads!=null && <> · {candidate?t('Archive candidates ','归档候选 '):t('Archive threads ','归档命中 ')}{r.archiveThreads.toLocaleString()}{t(' threads',' 串')}</>}
        </span>
      </button>)}
    </div>
    <div className="em-line">
      <span>{current.note}</span>
      {entries.length>1 && (!locked||platform==='reddit') &&
        <Button type="button" variant="outline" size="xs" onClick={()=>only(platform)}>
          <Filter size={12}/>{t('Keep only ','仅保留 ')}{label(platform)}</Button>}
    </div>
    {days.length>0 && <div className="em-days">
      <div className="em-line">
        <b>{t('Matching publication dates · UTC','站内匹配日期 · UTC')}</b>
        <span>{t('Showing ','显示最近 ')}{days.length} / {current.activeOnlineDays}{t(' active days',' 个有匹配的日期')}</span>
      </div>
      {days.length>1 && <EChartBox height={126} ariaLabel={t('Matching records by published day','按发布日期查看站内匹配量')}
        mergeStrategy="replace" onEvents={{click:inspect}} option={{
          grid:{top:14,left:40,right:20,bottom:26},
          tooltip:{...colors.tooltip,trigger:'axis',renderMode:'richText'},
          xAxis:{type:'category',data:days.map(r=>r.day),axisLabel:{hideOverlap:true,fontSize:10,formatter:(s:string)=>s.slice(5)}},
          yAxis:{type:'value',minInterval:1,splitLine:{lineStyle:{color:colors.gridLine}}},
          series:[{type:'bar',name:t('Stored matches','站内命中'),barMaxWidth:30,
            data:days.map(r=>({value:r.count,itemStyle:{borderRadius:[3,3,0,0],color:r.day===day?colors.apricot:colors.purple}}))}],
        }}/>}
      <div className="em-line">
        <span>{t('Undated items, archives and days without matches are omitted.','未列无日期内容、归档讨论串和无匹配的日期。')}</span>
        <div className="em-controls">
          <Select controlSize="sm" value={day} aria-label={t('Choose matching date','选择命中日期')} onChange={e=>setDay(e.target.value)}>
            <option value="">{t('Pick a day','选择命中日期')}</option>
            {[...days].reverse().map(r=><option key={r.day} value={r.day}>{r.day} · {r.count}</option>)}
          </Select>
          <Button type="button" size="xs" variant="outline" disabled={!day} onClick={()=>changeDay(day)}>
            <CalendarRange size={13}/>{t('Apply day to all selected platforms','所有已选平台仅查当天')}</Button>
        </div>
      </div>
    </div>}
    {samples.length+archive.length>0 && <details className="em-samples">
      <summary>{label(platform)} · {t('Review sample matches','核对候选片段')} ({samples.length+archive.length})</summary>
      {samples.map(s=><article key={s.id}>
        <span>{s.sourceLabel} · {s.publishedAt?.slice(0,10) || t('Undated','日期未知')}</span>
        <strong>{s.title || s.excerpt}</strong>{s.title && s.excerpt && s.excerpt!==s.title && <p>{s.excerpt}</p>}
      </article>)}
      {archive.map(s=><article key={s.month+'-'+s.docId}>
        <span>{t('Archive','归档')} · {s.month} · {s.community}</span>
        <strong>{s.title}</strong>{s.snippet && <p>{s.snippet}</p>}
      </article>)}
    </details>}
    {current.state==='empty' && <span><ChevronRight size={13}/>{t('Try a longer period or inspect the terms in advanced settings.','可扩大日期范围，或在高级设置核对检索词。')}</span>}
  </div>;
}
