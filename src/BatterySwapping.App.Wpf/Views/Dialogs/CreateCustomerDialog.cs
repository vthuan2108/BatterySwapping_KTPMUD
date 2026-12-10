using System.Text.Json;
using System.Windows;
using System.Windows.Controls;
using BatterySwapping.App.Services;
using BatterySwapping.Contracts;

namespace BatterySwapping.App.Views.Dialogs;

public sealed class CreateCustomerDialog : Window
{
    readonly TextBox username=new(), name=new(), phone=new(), email=new(), plate=new();
    readonly PasswordBox password=new();
    readonly ComboBox battery=new() { DisplayMemberPath="BatteryId" };
    readonly TextBlock status=new() { TextWrapping=TextWrapping.Wrap };
    readonly Button save=new() { Content="Tạo khách hàng và bàn giao pin" };
    readonly string requestId=Guid.NewGuid().ToString();
    bool sending;

    public CreateCustomerDialog()
    {
        Title="Tạo khách hàng và bàn giao pin đầu";
        Width=540; Height=720;
        WindowStartupLocation=WindowStartupLocation.CenterOwner;
        Background=(System.Windows.Media.Brush)FindResource("LightBgBrush");
        var panel=new StackPanel { Margin=new Thickness(24) };
        AddField(panel,"Tên đăng nhập",username);
        AddField(panel,"Mật khẩu ban đầu",password);
        AddField(panel,"Họ tên",name);
        AddField(panel,"Điện thoại",phone);
        AddField(panel,"Email (không bắt buộc)",email);
        AddField(panel,"Biển số",plate);
        AddField(panel,"Pin bàn giao ban đầu",battery);
        panel.Children.Add(new TextBlock {
            Text="Xác nhận khi đã bàn giao pin cho khách. Ví ban đầu là 0 đ.",
            TextWrapping=TextWrapping.Wrap, Margin=new Thickness(0,12,0,12)
        });
        panel.Children.Add(status);
        save.Style=(Style)FindResource("PrimaryButtonStyle");
        save.Margin=new Thickness(0,12,0,0);
        save.Click+=SaveClick;
        panel.Children.Add(save);
        Content=new ScrollViewer { Content=panel, VerticalScrollBarVisibility=ScrollBarVisibility.Auto };
        Loaded+=async(_,_)=>{
            save.IsEnabled=false;
            try {
                var inventory=await BssApi.Client.Get<List<BatteryInventoryItem>>("inventory");
                var pins=await BssApi.Client.Get<List<BatterySwapping.App.Models.Pin>>("batteries");
                var policy=await BssApi.Client.Get<PricePolicy>("policy");
                var eligible=pins.Where(p=>p.LoaiPin==policy.SupportedBatteryType &&
                    p.SoC>=90 && p.SoH>=80 && p.NhietDo<=45 &&
                    p.TrangThai is "DaDay" or "DangSac" or "KhaDung").Select(p=>p.MaPin).ToHashSet();
                var available=inventory.Where(p=>p.Location=="Warehouse" && !p.Reserved && eligible.Contains(p.BatteryId)).ToList();
                battery.ItemsSource=available;
                save.IsEnabled=available.Count>0;
                if(available.Count==0) status.Text="Chưa có pin kho đạt chuẩn. Đăng ký pin tại Pin và bảo trì trước khi tạo khách hàng.";
            } catch(Exception error) { status.Text=error.Message; }
        };
        Closing+=(_,e)=>{if(sending)e.Cancel=true;};
    }

    static void AddField(StackPanel panel,string label,Control input)
    {
        panel.Children.Add(new TextBlock { Text=label, Margin=new Thickness(0,8,0,4) });
        if(input is TextBox) input.Style=(Style)Application.Current.FindResource("ModernTextBoxStyle");
        if(input is PasswordBox) input.Style=(Style)Application.Current.FindResource("ModernPasswordBoxStyle");
        if(input is ComboBox) input.MinHeight=36;
        panel.Children.Add(input);
    }

    async void SaveClick(object sender,RoutedEventArgs e)
    {
        if(sending) return;
        if(battery.SelectedItem is not BatteryInventoryItem selected) { status.Text="Chọn pin bàn giao."; return; }
        if(MessageBox.Show($"Tạo khách {name.Text} và xác nhận đã bàn giao pin {selected.BatteryId}?",
            "Xác nhận bàn giao",MessageBoxButton.YesNo,MessageBoxImage.Question)!=MessageBoxResult.Yes) return;
        sending=true;save.IsEnabled=false;
        try {
            await BssApi.Client.Post<JsonElement>("customers/register",new CreateCustomerRequest(
                username.Text.Trim(),password.Password,name.Text.Trim(),phone.Text.Trim(),
                email.Text.Trim(),plate.Text.Trim(),requestId,selected.BatteryId));
            sending=false;
            DialogResult=true;
        } catch(Exception error) { status.Text=error.Message; }
        finally {sending=false;save.IsEnabled=true;}
    }
}
