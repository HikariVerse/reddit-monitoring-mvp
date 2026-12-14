import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Bookmark, MessageSquare, X } from 'lucide-react';
import {
  formatApiError,
  useAnnotationQuery,
  useContentDetailQuery,
  useSaveAnnotationMutation,
} from '../../api/hooks';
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

export function ReaderDrawer({
  preview,
  actor,
  onOpenAuth,
  onSelectRelated,
  onOpenFullDetail,
  briefing,
  onClose,
}: {
  preview: ReaderPreview;
  actor: Actor | null;
  onOpenAuth: (tab?: 'login' | 'register', reason?: string) => void;
  onSelectRelated: (item: StoryEvidence) => void;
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
        'a[href], button, input, select, textarea, [tabindex]',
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

  const rawText = decodeHtmlEntities(full?.text?.trim() || preview.excerpt?.trim() || '');
  const paragraphs = rawText
    ? rawText
        .split(/\n{2,}/)
        .map((block) => block.trim())
        .filter(Boolean)
    : [];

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
        className="drawer-panel"
        role="dialog"
        aria-modal="true"
        aria-label={t('Content reader', '内容阅读详情')}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="dw-hd">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              {preview.tier && (
                <span className={`story-tier-pill tier-${preview.tier.toLowerCase()}`}>
                  {TIER_SHORT[preview.tier]}
                </span>
              )}
              <span className="tag tag--line" style={{ height: 21, fontSize: 10.5 }}>
                {preview.sourceLabel || full?.platform || preview.platform}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {sourceUrl && (
                <a
                  href={sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="ds-btn ds-btn--ghost"
                  style={{ height: 28, fontSize: 11.5, padding: '0 10px' }}
                >
                  <span>{t('Open Original', '打开原文')}</span>
                  <ArrowUpRight size={13} />
                </a>
              )}
              <button
                type="button"
                data-drawer-close
                className="icon-square"
                style={{ width: 28, height: 28, borderRadius: '50%' }}
                aria-label={t('Close reader', '关闭阅读抽屉')}
                onClick={onClose}
              >
                <X size={14} />
              </button>
            </div>
          </div>

          <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 18, fontWeight: 700, lineHeight: 1.38, marginTop: 10 }}>
            {title}
          </h2>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: 11.5, color: 'var(--faint)', marginTop: 6 }}>
            {author && author !== preview.sourceLabel && <span>{author}</span>}
            <time dateTime={publishedAt ?? undefined} title={formatExactTime(publishedAt)}>
              {formatExactTime(publishedAt)} · {formatRelativeTime(publishedAt)}
            </time>
          </div>
          {onOpenFullDetail && (
            <button
              type="button"
              className="ds-btn ds-btn--ghost"
              style={{ marginTop: 10 }}
              onClick={() => {
                onClose();
                onOpenFullDetail(preview.id);
              }}
            >
              <MessageSquare size={13} aria-hidden="true" />
              <span>{t('Full Detail & Thread', '完整详情与讨论树')}</span>
            </button>
          )}
        </header>

        <div ref={bodyRef} className="dw-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {heroImage && (
            <figure style={{ margin: 0, borderRadius: 6, overflow: 'hidden', border: '1px solid var(--line)' }}>
              <img
                src={heroImage}
                alt=""
                loading="lazy"
                style={{ width: '100%', maxHeight: 260, objectFit: 'cover', display: 'block' }}
                onError={(event) => {
                  event.currentTarget.style.display = 'none';
                }}
              />
            </figure>
          )}

          <div className="story-reader-prose">
            {detailQuery.isPending && paragraphs.length === 0 && (
              <p style={{ color: 'var(--faint)', fontSize: 13 }}>{t('Loading full text...', '正在读取正文…')}</p>
            )}
            {detailQuery.error && paragraphs.length === 0 && (
              <p role="alert" style={{ color: '#8f3f2a', fontSize: 12.5 }}>
                {formatApiError(detailQuery.error)}
              </p>
            )}
            {paragraphs.length > 0 ? (
              paragraphs.map((para, idx) => <p key={idx}>{para}</p>)
            ) : linkOnly ? (
              <p>{t('No post text. The headline comes from the shared link.', '原帖没有正文，标题来自分享的链接。')}</p>
            ) : !detailQuery.isPending && !detailQuery.error ? (
              <p style={{ color: 'var(--muted)' }}>
                {t(
                  'Only title/excerpt is stored for this record. Open the original link above for full coverage.',
                  '该条记录仅包含标题或摘要，请点击上方“打开原文”查看完整报道。',
                )}
              </p>
            ) : null}
          </div>

          {shared && sharedUrl && sharedUrl !== sourceUrl && (
            <a href={sharedUrl} target="_blank" rel="noopener noreferrer" className="story-source-btn" style={{overflowWrap:'anywhere'}}>
              {t('Open shared link', '打开分享链接')} · {linkOnly ? new URL(sharedUrl).hostname : decodeHtmlEntities(shared.altText)}
            </a>
          )}

          {preview.related && preview.related.length > 0 && (
            <section style={{ borderTop: '1px solid var(--line)', paddingTop: 14 }}>
              <h3 style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 8 }}>
                {t(`Related Coverage (${preview.related.length})`, `同一事件的其他报道（${preview.related.length}）`)}
              </h3>
              <ul className="story-related-list">
                {preview.related.map((rel) => {
                  const href = safeHttpUrl(rel.url);
                  const relTitle = decodeHtmlEntities(rel.title);
                  return (
                    <li key={rel.id}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--faint)' }}>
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
                          <a href={href} target="_blank" rel="noreferrer" aria-label={`打开原文：${relTitle}`} style={{ color: 'var(--faint)', flexShrink: 0 }}>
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

          {briefing && <section className="feed-reader-brief">
            <span>{t(`Continue with all ${briefing.totalCount} matching events. Check the final selection in the wizard.`,
              `沿用事件列表的筛选条件，共匹配 ${briefing.totalCount} 个事件。进入向导后可核对实际纳入范围。`)}</span>
            <button type="button" className="ds-btn ds-btn--brand" disabled={!!pendingEdit || saveAnnMut.isPending}
              onClick={briefing.open}>{t('Research filtered stories', '转研究 · 编制简报')}</button>
            {pendingEdit && <span>{t('Save your pending edit before continuing.', '请先回到编辑中的报道保存批注。')}</span>}
          </section>}
          <section style={{ borderTop: '1px solid var(--line)', paddingTop: 14 }}>
            <h3 style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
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
                    '收藏证据与记录研究批注将自动同步至个人研究空间。',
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
      </aside>
    </div>
  );
}
