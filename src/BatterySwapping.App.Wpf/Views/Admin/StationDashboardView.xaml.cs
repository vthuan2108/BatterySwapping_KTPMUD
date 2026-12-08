using System;
using System.Collections.Generic;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Threading;
using BatterySwapping.App.Models;
using BatterySwapping.App.Services;
using BatterySwapping.Contracts;

namespace BatterySwapping.App.Views.Admin
{
    /// <summary>
    /// Interaction logic for StationDashboardView.xaml
    /// </summary>
    public partial class StationDashboardView : UserControl
    {
        private readonly StationService _stationService;
        private readonly ReportService _reportService;
        private readonly BatteryService _batteryService;
        private DispatcherTimer? _refreshTimer;
        private EventHandler? _refreshTickHandler;
        private bool _isUnloaded;
        public void SelectStation(string station){_currentStationId=station;if(cboStations.ItemsSource!=null)cboStations.SelectedValue=station;}
        public string CurrentStationId => _currentStationId;
        private string _currentStationId = "TRAM-BK01";

        public StationDashboardView()
        {
            InitializeComponent();
            btnAddStation.Visibility=AuthService.CurrentUser?.VaiTro=="Admin"?Visibility.Visible:Visibility.Collapsed;
            if(AuthService.CurrentUser?.VaiTro=="KyThuatVien"){revenueCard.Visibility=Visibility.Collapsed;swapCard.Visibility=Visibility.Collapsed;}
            _stationService = new StationService();
            _reportService = new ReportService();
            _batteryService = new BatteryService();

            Loaded += StationDashboardView_Loaded;
            Unloaded += StationDashboardView_Unloaded;
        }

        private void StationDashboardView_Loaded(object sender, RoutedEventArgs e)
        {
            _isUnloaded = false;
            LoadStationList();
            RefreshData();

            // Tự động làm mới giao diện mỗi 2 giây để cập nhật trạng thái sạc từ Simulator
            if (_refreshTimer == null)
            {
                _refreshTimer = new DispatcherTimer
                {
                    Interval = TimeSpan.FromSeconds(2)
                };
                _refreshTickHandler = (s, ev) => RefreshData();
                _refreshTimer.Tick += _refreshTickHandler;
            }
            if (!_refreshTimer.IsEnabled)
            {
                _refreshTimer.Start();
            }
        }

        private void StationDashboardView_Unloaded(object sender, RoutedEventArgs e)
        {
            _isUnloaded = true;
            if (_refreshTimer != null)
            {
                _refreshTimer.Stop();
                if (_refreshTickHandler != null)
                {
                    _refreshTimer.Tick -= _refreshTickHandler;
                    _refreshTickHandler = null;
                }
                _refreshTimer = null;
            }
            _refreshing = false;
        }

        private async void LoadStationList()
        {
            if (cboStations == null) return;
            try
            {
                var stations = await _stationService.GetAllStations();
                cboStations.ItemsSource = stations;
                cboStations.DisplayMemberPath = "TenTram";
                cboStations.SelectedValuePath = "MaTram";
                cboStations.SelectedValue=_currentStationId;

                if (stations.Count > 0 && cboStations.SelectedIndex < 0)
                {
                    cboStations.SelectedIndex = 0;
                    _currentStationId = stations[0].MaTram;
                }
            }
            catch (Exception ex)
            {
                BssApi.ReportError(ex);
                // Safe ignore if DB not ready
            }
        }

    private List<SlotCooldown> _cooldowns = new();
    private List<BatteryThermalState> _thermalStates = new();
    private bool _cooldownReadValid;
    private bool _cooldownDeviceOnline;
    private string _cooldownStation = "";
    private int _consecutiveOfflineCount;

    private void ShowCooldowns(List<NganTu> slots, bool online)
    {
        _cooldownDeviceOnline = online;
        bool isAdmin = AuthService.CurrentUser?.VaiTro == "Admin";
        var now = DateTimeOffset.UtcNow;

        var active = _cooldowns.Where(c => c.ClearedAt == null).OrderBy(c => c.SlotNumber).ToList();
        bool hasEmergencyCutoff = active.Any(c => c.EmergencyCutoff) || slots.Any(s => s.EmergencyThermalCutoff);
        var permanentSlots = slots.Where(s => s.PermanentThermalLock).OrderBy(s => s.SoThuTu).ToList();
        var chronicSlots = slots.Where(s => s.HasChronicOverheatHistory && !s.PermanentThermalLock).OrderBy(s => s.SoThuTu).ToList();

        string emergencyBanner = hasEmergencyCutoff
            ? "🚨 KHẨN CẤP / ĐÃ NGẮT TRẠM: Kích hoạt bảo vệ ngắt khẩn cấp do quá nhiệt nguy hiểm — giữ khóa toàn bộ ngăn liên quan cho đến khi phục hồi an toàn.\n"
            : "";
        string permanentNote = permanentSlots.Count > 0
            ? "\n⛔ KHÓA VĨNH VIỄN / THU HỒI (≥ 7 lần quá nhiệt): " +
              string.Join("; ", permanentSlots.Select(s => $"Ngăn #{s.SoThuTu} ({s.MaPinHienTai ?? "--"}: {s.TotalThermalIncidents} lần)")) +
              " — Không thể RESET_ALARM, bắt buộc dùng REPLACE_BATTERY."
            : "";
        string chronicNote = chronicSlots.Count > 0
            ? "\n⚠️ Cảnh báo kỹ thuật (tổng ≥ 3 lần quá nhiệt): " +
              string.Join("; ", chronicSlots.Select(s => $"Ngăn #{s.SoThuTu} ({s.MaPinHienTai}: {s.TotalThermalIncidents} lần)")) +
              " — khuyến nghị kiểm định hoặc thay thế pin qua nghiệp vụ REPLACE_BATTERY."
            : "";

        if (active.Count == 0)
        {
            txtCooldownStatus.Text = emergencyBanner +
                (online ? "Bảo vệ nhiệt: không có ngăn đang trong đợt khóa quá nhiệt." : "Thiết bị offline — chưa thể xác nhận tình trạng an toàn hoặc mở ngăn.") +
                permanentNote + chronicNote;
            if (pnlAdminResetOverheat != null) pnlAdminResetOverheat.Visibility = Visibility.Collapsed;
            return;
        }

        bool hasAdminRequired = active.Any(c => c.RequiresAdmin || c.IncidentCount >= 3 || c.EmergencyCutoff);
        if (pnlAdminResetOverheat != null)
        {
            pnlAdminResetOverheat.Visibility = hasAdminRequired && isAdmin ? Visibility.Visible : Visibility.Collapsed;
        }

        var lines = active.Select(c =>
        {
            var seconds = Math.Max(0, (int)Math.Ceiling((c.UnlockAfter - now).TotalSeconds));
            var slot = slots.Find(n => n.SoThuTu == c.SlotNumber);
            var batteryId = !string.IsNullOrWhiteSpace(c.BatteryId) ? c.BatteryId : slot?.MaPinHienTai;
            var thermalState = !string.IsNullOrWhiteSpace(batteryId)
                ? _thermalStates.Find(t => string.Equals(t.BatteryId, batteryId, StringComparison.OrdinalIgnoreCase))
                : null;

            string temperature = slot == null ? "chưa có số liệu" : $"{slot.NhietDo:F1}°C";
            bool requiresAdmin = c.RequiresAdmin || c.IncidentCount >= 3 || c.EmergencyCutoff;
            int totalIncidents = Math.Max(c.IncidentCount, Math.Max(slot?.TotalThermalIncidents ?? 0, thermalState?.TotalIncidents ?? 0));
            bool permanentLock = (slot?.PermanentThermalLock ?? false) || (thermalState?.PermanentLock ?? false) || totalIncidents >= 7;

            string stabilityProgress;
            if (slot == null || slot.NhietDo >= 35)
            {
                stabilityProgress = "chờ < 35°C để đếm 10s ổn định";
            }
            else if (c.StableUnder35Since.HasValue)
            {
                int stableSec = Math.Max(0, (int)Math.Floor((now - c.StableUnder35Since.Value).TotalSeconds));
                stabilityProgress = stableSec >= 10
                    ? "ổn định < 35°C: đạt 10/10s"
                    : $"ổn định < 35°C: {stableSec}/10s";
            }
            else
            {
                stabilityProgress = "ổn định < 35°C: 0/10s";
            }

            string state;
            if (permanentLock)
            {
                state = "KHÓA VĨNH VIỄN / THU HỒI — bắt buộc REPLACE_BATTERY, không cho RESET_ALARM";
            }
            else if (seconds > 0)
            {
                state = $"đang làm mát tự động; khóa 5p còn {seconds / 60:00}:{seconds % 60:00} ({seconds}s) • {stabilityProgress}";
            }
            else if (slot == null || slot.NhietDo >= 35)
            {
                state = $"đã hết 5 phút, tiếp tục giữ khóa • {stabilityProgress}";
            }
            else if (!c.StableUnder35Since.HasValue || (now - c.StableUnder35Since.Value).TotalSeconds < 10)
            {
                state = $"đã hết 5 phút và dưới 35°C • {stabilityProgress}";
            }
            else if (requiresAdmin)
            {
                state = $"đã đủ 5 phút & {stabilityProgress}; chờ Admin lập biên bản xác nhận reset";
            }
            else
            {
                state = $"đã đủ 5 phút & {stabilityProgress}; chờ hệ thống tự động khôi phục";
            }

            if (c.EmergencyCutoff) state = "KHẨN CẤP / ĐÃ NGẮT TRẠM • " + state;
            string totalInfo = totalIncidents >= 3 ? $" (tổng lịch sử {totalIncidents} lần)" : "";
            return $"Ngăn #{c.SlotNumber} • quá nhiệt lần {c.IncidentCount}{totalInfo} • {batteryId ?? "chưa rõ pin"} • {temperature}: {state}.";
        });

        string adminNotice = hasAdminRequired && !isAdmin
            ? "\n🔒 Yêu cầu xác nhận của Admin (kèm biên bản hiện trường) để reset ngăn quá nhiệt từ lần 3 trở lên (Kỹ thuật viên không thể tự mở khóa)."
            : "";
        txtCooldownStatus.Text = emergencyBanner + string.Join("\n", lines) +
            "\nKhông nhận/cấp/rút pin hoặc mở cửa khi còn khóa bảo vệ. Thời gian thực, không tăng tốc theo mô phỏng." +
            (online ? "" : "\nThiết bị offline — số liệu có thể cũ, tiếp tục giữ khóa.") +
            adminNotice + permanentNote + chronicNote;
    }

    private async void BtnAdminResetOverheat_Click(object sender, RoutedEventArgs e)
    {
        var targetStation = _currentStationId;
        var active = _cooldowns.Where(c => c.ClearedAt == null && (c.RequiresAdmin || c.IncidentCount >= 3 || c.EmergencyCutoff)).ToList();
        if (active.Count == 0)
        {
            MessageBox.Show("Không có ngăn nào đang yêu cầu Admin xác nhận reset.", "Thông báo", MessageBoxButton.OK, MessageBoxImage.Information);
            return;
        }

        var slots = icSlots.ItemsSource as List<NganTu> ?? new List<NganTu>();
        await OpenThermalAdminResetDialogAsync(targetStation, active, slots);
    }

    private async Task OpenThermalAdminResetDialogAsync(string targetStation, List<SlotCooldown> active, List<NganTu> slots, int? preferredSlot = null)
    {
        var dialog = new Dialogs.ThermalAdminResetDialog(targetStation, active, slots, _thermalStates, preferredSlot)
        {
            Owner = Window.GetWindow(this)
        };

        if (dialog.ShowDialog() != true || !dialog.SelectedSlotNumber.HasValue)
            return;

        int selectedSlot = dialog.SelectedSlotNumber.Value;
        if (dialog.Choice == Dialogs.ThermalResetChoice.ResetAlarm)
        {
            try
            {
                await _stationService.SetMaintenanceLock(targetStation, selectedSlot, false, dialog.InspectionReport);
                MessageBox.Show($"Đã xác nhận biên bản kiểm tra và mở khóa thành công cho ngăn #{selectedSlot} tại trạm {targetStation}!",
                    "Xác nhận Admin", MessageBoxButton.OK, MessageBoxImage.Information);
                RefreshData();
            }
            catch (Exception ex)
            {
                BssApi.Error(ex);
            }
        }
        else if (dialog.Choice == Dialogs.ThermalResetChoice.ReplaceBattery)
        {
            await OpenReplaceBatteryDialogForSlotAsync(targetStation, selectedSlot, dialog.SelectedBatteryId, slots);
        }
    }

    private async Task OpenReplaceBatteryDialogForSlotAsync(string targetStation, int slotNumber, string? batteryId, List<NganTu> slots)
    {
        var slotObj = slots.Find(s => s.SoThuTu == slotNumber);
        string? targetBatteryId = !string.IsNullOrWhiteSpace(batteryId) ? batteryId : slotObj?.MaPinHienTai;
        if (string.IsNullOrWhiteSpace(targetBatteryId))
        {
            MessageBox.Show($"Ngăn #{slotNumber} chưa có mã pin để thực hiện thay pin thu hồi.", "Thiếu thông tin pin", MessageBoxButton.OK, MessageBoxImage.Warning);
            return;
        }

        Pin? pinObj = null;
        try
        {
            var allPins = await _batteryService.GetAllBatteries();
            pinObj = allPins.Find(p => string.Equals(p.MaPin, targetBatteryId, StringComparison.OrdinalIgnoreCase));
        }
        catch
        {
        }

        pinObj ??= new Pin
        {
            MaPin = targetBatteryId,
            LoaiPin = slotObj?.LoaiPin ?? "Lithium LFP 72V-30Ah",
            SoC = slotObj?.SoC ?? 0,
            SoH = slotObj?.SoH ?? 100,
            NhietDo = slotObj?.NhietDo ?? 25,
            DienAp = slotObj?.DienAp ?? 72,
            DongDien = slotObj?.DongDien ?? 0,
            TrangThai = slotObj?.TrangThaiPin ?? "LoiQuaNhiet"
        };

        var maintDialog = new Dialogs.BatteryMaintenanceDialog(pinObj, targetStation, slotNumber)
        {
            Owner = Window.GetWindow(this)
        };
        maintDialog.ShowDialog();
        RefreshData();
    }

    private void CheckCooldownBeforeOpening(int slotNumber)
    {
        if (!_cooldownReadValid || _cooldownStation != _currentStationId)
            throw new InvalidOperationException("Chưa xác nhận được trạng thái khóa nhiệt từ backend. Làm mới dữ liệu trước khi mở ngăn.");
        if (!_cooldownDeviceOnline) throw new InvalidOperationException("Thiết bị đang offline; chưa cho mở ngăn hoặc thao tác pin. Chờ kết nối và số liệu an toàn mới nhất.");
        var active = _cooldowns.Find(c => c.SlotNumber == slotNumber && c.ClearedAt == null);
        if (active == null) return;
        var seconds = Math.Max(0, (int)Math.Ceiling((active.UnlockAfter - DateTimeOffset.UtcNow).TotalSeconds));
        throw new InvalidOperationException(seconds > 0
            ? $"Ngăn #{slotNumber} đang làm mát tự động. Còn tối thiểu {seconds / 60:00}:{seconds % 60:00} khóa theo thời gian thực; không được cắm/rút pin hoặc mở cửa."
            : active.RequiresAdmin || active.IncidentCount >= 3
                ? $"Ngăn #{slotNumber} quá nhiệt lần {active.IncidentCount}; tiếp tục giữ khóa đến khi dưới 35°C và Admin xác nhận reset."
                : $"Ngăn #{slotNumber} chờ hệ thống và thiết bị tự động khôi phục khi dưới 35°C; không cần xác nhận thủ công. Tiếp tục giữ khóa.");
    }

        private bool _refreshing;
        public async void RefreshData()
        {
            if(_isUnloaded || _refreshing)return;_refreshing=true;
            var targetStation=_currentStationId;
            try {

            if (!Dispatcher.CheckAccess())
            {
                Dispatcher.Invoke(RefreshData);
                return;
            }

            if (_isUnloaded || lblTodayRevenue == null || lblTotalSwaps == null || lblReadyBatteries == null ||
                lblActiveAlerts == null || icSlots == null || cboStations == null) return;
            try
            {
                var connection=await BssApi.Client.Get<BatterySwapping.Contracts.StationStatus>($"stations/{targetStation}/status");
                if(_isUnloaded || targetStation!=_currentStationId)return;
                if (connection.Online)
                {
                    _consecutiveOfflineCount = 0;
                    txtTelemetryStatus.Text = "● TELEMETRY ONLINE";
                    if (txtTelemetryStatus.Parent is Border b)
                    {
                        b.Background = new System.Windows.Media.SolidColorBrush(System.Windows.Media.Color.FromRgb(0xDC, 0xFC, 0xE7));
                        txtTelemetryStatus.Foreground = new System.Windows.Media.SolidColorBrush(System.Windows.Media.Color.FromRgb(0x16, 0x65, 0x34));
                    }
                }
                else
                {
                    _consecutiveOfflineCount++;
                    if (_consecutiveOfflineCount >= 2)
                    {
                        txtTelemetryStatus.Text = "● THIẾT BỊ OFFLINE";
                        if (txtTelemetryStatus.Parent is Border b)
                        {
                            b.Background = new System.Windows.Media.SolidColorBrush(System.Windows.Media.Color.FromRgb(0xFE, 0xE2, 0xE2));
                            txtTelemetryStatus.Foreground = new System.Windows.Media.SolidColorBrush(System.Windows.Media.Color.FromRgb(0x99, 0x1B, 0x1B));
                        }
                    }
                }
                // Cập nhật thống kê KPI
                if(AuthService.CurrentUser?.VaiTro=="Admin"){
                var stats = await _reportService.GetSummaryStats();
                lblTodayRevenue.Text = string.Format("{0:N0} đ", stats.DoanhThuHomNay);
                lblTotalSwaps.Text = $"{stats.TongLuotDoiPin} lượt";
                lblReadyBatteries.Text = $"{stats.SoPinKhaDung} / {stats.TongSoPin} pin";
                lblActiveAlerts.Text = $"{stats.SoCanhBaoChuaXuLy} sự cố";

                }
                // Cập nhật danh sách ngăn tủ
                var slots = await _stationService.GetCabinetSlots(targetStation);
                if(_isUnloaded || targetStation!=_currentStationId)return;
                var thermalStates = await _batteryService.GetThermalStatesSafe();
                if(_isUnloaded || targetStation!=_currentStationId)return;
                _thermalStates = thermalStates;
                var thermalByBattery = thermalStates
                    .GroupBy(t => t.BatteryId, StringComparer.OrdinalIgnoreCase)
                    .ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);
                foreach (var slot in slots)
                {
                    if (!string.IsNullOrEmpty(slot.MaPinHienTai) && thermalByBattery.TryGetValue(slot.MaPinHienTai, out var thermalState))
                        slot.ApplyThermalState(thermalState);
                    else
                        slot.ApplyThermalState(null);
                }
                _cooldownReadValid = false;
                try {
                    var cooldowns = await BssApi.Client.Get<List<SlotCooldown>>($"stations/{targetStation}/cooldowns");
                    if(_isUnloaded || targetStation != _currentStationId) return;
                    _cooldowns = cooldowns; _cooldownStation = targetStation; _cooldownReadValid = true;
                    foreach(var slot in slots)slot.ApplyCooldown(cooldowns.Find(c=>c.SlotNumber==slot.SoThuTu));
                    ShowCooldowns(slots, connection.Online);
                } catch(Exception ex) { txtCooldownStatus.Text = "Không đọc được khóa nhiệt từ backend; chưa cho mở ngăn. " + ex.Message; }
                icSlots.ItemsSource = slots;icSlots.IsEnabled=true;
                var ready=await BssApi.Client.Get<List<string>>("batteries/available?station="+Uri.EscapeDataString(targetStation));lblReadyBatteries.Text=$"{ready.Count} / {slots.Count(s=>s.CoPin)} pin";
                if(AuthService.CurrentUser?.VaiTro=="KyThuatVien"){lblActiveAlerts.Text=$"{slots.Count(s=>s.KhoaBaoTri||s.NhietDo>=55)} ngăn cần kiểm tra";}
            }
            catch (Exception ex)
            {
                BssApi.ReportError(ex);
                // Safe ignore
            }

            } finally {_refreshing=false;}
        }

        private void CboStations_SelectionChanged(object sender, SelectionChangedEventArgs e)
        {
            if (cboStations == null || lblStationAddress == null) return;
            if (cboStations.SelectedItem is TramPin selectedStation)
            {
                _consecutiveOfflineCount = 0;
                icSlots.IsEnabled=false;icSlots.ItemsSource=null;
                _cooldownReadValid=false;txtCooldownStatus.Text="Đang kiểm tra khóa nhiệt của trạm được chọn…";
                _currentStationId = selectedStation.MaTram;
                lblStationAddress.Text = $"{selectedStation.TenTram} • {selectedStation.DiaChi}";
                RefreshData();
            }
        }

        private void BtnAddStation_Click(object sender, RoutedEventArgs e)
        {
            var dialog = new Dialogs.AddStationDialog();
            if (dialog.ShowDialog() == true)
            {
                LoadStationList();
                RefreshData();
            }
        }

        private void BtnRefresh_Click(object sender, RoutedEventArgs e)
        {
            RefreshData();
        }

        private async void BtnOpenDoor_Click(object sender, RoutedEventArgs e)
        {
            if(!icSlots.IsEnabled)return;
            var targetStation=_currentStationId;
            var sourceButton=sender as System.Windows.Controls.Button;
            if(sourceButton!=null)sourceButton.IsEnabled=false;
            try {

            if (sender is Button btn && int.TryParse(btn.Tag?.ToString(), out int slotNumber))
            {
                var slots = icSlots.ItemsSource as List<NganTu>;
                var slot = slots?.Find(s => s.SoThuTu == slotNumber);
                bool nextDoorState = slot == null || !slot.CuaDangMo;
                if(nextDoorState) CheckCooldownBeforeOpening(slotNumber);

                await _stationService.SetDoorState(targetStation, slotNumber, nextDoorState);
                MessageBox.Show($"Đã phát lệnh {(nextDoorState ? "MỞ CỬA" : "ĐÓNG CỬA")} ngăn tủ #{slotNumber} tại trạm {_currentStationId}!",
                                "Điều khiển phần cứng", MessageBoxButton.OK, MessageBoxImage.Information);
                RefreshData();
            }

            } catch(Exception ex){BssApi.Error(ex);}
            finally {if(sourceButton!=null)sourceButton.IsEnabled=true;}
        }

        private async void BtnToggleLock_Click(object sender, RoutedEventArgs e)
        {
            if(!icSlots.IsEnabled)return;
            var targetStation=_currentStationId;
            var sourceButton=sender as System.Windows.Controls.Button;
            if(sourceButton!=null)sourceButton.IsEnabled=false;
            try {

            if (sender is Button btn && int.TryParse(btn.Tag?.ToString(), out int slotNumber))
            {
                var slots = icSlots.ItemsSource as List<NganTu>;
                var slot = slots?.Find(s => s.SoThuTu == slotNumber);
                if (slot != null && slot.PermanentThermalLock)
                {
                    var activeCooldown = (_cooldownReadValid && _cooldownStation == targetStation)
                        ? _cooldowns.Find(c => c.SlotNumber == slotNumber && c.ClearedAt == null)
                        : null;
                    if (AuthService.CurrentUser?.VaiTro == "Admin" && activeCooldown != null)
                    {
                        await OpenThermalAdminResetDialogAsync(targetStation, new List<SlotCooldown> { activeCooldown }, slots!, slotNumber);
                    }
                    else
                    {
                        await OpenReplaceBatteryDialogForSlotAsync(targetStation, slotNumber, slot.MaPinHienTai, slots!);
                    }
                    return;
                }

                bool nextLockState = slot == null || !slot.KhoaBaoTri;

                if (!nextLockState && slot != null && _cooldownReadValid && _cooldownStation == targetStation)
                {
                    var activeCooldown = _cooldowns.Find(c => c.SlotNumber == slotNumber && c.ClearedAt == null);
                    if (activeCooldown != null &&
                        AuthService.CurrentUser?.VaiTro == "Admin" &&
                        (activeCooldown.RequiresAdmin || activeCooldown.IncidentCount >= 3 || activeCooldown.EmergencyCutoff))
                    {
                        await OpenThermalAdminResetDialogAsync(targetStation, new List<SlotCooldown> { activeCooldown }, slots!, slotNumber);
                        return;
                    }
                    if (activeCooldown != null)
                    {
                        var reason = await BssApi.GetThermalResetBlockReason(targetStation, slotNumber);
                        if (reason != null) throw new InvalidOperationException(reason);
                        var seconds = Math.Max(0, (int)Math.Ceiling((activeCooldown.UnlockAfter - DateTimeOffset.UtcNow).TotalSeconds));
                        if (seconds > 0)
                            throw new InvalidOperationException($"Ngăn #{slotNumber} chưa hết thời gian cách ly 5 phút (còn {seconds / 60:00}:{seconds % 60:00}).");
                        if (slot.NhietDo >= 35)
                            throw new InvalidOperationException($"Ngăn #{slotNumber} nhiệt độ còn cao ({slot.NhietDo:F1}°C), cần dưới 35.0°C.");
                    }
                }

                await _stationService.SetMaintenanceLock(targetStation, slotNumber, nextLockState);
                if (nextLockState)
                {
                    MessageBox.Show($"Đã kích hoạt chế độ KHÓA BẢO TRÌ cho ngăn tủ #{slotNumber}!",
                                    "An toàn hệ thống", MessageBoxButton.OK, MessageBoxImage.Warning);
                }
                else
                {
                    MessageBox.Show($"Đã MỞ KHÓA BẢO TRÌ cho ngăn tủ #{slotNumber}!",
                                    "An toàn hệ thống", MessageBoxButton.OK, MessageBoxImage.Information);
                }
                RefreshData();
            }

            } catch(Exception ex){BssApi.Error(ex);}
            finally {if(sourceButton!=null)sourceButton.IsEnabled=true;}
        }
        private async void CutoffClick(object sender,RoutedEventArgs e)
        {
            var station=_currentStationId;
            if(MessageBox.Show($"Ngắt sạc và khóa mọi ngăn tại {station}?","Xác nhận ngắt trạm",MessageBoxButton.YesNo,MessageBoxImage.Warning)!=MessageBoxResult.Yes)return;
            var button=(Button)sender;button.IsEnabled=false;
            try{await BssApi.Command(station,"CUT_OFF");MessageBox.Show($"Thiết bị đã xác nhận ngắt trạm {station}.");RefreshData();}catch(Exception ex){BssApi.Error(ex);}finally{button.IsEnabled=true;}
        }
        private async void RestoreClick(object sender,RoutedEventArgs e)
        {
            var station=_currentStationId;
            if(MessageBox.Show($"Yêu cầu kiểm tra an toàn và khôi phục trạm {station}?","Khôi phục trạm",MessageBoxButton.YesNo)!=MessageBoxResult.Yes)return;
            var button=(Button)sender;button.IsEnabled=false;
            try{
                var inspection=new Dialogs.SafetyInspectionDialog("Kiểm tra trước khôi phục trạm"){Owner=Window.GetWindow(this)};
                if(inspection.ShowDialog()!=true)return;
                await BssApi.Command(station,"RESTORE_STATION",inspectionReport:inspection.Report);
                MessageBox.Show("Thiết bị đã xác nhận khôi phục trạm.");RefreshData();
            }catch(Exception ex){BssApi.Error(ex);}finally{button.IsEnabled=true;}
        }
    }
}

