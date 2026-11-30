import { useId } from 'react';
import type { ResearchRetrievalPlan } from '../../../../../packages/contracts/src/retrieval';
import { useI18n } from '../../i18n/translations';

export function ResearchTermEditor({ plan, proposed, onApply, disabled }: {
  plan?: ResearchRetrievalPlan;
  proposed?: Partial<ResearchRetrievalPlan>;
  onApply: (plan: ResearchRetrievalPlan | undefined) => void;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const id = useId();
  const value = plan ?? { aliases: [], related: [], exclusions: [], ...proposed };
  return <details className="rounded-lg border border-border bg-card p-3">
    <summary className="cursor-pointer text-sm font-medium">{t('Review search terms', '审核检索条件')}{plan ? t(' · edited plan applied', ' · 已应用编辑方案') : ''}</summary>
    <p className="my-2 text-xs text-muted-foreground">{t('Equivalent names enter the core sample. Related terms only supply separate research material. Exclusions apply before sampling. Apply edits before rerunning; automatic proposals stay disabled for the edited plan.', '等价名称参与核心样本准入，关联词只补充独立研究资料，排除词在选样前生效。编辑后先应用再重新匹配；已编辑方案不会自动补回删去的提议词。')}</p>
    <form key={JSON.stringify(value)} className="grid gap-3" onSubmit={(event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const terms = (name: string) => [...new Set(String(data.get(name) ?? '').split(/\r?\n|[,，]/).map((term) => term.trim()).filter(Boolean))];
      const aliases = terms('aliases'), related = terms('related'), exclusions = terms('exclusions');
      const invalid = [aliases, related, exclusions].some((items) => items.length > 8 || items.some((term) => term.length > 80));
      const field = event.currentTarget.elements.namedItem('aliases') as HTMLTextAreaElement;
      field.setCustomValidity(invalid ? t('Use at most 8 terms per group, each up to 80 characters.', '每组最多 8 个词，每词最多 80 字符。') : '');
      if (!event.currentTarget.reportValidity()) return;
      onApply({ aliases, related, exclusions, archiveQuery: String(data.get('archiveQuery') ?? '').trim() || undefined });
    }}>
      <div className="grid gap-3 md:grid-cols-3">
        {(['aliases', 'related', 'exclusions'] as const).map((name, index) => <div key={name}>
          <label htmlFor={`${id}-${name}`} className="mb-1 block text-xs">{[t('Equivalent names', '等价名称'), t('Related terms', '关联词'), t('Exclude terms', '排除词')][index]}</label>
          <textarea id={`${id}-${name}`} name={name} className="wb-input min-h-20 w-full" rows={3} defaultValue={value[name].join('\n')} disabled={disabled}
            onInput={(event) => event.currentTarget.form?.querySelector<HTMLTextAreaElement>('[name="aliases"]')?.setCustomValidity('')} />
        </div>)}
      </div>
      <div>
        <label htmlFor={`${id}-archiveQuery`} className="mb-1 block text-xs">{t('Archive base expression (optional)', '归档基础表达式（可选）')}</label>
        <input id={`${id}-archiveQuery`} name="archiveQuery" className="wb-input w-full" maxLength={256} defaultValue={value.archiveQuery ?? ''} disabled={disabled} />
        <p className="mt-1 text-xs text-muted-foreground">{t('One term per line or comma. Equivalent and excluded terms are appended to the base expression. Leave it empty to use the translated primary subject.', '每行一个词或逗号分隔。等价词和排除词会附加到基础表达式；留空使用研究对象的翻译表达。')}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="ds-btn ds-btn--ghost" disabled={disabled}>{t('Apply search terms', '应用检索条件')}</button>
        {plan && <button type="button" className="ds-btn ds-btn--ghost" disabled={disabled} onClick={() => onApply(undefined)}>{t('Use automatic proposals', '恢复自动提议')}</button>}
      </div>
    </form>
  </details>;
}
