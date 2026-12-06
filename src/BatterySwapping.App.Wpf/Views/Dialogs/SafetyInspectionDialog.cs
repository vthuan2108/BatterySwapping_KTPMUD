using System.Windows;
using System.Windows.Controls;
using BatterySwapping.Contracts;

namespace BatterySwapping.App.Views.Dialogs;

public sealed class SafetyInspectionDialog : Window
{
    public string Report { get; private set; } = "";
    public SafetyInspectionDialog(string title)
    {
        Title=title;Width=540;Height=580;WindowStartupLocation=WindowStartupLocation.CenterOwner;
        var panel=new StackPanel{Margin=new Thickness(24)};Content=panel;
        panel.Children.Add(new TextBlock{Text="Ghi nhận kiểm tra trong môi trường mô phỏng",FontSize=18,FontWeight=FontWeights.Bold,TextWrapping=TextWrapping.Wrap});
        var fields=new List<TextBox>();
        foreach(var label in new[]{"Nguyên nhân","Thao tác","Kết quả"}){
            panel.Children.Add(new TextBlock{Text=label,Margin=new Thickness(0,16,0,5)});
            var input=new TextBox{AcceptsReturn=true,TextWrapping=TextWrapping.Wrap,Height=65};fields.Add(input);panel.Children.Add(input);
        }
        var checkedState=new CheckBox{Content="Đã kiểm tra số đo, cách ly và trạng thái thiết bị",Margin=new Thickness(0,16,0,12)};
        panel.Children.Add(checkedState);
        var save=new Button{Content="Xác nhận biên bản",Padding=new Thickness(12)};panel.Children.Add(save);
        save.Click+=(_,_)=>{
            var report=$"Nguyên nhân: {fields[0].Text.Trim()}\nThao tác: {fields[1].Text.Trim()}\nKết quả: {fields[2].Text.Trim()}";
            if(checkedState.IsChecked!=true || !SafetyInspection.IsComplete(report)){
                MessageBox.Show("Điền mỗi mục ít nhất 5 ký tự, tổng không quá 1000 ký tự và xác nhận đã kiểm tra.");return;
            }
            Report=report;DialogResult=true;
        };
    }
}
