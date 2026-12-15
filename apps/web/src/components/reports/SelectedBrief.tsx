import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {ArrowLeft,CheckCircle2,FileText} from 'lucide-react';
import type {QuickSearchResponse} from '../../../../../packages/contracts/src/quick-search';
import type {SelectedReportScope} from '../../../../../packages/contracts/src/report-selection';
import {inferReportPurpose} from '../../../../../packages/contracts/src/report-purpose';
import {selectedScope} from '../../lib/selectedReport';
import {liveFetch} from '../../api/client';
import {formatApiError,useSessionQuery} from '../../api/hooks';
import {useCreateReportRunMutation} from '../../api/reports';
import {Input} from '../ui/input';
import {Button} from '../ui/button';

type Props={selection:string;onNavigate:(url:string)=>void};
export function SelectedBrief(props:Props){
  const scope=selectedScope(props.selection);
  if(!scope)return <section className="ds-page space-y-3">
    <h1 className="text-lg font-semibold">选材已过期</h1>
    <p role="alert">原文选择仅在当前页面会话内保留。请回到探索重新勾选。</p>
    <Button onClick={()=>props.onNavigate('/explore')}><ArrowLeft/>返回探索</Button>
  </section>;
  return <BriefEditor {...props} scope={scope}/>;
}

function BriefEditor({scope,selection,onNavigate}:Props & {scope:SelectedReportScope}){
  const {request,documentIds,term}=scope;
  const user=useSessionQuery().data?.user?.userId;
  const review=useQuery({
    queryKey:['review-selection',user,selection],enabled:!!user,
    retry:false,gcTime:0,refetchOnMount:'always',
    queryFn:({signal})=>liveFetch<QuickSearchResponse>('/explore/quick-search',{
      method:'POST',signal,cache:'no-store',body:JSON.stringify(request),
    }),
  });
  const create=useCreateReportRunMutation();
  const subject=review.data?.subjects.find(s=>s.id===scope.subject);
  const label=subject?.label ?? '所选范围';
  const lead=subject?.leads?.find(l=>l.id===scope.leadId);
  const defaultTitle=[request.query,scope.subject==='all'?'':label,lead?.title||term].filter(Boolean).join(' · ').slice(0,180);
  const [editedTitle,setTitle]=useState<string>();
  const [question,ask]=useState('');
  const [key,renew]=useState(selection);
  const edit=()=>{renew(crypto.randomUUID());create.reset();};
  const purpose=question.trim()?inferReportPurpose(question):undefined;
  const decision=purpose && purpose.kind!=='digest';
  const title=editedTitle ?? defaultTitle+' · '+(decision?purpose.label:'检索简报');
  const response=review.data;
  const linked=scope.leadId?lead?.documentIds:term?subject?.associations.find(item=>item.term===term)?.documentIds:subject?.documentIds;
  const verified=documentIds.flatMap(id=>{
    const doc=response?.documents.find(row=>row.id===id);
    return doc && linked?.includes(id) && subject?.documentIds.includes(id)?[doc]:[];
  });
  const complete=verified.length===documentIds.length && new Set(documentIds).size===documentIds.length;
  const valid=review.isSuccess && !review.isFetching && complete && !purpose?.ambiguity &&
    Boolean(title.trim()) && !create.isPending && !create.isSuccess;
  const submit=()=>{
    if(!valid)return;
    create.mutate({
      template:'commerce',primarySource:'pg_content',delivery:decision?'decision':'results',
      selectedScope:scope,topic:request.query,title:title.trim(),question:question.trim()||undefined,
      skipLlm:true,useModelTerms:false,language:'zh',mode:'comprehensive',idempotencyKey:'selection_'+key,
    },{
      onSuccess:res=>onNavigate('/reports/runs/'+encodeURIComponent(res.run.id)),
      onError:()=>{void review.refetch();},
    });
  };
  return <section className="ds-page mx-auto grid max-w-5xl gap-5">
    <div>
      <Button type="button" variant="ghost" size="sm" disabled={create.isPending}
        onClick={()=>onNavigate('/explore?selection='+encodeURIComponent(selection))}><ArrowLeft/>返回探索重选</Button>
      <h1 className="mb-2 mt-3 text-xl font-semibold">从所选原文做简报</h1>
      <p className="break-words text-sm">{[request.query,label,lead?.title||term].filter(Boolean).join(' / ')} · {documentIds.length} 篇</p>
      <p className="mt-1 text-xs text-text-secondary">
        {request.platforms?.map(p=>({x:'X',reddit:'Reddit',web:'资讯',bluesky:'Bluesky'}[p])).join('、') || '全部平台'}
        {' · '}{request.fromDate||request.toDate?(request.fromDate||'不限')+' 至 '+(request.toDate||'不限')+' UTC':'全部日期'}
      </p>
    </div>
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <div className="grid min-w-0 gap-4 rounded-xl border border-border bg-card p-5 text-sm">
        <label className="grid gap-2 font-medium">简报标题
          <Input value={title} required maxLength={200} disabled={create.isPending}
            onChange={e=>{setTitle(e.target.value);edit();}}/>
        </label>
        <label className="grid gap-2">研究问题（可选）
          <textarea maxLength={600} value={question} disabled={create.isPending}
            className="resize-y rounded-md border border-control-border bg-transparent p-3 text-sm" rows={2}
            placeholder="留空直接整理原文，或填写想核对的问题" onChange={e=>{ask(e.target.value);edit();}}/>
        </label>
        {purpose?.ambiguity?<div className="grid gap-2" role="status">
          <p>{purpose.ambiguity}</p>
          {purpose.choices?.map(item=><Button type="button" key={item} size="sm" className="h-auto whitespace-normal" variant="outline"
            onClick={()=>{ask(item);edit();}}>{item}</Button>)}
        </div>:<p className="text-xs leading-5 text-text-secondary">{decision?
          '将围绕「'+purpose.label+'」核对所选原文。证据不足时会说明限制。':'仅整理所选原文和出处。'} 不扩展检索，不调用模型。</p>}
        {create.isError && <p role="alert">{formatApiError(create.error)}</p>}
        <Button type="button" onClick={submit} disabled={!valid}><FileText/>{create.isPending?'正在提交…':decision?'生成研究简报':'生成检索简报'}</Button>
      </div>
      <section aria-label="原文清单" className="min-w-0 rounded-xl border border-border bg-card px-5 py-4 text-sm">
        {review.isFetching||review.isPending?<p role="status">正在核对原文及访问权限…</p>:
          review.isError?<div className="space-y-2">
            <p role="alert">暂时无法复核原文，生成已暂停。</p>
            <Button size="sm" variant="outline" onClick={()=>void review.refetch()}>重新核对</Button>
          </div>:!complete?<p role="alert">有 {documentIds.length-verified.length} 篇已无法访问或不再符合原筛选。请返回探索重新勾选。</p>:
          <h2 className="flex items-center gap-2 text-base font-semibold"><CheckCircle2 size={16} className="text-primary"/>已核对 {verified.length} 篇原文</h2>}
        {review.isSuccess && !review.isFetching && <ol className="mt-3 list-none divide-y divide-border p-0">
          {verified.map(doc=><li className="grid gap-1 py-3" key={doc.id}>
            <small className="text-text-secondary">{doc.sourceLabel} · {doc.publishedAt?.slice(0,10) ?? '收录于 '+doc.collectedAt.slice(0,10)}</small>
            <strong className="break-words font-medium">{doc.title||doc.text.slice(0,80)||'未命名原文'}</strong>
            {doc.title && doc.text && <p className="line-clamp-2 break-words text-xs leading-5 text-text-secondary">{doc.text}</p>}
          </li>)}
        </ol>}
      </section>
    </div>
  </section>;
}
