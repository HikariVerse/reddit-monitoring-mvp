import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Bookmark, Clock3, FileText, MessageSquare, UserRound, X } from 'lucide-react';
import {
  formatApiError,
  useAnnotationQuery,
  useContentDetailQuery,
  useSaveAnnotationMutation,
} from '../../api/hooks';
import { ApiError } from '../../contracts/api';
import type {
  Actor,
  PublicContent,
  StoryEvidence,
} from '../../contracts/api';
import { useI18n } from '../../i18n/translations';
import {
  TIER_SHORT,
  decodeHtmlEntities,
  formatExactTime,
  formatRelativeTime,
  safeHttpUrl,
} from '../../lib/sourceLabels';
import type { ReaderPreview } from './readerTypes';
import { ArticleBody } from './EvidenceText';
import { BriefExport } from '../BriefExport';
import './reading.css';

export function ReaderDrawer({
  preview,
  actor,
  onOpenAuth,
  onSelectRelated,
  onOpenFullDetail,
  onBrowseSource,
  briefing,
  onClose,
}: {
  preview: ReaderPreview;
  actor: Actor | null;
  onOpenAuth: (tab?: 'login' | 'register', reason?: string) => void;
  onSelectRelated: (item: StoryEvidence) => void;
  onBrowseSource?: (sourceId: string) => void;
  onOpenFullDetail?: (contentId: string) => void;
  briefing?: {totalCount: number; open: () => void};
  onClose: () => void;
}) {
  const { t } = useI18n();
  const drawerRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const detailQuery = useContentDetailQuery(preview.id);
  const annQuery = useAnnotationQuery(actor ? preview.id : null);
  const saveAnnMut = useSaveAnnotationMutation();

  const serverAnn = annQuery.data?.annotation;
  type Edit = { id:string; favorite:boolean; note:string; revision:number };
  const [pendingEdit, setPendingEdit] = useState<Edit | null>(null);
  const [notice, setNotice] = useState<{id:string;message:string} | null>(null);
  const draft = pendingEdit?.id === preview.id ? pendingEdit : null;
  const revision = draft?.revision ?? serverAnn?.revision ?? 0;
  const favorite = draft?.favorite ?? serverAnn?.favorite ?? false;
  const note = draft?.note ?? serverAnn?.note ?? '';
  const conflict = !!draft && revision !== (serverAnn?.revision ?? 0) && !saveAnnMut.isPending;
  const editNote = (changes:Partial<Pick<Edit,'favorite'|'note'>>) => {
    setNotice(null);
    setPendingEdit({id:preview.id,revision,note,favorite,...changes});
  };

  useLayoutEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useLayoutEffect(() => {
    const drawer = drawerRef.current;
    if (!drawer) return;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    const focusClose = () => drawer.querySelector<HTMLButtonElement>('[data-drawer-close]')?.focus();
    const authModalOpen = () => document.querySelector('.auth-overlay [aria-modal="true"]') !== null;

    document.body.style.overflow = 'hidden';
    focusClose();

    const onFocus = (event: FocusEvent) => {
      if (!authModalOpen() && event.target instanceof Node && !drawer.contains(event.target)) {
        focusClose();
      }
    };

    const onKey = (event: KeyboardEvent) => {
      if ((event.key !== 'Escape' && event.key !== 'Tab') || authModalOpen()) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }

      const stops = Array.from(drawer.querySelectorAll<HTMLElement>(
        'a[href], button, input, select, textarea, summary, [tabindex]',
      )).filter((el) => el.tabIndex >= 0 && !el.matches(':disabled') &&
        el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible');
      const activeIndex = stops.findIndex((el) => el === document.activeElement);
      const boundaryIndex = event.shiftKey ? 0 : stops.length - 1;
      if (activeIndex === -1 || activeIndex === boundaryIndex) {
        event.preventDefault();
        (stops[event.shiftKey ? stops.length - 1 : 0] ?? drawer).focus();
      }
    };
    document.addEventListener('focusin', onFocus);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
    };
  }, []);

  useLayoutEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
    drawerRef.current?.querySelector<HTMLButtonElement>('[data-drawer-close]')?.focus({preventScroll:true});
  }, [preview.id]);

  const full: PublicContent | undefined = detailQuery.data?.content;
  const shared = full?.media.find((m) => m.type === 'link' && m.altText?.trim() && safeHttpUrl(m.url));
  const sharedUrl = safeHttpUrl(shared?.url);
  const linkOnly = shared && !full?.title?.trim() && !full?.text?.trim();
  const title = decodeHtmlEntities(
    full?.title || (linkOnly && shared.altText) ||
      preview.title ||
      (detailQuery.isPending ? t('Loading article...', '正在加载内容…') : t('Untitled content', '无标题内容')),
  );
  const sourceUrl = safeHttpUrl(full?.url ?? preview.url);
  const publishedAt = full?.publishedAt ?? preview.publishedAt ?? preview.discoveredAt ?? null;
  const author = full?.author?.displayName ?? full?.author?.handle ?? preview.author ?? null;
  const heroImage = useMemo(() => {
    const fromPreview = safeHttpUrl(preview.thumbnail);
    if (fromPreview) return fromPreview;
    for (const media of full?.media ?? []) {
      const candidate =
        safeHttpUrl(media.previewUrl) ?? (media.type === 'image' ? safeHttpUrl(media.url) : null);
      if (candidate) return candidate;
    }
    return null;
  }, [preview.thumbnail, full]);

  const storedText = full?.text?.trim() ? full.text : null;
  const body = storedText ?? preview.excerpt ?? '';
  const rawText = decodeHtmlEntities(body).trim() === title.trim() ? '' : body;
  const unavailable = full?.availability === 'removed' || full?.availability === 'deleted'
    || (detailQuery.error instanceof ApiError && [401, 403, 404, 410].includes(detailQuery.error.status));
  const exactTime = formatExactTime(publishedAt);
  const relativeTime = formatRelativeTime(publishedAt);
  const source = preview.sourceLabel || full?.platform || preview.platform;
  const summary = !storedText || full?.textState === 'summary';

  const handleSaveAnn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (conflict || saveAnnMut.isPending || !annQuery.isSuccess) return;
    setNotice(null);
    const id = preview.id;
    try {
      await saveAnnMut.mutateAsync({ contentId:id, edit: { favorite, note, revision } });
      setPendingEdit(current=>current?.id===id ? null : current);
      setNotice({id,message:t('Saved to your workspace.', '已保存到我的研究。')});
    } catch (err) {
      setNotice({id,message:formatApiError(err)});
      void annQuery.refetch();
    }
  };

  return (
    <div
      className="drawer-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside
        ref={drawerRef}
        className="drawer-panel reading-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={t('Content reader', '内容阅读详情')}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        {unavailable ? (
          <header className="dw-hd reading-head">
            <div className="reading-toolbar">
              <strong role="alert">{t('This item is no longer available.', '内容已下线或当前账号无权阅读。')}</strong>
              <button type="button" data-drawer-close className="reading-close"
                aria-label={t('Close reader', '关闭阅读抽屉')} onClick={onClose}>
                <X size={17} aria-hidden />
              </button>
            </div>
          </header>
        ) : <>
        <header className="dw-hd reading-head">
          <div className="reading-toolbar">
            <div className="reading-source">
              {preview.tier && (
                <span className={`story-tier-pill tier-${preview.tier.toLowerCase()}`}>
                  {TIER_SHORT[preview.tier]}
                </span>
              )}
              <strong title={source}>{source}</strong>
            </div>
            {sourceUrl && (
              <a href={sourceUrl} target="_blank" rel="noreferrer" className="reading-action">
                {t('Open Original', '打开原文')} <ArrowUpRight size={14} aria-hidden />
              </a>
            )}
            <button type="button" data-drawer-close className="reading-close"
              aria-label={t('Close reader', '关闭阅读抽屉')} onClick={onClose}>
              <X size={17} aria-hidden />
            </button>
          </div>
        </header>

        <div ref={bodyRef} className="dw-body reading-body" tabIndex={0} role="region" aria-label={t('Reading area', '阅读区')}>
          <article className="reading-surface reading-article">
            <header className="reading-intro">
              <h2>{title}</h2>
              <div className="reading-row">
                {author && author !== source && <span><UserRound size={14} aria-hidden /> {author}</span>}
                <time dateTime={publishedAt ?? undefined}>
                  <Clock3 size={14} aria-hidden />
                  {exactTime}{relativeTime !== exactTime && ' · ' + relativeTime}
                </time>
                {rawText && summary && <span className="reading-state">{t('Excerpt', '摘要')}</span>}
                {!summary && full?.textState === 'truncated' &&
                  <span className="reading-state">{t('Partial text', '正文节选')}</span>}
              </div>
            </header>
            {heroImage && (
              <figure className="reading-figure">
                <img src={heroImage} alt="" loading="lazy"
                  onError={(event) => {event.currentTarget.hidden = true;}} />
              </figure>
            )}
            <div className="story-reader-prose">
              {detailQuery.isPending && !rawText && (
                <p role="status">{t('Loading full text...', '正在读取正文…')}</p>
              )}
              {detailQuery.error && (
                <div className="reading-row" role="alert">
                  {formatApiError(detailQuery.error)}
                  <button type="button" className="reading-action" onClick={() => void detailQuery.refetch()}>
                    {t('Retry', '重试')}
                  </button>
                </div>
              )}
              {rawText ? <ArticleBody title={title} text={rawText} /> : linkOnly ? (
                <p>{t('No post text. The headline comes from the shared link.', '原帖没有正文，标题来自分享的链接。')}</p>
              ) : !detailQuery.isPending && !detailQuery.error ? (
                <p>{sourceUrl
                  ? t('Only a headline is stored. Open the original to read more.', '该条记录仅保存了标题，可打开原文继续阅读。')
                  : t('Only a headline is stored.', '该条记录仅保存了标题。')}</p>
              ) : null}
            </div>
            {shared && sharedUrl && sharedUrl !== sourceUrl && (
              <a href={sharedUrl} target="_blank" rel="noopener noreferrer" className="reading-action reading-share">
                {t('Open shared link', '打开分享链接')} · {linkOnly ? new URL(sharedUrl).hostname : decodeHtmlEntities(shared.altText)}
                <ArrowUpRight size={14} aria-hidden />
              </a>
            )}
            <div className="reading-row">
              {full?.platform === 'web' && full.kind === 'article' && <BriefExport kind="news" id={full.id} />}
              {onBrowseSource && preview.sourceId && (
                <button type="button" className="reading-action"
                  disabled={!!pendingEdit || saveAnnMut.isPending}
                  onClick={() => { onClose(); onBrowseSource(preview.sourceId!); }}>
                  {t('More from this source', '查看该来源的近期内容')}
                </button>
              )}
            </div>
          </article>

          {preview.continuity && <EditionProgress preview={preview} onSelect={onSelectRelated}/>}
          {preview.related && preview.related.length > 0 && (
            <section className="reading-surface">
              <h3 className="reading-heading">
                {preview.previousEdition?t('Return to current coverage','返回本期报道'):
                  t(`Related Coverage (${preview.related.length})`, `同一事件的其他报道（${preview.related.length}）`)}
              </h3>
              <ul className="story-related-list">
                {preview.related.map((rel) => {
                  const href = safeHttpUrl(rel.url);
                  const relTitle = decodeHtmlEntities(rel.title);
                  return (
                    <li key={rel.id}>
                      <div className="reading-row">
                        <span className={`story-tier-pill tier-${rel.tier.toLowerCase()}`}>
                          {TIER_SHORT[rel.tier]}
                        </span>
                        <span>{rel.sourceLabel}</span>
                        <time title={formatExactTime(rel.publishedAt ?? rel.discoveredAt)}>
                          {formatRelativeTime(rel.publishedAt ?? rel.discoveredAt)}
                        </time>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 3 }}>
                        <button
                          type="button"
                          className="story-link-btn"
                          onClick={() => onSelectRelated(rel)}
                        >
                          {relTitle}
                        </button>
                        {href && (
                          <a href={href} target="_blank" rel="noreferrer" className="reading-action"
                            aria-label={t(`Open original · ${relTitle}`, `打开原文 · ${relTitle}`)}>
                            <ArrowUpRight size={13} />
                          </a>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <section className="reading-surface reading-stack">
            <h3 className="reading-heading">
              <MessageSquare size={13} />
              <span>{t('Bookmark & Research Notes', '收藏与研究批注')}</span>
            </h3>
            {actor ? (
              <form onSubmit={handleSaveAnn} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 12.5, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={favorite}
                    disabled={!annQuery.isSuccess || saveAnnMut.isPending}
                    onChange={(e) => editNote({favorite:e.target.checked})}
                  />
                  <span>{t('Bookmark this item', '收藏这条证据')}</span>
                </label>
                <textarea
                  className="wb-textarea"
                  rows={4}
                  maxLength={2000}
                  aria-label={t('Research note', '研究批注')}
                  value={note}
                  disabled={!annQuery.isSuccess || saveAnnMut.isPending}
                  onChange={(e) => editNote({note:e.target.value})}
                  placeholder={t('Write a research note (max 2000 chars)...', '记录判断、出处或后续跟进要点…')}
                />
                {annQuery.isPending && <div role="status">{t('Loading notes…','正在读取批注…')}</div>}
                {annQuery.isError && <div role="alert">
                  {formatApiError(annQuery.error)} <button type="button" className="auth-link"
                    onClick={()=>void annQuery.refetch()}>{t('Retry','重试')}</button>
                </div>}
                {conflict ? <div role="alert" className="wb-alert wb-alert--info" style={{display:'block',overflowWrap:'anywhere'}}>
                  <strong>{t('Your saved note changed. Compare it with your draft above.', '批注或收藏状态已更新，上方保留了你的草稿。')}</strong>
                  <p>{serverAnn?.favorite ? t('Saved','已收藏') : t('Not bookmarked','未收藏')} · {serverAnn?.note || t('No notes','没有批注')}</p>
                  <button type="button" className="auth-link" onClick={() => {setNotice(null); setPendingEdit(null);}}>
                    {t('Load saved version','采用已保存的版本')}</button>{' '}
                  <button type="button" className="auth-link" onClick={() => {
                    setNotice(null);
                    setPendingEdit({id:preview.id,revision:serverAnn?.revision ?? 0,note,favorite});
                  }}>{t('Keep editing my draft','以草稿继续编辑')}</button>
                </div> : notice?.id === preview.id && <div role="status" className="wb-alert wb-alert--info">{notice.message}</div>}
                <div>
                  <button type="submit" className="ds-btn" disabled={saveAnnMut.isPending || !annQuery.isSuccess || conflict}>
                    <Bookmark size={13} />
                    <span>{t('Save to Workspace', '保存到我的研究')}</span>
                  </button>
                </div>
              </form>
            ) : (
              <div className="story-guest-note">
                <p style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 10 }}>
                  {t(
                    'Bookmarks and notes sync to your personal research workspace after sign-in.',
                    '登录后可收藏和写批注，之后可在「我的研究」中按关键词找回。',
                  )}
                </p>
                <button
                  type="button"
                  className="ds-btn"
                  onClick={() => onOpenAuth('login', t('Sign in to bookmark stories and save notes.', '登录后可收藏内容并记录研究批注'))}
                >
                  <Bookmark size={13} />
                  <span>{t('Sign in to bookmark & annotate', '登录后收藏与记录笔记')}</span>
                </button>
              </div>
            )}
          </section>
        </div>
        {(briefing || onOpenFullDetail) && (
          <footer className="dw-ft reading-footer">
            {briefing && <p>
              {t(`Research scope · ${briefing.totalCount} matching events`, `研究范围 · 当前筛选的 ${briefing.totalCount} 个事件`)}
              {pendingEdit && ' ' + t('Save pending notes first.', '请先保存编辑中的批注。')}
            </p>}
            <div className="reading-actions">
              {onOpenFullDetail && (
                <button type="button" className="reading-action"
                  onClick={() => { onClose(); onOpenFullDetail(preview.id); }}>
                  <MessageSquare size={15} aria-hidden />
                  <span>{t('Full Detail & Thread', '完整详情与讨论树')}</span>
                </button>
              )}
              {briefing && (
                <button type="button" className="reading-action reading-primary"
                  disabled={!!pendingEdit || saveAnnMut.isPending} onClick={briefing.open}>
                  <FileText size={15} aria-hidden />
                  {t('Research filtered stories', '转研究 · 编制简报')}
                </button>
              )}
            </div>
          </footer>
        )}
        </>}
      </aside>
    </div>
  );
}

function EditionProgress({preview,onSelect}:{preview:ReaderPreview;onSelect:(item:StoryEvidence)=>void}) {
  const {t}=useI18n();
  const data=preview.continuity!;
  return <section className="reading-surface edition-progress">
    <h3 className="reading-heading">{preview.previousEdition?t('Reading the previous edition','正在阅读上期报道'):t('Follow this story','跨期跟进')}</h3>
    <p>{t('Two 24-hour windows split at ','前后各 24 小时，分界点为 ')}{formatExactTime(data.boundary)}
      {t(' (08:00 Shanghai)','（上海时间 08:00）')}</p>
    {data.previousCount>0 && <>
      <strong>{t('Reports','报道')} {data.previousCount} → {data.currentCount} · {t('Sources','独立来源')} {data.previousSources} → {data.currentSources}</strong>
      <p>{t(data.sharedSources+' sources appeared in both periods. ',data.sharedSources+' 个来源两期都有报道。')}
        {data.changedTitles?t('Headlines changed. Compare the original statements before drawing conclusions.','标题有变化，请对照原文确认事实或口径是否变化。'):
          t('Headlines repeat. Additional coverage may be syndicated.','标题重复，可能是转载，未必有新进展。')}</p>
    </>}
    {data.lateCount>0 && <p>{t(data.lateCount+' earlier items arrived too late for the previous edition.',data.lateCount+' 条旧资料在上期截稿后才收录，未计入对照。')}</p>}
    {data.limitedSources>0 && <p>{t('New or delayed sources limit comparison.','部分来源刚接入或更新延迟，跨期覆盖可能不同。')}</p>}
    {data.previous.map(item=><div key={item.id} style={{marginTop:8}}>
      <span>{t('Previous edition','上期')} · {item.sourceLabel} · {formatExactTime(item.publishedAt??item.discoveredAt)}</span>
      <button type="button" disabled={item.id===preview.id} className="story-link-btn" onClick={()=>onSelect(item)}>{decodeHtmlEntities(item.title)}</button>
    </div>)}
  </section>;
}
