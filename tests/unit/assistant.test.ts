import assert from 'node:assert/strict';
import test from 'node:test';
import {assistantPath,pageTarget,parseSuggestion,planTurn} from '../../packages/contracts/src/assistant';

test('assistant stores only intentional page fields and separates study / report context',()=>{
  assert.equal(assistantPath('/auth/reset?token=a&email=b'),'/assistant');
  assert.equal(assistantPath('/reports?requestToken=a&view=list#access_token=b'),'/reports?view=list');
  assert.equal(assistantPath('/explore?studyId=s%0a&token=x&unused=unused&view=q'),'/explore?view=q&studyId=s');
  assert.equal(assistantPath('/explore?studyId=s%0d%0axx&token=a'),'/explore');
  assert.equal(assistantPath('https://other.test/reports'),'/assistant');
  assert.equal(assistantPath('/settings?tab=mcp&code=foo&state=xyz&client_id=abc'),'/settings?tab=mcp');
  assert.equal(pageTarget('/settings?studyId=snapshot').studyId,undefined);
  assert.equal(pageTarget('/explore?studyId=example&platform=x').studyId,'example');
});

test('assistant composes tools in dependency order and gives instructions precedence over writes',()=>{
  assert.deepEqual(planTurn('怎样使用这个页面，如何调研「电动牙刷」并生成报告？','/explore').tools,['guide']);
  const plan=planTurn('调研「电动牙刷」近 14 天，保存到项目并生成报告','/assistant');
  assert.deepEqual(plan.tools,['analyze','brief','save','generate']);
  assert.equal(plan.days,14);
  assert.equal(plan.topic,'电动牙刷');
  assert.deepEqual(planTurn('对比最近两份报告','/assistant').tools,['reports','compare']);
  assert.deepEqual(planTurn('本页能做什么？','/explore?studyId=study').tools,['guide']);
  assert.deepEqual(planTurn('读取本页简报','/ai?vendor=demo').tools,['ai']);
  assert.deepEqual(planTurn('读取本页简报','/app/feed?view=hot').tools,['news']);
  assert.deepEqual(planTurn('阅读证据','/assistant',undefined,true).tools,['brief','evidence']);
  assert.deepEqual(planTurn('查看我的自动化和剩余额度','/assistant').tools,['quota','schedules']);
});

test('model suggestions are data, never supply arbitrary operations or resource identities',()=>{
  for(const input of [null,'x',{}, {tools:['brief'],reportId:'unknown'}, {tools:['guide'],url:'https://bad.example'}, {tools:['transfer']},{tools:[]}]) {
    assert.equal(parseSuggestion(input),null);
  }
  const suggestion=parseSuggestion({tools:['generate','save','generate'],days:0})!;
  assert.equal(suggestion.days,undefined);
  assert.deepEqual(planTurn('出报告','/explore?studyId=owned',suggestion).tools,['brief','save','generate']);
});
