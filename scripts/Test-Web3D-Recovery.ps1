param([ValidateSet('Run','Reset','HotReturn','Restart','Stop')][string]$Operation='Run', [string]$PlaywrightModule='playwright', [string]$ChromePath='C:\Program Files\Google\Chrome\Application\chrome.exe', [switch]$StationRecovery)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
Set-Location $root
$run=Join-Path $root '.runtime/web3d-recovery'
New-Item -ItemType Directory -Force $run | Out-Null
$pidFile=Join-Path $run 'processes.json'
$database='BssArchitectureTests_Web3DRecovery'
function Stop-Owned([bool]$ServerOnly=$false){
 if(!(Test-Path $pidFile)){return}
 $saved=Get-Content $pidFile -Raw|ConvertFrom-Json
 foreach($entry in $saved){
  if($ServerOnly -and $entry.Kind-ne 'server'){continue}
  $p=Get-Process -Id $entry.Id -ErrorAction SilentlyContinue
  if($p -and $p.Path -eq $entry.Path -and $entry.StartTicks -and [Math]::Abs($p.StartTime.ToUniversalTime().Ticks-[long]$entry.StartTicks)-lt 10000000){Stop-Process -Id $p.Id;$p.WaitForExit(5000)|Out-Null}
 }
}
function Start-Owned([bool]$ServerOnly=$false){
 $entries=@();if($ServerOnly -and (Test-Path $pidFile)){$saved=Get-Content $pidFile -Raw|ConvertFrom-Json;$entries=@($saved|Where-Object {$_.Kind-ne 'server'})}
 if(!$ServerOnly){
  $path=(Resolve-Path .tools/mosquitto/mosquitto.exe).Path
  $p=Start-Process $path -ArgumentList '-c',('"'+(Join-Path $run 'mosquitto.conf')+'"') -WindowStyle Hidden -PassThru -RedirectStandardError "$run/broker.log"
  $entries+=@{Kind='broker';Id=$p.Id;Path=$path;StartTicks=$p.StartTime.ToUniversalTime().Ticks}
  $entries | ConvertTo-Json | Set-Content $pidFile -Encoding utf8
 }
 $env:BSS_SETTINGS=Join-Path $run 'server.json'
 $path=(Resolve-Path src/BatterySwapping.Server/bin/RecoveryCheck/net8.0/BatterySwapping.Server.exe).Path
 $suffix=[guid]::NewGuid().ToString('N').Substring(0,8)
 $p=Start-Process $path -WindowStyle Hidden -PassThru -RedirectStandardOutput "$run/server-$suffix.log" -RedirectStandardError "$run/server-$suffix.err.log"
 $entries+=@{Kind='server';Id=$p.Id;Path=$path;StartTicks=$p.StartTime.ToUniversalTime().Ticks}
 $entries | ConvertTo-Json | Set-Content $pidFile -Encoding utf8
 for($i=0;$i -lt 50;$i++){
  if($p.HasExited){throw "Isolated server exited. See $run/server-$suffix.err.log"}
  try{if((Invoke-RestMethod http://127.0.0.1:5084/health -TimeoutSec 1).mqtt){return}}catch{}
  Start-Sleep -Milliseconds 200
 }
 throw 'Isolated backend did not become healthy'
}
function Reset-Fixture {
 Stop-Owned
 $runner=Get-Content scripts/Test-Integration.ps1 -Raw
 $fixture=[regex]::Match($runner,'(?s)\$fixture=@"\r?\n(.*?)\r?\n"@').Groups[1].Value
 if(!$fixture.StartsWith('USE [BssArchitectureTests_20261121]')){throw 'Dedicated fixture guard failed'}
 $fixture=$fixture.Replace('BssArchitectureTests_20261121',$database)
 $fixture+="`n"+((Get-ChildItem 'Database/0[1-5]_*.sql'|Sort-Object Name|ForEach-Object {Get-Content $_.FullName -Raw})-join "`nGO`n").Replace('BatterySwappingDB',$database)
 $fixture | Set-Content "$run/fixture.sql" -Encoding utf8
 sqlcmd -S .\SQLEXPRESS -E -C -b -Q "IF DB_ID('$database') IS NULL CREATE DATABASE [$database]" | Out-File "$run/fixture-create.log"
 if($LASTEXITCODE){throw 'Cannot create test database'}
 sqlcmd -S .\SQLEXPRESS -E -C -b -I -f 65001 -i "$run/fixture.sql" | Out-File "$run/fixture.log"
 if($LASTEXITCODE){throw 'Isolated fixture failed'}
 Start-Owned
}
if($Operation-eq 'Stop'){Stop-Owned;return}
if($Operation-eq 'Restart'){Stop-Owned $true;Start-Owned $true;Write-Output 'Restarted isolated backend';return}
if($Operation-eq 'Reset'){Reset-Fixture;Write-Output 'Reset isolated fixture';return}
if($Operation-eq 'HotReturn'){
 # Explicit test-fixture preparation, never a user-facing demo shortcut.
 sqlcmd -S .\SQLEXPRESS -E -C -b -d $database -Q "IF DB_NAME()<>'BssArchitectureTests_Web3DRecovery' THROW 50000,'Test database guard',1; UPDATE dbo.Pin SET NhietDo=65 WHERE MaPin='PIN-009';" | Out-File "$run/hot-return-fixture.log"
 if($LASTEXITCODE){throw 'Hot return fixture failed'}
 return
}

# A unique test database and ports; operational settings/database are never modified.
$lock=[IO.File]::Open((Join-Path $run 'run.lock'),'OpenOrCreate','ReadWrite','None')
try{
 foreach($file in @('browser-results.json','browser-failure.txt','browser-failure-ui.txt','browser-failure.png')){Remove-Item -LiteralPath (Join-Path $run $file) -ErrorAction SilentlyContinue}
 $config=Get-Content .runtime/server.json -Raw|ConvertFrom-Json
 $config.ConnectionStrings.Bss="Server=.\SQLEXPRESS;Database=$database;Trusted_Connection=True;TrustServerCertificate=True;Connect Timeout=5;"
 $config|Add-Member Urls 'http://127.0.0.1:5084' -Force
 $config.Broker|Add-Member Port 18885 -Force
 $config.Broker|Add-Member ClientId 'bss-web3d-recovery-tests' -Force
 $config.Broker|Add-Member WebSocketUrl 'ws://127.0.0.1:19003/mqtt' -Force
 $config|Add-Member Logging @{LogLevel=@{Default='Warning'}} -Force
 $config|ConvertTo-Json -Depth 6|Set-Content "$run/server.json" -Encoding utf8
 $passwordTool=(Resolve-Path .tools/mosquitto/mosquitto_passwd.exe).Path
 & $passwordTool -c -b "$run/passwords" backend $config.Broker.Password | Out-Null
 & $passwordTool -b "$run/passwords" simulator $config.Broker.SimulatorPassword | Out-Null
 $acl=(Resolve-Path .runtime/acl).Path.Replace('\','/')
 @"
allow_anonymous false
password_file $($run.Replace('\','/'))/passwords
acl_file $acl
listener 18885 127.0.0.1
protocol mqtt
listener 19003 127.0.0.1
protocol websockets
"@|Set-Content "$run/mosquitto.conf" -Encoding ascii
 dotnet build src/BatterySwapping.Server -c RecoveryCheck -v quiet
 if($LASTEXITCODE){throw 'Backend build failed'}
 Reset-Fixture
 $env:BSS_PLAYWRIGHT_MODULE=$PlaywrightModule
 $env:BSS_TEST_CHROME=$ChromePath
 if($StationRecovery){node tests/BatterySwapping.Web3D.Tests/browser-station-recovery.cjs}else{node tests/BatterySwapping.Web3D.Tests/browser-recovery.cjs}
 if($LASTEXITCODE){throw 'Browser recovery acceptance failed'}
}finally{Stop-Owned;$lock.Dispose()}
