import type {KeyboardEvent} from 'react';
import {Check,Layers3,MessageCircle,Newspaper,SlidersHorizontal,X} from 'lucide-react';
import type {QuickSubject,StudySearchResponse} from '../../../../../packages/contracts/src/quick-search';
import {useI18n} from '@/i18n/translations';
import {EXPLORE_PLATFORMS,type ExploreResearchPlatform as Platform} from './exploreSources';
import type {Source} from './readingSources';
import './study-source-strip.css';

type Props={
  sources: Source[];
  data?: StudySearchResponse;
  selected: Platform|null;
  subject: QuickSubject['id'];
  onSelect:(platform:Platform|null)=>void;
  panelId:string;
};

const platformIcon={web:Newspaper,reddit:MessageCircle,x:X};

function switchTab(e:KeyboardEvent<HTMLDivElement>){
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
  const tabs=Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]:enabled'));
  const index=tabs.indexOf(e.target as HTMLButtonElement);
  if(index<0)return;
  e.preventDefault();
  const next=e.key==='Home'?0:e.key==='End'?tabs.length-1:
    (index+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
  tabs[next].focus({preventScroll:true});
  tabs[next].click();
}

/** Compare only the dated material for the active meaning. The total and the
 * scale stay stable as the reader switches between those platform subsets. */
export function StudySourceStrip({sources,data,selected,subject,onSelect,panelId}:Props){
  const {t}=useI18n();
  const active=data?.subjects.find(s=>s.id===subject);
  const ids=new Set(active?.documentIds);
  const docs=data?.documents.filter(d=>ids.has(d.id))??[];
  const counts=sources.flatMap(s=>{
    if(!s.platform)return [];
    const platform=s.platform;
    const matches=docs.filter(d=>d.platform===platform);
    const count=matches.length;
    const title=t(EXPLORE_PLATFORMS[platform][0],EXPLORE_PLATFORMS[platform][1]);
    const unit=s.study?.sourceProfile.sampleUnit==='article_event'?t(' events',' 个事件'):t(' items',' 条');
    const value=!s.study?t('Unavailable','未完成'):data?count+unit:'…';
    return [{platform,title,count,value,Icon:platformIcon[platform],disabled:!s.study}];
  });
  const tabs=[{platform:null,title:t('All sources','全部来源'),count:docs.length,value:data?String(docs.length):'…',Icon:Layers3,disabled:false},...counts];
  return <div className="study-source-switch">
    <span className="study-filter-label"><SlidersHorizontal size={15} aria-hidden="true"/>{t('Switch source','切换来源')}</span>
    <div className="study-source-tabs" role="tablist" aria-label={t('Platform results','分平台查看结果')} onKeyDown={switchTab}>
      {tabs.map(({platform,title,count,value,Icon,disabled})=>{
        const chosen=selected===platform;
        const label=title+' · '+value;
        return <button type="button" key={platform??'all'} role="tab" aria-selected={chosen} tabIndex={chosen?0:-1}
          aria-controls={panelId} id={panelId+'-'+(platform??'all')} disabled={disabled}
          aria-label={label} title={disabled?label:t('Show results from ','查看下方结果 · ')+label}
          onClick={()=>{if(!chosen)onSelect(platform);}}>
          {chosen?<Check aria-hidden="true" size={16} strokeWidth={2.4}/>:<Icon aria-hidden="true" size={15}/>}
          {title}<b>{value}</b>
          {platform && !disabled && !!docs.length && <span className="study-share" aria-hidden="true">
            <i style={{width:(100*count/docs.length)+'%'}}/>
          </span>}
        </button>;
      })}
    </div>
  </div>;
}
