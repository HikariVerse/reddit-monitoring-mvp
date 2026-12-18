/**
 * Design Lab 探索结果页截图脚本（设计迭代专用，不参与正式构建）。
 * 在完整工作台中真实输入关键词并运行一次分析，用本地快照渲染 P01–P14 面板。
 *
 * 用法：
 *   MSYS_NO_PATHCONV=1 node scripts/lab-explore-shot.mjs --width 1440 --out output/ui-redesign/tmp/x --tag r1
 *   ... --dataset reddit-open-ear --theme mineral-citron --query "open ear headphones"
 *   ... --panel P09 --full          # 滚到指定面板并整页截图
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
const outDir = String(opt('out', 'output/ui-redesign/tmp/explore-result'));
const tag = String(opt('tag', ''));
const dataset = String(opt('dataset', ''));
const theme = String(opt('theme', ''));
const contentSet = String(opt('content', ''));
const query = String(opt('query', 'open ear headphones'));
const panel = String(opt('panel', ''));
const tab = String(opt('tab', ''));
const fullPage = Boolean(opt('full', false));
const height2 = Number(opt('height2', 1000));

fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
const page = await context.newPage();

const consoleErrors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') consoleErrors.push(msg.text().slice(0, 400));
});
page.on('pageerror', (err) => consoleErrors.push(`PAGEERROR ${String(err.message).slice(0, 400)}`));

await page.goto(`${base}/explore`, { waitUntil: 'domcontentloaded', timeout: 45000 });
await page.waitForTimeout(900);

const openBar = async () => {
  await page.evaluate(() => {
    const bar = document.querySelector('aside[aria-label="Design Lab Controls"]');
    if (!bar) return;
    const btn = Array.from(bar.querySelectorAll('button')).find((b) => (b.textContent || '').includes('工具栏'));
    if (btn) btn.click();
  });
  await page.waitForTimeout(250);
};

const applyLab = async (label, value) => {
  const ok = await page.evaluate(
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
  return ok;
};

await openBar();
if (tab) {
  await page.evaluate((tabLabel) => {
    const bar = document.querySelector('aside[aria-label="Design Lab Controls"]');
    if (!bar) return;
    const btn = Array.from(bar.querySelectorAll('button')).find((b) => (b.textContent || '').includes(tabLabel));
    if (btn) btn.click();
  }, tab);
  await page.waitForTimeout(1500);
}
if (dataset) await applyLab('样本', dataset);
if (contentSet) await applyLab('内容样本', contentSet);
if (theme) await applyLab('主题', theme);
if (dataset || contentSet || theme) await page.waitForTimeout(1600);

// 收起工具栏
await page.evaluate(() => {
  const bar = document.querySelector('aside[aria-label="Design Lab Controls"]');
  if (!bar) return;
  const btn = Array.from(bar.querySelectorAll('button')).find((b) => (b.textContent || '').includes('收起'));
  if (btn) btn.click();
});
await page.waitForTimeout(200);

// 填入关键词并运行
const filled = await page.evaluate((q) => {
  const input = document.querySelector('input[placeholder*="输入品牌"], input[placeholder*="主题"]');
  if (!input) return false;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(input, q);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}, query);
if (!filled) console.log('[WARN] 未找到关键词输入框');

await page.waitForTimeout(300);
const clicked = await page.evaluate(() => {
  const btn = Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').trim().includes('开始探索'));
  if (!btn) return false;
  btn.click();
  return true;
});
if (!clicked) console.log('[WARN] 未找到「开始探索」按钮');

// 等待面板出现
try {
  await page.waitForSelector('.analysis-panel', { timeout: 30000 });
} catch {
  console.log('[WARN] 未检测到 .analysis-panel，可能仍在运行或结果为空');
}
await page.waitForTimeout(2600);

if (panel) {
  await page.evaluate((pid) => {
    const cards = Array.from(document.querySelectorAll('.analysis-panel'));
    const hit = cards.find((c) => {
      const t = c.textContent || '';
      return t.includes('P' + pid.replace(/^P/, '')) || false;
    });
    const target = hit ?? cards[0];
    if (target) target.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, panel);
  await page.waitForTimeout(900);
}

const slug = ['explore-result', panel || '', tag].filter(Boolean).join('_');
const file = path.join(outDir, `${slug}_${width}.png`);
await page.screenshot({ path: file, fullPage });
if (height2 !== height && !fullPage) {
  // 额外一张长图
  await page.setViewportSize({ width, height: height2 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: file.replace(/\.png$/, '_tall.png'), fullPage });
}

const metrics = await page.evaluate(() => {
  const doc = document.documentElement;
  return {
    overflowX: doc.scrollWidth - doc.clientWidth,
    panels: document.querySelectorAll('.analysis-panel').length,
    scrollH: doc.scrollHeight,
  };
});

await browser.close();
console.log(`[OK] ${file} panels=${metrics.panels} overflowX=${metrics.overflowX} scrollH=${metrics.scrollH} errs=${consoleErrors.length}`);
for (const e of consoleErrors.slice(0, 6)) console.log('  ERR ' + e);
