# Rà soát báo cáo và kiểm chứng luồng BSS

Ngày kiểm tra 10/12/2026. Mã được kiểm tra gồm các commit từ `bba8a37` đến `0a65575` trên nhánh `main`. Biên bản này ghi kết quả kiểm tra, các sai khác tài liệu và phần còn thiếu. Các luồng lỗi dưới đây đang còn tồn tại tại mốc kiểm tra.

## 1. Tài liệu đã đối chiếu

- [Báo cáo Word](reports/Bao_Cao_KTPMUD_BSS_Dao_Van_Thuan_202414395.docx), đọc nội dung OOXML, gồm 2.553 đoạn trong phần thân tài liệu. Đối chiếu các mục triển khai 3.3–3.10, ví dụ BMS, phân quyền, giữ chỗ, thanh toán, thu hồi và kết quả kiểm thử.
- [Báo cáo nghiệp vụ](../BAO_CAO_QUY_TRINH_NGHIEP_VU_BSS.md), các quy trình 0, 1, 1B, 2, 3, 3A, 3B, 4 và 5.
- [Bàn giao kiến trúc](BAO_CAO_BAN_GIAO_BSS.md), [API](API.md), [workflow Mermaid](workflows/README.md), README và hướng dẫn chạy cục bộ.
- [Mô hình BMS mới](BMS-MODEL.md), đối chiếu trực tiếp JavaScript và phần khởi tạo reset trong Core.

## 2. Môi trường và cách kiểm chứng

Chạy `pwsh -File scripts/Test-Cooldown-Isolated.ps1` với SQL Server thật, Mosquitto thật và server ASP.NET Core ở cổng riêng. Database ghi thử là `BssArchitectureTests_20261121`, HTTP 5082, MQTT 18884 và WebSocket 19002. Script dừng các tiến trình thử sau khi hoàn thành.

Lần chạy đầu dừng tại chuẩn bị fixture vì bảng `BssIdentifierAudit` cũ còn khóa ngoại tới KhachHang. Đã sửa phần dọn fixture trong `Test-Integration.ps1`, chỉ tác động database thử. Lần chạy lại kết thúc mã 0.

Kết quả gồm **54 kiểm tra tích hợp API–MQTT–SQL đạt**, các nhóm nghiệp vụ, cooldown, khởi tạo mô phỏng, UI WPF và JavaScript đều đạt. Tổng log có **304 dòng PASS**, có cả các kiểm tra phụ và từng trường hợp lặp của cùng quy trình. Đây không phải 304 luồng nghiệp vụ độc lập.

- Tích hợp dùng một thiết bị thử MQTT thực để thực hiện cửa, cấp pin, sự kiện và ACK. Có dừng/khởi động lại tiến trình server thật.
- Kiểm thử Core ghi SQL riêng và dùng đồng hồ giả cho ca nhiệt. Một số deadline trong fixture tích hợp được điều chỉnh để kiểm tra điều kiện phục hồi.
- Kiểm thử JavaScript chạy bộ điều khiển Web3D thật trong môi trường DOM/MQTT giả lập. Hai lỗi kiosk ở mục 4 đã được chạy lại bằng cách này.
- UiTests dựng cửa sổ và kiểm tra điều hướng/trạng thái WPF. Bộ này chưa thay thế thao tác tay xuyên suốt từng vai trò.
- Các lượt quan sát trước đó trong cùng phiên làm việc đã xác nhận Web3D sinh BMS ngẫu nhiên, tự thu hồi PIN-004 sau lệnh WPF và cập nhật số liệu qua SQL. Chưa chạy lại toàn bộ chuỗi UI từ tạo khách đến đổi pin trong lần rà soát này.

Log đầy đủ của lượt chạy được lưu trong [kết quả kiểm thử](testing/2026-12-10-workflows.log).

## 3. Kết quả theo luồng được mô tả trong báo cáo

| Luồng | Kết quả đã chạy | Phần chưa đủ để nghiệm thu toàn bộ |
| --- | --- | --- |
| Đăng nhập và phân quyền | API từ chối khách điều khiển trạm, từ chối người chưa đăng nhập đọc dữ liệu quản trị. QR/RFID hợp lệ cấp đúng vai trò khách. Mã sai, điện thoại và phương thức không hỗ trợ bị từ chối. | Mã QR/RFID tĩnh. Khách mới chưa có đường cấp mã hoàn chỉnh qua giao diện. |
| Tạo khách và bàn giao pin đầu | Core/SQL xác nhận tạo kèm pin trong cùng giao dịch, retry chỉ có một hồ sơ/bàn giao. Pin đã có chủ bị từ chối, lỗi bàn giao rollback tài khoản. WPF tạo được cửa sổ mới. | Chưa thao tác tạo hồ sơ mới và quét QR của hồ sơ đó qua giao diện thật. Kho phải có pin đủ điều kiện. |
| Xóa hồ sơ | SQL giữ hồ sơ, đổi trạng thái tài khoản sang lưu trữ, kiểm tra đăng nhập bị từ chối. Khách còn pin bị chặn. | Chưa nghiệm thu UI với mọi nhánh số dư/payment/phiên còn mở. Xóa hiện là lưu trữ có giữ lịch sử. |
| Đổi pin thành công | HTTP tạo phiên, MQTT mở ngăn, OLD_INSERTED, trừ phí một lần, EJECT_BATTERY và NEW_TAKEN hoàn tất. Kiểm tra ledger và quyền giữ pin trong SQL. | Web3D còn lỗi chọn phiên và giữ đăng nhập sau hoàn tất. |
| Hai khách và yêu cầu lặp | Backend cấp tài nguyên khác nhau cho hai phiên đồng thời. Cùng mã yêu cầu trả lại cùng phiên. Sự kiện lặp không nhân đôi thu phí. | Luồng điều khiển nút kiosk hai khách chưa đúng, xem F01. |
| Hủy trước nhận pin | Tài nguyên vẫn giữ đến ACK đóng ngăn. Bộ tích hợp đã kiểm tra giữ chỗ khi hủy. | Hết hạn được rà mã. Chưa chạy riêng toàn bộ nhánh hết hạn qua UI trong lượt này. |
| Mất kết nối và restart | Phiên trước trả pin và phiên đã thu phí tồn tại sau restart thật. Thiết bị mất telemetry 5 giây chuyển offline, không tạo được lượt đổi mới. | Chưa chạy UI ở mọi thời điểm mất kết nối, đặc biệt đúng lúc khách đang lấy pin. |
| Nhận pin cũ nóng, chưa thu phí | Giữ quyền quản lý tài sản, vào cần hỗ trợ, tự phục hồi đợt nhiệt đầu, yêu cầu trả pin cũ và nhận OLD_RETURNED sau restart. Ví không bị trừ. | Pin trả chỉ được kiểm tra mã/cửa/nhiệt và dữ liệu hợp lệ, chưa có bộ chẩn đoán BMS sâu. |
| Phục hồi phiên đã thu phí | Mã có resume và QUERY_STATUS. Lượt đổi tích hợp xác nhận không thu phí lặp qua restart và sự kiện lặp. | Chưa chứng minh mọi nhánh resume an toàn. Rà mã thấy kiểm tra thiếu và truy vấn lặp, xem F04. |
| Nạp ví giả lập | Pending không tăng ví, kỹ thuật viên không xác nhận được, callback thành công cộng một lần và lưu phương thức. Trạng thái cuối không đổi được. | Vẫn có đường tự nạp ví demo thành công ngay. Chưa có cổng ngân hàng. |
| Bảo vệ quá nhiệt | Có ngắt sạc phòng ngừa, làm mát, cách ly, kiểm tra ổn định 10 giây, từ chối ACK nóng và phục hồi sau ACK an toàn. Deadline tồn tại qua restart. | Thử tự động không chờ đủ 5 phút thực. Ngưỡng yêu cầu Admin hiện là đợt 3, lệch yêu cầu đợt 4. |
| Khói, thu hồi và khôi phục | Core/SQL xác nhận ngắt trạm, khóa pin, từ chối reset pin khẩn, thu hồi ngăn trống vào Quarantine, giữ khóa trạm, Admin khôi phục sau ACK. Retry phiếu thất bại giữ cùng phiếu. | Dừng nguồn khói là công cụ demo ẩn. Chưa có thao tác tương ứng trên WPF, xem F08. |
| Thay pin kho | MQTT/SQL xác nhận pin cũ vào Quarantine, pin thay giữ đúng SoH đã đăng ký. Test controller xác nhận tự thực hiện từ lệnh WPF, giữ khóa trạm và không cần bấm web. | Chưa chạy lại toàn bộ UI chọn pin kho và thay pin trong lượt rà soát này. |
| BMS CC/CV | Bốn bộ JavaScript qua. Kiểm tra dòng/áp giới hạn, kết thúc sạc, SoH, chặn sạc, ×60 và bước 1 giây. SQL reset khớp cấu hình. | Chưa hiệu chỉnh thực nghiệm. Hệ số tăng SoC ×1,5 là tăng tốc demo, không đại diện hiệu suất vật lý. |
| Khởi tạo ngẫu nhiên | SQL và controller xác nhận số liệu mới, chống lặp sau mất phản hồi, giữ ví/tài sản, từ chối trạng thái chưa an toàn và bỏ qua pin trùng sở hữu. | Không random lại trạm có giao dịch/sự cố đang xử lý. Chỉ pin hợp lệ đang trong tủ được khởi tạo. |
| Thống kê và lịch sử | Có API và màn hình lịch sử. Lượt đổi thành công có ledger đúng trong SQL. | Chỉ số pin khả dụng chưa áp đủ điều kiện cấp. Chưa có lịch sử riêng trên Web3D. |

## 4. Các lỗi và thiếu sót còn tồn tại

### F01 — Nút kiosk có thể thao tác phiên khác hoặc thao tác khi chưa xác thực

**Ưu tiên cao. Đã tái hiện.** Dựng snapshot có phiên OTHER của khách 111, ngăn trả đang mở. Kiosk chưa có user/token nhưng render hiện nút cắm pin. Bấm nút làm slot nhận OTHER-PIN. Nguyên nhân là chọn phiên phù hợp đầu tiên của trạm, thiếu ràng buộc khách/phiên trên đường thao tác.

Nguồn [simulatorController](../src/BatterySwapping.Web3D/js/simulatorController.js), đoạn `physicalSession`, `insertOld` và `takeNew`. Backend vẫn kiểm tra lease và phiên nhưng simulator đang dùng lease hợp lệ có thể gửi thao tác nhầm cho chính phiên đó.

### F02 — Hoàn tất đổi pin chưa tự quay về màn hình chờ khách mới

**Đã tái hiện.** Giả lập API trả phiên Completed rồi gọi refresh thật của controller. User, token và phiên vẫn tồn tại. Nhánh Completed chỉ xóa mã chống lặp yêu cầu. Chưa có kết thúc lượt kiosk hay timeout khách bỏ màn hình trước khi tạo phiên.

### F03 — Ngưỡng đếm nhiệt còn lệch yêu cầu đã chốt

Backend, WPF, JavaScript và test hiện dùng đợt 3 yêu cầu Admin. Người dùng đã chốt khóa chờ Admin từ đợt 4. Các test đạt đang xác nhận chính sách đợt 3 trong mã, nên không chứng minh đã đáp ứng yêu cầu đợt 4.

### F04 — Nhánh hỗ trợ đổi pin chưa đủ điều kiện nghiệm thu

Rà `BssEngine.Resume` thấy nhánh cấp lại sau Failed kiểm tra vị trí, khóa và nhiệt, chưa kiểm tra đủ SoC/SoH, trạng thái hoạt động trạm và mọi điều kiện như lúc Start. Bấm resume khi Sent/Unconfirmed có thể tạo thêm QUERY_STATUS. Kiểm tra pin cấp lúc Start cũng chưa loại rõ trạng thái ngăn Loi như nhánh chọn ngăn trống.

Đây là phát hiện từ mã. Chưa chạy tái hiện riêng nhánh cấp lại với pin thiếu SoC hoặc trạm dừng trong lượt này.

### F05 — Cấp QR/RFID cho khách mới còn thiếu

Đường đăng ký mới tạo hồ sơ và bàn giao pin, nhưng không tạo MaQR/MaTheRFID. Migration chỉ cấp mã cho các tài khoản demo có sẵn. Chưa thể nghiệm thu chuỗi tạo khách mới → nhận thẻ → quét kiosk. Tên/mã đăng nhập mật khẩu vẫn có thể dùng theo đường hiện tại.

### F06 — Thông tin quản trị còn gây hiểu nhầm

- SessionRow ánh xạ ReturningOld thay vì ReturningOldBattery của backend.
- Thông báo kết quả thao tác có thể bị Reload ghi đè sau 2 giây.
- Hai đường nạp ví Pending và tự thành công vẫn cùng tồn tại.
- KPI pin khả dụng bỏ qua SoH, vị trí, khóa và giữ chỗ.
- Giám sát hiện giới hạn loopback trên cùng máy, chưa nghiệm thu từ một máy khác.

### F07 — Dữ liệu demo còn một bất nhất tài sản

Lần kiểm tra chỉ đọc gần nhất ghi PIN-009 vừa thuộc KH-0004 vừa nằm trong tủ Bách Khoa. Khởi tạo BMS đã bỏ qua pin này để tránh thay số liệu tài sản đang thuộc khách. Cần đối soát quyền giữ pin bằng nghiệp vụ riêng. Dữ liệu vận hành này không nằm trong các commit Git.

### F08 — Dừng nguồn khói chưa thực hiện hoàn toàn từ WPF

Web mặc định ẩn công cụ demo, công cụ nguồn khói còn ở chế độ demo của Web3D. Thu hồi tự chạy từ lệnh WPF sau khi đủ điều kiện nhiệt. Nếu nguồn tự sinh nhiệt/khói đang bật, WPF chưa có lệnh dừng nguồn giả lập tương ứng. Chưa hoàn thiện chuỗi chỉ dùng WPF từ lúc đang có khói đến thu hồi. Test Core dùng thiết bị thử tự hạ cờ nguồn để kiểm tra phần sau.

## 5. Các nội dung báo cáo cần cập nhật

| Vị trí | Nội dung đang ghi | Hiện trạng cần thể hiện |
| --- | --- | --- |
| Word 3.6.2 và quy trình 5 của Markdown | Dòng 15/8/2 A, điện áp tuyến tính, dung lượng tối thiểu 50% SoH | CC/CV 23S, đường điện áp nội suy, dung lượng theo SoH, bước 1 giây, tăng SoC demo ×1,5. Xem tài liệu BMS mới. |
| Word 3.7.10, quy trình 0 và sơ đồ tổng quan | Tạo hồ sơ ví 0, chưa có pin rồi sang mục khác bàn giao | Giao diện chính đăng ký và bàn giao một lần qua customers/register. API tạo hồ sơ riêng vẫn được giữ cho tương thích. |
| Word 3.10.3–3.10.4, quy trình 3A/3B và sơ đồ bảo trì | Bắt buộc có pin thay và biên bản ba mục, thao tác thay trên web | Có RECALL_BATTERY để trống ngăn, ghi chú tùy chọn, WPF gửi lệnh rồi simulator tự thực hiện và ACK. |
| README và API | QR chỉ đối chiếu sau mật khẩu, mọi nạp ví phải chờ Admin | Kiosk dùng mã QR/RFID tĩnh để cấp token trực tiếp. Có nhánh tự nạp ví demo. |
| Hướng dẫn mô phỏng | Tải lại tiếp tục toàn bộ số đo cũ | Startup random pin hợp lệ khi trạm rảnh, dữ liệu nghiệp vụ và sự cố được bảo vệ. |
| Word kết quả kiểm thử | Các con số của lần chạy cũ | Lần này 54 kiểm tra tích hợp đạt, tổng 304 PASS toàn script. Chưa suy ra nghiệm thu mọi tương tác UI hoặc 5 phút thực. |
| Bàn giao trước sửa | Lỗi ACK thay pin, thiếu pin kho và ghi chú bắt buộc | Đã xử lý. Các lỗi kiosk, ngưỡng nhiệt, cấp mã khách mới và hỗ trợ phiên vẫn còn như mục 4. |

Bản Word được giữ nguyên trong đợt rà soát này. Các điểm lệch được ghi tại đây để người sửa báo cáo có căn cứ, đồng thời các luồng chưa hoàn thiện vẫn được ghi nhận là công việc triển khai còn lại.

## 6. Nghiệm thu còn phải thực hiện

1. Tạo khách mới trên WPF, bàn giao, nạp ví, xác thực tại kiosk và hoàn tất đổi pin qua thao tác trực tiếp. F05 hiện chặn nhánh cấp QR mới.
2. Hai khách thao tác tại cùng trạm trên UI sau khi sửa F01.
3. Chạy quá nhiệt trong đủ 5 phút thực, quan sát WPF và Web3D đồng bộ, thử ×60 vẫn đủ thời gian cách ly.
4. Đang có nguồn khói, xử lý từ WPF đến thu hồi và khôi phục sau khi hoàn thiện F08.
5. Mất MQTT, đổi lease, đóng/tải lại trang ở từng bước cấp pin và xử lý support.
6. Chạy lại toàn bộ demo khi tắt Internet và đo hiệu năng tại độ phân giải máy demo.

Ưu tiên xử lý tiếp theo là F01, F04, F03, F05 và F08. F02 và F06 hoàn thiện sau đó. Những mục này là kết quả rà soát, chưa được coi là đã sửa.
