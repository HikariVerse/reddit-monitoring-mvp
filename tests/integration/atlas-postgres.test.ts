import assert from 'node:assert/strict'
import test from 'node:test'
import {randomUUID} from 'node:crypto'
import {testDatabase} from '../helpers/database'
import {bootstrapOwner} from '../../src/modules/access/sql'
import {pointEvidence} from '../../src/modules/research/points'
import {pruneExpiredExploreStudies} from '../../src/modules/reports/sql'
import {registerPoints} from '../../src/modules/research/service'
import {runMigrations} from '../../src/storage/schema/run-migrations'

test('Atlas checks principal, source version, expiry, exact intersection, pagination and cascade on every read',async t=>{
 const db=await testDatabase()
 t.after(()=>db.close())
 const {pool}=db
 await bootstrapOwner(pool,'local-tests-only-atlas')
 const user=(await pool.query('SELECT id FROM app_user')).rows[0].id
 const id='atlas_'+randomUUID()
 const src={available:true,sourceId:randomUUID(),version:'v1'}
 const hash='f'.repeat(64)
 const doc={evidence:['a','b','c'].map(ref=>({ref,body:'🌿 quote',date:'2026-10-14',thread:'t',source:ref})),
   facts:['a','b','c'].map(ref=>({id:ref,ref,thread:'t',at:2,quote:'quote'}))}
 await pool.query("INSERT INTO report_explore_study(study_id,owner_user_id,source_mode,scope_hash,data_version,request_json,response_json) VALUES($1,$2,'archive',$3,'v1','{}','{}')",[id,user,hash])
 await pool.query("INSERT INTO research_artifact(study_id,schema_version,engine_version,acl_digest,input_digest,result_digest,disposition,manifest,knowledge) VALUES($1,'1','atlas-2.1',$2,$2,$2,'partial',$3,$4)",[id,hash,{version:'v1',source:src.sourceId},doc])
 const rows:any[]=[{refs:['a','b'],n:1},{refs:['b','c'],n:1}]
 const add=()=>registerPoints(pool,id,doc,{test:{operator:'audit',rows,filters:{}}})
 await Promise.all([add(),add()])
 await runMigrations({pool})
 const read=(userId=user,archive=src,intersectEvidenceIds:string[]=[],offset=0)=>pointEvidence(pool,userId,{studyId:id,evidenceId:rows[0].point.evidenceId,intersectEvidenceIds,offset,limit:1},archive)
 const p=await read()
 assert.equal(p.total,2)
 assert.equal(p.items[0].document_id,'a')
 assert.equal((await read(user,src,[],1)).items[0].document_id,'b')
 const common=await read(user,src,[rows[1].point.evidenceId])
 assert.equal(common.total,1)
 assert.equal(common.items[0].document_id,'b')
 await assert.rejects(read(randomUUID()))
 await assert.rejects(read(user,{...src,available:false}))
 await assert.rejects(read(user,{...src,version:'v2'}))
 await assert.rejects(read(user,src,['ax_unknown']))
 await pool.query("UPDATE report_explore_study SET expires_at=now()-interval '1 minute' WHERE study_id=$1",[id])
 await assert.rejects(read())
 const child='atlas_'+randomUUID()
 await pool.query("INSERT INTO report_explore_study(study_id,owner_user_id,source_mode,scope_hash,data_version,request_json,response_json) VALUES($1,$2,'archive',$3,'v1','{}','{}')",[child,user,hash])
 await pool.query("INSERT INTO research_artifact(study_id,parent_study_id,schema_version,engine_version,acl_digest,input_digest,result_digest,disposition,manifest,knowledge) VALUES($1,$2,'1','atlas-2.1',$3,$3,$3,'partial','{}','{}')",[child,id,hash])
 await pool.query("UPDATE report_explore_study SET expires_at=now()-interval '2 hours' WHERE study_id=$1",[id])
 assert.equal(await pruneExpiredExploreStudies(pool),1)
 assert.equal((await pool.query("SELECT parent_study_id FROM research_artifact WHERE study_id=$1",[child])).rows[0].parent_study_id,null)
 await assert.rejects(read())
 assert.equal((await pool.query('select 1 from research_point')).rowCount,0)
})


import {generate,hash} from '../../src/modules/research/worker'
test('Atlas gateway quarantines broken JSON, blocks unknown replay and enforces the shared money ceiling',async t=>{
 const db=await testDatabase(),pool=db.pool
 t.after(()=>db.close())
 await bootstrapOwner(pool,'local-tests-only-gateway')
 await pool.query("UPDATE app_user SET plan_tier='pro' WHERE role='owner'")
 const depth='quick' ,question='Catalog number C-027 在哪些通勤环境里有磨损？'
 const arg={question,depth,strategy:'fresh',start:'2026-08-01',end:'2026-10-31',comments:true,limit:80,modelPolicy:'approved',maxTokens:1100000}
 const {rows:[run]}=await pool.query("INSERT INTO report_run(id,owner_user_id,template,title,scope_hash,plan_json,state,stage_label) SELECT $1,id,'commerce','test',$2,$3,'analyzing','fixture' FROM app_user RETURNING id",[randomUUID(),hash(arg),{atlas:arg}])
 process.env.ATLAS_MODEL_ENABLED='1'
 process.env.ATLAS_BUDGET_MICRO_CNY='3000000'
 process.env.DEEPSEEK_API_KEY='fake-never-send'
 const deps={pool} as Parameters<typeof generate>[0]
 let calls=0
 const api=t.mock.method(globalThis,'fetch',async()=>{
  calls++
  if(calls===3)throw Error('fixture timeout')
  return Response.json({usage:{prompt_tokens:100,completion_tokens:10},choices:[{finish_reason:calls===1?'length':'stop',message:{content:calls===1?'{':'{"facts":[]}'}}]})
 })
 const request=(i:string)=>generate(deps,run.id,arg,{stage:'extract',limit:200,refs:[hash(i)],prompt:'fixture',data:[question,{},[[null,'post','','',i]]]},async()=>{})
 const bad=await request('bad')
 assert.equal(bad.quarantined,1)
 await request('bad')
 assert.equal(calls,1)
 await request('ok')
 await request('ok')
 assert.equal(calls,2)
 await assert.rejects(request('x'.repeat(711)))
 await pool.query('UPDATE research_step SET micro_cny=1500000 WHERE run_id=$1',[run.id])
 await assert.rejects(request('over'))
 assert.equal(calls,2)
 await pool.query('UPDATE research_step SET micro_cny=280 WHERE run_id=$1',[run.id])
 await assert.rejects(request('timeout'))
 await assert.rejects(request('timeout'))
 await assert.rejects(request('after'))
 assert.equal(api.mock.calls.length,3)
 assert.equal((await pool.query("select 1 from research_step where state='uncertain'")).rowCount,1)
 const before=await pool.query("SELECT count(*) receipts, sum(micro_cny) debit FROM research_step")
 await pool.query("UPDATE research_step SET expires_at=now()-interval '1 hour'")
 await pruneExpiredExploreStudies(pool)
 assert.ok((await pool.query("SELECT 1 FROM research_step WHERE payload IS NOT NULL")).rowCount)
 await pool.query("UPDATE report_run SET state='failed',finished_at=now() WHERE id=$1",[run.id])
 await pruneExpiredExploreStudies(pool)
 assert.equal((await pool.query("SELECT 1 FROM research_step WHERE payload IS NOT NULL")).rowCount,0)
 assert.deepEqual((await pool.query("SELECT count(*) receipts, sum(micro_cny) debit FROM research_step")).rows,before.rows)
})
