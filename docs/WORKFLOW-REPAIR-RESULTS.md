# Sửa các luồng triển khai sau đối chiếu báo cáo

Ngày 08/12/2026, ghi nhận thay đổi và kết quả kiểm thử của đợt sửa luồng nghiệp vụ. Đây là kết quả sửa phần mềm sau đợt phát hiện sai lệch trong `REPORT-IMPLEMENTATION-AUDIT.md`.

## Những phần đã sửa

| Vấn đề | Hành vi hiện tại |
|---|---|
| Nút nạp tự cộng tiền | Khách và hộp nạp Admin tạo Pending. `/wallet/topup` tương thích cũng chỉ tạo Pending. Admin chọn yêu cầu ở cổng giả lập rồi chốt Succeeded/Failed/Cancelled; chỉ thành công mới cộng ví và ghi sổ một lần. |
| QR/RFID cấp token từ mã tĩnh | Cả WPF/Web3D yêu cầu đăng nhập mật khẩu. API nhận diện cần Bearer, kiểm tra mã thuộc đúng hồ sơ; không đổi tài khoản hoặc cấp token từ mã. |
| Khách mới không có đường quản lý mã | Admin có tab Mã QR / RFID: cấp, đổi, thu hồi, lịch sử người thực hiện/thời gian. Mã cũ hết hiệu lực ngay. Khách/Admin có thể chọn và sao chép mã từ trường chỉ đọc; thẻ Web3D lấy dữ liệu hồ sơ hiện hành. |
| Mở Web3D phải đăng nhập lại | Nút WPF tạo vé một lần, hạn 60 giây, gắn phiên đăng nhập nguồn. Web3D đổi vé lấy phiên đúng tài khoản và xóa fragment. Vé dùng lại, hết hạn hoặc nguồn đã logout bị từ chối; bearer token không đưa lên URL. |
| Pin khả dụng khác pin thực sự cấp được | Start, đối soát cấp lại, thống kê và bộ lọc WPF dùng chung truy vấn. Loại ngăn lỗi, cửa mở/khóa, pin sai loại/không đủ BMS, đang thuộc khách, giữ chỗ, bảo trì, khóa nhiệt và thiết bị offline. |
| Hiển thị thành công/kết nối sai | Thanh WPF kiểm tra health SQL/MQTT định kỳ; lỗi báo cáo không trả các số 0 giả. Tách doanh thu hoàn tất và tiền đã thu đang chờ bàn giao; thẻ pin tại trạm lấy đúng phạm vi trạm. |
| Mất khóa chống lặp khi đóng app hoặc timeout | Lưu mã ngẫu nhiên và fingerprint của thao tác xuống đĩa, không lưu mật khẩu/token/nội dung yêu cầu. Giữ mã bảo trì khi POST chưa rõ kết quả hoặc phiếu thất bại; hướng mở lịch sử để đối soát/retry phiếu hiện có. |
| Đối soát phát lệnh trùng/kiểm tra BMS thiếu | Cấp lại lệnh Failed dùng đủ điều kiện BMS/vị trí/khóa, cho phép chính phiên giữ tài nguyên. Sent/Unconfirmed chỉ có một QUERY_STATUS đang chờ cho cùng lệnh. ACK cấp pin không tự hoàn tất phiên. |

Migration mới `15_IdentifierAudit.sql` chỉ tạo bảng lịch sử khi chưa có. Không xóa hay seed lại database vận hành. Các fixture xóa/tạo dữ liệu chỉ chạy trên database `BssArchitectureTests_*`.

## Bằng chứng chạy

- HTTP/MQTT/SQL: 58 assertion đạt, gồm đổi pin, restart, thu phí một lần, hết hạn giữ tài nguyên đến ACK đóng cửa, bảo trì và ngăn lỗi không được chọn cấp.
- Core: bộ nghiệp vụ/nhiệt/reset 179 assertion đạt; bổ sung kiểm tra đối soát Sent/Unconfirmed/Completed, SoH và cấp lại pin DangCap của chính phiên sau ACK thất bại, cùng kiểm tra khóa yêu cầu qua lần khởi tạo client mới.
- `scripts/Test-Business-Workflow.ps1`: 18 kiểm tra đạt cho Pending, quyền, cấp/đổi/thu hồi mã, nhận diện chủ hồ sơ và vé một lần/logout.
- Web3D: 7 tệp Node đạt; Chrome 9 kịch bản/điều kiện đạt, gồm chuyển phiên ở 1366×768, URL sạch, nhận diện QR hiện hành, restart, mất MQTT, quá nhiệt/đổi lease giữa chuyển động và khói hai tủ. Khói đo khoảng 40,6 FPS; không có lỗi JavaScript chưa xử lý. Chặn Internet trong browser kiểm thử, chưa đồng nghĩa tắt mạng toàn máy.
- WPF: 41 kiểm tra tải XAML/tài nguyên/menu đạt. Ngoài ra đã bấm giao diện thật: khách tạo yêu cầu 1.234 đ Pending; Admin chọn đúng yêu cầu và chốt thành công; SQL xác nhận ví tăng đúng 1.234 đ, một dòng sổ nạp. Đã bấm cấp QR mới cho hồ sơ thử và thấy lịch sử cấp mã trên UI.

Log cục bộ: `.runtime/report-audit/`, `.runtime/web3d-recovery/`. Không đưa cấu hình chứa mật khẩu hoặc token vào Git.

## Phần vẫn cần nghiệm thu riêng

Chưa tuyên bố mọi tổ hợp lỗi của 18 use case đã được bấm đầy đủ trên WPF. Chuỗi khẩn cấp năm phút thực → thu hồi/thay pin → khôi phục toàn trạm bằng mọi màn hình WPF vẫn cần một lượt nghiệm thu riêng; hồi quy API/Core/Chrome có phạm vi như trên. Ngưỡng và cơ chế nhiệt không đổi trong đợt sửa này.

Web3D vẫn phục vụ hai trạm/tủ đã cấu hình, chưa sinh mô hình cho trạm mới. Giao diện WPF báo rõ khi mở trạm chưa có mô hình. Các tệp Kiosk cũ không phải đường đổi pin hiện dùng; điều hướng khách dùng SwapWorkflowView. Chưa mở rộng CRUD toàn bộ tài khoản, xuất báo cáo, đầu đọc QR/RFID thật, BMS/khóa thật hoặc ngân hàng.

## Cách thử trên ứng dụng

1. Đăng nhập khách; vào Ví & Thông tin cá nhân, tạo yêu cầu nạp và xem Pending trong Yêu cầu nạp ví.
2. Admin vào Hồ sơ, kho & đối soát → Công cụ demo: thanh toán; chọn đúng mã Pending, chọn kết quả. Khách làm mới sẽ thấy kết quả và số dư.
3. Admin vào Mã QR / RFID, chọn khách và phương thức, cấp/đổi/thu hồi. Khách đã đăng nhập có thể đối chiếu mã ở WPF hoặc bấm Nhận diện QR / RFID của tôi trên Web3D.
4. Khách tạo/chọn phiên ở WPF rồi bấm Mở tủ Web3D. Tab nhận đúng tài khoản; thao tác cắm/rút và ACK tiếp tục qua MQTT. Sau restart backend phải đăng nhập lại vì phiên tài khoản nằm trong RAM; phiên đổi pin/tài sản vẫn ở SQL.

## Bổ sung luồng phục hồi trên web

Sau phản hồi trạm bảo trì không thao tác được, đã bổ sung khu Vận hành và khôi phục trạm trên Web3D: đăng nhập nhân viên riêng, tạo/reset/retry phiếu, chọn pin kho, đóng cảnh báo và khôi phục có ACK. Admin có thao tác đăng ký tài sản kho mô phỏng riêng; kỹ thuật viên không được đăng ký. Banner trạm dừng vẫn cho chuyển sang xem/xử lý BMS.

Sửa lỗi ACK thay pin tại trạm TamDung: simulator phải giữ khóa toàn trạm theo PreserveStationLock, thay vì gửi snapshot ngăn mở khóa làm backend từ chối phiếu. Kiểm thử Node tái hiện lỗi trước sửa rồi đạt sau sửa.

Đã chạy Chrome trên BssArchitectureTests_Web3DRecovery: trạm dừng → đăng nhập vận hành trên web → xử lý cảnh báo và làm mát → khôi phục; sau đó gây khói, dừng nguồn giả lập, tải lại trang, quan sát cách ly **315,5 giây thực**, thay pin kho, phiếu Completed, đóng cảnh báo và khôi phục trạm. Không rút ngắn deadline, không thay dữ liệu vận hành; không có lỗi JavaScript chưa xử lý. Kiểm thử UI riêng xác nhận Admin đăng ký pin kho và kỹ thuật viên không thấy chức năng đó. Log tại `.runtime/report-audit/station-recovery-final.log`, `.runtime/report-audit/recovery-stock.log`; kết quả ở `.runtime/web3d-recovery/station-recovery-result.json`.

DB vận hành được kiểm tra chỉ đọc: PIN-003 có khóa thu hồi do khói dù đã 28°C; không được reset để dùng lại. Chưa có pin kho rảnh nên cần Admin đăng ký/chuẩn bị tài sản thay thế. Dữ liệu này được giữ nguyên để xử lý có đối soát qua giao diện.

Web3D demo đã bỏ ba ô biên bản bắt buộc: chỉ còn ghi chú tùy chọn. Nhật ký yêu cầu tự ghi rõ đang chờ kiểm tra/ACK, không khẳng định đã kiểm định thực tế. Chrome xác nhận nút khôi phục gửi được khi không nhập chữ, yêu cầu thay pin trả 202 với ghi chú trống; kiểm tra an toàn backend vẫn áp dụng. Log: .runtime/report-audit/recovery-optional-note.log.
