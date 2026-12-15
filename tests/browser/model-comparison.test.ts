import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright';

test('model matrix pages late evidence and follows both selected products on mobile', async t=>{
  const vite = await import('../../apps/web/node_modules/vite/dist/node/index.js');
  const socket=createServer().listen(0,'127.0.0.1');
  await once(socket,'listening');
  const port=(socket.address() as {port:number}).port;
  await new Promise<void>(done=>socket.close(()=>done()));
  const server=await vite.createServer({root:resolve('apps/web'),server:{host:'127.0.0.1',port,strictPort:true,forwardConsole:false}});
  t.after(()=>server.close());
  await server.listen();
  const browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ||
    (existsSync(chromium.executablePath()) ? undefined : [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    ].find(file=>existsSync(file)))});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:375,height:780}});
  page.setDefaultTimeout(10000);
  const url=server.resolvedUrls!.local[0];
  const html=await server.transformIndexHtml('/',`<!doctype html><html lang="zh"><head><meta charset="utf-8"></head>
    <body><main class="explore-analysis"></main><output></output><script type="module">
    import React from "react";
    import {createRoot} from "react-dom/client";
    import {FeedbackMatrix} from "/src/components/explore/FeedbackMatrix.tsx";
    import "/src/components/explore/panelVisuals.css";
    const rows=Array.from({length:48},(_,i)=>({product:'型号 '+(i+1),attribute:'抓地力',polarity:'正面',documents:i+1}));
    createRoot(document.querySelector('main')).render(React.createElement(FeedbackMatrix,{
      rows,refsByRow:rows.map((_,i)=>'ref-'+i),open:id=>document.querySelector('output').textContent=id
    }));
    </script></body></html>`);
  await page.route(url, route=>route.fulfill({contentType:'text/html',body:html}));
  const errors:string[]=[];
  page.on('pageerror',e=>errors.push(e.stack??e.message));
  await page.goto(url);
  await page.getByRole('button',{name:'下一组'}).click();
  assert.equal(await page.locator('thead th').nth(1).textContent(),'型号 7');
  await page.getByLabel('关注对象').selectOption('型号 48');
  await page.getByLabel('对照对象').selectOption('型号 2');
  assert.deepEqual(await page.locator('thead th').allTextContents(),['属性','型号 48','型号 2']);
  await page.getByRole('button',{name:'型号 48 · 抓地力 · 正面 48'}).click();
  assert.equal(await page.locator('output').textContent(),'ref-47');
  await page.getByRole('button',{name:'型号 2 · 抓地力 · 正面 2'}).click();
  assert.equal(await page.locator('output').textContent(),'ref-1');
  await page.getByRole('button',{name:/查看全部/}).click();
  assert.deepEqual(errors.slice(0,3),[]);
  assert.equal(await page.locator('thead th').nth(1).textContent(),'型号 7');
});
