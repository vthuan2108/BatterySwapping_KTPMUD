/* Real browser acceptance. Run through scripts/Test-Web3D-Recovery.ps1 only. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process');
const {chromium}=require(process.env.BSS_PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(__dirname,'../..'),out=path.join(root,'.runtime/web3d-recovery'),url='http://127.0.0.1:5084';
const results=[],errors=[];let browser,currentPage;
let internetProbePassed=false;
function manage(op){return new Promise((resolve,reject)=>{
 const child=spawn('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(root,'scripts/Test-Web3D-Recovery.ps1'),'-Operation',op],{cwd:root,stdio:'inherit',windowsHide:true});
 const timer=setTimeout(()=>{child.kill();reject(Error('Test process timed out: '+op));},45000);
 child.on('error',e=>{clearTimeout(timer);reject(e);});child.on('exit',code=>{clearTimeout(timer);code===0?resolve():reject(Error(`Test process ${op} failed: ${code}`));});
});}
async function until(fn,label,timeout=20000){const start=Date.now();while(Date.now()-start<timeout){if(await fn())return;await new Promise(r=>setTimeout(r,100));}throw Error('Timed out: '+label);}
async function snapshot(page){const r=await page.request.get(url+'/api/v1/device/TRAM-BK01/snapshot');assert(r.ok());return r.json();}
async function createPage(){
 const ctx=await browser.newContext({viewport:{width:1920,height:1080},serviceWorkers:'block'});
 // Internet is unavailable to this isolated browser; loopback API/MQTT stays reachable.
 await ctx.route('**/*',route=>{const u=new URL(route.request().url());return ['127.0.0.1','localhost'].includes(u.hostname)?route.continue():route.abort('internetdisconnected');});
 assert.equal(typeof ctx.routeWebSocket,'function','Playwright must support WebSocket routing for isolated offline acceptance');
 await ctx.routeWebSocket(/.*/,ws=>{const host=new URL(ws.url()).hostname;if(['127.0.0.1','localhost'].includes(host))ws.connectToServer();else ws.close();});
 if(!internetProbePassed){const probe=await ctx.newPage();await assert.rejects(probe.goto('https://bss-offline-check.invalid'),/ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED/);await probe.close();internetProbePassed=true;}
 const page=await ctx.newPage();currentPage=page;page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 await page.goto(url);await page.waitForFunction(()=>document.getElementById('lease-state').textContent.includes('có quyền'));
 await page.locator('#guided-login').click();await page.locator('#tab-auth-password').click();await page.locator('#username').fill('driver01');await page.locator('#password').fill('123456');await page.locator('#login-form button').click();
 await page.locator('#start-swap').waitFor({state:'visible'});
 return {ctx,page};
}
async function begin(page){await page.locator('#start-swap').click();await until(async()=>!!(await snapshot(page)).sessions[0],'reservation');return (await snapshot(page)).sessions[0];}
async function physical(page,kind){await page.waitForFunction(k=>{const b=document.getElementById('kiosk-physical-action');return b.textContent.includes(k)&&b.style.display!=='none'&&!b.disabled;},kind);await page.locator('#kiosk-physical-action').click();}
async function charged(page){await physical(page,'Cắm');await until(async()=>(await snapshot(page)).sessions[0]?.charged,'wallet charge');await page.waitForFunction(()=>{const b=document.getElementById('kiosk-physical-action');return b.textContent.includes('Rút')&&b.style.display!=='none'&&!b.disabled;});}
async function relogin(page){await page.waitForFunction(()=>!document.getElementById('guided-login').hidden);await page.locator('#guided-login').click();await page.locator('#tab-auth-password').click();await page.locator('#username').fill('driver01');await page.locator('#password').fill('123456');await page.locator('#login-form button').click();await page.waitForTimeout(1000);}
async function tools(page,s){await page.locator('#tab-bms').click();await page.getByRole('button',{name:`Chọn ngăn ${s.receiveSlot} trạm TRAM-BK01`,exact:true}).click();const detail=page.locator('.tools-card');if(!await detail.evaluate(e=>e.open))await detail.locator(':scope > summary').click();await page.locator('#device-session').selectOption(s.id);}
function record(name,details={}){results.push({name,...details});console.log('PASS',name,JSON.stringify(details));fs.writeFileSync(path.join(out,'browser-results.json'),JSON.stringify({results,errors},null,2));}
(async()=>{
 browser=await chromium.launch({executablePath:process.env.BSS_TEST_CHROME,headless:true,args:['--no-sandbox','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost']});
 // Desktop handoff must replace a different browser login without exposing a bearer token in the URL.
 {
  const ctx=await browser.newContext({viewport:{width:1366,height:768}});const page=await ctx.newPage();currentPage=page;page.on('pageerror',e=>errors.push(e.message));
  const login=await (await page.request.post(url+'/api/v1/auth/login',{data:{username:'driver01',password:'123456'}})).json();
  const ticket=await (await page.request.post(url+'/api/v1/auth/browser-ticket',{headers:{Authorization:'Bearer '+login.token},data:{}})).json();
  await page.goto(url+'/?station=TRAM-BK01#bss-ticket='+ticket.ticket);
  await page.waitForFunction(()=>document.getElementById('profile-identification').hidden===false);
  assert.equal(new URL(page.url()).hash,'');assert((await page.locator('#wallet-balance').innerText()).includes('150.000'));
  await page.locator('#profile-identification').click();await page.locator('#tab-auth-qr').click();
  await page.locator('.kiosk-pass-card[data-method="QR"] .btn-quick-scan').click();
  await page.waitForFunction(()=>document.getElementById('kiosk-modal').style.display==='none');
  assert.equal((await page.request.post(url+'/api/v1/auth/browser-exchange',{data:{ticket:ticket.ticket}})).status(),401);
  record('Desktop handoff, clean URL, live owner QR and one-time ticket at 1366x768');await ctx.close();
 }
 await manage('Reset');
 // Restart before receiving old battery; reservations must remain.
 {
  const {ctx,page}=await createPage();const s=await begin(page);await page.waitForFunction(()=>document.getElementById('kiosk-physical-action').style.display!=='none');
  await manage('Restart');await relogin(page);const after=(await snapshot(page)).sessions.find(x=>x.id===s.id);assert(after&&!after.charged&&!after.oldInserted);assert.equal(after.oldBatteryId,s.oldBatteryId);assert.equal(after.newBatteryId,s.newBatteryId);
  record('Restart before old receipt preserves session and reserved assets');await ctx.close();
 }
 await manage('Reset');
 await manage('HotReturn');
 // A hot old battery is received into custody, but no fee/dispense is allowed.
 {
  const {ctx,page}=await createPage();const s=await begin(page);await physical(page,'Cắm');
  await until(async()=>(await snapshot(page)).sessions.find(x=>x.id===s.id)?.oldInserted,'hot old receipt');
  const before=(await snapshot(page)).sessions.find(x=>x.id===s.id);assert(!before.charged&&before.state==='NeedsAssistance');
  await manage('Restart');await relogin(page);const snap=await snapshot(page),after=snap.sessions.find(x=>x.id===s.id);
  assert(after.oldInserted&&!after.charged&&after.state==='NeedsAssistance');assert(snap.slots.some(n=>n.soThuTu===s.returnSlot&&n.maPinHienTai===s.oldBatteryId));assert(!snap.commands.some(c=>c.sessionId===s.id&&c.command==='EJECT_BATTERY'));assert((await page.locator('#wallet-balance').innerText()).includes('150.000'));
  record('Restart after old receipt before fee retains custody and assistance, without charging or dispensing');await ctx.close();
 }
 await manage('Reset');
 // Restart exactly after receipt/charge, before collection. The same session finishes.
 {
  const {ctx,page}=await createPage();const s=await begin(page);await charged(page);await manage('Restart');await relogin(page);
  const before=(await snapshot(page)).sessions.find(x=>x.id===s.id);assert(before.charged&&before.oldInserted);
  await physical(page,'Rút');await page.waitForFunction(()=>document.querySelector('#guided-steps li:last-child').getAttribute('aria-current')==='step');
  assert((await page.locator('#wallet-balance').innerText()).includes('125.000'));await page.reload();await page.waitForFunction(()=>document.querySelector('#guided-steps li:last-child').getAttribute('aria-current')==='step');
  assert((await page.locator('#wallet-balance').innerText()).includes('125.000'));record('Restart after charge then collect/reload: fee charged once, assets retained');await ctx.close();
 }
 await manage('Reset');
 // Interrupt physical take by switching off MQTT, then reconcile and retry manually.
 {
  const {ctx,page}=await createPage();const s=await begin(page);await charged(page);await tools(page,s);
  await page.locator('#physical-action').click();await page.locator('#demo-mqtt-toggle').click();await page.waitForTimeout(6500);
  const held=(await snapshot(page)).sessions.find(x=>x.id===s.id);assert(held?.charged&&held.state==='NeedsAssistance');assert(!await page.evaluate(()=>DeviceMotion.busy('TRAM-BK01')));assert(await page.evaluate(id=>CabinetModel.getStation('TRAM-BK01').slots.find(s=>s.slotId===id).hasBattery,s.receiveSlot));
  await page.locator('#demo-mqtt-toggle').click();await page.waitForTimeout(1500);assert((await snapshot(page)).sessions.some(x=>x.id===s.id),'reconnect cannot silently complete take');
  await page.locator('#physical-action').click();await until(async()=>!(await snapshot(page)).sessions.some(x=>x.id===s.id),'manual collection after reconnect');await page.locator('#tab-swap').click();await page.waitForTimeout(1000);assert((await page.locator('#wallet-balance').innerText()).includes('125.000'));
  record('MQTT loss >5s during take retains assistance; reconnect waits for manual take and charges no extra fee');await ctx.close();
 }
 await manage('Reset');
 // Local overheat while physically taking: use ordinary simulator buttons only.
 {
  const {ctx,page}=await createPage();const s=await begin(page);await charged(page);await tools(page,s);
  await page.locator('#physical-action').click();await page.locator('#overheat').click();await until(async()=>(await snapshot(page)).cooldowns.some(c=>c.slotNumber===s.receiveSlot&&!c.clearedAt),'overheat persisted through MQTT');
  const snap=await snapshot(page);assert(snap.sessions.some(x=>x.id===s.id&&x.charged));assert(snap.cooldowns.some(c=>c.slotNumber===s.receiveSlot&&!c.clearedAt));assert(!await page.evaluate(()=>DeviceMotion.busy('TRAM-BK01')));
  await page.screenshot({path:path.join(out,'overheat-during-take.png')});record('Overheat during take locks slot, retains charged session, emits no completed take');await ctx.close();
 }
 await manage('Reset');
 // Lease rotation is caused by a real second page, never an injected physical event.
 {
  const {ctx,page}=await createPage();const s=await begin(page);await charged(page);await tools(page,s);
  await page.locator('#physical-action').click();const second=await ctx.newPage();await second.goto(url);await page.waitForTimeout(1800);
  const snap=await snapshot(page);assert(snap.sessions.some(x=>x.id===s.id),'handover must not finish interrupted take');assert(!await page.evaluate(()=>DeviceMotion.busy('TRAM-BK01')));
  assert(!await page.evaluate(()=>MqttSync.connected()||MqttSync.isLeased('TRAM-BK01')),'old tab must remain read-only after handover');
  await page.waitForTimeout(2500);assert(await second.evaluate(()=>MqttSync.connected()),'new owner retains stable MQTT connection');assert(!await page.evaluate(()=>MqttSync.connected()),'old owner must not reconnect and evict new owner');
  record('Lease handover during take aborts old simulator without duplicate asset event');await ctx.close();
 }
 await manage('Reset');
 // Smoke both cabinets via UI; measure frames after emitters reach steady state.
 {
  const {ctx,page}=await createPage();await page.locator('#tab-bms').click();await page.locator('.tools-card > summary').click();await page.locator('#runaway').click();
  await page.locator('#btn-station-cg').click();await page.locator('#runaway').click();await page.locator('#camera-overview').click();await page.waitForTimeout(2500);
  const fps=await page.evaluate(()=>new Promise(resolve=>{let frames=0,start=performance.now();function frame(now){frames++;if(now-start>=5000)resolve(frames*1000/(now-start));else requestAnimationFrame(frame);}requestAnimationFrame(frame);}));
  await page.screenshot({path:path.join(out,'smoke-two-cabinets.png')});assert(fps>=30,`Smoke FPS below target: ${fps}`);record('Two cabinets with smoke remain interactive above 30FPS',{fps});await ctx.close();
 }
 assert.equal(errors.length,0,'no uncaught browser exceptions');record('All browser scenarios ran with external Internet requests denied');
})().catch(async e=>{console.error(e);fs.writeFileSync(path.join(out,'browser-failure.txt'),e.stack);if(currentPage&&!currentPage.isClosed()){await currentPage.screenshot({path:path.join(out,'browser-failure.png')}).catch(()=>{});fs.writeFileSync(path.join(out,'browser-failure-ui.txt'),await currentPage.locator('body').innerText().catch(()=>''));}process.exitCode=1;}).finally(async()=>{await browser?.close();});
