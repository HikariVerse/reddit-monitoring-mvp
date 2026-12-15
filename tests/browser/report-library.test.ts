import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import test from 'node:test';
import { chromium } from 'playwright';
import { buildApp } from '../../apps/api/src/app';
import { bootstrapOwner } from '../../src/modules/access/sql';
import { freePort,launchVite,resolveChromiumPath } from '../helpers/browser-runtime';
import {testDatabase} from '../helpers/database';

test('report library keeps a cross-page comparison, citation and scoped assistant in sync',{timeout:90000},async t=>{
  const db=await testDatabase();
  t.after(db.close);
  const email='journey@example.test',password='fixture-journey-only';
  await bootstrapOwner(db.pool,password,email);
  const scope={
    id:'one',sourceKind:'stories',sourceLabel:'行业快讯',query:'智能耳机',
    range:{from:'2026-03-01T00:00:00Z',to:'2026-03-08T00:00:00Z',activeDays:5},matchedCount:32,matchedUnit:'篇',
    matchedStatus:'exact',analyzedCount:24,analyzedUnit:'件',samplingNote:'窗口内去重事件',engineLabel:'Stories',dataVersion:'v1',
  };
  const chapter={
    id:'executive_summary',moduleId:'stories',title:'要点',description:'本期事件',scopeId:'one',state:'ready',stateMessage:'已处理',
    engineSource:'Stories',unit:'件',denominatorLabel:'窗口内去重事件',sampleCount:24,method:'按标题与链接去重',
    metrics:[{id:'events',label:'新品发布',value:9,formatted:'9',unit:'件',evidenceIds:['EV-1']}],
    charts:[],evidenceIds:['EV-1'],warnings:[],
  };
  const evidence={id:'EV-1',scopeId:'one',moduleId:'stories',title:'发布会',excerpt:'开放式耳机本周发布。',sourceLabel:'行业快讯',
    platform:'web',publishedAt:'2026-03-06T00:00:00Z',url:null,documentId:'test-doc',reason:'本周发布记录'};
  await db.pool.query(`INSERT INTO report_document(owner_user_id,template,title,summary,scope_json,sections_json,evidence_json,created_at,mode)
    SELECT id,'industry','耳机跟踪 · 第 '||n||' 期','本期收录消费电子行业动态，从原始报道中梳理产品发布和渠道反馈。',$1,
    jsonb_set(jsonb_set($2,'{0,metrics,0,value}',to_jsonb(n)),'{0,metrics,0,formatted}',to_jsonb(n::text)),$3,
    '2026-04-01'::timestamptz-n * interval '1 day','pure_data'
    FROM app_user,generate_series(1,14)n WHERE email=$4`,[JSON.stringify({scopes:[scope]}),JSON.stringify([chapter]),JSON.stringify([evidence]),email]);
  const port=await freePort();
  const origin='http://127.0.0.1:'+port;
  const app=await buildApp({pool:db.pool,origin,providers:[],secureCookies:false,sessionSecret:'isolated-research-browser'.repeat(2)});
  const address=await app.listen({host:'127.0.0.1',port:0});
  t.after(()=>app.close());
  await launchVite(t,address,port,origin);
  const browser=await chromium.launch({executablePath:resolveChromiumPath()});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1440,height:960},reducedMotion:'reduce'});
  const errors:string[]=[];
  page.setDefaultTimeout(15000);
  page.on('pageerror',e=>errors.push(e.message));
  const dir='output/playwright/product-journey';
  const capture=async(name:string)=>{
    if(!process.env.FIELD_SCREENSHOTS)return;
    await mkdir(dir,{recursive:true});
    await page.screenshot({path:dir+'/'+name+'.png',animations:'disabled'});
  };
  const fit=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  const login=await page.request.post(origin+'/api/v1/auth/login',{data:{email,password},headers:{origin}});
  assert.equal(login.status(),200);
  await page.goto(origin+'/reports?view=list');
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  await page.getByRole('searchbox',{name:'搜索研究报告'}).fill('耳机');
  await page.waitForURL(/q=/);
  await page.getByRole('combobox',{name:'分析方式'}).selectOption('pure_data');
  await page.getByRole('checkbox',{name:'对照 耳机跟踪 · 第 1 期',exact:true}).check();
  await capture('library');
  await button('下一页').click();
  await page.getByRole('checkbox',{name:'对照 耳机跟踪 · 第 14 期',exact:true}).check();
  await button('开始对照').click();
  await page.locator('.rl-measure').waitFor();
  const pair=page.url();
  assert.ok(pair.includes('compare=')&&pair.includes('before='));
  await capture('pair');
  await button('页面助手').click();
  await button('对照已选报告').click();
  await page.getByRole('button',{name:/打开报告对照/}).waitFor().catch(async e=>{await capture('pair-assistant');throw e;});
  await page.locator('dialog.fg-drawer').getByRole('button',{name:/耳机跟踪 · 第 14 期/}).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:/A 新品发布 1 件 核对引用/}).click();
  await page.getByText('引用快照 · EV-1',{exact:true}).first().waitFor();
  await page.keyboard.press('Escape');
  await button('返回我的报告').click();
  await page.waitForURL(pair);
  await page.locator('.rl-measure').waitFor();
  await page.setViewportSize({width:390,height:844});
  await fit();
  await capture('pair-mobile');
  await button('返回报告列表').click();
  await page.getByRole('link',{name:/耳机跟踪 · 第 14 期/}).waitFor();
  await fit();
  await capture('library-mobile');
  await button('删除报告 耳机跟踪 · 第 14 期').click();
  await page.getByRole('dialog').getByRole('button',{name:'取消'}).click();
  assert.equal((await db.pool.query('SELECT count(*)::int n FROM report_document WHERE deleted_at IS NULL')).rows[0].n,14);
  await button('删除报告 耳机跟踪 · 第 14 期').click();
  await button('确认删除').click();
  await page.getByText('已删除报告。').waitFor();
  await page.goto(pair);
  await page.getByText('需同时拥有两份报告的读取权限').waitFor();
  assert.equal(await page.locator('.rl-measure').count(),0);
  assert.deepEqual(errors,[]);
});
