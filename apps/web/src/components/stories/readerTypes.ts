import type { SourceTier, StoryEvidence, StoryItem } from '../../contracts/api.js';

export interface ReaderPreview {
  id: string;
  title: string;
  url: string | null;
  author: string | null;
  sourceLabel: string;
  sourceId?: string;
  tier?: SourceTier;
  publishedAt: string | null;
  discoveredAt?: string;
  excerpt?: string | null;
  thumbnail: string | null;
  platform: string;
  related?: StoryEvidence[];
  continuity?: StoryItem['continuity'];
  previousEdition?: boolean;
}

export function storyToReaderPreview(story: StoryItem): ReaderPreview {
  const rep = story.representative;
  return {
    id: rep.id,
    title: rep.title,
    url: rep.url,
    author: rep.author,
    sourceLabel: rep.sourceLabel,
    sourceId: rep.sourceId,
    tier: rep.tier,
    publishedAt: rep.publishedAt,
    discoveredAt: rep.discoveredAt,
    excerpt: story.excerpt,
    thumbnail: rep.thumbnail,
    platform: rep.platform,
    related: story.related,
  };
}

export function evidenceToReaderPreview(ev: StoryEvidence, related?: StoryEvidence[]): ReaderPreview {
  return {
    id: ev.id,
    title: ev.title,
    url: ev.url,
    author: ev.author,
    sourceLabel: ev.sourceLabel,
    sourceId: ev.sourceId,
    tier: ev.tier,
    publishedAt: ev.publishedAt,
    discoveredAt: ev.discoveredAt,
    thumbnail: ev.thumbnail,
    platform: ev.platform,
    related,
  };
}

/** Keep the representative reachable when following another account of the same event. */
export function eventPreview(story: StoryItem, selectedId: string, briefingPath?: string) {
  const previous = story.continuity?.previous.find(item => item.id === selectedId);
  const selected = previous ?? story.related.find(item => item.id === selectedId);
  const preview = selected && selected.id !== story.representative.id
    ? evidenceToReaderPreview(selected, [story.representative, ...story.related.filter(item => item.id !== selected.id)])
    : storyToReaderPreview(story);
  return { ...preview, story, briefingPath, continuity:story.continuity, previousEdition:!!previous };
}
