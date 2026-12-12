import type { ExploreAnalyzeResponse } from '../../../../../packages/contracts/src/explore';
import type { ResourceDiscoveryResponse } from '../../api/reports';
import type { ReportRunCreateInputType } from '../../../../../packages/contracts/src/reports';

export type Readiness = 'pending' | 'empty' | 'unavailable' | 'limited' | 'ready';

// Discovery counts are candidates, never a combined denominator. A project, saved
// study or monitor uses its own material, not the global platform counters.
export function reportReadiness(
  source: ReportRunCreateInputType['primarySource'],
  result: ResourceDiscoveryResponse | null,
  snapshot?: ExploreAnalyzeResponse,
): Readiness {
  if (source === 'explore_study') {
    if (!snapshot) return 'pending';
    const counts = snapshot.platformStudies?.length
      ? snapshot.platformStudies.map(({ study }) => study?.sourceProfile.analyzedDocuments ?? 0)
      : [snapshot.sourceProfile.analyzedDocuments];
    const largest = Math.max(...counts);
    return !largest ? 'empty' : largest < 20 ? 'limited' : 'ready';
  }
  if (!result) return 'pending';
  const { archiveChannel: archive, pgChannel: pg, storiesChannel: stories } = result;
  if (source === 'project' || source === 'monitor') return 'ready';
  if (source === 'stories') return stories.status === 'unavailable' ? 'unavailable'
    : !stories.eventCount ? 'empty' : stories.eventCount < 8 ? 'limited' : 'ready';
  if (source === 'archive') return !archive.available && archive.status !== 'empty' ? 'unavailable'
    : !archive.matchedThreads ? 'empty' : archive.matchedThreads < 20 ? 'limited' : 'ready';
  if (source === 'pg_content') return pg.status === 'error' || pg.status === 'unavailable' ? 'unavailable'
    : !pg.matchedContentCount ? 'empty' : pg.matchedContentCount < 20 ? 'limited' : 'ready';
  const platforms = result.platforms?.filter(item => source !== 'reddit_pool' || item.platform === 'reddit');
  if (!platforms?.length) return 'unavailable';
  if (platforms.some(item => item.state === 'ready' || item.state === 'recent_gap')) return 'ready';
  if (platforms.some(item => (item.onlineMatches ?? 0) > 0 || (item.archiveThreads ?? 0) > 0)) return 'limited';
  return platforms.some(item => item.state === 'uncertain') ? 'unavailable' : 'empty';
}
