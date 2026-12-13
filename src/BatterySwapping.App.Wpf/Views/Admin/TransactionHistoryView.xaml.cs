using System.Windows;
using System.Windows.Controls;
using BatterySwapping.App.Services;

namespace BatterySwapping.App.Views.Admin
{
    /// <summary>
    /// Interaction logic for TransactionHistoryView.xaml
    /// </summary>
    public partial class TransactionHistoryView : UserControl
    {
        private readonly ReportService _reportService;

        public TransactionHistoryView()
        {
            InitializeComponent();
            _reportService = new ReportService();
            Loaded += (s, e) => LoadData();
        }

        public async void LoadData()
        {
            if (!Dispatcher.CheckAccess())
            {
                Dispatcher.Invoke(LoadData);
                return;
            }
            if (dgSwapHistory == null) return;
            try
            {
                dgSwapHistory.ItemsSource = await _reportService.GetSwapHistory();
            }
            catch (Exception ex)
            {
                BssApi.ReportError(ex);
                // Safe ignore
            }
        }

        private void BtnRefresh_Click(object sender, RoutedEventArgs e)
        {
            LoadData();
        }
    }
}
