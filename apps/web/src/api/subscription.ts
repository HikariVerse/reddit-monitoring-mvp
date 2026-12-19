import { useQuery } from '@tanstack/react-query';
import type { Limits, Plan } from '../lib/subscription';
import { liveFetch } from './client';

export interface PublicPlanCatalogItem {
  tier: 'free' | 'pro' | string;
  limits: Limits;
  workspace: {
    maxProjects: number;
    maxBatchLimit: number;
    maxLookbackDays: number;
    allowProviderChoice: boolean;
    exportEnabled: boolean;
  };
}

export const DEFAULT_PUBLIC_PLANS: PublicPlanCatalogItem[] = [
  {
    tier: 'free',
    limits: {
      dailySmart:0,dailyDeep:0,studyCents:0,monthCents:0,studyWindows:300,parallelStudies:1,multiSource:1,
      dailyReports: 10,
      dailyAssistant: 5,
      dailyMcpWrites: 5,
      dailyEmails: 3,
      maxSchedules: 3,
      minMinutes: 1440,
    },
    workspace: {
      maxProjects: 3,
      maxBatchLimit: 2000,
      maxLookbackDays: 7,
      allowProviderChoice: false,
      exportEnabled: true,
    },
  },
  {
    tier: 'pro',
    limits: {
      dailySmart:10,dailyDeep:2,studyCents:300,monthCents:5000,studyWindows:1350,parallelStudies:2,multiSource:1,
      dailyReports: 100,
      dailyAssistant: 50,
      dailyMcpWrites: 50,
      dailyEmails: 30,
      maxSchedules: 20,
      minMinutes: 60,
    },
    workspace: {
      maxProjects: 20,
      maxBatchLimit: 5000,
      maxLookbackDays: 30,
      allowProviderChoice: true,
      exportEnabled: true,
    },
  },
];

export function usePublicPlansQuery() {
  return useQuery({
    queryKey: ['public-plans'],
    queryFn: ({ signal }) => liveFetch<{ plans: PublicPlanCatalogItem[] }>('/public/plans', { signal }),
    staleTime: 60_000,
    retry: 1,
  });
}

export function useSubscriptionQuery(userId?: string, admin = false) {
  return useQuery({
    queryKey: ['subscription', userId, admin],
    queryFn: ({signal}) => liveFetch<Plan>(admin ? '/access/subscriptions/' + userId : '/access/subscription', {signal}),
    enabled: Boolean(userId),
    staleTime: 15_000,
    refetchInterval: 60_000,
  });
}
