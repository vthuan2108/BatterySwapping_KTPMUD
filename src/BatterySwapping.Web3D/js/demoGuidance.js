/* Presentation selectors only. The server session remains the business authority. */
const DemoGuidance=(()=>{
  const ended=s=>['Completed','Cancelled','Expired','Returned'].includes(s?.state);
  function selectSession(sessions,user,selectedId,stationId){
    const available=(sessions||[]).filter(s=>s.stationId===stationId);
    if(user)return available.find(s=>s.customerId===user.customerId&&!ended(s))||available.find(s=>s.customerId===user.customerId&&s.id===selectedId)||null;
    return selectedId?available.find(s=>s.id===selectedId&&!ended(s))||null:null;
  }
  function target(s){return !s||ended(s)?null:s.charged?s.receiveSlot:s.returnSlot;}
  function stationReady(st,backend,mqtt){return !!(backend&&mqtt&&st?.leased&&!st.resetting&&st.snapshot?.status?.online);}
  function ejectConfirmed(s,commands){return !!s?.charged&&(commands||[]).some(c=>c.sessionId===s.id&&c.command==='EJECT_BATTERY'&&c.status==='Completed');}
  function step(user,s){
    if(!user&&!s)return {index:0,wait:'Khách hàng',text:'Mở Kiosk và xác thực để bắt đầu.'};
    if(!s)return {index:1,wait:'Khách hàng',text:'Kiểm tra pin đang giữ, phí và ví trước khi xác nhận.'};
    if(s.state==='Completed')return {index:5,wait:'Đã hoàn tất',text:'Thiết bị đã xác nhận lấy pin mới và đóng cửa.'};
    if(['Cancelled','Expired','Returned'].includes(s.state))return {index:1,wait:'Phiên đã kết thúc',text:s.note||'Tài sản được đối soát theo kết quả tại backend.'};
    if(s.state==='NeedsAssistance')return {index:s.charged?4:3,wait:'Nhân viên hỗ trợ',text:s.note||'Giữ phiên và tài sản. Đối soát lệnh trước khi tiếp tục.'};
    if(s.state.startsWith('Closing'))return {index:2,wait:'Thiết bị',text:'Đang chờ xác nhận ngăn trống và cửa đóng trước khi kết thúc.'};
    if(s.state==='ReturningOldBattery')return {index:2,wait:'Khách hàng',text:`Nhận lại ${s.oldBatteryId} tại ngăn #${s.returnSlot}, sau đó đóng cửa.`};
    if(s.charged)return {index:4,wait:'Thiết bị / Khách hàng',text:`Chờ cấp và lấy ${s.newBatteryId} tại ngăn #${s.receiveSlot}.`};
    if(s.oldInserted)return {index:3,wait:'Backend',text:'Đã nhận pin cũ; đang kiểm tra BMS và đối soát phí.'};
    return {index:2,wait:'Thiết bị / Khách hàng',text:`Chờ mở ngăn #${s.returnSlot}, trả đúng pin ${s.oldBatteryId} và đóng cửa.`};
  }
  function createJournal(limit=100){
    const entries=[];const seen=new Set();
    return {entries,add(key,text,meta={}){if(seen.has(key))return;seen.add(key);entries.unshift({key,text,time:new Date().toISOString(),...meta});if(entries.length>limit){seen.delete(entries.pop().key);}}};
  }
  return {selectSession,target,step,createJournal,ended,ejectConfirmed,stationReady};
})();
if(typeof module!=='undefined')module.exports=DemoGuidance;
