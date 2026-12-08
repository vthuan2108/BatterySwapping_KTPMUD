const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.BSS_PLAYWRIGHT_MODULE||'playwright');
const url='http://127.0.0.1:5084',out=path.resolve('.runtime/web3d-recovery');let browser,page;
const errors=[];
async function until(fn,name,timeout=25000){const start=Date.now();while(Date.now()-start<timeout){if(await fn())return;await new Promise(r=>setTimeout(r,250));}throw Error('Timed out: '+name+' / '+await page.locator('#recovery-status').innerText());}
async function snapshot(){return (await page.request.get(url+'/api/v1/device/TRAM-BK01/snapshot')).json();}
(async()=>{
 browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--no-sandbox']});
 page=await browser.newPage({viewport:{width:1366,height:768}});page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url);await page.locator('#tab-bms').click();await until(async()=>(await snapshot()).status.online,'device online');
 const admin=await (await page.request.post(url+'/api/v1/auth/login',{data:{username:'admin',password:'123456'}})).json(),headers={Authorization:'Bearer '+admin.token};
 await page.request.post(url+'/api/v1/batteries',{headers,data:{maPin:'WEB-RECOVERY-SPARE',loaiPin:'Lithium LFP 72V-30Ah',soC:96,soH:94,nhietDo:28,dienAp:75,dungLuongThietKe:30,trangThai:'KhaDung'}});
 await page.request.post(url+'/api/v1/stations/TRAM-BK01/commands',{headers,data:{command:'CUT_OFF'}});
 await until(async()=>(await snapshot()).operatingState==='TamDung','stopped station persisted');
 await page.locator('#recovery-panel > summary').click();await page.locator('#recovery-username').fill('admin');await page.locator('#recovery-password').fill('123456');await page.locator('#recovery-login button').click();await page.locator('#recovery-controls').waitFor({state:'visible'});
 const seedAlerts=await (await page.request.get(url+'/api/v1/alerts',{headers})).json();
 for(const alert of seedAlerts.filter(x=>x.MaTram==='TRAM-BK01'&&!x.DaXuLy)){
  await page.locator('#recovery-refresh').click();await page.locator('#recovery-alert').selectOption(String(alert.MaCB));await page.locator('#recovery-resolve').click();await until(async()=>!(await (await page.request.get(url+'/api/v1/alerts',{headers})).json()).some(x=>x.MaCB===alert.MaCB&&!x.DaXuLy),'close initial safe alert');
 }
 const warm=(await snapshot()).slots.filter(n=>n.nhietDo>=35);
 if(warm.length){await page.locator('.tools-card > summary').click();for(const n of warm){await page.getByRole('button',{name:`Chọn ngăn ${n.soThuTu} trạm TRAM-BK01`,exact:true}).click();await page.locator('#cool').click();}await until(async()=>(await snapshot()).slots.every(n=>n.nhietDo<35),'initial cabinet cool',90000);await page.locator('.tools-card > summary').click();}
 await page.getByRole('button',{name:'Chọn ngăn 1 trạm TRAM-BK01',exact:true}).click();
 await page.locator('#recovery-restore').click();await until(async()=>(await snapshot()).operatingState==='HoatDong','restore stopped station through web UI');console.log('PASS stopped station remains accessible and restores through web staff controls');
 await page.locator('.tools-card > summary').click();await page.locator('#runaway').click();await until(async()=>(await snapshot()).cooldowns.some(c=>c.slotNumber===1&&!c.clearedAt),'emergency cooldown');
 await page.locator('#suppress-emergency').click();const began=Date.now();
 await page.locator('#recovery-reset').click();await until(async()=>/vĩnh viễn|thu hồi|làm mát|cách ly/i.test(await page.locator('#recovery-status').innerText()),'unsafe reset refused');
 await page.reload();await page.locator('#tab-bms').click();await page.locator('#recovery-panel > summary').click();await page.locator('#recovery-username').fill('admin');await page.locator('#recovery-password').fill('123456');await page.locator('#recovery-login button').click();await page.locator('#recovery-controls').waitFor({state:'visible'});
 console.log('WAIT observing five real minutes; page reload preserves paused station and thermal lock');
 await until(async()=>{const s=await snapshot(),c=s.cooldowns.find(c=>c.slotNumber===1&&!c.clearedAt);return c&&Date.now()>Date.parse(c.unlockAfter)&&c.stableUnder35Since&&Date.now()-Date.parse(c.stableUnder35Since)>=10000&&s.slots.find(n=>n.soThuTu===1).nhietDo<35;},'real cooling quarantine',390000);
 assert(Date.now()-began>=290000,'physics does not bypass real quarantine');
 await page.locator('#recovery-refresh').click();await until(async()=>(await page.locator('#recovery-battery option').allTextContents()).includes('WEB-RECOVERY-SPARE'),'spare inventory');await page.locator('#recovery-battery').selectOption('WEB-RECOVERY-SPARE');await page.locator('#recovery-replace').click();
 await until(async()=>(await snapshot()).commands.some(c=>c.command==='REPLACE_BATTERY'),'maintenance command');
 // Show the physical simulator action; staff forms are intentionally separate from device tools.
 await page.locator('.tools-card > summary').click();await page.locator('#replacement-action').waitFor({state:'visible'});await page.locator('#replacement-action').click();
 await until(async()=>(await snapshot()).slots.find(n=>n.soThuTu===1).maPinHienTai==='WEB-RECOVERY-SPARE','replacement ACK persisted');
 let s=await snapshot();assert.equal(s.operatingState,'TamDung');assert(s.slots.every(n=>n.khoaBaoTri),'replacement must preserve station lock');
 const a=await (await page.request.get(url+'/api/v1/alerts',{headers})).json();for(const alert of a.filter(x=>x.MaTram==='TRAM-BK01'&&!x.DaXuLy)){
  await page.locator('#recovery-refresh').click();await page.locator('#recovery-alert').selectOption(String(alert.MaCB));await page.locator('#recovery-resolve').click();await until(async()=>!(await (await page.request.get(url+'/api/v1/alerts',{headers})).json()).some(x=>x.MaCB===alert.MaCB&&!x.DaXuLy),'close alert');
 }
 await page.locator('#recovery-restore').click();await until(async()=>(await snapshot()).operatingState==='HoatDong','restore after replacement');s=await snapshot();assert(s.slots.every(n=>!n.khoaBaoTri));assert.equal(errors.length,0);
 await until(async()=>!(await page.locator('#recovery-tracking').innerText()).includes('RESTORE_STATION • Pending'),'UI command tracking completed');
 await page.screenshot({path:path.join(out,'station-recovery-complete.png')});fs.writeFileSync(path.join(out,'station-recovery-result.json'),JSON.stringify({passed:true,elapsedMs:Date.now()-began,errors,flow:'stop → web staff login → restore → smoke → suppress → reload → real quarantine → warehouse replacement → ACK → close alerts → restore'},null,2));console.log('PASS full web emergency recovery with real five-minute quarantine, replacement ACK and restored station');
})().catch(async e=>{console.error(e);if(page){await page.screenshot({path:path.join(out,'station-recovery-failed.png')}).catch(()=>{});fs.writeFileSync(path.join(out,'station-recovery-failed.txt'),await page.locator('body').innerText().catch(()=>''));}process.exitCode=1;}).finally(async()=>{await browser?.close();});
