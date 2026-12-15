import assert from "node:assert/strict";
import test from "node:test";
import type {DecisionReport,ReportCase} from "../../packages/contracts/src/report-purpose";
import {renderStandaloneReportHtml} from "../../src/modules/reports/html-export";
import type {ReportEvidenceItem,ReportSectionData} from "../../src/modules/reports/types";

const sample:ReportCase={
  evidenceId:'A',title:'【模拟】换电池等待时间',quote:'I waited <3 days & "<script>alert(1)</script>".',
  highlights:['<3 days &','<3','<script>','not in this quote'],tone:'observed',
  reason:'明确提及等待时间。',label:'维修经历',
};
const brief:DecisionReport={
  version:1,purpose:'issues',status:'partial',question:'哪些维修问题先查？',
  headline:'先确认实际维修等待时间',basis:'一条原文描述等待，无法判断是否普遍。',
  action:'向维修点核实排期。',missing:'还缺实际受理时间。',
  groups:[{title:'维修时长',description:'保留原句',items:[sample]},{title:'空白章节',description:'',items:[]}],
  coverage:[{scopeId:'s',label:'reddit',reviewed:2,available:5,matched:1,complete:false,basis:'手动勾选'}],
  nextSteps:['向维修点核实排期。','区分送修与收件日期。'],method:['逐条阅读。'],limitations:['仅含模拟样本。'],
};

function render(changes:Partial<DecisionReport>={},evidence:Partial<ReportEvidenceItem>={},ids=['A']){
  const row:ReportEvidenceItem={
    id:'A',scopeId:'s',moduleId:'executive_summary',title:sample.title,excerpt:sample.quote,
    sourceLabel:'站内资料',platform:'reddit',publishedAt:'2026-12-12T07:08:09Z',
    url:'https://example.test/item?a=1&b=2',documentId:'internal-private',reason:'原始记录',...evidence,
  };
  const section:ReportSectionData={
    id:'s',moduleId:'executive_summary',title:'内部模板',description:'',scopeId:'s',
    state:'ready',stateMessage:'',engineSource:'internal-engine',unit:'',denominatorLabel:'',
    sampleCount:2,metrics:[],charts:[],evidenceIds:ids,method:'',warnings:[],decision:{...brief,...changes},
  };
  return renderStandaloneReportHtml({
    id:'hidden-id',title:'查证 <img src=x onerror="bad()">',subtitle:'',template:'commerce',mode:'pure_data',
    summary:'internal summary',createdAt:'2026-12-15T05:00:00Z',provenance:{model:'private-model'},sections:[section],
    scopes:[],evidence:[row,{...row,id:'unrelated',title:'禁止外泄',excerpt:'private'}],
  },{scriptNonce:'never-used'});
}

test('offline decision has one copy of the exact quote, readable actions, safe citations and printable anchors',()=>{
  const html=render();
  assert.match(html,/default-src 'none'/);
  assert.match(html,/script-src 'none'/);
  assert.match(html,/@media print/);
  assert.doesNotMatch(html,/<(?:script|img|iframe|link|object|embed|form|svg)\b|url\(|@import|private|hidden-id|never-used|internal|内部模板|空白章节|禁止外泄/i);
  assert.match(html,/查证 &lt;img src=x onerror=&quot;bad\(\)&quot;&gt;/);
  assert.match(html,/<mark>&lt;3 days &amp;<\/mark>/);
  assert.match(html,/<mark>&lt;script&gt;<\/mark>/);
  assert.doesNotMatch(html,/not in this quote/);
  assert.match(html,/href="https:\/\/example\.test\/item\?a=1&amp;b=2"/);
  assert.match(html,/noopener noreferrer/);
  assert.equal(html.match(/向维修点核实排期。/g)?.length,1);
  assert.equal(html.match(/<blockquote>/g)?.length,1);
  for(const [,anchor] of html.matchAll(/href="#([^"]+)"/g))assert.ok(html.includes('id="'+anchor+'"'));
  for(const text of ['核查 2 / 5','部分核查','含模拟资料','定向选样','维修经历','明确提及等待时间。','还缺实际受理时间。']){
    assert.ok(html.includes(text),text);
  }
  assert.ok(html.indexOf('向维修点核实排期。')<html.indexOf('<blockquote>'));
  assert.ok(html.indexOf('逐条阅读。')>html.indexOf('<blockquote>'));
});

test('no credentials, unsafe URL, missing membership or unsupported quotation can leak',()=>{
  for(const url of ['javascript:alert(1)','file:///etc/passwd','https://user:secret@localhost/', 'data:text/html,x',null]){
    const html=render({},{url});
    assert.doesNotMatch(html,/href="(?!#)|secret|passwd|javascript:/);
    assert.match(html,/无原文链接/);
  }
  for(const html of [render({},{id:'different'}),render({},{},[]),render({},{excerpt:'different'})]){
    assert.match(html,/无法核对引文/);
    assert.doesNotMatch(html,/换电池|受理时间|example.test|alert/);
  }
});

test('empty evidence and missing order data do not create empty evidence sections or pretend rates',()=>{
  const html=render({purpose:'return_rate',status:'missing_data',groups:[],question:'订单退货率上升了吗？',
    headline:'无法判断退货率变化',basis:'仅有讨论样本。',action:'补齐同批订单与退货记录。',missing:'缺少订单总数与退货时间。'});
  assert.match(html,/缺少必要数据/);
  assert.match(html,/不能作为订单退货率的分母/);
  assert.match(html,/先核对订单/);
  assert.doesNotMatch(html,/<blockquote>|<article|#group-|NaN|undefined/);
  const none=render({status:'insufficient',groups:[],coverage:[],nextSteps:[],limitations:[],method:[]});
  assert.match(none,/证据不足/);
  assert.doesNotMatch(none,/<nav|<table|<ol>|<ul>|<section/);
});

test('digest cites each approved document once, leaves out research-only prompts and skips empty groups',()=>{
  const group=brief.groups[0];
  const html=render({purpose:'digest',status:'results',question:'',groups:[group,group],action:'',missing:'',nextSteps:[]});
  assert.match(html,/检索简报/);
  assert.equal(html.match(/<blockquote>/g)?.length,1);
  assert.doesNotMatch(html,/优先核查|仍缺什么|研究问题|后续核查/);
});
