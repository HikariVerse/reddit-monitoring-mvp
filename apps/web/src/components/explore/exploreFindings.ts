import type { ExplorePanelId, ExplorePanelResult } from '../../../../../packages/contracts/src/explore.js';

export interface FindingStat {
  label: string;
  value: string;
  unit?: string;
  lines: string[];
  tone?: 'warm' | 'plain';
  evidenceId?: string;
}

type PanelMap = Partial<Record<ExplorePanelId, ExplorePanelResult | undefined>>;
type Signal = {
  label?: string; name?: string; brand?: string; documents?: number; size?: number; count?: number;
  sov_share?: number; evidence_ref?: { id?: string; member_count?: number };
};
const rows = (items: unknown) => Array.isArray(items) ? items as Signal[] : [];
const count = (row: Signal) => row.documents ?? row.size ?? row.count ?? 0;
const ranked = (items: unknown) => rows(items).filter(row => count(row) > 0).sort((a, b) => count(b) - count(a));
const ref = (row?: Signal) => row?.evidence_ref?.member_count === 0 ? undefined : row?.evidence_ref?.id;

export function exploreFindings(panelMap: PanelMap, total: number, t: (en: string, zh: string) => string) {
  const items: FindingStat[] = [];
  const metric = (panel: ExplorePanelId, id: string) => panelMap[panel]?.metrics.find(m => m.metric_id === id)?.data;
  const unit = t('items', '条');
  if (total <= 0) return items;
  if (total === 1) {
    const population = metric('P09', 'SL07');
    const first = ranked(population?.labels ?? population?.distribution)[0];
    return [{
      label: t('Single observation', '个案线索'), value: '1', unit, evidenceId: ref(first),
      lines: [t('Check this source before drawing conclusions.', '仅 1 条样本，暂不判断口碑或趋势。'),
        t('Try a longer time window or more terms.', '可扩大时间范围或补充同义词。')],
    }];
  }
  const feedback = metric('P11', 'OD06');
  const pain = ranked(feedback?.issue_groups ?? feedback?.clusters);
  if (pain.length) {
    const top = count(pain[0]);
    const tied = pain.filter(row => count(row) === top);
    items.push({
      label: t('Product feedback', '产品体验线索'), value: top.toLocaleString(), unit,
      lines: [tied.slice(0, 2).map(row => row.label || row.name).join('、'),
        tied.length > 1 ? t(`${tied.length} topics tied, counts overlap`, `${tied.length} 个主题并列，样本可重叠`)
          : t(`Of ${total} core items, verify in context`, `共 ${total} 条样本，建议复核原文`)],
      evidenceId: tied.length === 1 ? ref(pain[0]) : undefined,
    });
  }
  const polarity = metric('P09', 'SL09');
  const opinions = metric('P09', 'SL07');
  const den = polarity?.denominator;
  if (typeof polarity?.negative_rate === 'number' && typeof den === 'number' && den > 0) {
    const neg = rows(opinions?.labels ?? opinions?.distribution).find(row => row.label === 'negative');
    const n = neg?.documents ?? Math.round(polarity.negative_rate * den);
    items.push({
      label: t('Negative opinions', '负面评价'), tone: n ? 'warm' : 'plain',
      value: den < 5 ? String(n) : (polarity.negative_rate * 100).toFixed(1), unit: den < 5 ? unit : '%',
      lines: [t(`${n} negative of ${den} explicit opinions`, `明确正负评价 ${den} 条，负面 ${n} 条`),
        den < 5 ? t('Too few opinions to infer reputation', '评价较少，仅展示条数')
          : t(`All core items: ${total}`, `全部有效样本 ${total} 条`)],
      evidenceId: n > 0 ? ref(neg) : undefined,
    });
  }
  const prices = metric('P12', 'PR24');
  const amounts = metric('P12', 'MI24');
  if (typeof prices?.documents === 'number' && prices.documents > 0) {
    const cohorts = rows(amounts?.cohorts).length;
    items.push({
      label: t('Price discussions', '价格讨论'), value: String(prices.documents), unit, evidenceId: ref(prices),
      lines: [cohorts ? t(`${cohorts} separate price groups`, `${cohorts} 组可分别查看的金额`)
        : t('No comparable price group', '暂无可比较的价格组'),
        Number(amounts?.omitted_mentions) ? t(`${amounts?.omitted_mentions} mentions to verify`, `${amounts?.omitted_mentions} 次金额待核实`)
          : t('Mentions do not establish sales', '提及价格不代表成交价')],
    });
  }
  const requests = metric('P10', 'PR02');
  if (typeof requests?.documents === 'number' && requests.documents > 0) items.push({
    label: t('Active needs', '主动需求'), value: String(requests.documents), unit, evidenceId: ref(requests),
    lines: [t('Requests and solution searches', '用户求助与明确诉求'), t('Review the context of each request', '可核对需求场景和使用障碍')],
  });
  const topic = ranked(metric('P05', 'SR08')?.topics)[0];
  if (topic?.name) items.push({
    label: t('Largest topic', '讨论主题'), value: String(count(topic)), unit, evidenceId: ref(topic),
    lines: [topic.name, t(`Across ${total} core items`, `全部有效样本 ${total} 条`)],
  });
  const brand = ranked(metric('P13', 'MI05')?.brands)[0];
  if (brand?.brand) items.push({
    label: t('Brand mentions', '品牌提及'), value: String(count(brand)), unit, evidenceId: ref(brand),
    lines: [brand.brand, t('Discussion volume only', '仅代表讨论量')],
  });
  return items.slice(0, 4);
}
