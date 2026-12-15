import {useEffect,useRef,useState} from 'react';
import {useQueryClient} from '@tanstack/react-query';
import {X} from 'lucide-react';
import {formatApiError,useJobActionMutation,useJobDetailQuery} from '../api/hooks';
import type {CollectionSource,ProviderBudget} from '../contracts/api';
import {useI18n} from '../i18n/translations';
import {isResearchSource} from '../lib/collectionLimits';

export function JobInspector({id,sources,budgets,onClose,onNavigate}:{
  id:string;sources:CollectionSource[];budgets:ProviderBudget[];onClose:()=>void;onNavigate:(url:string)=>void;
}) {
  const {t}=useI18n();
  const dialog=useRef<HTMLDialogElement>(null);
  const cache=useQueryClient();
  const detail=useJobDetailQuery(id);
  const action=useJobActionMutation();
  const job=detail.data?.job;
  const [notice,setNotice]=useState('');
  const [error,setError]=useState('');
  const [ack,setAck]=useState(false);
  const source=sources.find(s=>s.id===job?.source_id);
  const budget=budgets.find(b=>b.provider===job?.provider);
  const phase=job?.provider_state.phase;
  const risky=phase==='starting'||phase==='unknown';
  const resume=phase==='running'||phase==='reading';
  const push=job?.purpose==='ingest'||job?.operation==='ingest'||job?.provider==='external_ingest';
  const waiting=job?.status==='queued'||job?.status==='retrying';
  const waitingForBudget=waiting && job?.error==='Waiting for provider budget';
  const finished=job?.status==='succeeded'||job?.status==='completed';
  const stopped=job?.status==='failed'||job?.status==='cancelled';
  const next=waiting || job?.status==='running' ? 'cancel' : resume?'continue':'retry';
  const needsAck=stopped && risky;
  const labels={cancel:t('Cancel job','取消任务'),retry:t('Retry job','重试任务'),continue:t('Resume provider run','续跑渠道任务')};
  const fromJob='&fromJob='+encodeURIComponent(id);
  useEffect(()=>{dialog.current?.showModal()},[]);
  useEffect(()=>{
    if (!job?.source_id) return;
    void cache.invalidateQueries({queryKey:['budgets']});
    if (!finished) return;
    for (const queryKey of [['sources'],['jobs',job.source_id],['recentJobs'],['quotasSummary'],['content'],['overview'],['contentFacets']])
      void cache.invalidateQueries({queryKey});
  },[cache,job?.source_id,job?.status,finished]);

  async function submit(){
    if (!job || action.isPending || detail.error || (needsAck && !ack)) return;
    setError(''); setNotice('');
    try {
      await action.mutateAsync({jobId:id,sourceId:job.source_id,action:next,acknowledgePotentialCharge:needsAck&&ack});
      setNotice(labels[next]+' · '+t('Submitted. Check the current status above.','操作已提交，请核对上方最新状态。'));
    } catch(e) {
      setError(formatApiError(e));
    } finally {
      setAck(false);
      await detail.refetch();
    }
  }
  return <dialog ref={dialog} aria-labelledby="collection-job-title" className="sr-modal collection-dialog"
    style={{width:'min(560px, 96vw)',maxHeight:'90dvh',overflow:'auto',padding:'20px',margin:'auto'}}
    onCancel={e=>{e.preventDefault();onClose()}}>
    <div className="access-record" style={{borderTop:0}}>
      <h3 id="collection-job-title" style={{fontSize:18,margin:0}}>{t('Job details','任务详情')} · {id.slice(0,8)}</h3>
      <button type="button" className="ds-btn ds-btn--ghost" aria-label={t('Close job details','关闭任务详情')} onClick={onClose}><X size={15}/></button>
    </div>
    {detail.isPending && <p role="status">{t('Loading job details…','正在加载任务详情…')}</p>}
    {detail.error && <div role="alert" className="wb-alert wb-alert--error">{formatApiError(detail.error)}
      <button className="ds-btn" onClick={()=>void detail.refetch()}>{t('Refresh','刷新')}</button>
    </div>}
    {job && !detail.error && <div className="collection-form" style={{overflowWrap:'anywhere'}}>
      <div className="collection-toolbar">
        <span className="collection-status">{t('Status','状态')} · {job.status}</span>
        <span className="collection-status">{t('Provider phase','渠道阶段')} · {phase??'—'}</span>
        <span className="collection-status">{job.provider}</span>
      </div>
      <code>{job.id}</code>
      {source && <div className="access-row">
        <button className="ds-btn ds-btn--ghost" onClick={()=>onNavigate('/sources?tab=sources&domain='+
          (isResearchSource(source)?'research':'feed')+'&section=jobs&sourceId='+source.id+fromJob)}>{source.label} ↗</button>
        <button className="ds-btn ds-btn--ghost" onClick={()=>onNavigate('/sources?tab=jobs&sourceId='+source.id)}>{t('Source history','此来源全部任务')}</button>
      </div>}
      <span>{t('Processed / inserted / updated','处理 / 新增 / 更新')} · {job.records_processed} / {job.records_inserted??'—'} / {job.records_updated??'—'}</span>
      {notice && <div role="status" className="wb-alert wb-alert--success">{notice}</div>}
      {error && <div role="alert" className="wb-alert wb-alert--error">{error}</div>}
      {waiting && <p role="status" className="collection-hint">{waitingForBudget
        ? t('Waiting for the channel budget or minimum execution interval.','等待渠道预算或最短执行间隔。')
        : t('Waiting for the collection worker.','等待采集 Worker 执行。')} {job.next_run_at &&
        <time dateTime={job.next_run_at}>{t('Earliest attempt (UTC)','最早尝试时间（UTC）')} · {job.next_run_at.slice(0,19).replace('T',' ')}</time>}</p>}
      {job.error && !waitingForBudget && <div role="alert" className="wb-alert wb-alert--error">{job.error}</div>}
      {job.provider_state.runId && <span>Provider run · {job.provider_state.runId}</span>}
      {job.result_summary?.creditsUsed!==undefined && <span>{t('Provider credits','渠道报告的积分用量')} · {job.result_summary.creditsUsed}</span>}
      {job.result_summary?.warning && <div className="wb-alert wb-alert--warn">{job.result_summary.warning}</div>}
      {push ? <p className="collection-hint">{t('Push input cannot be replayed. Check the original sender.','推送输入无法在这里重放。如有遗漏，请核查原始推送端。')}</p> :
        <div>
          {budget && <p className="collection-hint">{t('System budget today (UTC)','今日系统渠道预算（UTC）')} · {budget.enabled?t('On','启用'):t('Off','停用')}
            {' · '}{t('Requests','请求')} {budget.requests_today??'—'} / {budget.daily_requests}
            {' · '}{t('Resources','资源')} {budget.resources_today??'—'} / {budget.daily_resources}</p>}
          <div className="access-row">
            <button className="ds-btn ds-btn--ghost" onClick={()=>onNavigate('/sources?tab=budgets&section=channels'+fromJob)}>{t('Review budget','核对渠道预算')}</button>
            {['kaix','red_crawler','twitterapis','scrapebadger'].includes(job.provider) &&
              <button className="ds-btn ds-btn--ghost" onClick={()=>onNavigate('/sources?tab=providers'+fromJob)}>{t('Check upstream credential','核对供应商凭证')}</button>}
          </div>
        </div>}
      {job.source_id && <a href={'/content?sourceId='+job.source_id}>{t('View stored content for this source','查询该来源的已入库内容')}</a>}
      {finished && <a href={'/projects?new=1&sourceId='+job.source_id}>{t('Monitor this source','将此来源纳入监测')}</a>}
      {finished && job.records_processed===0 && <p className="collection-hint">{t('No items. Check target and dates.','此次执行未返回内容。请核对来源目标和时间范围。')}</p>}
      {job.request_json && <details className="collection-disclosure"><summary>{t('Request parameters','查看请求参数')}</summary>
        <pre className="collection-code">{JSON.stringify(job.request_json,null,2)}</pre></details>}
      {!push && !finished && source?.state!=='active' && <p>{t('An active source is required.','启用该来源后才能管理任务。')}</p>}
      {!push && source?.state==='active' && (stopped||waiting||job.status==='running') && <>
        {needsAck && <label><input type="checkbox" checked={ack} onChange={e=>setAck(e.target.checked)}/>
          {t('I accept possible duplicate provider charges.','我了解重试可能产生重复渠道费用。')}</label>}
        {stopped && resume && !job.provider_state.runId?<p role="alert">{t('No saved run. Check provider records.','缺少上游任务编号，请核对供应商记录。')}</p>:
          <button className={'ds-btn '+(next==='cancel'?'ds-btn--danger':'')} disabled={action.isPending || (needsAck&&!ack)}
            onClick={()=>void submit()}>{labels[next]}</button>}
      </>}
    </div>}
  </dialog>;
}
