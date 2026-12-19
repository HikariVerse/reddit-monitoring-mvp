const path=require('node:path'), fs=require('node:fs')
const root=path.resolve(__dirname,'..')
process.chdir(root)
const settings=JSON.parse(fs.readFileSync('runtime/config/local.json','utf8').replace(/^\uFEFF/,''))
const env=process.env
const paid=process.argv[2]==='model' && Number(env.ATLAS_BUDGET_MICRO_CNY)>0 && !!env.DEEPSEEK_API_KEY
if(!paid)delete env.DEEPSEEK_API_KEY
delete env.ADMIN_BOOTSTRAP_PASSWORD
Object.assign(env,{
 DATABASE_URL:'postgresql://postgres:'+encodeURIComponent(settings.db)+'@127.0.0.1:55532/siftline',
 SESSION_SECRET:settings.session, HOST:'127.0.0.1',PORT:'32001',APP_ORIGIN:'http://127.0.0.1:16001',
 ALLOW_HTTP_DEV:'true',PUBLIC_READ_ENABLED:'false',PUBLIC_REGISTRATION_ENABLED:'false',
 ARCHIVE_ANALYSIS_BASE_URL:'http://127.0.0.1:19792',ARCHIVE_ANALYSIS_ENABLED:'true',
 ARCHIVE_ANALYSIS_SERVICE_TOKEN:settings.archive,ARCHIVE_ANALYSIS_TIMEOUT_MS:'140000',
 ARCHIVE_ANALYSIS_SOURCE_ID:'951b8614-21fa-4474-bcee-82dddb302101',
 ATLAS_DATA:settings.data,ATLAS_MODEL:path.join(root,'runtime/models/e5'),
 ATLAS_PYTHON:path.join(root,'runtime/python/Scripts/python.exe'),
 ATLAS_ENABLED:'1',ATLAS_WRITE:process.argv[2]==='readonly'?'0':'1',ATLAS_SCHEDULE:'1',
 ATLAS_MODEL_ENABLED:paid?'1':'0',REPORT_EMAIL_ENABLED:'false',PYTHONUTF8:'1'
})
async function main(){
 const {runMigrations}=require('../src/storage/schema/run-migrations.ts')
 console.log('Migrations',await runMigrations())
 if(process.argv[2]==='migrate')return
 await require('../apps/api/src/server.ts').main()
}
main().catch(e=>{console.error(e.code||e.name,String(e.message).replace(/postgresql:.*/,'[db]').slice(0,200));process.exitCode=1})
