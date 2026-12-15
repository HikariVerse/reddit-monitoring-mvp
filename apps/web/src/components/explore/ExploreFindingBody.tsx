import type { ExploreFinding } from '../../../../../packages/contracts/src/explore-plan';
import { useI18n } from '@/i18n/translations';

type Entry=NonNullable<ExploreFinding['counts']>[number];
type Inspect=(id:string,label:string)=>void;

function CompareLines({entries,inspect,unit=''}:{entries:Entry[]; inspect:Inspect; unit?:string}) {
  const {t}=useI18n();
  const max=Math.max(1,...entries.map(e=>e.value));
  return <dl className="explore-answer-counts">
    {entries.map(({label,value,evidenceId},i)=>
      <div key={i}>
        <dt>{evidenceId ? <button type="button" title={t('Check sources','核对原文')}
          aria-label={t('Check sources for '+label,'核对原文 · '+label)}
          onClick={()=>inspect(evidenceId,label)}>{label}</button> : label}</dt>
        <dd>
          <span aria-hidden="true"><i style={{width:100*value/max+'%'}}/></span>
          <b>{value.toLocaleString(undefined,{maximumFractionDigits:1})}{unit}</b>
        </dd>
      </div>)}
  </dl>;
}

export function ExploreFindingBody({finding:f,inspect,events}:{finding:ExploreFinding; inspect:Inspect; events:boolean}) {
  const {t}=useI18n();
  const {weeks,anomaly,counts,panel}=f;
  if(anomaly) {
    const {baseline,observed,history,basis,days}=anomaly;
    const delta=baseline>0 ? (observed-baseline)/baseline : null;
    const diff=delta===null ? '' : delta.toLocaleString(undefined,{style:'percent',signDisplay:'exceptZero',maximumFractionDigits:1});
    return <div className="explore-period">
      <strong>{f.title}{diff && <span>{diff}</span>}</strong>
      <CompareLines entries={[
        {label:t('Prior '+history+' days, avg.','前 '+history+' 日均值'),value:baseline},
        {label:t('On the day','异常当日'),value:observed,evidenceId:f.evidenceId}
      ]} inspect={inspect}/>
      <small>{basis} · {t(days+' flagged days. Check events in the same period.','共 '+days+' 个异常日，需核对同期事件。')}</small>
    </div>;
  }
  if(weeks) {
    return <div className="explore-period">
      <strong>{f.title}</strong>
      <CompareLines entries={[
        {label:weeks.from.slice(5)+' – '+weeks.through.slice(5),value:weeks.before},
        {label:weeks.since.slice(5)+' – '+weeks.end.slice(5),value:weeks.after}
      ]} inspect={inspect}/>
      <small>{f.detail}</small>
    </div>;
  }
  if(!counts?.length)return <div><strong>{f.title}</strong><p>{f.detail}</p></div>;
  return <>
    {(panel==='P03'||panel==='P06'||panel==='P10') && <strong>{f.title}</strong>}
    <CompareLines entries={counts} inspect={inspect} unit={events?t(' events',' 个事件'):t(' items',' 条')}/>
    {panel==='P03' && <small>{t('Sample share only. It cannot establish market share.','按本次入选资料分组，不能推断市场份额。')}</small>}
    {panel==='P06' && <small>{t('Adjacent sample days only. This does not explain changes in archive hits.','仅比较样本量变动最大的相邻两天，不能解释全量波动。')}</small>}
    {panel==='P10' && <small>{t('A request may express several needs. It does not imply a purchase.','同一条可有多种诉求，求助不等于购买。')}</small>}
    {panel==='P13' && <small>{t('Mentions do not indicate preference.','提及不代表偏好。')}</small>}
  </>;
}
