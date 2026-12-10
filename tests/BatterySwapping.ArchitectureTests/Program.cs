using BatterySwapping.Core;
using BatterySwapping.Contracts;

var initialCc = SimulationCharging.Initial(50,100,30,false);
Check(initialCc.Current == 15 && initialCc.Voltage == 77.1m,"reset CC snapshot matches 23S LFP profile");
var initialCv = SimulationCharging.Initial(99.4m,100,30,false);
Check(Math.Abs(initialCv.Current - 12.075m) < .000001m && initialCv.Voltage == 83.95m,
    "reset CV snapshot limits voltage and tapers current");
Check(SimulationCharging.Initial(50,100,10,false).Current == 5,
    "small battery respects half-C charging limit");
Check(SimulationCharging.Initial(50,100,30,true).Current == 0,
    "isolated reset never starts charging");

var hash = Passwords.Hash("123456");
Check(hash != Passwords.Hash("123456"), "salt is random");
Check(Passwords.Verify("123456", hash), "PBKDF2 roundtrip");
Check(!Passwords.Verify(hash, hash), "hash is not a password");
Check(!Passwords.Verify("bad", hash), "wrong password denied");
Check(!SafetyInspection.IsComplete("Đã kiểm tra an toàn"),"generic note cannot replace structured inspection");
Check(!SafetyInspection.IsComplete("Nguyên nhân: \nThao tác: \nKết quả: "),"empty inspection template rejected");
Check(SafetyInspection.IsComplete("Nguyên nhân: Tăng nhiệt lặp lại\nThao tác: Đo kiểm và cách ly\nKết quả: Số đo ổn định đủ thời gian"),"structured inspection accepted");

if(args.Contains("--business") || args.Contains("--wallet")) BusinessRegression.Run();
if(args.Contains("--cooldown")) CooldownRegression.Run();
if(args.Contains("--simulation")) SimulationRegression.Run();
static void Check(bool condition, string name) { if (!condition) throw new Exception(name); Console.WriteLine("PASS " + name); }
