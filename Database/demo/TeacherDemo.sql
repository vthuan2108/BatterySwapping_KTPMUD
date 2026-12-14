-- Supplemental profile used ONLY by Initialize-Database.ps1 inside its fresh-database transaction.
-- The original sample seed and all incremental schema scripts have already run.
IF EXISTS(SELECT 1 FROM dbo.BssSessions) OR EXISTS(SELECT 1 FROM dbo.BssPayments)
 OR EXISTS(SELECT 1 FROM dbo.BssHandovers) OR (SELECT COUNT(*) FROM dbo.Pin)<>16
 THROW 51000,'Teacher demo profile requires a fresh seeded database.',1;

-- Fill one of the two original empty slots, retaining a return slot in each cabinet.
UPDATE dbo.NganTu SET MaPinHienTai='PIN-015',TrangThaiNgan=N'CoPin' WHERE MaTram='TRAM-BK01' AND SoThuTu=7 AND MaPinHienTai IS NULL;
UPDATE dbo.NganTu SET MaPinHienTai='PIN-016',TrangThaiNgan=N'CoPin' WHERE MaTram='TRAM-CG02' AND SoThuTu=7 AND MaPinHienTai IS NULL;
INSERT dbo.Pin(MaPin,LoaiPin,DungLuongThietKe,SoC,SoH,NhietDo,DienAp,DongDien,SoLanSac,TrangThai) VALUES
('PIN-017',N'Lithium LFP 72V-30Ah',30,18,98,28,76.0,0,12,N'DangSuDung'),
('PIN-018',N'Lithium LFP 72V-30Ah',30,25,97,29,76.3,0,18,N'DangSuDung'),
('PIN-019',N'Lithium LFP 72V-30Ah',30,96,99,26,81.2,0,0,N'DaDay'),
('PIN-020',N'Lithium LFP 72V-30Ah',30,94,98,27,80.6,0,0,N'DaDay');
UPDATE dbo.KhachHang SET MaPinDangMuon='PIN-017' WHERE MaKH=3 AND MaPinDangMuon IS NULL;
UPDATE dbo.KhachHang SET MaPinDangMuon='PIN-018' WHERE MaKH=4 AND MaPinDangMuon IS NULL;
INSERT dbo.BssBatteryLocations(BatteryId,Location) VALUES('PIN-019','Warehouse'),('PIN-020','Warehouse');
IF EXISTS(SELECT MaTram FROM dbo.NganTu GROUP BY MaTram HAVING COUNT(*)<>8 OR COUNT(MaPinHienTai)<>7)
 OR EXISTS(SELECT 1 FROM dbo.KhachHang k JOIN dbo.NganTu n ON n.MaPinHienTai=k.MaPinDangMuon)
 OR EXISTS(SELECT 1 FROM dbo.KhachHang WHERE MaPinDangMuon IS NULL)
 THROW 51000,'Invalid demo asset allocation.',1;
