const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
function fixture(available = true) {
  let shows = 0, closes = 0, reloads = 0;
  const elements = Object.fromEntries(['connection-dialog', 'connection-title', 'connection-detail', 'connection-reload', 'connection-dismiss'].map(id => [id, {}]));
  const dialog = elements['connection-dialog'];
  Object.assign(dialog, {open:false, showModal(){this.open=true;shows++;}, close(){this.open=false;closes++;}});
  const context = {document:{getElementById:id=>elements[id]}, location:{reload(){reloads++;}}, navigator:{locks:{request:async(name,options,callback)=>callback(available ? {} : null)}}, console};
  vm.createContext(context);
  vm.runInContext(fs.readFileSync('src/BatterySwapping.Web3D/js/connectionNotice.js','utf8')+'\nglobalThis.notice=ConnectionNotice;',context);
  return {context,elements,counts:()=>({shows,closes,reloads})};
}
(async()=>{
  const f=fixture(); let starts=0;
  assert.equal(await f.context.notice.init(async()=>{starts++;}),true);
  assert.equal(starts,1);
  f.context.notice.report('mqtt','Không kết nối được MQTT.');
  f.context.notice.report('mqtt','Không kết nối được MQTT.');
  assert.equal(f.counts().shows,1,'polling never stacks duplicate dialogs');
  assert.match(f.elements['connection-detail'].textContent,/MQTT/);
  f.elements['connection-dismiss'].onclick();
  f.context.notice.report('mqtt','Không kết nối được MQTT.');
  assert.equal(f.counts().shows,1,'dismiss applies until the outage recovers');
  f.context.notice.report(null);
  f.context.notice.report('mqtt','Mất kết nối lần nữa.');
  assert.equal(f.counts().shows,2,'new outage shows a new warning');
  f.context.notice.report(null);
  assert.equal(f.elements['connection-dialog'].open,false,'recovery closes the warning');
  f.elements['connection-reload'].onclick();
  assert.equal(f.counts().reloads,1,'reload uses browser reload without replaying business actions');
  const duplicate=fixture(false);
  assert.equal(await duplicate.context.notice.init(async()=>{starts++;}),false);
  assert.equal(starts,1,'a second tab never starts device connections or telemetry');
  assert.match(duplicate.elements['connection-detail'].textContent,/tab/);
  console.log('PASS connection popup deduplication, dismissal, recovery, reload and single-tab ownership');
})().catch(error=>{console.error(error);process.exitCode=1;});
