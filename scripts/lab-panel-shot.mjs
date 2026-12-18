/**
 * Design Lab · Chart Lab 单面板截图（设计迭代专用，不参与正式构建）。
 * 直接复用 ExplorePanelCard，隔离壳层噪声，用于逐个打磨 P01–P14。
 *
 * 用法：
 *   MSYS_NO_PATHCONV=1 node scripts/lab-panel-shot.mjs --panel P09 --width 1440 --out output/ui-redesign/tmp/p9 --tag r1
 *   ... --dataset reddit-chatgpt --width-preset 960 --theme mineral-citron --shot panel|page|both
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  if (i === -1) return def;
  const next = args[i + 1];
  return next && !next.startsWith('--') ? next : true;
};

const base = String(opt('base', 'http://localhost:5178'));
const width = Number(opt('width', 1440));
const height = Number(opt('height', 1000));
const outDir = String(opt('out', 'output/ui-redesign/tmp/panel'));
const tag = String(opt('tag', ''));
const panel = String(opt('panel', 'P01'));
const dataset = String(opt('dataset', ''));
const theme = String(opt('theme', ''));
const widthPreset = String(opt('width-preset', '100%'));
const shotMode = String(opt('shot', 'both'));
const clickTab = String(opt('click', ''));

fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2 });
const page = await context.newPage();

const consoleErrors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') consoleErrors.push(msg.text().slice(0, 400));
});
page.on('pageerror', (err) => consoleErrors.push(`PAGEERROR ${String(err.message).slice(0, 400)}`));

await page.goto(`${base}/explore`, { waitUntil: 'domcontentloaded', timeout: 45000 });
await page.waitForTimeout(800);

const openBar = async () => {
  await page.evaluate(() => {
    const bar = document.querySelector('aside[aria-label="Design Lab Controls"]');
    if (!bar) return;
    const btn = Array.from(bar.querySelectorAll('button')).find((b) => (b.textContent || '').includes('工具栏'));
    if (btn) btn.click();
  });
  await page.waitForTimeout(250);
};
const clickBtn = async (text) => {
  const ok = await page.evaluate((label) => {
    const candidates = Array.from(document.querySelectorAll('button'));
    const btn = candidates.find((b) => (b.textContent || '').trim() === label) || candidates.find((b) => (b.textContent || '').includes(label));
    if (!btn) return false;
    btn.click();
    return true;
  }, text);
  return ok;
};
const applyLab = async (label, value) => {
  return page.evaluate(
    ({ label, value }) => {
      const selects = Array.from(document.querySelectorAll('aside[aria-label="Design Lab Controls"] select'));
      for (const sel of selects) {
        const lbl = sel.closest('label');
        if (lbl && lbl.textContent && lbl.textContent.includes(label)) {
          const has = Array.from(sel.options).some((o) => o.value === value);
          if (!has) return false;
          const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
          setter.call(sel, value);
          sel.dispatchEvent(new Event('change', { bubbles: true }));
          return true;
        }
      }
      return false;
    },
    { label, value },
  );
};

await openBar();
await clickBtn('Chart Lab');
await page.waitForTimeout(1600);
if (dataset) await applyLab('样本', dataset);
if (theme) await applyLab('主题', theme);
if (dataset || theme) await page.waitForTimeout(1600);

// 面板选择下拉
await page.evaluate((pid) => {
  const selects = Array.from(document.querySelectorAll('select'));
  for (const sel of selects) {
    const has = Array.from(sel.options).some((o) => o.value === pid);
    if (has) {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
      setter.call(sel, pid);
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
  }
}, panel);
await page.waitForTimeout(1400);

if (widthPreset !== '100%') {
  await clickBtn(widthPreset.split(' ')[0] === '960' ? '960px 标准' : widthPreset);
  await page.waitForTimeout(600);
}

if (clickTab) {
  await page.evaluate((label) => {
    const cards = Array.from(document.querySelectorAll('.analysis-panel'));
    for (const card of cards) {
      const btns = Array.from(card.querySelectorAll('button'));
      const hit = btns.find((b) => (b.textContent || '').trim() === label) || btns.find((b) => (b.textContent || '').includes(label));
      if (hit) { hit.click(); return; }
    }
  }, clickTab);
  await page.waitForTimeout(1200);
}

// 收起工具栏
await page.evaluate(() => {
  const bar = document.querySelector('aside[aria-label="Design Lab Controls"]');
  if (!bar) return;
  const btn = Array.from(bar.querySelectorAll('button')).find((b) => (b.textContent || '').includes('收起'));
  if (btn) btn.click();
});
await page.waitForTimeout(400);

const slug = [panel, tag].filter(Boolean).join('_');
if (shotMode === 'page' || shotMode === 'both') {
  await page.screenshot({ path: path.join(outDir, `${slug}_page_${width}.png`), fullPage: true });
}
let panelFile = '';
if (shotMode === 'panel' || shotMode === 'both') {
  const el = await page.$('.analysis-panel');
  if (el) {
    panelFile = path.join(outDir, `${slug}_panel_${width}.png`);
    await el.screenshot({ path: panelFile });
  }
}

const metrics = await page.evaluate(() => {
  const doc = document.documentElement;
  const card = document.querySelector('.analysis-panel');
  const r = card?.getBoundingClientRect();
  return {
    overflowX: doc.scrollWidth - doc.clientWidth,
    panelCount: document.querySelectorAll('.analysis-panel').length,
    cardW: r ? Math.round(r.width) : 0,
    cardH: r ? Math.round(r.height) : 0,
  };
});
await browser.close();
console.log(`[OK] ${panel} card=${metrics.cardW}x${metrics.cardH} overflowX=${metrics.overflowX} errs=${consoleErrors.length}`);
for (const e of consoleErrors.slice(0, 5)) console.log('  ERR ' + e);
