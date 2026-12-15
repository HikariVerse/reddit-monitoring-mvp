import assert from 'node:assert/strict';
import test from 'node:test';
import {chromium} from 'playwright';
import {buildApp} from '../../apps/api/src/app';
import {bootstrapOwner} from '../../src/modules/access/sql';
import {createCredentialVault} from '../../src/modules/collection/credentials';
import {freePort,launchVite,resolveChromiumPath} from '../helpers/browser-runtime';
import {testDatabase} from '../helpers/database';

test('browser: triage source jobs offline, review budgets, return and protect completed inputs',async t=>{
  const db=await testDatabase();
  t.after(db.close);
  const email='operator@example.test',password='test-operations-offline-only';
  await bootstrapOwner(db.pool,password,email);
  await db.pool.query("UPDATE source_provider_budget SET enabled=false");
  const {rows:[source]}=await db.pool.query(
    `INSERT INTO collection_source(id,platform_id,primary_provider,label,target,content_kind,delivery_mode,created_at,updated_at)
     SELECT gen_random_uuid(),id,'twitterapis','Support desk','{"type":"search","query":"Headphones"}','post','pull',NOW(),NOW() FROM source WHERE code='x' RETURNING id`);
  const {rows:[job]}=await db.pool.query(
    `INSERT INTO source_collection_job(id,collection_source_id,status,purpose,operation,provider,from_at,to_at,
       page_size,max_pages,next_run_at,created_at,error,request_json,result_summary,provider_state)
     VALUES(gen_random_uuid(),$1,'failed','collect','radar','twitterapis',now()-interval '1 hour',now(),20,1,now(),now(),
       'HTTP 401 Authorization: Bearer do-not-show','{"password":"do-not-show"}','{"warning":"api_key=do-not-show"}',
       '{"phase":"unknown","cursor":"do-not-show"}') RETURNING id`,[source.id]);
  const {rows:[push]}=await db.pool.query(
    `INSERT INTO source_collection_job(id,collection_source_id,status,purpose,operation,provider,next_run_at,created_at)
     VALUES(gen_random_uuid(),$1,'failed','ingest','ingest','external_ingest',now(),now()) RETURNING id`,[source.id]);
  const port=await freePort();
  const origin='http://127.0.0.1:'+port,sessionSecret='isolated-operations'.repeat(3);
  const credentialVault=createCredentialVault(db.pool,sessionSecret,{SOURCE_NETWORK_ENABLED:'false'});
  await credentialVault.reload();
  const app=await buildApp({pool:db.pool,providers:[],origin,secureCookies:false,sessionSecret,credentialVault});
  const address=await app.listen({host:'127.0.0.1',port:0});
  t.after(()=>app.close());
  await launchVite(t,address,port,origin);
  const browser=await chromium.launch({executablePath:resolveChromiumPath()});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:390,height:844}});
  await page.route("**/*",r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  page.setDefaultTimeout(12000);
  const post=(url:string,data:object)=>page.request.post(origin+'/api/v1/'+url,{data,headers:{origin}});
  assert.ok((await post('auth/login',{email,password})).ok());
  const path='source-jobs/'+job.id;
  const read=await page.request.get(origin+'/api/v1/'+path);
  assert.equal(read.status(),200);
  assert.doesNotMatch(await read.text(),/do-not-show|lease_token|ingest_key/);
  assert.equal((await post('source-jobs/'+push.id+'/retry',{})).status(),409);
  assert.equal((await post(path+'/retry',{})).status(),409);
  await page.goto(origin+'/sources?tab=sources&domain=research&section=jobs&sourceId='+source.id);
  await page.getByRole('button',{name:'任务详情 · '+job.id.slice(0,8)}).click();
  const dialog=page.getByRole('dialog',{name:/任务详情/});
  await dialog.getByText('Provider returned HTTP 401').waitFor();
  assert.equal(new URL(page.url()).searchParams.get('jobId'),job.id);
  const retry=dialog.getByRole('button',{name:'重试任务'});
  assert.ok(await retry.isDisabled());
  await dialog.getByRole('button',{name:'核对渠道预算'}).click();
  await page.getByRole('heading',{name:'系统渠道预算'}).waitFor();
  await page.getByRole('button',{name:/返回任务/}).click();
  await dialog.getByRole('button',{name:'核对供应商凭证'}).click();
  const vendor=page.getByRole('region',{name:'TwitterAPIs',exact:true});
  await vendor.getByLabel(/设置 \/ 轮换密钥/).fill('fixture-not-an-account-key');
  await vendor.getByRole('button',{name:'保存密钥'}).click();
  await vendor.getByText(/密钥已保存/).waitFor();
  await vendor.getByRole('button',{name:'本地校验'}).click();
  await vendor.getByText(/服务端已加载密钥/).waitFor();
  page.once('dialog',d=>void d.accept());
  await vendor.getByRole('button',{name:'撤销后台密钥'}).click();
  await vendor.getByText(/已撤销后台密钥/).waitFor();
  await page.getByRole('button',{name:/返回任务/}).click();
  await dialog.getByRole('checkbox').check();
  await retry.click();
  await dialog.getByText(/状态 · queued/).waitFor();
  await dialog.getByRole('button',{name:'取消任务'}).click();
  await dialog.getByText(/状态 · cancelled/).waitFor();
  await dialog.getByRole('button',{name:'关闭任务详情'}).click();
  await page.getByLabel('按任务状态筛选').selectOption('cancelled');
  await page.reload();
  assert.equal(await page.getByLabel('按任务状态筛选').inputValue(),'cancelled');
  await page.getByRole('button',{name:'详情',exact:true}).click();
  await dialog.getByText(/状态 · cancelled/).waitFor();
  await db.pool.query("UPDATE source_collection_job SET status='succeeded' WHERE id=$1",[job.id]);
  for(const action of ['cancel','retry','continue']) assert.equal((await post(path+'/'+action,{})).status(),409);
  assert.equal((await db.pool.query('SELECT status FROM source_collection_job WHERE id=$1',[job.id])).rows[0].status,'succeeded');
});
