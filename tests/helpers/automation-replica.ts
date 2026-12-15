// Isolated, short-lived scheduler replica. No non-loopback transport is allowed.
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {buildApp} from '../../apps/api/src/app';
import type {ArchiveRuntimeFacade} from '../../src/modules/archive-analysis/index';
import {startReportScheduler} from '../../src/modules/reports/orchestrator';

const db=new URL(process.env.REPLICA_FIXTURE_DB!);
assert.ok(['localhost','127.0.0.1'].includes(db.hostname));
assert.match(db.pathname,/^\/source_validation_kernel_[a-f0-9]{32}$/);
const port=Number(process.env.REPLICA_FIXTURE_PORT);
assert.ok(Number.isInteger(port) && port>0 && port<=65535);
const localFetch=globalThis.fetch;
globalThis.fetch=(input,init)=>{
  assert.equal(input,'https://api.resend.com/emails');
  return localFetch('http://127.0.0.1:'+port+'/receive',{...init,redirect:'error'});
};
const pool=new Pool({connectionString:db.href,max:8,statement_timeout:10_000});
async function main(){
  let archiveRuntime:ArchiveRuntimeFacade|undefined;
  const app=await buildApp({pool,origin:'http://periodic-v3.test',providers:[],secureCookies:false,
    sessionSecret:'isolated-periodic-session'.repeat(3),onArchiveRuntime:runtime=>{archiveRuntime=runtime;}});
  let stop:()=>void=()=>{};
  const timeout=setTimeout(()=>process.exit(2),60_000);
  process.on('message',async message=>{
    if(message==='start'){
      stop=startReportScheduler({pool,archiveRuntime,providers:[],logError:(_err,msg)=>process.send?.({error:msg})});
      process.send?.('running');
    } else if(message==='stop'){
      stop();
      await app.close();
      await pool.end();
      clearTimeout(timeout);
      process.disconnect();
    }
  });
  process.on('disconnect',()=>process.exit(0));
  process.send?.('ready');
}
void main();
