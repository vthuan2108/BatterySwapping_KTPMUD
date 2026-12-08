const assert = require('node:assert/strict');
const Bms = require('../../src/BatterySwapping.Web3D/js/bmsModel.js');
let s={hasBattery:true,soc:50,soh:96,temperature:28,voltage:72,current:15,isCharging:true,isLocked:false,isOverheated:false};
Bms.step(s,60,1);assert(Math.abs(s.soc-(50+0.8333333/0.96))<0.01,'charge follows amp-hours');
s.temperature=65;Bms.step(s,1,60);assert.equal(s.current,0);assert.equal(s.isLocked,true);
s={hasBattery:true,soc:99.99,soh:96,temperature:28,isCharging:true,isLocked:false,isOverheated:false};
Bms.step(s,60,60);assert.equal(s.soc,100);assert.equal(s.current,0);
let a={hasBattery:true,soc:50,soh:96,temperature:28,isCharging:true,isLocked:false,isOverheated:false};
let b={...a};Bms.step(a,1,60);Bms.step(b,60,1);assert(Math.abs(a.soc-b.soc)<0.001);assert.equal(a.soh,96);
console.log('PASS BMS charge, cutoff, full charge, time scale, stable SoH');
const pack=()=>({hasBattery:true,soc:20,soh:100,designCapacityAh:60,temperature:28,isLocked:false});
let hour=pack();Bms.step(hour,3600);
assert(Math.abs(hour.soc-45)<1e-9,'one hour at 15 A adds 15 Ah to a 60 Ah pack');
let delayed=pack();for(const seconds of [0.4,2.6,117,480,3000])Bms.step(delayed,seconds);
assert(Math.abs(delayed.soc-hour.soc)<1e-9,'variable elapsed ticks preserve all elapsed charge');
let stages={...pack(),designCapacityAh:30};let slices={...stages};
Bms.step(stages,7200);for(let i=0;i<7200;i++)Bms.step(slices,1);
assert(Math.abs(stages.soc-slices.soc)<1e-8,'long background delay integrates changing charging current');
assert(Math.abs(stages.temperature-slices.temperature)<1e-7,'thermal solver is independent of tick length');

// Plan 2: Preventive 45-54.9C protection with <40C hysteresis
let prev={hasBattery:true,soc:50,soh:95,temperature:48,voltage:72,current:15,isCharging:true,isLocked:false,isOverheated:false};
Bms.step(prev,0);
assert.equal(prev.thermalPreventiveHold,true,'48C activates preventive thermal hold');
assert.equal(prev.isCooling,true,'48C turns on preventive cooling');
assert.equal(prev.current,0,'48C halts charging to 0A');
assert.equal(prev.isCharging,false);
assert.equal(Bms.locked(prev),false,'48C preventive hold does not create 5m overheat lock');
prev.temperature=42;
Bms.step(prev,0);
assert.equal(prev.thermalPreventiveHold,true,'42C preserves hysteresis hold until <40C');
assert.equal(prev.current,0,'42C still holds charging at 0A');
prev.temperature=39.5;
Bms.step(prev,0);
assert.equal(prev.thermalPreventiveHold,false,'<40C releases preventive hold');
assert.equal(prev.isCooling,false,'<40C turns off auto preventive fan when manualCooling is false');
assert(prev.current>0 && prev.isCharging,'<40C resumes normal charging');

let manualCool={hasBattery:true,soc:50,soh:95,temperature:30,manualCooling:true,isCooling:true,isLocked:false};
manualCool.temperature=46;Bms.step(manualCool,0);
assert.equal(manualCool.thermalPreventiveHold,true);
manualCool.temperature=38;Bms.step(manualCool,0);
assert.equal(manualCool.thermalPreventiveHold,false);
assert.equal(manualCool.isCooling,true,'manualCooling flag preserved after <40C');

// Plan 2: Sliding 5-minute extension + 10s continuous <35C stability
let t=1_000_000;
let slide={hasBattery:true,soc:40,soh:90,temperature:65,isLocked:false};
Bms.protect(slide,t);
assert.equal(slide.cooldownUntil,t+Bms.minimumLockMs);
assert.equal(slide.lastHotAt,t);
assert.equal(slide.stableUnder35Since,null);
slide.temperature=30;
Bms.protect(slide,t+60_000);
assert.equal(slide.cooldownUntil,t+Bms.minimumLockMs,'cooling at 30C does not extend cooldown');
assert.equal(slide.stableUnder35Since,t+60_000,'<35C starts stability timer');
slide.temperature=58;
Bms.protect(slide,t+120_000);
assert.equal(slide.lastHotAt,t+120_000,'re-overheat updates lastHotAt');
assert.equal(slide.cooldownUntil,t+120_000+Bms.minimumLockMs,'re-overheat extends cooldownUntil by 5 minutes from lastHotAt');
assert.equal(slide.stableUnder35Since,null,'re-overheat clears <35C stability timer');

const deadline=slide.cooldownUntil;
slide.temperature=30;
Bms.protect(slide,deadline);
assert.equal(Bms.ready(slide,deadline),false,'0s under 35C is not ready');
Bms.protect(slide,deadline+9999);
assert.equal(Bms.ready(slide,deadline+9999),false,'9.999s under 35C is not ready');
slide.temperature=36;
Bms.protect(slide,deadline+10000);
assert.equal(slide.stableUnder35Since,null,'spike >=35C resets stability timer');
slide.temperature=30;
Bms.protect(slide,deadline+11000);
assert.equal(Bms.ready(slide,deadline+15000),false,'only 4s after spike is not ready');
assert.equal(Bms.ready(slide,deadline+21000),true,'10s continuous <35C after deadline is ready');

// Plan 2: Thermal Runaway & Smoke physics + clear()
let runaway={hasBattery:true,soc:60,soh:90,temperature:62,isThermalRunaway:true,isSmokeDetected:true};
Bms.step(runaway,10);
assert.equal(runaway.current,0,'runaway forces 0A');
assert.equal(runaway.isCooling,true);
assert(Math.abs(runaway.temperature-70)<1e-9,'runaway self-heats +0.8C/s even with 0A and fan on');
Bms.step(runaway,200);
assert.equal(runaway.temperature,130,'runaway caps at 130C');
runaway.temperature=30;
assert.equal(Bms.ready(runaway,Date.now()+999999),false,'runaway/smoke never ready until cleared');
Bms.clear(runaway);
assert.equal(runaway.isThermalRunaway,false);
assert.equal(runaway.isSmokeDetected,false);
assert.equal(runaway.thermalPreventiveHold,false);
assert.equal(runaway.stableUnder35Since,null);
assert.equal(runaway.lastHotAt,null);
console.log('PASS Plan 2 BMS preventive hysteresis, sliding extension, 10s stability and runaway physics');
// Source suppression must never act as a safety reset or instantly cool the battery.
{
 const realNow=Date.now, frozenNow=realNow();Date.now=()=>frozenNow;
 try {
 const emergency={hasBattery:true,temperature:90,isThermalRunaway:true,isSmokeDetected:true,
   isOverheated:true,isLocked:true,emergencyCutoff:true,cooldownUntil:Date.now()+300000};
 const deadline=emergency.cooldownUntil;
 assert.equal(Bms.suppressEmergency(emergency),true);
 assert.equal(emergency.temperature,90);
 assert.equal(emergency.cooldownUntil,deadline);
 assert.equal(emergency.isThermalRunaway,false);
 assert.equal(emergency.isSmokeDetected,false);
 assert.equal(emergency.permanentLock,true);
 assert.equal(emergency.emergencyCutoff,true);
 assert.equal(emergency.isLocked,true);
 assert.equal(Bms.suppressEmergency(emergency),false,'source suppression is idempotent');
 } finally {Date.now=realNow;}
}
