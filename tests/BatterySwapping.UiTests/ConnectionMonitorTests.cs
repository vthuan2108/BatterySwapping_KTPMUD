using System.Net;
using System.Net.Http;
using BatterySwapping.App.Services;
using BatterySwapping.Contracts;

internal static class ConnectionMonitorTests
{
    public static void RunWindow()
    {
        bool broker=false;
        using var http=new HttpClient(new Handler(()=>new HttpResponseMessage(HttpStatusCode.OK){Content=new StringContent("{\"mqtt\":"+(broker?"true":"false")+"}")}));
        using var monitor=new ConnectionMonitorService(http,_=>Task.FromResult<IReadOnlyList<StationStatus>>(Array.Empty<StationStatus>()),()=>"http://localhost");
        var window=new BatterySwapping.App.MainWindow(connectionMonitor:monitor);
        try
        {
            window.Show();
            PumpUntil(()=>window.OwnedWindows.OfType<BatterySwapping.App.Views.Dialogs.ConnectionLostWindow>().Count()==1);
            Check(true,"loaded WPF main window shows a single connection popup");
            monitor.CheckAsync().GetAwaiter().GetResult();
            Check(window.OwnedWindows.Count==1,"repeated polling does not stack WPF popups");
            broker=true;monitor.CheckAsync().GetAwaiter().GetResult();
            PumpUntil(()=>window.OwnedWindows.Count==0);
            Check(true,"live WPF popup closes automatically after recovery");
        }
        finally {window.Close();}
    }

    static void PumpUntil(Func<bool> done)
    {
        var frame=new System.Windows.Threading.DispatcherFrame();
        var timeout=DateTime.UtcNow.AddSeconds(5);
        var timer=new System.Windows.Threading.DispatcherTimer{Interval=TimeSpan.FromMilliseconds(20)};
        timer.Tick+=(_,_)=>{if(done()||DateTime.UtcNow>=timeout)frame.Continue=false;};
        timer.Start();
        try{System.Windows.Threading.Dispatcher.PushFrame(frame);}finally{timer.Stop();}
        if(!done())throw new Exception("WPF connection popup did not reach the expected state");
    }

    public static async Task Run()
    {
        bool broker=true, device=true, backend=true, authenticated=true;
        using var http=new HttpClient(new Handler(()=>backend
            ? new HttpResponseMessage(HttpStatusCode.OK){Content=new StringContent("{\"mqtt\":"+(broker?"true":"false")+"}")}
            : throw new HttpRequestException("offline")));
        using var monitor=new ConnectionMonitorService(http,
            _=>authenticated ? Task.FromResult<IReadOnlyList<StationStatus>>(new[]{new StationStatus("TEST",device,null,null)}) : throw new InvalidOperationException("401"),
            ()=>"http://localhost");
        var states=new List<string>();
        monitor.StatusChanged+=state=>states.Add(state.Code);
        await monitor.CheckAsync();
        Check(states.Count==0,"healthy connection has no popup");
        broker=false;await monitor.CheckAsync();await monitor.CheckAsync();
        Check(states.SequenceEqual(new[]{"mqtt"}),"repeated connection checks produce one MQTT warning");
        broker=true;device=false;await monitor.CheckAsync();
        Check(states.Last()=="device","device disconnect is distinct from backend failure");
        device=true;await monitor.CheckAsync();
        Check(states.Last()=="online","connection recovery clears the warning");
        backend=false;await monitor.CheckAsync();await monitor.CheckAsync();
        Check(states.Count(x=>x=="backend")==1,"backend outage produces one warning");
        backend=true;await monitor.CheckAsync();
        Check(states.Last()=="online","backend reconnection restores the online state");
        authenticated=false;await monitor.CheckAsync();
        Check(states.Last()=="session","expired login is not reported as a backend disconnection");
        authenticated=true;await monitor.CheckAsync();
        monitor.Dispose();backend=false;await monitor.CheckAsync();
        Check(states.Last()=="online","closed monitor cannot reopen a popup");
    }
    static void Check(bool ok,string message){if(!ok)throw new Exception(message);Console.WriteLine("PASS "+message);}
    sealed class Handler(Func<HttpResponseMessage> respond):HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,CancellationToken ct)=>Task.FromResult(respond());
    }
}
