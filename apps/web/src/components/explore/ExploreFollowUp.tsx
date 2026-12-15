import { useId, useRef } from 'react';
import { useI18n } from '@/i18n/translations';
import { BookOpen, BookOpenCheck, FileStack, MessagesSquare, SearchCheck } from 'lucide-react';
import { nextGap, recommendations, type Exposure, type Suggestion, type Review, type ReviewState, type Rating } from './recommendations';
import type { Source } from './readingSources';
import type { ExplorePanelId } from '../../../../../packages/contracts/src/explore';
import type { SourceCheck } from '../../../../../packages/contracts/src/source-synthesis';
import { Button } from '../ui/button';
import './follow-up.css';

export function ExploreFollowUp({sources,display,exposures,label,onEvidence,onRefine,onPreviewTerm,review,setReview,checks,onPanel}:{
  sources:Source[]; display:ExplorePanelId[]; exposures:Exposure[];
  checks?:SourceCheck[];
  onPanel?:(panel:ExplorePanelId,platform?:Source['platform'])=>void;
  review:ReviewState; setReview:(value:ReviewState)=>void;
  label:(s:Source)=>string|undefined;
  onEvidence:(study:string,ref:string,title:string)=>void; onRefine:(term:string)=>void;
  onPreviewTerm?:(term:string,studyId?:string)=>void;
}){
  const {t}=useI18n();
  const id=useId();
  const root=useRef<HTMLElement>(null);
  const {votes,pending,recent=[]}=review;
  const actions=recommendations(sources,display,exposures,votes,t,checks);
  const gap=actions.length?undefined:nextGap(sources,t);
  const gapSource=gap && sources.find(s=>s.study?.studyId===gap.studyId);
  const target=gapSource?.study?.panels.find(p=>p.panel_id===gap?.panel)?.panel_id;
  const preview=(term:string,source:Source)=>{
    const study=source.study;
    if(!study)return null;
    const query=study.query?.trim()??'';
    const used=study.retrieval?.trialTerms?.find(x=>x.term.toLowerCase()===term.trim().toLowerCase());
    if(onPreviewTerm && used) return <Button size="xs" variant="outline" onClick={()=>onPreviewTerm(used.term,study.studyId)}>
      {used.origin==='model'?t('Check AI term','核对 AI 扩词'):t('Check term','核对扩词')} · {used.term}
    </Button>;
    if(onPreviewTerm && (!query || !['reddit_pool','x_api','info_stream','archive'].includes(study.sourceProfile.sourceMode) ||
      [...(study.retrieval?.coreTerms??[]),...(study.retrieval?.relatedTerms??[])].some(s=>s.toLowerCase().trim()===term.toLowerCase())))return null;
    if(term.length<2 || term.length>80 || /\b(AND|OR|NOT)\b|["()]/i.test(query+' '+term) ||
      query.length+term.length>=300 || query.toLowerCase().includes(term.toLowerCase()))return null;
    return <Button size="xs" variant="outline" onClick={()=>onPreviewTerm?onPreviewTerm(term,source.study?.studyId):onRefine(term)}>
      {onPreviewTerm?t('Estimate additional coverage','试算补查'):t('Edit search','编辑补查条件')} · {term}
    </Button>;
  };
  const relevant=votes.filter(v=>sources.some(s=>s.study?.studyId===v.study));
  const ratings=relevant.filter(v=>v.rating!=='skip');
  const opened=exposures.filter(e=>sources.some(s=>s.study?.studyId===e.study));
  const viewed=pending && sources.some(s=>s.study?.studyId===pending.study) &&
    exposures.some(e=>e.key===pending.key);
  // A dismissed prompt or a withdrawn rating must not make a prior check unreachable.
  const unrated=recent.filter(x=>x.key!==pending?.key && !relevant.some(v=>v.key===x.key) && opened.some(e=>e.key===x.key));
  const vote=(x:Review,rating:Rating)=>{
    setReview({recent,votes:[...votes.filter(v=>v.key!==x.key),{...x,rating}],pending:pending?.key===x.key?undefined:pending});
  };
  const inspect=(x:Review)=>{
    if(!x.ref)return;
    setReview({votes,pending:x,recent:[x,...recent.filter(prev=>prev.key!==x.key)]});
    onEvidence(x.study,x.ref,x.title);
  };
  const item=(x:Suggestion,index:number)=>{
    const candidate={title:x.title,study:x.source.study!.studyId,key:x.key,panel:x.panel,ref:x.ref};
    const count=x.minimum===x.maximum ? x.maximum : x.minimum+'–'+x.maximum;
    const titleId=id+'-item-'+index;
    const maximum=Math.max(...(x.comparison?.map(m=>m.value)??[1]));
    return <article key={x.key} className="explore-next-item" aria-labelledby={titleId}>
      <div className="explore-next-body">
        <strong id={titleId}>{x.title}</strong>
        <p>{x.why}</p>
      </div>
      {x.comparison && <div className="explore-next-bars">
        {x.comparison.map(m=><div key={m.label}>
          <span>{m.label}</span>
          <i aria-hidden><i style={{width:100*m.value/maximum+'%'}} /></i>
          <b>{m.value}{t(' items',' 条')}</b>
        </div>)}
      </div>}
      <div className="explore-next-footer">
        <div className="explore-next-buttons">
          <Button size="xs" aria-describedby={titleId} onClick={()=>inspect(candidate)}><BookOpen size={14} aria-hidden />{t('Check','核查')} {x.count} {t('items','条')}</Button>
          {x.term && preview(x.term,x.source)}
          <Button size="xs" variant="ghost" aria-describedby={titleId} onClick={()=>{
            vote(candidate,'skip');
            requestAnimationFrame(()=>root.current?.querySelector<HTMLElement>('.explore-next-item button, summary')?.focus({preventScroll:true}));
          }}>{t('Skip','跳过')}</Button>
        </div>
        <small className="explore-next-estimate">
          <span className="explore-next-source">{label(x.source)}</span>
          {x.minimum<x.count && <span><BookOpenCheck size={13} aria-hidden />{t('Unseen originals','未展示原文')} <b>{count}</b>{t(' items',' 条')}</span>}
          {x.maximum<x.count && <span>{t('Already seen at least ','交叉筛选已展示至少 ')}{x.count-x.maximum}{t(' items',' 条')}</span>}
          {x.threads!==undefined && <span><MessagesSquare size={13} aria-hidden />{x.threads}{t(' threads',' 个独立讨论串')}</span>}
          <span><FileStack size={13} aria-hidden />{x.count>15?Math.ceil(x.count/15)+t(' pages · 15 per page',' 页 · 每页 15 条'):t('One page','1 页')}</span>
        </small>
      </div>
    </article>;
  };
  if(!actions.length && !viewed && !relevant.length && !gap && !opened.length)return null;
  return <section ref={root} className="explore-next" aria-label={t('Follow-up','下一步核查')}>
    <div className="explore-next-heading">
      <SearchCheck size={16} aria-hidden />
      {actions.length?t('Next check','建议核查'):gap?t('Evidence gap','待补证据'):t('Review history','核查记录')}
      {actions.length>0 && <small>{t('From the current sample','基于本次样本')}</small>}
    </div>
    {viewed && <div className="explore-next-buttons" aria-live="polite">
      <span>{pending.title} · {t('Was this helpful?', '这次核查有帮助吗？')}</span>
      <Button size="xs" variant="outline" onClick={()=>vote(pending,'useful')}>{t('Useful','有帮助')}</Button>
      <Button size="xs" variant="outline" onClick={()=>vote(pending,'irrelevant')}>{t('Irrelevant','不相关')}</Button>
      <Button size="xs" variant="ghost" onClick={()=>setReview({votes,recent})}>{t('Dismiss','暂不评价')}</Button>
    </div>}
    {actions.length>0 && item(actions[0],0)}
    {gap && gapSource && <div className="explore-next-item">
      <div className="explore-next-body">
        <strong>{gap.title}</strong>
        <p>{gap.why}</p>
        <small>{label(gapSource)} · {t('Research plan only. No search has run.','仅为补查方案，未自动执行检索。')}</small>
      </div>
      <div className="explore-next-buttons">{target && onPanel ? <Button size="xs" variant="outline" onClick={()=>onPanel(target,gapSource.platform)}>
        {target==='P01'?t('Check coverage','查看时间覆盖'):target==='P07'?t('Inspect baseline','查看异常基线'):t('View breakdown','查看对应明细')}
      </Button> : gap.term && preview(gap.term,gapSource)}</div>
    </div>}
    {!actions.length && !gap && !viewed && <small>{t('No other supported checks in this scope.','当前范围没有更多可核查的独立线索。')}</small>}
    <details>
      <summary>{actions.length>1?t('Other questions','其他可追问的问题')+' · '+(actions.length-1)+'　':''}{t('Basis and feedback','推荐依据与反馈')}</summary>
      {actions.slice(1).map((x,i)=>item(x,i+1))}
      {sources.map(s=>{
        const seen=new Set(opened.filter(e=>e.study===s.study?.studyId).flatMap(e=>e.members));
        return seen.size>0 && <small key={s.study?.studyId}>{label(s)} · {t('Distinct originals shown in this session','本次已展示的去重原文')} {seen.size}</small>;
      })}
      <small>{t('Ranked by relevance, evidence and feedback. Checking an original uses the existing sample and does not call a model.',
        '按切题程度、证据和反馈排序。核查已有原文不调用模型。')}</small>
      {opened.length>0 && <small>{t('The unseen range subtracts all previously shown source items at the low end and confirmed overlaps at the high end.',
        '未展示原文的下限扣除同来源全部已展示原文，上限只扣除确认重叠的部分。')}</small>}
      {relevant.length>0 && <div className="explore-next-buttons">
        <small>{t('Helpful ratings this session','本次有帮助的评价')} {ratings.length?ratings.filter(v=>v.rating==='useful').length+'/'+ratings.length:'—'}
          {' · '}{t('Skipped','已跳过')} {relevant.length-ratings.length}</small>
        <Button size="xs" variant="ghost" onClick={()=>setReview({recent,pending,votes:votes.filter(x=>!relevant.includes(x))})}>{t('Reset feedback','清除本次反馈')}</Button>
        <small>{t('Viewing history is retained.','撤销或清除反馈会保留阅读记录。')}</small>
      </div>}
      {relevant.slice().reverse().map(v=>{
        const source=sources.find(s=>s.study?.studyId===v.study)!;
        const status=v.rating==='skip'?t('Skipped','已跳过'):v.rating==='useful'?t('Useful','有帮助'):t('Irrelevant','不相关');
        return <div className="explore-next-buttons" key={v.key}>
          <small>{label(source)} · {status} · {v.title}</small>
          {v.ref && <Button size="xs" variant="ghost" onClick={()=>inspect(v)}>{t('Reopen evidence','查看原文')}</Button>}
          <Button size="xs" variant="ghost" onClick={()=>setReview({recent,votes:votes.filter(x=>x.key!==v.key),pending})}>
            {v.rating==='skip'?t('Undo skip','撤销跳过'):t('Undo rating','撤销评价')}
          </Button>
        </div>;
      })}
      {unrated.map(v=><div className="explore-next-buttons" key={v.key}>
        <small>{label(sources.find(s=>s.study?.studyId===v.study)!)} · {t('Unrated','未评价')} · {v.title}</small>
        <Button size="xs" variant="ghost" onClick={()=>inspect(v)}>{t('Reopen evidence','查看原文')}</Button>
      </div>)}
    </details>
  </section>;
}
