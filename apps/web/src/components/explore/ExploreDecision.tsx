import { useI18n } from '@/i18n/translations';
import type { ResearchReading } from '../../../../../packages/contracts/src/research-readings';

const kinds: Record<string, string> = {
  预算: 'Budget', 实付: 'Reported payment', 标价: 'List price', 促销价: 'Promotion',
  价差: 'Difference', 换算参考: 'Converted amount', 订阅: 'Subscription', 未分类: 'Unclassified',
};

export function ExploreDecision({ reading, question, onEvidence }: {
  reading: ResearchReading;
  question: string;
  onEvidence: (id: string, label: string) => void;
}) {
  const { t, lang } = useI18n();
  const { observation, comparison, amounts, needs } = reading;
  const coverage = comparison?.coverage;
  const open = (id: string, label: string, text = t('View source', '看原文')) =>
    <button type="button" className="explore-finding-link" aria-label={text + ' · ' + label}
      onClick={() => onEvidence(id, label)}>{text} →</button>;
  const attribute = comparison && t(comparison.attributeEn, comparison.attribute);
  const rows = needs ? needs.rows.map(row => {
    const name = t(row.attributeEn, row.attribute);
    const context = row.documents - row.direct;
    return {
      name,
      detail: <span className="explore-demand-detail">
        <span className="explore-demand-bar" aria-hidden="true">
          <span style={{width: `${100 * row.direct / needs.total}%`}} />
          <span style={{width: `${100 * context / needs.total}%`}} />
        </span>
        {t(`${row.direct} same sentence · ${context} context only`, `同句 ${row.direct} 篇 · 仅同篇 ${context} 篇`)}
      </span>,
      count: t(`${row.documents} items · ${row.threads} known threads`, `${row.documents} 篇 · 已知 ${row.threads} 串`),
      id:row.evidence_ref.id, label:name,
    };
  }) : comparison ? comparison.rows.map(row => {
    const direction = row.direction === 'positive' ? t('Positive', '正面')
      : row.direction === 'negative' ? t('Negative', '负面') : t('Mixed', '正负并存');
    return { name:row.product, detail:direction, count:t(`${row.documents} items`, `${row.documents} 篇`),
      id:row.evidence_ref.id, label:[row.product, attribute, direction].join(' · ') };
  }) : (amounts ?? []).map(row => {
    const currency = row.currency.startsWith('unknown') ? t('Currency unknown', '币种待核') : row.currency;
    const name = t(kinds[row.kind] ?? row.kind, row.kind) + ' · ' + currency;
    return { name, detail:row.example || '—', count:t(`${row.documents} items`, `${row.documents} 篇`),
      id:row.evidence_ref.id, label:name };
  });
  const renderRow = (row: typeof rows[number]) => <li key={row.id}>
    <strong>{row.name}</strong><span>{row.detail}</span><span className="tabular-nums">{row.count}</span>
    {open(row.id, row.label)}
  </li>;
  return <section className={`explore-findings-card explore-decision${needs ? ' explore-decision-needs' : ''}`} aria-label={t('Research answer', '研究回答')}>
    <h3>{question || (comparison ? t(`Compare ${attribute}`, `逐款核对${attribute}`) :
      needs ? t('What to ask before recommending', '推荐前应先确认什么') : t('What did buyers pay?', '现有材料能说明实付价格吗？'))}</h3>
    <p>{observation[lang]}{t('.', '。')}</p>
    {needs ? <div className="flex flex-wrap gap-x-4 gap-y-1">
      {[reading, ...(reading.supporting ?? [])].map(({label, evidence_ref: ref}) => {
        const condition = needs.rows.find(row => label.startsWith(row.attribute + ' · '));
        if (!ref || !condition) return null;
        const title = t(`${condition.attributeEn} · same sentence (${ref.member_count})`, `${condition.attribute} · 同句原文 ${ref.member_count} 篇`);
        return <span key={ref.id}>{open(ref.id, title, title)}</span>;
      })}
    </div> : !comparison && reading.evidence_ref && open(reading.evidence_ref.id, t(observation.labelEn, reading.label), t('Review supporting items', '查看判断依据'))}
    {rows.length > 0 && <>
      <div className="explore-decision-scope">
        {needs ? t(`How many of the ${needs.total} product inquiries mention each condition?`,
          `在 ${needs.total} 篇选购咨询中，各有多少篇提到以下条件？`)
          : coverage ? t(`${coverage.documents} distinct items · ${coverage.threads} known threads`,
          `所列型号共涉及 ${coverage.documents} 篇去重原文，已识别 ${coverage.threads} 个讨论串`)
          : comparison ? t('Thread overlap unknown', '各型号间的讨论串重叠情况未知')
            : t('Example amounts by purpose and currency', '按用途与币种查看金额示例')}
        {!!coverage?.shared && t(` · ${coverage.shared} cover multiple models`, ` · ${coverage.shared} 篇涉及多款`)}
        {!!coverage?.missing && t(` · ${coverage.missing} missing thread IDs`, ` · ${coverage.missing} 篇缺讨论串标识`)}
        {comparison?.truncated && t(' · Partial results', ' · 仅展示部分反馈')}
        {needs ? t(' Includes explicit requests in titles. Each row counts distinct items and can overlap others.',
          ' 含标题中明确求推荐的咨询，每行按原文去重，行间不可相加。') : t(' · Counts can overlap', ' · 各行篇数不可相加')}
      </div>
      {needs && <div className="explore-demand-key">
        <span>{t('In the request sentence', '与诉求出现在同一句')}</span>
        <span>{t('Elsewhere in the item, verify the link', '仅在同篇其他位置出现，需核对是否相关')}</span>
      </div>}
      <ul>{rows.slice(0, 5).map(renderRow)}</ul>
      {rows.length > 5 && <details><summary>{t(`Show ${rows.length - 5} more`, `展开其余 ${rows.length - 5} 行`)}</summary>
        <ul>{rows.slice(5).map(renderRow)}</ul></details>}
    </>}
    <p className="explore-decision-next"><strong>{t('Next check', '下一步核查')}</strong>{t(observation.checkEn ?? '', observation.checkZh ?? '')}</p>
  </section>;
}
