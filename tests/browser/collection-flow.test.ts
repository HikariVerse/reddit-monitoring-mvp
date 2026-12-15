import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";

import { createServer } from "node:net";
import { resolve } from "node:path";
import test from "node:test";
import { chromium } from "playwright";
import { buildApp } from "../../apps/api/src/app";
import { bootstrapOwner } from "../../src/modules/access/sql";
import { testDatabase } from "../helpers/database";
import { addBoardPosts,seedBulletin } from "../helpers/bulletin-fixtures";

test("manage favorites and preserve notes across card, reader and workspace",{timeout:90000},async t=>{
  const db=await testDatabase();
  t.after(db.close);
  const email="brief-browser@example.test",password="test-brief-browser-fixture";
  await bootstrapOwner(db.pool,password,email);
  await db.pool.query("UPDATE app_user SET role='viewer' WHERE email=$1",[email]);
  const {date,linkTitle,linkSource}=await seedBulletin(db.pool,{rising:true});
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
  const renderingErrors:string[]=[];
  page.on("console",msg=>{if(/Can't get DOM width or height/.test(msg.text())) renderingErrors.push(msg.text())});
  page.on("pageerror",error=>renderingErrors.push(error.message));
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
  await addBoardPosts(db.pool,linkSource,105);
  await db.pool.query(`INSERT INTO content_annotation(user_id,content_id,favorite,note,created_at,updated_at)
    SELECT u.id,c.id,true,'older sample',now(),CASE WHEN c.title='Solar sensor prices rise in Europe'
      THEN now()-interval '1 year' ELSE now() END FROM app_user u CROSS JOIN content c
    WHERE u.email=$1 AND (c.title='Solar sensor prices rise in Europe' OR c.title LIKE 'Comparison survey %')`,[email]);
  const defaultPage=await (await page.request.get(origin+"/api/v1/workspace/annotations")).json();
  assert.equal(defaultPage.annotations.length,100);
  assert.equal(defaultPage.total,107);
  const states=await page.request.post(origin+"/api/v1/workspace/bookmark-states",{headers:{origin},data:{ids:[legacy.content_id,id]}});
  assert.deepEqual((await states.json()).states,[{content_id:legacy.content_id,favorite:true,revision:1}]);
  await page.setViewportSize({width:1280,height:860});
  await page.goto(origin+"/app/feed?scope=info&view=digest&sourceGroup=tech-media&date="+date);
  await page.locator(".story-card").nth(1).waitFor();
  if(process.env.COLLECTION_SCREENSHOTS) await page.screenshot({path:"output/playwright/collection/stories.png"});
  const older=page.locator(".story-card").filter({hasText:"Solar sensor prices rise in Europe"});
  await older.getByRole("button",{name:"已收藏",exact:true}).waitFor();
  const first=page.locator(".story-card").filter({hasText:"Orbit introduces solar powered telescope kits"});
  await first.getByRole("button",{name:"收藏",exact:true}).click();
  await first.getByRole("button",{name:"已收藏",exact:true}).click();
  await first.getByRole("button",{name:"收藏",exact:true}).waitFor();
  await page.goto(origin+"/app/feed?scope=info&view=digest&sourceGroup=ai-firsthand&date="+date);
  const rising=page.locator(".ci-rising-row").filter({hasText:/aurora/i});
  await rising.waitFor();
  if(process.env.COLLECTION_SCREENSHOTS) await page.screenshot({path:"output/playwright/collection/rising.png"});
  await page.locator('[data-insight-panel="hotKeywords"] canvas').first().waitFor({state:"visible"});
  await rising.click();
  await page.waitForURL(/storyFrom=/);
  await page.locator(".ci-drilldown-bar").getByText(/匹配 3 /).waitFor();
  assert.equal(await page.locator(".story-card").count(),3);
  const cutoff=new URL(page.url()).searchParams;
  assert.equal(cutoff.get("storyTerm"),"aurora");
  assert.equal(cutoff.get("storyTo"),date+"T00:00:00.000Z");
  await page.reload();
  await page.locator(".ci-drilldown-bar").getByText(/匹配 3 /).waitFor();
  const button=(name:string)=>page.getByRole("button",{name});
  await button("按当前条件生成简报").click();
  await page.getByLabel("简报资料范围").waitFor();
  const preflight=page.waitForResponse(r=>r.url().endsWith("/research/resources/discover"));
  await button("自动发现可用资料").click();
  const scope=(await (await preflight).json()).storiesChannel;
  assert.equal(scope.eventCount,3);
  const fingerprint=scope.dataVersion.split(":").at(-1);
  await page.getByLabel("简报资料核对").getByText(fingerprint,{exact:true}).waitFor();
  await button("确认资料方案").click();
  await page.getByLabel("报告详略").selectOption("compact");
  const run=page.waitForResponse(r=>r.url().endsWith("/reports/runs") && r.request().method()==="POST");
  await button("开始研究并生成报告").click();
  const request=(await run).request().postDataJSON();
  assert.equal(request.feedSelection.bucketFrom,cutoff.get("storyFrom"));
  assert.equal(request.skipLlm,true);
  assert.equal(request.expectedFeedVersion,scope.dataVersion);
  await button("立即查看报告").click();
  await page.locator(".rw-cover summary").click();
  await page.locator(".rw-cover").getByText(fingerprint,{exact:true}).waitFor();
  const idReport=new URL(page.url()).pathname.split("/").at(-1);
  const md=await page.request.get(origin+"/api/v1/research/brief/report/"+idReport+"?format=markdown");
  assert.ok((await md.text()).includes(scope.dataVersion));
  const download=page.waitForEvent("download");
  await page.getByRole("link",{name:"导出交互 HTML"}).click();
  const html=await readFile(await (await download).path(),"utf8");
  assert.ok(html.includes(scope.dataVersion));
  assert.match(html,/Aurora batteries improve range/);
  assert.doesNotMatch(html,/Aurora telescope mirrors unveiled/);
  assert.deepEqual(renderingErrors,[]);
});
