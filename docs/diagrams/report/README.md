# Sơ đồ Mermaid dùng trong báo cáo Word

18 sơ đồ tương ứng Hình 2.1–2.4 và 2.8–2.21. Nguồn `.mmd` là bản chỉnh sửa; `.svg` giữ hình vector và `.png` là bản render độ phân giải cao dùng trong Word. Ba sơ đồ use case 2.5–2.7 giữ ký pháp UML trong báo cáo gốc vì Mermaid không hỗ trợ use case UML trực tiếp.

Render bằng Mermaid 12.4.1 với cấu hình `theme.json`; `manifest.json` ánh xạ số hình với tên tệp, `render-manifest.json` ghi kích thước xuất. Font Arial, màu xanh cho xử lý, xanh lá cho dữ liệu/ghi chú và đỏ nhạt cho sự cố khẩn. Cần giữ nguyên tỉ lệ khi chèn hình.

Sơ đồ mô tả mã nguồn hiện tại, gồm đợt quá nhiệt thường thứ 3 cần Admin, QR/RFID demo và nhánh payment chờ kết quả giả lập. Đây không phải xác nhận phần cứng đã được kiểm định. ERD chỉ vẽ các FK thật; liên kết nghiệp vụ do Core kiểm tra được phân biệt trong Hình 2.20.

Chỉnh sửa tệp `.mmd`, render lại bằng cùng phiên bản Mermaid và cấu hình, sau đó cập nhật hình tương ứng trong Word. Không sửa ảnh rồi để nguồn Mermaid lệch nội dung.
