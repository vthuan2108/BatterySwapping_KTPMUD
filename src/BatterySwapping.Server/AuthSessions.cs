using System.Collections.Concurrent;
using System.Security.Cryptography;
using BatterySwapping.Contracts;

namespace BatterySwapping.Server;
public sealed class AuthSessions
{
    readonly ConcurrentDictionary<string,(UserInfo User,DateTimeOffset Until)> sessions=new();
    readonly ConcurrentDictionary<string,(string Parent,DateTimeOffset Until)> tickets=new();
    public BrowserTicket IssueTicket(string parent)
    {
        if(Get(parent)==null)throw new BatterySwapping.Core.DomainException("Vui lòng đăng nhập lại.",401);
        foreach(var e in tickets.Where(p=>p.Value.Until<DateTimeOffset.UtcNow))tickets.TryRemove(e.Key,out _);
        string ticket=Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
        var until=DateTimeOffset.UtcNow.AddSeconds(60);tickets[Key(ticket)]=(parent,until);
        return new(ticket,until);
    }
    public UserInfo ConsumeTicket(string ticket)
    {
        if(string.IsNullOrWhiteSpace(ticket)||ticket.Length!=64||!ticket.All(Uri.IsHexDigit))
            throw new BatterySwapping.Core.DomainException("Vé mở Web3D không hợp lệ.",401);
        if(!tickets.TryRemove(Key(ticket),out var found)||found.Until<=DateTimeOffset.UtcNow||Get(found.Parent) is not UserInfo user)
            throw new BatterySwapping.Core.DomainException("Vé mở Web3D đã hết hạn hoặc đã sử dụng. Mở lại từ ứng dụng.",401);
        return user;
    }
    public string Create(UserInfo user)
    {
        foreach(var e in sessions.Where(p=>p.Value.Until<DateTimeOffset.UtcNow)) sessions.TryRemove(e.Key,out _);
        string token=Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
        sessions[Key(token)]=(user,DateTimeOffset.UtcNow.AddHours(8));return token;
    }
    static string Key(string token)=>Convert.ToHexString(SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(token)));
    public UserInfo? Get(string token)=> sessions.TryGetValue(Key(token),out var s) && s.Until>DateTimeOffset.UtcNow ? s.User : null;
    public void Remove(string token)=>sessions.TryRemove(Key(token),out _);
}
public record Roles(params string[] Names);
