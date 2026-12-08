using System.Security.Cryptography;
using System.Text;

namespace BatterySwapping.Client;

// Only random request IDs and a fingerprint are persisted, never request bodies or credentials.
public sealed class PersistentRequestKeys(string directory)
{
    string PathFor(string operation)=>Path.Combine(directory,Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(operation)))+".key");
    public string Get(string operation)
    {
        Directory.CreateDirectory(directory);string path=PathFor(operation);
        if(File.Exists(path))return Read(path);
        string key=Guid.NewGuid().ToString();
        try
        {
            using var file=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None);
            using var writer=new StreamWriter(file);writer.Write(key);writer.Flush();file.Flush(true);return key;
        }
        catch(IOException) when(File.Exists(path)){return Read(path);}
    }
    static string Read(string path)
    {
        string key="";
        for(int attempt=0;attempt<10;attempt++)
        {
            try{key=File.ReadAllText(path);break;}
            catch(IOException) when(attempt<9){Thread.Sleep(10);}
        }
        if(!Guid.TryParse(key,out _))throw new InvalidOperationException("Mã yêu cầu cục bộ chưa đọc được. Không tạo yêu cầu mới; kiểm tra trạng thái trước khi thử lại.");
        return key;
    }
    public void Complete(string operation)=>File.Delete(PathFor(operation));
}
