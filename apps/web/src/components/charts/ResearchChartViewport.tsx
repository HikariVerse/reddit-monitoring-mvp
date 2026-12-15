import { useEffect, useMemo, useRef, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { useI18n } from '@/i18n/translations';
import { EChartBox, type EChartBoxProps, type EChartInstance } from './EChartBox';
import { useChartColors, type ReadingTheme } from './chartUtils';
import { Button } from '../ui/button';
import { Input } from '../ui/input';

function first<T>(value?: T | T[]): T | undefined {
  return Array.isArray(value) ? value[0] : value;
}

type ChartAxis = { type?: string; data?: readonly unknown[]; min?: number | string; max?: number | string };
type ChartGrid = { bottom?: number | string; right?: number | string };

export function ResearchChartViewport({ option, onChartReady, readingTheme, ...props }: EChartBoxProps & { readingTheme?: ReadingTheme }) {
  const { t } = useI18n();
  const colors = useChartColors(readingTheme);
  const chart = useRef<EChartInstance | null>(null);
  const form = useRef<HTMLFormElement | null>(null);
  const [showAxisControls, setShowAxisControls] = useState(false);
  const { axis, zoomable, valueAxis, needsViewport, applied } = useMemo(() => {
    const axis = { x: first(option.xAxis as ChartAxis | ChartAxis[]), y: first(option.yAxis as ChartAxis | ChartAxis[]) };
    const zoomable = (['x', 'y'] as const).filter((key) => axis[key]?.type === 'time'
      || (axis[key]?.type === 'category' && (axis[key]?.data?.length ?? 0) >= 8));
    const valueAxis = (['x', 'y'] as const).find((key) => axis[key]?.type === 'value');
    const needsViewport = !option.dataZoom && (zoomable.length > 0 || Boolean(valueAxis));
    const grid = first(option.grid as ChartGrid | ChartGrid[]) ?? {};
    const applied = needsViewport && zoomable.length ? {
      ...option,
      grid: {
        ...grid,
        ...(zoomable.includes('x') && { bottom: typeof grid.bottom === 'number' ? grid.bottom + 30 : 56 }),
        ...(zoomable.includes('y') && { right: typeof grid.right === 'number' ? grid.right + 26 : 44 }),
      },
      // 缩放条配色跟随图表语义色与边框角色，避免 ECharts 默认蓝紫与主题割裂
      dataZoom: zoomable.map((key) => ({
        type: 'slider', ...(key === 'x' ? { xAxisIndex: 0, height: 18, bottom: 5 } : { yAxisIndex: 0, width: 14, right: 6 }),
        start: 0, end: 100, filterMode: 'none', brushSelect: false,
        showDetail: true,
        borderColor: colors.gridLine,
        backgroundColor: 'transparent',
        fillerColor: `${colors.purple}1f`,
        handleStyle: { color: colors.purple, borderColor: colors.purple },
        moveHandleStyle: { color: colors.gridLine },
        dataBackground: {
          lineStyle: { color: colors.purple, width: 1 },
          areaStyle: { color: colors.purple, opacity: 0.12 },
        },
        selectedDataBackground: {
          lineStyle: { color: colors.purple, width: 1 },
          areaStyle: { color: colors.purple, opacity: 0.2 },
        },
        textStyle: { color: colors.muted, fontSize: 11 },
      })),
    } : option;
    const tooltip = applied.tooltip;
    const styled = tooltip && typeof tooltip === 'object' && !Array.isArray(tooltip)
      ? { ...applied, tooltip: { ...colors.tooltip, ...tooltip } }
      : applied;
    return { axis, zoomable, valueAxis, needsViewport, applied: styled };
  }, [option, colors]);
  useEffect(() => form.current?.reset(), [applied]);

  const setValueBounds = (min?: number, max?: number) => {
    if (!valueAxis) return;
    const key = `${valueAxis}Axis`;
    const original = axis[valueAxis];
    chart.current?.setOption({
      [key]: [{ ...original, min: min ?? original?.min ?? null, max: max ?? original?.max ?? null }],
    });
  };
  return (
    <div>
      <EChartBox {...props} option={applied} onChartReady={(instance) => {
        chart.current = instance;
        onChartReady?.(instance);
      }} />
      {needsViewport && (
        <div className="mt-1.5 space-y-1.5 text-xs">
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            {valueAxis && (
              <Button type="button" size="xs" variant="ghost" onClick={() => setShowAxisControls((v) => !v)}>
                <SlidersHorizontal size={12} />
                <span>{showAxisControls ? t('Hide axis controls', '收起坐标范围') : t('Adjust axis range', '调整坐标范围')}</span>
              </Button>
            )}
            {zoomable.length > 0 && (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => {
                  setValueBounds();
                  chart.current?.dispatchAction({
                    type: 'dataZoom',
                    batch: zoomable.map((_, index) => ({ dataZoomIndex: index, start: 0, end: 100 })),
                  });
                }}
              >
                {t('Reset view', '恢复视图')}
              </Button>
            )}
          </div>
          {showAxisControls && valueAxis && (
            <form
              ref={form}
              className="flex flex-wrap items-end gap-2 rounded-md border border-border/70 bg-muted/20 p-2 text-xs"
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                const minText = String(data.get('axisMin') ?? '');
                const maxText = String(data.get('axisMax') ?? '');
                const minInput = event.currentTarget.elements.namedItem('axisMin') as HTMLInputElement | null;
                const min = minText ? Number(minText) : undefined;
                const max = maxText ? Number(maxText) : undefined;
                if (min !== undefined && max !== undefined && min >= max) {
                  minInput?.setCustomValidity(t('Minimum must be below maximum', '最小值必须小于最大值'));
                  minInput?.reportValidity();
                  return;
                }
                setValueBounds(min, max);
              }}
              onReset={(event) => {
                (event.currentTarget.elements.namedItem('axisMin') as HTMLInputElement | null)?.setCustomValidity('');
                setValueBounds();
                if (zoomable.length) {
                  chart.current?.dispatchAction({
                    type: 'dataZoom',
                    batch: zoomable.map((_, index) => ({ dataZoomIndex: index, start: 0, end: 100 })),
                  });
                }
              }}
            >
              <label className="grid gap-1">
                {t('Axis minimum', '坐标轴最小值')}
                <Input className="h-7 w-24" name="axisMin" type="number" step="any" onChange={(event) => event.target.setCustomValidity('')} />
              </label>
              <label className="grid gap-1">
                {t('Axis maximum', '坐标轴最大值')}
                <Input
                  className="h-7 w-24"
                  name="axisMax"
                  type="number"
                  step="any"
                  onChange={(event) => (event.currentTarget.form?.elements.namedItem('axisMin') as HTMLInputElement | null)?.setCustomValidity('')}
                />
              </label>
              <Button type="submit" size="xs" variant="outline">{t('Apply', '应用')}</Button>
              <Button type="reset" size="xs" variant="ghost">{t('Reset', '重置')}</Button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
