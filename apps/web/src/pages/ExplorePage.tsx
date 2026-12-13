import { lazy, Suspense } from 'react';
import { ExploreInsightsWorkspace } from '../components/explore/ExploreInsightsWorkspace';
import { useSavedQueriesQuery } from '../api/hooks';
import { useExploreStudy } from '../api/exploreStudy';
import { ApiError } from '../contracts/api';
import { Button } from '../components/ui/button';

const ArchiveSearchPage = lazy(() => import('../components/ArchiveWorkspace').then(({ ArchiveSearchPage }) => ({ default: ArchiveSearchPage })));

export function ExplorePage({ search, onNavigate }: { search: string; onNavigate: (path: string) => void }) {
  const params = new URLSearchParams(search);
  if (params.get('view') === 'archive') {
    return <Suspense fallback={<p className="ds-page" role="status">正在读取归档…</p>}>
      <ArchiveSearchPage project={params.get('projectId') ?? ''} refId={params.get('archiveRefId')} onNavigate={onNavigate} />
    </Suspense>;
  }
  return <ExploreStudy params={params} search={search} onNavigate={onNavigate} />;
}

function ExploreStudy({ params, search, onNavigate }: { params: URLSearchParams; search: string; onNavigate: (path: string) => void }) {
  const savedId = params.get('savedQuery');
  const queries = useSavedQueriesQuery(Boolean(savedId));
  const saved = queries.data?.queries.find(({ id }) => id === savedId)?.query;
  const studyId = params.get('studyId');
  const study = useExploreStudy(studyId);
  if (studyId && study.isPending) return <div className="ds-page" role="status">正在读取研究快照…</div>;
  if (studyId && study.isError) {
    const status = study.error instanceof ApiError ? study.error.status : null;
    const message = status === 429 ? '请求较频繁，请稍后重新读取研究快照。'
      : status === 403 || status === 404 ? '无法读取研究快照，请核对来源权限或快照是否仍可用。'
      : '暂时无法读取研究快照，请稍后重试。';
    return <div className="ds-page space-y-3" role="alert"><p>{message}</p>
      <Button variant="outline" onClick={() => { void study.refetch(); }}>重新读取快照</Button>
    </div>;
  }
  if (savedId && queries.isPending) return <div className="ds-page" role="status">正在加载研究查询…</div>;
  if (savedId && saved?.kind !== 'research') return <div className="ds-page" role="alert">无法读取该研究查询。</div>;
  return (
    <ExploreInsightsWorkspace
      key={search}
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
