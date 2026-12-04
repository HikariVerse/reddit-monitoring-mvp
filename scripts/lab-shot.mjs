/**
 * Design Lab 浏览器巡检与截图脚本（设计迭代专用，不参与正式构建）。
 * 用法：
 *   node scripts/lab-shot.mjs --routes /explore,/app/feed --width 1440 --out output/ui-refinement/baseline
 *   node scripts/lab-shot.mjs --routes /explore --width 1440 --role viewer --theme <id> --tag viewer
 *   node scripts/lab-shot.mjs --routes /explore --audit   # 输出布局/控制台问题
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
const routes = String(opt('routes', '/explore')).split(',').map((s) => s.trim()).filter(Boolean);
const width = Number(opt('width', 1440));
const height = Number(opt('height', 900));
const outDir = String(opt('out', 'output/ui-refinement/shots'));
const tag = String(opt('tag', ''));
const role = String(opt('role', 'owner'));
const dataset = String(opt('dataset', ''));
const contentSet = String(opt('content', ''));
const tab = String(opt('tab', ''));
const theme = String(opt('theme', ''));
const audit = Boolean(opt('audit', false));
const wait = Number(opt('wait', 2600));
const fullPage = Boolean(opt('full', false));

fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({
  viewport: { width, height },
  deviceScaleFactor: 1,
});
const page = await context.newPage();

const consoleErrors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') consoleErrors.push(msg.text().slice(0, 400));
});
page.on('pageerror', (err) => consoleErrors.push(`PAGEERROR ${String(err.message).slice(0, 400)}`));

const report = [];

for (const route of routes) {
  const url = `${base}${route}`;
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  } catch (e) {
    report.push({ route, error: `goto failed: ${String(e.message).slice(0, 200)}` });
    continue;
  }
  await page.waitForTimeout(900);

  // 通过 Design Lab 浮动工具栏设置角色 / 样本 / 主题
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

  // 展开 Design Lab 工具栏后才能操作下拉
  await page.evaluate(() => {
    const bar = document.querySelector('aside[aria-label="Design Lab Controls"]');
    if (!bar) return;
    const btn = Array.from(bar.querySelectorAll('button')).find((b) =>
      (b.textContent || '').includes('工具栏'),
    );
    if (btn) btn.click();
  });
  await page.waitForTimeout(250);

  if (tab) {
    await page.evaluate((tabLabel) => {
      const bar = document.querySelector('aside[aria-label="Design Lab Controls"]');
      if (!bar) return;
      const btn = Array.from(bar.querySelectorAll('button')).find((b) =>
        (b.textContent || '').includes(tabLabel),
      );
      if (btn) btn.click();
    }, tab);
    await page.waitForTimeout(1200);
  }

  if (role && role !== 'owner') await applyLab('角色', role);
  if (dataset) await applyLab('样本', dataset);
  if (contentSet) await applyLab('内容样本', contentSet);
  if (theme) await applyLab('主题', theme);
  if (role !== 'owner' || dataset || theme || contentSet) await page.waitForTimeout(1400);

  // 收起工具栏，避免遮挡截图
  await page.evaluate(() => {
    const bar = document.querySelector('aside[aria-label="Design Lab Controls"]');
    if (!bar) return;
    const btn = Array.from(bar.querySelectorAll('button')).find((b) =>
      (b.textContent || '').includes('收起'),
    );
    if (btn) btn.click();
  });
  await page.waitForTimeout(250);

  await page.waitForTimeout(wait);

  const slug = route.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'root';
  const file = path.join(outDir, `${slug}${tag ? `_${tag}` : ''}_${width}.png`);
  await page.screenshot({ path: file, fullPage });

  const metrics = await page.evaluate(() => {
    const doc = document.documentElement;
    const overflowX = doc.scrollWidth - doc.clientWidth;
    const h1 = Array.from(document.querySelectorAll('h1')).map((n) => ({
      text: (n.textContent || '').trim().slice(0, 60),
      fontSize: getComputedStyle(n).fontSize,
      top: Math.round(n.getBoundingClientRect().top),
      left: Math.round(n.getBoundingClientRect().left),
    }));
    // 查找被裁剪的文本节点容器（溢出隐藏且内容超出）
    const clipped = [];
    for (const el of Array.from(document.querySelectorAll('body *'))) {
      const cs = getComputedStyle(el);
      if (cs.overflow === 'hidden' || cs.overflowX === 'hidden') {
        if (el.scrollWidth - el.clientWidth > 4 && el.textContent && el.textContent.trim().length > 0) {
          clipped.push({
            tag: el.tagName.toLowerCase(),
            cls: String(el.className || '').slice(0, 90),
            text: (el.textContent || '').trim().slice(0, 40),
            over: el.scrollWidth - el.clientWidth,
          });
        }
      }
      if (clipped.length > 12) break;
    }
    const tiny = [];
    for (const el of Array.from(document.querySelectorAll('body *'))) {
      if (!el.textContent || !el.textContent.trim()) continue;
      if (el.children.length > 0) continue;
      const fs2 = parseFloat(getComputedStyle(el).fontSize);
      if (fs2 > 0 && fs2 < 11) {
        tiny.push({ text: el.textContent.trim().slice(0, 30), fontSize: fs2 });
      }
      if (tiny.length > 8) break;
    }
    return { overflowX, h1, clipped, tiny, title: document.title };
  });

  report.push({ route, file, ...metrics, consoleErrors: [...consoleErrors] });
  consoleErrors.length = 0;
}

await browser.close();
if (audit) {
  console.log(JSON.stringify(report, null, 2));
} else {
  for (const r of report) {
    if (r.error) console.log(`[ERR] ${r.route} ${r.error}`);
    else console.log(`[OK] ${r.route} -> ${r.file} overflowX=${r.overflowX} h1=${JSON.stringify(r.h1)} errs=${r.consoleErrors.length}`);
  }
}
