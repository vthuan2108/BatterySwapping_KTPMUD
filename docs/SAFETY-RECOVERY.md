# An toàn nhiệt và phục hồi mô phỏng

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


## Kết quả kiểm chứng ngày 06/12/2026

- Bộ API/MQTT dùng SQL và broker cục bộ riêng: `RESULT 54 PASSED`.
- Bộ Core trên database thử: 179 dòng xác nhận PASS, gồm giữ khóa thu hồi sau thay pin và reset kịch bản, không gia hạn do cờ khẩn được giữ riêng và không tạo lệnh ngắt lặp sau ACK an toàn. Đây là số xác nhận, không phải 179 kịch bản độc lập.
- Ba tệp kiểm thử JavaScript đạt; WPF được build và kiểm tra tải biểu mẫu biên bản mới.
- Đã thao tác Web3D: gây khói ở PIN-002, khóa vĩnh viễn ngay đợt đầu; dừng nguồn sự cố giả lập, nhiệt giảm từ 78,8°C xuống 68,6°C và vẫn giữ khóa.
- Chưa nghiệm thu toàn chu kỳ năm phút thực, thay pin/khôi phục toàn trạm qua UI và demo ngắt Internet.

## Giới hạn

Chưa có cảm biến hoặc thiết bị chữa cháy thật. Các kiểm thử thời gian dùng đồng hồ giả hoặc deadline trong database thử; không suy ra đã quan sát chu kỳ năm phút thực trên giao diện. Quyền simulator dựa vào loopback, broker và lease của bản demo.
