> **Sau đối chiếu đã sửa phần triển khai, 08/12/2026:** các phát hiện dưới đây là ảnh chụp trước sửa, không còn là toàn bộ hiện trạng. Nạp Pending đã nối qua WPF; có quản lý vòng đời mã và QR/RFID chỉ nhận diện tài khoản đã đăng nhập; có vé mở Web3D một lần; pin khả dụng dùng chung bộ lọc và khóa yêu cầu được lưu bền vững. Xem [kết quả sửa luồng và bằng chứng mới](WORKFLOW-REPAIR-RESULTS.md).

# Đối chiếu báo cáo với triển khai BSS

Ngày đối chiếu: **08/12/2026**, trên mã nguồn trong working tree hiện tại, gồm các thay đổi chưa commit. Bản Word được sửa ở `docs/reports/Bao_Cao_KTPMUD_BSS_Dao_Van_Thuan_202414395.docx`. Không dùng sự tồn tại của lớp, endpoint, ảnh hoặc sơ đồ để kết luận đã chạy đủ luồng sản phẩm.

## Kết quả chính

Các cơ chế lõi đổi pin, giữ chỗ, thu phí, sự kiện MQTT, cảnh báo, thay pin và đối soát **có triển khai**. Những phần này không phải chỉ được viết trong báo cáo. Tuy nhiên, một số đường giao diện chưa nối hoàn chỉnh; nhiều nhánh mới được chứng minh qua API/Core. Báo cáo cần ghi đúng tầng bằng chứng.

Đã chạy lại trên database kiểm thử riêng:

| Bộ kiểm tra | Kết quả | Phạm vi thực sự |
|---|---|---|
| `BatterySwapping.Tests --integration` | 54 assertion PASS | HTTP, MQTT thật qua Mosquitto, SQL, restart; thiết bị là chương trình giả lập |
| `BatterySwapping.ArchitectureTests --business --cooldown --simulation` | 179 assertion PASS | Core có SQL, nhánh tranh chấp/tiền/tài sản/nhiệt/reset; có dùng thời gian giả |
| `BatterySwapping.UiTests` | 41 assertion PASS | Tải XAML, tài nguyên, màu khóa và quyền menu; không nhập/bấm mọi biểu mẫu |
| Web3D Node | 7 tệp đạt | Logic BMS, hướng dẫn, chuyển động, chọn phiên, MQTT và nhường lease |
| Chrome Web3D | 8 kịch bản đạt | Đổi/giữ phiên khi restart, mất MQTT, quá nhiệt/lease giữa chuyển động, khói, Internet bị chặn trong browser |
| Phép đối chiếu API bổ sung | Đạt | Tự nạp trả Succeeded không cần Admin; cùng mã không cộng lặp; hồ sơ mới ví 0, chưa pin, QR/RFID NULL |

54 và 179 là số assertion; **không phải số luồng UI đã được nghiệm thu**. Log lần rà soát nằm trong `.runtime/report-audit/`; kết quả Chrome trong `.runtime/web3d-recovery/`. Các thư mục này chứa dữ liệu chạy cục bộ và không đưa vào Git.

## Những khoảng thiếu hoặc mô tả dễ gây hiểu nhầm

### 1. Luồng Pending chưa nối từ màn hình khách

`BusinessEndpoints.cs` có hai đường: `POST /payments` tạo Pending và `POST /wallet/topup` tạo rồi tự chốt Succeeded. `CustomerDashboardView.TopupClick` gọi đường tự chốt. `ApiServices.ReportService.TopUpWallet` của hộp nạp Admin cũng tự chốt sau khi tạo. `BusinessOperationsView` có nút Admin chốt Pending, nhưng màn hình khách chưa có nút tạo Pending riêng.

Vì vậy API tạo/chốt Pending đã hoạt động và đã thử, nhưng không gọi đó là luồng “khách bấm nạp → Admin duyệt” hoàn chỉnh trên UI. Muốn demo thất bại/hủy tại cổng giả lập hiện phải chuẩn bị Pending qua API hoặc dữ liệu thử. Word đã sửa UC04, UC12, mô tả hình 2.13/3.6/3.13 và kết luận tương ứng.

### 2. QR/RFID khác nhau giữa Web3D và WPF

`BssEngine.KioskScan` và `/auth/kiosk-scan` cho phép đăng nhập Web3D bằng mã tĩnh đã đăng ký. Trong khi đó `ApiClient.KioskLogin` của WPF ném lỗi; WPF dùng mật khẩu, ô định danh trong `SwapWorkflowView` chỉ đối chiếu hồ sơ đã đăng nhập.

`BusinessOperations.CreateCustomer` không cấp QR/RFID; migration 13 chỉ bổ sung mã mẫu cho driver01–driver04. Phép thử API tạo khách mới xác nhận hai mã còn NULL. Không có UI/API quản lý vòng đời cấp/đổi/thu hồi mã, không có camera đọc QR hay RFID vật lý, không có chống sao chép thẻ. Không viết chung rằng cả hai client đã hỗ trợ xác thực QR/RFID như nhau.

### 3. Chưa có đăng nhập một lần WPF–Web3D

`SwapWorkflowView` mở URL browser với `station`, không chuyển token hoặc phiên đăng nhập. Web3D dùng token riêng trong sessionStorage; WPF dùng HttpClient riêng. Người dùng phải đăng nhập đúng khách trong browser hoặc chọn rõ phiên ở công cụ thiết bị. Dùng chung backend và dữ liệu không đồng nghĩa dùng chung phiên đăng nhập.

### 4. Chuỗi bảo trì khẩn qua mọi nút UI chưa được nghiệm thu

`MaintenanceOperations`, `CooldownOperations` và các phép thử API/Core đã kiểm tra điều kiện nhiệt, quyền, biên bản, thay tài sản kho, cách ly và ACK. WPF có `BatteryMaintenanceDialog`, `SafetyInspectionDialog`, danh sách phiếu và nút khôi phục; simulator có nút thay pin. Nhưng chưa có bằng chứng thao tác trọn chuỗi **WPF → chờ năm phút thực → thay thu hồi trên Web3D → đóng cảnh báo → Admin khôi phục** từ đầu đến cuối.

Không hạ thành “chưa có chức năng”, cũng không nâng thành “đã nghiệm thu toàn bộ”. Quạt, khóa, BMS và sự cố đều là mô phỏng, chưa kiểm định chống cháy nổ vật lý.

### 5. Quản lý danh mục chưa phải đầy đủ CRUD và trạm động

Backend có thêm/đọc trạm, thêm/đọc pin, quản lý hồ sơ mới, kho/bàn giao và giá. Chưa có đầy đủ các đường sửa/xóa mọi danh mục, khóa/mở tài khoản hoặc xuất báo cáo. Giao diện lịch sử chủ yếu đọc/làm mới.

Web3D vẫn có `STATION_IDS` và cấu hình dựng hình hai trạm, tám ngăn. Thêm trạm mới trong WPF/SQL **không tự tạo mô hình và simulator đang phát telemetry** cho trạm đó. Không coi việc API tạo trạm thành công là đã demo được trạm mới.

### 6. KPI “pin khả dụng” chưa giống điều kiện cấp pin

`Core/Services/ReportService.GetSummaryStats` dùng SoC/nhiệt/trạng thái, thiếu đủ điều kiện SoH, vị trí trong tủ, chủ giữ, khóa, cooldown, giữ chỗ và phiếu như `BssEngine.Start`. `BatteryManagementView.FilterData` cũng có bộ lọc “đã đầy” chỉ xét SoC. Đây là thống kê/lọc, không là kết luận pin có thể cấp.

Doanh thu hiện chỉ cộng giao dịch HoanThanh; phí đã thu của DangXuLy có thể chưa nằm trong chỉ số đó. Thống kê mạng lưới và số liệu trạm đang chọn cần được phân biệt. `ReportService` còn bắt lỗi và trả số 0 nên số 0 không phải bằng chứng hệ thống không có giao dịch.

### 7. Chống lặp backend không bảo đảm client giữ mã qua restart

`CustomerDashboardView.requestKey`, `SwapWorkflowView.key` và một số khóa thao tác WPF nằm trong RAM. Đóng/mở lại view hoặc ứng dụng có thể mất khóa đang đối soát. Trong `BssApi.Maintenance`, lỗi ở bước POST còn xóa khóa yêu cầu trong dictionary, trong khi lỗi HTTP có thể xảy ra sau commit.

Backend có chống lặp và giữ chỗ để chặn nhiều tác động lặp; chưa được diễn giải thành bảo đảm retry sau restart WPF luôn dùng lại cùng requestId. Cần tra lịch sử/yêu cầu hiện có trước khi tạo mới khi kết quả chưa rõ.

### 8. Tệp cũ và ảnh seed không chứng minh đường chạy hiện tại

Điều hướng khách hiện mở `CustomerDashboardView` và `SwapWorkflowView`. `KioskWelcomeView`, `KioskSwappingView`, `KioskSuccessView` còn tồn tại nhưng không phải chuỗi được nối trong `OpenKioskMode` hiện tại. Các procedure `sp_ThucHienDoiPin`, `sp_NapTienVi` không phải runtime phiên do `BssEngine` xử lý.

Ảnh có lịch sử/biên lai hoặc tải được XAML không chứng minh đã đi qua chuỗi đó. Những giao dịch seed có thể xuất hiện trong ảnh mà chưa được tạo bằng thao tác MQTT trong phiên chụp.

### 9. Còn thiếu các phép thử cụ thể

- UC09: có `Tick`, `ClosingExpired` và ACK đóng, nhưng chưa thấy bài riêng kiểm chứng trọn nhánh hết hạn rồi đóng ngăn trên UI.
- UC10: có `Resume` và nút WPF, nhưng chưa thao tác đủ mọi nhánh Sent/Unconfirmed/Failed và QUERY_STATUS qua UI.
- Các form WPF tạo khách, bàn giao, đổi giá và toàn bộ chuỗi bảo trì khẩn chưa có bằng chứng nhập/bấm đầy đủ trong lần rà soát này.
- Token RAM hết sau restart; tài khoản bị khóa sau lúc cấp token chưa được kiểm tra lại mỗi request. Chưa có quy trình quản lý tài khoản tương ứng trên UI.
- Chặn Internet trong browser riêng không đồng nghĩa đã tắt mạng toàn máy rồi khởi động lại toàn bộ hệ thống.

## Ma trận 18 ca sử dụng

“API/Core đạt” dưới đây không đồng nghĩa mọi màn hình WPF đã được nhập/bấm. Các ca có thời gian giả không chứng minh đã chờ thời gian thực trên UI.

| UC | Luồng | Triển khai và giới hạn |
|---|---|---|
| UC01 | Đăng nhập/nhận diện | API QR/RFID tĩnh đã thử; WPF dùng mật khẩu. Hai client chưa đồng nhất phương thức/phiên. |
| UC02 | Bàn giao đầu | Core và chống tranh chấp đã thử; WPF có form. Đây là Admin xác nhận thủ công, chưa có bàn giao vật lý IoT. |
| UC03 | Đổi pin | Web3D đã chạy trọn lượt; chỉ thu một phí. WPF tạo/theo dõi phiên, mở browser phải đăng nhập lại đúng khách. |
| UC04 | Nạp ví demo | Có tự nạp và Pending riêng. Không phải mọi nút nạp đều chờ Admin; không có ngân hàng. |
| UC05 | Bảo vệ nhiệt | Mô phỏng đã thử Core/JS và một chu kỳ năm phút thực; không phải kiểm định chống cháy phần cứng. |
| UC06 | Thay bảo trì | API/MQTT có thử thay kho/cách ly; WPF có form và nút simulator. Chưa nghiệm thu đủ chuỗi khẩn qua UI. |
| UC07 | Tạo hồ sơ | Core đã thử ví 0, chưa pin và chống lặp; WPF có form. Hồ sơ mới chưa tự có QR/RFID. |
| UC08 | Hủy phiên | API thử giữ tài nguyên đến ACK đóng. Có nút WPF/Web3D; chưa bao phủ mọi race bằng UI. |
| UC09 | Hết hạn trả pin | Có nhánh Tick/ClosingExpired; chưa thấy ca kiểm thử riêng cho toàn đường hết hạn và cửa đóng trên UI. |
| UC10 | Đối soát đã thu phí | Có Resume và nút WPF; chưa chứng minh mọi nhánh Sent/Unconfirmed/Failed qua UI. Không tự hoàn tiền. |
| UC11 | Trả lại pin cũ | API/MQTT có thử cả restart và không trừ phí. Có nút WPF + thao tác Web3D; chưa nghiệm thu toàn chuỗi UI. |
| UC12 | Payment Pending | API tạo/chốt/chống lặp đã thử; màn hình Admin có. UI khách chưa có nút tạo Pending. |
| UC13 | Tự nạp | Nút khách gọi wallet/topup tự Succeeded; đã kiểm chứng API tăng đúng một lần. Không là xác nhận ngân hàng. |
| UC14 | Ngắt/khôi phục | API/Core có kiểm thử và WPF có nút. Khôi phục sau khói bằng mọi bước UI chưa chạy đầy đủ. |
| UC15 | Admin reset nhiệt | Backend kiểm vai trò, biên bản và ACK đã thử; WPF có form. Chưa thử mọi tình huống thực bằng UI. |
| UC16 | Reset giả lập | Core/JS có chống lặp/bảo toàn tài sản; có form Admin Web3D. Không tạo lại khóa/thiết bị thật. |
| UC17 | Giá dịch vụ | Có API/SQL và form WPF; Fee phiên chốt riêng. Chưa nghiệm thu đầy đủ thay giá giữa phiên bằng UI. |
| UC18 | Mất/nối lại thiết bị | Web3D đã thử mất MQTT >5s, lease, restart, giữ phiên/tài sản. Token RAM phải đăng nhập lại; chưa tắt mạng toàn máy. |

## Việc đã sửa trong tài liệu

Bản Word đã sửa hơn 60 vị trí đoạn/bảng và thêm mục **3.11 Đối chiếu quy trình với triển khai thực tế**, cùng ma trận 18 ca; tiểu kết chuyển thành 3.12. Sửa nhầm chuyển trạng thái `resume → Completed`: chỉ sự kiện NEW_TAKEN hợp lệ mới hoàn tất. Sơ đồ Mermaid thay pin từng ghi `GET /maintenance/{id}` không có ở backend, đã sửa thành đọc `/maintenance` rồi tìm phiếu theo id và thay hình trong Word. Làm rõ tab mất lease chỉ xem, không tiếp tục sinh BMS song song.

Cập nhật số liệu kiểm thử và giữ rõ mức kiểm chứng WPF. Sửa mô tả sai về Pending, QR/RFID và đa nền tảng; ghi lại giới hạn KPI, trạm động và mã chống lặp client. Đồng bộ README, tài liệu API, quy trình nghiệp vụ và hướng dẫn demo với API thực tế.

Các sơ đồ thiết kế và ảnh lịch sử được giữ, kèm giới hạn diễn giải. Chưa triển khai các chức năng còn thiếu chỉ để khớp báo cáo; những phần đó nằm trong hạn chế/hạng mục cần hoàn thiện. Báo cáo không được dùng thay bằng chứng nghiệm thu phần cứng hoặc ngân hàng.
