/**
 * Design Lab 元素级截图（设计迭代专用，不参与正式构建）。
 * 用于把某个局部（例如侧栏图示）放大 2× 看清楚。
 *
 * 用法：
 *   MSYS_NO_PATHCONV=1 node scripts/lab-el-shot.mjs --route /explore --selector ".explore-guide" --out output/ui-redesign/tmp/el --name guide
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
const route = String(opt('route', '/explore'));
const selector = String(opt('selector', '.explore-guide'));
const outDir = String(opt('out', 'output/ui-redesign/tmp/el'));
const name = String(opt('name', 'el'));
const width = Number(opt('width', 1440));
const scale = Number(opt('scale', 2));
const theme = String(opt('theme', ''));

fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({ viewport: { width, height: 1000 }, deviceScaleFactor: scale });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 300)));
await page.goto(`${base}${route}`, { waitUntil: 'domcontentloaded', timeout: 45000 });
await page.waitForTimeout(2200);
// 切主题（完整工作台模式会 remount 正式 App）
if (theme) {
  await page.evaluate(() => {
    const bar = document.querySelector('aside[aria-label="Design Lab Controls"]');
    if (!bar) return;
    const btn = Array.from(bar.querySelectorAll('button')).find((b) => (b.textContent || '').includes('工具栏'));
    if (btn && !document.querySelector('aside[aria-label="Design Lab Controls"] select')) btn.click();
  });
  await page.waitForTimeout(300);
  const ok = await page.evaluate((value) => {
    const selects = Array.from(document.querySelectorAll('aside[aria-label="Design Lab Controls"] select'));
    for (const sel of selects) {
      const lbl = sel.closest('label');
      if (lbl && lbl.textContent && lbl.textContent.includes('主题')) {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
        setter.call(sel, value);
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      }
    }
    return false;
  }, theme);
  if (!ok) console.log('[WARN] 未找到主题选择器');
  await page.waitForTimeout(2600);
}

// 收起实验室工具栏，避免遮挡
await page.evaluate(() => {
  const bar = document.querySelector('aside[aria-label="Design Lab Controls"]');
  if (!bar) return;
  const btn = Array.from(bar.querySelectorAll('button')).find((b) => (b.textContent || '').includes('工具栏'));
  if (btn) btn.click();
});
await page.waitForTimeout(300);

const el = await page.$(selector);
if (!el) {
  console.log(`[ERR] selector not found: ${selector}`);
  await browser.close();
  process.exit(1);
}
const box = await el.boundingBox();
const file = path.join(outDir, `${name}_${width}.png`);
await el.screenshot({ path: file });
console.log(`[OK] ${file} ${box ? `${Math.round(box.width)}x${Math.round(box.height)}` : ''} errs=${errors.length}`);
for (const e of errors.slice(0, 4)) console.log('  ERR ' + e);
await browser.close();
