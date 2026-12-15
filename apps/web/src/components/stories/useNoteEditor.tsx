import { useState, type FormEvent } from 'react';
import { Bookmark } from 'lucide-react';
import { useI18n } from '../../i18n/translations';
import { formatApiError, useAnnotationQuery, useSaveAnnotationMutation } from '../../api/hooks';

type Draft = { revision: number; note: string; favorite: boolean };

export function useNoteEditor(id: string, enabled: boolean, heading?: string) {
  const { t } = useI18n();
  const annQuery = useAnnotationQuery(enabled ? id : null);
  const saveAnnMut = useSaveAnnotationMutation();
  const serverAnn = annQuery.isSuccess ? annQuery.data.annotation : null;
  // Switching articles within one event must not replace a draft for a different source.
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [notice, setNotice] = useState<{id: string; message: string} | null>(null);
  const draft = drafts[id];
  const revision = draft?.revision ?? serverAnn?.revision ?? 0;
  const favorite = draft?.favorite ?? serverAnn?.favorite ?? false;
  const note = draft?.note ?? serverAnn?.note ?? '';
  const conflict = !!draft && revision !== (serverAnn?.revision ?? 0) && !saveAnnMut.isPending;
  const editNote = (changes: Partial<Draft>) => {
    setNotice(null);
    setDrafts(current => ({...current, [id]: {revision, favorite, note, ...changes}}));
  };
  const discardDraft = () => setDrafts(current => {
    const rest = {...current};
    delete rest[id];
    return rest;
  });
  const handleSaveAnn = async (event: FormEvent) => {
    event.preventDefault();
    if (conflict || saveAnnMut.isPending || !annQuery.isSuccess) return;
    setNotice(null);
    try {
      const result = await saveAnnMut.mutateAsync({ contentId: id, edit: { favorite, note, revision } });
      discardDraft();
      setNotice({id, message: heading !== undefined
        ? t(`Saved · revision ${result.revision}`, `批注已保存 · 版本 ${result.revision}`)
        : t('Saved to your workspace.', '已保存到我的研究。')});
    } catch (error) {
      setNotice({id, message: formatApiError(error)});
      void annQuery.refetch();
    }
  };

  const form = (
    <form onSubmit={handleSaveAnn} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {heading && <strong>{heading}</strong>}
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 12.5, cursor: 'pointer' }}>
        <input
          type="checkbox"
          checked={!annQuery.isError && favorite}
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
        value={annQuery.isError ? '' : note}
        disabled={!annQuery.isSuccess || saveAnnMut.isPending}
        onChange={(e) => editNote({note:e.target.value})}
        placeholder={t('Write a research note (max 2000 chars)...', '记录判断、出处或后续跟进要点…')}
      />
      {annQuery.isPending && <div role="status">{t('Loading notes…','正在读取批注…')}</div>}
      {annQuery.isError && <div role="alert">
        {formatApiError(annQuery.error)} <button type="button" className="auth-link"
          onClick={()=>void annQuery.refetch()}>{t('Retry','重试')}</button>
      </div>}
      {!annQuery.isError && (conflict ? <div role="alert" className="wb-alert wb-alert--info" style={{display:'block',overflowWrap:'anywhere'}}>
        <strong>{t('Your saved note changed. Compare it with your draft above.', '批注或收藏状态已更新，上方保留了你的草稿。')}</strong>
        <p>{serverAnn?.favorite ? t('Saved','已收藏') : t('Not bookmarked','未收藏')} · {serverAnn?.note || t('No notes','没有批注')}</p>
        <button type="button" className="auth-link" onClick={() => {setNotice(null); discardDraft();}}>
          {t('Load saved version','采用已保存的版本')}</button>{' '}
        <button type="button" className="auth-link" onClick={() => {
          setNotice(null);
          editNote({ revision: serverAnn?.revision ?? 0 });
        }}>{t('Keep editing my draft','以草稿继续编辑')}</button>
      </div> : notice?.id === id && <div role="status" className="wb-alert wb-alert--info">{notice.message}</div>)}
      <div className="reading-split">
        <button type="submit" className="ds-btn" disabled={saveAnnMut.isPending || !annQuery.isSuccess || conflict}>
          <Bookmark size={13} />
          <span>{saveAnnMut.isPending ? t('Saving...', '保存中…') : t('Save to Workspace', '保存到我的研究')}</span>
        </button>
        <small className="reading-hint">{note.length} / 2000</small>
      </div>
    </form>
  );
  return {form, favorite, pending: Object.keys(drafts).length > 0 || saveAnnMut.isPending};
}
