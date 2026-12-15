import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync } from "node:fs";
import {seedApple} from "../helpers/apple-fixtures";
import type {QuickSearchResponse} from "../../packages/contracts/src/quick-search";
import { createServer } from "node:net";
import { resolve } from "node:path";
import test from "node:test";
import { chromium } from "playwright";
import { buildApp } from "../../apps/api/src/app";
import { bootstrapOwner } from "../../src/modules/access/sql";
import { testDatabase } from "../helpers/database";


test("switch Apple contexts, review exact articles, bookmark and keep the selected date range",{timeout:90000},async t=>{
  const db=await testDatabase();
  t.after(db.close);
  const email="preflight-browser@example.test",password="test-preflight-browser-fixture";
  await bootstrapOwner(db.pool,password,email);
  await db.pool.query("UPDATE app_user SET role='viewer' WHERE email=$1",[email]);
  const socket=createServer().listen(0,"127.0.0.1");
  await once(socket,"listening");
  const port=(socket.address() as {port:number}).port;
  await new Promise<void>(done=>socket.close(()=>done()));
  const origin="http://127.0.0.1:"+port;
  const app=await buildApp({pool:db.pool,origin,providers:[],publicRead:true,secureCookies:false,sessionSecret:"test-isolated-brief".repeat(3)});
  const address=await app.listen({host:"127.0.0.1",port:0});
  t.after(()=>app.close());
  const vite=await import("../../apps/web/node_modules/vite/dist/node/index.js");
  const server=await vite.createServer({root:resolve("apps/web"),cacheDir:resolve("apps/web/node_modules/.vite-quick"),
    server:{host:"127.0.0.1",port,strictPort:true,
    forwardConsole:false,hmr:false,proxy:{"/api":{target:address,changeOrigin:true,rewrite:p=>p.replace(/^\/api/,"")}}}});
  t.after(()=>server.close());
  await server.listen();
  const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ||
    (existsSync(chromium.executablePath())?undefined:[
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    ].find(file=>existsSync(file)))});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1320,height:910}});
  page.setDefaultTimeout(15000);
  await page.route("**/*",route=>new URL(route.request().url()).origin===origin ? route.continue() : route.abort());

  await seedApple(db.pool,new Date("2026-01-15T12:00:00Z"));
  const errors:string[]=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',e=>{if(e.type()==='error')t.diagnostic(e.text().slice(0,1400));});
  assert.ok((await page.request.post(origin+'/api/v1/auth/login',{data:{email,password},headers:{origin}})).ok());
  const shot=async(name:string)=>{
    if(process.env.AUTOMATION_SCREENSHOTS)await page.screenshot({path:'output/playwright/automation/'+name+'.png',animations:'disabled'});
  };
  await page.goto(origin+'/explore');
  const input=page.locator('.explore-search-input');
  await page.getByRole('button',{name:'自定义',exact:true}).click();
  await page.getByLabel("开始日期（UTC）").fill('2026-01-01');
  await page.getByLabel("结束日期（UTC）").fill('2026-01-16');
  const finish=page.waitForResponse(r=>r.url().endsWith('/v1/explore/quick-search'));
  let analyses=0;
  page.on('request',r=>{if(r.url().endsWith('/v1/explore/analyze'))analyses++;});
  await input.fill('Apple');
  await input.press('Enter');
  const response=await finish;
  assert.equal(response.status(),200,await response.text());
  const body:QuickSearchResponse=await response.json();
  assert.equal(body.documents.length,12);
  const quick=page.locator('.qx');
  const company=quick.getByRole('button',{name:/苹果公司/});
  const fruit=quick.getByRole('button',{name:/水果/});
  await company.waitFor();
  await input.scrollIntoViewIfNeeded();
  await shot('apple-original');
  await company.click();
  const terms=quick.locator('.qx-terms button');
  await terms.first().click();
  const term=await terms.first().locator('span').innerText();
  const ids=body.subjects.find(s=>s.id==='company')!.associations.find(a=>a.term===term)!.documentIds;
  const cards=quick.locator('article');
  const cardIds=()=>cards.evaluateAll(els=>els.map(el=>el.getAttribute('data-content-id')));
  assert.deepEqual(await cardIds(),body.documents.filter(d=>ids.includes(d.id)).slice(0,4).map(d=>d.id));
  const first=cards.first();
  await first.getByRole('checkbox').check();
  const brief=quick.getByRole('button',{name:/从所选原文做简报/});
  await brief.waitFor();
  await first.locator('.qx-save').click();
  await first.locator('.qx-save[aria-pressed=true]').waitFor();
  await shot('apple-association');
  const source=body.documents.find(d=>d.id===ids[0])!;
  const read=first.locator('.qx-read');
  const y=await read.evaluate(el=>el.getBoundingClientRect().top);
  await read.click();
  const dialog=page.getByRole('dialog');
  await dialog.getByText(source.text.slice(0,26),{exact:false}).first().waitFor({timeout:5000});
  await shot('apple-document');
  await dialog.getByRole('button',{name:'返回结果'}).click();
  await dialog.waitFor({state:'hidden'});
  assert.ok(Math.abs(y-await read.evaluate(el=>el.getBoundingClientRect().top))<4);
  assert.equal(await first.getByRole('checkbox').isChecked(),true);
  assert.equal(await terms.first().getAttribute('aria-pressed'),'true');
  for(let i=0;i<3;i++){
    await fruit.click();
    assert.equal(await brief.count(),0);
    const ids=new Set(body.subjects.find(s=>s.id==='fruit')!.documentIds);
    assert.ok((await cardIds()).every(id=>id&&ids.has(id)));
    await company.click();
  }
  await quick.getByRole('button',{name:/已收藏/}).click();
  assert.deepEqual(await cardIds(),[source.id]);
  await quick.getByRole('button',{name:/已收藏/}).click();
  await quick.getByRole('button',{name:/原始结果/}).click();
  assert.deepEqual(await cardIds(),body.documents.slice(0,4).map(d=>d.id));
  assert.equal(await page.getByLabel("开始日期（UTC）").inputValue(),'2026-01-01');
  assert.equal(await page.getByLabel("结束日期（UTC）").inputValue(),'2026-01-16');
  await page.setViewportSize({width:390,height:844});
  await fruit.click();
  await terms.first().click();
  await shot('apple-fruit-mobile');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  // Hold an old request until a newer query has a selected association.
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  let finished!:()=>void;
  const oldFinished=new Promise<void>(resolve=>{finished=resolve;});
  await page.route('**/v1/explore/quick-search',async route=>{
    if(route.request().postDataJSON().query!=='orchard')return route.fallback();
    const response=await route.fetch();
    await gate;
    try{await route.fulfill({response});}catch{ /* Chromium may already have aborted the request. */ }
    finally{finished();}
  });
  const oldRequest=page.waitForRequest(r=>r.url().endsWith('/quick-search')&&r.postDataJSON().query==='orchard');
  await input.fill('orchard');
  await oldRequest;
  await input.fill('Apple');
  await company.click();
  await terms.first().click();
  const fresh=await cardIds();
  release();
  await oldFinished;
  await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  assert.deepEqual(await cardIds(),fresh);
  assert.equal(await company.getAttribute('aria-pressed'),'true');
  assert.equal(await terms.first().getAttribute('aria-pressed'),'true');
  assert.equal(analyses,0);
  // Keep report submission local until the server supports selected-scope runs.
  const submitted:Array<Record<string,unknown>>=[];
  await page.route('**/v1/reports/runs',route=>{
    if(route.request().method()!=='POST')return route.fallback();
    submitted.push(route.request().postDataJSON());
    return route.fulfill({status:409,json:{error:{message:'fixture',code:'conflict',requestId:'fixture',retryable:false}}});
  });
  await first.getByRole('checkbox').check();
  const documentId=await first.getAttribute('data-content-id');
  const activeTerm=await terms.first().locator('span').innerText();
  await brief.click();
  await page.getByRole('heading',{name:'已核对 1 篇原文'}).waitFor();
  await shot('apple-brief-mobile');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.ok(!page.url().includes(documentId!));
  assert.ok(!page.url().includes('Apple'));
  await page.setViewportSize({width:1320,height:910});
  const submit=page.getByRole('button',{name:'生成检索简报'});
  await page.getByLabel('简报标题').fill('选材复核');
  await shot('apple-brief');
  await submit.click();
  await page.getByRole('alert').first().waitFor();
  const digest=submitted[0];
  assert.equal(digest.delivery,'results');
  assert.equal(digest.title,'选材复核');
  assert.equal(digest.skipLlm,true);
  assert.equal(digest.useModelTerms,false);
  assert.deepEqual(digest.selectedScope,{
    request:{query:'Apple',fromDate:'2026-01-01',toDate:'2026-01-16',platforms:['web','reddit','x']},
    subject:'company',term:activeTerm,documentIds:[documentId],
  });
  await page.getByLabel('研究问题（可选）').fill('退货');
  await page.getByRole('button',{name:'什么问题导致了已观察到的退货？'}).click();
  await page.getByRole('button',{name:'生成研究简报'}).click();
  await page.getByRole('alert').first().waitFor();
  assert.equal(submitted[1].delivery,'decision');
  assert.notEqual(submitted[1].idempotencyKey,digest.idempotencyKey);
  await page.getByRole('button',{name:'返回探索重选'}).click();
  await brief.waitFor();
  assert.equal(await company.getAttribute('aria-pressed'),'true');
  assert.equal(await terms.first().getAttribute('aria-pressed'),'true');
  assert.equal(await first.getByRole('checkbox').isChecked(),true);
  await cards.nth(1).getByRole('checkbox').check();
  await page.route('**/v1/explore/quick-search',async route=>{
    const res=await route.fetch();
    const payload:QuickSearchResponse=await res.json();
    const selected=payload.subjects.find(s=>s.id==='company')!.associations.find(a=>a.term===activeTerm)!;
    selected.documentIds=selected.documentIds.filter(id=>id!==documentId);
    await route.fulfill({json:payload});
  });
  await brief.click();
  await page.getByText(/有 1 篇已无法访问/).waitFor();
  assert.equal(await submit.isDisabled(),true);
  await page.reload();
  await page.getByRole('heading',{name:'选材已过期'}).waitFor();
  assert.equal(await submit.count(),0);
  assert.equal(submitted.length,2);
  assert.deepEqual(errors,[]);
});
