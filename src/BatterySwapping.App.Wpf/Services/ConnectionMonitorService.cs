using System.Net.Http;
using System.Net.Http.Json;
using System.Text.Json;
using BatterySwapping.Contracts;

namespace BatterySwapping.App.Services;

public sealed record ConnectionStatus(string Code, string Title, string Message)
{
    public static readonly ConnectionStatus Online = new("online", "Đã kết nối", "Kết nối hệ thống đã phục hồi.");
}

public sealed class ConnectionMonitorService : IDisposable
{
    readonly HttpClient http;
    readonly bool ownsHttp;
    readonly Func<CancellationToken, Task<IReadOnlyList<StationStatus>>> readDevices;
    readonly Func<string> baseUrl;
    readonly CancellationTokenSource lifetime = new();
    ConnectionStatus current = ConnectionStatus.Online;
    bool checking, disposed;
    public event Action<ConnectionStatus>? StatusChanged;

    public ConnectionMonitorService(HttpClient? http = null,
        Func<CancellationToken, Task<IReadOnlyList<StationStatus>>>? readDevices = null, Func<string>? baseUrl = null)
    {
        this.http = http ?? new HttpClient();
        ownsHttp = http == null;
        this.baseUrl = baseUrl ?? (() => BssApi.Url);
        this.readDevices = readDevices ?? ReadDevices;
    }

    static async Task<IReadOnlyList<StationStatus>> ReadDevices(CancellationToken ct)
    {
        var stations = await BssApi.Client.Get<List<BatterySwapping.App.Models.TramPin>>("stations", ct).ConfigureAwait(false);
        return await Task.WhenAll(stations.Select(s => BssApi.Client.Get<StationStatus>(
            $"stations/{Uri.EscapeDataString(s.MaTram)}/status", ct))).ConfigureAwait(false);
    }

    public async Task CheckAsync()
    {
        if (disposed || checking) return;
        checking = true;
        ConnectionStatus next;
        bool reachedBackend = false;
        try
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(lifetime.Token);
            timeout.CancelAfter(TimeSpan.FromSeconds(4));
            var health = await http.GetFromJsonAsync<JsonElement>(baseUrl().TrimEnd('/') + "/health", timeout.Token).ConfigureAwait(false);
            reachedBackend = true;
            if (!health.TryGetProperty("mqtt", out var mqtt) || mqtt.ValueKind != JsonValueKind.True)
                next = new("mqtt", "Mất kết nối MQTT", "Backend vẫn hoạt động nhưng chưa kết nối được broker MQTT. Kiểm tra bộ khởi động BSS và broker cục bộ.");
            else
            {
                var devices = await readDevices(timeout.Token).ConfigureAwait(false);
                var offline = devices.Where(d => !d.Online).Select(d => d.StationId).OrderBy(x => x).ToArray();
                next = offline.Length == 0 ? ConnectionStatus.Online : new("device", "Mất kết nối tủ mô phỏng",
                    "Chưa nhận được dữ liệu thiết bị: " + string.Join(", ", offline) + ". Mở Web3D và chỉ giữ một tab mô phỏng. Nếu chưa kết nối lại, tải lại trang Web3D.");
            }
        }
        catch (InvalidOperationException) when (!disposed && reachedBackend)
        {
            next = new("session", "Không đọc được trạng thái trạm", "Backend vẫn kết nối nhưng không đọc được dữ liệu trạm. Kiểm tra phiên đăng nhập; nếu phiên hết hạn, đăng xuất rồi đăng nhập lại.");
        }
        catch (Exception) when (!disposed)
        {
            next = new("backend", "Mất kết nối backend", "Không kiểm tra được kết nối hệ thống. Kiểm tra server BSS đang chạy. Ứng dụng sẽ tự kiểm tra lại; không gửi lại giao dịch khi chưa rõ kết quả.");
        }
        catch (Exception) when (disposed) { return; }
        finally { checking = false; }
        if (disposed || next == current) return;
        current = next;
        StatusChanged?.Invoke(next);
    }

    public void Dispose()
    {
        if (disposed) return;
        disposed = true;
        lifetime.Cancel();
        if (ownsHttp) http.Dispose();
    }
}
