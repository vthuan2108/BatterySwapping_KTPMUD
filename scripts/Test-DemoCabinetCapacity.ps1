param([string]$SqlServer='.\SQLEXPRESS')
$ErrorActionPreference='Stop'
$projectRoot=Split-Path $PSScriptRoot -Parent
$testDatabase='BssCabinetCapacityTests_20261213'
$runDirectory=Join-Path $projectRoot '.runtime/cabinet-capacity-tests'
New-Item -ItemType Directory -Force $runDirectory | Out-Null
function Query([string]$sql) {
 $output=& sqlcmd -S $SqlServer -d $testDatabase -E -C -b -I -h -1 -W -Q ("SET NOCOUNT ON; "+$sql) 2>&1
 if($LASTEXITCODE -ne 0){throw ($output -join "`n")}
 return ($output -join "`n").Trim()
}
function Apply([bool]$shouldPass=$true) {
 $output=& sqlcmd -S $SqlServer -d $testDatabase -E -C -b -I -f 65001 -i (Join-Path $projectRoot 'Database/demo/ReserveReturnSlot.sql') 2>&1
 if(($LASTEXITCODE -eq 0) -ne $shouldPass){throw ("Unexpected repair result: "+($output -join "`n"))}
}
function Check([bool]$condition,[string]$message){if(!$condition){throw $message};Write-Output "PASS $message"}
# This minimal fixture only exists in a dedicated database; no operational data is read or written.
& sqlcmd -S $SqlServer -E -C -b -Q "IF DB_ID('$testDatabase') IS NULL CREATE DATABASE [$testDatabase]"
if($LASTEXITCODE -ne 0){throw 'Cannot prepare dedicated test database.'}
$fixture=@'
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
DROP TABLE IF EXISTS dbo.BssBatteryLocations,dbo.BssBatteryThermalState,dbo.BssSlotCooldowns,dbo.BssCommands,dbo.BssMaintenanceLocks,dbo.BssReservations,dbo.BssSessions,dbo.KhachHang,dbo.NganTu,dbo.Pin,dbo.TramPin;
GO
CREATE TABLE dbo.TramPin(MaTram varchar(20) PRIMARY KEY,TrangThaiHoatDong nvarchar(30));
CREATE TABLE dbo.Pin(MaPin varchar(20) PRIMARY KEY,SoC decimal(5,2),SoH decimal(5,2),NhietDo decimal(5,2),DongDien decimal(5,2),TrangThai nvarchar(30),NgayCapNhatCuoi datetime);
CREATE TABLE dbo.NganTu(MaTram varchar(20),SoThuTu int,MaPinHienTai varchar(20) REFERENCES dbo.Pin(MaPin),CuaDangMo bit,KhoaBaoTri bit,TrangThaiNgan nvarchar(30),NgayCapNhat datetime,PRIMARY KEY(MaTram,SoThuTu));
CREATE TABLE dbo.KhachHang(MaPinDangMuon varchar(20));
CREATE TABLE dbo.BssSessions(StationId varchar(20),Active bit);
CREATE TABLE dbo.BssReservations(Resource varchar(100));
CREATE TABLE dbo.BssMaintenanceLocks(Resource varchar(100));
CREATE TABLE dbo.BssCommands(StationId varchar(20),Status varchar(20));
CREATE TABLE dbo.BssSlotCooldowns(StationId varchar(20),ClearedAt datetimeoffset);
CREATE TABLE dbo.BssBatteryThermalState(BatteryId varchar(20),PermanentLock bit,EmergencyShutdown bit,RequiresAdmin bit,TotalIncidents int);
CREATE TABLE dbo.BssBatteryLocations(BatteryId varchar(20) PRIMARY KEY REFERENCES dbo.Pin(MaPin),Location varchar(20));
GO
INSERT dbo.TramPin VALUES('TRAM-BK01',N'HoatDong'),('TRAM-CG02',N'HoatDong');
DECLARE @n int=1;
WHILE @n<=8 BEGIN
 INSERT dbo.Pin VALUES(CONCAT('BK-',@n),95,99,28,15,N'DangSac',GETDATE()),(CONCAT('CG-',@n),63,98,29,15,N'DangSac',GETDATE());
 INSERT dbo.NganTu VALUES('TRAM-BK01',@n,CONCAT('BK-',@n),0,0,N'CoPin',GETDATE()),('TRAM-CG02',@n,CONCAT('CG-',@n),0,0,N'CoPin',GETDATE());
 SET @n+=1;
END;
'@
$fixturePath=Join-Path $runDirectory 'fixture.sql'
$fixture | Set-Content -LiteralPath $fixturePath -Encoding utf8
& sqlcmd -S $SqlServer -d $testDatabase -E -C -b -I -f 65001 -i $fixturePath
if($LASTEXITCODE -ne 0){throw 'Dedicated fixture failed.'}
Apply
Check ((Query "SELECT COUNT(*) FROM (SELECT MaTram FROM dbo.NganTu GROUP BY MaTram HAVING COUNT(MaPinHienTai)=7 AND SUM(CASE WHEN MaPinHienTai IS NULL THEN 1 ELSE 0 END)=1) x") -eq '2') 'each full cabinet keeps seven batteries and one empty return slot'
Check ((Query "SELECT COUNT(*) FROM dbo.BssBatteryLocations WHERE Location='Warehouse'") -eq '2') 'removed batteries are preserved in warehouse'
Check ((Query "SELECT COUNT(*) FROM dbo.Pin WHERE (MaPin='BK-8' AND SoC=95) OR (MaPin='CG-8' AND SoC=63)") -eq '2') 'moving batteries preserves their charge measurements'
Apply
Check ((Query "SELECT COUNT(*) FROM dbo.Pin") -eq '16' -and (Query "SELECT COUNT(*) FROM dbo.BssBatteryLocations") -eq '2') 'repeat execution is a no-op without deleting or duplicating batteries'
Query "UPDATE dbo.NganTu SET MaPinHienTai=CASE WHEN MaTram='TRAM-BK01' THEN 'BK-8' ELSE 'CG-8' END,TrangThaiNgan=N'CoPin' WHERE SoThuTu=8; DELETE dbo.BssBatteryLocations; INSERT dbo.BssSessions VALUES('TRAM-CG02',1)" | Out-Null
Apply $false
Check ((Query "SELECT COUNT(*) FROM dbo.NganTu WHERE MaPinHienTai IS NOT NULL") -eq '16' -and (Query "SELECT COUNT(*) FROM dbo.BssBatteryLocations") -eq '0') 'an active swap aborts both cabinet changes atomically'
Query "DELETE dbo.BssSessions; INSERT dbo.KhachHang VALUES('BK-8')" | Out-Null
Apply $false
Check ((Query "SELECT COUNT(*) FROM dbo.NganTu WHERE MaPinHienTai='BK-8'") -eq '1') 'customer-owned battery cannot be moved to warehouse'
Query "DELETE dbo.KhachHang; UPDATE dbo.Pin SET NhietDo=60 WHERE MaPin='BK-8'" | Out-Null
Apply $false
Check ((Query "SELECT COUNT(*) FROM dbo.NganTu WHERE MaPinHienTai IS NOT NULL") -eq '16') 'hot batteries keep their cabinet position'
Write-Output 'RESULT demo cabinet capacity checks passed on dedicated database.'
