using System.Globalization;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Threading;
using BatterySwapping.App.Models;
using BatterySwapping.App.Services;
using BatterySwapping.Contracts;

namespace BatterySwapping.App.Views.Admin;

public partial class PaymentsView : UserControl
{
    readonly DispatcherTimer timer = new() { Interval = TimeSpan.FromSeconds(5) };
    List<PaymentHistoryRow> rows = new();
    bool loading, acting;

    public PaymentsView()
    {
        InitializeComponent();
        Loaded += async (_, _) => { await Reload(); if (IsLoaded) timer.Start(); };
        Unloaded += (_, _) => timer.Stop();
        timer.Tick += async (_, _) => { if (!acting) await Reload(); };
    }

    async Task<bool> Reload()
    {
        if (loading) return false;
        loading = true;
        UpdateActions();
        try
        {
            string? selected = (payments.SelectedItem as PaymentHistoryRow)?.Key;
            var requests = BssApi.Client.Get<List<PaymentRequest>>("payments");
            var topups = BssApi.Client.Get<List<GiaoDichVi>>("history/topups");
            var swaps = BssApi.Client.Get<List<GiaoDichDoiPin>>("history/swaps");
            var sessions = BssApi.Client.Get<List<SwapSession>>("swaps");
            var customers = BssApi.Client.Get<List<KhachHang>>("customers");
            await Task.WhenAll(requests, topups, swaps, sessions, customers);
            rows = PaymentHistoryRow.Build(await requests, await topups, await swaps, await sessions, await customers);
            Apply(selected);
            return true;
        }
        catch (Exception e) { status.Text = "Không tải được thanh toán: " + e.Message; return false; }
        finally { loading = false; UpdateActions(); }
    }

    void FilterChanged(object sender, RoutedEventArgs e) => Apply((payments?.SelectedItem as PaymentHistoryRow)?.Key);
    void Apply(string? selected = null)
    {
        if (payments == null || kind == null || result == null || attention == null) return;
        string query = search?.Text?.Trim() ?? "";
        string kindFilter = (kind.SelectedItem as ComboBoxItem)?.Tag as string ?? "All";
        string statusFilter = (result.SelectedItem as ComboBoxItem)?.Tag as string ?? "All";
        var filtered = rows.Where(r => (kindFilter == "All" || r.Kind == kindFilter) &&
            (statusFilter == "All" || r.Status == statusFilter) && (attention.IsChecked != true || r.NeedsAttention) &&
            (query.Length == 0 || $"{r.Id} {r.CustomerDisplay} {r.StationId}".Contains(query, StringComparison.OrdinalIgnoreCase))).ToList();
        payments.ItemsSource = filtered;
        payments.SelectedItem = filtered.Find(r => r.Key == selected);
        string Money(decimal value) => value.ToString("N0", CultureInfo.GetCultureInfo("vi-VN")) + " đ";
        summary.Text = $"{filtered.Count} giao dịch • {filtered.Count(r => r.NeedsAttention)} cần kiểm tra • " +
            $"Nạp thành công: {Money(filtered.Where(r => r.Kind == "Topup" && r.Status == "Succeeded").Sum(r => r.Amount))} • " +
            $"Phí đã thu: {Money(filtered.Where(r => r.Kind == "Swap" && r.Status == "Succeeded").Sum(r => r.Amount))}";
        UpdateActions();
    }

    void PaymentSelected(object sender, SelectionChangedEventArgs e) => UpdateActions();
    void UpdateActions()
    {
        if (confirmSuccess == null || payments == null) return;
        var row = payments.SelectedItem as PaymentHistoryRow;
        bool canResolve = !acting && !loading && row?.CanReconcile == true && AuthService.CurrentUser?.VaiTro == "Admin";
        confirmSuccess.IsEnabled = confirmFailure.IsEnabled = cancelPayment.IsEnabled = canResolve;
        refresh.IsEnabled = !acting && !loading;
        detail.Text = row?.Detail ?? (rows.Count == 0 ? "Chưa có lịch sử thanh toán." : "Chọn một giao dịch để xem kết quả và hướng xử lý.");
    }

    async void RefreshClick(object sender, RoutedEventArgs e) { if (await Reload()) status.Text = "Đã tải lại kết quả từ backend."; }
    async void SuccessClick(object sender, RoutedEventArgs e) => await Resolve("Succeeded");
    async void FailureClick(object sender, RoutedEventArgs e) => await Resolve("Failed");
    async void CancelClick(object sender, RoutedEventArgs e) => await Resolve("Cancelled");
    async Task Resolve(string outcome)
    {
        if (acting || loading || payments.SelectedItem is not PaymentHistoryRow { CanReconcile: true } row || AuthService.CurrentUser?.VaiTro != "Admin") return;
        string label = outcome == "Succeeded" ? "nạp thành công" : outcome == "Failed" ? "nạp thất bại" : "hủy yêu cầu nạp";
        if (MessageBox.Show($"Chốt {label} cho {row.CustomerDisplay}, số tiền {row.Amount:N0} đ?\n\n" +
            "Chỉ xác nhận theo kết quả đã kiểm tra của thanh toán giả lập. Thành công sẽ cộng ví một lần; thất bại/hủy không cộng ví. Kết quả đã chốt không được sửa.",
            "Đối soát thanh toán", MessageBoxButton.YesNo, MessageBoxImage.Question) != MessageBoxResult.Yes) return;
        acting = true;
        UpdateActions();
        try
        {
            await BssApi.Client.Post<PaymentRequest>($"payments/{Uri.EscapeDataString(row.RequestId!)}/result", new PaymentResultRequest(outcome));
            bool refreshed = await Reload();
            status.Text = refreshed ? $"Đã chốt {label}. Lịch sử đã cập nhật từ backend." : "Backend đã xác nhận kết quả; chưa tải lại được lịch sử. Bấm Làm mới để kiểm tra.";
        }
        catch (Exception e)
        {
            bool refreshed = await Reload();
            var latest = rows.Find(r => r.Key == row.Key);
            status.Text = refreshed && latest?.Status == outcome
                ? "Backend đã ghi nhận kết quả. Không thực hiện lại thanh toán."
                : "Chưa xác nhận được thao tác: " + e.Message + " Kiểm tra kết quả trước khi thử lại; hệ thống không tự gửi lại hoặc cộng ví.";
        }
        finally { acting = false; UpdateActions(); }
    }
}
