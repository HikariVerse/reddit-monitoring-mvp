export function pricePeriodLabel(period?: string, language: 'zh' | 'en' = 'zh'): string {
  const labels: Record<string, [string, string]> = {
    one_time: ['计费周期未明确', 'Billing period unspecified'], weekly: ['每周', 'Weekly'], daily: ['每天', 'Daily'],
    month: ['每月', 'Monthly'], year: ['每年', 'Annual'], week: ['每周', 'Weekly'], day: ['每天', 'Daily'],
    mo: ['每月', 'Monthly'], yr: ['每年', 'Annual'], unspecified: ['计费周期未明确', 'Billing period unspecified'], monthly: ['每月', 'Monthly'], annual: ['每年', 'Annual'] };
  return labels[period ?? 'unspecified']?.[language === 'zh' ? 0 : 1] ?? period ?? '';
}

export function priceAmountRoleLabel(role?: string, language: 'zh' | 'en' = 'zh'): string {
  const labels: Record<string, [string, string]> = { point: ['单点报价', 'Quoted amount'], low: ['区间下限', 'Range lower endpoint'], high: ['区间上限', 'Range upper endpoint'] };
  return labels[role ?? '']?.[language === 'zh' ? 0 : 1] ?? role ?? '';
}

export function priceCohortLabel(row: { cohort?: string; currency?: string; period?: string; target?: string; target_label?: string; kind?: string; amount_role?: string }, language: 'zh' | 'en' = 'zh'): string {
  if (!row.currency && !row.target && !row.target_label) return row.cohort ?? '';
  return [row.currency, row.target_label ?? row.target, pricePeriodLabel(row.period, language), row.kind, priceAmountRoleLabel(row.amount_role, language)].filter(Boolean).join(' / ');
}
