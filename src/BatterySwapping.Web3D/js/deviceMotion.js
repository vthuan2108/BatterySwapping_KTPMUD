/* Abortable movement gate. State/events are committed by the caller only on completion. */
const DeviceMotion=(()=>{
 const active=new Map();let reduced=false;
 function run(key,kind,animate,valid,onComplete,onAbort){
  if(active.has(key))return false;
  const op={kind,cancel:null,valid};active.set(key,op);
  const finish=()=>{if(active.get(key)!==op)return;if(!valid()){cancel(key);return;}active.delete(key);onComplete();};
  op.abort=()=>{op.cancel?.();active.delete(key);onAbort?.();};
  op.cancel=animate(kind,reduced,finish)||null;
  return true;
 }
 function cancel(key){active.get(key)?.abort();}
 function check(){for(const [key,op] of active)if(!op.valid())cancel(key);}
 return {run,cancel,check,busy:key=>active.has(key),setReduced:v=>{reduced=!!v;},get reduced(){return reduced;}};
})();
if(typeof module!=='undefined')module.exports=DeviceMotion;
