const assert = require('node:assert/strict');
const Bms = require('../../src/BatterySwapping.Web3D/js/bmsModel.js');
const pack = (soc = 50) => ({
  hasBattery:true, soc, soh:100, designCapacityAh:30, temperature:28, isLocked:false,
});
const cc = pack();
Bms.step(cc,0);
assert.equal(cc.voltage,77.1,'CC voltage agrees with backend reset profile');
Bms.step(cc,60);
assert(Math.abs(cc.soc - (50 + 1.5 * .98 * 15 / 30 / 60 * 100)) < 1e-9);
assert.equal(cc.chargeStage,'CC');
const cv = pack(99.4);
Bms.step(cv,0);
assert.equal(cv.chargeStage,'CV');
assert(cv.current > 0 && cv.current < 15);
assert(Math.abs(cv.voltage - 23 * 3.65) < 1e-9);
assert(Math.abs(cv.current - 12.075) < 1e-9,'CV current agrees with backend reset profile');
const later = pack(99.7);
Bms.step(later,0);
assert(later.current < cv.current,'CV current tapers continuously');
const full = pack(99.99);
Bms.step(full,1);
assert.equal(full.chargeStage,'Full');
assert.equal(full.current,0);
Bms.step(full,1);
assert.equal(full.current,0,'charge termination persists');
const one = pack(90), many = pack(90);
Bms.step(one,60,60);
for (let i=0;i<3600;i++) Bms.step(many,1);
assert(Math.abs(one.soc-many.soc)<1e-9);
assert(Math.abs(one.temperature-many.temperature)<1e-9);
const worn=pack();worn.soh=70;Bms.step(worn,0);
assert.equal(worn.effectiveCapacityAh,21);
assert.equal(worn.soh,70);
for(const flags of [{isDoorOpen:true},{isLocked:true},{temperature:48},{temperature:-1},{soh:0}]) {
  const p={...pack(),...flags};Bms.step(p,0);
  assert.equal(p.current,0);
  assert.equal(p.soc,50,'blocked or invalid battery gains no charge');
}
const hot=pack();hot.temperature=55;Bms.step(hot,1,60);
assert.equal(hot.current,0);assert(hot.isLocked);
assert(hot.cooldownUntil>Date.now()+290000,'safety lock uses real time');
const empty={...pack(),hasBattery:false};Bms.step(empty,60);
assert.equal(empty.voltage,0);assert.equal(empty.chargeStage,'Empty');
console.log('PASS CC/CV, coulomb counting, termination, health, temperature guards and accelerated integration');
