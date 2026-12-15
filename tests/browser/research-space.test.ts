import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { projectChanges } from '../../src/modules/projects/changes';
import { mkdir } from 'node:fs/promises';
import test from 'node:test';
import { chromium } from 'playwright';
import { commitContentBatch, prepareContentBatch } from '../../src/modules/content/index';
import { transaction } from '../../src/storage/db';
import { batchItem } from '../helpers/content-batch-fixtures';
import { bootstrapOwner } from '../../src/modules/access/sql';
import { buildApp } from '../../apps/api/src/app';
import { testDatabase } from '../helpers/database';
import { freePort, launchVite, resolveChromiumPath } from '../helpers/browser-runtime';

test('research space handles real task states and preserves project context', async t => {
  const db = await testDatabase();
  t.after(db.close);
  const password='isolated-space-test', email='research@example.test';
  await bootstrapOwner(db.pool,password,email);
  const port=await freePort(), origin='http://127.0.0.1:'+port;
  const app=await buildApp({pool:db.pool,providers:[],origin,secureCookies:false,sessionSecret:password.repeat(3),rateLimitMax:500});
  const address=await app.listen({host:'127.0.0.1',port:0});
  t.after(()=>app.close());
  await launchVite(t,address,port,origin);
  const browser=await chromium.launch({executablePath:resolveChromiumPath()});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  page.setDefaultTimeout(16000);
  const errors:string[]=[];
  page.on('pageerror',e=>errors.push(e.message));


  const post=async(path:string,data:object)=>{
    const res=await page.request.post(origin+'/api/v1'+path,{data,headers:{origin}});
    assert.equal(res.status(),200,await res.text());
    return res.json();
  };
  await post('/auth/login',{email,password});
  const {id}=await post('/projects',{name:'轻量通勤耳机',description:'核对佩戴舒适度、降噪和通话体验，比较改款前后的口碑。',datasetMode:'batch',visibility:'private',sourceIds:[],filter:{}});
  const source=(await db.pool.query(`INSERT INTO collection_source(id,platform_id,primary_provider,label,target,content_kind,delivery_mode,created_at,updated_at)
    SELECT gen_random_uuid(),id,'twitterapis','Commuter audio notes','{"type":"account","account":"example"}','post','pull',NOW(),NOW() FROM source WHERE code='x' RETURNING id,platform_id`)).rows[0];
  const batchIds:string[]=[];
  for(const label of ['通勤体验与环境噪声','近三月佩戴体验对比','售后与更换配件']){
    const batch=await db.pool.query("INSERT INTO collection_batch(id,collection_source_id,label,visibility) VALUES(gen_random_uuid(),$1,$2,'shared') RETURNING id",[source.id,label]);
    await db.pool.query('INSERT INTO monitor_project_batch(project_id,batch_id) VALUES($1,$2)',[id,batch.rows[0].id]);
    batchIds.push(batch.rows[0].id);
  }
  const ago=(days:number)=>new Date(Date.now()-days*86400000).toISOString();
  const contentIds:string[]=[];
  await db.pool.query('UPDATE monitor_project_batch SET added_at=$2 WHERE batch_id=$1',[batchIds[0],ago(10)]);
  for(const [index,title] of ['上一期降噪实测','耳挂配件更换指南','通勤长时间佩戴反馈'].entries()){
    const externalId=String(555008000+index),fetchedAt=ago(index===0?9:0.1);
    await transaction(db.pool,async client=>{
      const item=batchItem(source.id,{platform:'x',kind:'post',externalId,title,text:'Commuter earbuds and office calls',
        publishedAt:ago(index===2?1:14),fetchedAt,url:'https://x.com/i/status/'+externalId,
        platformDetails:{platform:'x',conversationId:externalId,isReply:false,isRepost:false,isQuote:false,sensitive:false}});
      item.observation={...item.observation,provider:'twitterapis',fetchedAt,sourceObservedAt:null,metrics:{}};
      await commitContentBatch(client,{id:source.id,platformId:source.platform_id,platform:'x',provider:'twitterapis',contentKinds:['post']},prepareContentBatch([item]),fetchedAt);
    });
    const cid=(await db.pool.query('SELECT id FROM content WHERE external_id=$1',[externalId])).rows[0].id;
    contentIds.push(cid);
    await db.pool.query('INSERT INTO collection_batch_item VALUES($1,$2)',[batchIds[index],cid]);
    if(index===0)await db.pool.query('INSERT INTO collection_batch_item VALUES($1,$2)',[batchIds[2],cid]);
  }
  await db.pool.query("UPDATE collection_batch b SET item_count=(SELECT COUNT(*) FROM collection_batch_item i WHERE i.batch_id=b.id) WHERE b.id=ANY($1::uuid[])",[batchIds]);
  const changes=async(category:string,offset=0)=>page.request.get(origin+'/api/v1/projects/'+id+'/changes?'+new URLSearchParams({from:ago(7),to:ago(0),offset:String(offset),category}));
  const response=await changes('all');
  assert.equal(response.status(),200,await response.text());
  const stats=await response.json();
  assert.deepEqual([stats.current,stats.previous,stats.published,stats.older,stats.undated],[2,1,1,1,0]);
  assert.deepEqual(stats.platforms,[{platform:'x',current:2,previous:1}]);
  assert.equal((await (await changes('older')).json()).items[0].id,contentIds[1]);
  assert.equal((await (await changes('previous')).json()).items[0].id,contentIds[0]);
  assert.equal((await (await changes('all',2)).json()).items.length,0);
  for(const [title,kind,state,label] of [
    ['充电仓反馈','report','canceled','已由用户取消'],
    ['地铁真无线耳机','report','pure_data_ready','已生成纯数据报告'],
    ['长时间佩戴','report','needs_action','没有满足日期要求的资料'],
    ['通话体验','analysis','analyzing','正在核验来源'],
  ]){
    await db.pool.query(`INSERT INTO report_run(owner_user_id,project_id,template,title,scope_hash,plan_json,state,stage_label,step_progress_json,error_code)
      SELECT id,$2,'commerce',$3,$3,$4,$5,$6,$7,$8 FROM app_user WHERE email=$1`,
      [email,id,title,{projectId:id,topic:title,executionKind:kind,primarySource:'project',sections:[]},state,label,
        state==='analyzing'?{stageIndex:2,totalStages:3}: {},state==='needs_action'?'research_no_usable_material':null]);
  }
  const report=(await db.pool.query(`INSERT INTO report_document(owner_user_id,project_id,run_id,template,title,scope_json,mode)
    SELECT owner_user_id,project_id,id,template,title,'{"scopes":[]}','pure_data' FROM report_run WHERE state='pure_data_ready'
    RETURNING id,run_id`)).rows[0];
  await db.pool.query('UPDATE report_run SET report_id=$1 WHERE id=$2',[report.id,report.run_id]);
  const project=(view:string)=>origin+'/projects?view='+view+'&projectId='+id;
  const capture=async(name:string)=>{
    const folder=process.env.RESEARCH_SPACE_CAPTURES;
    if(!folder)return;
    await mkdir(folder,{recursive:true});
    await page.screenshot({path:folder+'/'+name+'.png'});
  };
  const check=async(name:string)=>{
    await capture(name);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name);
  };
  for(const width of [1440,390]){
    await page.setViewportSize({width,height:width===390?844:900});
    await page.goto(project('summary'));
    await page.getByRole('region',{name:'近期动态'}).getByText('通话体验').waitFor();
    const batch=page.getByRole('button',{name:/近三月佩戴体验对比/});
    await batch.waitFor();
    await page.getByRole('button',{name:'核对原文'}).waitFor();
    await check('summary-'+width);
    await page.getByRole('button',{name:'核对原文'}).click();
    await page.getByRole('button',{name:'补入旧文 1'}).click();
    const older=page.getByRole('button',{name:/耳挂配件更换指南/});
    await older.waitFor();
    await older.scrollIntoViewIfNeeded();
    await check('changes-'+width);
    await older.click();
    await page.getByRole('dialog').getByText(/耳挂配件更换指南/).first().waitFor();
    await page.getByRole('button',{name:'关闭阅读抽屉'}).first().click();
    await page.getByRole('dialog').waitFor({state:'hidden'});
    await page.getByRole('button',{name:'补入旧文 1',pressed:true}).waitFor();
    if(width===1440){
      await page.getByRole('button',{name:/标记已核对至/}).click();
      await page.reload();
      await page.getByLabel('核对时段').selectOption('checkpoint');
      await page.getByRole('button',{name:'核对原文'}).click();
      await page.getByRole('button',{name:'本期新增 0'}).waitFor();
      await page.getByRole('button',{name:'清除核对记录'}).click();
      await page.getByRole('button',{name:'本期新增 2'}).waitFor();
    }
    await page.getByRole('button',{name:'收起明细'}).click();
    await batch.click();
    await page.locator('tr[aria-current=true]').getByText('近三月佩戴体验对比').waitFor();
    await check('batches-'+width);
    await page.getByRole('searchbox',{name:'搜索项目批次'}).fill('降噪');
    await page.getByText('没有匹配的项目批次。').waitFor();
    await page.getByRole('button',{name:/清除筛选/}).click();
    await page.getByRole('tab',{name:'概览',exact:true}).click();
    await page.getByRole('region',{name:'近期动态'}).getByRole('button',{name:'全部任务'}).click();
    await page.waitForURL(project('my-jobs'));
    await page.getByRole('progressbar',{name:'当前阶段'}).waitFor();
    await page.getByText('纯数据已就绪',{exact:true}).waitFor();
    await page.getByText('已取消',{exact:true}).last().waitFor();
    await check('tasks-'+width);
    await page.getByRole('tab',{name:/后台分析/}).click();
    await page.reload();
    await page.getByText('通话体验',{exact:true}).waitFor();
    assert.equal(await page.getByText('充电仓反馈',{exact:true}).count(),0);
    await page.getByRole('tab',{name:/全部任务/}).click();
    if(width===1440){
      await page.getByRole('button',{name:/需处理/}).click();
      await page.getByRole('button',{name:'查看处理方式'}).click();
      await page.getByRole('button',{name:'复制为草稿并调整条件'}).waitFor();
    } else {
      await page.getByRole('button',{name:'查看报告',exact:true}).click();
      await page.waitForURL(origin+'/reports/'+report.id);
    }
  }
  const studyId='d'.repeat(32);
  const study={studyId,sourceProfile:{sourceMode:'project_content',sourceLabel:'Project',engine:'python_potion_worker',
    engineLabel:'Fixture',potionModelReady:false,rawDocuments:13,analyzedDocuments:12,isSampled:false,sampleCap:2000,
    timeRange:{from:null,to:null,activeDays:0},platformBreakdown:[{platform:'x',documents:12,sharePct:100}],impactNotes:[]},
    query:'通话体验',panels:[],guidedNextSteps:[],dataVersion:'v1',generatedAt:ago(15),elapsedMs:1};
  await db.pool.query(`INSERT INTO report_explore_study(study_id,owner_user_id,project_id,source_mode,scope_hash,data_version,request_json,response_json)
    SELECT $1,id,$2,'project_content',$1,'v1',$3,$4 FROM app_user WHERE email=$5`,[studyId,id,
    {query:study.query,platforms:['x'],projectId:id,sourceMode:'project_content',profile:'fast',researchAccess:{onlineDocumentIds:contentIds.slice(1)}},study,email]);
  for(const [key,ids] of [['e',contentIds.slice(0,2)],['f',['00000000-0000-4000-8000-000000000000']]] as const){
    const earlier=key.repeat(32);
    await db.pool.query(`INSERT INTO report_explore_study(study_id,owner_user_id,project_id,source_mode,scope_hash,data_version,request_json,response_json,created_at)
      SELECT $1,id,$2,'project_content',$1,'v1',$3,$4,NOW()-INTERVAL '2 days' FROM app_user WHERE email=$5`,[earlier,id,
      {query:study.query,platforms:['x'],projectId:id,sourceMode:'project_content',profile:'fast',researchAccess:{onlineDocumentIds:ids}},
      {...study,studyId:earlier,generatedAt:ago(23),sourceProfile:{...study.sourceProfile,analyzedDocuments:6}},email]);
  }
  const history=await page.request.get(origin+'/api/v1/explore/projects/'+id+'/history');
  assert.equal(history.status(),200,await history.text());
  const entries=(await history.json()).studies;
  assert.deepEqual(entries.map((s:{studyId:string})=>s.studyId),[studyId,'e'.repeat(32)]);
  assert.equal(JSON.stringify(entries).includes(contentIds[0]),false);
  assert.equal(entries[1].samePlan,true);
  assert.deepEqual(entries[1].overlap,{added:1,retained:1,absent:1});
  const items=(from:string)=>page.request.get(origin+'/api/v1/explore/projects/'+id+'/history/items?'+new URLSearchParams({from,to:studyId,group:'added',offset:'0'}));
  assert.equal((await items('f'.repeat(32))).status(),403);
  assert.equal((await items('x'.repeat(32))).status(),404);
  await db.pool.query(`UPDATE report_run SET state='ready',stage_label='已保存研究',step_progress_json=$1,finished_at=NOW(),updated_at=NOW()
    WHERE title='通话体验'`,[{studyId,analyzedDocuments:12}]);
  await page.setViewportSize({width:1440,height:900});
  await page.goto(project('summary'));
  await page.getByRole('button',{name:'打开已保存分析'}).waitFor();
  await page.getByText(/快照保存后新增 3 份启用批次/).waitFor();
  await check('summary-snapshot');
  await page.getByRole('button',{name:'对比历史分析'}).click();
  const diff=page.getByRole('region',{name:'在线候选资料变化'});
  for(const [label,title] of [['新增 1','通勤长时间佩戴反馈'],['重合 1','耳挂配件更换指南'],['未再纳入 1','上一期降噪实测']]){
    await diff.getByRole('button',{name:label}).click();
    await diff.getByRole('button',{name:new RegExp(title)}).waitFor();
  }
  await check('history');
  await page.setViewportSize({width:390,height:844});
  await diff.scrollIntoViewIfNeeded();
  await check('history-mobile');
  await page.setViewportSize({width:1440,height:900});
  await page.getByRole('button',{name:'收起对比'}).click();
  await page.getByRole('button',{name:'复用结果生成报告'}).click();
  await page.waitForURL('**/reports/new?**');
  const params=new URL(page.url()).searchParams;
  assert.equal(params.get('studyId'),studyId);
  assert.equal(params.get('projectId'),id);
  await page.getByRole('region',{name:'复用的研究快照'}).waitFor();
  assert.deepEqual(errors,[]);

  const access={userId:randomUUID(),email:'other@example.test',role:'viewer' as const,clientKind:'browser' as const,
    sessionId:randomUUID(),scopes:[],allowedSourceIds:[source.id]};
  const window={from:ago(7),to:ago(0),category:'all' as const,offset:0};
  await assert.rejects(projectChanges(db.pool,access,id,window),{statusCode:404});
  await assert.rejects(projectChanges(db.pool,access,id,{...window,from:ago(367)}),{statusCode:422});
  await db.pool.query("UPDATE monitor_project SET visibility='shared' WHERE id=$1",[id]);
  assert.equal((await projectChanges(db.pool,{...access,allowedSourceIds:[]},id,window)).current,0);
  await db.pool.query("UPDATE collection_batch SET visibility='private' WHERE id=$1",[batchIds[1]]);
  const visible=await projectChanges(db.pool,access,id,window);
  assert.deepEqual(visible.items.map(row=>row.id),[contentIds[2]]);
  await db.pool.query("UPDATE monitor_project_batch SET status='disabled' WHERE batch_id=$1",[batchIds[2]]);
  assert.equal((await projectChanges(db.pool,access,id,window)).current,0);
  const sourceProject=randomUUID();
  await db.pool.query("INSERT INTO monitor_project (id,name,visibility) VALUES ($1,'visible sources','shared')",[sourceProject]);
  await db.pool.query("INSERT INTO monitor_project_source VALUES($1,$2)",[sourceProject,source.id]);
  const sources=await projectChanges(db.pool,access,sourceProject,window);
  assert.deepEqual(sources.items.map(row=>row.id),[contentIds[2]]);
  assert.equal(sources.batchMode,false);
  await db.pool.query("UPDATE content SET availability='removed' WHERE id=$1",[contentIds[2]]);
  assert.equal((await projectChanges(db.pool,access,sourceProject,window)).current,0);
  await assert.rejects(projectChanges(db.pool,{...access,allowedSourceIds:[]},sourceProject,window),{statusCode:404});
});
