import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bookmark, ChevronRight } from 'lucide-react';
import { liveFetch } from '../../api/client';
import { useBookmarkMutation } from '../../api/hooks';
import type { AnnotationSummary } from '../../contracts/api';
import { useI18n } from '../../i18n/translations';

type Page={annotations:(AnnotationSummary & {updated_at:string;platform:string})[];total:number};
const filters=['all','favorite','notes','history'] as const;
const limit=20;

export function BookmarkList({onOpen}:{onOpen:(id:string)=>void}) {
  const {t}=useI18n();
  const [draft,setDraft]=useState('');
  const [q,setQ]=useState('');
  const [filter,setFilter]=useState<typeof filters[number]>('all');
  const [offset,setOffset]=useState(0);
  const [feedback,setFeedback]=useState('');
  const selection=useQuery({
    queryKey:['annotations','list',filter,q,offset],
    queryFn:({signal})=>liveFetch<Page>('/workspace/annotations?'+new URLSearchParams({
      q,filter,limit:String(limit),offset:String(offset),
    }),{signal,cache:'no-store'}),
    gcTime:0,retry:false,refetchOnWindowFocus:'always',refetchOnMount:'always',
  });
  const bookmark=useBookmarkMutation();
  const labels={
    all:t('All','全部'),favorite:t('Bookmarked','已收藏'),notes:t('With notes','有笔记'),history:t('Previous saves','找回旧收藏'),
  };
  const page=selection.isError?undefined:selection.data;
  const history=filter==='history';
  const change=(item:AnnotationSummary)=>{
    setFeedback('');
    bookmark.mutate({contentId:item.content_id,revision:item.revision,favorite:!item.favorite},{
      onSuccess:()=>{
        setFeedback(item.favorite?t('Bookmark removed. Notes retained.','已取消收藏，笔记会保留。'):t('Bookmarked.','已加入收藏。'));
        if(offset>0 && page?.annotations.length===1) setOffset(offset-limit);
      },
      onError:()=>setFeedback(t('Check the latest version and permissions before trying again.','未保存，请核对其他窗口的最新修改和资料权限，再重试。')),
    });
  };
  return <section aria-label={t('Bookmarks and notes','收藏和笔记')} className="grid min-w-0 gap-3">
    <form className="flex min-w-0 gap-2" onSubmit={e=>{e.preventDefault();setQ(draft.trim());setOffset(0);setFeedback('')}}>
      <input type="search" className="wb-input min-w-0 flex-1" maxLength={256} value={draft}
        placeholder={t('Find titles, content or notes','搜索标题、正文或笔记')} aria-label={t('Find bookmarks','搜索内容收藏')}
        onChange={e=>{setDraft(e.target.value);if(!e.target.value){setQ('');setOffset(0)}}}/>
      <button type="submit" className="ds-btn">{t('Search','搜索')}</button>
    </form>
    <div className="flex flex-wrap items-center gap-1">
      {filters.map(key=><button key={key} type="button" style={{paddingInline:8,fontSize:12}} className={'ds-btn '+(filter===key?'ds-btn--brand':'ds-btn--ghost')}
        aria-pressed={filter===key} onClick={()=>{setFilter(key);setOffset(0);setFeedback('')}}>{labels[key]}</button>)}
    </div>
    {history && <p className="text-xs text-muted-foreground">{t('These earlier feed saves have no current annotation. Restore only the items you want.',
      '这里只列出没有现有批注的旧信息流收藏记录。请逐条确认后找回，已取消的收藏不会自动恢复。')}</p>}
    {feedback && <p role="status" className="text-sm">{feedback}</p>}
    {selection.isError && <div role="alert">{t('Reading failed.','读取失败。')}
      <button type="button" className="ds-btn ds-btn--ghost" onClick={()=>void selection.refetch()}>{t('Retry','重新读取')}</button></div>}
    {selection.isPending && <p role="status">{t('Loading…','读取中…')}</p>}
    {page && !page.annotations.length && <p className="py-4 text-sm text-muted-foreground">
      {history?t('No earlier saves found.','没有可找回的旧收藏。'):q||filter!=='all'?t('No matching items.','没有匹配的内容。'):
        t('Bookmark a card or write a note in the reader.','在信息流卡片上点击收藏，或在阅读详情中写下笔记。')}
    </p>}
    {page?.annotations.map(item=><article key={item.content_id} className="grid min-w-0 gap-2 border-b py-3 [overflow-wrap:anywhere]">
      <button className="flex w-full min-w-0 cursor-pointer items-center justify-between gap-2 border-0 bg-transparent p-0 text-left text-sm font-semibold hover:underline" type="button"
        onClick={()=>onOpen(item.content_id)}>
        {item.title || item.body_text?.slice(0,90) || item.external_id}<ChevronRight size={16} className="shrink-0"/>
      </button>
      {item.note && <p className="whitespace-pre-wrap text-sm">{item.note}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <small className="text-muted-foreground">{item.platform} · {new Date(item.updated_at).toLocaleDateString()}</small>
        <button type="button" className="ds-btn ds-btn--ghost" disabled={bookmark.isPending} onClick={()=>change(item)}>
          <Bookmark size={14} fill={item.favorite?'currentColor':'none'}/>
          {history?t('Restore','找回收藏'):item.favorite?t('Remove bookmark','取消收藏'):t('Bookmark','加入收藏')}
        </button>
      </div>
    </article>)}
    {page && (offset>0 || page.total>limit) && <div className="flex flex-wrap items-center justify-between gap-2">
      <button className="ds-btn ds-btn--ghost" disabled={!offset} onClick={()=>setOffset(offset-limit)}>{t('Previous','上一页')}</button>
      {!!page.total && <span>{offset+1}–{offset+page.annotations.length} / {page.total}</span>}
      <button className="ds-btn ds-btn--ghost" disabled={offset+limit>=page.total} onClick={()=>setOffset(offset+limit)}>{t('Next','下一页')}</button>
    </div>}
  </section>;
}
