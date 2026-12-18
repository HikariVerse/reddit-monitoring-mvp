import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Layers, Sparkles } from 'lucide-react';
import type { MeaningChoice, MeaningSuggestions } from '../../../../../packages/contracts/src/quick-search';
import { liveFetch } from '@/api/client';
import { useI18n } from '@/i18n/translations';
import type { ExploreResearchPlatform } from './exploreSources';

export function ExploreMeaningPicker({
  query,
  platforms,
  fromDate,
  toDate,
  selected,
  onSelect,
}: {
  query: string;
  platforms: readonly ExploreResearchPlatform[];
  fromDate?: string;
  toDate?: string;
  selected: MeaningChoice | null;
  onSelect: (choice: MeaningChoice | null) => void;
}) {
  const { t } = useI18n();
  const trimmed = query.trim();
  const [debounced, setDebounced] = useState(trimmed);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(trimmed), 280);
    return () => window.clearTimeout(timer);
  }, [trimmed]);

  const enabled = debounced.length >= 2 && debounced.length <= 200 && platforms.length > 0 && !(fromDate && toDate && fromDate > toDate);
  const suggestions = useQuery({
    queryKey: ['explore-meanings', debounced, platforms.join(','), fromDate ?? '', toDate ?? ''],
    enabled,
    staleTime: 60_000,
    retry: false,
    queryFn: ({ signal }) =>
      liveFetch<MeaningSuggestions>('/explore/suggestions', {
        method: 'POST',
        signal,
        body: JSON.stringify({
          query: debounced,extended:true,
          platforms: [...platforms],
          ...(fromDate ? { fromDate } : {}),
          ...(toDate ? { toDate } : {}),
        }),
      }),
  });

  const choices = suggestions.data?.choices ?? [];
  if (!enabled || choices.length < 2) return null;

  return (
    <div
      className="mt-2.5 flex flex-wrap items-center gap-2 rounded-lg border border-border/80 bg-muted/35 px-3 py-2 text-xs"
      role="group"
      aria-label={t('Detected keyword meanings', '检测到多种词义，可选择下钻或全选')}
    >
      <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
        <Sparkles size={13} className="text-primary" aria-hidden="true" />
        {t('Multiple meanings detected:', '识别到多种词义：')}
      </span>
      <button
        type="button"
        aria-pressed={selected === null}
        onClick={() => onSelect(null)}
        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
          selected === null
            ? 'border-primary bg-primary text-primary-foreground'
            : 'border-border bg-background text-foreground hover:bg-muted'
        }`}
      >
        <Layers size={11} aria-hidden="true" />
        <span>{t('All meanings (compare)', '全选（总览对比不同语义）')}</span>
      </button>
      {choices.map((choice) => {
        const active = selected?.id === choice.id;
        return (
          <button
            key={choice.id}
            type="button"
            aria-pressed={active}
            onClick={() => onSelect(active ? null : choice)}
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
              active
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-background text-foreground hover:bg-muted'
            }`}
          >
            <span>{choice.label}</span>
            {typeof choice.count === 'number' && choice.count > 0 && (
              <span className="tabular-nums opacity-75">({choice.count})</span>
            )}
          </button>
        );
      })}
      <span className="ml-auto text-[11px] text-muted-foreground">
        {selected
          ? t(`Locked to "${selected.label}" — other meanings excluded.`, `已锁定「${selected.label}」，分析时将自动隔离其他词义。`)
          : t('Select one to isolate, or keep all to compare across platforms.', '点选单个词义精准下钻，或保持全选进入跨语义/跨平台总览。')}
      </span>
    </div>
  );
}
