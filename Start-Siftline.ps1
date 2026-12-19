param([ValidateSet('local','model','readonly')] [string]$Mode='local',[switch]$Restart)
$ErrorActionPreference='Stop'
Push-Location $PSScriptRoot
try {
 $settings=Get-Content -Raw runtime/config/local.json|ConvertFrom-Json
 if($Mode -eq 'model' -and (!$env:DEEPSEEK_API_KEY -or [long]$env:ATLAS_BUDGET_MICRO_CNY -le 0)){throw 'A server key and explicit positive budget are required'}
 foreach($file in 'potion-int8/model.safetensors','potion-int8/tokenizer.json','consumer-e5/model_quantized.onnx','v2-onnx/sentiment-xlmr/onnx/model_int8.onnx'){
  if(!(Test-Path -LiteralPath "runtime/models/$file" -PathType Leaf)){throw "Missing required local model runtime/models/$file"}
 }
 $env:SIFT_DB_PASSWORD=$settings.db
 $env:SIFT_ARCHIVE_TOKEN=$settings.archive
 $env:ATLAS_DATA=$settings.data
 try {
   docker compose -f deploy/unified.compose.yml up -d --pull never --wait
   if($LASTEXITCODE){throw 'Docker services failed'}
 }finally{Remove-Item Env:SIFT_DB_PASSWORD,Env:SIFT_ARCHIVE_TOKEN -ErrorAction SilentlyContinue}
 $node=(Get-Command node.exe).Source
 $key=$env:DEEPSEEK_API_KEY
 $proxy=$env:VITE_API_PROXY_TARGET
 $env:VITE_API_PROXY_TARGET='http://127.0.0.1:32001'
 try{
  foreach($name in 'api','web'){
   $file="runtime/logs/$name.json"
   if(Test-Path $file){
    $info=Get-Content -Raw $file|ConvertFrom-Json
    $prior=Get-Process -Id $info.id -ErrorAction SilentlyContinue
    if($prior -and $prior.ProcessName -eq 'node' -and $prior.StartTime.Ticks.ToString() -eq $info.start){
     if(!$Restart -and $info.mode -eq $Mode){continue}
     Stop-Process -InputObject $prior
     $prior.WaitForExit()
    }
   }
   if($name -eq 'api'){
     $cwd=$PSScriptRoot
     $params='--import','tsx','scripts/unified.cjs',$Mode
   } else {
     $cwd=Join-Path $PSScriptRoot 'apps/web'
     $params='node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','16001','--strictPort'
   }
   if($name -eq 'web' -or $Mode -ne 'model'){Remove-Item Env:DEEPSEEK_API_KEY -ErrorAction SilentlyContinue}
   $process=Start-Process -WindowStyle Hidden -WorkingDirectory $cwd -FilePath $node -ArgumentList $params -PassThru -RedirectStandardOutput "$PSScriptRoot/runtime/logs/$name.log" -RedirectStandardError "$PSScriptRoot/runtime/logs/$name-err.log"
   @{id=$process.Id;start=$process.StartTime.Ticks.ToString();mode=$Mode}|ConvertTo-Json|Set-Content $file
  }
 }finally{$env:DEEPSEEK_API_KEY=$key;$env:VITE_API_PROXY_TARGET=$proxy}
 for($i=0;$i -lt 45;$i++){
   try{
    $r=Invoke-WebRequest 'http://127.0.0.1:16001/healthz' -TimeoutSec 3
    if($r.StatusCode -eq 200){Write-Output 'http://127.0.0.1:16001/explore';return}
   }catch{}
   Start-Sleep -Seconds 1
 }
 throw 'Startup failed. See runtime/logs'
}finally{Pop-Location}
