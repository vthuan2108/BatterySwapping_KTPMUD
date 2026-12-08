namespace BatterySwapping.Core;

// The same eligibility query drives allocation and every ready-to-issue counter.
public static class BatteryAvailability
{
    public static List<Dictionary<string,object?>> Rows(Db db,string? station=null,string? reservationOwner=null)=>db.Rows("""
SELECT n.*,p.SoC FROM dbo.NganTu n JOIN dbo.Pin p ON p.MaPin=n.MaPinHienTai WHERE (@s IS NULL OR n.MaTram=@s) AND n.TrangThaiNgan<>N'Loi' AND n.KhoaBaoTri=0 AND n.CuaDangMo=0 AND NOT EXISTS(SELECT 1 FROM dbo.BssSlotCooldowns c WHERE c.StationId=n.MaTram AND c.SlotNumber=n.SoThuTu AND c.ClearedAt IS NULL) AND p.LoaiPin=(SELECT SupportedBatteryType FROM dbo.BssPolicy WHERE Id=1) AND NOT EXISTS(SELECT 1 FROM dbo.KhachHang WHERE MaPinDangMuon=p.MaPin) AND NOT EXISTS(SELECT 1 FROM dbo.BssMaintenanceLocks WHERE Resource='slot:'+n.MaTram+':'+CAST(n.SoThuTu AS varchar) OR Resource='pin:'+p.MaPin) AND p.SoC>=90 AND p.SoH>=80 AND p.NhietDo<=45 AND (p.TrangThai IN(N'DaDay',N'DangSac',N'KhaDung') OR
 (p.TrangThai=N'DangCap' AND EXISTS(
   SELECT 1 FROM dbo.BssSessions own WHERE own.Id=@owner AND own.Active=1 AND own.StationId=n.MaTram
   AND JSON_VALUE(own.Payload,'$.newBatteryId')=p.MaPin
   AND TRY_CONVERT(int,JSON_VALUE(own.Payload,'$.receiveSlot'))=n.SoThuTu
   AND JSON_VALUE(own.Payload,'$.charged')='true'
   AND EXISTS(SELECT 1 FROM dbo.BssReservations r WHERE r.SessionId=own.Id AND r.Resource='pin:'+p.MaPin)
   AND EXISTS(SELECT 1 FROM dbo.BssReservations r WHERE r.SessionId=own.Id AND r.Resource='slot:'+n.MaTram+':'+CAST(n.SoThuTu AS varchar))))) AND NOT EXISTS(SELECT 1 FROM dbo.BssReservations WHERE SessionId<>COALESCE(@owner,'') AND (Resource='slot:'+n.MaTram+':'+CAST(n.SoThuTu AS varchar) OR Resource='pin:'+p.MaPin)) AND EXISTS(SELECT 1 FROM dbo.TramPin tr JOIN dbo.BssDevices dev ON dev.StationId=tr.MaTram WHERE tr.MaTram=n.MaTram AND tr.TrangThaiHoatDong=N'HoatDong' AND dev.Sequence>=0 AND dev.LastSeen>DATEADD(second,-5,SYSDATETIMEOFFSET())) AND NOT EXISTS(SELECT 1 FROM dbo.BssBatteryThermalState ts WHERE ts.BatteryId=p.MaPin AND (ts.PermanentLock=1 OR ts.EmergencyShutdown=1)) ORDER BY p.SoC DESC,p.NhietDo,p.SoLanSac
""",("@s",station),("@owner",reservationOwner));
}
