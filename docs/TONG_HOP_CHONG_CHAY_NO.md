# Tổng Hợp Cơ Chế Xử Lý An Toàn Nhiệt & Phòng Chống Cháy Nổ (BSS)

Tài liệu này tổng hợp đầy đủ các cơ chế an toàn nhiệt và phòng chống cháy nổ đã được triển khai trong hệ thống **Battery Swapping System (BSS)** tính đến ngày **06/12/2026** (bao gồm nền tảng Phương án 2 tại commit `99c3500`, bản vá siết thu hồi khẩn & biên bản chuẩn tại `8ec0015`, cập nhật quy trình `179435a`, và bản sửa hiệu ứng khói 3D + bố cục nút mô phỏng trên Web3D).

> **Lưu ý phạm vi:** Các ngưỡng nhiệt (`45°C / 55°C / 35°C`), quạt làm mát, hiệu ứng khói 3D và nút dừng nguồn sự cố là **cấu hình mô phỏng phục vụ kiểm thử logic an toàn phần mềm & IoT**, chưa được hiệu chỉnh trên cảm biến/pin lithium thực tế và không thay thế hệ thống chữa cháy vật lý.

---

## 1. Tổng quan kiến trúc bảo vệ nhiều lớp

Hệ thống chia trạng thái nhiệt và sự cố cháy nổ thành **4 vùng vận hành**:

| Vùng / Sự kiện | Điều kiện kích hoạt | Phản xạ tại Web3D Simulator | Xử lý tại Backend / DB | Điều kiện khôi phục |
| :--- | :--- | :--- | :--- | :--- |
| **Bình thường** | `< 45°C`, không khóa | Sạc bình thường theo đường cong BMS (tối đa `15 A`), LED xanh/vàng | Cho phép đổi pin nếu `SoC >= 90%` và `SoH >= 80%` | Vận hành chuẩn |
| **Lớp 1 — Phòng ngừa** | `45°C – < 55°C` | Ngắt dòng sạc về `0 A`, bật quạt làm mát tự động (`thermalPreventiveHold`) | Ghi nhận `DongDien = 0`, không khóa cô lập ngăn, không cấp pin cho khách | Tự thoát phòng ngừa khi hạ xuống **`< 40°C`** (trễ hysteresis) |
| **Lớp 2 — Quá nhiệt thông thường (Quy trình 3)** | `>= 55°C` hoặc `IsOverheated` | Tự đóng/khóa ngăn, ngắt sạc `0 A`, bật quạt tự động, phát khói nhẹ (`overheat`), LED đỏ → vàng cam khi hạ nhiệt | Ghi đợt sự cố theo `BatteryId`, khóa `NganTu`, đặt hạn cách ly trượt **5 phút thời gian thực** (`LastHotAt`, `UnlockAfter`) | Hết 5 phút thực + `< 35°C` liên tục **10 giây** (`StableUnder35Since`) + cửa đóng + online + ACK thiết bị (Đợt 1–2: tự động `AUTO_RESET_ALARM`; Đợt 3: Admin `RESET_ALARM` + biên bản 3 mục; Đợt 7: `PermanentLock`) |
| **Lớp 3 — Khói / Thoát nhiệt mất kiểm soát (Quy trình 3A)** | `IsSmokeDetected` hoặc `IsThermalRunaway` | Pin tự sinh nhiệt `+0.8°C/s` (tối đa `130°C`) dù `0 A`; phát khói dày + tia lửa (`emergency`); tự khóa & ngắt sạc toàn tủ (`cutOffLatched`); bật `PermanentLock` & `EmergencyLatched` ngay đợt 1 | Chuyển trạm `TamDung`, khóa tất cả ngăn, `DongDien = 0`, ghi `CanhBaoIoT` mức `KhanCap`, hủy lệnh mở cửa đang chờ, giữ phiên đổi pin ở `NeedsAssistance` / `ClosingCancelled`, xếp lệnh `CUT_OFF` | **Cấm `RESET_ALARM`** kể cả Admin. Sau khi dừng nguồn giả lập, hết cách ly 5p + `< 35°C` ổn định 10s → bắt buộc `REPLACE_BATTERY` (đưa pin lỗi vào `Quarantine`, giữ `PermanentLock`) + xử lý hết cảnh báo + Admin gửi `RESTORE_STATION` kèm biên bản 3 mục |

---

## 2. Luồng xử lý tổng thể

```mermaid
flowchart TD
    A["Telemetry BMS từ Web3D (MQTT)"] --> B{"Khói / Thermal Runaway?"}
    B -- "Có" --> E1["Ngắt toàn trạm TamDung + CUT_OFF\nGhi CanhBaoIoT (KhanCap)\nGắn PermanentLock ngay đợt 1 + EmergencyLatched"]
    E1 --> E2["Dừng nguồn giả lập (nếu demo)\nGiữ nguyên nhiệt độ, khóa tủ & hạn cách ly"]
    E2 --> E3["Chờ hết 5 phút thực +\n< 35°C liên tục 10s"]
    E3 --> E4["REPLACE_BATTERY kèm biên bản 3 mục\nPin lỗi -> Quarantine (giữ PermanentLock)"]
    E4 --> E5["Đóng cảnh báo mở + Admin RESTORE_STATION\nkèm biên bản 3 mục + ACK toàn trạm"]

    B -- "Không" --> C{"Nhiệt độ >= 55°C?"}
    C -- "45°C .. < 55°C" --> P1["Phòng ngừa: ngắt sạc 0A + bật quạt\nChỉ sạc lại khi < 40°C"]
    C -- ">= 55°C" --> H1["Cô lập ngăn + khóa 5 phút thực\nTái nóng >= 55°C -> gia hạn trượt LastHotAt + 5p"]
    H1 --> H2["Chờ hết 5 phút thực +\n< 35°C liên tục 10s (không đứt telemetry > 5s)"]
    H2 --> H3{"Số đợt sự cố?"}
    H3 -- "Đợt 1 - 2" --> H4["Tự động xếp AUTO_RESET_ALARM\nMở khóa sau ACK an toàn"]
    H3 -- "Đợt 3 - 6" --> H5["Khóa đỏ: Admin lập RESET_ALARM\nkèm biên bản 3 mục + ACK an toàn"]
    H3 -- "Tổng >= 7 đợt" --> E4
```

---

## 3. Chi tiết các cơ chế an toàn đã triển khai

### 3.1. Bảo vệ phòng ngừa `45°C – < 55°C` và trễ khôi phục `< 40°C`
- Tại Web3D (`bmsModel.js`): khi pin đạt `>= 45°C`, đặt `thermalPreventiveHold = true`, ngắt dòng sạc `current = 0`, `isCharging = false`, tự bật quạt làm mát; chỉ nhả giữ sạc khi nhiệt độ hạ xuống `< 40°C` để tránh bật/tắt sạc liên tục ở ngưỡng biên.
- Tại Backend (`BssEngine.cs`): câu lệnh cập nhật telemetry đặt `DongDien = 0` khi `KhoaBaoTri = 1 OR @temp >= 45`.

### 3.2. Cách ly trượt 5 phút thời gian thực (Sliding Cooldown)
- Mỗi đợt quá nhiệt được theo dõi theo **`BatteryId`** (không đếm từng bản tin nóng thành đợt mới).
- Thời hạn cách ly `UnlockAfter` tính theo **đồng hồ thực (wall-clock)**, không bị tua nhanh khi chọn tốc độ mô phỏng `10x` hay `60x`.
- Khi pin tiếp tục nóng hoặc tái nóng (`>= 55°C`) trong cùng đợt cách ly đang mở (`ClearedAt IS NULL`):
  - Giữ nguyên `IncidentCount` / `TotalIncidents`.
  - Cập nhật `LastHotAt = now`, kéo `UnlockAfter = max(existing, now + 5 phút)`, và reset `StableUnder35Since = NULL`.

### 3.3. Cửa sổ ổn định `< 35°C` liên tục 10 giây & chống số đo ảo
- Phục hồi chỉ hợp lệ khi đồng thời thỏa: hết 5 phút thực + đúng `BatteryId` + cửa đóng + thiết bị online + nhiệt độ `< 35°C` liên tục tối thiểu **10 giây** (`StableUnder35Seconds = 10` ở Core, `stableUnder35Ms = 10000` ở Web3D).
- Cửa sổ `StableUnder35Since` tự động bị đặt lại `NULL` (phải đếm lại đủ 10 giây từ đầu) nếu xảy ra bất kỳ điều kiện nào sau đây:
  - Có 1 bản tin nhiệt độ `>= 35°C` hoặc cửa mở.
  - Khoảng trống giữa 2 bản tin telemetry `> 5 giây` (`BssEngine.cs`) hoặc mất kết nối MQTT (`simulatorController.js`).
  - Đổi `Lease` thiết bị (`BssEngine.Lease`) hoặc khởi động lại `Server` (`Program.cs`).
  - Việc khởi động lại server **không** xóa hạn cách ly, giữ chỗ hay lịch sử sự cố.

### 3.4. Phân cấp xử lý & Khóa vĩnh viễn (`PermanentLock`)
- **Đợt 1 – 2:** Tự động xếp lệnh `AUTO_RESET_ALARM` (chỉ mở khóa sau khi nhận `ACK` an toàn hợp lệ từ thiết bị; nếu trạm đang `TamDung` vẫn giữ khóa toàn trạm).
- **Đợt 3 (trong chuỗi liên tiếp):** Chuyển khóa đỏ (`RequiresAdmin = true`), chặn kỹ thuật viên và chặn tự động phục hồi; chỉ **Admin** được lập phiếu `RESET_ALARM` kèm biên bản kiểm tra chuẩn 3 mục.
- **Khóa vĩnh viễn (`PermanentLock = true`):** Kích hoạt ngay khi:
  1. Tổng lịch sử quá nhiệt tích lũy đạt **`>= 7` đợt** (`PermanentLockThreshold = 7`), **hoặc**
  2. Pin dính sự cố **khói / thoát nhiệt mất kiểm soát** (kích hoạt ngay ở **đợt 1**, không chờ đủ 7 đợt).
- Khi đã `PermanentLock`:
  - Chặn hoàn toàn `AUTO_RESET_ALARM` và `RESET_ALARM` kể cả Admin.
  - Chặn cả `SimulationOperations.Reset` nếu trong tủ còn pin diện thu hồi, đồng thời giữ nguyên cờ thu hồi cho pin lịch sử đã rút khỏi tủ.
  - Bắt buộc thực hiện `REPLACE_BATTERY` (sau khi đủ 5 phút + `< 35°C` 10 giây) để đưa pin lỗi sang `Quarantine` / `DaThuHoi` (vẫn giữ `PermanentLock` và tổng lịch sử) và lắp pin kho đã đăng ký.

### 3.5. Sự cố khói / Thoát nhiệt mất kiểm soát & Khôi phục trạm
- **Tự động ngắt khẩn toàn trạm:** Khi nhận `IsSmokeDetected`, `IsThermalRunaway`, `EmergencyLatched` hoặc event `SMOKE_ALARM` / `THERMAL_RUNAWAY`, backend (`HandleStationEmergency`) lập tức:
  - Tạo cảnh báo `CanhBaoIoT` mức `KhanCap` (có chống trùng lặp).
  - Hủy các lệnh mở cửa / đẩy pin đang chờ (`UNLOCK_SLOT`, `EJECT_BATTERY`).
  - Chuyển phiên đổi pin đang hoạt động sang `NeedsAssistance` (nếu đã nạp pin cũ/thu phí) hoặc `ClosingCancelled` — không tự hoàn tiền hay cấp thêm pin.
  - Chuyển trạm sang `TamDung`, khóa toàn bộ `NganTu`, đặt `DongDien = 0`, và xếp hàng lệnh `CUT_OFF` (kiểm tra lệnh `CUT_OFF` đã `Completed` khi toàn trạm đã khóa/cửa đóng/`0 A` để không xếp lặp vô hạn).
- **Giữ vết khẩn qua `EmergencyLatched`:** Đảm bảo không mất trạng thái thu hồi khi mất kết nối rồi nối lại.
- **Tách riêng nút dừng nguồn giả lập:** Nút `🧯 Giả lập đã xử lý nguồn sự cố` (`#suppress-emergency` → `BmsModel.suppressEmergency`) chỉ tắt nguồn tự sinh nhiệt và cờ khói giả lập; **không** giảm nhiệt tức thời, **không** rút ngắn hạn 5 phút, **không** gỡ `PermanentLock` và **không** khôi phục trạm.
- **Khôi phục trạm tách biệt:** Thay pin xong chưa tự mở lại trạm. Cần đóng hết cảnh báo đang mở (`DaXuLy = 1`), và với trạm từng có cảnh báo khói `KhanCap`, chỉ **Admin** mới được gửi lệnh `RESTORE_STATION` kèm **biên bản 3 mục** (lưu vào `DeviceCommand.Note`). WPF chỉ báo hoàn thành sau khi nhận `ACK` toàn trạm an toàn.

### 3.6. Chuẩn hóa biên bản kiểm tra hiện trường (`SafetyInspection`)
- Áp dụng thống nhất qua `SafetyInspection.IsComplete(report)` cho:
  - Admin `RESET_ALARM` ở đợt 3 trở lên.
  - `REPLACE_BATTERY` sau sự cố khẩn.
  - Admin `RESTORE_STATION` cho trạm từng có cảnh báo khói khẩn cấp.
- Định dạng bắt buộc gồm đủ 3 mục theo thứ tự:
  - `Nguyên nhân:` (≥ 5 ký tự)
  - `Thao tác:` (≥ 5 ký tự)
  - `Kết quả:` (≥ 5 ký tự)
  - Tổng độ dài tối đa `1000` ký tự; từ chối chuỗi mặc định chung cũ.

---

## 4. Ánh xạ tệp mã nguồn đã triển khai

| Tầng | Tệp chính | Vai trò |
| :--- | :--- | :--- |
| **Database** | [14_ThermalSafetyV2.sql](file:///d:/KTPMUD/BatterySwappingSystem/Database/14_ThermalSafetyV2.sql) | Bổ sung `LastHotAt`, `StableUnder35Since`, `EmergencyCutoff` (`BssSlotCooldowns`) và `PermanentLock`, `EmergencyShutdown` (`BssBatteryThermalState`) |
| **Contracts** | [Protocol.cs](file:///d:/KTPMUD/BatterySwappingSystem/src/BatterySwapping.Contracts/Protocol.cs), [CooldownContracts.cs](file:///d:/KTPMUD/BatterySwappingSystem/src/BatterySwapping.Contracts/CooldownContracts.cs), [MaintenanceContracts.cs](file:///d:/KTPMUD/BatterySwappingSystem/src/BatterySwapping.Contracts/MaintenanceContracts.cs), [SafetyInspection.cs](file:///d:/KTPMUD/BatterySwappingSystem/src/BatterySwapping.Contracts/SafetyInspection.cs) | Định nghĩa `SlotTelemetry` (`IsSmokeDetected`, `IsThermalRunaway`, `EmergencyLatched`), `SlotCooldown`, `BatteryThermalState`, `CommandRequest`/`MaintenanceOrderRequest` (`InspectionReport`), và bộ kiểm tra biên bản 3 mục `SafetyInspection` |
| **Core** | [BssEngine.cs](file:///d:/KTPMUD/BatterySwappingSystem/src/BatterySwapping.Core/BssEngine.cs), [CooldownOperations.cs](file:///d:/KTPMUD/BatterySwappingSystem/src/BatterySwapping.Core/CooldownOperations.cs), [MaintenanceOperations.cs](file:///d:/KTPMUD/BatterySwappingSystem/src/BatterySwapping.Core/MaintenanceOperations.cs), [SimulationOperations.cs](file:///d:/KTPMUD/BatterySwappingSystem/src/BatterySwapping.Core/SimulationOperations.cs) | Ngắt dòng `>= 45°C`, gia hạn trượt 5 phút, cửa sổ `< 35°C` 10s + reset khi đứt telemetry/đổi lease, `HandleStationEmergency` (`TamDung` + `CUT_OFF`), `PermanentLock`, kiểm tra biên bản 3 mục cho `RESET_ALARM`/`REPLACE_BATTERY`/`RESTORE_STATION`, bảo vệ khóa thu hồi khi reset giả lập |
| **Server** | [Program.cs](file:///d:/KTPMUD/BatterySwappingSystem/src/BatterySwapping.Server/Program.cs), [BatterySwapping.Server.csproj](file:///d:/KTPMUD/BatterySwappingSystem/src/BatterySwapping.Server/BatterySwapping.Server.csproj) | Chạy migration `14_ThermalSafetyV2.sql`, reset `StableUnder35Since = NULL` & bảo toàn `PermanentLock = 1` khi server khởi động lại, truyền quyền `Admin` vào `RequestCommand` |
| **Desktop WPF** | [NganTu.cs](file:///d:/KTPMUD/BatterySwappingSystem/src/BatterySwapping.App.Wpf/Models/NganTu.cs), [ApiServices.cs](file:///d:/KTPMUD/BatterySwappingSystem/src/BatterySwapping.App.Wpf/Services/ApiServices.cs), [ThermalAdminResetDialog.xaml](file:///d:/KTPMUD/BatterySwappingSystem/src/BatterySwapping.App.Wpf/Views/Dialogs/ThermalAdminResetDialog.xaml), [ThermalAdminResetDialog.xaml.cs](file:///d:/KTPMUD/BatterySwappingSystem/src/BatterySwapping.App.Wpf/Views/Dialogs/ThermalAdminResetDialog.xaml.cs), [SafetyInspectionDialog.cs](file:///d:/KTPMUD/BatterySwappingSystem/src/BatterySwapping.App.Wpf/Views/Dialogs/SafetyInspectionDialog.cs), [StationDashboardView.xaml.cs](file:///d:/KTPMUD/BatterySwappingSystem/src/BatterySwapping.App.Wpf/Views/Admin/StationDashboardView.xaml.cs), [BatteryMaintenanceDialog.xaml.cs](file:///d:/KTPMUD/BatterySwappingSystem/src/BatterySwapping.App.Wpf/Views/Dialogs/BatteryMaintenanceDialog.xaml.cs), [SafetyAlertsView.xaml.cs](file:///d:/KTPMUD/BatterySwappingSystem/src/BatterySwapping.App.Wpf/Views/Admin/SafetyAlertsView.xaml.cs) | Hiển thị trạng thái phòng ngừa/khóa tạm/khóa đỏ/khẩn cấp/khóa vĩnh viễn; hộp thoại Admin nhập biên bản 3 mục cho `RESET_ALARM`, `REPLACE_BATTERY`, `RESTORE_STATION`; chặn đóng cảnh báo trực tiếp khi còn khóa khẩn/vĩnh viễn |
| **Web3D Simulator** | [index.html](file:///d:/KTPMUD/BatterySwappingSystem/src/BatterySwapping.Web3D/index.html), [bmsModel.js](file:///d:/KTPMUD/BatterySwappingSystem/src/BatterySwapping.Web3D/js/bmsModel.js), [mqttSync.js](file:///d:/KTPMUD/BatterySwappingSystem/src/BatterySwapping.Web3D/js/mqttSync.js), [simulatorController.js](file:///d:/KTPMUD/BatterySwappingSystem/src/BatterySwapping.Web3D/js/simulatorController.js), [particleSystem.js](file:///d:/KTPMUD/BatterySwappingSystem/src/BatterySwapping.Web3D/js/particleSystem.js) | Mô hình nhiệt hysteresis `45°C / < 40°C`, gia hạn trượt 5p, ổn định 10s, runaway tự sinh nhiệt `+0.8°C/s`, nút `#runaway` & `#suppress-emergency` (ẩn mặc định, chỉ hiện khi đang runaway/khói), cho phép tái kích nhiệt 65°C trong cooldown để test gia hạn trượt, hiệu ứng khói/tia lửa 3D (`frustumCulled = false`, 2 mức `overheat` / `emergency`) |

---

## 5. Kiểm thử tự động & giới hạn hiện tại

### Đã kiểm thử tự động
- **Core / Architecture Tests** ([CooldownRegression.cs](file:///d:/KTPMUD/BatterySwappingSystem/tests/BatterySwapping.ArchitectureTests/CooldownRegression.cs), [SimulationRegression.cs](file:///d:/KTPMUD/BatterySwappingSystem/tests/BatterySwapping.ArchitectureTests/SimulationRegression.cs)): kiểm chứng phòng ngừa `45–54.9°C`, gia hạn trượt 5 phút, ổn định liên tục `< 35°C` 10 giây (reset khi vọt nhiệt/mất telemetry/restart), đợt 1–2 tự động, đợt 3 cần Admin + biên bản 3 mục, đợt 7 `PermanentLock`, khói/runaway tự `TamDung` + `CUT_OFF` + `PermanentLock` ngay đợt 1 và giữ khóa sau `REPLACE_BATTERY` / reset giả lập.
- **Web3D Node.js Tests** ([bms.test.js](file:///d:/KTPMUD/BatterySwappingSystem/tests/BatterySwapping.Web3D.Tests/bms.test.js), [controller.test.js](file:///d:/KTPMUD/BatterySwappingSystem/tests/BatterySwapping.Web3D.Tests/controller.test.js), [mqtt.test.js](file:///d:/KTPMUD/BatterySwappingSystem/tests/BatterySwapping.Web3D.Tests/mqtt.test.js)): kiểm chứng vật lý BMS, `suppressEmergency`, `EmergencyLatched`, `ParticleSystem` (`frustumCulled = false`, phân tầng khói `overheat`/`emergency`), ẩn/hiện nút điều khiển và payload MQTT.
- **Desktop WPF UI Tests** ([Program.cs](file:///d:/KTPMUD/BatterySwappingSystem/tests/BatterySwapping.UiTests/Program.cs)): kiểm chứng tải các màn hình quản trị, trạng thái màu khóa nhiệt và biểu mẫu `SafetyInspectionDialog`.

### Giới hạn cần lưu ý
- Chưa có cảm biến nhiệt/khói và thiết bị chữa cháy phần cứng thật.
- Các bài test tự động dùng đồng hồ giả (`ManualClock`) hoặc đặt mốc thời gian trong DB thử; chưa nghiệm thu liên tục toàn bộ chu kỳ 5 phút thời gian thực qua giao diện kèm kịch bản ngắt Internet toàn phần.
