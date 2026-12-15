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

export function priceCohortLabel(row: { cohort?: string; currency?: string; period?: string; target?: string; target_label?: string; kind?: string; amount_role?: string; market?: string; publication_month?: string; specification?: string; isolated?: boolean }, language: 'zh' | 'en' = 'zh'): string {
  if (!row.currency && !row.target && !row.target_label) return row.cohort ?? '';
  const zh = language === "zh";
  const kindNames: Record<string, string> = { "标价": "List price", "预算": "Budget", "实付": "Reported payment", "订阅": "Subscription", "促销价": "Promotion", "折扣": "Discount" };
  const kind = !zh && row.kind ? kindNames[row.kind] ?? row.kind : row.kind;
  const market = row.market === "unknown" ? (zh ? "市场未明" : "Market unknown") : row.market;
  const month = row.publication_month === "unknown" ? (zh ? "发布日期不明" : "Date unknown") : row.publication_month;
  const period = row.publication_month && row.period === "unspecified" && row.kind !== "订阅" ? "" : pricePeriodLabel(row.period, language);
  return [row.currency, row.target_label ?? row.target, row.specification === "unspecified" ? (zh ? "规格未确认" : "Specification unknown") : row.specification,
    market, month, period, kind, priceAmountRoleLabel(row.amount_role, language),
    row.isolated ? (zh ? '逐篇保留' : 'Single-document group') : ''].filter(Boolean).join(" / ");
}
