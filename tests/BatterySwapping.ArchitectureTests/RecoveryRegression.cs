using BatterySwapping.Core;
using BatterySwapping.Contracts;

internal static class RecoveryRegression
{
    public static void Run()
    {
        var store=new SqlStore(@"Server=.\SQLEXPRESS;Database=BssArchitectureTests_20261121;Trusted_Connection=True;TrustServerCertificate=True;");
        string suffix=Guid.NewGuid().ToString("N")[..8],station="REC-"+suffix,old="RO-"+suffix,fresh="RN-"+suffix;
        int customer=store.Write(db=>{
            db.Exec("INSERT dbo.TramPin(MaTram,TenTram,DiaChi,SoLuongNgan) VALUES(@s,N'Recovery test',N'Test DB only',2); INSERT dbo.Pin(MaPin,SoC,SoH,NhietDo,TrangThai) VALUES(@old,20,90,30,N'DangSuDung'),(@new,95,95,30,N'DaDay'); INSERT dbo.NganTu(MaTram,SoThuTu,MaPinHienTai,TrangThaiNgan) VALUES(@s,1,NULL,N'Trong'),(@s,2,@new,N'CoPin'); INSERT dbo.BssDevices VALUES(@s,'test','test',SYSDATETIMEOFFSET(),1)",("@s",station),("@old",old),("@new",fresh));
            return Convert.ToInt32(db.Scalar("INSERT dbo.KhachHang(HoTen,SoDienThoai,BienSoXe,SoDuVi,MaPinDangMuon) VALUES(N'Recovery',@phone,'TEST',100000,@p);SELECT CAST(SCOPE_IDENTITY() AS int)",("@phone",station),("@p",old)));
        });
        var engine=new BssEngine(store);SwapSession? session=null;
        try
        {
            session=engine.Start(customer,new StartSwap(station,Guid.NewGuid().ToString()));
            long sequence=1;
            var slots=new[]{new SlotTelemetry(1,null,0,0,25,0,0,false,false,false),new SlotTelemetry(2,fresh,95,95,30,74,0,false,false,false)};
            void Send(string ev,DeviceCommand? cmd=null,bool success=true){engine.Receive(new DeviceMessage(1,station,"test",Guid.NewGuid().ToString("N"),++sequence,DateTimeOffset.UtcNow,ev,cmd?.CommandId,session.Id,cmd?.SlotNumber??1,cmd?.BatteryId??old,success,slots));}
            var unlock=engine.ClaimCommand()!;Check(unlock.Command=="UNLOCK_SLOT"&&unlock.SessionId==session.Id,"test unlock belongs to exact session");
            slots[0]=slots[0] with{IsDoorOpen=true};Send("ACK",unlock);
            slots[0]=slots[0] with{BatteryId=old,Soc=20,Soh=90,Temperature=30,Voltage=70,IsDoorOpen=false};Send("OLD_INSERTED");
            session=engine.GetSession(session.Id)!;Check(session.Charged,"old receipt really charges the session");
            var command=engine.ClaimCommand()!;Check(command.Command=="EJECT_BATTERY"&&command.SessionId==session.Id,"charged session issues dispensing command");Send("ACK",command,false);
            session=engine.GetSession(session.Id)!;Check(session.State=="NeedsAssistance","failed device ACK requires assistance");
            void Status(string state){command.Status=state;store.Write(db=>db.Exec("UPDATE dbo.BssCommands SET Status=@state,Payload=@p WHERE Id=@id; UPDATE dbo.BssDevices SET LastSeen=SYSDATETIMEOFFSET() WHERE StationId=@s",("@state",state),("@p",BssEngine.Serialize(command)),("@id",command.CommandId),("@s",station)));}
            store.Write(db=>db.Exec("UPDATE dbo.Pin SET SoH=40 WHERE MaPin=@new",("@new",fresh)));
            bool denied=false;try{engine.Resume(session.Id);}catch(DomainException){denied=true;}
            Check(denied,"retry dispensing rechecks SoH, not only temperature");
            store.Write(db=>db.Exec("UPDATE dbo.Pin SET SoH=95 WHERE MaPin=@new",("@new",fresh)));
            foreach(string state in new[]{"Sent","Unconfirmed"})
            {
                Status(state);engine.Resume(session.Id);engine.Resume(session.Id);
                Check(engine.Commands(station).Count(c=>c.Command=="QUERY_STATUS"&&c.BatteryId==command.CommandId)==1,"repeated reconciliation uses one pending query for "+state);
            }
            Status("Completed");Check(engine.Resume(session.Id).State=="Dispensing","completed dispense ACK resumes waiting for collection, not completed swap");
            session.State="NeedsAssistance";store.Write(db=>db.Exec("UPDATE dbo.BssSessions SET Payload=@p WHERE Id=@id",("@p",BssEngine.Serialize(session)),("@id",session.Id)));Status("Failed");
            Check(engine.Resume(session.Id).State=="Dispensing","safe DangCap battery can retry only within its charged reservation");
            Check(!store.Read(db=>BatteryAvailability.Rows(db,station)).Any(r=>(string)r["MaPinHienTai"]! ==fresh),"DangCap stays excluded from new allocations and counters");
            Check(!store.Read(db=>BatteryAvailability.Rows(db,station,Guid.NewGuid().ToString())).Any(r=>(string)r["MaPinHienTai"]! ==fresh),"another reservation owner cannot reuse DangCap battery");
            Check(engine.Commands(station).Count(c=>c.Command=="EJECT_BATTERY")==2,"failed dispense adds exactly one deliberate retry");
            Check(store.Read(db=>Convert.ToDecimal(db.Scalar("SELECT SoDuVi FROM dbo.KhachHang WHERE MaKH=@c",("@c",customer))))==75000,"reconciliation never charges a second fee");
        }
        finally
        {
            store.Write(db=>db.Exec("DELETE dbo.LichSuDoiPin WHERE MaKH=@c; DELETE dbo.BssReservations WHERE SessionId IN(SELECT Id FROM dbo.BssSessions WHERE StationId=@s); DELETE dbo.BssSessions WHERE StationId=@s; DELETE dbo.BssCommands WHERE StationId=@s; DELETE dbo.BssDevices WHERE StationId=@s; DELETE dbo.NganTu WHERE MaTram=@s; DELETE dbo.KhachHang WHERE MaKH=@c; DELETE dbo.Pin WHERE MaPin IN(@old,@new); DELETE dbo.TramPin WHERE MaTram=@s",("@s",station),("@c",customer),("@old",old),("@new",fresh)));
        }
    }
    static void Check(bool ok,string name){if(!ok)throw new Exception("FAIL "+name);Console.WriteLine("PASS "+name);}
}
