param([string]$SqlServer='.\SQLEXPRESS',[string]$Database='BatterySwappingDB')
$ErrorActionPreference='Stop'
if($Database -notmatch '^[A-Za-z_][A-Za-z0-9_]{0,127}$'){throw 'Invalid database name.'}
if(!(Get-Command sqlcmd -ErrorAction SilentlyContinue)){throw 'Install sqlcmd and make it available on PATH before setup.'}
$root=Split-Path $PSScriptRoot -Parent
function Query([string]$db,[string]$sql){
 $output=& sqlcmd -S $SqlServer -d $db -E -C -b -I -h -1 -W -Q ("SET NOCOUNT ON; "+$sql) 2>&1
 if($LASTEXITCODE -ne 0){throw ($output -join "`n")}
 return ($output -join "`n").Trim()
}
$exists=Query 'master' "SELECT CASE WHEN DB_ID(N'$Database') IS NULL THEN 0 ELSE 1 END"
if($exists -eq '1'){
 $tables=[int](Query $Database 'SELECT COUNT(*) FROM sys.tables WHERE is_ms_shipped=0')
 if($tables -gt 0){
  $base=[int](Query $Database "SELECT COUNT(*) FROM sys.tables WHERE schema_id=SCHEMA_ID('dbo') AND name IN('TaiKhoan','TramPin','Pin','KhachHang','NganTu','LichSuDoiPin','LichSuNapTien','CanhBaoIoT')")
  if($base -ne 8){throw 'Existing database has an unfamiliar or incomplete schema. Setup will not erase it; select a new demo database.'}
  if([int](Query $Database 'SELECT COUNT(*) FROM dbo.TaiKhoan') -eq 0){throw 'Existing database has no accounts. Setup will not reseed existing data; select a new demo database.'}
  Write-Output "Database $Database already contains BSS data; existing accounts, assets and wallets preserved."
  return
 }
}else{
 Query 'master' "CREATE DATABASE [$Database]" | Out-Null
}
$runDirectory=Join-Path $root '.runtime/setup'
New-Item -ItemType Directory -Force $runDirectory | Out-Null
$parts=@()
foreach($file in Get-ChildItem -LiteralPath (Join-Path $root 'Database') -File -Filter '*.sql' | Sort-Object Name){
 if($file.Name -notmatch '^(0[1-9]|1[0-4])_'){continue}
 $sql=Get-Content -LiteralPath $file.FullName -Raw -Encoding utf8
 if($file.Name.StartsWith('01_')){
  $offset=$sql.IndexOf('USE [BatterySwappingDB];',[StringComparison]::Ordinal)
  if($offset -lt 0){throw 'Initial database script format changed.'}
  $sql=$sql.Substring($offset)
 }
 $parts+=$sql.Replace('BatterySwappingDB',$Database)
}
if($parts.Count -ne 14){throw 'Expected database scripts 01 through 14.'}
$profile=Get-Content -LiteralPath (Join-Path $root 'Database/demo/TeacherDemo.sql') -Raw -Encoding utf8
$header=@"
USE [$Database];
GO
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
BEGIN TRANSACTION;
DECLARE @lock int;
EXEC @lock=sys.sp_getapplock @Resource='BssRuntime',@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000;
IF @lock<0 THROW 51000,'Database setup is busy.',1;
IF EXISTS(SELECT 1 FROM sys.tables WHERE is_ms_shipped=0)
 THROW 51000,'Database is no longer empty; refusing to reseed.',1;
GO
"@
$bootstrap=$header+"`n"+($parts -join "`nGO`n")+"`nGO`n"+$profile+"`nGO`nCOMMIT;`n"
$bootstrapFile=Join-Path $runDirectory ($Database+'-initialize.sql')
$bootstrap | Set-Content -LiteralPath $bootstrapFile -Encoding utf8
& sqlcmd -S $SqlServer -d $Database -E -C -b -I -f 65001 -i $bootstrapFile
if($LASTEXITCODE -ne 0){throw 'Database setup failed. The initialization transaction was rolled back.'}
Write-Output "Created $Database with demo accounts, customers, cabinets, warehouse batteries and sample history."
Write-Output 'Demo login: admin / tech01 / driver01..driver04. Demo password: 123456.'
