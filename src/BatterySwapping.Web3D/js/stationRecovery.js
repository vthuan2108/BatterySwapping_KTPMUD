const StationRecovery=(()=>{
 let context,staffToken=null,staff=null,busy=false,loading=false,loadedFor='',lastLoad=0,orders=[],alerts=[],inventory=[],commands=[],trackedCommand=null;
 const $=id=>document.getElementById(id);
 function describe(snapshot,slot){
  const stopped=!!snapshot?.operatingState&&snapshot.operatingState!=='HoatDong',online=!!snapshot?.status?.online;
  const cooldown=snapshot?.cooldowns?.find(c=>c.slotNumber===slot&&!c.clearedAt);
  let text=!online?'Thiết bị chưa online: giữ Web3D mở và chờ MQTT/lease; chưa thể xác nhận phục hồi.':stopped?'Trạm đang dừng / bảo trì: vẫn xem BMS và xử lý sự cố được; chưa phục vụ đổi pin.':'Trạm đang hoạt động. Chọn ngăn cần xử lý hoặc xem phiếu bên dưới.';
  if(cooldown){const seconds=Math.max(0,Math.ceil((Date.parse(cooldown.unlockAfter)-Date.now())/1000));text+=` Ngăn #${slot} đang cách ly làm mát; còn ít nhất ${seconds}s. Cần dưới 35°C ổn định 10 giây và ACK. Pin khói/thu hồi phải thay, không reset.`;}
  const target=snapshot?.slots?.find(n=>n.soThuTu===slot),thermal=snapshot?.thermalStates?.find(t=>t.batteryId===target?.maPinHienTai);
  if(thermal?.permanentLock||thermal?.emergencyShutdown)text+=' Pin '+target.maPinHienTai+' đã bị khóa thu hồi: phải thay pin kho, không reset để tái sử dụng.';
  const warm=(snapshot?.slots||[]).filter(n=>Number(n.nhietDo)>=35);
  if(stopped&&warm.length)text+=' Chưa khôi phục được: '+warm.map(n=>`ngăn #${n.soThuTu} ${Number(n.nhietDo).toFixed(1)}°C`).join(', ')+'. Chọn ngăn và bật quạt trong Công cụ demo, chờ dưới 35°C; không mở khóa để làm mát.';
  return {stopped,online,text};
 }
 async function request(path,method='GET',body,auth=staffToken){
  const response=await fetch('/api/v1/'+path,{method,headers:{'Content-Type':'application/json',...(auth?{Authorization:'Bearer '+auth}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const raw=response.status===204?'':await response.text();let data=null;try{data=raw?JSON.parse(raw):null;}catch{}
  if(!response.ok){if(response.status===401&&auth===staffToken){staffToken=null;staff=null;}throw Error(data?.error||(response.status===403?"Tài khoản không có quyền thực hiện thao tác này. Khôi phục sau khói/reset khóa nhiệt cần Admin.":`Server trả lỗi ${response.status}`));}return data;
 }
 function buildDemoReport(action,c,note=''){
  const pin=c.snapshot?.slots?.find(n=>n.soThuTu===c.slot)?.maPinHienTai||'ngăn trống';
  const names={RESET_ALARM:'reset lỗi nhiệt',REPLACE_BATTERY:'thay và thu hồi pin',RESTORE_STATION:'khôi phục trạm',UNLOCK_MAINTENANCE:'mở khóa bảo trì',RESOLVE_ALERT:'đóng cảnh báo'};
  const cleanNote=String(note).replace(/Nguyên nhân:|Thao tác:|Kết quả:/g,'').replace(/\s+/g,' ').trim().slice(0,300);
  return `Nguyên nhân: Yêu cầu xử lý trong mô phỏng tại ${c.id}, ngăn ${c.slot}, pin ${pin}.\nThao tác: Nhân viên yêu cầu ${names[action]||action} qua Web3D.${cleanNote?' Ghi chú: '+cleanNote:''}\nKết quả: Chưa kết luận an toàn hoặc hoàn thành; chờ backend kiểm tra điều kiện và phản hồi thiết bị. Đây là nhật ký mô phỏng, không phải biên bản kiểm định thực tế.`;
 }

 function message(text){$('recovery-status').textContent=text;}
 function key(operation){const name='bss-recovery:'+staff.id+':'+operation;let value=localStorage.getItem(name);if(!value){value=crypto.randomUUID();localStorage.setItem(name,value);}return {name,value};}
 async function act(action){if(busy)return;busy=true;render();try{await action();await load(true);}catch(e){message(e.message);}finally{busy=false;render();}}
 function optionList(select,rows,label){const previous=select.value;select.replaceChildren(new Option('Chọn rõ mục cần xử lý',''));for(const row of rows)select.add(new Option(label(row),row.id));if(rows.some(r=>String(r.id)===previous))select.value=previous;}
 async function load(force=false){
  if(!staff||loading)return;const c=context();if(!force&&loadedFor===c.id&&Date.now()-lastLoad<2000)return;loading=true;
  try{
   const [a,m,i,cmd]=await Promise.all([request('alerts'),request('maintenance'),request('inventory'),request('commands')]);
   if(context().id!==c.id)return;
   alerts=a.filter(x=>x.MaTram===c.id&&!x.DaXuLy);orders=m.filter(x=>x.stationId===c.id);inventory=i;commands=cmd.filter(x=>x.stationId===c.id);loadedFor=c.id;lastLoad=Date.now();
   optionList($('recovery-alert'),alerts.map(a=>({...a,id:a.MaCB})),a=>`#${a.MaCB} • ngăn ${a.MaNgan??'?'} • ${a.LoaiCanhBao}`);
   optionList($('recovery-order'),orders,o=>`${o.id.slice(0,8)} • #${o.slotNumber} • ${o.action} • ${o.status}`);
   const stock=inventory.filter(p=>p.location==='Warehouse'&&!p.reserved);
   optionList($('recovery-battery'),stock.map(p=>({...p,id:p.batteryId})),p=>p.batteryId);
   $('recovery-stock-help').textContent=stock.length?'Chọn pin kho đúng loại; backend kiểm tra lại BMS và giữ chỗ khi tạo phiếu.':'Chưa có pin kho rảnh. Admin đăng ký pin mô phỏng riêng bên dưới hoặc chuẩn bị kho trên WPF; không thể thay khi chưa có tài sản.';
   if(trackedCommand){const latest=commands.find(c=>c.commandId===trackedCommand.id);if(latest&&latest.status!==trackedCommand.status){trackedCommand.status=latest.status;if(latest.status==='Completed')message(latest.command==='RESTORE_STATION'?`Trạm đã được thiết bị xác nhận khôi phục. Lệnh ${latest.commandId}: Completed.`:`Thiết bị đã xác nhận lệnh ${latest.commandId}: Completed. Thay pin không tự khôi phục toàn trạm; kiểm tra cảnh báo và số liệu trước bước tiếp theo.`);else if(['Failed','Cancelled','Unconfirmed'].includes(latest.status))message(`Lệnh ${latest.commandId}: ${latest.status}. ${latest.status==='Unconfirmed'?'Chưa rõ kết quả; giữ tài sản và chờ đối soát, không tạo lại lệnh.':'Kiểm tra phiếu và thiết bị; chỉ gửi lại phiếu Failed rõ ràng.'}`);}}
   $('recovery-tracking').textContent=commands.slice(0,6).map(c=>`${c.command} • ${c.status} • ${c.commandId.slice(0,8)}`).join('\n')||'Chưa có lệnh tại trạm.';
  }catch(e){message(e.message);}finally{loading=false;render();}
 }
 function render(){
  if(!context)return;const c=context(),d=describe(c.snapshot,c.slot);
  $('recovery-summary').textContent=d.text;
  $('recovery-target').textContent=`Trạm ${c.id} • Ngăn #${c.slot} • Pin ${c.snapshot?.slots?.find(n=>n.soThuTu===c.slot)?.maPinHienTai||'trống'}`;
  $('recovery-login').hidden=!!staff;$('recovery-controls').hidden=!staff;
  $('recovery-user').textContent=staff?`${staff.name} (${staff.role}) — phiên nhân viên riêng, không đổi tài khoản khách.`:'Đăng nhập Admin/Kỹ thuật viên để xử lý; trạm dừng không ngăn truy cập bảo trì.';
  for(const id of ['recovery-reset','recovery-replace','recovery-unlock','recovery-restore','recovery-resolve','recovery-retry'])$(id).disabled=busy||!staff||!d.online||!c.leased||!c.connected||loadedFor!==c.id;
  $('recovery-logout').disabled=busy;
  $('recovery-stock-form').hidden=staff?.role!=='Admin';
  $('recovery-stock-create').disabled=busy||staff?.role!=='Admin';
 }
 function init(getContext){context=getContext;
  $('recovery-login').onsubmit=async e=>{e.preventDefault();await act(async()=>{const login=await request('auth/login','POST',{username:$('recovery-username').value,password:$('recovery-password').value},null);$('recovery-password').value='';if(!['Admin','KyThuatVien'].includes(login.user.role)){await request('auth/logout','POST',{},login.token);throw Error('Khu vực này chỉ dành cho Admin/Kỹ thuật viên.');}staffToken=login.token;staff=login.user;loadedFor='';message('Đã đăng nhập nhân viên. Chọn ngăn, xem cảnh báo và tạo phiếu xử lý.');});};
  $('recovery-logout').onclick=()=>act(async()=>{await request('auth/logout','POST',{});staffToken=null;staff=null;message('Đã đăng xuất nhân viên.');});
  $('recovery-refresh').onclick=()=>act(()=>load(true));
  const inspection=action=>buildDemoReport(action,context(),$('recovery-note').value);
  for(const [id,action] of [['recovery-reset','RESET_ALARM'],['recovery-replace','REPLACE_BATTERY']])$(id).onclick=()=>act(async()=>{
   const c=context(),inspectionReport=inspection(action),newBatteryId=action==='REPLACE_BATTERY'?$('recovery-battery').value:null;
   if(action==='REPLACE_BATTERY'&&!newBatteryId)throw Error('Chọn pin có sẵn trong kho; nếu không có, chuẩn bị pin kho trên WPF Admin.');
   const oldBattery=c.snapshot?.slots?.find(n=>n.soThuTu===c.slot)?.maPinHienTai;
   const operation=key(`${c.id}:${c.slot}:${oldBattery}:${action}:${newBatteryId}:${inspectionReport}`);
   const order=await request('maintenance','POST',{stationId:c.id,slotNumber:c.slot,action,newBatteryId,note:inspectionReport,inspectionReport,requestId:operation.value});
   trackedCommand={id:order.commandId,status:order.status};
   localStorage.removeItem(operation.name);
   message(`Phiếu ${order.id}: ${order.status}; lệnh ${order.commandId}. ${action==='REPLACE_BATTERY'?'Chờ lệnh đến thiết bị rồi bấm Tháo/lắp pin mô phỏng bên dưới.':'Chờ thiết bị và telemetry an toàn; chưa phải đã mở khóa.'}`);
  });
  for(const [id,command] of [['recovery-unlock','UNLOCK_MAINTENANCE'],['recovery-restore','RESTORE_STATION']])$(id).onclick=()=>act(async()=>{
   const c=context(),inspectionReport=inspection(command);
   const waiting=commands.find(x=>x.command===command&&['Pending','Sent','Unconfirmed'].includes(x.status));
   if(waiting)throw Error(`Lệnh ${waiting.commandId} đang ${waiting.status}; làm mới để đối soát, không gửi trùng.`);
   const cmd=await request(`stations/${c.id}/commands`,'POST',{command,slotNumber:c.slot,inspectionReport});commands.unshift(cmd);trackedCommand={id:cmd.commandId,status:cmd.status};message(`Lệnh ${cmd.commandId}: ${cmd.status}. Chờ ACK; chỉ Completed mới là thực hiện xong.`);
  });
  $('recovery-stock-create').onclick=()=>act(async()=>{
   const maPin=$('recovery-stock-id').value.trim(),soC=Number($('recovery-stock-soc').value),soH=Number($('recovery-stock-soh').value),nhietDo=Number($('recovery-stock-temp').value);
   if(!/^[A-Za-z0-9_-]{1,20}$/.test(maPin)||!Number.isFinite(soC)||soC<90||soC>100||!Number.isFinite(soH)||soH<80||soH>100||!Number.isFinite(nhietDo)||nhietDo< -30||nhietDo>=35)throw Error('Mã pin 1–20 ký tự chữ/số/gạch; SoC 90–100, SoH 80–100, nhiệt từ -30 đến dưới 35°C.');
   const policy=await request('policy');await request('batteries','POST',{maPin,loaiPin:policy.supportedBatteryType,dungLuongThietKe:30,soC,soH,nhietDo,dienAp:67.2+12.8*soC/100,dongDien:0,soLanSac:0,trangThai:'KhaDung'});
   message(`Đã đăng ký ${maPin} trong kho mô phỏng. Chọn pin này và tạo phiếu thay; chưa thay pin tại tủ.`);
  });
  $('recovery-resolve').onclick=()=>act(async()=>{const id=$('recovery-alert').value;if(!id)throw Error('Chọn cảnh báo cần đóng.');await request(`alerts/${id}/resolve`,'POST',{note:inspection("RESOLVE_ALERT")});message('Backend đã xác nhận đóng cảnh báo. Trạm vẫn dừng đến khi lệnh khôi phục được ACK.');});
  $('recovery-retry').onclick=()=>act(async()=>{const id=$('recovery-order').value,order=orders.find(x=>x.id===id);if(!order||order.status!=='Failed')throw Error('Chỉ chọn phiếu Failed đã có phản hồi rõ ràng; không gửi lại lệnh chưa rõ kết quả.');const next=await request(`maintenance/${id}/retry`,'POST',{});message(`Phiếu ${next.id} chờ ACK lệnh ${next.commandId}.`);});
 }
 function update(){render();load();}
 return {init,update,describe,buildDemoReport};
})();
