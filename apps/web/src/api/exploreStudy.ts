import { useQuery } from '@tanstack/react-query';
import type { ExploreAnalyzeRequest, ExploreAnalyzeResponse } from '../../../../packages/contracts/src/explore';
import { liveFetch } from './client';

export function useExploreStudy(studyId: string | null) {
  return useQuery({
    queryKey: ['explore-study-full', studyId],
    enabled: Boolean(studyId),
    gcTime:0,
    refetchOnMount:'always',
    refetchOnWindowFocus:false,
    retry: false,
    queryFn: ({ signal }) => liveFetch<{ response: ExploreAnalyzeResponse; request: ExploreAnalyzeRequest; projectId?: string | null }>(
      `/explore/studies/${encodeURIComponent(studyId!)}`, { signal,cache:'no-store' },
    ),
  });
}
