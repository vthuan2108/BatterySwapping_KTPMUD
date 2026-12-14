# Battery Swapping System (BSS)

Đồ án **Hệ thống quản lý mạng lưới tủ đổi pin tự động cho xe máy điện**, học phần Kỹ thuật Phần mềm Ứng dụng (KTPMUD).

Hệ thống gồm ứng dụng quản lý WPF trên Windows, backend ASP.NET Core, SQL Server và mô phỏng tủ pin Web3D qua MQTT.

Báo cáo Word cập nhật ngày 06/12/2026: [Báo cáo KTPMUD BSS — Đào Văn Thuận, 202414395](docs/reports/Bao_Cao_KTPMUD_BSS_Dao_Van_Thuan_202414395.docx).

## 1. Chức năng

| Thành phần / vai trò | Chức năng |
| --- | --- |
| Admin | Tổng quan hoạt động, doanh thu, quản lý trạm và pin, khách hàng, nạp ví demo và lịch sử giao dịch. |
| Kỹ thuật viên | Giám sát tủ/ngăn, kiểm tra thông số BMS, khóa bảo trì, xử lý quá nhiệt, ngắt và khôi phục sạc, hỗ trợ phiên đổi pin gặp sự cố. |
| Khách hàng | Xem thông tin tài xế, pin đang mượn, số dư và tiền giữ chỗ; tạo yêu cầu nạp ví chờ xác nhận; tạo phiên đổi pin và xem lịch sử cá nhân. |
| Web3D / IoT | Mô phỏng cắm/rút pin, cửa và khóa từng ngăn; gửi telemetry, nhận lệnh và phản hồi thiết bị qua MQTT. |
| BMS mô phỏng | Theo dõi SoC, SoH, điện áp, dòng và nhiệt độ; tốc độ ×1/×10/×60; tự ngắt sạc và khóa an toàn khi quá nhiệt. |
| Backend | Đăng nhập và phân quyền; giữ chỗ ví/ngăn/pin; thu phí đổi pin một lần; lưu phiên, lệnh, cảnh báo và phục hồi trạng thái dang dở. |

Desktop WPF gọi API của backend. QR/RFID mô phỏng chỉ đối chiếu hồ sơ đã đăng nhập, không cấp token hoặc tự tạo tài khoản. RFID/khóa/BMS phần cứng thật, thanh toán ngân hàng, SMS và máy in chưa được tích hợp. Nạp tiền và trừ phí sử dụng **ví nội bộ demo**; mô hình BMS chưa được hiệu chỉnh bằng pin thật.

## 2. Kiến trúc

```text
WPF (Windows)
                  │ HTTP REST /api/v1
                  ▼
          ASP.NET Core Server ───── SQL Server
                  │ MQTT
                  ▼
          Mosquitto cục bộ
                  │ MQTT qua WebSocket
                  ▼
          Web3D mô phỏng thiết bị
```

Backend phục vụ cả Web3D tại `http://127.0.0.1:5080/`. Desktop gọi backend qua HTTP; backend xử lý nghiệp vụ và dữ liệu SQL. Một trạm chỉ có một simulator chủ động.

## 3. Cấu trúc thư mục

```text
BatterySwappingSystem/
├── src/                             # Mã ứng dụng và thư viện
│   ├── BatterySwapping.App.Wpf/      # Giao diện Windows WPF
│   ├── BatterySwapping.ApiClient/    # Thư viện gọi HTTP API dùng chung
│   ├── BatterySwapping.Contracts/    # DTO và hợp đồng API/MQTT
│   ├── BatterySwapping.Core/         # Nghiệp vụ và truy cập SQL
│   ├── BatterySwapping.Server/       # REST API, xác thực, MQTT worker
│   ├── BatterySwapping.Web3D/        # Mô hình tủ 3D và giả lập thiết bị
│   └── BatterySwapping.Simulator/    # Launcher WPF tương thích
├── tests/                           # Kiểm thử, tách khỏi src
│   ├── BatterySwapping.Tests/        # Tích hợp API/MQTT/SQL và phục hồi
│   ├── BatterySwapping.ArchitectureTests/ # Mật khẩu và nghiệp vụ ví
│   ├── BatterySwapping.UiTests/      # XAML và điều hướng WPF
│   └── BatterySwapping.Web3D.Tests/  # Mô hình BMS JavaScript
├── Database/                        # SQL khởi tạo, seed, migration
├── docs/                            # Tài liệu API và hướng dẫn demo
├── scripts/                         # Chuẩn bị, chạy/dừng, kiểm thử
├── BatterySwappingSystem.sln         # Toàn bộ project
├── BatterySwappingSystem.Windows.slnf
├── BatterySwappingSystem.slnLaunch   # Profile chạy Server + WPF trong VS
├── Setup-BSS.bat                    # Tạo database/user mẫu, cấu hình và build
├── Start-BSS.bat
├── Stop-BSS.bat
└── README.md
```

`.runtime/` chứa cấu hình và log cục bộ; `.tools/` chứa Mosquitto. Hai thư mục này cùng `bin/`, `obj/` không được đưa lên Git. `ApiClient` là thư viện, không phải ứng dụng chạy riêng.

Dọn bản build kiểm thử, cache IDE và file tạm bằng `pwsh -File scripts/Clean-Local.ps1` (thêm `-Preview` để xem trước). Script giữ cấu hình SQL/MQTT, bộ Mosquitto, tài liệu và các bản Release của Server/WPF dùng để chạy demo; giữ metadata NuGet trong `obj/` để build từ package đã có. Các ảnh chụp dữ liệu trước sửa được gom vào `.runtime/backups/`. Đóng Visual Studio và dừng kiểm thử trước khi dọn cache build.

## 4. Requirements

| Yêu cầu | Mục đích |
| --- | --- |
| .NET 8 SDK | Restore, build và chạy các project .NET. |
| Windows + .NET Desktop Runtime 8 | Chạy WPF; runtime thường đi kèm bộ cài SDK trên Windows. |
| Visual Studio 2022 hỗ trợ .NET 8 | Tùy chọn khi phát triển Windows; cài workload .NET Desktop và ASP.NET. |
| SQL Server đang chạy | Lưu dữ liệu nghiệp vụ; cấu hình Windows mặc định là `.\SQLEXPRESS`. |
| `sqlcmd` trên PATH | Bộ setup tự khởi tạo database và nạp dữ liệu demo. SSMS chỉ cần nếu muốn xem dữ liệu thủ công. |
| Mosquitto có hỗ trợ WebSocket | Broker cho backend và Web3D. |
| PowerShell 7 (`pwsh`, khuyến nghị) hoặc Windows PowerShell | Chạy bộ script chuẩn bị và launcher Windows. |
| Trình duyệt hỗ trợ WebGL | Chạy Web3D. |
| Node.js | Chỉ cần khi chạy kiểm thử BMS JavaScript. |

Internet cần cho lần đầu tải SDK, Mosquitto và NuGet. Sau khi chuẩn bị đủ dependency, đường chạy demo Windows dùng các dịch vụ và asset cục bộ.

## 5. Chạy trên Windows

Các lệnh dưới đây chạy từ thư mục gốc repository, nơi có `BatterySwappingSystem.sln`.

### Bước 1 — Lấy mã nguồn

```powershell
git clone https://github.com/vthuan2108/BatterySwapping_KTPMUD.git
cd BatterySwapping_KTPMUD
```

### Bước 2 — Setup một lần, có sẵn dữ liệu và tài khoản mẫu

Sau khi máy có .NET SDK, SQL Server, `sqlcmd` và Mosquitto, chạy:

```powershell
.\Setup-BSS.bat
```

Setup tự tạo database mới, chạy schema/procedure/view và migration `01`–`14`, nạp dữ liệu mẫu rồi build Release. Dữ liệu demo mới gồm **6 tài khoản, 4 khách đã có pin, 2 tủ mỗi tủ 7 pin và 1 ngăn trống, 2 pin trong kho, ví và lịch sử mẫu**. Khách `driver03` giữ mức ví thấp để thử từ chối thiếu tiền.

Nếu database BSS đã có dữ liệu, setup **giữ nguyên tài khoản, số dư, pin và lịch sử**, không chạy lại seed. Database có cấu trúc lạ hoặc thiếu dở sẽ bị từ chối thay vì bị xóa. Các script `01` và `03` có thao tác xóa dữ liệu nên không chạy chúng thủ công trên database đang sử dụng.

Nếu SQL Server dùng instance khác, hoặc muốn database demo riêng:

```powershell
.\Setup-BSS.bat -SqlServer 'TENMAY\INSTANCE' -Database 'BssTeacherDemo'
```

Setup tự lấy các file thực thi/DLL từ Mosquitto đã cài trong Program Files hoặc trên PATH. Nếu dùng bản portable, đặt `mosquitto.exe`, `mosquitto_passwd.exe` và các DLL vào `.tools/mosquitto/`. Cấu hình SQL mặc định dùng Windows Authentication. Lần đầu cần Internet cho NuGet; sau khi chuẩn bị, demo chạy cục bộ.

### Bước 3 — Đăng nhập demo

Mật khẩu mẫu của tất cả tài khoản: **`123456`**.

| Tài khoản | Vai trò |
| --- | --- |
| `admin` | Quản trị |
| `tech01` | Kỹ thuật viên |
| `driver01`–`driver04` | Khách hàng có hồ sơ, ví, pin và mã QR/RFID mẫu |

Chỉ kiểm tra phần database: `pwsh -File scripts/Initialize-Database.ps1`. Kiểm thử tạo mới và chạy lặp trên database riêng: `pwsh -File scripts/Test-Setup.ps1`; thêm `-VerifyApi` để kiểm tra đăng nhập và QR bằng server Release thật. Không cần sao chép file MDF/LDF của máy phát triển.

### Bước 4 — Khởi động

```powershell
.\Start-BSS.bat
```

Hoặc:

```powershell
pwsh -File scripts/Start-Local.ps1
```

Launcher mở broker, backend, WPF và Web3D. Để chỉ chạy dịch vụ:

```powershell
pwsh -File scripts/Start-Local.ps1 -NoBrowser -NoDesktop
```

| Địa chỉ / cổng | Dịch vụ |
| --- | --- |
| `http://127.0.0.1:5080/` | Web3D |
| `http://127.0.0.1:5080/api-docs` | Tài liệu API cục bộ |
| `http://127.0.0.1:5080/health` | Trạng thái server, SQL và MQTT |
| `127.0.0.1:18883` | MQTT TCP |
| `127.0.0.1:19001` | MQTT WebSocket |

### Chạy bằng Visual Studio

Sau khi chuẩn bị môi trường, mở `BatterySwappingSystem.sln` hoặc filter Windows. Chọn profile **BSS Local - Server + WPF**, hoặc cấu hình nhiều startup project gồm Server và App.Wpf, rồi F5. Mở địa chỉ Web3D ở bảng trên để chạy simulator. Không chạy đồng thời launcher và F5 cùng một backend trên cổng 5080.

### Dừng hệ thống

```powershell
.\Stop-BSS.bat
# Hoặc:
pwsh -File scripts/Stop-Local.ps1
```

Lệnh dừng quản lý các tiến trình do launcher mở. Nếu chạy bằng Visual Studio, dừng phiên debug trong Visual Studio.

## 6. Tài khoản demo

Có sẵn khi database đã nạp `Database/03_SampleSeedData.sql`:

| Vai trò | Tài khoản | Mật khẩu |
| --- | --- | --- |
| Admin | `admin` | `123456` |
| Kỹ thuật viên | `tech01` | `123456` |
| Khách hàng | `driver01`, `driver02` | `123456` |

Mỗi tài khoản mở chức năng theo vai trò. Đổi pin yêu cầu đăng nhập khách hàng; nhập QR hoặc số điện thoại không thay thế xác thực.

## 7. Demo nhanh

1. Khởi động hệ thống, mở Web3D và chờ kết nối Backend/MQTT.
2. Với khách mới, admin tạo hồ sơ (ví 0 đ) và bàn giao một pin kho có sẵn. Với tài khoản seed cũ, kiểm tra báo cáo bất nhất trước khi demo.
3. Khách tạo yêu cầu nạp; admin vào Cổng thanh toán giả lập xác nhận thành công/thất bại/hủy. Chỉ thành công mới tăng ví.
4. Đăng nhập khách trên Desktop hoặc Web3D, kiểm tra ví và bắt đầu một phiên đổi pin.
5. Trên simulator, cắm đúng pin cũ vào ngăn được chỉ định; chờ kiểm tra BMS và thu phí.
6. Rút pin mới khi được cho phép; kiểm tra phiên hoàn tất và lịch sử khách hàng.
7. Gây quá nhiệt trên Web3D: hai đợt đầu tự làm mát và phục hồi sau tối thiểu5 phút khi dưới35°C. Đợt thứ3 giữ khóa để Admin xác nhận an toàn.
8. Ngắt simulator để quan sát trạng thái offline và cách hệ thống giữ phiên cần hỗ trợ.

Chi tiết các tình huống mất kết nối, giữ chỗ và phục hồi: [docs/LOCAL-DEMO.md](docs/LOCAL-DEMO.md).

## 8. Kiểm thử

Sau khi build Release, chạy từ thư mục gốc:

```powershell
dotnet run --project tests/BatterySwapping.ArchitectureTests -c Release --no-build
# Nghiệp vụ có ghi, chỉ database kiểm thử riêng:
dotnet run --project tests/BatterySwapping.ArchitectureTests -c Release --no-build -- --business
node tests/BatterySwapping.Web3D.Tests/bms.test.js
```

Kiểm thử XAML/điều hướng WPF chỉ chạy trên Windows:

```powershell
dotnet run --project tests/BatterySwapping.UiTests -c Release --no-build
```

Kiểm thử tích hợp API/MQTT/SQL và phục hồi tiến trình:

```powershell
pwsh -File scripts/Test-Integration.ps1
```

Dừng phiên demo trước khi chạy tích hợp. Script sử dụng database riêng `BssArchitectureTests_20261121`; không chạy các bài kiểm thử có ghi lên database vận hành. Các project kiểm thử C# hiện là chương trình console, chạy bằng `dotnet run` như trên.

## 9. Lỗi thường gặp

### Chừa ngăn nhận pin trả khi tủ demo đã đầy

Mỗi tủ 8 ngăn cần giữ **ít nhất một ngăn trống** để nhận pin cũ trước khi cấp pin mới. Nếu đã lắp đầy cả hai tủ demo, chạy riêng script sau trên database demo hiện có, không chạy lại seed:

```powershell
sqlcmd -S .\SQLEXPRESS -d BatterySwappingDB -E -C -b -I -f 65001 -i Database/demo/ReserveReturnSlot.sql
```

Script đưa pin ở ngăn 8 của tủ đầy về kho, giữ nguyên tài sản và số đo, không thay đổi tủ đã có ngăn trống. Nếu có phiên/lệnh đang chạy, giữ chỗ, bảo trì, pin còn nóng hoặc thuộc khách, toàn bộ thao tác bị hủy. Web3D tự đọc lại vị trí từ backend. Kiểm thử riêng: `pwsh -File scripts/Test-DemoCabinetCapacity.ps1` (chỉ ghi database `BssCabinetCapacityTests_20261213`).

Admin dùng **Thanh toán và đối soát** để xem chung lịch sử nạp ví và thu phí đổi pin, lọc giao dịch cần kiểm tra và chốt kết quả yêu cầu nạp còn chờ. Giao dịch thành công, thất bại hoặc hủy không được đổi kết quả. Phí đã thu của phiên cần hỗ trợ được xử lý tại **Phiên đổi pin và hỗ trợ**, không cộng/trừ lại ví tại màn hình thanh toán. Kho, bàn giao và giá phí không còn nằm trong màn hình này.

| Hiện tượng | Kiểm tra |
| --- | --- |
| Đăng nhập báo `connection refused (127.0.0.1:5080)` | Backend chưa chạy hoặc đã thoát; kiểm tra `/health` và log server. |
| Server không kết nối SQL | Dịch vụ SQL, instance, database và quyền trong `.runtime/server.json`. |
| MQTT offline | Broker, tài khoản/ACL, hai cổng 18883 và 19001; xem log broker. |
| Popup mất kết nối trên WPF/Web3D | WPF tự kiểm tra backend, MQTT và trạng thái trạm mỗi 2 giây. Popup tự đóng khi phục hồi, không hiện lặp liên tục trong cùng một đợt lỗi. |
| Web3D báo chỉ mở một tab | Đóng các tab mô phỏng khác, giữ một tab rồi bấm **Tải lại trang**. Tab thứ hai trong cùng trình duyệt bị chặn trước khi kết nối thiết bị. Không tự phát lại thao tác đổi pin khi tải lại. |
| Không có pin để cấp | Trạng thái kết nối simulator, BMS, khóa bảo trì và tài nguyên đang được phiên khác giữ chỗ. |
| Launcher báo đã có phiên quản lý | Chạy `Stop-BSS.bat` trước khi khởi động lại. |

Log do launcher ghi tại `.runtime/server.out.log`, `.runtime/server.err.log`, `.runtime/broker.out.log` và `.runtime/broker.err.log`.

## 10. Tài liệu

- [Sơ đồ workflow hệ thống, đổi pin, ví và an toàn nhiệt](docs/workflows/README.md)
- [API và MQTT](docs/API.md)
- [Chạy và demo cục bộ](docs/LOCAL-DEMO.md)
- [Ghi chú triển khai](docs/IMPLEMENTATION.md)

## Quy trình nghiệp vụ và nâng cấp

Xem [nghiệp vụ và migration](docs/BUSINESS-WORKFLOWS.md) trước khi chạy với database đã có dữ liệu. Các API nạp ví trực tiếp, đăng nhập QR/điện thoại và HTTP giả xác nhận cắm/rút đã bị bỏ.

### Khóa nhiệt tự động

Từ 45°C, ngắt sạc phòng ngừa đến khi dưới 40°C. Từ 55°C, khóa ngăn và tự làm mát; mỗi lần còn nóng kéo thời hạn ít nhất 5 phút từ lần nóng gần nhất. Phục hồi cần dưới 35°C ổn định 10 giây, dữ liệu liên tục và ACK hợp lệ. Đợt 1–2 tự phục hồi; từ đợt 3 cần Admin có biên bản. Tốc độ x10/x60 không rút ngắn thời gian này.

Khói/thoát nhiệt khóa và ngắt toàn tủ, dừng trạm và bắt buộc thu hồi pin ngay. Nút **Giả lập đã xử lý nguồn sự cố** chỉ dừng tự sinh nhiệt/khói, không đổi nhiệt độ hay mở khóa. Chờ đủ điều kiện rồi thay pin kho; Admin có biên bản mới khôi phục trạm sau ACK. Tổng bảy đợt thường cũng bắt buộc thu hồi; reset giả lập không xóa khóa thu hồi. Xem [quy trình an toàn và giới hạn kiểm chứng](docs/SAFETY-RECOVERY.md).

### Reset Simulation và thông số ban đầu

Trong Web3D, mở **Công cụ demo thiết bị → Reset Simulation**. Nhập tài khoản Admin để đặt lại trạm đang chọn. SoC,SoH,nhiệt độ và số chu kỳ được tạo ngẫu nhiên có giới hạn; điện áp/dòng tính theo cùng mô hình sạc. Giữ nguyên mã/vị trí pin, ví và lịch sử. Hai pin đầu đang ở tủ được khởi tạo đủ SoC để demo đổi pin, các pin còn lại có SoC ngẫu nhiên thấp hơn.

Reset bị chặn khi trạm còn phiên đổi pin/bảo trì/lệnh chưa xác nhận. Yêu cầu reset bị mất phản hồi được thử lại cùng mã chống lặp, không random lại hai lần. Tải lại trang chỉ tiếp tục trạng thái đã lưu; không tự tạo một kịch bản mới. Bấm Reset mới bắt đầu kịch bản ngẫu nhiên mới.

Mức sạc tăng theo số giây thực đã trôi qua, dòng sạc và dung lượng thiết kế lấy từ pin; dòng giảm khi gần đầy. Tốc độ mô phỏng chỉ nhân thời gian vật lý, không nhân đồng hồ khóa an toàn5 phút.
