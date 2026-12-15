import {useQuery} from '@tanstack/react-query';
import {ArrowLeft,ArrowUpRight} from 'lucide-react';
import type {ExploreEvidenceResponse} from '../../../../../packages/contracts/src/explore';
import type {StudyDocument} from '../../../../../packages/contracts/src/quick-search';
import {liveFetch} from '@/api/client';
import {useI18n} from '@/i18n/translations';
import {safeHttpUrl} from '@/lib/sourceLabels';
import {Dialog,DialogContent,DialogTitle} from '../ui/dialog';
import {ResearchAssetButton} from './ResearchAssetButton';

interface Props {
  item:StudyDocument;
  label:string;
  lead?:string;
  quote?:string;
  close:()=>void;
}

function Passage({text,quote}:{text:string;quote?:string}){
  const start=quote?text.indexOf(quote):-1;
  if(start<0 || !quote)return text;
  return <>{text.slice(0,start)}<mark>{quote}</mark>{text.slice(start+quote.length)}</>;
}

export function StudyDocumentReader({item,label,lead,quote,close}:Props){
  const {t}=useI18n();
  const {studyId,evidenceId,offset,documentId}=item;
  const detail=useQuery({
    queryKey:['study-source',studyId,evidenceId,offset,documentId],
    gcTime:0,retry:false,refetchOnWindowFocus:false,
    queryFn:async ({signal})=>{
      const result=await liveFetch<ExploreEvidenceResponse>('/explore/evidence',{
        method:'POST',signal,cache:'no-store',body:JSON.stringify({studyId,evidenceId,offset,limit:1}),
      });
      const original=result.items[0];
      if(result.id!==evidenceId || result.offset!==offset || result.items.length!==1 ||
        original?.document_id!==documentId || original.source_id!==item.sourceId ||
        (original.source_document_id||original.document_id)!==item.itemId ||
        (quote && !original.text.includes(quote) && !original.title?.includes(quote))) {
        throw new Error('study_evidence_snapshot_changed');
      }
      return original;
    },
  });
  const doc=detail.data;
  const title=doc?.title?.trim();
  const raw=doc?.text.trim()??'';
  const body=title && raw.startsWith(title+'\n')?raw.slice(title.length).trim():raw;
  const url=safeHttpUrl(doc?.url);
  return <Dialog open onOpenChange={open=>{if(!open)close();}}>
    <DialogContent placement="right" className="qx-reader study-reader w-[650px] gap-4 p-6" aria-describedby={undefined}>
      <button className="qx-action" type="button" onClick={close}><ArrowLeft size={16}/>{t('Back to results','返回结果')}</button>
      <small>{label}{lead?' / '+lead:''}</small>
      <DialogTitle><Passage text={title || t('Source in this study','研究原文')} quote={quote}/></DialogTitle>
      {detail.isError ? <div role="alert">
        <p>{t('This source is unavailable or changed. Return to the results to check its scope.','原文已变化或当前无法访问。请返回结果核对范围。')}</p>
        <button type="button" className="qx-action" onClick={()=>void detail.refetch()}>{t('Retry','重新读取')}</button>
      </div>: !doc ? <p role="status">{t('Checking research evidence…','正在核对本次研究的原文…')}</p>:<>
        <small>{item.platform==='web'?t('News','资讯信息流'):item.platform==='reddit'?'Reddit':item.platform.toUpperCase()}
          {item.sourceLabel && item.sourceLabel.toLowerCase()!==item.platform?' · '+item.sourceLabel:''}{item.publishedAt?' · '+item.publishedAt.slice(0,10)+' UTC':''}</small>
        <div className="min-h-0 overflow-y-auto whitespace-pre-wrap" data-document-id={doc.document_id}>
          <Passage text={body||t('No further body text stored.','此条记录只保存了标题。')} quote={quote}/>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <ResearchAssetButton input={{kind:'evidence',studyId,evidenceId,intersectEvidenceIds:[],documentId}}/>
          {url && !title?.startsWith('【模拟】') &&
            <a className="qx-action" href={url} rel="noopener noreferrer" target="_blank">{t('Visit source','前往原始页面')}<ArrowUpRight size={15}/></a>}
        </div>
      </>}
    </DialogContent>
  </Dialog>;
}
