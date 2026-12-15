import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import test from 'node:test';
import { chromium } from 'playwright';
import { bootstrapOwner } from '../../src/modules/access/sql';
import { buildApp } from '../../apps/api/src/app';
import { testDatabase } from '../helpers/database';
import { freePort, launchVite, resolveChromiumPath } from '../helpers/browser-runtime';

test('brief questions change the delivery but retain the original study and project', async t=>{
  const db=await testDatabase();
  t.after(db.close);
  const password='isolated-purpose-test',email='brief@example.test';
  await bootstrapOwner(db.pool,password,email);
  const port=await freePort(),origin='http://127.0.0.1:'+port;
  const app=await buildApp({pool:db.pool,providers:[],origin,secureCookies:false,sessionSecret:password.repeat(3),rateLimitMax:500});
  const address=await app.listen({host:'127.0.0.1',port:0});
  t.after(()=>app.close());
  await launchVite(t,address,port,origin);
  const browser=await chromium.launch({executablePath:resolveChromiumPath()});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const errors:string[]=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(14000);
  const post=async(path:string,data:object)=>{
    const res=await page.request.post(origin+'/api/v1'+path,{data,headers:{origin}});
    assert.equal(res.status(),200,await res.text());
    return res.json();
  };
  await post('/auth/login',{email,password});
  const {id}=await post('/projects',{name:'跑鞋试穿反馈',datasetMode:'batch',visibility:'private',sourceIds:[],filter:{}});
  const studyId='d'.repeat(32), query='running shoes';
  const returns='什么问题导致了已观察到的退货？';
  const remedies='买家实际试过什么补救办法，效果如何？';
  const study={studyId,sourceProfile:{sourceMode:'project_content',sourceLabel:'Reddit',engine:'python_potion_worker',
    engineLabel:'Fixture',potionModelReady:false,rawDocuments:32,analyzedDocuments:32,isSampled:false,sampleCap:2000,
    timeRange:{from:'2026-08-01',to:'2026-10-31',activeDays:20},platformBreakdown:[{platform:'reddit',documents:32,sharePct:100}],impactNotes:[]},
    query,panels:[],guidedNextSteps:[],dataVersion:'v1',generatedAt:new Date().toISOString(),elapsedMs:1};
  await db.pool.query(`INSERT INTO report_explore_study(study_id,owner_user_id,project_id,source_mode,scope_hash,data_version,request_json,response_json)
    SELECT $1,id,$2,'project_content',$1,'v1',$3,$4 FROM app_user WHERE email=$5`,[studyId,id,
    {query,purpose:returns,platforms:['reddit'],projectId:id,sourceMode:'project_content',profile:'fast'},study,email]);
  const entry=origin+'/reports/new?studyId='+studyId+'&projectId='+id;
  let checks=0;
  page.on('request',req=>{if(req.url().includes('/resources/discover')||req.url().includes('/explore/analyze')) checks++;});
  // Stop at the submission boundary. Neither analysis models nor collection providers run.
  await page.route('**/reports/runs',route=>route.request().method()==='POST'
    ? route.fulfill({status:422,json:{error:'intercepted'}}) : route.continue());
  const capture=async(name:string)=>{
    const folder=process.env.BRIEF_CAPTURES;
    if(folder){await mkdir(folder,{recursive:true});await page.screenshot({path:folder+'/'+name+'.png'});}
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,name);
  };
  const question=page.getByRole('textbox',{name:'你想确认什么？'});
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  const postRun=async(label:string)=>{
    const sent=page.waitForRequest(r=>r.method()==='POST'&&r.url().endsWith('/reports/runs'));
    await button(label).click();
    const body=(await sent).postDataJSON();
    assert.equal(body.skipLlm,true);
    assert.equal(body.useModelTerms,false);
    for(const key of ['sections','collectionActions','tracking','retrievalPlan','englishQuery'])assert.equal(body[key],undefined,key);
    return body;
  };
  for(const [name,prompt] of [['returns',returns],['remedies',remedies],['rate','订单退货率有没有上升？'],['results','只导出检索结果']]){
    await page.goto(entry);
    assert.equal(await question.inputValue(),returns);
    if(name==='results') await button('只导出检索结果').click();
    else await question.fill(prompt);
    await page.getByRole('region',{name:'复用的研究快照'}).getByText(query).waitFor();
    if(name==='rate')await page.getByText(/需要各期同口径的订单数和退货数/).waitFor();
    assert.equal(await page.getByRole('group',{name:'澄清研究目的'}).count(),0);
    await capture(name);
    const body=await postRun(name==='results'?'生成检索简报':'生成问题短报');
    assert.equal(body.primarySource,'explore_study');
    assert.equal(body.delivery,name==='results'?'results':'decision');
    assert.equal(body.focus,prompt);
    assert.equal(body.question,prompt);
    assert.equal(body.projectId,id);
    assert.equal(body.reuseStudyId,studyId);
    assert.equal(body.topic,query);
  }
  await page.setViewportSize({width:390,height:844});
  await page.goto(entry);
  await question.fill('退货');
  const clarify=page.getByRole('group',{name:'澄清研究目的'});
  await clarify.waitFor();
  assert.equal(await clarify.getByRole('button').count(),2);
  assert.equal(await button('生成问题短报').isDisabled(),true);
  await capture('ambiguity-mobile');
  await clarify.getByRole('button',{name:returns}).click();
  assert.equal(await question.inputValue(),returns);
  assert.equal(await button('生成问题短报').isEnabled(),true);
  await capture('ready-mobile');
  await button('保存草稿').click();
  await page.getByText(/草稿已保存/).waitFor();
  const draft=(await db.pool.query('SELECT id FROM report_draft LIMIT 1')).rows[0];
  await page.goto(origin+'/reports/new?draftId='+draft.id);
  await page.getByRole('region',{name:'复用的研究快照'}).waitFor();
  assert.equal(await question.inputValue(),returns);
  await button('标准报告 · 设置统计章节').click();
  await page.getByLabel('报告详略').waitFor();
  assert.equal(checks,0);
  await page.goto(origin+'/reports');
  await page.getByRole('textbox',{name:'研究问题或研究主题'}).fill(remedies);
  await button('开始研究').click();
  assert.equal(await question.inputValue(),remedies);
  await page.getByRole('textbox',{name:'研究关键词'}).fill(query);
  await capture('search-mobile');
  await page.getByLabel('资料范围',{exact:true}).selectOption(id);
  await page.getByRole('region',{name:'复用的研究快照'}).waitFor();
  assert.equal(await question.inputValue(),remedies);
  assert.equal(new URL(page.url()).searchParams.get('studyId'),studyId);
  assert.equal(checks,0);
  await page.goto(origin+'/reports/new');
  await question.fill('只导出结果');
  await page.getByRole('heading',{name:'整理检索结果'}).waitFor();
  await page.getByRole('textbox',{name:'研究关键词'}).fill(query);
  await button('核对资料范围').waitFor();
  await page.goto(origin+'/reports/new?template=industry');
  await page.getByLabel('创建研究报告步骤').waitFor();
  assert.equal(await button('生成问题短报').count(),0);
  assert.deepEqual(errors,[]);
});
