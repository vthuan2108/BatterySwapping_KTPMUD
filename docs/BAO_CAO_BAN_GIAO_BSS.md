# Báo cáo bàn giao công việc — Battery Swapping System

> Đây là ảnh chụp bàn giao trước các sửa đổi ngày 10/12. Kết quả sau sửa và các luồng chưa hoàn thiện được ghi trong [biên bản rà soát](RA_SOAT_LUONG_2026-12-10.md).

**Đề tài:** Hệ thống quản lý mạng lưới tủ đổi pin tự động cho xe máy điện  
**Học phần:** Kỹ thuật Phần mềm Ứng dụng (KTPMUD)  
**Sinh viên:** Đào Văn Thuận — MSSV 202414395  
**Ngày bàn giao:** 10/12/2026  
**Mốc mã nguồn:** `main` tại `cee227e`. Cây mã nguồn tại mốc này trùng với `179435a`.

Tài liệu dành cho người tiếp nhận phát triển và vận hành bản demo BSS. Các mục dưới đây mô tả mã đang có, kết quả kiểm tra gần nhất và các phần còn cần hoàn thiện. BSS chạy cục bộ trên Windows với tủ, khóa từng ngăn, BMS, QR/RFID và ví nội bộ ở phạm vi mô phỏng.

## 1. Kiến trúc và ranh giới ứng dụng

**Web3D là giao diện trạm đổi pin dành cho khách.** Khách quét QR/thẻ RFID, xác nhận phí và thao tác cắm/rút pin theo hướng dẫn. Trong cùng trang, mã mô phỏng đứng ở phía thiết bị để sinh số đo, điều khiển cửa/khóa và phản hồi lệnh. Các nút gây lỗi, xác nhận thao tác thay pin và reset kịch bản đang có trong Web3D thuộc công cụ thử thiết bị. Quản lý hồ sơ, ví, kho, bảo trì và khôi phục trạm thuộc ứng dụng Windows.

```mermaid
flowchart LR
    Staff[Admin và kỹ thuật viên] --> WPF[Ứng dụng Windows WPF]
    Customer[Khách tại trạm] --> Kiosk[Giao diện khách Web3D]
    subgraph Web[Trang Web3D trong trình duyệt]
        Kiosk --> Device[Mô phỏng tủ và BMS]
    end
    WPF -->|REST qua ApiClient| Server[ASP.NET Core Server]
    Kiosk -->|REST đăng nhập, ví và phiên| Server
    Device -->|REST cấu hình, lease và snapshot| Server
    Server -->|Gọi nghiệp vụ| Core[Core và ADO.NET]
    Core <-->|Đọc và ghi trạng thái| SQL[(SQL Server)]
    Server <-->|MQTT TCP| Broker[Mosquitto cục bộ]
    Broker <-->|MQTT qua WebSocket| Device
```

Backend phục vụ các tệp Web3D từ `wwwroot` và API từ cùng địa chỉ. Backend quyết định phí, tài sản, phiên và điều kiện thực thi. Web3D cung cấp bằng chứng thao tác thiết bị qua MQTT, đồng thời tự bảo vệ mô phỏng khi mất kết nối. WPF gọi API và cập nhật giao diện theo trạng thái server. SQL giữ dữ liệu nghiệp vụ và tiến độ giao dịch qua các lần khởi động lại.

## 2. Các khối application

| Khối | Vai trò và điểm vào mã nguồn |
| --- | --- |
| **Ứng dụng Windows — `BatterySwapping.App.Wpf`** | Đăng nhập và điều hướng theo vai trò. Admin quản lý trạm, pin, kho, khách hàng, bàn giao, phí và giao dịch. Kỹ thuật viên giám sát ngăn/BMS, xử lý cảnh báo và hỗ trợ phiên. Bản hiện tại còn có màn hình khách xem hồ sơ, ví, lịch sử và khởi tạo phiên. Xem [MainWindow](../src/BatterySwapping.App.Wpf/MainWindow.xaml.cs) và [các màn hình](../src/BatterySwapping.App.Wpf/Views/). |
| **Kiosk và mô phỏng thiết bị — `BatterySwapping.Web3D`** | JavaScript và Three.js, có hai tủ mô phỏng Bách Khoa và Cầu Giấy. `simulatorController.js` nối các bước kiosk với trạng thái thiết bị. `bmsModel.js` tính sạc, nhiệt và bảo vệ. `mqttSync.js` quản lý lease và gửi/nhận thông điệp. `sceneView.js`, `cabinetModel.js`, `particleSystem.js` dựng cảnh, ngăn và hiệu ứng. Xem [mã Web3D](../src/BatterySwapping.Web3D/js/). |
| **Backend — `BatterySwapping.Server`** | ASP.NET Core target .NET 8. `Program.cs` cấu hình HTTP, quyền truy cập, tệp Web3D và migration. `BusinessEndpoints.cs`, `MaintenanceEndpoints.cs` và `SimulationEndpoints.cs` mở API theo nhóm nghiệp vụ. `MqttWorker.cs` nhận dữ liệu thiết bị và gửi lệnh đã lưu. Xem [mã Server](../src/BatterySwapping.Server/). |
| **Nghiệp vụ và dữ liệu — `BatterySwapping.Core`** | `BssEngine.cs` giữ chỗ, chuyển trạng thái phiên, kiểm tra ACK và đối soát. `BusinessOperations.cs` quản lý tài sản, phí, bàn giao và thanh toán. `CooldownOperations.cs`, `MaintenanceOperations.cs` và `SimulationOperations.cs` xử lý nhóm nghiệp vụ tương ứng. `SqlStore` thực thi giao dịch SQL. Xem [mã Core](../src/BatterySwapping.Core/). |
| **Hợp đồng — `BatterySwapping.Contracts`** | Kiểu dữ liệu dùng chung cho REST/MQTT, ví dụ `SwapSession`, `DeviceCommand`, `SlotTelemetry` và `DeviceMessage`. Xem [hợp đồng](../src/BatterySwapping.Contracts/Protocol.cs). |
| **Client HTTP — `BatterySwapping.ApiClient`** | Thư viện gọi API, gắn bearer token, đọc kết quả và chuyển lỗi HTTP thành thông báo cho ứng dụng Windows. Xem [ApiClient](../src/BatterySwapping.ApiClient/ApiClient.cs). |
| **Launcher tương thích — `BatterySwapping.Simulator`** | Ứng dụng WPF phụ mở lại cửa sổ đăng nhập WPF và dùng cùng API. Bộ sinh dữ liệu BMS chính nằm ở Web3D. Xem [điểm khởi động](../src/BatterySwapping.Simulator/App.xaml.cs). |
| **Hạ tầng** | SQL Server lưu dữ liệu. Mosquitto chuyển telemetry, cảnh báo, lệnh, sự kiện và ACK. [Database](../Database/) chứa script SQL, [scripts](../scripts/) chứa công cụ chuẩn bị, chạy và kiểm thử, [tests](../tests/) chứa bộ kiểm thử. |

### Kết nối và dữ liệu

| Kênh | Cách dùng |
| --- | --- |
| REST `/api/v1` | Đăng nhập, truy vấn, khởi tạo phiên, yêu cầu bảo trì và phát lệnh. Backend kiểm tra vai trò và quyền sở hữu. `202 Accepted` nghĩa là đã tiếp nhận lệnh. Kết quả thực thi được đối chiếu qua trạng thái lệnh và ACK của thiết bị. |
| MQTT `bss/station/{id}/{kind}` | `telemetry` gửi khoảng mỗi giây, QoS 0. `alerts`, `events`, `commands` và `acks` dùng QoS 1. Lệnh không retain. Tin nhắn schema 1 có `stationId`, `messageId`, `timestamp`, `sequence` và `leaseId`. Đối chiếu `commandId` cho lệnh/ACK và `sessionId` cho giao dịch. `slotNumber` là số ngăn vật lý, còn `MaNgan` là khóa SQL. |
| Lease thiết bị | Snapshot dùng để lấy trạng thái trạm, ngăn, phiên và lệnh. Lease cấp quyền điều khiển trạm cho simulator. Backend kiểm tra lease, số thứ tự và độ mới của tin nhắn. Trạm mất telemetry khoảng 5 giây sẽ được coi là offline. |
| SQL Server | Danh mục và lịch sử nằm ở các bảng như `TramPin`, `NganTu`, `Pin`, `TaiKhoan`, `KhachHang`, `LichSuDoiPin` và `CanhBaoIoT`. `BssSessions`, `BssReservations`, `BssCommands`, `BssDevices` và `BssMessages` giữ trạng thái chạy. Các bảng `BssPayments`, `BssHandovers`, `BssBatteryLocations`, `BssMaintenance`, `BssSlotCooldowns` và `BssBatteryThermalState` lưu các nghiệp vụ mở rộng. |

## 3. Các luồng đang triển khai

### 3.1. Xác thực và hồ sơ khách hàng

1. **WPF:** người dùng đăng nhập tài khoản/mật khẩu qua `POST /api/v1/auth/login`. Backend kiểm tra tài khoản, nâng mật khẩu legacy sang PBKDF2 có salt khi xác thực thành công và cấp token theo vai trò. Phiên token lưu trong bộ nhớ backend, có thời hạn 8 giờ và mất hiệu lực khi tiến trình khởi động lại.
2. **Web3D:** khách quét QR hoặc RFID mô phỏng qua `POST /api/v1/auth/kiosk-scan`. Mã đã đăng ký của tài khoản khách đang hoạt động có thể vào kiosk trực tiếp. Kiosk còn có đường nhập mật khẩu riêng. QR/RFID ở bản này là mã cố định của dữ liệu demo.
3. **Hồ sơ và bàn giao:** Admin tạo khách với ví 0 đ và chưa giữ pin. Sau đó chọn pin kho đủ điều kiện để bàn giao. Backend ghi người thực hiện, thời điểm và mã yêu cầu chống lặp. Khách phải có pin đang giữ thì mới bắt đầu đổi pin.

Nguồn đối chiếu: [xác thực và phiên](../src/BatterySwapping.Server/Program.cs), [token](../src/BatterySwapping.Server/AuthSessions.cs), [tạo hồ sơ và bàn giao](../src/BatterySwapping.Core/BusinessOperations.cs).

### 3.2. Đổi pin, BMS và thu phí tự động

```mermaid
sequenceDiagram
    actor C as Khách tại Web3D
    participant A as Backend
    participant D as SQL Server
    participant T as Tủ mô phỏng qua MQTT
    C->>A: Quét QR hoặc RFID và xác nhận phí
    A->>D: Kiểm tra điều kiện, tạo phiên và giữ chỗ
    A->>T: UNLOCK_SLOT cho ngăn trả
    T->>A: ACK ngăn đã mở
    C->>T: Cắm pin cũ và đóng ngăn
    T->>A: OLD_INSERTED kèm số đo và trạng thái cửa
    A->>D: Ghi nhận pin cũ, kiểm tra pin cấp và trừ phí một lần
    A->>T: EJECT_BATTERY cho ngăn cấp
    T->>A: ACK cơ cấu cấp pin
    C->>T: Rút pin mới và đóng ngăn
    T->>A: NEW_TAKEN
    A->>D: Bàn giao pin mới và chốt giao dịch Completed
```

- Backend kiểm tra trạm đang hoạt động và online, ví khả dụng, ngăn trống và loại pin. Khi chọn pin cấp, ngưỡng hiện tại là **SoC ≥ 90%, SoH ≥ 80%, nhiệt độ ≤ 45°C**, cùng các điều kiện về khóa và giữ chỗ. Phí đọc theo chính sách, mặc định seed **25.000 đ/lượt**, rồi được chốt vào phiên. Yêu cầu lặp với cùng `idempotencyKey` trả về phiên đã tạo.
- Sau khi nhận pin cũ, nếu pin trả quá nóng, pin cấp mất điều kiện hoặc phiên đang hủy/hết hạn, backend giữ thông tin pin đã nhận và chuyển sang `NeedsAssistance`. Khi đủ điều kiện, backend trừ ví, ghi giao dịch đang xử lý và phát lệnh cấp. Giao dịch hoàn tất sau khi nhận xác nhận ngăn trống, cửa đóng và lệnh cấp hợp lệ.
- **Hủy trước khi trả pin:** chờ ACK đóng ngăn rồi mới giải phóng giữ chỗ. **Lỗi sau khi nhận pin:** giữ dữ liệu tài sản cho kỹ thuật viên xử lý. Phiên chưa thu phí có thể vào quy trình trả lại pin cũ. Phiên đã thu phí dùng `resume` để đối soát lệnh cấp. Lệnh đã gửi quá 10 giây chưa rõ kết quả có thể sang `Unconfirmed` và được hỏi qua `QUERY_STATUS`.

Nguồn đối chiếu: [nghiệp vụ đổi pin và xác nhận thiết bị](../src/BatterySwapping.Core/BssEngine.cs), [trả pin cũ và bảo trì](../src/BatterySwapping.Core/MaintenanceOperations.cs).

### 3.3. Ví và thanh toán giả lập

| Thao tác | Hành vi tại mốc bàn giao |
| --- | --- |
| Tạo yêu cầu nạp qua `/payments` | Khách hoặc Admin tạo yêu cầu `Pending`. Ví tăng khi Admin xác nhận `Succeeded` qua `/payments/{id}/result`. Cộng tiền và ghi lịch sử trong cùng giao dịch SQL. |
| Nút nạp ví của khách trên WPF | Gọi `/wallet/topup`. Backend tạo yêu cầu rồi xác nhận thành công trong cùng lần gọi API. Đây là luồng nạp demo riêng đang chạy song song với luồng chờ kết quả. |
| Phí đổi pin | Hiển thị phí trước khi xác nhận, giữ chỗ lúc bắt đầu phiên và tự trừ ví khi backend đã nhận pin cũ và kiểm tra điều kiện cấp. Tác vụ MQTT mang trạng thái thiết bị để backend quyết định thời điểm thu phí. |

Nguồn đối chiếu: [API thanh toán](../src/BatterySwapping.Server/BusinessEndpoints.cs), [nút nạp ví WPF](../src/BatterySwapping.App.Wpf/Views/Kiosk/CustomerDashboardView.xaml.cs).

### 3.4. Sạc, quá nhiệt và khôi phục trạm

| Tình huống | Xử lý hiện tại |
| --- | --- |
| **Sạc bình thường** | SoC là mức sạc hiện tại, SoH là sức khỏe pin. Simulator tính phần SoC tăng từ dòng sạc, dung lượng hiệu dụng và thời gian. Dòng giảm khi gần đầy. Mô hình nhiệt dùng tổn hao khi sạc và làm mát. Tốc độ ×1/×10/×60 áp dụng cho mô phỏng vật lý. |
| **Nhiệt từ 45°C đến dưới 55°C** | Dừng sạc phòng ngừa. Cho sạc lại khi nhiệt dưới 40°C và các điều kiện khác cho phép. |
| **Từ 55°C** | Simulator ngắt dòng, khóa ngăn và tự làm mát, kể cả khi mất backend. Cách ly ít nhất 5 phút thực tính từ thời điểm còn ghi nhận nhiệt cao. Phục hồi cần cửa đóng, nhiệt dưới 35°C ổn định 10 giây, kết nối và ACK hợp lệ. |
| **Quá nhiệt lặp lại** | Mã hiện tại tự phục hồi ở đợt 1–2, từ **đợt 3 liên tiếp** cần Admin xác nhận an toàn. Mốc này lệch với yêu cầu **khóa chờ Admin từ đợt 4** đã chốt. Đủ 7 đợt tích lũy hoặc có sự cố khẩn cấp thì khóa pin để thu hồi. |
| **Khói hoặc thoát nhiệt mất kiểm soát** | Ngắt khẩn toàn trạm. Dừng nguồn gây lỗi trong kịch bản mô phỏng, giữ cách ly và kiểm tra an toàn. Sau khi đủ điều kiện, nhân sự vận hành lập phiếu từ WPF và chọn pin đạt chuẩn trong kho để thay. Pin lỗi đi cách ly. |
| **Khôi phục toàn trạm** | Xử lý cảnh báo, khóa nhiệt và phiếu còn mở. Backend kiểm tra nhiệt toàn trạm và yêu cầu biên bản phù hợp khi có lịch sử báo động khói. Chỉ chuyển trạm về `HoatDong` sau khi thiết bị xác nhận. Luồng thay pin tại trạm tạm dừng đang có lỗi ACK ghi ở mục 5. |

`Reset Simulation` là chức năng riêng cho Admin trong môi trường demo. Backend kiểm tra yêu cầu theo trạm và lease, sinh lại thông số mô phỏng và cấp lease mới. Đây là luồng tách biệt với khôi phục sau sự cố.

Nguồn đối chiếu: [mô hình BMS](../src/BatterySwapping.Web3D/js/bmsModel.js), [chính sách an toàn nhiệt](../src/BatterySwapping.Core/CooldownOperations.cs), [reset mô phỏng](../src/BatterySwapping.Core/SimulationOperations.cs).

## 4. Vận hành và kiểm thử bàn giao

Máy chạy cần Windows, .NET 8 SDK và Desktop Runtime, SQL Server, PowerShell 7, Mosquitto có WebSocket và trình duyệt hỗ trợ WebGL. Node.js phục vụ kiểm thử JavaScript. Web3D dùng tệp tĩnh cục bộ. Chuẩn bị dependency và build trước khi chạy demo offline.

1. **SQL:** mặc định `.\SQLEXPRESS` và `BatterySwappingDB`. Nếu tạo database demo trống, chuẩn bị bằng các script `01`–`05`. Script `01` có lệnh xóa bảng và `03` nạp seed, nên chỉ dùng trong lần khởi tạo database demo. Server áp dụng migration tăng dần `06`–`14` lúc khởi động. [Script SQL](../Database/)
2. **Chuẩn bị và chạy:** đặt Mosquitto Windows trong `.tools/mosquitto/` rồi chạy `pwsh -File scripts/Prepare-Local.ps1`. Chạy `Start-BSS.bat` hoặc `pwsh -File scripts/Start-Local.ps1` để mở các khối. Dừng bằng `Stop-BSS.bat`. Với Visual Studio, profile `BSS Local - Server + WPF` chạy hai project .NET, cần Mosquitto chạy sẵn và mở Web3D bằng trình duyệt. [Hướng dẫn chạy Windows](../HuongDan_Chay_Tren_Windows.md)
3. **Kiểm tra kết nối:** mở `http://127.0.0.1:5080/health` để xem backend, SQL và MQTT. Web3D tại `http://127.0.0.1:5080/`, API cục bộ tại `/api-docs`, MQTT TCP tại `127.0.0.1:18883`, MQTT WebSocket tại `ws://127.0.0.1:19001/mqtt`. Khi kiểm tra một trạm cụ thể, xem thêm `GET /api/v1/device/{station}/snapshot` để phân biệt MQTT đã kết nối với simulator của trạm đang online.
4. **Cấu hình và log:** `.runtime/server.json` hoặc biến `BSS_SETTINGS` chọn cấu hình backend. `.runtime` cũng chứa cấu hình broker và log `server.out.log`, `server.err.log`, `broker.out.log`, `broker.err.log`. Khi truy lỗi, lấy `sessionId`, `commandId`, `maintenanceId` hoặc `paymentId` tương ứng để tra API, log và bản ghi. Giữ cấu hình và mật khẩu ngoài Git.

| Kiểm thử | Lệnh hoặc kết quả bàn giao |
| --- | --- |
| JavaScript | Chạy `node tests/BatterySwapping.Web3D.Tests/bms.test.js`, rồi `controller.test.js` và `mqtt.test.js` trong cùng thư mục. Cả ba đã qua trong đợt rà soát gần nhất. |
| .NET cơ bản | `dotnet run --project tests/BatterySwapping.ArchitectureTests -c Release --no-build` sau khi build Release. Nhóm kiểm tra mật khẩu và biên bản đã qua trong đợt rà soát. |
| Tích hợp và UI | `pwsh -File scripts/Test-Integration.ps1` chạy với database fixture `BssArchitectureTests_20261121`. Script sử dụng cấu hình launcher nên dừng phiên demo trước. Có `scripts/Test-Cooldown-Isolated.ps1` cho ca nhiệt với cổng riêng và `BatterySwapping.UiTests` để kiểm tra WPF. Đợt rà soát gần nhất chưa chạy lại trọn lượt đổi pin qua giao diện và chưa nghiệm thu demo offline. |

## 5. Tình trạng tiếp nhận và công việc còn lại

| Ưu tiên | Vấn đề và căn cứ | Điều kiện bàn giao sau khi sửa |
| --- | --- | --- |
| **1** | **Nút thao tác có thể chọn nhầm phiên.** Đã tái hiện trong bộ điều khiển Web3D bằng hai phiên cùng trạm. Nút cắm/rút lấy phiên phù hợp đầu tiên từ snapshot, kể cả khi kiosk chưa có khách xác thực. [Vị trí mã](../src/BatterySwapping.Web3D/js/simulatorController.js#L692) | Kiosk chỉ hiển thị và gửi thao tác cho phiên của khách đã quét, đúng trạm và đúng ngăn. Kiểm thử cả khách đã quét và màn hình chờ. |
| **2** | **ACK thay pin khi trạm dừng.** Đã tái hiện phía thiết bị. Simulator gửi thành công nhưng đặt khóa ngăn `false`, trong khi backend yêu cầu giữ khóa với `preserveStationLock=true`. [Thiết bị](../src/BatterySwapping.Web3D/js/simulatorController.js#L753), [backend](../src/BatterySwapping.Core/BssEngine.cs#L276) | Xác nhận thay pin vẫn giữ khóa tại trạm đang dừng. SQL đổi vị trí pin sau ACK hợp lệ và chỉ mở trạm qua quy trình khôi phục riêng. |
| **3** | **Phục hồi phiên đã thu phí.** Rà mã thấy nhánh thử cấp lại kiểm tra ít điều kiện hơn lúc cấp ban đầu và yêu cầu đối soát lặp có thể tạo thêm `QUERY_STATUS`. [Phục hồi](../src/BatterySwapping.Core/BssEngine.cs#L155) | Chạy ca mất ACK, mất kết nối và restart trên database thử. Xác minh giữ tài sản và chỉ thu phí/cấp pin đúng một lần. |
| **4** | **Kiosk giữ phiên đăng nhập sau hoàn tất.** Đã tái hiện với trạng thái `Completed`. Token và khách vẫn còn trên màn hình. [Cập nhật kiosk](../src/BatterySwapping.Web3D/js/simulatorController.js#L1304) | Hiện kết quả lượt đổi, kết thúc lượt khách và trở về màn hình chờ quét. |
| **5** | **Ngưỡng Admin lệch yêu cầu, hai đường nạp ví và số pin khả dụng lệch điều kiện cấp.** Xác định qua rà mã và test hiện có. [Ngưỡng nhiệt](../src/BatterySwapping.Core/CooldownOperations.cs#L104), [nạp ví](../src/BatterySwapping.Server/BusinessEndpoints.cs#L17), [báo cáo](../src/BatterySwapping.Core/Services/ReportService.cs#L56) | Đồng bộ mốc đợt 4 trong simulator, backend, WPF và test. Thống nhất luồng nạp giả lập. Đếm pin theo điều kiện thực tế của trạm và hiển thị rõ khi thiếu dữ liệu. |

**Ảnh chụp trạng thái ở đợt rà soát gần nhất.** Backend, SQL và MQTT trả trạng thái sẵn sàng. `TRAM-BK01` (Bách Khoa) online nhưng `TamDung`, khóa 8/8 ngăn. `PIN-003` khoảng 28°C vẫn mang cờ khẩn cấp và cần thu hồi. Kho lúc kiểm tra có 0 pin dự phòng và 1 bản ghi vị trí bất nhất. `TRAM-CG02` (Cầu Giấy) hoạt động, có ngăn trống và pin đủ ngưỡng BMS trong snapshot. Đây là dữ liệu tại thời điểm kiểm tra, cần đọc lại trước buổi demo. Việc revert mã nguồn không hoàn nguyên các bản ghi trong SQL.

Để nhận việc, bắt đầu từ ca **quét QR/RFID → trả pin → thu phí → lấy pin → về màn hình chờ** trên trạm hoạt động và database thử đã chuẩn bị. Sau đó chạy ca **quá nhiệt thường → cách ly → tự phục hồi**, rồi ca riêng **ngắt khẩn → thay pin kho → đối chiếu ACK → khôi phục trạm**. Ghi kết quả theo từng phiên và trạng thái lệnh để phân biệt lỗi chọn phiên, lỗi thiết bị và thiếu điều kiện từ dữ liệu.

**Thứ tự đối chiếu tài liệu.** Dùng mã tại mốc bàn giao và hành vi đã kiểm tra để đọc [README](../README.md), [API/MQTT](API.md), [quy trình nghiệp vụ](../BAO_CAO_QUY_TRINH_NGHIEP_VU_BSS.md) và [sơ đồ hiện có](workflows/README.md). Một số hướng dẫn cũ còn mô tả QR chỉ dùng sau đăng nhập và nạp ví luôn chờ Admin. Mục 3 ghi hành vi hiện tại của hai đường này.
