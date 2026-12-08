using System.Text.Json;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Threading;
using BatterySwapping.App.Models;
using BatterySwapping.App.Services;
using BatterySwapping.Contracts;
namespace BatterySwapping.App.Views.Kiosk;
public partial class CustomerDashboardView:UserControl
{
    public event Action? StartSwap;
    readonly DispatcherTimer timer=new(){Interval=TimeSpan.FromSeconds(5)};bool loading,paying;string? requestKey;decimal? requestAmount;
    public CustomerDashboardView(){InitializeComponent();Loaded+=async(_,_)=>{await Reload();if(IsLoaded)timer.Start();};Unloaded+=(_,_)=>timer.Stop();timer.Tick+=async(_,_)=>await Reload();}
    async Task Reload(){if(loading)return;loading=true;try{
        var w=await BssApi.Client.Get<JsonElement>("wallet");string Field(string n)=>w.TryGetProperty(n,out var v)&&v.ValueKind!=JsonValueKind.Null?v.ToString():"Chưa có";
        decimal total=w.GetProperty("SoDuVi").GetDecimal(),held=w.GetProperty("ReservedBalance").GetDecimal();
        profile.Text=$"Họ tên: {Field("HoTen")}\nĐiện thoại: {Field("SoDienThoai")}\nEmail: {Field("Email")}\nBiển số xe: {Field("BienSoXe")}\nPin đang mượn: {Field("MaPinDangMuon")}\nMã QR: {Field("MaQR")}\nMã RFID: {Field("MaTheRFID")}";
        balance.Text=$"{total:N0} đ";available.Text=$"Đang giữ chỗ: {held:N0} đ\nCó thể sử dụng: {total-held:N0} đ";
        swapHistory.ItemsSource=await BssApi.Client.Get<List<GiaoDichDoiPin>>("me/history/swaps");topupHistory.ItemsSource=await BssApi.Client.Get<List<PaymentRequest>>("payments");status.Text=$"Thông tin của riêng tài khoản đăng nhập • Cập nhật {DateTime.Now:HH:mm:ss}";
    }catch(Exception e){status.Text="Chưa tải được thông tin: "+e.Message;}finally{loading=false;}}
    void QuickAmount(object sender,RoutedEventArgs e){if(!paying&&sender is Button b)amount.Text=b.Tag?.ToString();}
    async void TopupClick(object sender,RoutedEventArgs e){if(paying)return;if(!decimal.TryParse(amount.Text,out var value)||value<=0||value>10000000||decimal.Truncate(value)!=value){status.Text="Nhập số tiền nguyên từ 1 đến 10.000.000 đ.";return;}
        if(MessageBox.Show($"Tạo yêu cầu nạp {value:N0} đ? Số dư chỉ tăng sau khi Admin xác nhận ở cổng thanh toán giả lập.","Xác nhận nạp ví demo",MessageBoxButton.YesNo,MessageBoxImage.Question)!=MessageBoxResult.Yes)return;
        if(requestAmount!=value){requestKey=null;requestAmount=value;}requestKey??=BssApi.RequestKey($"customer-payment:{value}");paying=true;topup.IsEnabled=false;amount.IsEnabled=false;
        try{var payment=await BssApi.Client.Post<PaymentRequest>("payments",new CreatePaymentRequest(value,requestKey));BssApi.CompleteRequest($"customer-payment:{value}");requestKey=null;await Reload();status.Text=$"Yêu cầu {payment.Id}: {payment.Status}. Chờ Admin xử lý tại cổng thanh toán giả lập; số dư chưa tăng nếu còn Pending.";}catch(Exception ex){status.Text="Lỗi nạp ví: "+ex.Message;}finally{paying=false;topup.IsEnabled=true;amount.IsEnabled=true;}}
    void SwapClick(object sender,RoutedEventArgs e)=>StartSwap?.Invoke();
}
