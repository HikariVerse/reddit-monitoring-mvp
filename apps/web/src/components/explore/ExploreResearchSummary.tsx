import { useMutation } from '@tanstack/react-query';
import { useReportModulesQuery } from '@/api/reports';
import type { FindingStat } from './exploreFindings';
import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { ExploreEvidenceSummaryResponse, ExplorePanelId } from '../../../../../packages/contracts/src/explore';
import { liveFetch } from '@/api/client';
import { useI18n } from '@/i18n/translations';
import { safeHttpUrl } from '@/lib/sourceLabels';
import { Button } from '../ui/button';

export function ExploreResearchSummary({
  studyId,
  panelIds,
  title,
  onOpenEvidence,
  stats,
}: {
  studyId: string;
  panelIds?: readonly ExplorePanelId[];
  title: string;
  onOpenEvidence?: (id: string, label: string) => void;
  /** 有统计口径时用四列指标代替条目列表（原型的结果页做法） */
  stats?: readonly FindingStat[];
}) {
  const { t, lang } = useI18n();
  const modules = useReportModulesQuery();
  const configured = modules.data?.llm.configured === true;
  const [source, setSource] = useState<number | null>(null);
  const summary = useMutation({
    mutationKey: ['research-summary', studyId, panelIds, lang],
    mutationFn: () => liveFetch<ExploreEvidenceSummaryResponse>('/explore/summary', {
      method: 'POST', body: JSON.stringify({ studyId, panelIds, language: lang }),
    }),
    retry: false,
  });
  if (!configured && !stats && modules.isPending) return null;
  const quote = summary.data?.sources?.find(({ number }) => number === source)?.item;
  const url = safeHttpUrl(quote?.url);
  return <section className="explore-findings-card" aria-label={title}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="m-0 inline-flex items-center gap-2 text-sm font-semibold text-foreground"><Sparkles size={14} className="text-signal" />{title}</h3>
      {!configured && !modules.isPending && <span className="text-xs text-text-muted">
        {modules.isError ? t('Cannot check AI availability.','无法核对模型状态。') :
          t('AI summary unavailable. Ask your administrator to configure a model.','暂无法生成 AI 归纳，请联系管理员配置模型。')}
        {modules.isError && <Button size="xs" variant="outline" disabled={modules.isFetching}
          onClick={()=>void modules.refetch()}>{t('Check again','重新检查')}</Button>}
      </span>}
      {configured && <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-text-muted">{t('Sends excerpts to the configured model. Usage may be billed.', '将摘录发送至已配置的模型，可能产生费用。')}</span>
        <Button type="button" size="sm" variant="outline" loading={summary.isPending} disabled={summary.isPending}
          onClick={() => { setSource(null); summary.mutate(); }}>
          {summary.isPending ? t('Summarizing…', '正在归纳…') : t('Generate AI summary', '生成 AI 归纳')}
        </Button>
      </div>}
    </div>
    {stats && stats.length > 0 && (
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
            {onOpenEvidence && stat.evidenceId && <button type="button" className="explore-finding-link"
              aria-label={t('View sources for ', '查看原文 · ') + stat.label}
              onClick={() => onOpenEvidence(stat.evidenceId!, stat.label)}>{t('View sources', '核对原文')} →</button>}
          </div>
        ))}
      </div>
    )}
    {stats?.length === 0 && <p className="m-0 text-xs text-text-muted">
      {t('No clear pattern yet. Review the underlying evidence or broaden the sample.', '当前资料尚未形成明确线索，可查看面板原文或扩大样本范围。')}
    </p>}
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
