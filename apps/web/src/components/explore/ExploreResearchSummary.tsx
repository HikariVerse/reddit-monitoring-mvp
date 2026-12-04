import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { ExploreEvidenceSummaryResponse, ExplorePanelId } from '../../../../../packages/contracts/src/explore';
import { liveFetch } from '@/api/client';
import { useI18n } from '@/i18n/translations';
import { safeHttpUrl } from '@/lib/sourceLabels';
import { Button } from '../ui/button';

export interface FindingStat {
  label: string;
  value: string;
  unit?: string;
  lines: string[];
  /** 语义色：负面/风险类数值用 warm，其余沿用正文色 */
  tone?: 'warm' | 'plain';
}

export function ExploreResearchSummary({
  studyId,
  panelIds,
  title,
  deterministicFindings = [],
  stats,
}: {
  studyId: string;
  panelIds?: readonly ExplorePanelId[];
  title: string;
  deterministicFindings?: readonly string[];
  /** 有统计口径时用四列指标代替条目列表（原型的结果页做法） */
  stats?: readonly FindingStat[];
}) {
  const { t, lang } = useI18n();
  const [enabled, setEnabled] = useState(false);
  const [source, setSource] = useState<number | null>(null);
  const summary = useQuery({ queryKey: ['research-summary', studyId, panelIds, lang], enabled,
    queryFn: ({ signal }) => liveFetch<ExploreEvidenceSummaryResponse>('/explore/summary', {
      method: 'POST', signal, body: JSON.stringify({ studyId, panelIds, language: lang }),
    }), staleTime: 300_000, retry: false });
  const quote = summary.data?.sources?.find(({ number }) => number === source)?.item;
  const url = safeHttpUrl(quote?.url);
  return <section className="explore-findings-card" aria-label={title}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="m-0 inline-flex items-center gap-2 text-sm font-semibold text-foreground"><Sparkles size={14} className="text-signal" />{title}</h3>
      <Button type="button" size="sm" variant="outline" loading={summary.isFetching} onClick={() => {
        if (enabled) void summary.refetch(); else setEnabled(true);
      }}>{summary.isFetching ? t('Summarizing…', '正在归纳…') : t('Generate AI summary', '生成 AI 深度归纳')}</Button>
    </div>
    {!enabled && stats && stats.length > 0 && (
      <div className="explore-finding-stats">
        {stats.map((stat) => (
          <div className="explore-finding-stat" key={stat.label}>
            <span className="explore-finding-label">{stat.label}</span>
            <span className={`explore-finding-value tabular-nums${stat.tone === 'warm' ? ' is-warm' : ''}`}>
              {stat.value}
              {stat.unit && <em>{stat.unit}</em>}
            </span>
            {stat.lines.map((line) => (
              <span className="explore-finding-line" key={line}>{line}</span>
            ))}
          </div>
        ))}
      </div>
    )}
    {!enabled && (!stats || stats.length === 0) && deterministicFindings.length > 0 && (
      <ul className="m-0 list-disc space-y-1.5 pl-4 text-foreground/90">
        {deterministicFindings.map((item, idx) => (
          <li key={idx}>{item}</li>
        ))}
      </ul>
    )}
    {!enabled && (!stats || stats.length === 0) && deterministicFindings.length === 0 && (
      <p className="m-0 text-xs text-text-muted">{t('Charts are ready. Summarize this snapshot when needed.', '图表已就绪；可按需归纳当前快照，摘录将发送至已配置的模型服务。')}</p>
    )}
    {(summary.isError || summary.data?.state === 'unavailable') && <p role="status">{t('Summary unavailable. Charts and evidence remain available.', '当前无法生成总结，可继续查看图表和原文，或重试。')}</p>}
    {summary.data?.state === 'empty' && <p role="status">{t('No grounded findings in the available excerpts.', '现有摘录暂无足够依据形成明确发现。')}</p>}
    {summary.data?.state === 'ready' && <>
      <p className="m-0 text-muted-foreground">{t(`Qualitative review of ${summary.data.sampled} diverse excerpts; platform denominators remain separate.`, `基于 ${summary.data.sampled} 条多样化摘录的定性归纳；各平台、各指标分母保持独立。`)}</p>
      <ul className="m-0 list-disc space-y-2 pl-4">{summary.data.points.map((point, index) => <li key={index}>
        {point.text} <span className="inline-flex gap-1">{point.sources.map((number) => <Button key={number} variant="ghost" size="xs" onClick={() => setSource(number)}>{t('Source', '原文')} {number}</Button>)}</span>
      </li>)}</ul>
    </>}
    {quote && <blockquote className="m-0 space-y-1 rounded-md bg-muted p-3">
      <b>{quote.title}</b><p className="m-0 whitespace-pre-wrap">{quote.focus || quote.text}</p>
      {url && <a href={url} target="_blank" rel="noopener noreferrer" className="text-primary underline">{t('Open source', '打开原文')}</a>}
      <Button variant="ghost" size="xs" onClick={() => setSource(null)}>{t('Close quote', '收起摘录')}</Button>
    </blockquote>}
  </section>;
}
