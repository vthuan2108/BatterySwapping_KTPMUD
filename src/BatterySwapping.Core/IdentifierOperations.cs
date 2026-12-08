using System.Security.Cryptography;
using BatterySwapping.Contracts;

namespace BatterySwapping.Core;

public sealed class IdentifierOperations(SqlStore store)
{
    public IdentifierRecord Change(int customer, IdentifierRequest request, int actor) => store.Write(db =>
    {
        if (!Guid.TryParse(request.RequestId, out var id) || request.Method is not ("QR" or "RFID") || request.Action is not ("Issue" or "Rotate" or "Revoke"))
            throw new DomainException("Phương thức, thao tác hoặc mã yêu cầu không hợp lệ.",400);
        var old=db.Rows("SELECT * FROM dbo.BssIdentifierAudit WHERE RequestId=@id",("@id",id.ToString())).SingleOrDefault();
        if(old!=null)
        {
            if((int)old["CustomerId"]! != customer || (string)old["Method"]! != request.Method || (string)old["Action"]! != request.Action || (int)old["ActorId"]! != actor)
                throw new DomainException("Mã yêu cầu đã dùng cho thao tác khác.");
            return Read(old);
        }
        string column=request.Method=="QR"?"MaQR":"MaTheRFID";
        var profile=db.Rows($"SELECT k.{column} Code FROM dbo.KhachHang k JOIN dbo.TaiKhoan t ON t.MaTK=k.MaTK WHERE k.MaKH=@c AND t.VaiTro=N'KhachHang' AND t.TrangThai=N'HoatDong'",("@c",customer)).SingleOrDefault()
            ?? throw new DomainException("Không tìm thấy khách hàng đang hoạt động.",404);
        if(request.Action=="Issue" && profile["Code"]!=null)throw new DomainException("Khách đã có mã. Chọn đổi hoặc thu hồi.");
        if(request.Action=="Rotate" && profile["Code"]==null)throw new DomainException("Khách chưa có mã để đổi.");
        string? code=request.Action=="Revoke"?null:$"BSS-{request.Method}-{Convert.ToHexString(RandomNumberGenerator.GetBytes(16))}";
        db.Exec($"UPDATE dbo.KhachHang SET {column}=@code WHERE MaKH=@c; INSERT dbo.BssIdentifierAudit(RequestId,CustomerId,Method,Action,Code,ActorId) VALUES(@id,@c,@m,@a,@code,@actor)",("@code",code),("@c",customer),("@id",id.ToString()),("@m",request.Method),("@a",request.Action),("@actor",actor));
        return Read(db.Rows("SELECT * FROM dbo.BssIdentifierAudit WHERE RequestId=@id",("@id",id.ToString())).Single());
    });
    static IdentifierRecord Read(Dictionary<string,object?> r)=>new((string)r["RequestId"]!,(int)r["CustomerId"]!,(string)r["Method"]!,(string)r["Action"]!,r["Code"] as string,(int)r["ActorId"]!,(DateTimeOffset)r["CreatedAt"]!);
    public List<IdentifierRecord> History(int customer)=>store.Read(db=>db.Rows("SELECT * FROM dbo.BssIdentifierAudit WHERE CustomerId=@c ORDER BY CreatedAt DESC",("@c",customer)).Select(Read).ToList());
}
