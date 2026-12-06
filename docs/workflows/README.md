# Sơ đồ luồng xử lý BSS

Đối chiếu mã nguồn sau cập nhật phục hồi an toàn ngày 06/12/2026, phát triển từ commit `9bec23a`. Desktop hiện dùng WPF; Web3D là thiết bị mô phỏng. Các ngưỡng là cấu hình demo, chưa phải kết quả kiểm định pin thật.

HTTP tiếp nhận yêu cầu không đồng nghĩa thiết bị đã thực hiện. Luồng điều khiển phải chờ sự kiện MQTT/ACK hợp lệ; SQL là nơi lưu trạng thái nghiệp vụ bền vững.

QR/RFID hiện cấp phiên Kiosk từ mã tĩnh đã đăng ký trong bản demo; chưa có chống sao chép thẻ. Ví có cả nhánh payment chờ Admin và nhánh tự nạp demo; không tích hợp ngân hàng. Ngưỡng nhiệt yêu cầu Admin hiện là đợt 3, còn khóa vĩnh viễn xảy ra ngay khi có khói/thoát nhiệt hoặc khi tổng lịch sử từ 7 đợt, không được xóa bởi reset Admin.

## Tổng quan vận hành

Nguồn Mermaid: [01-tong-quan.mmd](01-tong-quan.mmd).

```mermaid
flowchart TB
 A["Admin tạo tài khoản khách<br/>Ví bằng 0, chưa có pin"] --> B{"Pin kho hợp lệ<br/>và khách chưa giữ pin?"}
 B -- Không --> C["Từ chối bàn giao<br/>Đối soát tài sản"]
 B -- Có --> D["Bàn giao pin đầu tiên<br/>Ghi người thực hiện và lịch sử"]
 D --> E["Khách đăng nhập WPF bằng mật khẩu<br/>hoặc Kiosk bằng QR/RFID mô phỏng"]
 E --> F["Xem hồ sơ, ví và pin đang giữ"]
 F --> G["Nạp ví demo"]
 G --> H["Chọn trạm và yêu cầu đổi pin"]
 H --> I["Backend giữ chỗ và điều phối<br/>SQL lưu ví, tài sản, phiên và lệnh"]
 I --> J["Web3D mô phỏng cửa và cắm/rút pin"]
 J --> K["MQTT gửi telemetry, sự kiện và ACK"]
 K --> I
 I --> L["WPF / Kiosk đọc kết quả qua API"]
 K --> M["Giám sát an toàn nhiệt"]
 M --> N["Tự làm mát hoặc ngắt khẩn"]
 N --> O["Admin / kỹ thuật viên<br/>bảo trì và đối soát"]
 O --> I
```

## Đổi pin và phục hồi gián đoạn

Nguồn Mermaid: [02-doi-pin.mmd](02-doi-pin.mmd).

```mermaid
flowchart TB
 A["Khách đã đăng nhập<br/>Chọn trạm, gửi mã chống lặp"] --> B{"Yêu cầu đã tồn tại?"}
 B -- Có --> C["Trả lại cùng phiên"]
 B -- Không --> D{"Trạm online, hoạt động<br/>Khách có pin đúng loại, đủ ví<br/>Có ngăn trống và pin cấp đạt BMS?"}
 D -- Không --> E["Từ chối, hiển thị lý do"]
 D -- Có --> F["Giao dịch SQL: chốt phí, giữ tiền<br/>Giữ hai ngăn và hai pin"]
 F --> G["AwaitingOldBattery<br/>Gửi UNLOCK_SLOT, chờ thiết bị"]
 G --> H{"Trả pin hay hủy / hết hạn?"}
 H -- "Hủy / hết hạn trước nhận pin" --> I["ClosingCancelled / ClosingExpired<br/>Hold về 0, gửi CLOSE_SLOT"]
 I --> J{"ACK xác nhận ngăn trống<br/>và cửa đóng?"}
 J -- Có --> K["Cancelled / Expired<br/>Giải phóng tài nguyên"]
 J -- "Thiếu ACK" --> I
 J -- "Có tài sản trong ngăn" --> R
 H -- "Cắm pin, đóng cửa" --> L["MQTT OLD_INSERTED<br/>Kiểm tra lease, phiên và snapshot"]
 L --> M{"Đúng pin, BMS và tài nguyên hợp lệ?"}
 M -- Không --> R["NeedsAssistance<br/>Giữ phiên và tài sản để đối soát"]
 M -- Có --> N["SQL nhận pin cũ, thu phí đúng một lần<br/>Ghi lịch sử DangXuLy, pin mới DangCap<br/>Xếp EJECT_BATTERY"]
 N --> O["Dispensing<br/>Chờ ACK cấp pin"]
 O --> P["Khách rút pin mới và đóng cửa<br/>MQTT NEW_TAKEN hợp lệ"]
 P --> Q["Completed<br/>Gán pin mới cho khách, hoàn tất lịch sử<br/>Giải phóng giữ chỗ"]
 N -. "Mất kết nối / lỗi sau nhận pin" .-> R
 O -. "Chưa rõ kết quả lệnh" .-> R
 R --> S{"Đã thu phí?"}
 S -- Có --> T["Nhân viên đối soát lệnh hiện có<br/>QUERY_STATUS / resume<br/>Không thu lại phí hoặc cấp lặp"]
 T --> O
 S -- Không --> U["Nhân viên yêu cầu RETURN_OLD_BATTERY<br/>Chờ lấy pin cũ, đóng cửa và OLD_RETURNED"]
 U --> V["Cancelled<br/>Trả quyền giữ pin cũ, không thu phí"]
```

## Ví demo và tự động thu phí

Nguồn Mermaid: [03-vi-thanh-toan.mmd](03-vi-thanh-toan.mmd).

```mermaid
flowchart TB
 A["Khách chọn số tiền nạp<br/>WPF gửi requestId"] --> B{"Đường nạp demo"}
 B -- "Tạo yêu cầu payments" --> C["Backend tạo Pending<br/>Ví chưa tăng"]
 C --> D["Admin mở cổng thanh toán giả lập"]
 D --> E{"Kết quả"}
 E -- Succeeded --> F["Giao dịch SQL<br/>Cộng ví, ghi lịch sử, chốt Succeeded"]
 E -- "Failed / Cancelled" --> G["Chốt kết quả<br/>Không cộng ví"]
 B -- "Tự nạp wallet/topup" --> H["Chỉ khách có hồ sơ hợp lệ<br/>Tạo yêu cầu rồi tự chốt Succeeded"]
 H --> F
 F --> I["Gửi lại cùng mã và kết quả<br/>Trả kết quả cũ, không cộng lặp"]
 G --> J["Không cho đổi trạng thái cuối"]
 I --> K["Tổng số dư và số dư khả dụng<br/>Khả dụng = tổng số dư - tiền giữ chỗ"]
 K --> L["Khởi tạo đổi pin: giữ phí<br/>Chưa trừ tổng số dư"]
 L --> M{"Đã nhận pin cũ<br/>và kiểm tra hợp lệ?"}
 M -- Có --> N["Tự động thu phí một lần trong SQL<br/>Giảm số dư, Hold về 0, ghi giao dịch"]
 M -- "Hủy trước nhận pin" --> O["Hold về 0<br/>Chờ ACK đóng ngăn để nhả tài nguyên"]
 N --> P["Cấp pin qua lệnh MQTT<br/>Chờ xác nhận vật lý để hoàn tất"]
```

## An toàn nhiệt theo commit 99c3500

Nguồn Mermaid: [04-an-toan-nhiet.mmd](04-an-toan-nhiet.mmd).

```mermaid
flowchart TB
 A["Web3D tính SoC, nhiệt, dòng theo thời gian<br/>Bảo vệ tại chỗ không phụ thuộc backend"] --> B{"Có khói hoặc<br/>thoát nhiệt mất kiểm soát?"}
 B -- Có --> C["Khóa và ngắt toàn tủ tại chỗ<br/>MQTT báo động khẩn, giữ cờ khẩn"]
 C --> D["Backend dừng trạm, khóa toàn trạm<br/>Xếp CUT_OFF, cảnh báo khẩn<br/>Giữ phiên để đối soát"]
 B -- Không --> E{"Nhiệt độ"}
 E -- "Dưới 45°C" --> F["Vận hành theo điều kiện sạc<br/>Nếu đã giữ phòng ngừa: chờ dưới 40°C"]
 E -- "45 đến dưới 55°C" --> G["Dòng sạc 0A, tự làm mát<br/>Giữ phòng ngừa đến dưới 40°C"]
 E -- "Từ 55°C" --> H["Khóa ngăn, ngắt sạc, bật làm mát<br/>Cấm cắm/rút/mở cửa"]
 H --> I["Backend ghi đợt mới theo mã pin<br/>Bản tin lặp trong cùng đợt không tăng bộ đếm"]
 I --> J["Mỗi lần còn nóng hoặc tái nóng<br/>Gia hạn ít nhất 5 phút từ lần nóng gần nhất"]
 D --> X["Giả lập đã xử lý nguồn sự cố<br/>Chỉ dừng tự sinh nhiệt / khói<br/>Giữ nhiệt, khóa, hạn cách ly và bắt buộc thu hồi"]
 X --> J
 J --> K{"Đã hết hạn cách ly<br/>và dưới 35°C ổn định 10 giây<br/>đúng pin, cửa đóng, thiết bị online?"}
 K -- Không --> J
 K -- Có --> L{"Từng có khói / thoát nhiệt<br/>hoặc tổng lịch sử từ 7 đợt?"}
 L -- Có --> M["Không cho reset<br/>Thay pin kho bằng REPLACE_BATTERY<br/>Pin cũ chuyển Quarantine"]
 L -- Không --> N{"Đợt từ 3 trở lên<br/>hoặc báo động khẩn?"}
 N -- Không --> O["Backend tự xếp AUTO_RESET_ALARM"]
 N -- Có --> P["Admin nhập Nguyên nhân, Thao tác, Kết quả<br/>Chỉ RESET_ALARM cho quá nhiệt thường"]
 O --> Q["Chờ ACK đúng lệnh và đợt<br/>Kiểm tra lại snapshot an toàn"]
 P --> Q
 M --> Q
 Q --> R{"Xác nhận hợp lệ?"}
 R -- Không --> S["Giữ khóa, tiếp tục chờ / đối soát"]
 S --> K
 R -- Có --> T["Đóng đợt / hoàn tất phiếu<br/>Giữ tổng lịch sử nhiệt"]
 T --> U{"Trạm đang TamDung?"}
 U -- Không --> A
 U -- Có --> V["Vẫn khóa toàn trạm<br/>Xử lý hết cảnh báo, phiếu<br/>Admin có biên bản sau khẩn<br/>RESTORE_STATION và chờ ACK"]
```

## Bảo trì và thay pin có đối soát

Nguồn Mermaid: [05-bao-tri-thay-pin.mmd](05-bao-tri-thay-pin.mmd).

```mermaid
flowchart TB
 A["Admin / kỹ thuật viên mở sự cố<br/>Xem trạm, ngăn, pin và số đo mới nhất"] --> B{"Reset nhiệt hay thay pin?"}
 B -- "RESET_ALARM" --> C{"Pin khóa vĩnh viễn?"}
 C -- Có --> D["Từ chối reset<br/>Bắt buộc thay thu hồi"]
 C -- Không --> E["Đợt 1–2 chờ tự phục hồi<br/>Đợt từ 3 / khẩn: Admin có biên bản"]
 E --> F["Kiểm tra thời hạn cách ly<br/>Dưới 35°C ổn định 10 giây"]
 B -- "REPLACE_BATTERY" --> G["Chọn pin đã đăng ký trong kho<br/>Đúng loại, BMS đạt, nhiệt dưới 35°C"]
 D --> G
 G --> H["Kiểm tra ngăn và pin không vướng phiên<br/>Nếu còn cách ly: chỉ cho nhánh khóa vĩnh viễn<br/>và đã đủ thời gian, nhiệt ổn định"]
 H --> I["SQL tạo phiếu chống lặp<br/>Giữ ngăn và pin thay thế"]
 F --> I
 I --> J["Xếp lệnh MQTT<br/>API trả phiếu và commandId"]
 J --> K["Web3D thực hiện reset<br/>hoặc chờ thao tác thay pin mô phỏng"]
 K --> L{"ACK đúng lệnh<br/>và trạng thái vật lý an toàn?"}
 L -- "Thiếu / chưa rõ" --> M["Giữ phiếu và tài nguyên<br/>Tra cứu, đối soát lệnh"]
 M --> L
 L -- "Thất bại rõ ràng" --> N["Ghi lỗi<br/>Kiểm tra điều kiện trước retry"]
 N --> J
 L -- Có --> O{"Lệnh thay pin?"}
 O -- Có --> P["SQL chuyển pin cũ sang Quarantine<br/>Pin kho vào Cabinet<br/>Giữ SoH theo tài sản đã đăng ký"]
 O -- Không --> Q["Đóng đợt nhiệt theo quyền và ACK"]
 P --> R["Phiếu Completed<br/>Ghi người xử lý, lệnh, kết quả<br/>Giải phóng giữ chỗ bảo trì"]
 Q --> R
```

## Mã nguồn đối chiếu

- `src/BatterySwapping.Core/BssEngine.cs`: phiên, giữ chỗ, sự kiện, lệnh và đối soát.
- `src/BatterySwapping.Core/BusinessOperations.cs`: hồ sơ, bàn giao, payment và ví.
- `src/BatterySwapping.Core/CooldownOperations.cs`: đếm đợt, gia hạn, ổn định và ngắt khẩn.
- `src/BatterySwapping.Core/MaintenanceOperations.cs`: phiếu, biên bản, thay pin và ACK.
- `src/BatterySwapping.Web3D/js/bmsModel.js`: bảo vệ cục bộ và mô hình sạc/nhiệt.
- `src/BatterySwapping.Web3D/js/simulatorController.js`: thao tác thiết bị và thực thi lệnh.

Các sơ đồ mô tả đường xử lý hiện tại; không thay thế bằng chứng chạy toàn bộ chuỗi trên giao diện. Lệnh chưa có ACK sau 10 giây chuyển Unconfirmed để tra cứu, không coi là đã thất bại hoặc tự cấp pin lại.
