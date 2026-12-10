const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
let now=Date.now();
const RealDate=Date;
class TestDate extends RealDate {constructor(...args){super(...(args.length?args:[now]));} static now(){return now;}}
global.Date=TestDate;
const Bms = require('../../src/BatterySwapping.Web3D/js/bmsModel.js');
const sent=[];
const leds=[],alarms=[],smokeStarts=[],smokeStops=[];
function element(){return {dataset:{},style:{},classList:{toggle(){}},replaceChildren(...children){this.children=children;},setAttribute(){}};}
const elements={};const storage=new Map();
const context={Date:TestDate,URLSearchParams,location:{search:''},localStorage:{getItem(k){return storage.get(k)||null;},setItem(k,v){storage.set(k,v);},removeItem(k){storage.delete(k);}},sessionStorage:{getItem(){return null;},removeItem(){}},document:{getElementById(id){return elements[id]??=element();},createElement:element},MqttSync:{connected(){return true;},publish(...args){sent.push(args);}},BmsModel:Bms,CabinetModel:{setBatteryPresence(){},setBatteryEjected(){},setSlotLedColor(...args){leds.push(args);},updateBatteryDisplay(){},setAlarmLight(...args){alarms.push(args);},getStation(){return {slots:[{slotId:1,smokeAnchor:{x:0,y:0,z:0}}]};}},ParticleSystem:{isOverheating(){return false;},startOverheat(...args){smokeStarts.push(args);},stopOverheat(...args){smokeStops.push(args);}}};
vm.createContext(context);
let source=fs.readFileSync('src/BatterySwapping.Web3D/js/simulatorController.js','utf8');
source=source.replace('let backend = false;','let backend = true;');
source=source.replace('return { init };','return {init, test:{handleCommand,returnOld,stationData,updateSafety,syncCooldowns,insertOld,takeNew,tick,resetSimulation,initializeSimulation,snapshotRefresh,render,visuals}};');
vm.runInContext(source+'\nglobalThis.controller=SimulatorController;',context);
const {handleCommand,returnOld,stationData,updateSafety,syncCooldowns,insertOld,takeNew,tick,resetSimulation,snapshotRefresh,render,visuals}=context.controller.test;
const st=stationData['TRAM-BK01'];st.leased=true;
const slot={id:1,batteryId:'OLD',hasBattery:true,soc:20,soh:85,temperature:65,current:0,voltage:70,isLocked:true,isOverheated:true};
st.slots=[slot];st.snapshot={status:{online:true},sessions:[],batteries:[{maPin:'NEW',soC:91,soH:87,nhietDo:29,dienAp:74}]};
handleCommand({stationId:st.id,commandId:'reset',command:'RESET_ALARM',slotNumber:1,batteryId:'OLD'});
assert.equal(slot.temperature,65,'reset does not invent an ambient temperature');
assert.equal(slot.isLocked,true,'hot reset remains isolated');
assert.equal(slot.isCooling,true,'reset starts cooling');
assert.equal(sent.length,0,'no success ACK before cooling is safe');
let hot=slot.temperature;Bms.step(slot,1);assert(slot.temperature<hot && slot.temperature>35,'cooling takes time');assert.equal(slot.soh,85,'cooling does not restore battery health');
const until=slot.cooldownUntil;
assert.equal(until-now,300000,'overheat creates five minute real lock');
slot.temperature=30;
Bms.step(slot,60,60);updateSafety(st);
assert.equal(slot.cooldownUntil,until,'x60 physics cannot shorten wall clock deadline');
assert.equal(slot.isLocked,true,'cold pin remains locked before five minutes');
assert.equal(st.commands.reset.waitingForCooling,true,'reset success cannot precede five minutes');
handleCommand({stationId:st.id,commandId:'earlyreturn',command:'RETURN_OLD_BATTERY',slotNumber:1,batteryId:'OLD'});
assert(sent.some(x=>x[3]?.commandId==='earlyreturn'&&!x[3].success),'cold pin cannot be removed early');
const reload={...slot,isOverheated:false,isLocked:false,cooldownUntil:null,cooldownStartedAt:null};
st.slots=[reload];syncCooldowns(st,[]);
assert.equal(reload.cooldownUntil,until,'reload restores persisted safety deadline');
assert.equal(reload.isLocked,true,'reload cannot bypass safety lock');
st.slots=[slot];
now=until+1;slot.temperature=40;updateSafety(st);
assert.equal(slot.isLocked,true,'five minutes without safe temperature does not unlock');
assert.equal(st.commands.reset.waitingForCooling,true,'hot pin still awaits cooling after deadline');
slot.temperature=30;updateSafety(st);
assert.equal(slot.isLocked,true,'<10s at 30C is NOT ready yet');
assert.equal(st.commands.reset.waitingForCooling,true,'reset still awaits 10s continuous <35C');
now+=10000;updateSafety(st);
assert.equal(st.commands.reset.waitingForCooling,false,'technician reset completes after real deadline and 10s safe temperature');
assert.equal(slot.isLocked,false,'safe confirmed pin unlocks after five minutes and 10s <35C');
handleCommand({stationId:st.id,commandId:'replace',command:'REPLACE_BATTERY',slotNumber:1,batteryId:'NEW'});
assert.equal(slot.batteryId,'NEW','replacement completes without a web button');
assert.equal(slot.batteryId,'NEW');assert.equal(slot.soc,91);assert.equal(slot.soh,87);assert.equal(slot.temperature,29);
assert(sent.some(x=>x[3]?.commandId==='replace' && x[3].success),'replacement acknowledges the new slot state automatically');
handleCommand({stationId:st.id,commandId:'bad',command:'REPLACE_BATTERY',slotNumber:1,batteryId:'UNKNOWN'});
assert(sent.some(x=>x[3]?.commandId==='bad' && !x[3].success),'unknown replacement battery rejected');
slot.temperature=55;Bms.protect(slot);
handleCommand({stationId:st.id,commandId:'hotreturn',command:'RETURN_OLD_BATTERY',slotNumber:1,batteryId:'NEW'});
assert(sent.some(x=>x[3]?.commandId==='hotreturn' && !x[3].success),'hot returned battery cannot be released');
slot.temperature=30;now=slot.cooldownUntil+1;Bms.clear(slot);
handleCommand({stationId:st.id,commandId:'return',command:'RETURN_OLD_BATTERY',slotNumber:1,batteryId:'NEW'});
assert.equal(slot.isDoorOpen,true);assert.equal(slot.batteryId,'NEW','opening does not remove battery');
const fresh={...slot,batteryId:'FRESH',temperature:60,isOverheated:false,cooldownUntil:null,cooldownStartedAt:null};
Bms.step(fresh,0);st.slots=[fresh];
assert.equal(fresh.isCooling,true,'overheat automatically starts cooling without a maintenance command');
const localDeadline=fresh.cooldownUntil;
syncCooldowns(st,[{slotNumber:1,batteryId:'FRESH',startedAt:new TestDate(now).toISOString(),unlockAfter:new TestDate(localDeadline+1000).toISOString(),clearedAt:null}]);
assert.equal(fresh.cooldownUntil,localDeadline+1000,'authoritative later deadline extends local lock');
now=fresh.cooldownUntil+1;fresh.temperature=30;
syncCooldowns(st,[{slotNumber:1,batteryId:'FRESH',startedAt:new TestDate(now-301001).toISOString(),unlockAfter:new TestDate(now-1).toISOString(),clearedAt:new TestDate(now).toISOString()}]);
assert.equal(fresh.isOverheated,false,'backend confirmed clearance removes completed latch');
console.log('PASS device reset cooling, automatic replacement, registered BMS and return safety');

// The first two episodes need a backend command, even after cooling and five minutes.
for(let incident=1;incident<=3;incident++){
  const thermal={id:1,batteryId:'THERMAL',hasBattery:true,soc:30,soh:90,temperature:65,voltage:72,current:0,incidentCount:incident,requiresAdmin:incident===3};
  st.slots=[thermal];st.commands={};Bms.protect(thermal);
  now=thermal.cooldownUntil+1;thermal.temperature=30;updateSafety(st);
  assert.equal(thermal.isLocked,true,'elapsed cooldown alone cannot unlock a device');
  now+=10000;updateSafety(st);
  assert.equal(thermal.isLocked,true,'10s <35C without backend command still remains locked');
  if(incident<3){
    handleCommand({stationId:st.id,commandId:'auto'+incident,command:'AUTO_RESET_ALARM',slotNumber:1,batteryId:'THERMAL',preserveStationLock:incident===2});
    updateSafety(st);
    assert.equal(thermal.isOverheated,false,'backend auto reset clears first two thermal episodes');
    assert.equal(thermal.isLocked,incident===2,'automatic recovery preserves a station emergency lock');
  } else {
    handleCommand({stationId:st.id,commandId:'auto3',command:'AUTO_RESET_ALARM',slotNumber:1,batteryId:'THERMAL'});
    updateSafety(st);assert.equal(thermal.isLocked,true,'third episode rejects automatic clearance');
    handleCommand({stationId:st.id,commandId:'admin3',command:'RESET_ALARM',slotNumber:1,batteryId:'THERMAL'});
    updateSafety(st);assert.equal(thermal.isLocked,false,'third episode accepts safe administrator clearance');
  }
}
// Render the real controller into a minimal DOM and record its actual 3D color calls.
const tint={id:1,batteryId:'TINT',hasBattery:true,soc:95,soh:90,temperature:65,voltage:72,current:0,incidentCount:1};
st.slots=[tint];st.commands={};st.cutOffLatched=false;st.selectedSlot=1;Bms.protect(tint);
function checkTint(color,label){
  render();visuals(st.id,tint);
  assert.equal(elements['slots-grid'].children[0].style.borderColor,color,label+' 2D border');
  assert.equal(leds.at(-1)[2],parseInt(color.slice(1),16),label+' 3D LED');
  assert.equal(alarms.at(-1)[3],color==='#ef4444'?0xef4444:0xfbbf24,label+' alarm tint');
}
checkTint('#ef4444','first episode active overheat');
tint.temperature=30;checkTint('#fbbf24','first episode cooling after temp drop');
tint.incidentCount=2;checkTint('#fbbf24','second episode before deadline');
now=tint.cooldownUntil+1;checkTint('#fbbf24','cooled device waiting for server confirmation');
tint.incidentCount=3;checkTint('#ef4444','third episode hard fault even before requiresAdmin flag');
handleCommand({stationId:st.id,commandId:'stale-flag-auto',command:'AUTO_RESET_ALARM',slotNumber:1,batteryId:'TINT'});
updateSafety(st);assert.equal(tint.isLocked,true,'third episode cannot auto reset with a stale requiresAdmin flag');
tint.requiresAdmin=true;
handleCommand({stationId:st.id,commandId:'tint-admin',command:'RESET_ALARM',slotNumber:1,batteryId:'TINT'});updateSafety(st);
assert.equal(tint.isLocked,true,'<10s continuous <35C is still locked for admin reset');
now+=10000;updateSafety(st);
render();visuals(st.id,tint);
assert.equal(tint.incidentCount,0,'confirmed admin clearance resets the consecutive incident counter');
assert.equal(Bms.hardFault(tint),false,'confirmed admin clearance removes hard fault');
assert.equal(elements['slots-grid'].children[0].style.borderColor,'#10b981','confirmed recovered ready battery renders green');
assert.equal(leds.at(-1)[2],0x10b981,'confirmed recovered ready battery LED is green');
assert.equal(alarms.at(-1)[2],false,'confirmed recovery switches off alarm');

const early={id:1,batteryId:'EARLY',hasBattery:true,soc:30,soh:90,temperature:65,voltage:72,current:0};
st.slots=[early];st.commands={};Bms.protect(early);
handleCommand({stationId:st.id,commandId:'earlyauto',command:'AUTO_RESET_ALARM',slotNumber:1,batteryId:'EARLY'});
early.temperature=30;updateSafety(st);assert.equal(early.isLocked,true,'auto command cannot skip five real minutes');
now=early.cooldownUntil+1;early.temperature=40;updateSafety(st);assert.equal(early.isLocked,true,'auto command cannot skip safe temperature');
early.temperature=30;updateSafety(st);assert.equal(early.isLocked,true,'<10s at 30C is NOT ready yet');
now+=10000;updateSafety(st);assert.equal(early.isLocked,false);

const lateCutoff={id:1,batteryId:'LATE',hasBattery:true,soc:30,soh:90,temperature:65,voltage:72,current:0};
st.slots=[lateCutoff];st.commands={};Bms.protect(lateCutoff);
handleCommand({stationId:st.id,commandId:'queued-auto',command:'AUTO_RESET_ALARM',slotNumber:1,batteryId:'LATE',preserveStationLock:false});
handleCommand({stationId:st.id,commandId:'late-cutoff',command:'CUT_OFF'});
now=lateCutoff.cooldownUntil+1;lateCutoff.temperature=30;updateSafety(st);
now+=10000;updateSafety(st);
assert.equal(lateCutoff.isOverheated,false,'safe reset clears the thermal latch');
assert.equal(lateCutoff.isLocked,true,'a newer emergency cutoff survives an older reset');
tick(1);assert.equal(lateCutoff.current,0,'emergency cutoff keeps charging off');
st.cutOffLatched=false;

const recall = {id:1,batteryId:'RECALL',hasBattery:true,soc:60,soh:90,temperature:28,current:0,
  voltage:72,isLocked:true,permanentLock:true,stableUnder35Since:now-10000,cooldownUntil:now};
st.slots=[recall];st.commands={};st.cutOffLatched=true;
st.snapshot={status:{online:true},operatingState:'TamDung',sessions:[],batteries:[]};
recall.temperature=40;
handleCommand({stationId:st.id,commandId:'recall',command:'RECALL_BATTERY',slotNumber:1,batteryId:'RECALL',preserveStationLock:true});
assert.equal(recall.batteryId,'RECALL','automatic recall waits for safe temperature');
assert(!sent.some(x=>x[3]?.commandId==='recall'),'unsafe state does not produce an ACK');
recall.temperature=28;
handleCommand({stationId:st.id,commandId:'recall',command:'RECALL_BATTERY',slotNumber:1,batteryId:'RECALL',preserveStationLock:true});
assert.equal(recall.batteryId,null,'recall executes automatically with no warehouse battery');
assert.equal(recall.isLocked,true,'recall preserves emergency station lock');
assert(sent.some(x=>x[3]?.commandId==='recall' && x[3].success),'recall ACK confirms physical removal');
handleCommand({stationId:st.id,commandId:'recall',command:'RECALL_BATTERY',slotNumber:1,batteryId:'RECALL',preserveStationLock:true});
assert.equal(recall.batteryId,null,'duplicate recall cannot change the empty slot again');
st.cutOffLatched=false;

// Plan 2 explicit assertions in controller
// 1. Sliding 5m extension on re-overheat (>= 55C extends cooldownUntil to lastHotAt + 5m)
const slideSlot={id:1,batteryId:'SLIDE',hasBattery:true,soc:40,soh:90,temperature:60,voltage:72,current:0};
st.slots=[slideSlot];st.commands={};Bms.protect(slideSlot);
const initialUntil=slideSlot.cooldownUntil;
now+=60000;slideSlot.temperature=30;updateSafety(st);
assert.equal(slideSlot.cooldownUntil,initialUntil,'cooling at 30C keeps original deadline');
now+=60000;slideSlot.temperature=57;updateSafety(st);
assert.equal(slideSlot.lastHotAt,now,'re-heating >=55C updates lastHotAt');
assert.equal(slideSlot.cooldownUntil,now+Bms.minimumLockMs,'re-heating >=55C extends cooldownUntil to lastHotAt + 5m');
assert.equal(slideSlot.stableUnder35Since,null,'re-heating resets <35C stability');

// 2. Preventive 45-54.9C halts charging to 0A until < 40C
const prevSlot={id:1,batteryId:'PREV',hasBattery:true,soc:50,soh:90,temperature:48,voltage:72,current:15};
st.slots=[prevSlot];st.commands={};st.selectedSlot=1;
tick(0);
assert.equal(prevSlot.current,0,'45-54.9C halts charging to 0A');
assert.equal(prevSlot.thermalPreventiveHold,true);
assert.equal(prevSlot.isCooling,true);
assert.equal(Bms.locked(prevSlot),false,'45-54.9C is preventive hold, not 5m lock');
prevSlot.temperature=42;tick(0);
assert.equal(prevSlot.current,0,'42C hysteresis keeps charging at 0A');
prevSlot.temperature=38;tick(0);
assert(prevSlot.current>0,'<40C releases preventive hold and resumes charging');

// 3. Thermal Runaway self-heats even at 0A, emits smoke, turns LED red, cannot be silenced by cool button
const runSlot={id:1,batteryId:'RUN',hasBattery:true,soc:50,soh:90,temperature:32,voltage:72,current:0};
st.slots=[runSlot];st.commands={};st.selectedSlot=1;
runSlot.isThermalRunaway=true;runSlot.isSmokeDetected=true;runSlot.requiresAdmin=true;runSlot.temperature=62;
Bms.protect(runSlot);
const sentBefore=sent.length;
tick(10);
assert.equal(runSlot.current,0,'runaway forces 0A');
assert(runSlot.temperature>69,'isThermalRunaway self-heats even at 0A');
assert.equal(leds.at(-1)[2],0xef4444,'runaway turns 3D LED RED');
assert(smokeStarts.length>0,'runaway starts 3D smoke particles');
assert(sent.length>sentBefore);
// Smoke stays active even if temp is artificially <55 while isSmokeDetected=true
const smokeBefore=smokeStarts.length;
runSlot.temperature=40;visuals(st.id,runSlot);
assert(smokeStarts.length>smokeBefore,'isSmokeDetected keeps smoke active');

// Source suppression does not reset safety, and station cutoff remains latched.
const sourceTemperature=runSlot.temperature,sourceDeadline=runSlot.cooldownUntil;
assert.equal(Bms.suppressEmergency(runSlot),true);
assert.equal(runSlot.temperature,sourceTemperature);
assert.equal(runSlot.cooldownUntil,sourceDeadline);
updateSafety(st);
assert.equal(st.cutOffLatched,true,'source suppression cannot restore station');
assert.equal(runSlot.permanentLock,true,'smoke requires recall even on first incident');
handleCommand({stationId:st.id,commandId:'smoke-reset',command:'RESET_ALARM',slotNumber:runSlot.id,batteryId:runSlot.batteryId});
assert(sent.some(x=>x[3]?.commandId==='smoke-reset'&&!x[3].success),'RESET_ALARM cannot rehabilitate smoke-exposed battery');
st.cutOffLatched=false;

// 4. PermanentLock synced from backend snapshot blocks RESET_ALARM and allows REPLACE_BATTERY after cooldown+10s
const permSlot={id:1,batteryId:'PERM',hasBattery:true,soc:50,soh:90,temperature:60,voltage:72,current:0};
st.slots=[permSlot];st.commands={};
st.snapshot={status:{online:true},sessions:[],batteries:[{maPin:'NEW2',soC:95,soH:92,nhietDo:28,dienAp:74}],thermalStates:[{batteryId:'PERM',incidentCount:7,totalIncidents:7,requiresAdmin:true,permanentLock:true,emergencyShutdown:false}]};
syncCooldowns(st,[]);
assert.equal(permSlot.permanentLock,true);
assert.equal(Bms.hardFault(permSlot),true);
now=permSlot.cooldownUntil+1;permSlot.temperature=30;updateSafety(st);now+=10000;updateSafety(st);
handleCommand({stationId:st.id,commandId:'perm-reset',command:'RESET_ALARM',slotNumber:1,batteryId:'PERM'});
assert(sent.some(x=>x[3]?.commandId==='perm-reset'&&!x[3].success),'PermanentLock blocks RESET_ALARM');
handleCommand({stationId:st.id,commandId:'perm-replace',command:'REPLACE_BATTERY',slotNumber:1,batteryId:'NEW2'});
assert.equal(permSlot.batteryId,'NEW2','PermanentLock allows REPLACE_BATTERY after 5m + 10s <35C');
assert.equal(permSlot.permanentLock,false);

// 5. Metrics display row "Khóa an toàn" + MqttSync SlotTelemetry fields
function getSafetyMetricText(slot){
  st.slots=[slot];st.selectedSlot=slot.id;render();
  const children=elements['metrics'].children||[];
  const idx=children.findIndex(el=>el.textContent==='Khóa an toàn (thời gian thực)');
  assert(idx>=0 && children[idx+1],'Khóa an toàn row rendered');
  return children[idx+1].textContent;
}
assert.match(getSafetyMetricText({id:1,batteryId:'M1',hasBattery:true,soc:50,soh:90,temperature:48,voltage:72,current:0,thermalPreventiveHold:true}),/<40°C/);
assert.match(getSafetyMetricText({id:1,batteryId:'M2',hasBattery:true,soc:50,soh:90,temperature:30,voltage:72,current:0,isOverheated:true,isLocked:true,cooldownUntil:now+120000,stableUnder35Since:now-4000}),/4s\/10s/);
assert.match(getSafetyMetricText({id:1,batteryId:'M3',hasBattery:true,soc:50,soh:90,temperature:65,voltage:72,current:0,isThermalRunaway:true,isSmokeDetected:true}),/CUT_OFF/);
assert.match(getSafetyMetricText({id:1,batteryId:'M4',hasBattery:true,soc:50,soh:90,temperature:30,voltage:72,current:0,permanentLock:true,stableUnder35Since:now-10000}),/KHÓA VĨNH VIỄN/);

// Verify mqttSync.js emits isSmokeDetected & isThermalRunaway and clears isOverheated when cooled <55C
const mqttPublished=[];
const mqttCtx={Date,AbortSignal,crypto:{randomUUID:()=>'m1'},localStorage:{getItem:()=>null,setItem(){}},sessionStorage:{getItem:()=>null,setItem(){}},console,
  fetch:async()=>({ok:true,json:async()=>({brokerUrl:'ws://t',leaseId:'l1'})}),
  mqtt:{connect:()=>({connected:true,on(){},publish:(_t,b)=>mqttPublished.push(JSON.parse(b))})}};
vm.createContext(mqttCtx);
vm.runInContext(fs.readFileSync('src/BatterySwapping.Web3D/js/mqttSync.js','utf8')+'\nglobalThis.sync=MqttSync;',mqttCtx);
(async()=>{
  await mqttCtx.sync.connect(['TRAM-BK01'],()=>{},()=>{});
  mqttCtx.sync.publish('TRAM-BK01','telemetry',[
    {id:1,batteryId:'P1',soc:50,soh:90,temperature:65,voltage:72,current:0,isCharging:false,isDoorOpen:false,isLocked:true,isOverheated:true,isSmokeDetected:true,isThermalRunaway:true},
    {id:2,batteryId:'P2',soc:50,soh:90,temperature:30,voltage:72,current:0,isCharging:false,isDoorOpen:false,isLocked:true,isOverheated:true,isSmokeDetected:false,isThermalRunaway:false}
  ]);
  assert.equal(mqttPublished[0].slots[0].isSmokeDetected,true);
  assert.equal(mqttPublished[0].slots[0].isThermalRunaway,true);
  assert.equal(mqttPublished[0].slots[0].isOverheated,true);
  assert.equal(mqttPublished[0].slots[1].isOverheated,false,'cooled slot telemetry does not re-trigger hot extension');
  assert.equal(mqttPublished[0].slots[1].isSmokeDetected,false);
  assert.equal(mqttPublished[0].slots[1].isThermalRunaway,false);
  console.log('PASS Plan 2 controller metrics, runaway, preventive hold, permanent lock and MQTT telemetry');
})();

(async()=>{
  let appliedLease=null,resetCalls=0;
  context.crypto={randomUUID:()=> 'same-reset-request'};
  context.MqttSync.clientId=()=> 'client';context.MqttSync.leaseId=()=> 'old-lease';
  context.MqttSync.applyLease=(id,lease)=>{appliedLease=lease;};
  st.slots=[];st.pending=[];st.commands={};st.leased=true;st.resetting=false;
  context.MqttSync.json=async()=>({
    status:{online:true},operatingState:'TamDung',sessions:[],batteries:[],
    slots:[{soThuTu:1,maPinHienTai:'LATE-RECALL',soC:95,soH:90,nhietDo:28,dienAp:73,dongDien:0,cuaDangMo:false,khoaBaoTri:true}],
    thermalStates:[{batteryId:'LATE-RECALL',incidentCount:3,totalIncidents:9,permanentLock:true}],
    cooldowns:[{slotNumber:1,batteryId:'LATE-RECALL',startedAt:new TestDate(now-320000).toISOString(),
      unlockAfter:new TestDate(now-20000).toISOString(),stableUnder35Since:new TestDate(now-15000).toISOString()}],
    commands:[{stationId:st.id,commandId:'pending-before-reload',command:'RECALL_BATTERY',
      status:'Unconfirmed',slotNumber:1,batteryId:'LATE-RECALL',preserveStationLock:true}]
  });
  await snapshotRefresh(st.id);
  assert.equal(st.slots[0].batteryId,null,'unconfirmed maintenance resumes from snapshot without a browser action');
  assert.equal(st.slots[0].isLocked,true);
  assert(sent.some(x=>x[3]?.commandId==='pending-before-reload' && x[3].success));
  const snapshot={status:{online:true},operatingState:'HoatDong',sessions:[],commands:[],cooldowns:[],batteries:[{maPin:'RANDOM',dungLuongThietKe:45}],slots:[{soThuTu:1,maPinHienTai:'RANDOM',soC:47,soH:92,nhietDo:29,dienAp:73.816,dongDien:15,cuaDangMo:false,khoaBaoTri:false}]};
  let startupCalls=0, startupId;
  context.MqttSync.json=async(path,options)=>{
    if(path.endsWith('/simulation/start')){
      const request=JSON.parse(options.body);
      startupId ||= request.requestId;
      assert.equal(request.requestId,startupId,'lost startup response retries the same request');
      assert.equal(st.resetting,true,'startup stops old telemetry');
      if(++startupCalls===1)throw Error('response lost');
      return {leaseId:'startup-lease'};
    }
    return snapshot;
  };
  await context.controller.test.initializeSimulation(st.id);
  assert(st.resetting);
  assert(storage.has('bss-startup:'+st.id));
  await context.controller.test.initializeSimulation(st.id);
  assert.equal(appliedLease,'startup-lease');
  assert.equal(st.slots[0].soc,47);
  assert.equal(st.resetting,false);
  assert.equal(storage.has('bss-startup:'+st.id),false);
  let requestId=null;
  context.MqttSync.json=async(path,options)=>{
    if(path.endsWith('/simulation/reset')){
      const body=JSON.parse(options.body);requestId ||= body.requestId;
      assert.equal(body.requestId,requestId,'uncertain retry uses identical request');
      assert.equal(options.headers.Authorization,'Bearer admin-token');
      assert.equal(st.resetting,true,'reset pauses device before network request');
      if(++resetCalls===1)throw Error('response lost');
      return {resetId:requestId,stationId:st.id,leaseId:'new-lease'};
    }
    return snapshot;
  };
  st.commands={old:{}};st.pending=[{event:'OLD_INSERTED',sessionId:'old',slotNumber:1}];
  await assert.rejects(resetSimulation('admin-token',st.id));
  assert.equal(st.resetting,true,'uncertain reset keeps old telemetry paused');
  const count=sent.length;tick(90);assert.equal(sent.length,count,'paused reset cannot send stale telemetry');
  await resetSimulation('admin-token',st.id);
  assert.equal(appliedLease,'new-lease');assert.equal(st.resetting,false);
  assert.equal(st.slots[0].soc,47);assert.equal(st.slots[0].designCapacityAh,45);
  assert.equal(st.pending.length,0);assert.equal(Object.keys(st.commands).length,0);
  const first=st.slots[0].soc;await snapshotRefresh(st.id);assert.equal(st.slots[0].soc,first,'refresh preserves server randomized reset data');
  const before=st.slots[0].soc;tick(17.5);assert(Math.abs(st.slots[0].soc-before-1.5*.98*15*17.5/3600/(45*.92)*100)<1e-9,'controller applies 1.5x charge acceleration');
  context.MqttSync.json=async()=>{const error=Error('maintenance active');error.status=409;throw error;};
  await assert.rejects(resetSimulation('admin-token',st.id));
  assert.equal(st.resetting,false,'definitive first-request rejection resumes the existing station');
  assert.equal(storage.has('bss-reset:'+st.id),false,'definitively rejected reset clears its request');
  const saved={requestId:'saved-request',clientId:'saved-client',leaseId:'saved-old-lease'};
  storage.set('bss-reset:'+st.id,JSON.stringify(saved));
  st.leased=false;st.resetting=true;st.slots=[];
  context.controller.test.render();assert.equal(elements['reset-simulation'].disabled,false,'reload can retry a pending reset without acquiring a new lease');
  context.MqttSync.json=async(path,options)=>{
    if(path.endsWith('/simulation/reset')){
      assert.deepEqual(JSON.parse(options.body),saved,'reload replays the original identity, request and lease');
      return {resetId:'saved-request',stationId:st.id,leaseId:'saved-result-lease'};
    }
    return snapshot;
  };
  await resetSimulation('admin-token',st.id);
  assert.equal(st.leased,true,'successful replay activates the returned lease');
  assert.equal(appliedLease,'saved-result-lease');assert.equal(st.resetting,false);
  console.log('PASS existing maintenance recovery, elapsed ticks and idempotent reset');
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>{global.Date=RealDate;});
