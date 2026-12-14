import { useI18n } from '@/i18n/translations';
import { nextGap, recommendations, type Exposure, type Suggestion, type Review, type ReviewState, type Rating } from './recommendations';
import type { Source } from './readingSources';
import type { ExplorePanelId } from '../../../../../packages/contracts/src/explore';
import { Button } from '../ui/button';
import './follow-up.css';

export function ExploreFollowUp({sources,display,exposures,label,onEvidence,onRefine,onPreviewTerm,review,setReview}:{
  sources:Source[]; display:ExplorePanelId[]; exposures:Exposure[];
  review:ReviewState; setReview:(value:ReviewState)=>void;
  label:(s:Source)=>string|undefined;
  onEvidence:(study:string,ref:string,title:string)=>void; onRefine:(term:string)=>void;
  onPreviewTerm?:(term:string,studyId?:string)=>void;
}){
  const {t}=useI18n();
  const {votes,pending}=review;
  const actions=recommendations(sources,display,exposures,votes,t);
  const gap=!actions.length && nextGap(sources,t);
  const gapSource=sources.find(s=>s.study && s.plan?.question);
  const preview=(term:string,source:Source)=>{
    const study=source.study;
    if(!study)return null;
    const query=study.query.trim();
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
  const vote=(x:Review,rating:Rating)=>{
    setReview({votes:[...votes.filter(v=>v.key!==x.key),{...x,rating}],pending:pending?.key===x.key?undefined:pending});
  };
  const inspect=(x:Review)=>{
    if(!x.ref)return;
    setReview({votes,pending:x});
    onEvidence(x.study,x.ref,x.title);
  };
  const item=(x:Suggestion)=>{
    const candidate={title:x.title,study:x.source.study!.studyId,key:x.key,panel:x.panel,ref:x.ref};
    const count=x.minimum===x.count ? x.count : x.minimum+'–'+x.count;
    return <div key={x.key} className="explore-next-item">
      <div>
        <strong>{x.title}</strong>
        <p>{x.why}</p>
        <small>{label(x.source)} · {t('Estimated unseen originals','预计未展示原文')} {count}
          {x.threads!==undefined && t(' · Threads ',' · 独立串 ')+x.threads}
          {' · '}{t('Up to ','首批最多 ')}{Math.min(x.count,15)}{t(' originals',' 条')}
          {x.count>15 && t(', full review in ','，全组约 ')+Math.ceil(x.count/15)+t(' pages',' 页')}
          {t(', no model call','，不调用模型')}</small>
      </div>
      <div className="explore-next-buttons">
        <Button size="xs" variant="outline" onClick={()=>inspect(candidate)}>{t('Check','核查')} {x.count} {t('items','条')}</Button>
        {x.term && preview(x.term,x.source)}
        <Button size="xs" variant="ghost" onClick={()=>vote(candidate,'skip')}>{t('Skip','跳过')}</Button>
      </div>
    </div>;
  };
  if(!actions.length && !viewed && !relevant.length && !gap && !opened.length)return null;
  return <section className="explore-next" aria-label={t('Follow-up','下一步核查')}>
    {viewed && <div className="explore-next-buttons" aria-live="polite">
      <span>{pending.title} · {t('Was this helpful?', '这次核查有帮助吗？')}</span>
      <Button size="xs" variant="outline" onClick={()=>vote(pending,'useful')}>{t('Useful','有帮助')}</Button>
      <Button size="xs" variant="outline" onClick={()=>vote(pending,'irrelevant')}>{t('Irrelevant','不相关')}</Button>
      <Button size="xs" variant="ghost" onClick={()=>setReview({votes})}>{t('Dismiss','暂不评价')}</Button>
    </div>}
    {actions.length>0 && item(actions[0])}
    {gap && gapSource && <div className="explore-next-item">
      <div>
        <strong>{gap.title}</strong>
        <p>{gap.why}</p>
        <small>{label(gapSource)} · {t('Research plan only. No search has run.','仅为补查方案，未自动执行检索。')}</small>
      </div>
      {gap.term && preview(gap.term,gapSource)}
    </div>}
    {!actions.length && !gap && !viewed && <small>{t('No other supported checks in this scope.','当前范围没有更多可核查的独立线索。')}</small>}
    <details>
      <summary>{actions.length>1?t('Other questions','其他可追问的问题')+' · '+(actions.length-1)+'　':''}{t('Basis and feedback','推荐依据与反馈')}</summary>
      {actions.slice(1).map(item)}
      {sources.map(s=>{
        const seen=new Set(opened.filter(e=>e.study===s.study?.studyId).flatMap(e=>e.members));
        return seen.size>0 && <small key={s.study?.studyId}>{label(s)} · {t('Distinct originals shown in this session','本次已展示的去重原文')} {seen.size}</small>;
      })}
      <small>{t('Ranked by question fit, support and your feedback. The lower bound subtracts distinct originals already shown for this source, including filtered pages. The upper bound assumes no overlap. Feedback changes ranking only.','按问题关联、证据支持和反馈排序。下界扣除同来源已展示的去重原文，含交叉筛选页，上界假设无重叠。撤销反馈会恢复排序权重，保留已展示记录。')}</small>
      {relevant.length>0 && <div className="explore-next-buttons">
        <small>{t('Helpful ratings this session','本次有帮助的评价')} {ratings.length?ratings.filter(v=>v.rating==='useful').length+'/'+ratings.length:'—'}
          {' · '}{t('Skipped','已跳过')} {relevant.length-ratings.length}</small>
        <Button size="xs" variant="ghost" onClick={()=>setReview({pending,votes:votes.filter(x=>!relevant.includes(x))})}>{t('Reset feedback','清除本次反馈')}</Button>
      </div>}
      {relevant.slice().reverse().map(v=>{
        const source=sources.find(s=>s.study?.studyId===v.study)!;
        const status=v.rating==='skip'?t('Skipped','已跳过'):v.rating==='useful'?t('Useful','有帮助'):t('Irrelevant','不相关');
        return <div className="explore-next-buttons" key={v.key}>
          <small>{label(source)} · {status} · {v.title}</small>
          {v.ref && <Button size="xs" variant="ghost" onClick={()=>inspect(v)}>{t('Reopen evidence','查看原文')}</Button>}
          <Button size="xs" variant="ghost" onClick={()=>setReview({votes:votes.filter(x=>x.key!==v.key),pending})}>
            {v.rating==='skip'?t('Undo skip','撤销跳过'):t('Undo rating','撤销评价')}
          </Button>
        </div>;
      })}
    </details>
  </section>;
}
