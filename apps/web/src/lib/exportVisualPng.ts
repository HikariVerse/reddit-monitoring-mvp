import type { ExportTableColumn, ExportTraceMetadata } from './researchExport';
import { triggerDataUrlDownload } from './researchExport';

function inlineComputedStyles(source: HTMLElement, target: HTMLElement) {
  const computed = window.getComputedStyle(source);
  const props = [
    'display', 'flex-direction', 'flex-wrap', 'align-items', 'justify-content', 'gap', 'grid-template-columns',
    'padding', 'margin', 'width', 'min-width', 'max-width', 'height', 'min-height',
    'background', 'background-color', 'background-image', 'color', 'border', 'border-radius', 'border-color',
    'border-top', 'border-right', 'border-bottom', 'border-left', 'box-shadow', 'box-sizing',
    'font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'text-align', 'white-space',
    'overflow', 'position', 'opacity', 'fill', 'stroke', 'stroke-width',
  ];
  const stylePairs: string[] = [];
  for (const prop of props) {
    const val = computed.getPropertyValue(prop);
    if (val) stylePairs.push(`${prop}:${val}`);
  }
  target.setAttribute('style', stylePairs.join(';'));

  const srcChildren = source.children;
  const dstChildren = target.children;
  const count = Math.min(srcChildren.length, dstChildren.length);
  for (let i = 0; i < count; i++) {
    const s = srcChildren[i];
    const d = dstChildren[i];
    if (s instanceof HTMLElement && d instanceof HTMLElement) {
      inlineComputedStyles(s, d);
    }
  }
}

function drawFallbackCard(
  meta: ExportTraceMetadata,
  columns: readonly ExportTableColumn[],
  rows: readonly Record<string, unknown>[],
  summary: string,
): string {
  const width = 1280;
  const topRows = rows.slice(0, 10);
  const height = Math.max(460, 220 + topRows.length * 42 + (summary ? 90 : 0));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#215e53';
  ctx.fillRect(0, 0, width, 8);

  ctx.fillStyle = '#182420';
  ctx.font = 'bold 28px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(meta.analysisTitle, 40, 62);

  ctx.fillStyle = '#5c6760';
  ctx.font = '16px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(`${meta.coverageLabel} · ${meta.timeRangeLabel} · SIFTLINE`, 40, 94);

  let y = 136;
  const visibleCols = columns.slice(0, 4);
  if (visibleCols.length > 0 && topRows.length > 0) {
    ctx.fillStyle = '#f3f6f4';
    ctx.fillRect(40, y - 24, width - 80, 34);
    ctx.fillStyle = '#26382f';
    ctx.font = 'bold 15px "PingFang SC", "Microsoft YaHei", sans-serif';
    const colW = Math.floor((width - 80) / visibleCols.length);
    visibleCols.forEach((col, i) => {
      ctx.fillText(col.label.slice(0, 22), 52 + i * colW, y - 2);
    });
    y += 28;
    ctx.font = '15px "PingFang SC", "Microsoft YaHei", sans-serif';
    for (const row of topRows) {
      ctx.fillStyle = '#1f2d28';
      visibleCols.forEach((col, i) => {
        const val = String(row[col.key] ?? '—').replace(/\s+/g, ' ').slice(0, 28);
        ctx.fillText(val, 52 + i * colW, y);
      });
      ctx.strokeStyle = '#e5ebe8';
      ctx.beginPath();
      ctx.moveTo(40, y + 12);
      ctx.lineTo(width - 40, y + 12);
      ctx.stroke();
      y += 40;
    }
  }

  if (summary) {
    ctx.fillStyle = '#215e53';
    ctx.fillRect(40, y + 12, 4, 48);
    ctx.fillStyle = '#384640';
    ctx.font = '15px "PingFang SC", "Microsoft YaHei", sans-serif';
    const clean = summary.replace(/\s+/g, ' ');
    ctx.fillText(clean.slice(0, 74), 56, y + 32);
    if (clean.length > 74) ctx.fillText(clean.slice(74, 148) + (clean.length > 148 ? '…' : ''), 56, y + 54);
  }

  return canvas.toDataURL('image/png');
}

export async function exportDomVisualToPng(
  element: HTMLElement,
  fileName: string,
  meta: ExportTraceMetadata,
  columns: readonly ExportTableColumn[],
  rows: readonly Record<string, unknown>[],
  summary: string,
): Promise<void> {
  const rect = element.getBoundingClientRect();
  const width = Math.max(640, Math.ceil(rect.width));
  const bodyHeight = Math.max(220, Math.ceil(rect.height));
  const headerH = 72;
  const footerH = 34;
  const pad = 24;
  const totalW = width + pad * 2;
  const totalH = bodyHeight + headerH + footerH + pad * 2;

  try {
    const clone = element.cloneNode(true) as HTMLElement;
    inlineComputedStyles(element, clone);
    clone.style.width = `${width}px`;
    clone.style.background = '#ffffff';

    const serialized = new XMLSerializer().serializeToString(clone);
    const esc = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}">
      <rect width="100%" height="100%" fill="#ffffff"/>
      <rect width="100%" height="4" fill="#215e53"/>
      <text x="${pad}" y="${pad + 22}" font-family="PingFang SC, Microsoft YaHei, sans-serif" font-size="18" font-weight="700" fill="#182420">${esc(meta.analysisTitle)}</text>
      <text x="${pad}" y="${pad + 44}" font-family="PingFang SC, Microsoft YaHei, sans-serif" font-size="12" fill="#5c6760">${esc(`${meta.coverageLabel} · ${meta.timeRangeLabel}`)}</text>
      <foreignObject x="${pad}" y="${pad + headerH - 12}" width="${width}" height="${bodyHeight}">
        <div xmlns="http://www.w3.org/1999/xhtml">${serialized}</div>
      </foreignObject>
      <text x="${pad}" y="${totalH - 14}" font-family="PingFang SC, Microsoft YaHei, sans-serif" font-size="11" fill="#7c8780">${esc(`SIFTLINE · ${meta.analysisId} · ${meta.dataVersion}`)}</text>
    </svg>`;

    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = reject;
        image.src = url;
      });
      const scale = 2;
      const canvas = document.createElement('canvas');
      canvas.width = totalW * scale;
      canvas.height = totalH * scale;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas context unavailable');
      ctx.scale(scale, scale);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, totalW, totalH);
      ctx.drawImage(img, 0, 0, totalW, totalH);
      const dataUrl = canvas.toDataURL('image/png');
      triggerDataUrlDownload(fileName, dataUrl);
      return;
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    const fallbackUrl = drawFallbackCard(meta, columns, rows, summary);
    if (fallbackUrl) triggerDataUrlDownload(fileName, fallbackUrl);
  }
}
