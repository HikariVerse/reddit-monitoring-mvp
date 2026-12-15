import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { resolve } from "node:path";
import test from "node:test";
import { chromium } from "playwright";
import { buildApp } from "../../apps/api/src/app";
import { bootstrapOwner } from "../../src/modules/access/sql";
import { seedBulletin, addBoardPosts } from "../helpers/bulletin-fixtures";
import { testDatabase } from "../helpers/database";

test("automation: preview, consent, mobile withdrawal, edit and filter", {timeout: 90000}, async t => {
  const db = await testDatabase();
  t.after(db.close);
  const email = "preview@example.test";
  const password = "isolated-automation-preview";
  await bootstrapOwner(db.pool, password, email);
  const {rows: [owner]} = await db.pool.query("UPDATE app_user SET email_verified_at=now() WHERE email=$1 RETURNING id", [email]);
  const {rows: [schedule]} = await db.pool.query(
    `INSERT INTO report_schedule(owner_user_id, name, template, cadence, next_run_at, config_json)
       VALUES ($1,'北美户外电源动态','industry','daily',date_trunc('day',now())+interval '1 day',
         '{"topic":"Power station","primarySource":"stories","skipLlm":true}') RETURNING id`, [owner.id]);
  const {rows: [run]} = await db.pool.query(
    `INSERT INTO report_run(owner_user_id,schedule_id,schedule_revision,template,title,scope_hash,state,stage_label)
       VALUES ($1,$2,1,'industry','北美户外电源动态','fixture','pure_data_ready','已生成报告') RETURNING id`, [owner.id,schedule.id]);
  const {rows: [report]} = await db.pool.query(
    `INSERT INTO report_document(owner_user_id,run_id,schedule_id,template,title,summary,evidence_json,scope_json)
       VALUES ($1,$2,$3,'industry','北美户外电源动态','本期关注露营供电与低温续航。',$4::jsonb,
         '{"scopes":[{"sourceLabel":"行业资讯","sourceKind":"stories","analyzedCount":1,"analyzedUnit":"个事件","range":{"from":null,"to":null}}]}') RETURNING id`,
    [owner.id,run.id,schedule.id,JSON.stringify([{id:'E-01',documentId:'fixture',title:'便携电源的低温续航测试',
      sourceLabel:'露营装备周刊',publishedAt:new Date().toISOString(),platform:'web',url:null}])]);
  await db.pool.query("UPDATE report_run SET report_id=$2 WHERE id=$1",[run.id,report.id]);
  await db.pool.query("UPDATE report_schedule SET last_run_at=now(),last_run_id=$2 WHERE id=$1",[schedule.id,run.id]);

  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket,"listening");
  const port = (socket.address() as {port:number}).port;
  await new Promise<void>(resolveClose => socket.close(()=>resolveClose()));
  const origin = "http://127.0.0.1:"+port;
  const app = await buildApp({pool:db.pool,origin,rateLimitMax:500,providers:[],secureCookies:false,sessionSecret:"isolated-browser".repeat(3)});
  const address = await app.listen({host:"127.0.0.1",port:0});
  t.after(()=>app.close());
  const vite = await import("../../apps/web/node_modules/vite/dist/node/index.js");
  const server = await vite.createServer({root:resolve("apps/web"),server:{
    host:"127.0.0.1",port,strictPort:true,hmr:false,proxy:{
      "/api":{target:address,changeOrigin:true,rewrite:path=>path.replace(/^\/api/,"")},
    },
  }});
  t.after(()=>server.close());
  await server.listen();
  const browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ||
    (existsSync(chromium.executablePath()) ? undefined : [
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    ].find(file=>existsSync(file)))});
  t.after(()=>browser.close());
  const page = await browser.newPage({viewport:{width:1280,height:900}});
  const errors: string[] = [];
  page.on("pageerror",error=>errors.push(error.message));
  page.setDefaultTimeout(15000);
  const screenshot = async (name:string) => {
    if(process.env.AUTOMATION_SCREENSHOTS) await page.screenshot({path:"output/playwright/automation/"+name+".png",animations:"disabled",fullPage:true});
  };
  assert.ok((await page.request.post(origin+"/api/v1/auth/login",{data:{email,password},headers:{origin}})).ok());
  const realFetch = globalThis.fetch;
  t.mock.method(globalThis,"fetch",(input: Parameters<typeof fetch>[0],init?:RequestInit)=>{
    const url = new URL(input instanceof Request ? input.url : input);
    if(url.hostname!=="127.0.0.1") throw new Error("external requests disabled");
    return realFetch(input,init);
  });
  process.env.REPORT_EMAIL_ENABLED="true";
  process.env.AUTH_EMAIL_FROM="test@example.test";
  process.env.RESEND_API_KEY="fixture-only";
  await page.goto(origin+"/settings?tab=automation");
  await page.getByRole("button",{name:"运行与邮件"}).waitFor();
  await page.locator(".auto-upcoming button").first().waitFor();
  await screenshot("upcoming");
  await page.getByRole("button",{name:"追踪计划"}).click();
  await page.waitForURL(/planId=/);
  await page.getByText(/运行时间线/).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('planId'),schedule.id);
  await page.getByRole("button",{name:"邮件预览与授权"}).click();
  const authorize = page.getByRole("button",{name:"授权自动邮件",exact:true});
  await authorize.waitFor();
  assert.equal(await authorize.isDisabled(),true);
  await page.getByText("最近 7 天内有引用").waitFor();
  await page.setViewportSize({width:1280,height:1200});
  await screenshot("preview");
  await page.getByLabel(/我同意「北美户外电源动态」/).check();
  await authorize.click();
  await page.getByRole("button",{name:"撤回授权",exact:true}).waitFor();
  await page.setViewportSize({width:390,height:844});
  await screenshot("authorized-mobile");
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.getByRole("button",{name:"撤回授权",exact:true}).click();
  await page.getByText(/已撤回自动邮件授权/).waitFor();
  await page.getByRole("button",{name:"编辑与预览"}).click();
  await page.getByLabel("计划名称").fill("户外趋势周报");
  await page.getByLabel("运行频率").selectOption("weekly");
  page.once("dialog",dialog=>void dialog.accept());
  await page.getByRole("button",{name:"保存修改"}).click();
  await page.getByText(/户外趋势周报 已保存/).waitFor();
  await page.getByRole('button',{name:'全部计划',exact:true}).click();
  await page.getByLabel("搜索计划").fill("无匹配内容");
  await page.getByText("没有符合条件的计划").waitFor();
  await page.getByRole("button",{name:"清除筛选"}).click();
  await page.getByRole("heading",{name:/户外趋势周报/}).waitFor();
  const {linkSource,date} = await seedBulletin(db.pool);
  await page.goto(origin+"/app/feed?scope=info&view=digest&sourceGroup=tech-media&date="+date);
  await page.getByRole('button',{name:/对照上期/}).first().click();
  await page.getByText('跨期跟进',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Orbit introduces solar powered telescope kits'}).last().click();
  await page.getByText('正在阅读上期报道',{exact:true}).waitFor();
  await screenshot("digest-followup");
  await addBoardPosts(db.pool,linkSource,36);
  await page.goto(origin+"/app/feed?scope=social&view=hot-v2&window=24h&platform=reddit");
  await page.waitForURL(/orderVersion=/);
  const cutoff = new URL(page.url()).searchParams.get("asOf");
  assert.ok(cutoff);
  await page.locator(".feed-v2-card").first().waitFor();
  if (process.env.AUTOMATION_SCREENSHOTS) await page.screenshot({path:"output/playwright/automation/hot-board-mobile.png",animations:"disabled"});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.getByRole("button",{name:"下一页",exact:true}).click();
  assert.equal(new URL(page.url()).searchParams.get("asOf"),cutoff);
  await page.getByRole("button",{name:"上一页",exact:true}).waitFor();
  assert.equal(new URL(page.url()).searchParams.get("offset"),"25");
  await page.goBack();
  await page.waitForURL(url=>url.searchParams.get("offset")===null&&url.searchParams.get("asOf")===cutoff);
  await page.getByRole("button",{name:"6h",exact:true}).click();
  await page.waitForURL(url=>url.searchParams.get("window")==="6h"&&url.searchParams.has("asOf")&&url.searchParams.get("asOf")!==cutoff);
  await page.getByRole("button",{name:"定期简报",exact:true}).click();
  await page.getByText(/沿用来源筛选/).waitFor();
  assert.equal(await page.getByLabel("回溯小时").inputValue(),"6");
  assert.match(await page.locator(".service-config").first().innerText(),/Reddit/);
  await db.pool.query(`WITH vendor AS (
    INSERT INTO ai_vendor(slug,name,website_url) VALUES ('calendar-fixture','Test Lab','https://example.test') RETURNING id)
    INSERT INTO ai_release_event(vendor_id,event_type,event_status,title,event_date)
    SELECT id,'model_release','deprecated','Test engine '||n,'2026-05-18' FROM vendor,generate_series(1,103)n`);
  await page.goto(origin+'/ai?vendor=calendar-fixture&anchor=2026-06-10&zoom=month&eventStatus=deprecated');
  await page.getByText(/1–100 \/ 103/).waitFor();
  await page.getByRole('button',{name:'较早事件'}).click();
  await page.getByText(/101–103 \/ 103/).waitFor();
  await page.reload();
  await page.getByText(/101–103 \/ 103/).waitFor();
  assert.equal(await page.getByLabel('筛选发布状态').inputValue(),'deprecated');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.locator('.ai-mobile-event-card').first().click();
  await page.getByText(/弃用后可能暂时可用/).waitFor();
  await page.locator('.ai-drawer').evaluate(async element=>{await Promise.allSettled(element.getAnimations().map(a=>a.finished));});
  assert.ok(await page.locator('.ai-drawer__body').evaluate(e=>e.scrollWidth<=e.clientWidth));
  await screenshot("calendar-details");
  await page.goto(origin+'/settings?tab=automation&source=ai_events&vendor=trial-a&eventType=model_release&topic=Hiking');
  await page.getByText(/trial-a · model_release/).waitFor();
  await page.getByRole('button',{name:'预览执行时间'}).click();
  await page.getByRole('button',{name:'查看下次范围内已有资料'}).click();
  await page.getByText('0 项 AI 事件').waitFor();
  await screenshot('ai-calendar');
  await page.getByRole('button',{name:'保存为暂停计划'}).click();
  await page.getByText(/Hiking · 定期报告 已保存/).waitFor();
  const calendar=(await db.pool.query("SELECT config_json,enabled FROM report_schedule WHERE name='Hiking · 定期报告'")).rows[0];
  assert.equal(calendar.enabled,false);
  assert.equal(calendar.config_json.aiFilters.vendor,'trial-a');
  const item = (await db.pool.query(`INSERT INTO content_saved_query (id,user_id,name,query,created_at,updated_at)
    SELECT gen_random_uuid(),id,'Travel monitor',$1::jsonb,now(),now() FROM app_user WHERE email=$2 RETURNING id`,
    [JSON.stringify({kind:'research',query:'Camping',purpose:'check',profile:'fast',platforms:['x','reddit'],
      fromDate:'',toDate:'',timeWindow:{mode:'relative',days:4}}),email])).rows[0];
  await page.goto(origin+'/settings?tab=automation&savedQuery='+item.id);
  await page.getByText(/x \/ reddit/).waitFor();
  assert.equal(await page.getByLabel('天数').inputValue(),'4');
  await page.getByRole('button',{name:'保存为暂停计划'}).click();
  await page.getByText(/Camping · 定期报告 已保存/).waitFor().catch(async error=>{
    throw new Error(String(error)+' '+(await page.locator('main').last().innerText()).slice(-700));
  });
  const seeded=(await db.pool.query("SELECT config_json FROM report_schedule WHERE name='Camping · 定期报告'")).rows[0].config_json;
  assert.equal(seeded.windowMode,'recent_days');
  assert.deepEqual(seeded.platforms,['x','reddit']);
  await db.pool.query("DELETE FROM report_schedule WHERE owner_user_id=$1",[owner.id]);
  await page.setViewportSize({width:1280,height:900});
  await page.goto(origin+'/settings?tab=automation');
  await page.getByText("选择一份简报作为起点").waitFor();
  assert.equal(await page.getByLabel('搜索计划').count(),0);
  await screenshot('scenarios');
  await page.getByRole('button',{name:/一周热点回顾/}).click();
  assert.equal(await page.getByLabel("运行频率").inputValue(),"weekly");
  assert.equal(await page.getByLabel("时间范围").inputValue(),"period");
  await page.getByLabel("时区",{exact:true}).fill("America/New_York");
  await page.getByRole("button",{name:"预览执行时间"}).click();
  await page.locator(".auto-slots li").first().waitFor();
  assert.equal(await page.locator(".auto-slots li").count(),3);
  await screenshot('weekly');
  assert.deepEqual(errors,[]);
  assert.equal((await db.pool.query("SELECT 1 FROM report_mail")).rowCount,0);
});
