import React, { Suspense, lazy } from 'react';
import type { ECharts, EChartsCoreOption } from 'echarts/core';

export type EChartOption = EChartsCoreOption;
export type EChartInstance = ECharts;

const LazyEChartCanvas = lazy(() => import('./EChartCanvas'));

export interface EChartBoxProps {
  option: EChartOption;
  height?: number | string;
  className?: string;
  style?: React.CSSProperties;
  ariaLabel?: string;
  onEvents?: Record<string, (params: unknown) => void>;
  onChartReady?: (chart: ECharts | null) => void;
  /** 见 EChartCanvas：默认增量更新，只播放数据过渡。 */
  mergeStrategy?: 'update' | 'replace';
  /** 热力图、关系网络、大规模散点等计算量较大的图表可关闭动画。 */
  disableAnimation?: boolean;
}

/**
 * Lazy ECharts container: zero ECharts runtime code is loaded until mounted.
 * The fallback matches the final chart box geometry so loading does not shift layout.
 */
export function EChartBox(props: EChartBoxProps) {
  const { height = 240, className = '', style, ariaLabel } = props;
  return (
    <Suspense
      fallback={
        <div
          role={ariaLabel ? 'img' : undefined}
          aria-label={ariaLabel}
          className={`wb-chart-loading ${className}`}
          style={{
            width: '100%',
            height,
            minHeight: typeof height === 'number' ? height : undefined,
            ...style,
          }}
        >
          <span className="wb-skeleton" aria-hidden="true" />
          <span className="sr-only">正在加载图表…</span>
        </div>
      }
    >
      <LazyEChartCanvas {...props} />
    </Suspense>
  );
}
