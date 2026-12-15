import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:net";
import { resolve } from "node:path";
import test from "node:test";
import { chromium } from "playwright";
import { buildApp } from "../../apps/api/src/app";
import { bootstrapOwner } from "../../src/modules/access/sql";
import { testDatabase } from "../helpers/database";
import { researchSample } from "../helpers/research-sample";

test("read and export citable AI and study briefs without leaking a revoked snapshot",{timeout:90000},async t=>{
  const db=await testDatabase();
  t.after(db.close);
  const email="brief-browser@example.test",password="test-brief-browser-fixture";
  await bootstrapOwner(db.pool,password,email);
  await db.pool.query("UPDATE app_user SET role='viewer' WHERE email=$1",[email]);
  const {rows:[event]}=await db.pool.query(
    `WITH vendor AS (INSERT INTO ai_vendor(slug,name,website_url) VALUES('brief-browser','Sample vendor','https://example.test') RETURNING id)
     INSERT INTO ai_release_event(vendor_id,event_type,title,event_date,summary_zh)
     SELECT id,'model_release','Brief fixture','2026-05-12','模型发布测试' FROM vendor RETURNING id`);
  await db.pool.query("INSERT INTO ai_event_reference(event_id,url,title) VALUES ($1,'https://example.test/source','Verified source')",[event.id]);

  const socket=createServer().listen(0,"127.0.0.1");
  await once(socket,"listening");
  const port=(socket.address() as {port:number}).port;
  await new Promise<void>(done=>socket.close(()=>done()));
  const origin="http://127.0.0.1:"+port;
  const app=await buildApp({pool:db.pool,origin,providers:[],publicRead:true,secureCookies:false,sessionSecret:"test-isolated-brief".repeat(3)});
  const address=await app.listen({host:"127.0.0.1",port:0});
  t.after(()=>app.close());
  const vite=await import("../../apps/web/node_modules/vite/dist/node/index.js");
  const server=await vite.createServer({root:resolve("apps/web"),cacheDir:resolve("apps/web/node_modules/.vite-brief"),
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
  await page.addInitScript(`{
    Object.defineProperty(navigator,"clipboard",{value:{writeText:async(text)=>{
      document.documentElement.dataset.clipboard=text;
    }}});
  }`);
  const brief=page.locator("details").filter({has:page.getByText("引用简报",{exact:true})});
  await page.goto(origin+"/ai?event="+event.id);
  await brief.locator("summary").click();
  await brief.getByText("复制 Markdown",{exact:true}).click();
  await brief.getByText("已复制 Markdown。").waitFor();
  assert.match(await page.locator("html").getAttribute("data-clipboard") ?? "",/Verified source/);
  const download=page.waitForEvent("download");
  await brief.getByRole("button",{name:"JSON",exact:true}).click();
  const file=await download;
  assert.equal(JSON.parse(await readFile(await file.path(),"utf8")).id,event.id);
  assert.ok((await page.request.post(origin+"/api/v1/auth/login",{data:{email,password},headers:{origin}})).ok());
  const {from,to}=await researchSample(db.pool);
  const study=await page.request.post(origin+"/api/v1/explore/analyze",{headers:{origin},data:{
    sourceMode:"x_api",query:"Headphones",from,to,cutoff:"2026-03-02T00:00:00Z",limit:25,
  }});
  assert.equal(study.status(),200);
  await page.setViewportSize({width:1280,height:900});
  await page.goto(origin+"/explore?studyId="+(await study.json()).studyId);
  await brief.locator("summary").click();
  await page.locator('.explore-periods summary').click();
  const comparison=page.waitForResponse(res=>res.url().endsWith('/v1/explore/periods'));
  await page.getByRole('button',{name:'开始对照'}).click();
  const response=await comparison;
  assert.equal(response.status(),200,await response.text());
  await page.getByText(/不推算增长率/).waitFor();
  const payload=await response.json();
  const ref=payload.after.days.find((row:{date:string})=>row.date==='2026-01-01');
  assert.equal(ref.reviewed,1);
  assert.equal(payload.before.total,null);
  assert.ok(ref.evidenceId);
  if(process.env.AUTOMATION_SCREENSHOTS) {
    await page.locator('.explore-periods').screenshot({path:'output/playwright/automation/periods.png'});
  }
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.locator('.explore-periods').evaluate(element=>element.scrollWidth<=element.clientWidth));
  await page.setViewportSize({width:1280,height:900});
  const readEvidence=page.waitForResponse(res=>res.url().endsWith('/v1/explore/evidence'));
  await page.getByRole('button',{name:/2026-01-01 UTC .*查看样本/}).click();
  const evidence=await readEvidence;
  assert.equal(evidence.status(),200);
  assert.equal((await evidence.json()).id,ref.evidenceId);
  await page.keyboard.press('Escape');
  const markdown=page.waitForEvent("download");
  await brief.getByRole("button",{name:"Markdown",exact:true}).click();
  assert.match(await readFile(await (await markdown).path(),"utf8"),/evidenceId=/);
  await db.pool.query("UPDATE app_user SET quota_override=$1 WHERE email=$2",[{allowedSourceIds:[]},email]);
  const blocked=await page.request.post(origin+'/api/v1/explore/periods',{headers:{origin},data:{
    studyId:(await study.json()).studyId,end:'2026-01-01',days:1,
  }});
  assert.ok([403,404].includes(blocked.status()));
  await brief.getByText("复制 Markdown",{exact:true}).click();
  await page.getByText("研究暂不可用，请核对资料权限和快照有效期。").waitFor();
  assert.equal(await brief.count(),0);
  assert.equal(await page.locator("html").getAttribute("data-clipboard"),null);

  const {rows:[saved]}=await db.pool.query(
    `INSERT INTO report_document(owner_user_id,template,title,summary,evidence_json)
      SELECT id,'custom','引用回查演示','应在撤权后隐藏的摘要','[]'::jsonb FROM app_user WHERE email=$1 RETURNING id`,[email]);
  await db.pool.query("UPDATE app_user SET quota_override=$1 WHERE email=$2",[{exportEnabled:false},email]);
  await page.goto(origin+"/reports/"+saved.id);
  const copy=page.getByRole("button",{name:"复制摘要",exact:true});
  await copy.click();
  await page.getByText(/无法确认导出权限/).waitFor();
  assert.equal(await page.locator("html").getAttribute("data-clipboard"),null);
  await db.pool.query("UPDATE app_user SET quota_override=$1 WHERE email=$2",[{exportEnabled:true},email]);
  await copy.click();
  await page.getByText("已复制摘要",{exact:true}).waitFor();
  assert.match(await page.locator("html").getAttribute("data-clipboard") ?? "",/应在撤权后隐藏的摘要/);
  await page.locator("html").evaluate(el=>el.removeAttribute("data-clipboard"));
  await db.pool.query("UPDATE report_document SET deleted_at=now() WHERE id=$1",[saved.id]);
  await copy.click();
  await page.getByText(/无法打开该报告/).waitFor();
  assert.equal(await page.locator(".rw-reader").count(),0);
  assert.equal(await page.locator("html").getAttribute("data-clipboard"),null);
});
