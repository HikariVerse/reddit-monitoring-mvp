import { useState } from 'react';
import { ExploreInsightsWorkspace } from '@/components/explore/ExploreInsightsWorkspace';
import type { LabSnapshotEntry } from '../adapters/mockFetch';
import { Button } from '@/components/ui/button';

export interface LabLayoutScheme {
  id: string;
  name: string;
  description: string;
  wrapperClassName?: string;
}

export const LAB_LAYOUT_SCHEMES: LabLayoutScheme[] = [
  {
    id: 'prod-current',
    name: '方案 A · 现行正式布局',
    description: '直接复用 ExploreInsightsWorkspace 正式组件与自适应网格',
    wrapperClassName: 'mx-auto w-full max-w-[1280px]',
  },
  {
    id: 'wide-canvas',
    name: '方案 B · 宽屏高密度实验框',
    description: '全宽画布 + 更紧凑的容器内边距，预留给后续布局重构对照',
    wrapperClassName: 'w-full px-2',
  },
];

export function WorkbenchPreview({ dataset }: { dataset: LabSnapshotEntry }) {
  const [schemeId, setSchemeId] = useState<string>(LAB_LAYOUT_SCHEMES[0].id);
  const [previewMode, setPreviewMode] = useState<'form-and-results' | 'snapshot-direct'>('form-and-results');

  const scheme = LAB_LAYOUT_SCHEMES.find((s) => s.id === schemeId) ?? LAB_LAYOUT_SCHEMES[0];

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-3.5 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-foreground">布局方案：</span>
          {LAB_LAYOUT_SCHEMES.map((s) => (
            <Button
              key={s.id}
              type="button"
              size="xs"
              variant={schemeId === s.id ? 'default' : 'outline'}
              onClick={() => setSchemeId(s.id)}
              title={s.description}
            >
              {s.name}
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground">交互模式：</span>
          <Button
            type="button"
            size="xs"
            variant={previewMode === 'form-and-results' ? 'default' : 'outline'}
            onClick={() => setPreviewMode('form-and-results')}
          >
            完整流程（含输入表单）
          </Button>
          <Button
            type="button"
            size="xs"
            variant={previewMode === 'snapshot-direct' ? 'default' : 'outline'}
            onClick={() => setPreviewMode('snapshot-direct')}
          >
            直出结果快照
          </Button>
        </div>
      </div>

      <div className={scheme.wrapperClassName}>
        <ExploreInsightsWorkspace
          key={`${dataset.id}:${schemeId}:${previewMode}`}
          savedProjectStudy={previewMode === 'snapshot-direct' ? dataset.response : undefined}
        />
      </div>
    </div>
  );
}
