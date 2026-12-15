import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync } from "node:fs";
import {seedApple} from "../helpers/apple-fixtures";
import type {QuickSearchResponse} from "../../packages/contracts/src/quick-search";
import { createServer } from "node:net";
import { resolve } from "node:path";
import test,{type TestContext} from "node:test";
import type {Locator} from "playwright";
import type {ExploreAnalyzeResponse,ExploreEvidenceResponse} from "../../packages/contracts/src/explore";
import { chromium } from "playwright";
import { buildApp } from "../../apps/api/src/app";
import { bootstrapOwner } from "../../src/modules/access/sql";
import { testDatabase } from "../helpers/database";


async function exploreFixture(t:TestContext){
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

  const seeded=await seedApple(db.pool,new Date("2026-01-15T12:00:00Z"));
  const errors:string[]=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',e=>{if(e.type()==='error')t.diagnostic(e.text().slice(0,1400));});
  assert.ok((await page.request.post(origin+'/api/v1/auth/login',{data:{email,password},headers:{origin}})).ok());
  const shot=async(name:string)=>{
    if(process.env.AUTOMATION_SCREENSHOTS)await page.screenshot({path:'output/playwright/automation/'+name+'.png',animations:'disabled'});
  };
  await page.goto(origin+'/explore');
  return {page,seeded,errors,shot};
}

test("switch Apple contexts in the input preview without submitting a study",{timeout:90000},async t=>{
  const {page,errors,shot}=await exploreFixture(t);
  const input=page.locator('.explore-search-input');
  await page.getByRole('button',{name:'自定义',exact:true}).click();
  await page.getByLabel("开始日期（UTC）").fill('2026-01-01');
  await page.getByLabel("结束日期（UTC）").fill('2026-01-16');
  const finish=page.waitForResponse(r=>r.url().endsWith('/v1/explore/quick-search'));
  let analyses=0;
  page.on('request',r=>{if(r.url().endsWith('/v1/explore/analyze'))analyses++;});
  await input.fill('Apple');
  const response=await finish;
  assert.equal(response.status(),200,await response.text());
  const body:QuickSearchResponse=await response.json();
  assert.equal(body.documents.length,12);
  const quick=page.locator('.qx');
  const company=quick.locator('.qx-tabs').getByRole('button',{name:/苹果公司/});
  const fruit=quick.locator('.qx-tabs').getByRole('button',{name:/水果/});
  await company.waitFor();
  await input.scrollIntoViewIfNeeded();
  await shot('apple-original');
  await company.click();
  const leads=quick.locator('.qx-lead');
  const lead=leads.first();
  const openList=quick.locator('.qx-toggle').filter({hasText:'原始列表'});
  const quotes=lead.locator('.qx-quote');
  const quoteIds=()=>quotes.evaluateAll(rows=>rows.map(row=>row.getAttribute('data-content-id')));
  const battery=body.subjects.find(s=>s.id==='company')!.leads[0];
  assert.match(await lead.locator('h4').innerText(),/iPhone.*换电池.*钱.*多久/i);
  assert.match(await leads.nth(1).innerText(),/MacBook.*续航/);
  assert.match(await leads.nth(1).innerText(),/单条原文/);
  assert.equal(await quick.locator('article').count(),0);
  assert.equal(await quick.locator('.qx-leads h3 .qx-sim').innerText(),'模拟资料');
  await shot('apple-company');
  await lead.getByRole('button',{name:/展开支撑原文/}).click();
  assert.deepEqual(await quoteIds(),battery.documentIds);
  await shot('apple-expanded');
  const openQuote=quotes.nth(1).locator('.qx-open');
  await openQuote.scrollIntoViewIfNeeded();
  const before=await openQuote.evaluate(el=>el.getBoundingClientRect().top);
  await openQuote.click();
  await page.getByRole('dialog').getByText(/维修期间是否有备用机/).first().waitFor();
  await shot('apple-lead-reader');
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({state:'hidden'});
  assert.ok(Math.abs(before-await openQuote.evaluate(el=>el.getBoundingClientRect().top))<4);
  assert.deepEqual(await quoteIds(),battery.documentIds);
  await quotes.first().getByRole('checkbox').check();
  assert.equal(await leads.nth(1).getByRole('checkbox').isDisabled(),true);
  await lead.getByRole('button',{name:'清除勾选'}).click();
  assert.equal(await leads.nth(1).getByRole('checkbox').isDisabled(),false);
  await openList.click();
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
  await first.evaluate(el=>el.scrollIntoView({block:'center'}));
  await shot('apple-association');
  const source=body.documents.find(d=>d.id===ids[0])!;
  const read=first.locator('.qx-read');
  await read.scrollIntoViewIfNeeded();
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
    assert.match(await lead.innerText(),/冷藏/);
    assert.ok((await quoteIds()).every(id=>id&&ids.has(id)));
    await company.click();
  }
  await quick.getByRole('button',{name:/已收藏/}).click();
  assert.deepEqual(await cardIds(),[source.id]);
  await quick.getByRole('button',{name:/已收藏/}).click();
  await quick.getByRole('button',{name:/原始结果/}).click();
  if(await openList.count())await openList.click();
  assert.deepEqual(await cardIds(),body.documents.slice(0,4).map(d=>d.id));
  assert.equal(await page.getByLabel("开始日期（UTC）").inputValue(),'2026-01-01');
  assert.equal(await page.getByLabel("结束日期（UTC）").inputValue(),'2026-01-16');
  await page.setViewportSize({width:390,height:844});
  await fruit.click();
  await input.scrollIntoViewIfNeeded();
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
  await shot('apple-company-mobile');
  await lead.getByRole('button',{name:/展开支撑原文/}).click();
  const fresh=await quoteIds();
  release();
  await oldFinished;
  await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  assert.deepEqual(await quoteIds(),fresh);
  assert.equal(await company.getAttribute('aria-pressed'),'true');
  assert.deepEqual(fresh,battery.documentIds);
  assert.equal(analyses,0);
  // Keep report submission local until the server supports selected-scope runs.
  const submitted:Array<Record<string,unknown>>=[];
  await page.route('**/v1/reports/runs',route=>{
    if(route.request().method()!=='POST')return route.fallback();
    submitted.push(route.request().postDataJSON());
    return route.fulfill({status:409,json:{error:{message:'fixture',code:'conflict',requestId:'fixture',retryable:false}}});
  });
  await quotes.first().getByRole('checkbox').check();
  const documentId=await quotes.first().getAttribute('data-content-id');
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
    subject:'company',leadId:battery.id,documentIds:[documentId],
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
  assert.deepEqual(await quoteIds(),battery.documentIds);
  assert.equal(await quotes.first().getByRole('checkbox').isChecked(),true);
  await quotes.nth(1).getByRole('checkbox').check();
  await page.route('**/v1/explore/quick-search',async route=>{
    const res=await route.fetch();
    const payload:QuickSearchResponse=await res.json();
    const selected=payload.subjects.find(s=>s.id==='company')!.leads.find(a=>a.id===battery.id)!;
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
  // Mixed data labels each synthetic citation without mislabelling real materials.
  await page.route('**/v1/explore/quick-search',async route=>{
    const other=body.subjects.find(s=>s.id==='company')!.leads[1].documentIds[0];
    await route.fulfill({json:{...body,documents:body.documents.map(d=>d.id!==other?d:{...d,title:d.title.replace('【模拟】','')})}});
  });
  await page.getByRole('button',{name:'返回探索',exact:true}).click();
  await input.fill('Apple');
  await company.click();
  assert.equal(await quick.locator('.qx-leads h3 .qx-sim').count(),0);
  assert.equal(await lead.locator('.qx-sim').count(),1);
  assert.equal(await leads.nth(1).locator('.qx-sim').count(),0);
  await input.fill('');
  // Legacy deployments can return only co-occurrences. These must not become leads.
  await page.route('**/v1/explore/quick-search',async route=>{
    await route.fulfill({json:{...body,subjects:body.subjects.map(s=>({...s,leads:undefined}))}});
  });
  await input.fill('Apple');
  await company.click();
  assert.equal(await leads.count(),0);
  assert.equal(await cards.count(),4);
  assert.equal(await quick.getByText('这批结果里的讨论线索').count(),0);
  assert.deepEqual(errors,[]);
});

test("submitted exploration keeps evidence tied to the current study through date, meaning and fast source changes",{timeout:90000},async t=>{
  const {page,errors,seeded}=await exploreFixture(t);
  const input=page.getByRole('textbox',{name:'研究关键词'});
  // Delay the input preview. The formal path must work even if the preview never resolves.
  let releasePreview!:()=>void;
  const delayPreview=new Promise<void>(resolve=>{releasePreview=resolve;});
  t.after(()=>releasePreview());
  await page.route('**/v1/explore/quick-search',async route=>{
    const result=await route.fetch();
    await delayPreview;
    await route.fulfill({response:result}).catch(()=>{});
  });
  const pre=page.waitForRequest(r=>r.url().endsWith('/explore/quick-search'));
  await input.fill('Apple');await pre;
  const analyze=()=>page.waitForResponse(r=>r.url().endsWith('/explore/analyze'));
  const sources=page.getByRole('group',{name:'分平台查看结果'});
  const source=(name:RegExp)=>sources.getByRole('button',{name});
  const section=page.getByRole('region',{name:'本次结果与原文'});
  const tabs=section.getByRole('group',{name:'查询对象'});
  const company=tabs.getByRole('button',{name:/苹果公司/});
  const fruit=tabs.getByRole('button',{name:/水果/});
  const rows=section.locator('.qx-lead');
  const first=rows.first();
  const quotes=first.locator('.qx-open');
  const submit=analyze();
  await input.press('Enter');
  const submitted=await submit;
  const initial=await submitted.json() as ExploreAnalyzeResponse;
  assert.equal(submitted.status(),200);
  assert.equal(submitted.request().postDataJSON().query,'Apple');
  assert.equal(initial.sourceProfile.analyzedDocuments,12);
  await section.waitFor();
  assert.equal(await section.getAttribute('data-study-id'),initial.studyId);
  assert.equal(new URL(page.url()).searchParams.get('studyId'),initial.studyId);
  assert.equal(await page.locator('.explore-search-input').count(),0);
  assert.equal(await tabs.getByRole('button',{name:/原始结果/}).getAttribute('aria-pressed'),'true');
  const visibleTitles=()=>rows.locator('h4').allInnerTexts();
  assert.ok((await visibleTitles()).length>=2);
  assert.match((await visibleTitles()).join(' '),/冷藏/);
  assert.match((await visibleTitles()).join(' '),/iPhone/);
  assert.ok(await first.evaluate(el=>el.getBoundingClientRect().bottom<innerHeight));
  const check=async (button:Locator,docId:string,child:string)=>{
    await button.scrollIntoViewIfNeeded();
    const before=(await button.boundingBox())!.y;
    const load=page.waitForResponse(r=>r.url().endsWith('/explore/evidence')&&r.request().postDataJSON().limit===1);
    await button.click();
    const response=await load;
    const detail=await response.json() as ExploreEvidenceResponse;
    assert.equal(response.request().postDataJSON().studyId,child);
    assert.equal(detail.items[0].document_id,docId);
    const dialog=page.getByRole('dialog');
    const original=dialog.locator('[data-document-id]');
    await original.waitFor();
    assert.equal(await original.getAttribute('data-document-id'),docId);
    assert.ok(detail.items[0].text.includes(await original.innerText()));
    await dialog.getByRole('button',{name:'返回结果'}).click();
    await dialog.waitFor({state:'hidden'});
    await page.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
    assert.ok(Math.abs(before-(await button.boundingBox())!.y)<3);
    assert.equal(await button.evaluate(el=>document.activeElement===el),true);
  };
  const child=(r:ExploreAnalyzeResponse,p:string)=>r.platformStudies!.find(s=>s.platform===p)!.study!.studyId;
  await company.click();
  await first.getByRole('button',{name:/展开支撑原文/}).click();
  await check(quotes.nth(1),seeded.ids[2],child(initial,'reddit'));
  assert.equal(await quotes.count(),3);
  const bookmark=first.locator('.qx-save').nth(1);
  await bookmark.click();
  await first.locator('.qx-save[aria-pressed=true]').waitFor();

  // A slower response for the previous source must not paint over the selected one.
  let unfreeze!:()=>void,complete!:()=>void;
  const slow=new Promise<void>(resolve=>{unfreeze=resolve;});
  const finished=new Promise<void>(resolve=>{complete=resolve;});
  t.after(()=>unfreeze());
  await page.route('**/v1/explore/study-search',async route=>{
    if(route.request().postDataJSON().studyId!==child(initial,'web'))return route.fallback();
    const res=await route.fetch();
    await slow;
    try{await route.fulfill({response:res});}catch{/* request was cancelled */}finally{complete();}
  });
  const waiting=page.waitForRequest(r=>r.url().endsWith('/study-search')&&r.postDataJSON().studyId===child(initial,'web'));
  await source(/资讯信息流/).click();await waiting;
  await source(/Reddit/).click();await first.waitFor();
  unfreeze();releasePreview();await finished;
  await first.locator('.qx-save[aria-pressed=true]').waitFor();
  assert.equal(await section.getAttribute('data-study-id'),child(initial,'reddit'));
  assert.equal(await company.getAttribute('aria-pressed'),'true');
  assert.match(await first.innerText(),/备用机/);
  assert.doesNotMatch(await section.innerText(),/多少钱|费用|Apple Watch/);
  await check(quotes.first(),seeded.ids[2],child(initial,'reddit'));
  for(let i=0;i<3;i++){await fruit.click();await company.click();}
  await fruit.click();assert.doesNotMatch(await section.innerText(),/iPhone|MacBook/);
  await source(/全部来源/).click();await fruit.waitFor();
  const change=async (from:string,to:string)=>{
    await page.getByRole('button',{name:/更改结果日期/}).click();
    const date=page.locator('.study-date-popover');
    await date.getByLabel('开始日期').fill(from);
    await date.getByLabel('结束日期').fill(to);
    const submitted=analyze();
    await date.getByRole('button',{name:'更新结果'}).click();
    const rerun=await submitted;
    const next=await rerun.json() as ExploreAnalyzeResponse;
    assert.equal(rerun.status(),200);
    assert.equal(rerun.request().postDataJSON().query,'Apple');
    assert.deepEqual(rerun.request().postDataJSON().platforms,['web','reddit','x']);
    assert.notEqual(next.studyId,initial.studyId);
    await page.locator('.study-leads[data-study-id="'+next.studyId+'"]').waitFor();
    assert.equal(await fruit.getAttribute('aria-pressed'),'true');
    return next;
  };
  const next=await change('2026-01-14','2026-01-15');
  assert.equal(next.sourceProfile.analyzedDocuments,4);
  assert.equal(await rows.count(),1);
  assert.match(await first.innerText(),/冷藏温度/);
  assert.doesNotMatch(await first.innerText(),/存放时间|每周|烘烤/);
  await check(quotes.first(),seeded.ids[3],child(next,'reddit'));
  const last=await change('2026-01-15','2026-01-15');
  assert.equal(last.sourceProfile.analyzedDocuments,2);
  assert.equal(await rows.count(),0);
  assert.equal(await section.locator('article').count(),1);
  await check(section.locator('.qx-read'),seeded.ids[1],child(last,'web'));
  await source(/X ·/).click();
  await page.locator('.study-no-matches').waitFor();
  assert.equal(await section.count(),0);
  assert.deepEqual(errors,[]);
});
