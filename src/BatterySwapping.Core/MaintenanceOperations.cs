using BatterySwapping.Contracts;
namespace BatterySwapping.Core;
public sealed partial class BssEngine
{
    static bool RemovesBattery(string action) => action is "REPLACE_BATTERY" or "RECALL_BATTERY";

    static string BuildMaintenanceNote(string note, string? inspectionReport)
    {
        string trimmedNote = (note ?? string.Empty).Trim();
        string? trimmedReport = string.IsNullOrWhiteSpace(inspectionReport) ? null : inspectionReport.Trim();
        string effective = trimmedNote.Length > 0
            ? (trimmedReport != null && !string.Equals(trimmedNote, trimmedReport, StringComparison.Ordinal)
                ? $"{trimmedNote} | Biên bản: {trimmedReport}"
                : trimmedNote)
            : (trimmedReport ?? string.Empty);
        return effective.Length > 1000 ? effective[..1000] : effective;
    }

    public List<MaintenanceOrder> MaintenanceOrders() => store.Read(db => db.Rows("SELECT * FROM dbo.BssMaintenance ORDER BY CreatedAt DESC").Select(MaintenanceRow).ToList());

    static MaintenanceOrder MaintenanceRow(Dictionary<string, object?> r) => new(
        (string)r["Id"]!, (string)r["CommandId"]!, (string)r["Status"]!, (string)r["StationId"]!,
        (int)r["SlotNumber"]!, (string)r["Action"]!, r["OldBatteryId"] as string, r["NewBatteryId"] as string,
        (string)r["Note"]!, (int)r["ActorId"]!, (DateTimeOffset)r["CreatedAt"]!, r["Result"] as string);

    public MaintenanceOrder CreateMaintenance(MaintenanceOrderRequest r, int actor, bool admin = false) => store.Write(db =>
    {
        string effectiveNote = BuildMaintenanceNote(r.Note, r.InspectionReport);
        Require(r.RequestId.Length is > 0 and <= 80 && (r.Note?.Length ?? 0) <= 1000 &&
            (r.InspectionReport?.Length ?? 0) <= 1000, "Mã yêu cầu hoặc ghi chú bảo trì không hợp lệ.");
        var previous = db.Rows("SELECT * FROM dbo.BssMaintenance WHERE RequestId=@id", ("@id", r.RequestId)).SingleOrDefault();
        if (previous != null)
        {
            var p = MaintenanceRow(previous);
            Require(p.ActorId == actor && p.StationId == r.StationId && p.SlotNumber == r.SlotNumber && p.Action == r.Action && p.NewBatteryId == r.NewBatteryId && p.Note == effectiveNote, "Mã yêu cầu bảo trì đã được sử dụng.");
            return p;
        }
        Require(r.Action == "RESET_ALARM" || RemovesBattery(r.Action), "Thao tác bảo trì không hợp lệ.");
        Require(Status(db, r.StationId).Online, "Thiết bị mất kết nối.");
        Require(db.Scalar("SELECT TOP 1 Id FROM dbo.BssCommands WHERE StationId=@s AND JSON_VALUE(Payload,'$.command')='RESTORE_STATION' AND Status IN('Pending','Sent','Unconfirmed')", ("@s", r.StationId)) == null, "Lệnh khôi phục trạm chưa kết thúc; cần đối soát trước khi bảo trì.");
        var slot = db.Rows("SELECT n.*,p.LoaiPin FROM dbo.NganTu n LEFT JOIN dbo.Pin p ON p.MaPin=n.MaPinHienTai WHERE MaTram=@s AND SoThuTu=@n", ("@s", r.StationId), ("@n", r.SlotNumber)).SingleOrDefault();
        Require(slot != null && slot["MaPinHienTai"] is string, "Ngăn chưa có pin để bảo trì.");
        string resource = $"slot:{r.StationId}:{r.SlotNumber}";
        var reserved = db.Scalar("SELECT SessionId FROM dbo.BssReservations WHERE Resource=@r", ("@r", resource)) as string;
        Require(reserved == null || r.Action == "RESET_ALARM" && db.Payload<SwapSession>("BssSessions", reserved)?.State == "NeedsAssistance", "Ngăn đang thuộc phiên đổi pin.");
        Require(db.Scalar("SELECT MaintenanceId FROM dbo.BssMaintenanceLocks WHERE Resource=@r", ("@r", resource)) == null, "Ngăn đang có phiếu bảo trì chưa kết thúc.");
        if (RemovesBattery(r.Action))
        {
            Require(db.Scalar("SELECT TOP 1 MaKH FROM dbo.KhachHang WHERE MaPinDangMuon=@p", ("@p", slot!["MaPinHienTai"])) == null && db.Scalar("SELECT SessionId FROM dbo.BssReservations WHERE Resource=@r", ("@r", "pin:" + slot["MaPinHienTai"])) == null, "Pin cũ đang thuộc khách hoặc phiên; cần đối soát.");
        }
        if (r.Action == "REPLACE_BATTERY")
        {
            Require(r.NewBatteryId != null, "Chọn pin trong kho.");
            BusinessOperations.EnsureWarehouse(db, r.NewBatteryId!);
            Require((string?)db.Scalar("SELECT LoaiPin FROM dbo.Pin WHERE MaPin=@p", ("@p", r.NewBatteryId)) == (string?)slot!["LoaiPin"], "Loại pin thay thế không tương thích.");
            Require(Convert.ToDecimal(db.Scalar("SELECT NhietDo FROM dbo.Pin WHERE MaPin=@p", ("@p", r.NewBatteryId))) < 35, "Chờ pin trong kho nguội dưới 35°C trước khi thay.");
        }

        var thermalRow = db.Rows("SELECT * FROM dbo.BssSlotCooldowns WHERE StationId=@s AND SlotNumber=@n AND ClearedAt IS NULL", ("@s", r.StationId), ("@n", r.SlotNumber)).SingleOrDefault();
        var thermal = thermalRow != null ? CooldownRow(thermalRow) : null;
        string currentPin = (string)slot!["MaPinHienTai"]!;
        bool permanentLock = IsBatteryPermanentlyLocked(db, thermal?.BatteryId ?? currentPin);
        if (r.Action == "RECALL_BATTERY")
        {
            Require(r.NewBatteryId == null, "Thu hồi để trống ngăn không nhận mã pin thay thế.");
            Require(thermal?.BatteryId == currentPin && permanentLock, "Chỉ thu hồi để trống ngăn khi pin đang bị khóa vĩnh viễn.");
        }

        if (r.Action == "RESET_ALARM")
        {
            RequireCooldownElapsed(db, r.StationId, r.SlotNumber);
            if (thermal != null)
            {
                bool needsAdmin = thermal.RequiresAdmin || thermal.EmergencyCutoff;
                if (needsAdmin || permanentLock)
                {
                    Require(!permanentLock, "Pin đã khóa vĩnh viễn. Hãy thu hồi để trống ngăn hoặc thay bằng pin kho.");
                    Require(admin, "Lần quá nhiệt thứ 3 hoặc báo động khẩn cần admin xác nhận an toàn.");
                }
                else
                {
                    Require(false, "Đợt quá nhiệt này sẽ tự phục hồi sau 5 phút và dưới 35°C; không cần xác nhận thủ công.");
                }
                Require(thermal.StableUnder35Since != null && CooldownNow >= thermal.StableUnder35Since.Value.AddSeconds(StableUnder35Seconds),
                    $"Pin cần duy trì ổn định dưới 35°C liên tục ít nhất {StableUnder35Seconds} giây trước khi Admin xác nhận reset.");
            }
        }
        else if (thermal != null)
        {
            Require(permanentLock, "Ngăn còn cách ly làm mát; xác nhận reset an toàn trước khi thay pin.");
            RequireCooldownElapsed(db, r.StationId, r.SlotNumber);
            Require(thermal.StableUnder35Since != null && CooldownNow >= thermal.StableUnder35Since.Value.AddSeconds(StableUnder35Seconds),
                $"Pin cần duy trì ổn định dưới 35°C liên tục ít nhất {StableUnder35Seconds} giây trước khi thay thu hồi.");
        }

        var c = Queue(db, r.StationId, r.Action, r.SlotNumber, r.Action == "RECALL_BATTERY" ? currentPin : r.NewBatteryId);
        if (thermal != null) c.ThermalStartedAt = thermal.StartedAt;
        if (r.Action == "RESET_ALARM") c.AdminThermalReset = admin;
        c.PreserveStationLock = (string?)db.Scalar("SELECT TrangThaiHoatDong FROM dbo.TramPin WHERE MaTram=@s", ("@s", r.StationId)) != "HoatDong";
        Save(db, c);

        string id = Guid.NewGuid().ToString("N");
        db.Exec("INSERT dbo.BssMaintenance(Id,RequestId,StationId,SlotNumber,Action,OldBatteryId,NewBatteryId,Note,ActorId,CommandId,Status) VALUES(@id,@key,@s,@n,@a,@old,@new,@note,@actor,@cmd,'Pending'); UPDATE dbo.NganTu SET KhoaBaoTri=1 WHERE MaTram=@s AND SoThuTu=@n",
            ("@id", id), ("@key", r.RequestId), ("@s", r.StationId), ("@n", r.SlotNumber), ("@a", r.Action), ("@old", currentPin), ("@new", r.NewBatteryId), ("@note", effectiveNote), ("@actor", actor), ("@cmd", c.CommandId));
        db.Exec("INSERT dbo.BssMaintenanceLocks VALUES(@r,@id)", ("@r", resource), ("@id", id));
        if (r.Action == "REPLACE_BATTERY") db.Exec("INSERT dbo.BssMaintenanceLocks VALUES(@r,@id)", ("@r", "pin:" + r.NewBatteryId), ("@id", id));
        return MaintenanceRow(db.Rows("SELECT * FROM dbo.BssMaintenance WHERE Id=@id", ("@id", id)).Single());
    });

    public MaintenanceOrder RetryMaintenance(string id, bool admin = false) => store.Write(db =>
    {
        var row = db.Rows("SELECT * FROM dbo.BssMaintenance WHERE Id=@id", ("@id", id)).SingleOrDefault() ?? throw new DomainException("Không tìm thấy phiếu.", 404);
        var order = MaintenanceRow(row);
        var old = db.Payload<DeviceCommand>("BssCommands", order.CommandId)!;
        Require(order.Status == "Failed" && old.Status == "Failed", "Chỉ gửi lại sau phản hồi thất bại rõ ràng; lệnh chưa xác nhận phải đối soát.");
        Require(Status(db, order.StationId).Online, "Thiết bị mất kết nối.");
        Require((string?)db.Scalar("SELECT MaPinHienTai FROM dbo.NganTu WHERE MaTram=@s AND SoThuTu=@n", ("@s", order.StationId), ("@n", order.SlotNumber)) == order.OldBatteryId, "Pin tại ngăn đã thay đổi, cần đối soát.");

        var thermalRow = db.Rows("SELECT * FROM dbo.BssSlotCooldowns WHERE StationId=@s AND SlotNumber=@n AND ClearedAt IS NULL", ("@s", order.StationId), ("@n", order.SlotNumber)).SingleOrDefault();
        var thermal = thermalRow != null ? CooldownRow(thermalRow) : null;
        bool permanentLock = IsBatteryPermanentlyLocked(db, thermal?.BatteryId ?? order.OldBatteryId);
        if (order.Action == "RECALL_BATTERY")
            Require(thermal != null && thermal.BatteryId == order.OldBatteryId && permanentLock, "Pin không còn ở trạng thái chờ thu hồi.");

        if (order.Action == "RESET_ALARM")
        {
            RequireCooldownElapsed(db, order.StationId, order.SlotNumber);
            if (thermal != null)
            {
                Require(!permanentLock, "Pin đã khóa vĩnh viễn. Hãy thu hồi để trống ngăn hoặc thay bằng pin kho.");
                if (thermal.RequiresAdmin || thermal.EmergencyCutoff) Require(admin, "Lần quá nhiệt thứ 3 hoặc báo động khẩn cần admin xác nhận.");
                Require(thermal.StableUnder35Since != null && CooldownNow >= thermal.StableUnder35Since.Value.AddSeconds(StableUnder35Seconds),
                    $"Pin cần duy trì ổn định dưới 35°C liên tục ít nhất {StableUnder35Seconds} giây trước khi Admin xác nhận reset.");
            }
        }
        else if (thermal != null)
        {
            Require(permanentLock, "Ngăn đang khóa làm mát.");
            RequireCooldownElapsed(db, order.StationId, order.SlotNumber);
            Require(thermal.StableUnder35Since != null && CooldownNow >= thermal.StableUnder35Since.Value.AddSeconds(StableUnder35Seconds),
                $"Pin cần duy trì ổn định dưới 35°C liên tục ít nhất {StableUnder35Seconds} giây trước khi thay thu hồi.");
        }

        var c = Queue(db, order.StationId, order.Action, order.SlotNumber, order.Action == "RECALL_BATTERY" ? order.OldBatteryId : order.NewBatteryId);
        if (thermal != null) c.ThermalStartedAt = thermal.StartedAt;
        if (order.Action == "RESET_ALARM") c.AdminThermalReset = admin;
        c.PreserveStationLock = (string?)db.Scalar("SELECT TrangThaiHoatDong FROM dbo.TramPin WHERE MaTram=@s", ("@s", order.StationId)) != "HoatDong";
        Save(db, c);
        db.Exec("UPDATE dbo.BssMaintenance SET CommandId=@cmd,Status='Pending',Result=NULL WHERE Id=@id", ("@cmd", c.CommandId), ("@id", id));
        return MaintenanceRow(db.Rows("SELECT * FROM dbo.BssMaintenance WHERE Id=@id", ("@id", id)).Single());
    });

    static void CompleteMaintenance(Db db, DeviceCommand c)
    {
        if (c.Command != "RESET_ALARM" && !RemovesBattery(c.Command)) return;
        db.Exec("UPDATE dbo.BssMaintenance SET Status='Completed',Result=N'Thiết bị xác nhận cùng telemetry an toàn.' WHERE CommandId=@c; DELETE l FROM dbo.BssMaintenanceLocks l JOIN dbo.BssMaintenance m ON m.Id=l.MaintenanceId WHERE m.CommandId=@c", ("@c", c.CommandId));
    }

    public SwapSession ReturnOldBattery(string id) => store.Write(db =>
    {
        var s = db.Payload<SwapSession>("BssSessions", id) ?? throw new DomainException("Không tìm thấy phiên.", 404);
        Require(!CoolingLocked(db, s.StationId, s.ReturnSlot), "Ngăn pin trả đang khóa làm mát.");
        if (s.State == "ReturningOldBattery") return s;
        Require(s.State == "NeedsAssistance" && s.OldInserted && !s.Charged, "Chỉ trả pin cũ cho phiên đã nhận pin nhưng chưa thu phí.");
        Require(Status(db, s.StationId).Online, "Thiết bị mất kết nối.");
        Require(db.Scalar("SELECT MaintenanceId FROM dbo.BssMaintenanceLocks WHERE Resource=@r", ("@r", $"slot:{s.StationId}:{s.ReturnSlot}")) == null, "Cần hoàn tất bảo trì ngăn trước khi trả pin.");
        Require(Convert.ToInt32(db.Scalar("SELECT COUNT(*) FROM dbo.NganTu n JOIN dbo.Pin p ON p.MaPin=n.MaPinHienTai WHERE n.MaTram=@s AND n.SoThuTu=@n AND p.MaPin=@p AND n.KhoaBaoTri=0 AND p.NhietDo<=45", ("@s", s.StationId), ("@n", s.ReturnSlot), ("@p", s.OldBatteryId))) == 1, "Pin cũ chưa an toàn để trả.");
        var existing = db.Rows("SELECT Payload FROM dbo.BssCommands WHERE JSON_VALUE(Payload,'$.sessionId')=@id AND JSON_VALUE(Payload,'$.command')='RETURN_OLD_BATTERY'", ("@id", s.Id)).Select(r => Parse<DeviceCommand>(r["Payload"])).OrderByDescending(c => c.Timestamp).FirstOrDefault();
        if (existing != null && existing.Status is "Sent" or "Unconfirmed" or "Pending" or "Completed")
        {
            if (existing.Status is "Sent" or "Unconfirmed") Queue(db, s.StationId, "QUERY_STATUS", s.ReturnSlot, existing.CommandId, s.Id);
            s.State = "ReturningOldBattery"; Save(db, s); return s;
        }
        Queue(db, s.StationId, "RETURN_OLD_BATTERY", s.ReturnSlot, s.OldBatteryId, s.Id); s.State = "ReturningOldBattery"; s.Note = "Chờ thiết bị mở ngăn và khách lấy lại pin cũ; chưa thu phí."; Save(db, s); return s;
    });
}
