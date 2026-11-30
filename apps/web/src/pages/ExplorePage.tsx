import { ExploreInsightsWorkspace } from '../components/explore/ExploreInsightsWorkspace';
import { useSavedQueriesQuery } from '../api/hooks';
import { useQuery } from '@tanstack/react-query';
import { liveFetch } from '../api/client';
import type { ExploreAnalyzeRequest, ExploreAnalyzeResponse } from '../../../../packages/contracts/src/explore';

export function ExplorePage({ search, onNavigate }: { search: string; onNavigate: (path: string) => void }) {
  const params = new URLSearchParams(search);
  const savedId = params.get('savedQuery');
  const queries = useSavedQueriesQuery(Boolean(savedId));
  const saved = queries.data?.queries.find(({ id }) => id === savedId)?.query;
  const studyId = params.get('studyId');
  const study = useQuery({ queryKey: ['explore-study-full', studyId], enabled: Boolean(studyId), retry: false,
    queryFn: ({ signal }) => liveFetch<{ response: ExploreAnalyzeResponse; request: ExploreAnalyzeRequest }>(`/explore/studies/${encodeURIComponent(studyId!)}`, { signal }) });
  if (studyId && study.isPending) return <div className="ds-page" role="status">正在读取研究快照…</div>;
  if (studyId && study.isError) return <div className="ds-page" role="alert">无法读取研究快照，请核对来源权限或重新研究。</div>;
  if (savedId && queries.isPending) return <div className="ds-page" role="status">正在加载研究查询…</div>;
  if (savedId && saved?.kind !== 'research') return <div className="ds-page" role="alert">无法读取该研究查询。</div>;
  return (
    <ExploreInsightsWorkspace
      key={savedId ?? params.get('studyId') ?? 'explore'}
      initialSavedQuery={saved?.kind === 'research' ? saved : undefined}
      initialPlatforms={params.get('platform') === 'web' || params.get('platform') === 'reddit' || params.get('platform') === 'x' ? [params.get('platform') as 'web' | 'reddit' | 'x'] : undefined}
      savedProjectStudy={study.data?.response}
      initialRequest={study.data?.request}
      initialProjectId={params.get('projectId') ?? undefined}
      initialArchiveRefId={params.get('archiveRefId') ?? undefined}
      initialStudyId={params.get('studyId') ?? undefined}
      initialEvidenceId={params.get('evidenceId') ?? undefined}
      initialEvidenceOffset={Math.max(0, Math.min(50000, Number(params.get('evidenceOffset')) || 0))}
      initialIntersections={params.getAll('intersect')}
      initialQuery={params.get('query') ?? undefined}
      returnTo={params.get('returnTo') ?? undefined}
      onNavigate={onNavigate}
    />
  );
}
