const DemoScenarios=(()=>{
 const scenarios={
  success:['Đổi pin thành công','Chuẩn bị khách đã được bàn giao pin, ví đủ phí; trạm online có ngăn trống và pin SoC ≥90%, SoH ≥80%, nhiệt ≤45°C. Mở Kiosk và làm theo từng bước.'],
  funds:['Thiếu tiền','Dùng tài khoản demo có ví khả dụng thấp hơn phí. Backend phải từ chối trước khi giữ tài nguyên. Cần Admin chuẩn bị tài khoản; công cụ này không sửa ví.'],
  bms:['Pin không đạt','Chọn ngăn để xem tiêu chí BMS. Chuẩn bị trạm demo không có pin cấp đạt chuẩn; backend phải nêu lý do từ chối. Không hạ BMS tài sản bằng bảng hướng dẫn.'],
  heat:['Quá nhiệt thường','Chọn pin đang ở tủ, dùng nút Quá nhiệt 65°C. Quan sát dòng 0A, khóa, làm mát và 5 phút thực từ lần nóng gần nhất. Dưới 35°C liên tục 10 giây và ACK mới phục hồi. Từ đợt 3 cần Admin.'],
  emergency:['Khói / Thoát nhiệt','Chọn pin rồi gây Thoát nhiệt & Khói. Quan sát ngắt toàn tủ. Dừng nguồn giả lập bằng nút riêng; chờ an toàn, thay thu hồi và khôi phục trạm trên WPF. Reset không xóa khóa thu hồi.'],
  offline:['Mất kết nối','Ngắt MQTT bằng nút thử kết nối. Thao tác đổi pin phải bị chặn; bảo vệ nhiệt cục bộ vẫn chạy. Bật kết nối lại, chờ snapshot mới và đối soát phiên/lệnh hiện có.']
 };
 return {scenarios,describe(key){return scenarios[key]||scenarios.success;}};
})();
if(typeof module!=='undefined')module.exports=DemoScenarios;
