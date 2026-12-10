# Mô hình BMS mô phỏng

Cập nhật 10/12/2026. Phần tính vật lý nằm trong `src/BatterySwapping.Web3D/js/bmsModel.js`.
Backend khởi tạo snapshot reset bằng `SimulationCharging.cs` theo cùng đường điện áp và giới hạn dòng.

## Cấu hình đang dùng

Mô phỏng pack LFP **23S**, điện áp danh định 73,6 V, thuộc lớp pin được đặt tên “72 V” trong dữ liệu hiện hữu. Giới hạn sạc là **23 × 3,65 = 83,95 V**. Dung lượng thiết kế đọc từ pin đã đăng ký, mặc định 30 Ah.

Nguyên lý CC/CV và mức điện áp cell LFP tham khảo từ [Texas Instruments](https://www.ti.com/lit/an/sluaar1/sluaar1.pdf) và [datasheet EVE LF32](https://www.dnkpower.com/wp-content/uploads/2025/03/EVE-LF32-Prismatic-Battery-Datasheet.pdf). LF32 là cell 32 Ah. Dự án dùng cấu hình dung lượng riêng trong database, không đồng nhất bộ pin demo với một pack LF32 đã chế tạo.

| Tham số | Giá trị và nguồn gốc |
| --- | --- |
| Dòng tối đa | Nhỏ hơn hoặc bằng 15 A và 0,5C tính theo dung lượng thiết kế |
| Kết thúc CV | Dòng nhỏ hơn hoặc bằng 0,05C, chỉ khi đã ở vùng giới hạn điện áp |
| Hiệu suất nạp | 98%, giả định demo |
| Nội trở hiệu dụng pack | 0,08 / max(0,5; SoH/100) Ω, giả định demo gồm tổn hao hiệu dụng |
| Nhiệt độ môi trường | 28°C, giả định demo |
| Nhiệt dung | 9.000 J/K, giả định demo |
| Hệ số tản nhiệt | 2,5 W/K tự nhiên và 250 W/K khi làm mát, giả định demo |
| Thời gian bước tích phân | Tối đa 1 giây mô phỏng |

## Công thức

Khi mở hoặc tải lại Web3D, simulator đang giữ lease gọi `POST /api/v1/device/{station}/simulation/start`.
Backend tạo bộ thông số ban đầu mới cho pin đang nằm trong tủ rồi lưu SQL.
Hai pin đầu có SoC 90–99%, các pin còn lại 10–89%. SoH 85–100%, nhiệt độ 25–34°C,
số lần sạc demo 0–350. Dòng và điện áp tính từ cùng cấu hình CC/CV.
Mã pin, dung lượng thiết kế, vị trí, tài khoản, ví và lịch sử giao dịch được giữ nguyên.
Pin kho, pin khách giữ và pin đã thu hồi giữ dữ liệu hiện có. Nếu một pin bị ghi trùng vừa thuộc khách vừa ở tủ,
khởi tạo bỏ qua pin đó và giữ nguyên báo cáo bất nhất để đối soát.

Khởi tạo chỉ chạy khi trạm đang hoạt động, không có phiên, lệnh vật lý hoặc phiếu đang xử lý,
không có cảnh báo mở, ngăn khóa/cửa mở hay pin cần thu hồi.
Nếu chưa đủ điều kiện, Web3D tiếp tục trạng thái đang lưu. Lịch sử sự cố nhiệt vẫn được giữ.
Mã yêu cầu chống lặp đảm bảo mất phản hồi và thử lại không sinh thêm bộ số liệu khác.
Sau khởi tạo, sạc và nhiệt diễn tiến theo thời gian, WPF đọc số liệu qua API.

Điện áp nghỉ được nội suy từ bảng minh họa của một cell, nhân 23.

| SoC (%) | 0 | 5 | 10 | 20 | 50 | 80 | 90 | 95 | 98 | 99 | 100 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Điện áp (V/cell) | 2,50 | 3,10 | 3,20 | 3,25 | 3,30 | 3,35 | 3,40 | 3,45 | 3,52 | 3,58 | 3,65 |

Đây là đường cong giả định có vùng phẳng và vùng cuối tăng nhanh. Bảng chưa được đo hoặc hiệu chỉnh với pin thật.

```text
Q hiệu dụng = Q thiết kế × SoH/100
I tối đa = min(15 A; 0,5 × Q thiết kế)
I = clamp((83,95 − V nghỉ)/R hiệu dụng; 0; I tối đa)
V đầu cực = min(83,95; V nghỉ + I × R hiệu dụng)
ΔSoC = 1,5 × 0,98 × I × Δt/(3600 × Q hiệu dụng) × 100
```

Giai đoạn CC giữ dòng ở giới hạn. Giai đoạn CV giữ điện áp giới hạn và giảm dòng liên tục theo mô hình tương đương. Khi CV đạt ngưỡng dòng kết thúc, bộ đếm SoC được hiệu chỉnh thành 100% và ngắt dòng. Đây là quy ước báo đầy của mô phỏng. SoH giữ nguyên qua bước vật lý.

Nhiệt dùng nghiệm hàm mũ của mô hình nhiệt tập trung.

```text
P tổn hao = I²R
T cân bằng = T môi trường + P tổn hao/h
T mới = T cân bằng + (T cũ − T cân bằng) × exp(−h × Δt/C nhiệt)
```

Mỗi bước tính dòng, mức sạc và nhiệt rồi kiểm tra lại bảo vệ. Cửa mở, khóa, cách ly, quá nhiệt, nhiệt âm hoặc dung lượng hiệu dụng bằng 0 sẽ ngừng sạc. SoH 0% không được gán giả thành 50% dung lượng.

Tốc độ ×10/×60 chỉ nhân thời gian vật lý. Cách ly 5 phút và ổn định dưới 35°C trong 10 giây vẫn tính theo đồng hồ thực. Kịch bản khói/thoát nhiệt giữ nguồn tự sinh nhiệt 0,8°C/giây mô phỏng đến trần 130°C. Đây là kịch bản lỗi nhân tạo.

Hệ số 1,5 là tăng tốc mức sạc phục vụ demo. Điện áp và giới hạn dòng vẫn theo CC/CV.
Nhiệt và đồng hồ cách ly dùng tốc độ của chúng như trước. Bảng BMS ghi rõ tăng tốc sạc ×1,5.

## Kiểm thử

Chạy từ thư mục gốc dự án.

```powershell
node tests/BatterySwapping.Web3D.Tests/charging.test.js
node tests/BatterySwapping.Web3D.Tests/bms.test.js
node tests/BatterySwapping.Web3D.Tests/controller.test.js
node tests/BatterySwapping.Web3D.Tests/mqtt.test.js
```

Kiểm tra CC/CV, giới hạn điện áp, ngắt đầy, dung lượng theo SoH, bảo vệ, chế độ ×60 và bước dài so với nhiều bước 1 giây. Kiểm thử reset SQL nằm trong `SimulationRegression.cs` và dùng database thử riêng.

Mô hình này phục vụ trình diễn nghiệp vụ. Thời gian sạc và nhiệt độ chưa được kiểm chứng với pin thật. Mô hình chưa xét mất cân bằng từng cell, phân cực động, tiền sạc pin cạn sâu hoặc lão hóa theo chu kỳ.
