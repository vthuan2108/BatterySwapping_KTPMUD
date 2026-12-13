const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const local=new Map([['bss-reset:TRAM-BK01',JSON.stringify({requestId:'request',clientId:'client',leaseId:'original-lease'})]]);
const session=new Map([['bss-device-client','client']]);
const storage=map=>({getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v)});
const requests=[],published=[];
const context={Date,AbortSignal,crypto:{randomUUID:()=> 'new-message'},localStorage:storage(local),sessionStorage:storage(session),console,
  fetch:async(url,options)=>{requests.push(url);return {ok:true,json:async()=>url.endsWith('config')?{brokerUrl:'ws://test'}:{leaseId:'cg-lease'}};},
  mqtt:{connect:()=>({connected:true,on(){},publish:(topic,body)=>published.push(JSON.parse(body))})}};
vm.createContext(context);
vm.runInContext(fs.readFileSync('src/BatterySwapping.Web3D/js/mqttSync.js','utf8')+'\nglobalThis.sync=MqttSync;',context);
(async()=>{
  await context.sync.connect(['TRAM-BK01','TRAM-CG02'],()=>{},()=>{});
  assert.equal(context.sync.clientId(),'client','reload keeps the reset request client identity');
  assert.equal(requests.filter(path=>path.endsWith('device/lease')).length,1,'pending reset does not acquire a replacement lease');
  assert.equal(context.sync.leaseId('TRAM-BK01'),'original-lease');
  context.sync.applyLease('TRAM-BK01','reset-lease');
  context.sync.publish('TRAM-BK01','telemetry',[]);
  assert.equal(published[0].leaseId,'reset-lease','all subsequent telemetry uses rotated reset lease');
  const blockedLocal=new Map([['bss-device-client','other-client'],['bss-lease:TRAM-BK01',JSON.stringify({leaseId:'stale-lease'})]]);
  const blocked={Date,AbortSignal,crypto:context.crypto,localStorage:storage(blockedLocal),sessionStorage:storage(new Map()),console:{warn(){}},mqtt:context.mqtt,
    fetch:async url=>url.endsWith('config')?{ok:true,json:async()=>({brokerUrl:'ws://test'})}:{ok:false,status:409,json:async()=>({error:'Station already controlled'})}};
  vm.createContext(blocked);
  vm.runInContext(fs.readFileSync('src/BatterySwapping.Web3D/js/mqttSync.js','utf8')+'\nglobalThis.sync=MqttSync;',blocked);
  await blocked.sync.connect(['TRAM-BK01'],()=>{},()=>{});
  assert.equal(blocked.sync.isLeased('TRAM-BK01'),false,'lease conflict never reuses an obsolete cached lease');
  assert.equal(blocked.sync.publish('TRAM-BK01','telemetry',[]),false,'blocked simulator cannot publish device data');
  console.log('PASS persisted MQTT client, pending reset lease recovery and adopted reset lease');
})().catch(error=>{console.error(error);process.exitCode=1;});
