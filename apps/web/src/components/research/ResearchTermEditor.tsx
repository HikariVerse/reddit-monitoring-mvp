import { useId } from 'react';
import type { ResearchRetrievalPlan } from '../../../../../packages/contracts/src/retrieval';
import { useI18n } from '../../i18n/translations';
import { Button } from '../ui/button';
import { Field } from '../ui/field';
import { Input } from '../ui/input';

export function ResearchTermEditor({ plan, proposed, onApply, disabled }: {
  plan?: ResearchRetrievalPlan;
  proposed?: Partial<ResearchRetrievalPlan>;
  onApply: (plan: ResearchRetrievalPlan | undefined) => void;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const id = useId();
  const value = plan ?? { aliases: [], related: [], exclusions: [], ...proposed };
  return (
    <details data-term-editor className="rounded-md border border-border bg-card p-3.5">
      <summary className="cursor-pointer text-[13px] font-medium text-foreground">
        {t('Search terms & matching rules', '检索词与匹配规则（高级）')}
        {plan ? t(' · custom rules active', ' · 已应用自定义规则') : ''}
      </summary>
      <p className="my-2 text-xs leading-relaxed text-text-secondary">
        {t(
          'Equivalent names enter the core sample. Related terms supply separate context material. Exclusions apply before sampling. Apply edits before rerunning.',
          '等价名称参与核心样本准入，关联词补充独立语境资料，排除词在选样前生效。修改后请先应用再重新匹配。',
        )}
      </p>
      <form
        key={JSON.stringify(value)}
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const terms = (name: string) =>
            [...new Set(String(data.get(name) ?? '').split(/\r?\n|[,，]/).map((term) => term.trim()).filter(Boolean))];
          const aliases = terms('aliases'), related = terms('related'), exclusions = terms('exclusions');
          const invalid = [aliases, related, exclusions].some((items) => items.length > 8 || items.some((term) => term.length > 80));
          const field = event.currentTarget.elements.namedItem('aliases') as HTMLTextAreaElement;
          field.setCustomValidity(invalid ? t('Use at most 8 terms per group, each up to 80 characters.', '每组最多 8 个词，每词最多 80 字符。') : '');
          if (!event.currentTarget.reportValidity()) return;
          onApply({ aliases, related, exclusions, archiveQuery: String(data.get('archiveQuery') ?? '').trim() || undefined });
        }}
      >
        <div className="grid gap-3 md:grid-cols-3">
          {(['aliases', 'related', 'exclusions'] as const).map((name, index) => (
            <Field
              key={name}
              htmlFor={`${id}-${name}`}
              label={[t('Equivalent names', '等价名称'), t('Related terms', '关联词'), t('Exclude terms', '排除词')][index]}
            >
              <textarea
                id={`${id}-${name}`}
                name={name}
                className="min-h-20 w-full rounded-md border border-control-border bg-card px-3 py-2 text-xs text-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 disabled:opacity-60"
                rows={3}
                defaultValue={value[name].join('\n')}
                disabled={disabled}
                onInput={(event) => event.currentTarget.form?.querySelector<HTMLTextAreaElement>('[name="aliases"]')?.setCustomValidity('')}
              />
            </Field>
          ))}
        </div>
        <Field
          htmlFor={`${id}-archiveQuery`}
          label={t('Archive base expression (optional)', '归档基础表达式（可选）')}
          hint={t(
            'One term per line or comma-separated. Leave empty to use the translated primary subject.',
            '每行一个词或逗号分隔；留空则使用研究对象的自动翻译表达。',
          )}
        >
          <Input
            id={`${id}-archiveQuery`}
            name="archiveQuery"
            controlSize="sm"
            maxLength={256}
            defaultValue={value.archiveQuery ?? ''}
            disabled={disabled}
          />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="sm" variant="default" disabled={disabled}>
            {t('Apply search terms', '应用检索条件')}
          </Button>
          {plan && (
            <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => onApply(undefined)}>
              {t('Restore automatic proposals', '恢复自动提议')}
            </Button>
          )}
        </div>
      </form>
    </details>
  );
}
