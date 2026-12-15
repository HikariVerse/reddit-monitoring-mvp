import test from 'node:test';
import assert from 'node:assert/strict';
import {guideFor,guidePath,guideSection,lessons,relatedLessons,searchLessons} from '../../apps/web/src/lib/fieldGuide';
import {chapters} from '../../apps/web/src/lib/guideChapters';
import {assistantPath,planTurn} from '../../packages/contracts/src/assistant';

test('product guides use valid local actions and group articles consistently',()=>{
  assert.ok(lessons.length>=19);
  assert.equal(new Set(lessons.map(l=>l.id)).size,lessons.length);
  for(const l of lessons) {
    assert.equal(guideFor(guidePath(l)),l);
    assert.ok(relatedLessons(l).every(other=>other?.id&&other!==l));
    assert.match(l.path,/^\/(?!\/)/);
    assert.equal(l.steps.length,3);
    assert.ok(chapters[l.id]?.length);
    const ids=chapters[l.id].map(c=>c.id);
    assert.equal(ids.length,new Set(ids).size);
    for (const c of chapters[l.id]) {
      assert.equal(guideSection(l,c.id).answer,c.answer);
      assert.equal(assistantPath(guidePath(l,c.id)),guidePath(l,c.id));
      if(c.action)assert.match(c.action[1],/^\/(?!\/)/);
      if(c.code?.label.includes('JSON'))assert.doesNotThrow(()=>JSON.parse(c.code!.source));
    }
  }
});

test('product search and assistant citations find the answer in the correct chapter',()=>{
  for(const [q,section] of [['MCP','mcp'],['OAuth','mcp/oauth'],['如何创建报告','reports/create'],
    ['报告生成了，为什么没有收到邮件？','automation/mail'],['如何对照两份报告？','reports/compare'],
    ['我的额度什么时候重置','quota/reset'],['为什么图表数小于总命中','methods/population'],['409','troubleshooting/quota']]){
    const top=searchLessons(q)[0];
    assert.equal([top.lesson.id,top.part].filter(Boolean).join('/'),section,q);
  }
  assert.equal(guideFor('/reports/runs/abc').id,'tasks');
  assert.equal(guideFor('/settings?tab=members').id,'members');
  assert.equal(guideFor('/sources?tab=models').id,'operations');
  assert.equal(guideFor('/projects?view=reports').id,'reports');
  assert.equal(assistantPath('/docs?guide=mcp&part=oauth&token=secret'),'/docs?guide=mcp&part=oauth');
  assert.equal(assistantPath('/reports?part=oauth'),'/reports');
  assert.deepEqual(planTurn('如何创建报告','/reports').tools,['guide']);
  assert.deepEqual(planTurn('为什么没有收到邮件？','/settings?tab=automation').tools,['guide']);
});
