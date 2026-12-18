param([ValidateSet("init","api","web","check","accept","smoke","demo","channels","fixture","increment","image","gate","bench","recover","rollback","machine","exports")][string]$Mode="init")
$ErrorActionPreference="Stop"
Set-Location (Split-Path $PSScriptRoot)
$root=(Get-Location).Path
$area=Join-Path $root 'output/atlas'
New-Item -ItemType Directory -Force $area|Out-Null
$secrets=Join-Path $area 'development.json'
function New-AtlasSecret { [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(24)) }
if(!(Test-Path $secrets)){
 if($Mode -ne 'init'){throw "Initialize the local sandbox first"}
 @{db=New-AtlasSecret;session=New-AtlasSecret;archive=New-AtlasSecret;password=New-AtlasSecret;email="review@siftline.local"} | ConvertTo-Json |Set-Content $secrets
}
$c=Get-Content $secrets -Raw|ConvertFrom-Json
@("仅限本机集成实例 http://127.0.0.1:15989/explore?view=atlas","登录邮箱  $($c.email)","临时密码  $($c.password)") | Set-Content (Join-Path $area 'login.txt')
$env:SESSION_SECRET=$c.session
$env:ADMIN_BOOTSTRAP_PASSWORD=$c.password
$env:ADMIN_BOOTSTRAP_EMAIL=$c.email
$env:DATABASE_URL="postgresql://postgres:$($c.db)@127.0.0.1:55528/postgres"
$env:ARCHIVE_ANALYSIS_SOURCE_ID='951b8614-21fa-4474-bcee-82dddb302101'
$env:ARCHIVE_ANALYSIS_ENABLED="true"
$env:ARCHIVE_ANALYSIS_SERVICE_TOKEN=$c.archive
$env:ARCHIVE_ANALYSIS_BASE_URL='http://127.0.0.1:19788'
$env:ARCHIVE_ANALYSIS_TIMEOUT_MS='140000'
$env:ATLAS_ENABLED=$env:ATLAS_ENABLED ?? '1'
$env:ATLAS_WRITE=$env:ATLAS_WRITE ?? '1'
$env:ATLAS_SCHEDULE=$env:ATLAS_SCHEDULE ?? '1'
$env:ATLAS_BLIND=if($env:ATLAS_ACCEPTANCE -eq 'r14-local-only'){'1'}else{'0'}
$env:ATLAS_DEBUG='0'
$env:REPORT_EMAIL_ENABLED='false'
if($env:ATLAS_BLIND -ne '1'){Remove-Item Env:DEEPSEEK_API_KEY -ErrorAction SilentlyContinue}
$env:ATLAS_DATA=$env:ATLAS_DATA ?? 'D:\reddit-data\open-packages'
$env:ATLAS_MODEL=$env:ATLAS_MODEL ?? 'D:\reddit-data\AtlasLab\v2.1'
$env:ATLAS_PYTHON=$env:ATLAS_PYTHON ?? "$env:ATLAS_MODEL\.venv\Scripts\python.exe"
$env:APP_ORIGIN='http://127.0.0.1:15989'
$env:ALLOW_HTTP_DEV="true"
$env:PORT='31989'
$env:VITE_API_PROXY_TARGET="http://127.0.0.1:31989"
$env:PUBLIC_READ_ENABLED="false"
$env:PYTHONUTF8="1"
$env:REPORT_LLM_MAX_DAILY_TOKENS='3000000'
if($Mode -eq "image"){
 docker build --network=none --pull=false --tag siftline-atlas:2.1-local plugins/atlas-research
 if($LASTEXITCODE){throw 'Local image build failed'}
}elseif($Mode -eq "init"){
 $env:POSTGRES_PASSWORD=$c.db
 $env:ARCHIVE_SERVICE_TOKEN=$c.archive
 $running=docker ps -a --format '{{.Names}}'
 if($running -notcontains 'atlasint-pg'){
 docker run -d --pull never --name atlasint-pg -p 127.0.0.1:55528:5432 -e POSTGRES_PASSWORD -v atlasint-data:/var/lib/postgresql/data postgres:16-alpine
 }else{docker start atlasint-pg}
 if($running -notcontains 'atlasint-r4'){
 docker run -d --pull never --name atlasint-r4 -p 127.0.0.1:19788:8765 -e ARCHIVE_ROOT=/archive -e ARCHIVE_SERVICE_TOKEN -e ARCHIVE_QUERY_TIMEOUT_SECONDS=120 -e ARCHIVE_DUCKDB_THREADS=5 -e BI_CPU_CORES=6 -e ANALYTICS_ACCEL_MODE=off -v "$($env:ATLAS_DATA):/archive:ro" -v "$root/plugins/zst-archive/zst_archive:/opt/r4/zst_archive:ro" -v "$root/plugins/zst-archive/analytics_core:/opt/r4/analytics_core:ro" siftline-v3-archive:299b50e8-insights-1215
 }else{docker start atlasint-r4}
 Start-Sleep 4
 node --import tsx src/storage/schema/run-migrations.ts
 if($LASTEXITCODE){throw "migration failed"}
 node scripts/atlas-db.cjs
}elseif($Mode -eq 'web'){
 Remove-Item Env:DEEPSEEK_API_KEY,Env:DATABASE_URL,Env:ADMIN_BOOTSTRAP_PASSWORD,Env:SESSION_SECRET,Env:ARCHIVE_ANALYSIS_SERVICE_TOKEN -ErrorAction SilentlyContinue
 Set-Location apps/web
 node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 15989 --strictPort
}elseif($Mode -eq 'api'){
 node --import tsx apps/api/src/server.ts
}elseif($Mode -eq 'fixture'){node scripts/atlas-fixture.cjs}else{node scripts/atlas-check.cjs $Mode}
