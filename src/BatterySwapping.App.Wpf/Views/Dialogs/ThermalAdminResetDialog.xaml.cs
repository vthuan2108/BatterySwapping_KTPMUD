using System;
using System.Collections.Generic;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using BatterySwapping.App.Models;
using BatterySwapping.Contracts;

namespace BatterySwapping.App.Views.Dialogs
{
    public enum ThermalResetChoice
    {
        None,
        ResetAlarm,
        ReplaceBattery
    }

    public sealed class ThermalAdminSlotItem
    {
        public int SlotNumber { get; init; }
        public string SlotDisplay => $"#{SlotNumber:D2}";
        public string BatteryId { get; init; } = "--";
        public int IncidentCount { get; init; }
        public int TotalIncidents { get; init; }
        public string IncidentsDisplay => $"{IncidentCount} / {TotalIncidents}";
        public decimal? Temperature { get; init; }
        public string TemperatureText => Temperature.HasValue ? $"{Temperature.Value:F1}°C" : "--";
        public bool CooldownElapsed { get; init; }
        public string CooldownStatusText { get; init; } = "";
        public bool StabilityElapsed { get; init; }
        public string StabilityStatusText { get; init; } = "";
        public bool EmergencyCutoff { get; init; }
        public bool PermanentLock { get; init; }
        public string FlagsText { get; init; } = "";
        public bool CanResetAlarm => !PermanentLock && TotalIncidents < 7 && CooldownElapsed && StabilityElapsed;
        public string BlockReason { get; init; } = "";
    }

    public partial class ThermalAdminResetDialog : Window
    {
        private readonly List<ThermalAdminSlotItem> _items;

        public ThermalResetChoice Choice { get; private set; } = ThermalResetChoice.None;
        public int? SelectedSlotNumber { get; private set; }
        public string? SelectedBatteryId { get; private set; }
        public string InspectionReport { get; private set; } = string.Empty;

        public ThermalAdminResetDialog(
            string stationId,
            IEnumerable<SlotCooldown> cooldowns,
            IReadOnlyCollection<NganTu>? slots,
            IReadOnlyCollection<BatteryThermalState>? thermalStates,
            int? preferredSlotNumber = null)
        {
            InitializeComponent();

            lblStationHeader.Text = $"Trạm {stationId} • Kiểm tra điều kiện an toàn nhiệt và lập biên bản hiện trường";

            var now = DateTimeOffset.UtcNow;
            var slotMap = (slots ?? Array.Empty<NganTu>()).ToDictionary(s => s.SoThuTu);
            var thermalMap = (thermalStates ?? Array.Empty<BatteryThermalState>())
                .GroupBy(t => t.BatteryId, StringComparer.OrdinalIgnoreCase)
                .ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);

            _items = cooldowns
                .Where(c => c.ClearedAt == null && (c.RequiresAdmin || c.IncidentCount >= 3 || c.EmergencyCutoff))
                .OrderBy(c => c.SlotNumber)
                .Select(c => BuildItem(c, slotMap, thermalMap, now))
                .ToList();

            bool anyEmergency = _items.Any(i => i.EmergencyCutoff);
            borderEmergencyBanner.Visibility = anyEmergency ? Visibility.Visible : Visibility.Collapsed;

            dgThermalSlots.ItemsSource = _items;

            ThermalAdminSlotItem? initial = null;
            if (preferredSlotNumber.HasValue)
                initial = _items.FirstOrDefault(i => i.SlotNumber == preferredSlotNumber.Value);
            initial ??= _items.FirstOrDefault(i => i.CanResetAlarm) ?? _items.FirstOrDefault();

            if (initial != null)
            {
                dgThermalSlots.SelectedItem = initial;
            }
            else
            {
                UpdateSelectionState(null);
            }
        }

        private static ThermalAdminSlotItem BuildItem(
            SlotCooldown cooldown,
            Dictionary<int, NganTu> slotMap,
            Dictionary<string, BatteryThermalState> thermalMap,
            DateTimeOffset now)
        {
            slotMap.TryGetValue(cooldown.SlotNumber, out var slot);
            string batteryId = !string.IsNullOrWhiteSpace(cooldown.BatteryId)
                ? cooldown.BatteryId!
                : (!string.IsNullOrWhiteSpace(slot?.MaPinHienTai) ? slot!.MaPinHienTai! : "--");

            BatteryThermalState? state = null;
            if (!string.IsNullOrWhiteSpace(batteryId) && batteryId != "--")
                thermalMap.TryGetValue(batteryId, out state);

            int totalIncidents = Math.Max(cooldown.IncidentCount, Math.Max(slot?.TotalThermalIncidents ?? 0, state?.TotalIncidents ?? 0));
            bool permanentLock = (state?.PermanentLock ?? false) || (slot?.PermanentThermalLock ?? false) || totalIncidents >= 7;
            bool emergencyCutoff = cooldown.EmergencyCutoff || (state?.EmergencyShutdown ?? false) || (slot?.EmergencyThermalCutoff ?? false);

            decimal? temp = slot?.NhietDo;
            int remainingCooldown = Math.Max(0, (int)Math.Ceiling((cooldown.UnlockAfter - now).TotalSeconds));
            bool cooldownElapsed = remainingCooldown == 0;
            string cooldownText = cooldownElapsed
                ? "Đã đủ 5 phút"
                : $"Còn {remainingCooldown / 60:00}:{remainingCooldown % 60:00} ({remainingCooldown}s)";

            bool tempUnder35 = temp.HasValue && temp.Value < 35.0m;
            int stableElapsedSeconds = cooldown.StableUnder35Since.HasValue
                ? Math.Max(0, (int)Math.Floor((now - cooldown.StableUnder35Since.Value).TotalSeconds))
                : 0;
            bool stabilityElapsed = tempUnder35 && cooldown.StableUnder35Since.HasValue && stableElapsedSeconds >= 10;

            string stabilityText;
            if (temp.HasValue && temp.Value >= 35.0m)
                stabilityText = $"Chưa < 35°C ({temp.Value:F1}°C)";
            else if (!cooldown.StableUnder35Since.HasValue)
                stabilityText = "Chờ xác nhận < 35°C (0/10s)";
            else if (stabilityElapsed)
                stabilityText = "Đạt < 35°C ≥ 10s";
            else
                stabilityText = $"Đang ổn định ({stableElapsedSeconds}/10s)";

            var flags = new List<string>();
            if (permanentLock) flags.Add("KHÓA VĨNH VIỄN");
            if (emergencyCutoff) flags.Add("NGẮT KHẨN CẤP");
            if (totalIncidents >= 3 && !permanentLock) flags.Add($"TÁI DIỄN ({totalIncidents}x)");
            if (flags.Count == 0) flags.Add("Chờ Admin");

            var blockReasons = new List<string>();
            if (permanentLock)
                blockReasons.Add($"Pin đã bị KHÓA VĨNH VIỄN ({totalIncidents} lần quá nhiệt) — bắt buộc chuyển sang REPLACE_BATTERY để thu hồi.");
            if (!cooldownElapsed)
                blockReasons.Add($"Chưa hết thời gian khóa an toàn 5 phút ({cooldownText}).");
            if (!stabilityElapsed)
                blockReasons.Add($"Chưa đạt điều kiện nhiệt độ ổn định dưới 35°C liên tục 10 giây ({stabilityText}).");

            return new ThermalAdminSlotItem
            {
                SlotNumber = cooldown.SlotNumber,
                BatteryId = batteryId,
                IncidentCount = cooldown.IncidentCount,
                TotalIncidents = totalIncidents,
                Temperature = temp,
                CooldownElapsed = cooldownElapsed,
                CooldownStatusText = cooldownText,
                StabilityElapsed = stabilityElapsed,
                StabilityStatusText = stabilityText,
                EmergencyCutoff = emergencyCutoff,
                PermanentLock = permanentLock,
                FlagsText = string.Join(" • ", flags),
                BlockReason = string.Join(" ", blockReasons)
            };
        }

        private void DgThermalSlots_SelectionChanged(object sender, SelectionChangedEventArgs e)
        {
            UpdateSelectionState(dgThermalSlots.SelectedItem as ThermalAdminSlotItem);
        }

        private void UpdateSelectionState(ThermalAdminSlotItem? item)
        {
            if (item == null)
            {
                SelectedSlotNumber = null;
                SelectedBatteryId = null;
                btnResetAlarm.IsEnabled = false;
                btnReplaceBattery.IsEnabled = false;
                borderSlotCondition.Background = new SolidColorBrush(Color.FromRgb(243, 244, 246));
                borderSlotCondition.BorderBrush = new SolidColorBrush(Color.FromRgb(209, 213, 219));
                lblSlotConditionTitle.Foreground = new SolidColorBrush(Color.FromRgb(55, 65, 81));
                lblSlotConditionDesc.Foreground = new SolidColorBrush(Color.FromRgb(75, 85, 99));
                lblSlotConditionTitle.Text = "Chưa có ngăn tủ nào được chọn";
                lblSlotConditionDesc.Text = "Vui lòng chọn ngăn tủ trong bảng trên để kiểm tra điều kiện reset hoặc thay pin thu hồi.";
                return;
            }

            SelectedSlotNumber = item.SlotNumber;
            SelectedBatteryId = item.BatteryId == "--" ? null : item.BatteryId;
            btnReplaceBattery.IsEnabled = true;
            btnResetAlarm.IsEnabled = item.CanResetAlarm;

            if (item.PermanentLock)
            {
                borderSlotCondition.Background = new SolidColorBrush(Color.FromRgb(254, 242, 242));
                borderSlotCondition.BorderBrush = new SolidColorBrush(Color.FromRgb(220, 38, 38));
                lblSlotConditionTitle.Foreground = new SolidColorBrush(Color.FromRgb(185, 28, 28));
                lblSlotConditionDesc.Foreground = new SolidColorBrush(Color.FromRgb(153, 27, 27));
                lblSlotConditionTitle.Text = $"⛔ NGĂN #{item.SlotNumber} ({item.BatteryId}): KHÓA VĨNH VIỄN / THU HỒI";
                lblSlotConditionDesc.Text = item.BlockReason;
            }
            else if (!item.CanResetAlarm)
            {
                borderSlotCondition.Background = new SolidColorBrush(Color.FromRgb(255, 251, 235));
                borderSlotCondition.BorderBrush = new SolidColorBrush(Color.FromRgb(245, 158, 11));
                lblSlotConditionTitle.Foreground = new SolidColorBrush(Color.FromRgb(180, 83, 9));
                lblSlotConditionDesc.Foreground = new SolidColorBrush(Color.FromRgb(146, 64, 14));
                lblSlotConditionTitle.Text = $"⏳ NGĂN #{item.SlotNumber} ({item.BatteryId}): CHƯA ĐỦ ĐIỀU KIỆN RESET_ALARM";
                lblSlotConditionDesc.Text = item.BlockReason + " Bạn vẫn có thể chuyển sang REPLACE_BATTERY để thu hồi pin.";
            }
            else
            {
                borderSlotCondition.Background = new SolidColorBrush(Color.FromRgb(240, 253, 244));
                borderSlotCondition.BorderBrush = new SolidColorBrush(Color.FromRgb(16, 185, 129));
                lblSlotConditionTitle.Foreground = new SolidColorBrush(Color.FromRgb(21, 128, 61));
                lblSlotConditionDesc.Foreground = new SolidColorBrush(Color.FromRgb(22, 101, 52));
                lblSlotConditionTitle.Text = $"✅ NGĂN #{item.SlotNumber} ({item.BatteryId}): ĐỦ ĐIỀU KIỆN RESET AN TOÀN";
                lblSlotConditionDesc.Text = $"Đã đủ 5 phút làm mát và ổn định dưới 35°C liên tục 10 giây (hiện tại {item.TemperatureText}). Nhập biên bản kiểm tra hiện trường ≥ 10 ký tự để xác nhận.";
            }
        }

        private void TxtInspectionReport_TextChanged(object sender, TextChangedEventArgs e)
        {
            int len = txtInspectionReport.Text?.Trim().Length ?? 0;
            bool complete=SafetyInspection.IsComplete(txtInspectionReport.Text);
            lblReportCharCount.Text = complete ? $"{len} ký tự (Đủ ba mục)" : "Cần đủ ba mục";
            lblReportCharCount.Foreground = complete
                ? new SolidColorBrush(Color.FromRgb(21, 128, 61))
                : new SolidColorBrush(Color.FromRgb(180, 83, 9));
        }

        private void BtnResetAlarm_Click(object sender, RoutedEventArgs e)
        {
            if (dgThermalSlots.SelectedItem is not ThermalAdminSlotItem item)
            {
                MessageBox.Show("Vui lòng chọn ngăn tủ cần reset.", "Thiếu thông tin", MessageBoxButton.OK, MessageBoxImage.Warning);
                return;
            }

            if (!item.CanResetAlarm)
            {
                MessageBox.Show(item.BlockReason, "Chưa đủ điều kiện RESET_ALARM", MessageBoxButton.OK, MessageBoxImage.Warning);
                return;
            }

            string report = txtInspectionReport.Text?.Trim() ?? string.Empty;
            if (!SafetyInspection.IsComplete(report))
            {
                var inspection=new SafetyInspectionDialog("Biên bản phục hồi nhiệt"){Owner=this};
                if(inspection.ShowDialog()!=true)return;
                report=inspection.Report;txtInspectionReport.Text=report;
            }

            SelectedSlotNumber = item.SlotNumber;
            SelectedBatteryId = item.BatteryId == "--" ? null : item.BatteryId;
            InspectionReport = report;
            Choice = ThermalResetChoice.ResetAlarm;
            DialogResult = true;
            Close();
        }

        private void BtnReplaceBattery_Click(object sender, RoutedEventArgs e)
        {
            if (dgThermalSlots.SelectedItem is not ThermalAdminSlotItem item)
            {
                MessageBox.Show("Vui lòng chọn ngăn tủ cần thay pin thu hồi.", "Thiếu thông tin", MessageBoxButton.OK, MessageBoxImage.Warning);
                return;
            }

            SelectedSlotNumber = item.SlotNumber;
            SelectedBatteryId = item.BatteryId == "--" ? null : item.BatteryId;
            InspectionReport = txtInspectionReport.Text?.Trim() ?? string.Empty;
            Choice = ThermalResetChoice.ReplaceBattery;
            DialogResult = true;
            Close();
        }

        private void BtnCancel_Click(object sender, RoutedEventArgs e)
        {
            Choice = ThermalResetChoice.None;
            DialogResult = false;
            Close();
        }
    }
}
