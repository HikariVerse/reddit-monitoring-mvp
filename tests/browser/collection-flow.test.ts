import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync } from "node:fs";

import { createServer } from "node:net";
import { resolve } from "node:path";
import test from "node:test";
import { chromium } from "playwright";
import { buildApp } from "../../apps/api/src/app";
import { bootstrapOwner } from "../../src/modules/access/sql";
import { testDatabase } from "../helpers/database";
import { seedBulletin } from "../helpers/bulletin-fixtures";

test("manage favorites and preserve notes across card, reader and workspace",{timeout:90000},async t=>{
  const db=await testDatabase();
  t.after(db.close);
  const email="brief-browser@example.test",password="test-brief-browser-fixture";
  await bootstrapOwner(db.pool,password,email);
  await db.pool.query("UPDATE app_user SET role='viewer' WHERE email=$1",[email]);
  const {date,linkTitle}=await seedBulletin(db.pool);
  const socket=createServer().listen(0,"127.0.0.1");
  await once(socket,"listening");
  const port=(socket.address() as {port:number}).port;
  await new Promise<void>(done=>socket.close(()=>done()));
  const origin="http://127.0.0.1:"+port;
  const app=await buildApp({pool:db.pool,origin,providers:[],publicRead:true,secureCookies:false,sessionSecret:"test-isolated-brief".repeat(3)});
  const address=await app.listen({host:"127.0.0.1",port:0});
  t.after(()=>app.close());
  const vite=await import("../../apps/web/node_modules/vite/dist/node/index.js");
  const server=await vite.createServer({root:resolve("apps/web"),cacheDir:resolve("apps/web/node_modules/.vite-collection"),
    server:{host:"127.0.0.1",port,strictPort:true,
    hmr:false,proxy:{"/api":{target:address,changeOrigin:true,rewrite:p=>p.replace(/^\/api/,"")}}}});
  t.after(()=>server.close());
  await server.listen();
  const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ||
    (existsSync(chromium.executablePath())?undefined:[
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    ].find(file=>existsSync(file)))});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(15000);
  await page.route("**/*",route=>new URL(route.request().url()).origin===origin ? route.continue() : route.abort());
  assert.ok((await page.request.post(origin+"/api/v1/auth/login",{data:{email,password},headers:{origin}})).ok());
  await page.goto(origin+"/app/feed?scope=social&view=hot-v2&platform=reddit&window=24h");
  const card=page.locator(".feed-v2-card").filter({hasText:linkTitle});
  await card.getByRole("button",{name:"收藏",exact:true}).click();
  await card.getByRole("button",{name:"已收藏",exact:true}).waitFor();
  if(process.env.COLLECTION_SCREENSHOTS) await page.screenshot({path:"output/playwright/collection/mobile.png"});
  const id=await card.getAttribute("data-card-id");
  const annotation=origin+"/api/v1/workspace/annotations/"+id;
  const edit=await page.request.put(annotation,{headers:{origin},data:{note:"另一个窗口写下 100% 的判断",favorite:true,revision:1}});
  assert.equal(edit.status(),200,await edit.text());
  const remove=card.getByRole("button",{name:"已收藏",exact:true});
  await remove.click();
  await page.getByText(/未保存，请核对最新收藏/).waitFor();
  assert.equal((await (await page.request.get(annotation)).json()).annotation.favorite,true);
  await remove.click();
  await card.getByRole("button",{name:"收藏",exact:true}).waitFor();
  assert.equal((await (await page.request.get(annotation)).json()).annotation.note,"另一个窗口写下 100% 的判断");
  const stale=await page.request.post(origin+"/api/v1/feed/events",{headers:{origin},data:{events:[
    {contentId:id,eventType:"bookmark",meta:{annotationRevision:"0"}},
  ]}});
  assert.equal(stale.status(),409);
  const {rows:[legacy]}=await db.pool.query(
    `INSERT INTO feed_user_event(user_id,content_id,event_type)
      SELECT u.id,c.id,'bookmark' FROM app_user u CROSS JOIN content c
      WHERE u.email=$1 AND c.title='Budget for roof panels' RETURNING content_id`,[email]);
  assert.ok(legacy.content_id);
  await page.goto(origin+"/workspace?tab=annotations");
  await page.getByText(linkTitle,{exact:true}).waitFor();
  const panel=page.getByRole("region",{name:"收藏和笔记"});
  await panel.getByText("另一个窗口写下 100% 的判断").waitFor();
  await panel.getByRole("button",{name:"加入收藏"}).click();
  await panel.getByRole("button",{name:"取消收藏"}).waitFor();
  await panel.getByRole("button",{name:"找回旧收藏"}).click();
  await panel.getByText("Budget for roof panels").waitFor();
  assert.equal(await panel.locator("article").count(),1);
  assert.equal((await (await page.request.get(origin+"/api/v1/workspace/annotations/"+legacy.content_id)).json()).annotation,null);
  await panel.getByRole("button",{name:"找回收藏",exact:true}).click();
  await panel.getByText("没有可找回的旧收藏。").waitFor();
  await panel.getByRole("button",{name:"已收藏",exact:true}).click();
  await panel.getByText("Budget for roof panels").waitFor();
  if(process.env.COLLECTION_SCREENSHOTS) await page.screenshot({path:"output/playwright/collection/saved.png",fullPage:true});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
  await panel.getByLabel("搜索内容收藏").fill("100%");
  await panel.getByRole("button",{name:"搜索",exact:true}).click();
  await panel.getByText("Budget for roof panels").waitFor({state:"hidden"});
  await panel.getByText("另一个窗口写下 100% 的判断").waitFor();
  await db.pool.query("UPDATE content SET availability='removed' WHERE id=$1",[id]);
  assert.equal((await page.request.get(annotation)).status(),404);
  await page.reload();
  await panel.getByText("Budget for roof panels").waitFor();
  assert.equal(await panel.getByText(linkTitle).count(),0);
  await page.setViewportSize({width:1280,height:860});
  await page.goto(origin+"/app/feed?scope=info&view=digest&sourceGroup=tech-media&date="+date);
  await page.locator(".story-card").nth(1).waitFor();
  if(process.env.COLLECTION_SCREENSHOTS) await page.screenshot({path:"output/playwright/collection/stories.png"});
});
