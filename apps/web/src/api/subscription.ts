import { useQuery } from '@tanstack/react-query';
import type { Plan } from '../lib/subscription';
import { liveFetch } from './client';

export function useSubscriptionQuery(userId?: string, admin = false) {
  return useQuery({
    queryKey: ['subscription', userId, admin],
    queryFn: ({signal}) => liveFetch<Plan>(admin ? '/access/subscriptions/' + userId : '/access/subscription', {signal}),
    enabled: Boolean(userId),
    staleTime: 15_000,
    refetchInterval: 60_000,
  });
}
