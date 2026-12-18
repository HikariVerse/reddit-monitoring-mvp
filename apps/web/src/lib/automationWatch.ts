import { useQuery } from '@tanstack/react-query';
import { liveFetch } from '../api/client';
import type { ReportScheduleDto } from '../api/reports';

export const automationPath = '/settings?tab=automation';

export type Upcoming = { id: string; name: string; timezone: string; due: string; retry: boolean; late: boolean };
export type Watch = { upcoming: Upcoming[]; running: number; waiting: number; focus: ReportScheduleDto | null };

export function useWatch(id: string) {
  return useQuery({
    queryKey: ['reportSchedules', 'watch', id],
    refetchInterval: 30_000,
    retry: false,
    gcTime: 0,
    queryFn: () => liveFetch<Watch>('/reports/schedules/watch' + (id ? '?planId=' + encodeURIComponent(id) : '')),
  });
}

export const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

export function shortClock(date: string, timeZone: string) {
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone,
      month: 'short',
      day: 'numeric',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZoneName: 'shortOffset',
    }).format(new Date(date));
  } catch {
    return date;
  }
}
