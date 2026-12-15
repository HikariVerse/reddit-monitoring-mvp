import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import test from 'node:test';
import {buildApp} from '../../apps/api/src/app';
import {bootstrapOwner} from '../../src/modules/access/sql';
import {testDatabase} from '../helpers/database';

test('investigation retrieves from the whole report, checks support, bills once, and stops immediately on lost access',async t=>{
  const db=await testDatabase();
  t.after(db.close);
  const origin='http://reader.test',email='reader@example.test',password='local-credential-isolated';
  await bootstrapOwner(db.pool,password,email);
  const {rows:[owner]}=await db.pool.query("UPDATE app_user SET role='viewer' WHERE email=$1 RETURNING id",[email]);
  const evidence=Array.from({length:32},(_,i)=>({
    id:'row '+i,sourceLabel:i%2?'Store':'Reviews',title:'Fictional accessory',
    excerpt:i===31?'Battery charge failed overnight. See https://example.test/test or call a.user@example.test.':'I like this case on my desk. Variant '+i,
    url:'https://example.test/'+i,publishedAt:'2026-01-01T12:00:00Z',
  }));
  const {rows:[report]}=await db.pool.query("INSERT INTO report_document(owner_user_id,template,title,summary,evidence_json) VALUES ($1,'custom','Demo','Summary',$2) RETURNING id",[owner.id,JSON.stringify(evidence)]);
  const raw:string[]=[];
  const provider=createServer(async(req,res)=>{
    let body='';
    for await(const chunk of req)body+=chunk.toString();
    raw.push(body);
    const request=JSON.parse(body);
    if(body.includes('revoke-now'))await db.pool.query('UPDATE report_document SET deleted_at=now() WHERE id=$1',[report.id]);
    const tool=request.tools?.length===1?'find_passages':'finish_retrieval';
    const call={id:'call_'+raw.length,type:'function',function:{name:tool,arguments:tool==='find_passages'?'{"keywords":"battery","goal":"relevant"}':'{}'}};
    const message=request.tools?{tool_calls:[call]}:{content:JSON.stringify(body.includes('strict source-support')?{supported:[0]}:{
      points:[{kind:'view',text:'有人反映夜间充电失败。',sources:[32]},{kind:'view',text:'无依据的结论',sources:[1]},{kind:'view',text:'无效引用',sources:[45]}]})};
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({choices:[{message}],usage:{prompt_tokens:100,completion_tokens:23,total_tokens:123}}));
  });
  await new Promise<void>(r=>provider.listen(0,'127.0.0.1',r));
  const address=provider.address();
  assert.ok(address&&typeof address==='object');
  t.after(()=>provider.close());
  const prev={...process.env};
  process.env.REPORT_LLM_BASE_URL='http://127.0.0.1:'+address.port+'/v1';
  process.env.REPORT_LLM_API_KEY='fake-model';
  process.env.REPORT_LLM_MODEL='fake-tool';
  t.after(()=>{for(const key of ['REPORT_LLM_BASE_URL','REPORT_LLM_API_KEY','REPORT_LLM_MODEL']){
    if(prev[key]===undefined)delete process.env[key];else process.env[key]=prev[key];
  }});
  const app=await buildApp({pool:db.pool,origin,secureCookies:false,sessionSecret:'investigation-local'.repeat(3),providers:[]});
  t.after(()=>app.close());
  const url=await app.listen({host:'127.0.0.1',port:0});
  const login=await app.inject({method:'POST',url:'/v1/auth/login',headers:{origin},payload:{email,password}});
  const headers={origin,'Content-Type':'application/json',cookie:login.headers['set-cookie']!.toString().split(';')[0]};
  const quota=async()=>(await app.inject({url:'/v1/access/subscription',headers})).json();
  const input={kind:'report',id:report.id,question:'电池表现怎么样？'};
  const local=await app.inject({method:'POST',headers,url:'/v1/assistant/passages',payload:input});
  assert.equal(local.statusCode,200,local.body);
  assert.equal(local.json().samples[0].number,32);
  assert.equal(local.json().catalog,32);
  assert.doesNotMatch(local.body,/https:|@example/);
  assert.equal((await quota()).features.assistant.used,0);
  assert.equal(raw.length,0);
  const payload={...input,confirmed:true,operationId:randomUUID()};
  const run=async(body:object)=>{
    const response=await fetch(url+'/v1/assistant/investigate',{method:'POST',headers,body:JSON.stringify(body)});
    assert.equal(response.status,200);
    assert.match(response.headers.get('content-type')! ,/application\/x-ndjson/);
    assert.match(response.headers.get('cache-control')!,/no-store/);
    return (await response.text()).trim().split('\n').map(line=>JSON.parse(line));
  };
  const result=await run(payload);
  assert.deepEqual(result.map(e=>e.stage),['catalog','select','retrieve','select','write','verify','check','complete'],JSON.stringify(result));
  assert.equal(raw.length,4);
  assert.equal(JSON.parse(raw[1]).messages.at(-1).role,'tool');
  assert.match(raw[1],/Battery/);
  for(const request of raw){
    assert.equal(request.includes(report.id),false);
    assert.doesNotMatch(request,/a.user@example|example\.test\/test|#evidence/);
  }
  const final=result.at(-1).result;
  assert.deepEqual(final.points,[{kind:'view',text:'有人反映夜间充电失败。',sources:[32]}]);
  assert.equal(final.samples.length,1);
  assert.equal(final.samples[0].href,'/reports/'+report.id+'#evidence=row%2031');
  assert.equal((await quota()).assistantTokens.known,492);
  assert.equal((await run(payload)).at(-1).stage,'error');
  assert.equal(raw.length,4);
  assert.equal((await quota()).features.assistant.used,1);
  const revoked=await run({...payload,question:'revoke-now',operationId:randomUUID()});
  assert.equal(raw.length,5);
  assert.equal(revoked.at(-1).stage,'error');
  assert.doesNotMatch(JSON.stringify(revoked),/Battery|Summary|row%|user@example/);
  assert.equal((await quota()).features.assistant.used,2);
  assert.equal((await app.inject({method:'POST',headers,url:'/v1/assistant/passages',payload:input})).statusCode,404);
});
