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
