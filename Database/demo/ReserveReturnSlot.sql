-- Run explicitly against the intended demo database using sqlcmd -d.
-- Never run the destructive sample seed to repair an existing database.
-- Existing empty slots and all other batteries/customers/history are preserved.
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;
DECLARE @lock int;
EXEC @lock=sys.sp_getapplock @Resource='BssRuntime',@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000;
IF @lock<0 THROW 51000,'BSS is busy; no battery moved.',1;
IF (SELECT COUNT(*) FROM dbo.TramPin WHERE MaTram IN('TRAM-BK01','TRAM-CG02'))<>2
    THROW 51000,'Expected both demo stations; no battery moved.',1;

DECLARE @station varchar(20),@battery varchar(20);
DECLARE @moved TABLE(StationId varchar(20),SlotNumber int,BatteryId varchar(20));
DECLARE stations CURSOR LOCAL FAST_FORWARD FOR SELECT MaTram FROM dbo.TramPin
    WHERE MaTram IN('TRAM-BK01','TRAM-CG02') ORDER BY MaTram;
OPEN stations;
FETCH NEXT FROM stations INTO @station;
WHILE @@FETCH_STATUS=0
BEGIN
    -- Do not change the cabinet layout if it already has somewhere to accept a return.
    IF NOT EXISTS(SELECT 1 FROM dbo.NganTu WITH(UPDLOCK,HOLDLOCK) WHERE MaTram=@station AND MaPinHienTai IS NULL)
    BEGIN
        IF (SELECT COUNT(*) FROM dbo.NganTu WHERE MaTram=@station)<>8
            THROW 51000,'Expected an eight-slot demo cabinet; no battery moved.',1;
        IF EXISTS(SELECT 1 FROM dbo.TramPin WHERE MaTram=@station AND TrangThaiHoatDong<>N'HoatDong')
            THROW 51000,'Station is stopped or under maintenance; no battery moved.',1;
        IF EXISTS(SELECT 1 FROM dbo.BssSessions WHERE StationId=@station AND Active=1)
            THROW 51000,'Station has an active swap; no battery moved.',1;
        IF EXISTS(SELECT 1 FROM dbo.BssReservations WHERE Resource LIKE 'slot:'+@station+':%')
            THROW 51000,'Station has reserved slots; no battery moved.',1;
        IF EXISTS(SELECT 1 FROM dbo.BssCommands WHERE StationId=@station AND Status IN('Pending','Sent','Unconfirmed'))
            THROW 51000,'Station has unfinished commands; no battery moved.',1;
        IF EXISTS(SELECT 1 FROM dbo.BssSlotCooldowns WHERE StationId=@station AND ClearedAt IS NULL)
            THROW 51000,'Station has a thermal isolation; no battery moved.',1;
        IF EXISTS(SELECT 1 FROM dbo.BssMaintenanceLocks WHERE Resource LIKE 'slot:'+@station+':%')
            THROW 51000,'Station has maintenance locks; no battery moved.',1;

        SET @battery=NULL;
        SELECT @battery=MaPinHienTai FROM dbo.NganTu WHERE MaTram=@station AND SoThuTu=8
            AND CuaDangMo=0 AND KhoaBaoTri=0 AND TrangThaiNgan<>N'Loi';
        IF @battery IS NULL THROW 51000,'Slot eight is unavailable; no battery moved.',1;
        IF (SELECT COUNT(*) FROM dbo.NganTu WHERE MaPinHienTai=@battery)<>1
            OR EXISTS(SELECT 1 FROM dbo.KhachHang WHERE MaPinDangMuon=@battery)
            OR EXISTS(SELECT 1 FROM dbo.BssReservations WHERE Resource='pin:'+@battery)
            OR EXISTS(SELECT 1 FROM dbo.BssMaintenanceLocks WHERE Resource='pin:'+@battery)
            THROW 51000,'Battery custody or reservation needs review; no battery moved.',1;
        IF NOT EXISTS(SELECT 1 FROM dbo.Pin WHERE MaPin=@battery AND NhietDo<35 AND SoH>=80
            AND TrangThai IN(N'DaDay',N'DangSac',N'KhaDung'))
            OR EXISTS(SELECT 1 FROM dbo.BssBatteryThermalState WHERE BatteryId=@battery
                AND (PermanentLock=1 OR EmergencyShutdown=1 OR RequiresAdmin=1 OR TotalIncidents>=7))
            THROW 51000,'Battery is not safe to move to warehouse; no battery moved.',1;

        UPDATE dbo.NganTu SET MaPinHienTai=NULL,TrangThaiNgan=N'Trong',NgayCapNhat=GETDATE()
            WHERE MaTram=@station AND SoThuTu=8;
        UPDATE dbo.Pin SET DongDien=0,TrangThai=CASE WHEN SoC>=90 THEN N'DaDay' ELSE N'KhaDung' END,
            NgayCapNhatCuoi=GETDATE() WHERE MaPin=@battery;
        UPDATE dbo.BssBatteryLocations SET Location='Warehouse' WHERE BatteryId=@battery;
        IF @@ROWCOUNT=0 INSERT dbo.BssBatteryLocations(BatteryId,Location) VALUES(@battery,'Warehouse');
        INSERT @moved VALUES(@station,8,@battery);
    END;
    FETCH NEXT FROM stations INTO @station;
END;
CLOSE stations;
DEALLOCATE stations;
COMMIT;
SELECT * FROM @moved ORDER BY StationId;
SELECT MaTram,COUNT(*) TotalSlots,COUNT(MaPinHienTai) Installed,
    COUNT(*)-COUNT(MaPinHienTai) EmptySlots FROM dbo.NganTu
    WHERE MaTram IN('TRAM-BK01','TRAM-CG02') GROUP BY MaTram ORDER BY MaTram;
