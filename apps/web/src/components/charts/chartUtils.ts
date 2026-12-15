import { useMemo } from 'react';
import { mixHex } from '../../styles/themes';
import { useTheme } from '../themeContext';

/**
 * Generates an offscreen canvas diagonal hatch texture for ECharts markArea
 * (used to visualize uncollected UTC gap intervals without zero-filling).
 */
export function createHatchPattern(bgHex = '#f6f7f1', stripeHex = '#dce0d2'): HTMLCanvasElement | undefined {
  if (typeof document === 'undefined') return undefined;
  const canvas = document.createElement('canvas');
  canvas.width = 8;
  canvas.height = 8;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 8, 8);
  ctx.strokeStyle = stripeHex;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(0, 8);
  ctx.lineTo(8, 0);
  ctx.moveTo(-2, 2);
  ctx.lineTo(2, -2);
  ctx.moveTo(6, 10);
  ctx.lineTo(10, 6);
  ctx.stroke();
  return canvas;
}

export type ReadingTheme = 'light' | 'sepia' | 'dark';

/**
 * Live ECharts palette reactive to ThemeProvider and Workbench skin sync setting.
 */
export function useChartColors(readingTheme: ReadingTheme = 'light') {
  const { palette, syncWorkbench } = useTheme();
  return useMemo(() => {
    const chart1 = syncWorkbench ? (palette.chart1 || palette.accentDeep) : '#1f7471';
    const chart2 = syncWorkbench
      ? (palette.chart2 || (palette.accent2.toLowerCase() === chart1.toLowerCase() ? '#527bc5' : palette.accent2))
      : '#527bc5';
    const dark = readingTheme === 'dark';
    const paper = readingTheme === 'sepia';
    const base = [chart1, chart2, '#d68245', '#7667b0', '#788838', '#b45d8e'] as const;

    const series = dark ? base.map(color => mixHex(color, '#ffffff', 0.42)) : base;
    const ink = dark ? '#f0f5ee' : paper ? '#332c23' : syncWorkbench ? palette.ink : '#20271f';
    const surface = dark ? '#18221f' : paper ? '#fcf8ee' : '#ffffff';
    const gridLine = dark ? '#40504b' : paper ? '#ddd1ba' : '#dce2dd';
    return {
      ink, surface, gridLine,
      tooltip: {
        backgroundColor: surface, borderColor: gridLine, borderWidth: 1,
        textStyle: { color: ink, fontSize: 12 }, padding: [8, 12], confine: true,
      },
      purple: series[0],
      wisteria: syncWorkbench ? palette.accent : '#dbf477',
      teal: chart1,
      apricot: '#d68245',
      citron: '#dbf477',
      opal: syncWorkbench ? palette.cardTint : '#d8ebe7',
      muted: dark ? '#abbeb8' : paper ? '#72624e' : '#66716a',
      // Shared semantic polarity & state colors (DESIGN.md V3.1)
      positive: '#176b50',
      negative: '#a43837',
      coral: '#a43837',
      warning: '#9a5b10',
      amber: '#9a5b10',
      neutral: '#527bc5',
      objective: '#87928a',
      unknown: '#dce2dd',
      series,
      // Fixed platform colors across all charts
      reddit: '#d68245',
      x: syncWorkbench ? palette.ink : '#20271f',
      bluesky: '#527bc5',
      web: chart1,
    };
  }, [palette, syncWorkbench, readingTheme]);
}
