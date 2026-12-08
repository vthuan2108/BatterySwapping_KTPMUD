const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const saved=new Map(),handlers={};let ended=0,requests=0;
const ctx={Date,AbortSignal,console,crypto:{randomUUID:()=> 'client'},sessionStorage:{getItem:()=>null,setItem(){}},localStorage:{getItem:k=>saved.get(k)||null,setItem:(k,v)=>saved.set(k,v)},window:{addEventListener:(name,fn)=>handlers[name]=fn},fetch:async url=>{requests++;return{ok:true,json:async()=>url.endsWith('config')?{brokerUrl:'ws://local'}:{leaseId:'original'}};},mqtt:{connect:()=>({connected:true,on(){},end(){ended++;},publish(){}})}};
vm.createContext(ctx);vm.runInContext(fs.readFileSync('src/BatterySwapping.Web3D/js/mqttSync.js','utf8')+'\nglobalThis.sync=MqttSync;',ctx);
(async()=>{
 await ctx.sync.connect(['TRAM-BK01'],()=>{},()=>{});
 assert(ctx.sync.isLeased('TRAM-BK01'));
 handlers.storage({key:'bss-lease:TRAM-BK01',newValue:JSON.stringify({leaseId:'new-owner-lease'})});
 assert.equal(ctx.sync.isLeased('TRAM-BK01'),false,'old tab cannot adopt lease written by another tab');
 assert.equal(ctx.sync.connected(),false,'old tab stops MQTT and reconnect loop');assert.equal(ended,1);
 const before=requests;await ctx.sync.connect(['TRAM-BK01'],()=>{},()=>{});assert.equal(requests,before,'revoked tab must not steal lease back automatically');
 // Handover while a different station lease request is still in flight.
 let release,leaseCalls=0,connects=0,storageHandler;
 const deferred=new Promise(resolve=>{release=resolve;});
 const second={...ctx,window:{addEventListener:(_name,fn)=>storageHandler=fn},fetch:async url=>({ok:true,json:async()=>{
  if(url.endsWith('config'))return {brokerUrl:'ws://local'};
  leaseCalls++;return leaseCalls===1?{leaseId:'original'}:deferred;
 }}),mqtt:{connect:()=>{connects++;return {connected:true,on(){},end(){}};}}};
 vm.createContext(second);vm.runInContext(fs.readFileSync('src/BatterySwapping.Web3D/js/mqttSync.js','utf8')+'\nglobalThis.sync=MqttSync;',second);
 const connecting=second.sync.connect(['TRAM-BK01','TRAM-CG02'],()=>{},()=>{});
 while(leaseCalls<2)await new Promise(r=>setImmediate(r));
 storageHandler({key:'bss-lease:TRAM-BK01',newValue:JSON.stringify({leaseId:'new-owner'})});release({leaseId:'late-cg-lease'});await connecting;
 assert.equal(connects,0,'late lease response cannot reconnect a revoked tab');assert.equal(second.sync.isLeased('TRAM-CG02'),false);
 console.log('PASS cross-tab lease handover revokes old tab and stops reconnect contention');
})().catch(e=>{console.error(e);process.exitCode=1;});
