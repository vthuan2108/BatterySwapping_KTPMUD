using System.Text.Json;
using BatterySwapping.App.Models;
using BatterySwapping.Client;
using BatterySwapping.Contracts;

namespace BatterySwapping.App.Services;

public static class BssApi
{
    public static event Action<string>? ConnectionError;
    public static void ReportError(Exception e)=>ConnectionError?.Invoke(e.Message);
    public static ApiClient Client {get;private set;}=new();
    public static string Url {get;private set;}="http://127.0.0.1:5080";
    public static void Configure(string url){if(url.TrimEnd('/')==Url)return;var uri=new Uri(url);if(!uri.IsLoopback)throw new InvalidOperationException("Chỉ sử dụng backend cục bộ.");Client.Dispose();Client=new ApiClient(url);Url=url.TrimEnd('/');}
    public static object Body(object value)=>value.GetType().GetProperties().Where(p=>p.CanRead&&(p.PropertyType.IsValueType||p.PropertyType==typeof(string))).ToDictionary(p=>p.Name,p=>p.GetValue(value));
    public static async Task Command(string station,string command,int? slot=null,string? battery=null,string? inspectionReport=null)
    {
        var c=await Client.Post<DeviceCommand>($"stations/{station}/commands",new CommandRequest(command,slot,battery,inspectionReport));
        var until=DateTime.UtcNow.AddSeconds(12);
        while(DateTime.UtcNow<until){await Task.Delay(300);c=await Client.Get<DeviceCommand>($"commands/{c.CommandId}");if(c.Status=="Completed")return;if(c.Status is "Failed" or "Cancelled" or "Unconfirmed")throw new InvalidOperationException($"Lệnh {c.CommandId}: {c.Status}. Cần kiểm tra trạng thái thiết bị.");}
        throw new InvalidOperationException($"Chưa nhận xác nhận thiết bị cho lệnh {c.CommandId}. Không gửi lại thao tác tự động.");
    }
    public static async Task<string?> GetThermalResetBlockReason(string station, int slot)
    {
        var cooldowns = await Client.Get<List<SlotCooldown>>($"stations/{station}/cooldowns");
        var active = cooldowns.Find(c => c.SlotNumber == slot && c.ClearedAt == null);

        string? batteryId = active?.BatteryId;
        if (string.IsNullOrWhiteSpace(batteryId))
        {
            try
            {
                var slots = await Client.Get<List<NganTu>>($"stations/{station}/slots");
                batteryId = slots.Find(s => s.SoThuTu == slot)?.MaPinHienTai;
            }
            catch
            {
            }
        }

        if (!string.IsNullOrWhiteSpace(batteryId))
        {
            try
            {
                var thermalStates = await Client.Get<List<BatteryThermalState>>("batteries/thermal-states");
                var state = thermalStates.Find(s => string.Equals(s.BatteryId, batteryId, StringComparison.OrdinalIgnoreCase));
                if (state != null && (state.PermanentLock || state.TotalIncidents >= 7))
                {
                    return $"Pin {batteryId} tại ngăn #{slot} đã khóa vĩnh viễn. Hãy thu hồi để trống ngăn hoặc thay bằng pin kho.";
                }
            }
            catch
            {
            }
        }

        if (active == null) return null;
        if (!active.RequiresAdmin && active.IncidentCount < 3 && !active.EmergencyCutoff)
            return $"Ngăn #{slot} quá nhiệt lần {active.IncidentCount}: tự động làm mát và giữ khóa tối thiểu 5 phút thực. Khi dưới 35°C, hệ thống và thiết bị tự động khôi phục; không cần Admin hoặc kỹ thuật viên xác nhận reset.";
        if (AuthService.CurrentUser?.VaiTro != "Admin")
            return $"Ngăn #{slot} quá nhiệt lần {active.IncidentCount}: chỉ Admin được xác nhận reset sau tối thiểu 5 phút thực và nhiệt độ dưới 35°C ổn định 10 giây. Kỹ thuật viên không được mở khóa.";
        return null;
    }
    static readonly Dictionary<string,string> MaintenanceKeys=new();
    public static async Task Maintenance(string station,int slot,string action,string? battery,string note,string? inspectionReport=null)
    {
        if (action == "RESET_ALARM")
        {
            var reason = await GetThermalResetBlockReason(station, slot);
            if (reason != null) throw new InvalidOperationException(reason);
        }
        string operation=$"{AuthService.CurrentUser?.MaTK}:{station}:{slot}:{action}:{battery}:{note}:{inspectionReport}";
        if(!MaintenanceKeys.TryGetValue(operation,out var key))MaintenanceKeys[operation]=key=Guid.NewGuid().ToString();
        MaintenanceOrder order;
        try
        {
            order=await Client.Post<MaintenanceOrder>("maintenance",new MaintenanceOrderRequest(station,slot,action,battery,note,key,inspectionReport));
        }
        catch
        {
            MaintenanceKeys.Remove(operation);
            throw;
        }
        await WaitForMaintenance(order, () => MaintenanceKeys.Remove(operation));
    }

    public static async Task RecallBattery(string station, int slot, string pin, string note)
    {
        var previous = (await Client.Get<List<MaintenanceOrder>>("maintenance")).FirstOrDefault(order =>
            order.StationId == station && order.SlotNumber == slot && order.OldBatteryId == pin &&
            order.Action == "RECALL_BATTERY" && order.Status is "Pending" or "Failed");
        if (previous == null)
        {
            await Maintenance(station, slot, "RECALL_BATTERY", null, note);
            return;
        }

        var order = previous.Status == "Failed"
            ? await Client.Post<MaintenanceOrder>($"maintenance/{previous.Id}/retry", new {})
            : previous;
        await WaitForMaintenance(order);
    }

    static async Task WaitForMaintenance(MaintenanceOrder order, Action? onTerminal = null)
    {
        string status = order.Status;
        var until = DateTime.UtcNow.AddSeconds(12);
        while (true)
        {
            if (status is "Completed" or "Failed" or "Cancelled")
            {
                onTerminal?.Invoke();
                if (status == "Completed") return;
                throw new InvalidOperationException($"Phiếu {order.Id}: {status}. Kiểm tra simulator.");
            }
            if (DateTime.UtcNow >= until) break;
            await Task.Delay(400);
            var command = await Client.Get<DeviceCommand>($"commands/{order.CommandId}");
            status = command.Status;
        }
        throw new InvalidOperationException($"Phiếu {order.Id} đang chờ bộ mô phỏng xác nhận. Kiểm tra lại trạng thái trong lịch sử bảo trì.");
    }
    public static void Error(Exception e)=>System.Windows.MessageBox.Show(e.Message,"Không thể hoàn thành thao tác",System.Windows.MessageBoxButton.OK,System.Windows.MessageBoxImage.Warning);
}
public record Operation(bool Success,string Error="");
public class AuthService
{
    public static TaiKhoan? CurrentUser {get;private set;}
    public async Task<Operation> Login(string username,string password){try{await BssApi.Client.Login(username,password);var u=BssApi.Client.User!;CurrentUser=new TaiKhoan{MaTK=u.Id,TenDangNhap=u.Username,HoTen=u.Name,VaiTro=u.Role};return new(true);}catch(Exception e){CurrentUser=null;return new(false,e.Message);}}
    public async Task<Operation> KioskLogin(string identifier){try{await BssApi.Client.KioskLogin(identifier);var u=BssApi.Client.User!;CurrentUser=new TaiKhoan{MaTK=u.Id,TenDangNhap=u.Username,HoTen=u.Name,VaiTro=u.Role};return new(true);}catch(Exception e){return new(false,e.Message);}}
    public async Task Logout(){try{await BssApi.Client.Post<JsonElement>("auth/logout",new{});}catch{}CurrentUser=null;}
}
public class StationService
{
    public Task<List<TramPin>> GetAllStations()=>BssApi.Client.Get<List<TramPin>>("stations");
    public Task<List<NganTu>> GetCabinetSlots(string station)=>BssApi.Client.Get<List<NganTu>>($"stations/{station}/slots");
    public async Task<Operation> AddStation(TramPin station){try{await BssApi.Client.Post<TramPin>("stations",BssApi.Body(station));return new(true);}catch(Exception e){return new(false,e.Message);}}
    public Task SetDoorState(string station,int number,bool open)=>BssApi.Command(station,open?"UNLOCK_SLOT":"CLOSE_SLOT",number);
    public async Task SetMaintenanceLock(string station,int number,bool locked,string? inspectionReport=null)
    {
        if(locked){await BssApi.Command(station,"LOCK_SLOT",number);return;}
        var cooldowns=await BssApi.Client.Get<List<SlotCooldown>>($"stations/{station}/cooldowns");
        if(cooldowns.Any(c=>c.SlotNumber==number&&c.ClearedAt==null))
        {
            await BssApi.Maintenance(station,number,"RESET_ALARM",null,inspectionReport?.Trim() ?? string.Empty);
        }
        else
            await BssApi.Command(station,"UNLOCK_MAINTENANCE",number);
    }
}
public class SystemSummaryStats {public decimal TongDoanhThu{get;set;}public decimal DoanhThuHomNay{get;set;}public int TongLuotDoiPin{get;set;}public int TongSoPin{get;set;}public int SoPinKhaDung{get;set;}public int SoCanhBaoChuaXuLy{get;set;}}
public class ReportService
{
    public Task<SystemSummaryStats> GetSummaryStats()=>BssApi.Client.Get<SystemSummaryStats>("reports/summary");
    public Task<List<KhachHang>> GetAllCustomers()=>BssApi.Client.Get<List<KhachHang>>("customers");
    public Task<List<GiaoDichDoiPin>> GetSwapHistory()=>BssApi.Client.Get<List<GiaoDichDoiPin>>("history/swaps");
    public Task<List<GiaoDichVi>> GetTopUpHistory()=>BssApi.Client.Get<List<GiaoDichVi>>("history/topups");
    static string NormalizePaymentMethod(string? method)
    {
        if(string.IsNullOrWhiteSpace(method))return "ChuyenKhoan";
        var m=method.Trim();
        if(m is "ChuyenKhoan" or "TienMat" or "TheNganHang" or "CongGiaLap")return m;
        if(m.Contains("Tiền mặt",StringComparison.OrdinalIgnoreCase))return "TienMat";
        if(m.Contains("Thẻ",StringComparison.OrdinalIgnoreCase))return "TheNganHang";
        if(m.Contains("Chuyển khoản",StringComparison.OrdinalIgnoreCase))return "ChuyenKhoan";
        return m;
    }
    public async Task<Operation> TopUpWallet(int id,decimal amount,string method,string? requestId=null){try{var normalizedMethod=NormalizePaymentMethod(method);var p=await BssApi.Client.Post<PaymentRequest>("payments",new CreatePaymentRequest(amount,requestId??Guid.NewGuid().ToString(),id,normalizedMethod));if(AuthService.CurrentUser?.VaiTro=="Admin"&&p.Status=="Pending"){await BssApi.Client.Post<PaymentRequest>($"payments/{p.Id}/result",new PaymentResultRequest("Succeeded"));}return new(true);}catch(Exception e){return new(false,e.Message);}}
}
public class BatteryInspectionResult {public bool IsOverheated{get;set;}public bool IsDegraded{get;set;}public string HealthStatusDescription{get;set;}="";public string RecommendedAction{get;set;}="";}
public class BatteryService
{
    public Task<List<Pin>> GetAllBatteries()=>BssApi.Client.Get<List<Pin>>("batteries");
    public async Task<List<BatteryThermalState>> GetThermalStatesSafe()
    {
        try
        {
            return await BssApi.Client.Get<List<BatteryThermalState>>("batteries/thermal-states");
        }
        catch
        {
            return new List<BatteryThermalState>();
        }
    }
    public async Task<BatteryThermalState?> GetThermalStateSafe(string batteryId)
    {
        if (string.IsNullOrWhiteSpace(batteryId)) return null;
        var states = await GetThermalStatesSafe();
        return states.Find(s => string.Equals(s.BatteryId, batteryId, StringComparison.OrdinalIgnoreCase));
    }
    public async Task<BatteryInspectionResult?> InspectBattery(string id){var p=(await GetAllBatteries()).Find(p=>p.MaPin==id);return p==null?null:new(){IsOverheated=p.NhietDo>=55||p.TrangThai=="LoiQuaNhiet",IsDegraded=p.SoH<80,HealthStatusDescription=$"SoC {p.SoC:F1}% • SoH {p.SoH:F1}% • {p.NhietDo:F1}°C",RecommendedAction=p.NhietDo>=55?"Giữ khóa tối thiểu 5 phút thực và làm mát dưới 35°C. Hai lần đầu tự khôi phục; từ lần 3 cần Admin xác nhận.":p.SoH<80?"Thu hồi và thay pin mới.":"Theo dõi thông số BMS."};}
    public async Task<Operation> AddBattery(Pin pin){try{await BssApi.Client.Post<Pin>("batteries",BssApi.Body(pin));return new(true);}catch(Exception e){return new(false,e.Message);}}
    public async Task<Operation> MaintainBattery(string station,int slot,string pin,string technician,string note,string? inspectionReport=null){try{await BssApi.Maintenance(station,slot,"RESET_ALARM",null,note,inspectionReport);return new(true);}catch(Exception e){return new(false,e.Message);}}
    public async Task<Operation> ReplaceBattery(string station,int slot,string oldPin,string newPin,string technician,string note){try{await BssApi.Maintenance(station,slot,"REPLACE_BATTERY",newPin,note);return new(true);}catch(Exception e){return new(false,e.Message);}}
}
public class SafetyMonitorService
{
    readonly System.Windows.Threading.DispatcherTimer timer=new(){Interval=TimeSpan.FromSeconds(2)};readonly HashSet<int> seen=new();bool reading;
    public event Action<CanhBaoIoT>? OnEmergencyAlertTriggered;
    public const decimal CRITICAL_TEMPERATURE=55;
    public void StartMonitoring(int interval=2000){timer.Tick+=Poll;timer.Start();}
    public void StopMonitoring(){timer.Stop();timer.Tick-=Poll;}
    async void Poll(object? s,EventArgs e){if(reading)return;reading=true;try{foreach(var alert in await GetAlerts(true))if(seen.Add(alert.MaCB))OnEmergencyAlertTriggered?.Invoke(alert);}catch{}finally{reading=false;}}
    public async Task<List<CanhBaoIoT>> GetAlerts(bool unresolved=false){var all=await BssApi.Client.Get<List<CanhBaoIoT>>("alerts");return unresolved?all.FindAll(a=>!a.DaXuLy):all;}
    public Task EmergencyCutoffStation(string station)=>BssApi.Command(station,"CUT_OFF");
    public async Task<bool> ResolveAlert(int id,string technician,string note,bool moKhoaNganTu=true)
    {
        var a=(await GetAlerts()).Find(a=>a.MaCB==id);
        if(a==null)return false;
        if(a.MaNgan.HasValue)
        {
            var cooldowns=await BssApi.Client.Get<List<SlotCooldown>>($"stations/{a.MaTram}/cooldowns");
            if(cooldowns.Any(c=>c.SlotNumber==a.MaNgan.Value&&c.ClearedAt==null))
            {
                if(!moKhoaNganTu)throw new InvalidOperationException($"Ngăn #{a.MaNgan.Value} đang trong đợt khóa bảo vệ nhiệt; cần xác nhận reset an toàn.");
                await BssApi.Maintenance(a.MaTram,a.MaNgan.Value,"RESET_ALARM",null,note,note.Length>=10?note:null);
                return true;
            }
        }
        await BssApi.Client.Post<CanhBaoIoT>($"alerts/{id}/resolve",new ResolveAlertRequest(note));
        return true;
    }
}
public class SwapResult
{
    public bool Success{get;set;}public string Message{get;set;}="";public int TransactionId{get;set;}public int SlotOldBattery{get;set;}public string OldBatteryId{get;set;}="";public decimal OldBatterySoC{get;set;}public int SlotNewBattery{get;set;}public string NewBatteryId{get;set;}="";public decimal NewBatterySoC{get;set;}public decimal Fee{get;set;}public decimal RemainingBalance{get;set;}public DateTime Timestamp{get;set;}=DateTime.Now;
}
public class SwapService
{
    public const decimal SWAP_FEE=25000;
    public async Task<KhachHang> ValidateCustomerWallet(string identifier)
    {
        if(BssApi.Client.User?.Role!="KhachHang")throw new InvalidOperationException("Đăng nhập tài khoản khách hàng trước khi đổi pin.");
        var c=await BssApi.Client.Get<KhachHang>("wallet");
        string value=identifier.Trim();
        bool match=value==c.SoDienThoai||value=="RFID:KH-"+c.MaKH;
        if(Helpers.QrCodeHelper.TryParseQrPayload(value,out var id,out var phone))match=id==c.MaKH&&phone==c.SoDienThoai;
        if(!match)throw new InvalidOperationException("Định danh không khớp tài khoản đang đăng nhập.");
        if(string.IsNullOrEmpty(c.MaPinDangMuon))throw new InvalidOperationException("Bạn chưa được bàn giao pin. Liên hệ admin để nhận pin lần đầu.");
        return c;
    }
}
