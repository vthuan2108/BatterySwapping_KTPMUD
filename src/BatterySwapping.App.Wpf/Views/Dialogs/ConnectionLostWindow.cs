using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using BatterySwapping.App.Services;

namespace BatterySwapping.App.Views.Dialogs;

public sealed class ConnectionLostWindow : Window
{
    readonly TextBlock heading = new() {FontSize = 21, FontWeight = FontWeights.Bold, TextWrapping = TextWrapping.Wrap};
    readonly TextBlock detail = new() {FontSize = 14, TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, 14, 0, 16), LineHeight = 23};

    public ConnectionLostWindow(ConnectionStatus status, Func<Task> retry)
    {
        Title = "Thông báo kết nối BSS";
        Width = 510;
        SizeToContent = SizeToContent.Height;
        ResizeMode = ResizeMode.NoResize;
        WindowStartupLocation = WindowStartupLocation.CenterOwner;
        ShowInTaskbar = false;
        Background = Brushes.White;
        var panel = new StackPanel {Margin = new Thickness(28)};
        Content = panel;
        panel.Children.Add(new TextBlock {Text = "⚠", FontSize = 32, Foreground = new SolidColorBrush(Color.FromRgb(217, 119, 6))});
        panel.Children.Add(heading);
        panel.Children.Add(detail);
        panel.Children.Add(new TextBlock {Text = "Thông báo tự đóng khi kết nối phục hồi. Phiên đổi pin và lịch sử vẫn được lưu tại backend.", TextWrapping = TextWrapping.Wrap, Foreground = Brushes.DimGray, Margin = new Thickness(0, 0, 0, 20)});
        var buttons = new StackPanel {Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Right};
        var dismiss = new Button {Content = "Để sau", Padding = new Thickness(16, 9, 16, 9), Margin = new Thickness(0, 0, 10, 0)};
        dismiss.Click += (_, _) => Close();
        var check = new Button {Content = "Kiểm tra lại", Padding = new Thickness(16, 9, 16, 9), Background = new SolidColorBrush(Color.FromRgb(21, 128, 61)), Foreground = Brushes.White};
        check.Click += async (_, _) => {check.IsEnabled = false; try {await retry();} finally {check.IsEnabled = true;}};
        buttons.Children.Add(dismiss);
        buttons.Children.Add(check);
        panel.Children.Add(buttons);
        Update(status);
    }

    public void Update(ConnectionStatus status) {heading.Text = status.Title; detail.Text = status.Message;}
}
