using System.Windows;
using BatterySwapping.App.Models;
using BatterySwapping.App.Services;
using BatterySwapping.App.Views.Admin;
using BatterySwapping.App.Views.Kiosk;

namespace BatterySwapping.App
{
    /// <summary>
    /// Interaction logic for MainWindow.xaml
    /// </summary>
    public partial class MainWindow : Window
    {
        private void ReportConnectionError(string message){lblSystemStatus.Text="MẤT KẾT NỐI BACKEND: "+message;}
        private readonly ConnectionMonitorService _connectionMonitor;
        private readonly System.Windows.Threading.DispatcherTimer _connectionTimer = new() { Interval = TimeSpan.FromSeconds(2) };
        private Views.Dialogs.ConnectionLostWindow? _connectionPopup;
        private string _onlineStatus = "Trực tuyến";
        private bool _connectionClosed;

        private void ConnectionChanged(ConnectionStatus status)
        {
            Dispatcher.InvokeAsync(() =>
            {
                if (_connectionClosed) return;
                if (status.Code == "online")
                {
                    lblSystemStatus.Text = _onlineStatus;
                    _connectionPopup?.Close();
                    return;
                }
                lblSystemStatus.Text = status.Title.ToUpperInvariant();
                if (_connectionPopup != null) { _connectionPopup.Update(status); return; }
                _connectionPopup = new Views.Dialogs.ConnectionLostWindow(status, _connectionMonitor.CheckAsync) { Owner = this };
                _connectionPopup.Closed += (_, _) => _connectionPopup = null;
                _connectionPopup.Show();
            });
        }
        private System.Windows.Controls.TabControl? _transactionTabs;
        private readonly OverviewView _overviewView;
        private readonly SwapSessionsView _sessionsView;
        private readonly CustomerDashboardView _walletView;
        private readonly SafetyMonitorService _safetyMonitorService;
        private readonly StationDashboardView _dashboardView;
        private readonly BatteryManagementView _batteryView;
        private readonly CustomerManagementView _customerView;
        private readonly TransactionHistoryView _transactionView;
        private readonly SafetyAlertsView _alertsView;

        public MainWindow(bool openInKioskMode = false, ConnectionMonitorService? connectionMonitor = null)
        {
            _connectionMonitor = connectionMonitor ?? new ConnectionMonitorService();
            InitializeComponent();
            BssApi.ConnectionError += ReportConnectionError;
            Closed += (_,_)=>BssApi.ConnectionError -= ReportConnectionError;
            var policy=NavigationPolicy.For(AuthService.CurrentUser?.VaiTro);
            bool staff=policy.Staff && !openInKioskMode;
            foreach(var button in new[]{btnNavOverview,btnNavDashboard,btnNavBatteries,btnNavAlerts})button.Visibility=staff?Visibility.Visible:Visibility.Collapsed;
            btnNavOverview.Visibility=staff&&policy.WalletAdministration?Visibility.Visible:Visibility.Collapsed;
            if(staff){btnNavDashboard.Content="🏭  Vận hành trạm và BMS";btnNavBatteries.Content="🔋  Pin và bảo trì";btnNavTransactions.Content="📜  Phiên đổi pin và hỗ trợ";}
            btnNavCustomers.Visibility=staff&&policy.WalletAdministration?Visibility.Visible:Visibility.Collapsed;btnNavBusiness.Visibility=btnNavCustomers.Visibility;
            btnNavKiosk.Visibility=policy.Kiosk||!staff?Visibility.Visible:Visibility.Collapsed;
            btnNavWallet.Visibility=policy.Kiosk?Visibility.Visible:Visibility.Collapsed;
            btnNavTransactions.Visibility=staff||policy.Kiosk?Visibility.Visible:Visibility.Collapsed;
            btnEmergencyCutoff.Visibility=Visibility.Collapsed;
            if(!staff)openInKioskMode=true;
            _overviewView=new OverviewView();_walletView=new CustomerDashboardView();_sessionsView=new SwapSessionsView();

            _safetyMonitorService = new SafetyMonitorService();
            _dashboardView = new StationDashboardView();
            _batteryView = new BatteryManagementView();
            _customerView = new CustomerManagementView();
            _transactionView = new TransactionHistoryView();
            _alertsView = new SafetyAlertsView();
            _walletView.StartSwap+=OpenKioskMode;
            _overviewView.StationSelected+=station=>{mainContentArea.Content=_dashboardView;_dashboardView.SelectStation(station);};

            // Hiển thị thông tin người dùng đăng nhập
            if (AuthService.CurrentUser != null)
            {
                if (lblCurrentUserName != null) lblCurrentUserName.Text = AuthService.CurrentUser.HoTen;
                if (lblCurrentUserRole != null) 
                {
                    lblCurrentUserRole.Text = $"Vai trò: {AuthService.CurrentUser.VaiTro}";
                    if (AuthService.CurrentUser.VaiTro == "KyThuatVien")
                    {
                        lblCurrentUserRole.Foreground = new System.Windows.Media.SolidColorBrush(System.Windows.Media.Color.FromRgb(56, 189, 248)); // Sky blue
                        if (lblSystemStatus != null)
                        {
                            lblSystemStatus.Text = "Chế độ Kỹ thuật viên (Bảo trì trạm, kiểm định BMS, xử lý sự cố IoT) • Trực tuyến";
                        }
                    }
                    else if (AuthService.CurrentUser.VaiTro == "Admin")
                    {
                        lblCurrentUserRole.Foreground = new System.Windows.Media.SolidColorBrush(System.Windows.Media.Color.FromRgb(16, 185, 129)); // Green
                        if (lblSystemStatus != null)
                        {
                            lblSystemStatus.Text = "Chế độ Quản trị viên Toàn hệ thống (Admin) • Trực tuyến";
                        }
                    }
                }
            }
            else
            {
                if (lblCurrentUserName != null) lblCurrentUserName.Text = "Chế độ Khách / Kiosk";
                if (lblCurrentUserRole != null) lblCurrentUserRole.Text = "Chế độ trải nghiệm";
            }

            // Đăng ký nhận cảnh báo an toàn thời gian thực
            _safetyMonitorService.OnEmergencyAlertTriggered += SafetyMonitorService_OnEmergencyAlertTriggered;
            if(staff)_safetyMonitorService.StartMonitoring(2000);

            Loaded += (s, e) =>
            {
                _onlineStatus = lblSystemStatus?.Text ?? "Trực tuyến";
                _connectionMonitor.StatusChanged += ConnectionChanged;
                _connectionTimer.Tick += async (_, _) => await _connectionMonitor.CheckAsync();
                _connectionTimer.Start();
                _ = _connectionMonitor.CheckAsync();
                if (openInKioskMode)
                {
                    mainContentArea.Content = policy.Kiosk ? _walletView : new KioskWelcomeView();
                }
                else
                {
                    mainContentArea.Content = _dashboardView;
                }
            };

            Closing += (s, e) =>
            {
                _connectionClosed = true;
                _connectionTimer.Stop();
                _connectionMonitor.StatusChanged -= ConnectionChanged;
                _connectionMonitor.Dispose();
                _safetyMonitorService.OnEmergencyAlertTriggered -= SafetyMonitorService_OnEmergencyAlertTriggered;
                _safetyMonitorService.StopMonitoring();
            };
        }

        private void SafetyMonitorService_OnEmergencyAlertTriggered(CanhBaoIoT alert)
        {
            if (alert == null) return;
            if (Dispatcher.HasShutdownStarted || Dispatcher.HasShutdownFinished) return;

            try
            {
                Dispatcher.Invoke(() =>
                {
                    _dashboardView.RefreshData();
                    _alertsView.LoadAlerts();

                    MessageBox.Show(
                        $"CẢNH BÁO THIẾT BỊ\n\n" +
                        $"• Trạm: {alert.MaTram} - Ngăn tủ #{alert.MaNgan}\n" +
                        $"• Pin: {alert.MaPin}\n" +
                        $"• Giá trị ghi nhận: {alert.GiaTriDo:F1}\n" +
                        $"• Kiểm tra loại cảnh báo, trạng thái ngăn và số liệu mới nhất tại An toàn và bảo trì.",
                        "Cảnh báo cần kiểm tra",
                        MessageBoxButton.OK,
                        MessageBoxImage.Error
                    );
                });
            }
            catch { }
        }

        #region Kiosk Workflow Management

        public void OpenKioskMode(){if(AuthService.CurrentUser?.VaiTro=="KhachHang")mainContentArea.Content=new SwapWorkflowView();}

        private void WelcomeView_OnCustomerValidated(KhachHang customer)
        {
            var swappingView = new KioskSwappingView(customer);
            swappingView.OnSwapCompleted += SwappingView_OnSwapCompleted;
            swappingView.OnCancelled += () => OpenKioskMode();
            mainContentArea.Content = swappingView;
        }

        private void SwappingView_OnSwapCompleted(SwapResult result)
        {
            var successView = new KioskSuccessView(result);
            successView.OnFinished += () => OpenKioskMode();
            mainContentArea.Content = successView;
        }

        #endregion

        #region Navigation Sidebar

        private void BtnNavKiosk_Click(object sender, RoutedEventArgs e)
        {
            var role = AuthService.CurrentUser?.VaiTro;
            if (NavigationPolicy.For(role).Staff && role != "Admin") return;
            OpenKioskMode();
        }

        private void BtnNavDashboard_Click(object sender, RoutedEventArgs e)
        {
            if (AuthService.CurrentUser?.VaiTro is not ("Admin" or "KyThuatVien")) return;
            _dashboardView.RefreshData();
            mainContentArea.Content = _dashboardView;
        }

        private void BtnNavBatteries_Click(object sender, RoutedEventArgs e)
        {
            if (AuthService.CurrentUser?.VaiTro is not ("Admin" or "KyThuatVien")) return;
            _batteryView.LoadBatteries();
            mainContentArea.Content = _batteryView;
        }

        private void BtnNavBusiness_Click(object sender,RoutedEventArgs e){if(AuthService.CurrentUser?.VaiTro=="Admin")mainContentArea.Content=new BusinessOperationsView();}
        private void BtnNavCustomers_Click(object sender, RoutedEventArgs e)
        {
            if (AuthService.CurrentUser?.VaiTro != "Admin") return;
            _customerView.LoadCustomers();
            mainContentArea.Content = _customerView;
        }

        private void BtnNavOverview_Click(object sender,RoutedEventArgs e){if(NavigationPolicy.For(AuthService.CurrentUser?.VaiTro).Staff)mainContentArea.Content=_overviewView;}
        private void BtnNavWallet_Click(object sender,RoutedEventArgs e){if(NavigationPolicy.For(AuthService.CurrentUser?.VaiTro).Kiosk)mainContentArea.Content=_walletView;}
        private void BtnNavTransactions_Click(object sender,RoutedEventArgs e)
        {
            var policy=NavigationPolicy.For(AuthService.CurrentUser?.VaiTro);if(!policy.Staff&&!policy.Kiosk)return;
            if(_transactionTabs!=null){mainContentArea.Content=_transactionTabs;return;}
            var tabs=new System.Windows.Controls.TabControl();_transactionTabs=tabs;
            tabs.Items.Add(new System.Windows.Controls.TabItem{Header=policy.Staff?"📋  Phiên và cần hỗ trợ":"📋  Phiên của tôi",Content=_sessionsView});
            if(policy.WalletAdministration)tabs.Items.Add(new System.Windows.Controls.TabItem{Header="📜  Lịch sử giao dịch",Content=_transactionView});
            mainContentArea.Content=tabs;
        }

        private void BtnNavAlerts_Click(object sender, RoutedEventArgs e)
        {
            if (AuthService.CurrentUser?.VaiTro is not ("Admin" or "KyThuatVien")) return;
            _alertsView.LoadAlerts();
            mainContentArea.Content = _alertsView;
        }

        private async void BtnEmergencyCutoff_Click(object sender, RoutedEventArgs e)
        {
            if (AuthService.CurrentUser?.VaiTro is not ("Admin" or "KyThuatVien")) return;
            if (MessageBox.Show("BẠN CÓ CHẮC CHẮN MUỐN KÍCH HOẠT LỆNH NGẮT SẠC TOÀN BỘ TRẠM?\n\nToàn bộ các khay sạc sẽ dừng dòng điện và khóa chốt bảo vệ khẩn cấp.", 
                                "CẢNH BÁO AN TOÀN", MessageBoxButton.YesNo, MessageBoxImage.Warning) == MessageBoxResult.Yes)
            {
                try { await _safetyMonitorService.EmergencyCutoffStation(_dashboardView.CurrentStationId); }
                catch (System.Exception ex) { MessageBox.Show(ex.Message, "Ngắt sạc thất bại"); return; }
                MessageBox.Show("Lệnh ngắt sạc toàn trạm đã được phát đi thành công!", "Hệ thống bảo vệ", MessageBoxButton.OK, MessageBoxImage.Information);
                _dashboardView.RefreshData();
            }
        }

        private async void BtnLogout_Click(object sender, RoutedEventArgs e)
        {
            if (MessageBox.Show("Bạn có muốn đăng xuất khỏi hệ thống?", "Xác nhận", MessageBoxButton.YesNo, MessageBoxImage.Question) == MessageBoxResult.Yes)
            {
                await new AuthService().Logout();
                var login = new Views.LoginWindow();
                login.Show();
                this.Close();
            }
        }

        #endregion
    }
}

