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

test("discover public capabilities and verify reading paths before and after login",{timeout:90000},async t=>{
  const db=await testDatabase();
  t.after(db.close);
  const email="brief-browser@example.test",password="test-brief-browser-fixture";
  await bootstrapOwner(db.pool,password,email);
  await db.pool.query("UPDATE app_user SET role='viewer' WHERE email=$1",[email]);
  await seedBulletin(db.pool,{rising:true});
  const socket=createServer().listen(0,"127.0.0.1");
  await once(socket,"listening");
  const port=(socket.address() as {port:number}).port;
  await new Promise<void>(done=>socket.close(()=>done()));
  const origin="http://127.0.0.1:"+port;
  const app=await buildApp({pool:db.pool,origin,providers:[],publicRead:true,secureCookies:false,sessionSecret:"test-isolated-brief".repeat(3)});
  const address=await app.listen({host:"127.0.0.1",port:0});
  t.after(()=>app.close());
  const vite=await import("../../apps/web/node_modules/vite/dist/node/index.js");
  const server=await vite.createServer({root:resolve("apps/web"),cacheDir:resolve("apps/web/node_modules/.vite-discovery"),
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
  const capture=async (name:string)=>{
    if(process.env.COLLECTION_SCREENSHOTS) await page.screenshot({path:'output/playwright/discovery/'+name+'.png'});
  };
  const guestRequests:string[]=[];
  page.on("response",res=>{if(res.status()===401) guestRequests.push(res.url())});
  for(const width of [1366,390]){
    await page.setViewportSize({width,height:850});
    await page.goto(origin);
    await page.getByRole('heading',{name:"买家为什么选它，又为什么退货？"}).waitFor();
    await capture("home-"+width);
    const paths = page.getByRole("navigation", {name:"浏览公开内容"});
    assert.equal(await paths.getByRole("link",{name:"AI 动态"}).getAttribute("href"),"/ai");
    await paths.getByRole("button",{name:"报告样例"}).click();
    await page.getByRole("region",{name:"报告样例"}).getByText(/模拟数据/).first().waitFor();
    await paths.getByRole("link",{name:"资讯与讨论"}).click();
    await page.waitForURL(origin+"/focus");
    await page.locator(".sh-featured-title-btn").first().waitFor();
    const bins = page.getByRole("radiogroup", {name:"每 6 小时的加权报道分布"});
    await bins.waitFor();
    assert.equal(await bins.getByRole("radio").count(),8);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await capture("focus-"+width);
    await bins.getByRole("radio").last().check();
    await page.getByText("最近 6 小时",{exact:true}).waitFor();
    await page.keyboard.press("ArrowLeft");
    await page.getByText("6–12 小时前",{exact:true}).waitFor();
    await page.getByText("怎么看这张图？").click();
    await page.getByText(/点选柱形查看/).waitFor();
    await page.locator(".sh-featured-title-btn").first().click();
    await page.getByLabel("内容阅读详情").getByRole("button",{name:/登录后收藏/}).waitFor();
    const drawer = page.getByLabel("内容阅读详情");
    await drawer.getByText(/该条记录仅保存了标题/).waitFor();
    await drawer.evaluate(async el=>Promise.all(el.getAnimations().map(a=>a.finished.then(()=>true))));
    assert.ok(await drawer.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    assert.equal(await page.getByText("多来源报道").count(),0);
    await capture("drawer-"+width);
    if(width===1366){
      await drawer.getByRole("button",{name:"查看该来源的近期内容"}).click();
      await page.waitForURL("**/app/feed?*");
      const params = new URL(page.url()).searchParams;
      assert.ok(params.get("sourceId"));
      assert.equal(params.get("scope"),"info");
    } else {
      await page.keyboard.press("Escape");
      await page.getByRole("button",{name:"社媒动态",exact:true}).click();
      await page.getByRole("button",{name:"进入完整信息流"}).click();
      await page.waitForURL("**/app/feed?*");
      assert.equal(new URL(page.url()).searchParams.get("scope"),"social");
    }
  }
  assert.deepEqual(guestRequests,[]);
  assert.ok((await page.request.post(origin+"/api/v1/auth/login",{data:{email,password},headers:{origin}})).ok());
  await page.goto(origin+"/focus");
  await page.locator(".sh-featured-title-btn").first().waitFor();
  await capture("signed");
  const featured = page.locator(".sh-featured");
  const headline = await featured.getByRole("heading").innerText();
  await featured.getByRole("button",{name:"收藏",exact:true}).click();
  await featured.getByRole("button",{name:"已收藏",exact:true}).waitFor();
  await page.getByRole("button",{name:"我的收藏",exact:true}).click();
  await page.waitForURL("**/workspace?tab=annotations");
  await page.getByText(headline,{exact:true}).first().waitFor();
  const { rows: [batch] } = await db.pool.query(`
    INSERT INTO collection_batch(id, collection_source_id, label, item_count, visibility, created_at)
    SELECT gen_random_uuid(), id, 'Solar archive 100%', 1, 'shared', now() - interval '1 year'
      FROM collection_source WHERE label='Trade press' RETURNING id, collection_source_id`);
  await db.pool.query(`INSERT INTO collection_batch_item(batch_id,content_id)
    SELECT $1,content_id FROM content_discovery WHERE collection_source_id=$2`, [batch.id,batch.collection_source_id]);
  await db.pool.query(`INSERT INTO collection_batch(id, collection_source_id, label, item_count, visibility)
    SELECT gen_random_uuid(), $1, 'New batch ' || i, 0, 'shared' FROM generate_series(1,101) i`,[batch.collection_source_id]);
  await page.goto(origin+"/projects?view=resources");
  const pages=page.getByRole("navigation",{name:"资料库分页"});
  await pages.getByRole("button",{name:"下一页"}).click();
  await pages.getByText("第 2 页").waitFor();
  await page.getByLabel("筛选资料",{exact:true}).fill("100%");
  const target=page.getByText("Solar archive 100%",{exact:true});
  await target.waitFor();
  await target.scrollIntoViewIfNeeded();
  await capture("batch-390");
  await page.getByRole("button",{name:"查看批次原文",exact:true}).click();
  await page.waitForURL("**/content?batchIds=*");
  assert.equal(new URL(page.url()).searchParams.get("batchIds"),batch.id);
  await page.locator(".res-title").filter({hasText:"Solar sensor prices rise"}).waitFor();
  assert.equal(await page.locator(".res-title").count(),1);
  await page.getByRole("button",{name:"保存查询",exact:true}).click();
  await page.getByLabel("查询名称",{exact:true}).fill("Solar prices");
  await page.getByRole("button",{name:"确认保存查询"}).click();
  await page.getByRole("button",{name:"查看已保存查询"}).click();
  await page.locator(".query-card").filter({hasText:"Solar prices"}).getByRole("button",{name:"运行",exact:true}).click();
  await page.locator(".res-title").filter({hasText:"Solar sensor prices rise"}).waitFor();
  assert.equal(new URL(page.url()).searchParams.get("batchIds"),batch.id);
  assert.deepEqual(renderingErrors,[]);
});
