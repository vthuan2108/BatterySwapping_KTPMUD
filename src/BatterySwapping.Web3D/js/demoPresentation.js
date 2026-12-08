const DemoPresentation=(()=>{
 const $=id=>document.getElementById(id);
 const labels=['Xác thực','Kiểm tra điều kiện','Trả pin cũ','Kiểm tra / Thu phí','Lấy pin mới','Hoàn tất'];
 const journal=DemoGuidance.createJournal(100);const states=new Map();let lastCamera='',autoCamera=true,tab='swap';
 function text(id,value){const e=$(id);if(e&&e.textContent!==value)e.textContent=value;}
 function add(key,message,meta){journal.add(key,message,meta);}
 function init(actions){
  $('guided-steps').replaceChildren(...labels.map((label,i)=>{const li=document.createElement('li');li.textContent=`${i+1}. ${label}`;return li;}));
  for(const name of ['swap','bms'])$('tab-'+name).onclick=()=>{tab=name;actions.setTab(name);};
  $('camera-overview').onclick=actions.overview;
  $('camera-target').onclick=actions.target;
  $('camera-auto').onchange=e=>{autoCamera=e.target.checked;lastCamera='';};
  $('reduced-motion').checked=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches||false;
  DeviceMotion.setReduced($('reduced-motion').checked);
  $('reduced-motion').onchange=e=>DeviceMotion.setReduced(e.target.checked);
  $('device-session').onchange=e=>actions.selectSession(e.target.value);
  $('demo-scenario').onchange=()=>renderScenario();
  $('demo-mqtt-toggle').onclick=actions.toggleMqtt;
  renderScenario();
 }
 function renderScenario(){const [name,body]=DemoScenarios.describe($('demo-scenario')?.value);text('scenario-title',name);text('scenario-help',body);}
 function render(ctx){
  const {st,user,session,physical,backend,mqtt}=ctx;
  tab=ctx.tab||tab;
  document.querySelector('.guided-flow').hidden=tab==='bms';
  for(const [id,ok] of [['backend-state',backend],['mqtt-state',mqtt],['lease-state',st.leased]]){const e=$(id);e.classList.toggle('is-online',!!ok);e.classList.toggle('is-offline',!ok);}
  $('lease-state').classList.remove('is-offline');$('lease-state').classList.toggle('is-readonly',!st.leased);
  text('backend-state',backend?'Backend: kết nối':'Backend: mất kết nối');
  text('mqtt-state',mqtt?'MQTT: kết nối':'MQTT: mất kết nối');
  text('lease-state',st.leased?'Thiết bị: có quyền điều khiển':'Thiết bị: chỉ xem');
  const connection=`${backend}/${mqtt}/${st.leased}`;
  if(states.get(st.id+':connection')!==connection){add(st.id+':connection:'+Date.now(),`Kết nối ${st.id}: ${backend?'API online':'API offline'}, ${mqtt?'MQTT online':'MQTT offline'}, ${st.leased?'có lease':'chỉ xem'}`);states.set(st.id+':connection',connection);}
  const sessions=[...(st.snapshot?.sessions||[])];
  if(session&&!sessions.some(s=>s.id===session.id))sessions.push(session);
  for(const s of sessions){
   const mark=`${s.state}/${s.oldInserted}/${s.charged}`;
   if(states.get(s.id)!==mark){
    const phrase=s.state==='Completed'?'Đã lấy pin mới, phiên hoàn tất':s.state==='NeedsAssistance'?'Phiên cần nhân viên hỗ trợ':s.charged?'Đã thu phí một lần, chờ lấy pin':s.oldInserted?'Đã nhận pin cũ':`Phiên: ${s.state}`;
    add(s.id+':'+mark,phrase,{sessionId:s.id,customerId:s.customerId});states.set(s.id,mark);
   }
  }
  for(const c of st.snapshot?.commands||[]){
   const mark=c.status;
   if(states.get(c.commandId)!==mark){add(c.commandId+':'+mark,`Lệnh ${c.command}: ${({Pending:'đang gửi',Sent:'chờ thiết bị',Completed:'thiết bị đã xác nhận',Failed:'bị từ chối',Unconfirmed:'chưa rõ kết quả',Cancelled:'đã hủy'})[mark]||mark}`,{sessionId:c.sessionId,customerId:sessions.find(s=>s.id===c.sessionId)?.customerId,commandId:c.commandId});states.set(c.commandId,mark);}
  }
  // Keep transition cursors bounded as well as the visible journal.
  if(states.size>600){const keys=[...states.keys()];for(const key of keys.slice(0,states.size-400))states.delete(key);}
  for(const slot of st.slots){const status=slot.isThermalRunaway||slot.isSmokeDetected?'khẩn':slot.temperature>=55?'quá nhiệt':slot.isCooling?'làm mát':'theo dõi';const key=st.id+':thermal:'+slot.id;if(states.get(key)!==status){add(key+':'+Date.now(),`Ngăn #${slot.id}: ${status}`);states.set(key,status);}}
  const own=session&&session.customerId===user?.customerId?session:null;
  const g=DemoGuidance.step(user,own);
  [...($('guided-steps')?.children||[])].forEach((e,i)=>{e.classList.toggle('current',i===g.index);e.classList.toggle('done',i<g.index);if(i===g.index)e.setAttribute('aria-current','step');else e.removeAttribute('aria-current');});
  text('guided-description',g.text);text('guided-wait',!backend||!mqtt?'Đang chờ kết nối':st.motion?'Đang chờ cơ cấu thiết bị':!st.snapshot?.status?.online?'Đang chờ bản tin thiết bị':g.wait);
  const target=DemoGuidance.target(physical);
  text('scene-target',target?`Ngăn mục tiêu #${target} · ${physical.charged?physical.newBatteryId:physical.oldBatteryId}`:'Chọn ngăn để xem thiết bị / BMS');
  for(const name of ['swap','bms']){$('tab-'+name)?.classList.toggle('active',tab===name);$('tab-'+name)?.setAttribute('aria-selected',String(tab===name));}
  const selection=$('device-session');
  if(selection){const list=(st.snapshot?.sessions||[]).filter(s=>!DemoGuidance.ended(s));const signature=JSON.stringify(list.map(s=>[s.id,s.state]));if(selection.dataset.signature!==signature){const empty=document.createElement('option');empty.value='';empty.textContent='Chọn rõ phiên thiết bị cần thao tác';selection.replaceChildren(empty,...list.map(s=>{const o=document.createElement('option');o.value=s.id;o.textContent=`${s.id.slice(0,8)} · ${s.state} · ngăn ${DemoGuidance.target(s)}`;return o;}));selection.dataset.signature=signature;}selection.value=st.toolSessionId||'';}
  $('camera-target').disabled=!target;
  const cameraKey=physical?`${st.id}/${physical.id}/${target}/${physical.state}`:'';
  if(autoCamera&&target&&cameraKey!==lastCamera&&!st.motion){lastCamera=cameraKey;ctx.focus(target);}
  CabinetModel.setTarget?.(st.id,target);
  const log=$('demo-journal');if(log){const visible=journal.entries.filter(e=>!user||!e.sessionId||e.customerId===user.customerId);const sig=visible.map(e=>e.key).join('|');if(log.dataset.signature!==sig){log.replaceChildren(...visible.map(e=>{const li=document.createElement('li');const title=document.createElement('div');title.textContent=`${new Date(e.time).toLocaleTimeString('vi-VN')} · ${e.text}`;const details=document.createElement('details');const summary=document.createElement('summary');summary.textContent='Chi tiết';const body=document.createElement('code');body.textContent=`${e.time}${e.sessionId?' · sessionId '+e.sessionId:''}${e.commandId?' · commandId '+e.commandId:''}`;details.append(summary,body);li.append(title,details);return li;}));log.dataset.signature=sig;}}
 }
 return {init,render,add};
})();
