import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync } from "node:fs";
import {commitContentBatch,prepareContentBatch} from "../../src/modules/content/index";
import {transaction} from "../../src/storage/db";
import {batchItem} from "../helpers/content-batch-fixtures";
import { createServer } from "node:net";
import { resolve } from "node:path";
import test from "node:test";
import { chromium } from "playwright";
import { buildApp } from "../../apps/api/src/app";
import { bootstrapOwner } from "../../src/modules/access/sql";
import { testDatabase } from "../helpers/database";
import { researchSample } from "../helpers/research-sample";

test("preview per-platform date evidence, narrow sources and return to the analyzed scope",{timeout:90000},async t=>{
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
  const server=await vite.createServer({root:resolve("apps/web"),cacheDir:resolve("apps/web/node_modules/.vite-material"),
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

  const {sourceId}=await researchSample(db.pool);
  const {rows:[source]}=await db.pool.query('SELECT platform_id FROM collection_source WHERE id=$1',[sourceId]);
  const fetchedAt='2026-03-01T00:00:00Z';
  const items=Array.from({length:18},(_,i)=>{
    const externalId=String(550000010+i);
    const item=batchItem(sourceId,{platform:'x',kind:'post',externalId,title:'Headphones field test '+i,
      text:'I tested headphones in the office with team '+i+' to compare fit and battery life.',
      url:'https://x.com/i/status/'+externalId,publishedAt:new Date(Date.UTC(2026,0,2+Math.floor(i/3))).toISOString(),fetchedAt,
      platformDetails:{platform:'x',conversationId:externalId,isReply:false,isRepost:false,isQuote:false,sensitive:false}});
    item.observation={...item.observation,provider:'twitterapis',fetchedAt,sourceObservedAt:null,metrics:{}};
    return item;
  });
  await transaction(db.pool,client=>commitContentBatch(client,
    {id:sourceId,platformId:source.platform_id,platform:'x',provider:'twitterapis',contentKinds:['post']},
    prepareContentBatch(items),fetchedAt));
  // The same public post can also belong to a restricted source with a more recent discovery.
  await db.pool.query(`WITH hidden AS (
      INSERT INTO collection_source(id,platform_id,primary_provider,label,target,content_kind,delivery_mode,created_at,updated_at)
      SELECT gen_random_uuid(),platform_id,primary_provider,'Unrelated restricted label','{"type":"search","query":"Hidden"}',content_kind,delivery_mode,now(),now()
        FROM collection_source WHERE id=$1 RETURNING id)
    INSERT INTO content_discovery(content_id,collection_source_id,first_fetched_at,last_fetched_at)
      SELECT d.content_id,hidden.id,now(),now() FROM content_discovery d,hidden WHERE d.collection_source_id=$1`,[sourceId]);
  await db.pool.query("UPDATE app_user SET quota_override=$1 WHERE email=$2",[{allowedSourceIds:[sourceId]},email]);
  const errors:string[]=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',e=>{if(e.type()==='error')t.diagnostic(e.text().slice(0,1400));});
  assert.ok((await page.request.post(origin+'/api/v1/auth/login',{data:{email,password},headers:{origin}})).ok());
  const check=await page.request.post(origin+'/api/v1/research/resources/discover',{headers:{origin},
    data:{topic:'Headphones',platforms:['x','reddit'],subreddits:['no_matches'],includeSamples:true,useModelTerms:false}});
  assert.equal(check.status(),200);
  const body=await check.json();
  assert.ok(body.pgChannel.samples.length);
  assert.ok(body.pgChannel.samples.every((s:{sourceLabel:string})=>s.sourceLabel==='MCP fixture'));
  assert.equal(body.platforms.find((p:{platform:string})=>p.platform==='x').onlineMatches,19);
  const shot=async(name:string)=>{
    if(process.env.AUTOMATION_SCREENSHOTS)await page.screenshot({path:'output/playwright/automation/'+name+'.png',animations:'disabled'});
  };
  await page.goto(origin+'/explore');
  const input=page.locator('.explore-search-input');
  await input.fill('Headphones');
  await page.getByRole('button',{name:'社区讨论',exact:true}).click();
  await page.locator('.explore-preview-tile').first().click();
  assert.equal(await input.inputValue(),'Headphones');
  await shot('explore-setup');
  await page.getByRole('button',{name:'预检可用资料'}).click();
  const chart=page.locator('.em-days canvas');
  await chart.first().waitFor();
  await page.locator('.em-samples summary').click();
  await page.locator('.em-samples article').first().waitFor();
  await page.locator('#explore-preflight').scrollIntoViewIfNeeded();
  await shot('explore-material');
  await page.getByRole('button',{name:'仅保留 X'}).click();
  assert.equal(await page.locator('.explore-platform-card[aria-checked=true]').count(),1);
  assert.equal(await page.locator('#explore-preflight').count(),0);
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('button',{name:'预检可用资料'}).click();
  await chart.first().waitFor();
  await page.getByLabel('选择命中日期').selectOption('2026-01-05');
  await shot('explore-day');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.getByText('所有已选平台仅查当天').click();
  const req=page.waitForRequest(r=>r.url().endsWith('/v1/explore/analyze'));
  await page.getByRole('button',{name:'开始探索',exact:true}).click();
  const payload=(await req).postDataJSON();
  assert.deepEqual(payload.platforms,['x']);
  assert.equal(payload.from,'2026-01-05T00:00:00.000Z');
  assert.equal(payload.to,'2026-01-06T00:00:00.000Z');
  const result=page.locator('.explore-result-bar');
  const response=await (await req).response();
  assert.equal(response?.status(),200,(await response?.text())?.slice(0,230));
  await result.waitFor({timeout:5000}).catch(async e=>{
    await shot('explore-error');
    throw new Error(String(e)+' '+JSON.stringify(errors)+' '+(await page.locator('body').innerText()).slice(-600));
  });
  await page.waitForFunction(()=>document.activeElement?.classList.contains('explore-result-bar'));
  await page.waitForFunction(()=>{
    const r=document.querySelector('.explore-result-bar')?.getBoundingClientRect();
    return r && r.top>=0 && r.top<innerHeight;
  });
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await shot('explore-result-mobile');
  await page.setViewportSize({width:1320,height:910});
  await result.scrollIntoViewIfNeeded();
  await shot('explore-result');
  assert.match(await page.locator('.explore-answer-section[data-panel=P01]').innerText(),/不足以判断升降/);
  const widen=page.getByRole('button',{name:'填入前后各 7 天'});
  await widen.click({timeout:4000});
  const dates=page.locator('.explore-page-wrap input[type=date]');
  assert.deepEqual(await dates.evaluateAll(inputs=>inputs.map(i=>(i as HTMLInputElement).value)),['2025-12-29','2026-01-12']);
  await page.getByRole('button',{name:'保留当前快照'}).click();
  await widen.click();
  await page.getByRole('button',{name:'开始探索',exact:true}).click();
  await page.getByLabel('选择回查日期').selectOption('2026-01-04',{timeout:6500});
  await shot('explore-dates');
  const reply=page.waitForResponse(r=>r.url().endsWith('/v1/explore/evidence'));
  await page.getByRole('button',{name:'查看当日原文 · 3'}).click();
  const evidence=await (await reply).json();
  assert.equal(evidence.total,3);
  await page.keyboard.press('Escape');
  await page.getByRole('navigation',{name:'切换分析专题'}).getByRole('button',{name:/主题与表达/}).click();
  await page.locator('.explore-directory-place').getByText('主题与表达').waitFor();
  await shot('explore-topic');
  await page.getByRole('button',{name:'返回发现'}).click();
  assert.ok(await page.evaluate(()=>document.activeElement?.classList.contains('explore-reading')));
  assert.deepEqual(errors,[]);
});
