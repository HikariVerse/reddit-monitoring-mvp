import React, { useEffect, useRef, useState } from 'react';
import * as echarts from 'echarts/core';
import type { ECharts, EChartsCoreOption } from 'echarts/core';
import {
  BarChart,
  FunnelChart,
  GaugeChart,
  GraphChart,
  HeatmapChart,
  LineChart,
  PieChart,
  RadarChart,
  SankeyChart,
  ScatterChart,
  TreemapChart,
} from 'echarts/charts';
import {
  DataZoomComponent,
  GridComponent,
  LegendComponent,
  MarkAreaComponent,
  MarkLineComponent,
  MarkPointComponent,
  RadarComponent,
  TitleComponent,
  TooltipComponent,
  VisualMapComponent,
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';

echarts.use([
  CanvasRenderer,
  BarChart,
  LineChart,
  ScatterChart,
  PieChart,
  GaugeChart,
  GraphChart,
  RadarChart,
  TreemapChart,
  SankeyChart,
  FunnelChart,
  HeatmapChart,
  GridComponent,
  RadarComponent,
  TooltipComponent,
  LegendComponent,
  MarkAreaComponent,
  MarkLineComponent,
  MarkPointComponent,
  VisualMapComponent,
  DataZoomComponent,
  TitleComponent,
]);

export interface EChartCanvasProps {
  option: EChartsCoreOption;
  height?: number | string;
  className?: string;
  style?: React.CSSProperties;
  ariaLabel?: string;
  onEvents?: Record<string, (params: unknown) => void>;
  onChartReady?: (chart: ECharts | null) => void;
  /**
   * 'update'（默认）：用 replaceMerge 增量替换 series，筛选或数据变化时只播放
   * 数据过渡，不重播整图入场动画。
   * 'replace'：完全重建（notMerge），仅用于配置结构整体更换且必须清除旧组件的场景。
   */
  mergeStrategy?: 'update' | 'replace';
  /** 关闭入场/过渡动画（用于热力图、关系网络、大规模散点等计算量较大的图表）。 */
  disableAnimation?: boolean;
}

export default function EChartCanvas({
  option,
  height = 240,
  className = '',
  style,
  ariaLabel,
  onEvents,
  onChartReady,
  mergeStrategy = 'update',
  disableAnimation = false,
}: EChartCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [instance,setInstance]=useState<ECharts|null>(null);
  const eventsRef = useRef(onEvents);
  const readyRef = useRef(onChartReady);
  const hasRenderedRef = useRef(false);

  useEffect(() => {
    eventsRef.current = onEvents;
  }, [onEvents]);

  useEffect(() => {
    readyRef.current = onChartReady;
  }, [onChartReady]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    // Hidden tabs and collapsed report sections have no layout yet.
    // Initialize once, when both axes are measurable. Keep the same chart on reopen.
    let chart:ECharts|null=null;
    let frame=0;
    const measure=()=>{
      frame=0;
      if(!el.clientWidth || !el.clientHeight) return;
      if(!chart){
        chart=echarts.init(el,undefined,{renderer:'canvas'});
        hasRenderedRef.current=false;
        setInstance(chart);
        readyRef.current?.(chart);
      } else if(!chart.isDisposed()){
        chart.resize();
      }
    };
    const schedule=()=>{
      if(!frame) frame=requestAnimationFrame(measure);
    };
    measure();
    const ro=new ResizeObserver(schedule);
    ro.observe(el);
    window.addEventListener('resize',schedule);
    return ()=>{
      window.removeEventListener('resize',schedule);
      ro.disconnect();
      cancelAnimationFrame(frame);
      if(chart){
        readyRef.current?.(null);
        chart.dispose();
      }
    };
  }, []);

  useEffect(() => {
    const chart = instance;
    if (!chart || chart.isDisposed()) return;
    const reduced =
      disableAnimation ||
      (typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches);

    // 动效时长与 DESIGN.md 的 motion-chart 令牌保持一致（350ms）。
    // 首次渲染播放入场动画；之后的更新只播放数据过渡，避免筛选或无关状态变化
    // 导致整图反复重播入场。
    const firstRender = !hasRenderedRef.current;
    hasRenderedRef.current = true;

    chart.setOption(
      {
        animation: !reduced,
        animationDuration: reduced ? 0 : firstRender ? 350 : 0,
        animationEasing: 'cubicOut',
        animationDurationUpdate: reduced ? 0 : 350,
        animationEasingUpdate: 'cubicOut',
        ...option,
      },
      mergeStrategy === 'replace'
        ? { notMerge: true, lazyUpdate: false }
        : { notMerge: false, replaceMerge: ['series'], lazyUpdate: false },
    );
  }, [instance, option, mergeStrategy, disableAnimation]);

  useEffect(() => {
    const chart = instance;
    if (!chart || chart.isDisposed()) return;
    const map = eventsRef.current;
    if (!map) return;

    const entries = Object.entries(map);
    entries.forEach(([evt, handler]) => {
      chart.on(evt, handler);
    });
    return () => {
      if (!chart.isDisposed()) {
        entries.forEach(([evt, handler]) => {
          chart.off(evt, handler);
        });
      }
    };
  }, [instance, option, onEvents]);

  return (
    <div
      ref={containerRef}
      role={ariaLabel ? 'img' : undefined}
      aria-label={ariaLabel}
      className={className}
      style={{
        width: '100%',
        height,
        minHeight: typeof height === 'number' ? height : undefined,
        ...style,
      }}
    />
  );
}
