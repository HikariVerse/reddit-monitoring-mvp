import { useMemo, type ClipboardEvent } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { useI18n } from '../../i18n/translations';
import { parseStoryExcerpt } from '../../lib/homeFeedPresentation';
import { safeHttpUrl } from '../../lib/sourceLabels';
import { readingParagraphs } from './readingText';

function copySource(event: ClipboardEvent<HTMLDivElement>) {
  // Browser layout can insert line breaks between visual paragraphs. Copy
  // only the original selected characters, even across synthetic boundaries.
  const selection = window.getSelection();
  if (!selection || selection.rangeCount !== 1 || selection.isCollapsed) return;
  const range = selection.getRangeAt(0);
  if (!event.currentTarget.contains(range.commonAncestorContainer)) return;
  const exact = range.cloneContents().textContent;
  if (!exact) return;
  event.clipboardData.setData('text/plain', exact);
  event.preventDefault();
}

export function EvidenceText({text}: {text: string}) {
  const paragraphs = useMemo(() => readingParagraphs(text), [text]);
  return (
    <div className="reading-text" onCopy={paragraphs.length > 1 ? copySource : undefined} dir="auto">
      {paragraphs.map((part, index) => <span key={index}>{part}</span>)}
    </div>
  );
}

export function ArticleBody({title, text}: {title: string; text: string}) {
  const {t} = useI18n();
  const discussion = useMemo(() => parseStoryExcerpt(title, text).discussion, [title, text]);
  if (!discussion) return <EvidenceText text={text} />;
  const href = safeHttpUrl(discussion.url);
  return (
    <div className="reading-stack">
      <div className="reading-row">
        <strong>{discussion.domain}</strong>
        <span>{discussion.points} {t('points', '积分')}</span>
        <span>{discussion.comments} {t('comments', '条评论')}</span>
        {href && <a className="reading-action" href={href} target="_blank" rel="noreferrer">
          {t('Read discussion', '查看站外讨论')} <ArrowUpRight size={14} aria-hidden />
        </a>}
      </div>
      <details className="reading-record">
        <summary>{t('View original record', '查看原始记录')}</summary>
        <EvidenceText text={text} />
      </details>
    </div>
  );
}
