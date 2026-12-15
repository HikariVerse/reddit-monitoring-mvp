import { useRef, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, CornerDownRight, MessageSquare } from 'lucide-react';
import { type ContentThreadResponse, formatContentAuthor } from '../../contracts/api';
import { useI18n } from '../../i18n/translations';
import { formatExactTime } from '../../lib/sourceLabels';
import { EvidenceText } from '../stories/EvidenceText';

export function ThreadTreeView({
  thread,
  view,
  onChangeView,
  loading,
}: {
  thread: ContentThreadResponse | undefined;
  view: 'top' | 'matches' | 'op';
  onChangeView: (v: 'top' | 'matches' | 'op') => void;
  loading: boolean;
}) {
  const { t } = useI18n();
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const anchors = useRef(new Map<string, HTMLElement>());
  const authors = new Map(thread?.nodes.map(({item}) => [item.id, formatContentAuthor(item.author)]));
  if (thread) authors.set(thread.root.id, formatContentAuthor(thread.root.author));
  const remember = (id: string, element: HTMLElement | null) => {
    if (element) anchors.current.set(id, element);
    else anchors.current.delete(id);
  };
  const reveal = (id: string) => {
    const target = anchors.current.get(id);
    target?.scrollIntoView({block: 'center'});
    target?.focus({preventScroll: true});
  };
  const labels = {top:t('Top score', '热评优先'), matches:t('Matched only', '仅看命中'), op:t('OP replies', '只看楼主')};
  return (
    <section className="reading-stack reading-thread">
      <div className="reading-surface reading-stack">
        <div className="reading-split">
          <h3 className="reading-heading">
            <MessageSquare size={16} aria-hidden />
            {t('Stored replies', '已存讨论')}
          </h3>
          <span className="reading-hint">{t('Read-only · no collection charges', '只读 · 不触发付费采集')}</span>
        </div>
        <div className="reading-views" role="group" aria-label={t('Filter replies', '筛选回复')}>
          {(['top', 'matches', 'op'] as const).map(v => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => onChangeView(v)}>
              {labels[v]}
            </button>
          ))}
        </div>
        {loading && <p role="status" className="reading-hint">{t('Loading replies…', '正在读取回复…')}</p>}
        {thread?.contextMissing && (
          <div className="reading-row" role="status">
            <AlertTriangle size={15} aria-hidden />
            {t('The original post or a parent reply is missing.', '原帖或部分上级回复缺失。')}
          </div>
        )}
        {thread?.capped && (
          <p className="reading-hint">{t('Showing up to 200 nodes, including the root.', '本次最多展示 200 个节点，包含主帖。')}</p>
        )}
      </div>

      {!loading && thread && (
        <>
          <article className="reading-surface thread-root" ref={el => remember(thread.root.id, el)} tabIndex={-1}>
            <div className="reading-row">
              <span className="reading-state">{thread.contextMissing ? t('Starting point', '起始节点') : t('Original post', '主帖')}</span>
              <strong>{authors.get(thread.root.id)}</strong>
              {thread.root.publishedAt && <time dateTime={thread.root.publishedAt}>{formatExactTime(thread.root.publishedAt)}</time>}
            </div>
            {thread.root.title && <h3>{thread.root.title}</h3>}
            {thread.root.text && (
              <details className="reading-record" open={!thread.root.title && thread.root.text.length <= 180}>
                <summary>{t('Read original text', '查看原文内容')}</summary>
                <EvidenceText text={thread.root.text} />
              </details>
            )}
          </article>

          {!thread.nodes.length && (
            <div className="reading-surface reading-hint">{t('No replies match this view.', '当前视图下暂无匹配回复。')}</div>
          )}
          {thread.nodes.map(node => {
            const {item, parentId} = node;
            const folded = !!collapsed[item.id];
            const extensions = item.platformDetails?.extensions as Record<string, unknown> | undefined;
            const isOp = ('isOp' in node && node.isOp === true) || extensions?.isOp === true ||
              (thread.root.author?.handle && item.author?.handle?.toLowerCase() === thread.root.author.handle.toLowerCase()) ||
              (thread.root.author?.externalId && item.author?.externalId === thread.root.author.externalId);
            const metrics = item.observations.at(-1)?.metrics;
            const score = metrics?.['reddit.score'] ?? metrics?.['x.likes'] ?? metrics?.['bluesky.likes'];
            const parent = parentId && !node.contextMissing ? authors.get(parentId) : null;
            const indent = Math.min(5, Math.max(1, node.depth));
            return (
              <article key={item.id} tabIndex={-1} ref={el => remember(item.id, el)}
                className="reading-surface thread-reply" data-match={node.matched}
                style={{marginInlineStart:`min(${indent * 14}px, ${indent * 3}%)`}}>
                <header className="reading-split">
                  <div className="reading-row">
                    <button type="button" className="thread-toggle" aria-expanded={!folded}
                      aria-label={t(`${folded?'Expand':'Collapse'} reply by ${authors.get(item.id)}`,
                        `${folded?'展开':'收起'} ${authors.get(item.id)} 的回复`)}
                      onClick={() => setCollapsed(prev => ({...prev, [item.id]: !folded}))}>
                      {folded ? <ChevronRight size={15} aria-hidden /> : <ChevronDown size={15} aria-hidden />}
                      <strong>{authors.get(item.id)}</strong>
                    </button>
                    {isOp && <span className="reading-state">{t('OP', '楼主')}</span>}
                    {node.matched && <span className="reading-state">{t('Matched', '命中')}</span>}
                    {node.contextMissing && <span className="reading-state">{t('Parent missing', '父链缺失')}</span>}
                  </div>
                  <div className="reading-row">
                    {item.publishedAt && <time dateTime={item.publishedAt}>{formatExactTime(item.publishedAt)}</time>}
                    {typeof score === 'number' && <span>
                      {item.platform === 'reddit' ? t('Score', '得分') : t('Likes', '点赞')} {score}
                    </span>}
                  </div>
                </header>
                {parentId && parent && (
                  <button className="thread-parent" type="button" onClick={() => reveal(parentId)}>
                    <CornerDownRight size={13} aria-hidden /> {t('Reply to', '回复')} {parent}
                  </button>
                )}
                {!folded && (item.text ? <EvidenceText text={item.text} />
                  : <em className="reading-hint">[{item.textState}]</em>)}
              </article>
            );
          })}
        </>
      )}
    </section>
  );
}
