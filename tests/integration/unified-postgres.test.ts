import assert from 'node:assert/strict'
import test from 'node:test'
import {randomUUID} from 'node:crypto'
import {testDatabase} from '../helpers/database'
import {bootstrapOwner} from '../../src/modules/access/sql'
import {getEffectiveEntitlements} from '../../src/modules/access/subscriptions'
import {checkAccess,checkInsertedStudy,authorizeReservation,researchUsage} from '../../src/modules/access/research-limits'

test('Research caps follow the effective personal plan, revocation, expiry and outstanding reservations',async t=>{
 const db=await testDatabase(),pool=db.pool
 t.after(()=>db.close())
 await bootstrapOwner(pool,'test-subscriptions-only')
 const user=(await pool.query('select id from app_user')).rows[0].id
 const rights=()=>getEffectiveEntitlements(pool,user)
 const free=await rights()
 const arg={modelPolicy:'approved',depth:'deep',limit:1350,maxMicroCny:2000000,scope:{sourceMode:'library'}}
 assert.throws(()=>checkAccess(free,arg))
 checkAccess(free,{limit:300})
 assert.throws(()=>checkAccess({...free,multiSource:0},{limit:80,scope:arg.scope}))
 await pool.query("update app_user set plan_tier='pro'")
 const pro=await rights()
 checkAccess(pro,arg)
 assert.throws(()=>checkAccess(pro,{...arg,maxMicroCny:3000001}))
 const run=randomUUID()
 await pool.query("INSERT INTO report_run(id,owner_user_id,template,title,scope_hash,plan_json,state,stage_label) VALUES ($1,$2,'commerce','test',$3,$4,'analyzing','test')",[run,user,'a'.repeat(64),{atlas:arg}])
 await checkInsertedStudy(pool,user,pro,arg)
 assert.deepEqual(await researchUsage(pool,user),{smart:1,deep:1,active:1,spent:0})
 await authorizeReservation(pool,run,arg,10000,0)
 await pool.query("update app_user set plan_exception=$1,plan_exception_until=now()+interval '1 hour'",[{monthCents:1}])
 await assert.rejects(authorizeReservation(pool,run,arg,10001,0))
 await pool.query("update app_user set plan_exception=$1",[{dailySmart:0}])
 await assert.rejects(authorizeReservation(pool,run,arg,1,0))
 await pool.query("update app_user set plan_exception_until=now()-interval '1 minute'")
 await authorizeReservation(pool,run,arg,10000,0)
 await pool.query("update app_user set plan_tier='free'")
 await assert.rejects(authorizeReservation(pool,run,arg,1,0))
 checkAccess(await rights(),{...arg,strategy:'reuse'})
})

import {seedApple} from '../helpers/apple-fixtures'
import {libraryScope} from '../../src/modules/research/library'
import {hydrateActorByUserId} from '../../src/modules/reports/report-actor'
import type {ResearchIntent} from '../../packages/contracts/src/research-engine'
test('library selection intersects channels, visibility, comments and dates before ranking',async t=>{
 const db=await testDatabase(),pool=db.pool
 t.after(()=>db.close())
 await bootstrapOwner(pool,'library-test-only')
 const actor=(await hydrateActorByUserId(pool,(await pool.query('select id from app_user')).rows[0].id))!
 const {ids,sources}=await seedApple(pool)
 const input:ResearchIntent={question:'Apple 电池售后',modelPolicy:'off',strategy:'fresh',objective:'analysis',maxTokens:0,depth:'quick',
 scope:{sourceMode:'library',includeComments:true,platforms:['web','reddit'],documentIds:[ids[0],ids[2]]}}
 const selected=await libraryScope(pool,actor,input,[])
 assert.equal(selected.rows.length,2)
 assert.equal(new Set(selected.rows.map(r=>r.platform)).size,2)
 assert.deepEqual(selected.ids,[ids[0],ids[2]])
 assert.equal((await libraryScope(pool,actor,input,[])).version,selected.version)
 await assert.rejects(libraryScope(pool,{...actor,role:'viewer',allowedSourceIds:[sources[0]]},input,[]))
 await assert.rejects(libraryScope(pool,actor,{...input,scope:{...input.scope,platforms:['x']}},[]))
 await assert.rejects(libraryScope(pool,actor,{...input,scope:{...input.scope,toExclusiveUtc:'2000-01-01T00:00:00Z'}},[]))
 await assert.rejects(libraryScope(pool,actor,{...input,scope:{...input.scope,projectId:randomUUID()}},[]))
})


import {saveStudyInput,loadStudyInput} from '../../src/modules/reports/study-inputs'

test('A paired study keeps original archive IDs, ordering and versioned payload on replay',async t=>{
 const db=await testDatabase(),pool=db.pool
 t.after(()=>db.close())
 await bootstrapOwner(pool,'paired-input-test')
 const user=(await pool.query('SELECT id FROM app_user')).rows[0].id
 const id=randomUUID(),hash='e'.repeat(64)
 await pool.query("INSERT INTO report_explore_study(study_id,owner_user_id,source_mode,scope_hash,data_version,request_json,response_json) VALUES($1,$2,'archive',$3,'v1','{}','{}')",[id,user,hash])
 const docs=[hash,randomUUID()].map(document_id=>({document_id,thread_id:'thread',source_id:'a',source_type:'reddit',
    dataset_id:'v1',parent_id:'',author_key:'',group:'reader',kind:'post',created_utc:null,observed_at:null,title:'test',
    text:'source quote',url:'',language:'',engagement_channels:{}}))
 const input={docs,rawCount:2,isSampled:true,sampleCap:80,dataVersion:'atlas-windows:'+id}
 const client=await pool.connect()
 try{await saveStudyInput(client,id,input)}finally{client.release()}
 assert.deepEqual(await loadStudyInput(pool,id,user),input)
 assert.equal(await loadStudyInput(pool,id,randomUUID()),null)
 await pool.query("update report_explore_input_document set document_json='{}' where document_json->>'document_id'=$1",[hash])
 await assert.rejects(loadStudyInput(pool,id,user))
})

