import assert from 'node:assert/strict';
import test from 'node:test';
import {investigate} from '../../src/modules/assistant/investigate';
import {rankPassages,cleanExcerpt,type EvidencePack} from '../../src/modules/assistant/passages';
import {readReportLlmConfig} from '../../src/modules/reports/llm';
import {highlightedWords,readInvestigation} from '../../apps/web/src/lib/evidenceReading';

const packet:EvidencePack={title:'Demo',fingerprint:'test',sampled:false,groups:2,
  passages:['New case.', 'The fit is comfortable.', 'However the battery failed overnight.', 'I prefer a red case.']
    .map((text,i)=>({number:i+1,text,source:i===3?'B':'A',href:'/reports/demo'}))};
const config=readReportLlmConfig(null,{REPORT_LLM_BASE_URL:'http://127.0.0.1:8000',REPORT_LLM_API_KEY:'fake',REPORT_LLM_MODEL:'demo'});
const search={id:'tool1',type:'function',function:{name:'find_passages',arguments:JSON.stringify({goal:'relevant',keywords:'battery'})}};

test('local lookup bridges Chinese and English, diversifies sources, preserves date and hides contact fields',()=>{
  const p=rankPassages(packet.passages,'续航反馈','relevant',1)[0];
  assert.equal(p.number,3);
  assert.equal(rankPassages(packet.passages,'','alternative',1)[0].number,3);
  assert.deepEqual(rankPassages(packet.passages,'','broaden',2,new Set([1])).map(p=>p.number),[2,4]);
  assert.deepEqual(highlightedWords(p.text,p.matches),['However the ','battery',' failed overnight.']);
  assert.deepEqual(highlightedWords('aaabb',['(a+)+','[','*','(.*)?']),['aaabb']);
  assert.equal(cleanExcerpt('2025-04-05 www@example.org +86 123 4567 8901 https://example.test sk-abcdefgjklmn'),'2025-04-05 … … … …');
});
test('unknown tools, unauthorized arguments, invalid envelopes and duplicate ids never receive passages',async()=>{
  for(const calls of [
    [search,search], [{...search,function:{...search.function,name:'send_message'}}],
    [{...search,id:'call\nsecond'}],[{...search,function:{...search.function,arguments:'{"keywords":"x","goal":"relevant","scope":"all"}'}}],
    [{...search,function:{name:'finish_retrieval',arguments:'{}'}}],[undefined],null,[],
  ]){
    let seen=0;
    await assert.rejects(investigate(packet,'where',config,()=>{},async(_url,opts)=>{
      seen++;
      assert.doesNotMatch(String(opts!.body),/The fit|However the battery|I prefer a red/);
      return Response.json({choices:[{message:{tool_calls:calls}}],usage:{prompt_tokens:10,completion_tokens:20,total_tokens:30}});
    }),/未授权|未收到|可核验/);
    assert.equal(seen,1);
  }
});
test('a cancelled investigation cannot dispatch a second step or settle a preflight as spent',async()=>{
  const controller=new AbortController();
  const events:string[]=[];
  const budget={reserve:async()=>({settle:async()=>{events.push('settle')},release:async()=>{events.push('release')}})};
  await assert.rejects(investigate(packet,'question',{...config,budget,signal:controller.signal,
    beforeRequest:async()=>{controller.abort()}},()=>{},async()=>{throw new Error('network')}),/abort/i);
  assert.deepEqual(events,['release']);
  const stop=new AbortController();
  const collect:string[]=[];
  let dispatched=0;
  await assert.rejects(investigate(packet,'test',{...config,signal:stop.signal},e=>{
    collect.push(e.stage);
    if(e.stage==='retrieve')stop.abort();
  },async()=>{
    dispatched++;
    return Response.json({choices:[{message:{tool_calls:[search]}}],usage:{prompt_tokens:2,completion_tokens:3}});
  }));
  assert.equal(dispatched,1);
  assert.deepEqual(collect,['select','retrieve']);
});
test('streamed progress survives partial UTF8 frames, disconnects, and explicit denial',async()=>{
  const parse=(body:string)=>{
    const bytes=new TextEncoder().encode(body);
    return new Response(new ReadableStream({start(c){
      for(const byte of bytes)c.enqueue(Uint8Array.of(byte));
      c.close();
    }}),{headers:{'Content-Type':'application/x-ndjson; charset=utf-8'}});
  };
  const events:string[]=[];
  const result=await readInvestigation(parse('{"stage":"select","round":1}\n{"stage":"complete","result":{"points":[{"text":"摘录核查"}]}}'),e=>events.push(e.stage));
  assert.equal(result.points[0].text,'摘录核查');
  assert.deepEqual(events,['select']);
  await assert.rejects(readInvestigation(parse('{"stage":"error","message":"无权读取"}\n'),()=>{}),/无权读取/);
  await assert.rejects(readInvestigation(parse('{"stage":"check"}\n'),()=>{}),/连接中断/);
});
