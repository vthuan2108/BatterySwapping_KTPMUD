using BatterySwapping.Contracts;
namespace BatterySwapping.Core;
public sealed partial class BssEngine
{
    const int StableUnder35Seconds = 10;
    const int PermanentLockThreshold = 7;

    DateTimeOffset CooldownNow => (clock ?? TimeProvider.System).GetUtcNow();

    static SlotCooldown CooldownRow(Dictionary<string, object?> r) => new(
        (string)r["StationId"]!,
        (int)r["SlotNumber"]!,
        r["BatteryId"] as string,
        (DateTimeOffset)r["StartedAt"]!,
        (DateTimeOffset)r["UnlockAfter"]!,
        r["ClearedAt"] as DateTimeOffset?,
        Convert.ToInt32(r["IncidentCount"]),
        Convert.ToBoolean(r["RequiresAdmin"]),
        r.TryGetValue("LastHotAt", out var lha) ? lha as DateTimeOffset? : null,
        r.TryGetValue("StableUnder35Since", out var sus) ? sus as DateTimeOffset? : null,
        r.TryGetValue("EmergencyCutoff", out var ec) && ec != null && Convert.ToBoolean(ec)
    );

    static BatteryThermalState ThermalStateRow(Dictionary<string, object?> r) => new(
        (string)r["BatteryId"]!,
        Convert.ToInt32(r["IncidentCount"]),
        Convert.ToInt32(r["TotalIncidents"]),
        Convert.ToBoolean(r["RequiresAdmin"]),
        r["LastAdminResetAt"] as DateTimeOffset?,
        r.TryGetValue("PermanentLock", out var pl) && pl != null && Convert.ToBoolean(pl),
        r.TryGetValue("EmergencyShutdown", out var es) && es != null && Convert.ToBoolean(es)
    );

    public List<SlotCooldown> Cooldowns(string station) => store.Read(db => db.Rows("SELECT * FROM dbo.BssSlotCooldowns WHERE StationId=@s", ("@s", station)).Select(CooldownRow).ToList());

    public List<BatteryThermalState> ThermalStates() => store.Read(db => db.Scalar("SELECT OBJECT_ID('dbo.BssBatteryThermalState')") == null
        ? new List<BatteryThermalState>()
        : db.Rows("SELECT * FROM dbo.BssBatteryThermalState ORDER BY BatteryId").Select(ThermalStateRow).ToList());

    static bool CoolingLocked(Db db, string station, int? slot = null) =>
        Convert.ToInt32(db.Scalar("SELECT COUNT(*) FROM dbo.BssSlotCooldowns WHERE StationId=@s AND (@n IS NULL OR SlotNumber=@n) AND ClearedAt IS NULL", ("@s", station), ("@n", slot))) > 0;

    static bool IsBatteryPermanentlyLocked(Db db, string? batteryId)
    {
        if (string.IsNullOrWhiteSpace(batteryId) || db.Scalar("SELECT OBJECT_ID('dbo.BssBatteryThermalState')") == null)
            return false;
        var row = db.Rows("SELECT * FROM dbo.BssBatteryThermalState WHERE BatteryId=@b", ("@b", batteryId)).SingleOrDefault();
        if (row == null) return false;
        bool perm = row.TryGetValue("PermanentLock", out var pl) && pl != null && Convert.ToBoolean(pl);
        perm |= row.TryGetValue("EmergencyShutdown", out var es) && es != null && Convert.ToBoolean(es);
        int total = Convert.ToInt32(row["TotalIncidents"]);
        return perm || total >= PermanentLockThreshold;
    }

    static bool HasActivePermanentLockAtSlot(Db db, string station, int? slot)
    {
        if (!slot.HasValue) return false;
        var row = db.Rows("SELECT BatteryId FROM dbo.BssSlotCooldowns WHERE StationId=@s AND SlotNumber=@n AND ClearedAt IS NULL", ("@s", station), ("@n", slot.Value)).SingleOrDefault();
        return row != null && IsBatteryPermanentlyLocked(db, row["BatteryId"] as string);
    }

    static bool CoolingBlocksCommand(Db db, string station, int? slot, string command) =>
        CoolingLocked(db, station, slot) && !(command == "REPLACE_BATTERY" && HasActivePermanentLockAtSlot(db, station, slot));

    void RequireCooldownElapsed(Db db, string station, int slot)
    {
        var r = db.Rows("SELECT * FROM dbo.BssSlotCooldowns WHERE StationId=@s AND SlotNumber=@n AND ClearedAt IS NULL", ("@s", station), ("@n", slot)).SingleOrDefault();
        if (r != null)
        {
            var c = CooldownRow(r);
            Require(CooldownNow >= c.UnlockAfter, $"Ngăn {slot} đang làm mát tự động, khóa tối thiểu đến {c.UnlockAfter:O}. Không thể nhận/rút pin hoặc mở cửa trong 5 phút.");
        }
    }

    void ObserveCooldown(Db db, string station, SlotTelemetry t)
    {
        bool emergency = t.IsSmokeDetected || t.IsThermalRunaway || t.EmergencyLatched;
        var activeRow = db.Rows("SELECT * FROM dbo.BssSlotCooldowns WHERE StationId=@s AND SlotNumber=@n AND ClearedAt IS NULL", ("@s", station), ("@n", t.SlotNumber)).SingleOrDefault();
        bool activeAtSlot = activeRow != null;
        // A retained emergency requires recall but is not a still-active heat source.
        bool hot = t.Temperature >= 55 || t.IsOverheated || t.IsSmokeDetected || t.IsThermalRunaway || (emergency && !activeAtSlot);
        if(emergency && t.BatteryId!=null)
            db.Exec("UPDATE dbo.BssBatteryThermalState SET PermanentLock=1,RequiresAdmin=1,EmergencyShutdown=1 WHERE BatteryId=@b",("@b",t.BatteryId));
        var now = CooldownNow;

        if (!activeAtSlot && hot && t.BatteryId != null)
        {
            int prevCount = 0, prevTotal = 0;
            bool prevPermanent = false, prevEmergency = false;
            bool hasBatteryHistory = db.Scalar("SELECT OBJECT_ID('dbo.BssBatteryThermalState')") != null;
            if (hasBatteryHistory)
            {
                var stateRow = db.Rows("SELECT * FROM dbo.BssBatteryThermalState WHERE BatteryId=@b", ("@b", t.BatteryId)).SingleOrDefault();
                if (stateRow != null)
                {
                    prevCount = Convert.ToInt32(stateRow["IncidentCount"]);
                    prevTotal = Convert.ToInt32(stateRow["TotalIncidents"]);
                    prevPermanent = stateRow.TryGetValue("PermanentLock", out var pl) && pl != null && Convert.ToBoolean(pl);
                    prevEmergency = stateRow.TryGetValue("EmergencyShutdown", out var es) && es != null && Convert.ToBoolean(es);
                }
                int nextCount = prevCount + 1;
                int nextTotal = prevTotal + 1;
                bool permanentLock = prevPermanent || prevEmergency || emergency || nextTotal >= PermanentLockThreshold;
                bool requiresAdmin = nextCount >= 3 || emergency || permanentLock;
                bool emergencyShutdown = prevEmergency || emergency;

                if (stateRow == null)
                    db.Exec("INSERT dbo.BssBatteryThermalState(BatteryId,IncidentCount,TotalIncidents,RequiresAdmin,LastStationId,LastSlotNumber,LastStartedAt,LastClearedAt,PermanentLock,EmergencyShutdown) VALUES(@b,@c,@t,@req,@s,@n,@now,NULL,@perm,@emg)",
                        ("@b", t.BatteryId), ("@c", nextCount), ("@t", nextTotal), ("@req", requiresAdmin), ("@s", station), ("@n", t.SlotNumber), ("@now", now), ("@perm", permanentLock), ("@emg", emergencyShutdown));
                else
                    db.Exec("UPDATE dbo.BssBatteryThermalState SET IncidentCount=@c,TotalIncidents=@t,RequiresAdmin=@req,LastStationId=@s,LastSlotNumber=@n,LastStartedAt=@now,LastClearedAt=NULL,PermanentLock=@perm,EmergencyShutdown=@emg WHERE BatteryId=@b",
                        ("@b", t.BatteryId), ("@c", nextCount), ("@t", nextTotal), ("@req", requiresAdmin), ("@s", station), ("@n", t.SlotNumber), ("@now", now), ("@perm", permanentLock), ("@emg", emergencyShutdown));

                db.Exec("IF NOT EXISTS(SELECT 1 FROM dbo.BssSlotCooldowns WHERE StationId=@s AND SlotNumber=@n) " +
                        "INSERT dbo.BssSlotCooldowns(StationId,SlotNumber,BatteryId,StartedAt,UnlockAfter,IncidentCount,RequiresAdmin,LastHotAt,StableUnder35Since,EmergencyCutoff) VALUES(@s,@n,@b,@now,@until,@c,@req,@now,NULL,@emg); " +
                        "ELSE UPDATE dbo.BssSlotCooldowns SET IncidentCount=@c,RequiresAdmin=@req,BatteryId=@b,StartedAt=@now,UnlockAfter=@until,ClearedAt=NULL,LastHotAt=@now,StableUnder35Since=NULL,EmergencyCutoff=@emg WHERE StationId=@s AND SlotNumber=@n AND ClearedAt IS NOT NULL",
                    ("@s", station), ("@n", t.SlotNumber), ("@b", t.BatteryId), ("@now", now), ("@until", now.AddMinutes(5)), ("@c", nextCount), ("@req", requiresAdmin), ("@emg", emergency));

                if (db.Scalar("SELECT OBJECT_ID('dbo.BssBatteryThermalEvents')") != null)
                    db.Exec("INSERT dbo.BssBatteryThermalEvents(BatteryId,StationId,SlotNumber,EventType,StreakCount,TotalCount,RequiresAdmin,OccurredAt) VALUES(@b,@s,@n,@ev,@c,@t,@req,@now)",
                        ("@b", t.BatteryId), ("@s", station), ("@n", t.SlotNumber), ("@ev", emergency ? "RunawayOrSmoke" : "Overheat"), ("@c", nextCount), ("@t", nextTotal), ("@req", requiresAdmin), ("@now", now));
            }
            else
            {
                db.Exec("IF NOT EXISTS(SELECT 1 FROM dbo.BssSlotCooldowns WHERE StationId=@s AND SlotNumber=@n) " +
                        "INSERT dbo.BssSlotCooldowns(StationId,SlotNumber,BatteryId,StartedAt,UnlockAfter,IncidentCount,RequiresAdmin,LastHotAt,StableUnder35Since,EmergencyCutoff) VALUES(@s,@n,@b,@now,@until,1,@emg,@now,NULL,@emg); " +
                        "ELSE UPDATE dbo.BssSlotCooldowns SET IncidentCount=CASE WHEN BatteryId=@b THEN IncidentCount+1 ELSE 1 END,RequiresAdmin=CASE WHEN @emg=1 OR (BatteryId=@b AND IncidentCount+1>=3) THEN 1 ELSE 0 END,BatteryId=@b,StartedAt=@now,UnlockAfter=@until,ClearedAt=NULL,LastHotAt=@now,StableUnder35Since=NULL,EmergencyCutoff=@emg WHERE StationId=@s AND SlotNumber=@n AND ClearedAt IS NOT NULL",
                    ("@s", station), ("@n", t.SlotNumber), ("@b", t.BatteryId), ("@now", now), ("@until", now.AddMinutes(5)), ("@emg", emergency));
            }
        }
        else if (activeAtSlot && hot)
        {
            var existing = CooldownRow(activeRow!);
            var candidateUntil = now.AddMinutes(5);
            var unlockAfter = candidateUntil > existing.UnlockAfter ? candidateUntil : existing.UnlockAfter;
            bool requiresAdmin = existing.RequiresAdmin || emergency;
            bool emergencyCutoff = existing.EmergencyCutoff || emergency;

            db.Exec("UPDATE dbo.BssSlotCooldowns SET LastHotAt=@now,StableUnder35Since=NULL,UnlockAfter=@until,RequiresAdmin=@req,EmergencyCutoff=@emg WHERE StationId=@s AND SlotNumber=@n AND ClearedAt IS NULL",
                ("@now", now), ("@until", unlockAfter), ("@req", requiresAdmin), ("@emg", emergencyCutoff), ("@s", station), ("@n", t.SlotNumber));

            if (emergency && existing.BatteryId != null && db.Scalar("SELECT OBJECT_ID('dbo.BssBatteryThermalState')") != null)
            {
                var stateRow = db.Rows("SELECT TotalIncidents FROM dbo.BssBatteryThermalState WHERE BatteryId=@b", ("@b", existing.BatteryId)).SingleOrDefault();
                int total = stateRow != null ? Convert.ToInt32(stateRow["TotalIncidents"]) : existing.IncidentCount;
                db.Exec("UPDATE dbo.BssBatteryThermalState SET RequiresAdmin=1,PermanentLock=1,EmergencyShutdown=1 WHERE BatteryId=@b", ("@b", existing.BatteryId));
                if (!existing.EmergencyCutoff && db.Scalar("SELECT OBJECT_ID('dbo.BssBatteryThermalEvents')") != null)
                    db.Exec("INSERT dbo.BssBatteryThermalEvents(BatteryId,StationId,SlotNumber,EventType,StreakCount,TotalCount,RequiresAdmin,OccurredAt) VALUES(@b,@s,@n,'RunawayOrSmoke',@c,@t,1,@now)",
                        ("@b", existing.BatteryId), ("@s", station), ("@n", t.SlotNumber), ("@c", existing.IncidentCount), ("@t", total), ("@now", now));
            }
        }
        else if (activeAtSlot && !hot)
        {
            if (!t.IsDoorOpen && t.Temperature < 35)
                db.Exec("UPDATE dbo.BssSlotCooldowns SET StableUnder35Since=COALESCE(StableUnder35Since,@now) WHERE StationId=@s AND SlotNumber=@n AND ClearedAt IS NULL",
                    ("@now", now), ("@s", station), ("@n", t.SlotNumber));
            else
                db.Exec("UPDATE dbo.BssSlotCooldowns SET StableUnder35Since=NULL WHERE StationId=@s AND SlotNumber=@n AND ClearedAt IS NULL",
                    ("@s", station), ("@n", t.SlotNumber));
        }

        if (CoolingLocked(db, station, t.SlotNumber))
        {
            db.Exec("UPDATE dbo.NganTu SET KhoaBaoTri=1 WHERE MaTram=@s AND SoThuTu=@n; UPDATE p SET DongDien=0 FROM dbo.Pin p JOIN dbo.NganTu n ON n.MaPinHienTai=p.MaPin WHERE n.MaTram=@s AND n.SoThuTu=@n",
                ("@s", station), ("@n", t.SlotNumber));
        }
    }

    void HandleStationEmergency(Db db, DeviceMessage m)
    {
        var emergencySlots = m.Slots.Where(t => t.IsSmokeDetected || t.IsThermalRunaway || t.EmergencyLatched).ToArray();
        bool eventEmergency = m.Event is "SMOKE_ALARM" or "THERMAL_RUNAWAY";
        if (emergencySlots.Length == 0 && !eventEmergency) return;

        foreach (var t in emergencySlots)
        {
            string note = t.IsSmokeDetected && t.IsThermalRunaway
                ? "Phát hiện khói và thoát nhiệt mất kiểm soát; tự động ngắt khẩn toàn trạm."
                : t.IsThermalRunaway
                    ? "Phát hiện thoát nhiệt mất kiểm soát; tự động ngắt khẩn toàn trạm."
                    : "Phát hiện khói trong ngăn tủ; tự động ngắt khẩn toàn trạm.";
            db.Exec(
                "IF NOT EXISTS(SELECT 1 FROM dbo.CanhBaoIoT WHERE MaTram=@s AND MaNgan=@n AND DaXuLy=0 AND MucDoNghiemTrong=N'KhanCap' AND LoaiCanhBao LIKE N'%khói%') " +
                "INSERT dbo.CanhBaoIoT(MaTram,MaNgan,MaPin,LoaiCanhBao,GiaTriDo,MucDoNghiemTrong,GhiChu) " +
                "VALUES(@s,@n,@p,N'Báo động khói / thoát nhiệt mất kiểm soát',@temp,N'KhanCap',@note)",
                ("@s", m.StationId), ("@n", t.SlotNumber), ("@p", t.BatteryId), ("@temp", t.Temperature), ("@note", note));
        }

        if (emergencySlots.Length == 0 && eventEmergency)
        {
            decimal? temp = m.SlotNumber.HasValue ? m.Slots.FirstOrDefault(x => x.SlotNumber == m.SlotNumber.Value)?.Temperature : null;
            string? pin = m.BatteryId ?? (m.SlotNumber.HasValue ? m.Slots.FirstOrDefault(x => x.SlotNumber == m.SlotNumber.Value)?.BatteryId : null);
            string note = m.Event == "THERMAL_RUNAWAY"
                ? "Sự kiện thoát nhiệt mất kiểm soát; tự động ngắt khẩn toàn trạm."
                : "Sự kiện báo động khói; tự động ngắt khẩn toàn trạm.";
            db.Exec(
                "IF NOT EXISTS(SELECT 1 FROM dbo.CanhBaoIoT WHERE MaTram=@s AND ((@n IS NULL AND MaNgan IS NULL) OR MaNgan=@n) AND DaXuLy=0 AND MucDoNghiemTrong=N'KhanCap' AND LoaiCanhBao LIKE N'%khói%') " +
                "INSERT dbo.CanhBaoIoT(MaTram,MaNgan,MaPin,LoaiCanhBao,GiaTriDo,MucDoNghiemTrong,GhiChu) " +
                "VALUES(@s,@n,@p,N'Báo động khói / thoát nhiệt mất kiểm soát',@temp,N'KhanCap',@note)",
                ("@s", m.StationId), ("@n", m.SlotNumber), ("@p", pin), ("@temp", temp), ("@note", note));
        }

        foreach (var row in db.Rows("SELECT Payload FROM dbo.BssCommands WHERE StationId=@s AND Status IN ('Pending','Sent','Unconfirmed')", ("@s", m.StationId)))
        {
            var cmd = Parse<DeviceCommand>(row["Payload"]);
            if (cmd.Command is "UNLOCK_SLOT" or "EJECT_BATTERY")
            {
                cmd.Status = "Cancelled";
                cmd.Note = "Ngắt khẩn toàn trạm do báo động khói / thoát nhiệt.";
                Save(db, cmd);
            }
        }

        foreach (var row in db.Rows("SELECT Payload FROM dbo.BssSessions WHERE StationId=@s AND Active=1", ("@s", m.StationId)))
        {
            var s = Parse<SwapSession>(row["Payload"]);
            s.State = (s.OldInserted || s.Charged) ? "NeedsAssistance" : "ClosingCancelled";
            s.Note = "Ngắt khẩn toàn trạm do báo động khói / thoát nhiệt";
            Save(db, s);
        }

        db.Exec("UPDATE dbo.TramPin SET TrangThaiHoatDong=N'TamDung' WHERE MaTram=@s; UPDATE dbo.NganTu SET KhoaBaoTri=1 WHERE MaTram=@s; UPDATE p SET DongDien=0 FROM dbo.Pin p JOIN dbo.NganTu n ON n.MaPinHienTai=p.MaPin WHERE n.MaTram=@s", ("@s", m.StationId));
        bool hasCutoff = Convert.ToInt32(db.Scalar("SELECT COUNT(*) FROM dbo.BssCommands WHERE StationId=@s AND Status IN ('Pending','Sent','Unconfirmed') AND JSON_VALUE(Payload,'$.command')='CUT_OFF'", ("@s", m.StationId))) > 0;
        // A retained alarm must not enqueue another cutoff every second after a safe ACK.
        if (!hasCutoff && m.Slots.Length > 0 && m.Slots.All(t => !t.IsDoorOpen && t.IsLocked && t.Current == 0))
            hasCutoff = Convert.ToInt32(db.Scalar("SELECT COUNT(*) FROM dbo.BssCommands WHERE StationId=@s AND Status='Completed' AND JSON_VALUE(Payload,'$.command')='CUT_OFF'", ("@s", m.StationId))) > 0;
        if (!hasCutoff)
        {
            var cutoff = Queue(db, m.StationId, "CUT_OFF");
            cutoff.Note = "Tự động ngắt khẩn toàn trạm do báo động khói / thoát nhiệt.";
            Save(db, cutoff);
        }
    }

    void ClearThermalCooldown(Db db, DeviceCommand c)
    {
        var activeRow = db.Rows("SELECT * FROM dbo.BssSlotCooldowns WHERE StationId=@s AND SlotNumber=@n AND ClearedAt IS NULL", ("@s", c.StationId), ("@n", c.SlotNumber)).SingleOrDefault();
        if (activeRow == null) return;
        var cooldown = CooldownRow(activeRow);
        var now = CooldownNow;
        bool isReplace = c.Command == "REPLACE_BATTERY";
        bool resetStreak = !isReplace && (cooldown.RequiresAdmin || cooldown.EmergencyCutoff) && c.AdminThermalReset;
        int updatedCount = (resetStreak || isReplace) ? 0 : cooldown.IncidentCount;
        bool updatedReq = !isReplace && !c.AdminThermalReset && cooldown.RequiresAdmin;

        db.Exec("UPDATE dbo.BssSlotCooldowns SET IncidentCount=@c,RequiresAdmin=@req,EmergencyCutoff=0,StableUnder35Since=NULL,ClearedAt=@now WHERE StationId=@s AND SlotNumber=@n AND ClearedAt IS NULL",
            ("@c", updatedCount), ("@req", updatedReq), ("@now", now), ("@s", c.StationId), ("@n", c.SlotNumber));

        if (cooldown.BatteryId != null && db.Scalar("SELECT OBJECT_ID('dbo.BssBatteryThermalState')") != null)
        {
            var stateRow = db.Rows("SELECT TotalIncidents FROM dbo.BssBatteryThermalState WHERE BatteryId=@b", ("@b", cooldown.BatteryId)).SingleOrDefault();
            int total = stateRow != null ? Convert.ToInt32(stateRow["TotalIncidents"]) : cooldown.IncidentCount;
            if (resetStreak)
                db.Exec("UPDATE dbo.BssBatteryThermalState SET IncidentCount=0,RequiresAdmin=0,EmergencyShutdown=0,LastClearedAt=@now,LastAdminResetAt=@now WHERE BatteryId=@b", ("@now", now), ("@b", cooldown.BatteryId));
            else if (isReplace)
                db.Exec("UPDATE dbo.BssBatteryThermalState SET PermanentLock=CASE WHEN EmergencyShutdown=1 THEN 1 ELSE PermanentLock END,EmergencyShutdown=0,LastClearedAt=@now WHERE BatteryId=@b", ("@now", now), ("@b", cooldown.BatteryId));
            else
                db.Exec("UPDATE dbo.BssBatteryThermalState SET RequiresAdmin=@req,EmergencyShutdown=0,LastClearedAt=@now WHERE BatteryId=@b", ("@req", updatedReq), ("@now", now), ("@b", cooldown.BatteryId));

            if (db.Scalar("SELECT OBJECT_ID('dbo.BssBatteryThermalEvents')") != null)
            {
                string ev = isReplace ? "ReplaceQuarantine" : (resetStreak ? "AdminReset" : (c.Command == "AUTO_RESET_ALARM" ? "AutoReset" : "ManualReset"));
                db.Exec("INSERT dbo.BssBatteryThermalEvents(BatteryId,StationId,SlotNumber,EventType,StreakCount,TotalCount,RequiresAdmin,ActorCommandId,OccurredAt) VALUES(@b,@s,@n,@ev,@c,@t,@req,@cmd,@now)",
                    ("@b", cooldown.BatteryId), ("@s", c.StationId), ("@n", c.SlotNumber), ("@ev", ev), ("@c", updatedCount), ("@t", total), ("@req", updatedReq), ("@cmd", c.CommandId), ("@now", now));
            }
        }
    }

    void QueueAutomaticThermalRecovery(Db db)
    {
        var rows = db.Rows(
            "SELECT c.* FROM dbo.BssSlotCooldowns c " +
            "JOIN dbo.NganTu n ON n.MaTram=c.StationId AND n.SoThuTu=c.SlotNumber " +
            "JOIN dbo.Pin p ON p.MaPin=n.MaPinHienTai " +
            "LEFT JOIN dbo.BssBatteryThermalState b ON b.BatteryId=c.BatteryId " +
            "WHERE c.ClearedAt IS NULL AND c.RequiresAdmin=0 AND c.IncidentCount<3 AND c.EmergencyCutoff=0 AND COALESCE(b.PermanentLock,0)=0 AND c.StableUnder35Since IS NOT NULL AND c.BatteryId=p.MaPin AND p.NhietDo<35 AND n.CuaDangMo=0");
        foreach (var row in rows)
        {
            var cooldown = CooldownRow(row);
            if (cooldown.RequiresAdmin || cooldown.IncidentCount >= 3 || cooldown.EmergencyCutoff || cooldown.StableUnder35Since == null) continue;
            if (IsBatteryPermanentlyLocked(db, cooldown.BatteryId)) continue;
            if (CooldownNow < cooldown.UnlockAfter || CooldownNow < cooldown.StableUnder35Since.Value.AddSeconds(StableUnder35Seconds) || !Status(db, cooldown.StationId).Online) continue;
            if (db.Scalar("SELECT MaintenanceId FROM dbo.BssMaintenanceLocks WHERE Resource=@r", ("@r", $"slot:{cooldown.StationId}:{cooldown.SlotNumber}")) != null) continue;
            var last = db.Rows("SELECT Payload FROM dbo.BssCommands WHERE StationId=@s AND JSON_VALUE(Payload,'$.command')='AUTO_RESET_ALARM' AND JSON_VALUE(Payload,'$.slotNumber')=@n", ("@s", cooldown.StationId), ("@n", cooldown.SlotNumber.ToString()))
                .Select(r => Parse<DeviceCommand>(r["Payload"]))
                .Where(c => c.ThermalStartedAt == cooldown.StartedAt)
                .OrderByDescending(c => c.Timestamp)
                .FirstOrDefault();
            if (last != null && (last.Status != "Failed" || CooldownNow < last.Timestamp.AddSeconds(5))) continue;
            var command = Queue(db, cooldown.StationId, "AUTO_RESET_ALARM", cooldown.SlotNumber, cooldown.BatteryId);
            command.Timestamp = CooldownNow;
            command.ThermalStartedAt = cooldown.StartedAt;
            command.PreserveStationLock = (string?)db.Scalar("SELECT TrangThaiHoatDong FROM dbo.TramPin WHERE MaTram=@s", ("@s", cooldown.StationId)) != "HoatDong";
            Save(db, command);
        }
    }

    void ValidateThermalRecovery(Db db, DeviceCommand command)
    {
        var row = db.Rows("SELECT * FROM dbo.BssSlotCooldowns WHERE StationId=@s AND SlotNumber=@n AND ClearedAt IS NULL", ("@s", command.StationId), ("@n", command.SlotNumber)).SingleOrDefault();
        if (row == null)
        {
            Require(command.Command != "AUTO_RESET_ALARM", "Không có đợt quá nhiệt để tự phục hồi.");
            return;
        }
        var cooldown = CooldownRow(row);
        RequireCooldownElapsed(db, command.StationId, command.SlotNumber!.Value);
        Require(command.ThermalStartedAt == cooldown.StartedAt, "Lệnh phục hồi không thuộc đợt quá nhiệt hiện tại.");
        bool permanentLock = IsBatteryPermanentlyLocked(db, cooldown.BatteryId);
        Require(!permanentLock || command.Command == "REPLACE_BATTERY", "Pin đã khóa vĩnh viễn do quá nhiệt lặp lại quá giới hạn; bắt buộc thay thu hồi vào Quarantine bằng REPLACE_BATTERY.");
        Require(cooldown.StableUnder35Since != null && CooldownNow >= cooldown.StableUnder35Since.Value.AddSeconds(StableUnder35Seconds),
            $"Pin cần duy trì ổn định dưới 35°C liên tục ít nhất {StableUnder35Seconds} giây trước khi phục hồi.");
        if (command.Command != "REPLACE_BATTERY")
        {
            Require((!cooldown.RequiresAdmin && !cooldown.EmergencyCutoff) || (command.Command == "RESET_ALARM" && command.AdminThermalReset),
                "Ngăn đã quá nhiệt lần thứ 3 hoặc báo động khẩn; cần admin xác nhận.");
        }
    }
}
