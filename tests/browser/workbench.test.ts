import assert from "node:assert/strict";
import { once } from "node:events";
import { execFile, spawn } from "node:child_process";
import { freePort, launchVite, resolveChromiumPath } from "../helpers/browser-runtime";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import test from "node:test";
import { chromium, type Locator, type Response as BrowserResponse } from "playwright";
import { buildApp } from "../../apps/api/src/app";
import { BlueskyAppViewContentConnector } from "../../src/connectors/bluesky/bluesky-appview-content.connector";
import { webSource } from "../../src/connectors/web/sources";
import { KaixContentConnector } from "../../src/connectors/reddit/kaix-content.connector";
import { twitterApis } from "../../src/connectors/x/twitterapis";
import { createCredentialVault } from "../../src/modules/collection/credentials";
import { scheduleDueSourcesOnce } from "../../src/modules/collection/schedule";
import { workOnce } from "../../src/modules/collection/worker";
import { bootstrapOwner, tokenHash } from "../../src/modules/access/sql";
import { provisionMfa } from "../../src/modules/access/mfa-sql";
import { commitContentBatch, prepareContentBatch } from "../../src/modules/content/sql";
import { attachBatchToProjectInTx } from "../../src/modules/projects/index";
import { transaction } from "../../src/storage/db";
import { seedBulletin } from "../helpers/bulletin-fixtures";
import { batchItem } from "../helpers/content-batch-fixtures";
import { testDatabase } from "../helpers/database";

test("browser: field guide, assistant handoff and personal tools", async (t) => {
  const db = await testDatabase();
  t.after(db.close);
  const password = "local-fixture-123456";
  const email = "guide@example.test";
  await bootstrapOwner(db.pool, password, email);
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const app = await buildApp({ pool: db.pool, providers: [], origin, secureCookies: false,
    sessionSecret: "guide-local-test-".repeat(3) });
  const address = await app.listen({ host: "127.0.0.1", port: 0 });
  t.after(() => app.close());
  await launchVite(t, address, port, origin);
  const browser = await chromium.launch({ executablePath: resolveChromiumPath() });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 } });
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  page.setDefaultTimeout(9000);
  assert.ok((await page.request.post(origin + "/api/v1/auth/login", {data:{email,password},headers:{origin}})).ok());
  const capture = async (name:string) => {
    if (process.env.FIELD_SCREENSHOTS) await page.screenshot({path:"output/field-"+name+".png",animations:"disabled"});
  };
  await page.goto(origin+"/docs");
  await page.getByLabel("搜索使用指南").fill("MCP");
  await page.getByLabel("搜索使用指南").press("Enter");
  await page.getByRole("heading",{name:"个人 MCP 接入"}).waitFor();
  await page.getByText("连接客户端",{exact:true}).first().click();
  await capture("guide");
  await page.locator(".fg-root article header button").click();
  await page.getByRole("button",{name:"本页能做什么？"}).click();
  await page.getByText("打开指南 · 个人 MCP 接入").waitFor();
  await page.getByLabel("展开完整会话").click();
  await page.getByText("打开指南 · 个人 MCP 接入").waitFor();
  await capture("assistant");
  await page.getByRole("textbox",{name:"问题",exact:true}).fill("调研「机械键盘」，保存到项目并生成报告");
  await page.getByRole("button",{name:"发送",exact:true}).click();
  await page.getByRole("button",{name:"确认分析样本"}).waitFor();
  assert.equal(await page.locator(".ast-plan li").count(),4);
  await capture("steps");
  await page.reload();
  await page.locator(".ast-history .ast-record .nav-item").first().click();
  await page.getByRole("button",{name:"确认分析样本"}).waitFor();
  await page.getByRole("button",{name:"当前会话的问题"}).click();
  await page.locator(".ast-turns").getByText("本页能做什么？").click();
  await page.getByText("前往操作",{exact:true}).click();
  await page.getByPlaceholder("例如 桌面助手").fill("test");
  await capture("mcp");
  await page.getByText("创建只读凭据",{exact:true}).click();
  await page.getByText("连接自检",{exact:true}).click();
  await page.getByText(/已连接，可用工具/).waitFor();
  await page.getByText("已保存，隐藏凭据",{exact:true}).click();
  page.once("dialog", d=>void d.accept());
  await page.getByText("吊销",{exact:true}).click();
  await page.getByText("还没有连接",{exact:true}).waitFor();
  const grant = page.locator(".mcp-tools form").filter({has:page.getByPlaceholder("例如 桌面助手")});
  await grant.getByPlaceholder("例如 桌面助手").fill("可写客户端");
  const save = grant.getByLabel("保存到私有项目", {exact:true});
  const create = grant.getByLabel("生成纯数据报告", {exact:true});
  assert.ok(await save.isDisabled() && await create.isDisabled());
  await grant.getByLabel("研究与证据").check();
  await save.check();
  assert.ok(await create.isDisabled());
  await grant.getByLabel("报告与运行进度").check();
  await create.check();
  const consent = grant.getByLabel(/我允许此客户端直接执行/);
  assert.ok(!await consent.isChecked());
  const submit = grant.getByRole("button",{name:"创建含写入权限的凭据"});
  await submit.click();
  assert.equal(await consent.evaluate(el=>(el as HTMLInputElement).validity.valueMissing),true);
  await consent.check();
  await grant.getByLabel("研究与证据").uncheck();
  assert.ok(!await save.isChecked() && !await create.isChecked());
  await grant.getByLabel("研究与证据").check();
  await save.check();
  assert.ok(!await consent.isChecked());
  await consent.check();
  const schedules = grant.getByLabel("计划与最近执行",{exact:true});
  const draftPlan = grant.getByLabel("新建和编辑暂停计划",{exact:true});
  assert.ok(await draftPlan.isDisabled());
  await schedules.check();
  await draftPlan.check();
  assert.ok(!await consent.isChecked());
  await schedules.uncheck();
  assert.ok(!await draftPlan.isChecked() && await draftPlan.isDisabled());
  await schedules.check();
  await draftPlan.check();
  await consent.check();
  await submit.click();
  await page.getByText("连接自检",{exact:true}).click();
  const discovered = page.locator(".mcp-tools [role=status]");
  await discovered.filter({hasText:"save_study"}).waitFor();
  assert.match(await discovered.innerText(), /create_schedule/);
  assert.doesNotMatch(await discovered.innerText(), /create_report|resume_schedule/);
  await page.getByText("已保存，隐藏凭据",{exact:true}).click();
  assert.equal(await page.locator(".mcp-tools input[value^='Bearer ']").count(),0);
  page.once("dialog", d=>void d.accept());
  await page.getByText("吊销",{exact:true}).click();
  await page.getByText("还没有连接",{exact:true}).waitFor();
  const oauth = page.locator(".mcp-tools details").filter({hasText:"OAuth 授权码接入"});
  await oauth.locator("summary").click();
  const callback = origin+"/mcp-test-return";
  await page.route(callback+"*",route=>route.fulfill({status:200,body:"ok",contentType:"text/plain"}));
  await oauth.getByLabel("客户端名称").fill("个人回调验证");
  await oauth.getByLabel("固定回调地址").fill(callback);
  await oauth.getByLabel("研究与证据").check();
  await oauth.getByLabel("保存到私有项目").check();
  await oauth.getByLabel("计划与最近执行",{exact:true}).check();
  await oauth.getByLabel("暂停和恢复已启用过的计划",{exact:true}).check();
  await oauth.getByText("登记 OAuth 客户端",{exact:true}).click();
  const clientId = await oauth.getByLabel("客户端 ID").inputValue();
  const authMetadata = await page.request.get(origin+"/.well-known/oauth-authorization-server");
  assert.equal((await authMetadata.json()).issuer,origin);
  const params = new URLSearchParams({client_id:clientId,resource:origin+"/api/v1/mcp",response_type:"code",
    code_challenge:"a".repeat(43),code_challenge_method:"S256",state:"test-local-oauth",redirect_uri:callback,
    scope:"study project.save schedule.read schedule.control"});
  await page.goto(origin+"/api/v1/mcp/oauth/authorize?"+params);
  await page.getByRole("heading",{name:"确认 MCP 授权"}).waitFor();
  await page.getByText("授权结果将返回 "+new URL(origin).host,{exact:true}).waitFor();
  await page.getByText(/吊销连接不会停止计划/).waitFor();
  await capture("oauth");
  await page.getByLabel(/我确认允许客户端直接执行/).check();
  await page.getByRole("button",{name:"允许并返回客户端"}).click();
  await page.waitForURL(callback+"*");
  assert.equal(new URL(page.url()).searchParams.get("state"),"test-local-oauth");
  assert.ok(new URL(page.url()).searchParams.get("code"));
  await page.goto(origin+"/settings?tab=mcp");
  await oauth.locator("summary").click();
  page.once("dialog",d=>void d.accept());
  await oauth.getByRole("button",{name:"移除并吊销"}).click();
  await oauth.getByText("已移除客户端并吊销相关令牌。").waitFor();
  await page.getByRole("button",{name:"自动化中心",exact:true}).click();
  await page.getByText("新建周期报告").click();
  await page.getByText("预览执行时间").click();
  await page.getByText(/假设现在启用/).waitFor();
  assert.equal(await page.locator(".service-config ol li").count(),3);
  await capture("plans");
  await page.getByLabel("计划名称").fill("测试计划");
  await page.getByText("保存为暂停计划").click();
  await page.getByText("测试计划 已保存").waitFor();
  await page.getByRole("button",{name:"我的配额与可用能力"}).click();
  await page.getByText(/我的订阅 ·/).waitFor();
  await page.getByText("比较套餐基础权益").click();
  await page.locator(".plan-compare").getByText("PRO",{exact:true}).waitFor();
  await capture("quota");
  const items = ["甲","乙","甲"].map((source,i)=>({
    id:"E"+i,title:"样本 "+i, sourceLabel:"测试来源"+source, platform:"web",documentId:String(i),
    excerpt:"可检查的引文 "+i,scopeId:"s",moduleId:"m",publishedAt:null,url:null,reason:"测试记录"
  }));
  const {rows:[saved]} = await db.pool.query(
    `INSERT INTO report_document(owner_user_id,template,title,summary,evidence_json)
       SELECT id,'custom','引用回查演示','三条引文来自两个测试来源',$1::jsonb FROM app_user WHERE email=$2 RETURNING id`,
    [JSON.stringify(items),email]);
  await page.goto(origin+"/reports/"+saved.id);
  await page.getByText(/原文快照分布/).click();
  await capture("sources");
  await page.locator(".rw-split button").first().click();
  await page.getByText("样本 2",{exact:true}).waitFor();
  assert.equal(await page.getByText("样本 1",{exact:true}).count(),0);
  await page.keyboard.press("Escape");
  await page.getByLabel("页面助手",{exact:true}).click();
  await page.getByText("读取本页简报",{exact:true}).click();
  await page.locator(".fg-chat").getByText(/三条引文来自两个测试来源/).first().waitFor();
  await capture("brief");
  await page.locator(".fg-chat").getByText("查看证据",{exact:true}).click();
  await page.locator(".fg-chat").getByText(/可检查的引文 0/).first().waitFor();
  await page.getByRole("button",{name:"任务进度",exact:true}).click();
  await page.locator(".fg-chat").getByText("报告任务进度",{exact:true}).waitFor();
  await page.locator(".fg-chat").getByText("创建计划",{exact:true}).click();
  await page.getByText("检查计划草稿",{exact:true}).click();
  await page.getByLabel("计划名称").waitFor();
  assert.equal(await page.getByLabel("关键词",{exact:true}).inputValue(),"引用回查演示");
  await page.setViewportSize({width:390,height:844});
  await page.goto(origin+"/docs?guide=automation");
  await page.locator(".fg-map").waitFor();
  await capture("mobile");
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.locator(".fg-root article header button").click();
  await page.getByRole("button",{name:"本页能做什么？"}).click();
  await page.locator(".fg-chat").getByText("前往操作",{exact:true}).waitFor();
  await capture("assistant-mobile");
  assert.ok(await page.locator(".fg-chat").evaluate(el=>el.scrollWidth<=el.clientWidth));
  assert.deepEqual(errors,[]);
});

test("browser: V3 explore shows separate platform results and reopens an explicitly saved study", async (t) => {
  const db = await testDatabase();
  const withArchive = process.env.SIFTLINE_V3_REAL_ARCHIVE === '1';
  t.after(db.close);
  const email = "owner@v3-browser.test";
  const password = "isolated-v3-browser-fixture";
  await bootstrapOwner(db.pool, password, email);
  const sampleJson = process.env.SIFTLINE_V3_SAMPLE_JSON;
  const samples = sampleJson ? JSON.parse(sampleJson) as Array<{
    platform: "x" | "web"; externalId: string; title: string | null; text: string; publishedAt: string; url: string;
  }> : [{ platform: "x" as const, externalId: "221234500001", title: "ChatGPT test",
    text: "ChatGPT helps with research in this browser fixture.", publishedAt: new Date(Date.now() - 86_400_000).toISOString(),
    url: "https://x.com/i/status/221234500001" }];
  const fetchedAt = new Date(Date.now() - 1000).toISOString();
  const sampleSources = new Map<string, string>();
  await transaction(db.pool, async (client) => {
    for (const platform of ["web", "x"] as const) {
      const records = samples.filter((item) => item.platform === platform);
      if (!records.length) continue;
      const provider = platform === "web" ? "feed" : "twitterapis";
      const kind = platform === "web" ? "article" : "post";
      const { rows: [source] } = await client.query<{ id: string; platform_id: string }>(
        `INSERT INTO collection_source(id,platform_id,primary_provider,label,target,content_kind,delivery_mode,created_at,updated_at)
         SELECT gen_random_uuid(),id,$2,'V3 analysis validation','{"type":"search","query":"ChatGPT"}',$3,'pull',$4,$4
         FROM source WHERE code=$1 RETURNING id,platform_id`, [platform, provider, kind, fetchedAt],
      );
      sampleSources.set(platform, source.id);
      const items = records.map(({ externalId, title, text, publishedAt, url }) => {
        const item = batchItem(source.id, { platform, kind, externalId, title, text, url, publishedAt, fetchedAt,
          platformDetails: platform === "web"
            ? { platform, publisher: new URL(url).hostname, canonicalUrl: url, feedUrl: null }
            : { platform, conversationId: externalId, isReply: false, isRepost: false, isQuote: false, sensitive: false } });
        item.observation = { ...item.observation, provider, fetchedAt, sourceObservedAt: null, metrics: {} };
        return item;
      });
      await commitContentBatch(client, { id: source.id, platformId: source.platform_id, platform, provider, contentKinds: [kind] },
        prepareContentBatch(items), fetchedAt);
    }
  });
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const previousArchiveSource = process.env.ARCHIVE_ANALYSIS_SOURCE_ID;
  if (withArchive) {
    const archiveSourceId = crypto.randomUUID();
    await db.pool.query(`INSERT INTO collection_source(id,platform_id,primary_provider,delivery_mode,label,target,content_kind,state,tags,created_at,updated_at)
      SELECT $1,id,'external_ingest','push','Real R4 browser verification','{"type":"search","query":"archive"}','post','active',ARRAY['reddit-archive'],now(),now()
      FROM source WHERE code='reddit'`, [archiveSourceId]);
    process.env.ARCHIVE_ANALYSIS_SOURCE_ID = archiveSourceId;
  }
  const app = await buildApp({ pool: db.pool, providers: [], origin, secureCookies: false,
    sessionSecret: "v3-browser-validation".repeat(3), rateLimitMax: 350 });
  if (previousArchiveSource === undefined) delete process.env.ARCHIVE_ANALYSIS_SOURCE_ID;
  else process.env.ARCHIVE_ANALYSIS_SOURCE_ID = previousArchiveSource;
  const address = await app.listen({ host: "127.0.0.1", port: 0 });
  t.after(() => app.close());
  await launchVite(t, address, port, origin);
  const browser = await chromium.launch({ executablePath: resolveChromiumPath(), args: ["--no-sandbox"] });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: "Asia/Shanghai" });
  const page = await context.newPage();
  const browserErrors: string[] = [];
  page.on('pageerror', (error) => browserErrors.push(error.message));
  page.on('response', response => {
    if (response.status() >= 500 && new URL(response.url()).pathname === '/api/v1/auth/session') {
      browserErrors.push(`Session refresh failed (${response.status()})`);
    }
  });
  t.after(() => assert.deepEqual(browserErrors, [], 'browser must not raise uncaught rendering errors'));
  if (withArchive) page.setDefaultTimeout(120_000);
  const login = await page.request.post(`${origin}/api/v1/auth/login`, { headers: { origin }, data: { email, password } });
  assert.equal(login.status(), 200);

  await page.goto(`${origin}/explore`);
  await page.getByRole("textbox", { name: "研究关键词" }).fill("ChatGPT");
  let analyses = 0;
  page.on('request', r => { if (r.url().endsWith('/v1/explore/analyze') && r.method() === 'POST') analyses++; });
  assert.equal(await page.locator('form form').count(), 0);
  await page.getByRole('button', { name: /补充研究目标/ }).click();
  await page.getByRole("textbox", { name: "研究目的", exact: true }).fill("了解产品使用场景");
  if (!withArchive) await page.getByRole("checkbox", { name: "Reddit", exact: true }).uncheck();
  await page.getByRole('button', { name: '高级设置', exact: true }).click();
  assert.equal(await page.locator('form form').count(), 0);
  if (withArchive) {
    await page.getByLabel('分析样本上限（25 至 10000）').fill('120');
  }
  const sampleDates = samples.map((item) => item.publishedAt.slice(0, 10)).sort();
  const firstDay = withArchive ? '2026-10-23' : sampleDates[0]!;
  const lastDay = sampleDates.at(-1)!;
  await page.getByRole('button', { name: '近 7 天', exact: true }).click();
  await page.getByRole('button', { name: '自定义', exact: true }).click();
  const start = await page.getByLabel('开始日期（UTC）').inputValue();
  const end = await page.getByLabel('结束日期（UTC）').inputValue();
  assert.equal(Date.parse(end) - Date.parse(start), 6 * 86400000);
  if (!withArchive) {
    await page.getByRole('checkbox', { name: 'X', exact: true }).filter({ hasText: `最新 ${lastDay}` }).waitFor();
  }
  await page.getByLabel("开始日期（UTC）").fill(firstDay);
  await page.getByLabel("结束日期（UTC）").fill(lastDay);
  await page.getByText(/检索词与匹配规则/).click();
  await page.getByLabel('等价名称', { exact: true }).fill('OpenAI ChatGPT');
  await page.getByLabel('关联词', { exact: true }).fill('AI assistant');
  await page.getByLabel('排除词', { exact: true }).fill('nonexistent-browser-exclusion');
  await page.getByRole('button', { name: '应用检索条件', exact: true }).click();
  const preflight = page.waitForResponse((response) => response.url().includes('/v1/research/resources/discover'));
  await page.getByRole('button', { name: '预检可用资料', exact: true }).click();
  const preflightResponse = await preflight;
  assert.equal(preflightResponse.status(), 200);
  assert.equal(analyses, 0, 'editing rules or checking coverage never starts an analysis');
  assert.equal(preflightResponse.request().postDataJSON().useModelTerms, false);
  assert.deepEqual(preflightResponse.request().postDataJSON().retrievalPlan.exclusions, ['nonexistent-browser-exclusion']);
  if (!withArchive) {
    const handoff = page.waitForResponse((response) => response.url().endsWith('/v1/reports/drafts') && response.request().method() === 'POST');
    await page.getByRole('button', { name: '用此范围生成报告或补充资料', exact: true }).click();
    const handoffReply = await handoff;
    assert.equal(handoffReply.status(), 200);
    assert.deepEqual(handoffReply.request().postDataJSON().input.platforms, ['web', 'x']);
    await page.waitForURL(/\/reports\/new\?draftId=/);
    await page.getByRole('textbox', { name: '研究关键词' }).waitFor();
    await page.getByRole('textbox', { name: '研究关键词' }).filter({ visible: true }).waitFor();
    assert.equal(await page.getByRole('textbox',{name:'你想确认什么？'}).inputValue(),'了解产品使用场景');
    assert.equal(await page.getByRole('textbox',{name:'研究关键词'}).inputValue(),'ChatGPT');
    assert.equal(await page.getByLabel('开始日期（UTC）').inputValue(), firstDay);
    assert.equal(await page.getByRole('checkbox', { name: 'Reddit', exact: true }).isChecked(), false);
    await page.goto(`${origin}/explore`);
    await page.getByRole('textbox', { name: '研究关键词' }).fill('ChatGPT');
    await page.getByRole('button', { name: /补充研究目标/ }).click();
    await page.getByRole('button', { name: '自定义', exact: true }).click();
    await page.getByRole('button', { name: '高级设置', exact: true }).click();
    await page.getByRole('textbox', { name: '研究目的', exact: true }).fill('了解产品使用场景');
    await page.getByRole('checkbox', { name: 'Reddit', exact: true }).uncheck();
    await page.getByLabel('开始日期（UTC）').fill(firstDay);
    await page.getByLabel('结束日期（UTC）').fill(lastDay);
    await page.getByText(/检索词与匹配规则/).click();
    await page.getByLabel('等价名称', { exact: true }).fill('OpenAI ChatGPT');
    await page.getByLabel('关联词', { exact: true }).fill('AI assistant');
    await page.getByLabel('排除词', { exact: true }).fill('nonexistent-browser-exclusion');
    await page.getByRole('button', { name: '应用检索条件', exact: true }).click();
  }
  const done = page.waitForResponse((response) => response.url().includes("/v1/explore/analyze") && response.request().method() === "POST", { timeout: 120_000 });
  await page.getByRole("button", { name: "开始探索", exact: true }).click();
  const studyResponse = await done;
  assert.equal(studyResponse.status(), 200);
  const research = await studyResponse.json();
  assert.deepEqual(studyResponse.request().postDataJSON().retrievalPlan.exclusions, ['nonexistent-browser-exclusion']);
  const captureWorkbench = process.env.CAPTURE_V3_WORKBENCH === "1";
  const workbenchEvidence = process.env.SIFTLINE_V3_EVIDENCE_DIR ?? "output/playwright/siftline-v3-workbench";
  assert.deepEqual(research.platformStudies.map((result: { platform: string }) => result.platform), withArchive ? ["web", "reddit", "x"] : ["web", "x"]);
  if (withArchive) assert.deepEqual(research.platformStudies.map((result: { study: { sourceProfile: { engine: string } } }) => result.study.sourceProfile.engine),
    ['python_potion_worker', 'duckdb_potion_worker', 'python_potion_worker'], 'concurrent platforms must wait for configured real worker slots rather than silently choose basic analysis');
  assert.ok(research.platformStudies[1].study.sourceProfile.analyzedDocuments > 0);
  await page.getByRole("button", { name: "保存研究查询", exact: true }).click();
  await page.getByText("研究查询已保存", { exact: true }).waitFor();
  const recalledQueryPage = await context.newPage();
  try {
    const savedUrl = await page.getByRole('link', { name: '查看已保存查询' }).getAttribute('href');
    assert.equal(savedUrl, '/workspace?tab=queries');
    await recalledQueryPage.goto(`${origin}${savedUrl}`);
    const saved = recalledQueryPage.locator(".query-card").filter({ hasText: "ChatGPT" });
    if (captureWorkbench) {
      await mkdir(workbenchEvidence, { recursive: true });
      await saved.waitFor();
      await recalledQueryPage.screenshot({ path: `${workbenchEvidence}/saved-research-query.png` });
    }
    await saved.getByRole("button", { name: "打开查询", exact: true }).click();
    await recalledQueryPage.waitForURL(/\/explore\?savedQuery=/);
    assert.equal(await recalledQueryPage.getByRole("textbox", { name: "研究关键词" }).inputValue(), "ChatGPT");
    assert.equal(await recalledQueryPage.getByRole("checkbox", { name: "Reddit", exact: true }).isChecked(), withArchive);
    assert.equal(await recalledQueryPage.getByRole("checkbox", { name: "X", exact: true }).isChecked(), true);
    assert.equal(await recalledQueryPage.getByLabel("开始日期（UTC）").inputValue(), firstDay);
    assert.equal(await recalledQueryPage.getByLabel("结束日期（UTC）").inputValue(), lastDay);
    await recalledQueryPage.getByRole('button', { name: '高级设置', exact: true }).click();
    await recalledQueryPage.getByText(/检索词与匹配规则.*已应用自定义规则/).click();
    assert.equal(await recalledQueryPage.getByLabel('排除词', { exact: true }).inputValue(), 'nonexistent-browser-exclusion');
    assert.equal(await recalledQueryPage.getByLabel('分析样本上限（25 至 10000）').inputValue(), withArchive ? '120' : '2000');
    const relativeQuery = await page.request.post(`${origin}/api/v1/workspace/queries`, { headers: { origin }, data: {
      name: 'Relative snapshot check', filter: { kind: 'research', query: 'ChatGPT relative', purpose: '', platforms: ['x'],
        fromDate: '2026-01-01', toDate: '2026-01-31', profile: 'fast', timeWindow: { mode: 'relative', days: 7 } },
    } });
    assert.equal(relativeQuery.status(), 200);
    await recalledQueryPage.goto(`${origin}/explore?savedQuery=${(await relativeQuery.json()).id}`);
    const executionDay = new Date().toISOString().slice(0, 10);
    await recalledQueryPage.getByRole('button', { name: '近 7 天', exact: true }).and(recalledQueryPage.locator('[aria-pressed="true"]')).waitFor();
    await recalledQueryPage.getByRole('button', { name: '自定义', exact: true }).click();
    assert.equal(await recalledQueryPage.getByLabel('结束日期（UTC）').inputValue(), executionDay);
    assert.equal(await recalledQueryPage.getByLabel('开始日期（UTC）').inputValue(), new Date(Date.parse(`${executionDay}T00:00:00Z`) - 6 * 86400000).toISOString().slice(0, 10));
    await recalledQueryPage.getByText('每次重跑使用最近 7 天（UTC）', { exact: true }).waitFor();
    if (!withArchive) {
      await recalledQueryPage.goto(`${origin}/reports/new?studyId=absent-study-fixture`);
      await recalledQueryPage.getByRole('heading', { name: '无法读取研究快照' }).waitFor();
      assert.equal(await recalledQueryPage.getByRole('button', { name: '开始研究并生成报告' }).count(), 0);
      await recalledQueryPage.goto(`${origin}/reports/new?template=commerce`);
      await recalledQueryPage.setViewportSize({ width: 390, height: 844 });
      const keyword = recalledQueryPage.getByRole('textbox', { name: '研究关键词' });
      await keyword.waitFor();
      assert.ok(await keyword.evaluate(node => node.getBoundingClientRect().bottom <= innerHeight), 'the first field fits above the fold');
      assert.ok(await recalledQueryPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await keyword.fill('No-Such-Product-ZF4709');
      await recalledQueryPage.getByRole('button', { name: '自动发现可用资料' }).click();
      await recalledQueryPage.getByText(/部分来源未完成检查/).waitFor();
      assert.ok(await recalledQueryPage.getByRole('button', { name: '确认资料方案' }).isDisabled());
      await recalledQueryPage.getByRole('button', { name: '上一步', exact: true }).click();
      await recalledQueryPage.getByRole('checkbox', { name: 'Reddit', exact: true }).uncheck();
      await recalledQueryPage.getByRole('button', { name: '自动发现可用资料' }).click();
      await recalledQueryPage.getByText(/当前范围没有匹配资料/).first().waitFor();
      assert.ok(await recalledQueryPage.getByRole('button', { name: '确认资料方案' }).isDisabled());
      await recalledQueryPage.setViewportSize({ width: 1440, height: 900 });
    }
    await recalledQueryPage.goto(`${origin}/reports/new?template=commerce`);
    await recalledQueryPage.getByRole("textbox", { name: "研究关键词" }).fill("ChatGPT");
    await recalledQueryPage.getByText('补充研究目标与分析深度', { exact: true }).click();
    await recalledQueryPage.getByRole('button', { name: '自定义', exact: true }).click();
    await recalledQueryPage.getByRole("textbox", { name: "研究目的" }).fill("了解产品使用场景");
    if (!withArchive) await recalledQueryPage.getByRole("checkbox", { name: "Reddit", exact: true }).uncheck();
    await recalledQueryPage.getByLabel("开始日期（UTC）").fill(firstDay);
    await recalledQueryPage.getByLabel("结束日期（UTC）").fill(lastDay);
    if (captureWorkbench) await recalledQueryPage.screenshot({ path: `${workbenchEvidence}/report-platform-form.png` });
    const discovered = recalledQueryPage.waitForResponse((res) => res.url().includes("/v1/research/resources/discover"));
    await recalledQueryPage.getByRole("button", { name: "自动发现可用资料" }).click();
    const discoveryResponse = await discovered;
    assert.equal(discoveryResponse.status(), 200);
    const discoveryInput = discoveryResponse.request().postDataJSON();
    const exploreInput = studyResponse.request().postDataJSON();
    assert.deepEqual(discoveryInput.platforms, exploreInput.platforms);
    assert.equal(discoveryInput.from, exploreInput.from);
    assert.equal(discoveryInput.to, exploreInput.to);
    const { platforms: discoveredPlatforms } = await discoveryResponse.json();
    assert.deepEqual(discoveredPlatforms.map((item: { platform: string }) => item.platform), exploreInput.platforms);
    for (const coverage of discoveredPlatforms) {
      const result = research.platformStudies.find((item: { platform: string }) => item.platform === coverage.platform);
      assert.ok(coverage.onlineMatches + (coverage.archiveThreads ?? 0) >= result.study.sourceProfile.analyzedDocuments);
    }
    await recalledQueryPage.getByText(/检索词与匹配规则/).click();
    await recalledQueryPage.getByLabel('排除词', { exact: true }).fill('nonexistent-browser-exclusion');
    await recalledQueryPage.getByRole('button', { name: '应用检索条件', exact: true }).click();
    const editedDiscovery = recalledQueryPage.waitForResponse((response) => response.url().includes('/v1/research/resources/discover'));
    await recalledQueryPage.getByRole('button', { name: '重新匹配', exact: true }).click();
    const editedReply = await editedDiscovery;
    assert.equal(editedReply.status(), 200);
    assert.deepEqual(editedReply.request().postDataJSON().retrievalPlan.exclusions, ['nonexistent-browser-exclusion']);
    if (!withArchive) {
      await recalledQueryPage.getByRole('checkbox', { name: '额外获取近期社媒研究资料（需确认额度与目标）' }).check();
      await recalledQueryPage.getByRole('button', { name: '添加关联补采项（默认不选）' }).click();
      const relatedCheck = recalledQueryPage.getByRole('checkbox', { name: '选择此补采项', exact: true });
      assert.equal(await relatedCheck.isChecked(), false);
      await recalledQueryPage.getByLabel('补采项 2 检索词').fill('AI assistant');
      await relatedCheck.check();
      await recalledQueryPage.getByRole('checkbox', { name: '选择核心词补采', exact: true }).uncheck();
      const preview = recalledQueryPage.waitForResponse((response) => response.url().endsWith('/research/collection-plans/preview'));
      await recalledQueryPage.getByRole('button', { name: '查看授权与预估用量', exact: true }).click();
      const previewReply = await preview;
      assert.equal(previewReply.request().postDataJSON().targetValue, 'AI assistant');
      const confirmed = recalledQueryPage.getByRole('checkbox', { name: '我已核对采集目标、规模与持续计划，确认按账号当前配额执行。' });
      await confirmed.check();
      await recalledQueryPage.getByLabel('补采项 2 获取上限').fill('20');
      assert.equal(await confirmed.isChecked(), false, 'changing a selected item invalidates the approval');
      const savedDraft = recalledQueryPage.waitForResponse((response) => response.url().endsWith('/v1/reports/drafts') && response.request().method() === 'POST');
      await recalledQueryPage.getByRole('button', { name: '保存草稿', exact: true }).click();
      const draftReply = await savedDraft;
      assert.equal(draftReply.status(), 200);
      assert.equal(draftReply.request().postDataJSON().input.collectionRows[0].action.limit, 20);
      const { draft } = await draftReply.json();
      await recalledQueryPage.goto(`${origin}/reports/new?draftId=${draft.id}`);
      await recalledQueryPage.getByRole('button', { name: '自动发现可用资料', exact: true }).click();
      await recalledQueryPage.getByLabel('补采项 2 检索词').waitFor();
      assert.equal(await recalledQueryPage.getByLabel('补采项 2 检索词').inputValue(), 'AI assistant');
      assert.equal(await recalledQueryPage.getByRole('checkbox', { name: '选择核心词补采', exact: true }).isChecked(), false);
      assert.equal(await recalledQueryPage.getByRole('checkbox', { name: '我已核对采集目标、规模与持续计划，确认按账号当前配额执行。' }).isChecked(), false);
      assert.equal(Number((await db.pool.query('SELECT count(*)::int AS n FROM source_collection_job')).rows[0].n), 0, 'preview and draft restore never start collection');
    }
  } finally {
    await recalledQueryPage.close();
  }
  const platforms = page.getByRole("group", { name: "分平台查看结果" });
  const xScope = platforms.getByRole("button", { name: /^X ·/ });
  await xScope.click();
  await xScope.and(page.locator('[aria-pressed="true"]')).waitFor();
  const sourceDetails = platforms.getByRole('button', { name: '来源详情' });
  await sourceDetails.click();
  await page.locator('.explore-source-windows').getByText('X', { exact: true }).waitFor();
  await sourceDetails.click();
  const analysisDirectory = page.getByRole('button', { name:'分析目录', exact:true });
  for (const label of ['研究总览', '市场与趋势', '主题与表达', '需求与体验', '品牌与竞争', '价格与机会']) {
    await analysisDirectory.click();
    await page.getByRole('dialog').getByRole('button',{name:label,exact:true}).first().click();
    await page.locator('.explore-directory-place strong').filter({hasText:label}).waitFor();
  }
  await analysisDirectory.click();
  await page.getByRole('searchbox',{name:'搜索分析项'}).fill('P01');
  await page.locator('[data-item="P01"]').click();
  await page.locator('[data-panel-id="explore.P01"]').waitFor();
  await page.locator('.explore-directory-place button').click();
  await page.getByRole("button", { name: "保存为项目" }).waitFor();
  const continuation = process.env.CAPTURE_V3_CONTINUATION === "1";
  const target = captureWorkbench ? workbenchEvidence
    : continuation ? "output/playwright/siftline-v3-phase-one-continuation" : "output/playwright/siftline-v3-phase-one";
  if (process.env.CAPTURE_V3_RESEARCH === "1") {
    await mkdir(target, { recursive: true });
    await platforms.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${target}/explore-platforms.png` });
  }
  const initialEvidenceReply = page.waitForResponse((response) => response.url().endsWith('/v1/explore/evidence') && response.request().method() === 'POST');
  await page.getByRole("button", { name: "回查原文证据" }).first().click();
  const initialEvidenceResponse = await initialEvidenceReply;
  const initialEvidence = await initialEvidenceResponse.json();
  const rootMembers = await page.request.post(`${origin}/api/v1/explore/evidence`, {
    headers: { origin }, data: { ...initialEvidenceResponse.request().postDataJSON(), offset: 0, limit: 100 } });
  assert.equal(rootMembers.status(), 200);
  const originalMembers = (await rootMembers.json()).items as Array<{ document_id: string }>;
  const evidence = page.getByRole("dialog", { name: "证据原文回查" });
  assert.ok(initialEvidence.total > 0 && originalMembers.length > 0, 'the default evidence action must open a non-empty group');
  await evidence.getByRole('tab', { name: '交叉筛选', exact: true }).click();
  const refine = evidence.getByRole('combobox', { name: '在本次快照内继续细分' });
  await refine.waitFor();
  const filterOptions = await refine.locator('option').evaluateAll((options) => options.map((option) => ({ value: (option as HTMLOptionElement).value,
    count: Number(option.textContent?.match(/\((\d+)\)$/)?.[1] ?? 0) })).filter((option) => option.value));
  const broadestFilter = filterOptions.sort((a, b) => b.count - a.count)[0];
  assert.ok(broadestFilter);
  await refine.selectOption(broadestFilter.value);
  const narrowedReply = page.waitForResponse((response) => response.url().endsWith('/v1/explore/evidence')
    && response.request().postDataJSON().intersectEvidenceIds?.includes(broadestFilter.value));
  await evidence.getByRole('button', { name: '追加筛选', exact: true }).click();
  const narrowed = await (await narrowedReply).json();
  assert.ok(narrowed.total <= initialEvidence.total);
  assert.deepEqual(narrowed.predicate.intersections, [broadestFilter.value]);
  assert.ok(narrowed.items.every((item: { document_id: string }) => originalMembers.some((parent) => item.document_id === parent.document_id)));
  await evidence.getByRole('button', { name: '返回上一级', exact: true }).click();
  await evidence.getByText(new RegExp(`共 ${initialEvidence.total} 条精确命中证据`)).waitFor();
  if (captureWorkbench) {
    await evidence.getByText(/本平台分析样本/).waitFor();
    await evidence.getByRole("button", { name: "收藏这条证据" }).first().waitFor();
    await evidence.getByRole("button", { name: "生成证据归纳" }).click();
    await evidence.getByText("当前无法生成 AI 归纳，仍可查阅下方原文。", { exact: true }).waitFor();
    await page.screenshot({ path: `${workbenchEvidence}/evidence-summary-unavailable.png` });
    await page.route("**/api/v1/explore/evidence/summary", (route) => route.fulfill({ json: {
      state: "ready", sampled: 1, points: [{ kind: "view", text: "浏览器测试替身观点", sources: [1] }],
    } }));
    try {
      await evidence.getByRole("button", { name: "生成证据归纳" }).click();
      await evidence.getByRole("button", { name: "原文 1", exact: true }).click();
      const focused = await evidence.locator("article").first().evaluate((element) => element === document.activeElement);
      assert.equal(focused, true);
    } finally {
      await page.unroute("**/api/v1/explore/evidence/summary");
    }
    let releaseSummary = () => {};
    const pendingSummary = new Promise<void>((resolve) => { releaseSummary = resolve; });
    let finishSummary = () => {};
    const finishedSummary = new Promise<void>((resolve) => { finishSummary = resolve; });
    await page.route("**/api/v1/explore/evidence/summary", async (route) => {
      await pendingSummary;
      try {
        await route.fulfill({ json: {
          state: "ready", sampled: 1, points: [{ kind: "view", text: "已关闭侧栏的延迟结果", sources: [1] }],
        } });
      } finally {
        finishSummary();
      }
    });
    try {
      const started = page.waitForRequest("**/api/v1/explore/evidence/summary");
      await evidence.getByRole("button", { name: "生成证据归纳" }).click();
      await started;
      await evidence.getByRole("button", { name: "关闭", exact: true }).click();
      await evidence.waitFor({ state: "hidden" });
      await page.getByRole("button", { name: "回查原文证据" }).first().click();
      await evidence.waitFor();
      releaseSummary();
      await finishedSummary;
      assert.equal(await evidence.getByText("已关闭侧栏的延迟结果", { exact: true }).count(), 0);
    } finally {
      releaseSummary();
      await page.unroute("**/api/v1/explore/evidence/summary");
    }
  }
  await evidence.getByRole("button", { name: "收藏这条证据" }).first().click();
  await evidence.getByRole("button", { name: "已收藏", exact: true }).waitFor();
  const favorites = await page.request.get(`${origin}/api/v1/workspace/assets`);
  assert.equal(favorites.status(), 200);
  assert.equal((await favorites.json()).assets.filter((asset: { kind: string }) => asset.kind === 'evidence').length, 1);
  await evidence.getByRole("button", { name: "收藏研究发现", exact: true }).click();
  await evidence.getByRole("button", { name: "已收藏", exact: true }).nth(1).waitFor();
  const savedAssetsPage = await context.newPage();
  try {
    await savedAssetsPage.setViewportSize({ width: 1366, height: 768 });
    await savedAssetsPage.goto(`${origin}/workspace?tab=assets`);
    await savedAssetsPage.getByRole("button", { name: "打开收藏快照" }).first().waitFor();
    assert.equal(await savedAssetsPage.getByRole("button", { name: "打开收藏快照" }).count(), 2);
    const projectCountBefore = (await db.pool.query("SELECT count(*)::int AS n FROM monitor_project")).rows[0].n;
    let unexpectedAnalysis = 0;
    savedAssetsPage.on('request', (request) => {
      if (request.method() === 'POST' && request.url().endsWith('/v1/explore/analyze')) unexpectedAnalysis++;
    });
    // Controlled transient GET failure: retry reading the retained snapshot,
    // without suggesting a new analysis, permission change or paid request.
    let transientReads = 0;
    let allowSnapshotRead = false;
    await savedAssetsPage.route('**/api/v1/explore/studies/*', (route) => {
      if (allowSnapshotRead) return route.continue();
      transientReads++;
      return route.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ error: { code: 'rate_limited', message: 'Fixture rate limit', requestId: 'fixture', retryable: true } }) });
    });
    await savedAssetsPage.getByRole("button", { name: "打开收藏快照" }).first().click();
    await savedAssetsPage.getByRole('alert').waitFor();
    assert.ok(transientReads >= 1, 'development StrictMode may cancel and remount the initial read');
    assert.match(await savedAssetsPage.getByRole('alert').innerText(), /请求较频繁，请稍后重新读取研究快照。/);
    allowSnapshotRead = true;
    await savedAssetsPage.getByRole('button', { name: '重新读取快照', exact: true }).click();
    await savedAssetsPage.getByRole("dialog", { name: "证据原文回查" }).getByRole("button", { name: "收藏这条证据" }).first().waitFor();
    assert.equal(unexpectedAnalysis, 0);
    assert.equal((await db.pool.query("SELECT count(*)::int AS n FROM monitor_project")).rows[0].n, projectCountBefore);
  } finally { await savedAssetsPage.close(); }
  await evidence.getByRole("button", { name: "关闭", exact: true }).click();
  if (sampleJson && captureWorkbench) {
    const viewport = page.locator("form").filter({ has: page.getByRole("button", { name: "应用显示范围" }) }).first();
    await viewport.getByRole("spinbutton", { name: "坐标轴最小值" }).fill("0");
    await viewport.getByRole("spinbutton", { name: "坐标轴最大值" }).fill("10");
    await viewport.getByRole("button", { name: "应用显示范围" }).click();
    await viewport.getByRole("button", { name: "恢复图表视图" }).click();
    assert.equal(await viewport.getByRole("spinbutton", { name: "坐标轴最大值" }).inputValue(), "");
  }
  await page.getByRole("button", { name: "保存为项目" }).click();
  await page.waitForURL(/\/projects\?view=overview&projectId=/);
  await page.getByRole("group", { name: "分平台查看结果" }).getByRole("button", { name: /^X ·/ }).waitFor();
  await page.reload();
  await page.getByRole("button", { name: "生成研究报告" }).waitFor();
  await page.getByRole('button', { name: '更新分析', exact: true }).click();
  assert.equal(await page.getByLabel('开始日期（UTC）').inputValue(), firstDay);
  assert.equal(await page.getByLabel('结束日期（UTC）').inputValue(), lastDay);
  assert.equal(await page.getByRole('textbox', { name: '研究目的', exact: true }).inputValue(), '了解产品使用场景');
  await page.getByRole('button', { name: '保留当前快照', exact: true }).click();
  const projectId = new URL(page.url()).searchParams.get("projectId");
  const projectReply = await page.request.get(`${origin}/api/v1/projects/${projectId}`);
  assert.equal(projectReply.status(), 200);
  assert.equal((await projectReply.json()).study_snapshot.analyzedCount, research.sourceProfile.analyzedDocuments);
  if (process.env.CAPTURE_V3_RESEARCH === "1") {
    await page.screenshot({ path: `${target}/project-reopened.png` });
  }
  await page.getByRole("button", { name: "生成研究报告" }).click();
  await page.waitForURL(/\/reports\/new/);
  assert.equal(new URL(page.url()).searchParams.get("studyId"), research.studyId);
  assert.equal(new URL(page.url()).searchParams.get("projectId"), projectId, 'report from project keeps its explicit association');
  const reusedScope = page.getByRole('region', { name: '复用的研究快照' });
  await reusedScope.getByText("ChatGPT", { exact: true }).waitFor();
  assert.match(await reusedScope.innerText(), /X · [\d,]+ 条有效样本/);
  const limited = research.platformStudies.every(({ study }: { study: { sourceProfile: { analyzedDocuments: number } } }) => study.sourceProfile.analyzedDocuments < 20);
  await page.getByRole('button',{name:/标准报告 · 设置统计章节/}).click();
  assert.equal(await page.getByLabel('报告详略').inputValue(), limited ? 'compact' : 'full');
  await page.getByRole('button', { name: '修改报告设置' }).click();
  assert.equal(await page.getByRole('textbox', { name: '研究关键词' }).isEditable(), false);
  assert.equal(await page.getByLabel('开始日期（UTC）').count(), 0);
  await page.getByRole('button', { name: '确认报告目录' }).click();
  if (await page.getByRole('checkbox', { name: /使用 AI 撰写解读/ }).isVisible()) {
    await page.getByRole('checkbox', { name: /使用 AI 撰写解读/ }).uncheck();
  }
  const createFromStudy = page.waitForRequest(req => req.url().endsWith('/reports/runs') && req.method() === 'POST');
  await page.getByRole("button", { name: "开始研究并生成报告" }).click();
  const submitted = (await createFromStudy).postDataJSON();
  assert.equal(submitted.detailLevel, limited ? 'compact' : 'full');
  assert.equal(submitted.reuseStudyId, research.studyId);
  assert.equal(submitted.skipLlm, true);
  await page.getByRole("button", { name: "立即查看报告" }).click();
  await page.waitForURL(/\/reports\/[0-9a-f-]+$/);
  const reportId = new URL(page.url()).pathname.split("/").at(-1);
  const reportReply = await page.request.get(`${origin}/api/v1/reports/${reportId}`);
  assert.equal(reportReply.status(), 200);
  const report = (await reportReply.json()).report;
  assert.equal(report.mode, "pure_data");
  assert.deepEqual(report.scopes.map((scope: { analyzedCount: number }) => scope.analyzedCount),
    research.platformStudies.map(({ study }: { study: { sourceProfile: { analyzedDocuments: number } } }) => study.sourceProfile.analyzedDocuments));
  assert.equal(new Set(report.sections.map((section: { moduleId: string }) => section.moduleId)).size, report.sections.length);
  assert.ok(report.scopes.every((scope: { sourceLabel: string; rootStudyId?: string }) =>
    report.subtitle.includes(scope.sourceLabel) && scope.rootStudyId === research.studyId));
  await page.getByText("ChatGPT", { exact: false }).first().waitFor();
  if (process.env.CAPTURE_V3_RESEARCH === "1") await page.screenshot({ path: `${target}/pure-data-report.png` });
  const pointSection = report.sections.find((s: { charts: { kind: string; pointEvidence?: unknown[] }[] }) =>
    s.charts.some(chart => chart.kind !== "table" && chart.pointEvidence?.some(Boolean)));
  assert.ok(pointSection);
  const chapter = page.locator("#report-sec-" + pointSection.id);
  const directory = page.getByRole("navigation", { name: "报告目录" });
  if (!await directory.isVisible()) await page.getByRole("button", {name:"展开目录"}).click();
  await directory.locator('a[href="#report-sec-' + pointSection.id + '"]').click();
  await chapter.getByRole('button',{expanded:true}).first().waitFor();
  assert.equal(new URL(page.url()).hash,"#report-sec-" + pointSection.id);
  await page.reload();
  const pointControls = chapter.locator('details').filter({ has: page.getByText('按数据点查看全部证据', { exact: true }) }).first();
  await pointControls.locator('summary').click();
  const pointResponse = page.waitForResponse((response) => response.url().endsWith('/v1/explore/evidence') && response.request().method() === 'POST');
  await pointControls.getByRole('button').first().click();
  const exactReply = await pointResponse;
  assert.equal(exactReply.status(), 200);
  const requestedPoint = exactReply.request().postDataJSON();
  const expectedPoint = report.sections.flatMap((section: { charts: Array<{ pointEvidence?: Array<{ studyId: string; evidenceId: string; total: number } | null> }> }) => section.charts.flatMap((chart) => chart.pointEvidence ?? []))
    .find((point: { studyId: string; evidenceId: string } | null) => point?.studyId === requestedPoint.studyId && point?.evidenceId === requestedPoint.evidenceId);
  assert.ok(expectedPoint);
  assert.equal((await exactReply.json()).total, expectedPoint.total);
  await page.getByRole('dialog', { name: '证据原文回查' }).waitFor();
  const member = (await exactReply.json()).items[0];
  const sourceCard = page.getByRole('dialog', { name: '证据原文回查' }).locator('article').first();
  assert.ok(!(await sourceCard.innerText()).includes(member.document_id), 'internal identity is hidden in closed source details');
  await sourceCard.getByText('来源详情', { exact: true }).click();
  assert.ok((await sourceCard.innerText()).includes(member.document_id));
  await sourceCard.getByText('来源详情', { exact: true }).click();
  if (process.env.CAPTURE_V3_RESEARCH === '1') await page.screenshot({ path: `${target}/report-exact-point-evidence.png` });
  await page.getByRole('dialog', { name: '证据原文回查' }).getByRole('button', { name: '关闭', exact: true }).click();

  page.once('dialog', (dialog) => dialog.accept());
  const regeneratedReply = page.waitForResponse((response) => response.url().endsWith(`/reports/runs/${report.runId}/action`));
  await page.locator('#report-sec-discussion_trend').getByRole('button', { name: '重新整理本节 · 新报告', exact: true }).click();
  const regenerated = await regeneratedReply; assert.equal(regenerated.status(), 200);
  const childRunId = (await regenerated.json()).run.id; assert.notEqual(childRunId, report.runId);
  await page.waitForURL(new RegExp(`/reports/runs/${childRunId}$`));
  await page.getByRole('button', { name: '立即查看报告', exact: true }).click();
  await page.waitForURL(/\/reports\/[0-9a-f-]+$/);
  const childReport = (await (await page.request.get(`${origin}/api/v1/reports/${new URL(page.url()).pathname.split('/').at(-1)}`)).json()).report;
  assert.equal(childReport.reportVersion, 2); assert.equal(childReport.provenance.parentReportId, reportId);
  assert.deepEqual(childReport.scopes, report.scopes);
  assert.deepEqual((await (await page.request.get(`${origin}/api/v1/reports/${reportId}`)).json()).report, report);
  await page.goto(`${origin}/reports/${reportId}`);

  // Real persisted recovery state; only the retry response is intercepted to avoid any paid model call.
  const recoveryId = crypto.randomUUID();
  await db.pool.query(`INSERT INTO report_run(id,owner_user_id,template,title,scope_hash,plan_json,state,snapshot_json,data_version,step_progress_json,error_code,error_message)
    SELECT $1::uuid,owner_user_id,template,'模型请求结果待确认',($1::uuid)::text,jsonb_set(plan_json,'{skipLlm}','false'),
      'needs_action',snapshot_json,data_version,'{"modelAttempt":{"pending":["scope_overview"]}}',
      'llm_outcome_unconfirmed','请核对用量后确认重试，或交付纯数据结果。' FROM report_run WHERE report_id=$2`, [recoveryId, reportId]);
  await page.goto(`${origin}/reports/runs/${recoveryId}`);
  const retryWriting = page.getByRole('button', { name: '重试文字归纳（不重复分析）' });
  await retryWriting.waitFor();
  assert.equal(await retryWriting.isDisabled(), true);
  assert.equal(await page.getByRole('button', { name: '交付纯数据统计报告' }).isEnabled(), true);
  const recoveryPath = `**/api/v1/reports/runs/${recoveryId}/action`;
  let acknowledged = false;
  await page.route(recoveryPath, async (route) => {
    acknowledged = route.request().postDataJSON().acknowledgeUnknownUsage === true;
    const current = await page.request.get(`${origin}/api/v1/reports/runs/${recoveryId}`);
    await route.fulfill({ json: await current.json() });
  });
  await page.getByRole('checkbox', { name: /上次模型请求可能已计费但结果未确认/ }).check();
  const retryResponse = page.waitForResponse((response) => response.url().endsWith(`/reports/runs/${recoveryId}/action`));
  await retryWriting.click();
  await retryResponse;
  assert.equal(acknowledged, true);
  await page.unroute(recoveryPath);
  await page.getByRole('button', { name: '交付纯数据统计报告' }).click();
  await page.getByRole('button', { name: '立即查看报告' }).waitFor();
  await page.goto(`${origin}/reports/${reportId}`);

  if (captureWorkbench) {
    await page.goto(`${origin}/projects?view=jobs&projectId=${projectId}`);
    const schedulesPanel = page.locator("section").filter({ has: page.getByRole("button", { name: "新建周期计划" }) });
    for (const [kind, label, windowMode] of [
      ["report", "周期报告", "rolling"], ["analysis", "定期分析", "period"], ["collection", "持续采集", "cumulative"],
    ]) {
      await schedulesPanel.getByRole("button", { name: "新建周期计划" }).click();
      await schedulesPanel.getByLabel("计划类型").selectOption(kind);
      await schedulesPanel.getByLabel("窗口方式").selectOption(windowMode);
      if (kind === "collection") {
        await schedulesPanel.getByLabel("采集查询词").fill("ChatGPT");
        await schedulesPanel.getByRole("button", { name: "保存并启用" }).click();
        await schedulesPanel.getByText("请确认周期采集的范围及额度。", { exact: true }).waitFor();
        await schedulesPanel.getByRole("checkbox", { name: "按上述范围和上限使用账号采集额度" }).check();
      } else {
        await schedulesPanel.getByLabel("研究关键词").fill("ChatGPT");
        assert.equal(await schedulesPanel.getByRole("checkbox", { name: "Reddit" }).isChecked(), withArchive);
      }
      const saved = page.waitForResponse((res) => res.url().endsWith("/v1/reports/schedules") && res.request().method() === "POST");
      await schedulesPanel.getByRole("button", { name: "保存并启用" }).click();
      const response = await saved;
      assert.equal(response.status(), 200, await response.text());
      const { schedule } = await response.json();
      assert.equal(schedule.config.kind, kind);
      assert.equal(schedule.config.windowMode, windowMode);
      if (kind !== "collection") assert.deepEqual(schedule.config.platforms, withArchive ? ["web", "reddit", "x"] : ["web", "x"]);
      await schedulesPanel.getByText(`${label}计划已启用。`, { exact: true }).waitFor();
    }
    await schedulesPanel.getByRole("button", { name: "暂停", exact: true }).first().click();
    await schedulesPanel.getByText("已暂停", { exact: true }).waitFor();
    await page.screenshot({ path: `${workbenchEvidence}/project-schedules.png` });
    const deletePlan = schedulesPanel.getByRole("button", { name: /删除周期计划/ }).first();
    page.once("dialog", (dialog) => void dialog.accept());
    await deletePlan.click();
    await schedulesPanel.getByRole("button", { name: /删除周期计划/ }).nth(2).waitFor({ state: "detached" });
  }

  if (sampleJson && captureWorkbench) {
    for (const template of ["industry", "commerce", "social", "custom"]) {
      await page.goto(`${origin}/reports/new?template=${template}`);
      await page.getByRole("textbox", { name: "研究关键词" }).fill("ChatGPT");
      await page.getByText('补充研究目标与分析深度', { exact: true }).click();
      await page.getByRole('button', { name: '自定义', exact: true }).click();
      await page.getByRole("textbox", { name: "研究目的" }).fill("了解产品使用场景");
      if (template !== "industry" && !withArchive) await page.getByRole("checkbox", { name: "Reddit", exact: true }).uncheck();
      await page.getByLabel("开始日期（UTC）").fill(firstDay);
      await page.getByLabel("结束日期（UTC）").fill(lastDay);
      await page.getByRole("button", { name: "自动发现可用资料" }).click();
      await page.getByRole("button", { name: "确认资料方案" }).click();
      if (template !== 'custom') await page.getByText(/调整报告章节与顺序/).click();
      const restore = page.getByRole("button", { name: "恢复推荐章节" });
      await restore.waitFor();
      if (template === "custom") {
        const audience = page.getByRole("checkbox", { name: /^受众社区与互动分布/ });
        await audience.uncheck();
        assert.equal(await audience.isChecked(), false);
        await restore.click();
        assert.equal(await audience.isChecked(), true);
        await page.getByRole("button", { name: "核心关注话题与代表观点上移", exact: true }).click();
        const outline = await page.locator(".rw-outline-item-title").allTextContents();
        assert.ok(outline.indexOf("核心关注话题与代表观点") < outline.indexOf("受众社区与互动分布"));
        await page.screenshot({ path: `${workbenchEvidence}/wizard-custom-sections.png` });
      }
      const issued = page.waitForResponse((res) => res.url().endsWith("/v1/reports/runs") && res.request().method() === "POST");
      await page.getByRole("button", { name: "开始研究并生成报告" }).click();
      const response = await issued;
      assert.equal(response.status(), 200, await response.text());
      const requestedSections = response.request().postDataJSON().sections;
      await page.getByRole("button", { name: "立即查看报告" }).click();
      await page.waitForURL(/\/reports\/[0-9a-f-]+$/);
      const id = new URL(page.url()).pathname.split("/").at(-1);
      const detail = await page.request.get(`${origin}/api/v1/reports/${id}`);
      assert.equal(detail.status(), 200, await detail.text());
      const { report: generated } = await detail.json();
      assert.equal(generated.template, template);
      assert.equal(generated.mode, "pure_data");
      assert.deepEqual(generated.sections.map((section: { moduleId: string }) => section.moduleId), requestedSections);
      if (template === "custom") assert.ok(requestedSections.indexOf("topic_clusters") < requestedSections.indexOf("community_audience"));
      await page.getByRole("heading", { name: /ChatGPT/ }).first().waitFor();
      await page.screenshot({ path: `${workbenchEvidence}/wizard-${template}-report.png` });
      const exported = await page.request.get(`${origin}/api/v1/reports/${id}/export`);
      assert.equal(exported.status(), 200);
      await writeFile(`${workbenchEvidence}/wizard-${template}-report.html`, await exported.body());
    }
  }

  if (sampleJson && process.env.CAPTURE_V3_RESEARCH === "1" && !captureWorkbench) {
    const post = (path: string, data: object) => page.request.post(`${origin}/api/v1${path}`, { headers: { origin }, data });
    const independent = await post("/reports/runs", { idempotencyKey: "v3-browser-industry", template: "industry",
      title: "ChatGPT 资讯简报", topic: "ChatGPT", primarySource: "stories", from: "2026-11-18T00:00:00Z",
      to: "2026-11-29T00:00:00Z", skipLlm: true });
    assert.equal(independent.status(), 200, await independent.text());
    const industryRun = (await independent.json()).run.id;
    let industryReportId: string | undefined;
    for (let i = 0; i < 40; i++) {
      const reply = await page.request.get(`${origin}/api/v1/reports/runs/${industryRun}`);
      const { run } = await reply.json();
      if (run.state === "ready") {
        assert.equal(run.projectId, null);
        industryReportId = run.reportId;
        break;
      }
      assert.ok(!["failed", "canceled", "needs_action"].includes(run.state), JSON.stringify(run));
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(industryReportId);
    const { report: industry } = await (await page.request.get(`${origin}/api/v1/reports/${industryReportId}`)).json();
    assert.ok(industry.scopes[0].analyzedCount > 0);
    assert.equal(industry.scopes[0].sourceKind, "stories");
    await page.goto(`${origin}/reports/${industryReportId}`);
    await page.getByText("ChatGPT 资讯简报", { exact: true }).first().waitFor();
    await page.screenshot({ path: `${target}/industry-brief.png` });
    if (continuation) {
      const scheduleReply = await post("/reports/schedules", { name: "ChatGPT 行业周期简报", template: "industry", cadence: "daily",
        config: { kind: "report", topic: "ChatGPT", primarySource: "stories", skipLlm: true,
          windowMode: "cumulative", windowStart: "2026-11-18T00:00:00Z" } });
      assert.equal(scheduleReply.status(), 200, await scheduleReply.text());
      const { schedule } = await scheduleReply.json();
      const triggered = await post(`/reports/schedules/${schedule.id}/trigger`, {});
      assert.equal(triggered.status(), 200, await triggered.text());
      const { runId: scheduledRunId } = await triggered.json();
      await page.goto(`${origin}/reports/runs/${scheduledRunId}`);
      await page.getByRole("button", { name: "立即查看报告" }).click();
      await page.waitForURL(/\/reports\/[0-9a-f-]+$/);
      assert.ok(!page.url().endsWith(industryReportId));
      const scheduledReply = await page.request.get(`${origin}/api/v1/reports/runs/${scheduledRunId}`);
      const { run: scheduledRun } = await scheduledReply.json();
      assert.equal(scheduledRun.projectId, null);
      assert.equal(scheduledRun.stepProgress.collectionJobId, undefined);
      await page.screenshot({ path: `${target}/scheduled-industry-report.png` });
      const examples = [["commerce", reportId], ["industry", industryReportId]];
      for (const template of ["social", "custom"] as const) {
        const chosen = template === "custom" ? ["topic_clusters", "discussion_trend"] : undefined;
        const created = await post("/reports/runs", { idempotencyKey: `v3-browser-${template}`, template, title: `ChatGPT ${template}`,
          topic: "ChatGPT", primarySource: "explore_study", reuseStudyId: research.studyId, sections: chosen, skipLlm: true });
        assert.equal(created.status(), 200, await created.text());
        const run = (await created.json()).run;
        await page.goto(`${origin}/reports/runs/${run.id}`);
        await page.getByRole("button", { name: "立即查看报告" }).click();
        await page.waitForURL(/\/reports\/[0-9a-f-]+$/);
        const id = new URL(page.url()).pathname.split("/").at(-1);
        assert.ok(id);
        const { report: generated } = await (await page.request.get(`${origin}/api/v1/reports/${id}`)).json();
        assert.equal(generated.template, template);
        if (chosen) assert.deepEqual(generated.sections.map(({ id: sectionId }: { id: string }) => sectionId).filter((sectionId: string) => chosen.includes(sectionId)), chosen);
        await page.getByText(`ChatGPT ${template}`, { exact: true }).first().waitFor();
        await page.screenshot({ path: `${target}/${template}-report.png` });
        examples.push([template, id]);
      }
      for (const [template, id] of examples) {
        const exported = await page.request.get(`${origin}/api/v1/reports/${id}/export`);
        assert.equal(exported.status(), 200);
        await writeFile(`${target}/${template}-sample.html`, await exported.body());
      }
    }
    const projectReply = await post("/projects", { name: "Validation sample", datasetMode: "source_filter",
      sourceIds: [sampleSources.get("x")], visibility: "private" });
    assert.equal(projectReply.status(), 200, await projectReply.text());
    const legacyPath = `/projects/${(await projectReply.json()).id}/research`;
    const scope = { platforms: ["x"], timeBasis: "published" };
    const startL1 = performance.now();
    const l1Reply = await post(`${legacyPath}/l1`, scope);
    assert.equal(l1Reply.status(), 200, await l1Reply.text());
    const l1Ms = Math.round(performance.now() - startL1);
    const l1 = await l1Reply.json();
    const startL2 = performance.now();
    const l2Reply = await post(`${legacyPath}/l2`, { ...scope, compareMode: "target", topN: 10 });
    assert.equal(l2Reply.status(), 200, await l2Reply.text());
    const l2Ms = Math.round(performance.now() - startL2);
    const l2 = await l2Reply.json();
    const comparison = [];
    for (const taskType of ["sentiment", "topic_modeling"]) {
      const started = performance.now();
      const issued = await post(`${legacyPath}/tasks`, { taskType, scope, config: { sampleLimit: 30, numTopics: 4 } });
      assert.equal(issued.status(), 202, await issued.text());
      const taskId = (await issued.json()).task.id;
      for (let i = 0; i < 80; i++) {
        const fetched = await page.request.get(`${origin}/api/v1${legacyPath}/tasks/${taskId}`);
        assert.equal(fetched.status(), 200);
        const { task } = await fetched.json();
        if (task.status === "succeeded") {
          const { summary } = task;
          comparison.push({ taskType, elapsedMs: Math.round(performance.now() - started), algorithmVersion: task.algorithmVersion,
            sampleCount: summary.sampleCount, counts: summary.counts, classifiedCount: summary.classifiedCount,
            unclassifiedCount: summary.unclassifiedCount, numTopics: summary.numTopics, unassignedCount: summary.unassignedCount });
          break;
        }
        assert.ok(["running", "queued"].includes(task.status), task.errorMessage ?? task.status);
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
    }
    assert.equal(comparison.length, 2);
    const xStudy = research.platformStudies[1].study;
    const comparisonName = continuation ? "x-same-sample-comparison-continuation.json" : "x-same-sample-comparison.json";
    await writeFile(`output/deliverables/SIFTLINE_V3_阶段一/${comparisonName}`, JSON.stringify({
      inputCount: samples.filter((sample) => sample.platform === "x").length,
      industry: { sampleCount: industry.scopes[0].analyzedCount, engine: industry.scopes[0].engineLabel,
        range: industry.scopes[0].range },
      l1: { elapsedMs: l1Ms, dataVersion: l1.dataVersion, scale: l1.analyses.scale.data },
      l2: { elapsedMs: l2Ms, sampledCount: l2.sampledCount, totalInScope: l2.totalInScope },
      l3: comparison,
      explore: { engine: xStudy.sourceProfile.engine, elapsedMs: xStudy.elapsedMs,
        rawDocuments: xStudy.sourceProfile.rawDocuments, analyzedDocuments: xStudy.sourceProfile.analyzedDocuments,
        panels: xStudy.panels.map((panel: { panel_id: string; metrics: { metric_id: string; state: string }[] }) =>
          ({ id: panel.panel_id, metrics: panel.metrics.map(({ metric_id, state }) => ({ id: metric_id, state })) })) },
    }, null, 2), "utf8");
  }
  // Stop background session refreshes before the temporary database is closed.
  await context.close();
});

test("browser: source operations by domain, scheduling, paid block and role boundaries", async (t) => {
  const db = await testDatabase();
  t.after(db.close);
  const password = "fixture-password-123";
  await bootstrapOwner(db.pool, password, "owner@localhost");
  await db.pool.query(`UPDATE source_provider_budget SET enabled=true, daily_requests=25, monthly_requests=100,
    daily_resources=500, monthly_resources=2000 WHERE provider='feed'`);
  await db.pool.query(`
    WITH staff AS (
      INSERT INTO app_user(id,email,role,status)
      VALUES (gen_random_uuid(),'ops@example.test','admin','active'),
             (gen_random_uuid(),'reader@example.test','viewer','active')
      RETURNING id
    )
    INSERT INTO app_user_password(user_id,password_hash,password_algo)
    SELECT staff.id,p.password_hash,p.password_algo FROM staff
    CROSS JOIN app_user_password p JOIN app_user u ON u.id=p.user_id AND u.email='owner@localhost'
  `);
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const createApp: typeof buildApp = process.env.TEST_COMPILED === "true"
    ? require("../../dist/apps/api/src/app.js").buildApp
    : buildApp;
  const feed = webSource("feed", { SOURCE_NETWORK_ENABLED: "true" }, async () => ({
    status: 200,
    body: '<rss version="2.0"><channel><title>Test feed</title><item><title>Source operations article</title>' +
      '<link>https://example.test/story</link><description>Source operations browser fixture.</description></item></channel></rss>',
  }));
  const reddit = new KaixContentConnector({ networkEnabled: true, apiToken: "browser-fixture" });
  const app = await createApp({
    pool: db.pool, providers: [feed, reddit], origin,
    credentialVault: createCredentialVault(db.pool, "synthetic-secret-".repeat(3), { SOURCE_NETWORK_ENABLED: "true" }),
    sessionSecret: "synthetic-secret-".repeat(3), secureCookies: false, rateLimitMax: 350,
  });
  const address = await app.listen({ host: "127.0.0.1", port: 0 });
  t.after(() => app.close());
  await launchVite(t, address, port, origin);
  const browser = await chromium.launch({ executablePath: resolveChromiumPath(), args: ["--no-sandbox"] });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const post = (path: string, data: object) => page.request.post(origin + "/api/v1" + path, { data, headers: { origin } });
  const login = async (email: string) => {
    const response = await post("/auth/login", { email, password });
    assert.ok(response.ok(), `Login for fixture ${email} returned ${response.status()}`);
  };
  const capture = async (name: string) => {
    if (process.env.CAPTURE_SOURCE_OPS !== "1") return;
    await mkdir("output/validation/source-operations", { recursive: true });
    await page.screenshot({ path: `output/validation/source-operations/${name}.png`, fullPage: true });
  };
  const wizard = page.getByRole("dialog", { name: "新建采集来源" });
  const next = wizard.getByRole("button", { name: "下一步" });
  const create = wizard.getByRole("button", { name: "创建来源" });
  const researchPath = "/sources?tab=sources&domain=research";
  const feedPath = "/sources?tab=sources&domain=feed";

  await login("owner@localhost");
  await page.goto(origin + researchPath);
  await page.getByText("研究目标目录").waitFor();
  await page.getByText("没有符合筛选条件的来源。").waitFor();
  await capture("research-empty-1440");
  assert.equal(await page.getByLabel("设置 / 轮换密钥（只写）").count(), 0);
  await page.getByRole("button", { name: "添加研究目标" }).click();
  assert.equal(await wizard.getByLabel("平台", { exact: true }).inputValue(), "reddit");
  assert.equal(await wizard.getByLabel("目标类型").inputValue(), "community");
  await next.click();
  await wizard.getByRole("heading", { name: "采集目标" }).waitFor();
  await wizard.getByLabel("Reddit 版块", { exact: true }).fill("LocalLLaMA");
  await wizard.getByLabel(/来源名称/).fill("Research operations target");
  await next.click();
  await wizard.getByRole("heading", { name: "渠道与分类" }).waitFor();
  await next.click();
  await wizard.getByRole("heading", { name: "调度与保存" }).waitFor();
  await create.click();
  await wizard.waitFor({ state: "hidden" });
  const researchId = new URL(page.url()).searchParams.get("sourceId");
  assert.ok(researchId);
  assert.equal(new URL(page.url()).searchParams.get("domain"), "research");
  await page.getByRole("heading", { name: "使用此来源的研究项目" }).waitFor();
  await page.reload();
  await page.getByRole("heading", { name: "使用此来源的研究项目" }).waitFor();
  await page.getByRole("button", { name: "编辑来源" }).click();
  const sourceEdit = page.getByRole("dialog", { name: "编辑来源" });
  await sourceEdit.waitFor();
  await capture("research-editor-1440");
  await sourceEdit.getByRole("button", { name: "取消" }).click();

  for (const width of [1280, 768, 390, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await capture(`research-normal-${width}`);
  }
  await db.pool.query(
    `UPDATE collection_source SET automatic_collection_blocked=true,
      health=jsonb_build_object('lastStatus','failed','lastError','HTTP 502 fixture','consecutiveFailures',1)
      WHERE id=$1`, [researchId],
  );
  await page.reload();
  await page.getByText("渠道计费结果待核实，已阻断采集。").waitFor();
  assert.equal(await page.getByRole("button", { name: "确认并解除封锁" }).isDisabled(), true);
  assert.equal(await page.getByText("HTTP 502 fixture").first().isVisible(), false);
  await capture("research-blocked-1440");
  const failureInfo = page.getByText("最近一次运行失败 · 查看诊断详情");
  await failureInfo.click();
  await page.getByText("HTTP 502 fixture", { exact: true }).waitFor();
  await page.getByText(/请核对渠道账单，避免重复计费/).waitFor();
  await failureInfo.click();
  await db.pool.query(
    "UPDATE collection_source SET health=jsonb_set(health,'{lastError}',to_jsonb($2::text)) WHERE id=$1",
    [researchId, 'Provider returned HTTP 502 with Authorization: Bearer diagnostic-fixture-value'],
  );
  const diagnosticsResponse = await page.request.get(origin + "/api/v1/sources");
  assert.equal(diagnosticsResponse.status(), 200);
  const diagnostics = (await diagnosticsResponse.json()).sources.find((source: { id: string }) => source.id === researchId);
  assert.match(diagnostics.health.lastError, /HTTP 502/);
  assert.doesNotMatch(diagnostics.health.lastError, /diagnostic-fixture-value/);
  await page.getByText("试运行采集", { exact: true }).click();
  assert.equal(await page.getByRole("button", { name: "提交采集任务" }).isDisabled(), true);

  await page.goto(origin + feedPath);
  await page.getByRole("button", { name: "添加资讯源" }).click();
  assert.equal(await wizard.getByLabel("平台", { exact: true }).inputValue(), "web");
  await wizard.getByLabel("公开 HTTPS 地址", { exact: true }).fill("https://example.test/feed.xml");
  await wizard.getByLabel(/来源名称/).fill("News operations channel");
  await next.click();
  await wizard.getByRole("heading", { name: "解析与分类" }).waitFor();
  await next.click();
  await wizard.getByRole("button", { name: "预览来源" }).click();
  await wizard.getByText("Source operations article", { exact: true }).waitFor();
  await create.click();
  await wizard.waitFor({ state: "hidden" });
  const feedId = new URL(page.url()).searchParams.get("sourceId");
  assert.ok(feedId);
  assert.equal(new URL(page.url()).searchParams.get("domain"), "feed");
  await page.getByText("暂无入库资讯。可先预览订阅或执行一次抓取。").waitFor();
  await page.getByRole("button", { name: "开启定时", exact: true }).click();
  await page.getByRole("button", { name: "暂停定时", exact: true }).waitFor();
  const sources = async () => (await (await page.request.get(origin + "/api/v1/sources")).json()).sources;
  const scheduledFeed = (await sources()).find((source: { id: string }) => source.id === feedId);
  assert.equal(scheduledFeed.schedule.enabled, true);
  assert.ok(scheduledFeed.nextDueAt);
  await scheduleDueSourcesOnce(db.pool, [feed]);
  assert.equal(await workOnce(db.pool, [feed]), true);
  await page.reload();
  await page.getByText("Source operations article", { exact: true }).waitFor();
  await page.getByRole("button", { name: "暂停定时", exact: true }).click();
  await page.getByRole("button", { name: "开启定时", exact: true }).waitFor();
  await scheduleDueSourcesOnce(db.pool, [feed]);
  assert.equal(await workOnce(db.pool, [feed]), false);
  assert.equal((await sources()).find((source: { id: string }) => source.id === feedId).nextDueAt, null);
  for (const width of [1280, 1440, 1920, 768, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await capture(`feed-normal-${width}`);
  }
  await page.getByRole("button", { name: "预览抓取", exact: true }).click();
  await page.getByRole("button", { name: "执行预览抓取" }).click();
  await page.getByRole("dialog").getByText("Source operations article", { exact: true }).waitFor();
  await capture("feed-preview-390");
  await page.keyboard.press("Escape");
  await page.getByText("任务记录", { exact: true }).click();
  await page.getByText("已成功 · 入库 1", { exact: true }).waitFor();
  const push = await post("/sources", {
    platform: "web", primaryProvider: "external_ingest", deliveryMode: "push", contentKind: "article",
    target: { type: "search", query: "partner-news" }, label: "Partner news delivery",
  });
  assert.equal(push.status(), 200, await push.text());
  const pushId = (await push.json()).source.id;
  await page.goto(origin + feedPath + "&sourceId=" + pushId + "&section=plan");
  await page.getByRole("heading", { name: "外部推送" }).waitFor();
  await page.getByRole("heading", { name: "最近入库资讯" }).waitFor();
  assert.equal(await page.getByRole("button", { name: /预览抓取|开启定时|暂停定时/ }).count(), 0);
  await page.getByRole("link", { name: "管理接入密钥" }).waitFor();
  await page.getByRole("heading", { name: "最近入库资讯" }).scrollIntoViewIfNeeded();
  await capture("feed-push-390");
  await page.setViewportSize({ width: 1440, height: 900 });
  await capture("feed-push-1440");
  await page.setViewportSize({ width: 390, height: 844 });


  assert.ok((await post("/auth/logout", {})).ok());
  await login("ops@example.test");
  await page.goto(origin + researchPath);
  await page.getByRole("button", { name: "添加研究目标" }).waitFor();
  await page.getByRole("button", { name: "打开菜单" }).click();
  await page.getByRole("button", { name: "第三方采集密钥", exact: true }).click();
  await page.getByRole("heading", { name: "第三方采集密钥" }).waitFor();
  const readerId = (await db.pool.query("SELECT id FROM app_user WHERE email='reader@example.test'")).rows[0].id;
  const seededOverride = await page.request.put(origin + `/api/v1/quotas/users/${readerId}`, {
    headers: { origin }, data: { maxBatchLimit: null, dailyRequests: null, dailyResources: null, exportEnabled: false },
  });
  assert.equal(seededOverride.status(), 200, await seededOverride.text());
  await page.goto(origin + "/sources?tab=budgets");
  const readerRow = page.getByRole("row").filter({ hasText: "reader@example.test" });
  await readerRow.getByRole("button", { name: "调整", exact: true }).click();
  const batchLimit = page.getByLabel("批量上限（留空继承）", { exact: true });
  const dailyRequests = page.getByLabel("日请求上限（次）", { exact: true });
  const dailyResources = page.getByLabel("日资源上限（单位）", { exact: true });
  const overrideForm = page.locator("form").filter({ has: page.getByRole("button", { name: "保存覆盖", exact: true }) });
  assert.equal(await batchLimit.isDisabled(), false, "null batch limit inherits the plan and remains editable");
  assert.equal(await batchLimit.inputValue(), "");
  assert.equal(await dailyRequests.isDisabled(), true, "null daily limits remain unlimited");
  assert.equal(await dailyResources.isDisabled(), true);
  await batchLimit.fill("12");
  await page.getByLabel("每帖评论上限").fill("0");
  await page.getByLabel("私有项目数量上限").fill("2");
  await page.getByLabel("最大历史回溯天数").fill("3");
  await page.getByLabel("选择采集渠道").selectOption("true");
  await page.getByLabel("CSV / JSON 数据导出").selectOption("false");
  await capture("export-policy-override-390");
  await page.getByRole("button", { name: "保存覆盖" }).press("Enter");
  await overrideForm.waitFor({ state: "hidden" });
  await readerRow.getByText(/单批上限.*12/).waitFor();
  await readerRow.getByRole("button", { name: "调整", exact: true }).click();
  assert.equal(await page.getByLabel("每帖评论上限").inputValue(), "0");
  assert.equal(await page.getByLabel("私有项目数量上限").inputValue(), "2");
  assert.equal(await page.getByLabel("最大历史回溯天数").inputValue(), "3");
  assert.equal(await page.getByLabel("选择采集渠道").inputValue(), "true");
  assert.equal(await page.getByLabel("CSV / JSON 数据导出").inputValue(), "false");
  assert.equal(await batchLimit.inputValue(), "12");
  assert.equal(await dailyRequests.isDisabled(), true);
  assert.equal(await dailyResources.isDisabled(), true);
  const storedOverride = async () => (await db.pool.query("SELECT quota_override FROM app_user WHERE id=$1", [readerId])).rows[0].quota_override;
  assert.deepEqual(await storedOverride(), { maxBatchLimit: 12, dailyRequests: null, dailyResources: null,
    maxCommentsPerPost: 0, maxProjects: 2, maxLookbackDays: 3, allowProviderChoice: true, exportEnabled: false });
  await batchLimit.fill("");
  await overrideForm.getByRole("checkbox", { name: "不限", exact: true }).first().uncheck();
  assert.equal(await dailyRequests.isDisabled(), false);
  await dailyRequests.fill("7");
  await page.getByRole("button", { name: "保存覆盖" }).press("Enter");
  await overrideForm.waitFor({ state: "hidden" });
  await readerRow.getByText(/日请求.*7/).waitFor();
  assert.equal((await storedOverride()).maxBatchLimit, undefined, "blank batch limit restores only this field's plan inheritance");
  assert.equal((await storedOverride()).dailyRequests, 7);
  assert.equal((await storedOverride()).dailyResources, null);
  assert.equal((await storedOverride()).exportEnabled, false);
  await readerRow.getByRole("button", { name: "调整", exact: true }).click();
  await page.getByRole("button", { name: "清除覆盖", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "已恢复继承套餐。" }).waitFor();
  assert.equal(await storedOverride(), null);
  assert.ok((await post("/auth/logout", {})).ok());
  await login("reader@example.test");
  await page.goto(origin + researchPath);
  await page.getByRole("alert").filter({ hasText: "仅所有者和管理员可以管理来源及服务商密钥" }).waitFor();
  await capture("viewer-denied-390");
  assert.equal((await post("/sources/preview", {
    platform: "web", primaryProvider: "feed", deliveryMode: "pull", contentKind: "article",
    target: { type: "feed", url: "https://example.test/feed.xml" }, label: "Forbidden preview",
  })).status(), 403);
  assert.equal((await page.request.get(origin + "/api/v1/sources/credentials")).status(), 403);
  await page.close();
});

test("browser: mixed-target Deep Insight sends only supported per-source hints", async (t) => {
  const db = await testDatabase();
  t.after(db.close);
  const password = "fixture-password-123";
  await bootstrapOwner(db.pool, password, "owner@example.test");
  await db.pool.query(`WITH viewer AS (
    INSERT INTO app_user(id,email,role,status,plan_tier)
    VALUES(gen_random_uuid(),'mixed@example.test','viewer','active','pro') RETURNING id
  ) INSERT INTO app_user_password(user_id,password_hash,password_algo)
    SELECT viewer.id,p.password_hash,p.password_algo FROM viewer
    CROSS JOIN app_user_password p JOIN app_user u ON u.id=p.user_id AND u.email='owner@example.test'`);
  const unexpectedFetch = async () => assert.fail("Intake preview must not fetch from the provider");
  const feedUrl = "https://fixture.example/rss";
  const providers = [
    new KaixContentConnector({ networkEnabled: true, apiToken: "synthetic-browser-fixture" }, unexpectedFetch),
    twitterApis({ SOURCE_NETWORK_ENABLED: "true" }, unexpectedFetch, () => "synthetic-browser-fixture"),
    webSource("feed", { SOURCE_NETWORK_ENABLED: "true", FEED_ALLOWED_URLS: feedUrl }, unexpectedFetch),
  ];
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const app = await buildApp({ pool: db.pool, providers, origin, secureCookies: false,
    sessionSecret: "mixed-intake-fixture-".repeat(3) });
  const address = await app.listen({ host: "127.0.0.1", port: 0 });
  t.after(() => app.close());
  await launchVite(t, address, port, origin);
  const browser = await chromium.launch({ executablePath: resolveChromiumPath(), args: ["--no-sandbox"] });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const post = (path: string, data: object) => page.request.post(origin + "/api/v1" + path, { data, headers: { origin } });
  assert.ok((await post("/auth/login", { email: "owner@example.test", password })).ok());
  const ids = [];
  for (const source of [
    { platform: "reddit", primaryProvider: "kaix", contentKind: "post", label: "Reddit fixture", target: { type: "search", query: "fixture" } },
    { platform: "x", primaryProvider: "twitterapis", contentKind: "post", label: "X fixture", target: { type: "search", query: "fixture" } },
    { platform: "web", primaryProvider: "feed", contentKind: "article", label: "Web fixture", target: { type: "feed", url: feedUrl } },
  ]) {
    const response = await post("/sources", { ...source, deliveryMode: "pull" });
    assert.ok(response.ok(), await response.text());
    ids.push((await response.json()).source.id as string);
  }
  // Web normally lives in Feed. Expose it to the research picker in this fixture
  // to exercise the unsupported-sort API policy with a real Web provider.
  await db.pool.query("UPDATE collection_source SET usage_domain='research' WHERE id=$1", [ids[2]]);
  await db.pool.query(`UPDATE source_provider_budget SET enabled=true,daily_requests=100,monthly_requests=100,
    daily_resources=20000,monthly_resources=20000 WHERE provider IN ('kaix','twitterapis','feed')`);
  await db.pool.query(`UPDATE plan_collection_policy SET manual_collect_enabled=true,allowed_providers='{kaix,twitterapis,feed}',
    allowed_source_ids=$1,max_lookback_days=90,max_batch_limit=500,daily_requests=10,daily_resources=10000 WHERE plan_tier='pro'`, [ids]);
  assert.ok((await post("/auth/logout", {})).ok());
  assert.ok((await post("/auth/login", { email: "mixed@example.test", password })).ok());
  const project = await post("/projects", { name: "Mixed hints", datasetMode: "batch", visibility: "private", sourceIds: [], filter: {} });
  assert.ok(project.ok(), await project.text());
  const { id } = await project.json();
  for (const [index, label, expected] of [[1, "X fixture", { sort: "top" }], [2, "Web fixture", undefined]] as const) {
    await page.goto(origin + `/projects?view=collect&projectId=${id}`);
    // Put the non-Reddit source first to catch accidental dependence on the primary target policy.
    await page.getByRole("checkbox", { name: new RegExp(label) }).check();
    await page.getByRole("checkbox", { name: /Reddit fixture/ }).check();
    await page.getByRole("button", { name: /继续设置采集范围/ }).click();
    await page.getByRole("button", { name: /深度洞察/ }).click();
    const waitForScope = (sourceId: string): Promise<BrowserResponse> => page.waitForResponse(response => {
      if (!response.url().endsWith("/research/collection-plans/preview")) return false;
      const body = response.request().postDataJSON();
      return body.sourceId === sourceId && Date.parse(body.to) - Date.parse(body.from) === 30 * 86400000;
    });
    const results: Promise<[BrowserResponse, BrowserResponse]> = Promise.all([waitForScope(ids[0]), waitForScope(ids[index])]);
    await page.getByRole("button", { name: "下一步：核对预计消耗" }).click();
    const [reddit, other] = await results;
    assert.deepEqual(reddit.request().postDataJSON().queryHints, { sort: "top", timeRange: "month" });
    assert.deepEqual(other.request().postDataJSON().queryHints, expected);
    for (const response of [reddit, other]) assert.equal((await response.json()).executable, true, await response.text());
    await page.getByRole("button", { name: "确认开始采集" }).waitFor();
  }
});

test("browser: project switching and guided intake with real project and role boundaries", async (t) => {
  const db = await testDatabase();
  t.after(db.close);
  const password = "fixture-password-123";
  await bootstrapOwner(db.pool, password, "owner@localhost");
  await db.pool.query(`
    WITH accounts AS (
      INSERT INTO app_user(id,email,role,status,plan_tier)
      VALUES (gen_random_uuid(),'admin@example.test','admin','active','free'),
             (gen_random_uuid(),'free@example.test','viewer','active','free'),
             (gen_random_uuid(),'pro@example.test','viewer','active','pro')
      RETURNING id
    )
    INSERT INTO app_user_password(user_id,password_hash,password_algo)
    SELECT accounts.id,p.password_hash,p.password_algo FROM accounts
    CROSS JOIN app_user_password p JOIN app_user u ON u.id=p.user_id AND u.email='owner@localhost'
  `);
  await db.pool.query(`UPDATE plan_collection_policy SET manual_collect_enabled=true, allowed_providers='{twitterapis}',
    daily_requests=5,daily_resources=100,max_batch_limit=25,max_comments_per_post=8 WHERE plan_tier='pro'`);
  await db.pool.query(`UPDATE source_provider_budget SET enabled=true,daily_requests=25,monthly_requests=100,
    daily_resources=500,monthly_resources=2000 WHERE provider='twitterapis'`);
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const createApp: typeof buildApp = process.env.TEST_COMPILED === "true"
    ? require("../../dist/apps/api/src/app.js").buildApp : buildApp;
  let upstreamCalls = 0;
  let rejectUpstream = false;
  const x = twitterApis({ SOURCE_NETWORK_ENABLED: "true" }, async () => {
    upstreamCalls++;
    if (rejectUpstream) return Response.json({ error: "fixture provider failure" }, { status: 400 });
    return Response.json({ tweets: [{
      id: "1234560010", created_at: new Date(Date.now() - 3_600_000).toISOString(),
      text: "Evidence from guided research intake", author: { username: "example" },
    }] });
  }, () => "synthetic-browser-fixture");
  const app = await createApp({
    pool: db.pool, providers: [x], origin, secureCookies: false,
    sessionSecret: "synthetic-intake-fixture-".repeat(3), rateLimitMax: 400,
  });
  const address = await app.listen({ host: "127.0.0.1", port: 0 });
  t.after(() => app.close());
  await launchVite(t, address, port, origin);
  const browser = await chromium.launch({ executablePath: resolveChromiumPath(), args: ["--no-sandbox"] });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const post = (path: string, data: object, key?: string) => page.request.post(origin + "/api/v1" + path, {
    data, headers: { origin, ...(key ? { "idempotency-key": key } : {}) },
  });
  const login = async (email: string) => assert.equal((await post("/auth/login", { email, password })).status(), 200);
  const logout = async () => assert.ok((await post("/auth/logout", {})).ok());
  const project = async (name: string, description = "", visibility: "private" | "shared" = "private") => {
    const response = await post("/projects", { name, description, datasetMode: "batch", visibility, sourceIds: [], filter: {} });
    assert.equal(response.status(), 200, await response.text());
    return (await response.json()).id as string;
  };
  const intakePath = (id: string) => `/projects?view=collect&projectId=${id}`;
  const capture = async (name: string) => {
    if (process.env.CAPTURE_PROJECT_INTAKE !== "1") return;
    await mkdir("output/validation/project-intake", { recursive: true });
    await page.screenshot({ path: `output/validation/project-intake/${name}.png`, fullPage: true });
  };
  const renderingErrors: string[] = [];
  page.on('pageerror', error => renderingErrors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && message.text().includes('same key')) renderingErrors.push(message.text());
  });
  const selectProject = page.getByRole("button", { name: /^切换项目 ·/ });
  const switcher = page.getByRole("dialog", { name: "切换研究项目" });
  const search = switcher.getByRole("searchbox");
  const targetSubmit = page.getByRole("button", { name: "检查目标并设置范围" });
  const preflight = page.getByRole("button", { name: "下一步：核对预计消耗" });
  const confirm = page.getByRole("button", { name: "确认开始采集" });
  const chooseX = async (account = "@example") => {
    await page.getByRole("radiogroup", { name: "选择采集平台" }).getByRole("radio", { name: /X \(Twitter\)/ }).click();
    await page.getByRole("radiogroup", { name: "选择目标类型" }).getByRole("radio", { name: /指定账号/ }).click();
    await page.getByLabel(/目标内容/).fill(account);
    await targetSubmit.click();
    await page.getByRole("heading", { name: "2. 设置本次采集范围与过滤条件" }).waitFor();
  };

  await login("owner@localhost");
  const sharedId = await project("系统共享研究", "", "shared");
  const sourceResponse = await post("/sources", {
    platform: "x", primaryProvider: "twitterapis", deliveryMode: "pull", contentKind: "post",
    label: "Registered X source", target: { type: "account", account: "example" },
  });
  assert.equal(sourceResponse.status(), 200, await sourceResponse.text());
  const sourceId = (await sourceResponse.json()).source.id as string;
  await db.pool.query("UPDATE source_provider_budget SET enabled=false WHERE provider='twitterapis'");
  await page.goto(origin + intakePath(sharedId));
  await page.getByRole("heading", { name: "1. 定义要新采集的研究目标" }).waitFor();
  await capture("owner-target-1440");
  await page.getByRole("radiogroup", { name: "选择采集平台" }).getByRole("radio", { name: /X \(Twitter\)/ }).click();
  await page.getByRole("radiogroup", { name: "选择目标类型" }).getByRole("radio", { name: /指定账号/ }).click();
  await page.getByLabel(/目标内容/).fill("@example");
  await targetSubmit.click();
  await page.getByText("该采集服务暂无可用预算。", { exact: true }).waitFor();
  assert.equal(await page.getByRole("link", { name: "检查渠道预算" }).getAttribute("href"), "/sources?tab=budgets");
  assert.equal(await confirm.count(), 0);
  await db.pool.query("UPDATE source_provider_budget SET enabled=true WHERE provider='twitterapis'");
  await page.getByRole("button", { name: "返回修改研究目标" }).click();
  await chooseX("@newtarget");
  await page.getByRole("button", { name: "返回修改目标" }).click();
  await page.getByRole("radiogroup", { name: "选择采集平台" }).getByRole("radio", { name: /Reddit/ }).click();
  await page.getByRole("radiogroup", { name: "选择目标类型" }).getByRole("radio", { name: /社区版块/ }).click();
  await page.getByLabel(/目标内容/).fill("r/NotRegistered");
  await targetSubmit.click();
  await page.getByRole("link", { name: "前往运维注册来源" }).click();
  const sourceWizard = page.getByRole("dialog", { name: "新建采集来源" });
  assert.equal(await sourceWizard.getByLabel("平台").inputValue(), "reddit");
  await sourceWizard.getByRole("button", { name: "取消" }).click();
  await page.getByLabel("目标内容").waitFor();
  assert.equal(await page.getByLabel("目标内容").inputValue(), "r/NotRegistered");

  await logout();
  await login("pro@example.test");
  // Stage 2 (T02): Viewer isolation on /sources and /admin/queue + redirects
  await page.goto(origin + "/sources?tab=budgets");
  await page.waitForURL("**/settings?tab=quota");
  await page.getByText(/私有项目上限/).waitFor();
  await page.goto(origin + "/sources?tab=jobs");
  await page.waitForURL("**/projects?view=my-jobs");
  await page.getByRole("heading", { name: "任务记录", exact: true }).waitFor();
  await page.getByRole("tab", { name: /数据采集/ }).click();
  await page.getByText("暂无数据采集任务记录。").waitFor();
  await page.goto(origin + "/sources");
  await page.getByRole("heading", { name: "需要管理员权限（403）" }).waitFor();
  const firstId = await project("私人研究一");
  const secondId = await project("私人研究二", "用于验证说明搜索");
  await page.goto(origin + "/projects?view=list&projectId=" + firstId);
  const targetStudy = page.getByRole("listitem").filter({ has: page.getByRole("button", { name: "私人研究二", exact: true }) });
  await targetStudy.getByRole("button", { name: "更多操作" }).click();
  await page.getByRole("menuitem", { name: "编辑研究设置" }).click();
  const editor = page.getByRole("dialog");
  assert.equal(await editor.getByLabel(/项目名称/).inputValue(), "私人研究二");
  await editor.getByLabel(/研究主题与目标说明/).fill("用于验证说明搜索 · 已修改");
  const edited = page.waitForResponse(response => response.url().includes("/api/v1/projects/") &&
    ["PUT", "PATCH"].includes(response.request().method()));
  await editor.getByRole("button", { name: "保存修改" }).click();
  const saved = await edited;
  assert.equal(new URL(saved.url()).pathname, "/api/v1/projects/" + secondId);
  assert.equal(saved.status(), 200);
  const records = (await (await page.request.get(origin + "/api/v1/projects")).json()).projects;
  assert.equal(records.find((p: { id: string }) => p.id === firstId).name, "私人研究一");
  assert.equal(records.find((p: { id: string }) => p.id === secondId).description, "用于验证说明搜索 · 已修改");
  await editor.waitFor({ state: "hidden" });
  await targetStudy.getByRole("button", { name: "更多操作" }).click();
  await page.getByRole("menuitem", { name: "编辑研究设置" }).click();
  await editor.getByLabel(/研究主题与目标说明/).fill("尚未保存的修改");
  const competing = await page.request.patch(saved.url(), {
    headers: { origin }, data: { ...saved.request().postDataJSON(), revision: (await saved.json()).revision, description: "另一窗口的验证说明搜索" },
  });
  assert.equal(competing.status(), 200);
  await editor.getByRole("button", { name: "保存修改" }).click();
  await editor.getByRole("alert").getByText(/此研究已被修改/).waitFor();
  assert.equal(await editor.getByLabel(/研究主题与目标说明/).inputValue(), "尚未保存的修改");
  assert.ok(await editor.getByRole("button", { name: "保存修改" }).isDisabled());
  await editor.getByRole("button", { name: "放弃本次输入并载入最新设置" }).click();
  await editor.getByRole("alert").waitFor({ state: "hidden" });
  assert.equal(await editor.getByLabel(/研究主题与目标说明/).inputValue(), "另一窗口的验证说明搜索");
  await page.keyboard.press("Escape");
  await editor.waitFor({ state: "hidden" });
  await page.goto(origin + intakePath(firstId));
  await page.getByRole("heading", { name: "1. 定义要新采集的研究目标" }).waitFor();
  const redditCard = page.getByRole("radiogroup", { name: "选择采集平台" }).getByRole("radio", { name: /Reddit/ });
  await redditCard.getByText("策略未开放").waitFor();
  assert.equal(await redditCard.isDisabled(), true);
  assert.equal(await targetSubmit.isDisabled(), true);
  assert.equal(await page.getByLabel("本次条数上限").count(), 0);
  assert.equal(await confirm.count(), 0);
  await capture("pro-unregistered-1440");
  await selectProject.click();
  await page.waitForFunction(() => document.activeElement?.getAttribute("role") === "searchbox");
  await switcher.getByRole("region", { name: "我的研究" }).waitFor();
  await switcher.getByRole("region", { name: "系统共享" }).waitFor();
  await capture("switcher-1440");
  for (let i = 0; i < 24; i++) {
    await page.keyboard.press(i >= 12 ? "Shift+Tab" : "Tab");
    await page.waitForFunction(() => document.querySelector(".project-switcher")?.contains(document.activeElement));
  }
  await search.fill("验证说明搜索");
  await page.keyboard.press("Escape");
  await switcher.waitFor({ state: "hidden" });
  assert.equal(await selectProject.evaluate(button => button === document.activeElement), true);
  await selectProject.click();
  await search.fill("验证说明搜索");
  await switcher.getByRole("button", { name: /私人研究二/ }).click();
  await page.waitForURL("**" + intakePath(secondId));
  await page.getByRole("heading", { name: "为项目自主采集新数据" }).waitFor();
  assert.equal(await page.getByText("暂时无法采集这个目标。", { exact: true }).count(), 0);
  await selectProject.click();
  await switcher.getByRole("group", { name: "筛选项目" }).getByRole("button", { name: "系统共享" }).click();
  assert.equal(await switcher.getByRole("region", { name: "我的研究" }).count(), 0);
  await switcher.getByRole("button", { name: /系统共享研究.*只读/ }).click();
  await page.waitForURL(`**/projects?view=overview&projectId=${sharedId}`);
  await page.goBack();
  await page.waitForURL("**" + intakePath(secondId));
  await page.goForward();
  await page.waitForURL(`**/projects?view=overview&projectId=${sharedId}`);
  await page.reload();
  await selectProject.filter({ hasText: "系统共享研究" }).waitFor();
  await page.getByRole("button", { name: "复制到我的私有项目" }).waitFor();
  await page.getByRole("button", { name: "数据看板与导出" }).click();
  await page.getByRole("button", { name: "按筛选导出 (CSV)" }).waitFor();
  await page.getByText(/自适应展示状态：/).first().waitFor();
  await page.getByRole("button", { name: /其他分析/ }).first().waitFor();
  assert.equal(await page.locator(".kpi-strip canvas").count(), 0);
  await capture("empty-project-analysis-1440");
  await page.setViewportSize({ width: 1280, height: 900 });
  await selectProject.click();
  await capture("switcher-1280");
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "打开菜单" }).click();
  await page.getByRole("complementary", { name: "二级导航" }).getByText("任务记录", { exact: true }).first().waitFor();
  await page.keyboard.press("Escape");
  await selectProject.click();
  assert.equal(await switcher.evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth), true);
  await capture("switcher-390");
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.goto(origin + intakePath(firstId));
  await chooseX();
  await capture("intake-scope-1440");
  assert.equal(await page.getByLabel("同时采集评论").count(), 0);
  await preflight.click();
  await page.getByRole("heading", { name: "3. 核对采集内容与预计额度消耗" }).waitFor();
  assert.equal(await confirm.isDisabled(), true);
  await page.getByRole("checkbox", { name: /我已核对预计用量并确认发起本次采集/ }).check();
  await page.clock.setFixedTime(new Date(Date.now() + 6 * 60_000));
  await confirm.click();
  await page.getByRole("alert").filter({ hasText: "估算已过期" }).waitFor();
  assert.equal(upstreamCalls, 0);
  await page.clock.setFixedTime(new Date());
  await preflight.click();
  await page.getByRole("heading", { name: "3. 核对采集内容与预计额度消耗" }).waitFor();
  await page.getByRole("button", { name: "返回修改范围" }).click();
  await page.getByLabel("本次条数上限").fill("10");
  assert.equal(await confirm.count(), 0);
  await preflight.click();
  await page.getByRole("heading", { name: "3. 核对采集内容与预计额度消耗" }).waitFor();
  await capture("pro-preflight-1440");
  for (const width of [1280, 768, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await capture(`pro-preflight-${width}`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  const confirmQuota = page.getByRole("checkbox", { name: /我已核对预计用量并确认发起本次采集/ });
  await confirmQuota.check();
  await db.pool.query("UPDATE source_provider_budget SET enabled=false WHERE provider='twitterapis'");
  await confirm.click();
  await page.getByRole("alert").filter({ hasText: "采集配置或服务预算可能已变化" }).waitFor();
  assert.equal(upstreamCalls, 0);
  await db.pool.query("UPDATE source_provider_budget SET enabled=true WHERE provider='twitterapis'");
  await confirm.click();
  await page.waitForURL(/view=jobs.*jobId=/);
  await page.getByText("已排队", { exact: true }).waitFor();
  await capture("intake-queued-1440");
  await page.reload();
  await page.getByText("已排队", { exact: true }).waitFor();
  assert.equal(await workOnce(db.pool, [x], undefined, undefined, { onProjectBatchCommitted: attachBatchToProjectInTx }), true);
  await page.getByText("已成功", { exact: true }).waitFor();
  await capture("intake-completed-1440");
  await page.getByRole("button", { name: "查看批次" }).click();
  await page.waitForURL(/view=batches.*batchId=/);
  await page.locator('tr[aria-current="true"]').getByText("[X] Registered X source", { exact: true }).waitFor();
  const privateBatchId = new URL(page.url()).searchParams.get("batchId");
  await page.goto(origin + intakePath(secondId));
  await page.getByRole("button", { name: "前往数据批次（复用与共享引入）" }).click();
  await page.waitForURL(`**/projects?view=batches&projectId=${secondId}`);
  await capture("intake-reuse-1440");
  await page.getByRole("button", { name: "添加到本项目" }).click();
  await page.getByRole("status").filter({ hasText: `已将批次` }).waitFor();
  await page.getByRole("row").filter({ hasText: "[X] Registered X source" }).first().waitFor();
  assert.ok(privateBatchId);
  assert.equal(upstreamCalls, 1);

  await page.goto(origin + `/projects?view=overview&projectId=${secondId}`);
  await page.getByRole("button", { name: "数据看板与导出" }).click();
  await page.getByText("去重内容总量").waitFor();
  await page.getByLabel("时间范围").selectOption("custom");
  await page.getByLabel("开始日期", { exact: true }).fill("2026-12-05");
  await page.getByLabel("结束日期", { exact: true }).fill("2026-12-04");
  await page.getByText("结束日期不能早于开始日期。").waitFor();
  assert.ok(await page.getByRole("button", { name: "应用到分析" }).isDisabled());
  await page.getByLabel("时间范围").selectOption("7");
  assert.ok(await page.getByRole("button", { name: "导出证据样本（CSV）" }).isDisabled());
  assert.ok(await page.getByRole("button", { name: "查看原文与讨论树" }).isDisabled());
  const appliedL1 = page.waitForResponse(r => r.url().endsWith("/research/l1") && r.ok());
  await page.getByRole("button", { name: "应用到分析" }).click();
  const dashboardScope = (await (await appliedL1).json()).scope;
  assert.equal(Date.parse(dashboardScope.to) - Date.parse(dashboardScope.from), 7 * 86_400_000);
  await page.getByText("热门讨论与代表内容").waitFor();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出证据样本（CSV）" }).click();
  const csv = await readFile(await (await downloadPromise).path(), "utf8");
  assert.match(csv, /Evidence from guided research intake/);
  const exportQuery = page.waitForRequest(req => req.url().includes("/api/v1/content/export?"));
  const filteredDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "按筛选导出 (JSON)" }).click();
  const exportedData = JSON.parse(await readFile(await (await filteredDownload).path(), "utf8"));
  assert.equal(exportedData.items.length, 1);
  const exportParams = new URL((await exportQuery).url()).searchParams;
  assert.equal(exportParams.get('from'), dashboardScope.from);
  assert.equal(exportParams.get('to'), dashboardScope.to);
  assert.deepEqual(exportParams.getAll("batchIds"), [privateBatchId]);

  for (const width of [1440, 1280, 768, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await capture(`project-analysis-${width}`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  await selectProject.click();
  const defaultPanel = await switcher.evaluate(el => getComputedStyle(el).getPropertyValue("--wb-purple").trim());
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "界面皮肤与配色方案" }).click();
  await page.getByRole("button", { name: /冰川青灰 × 锐利钴蓝/ }).click();
  await page.getByRole("checkbox", { name: "工作台同步跟随主辅色调" }).check();
  await page.getByRole("button", { name: "Close palette studio" }).click();
  await selectProject.click();
  assert.notEqual(await switcher.evaluate(el => getComputedStyle(el).getPropertyValue("--wb-purple").trim()), defaultPanel);
  await capture("switcher-theme-1440");
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "查看原文与讨论树" }).click();
  await page.waitForURL(/\/content\?/);
  const drilldown = new URL(page.url()).searchParams;
  assert.equal(drilldown.get("projectId"), secondId);
  assert.equal(drilldown.get('from'), dashboardScope.from);
  assert.equal(drilldown.get('to'), dashboardScope.to);
  assert.deepEqual(drilldown.getAll('batchIds'), [privateBatchId]);
  await page.getByRole("button", {name: "返回内容研究"}).click();
  await page.waitForURL(/legacy=1&layer=l1/);
  await page.getByText("去重内容总量").waitFor();
  assert.equal(await page.getByLabel("时间范围").inputValue(), "7");

  // Keep the page open while the account loses export permission. The button
  // must use the current policy, even when its previous summary allowed CSV.
  await page.goto(origin + `/projects?view=overview&projectId=${secondId}`);
  await page.getByRole("button", { name: "数据看板与导出" }).click();
  const evidenceExport = page.getByRole("button", { name: "导出证据样本（CSV）" });
  await evidenceExport.click({ trial: true });
  let deniedDownloads = 0;
  const countDownload = () => { deniedDownloads++; };
  page.on("download", countDownload);
  await db.pool.query(`UPDATE app_user SET quota_override='{"exportEnabled":false}' WHERE email='pro@example.test'`);
  await evidenceExport.press("Enter");
  await page.getByText("当前账号的导出权限已关闭。", { exact: true }).waitFor();
  assert.equal(await evidenceExport.isDisabled(), true);
  assert.equal(deniedDownloads, 0);
  page.off("download", countDownload);
  await page.setViewportSize({ width: 390, height: 844 });
  await capture("evidence-export-denied-390");
  await page.goto(origin + `/content?projectId=${secondId}`);
  await page.getByText("当前账号的导出权限已关闭。", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "导出检索结果" }).isDisabled(), true);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await capture("stream-export-denied-390");
  await db.pool.query("UPDATE app_user SET quota_override=NULL WHERE email='pro@example.test'");
  await page.setViewportSize({ width: 1440, height: 900 });

  rejectUpstream = true;
  await page.goto(origin + intakePath(firstId));
  await chooseX();
  await preflight.click();
  await page.getByRole("checkbox", { name: /我已核对预计用量并确认发起本次采集/ }).check();
  await confirm.click();
  await page.waitForURL(/view=jobs.*jobId=/);
  assert.equal(await workOnce(db.pool, [x], undefined, undefined, { onProjectBatchCommitted: attachBatchToProjectInTx }), true);
  await page.getByText("失败", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "查看批次" }).count(), 0);
  await capture("intake-failed-1440");
  assert.equal(upstreamCalls, 2);

  const sharedBatchId = (await db.pool.query(`INSERT INTO collection_batch(id,collection_source_id,label,visibility)
    VALUES(gen_random_uuid(),$1,'Reusable shared evidence','shared') RETURNING id`, [sourceId])).rows[0].id;
  await db.pool.query("INSERT INTO monitor_project_batch(project_id,batch_id) VALUES($1,$2)", [sharedId, sharedBatchId]);
  await page.goto(origin + `/projects?view=batches&projectId=${sharedId}`);
  const sharedBatch = page.getByRole("row").filter({ hasText: "Reusable shared evidence" });
  await sharedBatch.getByRole("button", { name: "引入到项目" }).waitFor();
  assert.equal(await sharedBatch.getByRole("button", { name: /禁用|移除/ }).count(), 0);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await capture("readonly-shared-batch-390");
  await sharedBatch.getByLabel("选择要复用到的目标项目").selectOption(firstId);
  await sharedBatch.getByRole("button", { name: "引入到项目" }).press("Enter");
  await page.getByRole("status").filter({ hasText: "已将该批次复用到项目『私人研究一』" }).waitFor();
  await page.goto(origin + `/projects?view=batches&projectId=${firstId}`);
  await page.getByRole("row").filter({ hasText: "Reusable shared evidence" }).getByRole("button", { name: "禁用" }).waitFor();
  assert.equal(upstreamCalls, 2);
  await page.setViewportSize({ width: 1440, height: 900 });

  await logout();
  await login("free@example.test");
  const freeId = await project("Free 私有研究");
  await page.goto(origin + intakePath(freeId));
  await page.getByText("当前账号的运维配额策略未开放自主发起新采集权限。", { exact: false }).waitFor();
  await page.getByRole("button", { name: "前往数据批次引入数据" }).waitFor();
  assert.equal(await targetSubmit.count(), 0);
  assert.equal(await confirm.count(), 0);
  const scope = { from: new Date(Date.now() - 86_400_000).toISOString(), to: new Date().toISOString(), limit: 1, projectId: sharedId };
  assert.equal((await post("/research/collection-plans/preview", { ...scope, sourceId })).status(), 403);
  assert.equal((await post(`/sources/${sourceId}/collect`, scope, "unauthorized-browser-project")).status(), 403);
  await capture("free-blocked-1440");

  await logout();
  await login("admin@example.test");
  await page.goto(origin + intakePath(sharedId));
  await page.getByRole("heading", { name: "1. 定义要新采集的研究目标" }).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await capture("admin-target-390");
  assert.deepEqual(renderingErrors, []);
  await page.close();
});

test("browser: open-access stories, reader drawer, /product, anonymous content/facets, auth gate, workbench & responsive layouts", async (t) => {
  const db = await testDatabase();
  t.after(db.close);
  await bootstrapOwner(db.pool, "fixture-password-123", "owner@localhost");

  // Three independent Web publishers corroborate the same story in the default Info domain.
  const { rows: storySources } = await db.pool.query<{ id: string; platform_id: string; feed_url: string }>(`
    INSERT INTO collection_source(
      id, platform_id, primary_provider, label, target, content_kind,
      delivery_mode, usage_domain, tier, source_group, locale, created_at, updated_at
    )
    SELECT gen_random_uuid(), id, 'feed', label,
           jsonb_build_object('type', 'feed', 'url', 'https://' || publisher || '/rss'),
           'article', 'pull', 'feed', tier, 'ai-firsthand', 'zh', now(), now()
    FROM source CROSS JOIN (
      VALUES ('研发团队', 'T1', 'lab.example'), ('开发者社区', 'T1_5', 'developers.example'),
             ('行业媒体', 'T2', 'industry.example')
    ) fixture(label, tier, publisher)
    WHERE code = 'web'
    RETURNING id, platform_id, target->>'url' AS feed_url
  `);
  const { rows: [socialSource] } = await db.pool.query<{ id: string; platform_id: string }>(`
    INSERT INTO collection_source(id, platform_id, primary_provider, label, target, content_kind, delivery_mode, created_at, updated_at)
    SELECT gen_random_uuid(), id, 'kaix', 'Workbench Social Fixture',
           '{"type":"search","query":"workbench-social"}'::jsonb, 'post', 'pull', now(), now()
    FROM source WHERE code='reddit'
    RETURNING id, platform_id
  `);
  const fetchedAt = new Date(Date.now() - 60_000).toISOString();
  const storyTitle = "研发团队发布多语言检索工具";
  const socialTitle = "工作台社媒样本：社区讨论与反馈";
  await transaction(db.pool, async (client) => {
    for (const [index, source] of storySources.entries()) {
      const url = new URL("/multilingual-search", source.feed_url);
      const story = batchItem(source.id, {
        platform: "web",
        kind: "article",
        externalId: url.href,
        title: storyTitle,
        language: "zh",
        text: "新版工具支持中文短词检索，并公开了用于复现结果的评估样本。",
        url: url.href,
        publishedAt: new Date(Date.now() - [28, 9, 2][index] * 3600_000).toISOString(),
        fetchedAt,
        platformDetails: { platform: "web", publisher: url.hostname, canonicalUrl: url.href, feedUrl: source.feed_url },
        observation: {
          sourceId: source.id, provider: "feed", sourceObservedAt: null, fetchedAt,
          timeBasis: "provider_snapshot", maturity: "unknown", metrics: {}, evidenceKey: "workbench-info-story",
        },
      });
      await commitContentBatch(
        client,
        { id: source.id, platformId: source.platform_id, platform: "web", provider: "feed", contentKinds: ["article"] },
        prepareContentBatch([story]),
        fetchedAt,
      );
    }
    const post = batchItem(socialSource.id, {
      externalId: "t3_workbenchsocial",
      title: socialTitle,
      text: "独立的 Reddit 样本，只应出现在社媒信息流。",
      url: "https://www.reddit.com/r/fixture/comments/workbenchsocial/",
      language: "zh",
      publishedAt: new Date(Date.now() - 3600_000).toISOString(),
      fetchedAt,
    });
    post.observation.fetchedAt = fetchedAt;
    await commitContentBatch(
      client,
      { id: socialSource.id, platformId: socialSource.platform_id, platform: "reddit", provider: "kaix", contentKinds: ["post"] },
      prepareContentBatch([post]),
      fetchedAt,
    );
  });

  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const createApp: typeof buildApp = process.env.TEST_COMPILED === "true"
    ? require("../../dist/apps/api/src/app.js").buildApp
    : buildApp;
  const articleTitle = "Introducing GPT-5.99: Workbench fixture";
  const feedUrl = "https://openai.com/news/workbench-fixture.xml";
  const feed = webSource("feed", { SOURCE_NETWORK_ENABLED: "true" }, async () => ({
    status: 200,
    body: '<rss version="2.0"><channel><title>Workbench fixture</title><item><title>' + articleTitle +
      '</title><link>https://openai.com/index/workbench-fixture</link><description>Official model release evidence for the workbench test.</description></item></channel></rss>',
  }));
  const kaix = new KaixContentConnector({ networkEnabled: true, apiToken: "browser-fixture" });
  const sessionSecret = "synthetic-secret-".repeat(3);
  const sourceEnv = { SOURCE_NETWORK_ENABLED: "true" };
  const fixtureKey = "browser-twitterapis-fixture";
  const tweetText = "Post stored from a TwitterAPIs workbench submission";
  const vault = createCredentialVault(db.pool, sessionSecret, sourceEnv);
  await vault.reload();
  const x = twitterApis(sourceEnv, async (input, init) => {
    assert.equal(new Headers(init?.headers).get("Authorization"), `Bearer ${fixtureKey}`);
    assert.equal(new URL(String(input)).pathname, "/twitter/tweet/advanced_search");
    return Response.json({ tweets: [{ id: "1234567890", created_at: fetchedAt, text: tweetText, author: { username: "example" } }] });
  }, () => vault.getSecret("twitterapis"));
  await db.pool.query("UPDATE source_provider_budget SET enabled=false WHERE provider='twitterapis'");
  const app = await createApp({
    pool: db.pool,
    providers: [feed, webSource("newsnow", { SOURCE_NETWORK_ENABLED: "true" }), kaix, x, new BlueskyAppViewContentConnector({ networkEnabled: false })],
    sessionSecret,
    credentialVault: vault,
    origin,
    secureCookies: false,
    publicRead: true,
    publicRegistration: true,
    rateLimitMax: 500,
  });
  const serverErrors: string[] = [];
  app.addHook("onError", async (_request, _reply, error) => {
    serverErrors.push(error.message);
  });
  const address = await app.listen({ host: "127.0.0.1", port: 0 });
  t.after(() => app.close());
  await launchVite(t, address, port, origin);

  const browser = await chromium.launch({
    executablePath: resolveChromiumPath(),
    headless: true,
    args: ["--no-sandbox"],
  });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: "Asia/Shanghai" });
  const page = await context.newPage();
  const errors: string[] = [];
  const guestUnauthorized: string[] = [];
  let isAuthed = false;
  page.on("response", (res) => {
    if (!isAuthed && res.status() === 401 && res.url().includes("/api/v1/")) {
      guestUnauthorized.push(res.url());
    }
  });
  page.on("pageerror", (error) => errors.push(error.message));

  // 1. Reach the public stories from the product home, without authenticated queries.
  await page.goto(origin);
  assert.equal(await page.title(), "SIFTLINE · 信号研究");
  const publicNav = page.getByLabel("公开导航", { exact: true });
  await publicNav.waitFor();
  assert.deepEqual(
    await publicNav.getByRole("button").allInnerTexts(),
    ["产品介绍", "信息聚焦", "研究分析", "AI 资讯", "文档"],
  );
  await publicNav.getByRole("button", { name: "信息聚焦" }).click();
  await page.waitForURL(origin + "/focus");
  const initialCard = page.getByRole("article").filter({ hasText: storyTitle }).first();
  await initialCard.waitFor();
  assert.deepEqual(guestUnauthorized, []);
  await initialCard.getByRole("img", { name: /来源分布.*T1 1.*T1_5 1.*T2 1/ }).waitFor();
  await initialCard.getByRole("img", { name: /已采样热度/ }).waitFor();

  // 2. Anonymous ReaderDrawer on /focus + bookmark triggers login modal (Escape closes both)
  await initialCard.getByRole("button", { name: storyTitle }).click();
  const readerDrawer = page.getByLabel("内容阅读详情");
  await readerDrawer.getByText("新版工具支持中文短词检索，并公开了用于复现结果的评估样本。").waitFor();
  await readerDrawer.getByRole("button", { name: /登录后收藏/ }).click();
  const authDialog = page.getByRole("dialog", { name: /SIFTLINE/ });
  await authDialog.waitFor();
  await authDialog.getByRole("button", { name: "注册账号" }).click();
  assert.equal(await authDialog.getByText("Invite only").count(), 0);
  await page.keyboard.press("Escape");
  await authDialog.waitFor({ state: "detached" });
  if (await readerDrawer.isVisible()) {
    await page.keyboard.press("Escape");
  }

  // 2b. Channel filter & search box on /focus -> anonymous /content?query=...
  await page.getByLabel("按频道浏览").getByRole("button", { name: /AI 一手与研发/ }).click();
  await initialCard.waitFor();
  await page.getByLabel("检索公开内容").fill("多语言");
  await page.getByRole("button", { name: "立即检索" }).click();
  assert.equal(new URL(page.url()).pathname, "/content");
  assert.equal(new URL(page.url()).searchParams.get("query"), "多语言");
  await page.getByText(storyTitle).first().waitFor();

  await page.goto(origin);
  await publicNav.getByRole("button", { name: "研究分析" }).click();
  await page.waitForURL("**/content");
  await page.getByText(storyTitle).first().waitFor();

  // 3. Public Site pages (/product no duplicate nav, /docs real DB docs center, /ai transition, /guide preserved, 404)
  await page.goto(`${origin}/product`);
  const productNav = page.getByLabel("公开导航", { exact: true });
  await productNav.waitFor();
  assert.equal(await page.locator("header").count(), 1, "Expected single PublicSiteShell header on /product");
  await page.getByRole("heading", { name: "信息聚焦", exact: true }).waitFor();
  await page.getByRole("button", { name: "进入信息聚焦", exact: true }).first().click();
  await page.waitForURL(origin + "/focus");
  await initialCard.waitFor();
  await productNav.getByRole("button", { name: "文档" }).click();
  await page.getByText("功能说明").first().waitFor();
  await productNav.getByRole("button", { name: "AI 资讯" }).click();
  await page.getByRole("heading", { name: "官方可核验 AI 模型发布时间轴与情报中心" }).waitFor();
  await page.getByRole("heading", { name: "厂商 × 时间发布矩阵" }).waitFor();
  await page.getByText("外部授权评测数据源尚未配置").waitFor();
  await page.goto(`${origin}/guide`);
  await page.getByText(/SIFTLINE/).first().waitFor();
  await page.goto(`${origin}/non-existent-route-check`);
  await page.getByText(/404/).waitFor();
  await page.getByRole("button", { name: "返回公开首页" }).click();
  assert.equal(new URL(page.url()).pathname, "/");

  // 4. Legacy URL compatibility (/?view=hot & /?view=digest -> /app/feed?...) + full /app/feed Stories
  await page.goto(`${origin}/?view=hot`);
  await page.waitForURL("**/app/feed?view=hot");
  assert.equal(new URL(page.url()).pathname, "/app/feed");
  assert.equal(new URL(page.url()).searchParams.get("view"), "hot");
  await page.getByRole("article").filter({ hasText: storyTitle }).first().waitFor();
  assert.equal(await page.getByText(socialTitle, { exact: true }).count(), 0);
  const nav = page.getByLabel("工作台导航");
  assert.equal(await nav.getByRole("button",{name:"资讯",exact:true}).getAttribute("aria-current"),"page");
  await page.getByLabel("信息流视图").getByRole("button", { name: "08:00 日报" }).click();
  const digestUrl = new URL(page.url());
  assert.equal(digestUrl.pathname, "/app/feed");
  assert.equal(digestUrl.searchParams.get("view"), "digest");
  await page.getByRole("button", { name: "前一日" }).click();
  assert.ok(page.url().includes("date="));
  await page.goto(`${origin}/?view=digest`);
  await page.waitForURL("**/app/feed?view=digest");

  await page.goto(`${origin}/app/feed?scope=social&view=latest`);
  await page.getByRole("article").filter({ hasText: socialTitle }).waitFor();
  assert.equal(await page.getByText(storyTitle, { exact: true }).count(), 0);

  // 5. Anonymous Content Explorer + Content Facets (/v1/content/facets)
  await page.goto(`${origin}/content`);
  await page.getByText(storyTitle).first().waitFor();
  assert.deepEqual(guestUnauthorized, []);
  const facetsOk = await page.request.get(`${origin}/api/v1/content/facets?from=2025-01-01T00%3A00%3A00Z&to=2025-02-01T00%3A00%3A00Z`);
  assert.equal(facetsOk.status(), 200);
  const facetsOverSpan = await page.request.get(`${origin}/api/v1/content/facets?from=2025-01-01T00%3A00%3A00Z&to=2025-05-01T00%3A00%3A00Z`);
  assert.equal(facetsOverSpan.status(), 422);

  // 6. Protected route gate -> Sign in -> Redirect preserves target path & query
  await page.goto(`${origin}/projects?section=platform`);
  await page.getByText("该模块需要登录后访问").waitFor();
  await page.getByRole("button", { name: "立即登录" }).click();
  await page.getByLabel("工作邮箱").fill("owner@localhost");
  await page.getByLabel("密码", { exact: true }).fill("fixture-password-123");
  isAuthed = true;
  await page.getByRole("button", { name: "登录工作台" }).click();
  await page.getByRole("heading", { name: "全部研究", exact: true }).waitFor();
  await page.getByRole("button", { name: "新建研究项目", exact: true }).waitFor();
  assert.ok(page.url().includes("/projects?section=platform"), `Expected preserved target URL, got ${page.url()}`);

  await page.goto(origin + "/focus");
  await initialCard.getByRole("button", { name: "收藏", exact: true }).click();
  await initialCard.getByRole("button", { name: "已收藏", exact: true }).waitFor();
  await page.reload();
  await initialCard.getByRole("button", { name: "已收藏", exact: true }).waitFor();

  // 7. Open Workbench from PublicSiteShell -> Sources -> Create Push Source & R4 Panel + UI Ingest
  await page.getByRole("button", { name: "打开工作台" }).click();
  await page.locator(".rail").getByRole("button", { name: "运维管理", exact: true }).click();
  const feedNav = nav.getByRole("button", { name: /^资讯信息流源/ });
  await feedNav.click();
  await page.getByRole("button", { name: "添加资讯源" }).click();
  const modal = page.getByRole("dialog", { name: "新建采集来源" });
  await modal.getByLabel("来源名称").fill("官方测试 Feed");
  await modal.getByLabel("公开 HTTPS 地址", { exact: true }).fill(feedUrl);
  await modal.getByRole("button", { name: "下一步" }).click();
  await modal.getByText("可选分类信息", { exact: true }).click();
  await modal.getByLabel("来源分类").fill("ai-firsthand");
  await modal.getByLabel("来源等级").selectOption("T1");
  await modal.getByLabel("语言区域（如 zh-CN）").fill("en-US");
  await modal.getByRole("button", { name: "下一步" }).click();
  await modal.getByLabel("启用自动调度").check();
  await modal.getByRole("button", { name: "预览来源" }).click();
  await modal.getByText(articleTitle).waitFor();
  await modal.getByRole("button", { name: "创建来源" }).click();
  await modal.waitFor({ state: "hidden" });
  const createdFeedResponse = await page.request.get(origin + "/api/v1/sources?sourceGroup=ai-firsthand");
  const createdFeed = createdFeedResponse.ok() && (await createdFeedResponse.json()).sources.find((row: { label: string }) => row.label === "官方测试 Feed");
  assert.ok(createdFeed);
  assert.equal(createdFeed.schedule.enabled, true);
  assert.ok(createdFeed.nextDueAt);
  await page.goto(origin + "/sources?sourceId=" + createdFeed.id);
  await page.getByText("技术诊断", { exact: true }).click();
  await page.locator("dd").getByText("ai-firsthand", { exact: true }).waitFor();
  await page.getByRole("button", { name: "编辑来源" }).click();
  const edit = page.getByRole("dialog", { name: "编辑来源" });
  assert.equal(await edit.getByLabel("来源分类").inputValue(), "ai-firsthand");
  assert.equal(await edit.getByLabel("启用自动调度").isChecked(), true);
  await edit.getByLabel("标签（逗号或空格分隔）").fill("vendor-official");
  await edit.getByRole("button", { name: "保存来源" }).click();
  await page.getByText(/标签 · vendor-official/).waitFor();

  const quotasNav = nav.getByRole("button", { name: "渠道配额与套餐策略", exact: true });
  const sourceNav = nav.getByRole("button", { name: /^研究采集源/ });
  const jobsNav = nav.getByRole("button", { name: "全站采集任务", exact: true });
  await quotasNav.click();
  await page.getByRole("heading", { name: "渠道配额与套餐策略", exact: true }).waitFor();
  assert.equal(await quotasNav.getAttribute("aria-current"), "page");
  await page.getByRole("columnheader", { name: "日请求（次）" }).waitFor();
  await page.getByRole("columnheader", { name: "月资源（单位）" }).waitFor();
  assert.equal(await page.locator(".collection-page").getByRole("button", { name: "采集任务", exact: true }).count(), 0);
  await page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "feed", exact: true }) })
    .getByRole("button", { name: "调整配额" }).click();
  const budget = page.locator(".sr-modal");
  await budget.getByLabel("启用渠道预算").check();
  await budget.getByLabel("日请求上限（次）", { exact: true }).fill("25");
  await budget.getByRole("button", { name: "更新配额" }).click();
  await budget.waitFor({ state: "hidden" });
  await feedNav.click();
  await page.getByRole("heading", { name: "资讯信息流源", exact: true }).waitFor();
  await scheduleDueSourcesOnce(db.pool, [feed]);
  assert.equal(await workOnce(db.pool, [feed]), true);
  await page.goto(origin + "/sources?sourceId=" + createdFeed.id);
  await page.getByText("上次运行新增入库 1 条。", { exact: true }).waitFor();
  const stored = await page.request.get(origin + "/api/v1/content?sourceId=" + createdFeed.id);
  assert.ok((await stored.json()).items.some((item: { title: string }) => item.title === articleTitle));

  await page.getByRole("button", { name: "查看此来源的任务" }).click();
  await page.getByRole("heading", { name: "全站采集任务", exact: true }).waitFor();
  assert.equal(await jobsNav.getAttribute("aria-current"), "page");
  assert.equal(await page.getByLabel("按来源筛选").inputValue(), createdFeed.id);
  await page.getByRole("columnheader", { name: "渠道请求" }).waitFor();
  await page.getByText("定时采集", { exact: true }).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.locator(".collection-table-scroll").evaluate(region => region.scrollWidth > region.clientWidth));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goBack();
  assert.equal(await sourceNav.getAttribute("aria-current"), "page");
  await nav.getByRole("button", { name: "AI 发布审核队列", exact: true }).click();
  assert.equal(await nav.getByRole("button", { name: "AI 发布审核队列", exact: true }).getAttribute("aria-current"), "page");
  assert.equal(await page.locator(".rail").getByRole("button", { name: "AI 发布审核队列" }).count(), 0);
  await page.getByRole("button", { name: "官方来源与注册表" }).click();
  await page.getByLabel("Web 来源", { exact: true }).selectOption(createdFeed.id);
  await page.getByLabel("厂商", { exact: true }).selectOption({ label: "OpenAI" });
  await page.getByRole("button", { name: "保存厂商关联" }).click();
  await page.getByText("厂商关联已保存。").waitFor();
  await page.getByText(/官方测试 Feed · OpenAI · blog/).waitFor();
  await page.getByRole("button", { name: "打开官方发现与自动化" }).click();
  await page.getByRole("button", { name: "执行影子评估" }).click();
  await page.getByText(/进入审核 · 1/).waitFor();
  await page.getByRole("button", { name: "异常审核队列" }).click();
  await page.getByLabel("按状态筛选").selectOption("needs_info");
  await page.getByText(articleTitle, { exact: true }).click();
  await page.getByLabel(/官方日期/).fill(new Date().toISOString().slice(0, 10));
  await page.getByRole("button", { name: "保存草稿" }).click();
  await page.getByText("候选草稿已保存。").waitFor();
  await page.getByRole("button", { name: "发布到 /ai" }).click();
  await page.getByText(/已发布事件 [0-9a-f-]+/).waitFor();
  const events = await page.request.get(origin + "/api/v1/ai/events");
  assert.ok((await events.json()).items.some((item: { title: string }) => item.title === articleTitle));

  await page.goto(origin + "/sources");
  await page.getByRole("button", { name: "批量导入来源" }).click();
  const sourceImport = page.getByRole("dialog", { name: "批量导入来源" });
  await sourceImport.getByLabel("OPML Feed 列表").fill('<opml><body><outline text="Workbench">' +
    '<outline text="Duplicate" xmlUrl="' + feedUrl + '"/>' +
    '<outline text="Imported" xmlUrl="https://example.test/atom"/>' +
    '<outline text="Invalid" xmlUrl="http://127.0.0.1/feed"/></outline></body></opml>');
  await sourceImport.getByRole("button", { name: "导入来源" }).click();
  await sourceImport.getByText(/已创建 1 · 重复跳过 1 · 错误 1/).waitFor();
  await sourceImport.getByRole("button", { name: "关闭" }).click();
  await page.getByRole("button", { name: "新建来源" }).click();
  await modal.getByLabel("平台", { exact: true }).selectOption("bluesky");
  assert.equal(await modal.getByRole("button", { name: "创建来源" }).isDisabled(), true);
  await modal.getByText("请在渠道设置中检查服务联网与凭证。").waitFor();
  await modal.getByLabel("平台", { exact: true }).selectOption("web");
  await modal.getByLabel("主渠道").selectOption("newsnow");
  await modal.getByLabel("NewsNow 榜单").selectOption("github-trending");
  await modal.getByLabel("来源名称").fill("GitHub Trending UI fixture");
  await modal.getByRole("button", { name: "创建来源" }).click();
  await page.locator(".collection-panel-header").getByText("github-trending", { exact: true }).waitFor();
  await page.getByRole("button", { name: "新建来源" }).click();
  await modal.getByLabel("平台", { exact: true }).selectOption("reddit");
  await modal.getByLabel("来源名称").fill("Reddit UI fixture");
  await modal.getByLabel("Reddit 版块", { exact: true }).fill("LocalLLaMA");
  await modal.getByRole("button", { name: "预览来源" }).click();
  await modal.getByText(/配置已校验/).waitFor();
  await modal.getByRole("button", { name: "创建来源" }).click();
  await page.locator(".collection-panel-header").getByText("localllama", { exact: true }).waitFor();
  await page.getByRole("link", { name: "管理服务商密钥" }).click();
  const twitterKey = page.getByRole("region", { name: "TwitterAPIs" });
  await twitterKey.getByLabel("设置 / 轮换密钥（只写）").fill(fixtureKey);
  await twitterKey.getByRole("button", { name: "保存密钥" }).click();
  await twitterKey.getByText(/密钥已保存/).waitFor();
  await page.goto(origin + "/sources");
  await page.getByText("更多筛选", { exact: true }).click();
  const channel = page.getByLabel("采集渠道", { exact: true });
  await channel.selectOption("twitterapis");
  await page.getByText("此渠道还没有已配置的来源。").waitFor();
  await page.getByRole("button", { name: "新建此渠道来源" }).click();
  assert.equal(await modal.getByLabel("平台", { exact: true }).inputValue(), "x");
  assert.equal(await modal.getByLabel("主渠道", { exact: true }).inputValue(), "twitterapis");
  await modal.getByLabel("来源名称").fill("X UI fixture");
  await modal.getByLabel("账号名称", { exact: true }).fill("example");
  await modal.getByRole("button", { name: "创建来源" }).click();
  await page.locator(".collection-panel-header").getByText("example", { exact: true }).waitFor();
  await page.getByLabel("查找来源", { exact: true }).fill("X UI fixture");
  await page.getByRole("heading", { name: "手动采集" }).waitFor();
  assert.equal(await page.getByLabel("采集上限").getAttribute("max"), "10000");
  assert.equal(await page.getByLabel("同时采集评论").count(), 0);
  await page.getByText(/首次渠道执行 · 1 次请求 \/ 20 单位预留资源/).waitFor();
  const submitCollection = page.getByRole("button", { name: "提交采集任务" });
  assert.equal(await submitCollection.isDisabled(), true);
  await page.getByRole("button", { name: "调整此渠道预算" }).click();
  const xBudget = page.getByRole("dialog", { name: /调整渠道预算 · twitterapis/ });
  await xBudget.getByLabel("启用渠道预算").check();
  await xBudget.getByLabel("日请求上限（次）").fill("2");
  await xBudget.getByLabel("月请求上限（次）").fill("5");
  await xBudget.getByLabel("日资源上限（单位）").fill("19");
  await xBudget.getByLabel("月资源上限（单位）").fill("100");
  await xBudget.getByRole("button", { name: "更新配额" }).click();
  await page.getByText(/本次执行需预留 20 单位/).waitFor();
  assert.equal(await submitCollection.isDisabled(), true);
  await page.getByRole("button", { name: "调整此渠道预算" }).click();
  await xBudget.getByLabel("日资源上限（单位）").fill("40");
  await xBudget.getByRole("button", { name: "更新配额" }).click();
  await submitCollection.click();
  const queued = page.getByRole("dialog", { name: /任务详情/ });
  await queued.getByText("等待采集 Worker 执行。").waitFor();
  assert.equal(await workOnce(db.pool, [x]), true);
  await queued.getByText("处理 / 新增 / 更新 · 1 / 1 / 0").waitFor();
  const storageLink = await queued.getByRole("link", { name: "查询该来源的已入库内容" }).getAttribute("href");
  const monitoringLink = await queued.getByRole("link", { name: "将此来源纳入监测" }).getAttribute("href");
  assert.ok(storageLink && monitoringLink);
  const followup = await context.newPage();
  await followup.goto(origin + storageLink);
  const search = followup.getByPlaceholder(/输入检索词.*后回车/);
  await search.fill("TwitterAPIs workbench submission");
  await search.press("Enter");
  await followup.getByText(tweetText, { exact: true }).first().waitFor();
  await followup.goto(origin + monitoringLink);
  const projectModal = followup.getByRole("dialog", { name: "新建监测项目" });
  await projectModal.getByText(/此项目将使用所选来源.*X UI fixture/).waitFor();
  await projectModal.getByLabel(/项目名称/).fill("采集到分析验收");
  const createRequest = followup.waitForRequest(req => req.method() === "POST" && req.url().endsWith("/v1/projects"));
  await projectModal.getByRole("button", { name: "创建项目" }).click();
  const submittedProject = (await createRequest).postDataJSON();
  assert.equal(submittedProject.datasetMode, "source_filter");
  assert.deepEqual(submittedProject.sourceIds, [new URL(origin + monitoringLink).searchParams.get("sourceId")]);
  await followup.getByRole("heading", { name: "采集到分析验收" }).waitFor();
  const createdId = new URL(followup.url()).searchParams.get("projectId");
  assert.ok(createdId);
  const overviewResponse = await followup.request.get(origin + "/api/v1/projects/" + createdId + "/overview");
  assert.equal(overviewResponse.status(), 200);
  const projectOverview = await overviewResponse.json();
  assert.equal(projectOverview.contentCount, 1);
  assert.ok(projectOverview.facets.some((facet: { platform?: string }) => facet.platform === "x"));
  await followup.getByRole("button", { name: "数据看板与导出" }).click();
  await followup.getByRole("button", { name: "查看原文与讨论树", exact: true }).click();
  assert.equal(new URL(followup.url()).searchParams.get("projectId"), projectOverview.project.id);
  await followup.getByText(tweetText, { exact: true }).first().waitFor();
  await followup.close();
  await queued.getByRole("button", { name: "关闭任务详情" }).click();

  await page.getByRole("button", { name: "新建来源" }).click();
  await modal.getByLabel("接入方式").selectOption("push");
  await modal.getByLabel("平台", { exact: true }).selectOption("reddit");
  await modal.getByLabel("来源名称").fill("内部研究样本");
  await modal.getByLabel("搜索词", { exact: true }).fill("人工智能工具");
  await modal.getByRole("button", { name: "创建来源" }).click();
  await page.locator(".collection-panel-header").getByText("人工智能工具", { exact: true }).waitFor();
  assert.equal(await page.getByText(/R4 离线归档检索与推流控制台/).count(), 0);
  await page.getByRole("button", { name: "编辑来源" }).click();
  await edit.getByLabel("Reddit 离线归档（R4）").check();
  await edit.getByRole("button", { name: "保存来源" }).click();
  await page.getByText(/R4 离线归档检索与推流控制台/).waitFor();
  await page.getByRole("button", { name: "自定义月份", exact: true }).click();
  await page.getByLabel(/自定义月份列表/).fill("2026-08");
  await page.getByLabel(/起始发布时间 UTC/).fill("2026-08-31T23:30");
  await page.getByLabel(/截止发布时间 UTC/).fill("2026-09-01T01:30");
  await page.locator("pre").filter({ hasText: "--from '2026-08-31T23:30:00.000Z'" }).waitFor();
  await page.getByRole("group", { name: "来源状态" }).getByRole("button", { name: "暂停", exact: true }).click();
  await page.getByText("请启用当前来源后再推流。").waitFor();
  assert.equal(await page.getByRole("button", { name: "提交推流批次" }).isDisabled(), true);
  await page.getByRole("group", { name: "来源状态" }).getByRole("button", { name: "启用", exact: true }).click();
  await page.getByText(/来源状态已切换为 active/).waitFor();

  const sourceResponse = await page.request.get(`${origin}/api/v1/sources`);
  const allSources = (await sourceResponse.json()).sources as Array<{ id: string; label: string }>;
  const pushSource = allSources.find((s) => s.label === "内部研究样本");
  assert.ok(pushSource);
  const sourceId = pushSource.id;
  const item = batchItem(sourceId, {
    title: "研究证据",
    text: "来自内部样本的讨论证据。",
  });
  item.observation.provider = "external_ingest";
  const comment = batchItem(sourceId, {
    externalId: "t1_browsercomment12345",
    kind: "comment",
    title: null,
    text: "内部讨论的补充评论。",
    references: [
      { relation: "reply_to", kind: "post", externalId: item.externalId },
      { relation: "thread_root", kind: "post", externalId: item.externalId },
    ],
    observation: { ...item.observation, evidenceKey: "browser-comment" },
  });
  await page.locator("textarea.wb-textarea").fill(JSON.stringify({ items: [item, comment] }));
  await page.getByRole("button", { name: "提交推流批次" }).click();
  await page.getByText(/推流成功：接收 2 条（新增 2，更新 0）/).waitFor();
  await page.getByRole("button", { name: "任务详情", exact: true }).click();
  await page.getByText("处理 / 新增 / 更新 · 2 / 2 / 0").waitFor();
  await page.locator(".sr-modal").getByRole("button").first().click();

  // 7b. File import prepares the editor. Retrying a lost response reuses the same ingest job.
  const fileInput = page.getByLabel("导入规范 JSON 文件");
  await fileInput.setInputFiles({
    name: "bad.json",
    mimeType: "application/json",
    buffer: Buffer.from("{not-valid-json", "utf8"),
  });
  await page.getByText("所选文件不是合法的 JSON 格式，未发送请求。").waitFor();
  await fileInput.setInputFiles({
    name: "oversized.json",
    mimeType: "application/json",
    buffer: Buffer.alloc(1048577, "a"),
  });
  await page.getByText("预检拦截：文件超过 1 MiB 上限，未发送请求。").waitFor();
  const fileItem = batchItem(sourceId, {
    externalId: "t3_fileimport12345",
    title: "文件导入样本",
    text: "来自规范 JSON 文件导入的讨论证据。",
  });
  fileItem.observation.provider = "external_ingest";
  const ingestRoute = "**/api/v1/sources/*/ingest";
  const ingestAttempts: Array<{ key: string | undefined; jobId: string }> = [];
  await page.route(ingestRoute, async (route) => {
    const response = await route.fetch();
    ingestAttempts.push({
      key: route.request().headers()["idempotency-key"],
      jobId: (await response.json()).jobId,
    });
    if (ingestAttempts.length === 1) await route.abort("failed");
    else await route.fulfill({ response });
  });
  await fileInput.setInputFiles({
    name: "canonical.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ items: [fileItem] }), "utf8"),
  });
  await page.waitForFunction(() => {
    const editor = document.querySelector<HTMLTextAreaElement>("textarea.wb-textarea");
    return editor?.value.includes("t3_fileimport12345");
  });
  assert.deepEqual([...ingestAttempts], []);
  const submitIngest = page.getByRole("button", { name: "提交推流批次" });
  const lostIngestResponse = page.waitForEvent("requestfailed", {
    predicate: (request) => request.url().endsWith(`/sources/${sourceId}/ingest`),
  });
  await submitIngest.click();
  await lostIngestResponse;
  await submitIngest.click();
  await page.getByText(/推流成功：接收 1 条（新增 1，更新 0）/).waitFor();
  assert.equal(ingestAttempts.length, 2);
  assert.ok(ingestAttempts[0]?.key && ingestAttempts[0]?.jobId);
  assert.deepEqual(ingestAttempts[0], ingestAttempts[1]);
  await page.unroute(ingestRoute);

  // 8. Content Explorer -> Annotation + Thread Tree + Stream Export + Save Query
  await page.goto(origin + "/content?sourceId=" + sourceId);
  await page.getByText("研究证据").first().click();
  const drawer = page.locator(".drawer-panel");
  await drawer.getByRole("button", { name: /研究批注/ }).click();
  await drawer.getByRole("checkbox", { name: "收藏这条证据" }).check();
  await drawer.locator("textarea.wb-textarea").fill("保留这条研究判断");
  await drawer.getByRole("button", { name: "保存到我的研究" }).click();
  await drawer.getByText(/批注已保存/).waitFor();

  await drawer.getByRole("button", { name: /讨论树/ }).click();
  await drawer.getByText("内部讨论的补充评论。").waitFor();
  await drawer.locator("header button").first().click();

  await page.getByRole("button", { name: "导出检索结果" }).click();
  await page.getByRole("button", { name: "JSON", exact: true }).click();
  const downloadEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "下载当前结果" }).click();
  const download = await downloadEvent;
  assert.equal(download.suggestedFilename(), "content.json");

  await page.getByRole("button", { name: "保存查询" }).click();
  await page.getByPlaceholder("例如：账单波动痛点 · 近30天").fill("常用研究查询");
  await page.getByRole("button", { name: "确认保存查询" }).click();
  await page.getByText("已保存查询至个人工作区。").waitFor();

  // 9. Personal Workspace verification
  await nav.getByRole("button", { name: /收藏与查询/ }).click();
  await page.getByRole("button", { name: /已保存查询/ }).click();
  await page.getByText("常用研究查询").waitFor();
  await page.getByRole("button", { name: /内容收藏与笔记/ }).click();
  await page.getByText("保留这条研究判断").waitFor();

  // 10. Settings -> Mint a source-scoped R4 ingest key
  const secondBrowser = await fetch(`${address}/v1/auth/login`, {
    method: "POST", headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({ email: "owner@localhost", password: "fixture-password-123" }),
  });
  assert.equal(secondBrowser.status, 200);
  const otherCookie = secondBrowser.headers.get("set-cookie")!.split(";")[0];
  await page.locator(".rail").getByRole("button", { name: "账户与设置", exact: true }).click();
  const browserSessions = page.getByRole("region", { name: "已登录的浏览器" });
  await browserSessions.getByText("当前浏览器", { exact: true }).waitFor();
  page.once("dialog", (dialog) => dialog.accept());
  await browserSessions.locator(".toggle-line").filter({ has: page.getByText("浏览器", { exact: true }) })
    .getByRole("button", { name: "退出此浏览器" }).click();
  await browserSessions.getByText("浏览器已退出。").waitFor();
  const otherSession = await fetch(`${address}/v1/auth/session`, { headers: { cookie: otherCookie } });
  assert.equal((await otherSession.json()).user, null);
  await page.goto(origin + "/settings?tab=keys&archiveSource=" + sourceId);
  await page.getByRole("button", { name: "应用归档来源预设" }).click();
  assert.equal(await page.getByRole("checkbox", { name: "内部研究样本" }).isChecked(), true);
  await page.getByRole("button", { name: "生成机器密钥" }).click();
  const key = await page.locator(".wb-alert--warn code").innerText();
  const machineHeaders = { authorization: "Bearer " + key };
  const readRes = await fetch(address + "/v1/content?sourceId=" + sourceId, { headers: machineHeaders });
  assert.equal(readRes.status, 403);
  const machineIngest = (id: string) => fetch(address + "/v1/sources/" + id + "/ingest", {
    method: "POST",
    headers: { ...machineHeaders, "content-type": "application/json", "idempotency-key": "r4-fixture-receipt" },
    body: JSON.stringify({ items: [item] }),
  });
  assert.equal((await machineIngest(sourceId)).status, 201);
  assert.equal((await machineIngest(createdFeed.id)).status, 404);

  // 11. Projects -> Push exclusion & includePushInTrends toggle
  const pushProject = await page.request.post(origin + "/api/v1/projects", {
    headers: { origin },
    data: {
      name: "工具使用反馈", datasetMode: "source_filter", sourceIds: [sourceId],
      filter: { anyTerms: ["内部讨论"] }, threadAware: true, includePushInTrends: false,
    },
  });
  assert.equal(pushProject.status(), 200);
  const { id: pushProjectId } = await pushProject.json();
  await page.goto(origin + "/projects?view=overview&projectId=" + pushProjectId);
  await page.getByRole("heading", { name: "工具使用反馈" }).waitFor();
  await page.getByRole("button", { name: "数据看板与导出" }).click();
  await page.getByText(/已排除推流样本/).waitFor();
  const dedupCard = page.locator("[data-research-workspace] .text-2xl").first();
  await dedupCard.waitFor();
  assert.equal(await dedupCard.innerText(), "0");

  await page.getByRole("button", { name: "编辑", exact: true }).click();
  const projectEditor = page.getByRole("dialog", { name: "编辑研究设置" });
  await projectEditor.getByText(/高级分析过滤规则/).click();
  await projectEditor.getByRole("checkbox", { name: "趋势中计入推流样本" }).check();
  await projectEditor.getByRole("button", { name: "保存修改" }).click();
  await page.getByText(/已计入推流样本/).waitFor();
  await page.waitForFunction(() => document.querySelector("[data-research-workspace] .text-2xl")?.textContent?.trim() === "1");
  assert.equal(await dedupCard.innerText(), "1");

  // 12. Responsive checks across desktop / tablet / mobile on / (Public Home) & /app/feed (Stories + j/m)
  await mkdir("output/validation/kernel", { recursive: true });
  const viewports = [
    { width: 1440, height: 900 },
    { width: 768, height: 1024 },
    { width: 390, height: 844 },
  ];
  await page.locator(".rail").getByRole("button", { name: "信息流", exact: true }).click();
  await page.locator(".rail").getByRole("button", { name: "返回公开信息首页" }).click();
  await page.getByRole("heading", { name: "买家为什么选它，又为什么退货？" }).waitFor();
  await publicNav.getByRole("button", { name: "信息聚焦" }).click();
  await page.getByRole("heading", { name: "重要变化，先一步发现。" }).waitFor();
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(120);
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      `Public home at ${viewport.width}px horizontal overflow detected`,
    );
    await page.screenshot({
      path: `output/validation/kernel/public-home-${viewport.width}.png`,
    });
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${origin}/app/feed?language=zh`);
  const storyCard = page.getByRole("article").filter({ hasText: storyTitle });
  await storyCard.getByRole("img", { name: /来源分布.*T1 1.*T1_5 1.*T2 1/ }).waitFor();
  await storyCard.getByRole("img", { name: /已采样热度/ }).waitFor();
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(120);
    await page.keyboard.press("j");
    assert.equal(await storyCard.evaluate((card) => card === document.activeElement), true);
    await page.keyboard.press("m");
    assert.ok(await storyCard.locator("details").evaluate((details) => details.hasAttribute("open")));
    await page.keyboard.press("m");
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      `Stories at ${viewport.width}px horizontal overflow detected`,
    );
    await page.screenshot({
      path: `output/validation/kernel/stories-${viewport.width}.png`,
    });
  }

  // 13. Navigate back to PublicSiteShell from Workbench & Switch Account clears session
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator(".rail").getByRole("button", { name: "返回公开信息首页" }).click();
  await page.getByRole("button", { name: "切换账号" }).click();
  const switchDialog = page.getByRole("dialog", { name: /SIFTLINE/ });
  await switchDialog.getByText(/已退出当前会话/).waitFor();
  await page.keyboard.press("Escape");
  await switchDialog.waitFor({ state: "detached" });
  await page.getByRole("button", { name: "登录", exact: true }).waitFor();

  assert.deepEqual(serverErrors, [
    "Content facets require a positive time range of at most 90 days",
    "API key scope does not permit this operation",
    "Source not found",
  ]);
  assert.deepEqual(errors, []);
});

test("browser: bulletin from a historical chart and a social page preserves the selection through export", async t => {
  const db = await testDatabase();
  t.after(db.close);
  const credentials = {email:"reader@example.test",password:"fixture-password-123"};
  await bootstrapOwner(db.pool,credentials.password,credentials.email);
  const {date, at, title, linkTitle} = await seedBulletin(db.pool);
  const port = await freePort();
  const origin = "http://127.0.0.1:" + port;
  const createApp: typeof buildApp = process.env.TEST_COMPILED === "true"
    ? require("../../dist/apps/api/src/app.js").buildApp : buildApp;
  const app = await createApp({pool:db.pool, origin, publicRead:true, secureCookies:false, providers:[],
    sessionSecret:"bulletin-browser-fixture".repeat(3),rateLimitMax:500});
  const address = await app.listen({host:"127.0.0.1",port:0});
  t.after(() => app.close());
  await launchVite(t,address,port,origin);
  const browser = await chromium.launch({executablePath:resolveChromiumPath(),headless:true,args:["--no-sandbox"]});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:1366,height:840},timezoneId:"America/New_York",reducedMotion:"reduce"});
  const errors: string[] = [];
  page.on("pageerror",e => errors.push(e.message));
  page.setDefaultTimeout(12_000);
  const auth = await page.request.post(origin+"/api/v1/auth/login",{data:credentials,headers:{origin}});
  assert.equal(auth.status(),200);
  const button = (name:string|RegExp) => page.getByRole("button",{name});
  const feed = origin+"/app/feed?";
  const path = () => new URL(page.url());
  const report = async (expectN:number, expectedDoc:string) => {
    await page.waitForURL("**/reports/new?**");
    await page.getByLabel("简报资料范围").waitFor();
    const discover = page.waitForResponse(r => r.url().endsWith("/research/resources/discover") && r.request().method()==="POST");
    await button("自动发现可用资料").click();
    const preview = await discover;
    assert.equal(preview.status(),200);
    const scope = (await preview.json()).storiesChannel;
    assert.equal(scope.eventCount,expectN);
    await page.getByLabel("简报资料核对").getByText(new RegExp("纳入 "+expectN+" ")).first().waitFor();
    await button("确认资料方案").click();
    await page.getByLabel("报告详略").selectOption("compact");
    const sent = page.waitForResponse(r => r.url().endsWith("/reports/runs") && r.request().method()==="POST");
    await button("开始研究并生成报告").click();
    const created = await sent;
    assert.equal(created.status(),200);
    const plan = created.request().postDataJSON();
    assert.equal(plan.skipLlm,true);
    assert.equal(plan.expectedFeedVersion,scope.dataVersion);
    await button("立即查看报告").click();
    await page.waitForURL(/\/reports\/[0-9a-f-]+$/);
    const id = path().pathname.split("/").at(-1);
    const detail = (await (await page.request.get(origin+"/api/v1/reports/"+id)).json()).report;
    assert.equal(detail.scopes[0].dataVersion, scope.dataVersion);
    assert.equal(detail.scopes[0].analyzedCount,expectN);
    assert.ok(detail.evidence.some((e:{title:string}) => e.title === expectedDoc));
    await button(/核对原文/).first().click();
    const drawer = page.getByRole("dialog");
    await drawer.locator('a[href^="https://"]').first().waitFor();
    await page.keyboard.press("Escape");
    await drawer.waitFor({state:"hidden"});
    const download = page.waitForEvent("download");
    await page.getByRole("link",{name:"导出交互 HTML"}).click();
    const doc = await download;
    const html = await readFile(await doc.path(),"utf8");
    assert.ok(html.includes(expectedDoc));
    assert.ok(html.includes(detail.evidence[0].url));
    return {scope,plan,detail};
  };
  await page.goto(feed+"view=overview&scope=info&sourceGroup=tech-media");
  await page.getByLabel("全频道动态").getByText("资讯 · 48 小时").waitFor();
  const sources = page.locator('[data-insight-panel="composition"]');
  await sources.getByRole("button",{name:"来源",exact:true}).press("Enter");
  await sources.locator("summary").press("Enter");
  await sources.locator(".ci-data button").filter({hasText:"Trade press"}).press("Enter");
  await page.waitForURL(/drillSourceId=/);
  assert.ok(path().searchParams.get("asOf"));
  await page.locator(".ci-drilldown-bar").getByText(/匹配 1 /).waitFor();
  await page.reload();
  await page.locator(".story-card").getByText("Solar sensor prices rise in Europe",{exact:true}).first().waitFor();
  await button("清除此筛选").click();
  await page.waitForURL(url=>!url.searchParams.get("asOf"));
  await page.getByLabel("全频道动态").getByText("社媒 · 48 小时").click();
  await page.waitForURL(/view=hot-v2/);
  assert.equal(path().searchParams.get("window"),"48h");
  await page.goto(feed+"scope=info&view=digest&sourceGroup=tech-media&date="+date);
  const stories = page.locator(".story-card");
  await stories.nth(1).waitFor();
  assert.equal(await page.getByLabel("日报日期（上海时间）").inputValue(),date);
  const trend = page.locator('[data-insight-panel="activityTrend"]');
  await trend.locator('summary').press("Enter");
  const bucket = trend.locator('.ci-data button').filter({hasText:/08:00/});
  await bucket.press("Enter");
  await page.waitForURL(/storyFrom=/);
  assert.equal(path().searchParams.get("storyFrom"),at(24));
  await page.locator(".ci-drilldown-bar").getByText(/匹配 1 /).waitFor();
  const selected = page.url();
  await stories.first().getByRole("button",{name:"Solar sensor prices rise in Europe"}).click();
  await page.getByLabel("内容阅读详情").locator('a[href*="sensor.example"]').first().waitFor();
  await page.keyboard.press("Escape");
  await button("清除此筛选").click();
  await stories.nth(1).waitFor();
  await page.goBack();
  await page.waitForURL(selected);
  await page.locator(".ci-drilldown-bar").getByText(/匹配 1 /).waitFor();
  await button("按当前条件生成简报").click();
  const first = await report(1,"Solar sensor prices rise in Europe");
  assert.equal(first.plan.topic,"");
  assert.equal(first.plan.storyDate,date);
  assert.equal(first.plan.storyView,"digest");
  assert.equal(first.plan.sourceGroup,"tech-media");
  assert.equal(first.plan.feedSelection.bucketFrom,at(24));
  assert.deepEqual(first.detail.scopes[0].requestedWindow,{from:at(24),to:at(0)});
  assert.ok(!JSON.stringify(first.detail.evidence).includes(title));

  await page.setViewportSize({width:390,height:844});
  await page.goto(feed+"scope=social&view=hot-v2&platform=reddit&window=24h");
  const cards = page.locator(".feed-v2-card");
  await cards.nth(3).waitFor();
  const ids = await cards.evaluateAll(list => list.map(card => card.getAttribute("data-card-id")));
  const shared = cards.filter({hasText:linkTitle});
  await shared.getByText("分享链接").waitFor();
  await shared.getByRole("button",{name:"收藏",exact:true}).click();
  await shared.getByRole("button",{name:"已收藏",exact:true,pressed:true}).waitFor();
  assert.deepEqual(await cards.evaluateAll(list=>list.map(card=>card.getAttribute("data-card-id"))),ids);
  const favorites = await page.request.get(origin+"/api/v1/workspace/annotations");
  assert.equal((await favorites.json()).annotations[0].title,linkTitle);
  await button(linkTitle).click();
  const reading = page.getByLabel("内容阅读详情");
  await reading.getByRole("link",{name:/打开分享链接/}).waitFor();
  const saveNote = reading.getByRole("button",{name:"保存到我的研究"});
  const favorite = reading.getByRole("checkbox",{name:"收藏这条证据"});
  const note = reading.getByLabel("研究批注",{exact:true});
  await note.fill("Local note");
  assert.equal(await favorite.isChecked(),true);
  const annotationUrl = origin+"/api/v1/workspace/annotations/"+(await favorites.json()).annotations[0].content_id;
  const concurrent = await page.request.put(annotationUrl,{headers:{origin},data:{
    revision:(await favorites.json()).annotations[0].revision,favorite:true,note:"Other session",
  }});
  assert.equal(concurrent.status(),200);
  await saveNote.click();
  await reading.getByText(/Other session/).waitFor();
  assert.equal(await note.inputValue(),"Local note");
  assert.equal(await saveNote.isDisabled(),true);
  await reading.getByRole("button",{name:"采用已保存的版本"}).click();
  assert.equal(await note.inputValue(),"Other session");
  await favorite.uncheck();
  await saveNote.click();
  await reading.getByText("已保存到我的研究。",{exact:true}).waitFor();
  await shared.getByRole("button",{name:"收藏",exact:true,pressed:false}).waitFor();
  await page.keyboard.press("Escape");
  await button(/按本页生成简报/).click();
  const second = await report(4,linkTitle);
  assert.deepEqual(second.plan.feedSelection.cards,{kind:"hot-v2",window:"24h",ids});
  assert.equal(second.plan.feedSelection.platform,"reddit");
  assert.deepEqual(second.detail.evidence.map((e:{documentId:string})=>e.documentId),ids);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
  assert.deepEqual(errors,[]);
});

test("browser: private deployment mode (publicRead=false) blocks anonymous access cleanly", async (t) => {
  const db = await testDatabase();
  t.after(db.close);
  await bootstrapOwner(db.pool, "fixture-password-123", "owner@localhost");
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const createApp: typeof buildApp = process.env.TEST_COMPILED === "true"
    ? require("../../dist/apps/api/src/app.js").buildApp
    : buildApp;
  const app = await createApp({
    pool: db.pool,
    sessionSecret: "synthetic-secret-".repeat(3),
    origin,
    secureCookies: false,
    publicRead: false,
    publicRegistration: false,
  });
  const address = await app.listen({ host: "127.0.0.1", port: 0 });
  t.after(() => app.close());
  await launchVite(t, address, port, origin);

  const browser = await chromium.launch({
    executablePath: resolveChromiumPath(),
    headless: true,
    args: ["--no-sandbox"],
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const leakedRequests: string[] = [];
  const errors: string[] = [];
  page.on("request", (req) => {
    if (/\/api\/v1\/(content|projects|sources|workspace|public)/.test(req.url())) {
      leakedRequests.push(req.url());
    }
  });
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto(origin);
  await page.getByText("当前为私有部署模式").waitFor();
  assert.deepEqual(leakedRequests, []);

  await page.goto(`${origin}/content`);
  await page.getByText("当前为私有部署模式").waitFor();
  assert.deepEqual(leakedRequests, []);

  // Signing in from private-mode gate immediately unmounts the gate and loads the page
  await page.getByLabel("工作邮箱").fill("owner@localhost");
  await page.getByLabel("密码", { exact: true }).fill("fixture-password-123");
  await page.getByRole("button", { name: "登录工作台" }).click();
  await page.getByText("当前为私有部署模式").waitFor({ state: "detached" });
  await page.getByRole("heading", { name: "内容检索" }).waitFor();
  assert.deepEqual(errors, []);
});

test("browser: email confirmation consumes the fragment only on submit and administrator login requires its second factor", async (t) => {
  const db = await testDatabase();
  t.after(db.close);
  const password = "fixture-browser-account-password";
  await bootstrapOwner(db.pool, password, "owner@example.test");
  const key = Buffer.alloc(32, 17);
  const userId = (await db.pool.query("SELECT id FROM app_user WHERE email='owner@example.test'")).rows[0].id;
  await provisionMfa(db.pool, userId, Buffer.alloc(20, 7), key, 0, false);
  const recoveryCode = "0123456789abcdef01234567";
  await db.pool.query("UPDATE app_auth_mfa SET recovery_hashes=$1 WHERE user_id=$2", [[tokenHash(recoveryCode)], userId]);
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const createApp: typeof buildApp = process.env.TEST_COMPILED === "true"
    ? require("../../dist/apps/api/src/app.js").buildApp
    : buildApp;
  let linkToken = "";
  const app = await createApp({
    pool: db.pool, origin, secureCookies: false, publicRead: false,
    sessionSecret: "browser-account-security-fixture-secret", mfa: { key, required: true },
    accountEmail: { publicRegistration: true, provider: {
      siteKey: "fixture",
      verify: async (proof, action) => proof === "fixture-" + action,
      send: async (_email, _purpose, token) => { linkToken = token; return true; },
    } },
  });
  const address = await app.listen({ host: "127.0.0.1", port: 0 });
  t.after(() => app.close());
  await launchVite(t, address, port, origin);
  const browser = await chromium.launch({ executablePath: resolveChromiumPath(), headless: true, args: ["--no-sandbox"] });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route("https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit", (route) =>
    route.fulfill({ contentType: "application/javascript", body:
      "window.turnstile = { render: (_, o) => { o.callback('fixture-' + o.action); return 'widget'; }, remove: () => {} };",
    }));
  await page.goto(origin);
  await page.getByRole("button", { name: "注册账号", exact: true }).click();
  await page.getByLabel("邮箱地址", { exact: true }).fill("browser-viewer@example.test");
  await page.getByRole("button", { name: "发送邮件链接" }).click();
  await page.getByText("如果符合条件，你将收到邮件。", { exact: false }).waitFor();
  assert.match(linkToken, /^[A-Za-z0-9_-]{43}$/);
  await page.goto(`${origin}/account/confirm#purpose=register&token=${linkToken}`);
  await page.getByRole("heading", { name: "确认账户请求" }).waitFor();
  assert.equal(new URL(page.url()).hash, "");
  assert.equal((await db.pool.query("SELECT 1 FROM app_user WHERE email='browser-viewer@example.test'")).rowCount, 0);
  await page.getByLabel(/新密码/).fill(password);
  await page.getByRole("button", { name: "确认", exact: true }).click();
  await page.getByText("操作已完成，现在可以登录。", { exact: true }).waitFor();
  await page.getByRole("link", { name: "返回 SIFTLINE" }).click();
  await page.getByLabel("工作邮箱").fill("owner@example.test");
  await page.getByLabel("密码", { exact: true }).fill(password);
  await page.getByRole("button", { name: "登录工作台" }).click();
  await page.getByLabel("验证器代码或恢复码").fill(recoveryCode);
  assert.equal((await page.context().cookies()).some((item) => item.name === "app_session"), false);
  await page.getByRole("button", { name: "验证并登录" }).click();
  await page.getByLabel("验证器代码或恢复码").waitFor({ state: "detached" });
  assert.ok((await page.context().cookies()).some((item) => item.name === "app_session"));
});

test("AI Release Intelligence Center (/ai timeline, drawer, /admin/queue) and public visual unification", async (t) => {
  const db = await testDatabase();
  t.after(db.close);
  await bootstrapOwner(db.pool, "fixture-password-123", "owner@localhost");

  // Seed one verified official release event so timeline + drawer + shareable URL are exercised end-to-end
  const vendorRes = await db.pool.query<{ id: string }>(
    `SELECT id FROM ai_vendor WHERE slug = 'anthropic' LIMIT 1`,
  );
  const vendorId = vendorRes.rows[0].id;
  const todayIso = new Date().toISOString().slice(0, 10);
  const evRes = await db.pool.query<{ id: string }>(
    `INSERT INTO ai_release_event (
       vendor_id, event_type, event_status, publication_status, title,
       event_date, date_precision, summary_zh, summary_en, source_tier
     ) VALUES ($1, 'model_release', 'released', 'published', 'Claude 4 Official E2E Release',
       $2::date, 'day', 'Anthropic 官方正式发布 Claude 4。', 'Anthropic officially released Claude 4.', 'official')
     RETURNING id`,
    [vendorId, todayIso],
  );
  const seededEventId = evRes.rows[0].id;
  await db.pool.query(
    `INSERT INTO ai_event_reference (event_id, title, url, source_kind, is_primary, verified_at)
     VALUES ($1, 'Introducing Claude 4', 'https://www.anthropic.com/news/claude-4', 'official', TRUE, NOW())`,
    [seededEventId],
  );

  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const createApp: typeof buildApp = process.env.TEST_COMPILED === "true"
    ? require("../../dist/apps/api/src/app.js").buildApp
    : buildApp;
  const app = await createApp({
    pool: db.pool,
    sessionSecret: "synthetic-secret-".repeat(3),
    origin,
    secureCookies: false,
    publicRead: true,
    publicRegistration: true,
    rateLimitMax: 500,
  });
  const address = await app.listen({ host: "127.0.0.1", port: 0 });
  t.after(() => app.close());
  await launchVite(t, address, port, origin);

  const browser = await chromium.launch({
    executablePath: resolveChromiumPath(),
    headless: true,
    args: ["--no-sandbox"],
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  // 1. /ai timeline renders verified official event, clicking opens drawer with ?event=:id & official link
  await page.goto(`${origin}/ai`);
  await page.getByRole("heading", { name: "厂商 × 时间发布矩阵" }).waitFor();
  await page.getByRole("button", { name: "Claude 4 Official E2E Release" }).first().click();
  await page.getByRole("dialog").waitFor();
  assert.ok(page.url().includes(`event=${seededEventId}`), `Expected shareable URL with event=${seededEventId}`);
  await page.getByText("Introducing Claude 4").waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "detached" });

  // 2. Honest empty state for unconfigured third-party rankings
  await page.getByText("外部授权评测数据源尚未配置").waitFor();

  // 3. Visual unification: zero horizontal overflow across /, /product, /docs, /ai at 1440, 768, 390
  const captureAfter = process.env.CAPTURE_VISUAL_AFTER === "1";
  const viewports = [
    { name: "1440", width: 1440, height: 900 },
    { name: "768", width: 768, height: 1024 },
    { name: "390", width: 390, height: 844 },
  ];
  const pagesToCheck = [
    { slug: "product", path: "/product" },
    { slug: "home", path: "/" },
    { slug: "docs", path: "/docs" },
    { slug: "ai", path: "/ai" },
  ];
  if (captureAfter) {
    const fs = await import("node:fs/promises");
    await fs.mkdir("output/validation/visual-after", { recursive: true });
  }
  for (const vp of viewports) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    for (const p of pagesToCheck) {
      await page.goto(`${origin}${p.path}`, { waitUntil: "networkidle" });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      assert.ok(overflow <= 2, `Horizontal overflow on ${p.path} at ${vp.name}: ${overflow}px`);
      if (captureAfter) {
        await page.screenshot({
          path: `output/validation/visual-after/${p.slug}-${vp.name}.png`,
          fullPage: false,
        });
      }
    }
  }

  // 4. Owner login -> /admin/queue renders review queue & published events
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${origin}/admin/queue`);
  await page.getByRole("button", { name: "立即登录" }).click();
  await page.getByLabel("工作邮箱").fill("owner@localhost");
  await page.getByLabel("密码", { exact: true }).fill("fixture-password-123");
  await page.getByRole("button", { name: "登录工作台" }).click();
  await page.getByRole("heading", { name: "AI 发布审核与台账队列" }).waitFor();
  await page.getByRole("button", { name: "已发布事件" }).click();
  await page.getByText("Claude 4 Official E2E Release").waitFor();
  await page.getByRole("button", { name: "新建发布事件" }).click();
  await page.getByRole("button", { name: "取消" }).click();
  await page.getByRole("button", { name: "官方来源与注册表" }).click();
  await page.getByText("AI 外部服务密钥与端点配置（加密存储）").waitFor();
  await page.getByText("Artificial Analysis").waitFor();

  assert.deepEqual(errors, []);
});

test("browser: Stage 2 V2 feed stream/hot, Semrush intelligence analytics & Ops [5] console", async (t) => {
  const db = await testDatabase();
  t.after(db.close);
  await bootstrapOwner(db.pool, "fixture-password-123", "owner@localhost");
  await db.pool.query(`UPDATE source_provider_budget SET enabled=true, daily_requests=50, monthly_requests=500,
    daily_resources=2000, monthly_resources=20000 WHERE provider='kaix'`);

  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const createApp: typeof buildApp = process.env.TEST_COMPILED === "true"
    ? require("../../dist/apps/api/src/app.js").buildApp
    : buildApp;
  const reddit = new KaixContentConnector({ networkEnabled: true, apiToken: "browser-fixture" });
  const redCrawler = {
    capability: { ...reddit.capability, provider: "red_crawler" },
    normalizeTarget: reddit.normalizeTarget.bind(reddit),
    collectPage: reddit.collectPage.bind(reddit),
  };
  const app = await createApp({
    pool: db.pool,
    providers: [reddit, redCrawler],
    origin,
    credentialVault: createCredentialVault(db.pool, "synthetic-secret-".repeat(3), { SOURCE_NETWORK_ENABLED: "true" }),
    sessionSecret: "synthetic-secret-".repeat(3),
    secureCookies: false,
    publicRead: true,
    rateLimitMax: 500,
  });
  const address = await app.listen({ host: "127.0.0.1", port: 0 });
  t.after(() => app.close());
  await launchVite(t, address, port, origin);

  const browser = await chromium.launch({ executablePath: resolveChromiumPath(), headless: true, args: ["--no-sandbox"] });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto(`${origin}/projects`);
  await page.getByRole("button", { name: "立即登录" }).click();
  await page.getByLabel("工作邮箱").fill("owner@localhost");
  await page.getByLabel("密码", { exact: true }).fill("fixture-password-123");
  await page.getByRole("button", { name: "登录工作台" }).click();
  await page.getByRole("button", { name: "新建研究项目" }).click();
  const createStudy = page.getByRole("dialog", { name: "新建研究项目" });
  await createStudy.getByText(/不消耗采集额度/).waitFor();
  assert.ok(await createStudy.getByRole("button", { name: "创建项目" }).isDisabled());
  await createStudy.getByLabel(/项目名称/).fill("电源新品研究");
  const creation = page.waitForResponse(r => r.url().endsWith("/v1/projects") && r.request().method() === "POST");
  await createStudy.getByRole("button", { name: "创建项目" }).click();
  const created = await creation;
  assert.equal(created.status(), 200);
  assert.equal(created.request().postDataJSON().datasetMode, 'batch');
  assert.deepEqual(created.request().postDataJSON().sourceIds, []);
  await page.waitForURL("**/projects?view=collect&projectId=" + (await created.json()).id);
  await page.getByRole("heading", { name: "为项目自主采集新数据" }).waitFor();

  // Seed one public Reddit feed post and one keyword monitor evidence post via API + batch.
  const cookies = await page.context().cookies();
  const sess = cookies.find((c) => c.name === "app_session")!;
  const cookieHeader = `app_session=${sess.value}`;

  const feedSrcRes = await fetch(`${origin}/api/v1/sources`, {
    method: "POST",
    headers: { cookie: cookieHeader, origin, "content-type": "application/json" },
    body: JSON.stringify({
      platform: "reddit",
      primaryProvider: "external_ingest",
      deliveryMode: "push",
      contentKind: "post",
      feedLane: "discussion",
      label: "Stage2 Feed Push Fixture",
      target: { type: "search", query: "vllm benchmark" },
    }),
  });
  assert.equal(feedSrcRes.status, 200);
  const feedSrcId = (await feedSrcRes.json() as { source: { id: string } }).source.id;

  const monRes = await fetch(`${origin}/api/v1/intelligence/monitors`, {
    method: "POST",
    headers: { cookie: cookieHeader, origin, "content-type": "application/json" },
    body: JSON.stringify({
      kind: "keyword",
      name: "Stage2 vLLM Monitor",
      config: { platforms: ["reddit"], keywords: ["vllm"], competitorKeywords: ["tgi"] },
      scheduleIntervalHours: 12,
      dailyItemBudget: 200,
      enabled: true,
    }),
  });
  assert.equal(monRes.status, 200);
  const monSrcId = (await db.pool.query<{ collection_source_id: string }>(
    "SELECT collection_source_id FROM intel_monitor_source LIMIT 1",
  )).rows[0].collection_source_id;

  const nowIso = new Date().toISOString();
  const oneHourAgoIso = new Date(Date.now() - 3600_000).toISOString();
  await transaction(db.pool, async (client) => {
    await commitContentBatch(
      client,
      {
        id: feedSrcId,
        platformId: "11111111-1111-1111-1111-111111111111",
        platform: "reddit",
        provider: "external_ingest",
        contentKinds: ["post"],
      },
      prepareContentBatch([
        batchItem(feedSrcId, {
          externalId: "t3_s2feed01",
          title: "Stage2 Feed V2 Hot Discussion Benchmark",
          text: "Comparing quantized inference memory bandwidth and discussion velocity. https://github.com/vllm-project/vllm",
          url: "https://github.com/vllm-project/vllm",
          publishedAt: oneHourAgoIso,
          fetchedAt: nowIso,
          author: { externalId: "a1", handle: "infra_lead", displayName: "Infra Lead", url: null, verified: true, followersCount: 4200 },
          platformDetails: { platform: "reddit", community: "localllama", flair: "Benchmark", domain: "github.com", nsfw: false },
          observation: {
            sourceId: feedSrcId, provider: "external_ingest", sourceObservedAt: oneHourAgoIso, fetchedAt: nowIso,
            timeBasis: "archive_initial", maturity: "initial", evidenceKey: "s2-feed-1",
            metrics: { "reddit.score": 240, "reddit.num_comments": 55 },
          },
        }),
      ]),
      nowIso,
    );

    await commitContentBatch(
      client,
      {
        id: monSrcId,
        platformId: "11111111-1111-1111-1111-111111111111",
        platform: "reddit",
        provider: "kaix",
        contentKinds: ["post"],
      },
      prepareContentBatch([
        batchItem(monSrcId, {
          externalId: "t3_s2intel01",
          title: "vLLM throughput beats TGI on Hopper GPUs",
          text: "vllm continuous batching outperforms tgi under high concurrency. https://docs.vllm.ai/en/latest/",
          url: "https://docs.vllm.ai/en/latest/",
          publishedAt: oneHourAgoIso,
          fetchedAt: nowIso,
          author: { externalId: "a2", handle: "kernel_dev", displayName: "Kernel Dev", url: null, verified: false, followersCount: 1800 },
          platformDetails: { platform: "reddit", community: "localllama", flair: "Benchmarks", domain: "docs.vllm.ai", nsfw: false },
          observation: {
            sourceId: monSrcId, provider: "kaix", sourceObservedAt: oneHourAgoIso, fetchedAt: nowIso,
            timeBasis: "provider_snapshot", maturity: "initial", evidenceKey: "s2-intel-1",
            metrics: { "reddit.score": 180, "reddit.num_comments": 42 },
          },
        }),
      ]),
      nowIso,
    );
  });

  const assertInlineReader = async (trigger: Locator, body: string) => {
    const before = page.url();
    assert.ok(new URL(before).search, "Exercise an entry route with query parameters");
    await Promise.all([
      page.waitForResponse((response) =>
        /\/api\/v1\/content\/[0-9a-f-]{36}$/.test(new URL(response.url()).pathname) && response.ok(),
      ),
      trigger.click(),
    ]);
    const drawer = page.getByRole("dialog", { name: "内容阅读详情" });
    await drawer.getByText(body, { exact: true }).waitFor();
    await drawer.getByRole("button", { name: "完整详情与讨论树", exact: true }).waitFor();
    assert.equal(page.url(), before, "Opening the inline reader must preserve the full URL");
    await page.keyboard.press("Escape");
    await drawer.waitFor({ state: "detached" });
    assert.equal(page.url(), before);
    assert.equal(await trigger.evaluate((button) => button === document.activeElement), true);
  };

  // 1. Legacy V2 URL opens Social; the stream card reads inline before switching domains.
  await page.goto(`${origin}/app/feed?view=stream`);
  const feedTitle = "Stage2 Feed V2 Hot Discussion Benchmark";
  await assertInlineReader(
    page.getByRole("button", { name: feedTitle, exact: true }),
    "Comparing quantized inference memory bandwidth and discussion velocity. https://github.com/vllm-project/vllm",
  );
  await page.getByLabel("信息流视图").getByRole("button", { name: "互动热榜" }).click();
  await page.getByText("#1").waitFor();
  await page.getByLabel("工作台导航").getByRole("button", { name: "资讯", exact:true }).click();
  await page.getByText("当前筛选条件下暂无事件报道。", { exact: true }).waitFor();
  assert.equal(await page.getByText(feedTitle, { exact: true }).count(), 0);

  // 2. /projects?view=intelligence — clicking a real analysis evidence post reads inline too.
  await page.goto(`${origin}/projects?view=intelligence`);
  await page.getByLabel("选择智能监测器").waitFor();
  await page.getByText("coverage: stored_sample").waitFor();
  await assertInlineReader(
    page.getByRole("button", { name: "vLLM throughput beats TGI on Hopper GPUs", exact: true }),
    "vllm continuous batching outperforms tgi under high concurrency. https://docs.vllm.ai/en/latest/",
  );
  await page.getByText("docs.vllm.ai").first().waitFor();
  await page.getByRole("button", { name: "KOL 与作者画像" }).click();
  await page.getByText("@kernel_dev").first().click();
  await page.getByText(/ER:/).first().waitFor();
  await page.getByRole("button", { name: "Subreddit 四象限与热力图" }).click();
  await page.getByRole("cell", { name: "r/localllama" }).waitFor();

  // 3. /sources?tab=ops ([5] Ops console)
  await page.goto(`${origin}/sources?tab=ops`);
  await page.getByText("全站智能监测器总控台").waitFor();
  await page.getByText("Stage2 vLLM Monitor").first().waitFor();
  await page.getByText("V2 信息流引擎与阅读记录清理观测").waitFor();

  // 4. Zero horizontal overflow on desktop 1440x900 and mobile 390x844
  for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(vp);
    for (const p of ["/app/feed?view=stream", "/projects?view=intelligence", "/sources?tab=ops"]) {
      await page.goto(`${origin}${p}`, { waitUntil: "networkidle" });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 2, `Horizontal overflow on ${p} at ${vp.width}px: ${overflow}px`);
    }
  }

  assert.deepEqual(errors, []);
});


test("Archive intake links a project, opens Explore and resets the range on project switch", async t => {
  const db = await testDatabase();
  t.after(db.close);
  const password = "archive-browser-password-123";
  await bootstrapOwner(db.pool, password, "archive-browser@localhost");
  const sourceId = "346bdf49-cd2f-4502-8210-9a68d8b206be";
  const active = "2fcdedd7-e13a-4027-b499-dbabf244250a";
  const empty = "98502fa7-ad59-4414-839d-1919c9232192";
  await db.pool.query(
    `INSERT INTO collection_source(id,platform_id,primary_provider,delivery_mode,label,target,content_kind,state,tags,created_at,updated_at)
     SELECT $1,id,'external_ingest','push','Reddit R4','{"type":"search","query":"archive"}','post',
       'active',ARRAY['reddit-archive'],now(),now() FROM source WHERE code='reddit'`, [sourceId],
  );
  await db.pool.query(
    `INSERT INTO monitor_project(id,name,dataset_mode) VALUES ($1,'Archive research','batch'),($2,'Other research','batch')`,
    [active, empty],
  );

  const liveRoot = process.env.R4_BROWSER_ARCHIVE_ROOT;
  const pluginPort = await freePort();
  const pluginUrl = `http://127.0.0.1:${pluginPort}`;
  const token = "archive-browser-local-service-fixture".repeat(2);
  const python = process.env.R4_BROWSER_PYTHON ?? "python";
  const pluginPath = path.resolve("plugins/zst-archive");
  let plugin: ReturnType<typeof spawn> | undefined;
  const stopArchive = async () => {
    if (!plugin || plugin.exitCode !== null || plugin.signalCode !== null) return;
    const exited = once(plugin, "exit");
    plugin.kill();
    await exited;
  };
  const startArchive = async (root: string) => {
    plugin = spawn(python, ["-m", "zst_archive.service", "--port", String(pluginPort)], {
      env: {
        ...process.env, PYTHONPATH: pluginPath, ARCHIVE_ROOT: root,
        ARCHIVE_SERVICE_TOKEN: token, ARCHIVE_DUCKDB_THREADS: "8", ARCHIVE_DUCKDB_MEMORY_LIMIT: "32GB",
        ARCHIVE_QUERY_TIMEOUT_SECONDS: "7",
      }, stdio: "ignore",
    });
    let ready = false;
    for (let attempt = 0; attempt < 60 && !ready; attempt++) {
      ready = await fetch(pluginUrl + "/health", { headers: { authorization: "Bearer " + token } })
        .then(res => res.ok, () => false);
      if (!ready) await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.ok(ready, "Archive plugin failed to start");
  };
  if (liveRoot) {
    t.after(stopArchive);
    await startArchive(liveRoot);
  } else {
    const { createServer: httpServer } = await import("node:http");
    const item = {
      month: "2026-10", doc_id: 1, content_key: "reddit:post:test", title: "Archive evidence fixture",
      body: "Parquet fixture excerpt", community: "dataengineering", created_utc: 1791000000,
      author_key: null, score: 3, reported_comments: 6, is_truncated: false,
    };
    const fixture = httpServer((req, res) => {
      assert.equal(req.headers.authorization, "Bearer " + token);
      req.resume();
      const body = JSON.stringify(
        req.url === "/archives" ? {
          archiveId: "reddit-local-corpus", version: "e".repeat(64),
          months: [{ month: "2026-10", from: "2026-10-01T00:00:00Z", to: "2026-11-01T00:00:00Z", postsRows: 1, commentsRows: 1 }],
        } : req.url === "/evidence" ? {
          post: item, archivedComments: 1, commentsTruncated: false, comment: null,
          comments: [{ month: item.month, comment_id: "fixture", post_doc_id: item.doc_id, parent_key: null,
            created_utc: item.created_utc, author_key: null, score: 2, body: "Archive comment fixture", is_truncated: false }],
        } : { posts: [item], nextCursor: null, totalMatches: 1, sampleSize: 1, isTruncated: false, months: [item.month] },
      );
      res.writeHead(200, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) });
      res.end(body);
    });
    fixture.listen(pluginPort, "127.0.0.1");
    await once(fixture, "listening");
    t.after(() => fixture.close());
  }

  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const env = {
    ARCHIVE_ANALYSIS_ENABLED: "true", ARCHIVE_ANALYSIS_SOURCE_ID: sourceId,
    ARCHIVE_ANALYSIS_BASE_URL: pluginUrl, ARCHIVE_ANALYSIS_SERVICE_TOKEN: token,
  };
  const previous = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  const app = await buildApp({ pool: db.pool, origin, secureCookies: false, providers: [],
    sessionSecret: "archive-browser-session-fixture".repeat(2) });
  for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  t.after(() => app.close());
  const address = await app.listen({ host: "127.0.0.1", port: 0 });
  await launchVite(t, address, port, origin);
  const browser = await chromium.launch({ executablePath: resolveChromiumPath(), args: ["--no-sandbox"] });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  const request = (method: "get" | "post" | "delete", url: string, data?: object) =>
    page.request[method](origin + "/api/v1" + url, { headers: { origin }, data });
  const capture = async (name: string) => {
    if (process.env.R4_BROWSER_CAPTURE !== "1") return;
    const directory = "output/validation/r4";
    await mkdir(directory, { recursive: true });
    await page.screenshot({ path: directory + "/" + name + ".png" });
  };
  const snapshot = async () => (await db.pool.query(`SELECT
    (SELECT count(*) FROM content) AS content, (SELECT count(*) FROM content_discovery) AS discoveries,
    (SELECT count(*) FROM collection_batch_item) AS items, (SELECT count(*) FROM source_collection_job) AS jobs,
    (SELECT count(*) FROM source_provider_usage) AS usage`)).rows[0];
  const before = await snapshot();
  await page.goto(origin + "/explore");
  try {
    await page.getByRole("button", { name: "登录工作台", exact: true }).waitFor({ timeout: 12_000 });
  } catch (error) {
    await capture("00-auth-state");
    throw new Error(`Explore login gate did not render. Browser errors: ${errors.join(", ")}. Body: ${(await page.locator("body").innerText()).slice(0, 1500)}`, { cause: error });
  }
  assert.equal((await request("post", "/auth/login", { email: "archive-browser@localhost", password })).status(), 200);

  await page.goto(origin + "/projects?view=collect&projectId=" + active);
  const platform = page.getByRole("radiogroup", { name: "选择采集平台" });
  await platform.getByRole("radio", { name: /Reddit/ }).waitFor();
  assert.equal(await platform.getByRole("radio").count(), 3);
  await page.getByRole("button", { name: /离线 Reddit 归档/ }).waitFor();
  await capture("01-four-intake-methods");
  const statusResult = page.waitForResponse(res => res.url().endsWith(`/projects/${active}/archives/status`));
  await page.getByRole("button", { name: /离线 Reddit 归档/ }).click();
  const connection = await (await statusResult).json();
  assert.equal(connection.state, "available", `Archive status: ${JSON.stringify(connection)}`);
  await page.getByText("DuckDB 已连接", { exact: true }).waitFor();
  if (liveRoot) {
    await page.getByLabel(/全部月份/).uncheck();
    await page.getByLabel(/2026-10/).check();
  }
  await page.getByLabel("关键词或布尔检索").fill("duckdb");
  await page.getByRole("button", { name: "检查与预览" }).click();
  await page.getByRole("button", { name: "确认关联当前项目" }).waitFor();
  await capture("02-live-preview");
  await page.getByRole("button", { name: "确认关联当前项目" }).click();
  await page.getByRole("button", { name: "进入探索", exact: true }).first().click();
  assert.match(page.url(), /\/explore\?.*archiveRefId=/);
  await page.reload();
  await page.getByRole("heading", { name: "智能洞察探索", exact: true }).waitFor();
  await page.getByText(/已继承当前研究的归档范围/).waitFor();
  const linkedRef = new URL(page.url()).searchParams.get("archiveRefId");
  assert.ok(linkedRef);
  await page.getByRole("button", { name: "检索归档原文" }).click();
  assert.equal(new URL(page.url()).searchParams.get("view"), "archive");
  assert.equal(new URL(page.url()).searchParams.get("archiveRefId"), linkedRef);
  await page.reload();
  await page.getByRole("heading", { name: "归档原文检索", exact: true }).waitFor();
  await page.getByRole("button", { name: "检索归档", exact: true }).waitFor();
  assert.equal(await page.getByLabel("当前项目").inputValue(), active);
  await page.getByRole("button", { name: "检索归档", exact: true }).click();
  const details = page.getByRole("button", { name: "查看原文与讨论串" });
  await details.first().waitFor();
  await capture("03-explore-results");
  if (liveRoot) {
    await page.getByRole("button", { name: "下一页" }).click();
    await details.first().waitFor();
    await page.getByRole("button", { name: "上一页" }).click();
    await details.first().waitFor();
  }
  await details.first().click();
  await page.getByRole("heading", { name: /^已归档评论/ }).waitFor();
  await page.getByRole("region", { name: "归档证据" }).getByRole("heading").first().scrollIntoViewIfNeeded();
  await capture("04-evidence");
  await page.getByRole("button", { name: "关闭详情", exact: true }).click();
  assert.equal(await details.first().evaluate(el => el === document.activeElement), true);
  await page.getByLabel("关键词或布尔检索").fill("different");
  await details.first().waitFor({ state: "hidden" });
  await page.getByText("社区与时间筛选", { exact: true }).click();
  await page.getByLabel(/起始时间（UTC/).fill("2026-10-03T00:00");
  await page.getByLabel(/结束时间（UTC/).fill("2026-10-02T00:00");
  await page.getByRole("button", { name: "检索归档", exact: true }).click();
  await page.getByText("起始时间必须早于结束时间。").waitFor();
  await page.getByLabel("当前项目").selectOption(empty);
  assert.equal(new URL(page.url()).searchParams.has("archiveRefId"), false);
  await page.getByText("请先在数据接入关联归档，再开始探索。").waitFor();
  assert.equal(await details.count(), 0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByLabel("当前项目").selectOption(active);
  await page.getByRole("button", { name: "检索归档", exact: true }).waitFor();
  assert.equal(await page.getByLabel("关键词或布尔检索").inputValue(), "");
  assert.equal(await page.getByLabel(/起始时间（UTC/).inputValue(), "");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 2, `Explore overflowed mobile viewport by ${overflow}px`);
  assert.ok(await page.getByRole("button", { name: "检索归档", exact: true }).evaluate(button => button.getBoundingClientRect().bottom <= innerHeight));
  await capture("05-mobile-explore");

  if (liveRoot) {
    const r4 = await request('post', '/explore/analyze', { sourceMode: 'archive', query: 'duckdb', projectId: active, archiveRefId: linkedRef, profile: 'fast', limit: 50, useModelTerms: false });
    const study = await r4.json();
    assert.equal(r4.status(), 200, JSON.stringify(study.error || study.message || {}));
    console.log('Archive study', study.sourceProfile.analyzedDocuments, study.sourceProfile.rawDocuments);
    assert.ok(study.sourceProfile.analyzedDocuments > 0);
    await page.setViewportSize({width:1300,height:850});
    await page.goto(origin+'/explore?studyId='+encodeURIComponent(study.studyId));
    await page.getByRole('button',{name:'更新分析',exact:true}).click();
    await page.getByText(/已继承当前研究的归档范围/).waitFor();
    await page.getByText(/归档时段 · 2026-10-01 至 2026-10-31/).waitFor();
    await page.getByRole('button', { name: '末 7 天' }).click();
    await page.getByText('2026-10-25 ~ 2026-10-31 (UTC)', { exact: true }).waitFor();
    await page.getByRole('button', { name: '全部可用', exact: true }).click();
    await capture('06-restored-edit');
    const seen = page.waitForRequest(req => req.url().endsWith('/explore/analyze') && req.method()==='POST');
    const rerunResponse = page.waitForResponse(response => response.url().endsWith('/explore/analyze'));
    const retained = page.waitForResponse(response => response.url().endsWith('/project') && response.request().method() === 'POST');
    await page.getByRole('button',{name:'开始探索',exact:true}).click();
    const rerun=(await seen).postDataJSON();
    console.log('Archive restore',rerun.sourceMode,rerun.limit,rerun.projectId===active,rerun.archiveRefId===linkedRef);
    assert.equal(rerun.projectId, active);
    assert.equal(rerun.archiveRefId, linkedRef);
    assert.equal((await rerunResponse).status(), 200);
    assert.equal((await retained).status(), 200);
    await page.goto(origin + '/projects?view=overview&projectId=' + active);
    await page.getByRole('button', { name: '更新分析', exact: true }).click();
    await page.getByText(/已继承当前研究的归档范围/).waitFor();
    assert.equal(await page.getByRole('button', { name: '返回原研究' }).count(), 0);
    await page.getByRole('button', { name: '保留当前快照', exact: true }).click();
    await page.getByRole('button', { name: '检索归档原文', exact: true }).click();
    await page.getByRole('button',{name:'检索归档',exact:true}).waitFor();
  }

  const refs = await (await request("get", `/projects/${active}/archives`)).json();
  assert.equal(refs.references.length, 1);
  const ref = refs.references[0].id;
  assert.equal((await request("delete", `/projects/${active}/archives/${ref}`)).status(), 200);
  assert.deepEqual(await (await request("get", `/projects/${active}/archives`)).json(), { references: [] });
  const after = await snapshot();
  assert.deepEqual(after, before);
  if (liveRoot) {
    console.log("R4 direct read PG counts (before and after):", JSON.stringify(after));
    const refreshStatus = () => page.getByRole("button", { name: "检测连接" }).click();
    await stopArchive();
    await refreshStatus();
    await page.getByText("归档服务离线，检查服务后重试。").waitFor();
    assert.ok((await request("get", "/projects")).ok());
    await startArchive(path.join(liveRoot, "__missing_r4_browser_fixture__"));
    await refreshStatus();
    await page.getByText("归档服务无法读取配置的目录。").waitFor();
    await stopArchive();
    await startArchive(liveRoot);
    await refreshStatus();
    await page.getByText("DuckDB 已连接", { exact: true }).waitFor();

    const scratch = await mkdtemp(path.join(tmpdir(), "r4-compat-"));
    t.after(() => rm(scratch, { recursive: true, force: true }));
    const ledger = path.join(scratch, "receipt.sqlite");
    const key = await request("post", "/access/keys", {
      label: "R4 isolated compatibility test", scopes: ["ingest"], allowedSourceIds: [sourceId], expiresInDays: 1,
    });
    assert.equal(key.status(), 200, await key.text());
    const machineToken = (await key.json()).token as string;
    const runCli = async (args: string[]) => {
      const { stdout } = await promisify(execFile)(python, [
        "-m", "zst_archive.cli", "push", "--archive-root", liveRoot, "--months", "2026-10",
        "--query", "duckdb", "--subreddits", "dataengineering", "--limit", "1", "--max-comments-per-post", "0",
        "--source-id", sourceId, "--ledger-path", ledger, "--api-url", address,
        "--fetched-at", "2026-11-25T00:00:00Z", ...args,
      ], { env: { ...process.env, PYTHONPATH: pluginPath, PYTHONUTF8: "1", ARCHIVE_INGEST_TOKEN: machineToken } });
      return JSON.parse(stdout);
    };
    await runCli(["--dry-run"]);
    assert.equal(existsSync(ledger), false);
    assert.deepEqual(await snapshot(), before);
    const receipt = await runCli([]);
    assert.equal(receipt.totals.added, 1);
    assert.equal(receipt.totals.batchesSent, 1);
    assert.equal(receipt.batches[0].status, 201);
    const batchId = receipt.batches[0].batchId as string;
    assert.ok(batchId);
    const replay = await runCli(["--force"]);
    assert.equal(replay.batches[0].status, 200);
    assert.equal(replay.batches[0].batchId, batchId);
    const resumed = await runCli([]);
    assert.equal(resumed.totals.skippedResume, 1);
    assert.equal(resumed.batches[0].batchId, batchId);
    const attach = await request("post", `/projects/${active}/batches`, { batchId });
    assert.equal(attach.status(), 200, await attach.text());
    assert.equal((await db.pool.query(
      "SELECT count(*)::int AS count FROM monitor_project_batch WHERE project_id=$1 AND batch_id=$2",
      [active, batchId],
    )).rows[0].count, 1);
    console.log("R4 legacy push: dry run clean, 1 post ingested, 201/200 stable batch receipt, 1 ledger skip, 1 project membership.");
  }
  assert.deepEqual(errors, []);
});

test("browser: request Pro, process request, inspect effective membership on desktop and mobile", async t=>{
  const db=await testDatabase();
  t.after(db.close);
  const password="isolated-subscription-123",email="subscriber@example.test";
  await bootstrapOwner(db.pool,password,email);
  const port=await freePort();
  const origin="http://127.0.0.1:"+port;
  const app=await buildApp({pool:db.pool,providers:[],origin,secureCookies:false,sessionSecret:password.repeat(3)});
  const address=await app.listen({host:"127.0.0.1",port:0});
  t.after(()=>app.close());
  await launchVite(t,address,port,origin);
  const browser=await chromium.launch({executablePath:resolveChromiumPath()});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1280,height:850}});
  page.setDefaultTimeout(12000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  assert.ok((await page.request.post(origin+"/api/v1/auth/login",{data:{email,password},headers:{origin}})).ok());
  await page.goto(origin+"/settings?tab=quota");
  await page.getByText("比较套餐基础权益").click();
  await page.locator(".plan-compare").getByText("PRO",{exact:true}).waitFor();
  await page.getByRole("button",{name:"申请开通 Pro"}).click();
  await page.getByRole("button",{name:"撤回申请"}).waitFor();
  await page.goto(origin+"/settings?tab=members");
  await page.getByText(/待处理申请 1/).click();
  await page.getByRole("button",{name:/处理申请 · subscriber/}).click();
  page.on("dialog",d=>void d.accept());
  await page.getByRole("button",{name:/为 1 人续期 Pro/}).click();
  await page.getByText(/成员订阅 · PRO/).waitFor();
  await page.getByLabel("管理方式").selectOption("join");
  await page.getByLabel("创建新组并加入").check();
  await page.getByLabel("用户组名称",{exact:true}).fill("Studio");
  await page.locator("input[name=dailyMcpWrites]").first().fill("80");
  await page.getByRole("button",{name:/为 1 人加入用户组/}).click();
  await page.locator(".account-meters").getByText("0 / 80").waitFor();
  await page.goto(origin+"/settings?tab=quota");
  await page.setViewportSize({width:390,height:840});
  await page.getByText("查看计量规则与权益来源").click();
  await page.getByText("Studio",{exact:true}).waitFor();
  assert.ok(await page.locator(".account-usage").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  assert.deepEqual(errors,[]);
});

test("browser: long report tables, evidence filters, print and offline reading",async t=>{
  const db=await testDatabase();
  t.after(db.close);
  const password="isolated-reader-fixture",email="reader@example.test";
  await bootstrapOwner(db.pool,password,email);
  const port=await freePort();
  const origin="http://127.0.0.1:"+port;
  const app=await buildApp({pool:db.pool,providers:[],origin,secureCookies:false,sessionSecret:password.repeat(3)});
  const address=await app.listen({host:"127.0.0.1",port:0});
  t.after(()=>app.close());
  await launchVite(t,address,port,origin);
  const browser=await chromium.launch({executablePath:resolveChromiumPath()});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1280,height:850}});
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.setDefaultTimeout(10000);
  assert.ok((await page.request.post(origin+"/api/v1/auth/login",{data:{email,password},headers:{origin}})).ok());
  const items=["Alpha","Beta"].map((sourceLabel,i)=>({
    id:"E"+i,title:"Source "+i,sourceLabel,platform:"web",documentId:String(i),excerpt:"Quote "+i,
    scopeId:"s",moduleId:"data",publishedAt:null,url:null,reason:"test",
    uses:[{evidenceId:"ref"+i,moduleId:"data",reason:"linked text",passage:"Quote "+i}]
  }));
  const pointEvidence=items.map((it,i)=>({label:it.title,studyId:"s",evidenceId:"ref"+i,total:1,snapshotOnly:true,savedEvidenceIds:[it.id]}));
  const chart={id:"tab",title:"Quarterly data",kind:"table",series:[],xLabels:[],unit:"posts",evidenceIds:["E0","E1"],pointEvidence,
    table:{columns:["RowID","Category","Title","Rate","Count","Reference"],rows:Array.from({length:125},(_,i)=>[
      "R"+String(i).padStart(3,"0"),"Online","取样样本 "+i+" with a long title",i+"%",i,i===1?"https://example.test/"+"z".repeat(120):"End"+i,
    ])}};
  const finding={kind:"observation",title:"Finding",text:"Recorded claim",evidenceIds:["E0"],metricIds:[],scopeIds:["s"]};
  const section={id:"data",title:"Sample",moduleId:"data",state:"ready",description:"",scopeId:"s",sampleCount:2,engineSource:"system",
    stateMessage:"",metrics:[],charts:[chart],warnings:["Sample only","Sample only。"],method:"Counting",evidenceIds:["E0","E1"],
    narrative:{heading:"Visible heading",summary:"Recorded claim",findings:[finding,finding],limitations:[]}};
  const {rows:[saved]}=await db.pool.query(
    `INSERT INTO report_document(owner_user_id,template,title,summary,evidence_json,sections_json,provenance_json)
      SELECT id,'industry','Industry report','Overview',$1::jsonb,$2::jsonb,$3::jsonb FROM app_user WHERE email=$4 RETURNING id`,
    [JSON.stringify(items),JSON.stringify([section]),JSON.stringify({language:"en",detailLevel:"compact"}),email]);
  await page.goto(origin+"/reports/"+saved.id);
  await page.locator('.rw-reader-toc nav a').first().click();
  await page.locator('.rw-mode-toggle').last().click();
  const onlineSort=page.locator('.rw-data th button').first();
  await onlineSort.click();
  await onlineSort.click();
  assert.equal(await page.locator('.rw-data tbody tr').first().locator('td').first().innerText(),"R124");
  await page.locator('.rw-data tbody tr').nth(123).getByRole('button').first().click();
  await page.locator('.rw-evidence-panel').getByText('Quote 1',{exact:true}).waitFor();
  await page.keyboard.press("Escape");
  await onlineSort.click();
  await page.setViewportSize({width:375,height:800});
  await page.locator('.rw-section-tools button').first().click();
  const combo=page.locator('.rw-source-pick select');
  await combo.selectOption({index:2});
  await page.getByText("1 / 2 snapshots",{exact:true}).waitFor();
  assert.equal(await page.locator(".rw-evidence-panel").getByText("Quote 1",{exact:true}).count(),1);
  assert.ok(await page.locator(".rw-evidence-panel").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await page.keyboard.press("Escape");
  await page.locator('.rw-filter input').fill("not-present");
  const online=await page.pdf({format:"A4",printBackground:true});
  assert.ok(online.length>10000);
  assert.equal(await page.locator(".rw-chapter").count(),0);
  const html=await page.request.get(origin+"/api/v1/reports/"+saved.id+"/export");
  assert.equal(html.status(),200);
  await page.goto('about:blank');
  await page.setContent(await html.text());
  await page.locator('#toc-mobile-toggle').click();
  await page.locator('[data-set-theme=dark]').click();
  await page.locator('#toc-nav a').first().click();
  assert.equal(await page.locator(".chart-card tbody tr").count(),125);
  const offlineSort=page.locator('.chart-card th button').first();
  await offlineSort.click();
  await offlineSort.click();
  await page.locator('.chart-card tbody tr').nth(123).getByRole('button').click();
  await page.locator('#drawer-body .ev-passage').filter({hasText:'Quote 1'}).first().waitFor();
  await page.keyboard.press("Escape");
  await offlineSort.click();
  await page.locator('.chart-hd button').first().click();
  await page.locator('#drawer-source').selectOption({index:2});
  assert.equal(await page.locator('#drawer-body .ev-item').count(),1);
  await page.keyboard.press("Escape");
  await page.locator('#report-search').fill('not-present');
  const offline=await page.pdf({format:"A4",printBackground:true});
  assert.ok(offline.length>10000);
  if(process.env.REPORT_PRINT_OUTPUT){
    await mkdir(process.env.REPORT_PRINT_OUTPUT,{recursive:true});
    await writeFile(path.join(process.env.REPORT_PRINT_OUTPUT,"online.pdf"),online);
    await writeFile(path.join(process.env.REPORT_PRINT_OUTPUT,"offline.pdf"),offline);
  }
  for(const [template,language,detailLevel] of [['commerce','zh','full'],['social','en','full'],['custom','zh','compact']]){
    const {rows:[copy]}=await db.pool.query(
      `INSERT INTO report_document(owner_user_id,template,title,summary,evidence_json,sections_json,provenance_json)
        SELECT owner_user_id,$1,title,summary,evidence_json,sections_json,$2 FROM report_document WHERE id=$3 RETURNING id`,
      [template,JSON.stringify({language,detailLevel}),saved.id]);
    await page.goto(origin+"/reports/"+copy.id);
    await page.locator('.rw-mode-toggle').nth(1).click();
    await page.locator('.rw-filter input').fill("R124");
    await page.locator('.rw-data tbody tr').last().waitFor();
    assert.equal(await page.locator('.rw-chapter').getByText('Recorded claim',{exact:true}).count(),1);
    assert.ok(await page.locator('.rw-reader-article').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    const exported=await page.request.get(origin+"/api/v1/reports/"+copy.id+"/export");
    assert.equal(exported.status(),200);
    await page.goto("about:blank");
    await page.setContent(await exported.text());
    await page.locator('#report-search').fill('R124');
    await page.locator('.chart-card tbody tr').last().waitFor();
    assert.equal(await page.locator('html').getAttribute('lang'),language==='en'?'en':'zh-CN');
    assert.ok(await page.locator('.paper').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  }
  assert.deepEqual(errors,[]);
});

test("browser: platform study keeps separate report and project identities on reload",async t=>{
  const db=await testDatabase();
  t.after(db.close);
  const password="isolated-reader-fixture",email="reader@example.test";
  await bootstrapOwner(db.pool,password,email);
  const port=await freePort();
  const origin="http://127.0.0.1:"+port;
  const app=await buildApp({pool:db.pool,providers:[],origin,secureCookies:false,sessionSecret:password.repeat(3),rateLimitMax:500});
  const address=await app.listen({host:"127.0.0.1",port:0});
  t.after(()=>app.close());
  await launchVite(t,address,port,origin);
  const browser=await chromium.launch({executablePath:resolveChromiumPath()});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1280,height:850}});
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.setDefaultTimeout(10000);
  assert.ok((await page.request.post(origin+"/api/v1/auth/login",{data:{email,password},headers:{origin}})).ok());
  const root='a'.repeat(32), x='b'.repeat(32), web='c'.repeat(32);
  function study(studyId:string,sourceMode:string,platforms:string[]){
    const count=4*platforms.length;
    return {studyId,sourceProfile:{sourceMode, sourceLabel:platforms.join(' + '), engine:"python_potion_worker", engineLabel:'Fixture',
      potionModelReady:false,rawDocuments:count,analyzedDocuments:count,isSampled:false,sampleCap:2000,timeRange:{from:null,to:null,activeDays:0},
      platformBreakdown:platforms.map(platform=>({platform,documents:4,sharePct:100/platforms.length})),impactNotes:[]},
      query:"ChatGPT",panels:[],guidedNextSteps:[],dataVersion:"v1",generatedAt:new Date().toISOString(),elapsedMs:1};
  }
  const brands=['AA','BB','CC','DD'].map((brand,i)=>({
    brand,documents:4-i,sov_share:(4-i)/10,coverage_rate:(4-i)/4,
  }));
  const metric={schema_version:'v1',state:'ready',reason:'',unit:'ratio',method:'fixture',study_id:x,data_version:'v1',
    selected_documents:4,elapsed_seconds:0,data:{brands,total_brand_mentions:10,denominator:4}};
  const xs={...study(x,'x_api',['x']),panels:[{schema_version:'v1',panel_id:'P13',scenario:'brands',title:'Brands',chart:'bar',study_id:x,
    metrics:[...['MI05','MI06'].map(metric_id=>({...metric,metric_id,title:metric_id})),
      {...metric,metric_id:'MI14',title:'Compare',state:'failed',reason:'Fixture failure',data:{}}]},
    {schema_version:'v1',panel_id:'P14',scenario:'brands',title:'Opinions',chart:'heatmap',study_id:x,
      metrics:[{...metric,metric_id:'MI19',title:'Opinions',data:{brands:brands.map(b=>b.brand),attributes:['sound'],
        cells:brands.map(({brand},i)=>({brand,attribute:'sound',documents:4,positive:4-i,negative:i,
          opinion_denominator:4,net_sentiment:(4-i*2)/4}))}}]},
    {schema_version:'v1',panel_id:'P12',scenario:'opportunities',title:'Prices',chart:'bar',study_id:x,
      metrics:[{...metric,metric_id:'MI24',title:'Prices',data:{cohorts:[{currency:'USD',amount_role:'paid',documents:3,observations:5,
        buckets:[{lower:10,upper:20,mentions:3,evidence_ref:{member_count:2}},
          {lower:20,upper:30,inclusive_upper:true,mentions:2,evidence_ref:{member_count:1}}]}]}}]}]};
  const ws=study(web,'info_stream',['web']);
  const parent={...study(root,'platforms',['web','x']),platformStudies:[{platform:'web',study:ws},{platform:'x',study:xs}]};
  for(const item of [xs,ws,parent]){
    const {sourceMode,platformBreakdown}=item.sourceProfile;
    await db.pool.query(`INSERT INTO report_explore_study(study_id,owner_user_id,source_mode,scope_hash,data_version,request_json,response_json)
      SELECT $1,id,$2,$1,'v1',$3,$4 FROM app_user WHERE email=$5`,[item.studyId,sourceMode,
      {query:item.query,platforms:platformBreakdown.map(p=>p.platform),sourceMode,profile:'fast'},item,email]);
  }
  const source=page.getByRole('group',{name:'分平台查看结果'}).getByRole('button',{name:/^X ·/});
  const goRoot=()=>page.goto(origin+'/explore?studyId='+root);
  const click=(name:RegExp)=>page.getByRole('button',{name}).click();
  const param=(name:string)=>new URL(page.url()).searchParams.get(name);
  const snapshot=page.getByRole('region',{name:'复用的研究快照'}).getByRole('listitem');
  await page.setViewportSize({width:390,height:844});
  await goRoot();
  await source.click();
  await page.reload();
  await page.getByRole('button',{name:/只报告 X/}).waitFor();
  assert.equal(await source.getAttribute('aria-pressed'),'true');
  await click(/^分析目录$/);
  await page.getByRole('searchbox',{name:'搜索分析项'}).fill('P13');
  await page.locator('[data-item="P13"]').click();
  const panel=page.locator('[data-panel-id="explore.P13"]');
  const measure=panel.getByLabel('品牌统计口径');
  await measure.selectOption('sov_share');
  await panel.getByText(/分母为全部品牌与原文的去重组合 · 10/).waitFor();
  await measure.selectOption('coverage_rate');
  await panel.getByText(/文档覆盖率 · 样本原文.* · 4/).waitFor();
  await panel.getByText('直接竞品对比',{exact:true}).click();
  await panel.getByText(/指标计算失败/).waitFor();
  assert.equal(await panel.locator('canvas').count(),0);
  await panel.getByText('共提网络',{exact:true}).click();
  await panel.getByText(/本次未计算该指标/).waitFor();
  for(const id of ['P14','P12']){
    await click(/^分析目录$/);
    await page.getByRole('searchbox',{name:'搜索分析项'}).fill(id);
    await page.locator('[data-item="'+id+'"]').click();
    const current=page.locator('[data-panel-id="explore.'+id+'"]');
    if(id==='P14'){
      await current.getByLabel('目标评价口径').selectOption('negativePct');
      await current.getByText(/负面率 .*分母只计/).waitFor();
    }else{
      await current.getByText('组内金额分布',{exact:true}).click();
      await current.getByText(/金额提及次数 .*独立原文篇数 · 5 \/ 3/).waitFor();
    }
  }
  await click(/只报告 X/);
  await page.waitForURL('**/reports/new?**');
  assert.equal(param('studyId'),x);
  await snapshot.first().waitFor();
  assert.equal(await snapshot.count(),1);
  assert.match(await snapshot.first().innerText(),/x · 4/);
  await goRoot();
  await source.click();
  await click(/保存为项目 · 全部平台/);
  await page.waitForURL('**/projects?**');
  const parentId=param('projectId');
  assert.ok(parentId);
  await page.reload();
  await source.click();
  await page.reload();
  await click(/生成研究报告 · 全部平台/);
  await page.waitForURL('**/reports/new?**');
  assert.equal(param('studyId'),root);
  await snapshot.first().waitFor();
  assert.equal(await snapshot.count(),2);
  assert.equal(param('projectId'),parentId);
  await goRoot();
  await source.click();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1));
  await page.route('**/explore/studies/'+x+'/project',r=>r.fulfill({status:503,json:{error:'unavailable'}}),{times:1});
  await click(/单独保存 X/);
  await click(/重试保存 · X/);
  await page.waitForURL('**/projects?**');
  const childId=param('projectId');
  assert.ok(childId && childId!==parentId);
  await page.reload();
  await page.getByRole('heading',{name:'已保存的分析'}).waitFor();
  assert.equal(await source.count(),0);
  for(const [id,studyId] of [[parentId,root],[childId,x]]){
    const {rows}=await db.pool.query("SELECT project_id FROM report_explore_study WHERE study_id=$1",[studyId]);
    assert.equal(rows[0]?.project_id,id);
  }
  assert.deepEqual(errors,[]);
});

test("browser: focused Explore narrows operators, resumes on reload and preserves the reviewed plan",async t=>{
  const db=await testDatabase();
  t.after(db.close);
  const password="isolated-reader-fixture",email="reader@example.test";
  await bootstrapOwner(db.pool,password,email);
  const port=await freePort();
  const origin="http://127.0.0.1:"+port;
  const app=await buildApp({pool:db.pool,providers:[],origin,secureCookies:false,sessionSecret:password.repeat(3),rateLimitMax:500});
  const address=await app.listen({host:"127.0.0.1",port:0});
  t.after(()=>app.close());
  await launchVite(t,address,port,origin);
  const browser=await chromium.launch({executablePath:resolveChromiumPath()});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1280,height:850}});
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.setDefaultTimeout(10000);
  assert.ok((await page.request.post(origin+"/api/v1/auth/login",{data:{email,password},headers:{origin}})).ok());
  const addPost = async (id: string, publishedAt: string, seenAt: string) => transaction(db.pool, async (client) => {
    const { rows: [source] } = await client.query<{ id: string; platform_id: string }>(
      `INSERT INTO collection_source(id,platform_id,primary_provider,label,target,content_kind,delivery_mode,created_at,updated_at)
       SELECT gen_random_uuid(),id,'twitterapis','V3 fixture',jsonb_build_object('type','search','query',$2::text),'post','pull',$1,$1
       FROM source WHERE code='x' RETURNING id,platform_id`, [seenAt, `Headphones ${id}`],
    );
    const item = batchItem(source.id, { platform: "x", kind: "post", externalId: id, title: "Headphones for meetings",
      text: "Headphones for meetings have different battery life and comfort.", url: `https://x.com/i/status/${id}`,
      publishedAt, fetchedAt: seenAt,
      platformDetails: { platform: "x", conversationId: id, isReply: false, isRepost: false, isQuote: false, sensitive: false } });
    item.observation = { ...item.observation, provider: "twitterapis", fetchedAt: seenAt, sourceObservedAt: null, metrics: {} };
    await commitContentBatch(client, { id: source.id, platformId: source.platform_id, platform: "x", provider: "twitterapis",
      contentKinds: ["post"] }, prepareContentBatch([item]), seenAt);
    return source.id;
  });
  await addPost("555000001","2026-01-01T00:00:00.000Z","2026-03-01T00:00:00.000Z");
  await page.goto(origin+'/explore?platform=x');
  await page.getByRole('textbox',{name:'研究关键词'}).fill('Headphones');
  await page.getByLabel('计算范围').selectOption('price');
  await page.getByText(/每个来源最多计算 4 项/).waitFor();
  await page.getByRole('button',{name:'高级设置',exact:true}).click();
  await page.getByText(/检索词与匹配规则/).click();
  await page.getByLabel('等价名称',{exact:true}).fill('Headset');
  await page.getByRole('button',{name:'应用检索条件',exact:true}).click();
  const analyze=async()=>{
    const response=page.waitForResponse(r=>r.url().endsWith('/explore/analyze')&&r.request().method()==='POST');
    await page.getByRole('button',{name:'开始探索',exact:true}).click();
    const reply=await response;
    assert.equal(reply.status(),200);
    const data=await reply.json();
    const request=reply.request().postDataJSON();
    assert.deepEqual(request.retrievalPlan.aliases,['Headset']);
    assert.equal(request.useModelTerms,false);
    await page.waitForURL('**/explore?**studyId='+data.studyId+'**');
    return {data,request};
  };
  const first=await analyze();
  assert.deepEqual(first.data.platformStudies[0].study.panels.map((p:{panel_id:string})=>p.panel_id),['P01','P02','P10','P12']);
  await page.getByText(/提交到结果首帧/).click();
  await page.getByText(/读取站内资料 .*ms/).first().waitFor();
  await page.goto(origin+'/explore?runId='+first.request.runId);
  await page.getByRole('button',{name:'查看研究结果'}).click();
  await page.waitForURL('**/explore?studyId='+first.data.studyId);
  await page.getByRole('button',{name:'更新分析',exact:true}).click();
  assert.equal(await page.getByLabel('计算范围').inputValue(),'price');
  await page.getByLabel('计算范围').selectOption('events');
  const second=await analyze();
  assert.deepEqual(second.data.platformStudies[0].study.panels.map((p:{panel_id:string})=>p.panel_id),['P01','P02','P07','P08']);
  assert.notEqual(first.data.studyId,second.data.studyId);
  assert.deepEqual(errors,[]);
});
