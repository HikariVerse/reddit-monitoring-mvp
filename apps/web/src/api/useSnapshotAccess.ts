import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { liveFetch } from './client';

export function useSnapshotAccess(kind:'report'|'study', id?:string) {
  const path='/research/access/'+kind+'/'+encodeURIComponent(id ?? '');
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>()=>pending.current?.abort(),[path]);
  // Detail responses are already authorized. Recheck active tabs without downloading the snapshot again.
  const access=useQuery({
    queryKey:['snapshot-access',kind,id],
    queryFn:({signal})=>liveFetch<{allowed:true}>(path,{signal,cache:'no-store'}),
    enabled:Boolean(id),
    initialData:{allowed:true as const},
    gcTime:0,
    retry:false,
    refetchOnMount:false,
    refetchOnWindowFocus:'always',
    refetchInterval:60000,
  });
  async function verifyExport() {
    if (!id || access.isError) return false;
    pending.current?.abort();
    const controller=new AbortController();
    pending.current=controller;
    try {
      const check=await liveFetch<{allowed:true}>(path+'?purpose=export',{signal:controller.signal,cache:'no-store'});
      return !controller.signal.aborted && check.allowed===true;
    } catch {
      if (!controller.signal.aborted) void access.refetch();
      return false;
    } finally {
      if (pending.current===controller) pending.current=null;
    }
  }
  return {denied:access.isError || !access.data.allowed, verifyExport};
}
