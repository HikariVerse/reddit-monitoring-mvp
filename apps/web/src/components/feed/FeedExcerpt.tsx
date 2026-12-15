import { ArrowUpRight, MessageSquare } from 'lucide-react';
import { useI18n } from '../../i18n/translations';
import { parseStoryExcerpt } from '../../lib/homeFeedPresentation';
import './excerpt.css';

export function FeedExcerpt({ title, text, className }: {
  title: string; text?: string | null; className?: string;
}) {
  const { t } = useI18n();
  const { summary, discussion } = parseStoryExcerpt(title, text);
  if (!discussion) return summary ? <p className={className}>{summary}</p> : null;
  return (
    <div className="feed-discussion">
      <span>{discussion.domain}</span>
      <span>{t(`${discussion.points} points`, `${discussion.points} 积分`)}</span>
      <a href={discussion.url} target="_blank" rel="noopener noreferrer">
        <MessageSquare size={13} aria-hidden="true" />
        {t(`${discussion.comments} comments`, `${discussion.comments} 条评论`)}
        <ArrowUpRight size={12} aria-hidden="true" />
      </a>
    </div>
  );
}
