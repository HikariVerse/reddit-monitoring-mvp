import { ExploreInsightsWorkspace } from '../components/explore/ExploreInsightsWorkspace';
import { useSavedQueriesQuery } from '../api/hooks';

export function ExplorePage({ search, onNavigate }: { search: string; onNavigate: (path: string) => void }) {
  const params = new URLSearchParams(search);
  const savedId = params.get('savedQuery');
  const queries = useSavedQueriesQuery(Boolean(savedId));
  const saved = queries.data?.queries.find(({ id }) => id === savedId)?.query;
  if (savedId && queries.isPending) return <div className="ds-page" role="status">正在加载研究查询…</div>;
  if (savedId && saved?.kind !== 'research') return <div className="ds-page" role="alert">无法读取该研究查询。</div>;
  return (
    <ExploreInsightsWorkspace
      key={savedId ?? 'explore'}
      initialSavedQuery={saved?.kind === 'research' ? saved : undefined}
      initialProjectId={params.get('projectId') ?? undefined}
      initialArchiveRefId={params.get('archiveRefId') ?? undefined}
      initialStudyId={params.get('studyId') ?? undefined}
      initialQuery={params.get('query') ?? undefined}
      returnTo={params.get('returnTo') ?? undefined}
      onNavigate={onNavigate}
    />
  );
}
