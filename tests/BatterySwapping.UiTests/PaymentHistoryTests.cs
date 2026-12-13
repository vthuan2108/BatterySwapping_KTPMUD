using BatterySwapping.App.Models;
using BatterySwapping.Contracts;

internal static class PaymentHistoryTests
{
    public static void RunView()
    {
        var view=new BatterySwapping.App.Views.Admin.PaymentsView();
        var grid=(System.Windows.Controls.DataGrid)view.FindName("payments");
        var success=(System.Windows.Controls.Button)view.FindName("confirmSuccess");
        var failure=(System.Windows.Controls.Button)view.FindName("confirmFailure");
        var cancel=(System.Windows.Controls.Button)view.FindName("cancelPayment");
        var pending=new PaymentHistoryRow("pending",1,"An","Topup",50000,"Pending","CongGiaLap",DateTimeOffset.UtcNow,RequestId:"pending");
        var failed=pending with {Status="Failed"};
        var charged=pending with {Kind="Swap",Status="Succeeded",SessionState="NeedsAssistance"};
        grid.ItemsSource=new[]{pending,failed,charged};
        grid.SelectedItem=pending;
        Check(success.IsEnabled&&failure.IsEnabled&&cancel.IsEnabled,"Admin can reconcile a pending topup from payment history");
        grid.SelectedItem=failed;
        Check(!success.IsEnabled&&!failure.IsEnabled&&!cancel.IsEnabled,"failed payment cannot be overwritten by UI actions");
        grid.SelectedItem=charged;
        Check(!success.IsEnabled&&!failure.IsEnabled&&!cancel.IsEnabled,"charged support session cannot be settled a second time");
    }

    public static void Run()
    {
        var now=DateTimeOffset.UtcNow;
        var requests=new[]{new PaymentRequest("paid",1,50000,"Succeeded",now,now),new PaymentRequest("waiting",1,30000,"Pending",now,null),new PaymentRequest("failed",2,40000,"Failed",now,now)};
        var topups=new[]{new GiaoDichVi{MaNap=1,MaKH=1,SoTien=50000,MaGiaoDichNganHang="paid",TenKhachHang="An"},new GiaoDichVi{MaNap=2,MaKH=2,SoTien=20000,TenKhachHang="Bình"}};
        var swaps=new[]{new GiaoDichDoiPin{MaGD=3,MaKH=1,PhiDoiPin=25000,TrangThai="DangXuLy",TenKhachHang="An"},new GiaoDichDoiPin{MaGD=4,MaKH=2,PhiDoiPin=25000,TrangThai="DangXuLy"},new GiaoDichDoiPin{MaGD=5,MaKH=2,PhiDoiPin=25000,TrangThai="HoanThanh"}};
        var sessions=new[]{new SwapSession{Id="swap-session",TransactionId=3,CustomerId=1,Charged=true,State="NeedsAssistance"}};
        var rows=PaymentHistoryRow.Build(requests,topups,swaps,sessions,new[]{new KhachHang{MaKH=1,HoTen="An"}});
        Check(rows.Count==7,"payment history includes legacy entries without duplicating successful payment ledger");
        Check(rows.Single(r=>r.Id=="waiting").CanReconcile,"pending topup can be reconciled");
        Check(!rows.Single(r=>r.Id=="failed").CanReconcile&&!rows.Single(r=>r.Id=="paid").CanReconcile,"terminal payment results cannot be changed from the view");
        Check(rows.All(r=>r.CustomerCode.StartsWith("KH-")),"payment history shows customer codes instead of bare integers");
        var charged=rows.Single(r=>r.Id=="DOI-000003");
        Check(charged.Status=="Succeeded"&&charged.NeedsAttention&&!charged.CanReconcile,"charged support session stays financially paid and cannot be credited again");
        Check(rows.Single(r=>r.Id=="DOI-000004").Status=="Unknown","unfinished legacy swap is not assumed charged");
        Check(rows.Single(r=>r.Id=="DOI-000005").Status=="Succeeded","completed legacy swap appears in fee history");
        Check(rows.Single(r=>r.Id=="NAP-000002").CustomerName=="Bình","archived customers retain their historical name");
        Check(rows.Count(r=>r.Status=="Succeeded"&&r.Kind=="Topup")==2,"pending and failed topups do not count as credited revenue");
    }
    static void Check(bool ok,string message){if(!ok)throw new Exception(message);Console.WriteLine("PASS "+message);}
}
