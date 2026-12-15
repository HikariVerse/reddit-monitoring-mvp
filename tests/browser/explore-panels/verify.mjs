// No network calls. Run from the repository root, pass --synthetic for CI without private archives.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {chromium} from 'playwright'
import {build} from '../../../apps/web/node_modules/vite/dist/node/index.js'
import {corpus} from './fixtures.mjs'
import {checkPicture,checkRows} from './checks.mjs'
import {expected,assertRows} from './expected.mjs'
let target
const source=`
import { createRoot } from "react-dom/client"
import { ExplorePanelCard } from "/src/components/explore/ExplorePanelCard.tsx"
import * as ec from "echarts/core"
import '/src/styles/workbench-ui.css'
import '/src/styles/tokens.css'
import '/src/styles/global.css'
import '/src/styles/workbench.css'
import '/src/styles/explore.css'
window.ec=ec
const root=createRoot(document.getElementById("root"))
window.opened=[]
window.draw=panel=>root.render(<ExplorePanelCard panel={panel} key={panel.panel_id+window.study.query} query={window.study.query} question={window.study.retrieval?.purpose} calendar={window.study.panels.find(p=>p.panel_id==='P01')?.metrics.find(m=>m.metric_id==='SL01')?.data} sourceProfile={window.study.sourceProfile} onOpenEvidence={id=>window.opened.push(id)} />)
const create=URL.createObjectURL
URL.createObjectURL=blob=>{window.file=blob.text();return create.call(URL,blob)}
HTMLAnchorElement.prototype.click=function(){window.format=this.download.split('.').pop();if(window.format==='png')window.file=this.href}
`
const input=path.resolve('apps/web/src/verify.tsx').replaceAll('\\','/')
const {output}=await build({root:path.resolve('apps/web'),logLevel:'error',plugins:[{name:'mount',enforce:'pre',resolveId(id){if(id===input)return id},load(id){if(id===input)return source},
 transform(s,id){
 if(id.endsWith('/ExplorePanelCard.tsx'))return s.replace('import { AnalysisChartCard }','import { AnalysisChartCard as Original }').replace('const view = built.customBody','window.built=built; const view = built.customBody')+'\nfunction AnalysisChartCard(props){window.bound=props;return <Original {...props}/>}'
 if(id.endsWith('/AnalysisChartCard.tsx')) return s.replace('source.src=dataUrl','window.sourceImage=dataUrl;source.src=dataUrl')
 }}],build:{write:false,minify:false,rollupOptions:{input}}})
const browser=await chromium.launch({headless:true,channel:process.env.PANEL_BROWSER || (process.platform==='win32'?'msedge':undefined)})
try{
 const p=await browser.newPage({locale:'zh-CN',reducedMotion:'reduce',viewport:{width:1040,height:850}})
 p.setDefaultTimeout(4500)
 await p.route('**/*',r=>{
   const u=new URL(r.request().url())
   if(u.hostname!=='offline.invalid')return r.abort()
   if(u.pathname==='/')return r.fulfill({contentType:'text/html',body:'<!doctype html><html lang="zh-CN"><meta charset="utf-8"><body class="wb-body"><div id="root" class="wb-app" style="padding:12px"></div>'+output.filter(x=>x.fileName.endsWith('.css')).map(x=>'<link rel="stylesheet" href="/'+x.fileName+'">').join('')+'<script type="module" src="/'+output.find(x=>x.isEntry).fileName+'"></script></body></html>'})
   const file=output.find(f=>'/'+f.fileName===u.pathname)
   return file?r.fulfill({contentType:file.fileName.endsWith('.css')?'text/css':'application/javascript',body:file.source||file.code}):r.abort()
 })
 const errors=[]
 p.on('pageerror',e=>errors.push(e.name))
 await p.goto('http://offline.invalid/')
 const results=[]
 const menu=p.getByRole('button',{name:'导出',exact:true})
 const tick=async()=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)))))
 async function save(type){
  await p.evaluate(()=>{window.format=null;window.file=null})
  await menu.click()
  await p.getByRole('menuitem',{name:new RegExp(type.toUpperCase())}).click()
  await p.waitForFunction(type=>window.format===type,type)
  await tick()
 }
 async function verify(name,panel,tab,i=0){
   await tick()
   const test={name,panel,tab,i}
   process.stdout.write([name,panel,tab,i].join(' ')+' ')
   const chartButton=p.getByText('图表',{exact:true}),tableButton=p.getByText('数据表格',{exact:true})
   const view=target.views.find(v=>v.id===panel&&v.title===tab)
   if(view){
     const {rows,refs}=await p.evaluate(()=>({rows:window.bound.rows.map(r=>window.bound.columns.map(c=>r[c.key])),refs:window.bound.rowEvidenceIds}))
     assertRows(view,rows,refs)
     assert.ok(!await menu.isDisabled(),tab)
     test.rawMembers=true
   }
   if(await menu.isDisabled()){console.log('empty');results.push({...test,empty:true});return}
   if(panel==='P01' && tab.endsWith('按日')){
     const output=await p.evaluate(()=>{
       const rows=window.bound.rows
       const group=label=>rows.filter(r=>r.window===label)
       const first=group('前 7 天'),last=group('后 7 天')
       if(!first.length && !last.length)return null
       if(first.length!==7 || last.length!==7)throw Error('unexpected window size')
       const sum=a=>a.reduce((s,r)=>s+r.documents,0)
       return sum(last)-sum(first)
     })
     if(tab==='归档全量命中按日'||!await p.getByText('归档全量命中',{exact:true}).count())assert.equal(output,target.weekly)
     if(name==='synthetic'){
       assert.equal(output,tab.startsWith('归档')?98:49)
       const note=await p.locator('.analysis-view-note').innerText()
       assert.ok(note.includes('完整时段峰值 2026-09-15'))
       assert.ok(note.includes('+'+output+' 条'))
       if(tab.startsWith('归档')){
         assert.equal(await p.evaluate(()=>window.built.option.series[0].data.at(-1).symbol),'diamond')
       }
     }
     test.weekly=output
   }
   if(await chartButton.count()){
    await chartButton.click()
    await tick()
    const matrix=await p.locator('.feedback-grid').count()
    if(matrix){
      test.matrix=await p.evaluate(()=>{
       window.opened=[]
       const buttons=[...document.querySelectorAll('.feedback-grid button')]
       buttons.forEach(b=>{
         b.click()
         const index=window.bound.rows.findIndex(r=>[r.product,r.attribute,r.polarity+' '+r.documents].join(' · ')===b.ariaLabel)
         if(index<0 || window.opened.at(-1)!==window.bound.rowEvidenceIds[index])throw Error('matrix binding mismatch')
       })
       if(window.opened.some(id=>!window.study.verified[id])||window.opened.length!==buttons.length)throw Error('invalid matrix')
       return buttons.length
      })
    }else{
      await p.locator('canvas').first().waitFor()
      await tick()
      await save('png')
      Object.assign(test,await p.evaluate(checkPicture))
    }
    await tableButton.click()
    await tick()
   }
   for(const format of ['csv','txt']){
    await save(format)
    Object.assign(test,await p.evaluate(checkRows,format))
    if(name==='synthetic' && tab==='归档全量命中按日'){
      assert.ok(await p.evaluate(async()=>(await window.file).includes('2026-09-16 UTC')))
    }
   }
   console.log(JSON.stringify(test))
   results.push(test)
 }
 const list=process.argv.slice(2).map(a=>a.replace('--',''))
 for(const name of list.length? list : ['synthetic']){
  assert.match(name,/^[\w-]+$/)
  const study=corpus(name)
  target=expected(study)
  const info={name,core:study.sourceProfile.analyzedDocuments,groups:Object.keys(study.verified).length,members:Object.values(study.verified).reduce((a,b)=>a+b,0),version:study.selectionVersion,targets:study.targetFactsVersion,weekly:target.weekly}
  console.log(info)
  await p.evaluate(data=>{window.study=data},study)
  for (const {panel_id:id} of study.panels) {
   if(process.env.PANEL && !process.env.PANEL.split(',').includes(id))continue
   await p.evaluate(id=>window.draw(window.study.panels.find(x=>x.panel_id===id)),id)
   await tick()
   await menu.waitFor()
   const pick=s=>p.getByText(s,{exact:true}).first()
   const labels=await p.locator('[data-slot=toggle-group-item]').allTextContents()
   const tabs=labels.filter(l=>!['图表','数据表格','归档全量命中','核心样本'].includes(l))
   for(const v of target.views.filter(v=>v.id===id))assert.equal(tabs.includes(v.title),v.rows.length>0,v.title)
   if(id==='P01'){
    for(const scope of labels.includes('归档全量命中')?['归档全量命中','核心样本']:['核心样本']){
     if(labels.includes(scope))await pick(scope).click()
     for(const tab of tabs.filter(l=>l.startsWith('按'))){await pick(tab).click();await verify(name,id,scope+tab)}
    }
    if(tabs.includes('归档检索命中率')){await pick('归档检索命中率').click();await verify(name,id,'归档检索命中率')}
   }else{
    const distributions=id==='P12' ? (study.panels.find(p=>p.panel_id===id).metrics.find(m=>m.metric_id==='MI24')?.data.cohorts||[])
      .filter(c=>c.buckets?.length>1) : []
    for (const tab of tabs.length?tabs:['default']){
     if(tab!=='default')await pick(tab).click()
     await tick()
     if(id==='P12' && tab==='组内金额分布'){
       const next=p.getByRole('button',{name:'下一金额组'})
       assert.equal(!!await next.count(),distributions.length>1)
       for(const [j,group] of distributions.entries()){
         if(j)await next.click()
         await tick()
         const rows=await p.evaluate(()=>window.bound.rows.map(r=>r.mentions))
         assert.deepEqual(rows,group.buckets.map(b=>b.mentions))
         await verify(name,id,tab,j)
       }
       continue
     }
     const select=p.locator('select')
     const n=await select.locator('option').count()
     for(let i=0;i<Math.max(1,n);i++){
       if(n)await select.selectOption({index:i})
       await verify(name,id,tab,i)
     }
     if(id==='P12' && tab==='价格分组'){
       assert.equal(n,0)
       const drill=p.locator('[data-open-distribution]')
       assert.equal(await drill.count(),distributions.length)
       for(let j=distributions.length-1;j>=0;j--){
         await drill.nth(j).click()
         await tick()
         assert.deepEqual(await p.evaluate(()=>window.bound.rows.map(r=>r.mentions)),distributions[j].buckets.map(b=>b.mentions))
         await pick('价格分组').click()
         await tick()
       }
     }
    }
    if(id==='P07' && await p.locator('input[type=checkbox]').count()){
      await p.locator('input[type=checkbox]').click()
      await verify(name,id,'仅异常')
    }
   }
  }
  const current=results.filter(r=>r.name===name)
  assert.ok(current.length>0)
  if(name==='synthetic' && !process.env.PANEL){
    for(const tab of ['归档检索命中率','变化贡献','仅异常','未满足需求','组内金额分布','直接竞品对比','用户变通方案']){
      assert.ok(current.some(r=>r.tab===tab && r.csv && r.txt && r.rows>0),tab)
    }
    assert.ok(current.some(r=>r.tab==='组内金额分布' && r.points===4 && r.anchored===3 && r.png))
    assert.ok(current.some(r=>r.tab==='变化贡献' && r.points===2 && r.anchored===2 && r.secondary===2 && r.png))
  }
  if(process.env.PANEL_RESULTS){
    fs.mkdirSync(process.env.PANEL_RESULTS,{recursive:true})
    fs.writeFileSync(path.join(process.env.PANEL_RESULTS,name+'.json'),JSON.stringify({info,errors,results:current},null,2))
  }
 }
 assert.deepEqual(errors,[])
}finally{await browser.close()}
