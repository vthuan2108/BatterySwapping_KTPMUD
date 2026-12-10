using BatterySwapping.Contracts;
using BatterySwapping.Core;

internal static class CooldownRegression
{
    public static void Run()
    {
        // This suite never reads the running application's connection string.
        var store = new SqlStore(@"Server=.\SQLEXPRESS;Database=BssArchitectureTests_20261121;Trusted_Connection=True;TrustServerCertificate=True;Connect Timeout=5;");
        foreach (var script in new[] { "06_Runtime.sql", "07_Business.sql", "08_Maintenance.sql", "09_Cooldowns.sql", "10_AutoThermal.sql", "11_ThirdThermal.sql", "12_BatteryThermalIncidents.sql", "14_ThermalSafetyV2.sql" })
            store.Migrate(File.ReadAllText(Path.Combine("Database", script)));
        string suffix = Guid.NewGuid().ToString("N")[..10];
        string station = "COOL-" + suffix, pin = "COOLPIN-" + suffix, repPin = "REPPIN-" + suffix;
        var clock = new ManualClock(DateTimeOffset.UtcNow);
        var engine = new BssEngine(store, clock);
        store.Write(db => db.Exec("INSERT dbo.TramPin(MaTram,TenTram,DiaChi,SoLuongNgan) VALUES(@s,N'Cooldown test',N'Isolated fixture',2); INSERT dbo.Pin(MaPin,LoaiPin,SoC,SoH,NhietDo,TrangThai) VALUES(@p,N'Lithium LFP 72V-30Ah',95,96,30,N'DaDay'); INSERT dbo.NganTu(MaTram,SoThuTu,MaPinHienTai,TrangThaiNgan) VALUES(@s,1,@p,N'CoPin'),(@s,2,NULL,N'Trong')", ("@s", station), ("@p", pin)));
        string lease = engine.Lease(new DeviceLease(station, "cooldown-regression")).LeaseId;
        long sequence = 0;
        var slots = new[] { new SlotTelemetry(1, pin, 95, 96, 65, 73, 0, false, false, true), new SlotTelemetry(2, null, 0, 0, 28, 0, 0, false, false, false) };
        void Send(string? command = null, string? ev = null, int? slot = null, string? battery = null, bool success = true)
        {
            engine.Receive(new DeviceMessage(1, station, lease, Guid.NewGuid().ToString("N"), ++sequence, DateTimeOffset.UtcNow, ev ?? (command == null ? null : "ACK"), command, null, slot, battery, success, slots));
        }
        MaintenanceOrder Reset(bool admin = false, int slot = 1, string note = "Cooldown regression kiểm tra hiện trường", string? report = "Biên bản kiểm tra an toàn thực tế đạt chuẩn.")
            => engine.CreateMaintenance(new MaintenanceOrderRequest(station, slot, "RESET_ALARM", null, note, Guid.NewGuid().ToString(), report?.Length>=10 ? $"Nguyên nhân: Nhiệt tăng lặp lại\nThao tác: {report}\nKết quả: Số đo đã được kiểm tra" : report), 1, admin);
        SlotCooldown Cooldown(int slot = 1) => engine.Cooldowns(station).Single(c => c.SlotNumber == slot);
        DeviceCommand[] Automatic() => engine.Commands(station).Where(c => c.Command == "AUTO_RESET_ALARM").ToArray();
        bool Locked(int slot = 1) => store.Read(db => Convert.ToBoolean(db.Scalar("SELECT KhoaBaoTri FROM dbo.NganTu WHERE MaTram=@s AND SoThuTu=@n", ("@s", station), ("@n", slot))));
        DeviceCommand Claim(string expected)
        {
            // Call only with the fixture server stopped: ClaimCommand owns the global outbox.
            var c = engine.ClaimCommand();
            Check(c?.CommandId == expected, "requested device command dispatched");
            return c!;
        }
        try
        {
            // Preventive protection at 45°C - 54.9°C: 0A current without triggering cooldown lock, then resumes below 45°C.
            slots[0] = slots[0] with { Temperature = 48.5m, Current = 15m, IsLocked = false };
            Send();
            Check(store.Read(db => Convert.ToDecimal(db.Scalar("SELECT DongDien FROM dbo.Pin WHERE MaPin=@p", ("@p", pin)))) == 0m && !Locked() && engine.Cooldowns(station).Count == 0,
                "45-54.9C preventive protection zeroes charging current without cooldown isolation");
            slots[0] = slots[0] with { Temperature = 30m, Current = 15m, IsLocked = false };
            Send();
            Check(store.Read(db => Convert.ToDecimal(db.Scalar("SELECT DongDien FROM dbo.Pin WHERE MaPin=@p", ("@p", pin)))) == 15m,
                "charging current resumes once temperature drops below 45C");

            slots[0] = slots[0] with { Temperature = 30, Current = 0, IsLocked = false }; Send();
            var queuedRestore = engine.RequestCommand(station, new CommandRequest("RESTORE_STATION"));
            var queuedUnlock = engine.RequestCommand(station, new CommandRequest("UNLOCK_SLOT", 1));
            slots[0] = slots[0] with { Temperature = 65, IsLocked = true };
            Send();
            Check(engine.ClaimCommand() == null && engine.ClaimCommand() == null, "commands queued before overheating are not dispatched after isolation");
            Check(engine.Commands(station).Single(c => c.CommandId == queuedRestore.CommandId).Status == "Failed", "queued station restore cannot bypass new cooldown");
            Check(engine.Commands(station).Single(c => c.CommandId == queuedUnlock.CommandId).Status == "Failed", "queued door unlock cannot bypass new cooldown");
            var first = engine.Cooldowns(station).Single();
            Check(first.UnlockAfter - first.StartedAt == TimeSpan.FromMinutes(5), "overheat creates exactly five real minutes of isolation");
            Check(Locked(), "overheat locks the affected cabinet slot");

            // Sliding 5-minute extension on continued hot telemetry without incrementing IncidentCount.
            clock.Advance(TimeSpan.FromSeconds(20)); Send();
            var extended = engine.Cooldowns(station).Single();
            Check(extended.UnlockAfter == clock.GetUtcNow().AddMinutes(5) && extended.UnlockAfter > first.UnlockAfter && extended.IncidentCount == 1,
                "repeated hot telemetry extends cooldown via sliding 5-minute window without recounting incident");
            Check(extended.LastHotAt == clock.GetUtcNow() && extended.StableUnder35Since == null,
                "repeated hot telemetry updates LastHotAt and keeps StableUnder35Since null");
            engine = new BssEngine(store, clock);
            Check(engine.Cooldowns(station).Single().UnlockAfter == extended.UnlockAfter, "sliding cooldown deadline survives engine recreation");

            slots[0] = slots[0] with { Temperature = 30 }; Send();
            Denied(() => engine.RequestCommand(station, new CommandRequest("UNLOCK_SLOT", 1)), "cooled pin cannot open before five minutes");
            Denied(() => Reset(), "technician cannot reset before five minutes");
            var other = engine.RequestCommand(station, new CommandRequest("UNLOCK_SLOT", 2)); Claim(other.CommandId);
            slots[1] = slots[1] with { IsDoorOpen = true }; Send(other.CommandId);
            Check(store.Read(db => Convert.ToBoolean(db.Scalar("SELECT CuaDangMo FROM dbo.NganTu WHERE MaTram=@s AND SoThuTu=2", ("@s", station)))), "unaffected slot remains independently operable");
            slots[1] = slots[1] with { IsDoorOpen = false };
            clock.Set(extended.UnlockAfter.AddSeconds(-1));
            Denied(() => Reset(), "4 minutes 59 seconds is still locked");
            engine.Tick();
            Check(Automatic().Length == 0 && Locked(), "4 minutes 59 seconds cannot queue automatic recovery");
            clock.Set(extended.UnlockAfter);
            slots[0] = slots[0] with { Temperature = 60 }; Send(); engine.Tick();
            Check(Locked() && Cooldown().ClearedAt == null && Automatic().Length == 0, "five minutes expiring while hot never unlocks or queues recovery");
            var afterHotExpire = Cooldown();
            clock.Set(afterHotExpire.UnlockAfter);

            for (int incident = 1; incident <= 3; incident++)
            {
                if (incident > 1)
                {
                    clock.Advance(TimeSpan.FromSeconds(1));
                    slots[0] = slots[0] with { Temperature = 65, IsLocked = true }; Send();
                    var started = Cooldown();
                    Check(started.ClearedAt == null && started.UnlockAfter == clock.GetUtcNow().AddMinutes(5), $"episode {incident} starts a fresh five-minute deadline");
                    if (incident == 3)
                    {
                        // Simulate a still-active third episode recorded by the previous policy.
                        store.Write(db => db.Exec("UPDATE dbo.BssSlotCooldowns SET RequiresAdmin=0 WHERE StationId=@s", ("@s", station)));
                        var migration = File.ReadAllText(Path.Combine("Database", "11_ThirdThermal.sql"));
                        store.Migrate(migration); store.Migrate(migration);
                        Check(Cooldown() == started, "third-episode migration is repeatable and preserves timer, battery, count and active history");
                    }
                    Send(); Send();
                    Check(Cooldown().IncidentCount == incident, $"episode {incident} counts once despite repeated hot telemetry");
                    slots[0] = slots[0] with { Temperature = 30 }; Send();
                    clock.Set(started.UnlockAfter.AddSeconds(-1)); engine.Tick();
                    Check(Automatic().Length == incident - 1 && Locked(), $"episode {incident} remains locked before minimum deadline");
                    Denied(() => Reset(true), $"episode {incident} even Admin cannot reset before deadline");
                    clock.Set(started.UnlockAfter);
                }
                Check(Cooldown().IncidentCount == incident && Cooldown().RequiresAdmin == (incident >= 3), $"episode {incident} persists exact count and Admin requirement");
                engine = new BssEngine(store, clock);
                Check(Cooldown().IncidentCount == incident, $"episode {incident} count survives engine recreation");
                slots[0] = slots[0] with { Temperature = 35, IsLocked = true }; Send(); engine.Tick();
                Check(Automatic().Length == incident - 1 && Locked() && Cooldown().StableUnder35Since == null, $"episode {incident} exactly 35 degrees is insufficient for recovery");

                // Continuous 10s < 35C stability gate: 0s reading -> spike back to 36C resets timer -> sustained 10s <35C unlocks recovery.
                slots[0] = slots[0] with { Temperature = 30, IsLocked = true }; Send();
                engine.Tick();
                Check(Automatic().Length == incident - 1 && Cooldown().StableUnder35Since == clock.GetUtcNow(), $"episode {incident} single <35C reading does not immediately queue automatic recovery");
                if (incident == 1)
                {
                    clock.Advance(TimeSpan.FromSeconds(11));
                    store.Write(db=>db.Exec("UPDATE dbo.BssDevices SET LastSeen=DATEADD(second,-6,SYSDATETIMEOFFSET()) WHERE StationId=@s",("@s",station)));
                    Send();engine.Tick();
                    Check(Cooldown().StableUnder35Since==clock.GetUtcNow() && Automatic().Length==0,"telemetry gap restarts continuous stability instead of counting unobserved time");
                    clock.Advance(TimeSpan.FromSeconds(5));
                    slots[0] = slots[0] with { Temperature = 36, IsLocked = true }; Send();
                    Check(Cooldown().StableUnder35Since == null, "spike to 36C resets StableUnder35Since timer");
                    engine.Tick();
                    Check(Automatic().Length == 0, "no automatic recovery after 36C spike");
                    clock.Advance(TimeSpan.FromSeconds(2));
                    slots[0] = slots[0] with { Temperature = 30, IsLocked = true }; Send();
                    clock.Advance(TimeSpan.FromSeconds(9)); Send(); engine.Tick();
                    Check(Automatic().Length == 0, "9 seconds under 35C is still insufficient for recovery");
                    clock.Advance(TimeSpan.FromSeconds(1)); Send();
                }
                else
                {
                    if (incident == 3)
                        Denied(() => Reset(true), "third episode Admin reset rejected before 10s continuous <35C stability");
                    clock.Advance(TimeSpan.FromSeconds(10)); Send();
                }

                if (incident <= 2)
                {
                    Denied(() => Reset(), $"episode {incident} rejects technician manual reset and waits for automation");
                    Denied(() => Reset(true), $"episode {incident} rejects unnecessary Admin manual reset");
                    engine.Tick(); engine.Tick();
                    var automatic = Automatic();
                    Check(automatic.Length == incident, $"episode {incident} queues exactly one automatic recovery command");
                    var command = automatic.Single(c => c.ThermalStartedAt == Cooldown().StartedAt);
                    Check(command.SlotNumber == 1 && command.BatteryId == pin && !command.AdminThermalReset, "automatic command targets the same battery and episode without Admin authorization");
                    Claim(command.CommandId);
                    Check(Locked() && Cooldown().ClearedAt == null, "queue and dispatch do not unlock before device acknowledgement");
                    if (incident == 1)
                    {
                        slots[0] = slots[0] with { Temperature = 60, IsLocked = command.PreserveStationLock };
                        Denied(() => Send(command.CommandId), "hot automatic success acknowledgement cannot finish recovery");
                        Check(Locked() && Cooldown().ClearedAt == null, "rejected hot acknowledgement preserves isolation");
                        clock.Set(Cooldown().UnlockAfter);
                        slots[0] = slots[0] with { Temperature = 30, IsLocked = command.PreserveStationLock }; Send();
                        clock.Advance(TimeSpan.FromSeconds(10)); Send();
                    }
                    slots[0] = slots[0] with { Temperature = 30, IsLocked = command.PreserveStationLock }; Send(command.CommandId);
                    Check(!Locked() && Cooldown().ClearedAt == clock.GetUtcNow() && Cooldown().IncidentCount == incident, $"episode {incident} safe automatic ACK clears lock and preserves incident history");
                    engine.Tick();
                    Check(Automatic().Length == incident, "completed recovery is not queued again");
                }
                else
                {
                    engine.Tick(); engine.Tick();
                    Check(Automatic().Length == 2 && Locked() && Cooldown().ClearedAt == null, "third episode stays locked and never queues automatic reset");
                    Denied(() => Reset(), "third episode technician cannot approve recovery");
                    Denied(() => engine.RequestCommand(station, new CommandRequest("UNLOCK_SLOT", 1)), "third episode cannot bypass Admin reset through door command");
                    var reset = Reset(true, note: "", report: null); var command = Claim(reset.CommandId);
                    Check(command.AdminThermalReset && command.ThermalStartedAt == Cooldown().StartedAt, "third reset records Admin approval for the current episode");
                    Check(Locked() && Cooldown().ClearedAt == null, "Admin approval alone still requires device acknowledgement");
                    slots[0] = slots[0] with { Temperature = 30, IsLocked = command.PreserveStationLock }; Send(reset.CommandId);
                    Check(!Locked() && Cooldown().ClearedAt == clock.GetUtcNow() && Cooldown().IncidentCount == 0 && !Cooldown().RequiresAdmin, "safe Admin recovery clears the third lock and resets incident counter");
                    Check(engine.MaintenanceOrders().Single(x => x.Id == reset.Id).Status == "Completed", "Admin maintenance completes only after safe acknowledgement");
                    var thermalAfterFirstReset = engine.ThermalStates().Single(x => x.BatteryId == pin);
                    Check(thermalAfterFirstReset.IncidentCount == 0 && thermalAfterFirstReset.TotalIncidents == 3 && !thermalAfterFirstReset.RequiresAdmin && thermalAfterFirstReset.LastAdminResetAt == clock.GetUtcNow(), "ThermalStates exposes TotalIncidents >= 3 and LastAdminResetAt after first Admin reset");
                }
            }
            var ordinary = Reset(); var ordinaryCommand = Claim(ordinary.CommandId);
            Check(!ordinaryCommand.AdminThermalReset && ordinaryCommand.ThermalStartedAt == null, "ordinary nonthermal technician maintenance remains available");
            slots[0] = slots[0] with { Temperature = 30, IsLocked = ordinaryCommand.PreserveStationLock }; Send(ordinary.CommandId);
            Check(engine.MaintenanceOrders().Single(x => x.Id == ordinary.Id).Status == "Completed" && Cooldown().IncidentCount == 0, "ordinary maintenance completes without changing cleared thermal history");
            clock.Advance(TimeSpan.FromSeconds(1)); slots[0] = slots[0] with { Temperature = 65, IsLocked = true }; Send();
            Check(Cooldown().IncidentCount == 1 && !Cooldown().RequiresAdmin && Cooldown().ClearedAt == null, "first incident after Admin reset begins a new automatic-recovery cycle");
            Denied(() => engine.RequestCommand(station, new CommandRequest("UNLOCK_MAINTENANCE", 1)), "manual unlock cannot bypass active thermal cooldown");
            int hotAlertId = store.Write(db => Convert.ToInt32(db.Scalar("INSERT dbo.CanhBaoIoT(MaTram,MaNgan,MaPin,LoaiCanhBao,GiaTriDo,MucDoNghiemTrong) VALUES(@s,1,@p,N'QuaNhiet',65,N'KhanCap'); SELECT CAST(SCOPE_IDENTITY() AS int)", ("@s", station), ("@p", pin))));
            Denied(() => engine.ResolveAlert(hotAlertId, "Admin (Admin)", "Attempt bypass"), "direct alert resolve rejected during active thermal cooldown");

            // Empty slot manual lock/unlock via UNLOCK_MAINTENANCE without requiring a battery.
            slots[1] = slots[1] with { IsDoorOpen = false, IsLocked = true };
            var lockEmpty = engine.RequestCommand(station, new CommandRequest("LOCK_SLOT", 2)); Claim(lockEmpty.CommandId); Send(lockEmpty.CommandId);
            Check(store.Read(db => Convert.ToBoolean(db.Scalar("SELECT KhoaBaoTri FROM dbo.NganTu WHERE MaTram=@s AND SoThuTu=2", ("@s", station)))), "empty slot can be locked for maintenance");
            var unlockEmpty = engine.RequestCommand(station, new CommandRequest("UNLOCK_MAINTENANCE", 2)); Claim(unlockEmpty.CommandId);
            slots[1] = slots[1] with { IsLocked = false, IsDoorOpen = false }; Send(unlockEmpty.CommandId);
            Check(!store.Read(db => Convert.ToBoolean(db.Scalar("SELECT KhoaBaoTri FROM dbo.NganTu WHERE MaTram=@s AND SoThuTu=2", ("@s", station)))), "empty slot unlocks cleanly via UNLOCK_MAINTENANCE");

            // Complete episode 1 on slot 1, then move battery to slot 2 to verify cross-slot cumulative IncidentCount.
            clock.Set(Cooldown().UnlockAfter); slots[0] = slots[0] with { Temperature = 30, IsLocked = true }; Send();
            clock.Advance(TimeSpan.FromSeconds(10)); Send();
            engine.Tick(); var autoSlot1 = Automatic().OrderByDescending(c => c.Timestamp).First(); Claim(autoSlot1.CommandId);
            slots[0] = slots[0] with { Temperature = 30, IsLocked = false }; Send(autoSlot1.CommandId);
            store.Write(db => db.Exec("UPDATE dbo.NganTu SET MaPinHienTai=NULL,TrangThaiNgan=N'Trong' WHERE MaTram=@s AND SoThuTu=1; UPDATE dbo.NganTu SET MaPinHienTai=@p,TrangThaiNgan=N'CoPin' WHERE MaTram=@s AND SoThuTu=2", ("@s", station), ("@p", pin)));
            slots[0] = new SlotTelemetry(1, null, 0, 0, 28, 0, 0, false, false, false);
            slots[1] = new SlotTelemetry(2, pin, 95, 96, 65, 73, 0, false, false, true);
            clock.Advance(TimeSpan.FromSeconds(1)); Send();
            var slot2Ep2 = engine.Cooldowns(station).Single(c => c.SlotNumber == 2);
            Check(slot2Ep2.IncidentCount == 2 && !slot2Ep2.RequiresAdmin, "moving battery to another slot preserves cumulative IncidentCount (2)");
            clock.Set(slot2Ep2.UnlockAfter); slots[1] = slots[1] with { Temperature = 30, IsLocked = true }; Send();
            clock.Advance(TimeSpan.FromSeconds(10)); Send();
            engine.Tick(); var autoSlot2 = Automatic().OrderByDescending(c => c.Timestamp).First(); Claim(autoSlot2.CommandId);
            slots[1] = slots[1] with { Temperature = 30, IsLocked = false }; Send(autoSlot2.CommandId);
            clock.Advance(TimeSpan.FromSeconds(1)); slots[1] = slots[1] with { Temperature = 65, IsLocked = true }; Send();
            var slot2Ep3 = engine.Cooldowns(station).Single(c => c.SlotNumber == 2);
            Check(slot2Ep3.IncidentCount == 3 && slot2Ep3.RequiresAdmin, "third cumulative thermal episode across slots requires Admin");
            clock.Set(slot2Ep3.UnlockAfter); slots[1] = slots[1] with { Temperature = 30, IsLocked = true }; Send();
            clock.Advance(TimeSpan.FromSeconds(10)); Send();
            var adminReset2 = Reset(true, slot: 2, note: "Admin reset cross-slot", report: "Kiểm tra hiện trường lần 6 đạt an toàn.");
            Claim(adminReset2.CommandId); slots[1] = slots[1] with { Temperature = 30, IsLocked = false }; Send(adminReset2.CommandId);
            Check(engine.Cooldowns(station).Single(c => c.SlotNumber == 2).IncidentCount == 0, "Admin reset clears cross-slot streak");
            Check(store.Read(db => Convert.ToInt32(db.Scalar("SELECT IncidentCount FROM dbo.BssBatteryThermalState WHERE BatteryId=@p", ("@p", pin)))) == 0 && store.Read(db => Convert.ToInt32(db.Scalar("SELECT TotalIncidents FROM dbo.BssBatteryThermalState WHERE BatteryId=@p", ("@p", pin)))) == 6, "battery thermal state resets streak while preserving total incident audit");
            var thermalAfterSecondReset = engine.ThermalStates().Single(x => x.BatteryId == pin);
            Check(thermalAfterSecondReset.IncidentCount == 0 && thermalAfterSecondReset.TotalIncidents >= 3 && thermalAfterSecondReset.TotalIncidents == 6 && !thermalAfterSecondReset.RequiresAdmin && thermalAfterSecondReset.LastAdminResetAt == clock.GetUtcNow() && !thermalAfterSecondReset.PermanentLock, "ThermalStates exposes cumulative TotalIncidents = 6 without PermanentLock yet");
            Check(store.Read(db => Convert.ToInt32(db.Scalar("SELECT COUNT(*) FROM dbo.BssBatteryThermalEvents WHERE BatteryId=@p AND EventType='AdminReset'", ("@p", pin)))) == 2, "thermal audit log records Admin resets");

            // UNLOCK_MAINTENANCE works on a battery at 40C (>= 35C, < 55C) without thermal cooldown.
            slots[1] = slots[1] with { Temperature = 40, IsLocked = true }; Send();
            var lockWarm = engine.RequestCommand(station, new CommandRequest("LOCK_SLOT", 2)); Claim(lockWarm.CommandId); Send(lockWarm.CommandId);
            var unlockWarm = engine.RequestCommand(station, new CommandRequest("UNLOCK_MAINTENANCE", 2)); Claim(unlockWarm.CommandId);
            slots[1] = slots[1] with { IsLocked = false, IsDoorOpen = false }; Send(unlockWarm.CommandId);
            Check(!store.Read(db => Convert.ToBoolean(db.Scalar("SELECT KhoaBaoTri FROM dbo.NganTu WHERE MaTram=@s AND SoThuTu=2", ("@s", station)))), "UNLOCK_MAINTENANCE unlocks 40C non-overheated slot without <35C requirement");

            // Safe alert resolution for mild alert without locking slot.
            int mildAlertId = store.Write(db => Convert.ToInt32(db.Scalar("INSERT dbo.CanhBaoIoT(MaTram,MaNgan,MaPin,LoaiCanhBao,GiaTriDo,MucDoNghiemTrong) VALUES(@s,2,@p,N'NhietDoTang',40,N'CanhBao'); SELECT CAST(SCOPE_IDENTITY() AS int)", ("@s", station), ("@p", pin))));
            var resolvedAlert = engine.ResolveAlert(mildAlertId, "Tech (KyThuatVien)", "Mild warning checked");
            Check(Convert.ToBoolean(resolvedAlert["DaXuLy"]) && !store.Read(db => Convert.ToBoolean(db.Scalar("SELECT KhoaBaoTri FROM dbo.NganTu WHERE MaTram=@s AND SoThuTu=2", ("@s", station)))), "safe alert resolve marks DaXuLy=1 without locking healthy slot");

            // 7th cumulative episode sets PermanentLock = true, blocks Admin RESET_ALARM, and allows REPLACE_BATTERY to Quarantine.
            clock.Advance(TimeSpan.FromSeconds(1));
            slots[1] = slots[1] with { Temperature = 65, IsLocked = true }; Send();
            var ep7 = Cooldown(2);
            var thermalEp7 = engine.ThermalStates().Single(x => x.BatteryId == pin);
            Check(thermalEp7.TotalIncidents == 7 && thermalEp7.PermanentLock && thermalEp7.RequiresAdmin,
                "7th cumulative overheat sets PermanentLock=true and RequiresAdmin=true");
            clock.Set(ep7.UnlockAfter);
            slots[1] = slots[1] with { Temperature = 30, IsLocked = true }; Send();
            clock.Advance(TimeSpan.FromSeconds(10)); Send();
            int autoCountBeforeEp7 = Automatic().Length;
            engine.Tick();
            Check(Automatic().Length == autoCountBeforeEp7, "permanently locked battery never queues AUTO_RESET_ALARM");
            Denied(() => Reset(true, slot: 2, note: "Thử reset pin khóa vĩnh viễn", report: "Biên bản kiểm tra pin lần thứ 7 sau hạ nhiệt."),
                "7th cumulative episode blocks RESET_ALARM even by Admin");
            store.Write(db => db.Exec("INSERT dbo.Pin(MaPin,LoaiPin,SoC,SoH,NhietDo,DienAp,TrangThai) VALUES(@r,N'Lithium LFP 72V-30Ah',96,98,26,73,N'DaDay'); INSERT dbo.BssBatteryLocations(BatteryId,Location) VALUES(@r,'Warehouse')", ("@r", repPin)));
            var replacePerm = engine.CreateMaintenance(new MaintenanceOrderRequest(station, 2, "REPLACE_BATTERY", repPin, "Thay thu hồi pin khóa vĩnh viễn vào Quarantine", Guid.NewGuid().ToString()), 1, true);
            Claim(replacePerm.CommandId);
            slots[1] = new SlotTelemetry(2, repPin, 96, 98, 28, 73, 0, false, false, false);
            Send(replacePerm.CommandId);
            Check(store.Read(db => (string?)db.Scalar("SELECT Location FROM dbo.BssBatteryLocations WHERE BatteryId=@p", ("@p", pin))) == "Quarantine"
                && store.Read(db => (string?)db.Scalar("SELECT TrangThai FROM dbo.Pin WHERE MaPin=@p", ("@p", pin))) == "DaThuHoi"
                && !Locked(2) && Cooldown(2).ClearedAt != null
                && engine.ThermalStates().Single(x => x.BatteryId == pin).PermanentLock,
                "REPLACE_BATTERY moves permanently locked battery to Quarantine and clears slot lock while preserving PermanentLock");

            // Smoke / Thermal Runaway triggers immediate station TamDung + CUT_OFF + EmergencyCutoff + KhanCap alert.
            clock.Advance(TimeSpan.FromSeconds(5));
            slots[1] = slots[1] with { Temperature = 42, IsSmokeDetected = true, IsThermalRunaway = true, IsLocked = true };
            Send();
            Check(store.Read(db => (string?)db.Scalar("SELECT TrangThaiHoatDong FROM dbo.TramPin WHERE MaTram=@s", ("@s", station))) == "TamDung",
                "smoke/runaway sets station TrangThaiHoatDong to TamDung immediately");
            Check(Locked(1) && Locked(2) && store.Read(db => Convert.ToDecimal(db.Scalar("SELECT DongDien FROM dbo.Pin WHERE MaPin=@r", ("@r", repPin)))) == 0m,
                "smoke/runaway locks all cabinet slots and zeroes pin current");
            Check(store.Read(db => Convert.ToInt32(db.Scalar("SELECT COUNT(*) FROM dbo.CanhBaoIoT WHERE MaTram=@s AND MaNgan=2 AND DaXuLy=0 AND MucDoNghiemTrong=N'KhanCap' AND LoaiCanhBao LIKE N'%khói%'", ("@s", station)))) == 1,
                "smoke/runaway creates KhanCap smoke/runaway IoT alert");
            var cutoffCmd = engine.Commands(station).Single(c => c.Command == "CUT_OFF" && c.Status == "Pending");
            var emergencyCooldown = Cooldown(2);
            Check(emergencyCooldown.EmergencyCutoff && emergencyCooldown.RequiresAdmin
                && engine.ThermalStates().Single(x => x.BatteryId == repPin).EmergencyShutdown,
                "smoke/runaway marks EmergencyCutoff and EmergencyShutdown");
            Claim(cutoffCmd.CommandId);
            slots[0] = slots[0] with { IsDoorOpen = false, IsLocked = true, Current = 0 };
            slots[1] = slots[1] with { IsDoorOpen = false, IsLocked = true, Current = 0 };
            Send(cutoffCmd.CommandId);
            Check(engine.Commands(station).Single(c => c.CommandId == cutoffCmd.CommandId).Status == "Completed",
                "auto-queued CUT_OFF executes and completes cleanly");

            // A retained emergency can cool, but remains subject to mandatory replacement.
            clock.Set(emergencyCooldown.UnlockAfter);
            slots[1] = slots[1] with { Temperature = 29, IsSmokeDetected = false, IsThermalRunaway = false, IsLocked = true, EmergencyLatched = true };
            Send();
            Check(engine.Commands(station).Count(c=>c.Command=="CUT_OFF")==1,"retained emergency does not flood completed safe cutoff commands");
            Check(Cooldown(2).UnlockAfter==emergencyCooldown.UnlockAfter,"retained emergency without active heat does not extend cooling deadline");
            clock.Advance(TimeSpan.FromSeconds(10)); Send();
            int autoBeforeEmergency = Automatic().Length;
            engine.Tick();
            Check(Automatic().Length == autoBeforeEmergency, "emergency cooldown never queues automatic reset");
            Denied(() => Reset(false, slot: 2), "emergency cooldown rejects technician reset");
            Denied(()=>Reset(true,slot:2),"smoke-exposed battery cannot be reset even by Admin");
            Denied(()=>new SimulationOperations(store).Reset(station,new ResetSimulationRequest(Guid.NewGuid().ToString(),"cooldown-regression",lease)),"simulation reset cannot bypass emergency recall");
            string report="Nguyên nhân: Phát hiện khói giả lập\nThao tác: Dừng nguồn nhiệt và kiểm tra số đo\nKết quả: Đủ cách ly, nhiệt ổn định và sẵn sàng thu hồi";
            store.Write(db=>db.Exec("UPDATE dbo.BssBatteryThermalState SET PermanentLock=0,EmergencyShutdown=0,TotalIncidents=9 WHERE BatteryId=@p",("@p",repPin)));
            Check(engine.ThermalStates().Single(x=>x.BatteryId==repPin).PermanentLock,"legacy high incident count exposes permanent lock to simulator");
            var recall=engine.CreateMaintenance(new MaintenanceOrderRequest(station,2,"RECALL_BATTERY",null,"",Guid.NewGuid().ToString()),1,true);
            Claim(recall.CommandId);
            Send(recall.CommandId,success:false);
            var retry=engine.RetryMaintenance(recall.Id,true);
            Check(retry.Id==recall.Id && retry.CommandId!=recall.CommandId,"retry reuses failed recall order");
            recall=retry;
            Claim(recall.CommandId);
            Denied(()=>Send(recall.CommandId),"recall rejects ACK while pin is still in the slot");
            Check(engine.MaintenanceOrders().Single(x=>x.Id==recall.Id).Status=="Pending","invalid ACK leaves maintenance pending");
            slots[1]=new SlotTelemetry(2,null,0,0,28,0,0,false,false,true);
            Send(recall.CommandId);
            Check(Cooldown(2).ClearedAt!=null && Locked(2) && engine.ThermalStates().Single(x=>x.BatteryId==repPin).PermanentLock,"recall keeps the retired battery permanently blocked and station locked");
            Check(engine.MaintenanceOrders().Single(x=>x.Id==recall.Id).Status=="Completed" &&
                store.Read(db=>db.Scalar("SELECT MaPinHienTai FROM dbo.NganTu WHERE MaTram=@s AND SoThuTu=2",("@s",station)))==null &&
                new BusinessOperations(store).GetInventory().Single(x=>x.BatteryId==repPin).Location=="Quarantine",
                "recall completes with an empty slot and the old battery in Quarantine, without using stock");
            Denied(()=>engine.RequestCommand(station,new CommandRequest("RESTORE_STATION")),"technician cannot restore station with emergency history");
            foreach(var alert in store.Read(db=>db.Rows("SELECT MaCB FROM dbo.CanhBaoIoT WHERE MaTram=@s AND DaXuLy=0",("@s",station))))
                engine.ResolveAlert((int)alert["MaCB"]!,"Admin",report);
            var restore=engine.RequestCommand(station,new CommandRequest("RESTORE_STATION"),true);
            Claim(restore.CommandId);slots[0]=slots[0] with {IsLocked=false};slots[1]=slots[1] with {IsLocked=false};Send(restore.CommandId);
            Check(!Locked(2) && engine.Commands(station).Single(x=>x.CommandId==restore.CommandId).Status=="Completed","station restores without a written note after Admin requests it and device confirms");
            new SimulationOperations(store).Reset(station,new ResetSimulationRequest(Guid.NewGuid().ToString(),"cooldown-regression",lease));
            Check(engine.ThermalStates().Single(x=>x.BatteryId==repPin).PermanentLock,"simulation reset after recall preserves the retired battery's history");

            Console.WriteLine("RESULT cooldown regression passed without waiting or accelerating the production timer");
        }
        finally
        {
            store.Write(db => db.Exec("DELETE dbo.BssBatteryThermalEvents WHERE BatteryId IN(@p,@r) OR StationId=@s; DELETE dbo.BssBatteryThermalState WHERE BatteryId IN(@p,@r); DELETE dbo.BssBatteryLocations WHERE BatteryId IN(@p,@r); DELETE l FROM dbo.BssMaintenanceLocks l JOIN dbo.BssMaintenance m ON m.Id=l.MaintenanceId WHERE m.StationId=@s; DELETE dbo.BssMaintenance WHERE StationId=@s; DELETE dbo.BssCommands WHERE StationId=@s; DELETE dbo.BssSlotCooldowns WHERE StationId=@s; DELETE dbo.BssDevices WHERE StationId=@s; DELETE dbo.CanhBaoIoT WHERE MaTram=@s; DELETE dbo.NganTu WHERE MaTram=@s; DELETE dbo.Pin WHERE MaPin IN(@p,@r); DELETE dbo.TramPin WHERE MaTram=@s", ("@s", station), ("@p", pin), ("@r", repPin)));
        }
    }
    static void Check(bool condition, string message) { if (!condition) throw new Exception("FAIL " + message); Console.WriteLine("PASS " + message); }
    static void Denied(Action action, string message) { try { action(); } catch (DomainException e) when (e.Status is 403 or 409) { Check(true, message); return; } throw new Exception("FAIL " + message); }
    sealed class ManualClock(DateTimeOffset now) : TimeProvider
    {
        DateTimeOffset value = now;
        public override DateTimeOffset GetUtcNow() => value;
        public void Advance(TimeSpan delta) => value += delta;
        public void Set(DateTimeOffset next) => value = next;
    }
}
