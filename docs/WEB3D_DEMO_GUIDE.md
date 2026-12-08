# Web3D — demo có hướng dẫn

Web3D tiếp tục dùng hai tủ Three.js và backend/MQTT hiện tại. Bảng điều khiển dùng cùng màu nền `#FBFBF9`, thẻ trắng và xanh lá `#15803D` với WPF (`Resources/AppStyles.xaml`). Không cần thư viện hoặc tài nguyên Internet mới.

## Mở và sử dụng

1. Chạy hệ thống theo README. Mở địa chỉ backend, mặc định `http://127.0.0.1:5080`.
2. Kiểm tra ba trạng thái trên thanh đầu: Backend, MQTT, quyền điều khiển thiết bị. Một simulator chỉ xem không được thao tác tài sản.
3. Chọn trạm, tab **Đổi pin**, chọn **Mở Kiosk / Xác thực**. Đăng nhập tài khoản khách hàng bằng mật khẩu; đầu đọc QR/RFID chỉ nhận diện đúng hồ sơ đã đăng nhập. Tài khoản mẫu chỉ điền thông tin, không bỏ qua xác thực.
4. Xem phí/ví do backend trả về rồi xác nhận đổi pin. Theo dõi sáu bước; viền trắng trên mô hình là ngăn mục tiêu, màu cảnh báo của ngăn vẫn được giữ.
5. Khi thiết bị đã mở ngăn, bấm ngăn mục tiêu hoặc nút hướng dẫn để cắm pin cũ và đóng cửa. Chờ backend kiểm tra/thu phí và xác nhận lệnh cấp pin, rồi lấy pin mới theo cùng cách.
6. Chỉ backend xác nhận sự kiện lấy pin và đóng cửa mới chuyển sang Hoàn tất. Không có nút đánh dấu hoàn tất thủ công.

**Toàn cảnh**, **Ngăn mục tiêu**, **Tự chuyển camera** và **Giảm chuyển động** nằm trên vùng 3D. Giảm chuyển động bỏ thời gian tween nhưng giữ nguyên kiểm tra điều kiện và phát ACK/sự kiện.

## Xem BMS và thử sự cố

Tab **Thiết bị / BMS** hiển thị danh sách ngăn, pin, SoC/SoH, nhiệt, điện áp, dòng, cửa, khóa, quạt và lý do không thể sử dụng. Bảng cuộn độc lập; vùng 3D luôn hiển thị.

Mở **Công cụ demo thiết bị** để chọn kịch bản. Hướng dẫn gồm thành công, thiếu tiền, BMS không đạt, quá nhiệt, khói/thoát nhiệt và mất MQTT. Việc chọn kịch bản không sửa ví, quyền sở hữu hoặc SQL. Với tình huống thiếu tiền/thiếu pin đạt chuẩn, Admin chuẩn bị dữ liệu trên database demo riêng.

Công cụ thiết bị yêu cầu chọn rõ phiên nếu muốn thao tác phiên; không tự chọn phiên đầu trạm. Tab khách hàng chỉ thao tác phiên thuộc người đang đăng nhập. Chọn ngăn khác ngăn mục tiêu chỉ mở thông tin BMS.

Để gây nóng, chọn ngăn đang có pin rồi bấm **Quá nhiệt 65°C**. Quan sát ngắt sạc, cách ly và tự làm mát. Thời gian cách ly là thời gian thực, không bị rút ngắn bởi ×10/×60. Ngưỡng, thời gian ổn định và quy tắc yêu cầu Admin giữ theo nghiệp vụ hiện tại; đợt nâng giao diện không thay chúng.

Với khói/thoát nhiệt, **Giả lập đã xử lý nguồn sự cố** chỉ dừng nguồn nhiệt/khói giả lập, không xóa khóa thu hồi hoặc phục hồi trạm. Thực hiện thay thu hồi và kiểm tra an toàn bằng WPF hoặc khu Vận hành và khôi phục trạm ngay trên tab Thiết bị / BMS.

**Ngắt MQTT** dùng để quan sát chặn nghiệp vụ trong khi bảo vệ nhiệt cục bộ vẫn chạy. Kết nối lại và chờ đọc trạng thái hiện có; không tự phát lại thao tác cấp pin. Tải lại trang không tạo phiên mới.

Nếu tab khác trong cùng trình duyệt tiếp quản simulator, tab cũ nhường quyền, dừng MQTT và chỉ xem. Tab cũ không tự giành lại kết nối; muốn yêu cầu quyền điều khiển phải tải lại trang.

## Nhật ký và cấu trúc mã

**Diễn tiến demo** giữ tối đa 100 mục trong bộ nhớ trang, có thời điểm, `sessionId`/`commandId` khi có. Đây là thông tin trình diễn; lịch sử chính thức vẫn ở backend.

| Thành phần | Trách nhiệm |
|---|---|
| `demoGuidance.js` | Chọn đúng phiên, bước hướng dẫn, mục tiêu và kiểm tra ACK cấp pin |
| `demoPresentation.js` | Tab, camera mục tiêu, trạng thái kết nối và nhật ký |
| `demoScenarios.js` | Hướng dẫn chuẩn bị và thao tác sáu kịch bản |
| `deviceMotion.js` | Chặn bấm lặp, hoàn thành hoặc hủy chuyển động |
| `cabinetModel.js` / `sceneView.js` | Cửa/pin/quạt, viền mục tiêu và chuyển camera |
| `simulatorController.js` | Điều phối trạng thái thiết bị, API và MQTT hiện có |
| `desktop-panel.css` | Bảng điều khiển đồng bộ phong cách WPF |

Không thay REST/MQTT, database hoặc thêm API HTTP xác nhận cắm/rút. Lệnh cơ cấu đến khi đang bận được lưu chờ; khi tải lại, lệnh chuyển động chưa hoàn thành được báo không thành công để backend đối soát, không tự chạy lại.

## Kiểm tra

Chạy `node --test tests/BatterySwapping.Web3D.Tests/*.test.js`. Các bài kiểm tra mới bao phủ quyền chọn phiên, mục tiêu, ACK cấp pin, nhật ký giới hạn, bấm lặp, lệnh chờ, mất kết nối và callback chuyển động đến muộn.

Kiểm thử có ghi chỉ dùng database demo riêng. Các tình huống cần kiểm chứng thủ công khi đổi môi trường: lấy pin trực tiếp trên mô hình, mất lease giữa chuyển động, khởi động lại backend, chạy khi tắt Internet và hiệu năng trên đúng máy trình diễn.

### Kết quả kiểm tra ngày 08/12/2026

- Backend build thành công, không cảnh báo/lỗi; bảy file kiểm thử Node đều đạt, gồm hồi quy nhường lease giữa các tab.
- Chrome, database riêng `BssArchitectureTests_20261121`: đăng nhập, trả/lấy pin bằng nhấp trực tiếp vào tủ, phiên hoàn tất và ví 150.000 → 125.000 đ; không có nút hoàn tất thủ công.
- Ngắt/kết nối lại MQTT và tải lại trang sau giao dịch: giữ kết quả hoàn tất, không tạo giao dịch mới.
- Quá nhiệt ở ×60: còn cách ly tại 274.974 ms; đã tự phục hồi tại 305.497 ms. Không rút ngắn năm phút thực.
- Giao diện sáng kiểm tra ở 1366×768 và 1920×1080, không tràn ngang; đo ngắn khoảng 57 FPS với hai tủ trong Chrome trên máy hiện tại. Đây không phải cam kết hiệu năng cho mọi GPU hoặc mức khói.
- Bộ kiểm thử trình duyệt riêng dùng `BssArchitectureTests_Web3DRecovery`: restart trước nhận pin cũ; sau nhận pin nóng nhưng chưa thu phí; sau thu phí rồi lấy pin/tải lại; mất MQTT hơn 5 giây khi đang lấy pin rồi phục hồi thủ công; quá nhiệt và đổi lease giữa chuyển động; hai tủ cùng phát khói. Dữ liệu tài sản và số tiền được đối chiếu bằng trạng thái backend, không chỉ ảnh giao diện.
- Kết quả bản cuối: 8/8 kịch bản đạt, không có ngoại lệ JavaScript chưa xử lý. Hai tủ cùng phát khói đạt khoảng 43,7 FPS trong bài đo 5 giây trên máy hiện tại, trên mục tiêu 30 FPS. Tab cũ sau đổi lease giữ trạng thái chỉ xem, tab mới kết nối ổn định; phản hồi lease trả về muộn không làm tab cũ giành quyền lại.
- Bộ kiểm thử chặn Internet trong trình duyệt riêng (HTTP/WebSocket ngoài loopback và DNS ngoài localhost), vẫn cho phép API/MQTT cục bộ. Không tắt card mạng của máy người dùng. Việc ngắt mạng toàn máy không được suy diễn từ kết quả này.

### Chạy lại kiểm thử phục hồi

Yêu cầu: đã chuẩn bị SQL Server/Mosquitto theo README, Chrome và Node.js; có module Playwright hỗ trợ `routeWebSocket`. Có thể chuẩn bị Playwright một lần trong thư mục công cụ riêng:

```powershell
npm install --prefix .tools/web3d-tests playwright
./scripts/Test-Web3D-Recovery.ps1 -PlaywrightModule "$PWD/.tools/web3d-tests/node_modules/playwright"
```

Nếu Chrome ở vị trí khác, thêm `-ChromePath`. Bộ chạy build cấu hình `RecoveryCheck`, dùng riêng API 5084, MQTT 18885, WebSocket 19003 và database kiểm thử có tên cố định ở trên. Nó xóa/tạo lại dữ liệu fixture trong database này giữa từng kịch bản, không dùng database vận hành. Chỉ chạy một bộ kiểm thử tại một thời điểm.

Kết quả nằm tại `.runtime/web3d-recovery/browser-results.json`, ảnh lỗi nếu có, ảnh quá nhiệt/khói và log backend. Khi kết thúc, bộ chạy tự dừng đúng tiến trình do nó tạo (đối chiếu đường dẫn và thời điểm khởi động), kể cả khi bài kiểm tra thất bại. Không chạy các thao tác `Reset`/`Stop` thủ công trong lúc bộ kiểm thử đang chạy.

## Trạm dừng hoặc bảo trì: xử lý ngay trên web

Trạng thái TamDung được lưu ở backend, nên tải lại trang không tự mở trạm. Dừng đổi pin vẫn cho phép xem tủ/BMS và truy cập khu **Vận hành và khôi phục trạm**, nằm phía trên Công cụ demo.

1. Chọn trạm và ngăn cần xử lý. Mở khu xử lý sự cố, đăng nhập Admin hoặc kỹ thuật viên. Đây là phiên nhân viên riêng, không thay tài khoản khách.
2. Đọc lý do chặn và danh sách cảnh báo/phiếu. Nhiệt ≥35°C chưa cho khôi phục; chọn ngăn rồi bật quạt trong công cụ demo. Cách ly nhiệt vẫn đủ thời gian thực và ổn định liên tục, không mở khóa thủ công.
3. Pin có khói/thoát nhiệt: dừng nguồn giả lập, chờ đủ cách ly, chọn pin kho đã đăng ký rồi bấm yêu cầu thay/thu hồi; ghi chú là tùy chọn. Nếu không có pin kho thì Admin dùng mục đăng ký pin kho mô phỏng riêng trên web hoặc chuẩn bị trên WPF; nhập rõ mã và BMS, thao tác đăng ký không tự thay pin.
4. Khi lệnh đến simulator, mở Công cụ demo và bấm **Tháo pin cũ, lắp pin mới, đóng cửa**. Phiếu chỉ hoàn tất khi backend nhận ACK và snapshot đúng; ngăn vẫn khóa nếu trạm đang dừng.
5. Đóng cảnh báo còn mở sau kiểm tra. Phiếu Failed rõ ràng có nút gửi lại; Pending/Sent/Unconfirmed tiếp tục đối soát, không coi là đã xong.
6. Yêu cầu khôi phục toàn trạm. Backend kiểm tra cảnh báo, phiếu, nhiệt và vai trò; trạm từng có khói cần Admin và nhật ký yêu cầu mô phỏng được tự tạo, không yêu cầu gõ biên bản. Chỉ sau ACK trạng thái mới đổi HoatDong.

Đăng xuất nhân viên khi kết thúc. Reset Simulation là công cụ riêng cho kịch bản, không thay quy trình xử lý/thu hồi pin sự cố.

Kiểm thử chuỗi phục hồi trên database riêng bằng `scripts/Test-Web3D-Recovery.ps1 -StationRecovery` (cần Playwright và Chrome). Bài này quan sát đủ năm phút thực, không sửa deadline trong database; fixture vận hành không được dùng làm dữ liệu thử.
