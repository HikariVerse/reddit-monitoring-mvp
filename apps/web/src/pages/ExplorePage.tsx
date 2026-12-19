import { lazy, Suspense } from 'react';
import { ExploreInsightsWorkspace } from '../components/explore/ExploreInsightsWorkspace';
import { ExploreProgressPanel } from '../components/explore/ExploreProgressPanel';
import { ExploreLoadingCard } from '../components/explore/ResearchProgressView';
import { useSavedQueriesQuery } from '../api/hooks';
import { useExploreStudy } from '../api/exploreStudy';
import { ApiError } from '../contracts/api';
import { Button } from '../components/ui/button';

const ResearchSession = lazy(() => import('./ResearchSession'));
const ArchiveSearchPage = lazy(() => import('../components/ArchiveWorkspace').then(({ ArchiveSearchPage }) => ({ default: ArchiveSearchPage })));

export function ExplorePage({ owner, search, onNavigate }: { owner: string; search: string; onNavigate: (path: string) => void }) {
  const params = new URLSearchParams(search);
  if (params.get('view') === 'archive') {
    return <Suspense fallback={<div className="ds-page"><ExploreLoadingCard title="正在读取归档检索工作台…" subtitle="加载归档索引与检索视图" /></div>}>
      <ArchiveSearchPage project={params.get('projectId') ?? ''} refId={params.get('archiveRefId')} onNavigate={onNavigate} />
    </Suspense>;
  }
  const runId=params.get('runId');
  if (runId && /^[a-zA-Z0-9_-]{4,80}$/.test(runId)) return <div className="ds-page">
    <ExploreProgressPanel runId={runId} query="恢复分析进度" sourceLabel="探索" resume={studyId=>{
      const restored=new URLSearchParams(params);
      restored.delete('runId');
      if(studyId){
        for(const key of ['reading','intersect','savedQuery','evidenceId','evidenceOffset']) restored.delete(key);
        restored.set('studyId',studyId);
      }
      onNavigate('/explore'+(restored.size?'?'+restored:''));
    }}/>
  </div>;
  // A saved scope is authoritative. Legacy mode links open the same editor.
  const study = params.get('studyId');
  const scoped = ['savedQuery','projectId','archiveRefId'].some(k=>params.has(k));
  if (study ? study.startsWith('atlas_') : !scoped) {
    return (
      <Suspense fallback={<div className="ds-page"><ExploreLoadingCard title="正在加载智能研究工作台…" subtitle="准备研究控制台与近期任务列表" /></div>}>
        <ResearchSession owner={owner} search={search} go={onNavigate} />
      </Suspense>
    );
  }
  return <ExploreStudy params={params} search={search} onNavigate={onNavigate} />;
}

function ExploreStudy({ params, search, onNavigate }: { params: URLSearchParams; search: string; onNavigate: (path: string) => void }) {
  const studyId = params.get('studyId');
  const savedId = studyId ? null : params.get('savedQuery');
  const queries = useSavedQueriesQuery(Boolean(savedId));
  const saved = queries.data?.queries.find(({ id }) => id === savedId)?.query;
  const study = useExploreStudy(studyId);
  if (studyId && study.isPending) return <div className="ds-page"><ExploreLoadingCard title="正在读取研究快照…" subtitle="加载 14 维统计分析与可溯源原文" /></div>;
  if (studyId && study.isError) {
    const status = study.error instanceof ApiError ? study.error.status : null;
    const message = status === 429 ? '请求较频繁，请稍后重新读取研究快照。'
      : status === 403 || status === 404 ? '无法读取研究快照，请核对来源权限或快照是否仍可用。'
      : '暂时无法读取研究快照，请稍后重试。';
    return <div className="ds-page space-y-3" role="alert"><p>{message}</p>
      <Button variant="outline" onClick={() => { void study.refetch(); }}>重新读取快照</Button>
    </div>;
  }
  if (savedId && queries.isPending) return <div className="ds-page"><ExploreLoadingCard title="正在加载已保存的研究查询…" subtitle="恢复检索条件与范围配置" /></div>;
  if (savedId && saved?.kind !== 'research') return <div className="ds-page" role="alert">无法读取该研究查询。</div>;
  // The stored request is authoritative, even when a copied link has extra parameters.
  const savedQuery = saved?.kind === 'research' ? saved : undefined;
  const request = study.data?.request ?? savedQuery?.request;
  const projectId = request?.projectId ?? (studyId ? study.data?.projectId : !savedId ? params.get('projectId') : undefined);
  const archiveRefId = studyId || savedId ? request?.archiveRefId : params.get('archiveRefId');
  if (archiveRefId && !projectId) return <div className="ds-page space-y-3" role="alert">
    <p>归档关联缺少所属项目。请从研究概览重新选择归档范围。</p>
    <Button variant="outline" onClick={() => onNavigate('/projects?view=list')}>查看全部研究</Button>
  </div>;
  return (
    <ExploreInsightsWorkspace
      key={search}
      initialSavedQuery={savedQuery}
      initialPlatforms={params.get('platform') === 'web' || params.get('platform') === 'reddit' || params.get('platform') === 'x' ? [params.get('platform') as 'web' | 'reddit' | 'x'] : undefined}
      savedProjectStudy={study.data?.response}
      initialRequest={study.data?.request}
      initialProjectId={projectId ?? undefined}
      initialArchiveRefId={archiveRefId ?? undefined}
      initialStudyId={params.get('studyId') ?? undefined}
      initialEvidenceId={params.get('evidenceId') ?? undefined}
      initialEvidenceOffset={Math.max(0, Math.min(50000, Number(params.get('evidenceOffset')) || 0))}
      initialIntersections={params.getAll('intersect')}
      initialQuery={params.get('query') ?? params.get('q') ?? undefined}
      returnTo={/^\/(?:projects|reports|workspace)(?:[/?#]|$)/.test(params.get('returnTo') ?? '') ? params.get('returnTo')! : undefined}
      onNavigate={onNavigate}
    />
  );
}
