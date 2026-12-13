using System.Globalization;
using BatterySwapping.Contracts;

namespace BatterySwapping.App.Models;

public sealed record PaymentHistoryRow(string Id, int CustomerId, string CustomerName, string Kind,
    decimal Amount, string Status, string Method, DateTimeOffset CreatedAt, DateTimeOffset? ResolvedAt = null,
    string? RequestId = null, string? SessionId = null, string? SessionState = null, string? StationId = null)
{
    public string Key => RequestId != null ? "request:" + RequestId : Kind + ":" + Id;
    public string CustomerCode => $"KH-{CustomerId:D4}";
    public string CustomerDisplay => string.IsNullOrWhiteSpace(CustomerName) ? CustomerCode : $"{CustomerCode} · {CustomerName}";
    public string KindText => Kind == "Topup" ? "Nạp ví" : "Thu phí đổi pin";
    public string StatusText => Status switch {"Succeeded"=>"Thành công", "Pending"=>"Chờ đối soát", "Failed"=>"Thất bại", "Cancelled"=>"Đã hủy", _=>"Chưa rõ kết quả"};
    public string MethodText => Method switch {"CongGiaLap"=>"Cổng giả lập", "ChuyenKhoan"=>"Chuyển khoản demo", "TienMat"=>"Tiền mặt demo", "TheNganHang"=>"Thẻ ngân hàng demo", "Wallet"=>"Ví nội bộ", _=>Method};
    public string AmountText => (Status == "Succeeded" ? Kind == "Topup" ? "+" : "−" : "") + Amount.ToString("N0", CultureInfo.GetCultureInfo("vi-VN")) + " đ";
    public string CreatedText => CreatedAt.LocalDateTime.ToString("dd/MM/yyyy HH:mm:ss");
    public bool CanReconcile => Kind == "Topup" && Status == "Pending" && RequestId != null;
    public bool NeedsAttention => Status is "Pending" or "Failed" or "Unknown" || SessionState == "NeedsAssistance";
    public string Guidance => CanReconcile
        ? "Yêu cầu chưa có kết quả cuối; chưa cộng tiền vào ví. Kiểm tra kết quả thanh toán giả lập rồi chốt một lần bằng các nút bên dưới."
        : Kind == "Swap" ? Status == "Succeeded"
            ? SessionState == "NeedsAssistance" ? "Phí đã thu, phiên đổi pin đang cần hỗ trợ. Xử lý tại mục Phiên đổi pin và hỗ trợ; không thu thêm hoặc tự hoàn tiền tại đây."
                : "Phí đổi pin đã được ghi nhận. Chỉ xem lịch sử, không thu phí thêm lần nữa."
            : "Chưa đủ dữ liệu xác nhận thu phí. Kiểm tra phiên đổi pin và lịch sử ví; không tự trừ hoặc hoàn tiền."
        : Status == "Succeeded" ? "Ví đã được cộng tiền. Kết quả đã chốt, không xác nhận hoặc cộng tiền lại."
        : Status is "Failed" or "Cancelled" ? "Yêu cầu đã kết thúc và không được cộng ví. Khách có thể tạo yêu cầu nạp mới; không đổi kết quả cũ sang thành công."
        : "Dữ liệu lịch sử chưa đủ để xác định kết quả. Cần đối chiếu trước khi thực hiện yêu cầu mới.";
    public string Detail => $"Mã giao dịch: {Id}\n{CustomerDisplay} • {KindText} • {AmountText} • {MethodText} • {StatusText}" +
        (ResolvedAt.HasValue ? $"\nChốt lúc: {ResolvedAt.Value.LocalDateTime:dd/MM/yyyy HH:mm:ss}" : "") +
        (SessionId != null ? $"\nPhiên: {SessionId} • Trạm: {StationId}" : "") + "\n" + Guidance;

    public static List<PaymentHistoryRow> Build(IEnumerable<PaymentRequest> requests, IEnumerable<GiaoDichVi> topups,
        IEnumerable<GiaoDichDoiPin> swaps, IEnumerable<SwapSession> sessions, IEnumerable<KhachHang> customers)
    {
        var payments=requests.ToList();var ledger=topups.ToList();
        var names=customers.ToDictionary(c=>c.MaKH,c=>c.HoTen);
        string Name(int id,string? historical=null)=>!string.IsNullOrWhiteSpace(historical)?historical:names.GetValueOrDefault(id,"");
        var rows=payments.Select(p=>new PaymentHistoryRow(p.Id,p.CustomerId,
            Name(p.CustomerId,ledger.FirstOrDefault(l=>l.MaGiaoDichNganHang==p.Id)?.TenKhachHang),"Topup",p.Amount,Normalize(p.Status),p.Method,p.CreatedAt,p.ResolvedAt,p.Id)).ToList();
        var ids=payments.Select(p=>p.Id).ToHashSet(StringComparer.OrdinalIgnoreCase);
        rows.AddRange(ledger.Where(l=>string.IsNullOrWhiteSpace(l.MaGiaoDichNganHang)||!ids.Contains(l.MaGiaoDichNganHang)).Select(l=>
            new PaymentHistoryRow($"NAP-{l.MaNap:D6}",l.MaKH,Name(l.MaKH,l.TenKhachHang),"Topup",l.SoTien,Normalize(l.TrangThai),l.PhuongThuc,Local(l.ThoiGian))));
        var sessionRows=sessions.ToList();
        foreach(var swap in swaps)
        {
            var session=sessionRows.FirstOrDefault(s=>s.TransactionId==swap.MaGD);
            bool charged=session?.Charged ?? swap.TrangThai=="HoanThanh";
            rows.Add(new($"DOI-{swap.MaGD:D6}",swap.MaKH,Name(swap.MaKH,swap.TenKhachHang),"Swap",swap.PhiDoiPin,
                charged?"Succeeded":"Unknown","Wallet",session?.CreatedAt??Local(swap.ThoiGianBatDau),
                SessionId:session?.Id,SessionState:session?.State,StationId:swap.MaTram));
        }
        return rows.OrderByDescending(r=>r.CreatedAt).ThenBy(r=>r.Id).ToList();
    }
    static DateTimeOffset Local(DateTime time)=>new(DateTime.SpecifyKind(time,DateTimeKind.Local));
    static string Normalize(string value)=>value switch {"Succeeded" or "ThanhCong" or "HoanThanh"=>"Succeeded", "Pending" or "DangXuLy"=>"Pending", "Failed" or "ThatBai"=>"Failed", "Cancelled" or "DaHuy"=>"Cancelled", _=>"Unknown"};
}
