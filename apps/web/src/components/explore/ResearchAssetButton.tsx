import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Star } from 'lucide-react';
import type { ResearchAssetInput } from '../../../../../packages/contracts/src/workspace';
import { liveFetch } from '@/api/client';
import { useI18n } from '@/i18n/translations';
import { Button } from '../ui/button';

export function ResearchAssetButton({ input }: { input: ResearchAssetInput }) {
  const { t } = useI18n();
  const client = useQueryClient();
  const save = useMutation({ mutationFn: () => liveFetch('/workspace/assets', { method: 'POST', body: JSON.stringify(input) }),
    onSuccess: () => { void client.invalidateQueries({ queryKey: ['research-assets'] }); } });
  return <span className="inline-flex flex-wrap items-center gap-1">
    <Button type="button" variant="ghost" size="xs" disabled={save.isPending || save.isSuccess} onClick={() => save.mutate()}>
      <Star size={12} />{save.isSuccess ? t('Saved', '已收藏') : input.kind === 'finding' ? t('Save finding', '收藏研究发现') : t('Save evidence', '收藏这条证据')}
    </Button>
    {save.isError && <span role="alert" className="text-xs text-destructive">{t('Could not save. Try again.', '收藏失败，请重试。')}</span>}
  </span>;
}
