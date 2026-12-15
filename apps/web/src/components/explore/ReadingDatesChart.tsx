import {useChartColors} from '../charts/chartUtils';
import {useState} from 'react';
import type {ExploreAnalyzeResponse} from '../../../../../packages/contracts/src/explore';
import {useI18n} from '@/i18n/translations';
import {EChartBox} from '../charts/EChartBox';
import {Select} from '../ui/select';
import {Button} from '../ui/button';
import {readingDates} from './readingDates';

export function ReadingDatesChart({study,inspect}:{
  study:ExploreAnalyzeResponse;
  inspect:(id:string,title:string)=>void;
}){
  const {t}=useI18n();
  const colors=useChartColors();
  const [date,setDate]=useState('');
  const metric=study.panels.find(p=>p.panel_id==='P01')?.metrics.find(m=>m.metric_id==='SL01');
  if(!metric || metric.data.basis==='archive_matches' || !['ready','exploratory'].includes(metric.state))return null;
  const all=readingDates(metric.data.days);
  if(all.length<2)return null;
  const sorted=all.slice(-60);
  const current=sorted.find(d=>d.date===date) ?? sorted.findLast(d=>d.id) ?? sorted[sorted.length-1];
  const unit=study.sourceProfile.sampleUnit==='article_event'?t('Events','入选事件'):t('Core items','核心样本');
  return <div className="grid min-w-0 gap-1">
    <EChartBox height={122} mergeStrategy="replace" ariaLabel={t('Inspect core items by date','按日期回查核心样本')}
      onEvents={{click:(value:unknown)=>{
        const i=(value as {dataIndex:number}).dataIndex;
        if(sorted[i])setDate(sorted[i].date);
      }}}
      option={{
        grid:{top:12,bottom:24,left:32,right:12},tooltip:{...colors.tooltip,trigger:'axis',renderMode:'richText'},
        xAxis:{type:'category',data:sorted.map(row=>row.date),axisLabel:{fontSize:10,hideOverlap:true,formatter:(s:string)=>s.slice(5)}},
        yAxis:{type:'value',minInterval:1,splitLine:{lineStyle:{color:colors.gridLine}}},
        series:[{name:unit,type:'bar',barMaxWidth:30,data:sorted.map(row=>({
          value:row.count,itemStyle:{borderRadius:[3,3,0,0],color:row.date===current.date?colors.apricot:colors.purple},
        }))}],
      }}/>
    <small>{sorted.length<all.length?t('Last 60 dates. ','最近 60 个日期。'):''}{t('Recorded dates only · UTC. Gaps are omitted.','仅列有记录日期 · UTC，缺测日跳过。')}</small>
    <div className="flex flex-wrap items-center gap-2">
      <Select aria-label={t('Date to inspect','选择回查日期')} controlSize="sm" value={current.date} onChange={e=>setDate(e.target.value)}>
        {sorted.map(row=><option value={row.date} key={row.date}>{row.date} · {row.count}</option>)}
      </Select>
      {current.id?<Button size="xs" variant="outline" onClick={()=>inspect(current.id!,current.date+' · '+unit)}>
        {t('Read this day','查看当日原文')} · {current.count}
      </Button>:<small>{t('No matching evidence set','暂无同口径原文')}</small>}
    </div>
  </div>;
}
