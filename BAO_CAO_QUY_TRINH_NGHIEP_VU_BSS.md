# BÁO CÁO TỔNG HỢP KIẾN TRÚC & QUY TRÌNH NGHIỆP VỤ HỆ THỐNG TRẠM ĐỔI PIN (BSS)

> **Dự án:** Hệ thống Trạm Đổi Pin Xe Điện Thông Minh (Battery Swapping System - BSS)
> **Phiên bản:** 2.7 — đối chiếu working tree ngày 08/12/2026, gồm thay đổi chưa commit
> **Định dạng:** Văn bản thuần túy (Text-only, không chèn hình ảnh hay mã sơ đồ đồ họa)

---

> **Phạm vi xác minh 08/12:** Đã chạy lại 54 assertion API/MQTT, 179 assertion Core và 41 kiểm tra tải/menu WPF trên database riêng; 7 tệp Node và 8 kịch bản Chrome Web3D đã đạt. Không đồng nghĩa đã thao tác đủ mọi luồng WPF. Xem [ma trận 18 ca và những phần chưa nối UI](docs/REPORT-IMPLEMENTATION-AUDIT.md). QR/RFID/BMS/khóa và thanh toán đều mô phỏng; chưa có ngân hàng/phần cứng thật.

**Cập nhật triển khai sau đối chiếu:** nạp ví trên WPF tạo Pending và Admin chốt ở cổng giả lập; QR/RFID chỉ nhận diện tài khoản đã đăng nhập mật khẩu, Admin có cấp/đổi/thu hồi mã; WPF mở Web3D bằng vé một lần; thống kê và cấp pin dùng chung bộ lọc. Đối soát cấp lại kiểm tra đủ BMS, không phát lệnh hỏi trùng. Bằng chứng mới và giới hạn còn lại ở [WORKFLOW-REPAIR-RESULTS](docs/WORKFLOW-REPAIR-RESULTS.md); các phần lịch sử cũ không thay thế kết quả này.

## 1. TỔNG QUAN HỆ THỐNG & KIẾN TRÚC CÁC PHÂN HỆ

Hệ thống **BSS** vận hành dựa trên sự kết hợp đồng bộ giữa 4 phân hệ chính:

### 1.1 Phân hệ Trạm Đổi Pin / Kiosk Mô Phỏng (Web3D & Kiosk Simulator)

- **Công nghệ:** HTML5, CSS3, JavaScript (Three.js, Web Worker, MQTT.js).
- **Chức năng:**
  - Mô phỏng hai tủ trạm 3D, mỗi tủ 8 ngăn trong cấu hình Web3D hiện tại, gồm `TRAM-BK01` và `TRAM-CG02`.
  - Tích hợp giao diện màn hình cảm ứng Kiosk dành cho tài xế xe điện (Driver): đăng nhập bằng tài khoản/mật khẩu trước, sau đó nhận diện bằng **quét mã QR** / **quẹt thẻ RFID** (kèm thao tác kéo thả trực tiếp bằng chuột và hoạt ảnh đầu đọc quang học / sóng NFC trên Web3D) hoặc đăng nhập tài khoản/mật khẩu, xem số dư ví, khởi tạo/hủy đổi pin và cảnh báo rõ ràng nếu tài xế đang có phiên hoạt động tại trạm khác.
  - Mô phỏng động học BMS của từng viên pin: mức pin (SoC), độ chai pin (SoH), nhiệt độ tăng/giảm theo dòng sạc, điện áp, đóng/mở cửa tủ, rút/cắm pin và bật/tắt quạt làm mát chủ động trên ngăn bình thường (tách biệt với khóa làm mát tự động khi quá nhiệt).
  - Sử dụng **Web Worker** phát nhịp mục tiêu mỗi 1 giây; luồng chính nhận nhịp để cập nhật mô phỏng và gửi MQTT. Cách này giảm ảnh hưởng của việc ẩn tab nhưng không bảo đảm hoạt động khi trình duyệt đóng băng tab, máy ngủ hoặc luồng chính bị nghẽn; vẫn phải xử lý mất kết nối.

### 1.2 Phân hệ Máy Chủ Trung Tâm (BSS Web API & Core Engine)

- **Công nghệ:** C# (.NET 8), ASP.NET Core, MQTTnet, SQL Server.
- **Chức năng:**
  - Cung cấp cổng giao tiếp RESTful API xác thực Bearer token phiên (32-byte ngẫu nhiên, lưu băm SHA-256 trên máy chủ, thời hạn 8 giờ; giới hạn tốc độ đăng nhập) cho người dùng và cổng cấp Lease cho thiết bị.
  - Tích hợp dịch vụ nền **MQTT Worker** lắng nghe và điều phối thông điệp IoT hai chiều giữa máy chủ và các trạm pin.
  - Lõi điều phối `BssEngine` quản trị toàn bộ máy trạng thái phiên đổi pin, xác thực Kiosk QR/RFID (`KioskScan`), cấp quyền trạm (Lease), kiểm soát an toàn nhiệt theo từng viên pin (`MaPin`), xử lý bảo trì, chính sách giá (`BssPolicy`) và giao dịch ví tiền.

### 1.3 Phân hệ Quản Trị & Giám Sát (`Battery Swapping System` Desktop App)

- **Công nghệ:** C# (.NET 8), WPF (Windows Presentation Foundation) XAML/code-behind với bộ giao diện tùy chỉnh (`AppStyles.xaml`).
- **Chức năng:**
  - Có khu vực vận hành dùng chung cho **Admin/Kỹ thuật viên** và khu vực **Khách hàng**: hồ sơ, ví, đổi pin, phiên và lịch sử. Menu và API phân quyền theo vai trò.
  - Giám sát trạng thái Telemetry thời gian thực của các trạm (đèn báo Online/Offline có bộ lọc chống nhấp nháy).
  - Hiển thị trực quan 8 ngăn tủ sạc: mức pin, nhiệt độ, cảnh báo bảo vệ, tình trạng cửa, khóa bảo trì.
  - Phân tách rõ thao tác mở khóa thủ công (`UNLOCK_MAINTENANCE`) cho ngăn khóa bảo trì thông thường với quy trình xác nhận reset quá nhiệt khẩn cấp (`RESET_ALARM`) cho các pin bị quá nhiệt từ lần thứ 3 trở lên.
  - Tiếp nhận và xử lý cảnh báo IoT: đóng trực tiếp cảnh báo nhẹ/trung bình qua API mà không khóa ngăn, hoặc buộc tuân thủ cách ly nhiệt đối với cảnh báo quá nhiệt.
  - Theo dõi KPI mạng lưới: doanh thu ngày, tổng lượt đổi pin, số pin sẵn sàng, tồn kho pin (`Warehouse`), đối soát nạp tiền đa phương thức.

### 1.4 Phân hệ Lưu Trữ Dữ Liệu (SQL Server Database)

- **Cơ sở dữ liệu:** `BatterySwappingDB`.
- **Chức năng:** Lưu trữ bền vững tài khoản, ví khách hàng, danh mục pin, ngăn tủ, trạm pin, lịch sử đổi pin, lịch sử nạp tiền, phiên đổi pin, danh sách lệnh IoT, chính sách phí (`BssPolicy`), vị trí kho/cách ly (`BssBatteryLocations`), yêu cầu thanh toán (`BssPayments`), phiếu bảo trì (`BssMaintenance`, `BssMaintenanceLocks`), khóa cách ly nhiệt theo ngăn (`BssSlotCooldowns`) và hồ sơ sự cố nhiệt theo viên pin (`BssBatteryThermalState`, `BssBatteryThermalEvents`).

---

## 2. CÁC VAI TRÒ & PHÂN QUYỀN TRONG HỆ THỐNG

### Vai trò 1: Khách hàng / Tài xế xe điện (`KhachHang` / Driver)

- **Giao diện thao tác:** Kiosk Web3D hoặc khu vực khách hàng trên WPF.
- **Hành động được phép:**
  - Đăng nhập tài khoản bằng tên đăng nhập/mật khẩu (`POST /api/v1/auth/login`) hoặc xác thực trực tiếp trên Kiosk Web3D bằng **quét mã QR** (`MaQR`) / **quẹt thẻ RFID** (`MaTheRFID`) qua `POST /api/v1/auth/kiosk-scan` (kéo thả thẻ/mã bằng chuột vào vùng đầu đọc hoặc chọn nhanh/nhập mã; endpoint từ chối SĐT, tên đăng nhập hoặc tài khoản không phải `KhachHang` hoạt động). Khi đăng xuất, Kiosk gọi `POST /api/v1/auth/logout` để thu hồi token. Trình duyệt xóa token và mã yêu cầu kể cả khi mất kết nối. Nếu yêu cầu chưa đến máy chủ, token phía máy chủ vẫn có thể còn hiệu lực. Phiên đổi pin đang mở vẫn được lưu trong SQL.
  - Trên Desktop, khách xem pin đang mượn, tổng số dư, tiền giữ chỗ và số dư khả dụng. Kiosk Web3D hiển thị tổng số dư từ `SoDuVi` cùng phí của phiên.
  - Tự nạp tiền demo vào ví trên WPF (`CustomerDashboardView` / `TopUpWalletDialog`) qua `POST /api/v1/wallet/topup` (endpoint này chỉ cho phép vai trò `KhachHang` có hồ sơ `MaKH` hợp lệ thực hiện, loại bỏ hoàn toàn việc mượn quyền Admin) hoặc tạo yêu cầu nạp tiền qua `POST /api/v1/payments`.
  - Bấm nút khởi tạo yêu cầu đổi pin tự động, thực hiện thao tác vật lý cắm pin cũ và rút pin mới.

### Vai trò 2: Kỹ thuật viên trạm (`KyThuatVien` / Technician)

- **Giao diện thao tác:** Khu vực vận hành WPF.
- **Hành động được phép:**
  - Giám sát chi tiết điện áp, dòng sạc, nhiệt độ từng ngăn tủ.
  - Khóa bảo trì ngăn tủ (`LOCK_SLOT`) hoặc mở khóa thủ công ngăn trống/ngăn bình thường không có sự cố nhiệt (`UNLOCK_MAINTENANCE`).
  - Yêu cầu ngắt sạc/khôi phục toàn trạm (`CUT_OFF` / `RESTORE_STATION`) theo điều kiện an toàn.
  - Mở/đóng cửa ngăn phục vụ kiểm tra (`UNLOCK_SLOT` / `CLOSE_SLOT`) khi ngăn không bị khóa an toàn.
  - Thực hiện phiếu bảo trì thay thế pin hỏng/chai dưới 80% SoH bằng pin đạt chuẩn từ kho `Warehouse` (`REPLACE_BATTERY`).
  - Xử lý và đóng các cảnh báo IoT mức nhẹ/trung bình không vướng khóa cách ly nhiệt (`POST /api/v1/alerts/{id}/resolve`).

### Vai trò 3: Quản trị viên hệ thống (`Admin`)

- **Giao diện thao tác:** Khu vực vận hành WPF.
- **Hành động được phép:**
  - Toàn quyền của Kỹ thuật viên.
  - Phê duyệt và xác nhận mở khóa an toàn cho pin/ngăn bị quá nhiệt từ lần thứ 3 trở lên (`RESET_ALARM` với cờ `AdminThermalReset`).
  - Quản lý danh sách trạm pin, thêm trạm, ngắt dừng hoạt động toàn trạm (`CUT_OFF`) và khôi phục trạm (`RESTORE_STATION`).
  - Quản lý giá dịch vụ đổi pin và loại pin hỗ trợ trong `BssPolicy` (`PUT /api/v1/policy`), mặc định phí đổi pin là **25.000 đ/lượt**.
  - Phê duyệt kết quả các yêu cầu nạp tiền chờ xử lý (`POST /api/v1/payments/{id}/result`), quản lý kho pin (`Warehouse` / `Quarantine`), thực hiện bàn giao pin thủ công từ kho cho khách hàng (`POST /api/v1/handovers`), xem báo cáo doanh thu và lịch sử giao dịch.

---

## 3. QUY TRÌNH NGHIỆP VỤ CHI TIẾT

---

### QUY TRÌNH 0: TẠO HỒ SƠ VÀ BÀN GIAO PIN ĐẦU TIÊN

1. Admin gọi `POST /api/v1/customers/create` với tài khoản, mật khẩu, họ tên, điện thoại, biển số thực nhập, email tùy chọn và RequestId UUID. Backend kiểm tra trùng tài khoản/điện thoại; tạo tài khoản khách hàng hoạt động, ví bằng 0 và chưa giữ pin. Không tự tạo hồ sơ khi quét QR/RFID không tồn tại.
2. Khách mới dùng tài khoản/mật khẩu; mã QR/RFID chưa được tự cấp bởi API tạo hồ sơ hiện tại (xem mục 6.1).
3. Admin chọn khách chưa giữ pin, không có phiên hoạt động, và pin đã đăng ký ở Warehouse. Pin phải đúng loại hỗ trợ, đạt SoC ≥90%, SoH ≥80%, nhiệt ≤45°C, trạng thái hợp lệ và không bị giữ chỗ. Pin trong tủ, thuộc khách khác hoặc trong Quarantine bị từ chối. Không chỉ kiểm tra SoC trên màn hình.
4. Admin xác nhận đã bàn giao vật lý, gửi `POST /api/v1/handovers` cùng ghi chú và RequestId. Giao dịch SQL cập nhật người giữ, trạng thái DangSuDung, xóa vị trí kho và ghi BssHandovers gồm người thực hiện/thời gian. Không thu phí đăng ký hoặc tiền cọc.
5. Gửi lại đúng RequestId/nội dung trả kết quả đã lưu; đổi nội dung trên cùng mã bị từ chối. Khách chưa giữ pin không được khởi tạo đổi pin. API consistency xuất bất nhất để đối soát, không tự sửa quyền giữ tài sản.

### QUY TRÌNH 1: QUY TRÌNH ĐỔI PIN TỰ ĐỘNG TẠI TRẠM

Luồng thành công gồm 7 bước dưới đây. Nhánh hủy, sự cố và mất kết nối được mô tả riêng ở quy trình 1B:

#### Bước 1: Khởi tạo yêu cầu tại Kiosk

- Tài xế tiếp cận trạm, chạm vào màn hình Kiosk trên mô hình 3D, xác thực bằng **quét mã QR** / **quẹt thẻ RFID** (kéo thả thẻ/điện thoại vào vùng đầu đọc qua `POST /api/v1/auth/kiosk-scan`) hoặc đăng nhập tài khoản/mật khẩu (`POST /api/v1/auth/login`), rồi bấm **"Bắt đầu đổi pin"**.
- Kiosk gửi yêu cầu `POST /api/v1/swaps` kèm theo `StationId` và mã chống lặp `IdempotencyKey`.
- **Hệ thống Backend kiểm tra các điều kiện tiên quyết (Pre-conditions):**
  1. Trạm phải đang kết nối trực tuyến (Telemetry Online trong vòng 5 giây gần nhất).
  2. Trạm phải ở trạng thái hoạt động bình thường (`HoatDong`), không bị dừng bảo trì.
  3. Tài xế không có phiên đổi pin nào khác đang mở dở dang (`Active = 1`). Nếu tài xế chuyển sang xem trạm khác trên Web3D trong lúc còn phiên đang hoạt động, giao diện Kiosk sẽ hiển thị cảnh báo chỉ rõ trạm đang giữ phiên để tài xế quay về thao tác đúng trạm.
  4. Tài xế là người duy nhất đang giữ viên pin cần trả và pin này đang ở ngoài tủ (đúng loại pin hỗ trợ trong `BssPolicy`, mặc định `Lithium LFP 72V-30Ah`).
  5. Số dư ví khả dụng (`SoDuVi - Hold`) phải lớn hơn hoặc bằng phí dịch vụ hiện hành trong `BssPolicy` (mặc định **25.000 đ**).
  6. Trạm phải có ít nhất **1 ngăn trống hợp lệ** (không khóa bảo trì, cửa đang đóng, không trong đợt cách ly nhiệt, không bị giữ bởi phiếu bảo trì hay phiên khác).
  7. Trạm phải có ít nhất **1 viên pin đạt chuẩn cấp** (`SoC >= 90%`, `SoH >= 80%`, `NhietDo <= 45°C`, không bị khóa bảo trì hay cách ly nhiệt).

#### Bước 2: Tạm giữ phí & Mở ngăn nhận pin cũ

- Hệ thống thực hiện lệnh giữ chỗ:
  - Tạm giữ khoản phí hiện hành của `BssPolicy.Fee` (mặc định **25.000 đ**) trong ví tài xế (chưa trừ tiền thực tế).
  - Đặt trước ngăn trống làm ngăn trả (`ReturnSlot`) và ngăn pin đầy làm ngăn nhận (`ReceiveSlot`), đồng thời giữ cả mã pin cũ và pin mới.
  - Phí được chốt vào phiên; đổi chính sách giá không sửa phí phiên đã tạo. Gửi lại cùng IdempotencyKey cho cùng khách/trạm trả phiên cũ.
  - Khởi tạo phiên đổi pin ở trạng thái `AwaitingOldBattery`.
- Máy chủ gửi lệnh qua MQTT: `UNLOCK_SLOT` tới ngăn trả pin.
- Khi simulator mở cửa đúng ngăn và thấy ngăn trống, Kiosk hiện thao tác cắm pin cũ kèm mã pin và số ngăn.

#### Bước 3: Đưa pin cũ vào ngăn trả

- Tài xế bấm thao tác **cắm pin và đóng hộc**. Web3D lấy mã pin cũ từ phiên, đọc SoC, SoH, nhiệt độ và điện áp của pin đó từ dữ liệu trạm. Một lần bấm mô phỏng cả việc cắm và đóng cửa.
- Web3D gửi `OLD_INSERTED` qua MQTT cùng mã phiên và trạng thái các ngăn. Nút demo tự chọn đúng mã pin theo phiên. Muốn kiểm chứng nhánh sai pin cần kiểm thử sự kiện thiết bị riêng.

#### Bước 4: Backend nhận tài sản rồi quyết định thu phí

1. Backend kiểm tra phiên, trạm, ngăn trả, mã pin và cửa đã đóng. Khi nhận đúng pin, hệ thống ghi pin vào ngăn trả và xóa `MaPinDangMuon` của khách.
2. Backend kiểm tra phiên còn trong thời hạn nhận pin, ngăn trả đang an toàn và pin mới đã giữ chỗ vẫn đạt điều kiện cấp. Nếu pin trả đạt 55°C, ngăn đang cách ly hoặc pin cấp không còn đạt chuẩn, phiên chuyển `NeedsAssistance`. Trạm giữ pin cũ, khách chưa bị trừ phí. Điều kiện SoC ≥90% áp dụng cho **pin cấp mới**. Pin khách trả có thể còn ít điện.
3. Nếu đủ điều kiện, backend trừ phí đã chốt vào phiên, ghi `LichSuDoiPin` ở trạng thái `DangXuLy`, đánh dấu pin mới `DangCap` và xếp lệnh cấp pin trong cùng giao dịch SQL. Phiên chuyển `Dispensing`.

#### Bước 5: Mở ngăn cấp pin mới

- Hệ thống gửi lệnh MQTT: `EJECT_BATTERY` tới ngăn chứa pin mới (`ReceiveSlot`).
- Chốt điện ngăn mở ra, cơ cấu đẩy pin nhô viên pin đầy ra ngoài.
- Kiosk hướng dẫn lấy đúng mã pin tại ngăn cấp của phiên. ACK thành công của `EJECT_BATTERY` xác nhận thiết bị đã mở ngăn và đưa pin ra vị trí lấy. Pin vẫn chưa được ghi vào hồ sơ khách.

#### Bước 6: Khách hàng rút pin mới

- Tài xế rút viên pin mới ra khỏi ngăn tủ và đẩy cửa đóng lại.
- Cảm biến tại ngăn tủ ghi nhận: ngăn đã trống, cửa đã đóng an toàn.
- Trạm phát sự kiện MQTT: `NEW_TAKEN` lên máy chủ.

#### Bước 7: Ghi nhận khách giữ pin mới và hoàn tất phiên

- Backend tiếp nhận sự kiện `NEW_TAKEN`:
  - Đối chiếu đúng phiên, đúng mã pin và số ngăn cấp. Lệnh `EJECT_BATTERY` của phiên phải đã được xác nhận. Trạng thái gửi kèm cho thấy ngăn trống, cửa đóng và dòng bằng 0 A.
  - Gán mã pin mới vào tài khoản tài xế (`MaPinDangMuon = NewBatteryId`).
  - Đổi trạng thái ngăn cấp trên hệ thống thành `Trong` (Trống).
  - Cập nhật bản ghi `LichSuDoiPin` thành `HoanThanh` và lưu thời gian kết thúc.
  - Chuyển trạng thái phiên đổi pin thành `Completed`.
- Kiosk đọc lại trạng thái phiên từ backend. Khách có thể kiểm tra pin đang mượn và giao dịch đã hoàn tất trên Desktop.

---

**Ví dụ đối chiếu một lượt thành công.** Giả sử ví ban đầu có 100.000 đ, phí phiên là 25.000 đ và khách chỉ thực hiện lượt đổi này.

| Mốc | Tổng số dư | Tiền giữ chỗ | Có thể sử dụng | Pin ghi trong hồ sơ khách |
|---|---:|---:|---:|---|
| Trước khi bắt đầu | 100.000 đ | 0 đ | 100.000 đ | Pin cũ |
| Đã giữ chỗ, đang chờ trả pin | 100.000 đ | 25.000 đ | 75.000 đ | Pin cũ |
| Đã nhận pin cũ và thu phí, đang cấp pin mới | 75.000 đ | 0 đ | 75.000 đ | Trống |
| Đã xác nhận lấy pin và đóng cửa | 75.000 đ | 0 đ | 75.000 đ | Pin mới |

### QUY TRÌNH 1B: HỦY, HẾT HẠN VÀ PHỤC HỒI PHIÊN

- **Chờ trả pin:** Phiên mặc định hết hạn sau 2 phút. Hủy trước khi nhận pin chuyển ClosingCancelled; hết hạn chuyển ClosingExpired. Backend hủy lệnh mở/cấp còn dang dở, gửi CLOSE_SLOT và chờ ACK cửa đóng, ngăn trống mới chuyển Cancelled/Expired và giải phóng tài nguyên. Hold hiện về 0 ngay khi sang Closing; pin/ngăn vẫn giữ chỗ.
- **Pin đã vào trong lúc hủy:** Nếu ACK đóng cửa cho thấy pin cũ đã ở trong ngăn, backend ghi nhận đã nhận tài sản, xóa pin đang giữ của khách và chuyển NeedsAssistance. Nếu phát hiện pin khác, giữ phiên để đối soát; không coi ngăn trống hoặc tự hoàn tất hủy.
- **Đã nhận pin nhưng chưa thu phí:** Pin trả quá nóng, ngăn cấp không còn đủ điều kiện hoặc sự kiện đến sau hủy/hết hạn dẫn đến NeedsAssistance. Nhân viên xử lý an toàn rồi gọi `POST /api/v1/swaps/{id}/return-old`. Backend yêu cầu đúng pin, nhiệt ≤45°C, không khóa cách ly/bảo trì và thiết bị online; phát RETURN_OLD_BATTERY, chuyển ReturningOldBattery. Chỉ sau ACK mở ngăn và sự kiện OLD_RETURNED đúng pin, ngăn trống, cửa đóng mới trả quyền giữ pin về khách và kết thúc Cancelled, không thu phí.
- **Đã thu phí:** Nhân viên gọi `/swaps/{id}/resume` để đối soát lệnh EJECT_BATTERY. Lệnh đã Completed thì tiếp tục chờ lấy pin; Sent/Unconfirmed thì QUERY_STATUS; chỉ thất bại rõ ràng mới xem xét gửi lệnh cấp lại sau kiểm tra. Không tự thu thêm phí hoặc tự hoàn tiền.
- **Thiết bị im lặng:** Trạng thái online đòi hỏi Sequence hợp lệ và LastSeen trong 5 giây. Mất kết nối chặn phiên mới; phiên đã nhận pin chuyển NeedsAssistance. Sau 10 giây không ACK, lệnh Sent chuyển Unconfirmed và được truy vấn bằng QUERY_STATUS; đây không phải bằng chứng lệnh chưa thực hiện.
- **Restart/tải lại:** SQL giữ phiên, giữ chỗ và lệnh. Đăng nhập lại sau restart server, truy vấn phiên hiện hữu và khôi phục lease/đối soát thiết bị. Không tạo phiên mới chỉ để bỏ qua phiên đang dở; không báo thành công khi chỉ nhận HTTP 202.

### QUY TRÌNH 2: NẠP TIỀN VÍ, ĐỐI SOÁT TÀI CHÍNH & QUẢN LÝ KHO PIN

1. **Tự nạp tiền demo trên WPF (chỉ dành cho `KhachHang`):**
   - Tài xế thực hiện nạp tiền qua khu vực ví khách hàng trên WPF (`POST /api/v1/wallet/topup`; giao diện Web3D Kiosk chỉ hiển thị số dư ví và thao tác đổi pin).
   - Endpoint này áp dụng kiểm soát phân quyền nghiêm ngặt chỉ cho vai trò `KhachHang` có hồ sơ `CustomerId` hợp lệ tự nạp vào ví của chính mình (không cho phép Admin hay vai trò khác dùng endpoint tự nạp).
   - Hệ thống kiểm tra số tiền nguyên hợp lệ (`1` đến `10.000.000 đ`), tạo yêu cầu nạp và tự động chốt `Succeeded`, cộng trực tiếp vào `KhachHang.SoDuVi` và lưu lịch sử vào `LichSuNapTien`.

2. **Nạp tiền qua yêu cầu thanh toán đa phương thức (`BssPayments`):**
   - Khách hàng hoặc Admin khởi tạo yêu cầu nạp qua `POST /api/v1/payments` kèm theo `Method` hợp lệ gồm: `CongGiaLap`, `ChuyenKhoan`, `TienMat`, hoặc `TheNganHang`.
   - Giao dịch mới có trạng thái `Pending` kèm `Method` đã chọn; chưa tăng số dư.
   - RequestId phải là UUID. Gửi lại cùng mã/khách/số tiền/phương thức trả cùng yêu cầu; thay nội dung bị từ chối. Kết quả cuối chỉ là Succeeded, Failed hoặc Cancelled; không đổi kết quả đã chốt. Cộng ví, ghi lịch sử và chốt thành công nằm trong cùng giao dịch SQL; Failed/Cancelled không cộng tiền.
   - `/wallet/topup` gọi tạo yêu cầu và xác nhận qua hai giao dịch liên tiếp. Nếu gián đoạn ở giữa có thể còn Pending; gửi lại cùng RequestId cho phép tiếp tục mà không cộng lặp. Không mô tả toàn bộ request HTTP này như một giao dịch SQL duy nhất.
   - Khi Admin xác nhận kết quả (`POST /api/v1/payments/{id}/result` với `Succeeded`), hệ thống cộng tiền vào `SoDuVi` và ghi nhận đúng `PhuongThuc` vào bảng `dbo.LichSuNapTien` để phục vụ đối soát.

3. **Cơ chế an toàn tạm giữ (Hold) vs Trừ tiền (Deduct):**
   - Khi bấm bắt đầu đổi pin: Số tiền **phí được chốt khi tạo phiên** (mặc định 25.000 đ theo `BssPolicy`) chỉ bị đánh dấu tạm giữ (`Hold`), số dư khả dụng giảm nhưng tiền trong ví chưa bị trừ.
   - Khi hủy/hết hạn trước nhận pin, phiên chuyển sang `ClosingCancelled`/`ClosingExpired`: mã hiện tại đưa Hold về 0 ngay, nhưng vẫn giữ ngăn/pin cho đến ACK đóng ngăn trống. Chưa được báo phiên đã kết thúc chỉ vì tiền giữ chỗ bằng 0.
   - Chỉ khi pin cũ đã vào ngăn an toàn, cửa đã đóng và hệ thống chuyển sang cấp pin mới: Khoản phí mới bị trừ dứt điểm.

4. **Quản lý tồn kho pin (`Warehouse` / `Quarantine`) & Bàn giao (`Handover`):**
   - Endpoint `GET /api/v1/inventory` phân loại rõ vị trí từng viên pin: `Cabinet` (đang nằm trong tủ trạm), `Customer` (đang gắn trên xe khách), `Warehouse` (đang sẵn sàng trong kho), `Quarantine` (đang cách ly/thu hồi do lỗi hoặc `SoH < 80%`), hoặc `Conflict` (xung đột sở hữu).
   - Pin trong kho (`Warehouse`) muốn dùng để thay thế bảo trì (`REPLACE_BATTERY`) hoặc bàn giao trực tiếp cho khách (`POST /api/v1/handovers`) phải không bị đặt giữ (`Reserved = false`), khớp loại `Lithium LFP 72V-30Ah`, `SoC >= 90%`, `SoH >= 80%`, `NhietDo <= 45°C` (`< 35°C` khi lắp vào tủ).
   - Dữ liệu mẫu khởi tạo chuẩn bị sẵn các viên pin đạt chuẩn trong kho (như `PIN-015` và `PIN-016`) sẵn sàng cho quy trình thay thế và bàn giao.

---

### QUY TRÌNH 3: BẢO VỆ QUÁ NHIỆT THÔNG THƯỜNG

Cập nhật triển khai 06/12/2026. Các ngưỡng là cấu hình demo, chưa được hiệu chỉnh hay kiểm định với pin thật. Quạt trong mô phỏng dùng để thử logic nhiệt; không chứng minh hiệu quả chữa cháy vật lý.

1. Từ 45°C đến dưới 55°C, simulator ngắt dòng sạc và tự làm mát. Chỉ bỏ giữ sạc phòng ngừa khi dưới 40°C.
2. Từ 55°C, simulator tự đóng/khóa ngăn, ngắt dòng và làm mát tại chỗ. Trong cách ly không được cắm/rút, mở cửa hoặc cấp pin. Backend lưu đợt theo BatteryId, không đếm từng bản tin nóng thành đợt mới.
3. Mỗi số đo còn nóng hoặc tái nóng cập nhật LastHotAt và kéo UnlockAfter đến ít nhất năm phút sau thời điểm đó. Thời gian này không chạy nhanh theo x10/x60.
4. Phục hồi yêu cầu hết hạn cách ly, đúng pin, cửa đóng, thiết bị online và nhiệt dưới 35°C liên tục ít nhất 10 giây. Một số đo từ 35°C, khoảng mất telemetry trên năm giây, đổi lease hoặc restart server làm bắt đầu lại cửa sổ theo dõi ổn định. Restart không xóa giữ chỗ, lịch sử hay hạn cách ly.
5. Hai đợt đầu tự xếp AUTO_RESET_ALARM. Từ đợt ba cần Admin tạo phiếu RESET_ALARM kèm biên bản đủ Nguyên nhân, Thao tác, Kết quả; mỗi mục ít nhất năm ký tự, tổng tối đa 1000 ký tự. Xác nhận trên màn hình không chứng minh đã kiểm định pin thật.
6. Chỉ sau ACK đúng lệnh, đúng đợt và snapshot an toàn mới đóng cách ly. Nếu trạm đang TamDung thì vẫn giữ khóa toàn trạm. Tổng lịch sử đạt bảy đợt thì pin bị khóa vĩnh viễn, không được reset để dùng lại; bắt buộc thay thu hồi.
7. UNLOCK_MAINTENANCE chỉ xử lý khóa bảo trì thông thường, không vượt qua cách ly nhiệt. Gửi HTTP 202 chưa phải xác nhận phần cứng đã thực hiện.

### QUY TRÌNH 3A: SỰ CỐ KHÓI VÀ THOÁT NHIỆT MẤT KIỂM SOÁT

1. Simulator phát cờ khói/thoát nhiệt, tự khóa và ngắt sạc toàn tủ tại chỗ. Backend nhận MQTT, chuyển trạm TamDung, khóa các ngăn, lưu cảnh báo khẩn và xếp CUT_OFF. Phiên đã nhận pin hoặc thu phí giữ trạng thái cần hỗ trợ, không tự hoàn tiền hoặc cấp thêm pin.
2. Pin sự cố bị đánh dấu PermanentLock ngay cả ở đợt đầu. Không chờ đủ bảy đợt. Cờ EmergencyLatched trong telemetry giữ dấu vết khẩn khi kết nối mất rồi trở lại; dừng nguồn giả lập không làm mất yêu cầu thu hồi.
3. Nút riêng “Giả lập đã xử lý nguồn sự cố” chỉ dừng nguồn tự sinh nhiệt và cờ khói giả lập. Nút không thay nhiệt độ, không rút ngắn hạn cách ly, không mở cửa, không xóa đợt, không khôi phục trạm. Sau đó nhiệt giảm theo mô hình làm mát. Đây là công cụ giả lập, không phải hướng dẫn thao tác chữa cháy ngoài thực tế.
4. Chờ đủ cách ly và nhiệt dưới 35°C ổn định 10 giây với dữ liệu liên tục. RESET_ALARM bị từ chối đối với pin sự cố khẩn, kể cả Admin. Không dùng reset để dừng nguồn tự sinh nhiệt.
5. Nhân viên chọn pin kho đã đăng ký, lập phiếu REPLACE_BATTERY kèm biên bản Nguyên nhân, Thao tác, Kết quả. Backend giữ chỗ; simulator xác nhận thao tác thay pin và gửi ACK. Pin cũ vào Quarantine/DaThuHoi, giữ PermanentLock và tổng lịch sử; pin mới vào tủ. Không tự tạo pin hay nâng SoH.
6. Hoàn tất thay pin không khôi phục trạm. Cần xử lý cảnh báo đang mở, đối soát phiếu/lệnh và kiểm tra số đo toàn trạm. Trạm có lịch sử cảnh báo khói khẩn chỉ Admin được yêu cầu RESTORE_STATION kèm biên bản; backend lưu biên bản vào lệnh. WPF chỉ báo hoàn thành sau ACK toàn trạm hợp lệ.
7. Khi mất phản hồi, giữ phiên/phiếu/tài sản để đối soát; không coi thiếu ACK là đã thất bại. Điều kiện an toàn được kiểm tra lại khi phát lệnh và nhận ACK.

### QUY TRÌNH 3B: BẢO TRÌ THAY PIN VÀ NGẮT/KHÔI PHỤC TRẠM

1. Kỹ thuật viên/Admin tạo phiếu qua `POST /api/v1/maintenance`: trạm, số ngăn, Action, mã pin thay thế (nếu có), ghi chú và RequestId. Backend giữ ngăn và pin thay thế bằng BssMaintenanceLocks. Mã yêu cầu cũ cùng nội dung trả lại phiếu cũ.
2. REPLACE_BATTERY chỉ dùng pin kho đã đăng ký, đúng loại của pin cũ và đủ điều kiện bàn giao, nhiệt pin mới <35°C. Pin cũ không được thuộc khách/phiên; ngăn còn cách ly phải phục hồi an toàn trước. Simulator còn kiểm tra nhiệt pin cũ <35°C.
3. Web3D nhận lệnh, chờ thao tác thay pin mô phỏng rồi mới gửi ACK; không coi việc tạo phiếu là đã thay. Backend kiểm tra đúng mã pin mới, nhiệt <35°C, cửa đóng và trạng thái khóa phù hợp. Sau đó mới đưa pin cũ vào Quarantine/DaThuHoi, cập nhật pin mới vào tủ, hoàn tất phiếu và nhả khóa bảo trì. Không tạo pin mới hoặc nâng SoH bằng nút bảo trì.
4. Failed không đồng nghĩa đã giải phóng mọi khóa. API retry chỉ nhận phiếu và lệnh đã Failed rõ ràng; Sent/Unconfirmed phải đối soát. Giao diện không được tự bỏ khóa tài sản trong database khi chỉ xóa khóa chống bấm lặp ở client.
5. CUT_OFF và RESTORE_STATION đều được endpoint cho phép **Admin/Kỹ thuật viên**. CUT_OFF đặt trạm TamDung/khóa/ngắt dòng trong dữ liệu ngay, kể cả thiết bị offline; tác động trên simulator chỉ được xác nhận khi có ACK. RESTORE_STATION yêu cầu online, tất cả pin <35°C, không cách ly, không cảnh báo mở và không khóa phiếu bảo trì; sau ACK mới chuyển HoatDong. Cần phân biệt trạng thái yêu cầu với việc thiết bị đã thực thi.

### QUY TRÌNH 4: ĐỒNG BỘ IOT HAI CHIỀU & CHỐNG NGHẼN TRÌNH DUYỆT

Để đảm bảo kết nối giữa trạm giả lập Web3D và ứng dụng Quản trị WPF luôn ổn định:

0. **Phân tách kết nối:**
   - WPF/Kiosk gọi REST API; Web3D dùng MQTT qua WebSocket tới Mosquitto cục bộ, backend dùng MQTT TCP. SQL chỉ được truy cập phía server; không có chuyện MQTT trực tiếp trừ ví.
   - Thiết bị xin lease và lấy snapshot trước khi chạy. Lease chỉ là quyền phát thông điệp giả lập tại trạm, không phải quyền đăng nhập khách/Admin. Mã hiện tại cho cùng ClientId xin lease mới; khác ClientId phải chờ thiết bị cũ mất online. Không coi ClientId là chứng thư thiết bị thật.
   - Topic thống nhất: `bss/station/{id}/telemetry`, `alerts`, `events`, `commands`, `acks`. Telemetry QoS 0; thông điệp nghiệp vụ QoS 1; không retain lệnh. QoS 1 có thể gửi lặp nên cần messageId, sequence và commandId/sessionId.
   - Backend kiểm tra schemaVersion=1, lease, thời gian bản tin (không cũ quá 15 giây/không vượt tương lai 5 giây), thứ tự sequence và đầy đủ ngăn. MessageId trùng hoặc sequence cũ bị bỏ qua. Không dùng bản tin MQTT tùy ý thay cho sự kiện đúng phiên.

1. **Chu kỳ gửi Telemetry 1 Giây:**
   - Mỗi giây, trạm mô phỏng gửi 1 gói tin JSON qua giao thức MQTT tới chủ đề: `bss/station/{Mã_Trạm}/telemetry` chứa đầy đủ thông số 8 ngăn (SoC, SoH, nhiệt độ, điện áp, dòng điện, trạng thái cửa, trạng thái khóa, cờ quá nhiệt).
2. **Cơ chế Web Worker chống trình duyệt bóp nghẽn:**
   - Tab Web3D sử dụng **Web Worker riêng biệt** để phát nhịp mỗi `1.000 ms`, giảm tình trạng trễ nhịp khi chuyển sang WPF. Worker chỉ gửi tín hiệu về luồng chính; có dự phòng `setInterval` khi tạo Worker thất bại. Không cam kết chu kỳ chính xác hoặc duy trì kết nối khi tab/máy bị tạm dừng.
3. **Đồng bộ Snapshot thông minh trên Web3D:**
   - Khi một ngăn đang ở trạng thái rảnh (không có sự kiện chờ gửi, không có lệnh chờ ACK, không thuộc phiên đổi pin đang mở, không bị khóa nhiệt và cửa đang đóng), `snapshotRefresh` tự động đồng bộ các thay đổi hợp lệ từ máy chủ như cập nhật `KhoaBaoTri` hoặc thay thế pin mà không ghi đè dữ liệu mô phỏng vật lý đang chạy.
4. **Cơ chế Timeout 5 Giây & Debouncing trên App WPF:**
   - Máy chủ theo dõi `LastSeen` trong bảng `BssDevices`; nếu quá 5 giây không có gói tin mới, trạm được đánh dấu `Offline`.
   - Ứng dụng WPF thăm dò định kỳ và áp dụng bộ lọc chống rung lắc (debouncing) trước khi hiển thị cảnh báo mất kết nối.
5. **Quản lý cache lệnh bảo trì trên App WPF:**
   - Khi một lệnh bảo trì trả về trạng thái `Failed` hoặc `Cancelled`, ứng dụng WPF tự động giải phóng khóa chống lặp (`MaintenanceKeys`) để kỹ thuật viên/Admin có thể thao tác lại bằng `RequestId` mới thay vì bị kẹt lệnh cũ.

---

### QUY TRÌNH 5: MÔ HÌNH BMS VÀ RESET GIẢ LẬP

- BMS được tính trong `bmsModel.js`, không giao tiếp CAN/UART với BMS thật. Dung lượng hiệu dụng `C = dung lượng thiết kế × max(0,5; SoH/100)` (Ah). Với khoảng thời gian Δt tính bằng giây, mức sạc tăng `ΔSoC = I × Δt / (3600 × C) × 100`; tích phân được chia tại ranh giới dòng sạc.
- Dòng giả định 15 A khi SoC <80%, 8 A khi 80% ≤SoC <98%, 2 A khi gần đầy; về 0 khi đầy, cửa mở hoặc bị khóa. Điện áp giả định `67,2 + 12,8 × SoC/100 + I × 0,04` V. Nhiệt dùng mô hình tổn hao I²R, môi trường 28°C và hệ số làm mát tăng khi bật quạt. SoH không giảm theo từng giây. Đây là mô hình minh họa, không phải mô hình đã hiệu chuẩn cho pin thật.
- ×1/×10/×60 tăng thời gian tích phân sạc/nhiệt; không rút ngắn hạn cách ly 5 phút, heartbeat hoặc timeout nghiệp vụ. Pin nguội sớm vẫn khóa cho đến đủ hạn và nhận lệnh phục hồi hợp lệ.
- Khi mất backend/MQTT, simulator đang chạy vẫn thực hiện bảo vệ nhiệt tại chỗ, chặn thao tác đổi pin; điều này không có nghĩa trình duyệt đã đóng hoặc máy ngủ vẫn chạy bảo vệ vật lý.
- Reset là công cụ demo riêng của Admin: `POST /api/v1/stations/{station}/simulation/reset` cần RequestId UUID, ClientId và LeaseId hiện hành. Chỉ cho phép khi không có phiên đổi pin, khóa phiếu bảo trì hoặc lệnh điều khiển chưa đối soát tại trạm.
- Reset giữ mã pin, vị trí, người giữ, dung lượng thiết kế, ví và lịch sử giao dịch. Chỉ random BMS của pin trong tủ: hai pin đầu có SoC 90–99%, các pin còn lại 10–89%, SoH 85–100%, nhiệt 25–34°C, chu kỳ sạc 0–350; dòng/áp tính theo trạng thái. Không phải mọi giá trị đều random độc lập.
- Reset xóa cách ly ngăn của trạm, đóng cảnh báo còn mở với dấu vết reset, đặt chuỗi nhiệt về 0 nhưng giữ TotalIncidents và ghi SimulationReset; giữ khóa toàn trạm nếu đang dừng. Lease được đổi và Sequence về -1, phải có telemetry mới để online. Đây là đặt lại kịch bản demo, không phải cách chữa pin thật hoặc xóa sự cố trong vận hành.

---

## 4. BẢNG MÔ HÌNH DỮ LIỆU CỐT LÕI (DATABASE SCHEMAS)

Hệ thống quản lý dữ liệu thông qua các bảng quan hệ chính sau:

Các bảng runtime quyết định quá trình đổi pin gồm `BssSessions` (trạng thái, Active, Hold và payload), `BssReservations` (tài nguyên đang giữ), `BssCommands` (hàng đợi lệnh/trạng thái), `BssDevices` (lease/LastSeen/sequence) và `BssMessages` (chống nhận lặp). `BssBusinessRequests` lưu kết quả yêu cầu chống lặp; `BssMaintenance`/`BssMaintenanceLocks` giữ lịch sử và tài nguyên bảo trì. Không thể suy ra toàn bộ phiên từ bảng lịch sử giao dịch: phiên chưa thu phí có thể chưa có `LichSuDoiPin`.

### Bảng 1: `KhachHang` (Thông tin tài xế, Định danh Kiosk & Ví tiền)

- `MaKH` (Khóa chính): Mã định danh duy nhất của khách hàng.
- `MaTK` (Khóa ngoại): Liên kết tới bảng tài khoản người dùng (`TaiKhoan`).
- `HoTen`, `SoDienThoai`, `Email`, `BienSoXe`: Hồ sơ khách hàng.
- `SoDuVi`: Số dư ví tiền (VND). Số dư khả dụng thực tế bằng `SoDuVi - SUM(Hold)` của các phiên đang hoạt động.
- `MaPinDangMuon` (Khóa ngoại): Mã viên pin mà khách hàng hiện đang giữ trên xe (`NULL` nếu chưa giữ pin).
- `MaTheRFID` (`VARCHAR(64)`, Filtered Unique Index): Chuỗi mã RFID đăng ký dùng xác thực giả lập tại Kiosk Web3D (`13_KioskQrRfid.sql`).
- `MaQR` (`VARCHAR(128)`, Filtered Unique Index): Mã QR định danh cá nhân dùng quét xác thực tại Kiosk Web3D (`13_KioskQrRfid.sql`).

### Bảng 2: `Pin` (Danh mục pin lưu hành)

- `MaPin` (Khóa chính): Mã định danh viên pin (ví dụ: `PIN-001` đến `PIN-016`).
- `LoaiPin`: Chuẩn kết nối pin (mặc định `Lithium LFP 72V-30Ah`).
- `DungLuongThietKe`: Dung lượng thiết kế (Ah, mặc định `30`).
- `SoC`: Mức sạc hiện tại (`0% - 100%`).
- `SoH`: Sức khỏe pin (`0% - 100%`). Pin `< 80%` không đạt chuẩn cấp phát và cần thu hồi bảo trì.
- `NhietDo`, `DienAp`, `DongDien`: Thông số điện hóa BMS theo thời gian thực.
- `TrangThai`: Tình trạng pin (`DaDay`, `DangSac`, `DangCap`, `DangSuDung`, `KhaDung`, `DaThuHoi`, `LoiQuaNhiet`).

### Bảng 3: `NganTu` (Các ngăn sạc tại trạm pin)

- `MaNgan`: Khóa chính SQL tự tăng. Cặp `MaTram` + `SoThuTu` có ràng buộc duy nhất; `slotNumber` trên MQTT/API tương ứng `SoThuTu`, không phải `MaNgan`. Web3D hiện dựng 8 ngăn mỗi trạm.
- `MaPinHienTai` (Khóa ngoại): Mã viên pin đang nằm trong ngăn (`NULL` nếu ngăn trống).
- `CuaDangMo`: Trạng thái cửa ngăn tủ (`0`: Đóng, `1`: Mở).
- `KhoaBaoTri`: Trạng thái khóa bảo trì/an toàn (`0`: Bình thường, `1`: Đang khóa).
- `TrangThaiNgan`: Tình trạng ngăn tủ (`Trong`, `CoPin`, `DangSac`, `Loi`).

### Bảng 4: `BssPolicy` (Chính sách giá & chuẩn pin)

- `Id` (Khóa chính, cố định `= 1`).
- `Fee`: Phí đổi pin mặc định (**`25000`** đồng/lượt).
- `SupportedBatteryType`: Chuẩn pin hợp lệ toàn hệ thống (`Lithium LFP 72V-30Ah`).

### Bảng 5: `BssSlotCooldowns`, `BssBatteryThermalState` & `BssBatteryThermalEvents` (An toàn nhiệt)

- `BssSlotCooldowns`: Lưu trạng thái cách ly nhiệt hiện hành tại ngăn (`StationId`, `SlotNumber`, `BatteryId`, `StartedAt`, `UnlockAfter`, `IncidentCount`, `RequiresAdmin`, `ClearedAt`).
- `BssBatteryThermalState`: Lưu trạng thái lũy kế theo từng viên pin (`BatteryId` là khóa chính, `IncidentCount`, `TotalIncidents`, `RequiresAdmin`, `LastStationId`, `LastSlotNumber`, `LastStartedAt`, `LastClearedAt`, `LastAdminResetAt`).
- `BssBatteryThermalEvents`: Nhật ký kiểm toán từng lần quá nhiệt (`Overheat`) và phục hồi (`AutoReset`, `ManualReset`, `AdminReset`) gắn với `BatteryId` và `ActorCommandId`.

### Bảng 6: `BssPayments` & `LichSuNapTien` (Thanh toán nạp ví)

- `BssPayments`: Yêu cầu nạp ví chống lặp (`Id`, `CustomerId`, `Amount`, `Status`, `Method`, `CreatedAt`, `ResolvedAt`, `ResolvedBy`).
- `LichSuNapTien`: Lịch sử nạp thành công lưu `MaKH`, `SoTien`, `PhuongThuc` (`CongGiaLap`, `ChuyenKhoan`, `TienMat`, `TheNganHang`), `MaGiaoDichNganHang`, `TrangThai`.

### Bảng 7: `BssBatteryLocations`, `BssHandovers` & `LichSuDoiPin` (Kho & Đối soát đổi pin)

- `BssBatteryLocations`: Đánh dấu vị trí pin ngoài tủ/khách hàng (`Warehouse` hoặc `Quarantine`).
- `BssHandovers`: Lịch sử bàn giao pin trực tiếp từ kho `Warehouse` cho khách hàng.
- `LichSuDoiPin`: Đối soát giao dịch đổi pin (`MaGD`, `MaKH`, `MaTram`, `MaPinTra`, `SoC_PinTra`, `NganTra`, `MaPinNhan`, `SoC_PinNhan`, `NganNhan`, `PhiDoiPin`, `TrangThai`, `ThoiGianBatDau`, `ThoiGianKetThuc`).

---

## 5. DANH MỤC LỆNH ĐIỀU KHIỂN THIẾT BỊ (IOT COMMAND CODES)

Khi máy chủ cần điều khiển phần cứng của trạm, các lệnh sau sẽ được đẩy xuống hàng đợi MQTT (`bss/station/{MaTram}/commands`):

1. **`UNLOCK_SLOT`:** Mở chốt khóa cơ điện để cửa ngăn bật mở (dùng khi mở ngăn trả pin hoặc kiểm tra khi ngăn không bị khóa bảo trì).
2. **`CLOSE_SLOT`:** Yêu cầu trạm xác nhận đóng cửa ngăn tủ.
3. **`LOCK_SLOT`:** Khóa bảo trì thủ công một ngăn tủ (`KhoaBaoTri = 1`, đóng cửa và ngắt dòng sạc).
4. **`UNLOCK_MAINTENANCE`:** Mở khóa bảo trì thủ công (`KhoaBaoTri = 0`) cho ngăn trống hoặc ngăn bình thường có nhiệt độ `< 55°C` và không vướng khóa cách ly nhiệt.
5. **`EJECT_BATTERY`:** Đẩy pin mới đạt chuẩn ra ngoài cho khách hàng rút (kèm mở khóa và đèn LED định vị).
6. **`RETURN_OLD_BATTERY`:** Mở ngăn trả lại pin cũ cho khách hàng trong phiên `NeedsAssistance` đã nhận pin cũ nhưng **chưa thu phí**. Chỉ kết thúc sau `OLD_RETURNED` xác nhận lấy đúng pin và đóng cửa; không áp dụng cho phiên đã thu phí.
7. **`CUT_OFF`:** Lệnh khẩn cấp: lập tức ngắt toàn bộ dòng sạc tất cả các ngăn về 0A, khóa toàn bộ ngăn và chuyển trạm sang `TamDung`.
8. **`RESTORE_STATION`:** Khôi phục trạm hoạt động (`HoatDong`) trở lại sau khi toàn bộ ngăn `< 35°C`, không còn khóa nhiệt, không còn cảnh báo chưa xử lý và không còn phiếu bảo trì mở.
9. **`AUTO_RESET_ALARM`:** Lệnh máy chủ tự động xóa cảnh báo nhiệt độ và mở khóa ngăn tủ (chỉ áp dụng cho quá nhiệt lần 1 và lần 2 khi đã đủ 5 phút thời gian thực và nhiệt độ `< 35°C`).
10. **`RESET_ALARM`:** Lệnh từ phiếu bảo trì. Với đợt nhiệt đang mở từ lần thứ 3, bắt buộc Admin và đủ 5 phút; thiết bị chờ nhiệt `< 35°C` mới ACK. Khi không có đợt cách ly đang mở, API còn cho phép nhân viên tạo phiếu reset; không nên mô tả đây là lệnh luôn dành riêng cho Admin.
11. **`REPLACE_BATTERY`:** Lệnh từ phiếu bảo trì của Kỹ thuật viên/Admin để tháo pin cũ (đưa vào `Quarantine`) và lắp pin đạt chuẩn từ kho `Warehouse` vào ngăn tủ.
12. **`TRIGGER_OVERHEAT`:** Lệnh mô phỏng sự cố quá nhiệt (`65°C`) phục vụ kiểm thử an toàn trên Web3D.
13. **`QUERY_STATUS`:** Lệnh truy vấn lại trạng thái của một lệnh trước đó đang ở trạng thái chưa xác nhận (`Unconfirmed`).

---

## 6. ĐÁNH GIÁ LUỒNG ĐANG TRIỂN KHAI

Luồng chính đã tách được nghiệp vụ máy chủ khỏi thao tác thiết bị: giữ chỗ trước, nhận pin cũ, thu phí một lần, phát lệnh cấp, rồi đợi xác nhận lấy pin và đóng cửa. Các cập nhật qua `SqlStore.Write` dùng giao dịch SQL và khóa ứng dụng `BssRuntime` để tuần tự hóa thao tác tranh chấp. Đây là cơ chế có trong mã nguồn; hiệu quả khi chạy đồng thời cần nghiệm thu bằng kiểm thử trên database riêng.

### 6.1 Các giới hạn và điểm cần chỉnh mã, chưa được coi là hoàn thiện

1. **QR/RFID là thông tin đăng nhập demo dạng mã tĩnh.** `KioskScan` tra khớp mã đã đăng ký, kiểm tra tài khoản hoạt động và vai trò khách, rồi cấp token mà không yêu cầu mật khẩu. Không có đầu đọc RFID/camera thật, mã QR một lần hoặc cơ chế chống sao chép mã. Rate limit không biến mã tĩnh thành xác thực phần cứng an toàn. `CreateCustomer` hiện không gán MaQR/MaTheRFID; migration 13 chỉ điền mã thiếu cho bốn tài khoản driver mẫu. Còn thiếu luồng quản lý cấp/đổi/thu hồi mã cho khách mới.
2. **Hai luồng nạp ví cùng tồn tại.** `/wallet/topup` tự tạo và xác nhận thành công cho ví của khách; `/payments` cho phép Pending và Admin chốt kết quả. Cả hai là demo. Các nhãn ChuyenKhoan/TienMat/TheNganHang không chứng minh có cổng ngân hàng hoặc đối soát bên ngoài. `ReportService.TopUpWallet` trên Desktop có thể gọi cả tạo yêu cầu và xác nhận ngay khi người dùng là Admin; không phải mọi lần nạp của Admin đều chờ một người khác duyệt.
3. **KPI pin khả dụng chưa trùng điều kiện cấp pin.** `Core/Services/ReportService.cs` đếm SoC ≥90 và nhiệt <45, nhưng không áp dụng đầy đủ SoH, vị trí ngăn, khóa và giữ chỗ như `BssEngine.Start` (cho phép nhiệt ≤45). Chỉ số tổng quan có thể khác số pin thật sự cấp được; quyết định cấp phải theo backend phiên đổi pin.
4. **Bộ đếm “liên tiếp” chưa có cửa sổ thời gian.** `IncidentCount` tăng mỗi đợt mới và không tự về 0 sau một khoảng vận hành bình thường. Phục hồi tự động giữ số đợt; Admin reset sự cố cấp 3 hoặc reset giả lập mới đưa chuỗi về 0. Không nên gọi là “ba bản tin liên tiếp” hoặc “ba lần trong năm phút”.
5. **Phiên đăng nhập và phiên nghiệp vụ có độ bền khác nhau.** Token nằm trong RAM của `AuthSessions`, hết hạn sau 8 giờ và mất khi restart server; khách cần đăng nhập lại. Phiên đổi pin, lệnh, payment và giữ chỗ nằm trong SQL. `AuthSessions.Get` hiện không đọc lại trạng thái tài khoản ở mỗi request, nên khóa tài khoản sau khi đã cấp token không tự thu hồi ngay mọi token đang tồn tại.
6. **Không đồng nhất số ngăn với khóa SQL.** `NganTu.MaNgan` là ID toàn cục, nhưng đường runtime ghi/đọc `CanhBaoIoT.MaNgan` bằng số ngăn hiển thị kèm mã trạm. Tên cột gây nhầm khi đối chiếu dữ liệu cũ; cần kiểm tra/chuẩn hóa trước khi coi mọi cảnh báo đều ánh xạ chính xác.
7. **Web3D chưa tự dựng mọi trạm được tạo trên Desktop.** API thêm trạm cho phép 1–64 ngăn, trong khi bộ dựng Web3D hiện dùng danh sách hai trạm và mô hình 8 ngăn. Thêm danh mục trạm không có nghĩa tự có simulator hoạt động cho trạm đó.

8. **Nhãn giữ phí trên Kiosk có thể lệch với ví.** Kiosk chọn nhãn “Giữ chỗ phí” chỉ dựa trên `charged == false`. Trong khi chờ đóng ngăn để hủy, backend đã đưa Hold về 0. Khi đối soát số tiền thực sự còn giữ, dùng `ReservedBalance` từ API ví.
9. **Đã sửa chọn phiên thiết bị ngày 08/12.** Khách chỉ thao tác phiên của mình; công cụ thiết bị chọn rõ phiên, không lấy phiên đầu trạm. Đã có kiểm thử selector, chuyển động và nhường lease giữa tab. Điều này không chứng minh toàn chuỗi nhiều khách đã được thao tác đầy đủ trên WPF.

Nhãn giữ phí còn cần thống nhất với Hold thực tế; lỗi chọn phiên đã được sửa. Kết quả mới và mức bằng chứng từng luồng xem docs/REPORT-IMPLEMENTATION-AUDIT.md. Các log cũ bên dưới chỉ là lịch sử của đợt tương ứng.

## 7. CĂN CỨ ĐỐI CHIẾU VÀ LỊCH SỬ CẬP NHẬT

Các đường dẫn dưới đây tính từ thư mục gốc dự án:

- `Database/02_TriggersAndProcedures.sql`: trigger quá nhiệt sinh cảnh báo và khóa ngăn.
- `src/BatterySwapping.Core/BssEngine.cs`: đăng nhập QR/RFID, lease, giữ chỗ, thu phí, sự kiện, ACK, hủy, timeout và đóng cảnh báo.
- `src/BatterySwapping.Core/BusinessOperations.cs`: tạo khách, phân loại kho, bàn giao, chính sách phí và nạp ví chống lặp.
- `src/BatterySwapping.Core/MaintenanceOperations.cs`: phiếu bảo trì, retry, trả pin cũ; `CooldownOperations.cs`: đếm nhiệt, cách ly và tự phục hồi; `SimulationOperations.cs`: reset demo.
- `src/BatterySwapping.Server/Program.cs`, `BusinessEndpoints.cs`, `MaintenanceEndpoints.cs`, `SimulationEndpoints.cs`, `AuthSessions.cs`: endpoint, phân quyền, phiên đăng nhập và migration.
- `src/BatterySwapping.Web3D/js/bmsModel.js`, `simulatorController.js`, `mqttSync.js`: mô hình vật lý, giao diện demo, xử lý lệnh, sự kiện và MQTT.
- `src/BatterySwapping.App.Wpf/Services/ApiServices.cs` và các view khách hàng: cách gọi API nạp tiền.
- `Database/01_CreateDatabaseAndTables.sql`, các migration `06`–`14`: cấu trúc bảng runtime, nghiệp vụ, cách ly, lịch sử nhiệt, mã nhận diện và trạng thái an toàn mở rộng.

**26/11/2026 — phiên bản 2.3:** Giữ các cập nhật QR/RFID, thanh toán, mở khóa thủ công và lịch sử nhiệt trong bản 2.2; sửa phạm vi mô phỏng, ranh giới nhiệt, khóa chính ngăn, ACK phục hồi, quyền Desktop; bổ sung hồ sơ ban đầu, hủy/phục hồi, bảo trì thay pin, BMS/reset và các tồn tại phát hiện qua mã. Chưa chạy lại kiểm thử runtime.

**26/11/2026 — phiên bản 2.4.** Đối chiếu thao tác Kiosk với các bước nhận pin, thu phí, cấp và xác nhận lấy pin. Bổ sung ví dụ số dư theo từng bước, ý nghĩa màu đèn và hai tình huống giao diện cần kiểm chứng.

**26/11/2026 — phiên bản 2.5.** Bổ sung quy trình 3A về tái nóng, điều kiện phục hồi và ngắt trạm khẩn, kèm ví dụ nghiệm thu theo thời gian thực.


**06/12/2026 — cập nhật an toàn nhiệt:** Tách xử lý nguồn sự cố giả lập khỏi reset; bắt buộc thu hồi pin từng có khói/thoát nhiệt; đếm lại ổn định sau mất dữ liệu/restart/lease; biên bản có ba mục và Admin khôi phục trạm sau khẩn. Desktop hiện dùng WPF. Kết quả kiểm thử bổ sung xem docs/SAFETY-RECOVERY.md.


**08/12/2026 — phiên bản 2.6:** Đối chiếu 18 ca với đường điều hướng, API/Core và log chạy lại; sửa Word và hướng dẫn khi mô tả vượt triển khai. Luồng Pending chưa nối từ UI khách; QR/RFID khác nhau giữa WPF/Web3D; chưa có đăng nhập một lần, trạm 3D động hoặc đầy đủ CRUD. Chi tiết và nguồn tại docs/REPORT-IMPLEMENTATION-AUDIT.md.
