# Sửa luồng BSS đang triển khai

**Mục tiêu:** thực hiện các luồng đã chốt trong kế hoạch nghiệp vụ, thay vì chỉ hạ mức khẳng định trong báo cáo.

**Thiết kế:** giữ .NET 8/WPF/SQL/MQTT/Web3D. Mọi nút nạp chỉ tạo Pending; Admin chốt tại cổng giả lập. QR/RFID nhận diện đúng hồ sơ đã đăng nhập bằng mật khẩu, Admin cấp/đổi/thu hồi có lịch sử. WPF mở Web3D bằng vé một lần, 60 giây, ràng buộc phiên đăng nhập, truyền qua fragment và xóa ngay khi đọc. Dùng chung truy vấn chọn pin cho thống kê và khởi tạo phiên. Giữ nguyên bảo vệ nhiệt hiện tại.

## Các bước và bằng chứng

- [x] Thêm kiểm thử HTTP thất bại cho nạp Pending, phân quyền, mã nhận diện và vé trình duyệt.
- [x] Sửa backend, Contracts và API client; migration tăng dần cho lịch sử cấp mã, không xóa dữ liệu.
- [x] Nối WPF/Web3D: tạo yêu cầu, cổng xử lý, quản lý mã và chuyển phiên. Lưu khóa yêu cầu có kết quả chưa rõ xuống đĩa; không xóa khóa bảo trì khi HTTP timeout.
- [x] Thống nhất pin khả dụng, phân biệt doanh thu đã thu/đã hoàn tất; hiển thị kết nối thực.
- [x] Bổ sung kiểm thử hết hạn/đối soát; chạy hồi quy API/MQTT/Core/WPF và thử tương tác nạp Pending/chốt tiền và cấp QR trên WPF bằng DB riêng. Chuỗi khẩn đầy đủ WPF còn nghiệm thu riêng.
- [x] Cập nhật tài liệu theo kết quả thực, ghi rõ giới hạn chưa kiểm chứng.

## Điều kiện biên

Vé dùng lại/hết hạn/đã logout phải bị từ chối; QR của người khác không đổi tài khoản; thu hồi mã cũ có hiệu lực ngay; nạp lặp không cộng trước khi Admin chốt; timeout không tạo lại yêu cầu mới; pin lỗi/giữ chỗ/offline không được tính là sẵn sàng cấp. Không tạo API HTTP cắm/rút pin hoặc tự hoàn tất phiên.

Kết quả và phạm vi kiểm chứng: [WORKFLOW-REPAIR-RESULTS](../../WORKFLOW-REPAIR-RESULTS.md). Không coi API/Core đạt là đã bấm mọi nhánh WPF.
