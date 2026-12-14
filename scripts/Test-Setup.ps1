param([string]$SqlServer='.\SQLEXPRESS',[switch]$VerifyApi)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
$initializer=Join-Path $PSScriptRoot 'Initialize-Database.ps1'
if(!(Test-Path -LiteralPath $initializer)){throw 'Database initialization entry point is missing.'}
$database='BssSetupTests_20261214'
function Sql([string]$query){
 $output=& sqlcmd -S $SqlServer -d $database -E -C -b -I -h -1 -W -Q ("SET NOCOUNT ON; "+$query) 2>&1
 if($LASTEXITCODE -ne 0){throw ($output -join "`n")}
 return ($output -join "`n").Trim()
}
function Check([bool]$ok,[string]$message){if(!$ok){throw $message};Write-Output "PASS $message"}
# This test owns only this fixed test database. Never substitute the application database.
& sqlcmd -S $SqlServer -d master -E -C -b -Q "IF DB_ID('$database') IS NOT NULL BEGIN ALTER DATABASE [$database] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [$database]; END"
if($LASTEXITCODE -ne 0){throw 'Cannot clear dedicated setup fixture.'}
& $initializer -SqlServer $SqlServer -Database $database
Check ((Sql 'SELECT COUNT(*) FROM dbo.TaiKhoan') -eq '6') 'fresh setup creates six demo accounts'
Check ((Sql 'SELECT COUNT(*) FROM dbo.KhachHang WHERE MaPinDangMuon IS NOT NULL') -eq '4') 'all demo customers have a registered initial battery'
Check ((Sql "SELECT COUNT(*) FROM (SELECT MaTram FROM dbo.NganTu GROUP BY MaTram HAVING COUNT(*)=8 AND COUNT(MaPinHienTai)=7) t") -eq '2') 'fresh setup leaves one empty slot per cabinet'
Check ((Sql "SELECT COUNT(*) FROM dbo.BssBatteryLocations WHERE Location='Warehouse'") -eq '2') 'fresh setup provides spare warehouse batteries'
Check ((Sql "SELECT COUNT(*) FROM dbo.KhachHang k JOIN dbo.NganTu n ON n.MaPinHienTai=k.MaPinDangMuon") -eq '0') 'no demo battery is both customer-owned and in a cabinet'
Check ((Sql 'SELECT COUNT(*) FROM dbo.KhachHang WHERE MaQR IS NOT NULL AND MaTheRFID IS NOT NULL') -eq '4') 'demo customers have QR and RFID identifiers'
Sql "UPDATE dbo.KhachHang SET SoDuVi=123456 WHERE MaKH=1" | Out-Null
& $initializer -SqlServer $SqlServer -Database $database
Check ((Sql 'SELECT SoDuVi FROM dbo.KhachHang WHERE MaKH=1') -eq '123456.00') 'repeating setup preserves existing wallet data'
Check ((Sql 'SELECT COUNT(*) FROM dbo.TaiKhoan') -eq '6') 'repeating setup does not duplicate accounts'
if($VerifyApi){
 $server=Join-Path $root 'src/BatterySwapping.Server/bin/Release/net8.0/BatterySwapping.Server.exe'
 if(!(Test-Path -LiteralPath $server)){throw 'Build the Release server before using -VerifyApi.'}
 $runDirectory=Join-Path $root '.runtime/setup-check'
 New-Item -ItemType Directory -Force $runDirectory | Out-Null
 $listener=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,0)
 $mqttListener=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,0)
 $listener.Start();$mqttListener.Start()
 $httpPort=$listener.LocalEndpoint.Port;$mqttPort=$mqttListener.LocalEndpoint.Port
 $listener.Stop();$mqttListener.Stop()
 $url="http://127.0.0.1:$httpPort"
 $settings=Join-Path $runDirectory 'server.json'
 @{Urls=$url;ConnectionStrings=@{Bss="Server=$SqlServer;Database=$database;Trusted_Connection=True;TrustServerCertificate=True;Connect Timeout=5;"};Broker=@{Port=$mqttPort;ClientId='setup-auth-check';Password='test-only';SimulatorPassword='test-only'}} | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $settings -Encoding utf8
 $brokerExecutable=Join-Path $root '.tools/mosquitto/mosquitto.exe'
 $passwordTool=Join-Path $root '.tools/mosquitto/mosquitto_passwd.exe'
 $passwordFile=Join-Path $runDirectory 'passwords'
 & $passwordTool -c -b $passwordFile backend test-only
 if($LASTEXITCODE -ne 0){throw 'Cannot prepare private test broker credentials.'}
 $brokerConfig=Join-Path $runDirectory 'mosquitto.conf'
 @"
allow_anonymous false
password_file $($passwordFile.Replace('\','/'))
listener $mqttPort 127.0.0.1
protocol mqtt
"@ | Set-Content -LiteralPath $brokerConfig -Encoding ascii
 $previous=$env:BSS_SETTINGS;$process=$null;$brokerProcess=$null
 try{
  $env:BSS_SETTINGS=$settings
  $brokerProcess=Start-Process -FilePath $brokerExecutable -ArgumentList @('-c',('"'+$brokerConfig+'"')) -WindowStyle Hidden -PassThru -RedirectStandardError (Join-Path $runDirectory 'broker.err.log')
  $process=Start-Process -FilePath $server -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $runDirectory 'server.out.log') -RedirectStandardError (Join-Path $runDirectory 'server.err.log')
  $ready=$false
  for($i=0;$i -lt 40;$i++){try{Invoke-RestMethod "$url/health" -TimeoutSec 1 | Out-Null;$ready=$true;break}catch{};if($process.HasExited){break};Start-Sleep -Milliseconds 250}
  if(!$ready){throw 'Private test server failed to start; see .runtime/setup-check logs.'}
  foreach($username in @('admin','tech01','driver01','driver02','driver03','driver04')){
   $login=Invoke-RestMethod "$url/api/v1/auth/login" -Method Post -ContentType 'application/json' -Body (@{username=$username;password='123456'} | ConvertTo-Json)
   $expected=if($username -eq 'admin'){'Admin'}elseif($username -eq 'tech01'){'KyThuatVien'}else{'KhachHang'}
   Check ($login.user.role -eq $expected) "demo account $username logs in with correct role"
   if($expected -eq 'KhachHang'){
    $headers=@{Authorization='Bearer '+$login.token}
    $wallet=Invoke-RestMethod "$url/api/v1/wallet" -Headers $headers
    Check (![string]::IsNullOrWhiteSpace($wallet.MaPinDangMuon)) "$username can access its seeded profile and battery"
    $scan=Invoke-RestMethod "$url/api/v1/auth/kiosk-scan" -Method Post -ContentType 'application/json' -Body (@{method='QR';code=$wallet.MaQR} | ConvertTo-Json)
    Check ($scan.user.customerId -eq $login.user.customerId) "$username QR identifies the same demo customer"
   }
  }
  & $initializer -SqlServer $SqlServer -Database $database
  Check ((Sql "SELECT COUNT(*) FROM dbo.TaiKhoan WHERE MatKhau LIKE 'pbkdf2$%'") -eq '6') 'repeating setup preserves migrated demo passwords'
 }finally{
  $env:BSS_SETTINGS=$previous
  if($process -and !$process.HasExited){Stop-Process -Id $process.Id}
  if($brokerProcess -and !$brokerProcess.HasExited){Stop-Process -Id $brokerProcess.Id}
 }
}
Write-Output 'RESULT database setup regression passed.'
