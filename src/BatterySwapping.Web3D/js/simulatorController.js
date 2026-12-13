const SimulatorController = (() => {
  const STATION_IDS = ["TRAM-BK01", "TRAM-CG02"];
  const $ = (id) => document.getElementById(id);

  let view;
  const pageOptions = new URLSearchParams(location.search);
  let activeStationId = pageOptions.get("station") || "TRAM-BK01";
  if (!STATION_IDS.includes(activeStationId)) activeStationId = "TRAM-BK01";

  const stationData = {
    "TRAM-BK01": {
      id: "TRAM-BK01",
      name: "Trạm 1: ĐH Bách Khoa Hà Nội",
      shortName: "TRAM-BK01 • BÁCH KHOA",
      address: "Cổng Parabol Giải Phóng, P. Bách Khoa, Hai Bà Trưng, Hà Nội",
      posX: -1.55,
      accentColor: "#38bdf8",
      slots: [],
      selectedSlot: 1,
      snapshot: null,
      commands: JSON.parse(localStorage.getItem("bss-commands:TRAM-BK01") || "{}"),
      pending: JSON.parse(localStorage.getItem("bss-events:TRAM-BK01") || "[]"),
      leased: false,
    },
    "TRAM-CG02": {
      id: "TRAM-CG02",
      name: "Trạm 2: Cầu Giấy",
      shortName: "TRAM-CG02 • CẦU GIẤY",
      address: "Số 144 Xuân Thủy, Q. Cầu Giấy, Hà Nội",
      posX: 1.55,
      accentColor: "#10b981",
      slots: [],
      selectedSlot: 1,
      snapshot: null,
      commands: JSON.parse(localStorage.getItem("bss-commands:TRAM-CG02") || "{}"),
      pending: JSON.parse(localStorage.getItem("bss-events:TRAM-CG02") || "[]"),
      leased: false,
    },
  };
  for(const id of STATION_IDS)stationData[id].resetting=!!(localStorage.getItem("bss-reset:"+id)||localStorage.getItem("bss-startup:"+id));

  let backend = false;
  let token = sessionStorage.getItem("bss-token");
  let user = null;
  let session = null;
  let simSeconds = 0;
  let scale = 1;
  let updating = false;
  let connectionMonitoringAt = Infinity;
  let currentFee = null;
  let isKioskMode = false;
  let activeAuthTab = "qr";
  let scanInFlight = false;
  let readerErrorTimer = null;

  const READER_DEFAULT_TEXT = {
    QR: "Kéo thẻ QR thả vào đầu đọc",
    RFID: "Kéo thẻ RFID chạm vào đầu đọc",
  };

  function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function playReaderBeep(type = "scan") {
    try {
      const AudioCtx = typeof window !== "undefined" && (window.AudioContext || window.webkitAudioContext);
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const playTone = (freq, startOffset, duration, gainVal = 0.07, wave = "sine") => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = wave;
        osc.frequency.setValueAtTime(freq, now + startOffset);
        gain.gain.setValueAtTime(gainVal, now + startOffset);
        gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + startOffset);
        osc.stop(now + startOffset + duration);
      };
      if (type === "scan") {
        playTone(1320, 0, 0.07, 0.055, "sine");
      } else if (type === "success") {
        playTone(880, 0, 0.09, 0.065, "triangle");
        playTone(1318.5, 0.09, 0.14, 0.075, "triangle");
      } else if (type === "error") {
        playTone(260, 0, 0.12, 0.07, "sawtooth");
        playTone(210, 0.13, 0.16, 0.07, "sawtooth");
      }
      setTimeout(() => {
        try {
          ctx.close?.()?.catch?.(() => {});
        } catch {}
      }, 500);
    } catch {}
  }

  function getReaderZone(method) {
    return method === "RFID" ? $("rfid-reader-zone") : $("qr-reader-zone");
  }

  function getReaderStatusEl(method) {
    return method === "RFID" ? $("rfid-reader-status") : $("qr-reader-status");
  }

  function resetReaderState(method) {
    const methods = method ? [method] : ["QR", "RFID"];
    if (readerErrorTimer) {
      clearTimeout(readerErrorTimer);
      readerErrorTimer = null;
    }
    for (const m of methods) {
      const zone = getReaderZone(m);
      zone?.classList?.remove?.("is-drag-over", "is-scanning", "is-success", "is-error");
      const statusEl = getReaderStatusEl(m);
      if (statusEl) statusEl.textContent = READER_DEFAULT_TEXT[m];
    }
  }

  function switchAuthTab(tabName) {
    activeAuthTab = ["qr", "rfid", "password"].includes(tabName) ? tabName : "qr";
    const tabs = {
      qr: $("tab-auth-qr"),
      rfid: $("tab-auth-rfid"),
      password: $("tab-auth-password"),
    };
    const panels = {
      qr: $("auth-panel-qr"),
      rfid: $("auth-panel-rfid"),
      password: $("auth-panel-password"),
    };
    for (const key of ["qr", "rfid", "password"]) {
      const isSelected = key === activeAuthTab;
      tabs[key]?.classList?.toggle?.("active", isSelected);
      tabs[key]?.setAttribute?.("aria-selected", isSelected ? "true" : "false");
      if (panels[key]) panels[key].hidden = !isSelected;
    }
    resetReaderState();
    const modalNotice = $("modal-notice");
    if (modalNotice) modalNotice.textContent = "";
  }

  function isOverReaderZone(clientX, clientY, ghostRect, readerEl) {
    if (!readerEl || typeof readerEl.getBoundingClientRect !== "function") return false;
    const r = readerEl.getBoundingClientRect();
    if (!r || r.width === 0 || r.height === 0) return false;
    const pad = 16;
    if (
      clientX >= r.left - pad &&
      clientX <= r.right + pad &&
      clientY >= r.top - pad &&
      clientY <= r.bottom + pad
    ) {
      return true;
    }
    if (!ghostRect) return false;
    return !(
      ghostRect.right < r.left ||
      ghostRect.left > r.right ||
      ghostRect.bottom < r.top ||
      ghostRect.top > r.bottom
    );
  }

  async function performKioskScan(method, rawCode) {
    if (scanInFlight) return;
    const cleanMethod = String(method || "QR").trim().toUpperCase() === "RFID" ? "RFID" : "QR";
    const cleanCode = String(rawCode || "").trim();
    const zone = getReaderZone(cleanMethod);
    const statusEl = getReaderStatusEl(cleanMethod);

    if (readerErrorTimer) {
      clearTimeout(readerErrorTimer);
      readerErrorTimer = null;
    }
    zone?.classList?.remove?.("is-drag-over", "is-success", "is-error");

    if (!cleanCode) {
      zone?.classList?.add?.("is-error");
      playReaderBeep("error");
      const errMsg = cleanMethod === "QR" ? "Vui lòng nhập hoặc quét mã QR." : "Vui lòng nhập hoặc quẹt mã thẻ RFID.";
      if (statusEl) statusEl.textContent = "✕ " + errMsg;
      notice(errMsg);
      return;
    }

    scanInFlight = true;
    zone?.classList?.add?.("is-scanning");
    if (statusEl) {
      statusEl.textContent =
        cleanMethod === "QR" ? "Đang giải mã QR & xác thực..." : "Đang đọc chip RFID & xác thực...";
    }
    notice(cleanMethod === "QR" ? `Đang quét mã QR (${cleanCode})...` : `Đang đọc thẻ RFID (${cleanCode})...`);
    playReaderBeep("scan");

    try {
      const [, apiResult] = await Promise.allSettled([
        delay(700),
        api("auth/kiosk-scan", "POST", { method: cleanMethod, code: cleanCode }),
      ]);

      if (apiResult.status !== "fulfilled") {
        throw apiResult.reason || Error("Mã QR hoặc thẻ RFID không hợp lệ.");
      }

      const r = apiResult.value;
      if (!r?.user || r.user.role !== "KhachHang") {
        throw Error("Kiosk yêu cầu tài khoản khách hàng. Quản trị dùng Desktop.");
      }

      zone?.classList?.remove?.("is-scanning", "is-error");
      zone?.classList?.add?.("is-success");
      const successText = "✓ Xác thực thành công: " + r.user.name;
      if (statusEl) statusEl.textContent = successText;
      notice(successText);
      playReaderBeep("success");

      await delay(550);

      token = r.token;
      user = r.user;
      sessionStorage.setItem("bss-token", token);
      closeKioskModal();
      isKioskMode = true;
      zoomToStationFront(activeStationId);
      await refresh();
    } catch (err) {
      zone?.classList?.remove?.("is-scanning", "is-success");
      zone?.classList?.add?.("is-error");
      playReaderBeep("error");
      const msg = err?.message || "Mã QR hoặc thẻ RFID không hợp lệ.";
      if (statusEl) statusEl.textContent = "✕ " + msg;
      notice(msg);
      readerErrorTimer = setTimeout(() => {
        if (!scanInFlight) {
          zone?.classList?.remove?.("is-error");
        }
      }, 2200);
    } finally {
      scanInFlight = false;
    }
  }

  function notice(text) {
    const el = $("notice");
    if (el) el.textContent = text;
    const modalNotice = $("modal-notice");
    if (modalNotice) modalNotice.textContent = text;
  }

  async function api(path, method = "GET", body, authToken = token) {
    return MqttSync.json(path, {
      method,
      headers: authToken ? { Authorization: "Bearer " + authToken } : {},
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  }

  async function resetSimulation(adminToken, stationId=activeStationId) {
    const st=stationData[stationId];
    const storageKey="bss-reset:"+stationId;
    let request=JSON.parse(localStorage.getItem(storageKey)||"null");
    if(!st || st.resetInFlight || (!st.leased && !request) || !MqttSync.connected())return;
    const wasPending=!!request;
    request ||= {requestId:crypto.randomUUID(),clientId:MqttSync.clientId(),leaseId:MqttSync.leaseId(stationId)};
    localStorage.setItem(storageKey,JSON.stringify(request));
    st.resetting=true;st.resetInFlight=true;st.resetEpoch=(st.resetEpoch||0)+1;
    try {
      const result=await api(`stations/${stationId}/simulation/reset`,"POST",request,adminToken);
      MqttSync.applyLease(stationId,result.leaseId);
      st.leased=true;
      st.commands={};st.pending=[];st.slots=[];st.snapshot=null;
      localStorage.setItem("bss-cooldowns:"+stationId,"[]");
      persist(stationId);
      localStorage.removeItem(storageKey);
      st.resetting=false;
      await snapshotRefresh(stationId);
      notice(`Đã reset ${stationId}; thông số pin mới được lưu tại máy chủ.`);
    } catch(error) {
      // A lost response may already have rotated the lease. Keep the request and pause
      // this station until the same request is retried, without sending stale telemetry.
      if(!wasPending && error.status && error.status<500){localStorage.removeItem(storageKey);st.resetting=false;}
      notice(error.message+(st.resetting?" Trạm tạm dừng; bấm Reset Simulation để thử lại cùng yêu cầu.":""));
      throw error;
    } finally {st.resetInFlight=false;render();}
  }

  function persist(stId) {
    const ids = stId ? [stId] : STATION_IDS;
    for (const id of ids) {
      localStorage.setItem("bss-commands:" + id, JSON.stringify(stationData[id].commands));
      localStorage.setItem("bss-events:" + id, JSON.stringify(stationData[id].pending));
      localStorage.setItem("bss-cooldowns:" + id, JSON.stringify(stationData[id].slots.filter(s=>s.cooldownUntil || s.permanentLock || s.emergencyCutoff || s.isThermalRunaway || s.isSmokeDetected).map(s=>({slotNumber:s.id,batteryId:s.batteryId,startedAt:s.cooldownStartedAt,lastHotAt:s.lastHotAt,unlockAfter:s.cooldownUntil,stableUnder35Since:s.stableUnder35Since,incidentCount:s.incidentCount,requiresAdmin:s.requiresAdmin,emergencyCutoff:!!s.emergencyCutoff,permanentLock:!!s.permanentLock,isThermalRunaway:!!s.isThermalRunaway,isSmokeDetected:!!s.isSmokeDetected}))));
    }
  }

  async function initializeSimulation(stationId) {
    const st = stationData[stationId];
    if (!st.leased || st.startupInFlight || localStorage.getItem("bss-reset:"+stationId)) return;
    const key = "bss-startup:"+stationId;
    let request = JSON.parse(localStorage.getItem(key)||"null");
    request ||= {requestId:crypto.randomUUID(),clientId:MqttSync.clientId(),leaseId:MqttSync.leaseId(stationId)};
    localStorage.setItem(key,JSON.stringify(request));
    st.resetting = true;
    st.startupInFlight = true;
    try {
      const result = await MqttSync.json(`device/${stationId}/simulation/start`,{
        method:"POST",body:JSON.stringify(request),
      });
      MqttSync.applyLease(stationId,result.leaseId);
      st.commands = {}; st.pending = []; st.slots = []; st.snapshot = null;
      localStorage.setItem("bss-cooldowns:"+stationId,"[]");
      localStorage.removeItem(key);
      st.resetting = false;
      persist(stationId);
      await snapshotRefresh(stationId);
    } catch (error) {
      if (error.status && error.status < 500) {
        localStorage.removeItem(key);
        st.resetting = false;
        await snapshotRefresh(stationId);
      }
      notice(error.message);
    } finally { st.startupInFlight = false; }
  }

  function syncSlotThermalFromSnapshot(slot, snapshot) {
    if (!Array.isArray(snapshot?.thermalStates)) {
      slot.incidentCount = 0;
      slot.totalIncidents = 0;
      slot.requiresAdmin = false;
      slot.permanentLock = false;
      slot.emergencyShutdown = false;
      return;
    }
    const ts = slot.batteryId ? snapshot.thermalStates.find((t) => t.batteryId === slot.batteryId) : null;
    slot.incidentCount = ts ? (ts.incidentCount || 0) : 0;
    slot.totalIncidents = ts ? (ts.totalIncidents || 0) : 0;
    slot.requiresAdmin = ts ? !!ts.requiresAdmin : false;
    slot.permanentLock = ts ? !!ts.permanentLock : false;
    slot.emergencyShutdown = ts ? !!ts.emergencyShutdown : false;
  }

  function syncCooldowns(st, rows=[]) {
    let saved=[];try{saved=JSON.parse(localStorage.getItem("bss-cooldowns:"+st.id)||"[]");}catch{}
    const thermalStates=Array.isArray(st.snapshot?.thermalStates)?st.snapshot.thermalStates:null;
    for(const slot of st.slots){
      const local=saved.find(r=>r.slotNumber===slot.id);
      if(local && (!local.batteryId || local.batteryId===slot.batteryId)){
        if(local.batteryId && local.batteryId===slot.batteryId){
          slot.incidentCount=local.incidentCount||slot.incidentCount||0;
          slot.requiresAdmin=!!local.requiresAdmin;
          slot.permanentLock=!!(slot.permanentLock||local.permanentLock);
          slot.emergencyCutoff=!!(slot.emergencyCutoff||local.emergencyCutoff);
          slot.isThermalRunaway=!!(slot.isThermalRunaway||local.isThermalRunaway);
          slot.isSmokeDetected=!!(slot.isSmokeDetected||local.isSmokeDetected);
        }
        slot.cooldownStartedAt=slot.cooldownStartedAt||local.startedAt;
        if(local.lastHotAt) slot.lastHotAt=Math.max(slot.lastHotAt||0,local.lastHotAt);
        slot.cooldownUntil=Math.max(slot.cooldownUntil||0,local.unlockAfter||0);
        if(!slot.stableUnder35Since && local.stableUnder35Since && slot.temperature<35 && !slot.isThermalRunaway && !slot.isSmokeDetected){
          slot.stableUnder35Since=local.stableUnder35Since;
        }
      }
      const slotRows=rows.filter(r=>r.slotNumber===slot.id);
      const activeServer=slotRows.find(r=>!r.clearedAt);
      const server=activeServer||slotRows.find(r=>slot.batteryId && r.batteryId===slot.batteryId)||null;
      if(server){
        const sameBattery=!!(slot.batteryId && server.batteryId===slot.batteryId);
        if(sameBattery){
          slot.incidentCount=server.incidentCount||0;
          slot.requiresAdmin=!!server.requiresAdmin;
          slot.emergencyCutoff=!!server.emergencyCutoff;
        }
        const start=Date.parse(server.startedAt),until=Date.parse(server.unlockAfter),cleared=server.clearedAt?Date.parse(server.clearedAt):null;
        const lastHot=server.lastHotAt?Date.parse(server.lastHotAt):null;
        const stableSince=server.stableUnder35Since?Date.parse(server.stableUnder35Since):null;
        if(cleared){
          if(sameBattery && (slot.cooldownUntil || slot.isOverheated) && cleared>=(slot.cooldownStartedAt||0) && Date.now()>=(slot.cooldownUntil||0) && slot.temperature<35 && !slot.isThermalRunaway && !slot.isSmokeDetected){
            BmsModel.clear(slot);
            if(st.cutOffLatched || (st.snapshot?.operatingState && st.snapshot.operatingState!=="HoatDong"))slot.isLocked=true;
          }
        } else if(!server.batteryId || sameBattery){
          slot.cooldownStartedAt=slot.cooldownStartedAt||start;
          if(lastHot && Number.isFinite(lastHot)) slot.lastHotAt=Math.max(slot.lastHotAt||0,lastHot);
          if(Number.isFinite(until)) slot.cooldownUntil=Math.max(slot.cooldownUntil||0,until);
          if(stableSince && Number.isFinite(stableSince) && slot.temperature<35 && !slot.isThermalRunaway && !slot.isSmokeDetected){
            slot.stableUnder35Since=slot.stableUnder35Since?Math.min(slot.stableUnder35Since,stableSince):stableSince;
          }
        }
      }
      if(thermalStates){
        const ts=slot.batteryId?thermalStates.find(t=>t.batteryId===slot.batteryId):null;
        const hasActiveCooldown=!!(activeServer && (!activeServer.batteryId || activeServer.batteryId===slot.batteryId));
        if(!hasActiveCooldown){
          slot.incidentCount=ts?(ts.incidentCount||0):0;
          slot.totalIncidents=ts?(ts.totalIncidents||0):0;
          slot.requiresAdmin=ts?!!ts.requiresAdmin:false;
        } else {
          slot.totalIncidents=ts?(ts.totalIncidents||0):0;
        }
        slot.permanentLock=ts?!!ts.permanentLock:false;
        slot.emergencyShutdown=ts?!!ts.emergencyShutdown:false;
      }
      BmsModel.protect(slot);
    }
    persist(st.id);
  }
  function canReplaceLockedSlot(slot, now = Date.now()) {
    if (!slot) return false;
    if (!BmsModel.locked(slot, now)) return true;
    return !!(
      slot.permanentLock &&
      !slot.isThermalRunaway &&
      !slot.isSmokeDetected &&
      slot.temperature < 35 &&
      now >= (slot.cooldownUntil || 0) &&
      !!slot.stableUnder35Since &&
      (now - slot.stableUnder35Since) >= BmsModel.stableUnder35Ms
    );
  }

  function emptyRecalledSlot(slot, isLocked) {
    BmsModel.clear(slot);
    Object.assign(slot, {
      batteryId:null, hasBattery:false, soc:0, soh:0, voltage:0, current:0,
      isLocked, isDoorOpen:false, isEjected:false, isCharging:false,
      permanentLock:false, emergencyShutdown:false, incidentCount:0, totalIncidents:0,
    });
  }

  function installReplacement(st, slot, battery, isLocked) {
    BmsModel.clear(slot);
    Object.assign(slot, {
      batteryId:battery.maPin, hasBattery:true, soc:battery.soC, soh:battery.soH,
      designCapacityAh:battery.dungLuongThietKe||30, temperature:battery.nhietDo,
      voltage:battery.dienAp, current:0, isLocked, isDoorOpen:false, isEjected:false,
      isCharging:false, permanentLock:false, emergencyShutdown:false,
    });
    syncSlotThermalFromSnapshot(slot, st.snapshot);
  }

  function runBatteryMaintenance(st, id) {
    const command = st.commands[id];
    if (!command?.pending || !command.waitingReplacement || !st.snapshot || !st.leased ||
        st.resetting || !MqttSync.connected()) return;
    const slot = st.slots.find(t => t.id === command.slotNumber);
    if (!slot || slot.isDoorOpen || slot.temperature >= 35 || !canReplaceLockedSlot(slot)) return;

    const keepLocked = command.preserveStationLock || !!st.cutOffLatched || st.snapshot.operatingState === "TamDung";
    if (command.recall) {
      command.success = slot.hasBattery && slot.permanentLock && slot.batteryId === command.batteryId;
      if (command.success) emptyRecalledSlot(slot, keepLocked);
    } else {
      const battery = st.snapshot.batteries.find(p => p.maPin === command.batteryId);
      command.success = !!battery && battery.nhietDo < 35 && battery.soH >= 80 &&
        !STATION_IDS.some(station => stationData[station].slots.some(t => t.batteryId === command.batteryId));
      if (command.success) installReplacement(st, slot, battery, keepLocked);
    }
    command.waitingReplacement = false;
    persist(st.id);
    ack(st.id, id);
    visuals(st.id, slot);
    render();
  }
  function updateSafety(st) {
    if(st.slots.some(s=>s.isThermalRunaway || s.isSmokeDetected || s.emergencyCutoff))st.cutOffLatched=true;
    if(st.cutOffLatched)for(const slot of st.slots)Object.assign(slot,{isLocked:true,isDoorOpen:false,isEjected:false,current:0,isCharging:false});
    for(const slot of st.slots) BmsModel.protect(slot);
    for(const command of Object.values(st.commands)){
      if(!command.waitingForCooling)continue;
      if(command.automatic && BmsModel.hardFault(st.slots.find(x=>x.id===command.slotNumber)))continue;
      const slot=st.slots.find(x=>x.id===command.slotNumber);
      if(slot && backend && MqttSync.connected() && st.snapshot?.status?.online && BmsModel.ready(slot) && (!command.batteryId||slot.batteryId===command.batteryId)){
        BmsModel.clear(slot);Object.assign(slot,{isDoorOpen:false,isEjected:false,isLocked:!!command.preserveStationLock || !!st.cutOffLatched || !!(st.snapshot?.operatingState && st.snapshot.operatingState!=="HoatDong")});
        if(!command.automatic)slot.incidentCount=0;
        command.waitingForCooling=false;command.success=true;
      }
    }
    persist(st.id);
  }
  const stateNames = {
    AwaitingOldBattery: "Chờ cắm pin cũ",
    Dispensing: "Đã chốt phí — chờ lấy pin mới",
    NeedsAssistance: "Cần kỹ thuật viên hỗ trợ",
    ClosingCancelled: "Đang đóng ngăn để hủy",
    ClosingExpired: "Hết thời gian — đang đóng ngăn",
    Completed: "Đổi pin hoàn tất",
    Cancelled: "Đã hủy",
    Expired: "Phiên đã hết hạn",
    ReturningOldBattery: "Chờ nhận lại pin cũ",
    Returned: "Đã trả lại pin cũ — chưa thu phí",
  };

  function setActiveStation(stId, animateCamera = false) {
    if (!stationData[stId]) return;
    activeStationId = stId;

    // Update switcher tab visual state
    const btnBk = $("btn-station-bk");
    const btnCg = $("btn-station-cg");
    if (btnBk && btnCg) {
      btnBk.classList.toggle("active", stId === "TRAM-BK01");
      btnCg.classList.toggle("active", stId === "TRAM-CG02");
    }
    const asideBk = $("aside-btn-bk");
    const asideCg = $("aside-btn-cg");
    if (asideBk && asideCg) {
      asideBk.classList.toggle("active", stId === "TRAM-BK01");
      asideCg.classList.toggle("active", stId === "TRAM-CG02");
    }

    if (animateCamera && view && typeof TWEEN !== "undefined") {
      const posX = stationData[stId].posX;
      new TWEEN.Tween(view.controls.target)
        .to({ x: posX, y: 0.2, z: 0 }, 600)
        .easing(TWEEN.Easing.Cubic.Out)
        .start();

      new TWEEN.Tween(view.camera.position)
        .to({ x: posX, y: 0.2, z: 4.8 }, 600)
        .easing(TWEEN.Easing.Cubic.Out)
        .start();
    }

    render();
  }

  function render() {
    const st = stationData[activeStationId];
    if (!st) return;

    if($("reset-simulation"))$("reset-simulation").disabled=(!st.leased&&!localStorage.getItem("bss-reset:"+st.id))||st.resetInFlight||!backend||!MqttSync.connected();
    if($("reset-status"))$("reset-status").textContent=st.resetting?"Trạm tạm dừng vì chưa xác nhận kết quả reset. Đăng nhập Admin và bấm Reset Simulation để thử lại cùng yêu cầu.":"";

    const s = st.slots.find((t) => t.id === st.selectedSlot) || st.slots[0];
    if (!s) return;

    // Update aside header
    const titleEl = $("station-title");
    if (titleEl) {
      const isOnline = backend && MqttSync.connected() && st.snapshot?.status?.online;
      titleEl.innerHTML = `${st.shortName} <span class="station-status-pill ${isOnline ? "online" : "offline"}">${isOnline ? "● Trực tuyến" : "● Chưa đồng bộ"}</span>`;
    }
    const addrEl = $("station-address");
    if (addrEl) addrEl.textContent = st.address;

    const slotTitleEl = $("slot-title");
    if (slotTitleEl) {
      slotTitleEl.textContent = `Ngăn ${s.id} • ${s.batteryId || "Trống"}`;
    }

    const formatSafetyStatus = (slot) => {
      const nowMs = Date.now();
      const stableSec = slot.stableUnder35Since
        ? Math.min(10, Math.max(0, Math.floor((nowMs - slot.stableUnder35Since) / 1000)))
        : 0;
      if (slot.isThermalRunaway || slot.isSmokeDetected) {
        return "🔥 KHẨN CẤP: Thoát nhiệt / Khói (Tự sinh nhiệt — đã ngắt CUT_OFF)";
      }
      if (slot.permanentLock) {
        if (slot.cooldownUntil && nowMs < slot.cooldownUntil) {
          const rem = Math.ceil((slot.cooldownUntil - nowMs) / 1000);
          return `⛔ KHÓA VĨNH VIỄN (khẩn hoặc tổng ≥7 đợt) — còn ${Math.floor(rem / 60)}:${String(rem % 60).padStart(2, "0")} cách ly, bắt buộc thay thu hồi`;
        }
        if (slot.temperature >= 35) return "⛔ KHÓA VĨNH VIỄN — đang làm mát <35°C để thay thu hồi";
        if (stableSec < 10) return `⛔ CHỜ THU HỒI — ổn định <35°C (${stableSec}s/10s)`;
        return "⛔ KHÓA VĨNH VIỄN — chờ kỹ thuật viên thu hồi pin";
      }
      if (slot.cooldownUntil && nowMs < slot.cooldownUntil) {
        const rem = Math.ceil((slot.cooldownUntil - nowMs) / 1000);
        const timerStr = `${Math.floor(rem / 60)}:${String(rem % 60).padStart(2, "0")}`;
        const detail = slot.temperature < 35 && slot.stableUnder35Since
          ? ` • ổn định <35°C: ${stableSec}s/10s`
          : slot.temperature >= 55
          ? " • đang quá nhiệt (gia hạn trượt 5p)"
          : "";
        return `${slot.emergencyCutoff ? "🚨 NGẮT KHẨN • " : ""}${timerStr} còn lại (5 phút thực trượt${detail}) — cấm cắm/rút`;
      }
      if (BmsModel.locked(slot)) {
        if (slot.temperature >= 35) return "Đã hết 5 phút — tiếp tục làm mát xuống <35°C";
        if (!slot.stableUnder35Since || (nowMs - slot.stableUnder35Since) < BmsModel.stableUnder35Ms) {
          return `Đang kiểm tra ổn định <35°C (${stableSec}s/10s)`;
        }
        if (BmsModel.hardFault(slot)) {
          return `${slot.emergencyCutoff ? "🚨 Ngắt khẩn • " : ""}Chờ Admin xác nhận trên App Desktop`;
        }
        return "Đã ổn định <35°C (10s/10s) — chờ máy chủ tự phục hồi";
      }
      if (slot.thermalPreventiveHold || slot.temperature >= 45) {
        return "⚠️ Ngắt sạc phòng ngừa 0A (45–54.9°C) — giữ làm mát đến <40°C";
      }
      return "Không khóa";
    };

    const metrics = [
      ["Mức pin", s.hasBattery ? s.soc.toFixed(1) + "%" : "—"],
      ["Sức khỏe", s.hasBattery ? s.soh.toFixed(1) + "%" : "—"],
      ["Nhiệt độ", s.temperature.toFixed(1) + " °C"],
      ["Điện áp", s.voltage.toFixed(1) + " V"],
      ["Dòng sạc", s.current.toFixed(1) + " A"],
      ["Tăng tốc sạc demo", "×" + BmsModel.profile.chargeSpeed.toLocaleString("vi-VN")],
      ["Giai đoạn sạc", ({CC:"Giữ dòng (CC)",CV:"Giữ điện áp (CV)",Full:"Đã đầy",Blocked:"Tạm dừng",Empty:"Ngăn trống"})[s.chargeStage] || "Đang đồng bộ"],
      ["Dung lượng hiệu dụng", s.hasBattery && Number.isFinite(s.effectiveCapacityAh) ? s.effectiveCapacityAh.toFixed(1) + " Ah" : "—"],
      ["Cửa hộc", s.isDoorOpen ? "Mở" : "Đóng"],
      ["Khóa bảo trì", s.isLocked ? "Đang khóa" : "Bình thường"],
      ["Làm mát", s.isCooling ? (BmsModel.locked(s) ? "Đang bật (Tự động khóa nhiệt)" : s.thermalPreventiveHold ? "Đang bật (Phòng ngừa <40°C)" : "Đang bật (Thủ công)") : "Tắt"],
      ["Số lần quá nhiệt", `${s.incidentCount||0} / 3${s.permanentLock ? " — KHÓA VĨNH VIỄN" : BmsModel.hardFault(s) ? " — cần quản trị viên" : ""}`],
      ...(s.hasBattery && (s.totalIncidents || 0) >= 3 ? [["Lịch sử quá nhiệt", `Tổng lịch sử: ${s.totalIncidents} lần — ${s.permanentLock ? "Đã khóa vĩnh viễn, bắt buộc thu hồi" : "khuyến nghị kiểm định/thay pin"}`]] : []),
      ["Khóa an toàn (thời gian thực)", formatSafetyStatus(s)],
    ];

    const metricsEl = $("metrics");
    if (metricsEl) {
      metricsEl.replaceChildren(
        ...metrics.flatMap(([a, b]) => {
          let dt = document.createElement("dt");
          let dd = document.createElement("dd");
          dt.textContent = a;
          dd.textContent = b;
          return [dt, dd];
        })
      );
    }

    const gridEl = $("slots-grid");
    if (gridEl) {
      gridEl.replaceChildren(
        ...st.slots.map((t) => {
          let b = document.createElement("button");
          const isEmergencyOrOverheated =
            t.temperature >= 55 || BmsModel.hardFault(t) || t.requiresAdmin || !!t.isThermalRunaway || !!t.isSmokeDetected || !!t.permanentLock;
          const isCoolingLocked = BmsModel.locked(t) && !isEmergencyOrOverheated;
          let statusColor = isEmergencyOrOverheated
            ? "#ef4444"
            : isCoolingLocked
            ? "#fbbf24"
            : !t.hasBattery
            ? "#64748b"
            : t.soc >= 90
            ? "#10b981"
            : "#f59e0b";

          b.className = "slot-btn" + (t.id === st.selectedSlot ? " selected" : "");
          b.innerHTML = `
            <div class="slot-header">
              <span class="slot-id">#${t.id}</span>
              <span class="slot-dot" style="background:${statusColor}"></span>
            </div>
            <div class="slot-soc" style="color:${t.hasBattery ? (t.soc >= 90 ? "#34d399" : "#fbbf24") : "#94a3b8"}">
              ${t.hasBattery ? Math.round(t.soc) + "%" : "Trống"}
            </div>
            <div class="slot-sub">${t.hasBattery ? t.temperature.toFixed(0) + "°C" : "—"}</div>
          `;
          b.style.borderColor = isEmergencyOrOverheated
            ? "#ef4444"
            : isCoolingLocked
            ? "#fbbf24"
            : !t.hasBattery
            ? "#40536a"
            : t.soc >= 90
            ? "#10b981"
            : "#f59e0b";
          b.setAttribute("aria-label", `Chọn ngăn ${t.id} trạm ${st.id}`);
          b.onclick = () => {
            st.selectedSlot = t.id;
            render();
          };
          return b;
        })
      );
    }

    // Kiosk Area
    const stNameEl = $("kiosk-station-name");
    if (stNameEl) {
      stNameEl.textContent = `${st.name} (${st.id})`;
    }

    const walletEl = $("wallet-balance");
    if (walletEl) {
      walletEl.textContent = user
        ? `Ví hiện tại: ${Number($("flow-info").dataset.balance || 0).toLocaleString("vi-VN")} đ`
        : "";
    }

    const userNameEl = $("kiosk-user-name");
    if (userNameEl) {
      userNameEl.textContent = user ? user.name : "Khách hàng";
    }

    // Chuyển đổi giữa Bảng thông số BMS và Bảng định hướng Kiosk ở cột bên phải
    const asideBms = $("aside-bms-view");
    const asideKiosk = $("aside-kiosk-view");
    if (asideBms && asideKiosk) {
      const showKioskAside = !!(user && isKioskMode);
      asideBms.style.display = showKioskAside ? "none" : "block";
      asideKiosk.style.display = showKioskAside ? "block" : "none";
    }

    const kioskAsideTitle = $("kiosk-aside-title");
    if (kioskAsideTitle) {
      kioskAsideTitle.textContent = st.id === "TRAM-BK01" ? "Trạm 1: ĐH Bách Khoa (TRAM-BK01)" : "Trạm 2: Cầu Giấy (TRAM-CG02)";
    }

    const active = session && !["Completed", "Cancelled", "Expired", "Returned"].includes(session.state);
    const sessionAtOtherStation = !!(user && active && session?.stationId && session.stationId !== st.id);
    const otherHintEl = $("kiosk-other-station-hint");
    const otherHintTextEl = $("kiosk-other-station-text");
    const switchStationBtn = $("btn-switch-session-station");
    if (otherHintEl) {
      otherHintEl.style.display = sessionAtOtherStation ? "flex" : "none";
      if (sessionAtOtherStation) {
        const targetStName = stationData[session.stationId]?.name || session.stationId;
        if (otherHintTextEl) {
          otherHintTextEl.textContent = `Bạn đang có phiên đổi pin (${stateNames[session.state] || session.state}) tại ${targetStName} (${session.stationId}). Vui lòng chuyển sang trạm này để tiếp tục thao tác.`;
        }
        if (switchStationBtn) {
          switchStationBtn.textContent = `Chuyển sang ${session.stationId}`;
          switchStationBtn.onclick = () => setActiveStation(session.stationId, true);
        }
      }
    }

    const startSwapBtn = $("start-swap");
    if (startSwapBtn) {
      startSwapBtn.hidden = !user || !!active;
      startSwapBtn.disabled = st.resetting || !st.leased || !backend || !MqttSync.connected() || currentFee === null;
      startSwapBtn.textContent = currentFee === null ? "Đang tải phí dịch vụ…" : `BẮT ĐẦU ĐỔI PIN (${currentFee.toLocaleString("vi-VN")} đ)`;
    }
    const cancelSwapBtn = $("cancel-swap");
    if (cancelSwapBtn) {
      cancelSwapBtn.hidden = !user || !active;
    }

    const stepBadge = $("step-badge");
    const stepMainText = $("step-main-text");
    if (stepBadge && stepMainText) {
      if (session) {
        stepBadge.textContent = `BƯỚC: ${stateNames[session.state] || session.state}`;
        const stationTag = sessionAtOtherStation ? ` [Tại ${session.stationId}]` : "";
        stepMainText.textContent = `${session.oldBatteryId} → Hộc #${session.returnSlot} / Lấy ${session.newBatteryId} tại Hộc #${session.receiveSlot}${stationTag}`;
      } else if (user) {
        stepBadge.textContent = "BƯỚC 1: SẴN SÀNG";
        stepMainText.textContent = `Sẵn sàng thực hiện đổi pin tại ${st.id}`;
      }
    }

    const flowInfoEl = $("flow-info");
    if (flowInfoEl) {
      if (session) {
        flowInfoEl.textContent = `Phí dịch vụ: ${session.fee.toLocaleString("vi-VN")} đ · ${session.charged ? "Đã trừ ví" : "Giữ chỗ phí"}. ${session.note || ""}`;
      } else if (user) {
        flowInfoEl.textContent = currentFee === null ? "Đang tải chính sách phí." : `Phí dịch vụ: ${currentFee.toLocaleString("vi-VN")} đ / lượt. Xác nhận để giữ chỗ ví và pin.`;
      }
    }

    const action = $("physical-action");
    const kioskAction = $("kiosk-physical-action");
    if (action) {
      action.hidden = true;
      action.disabled = st.resetting || !st.leased || !backend || !MqttSync.connected();
    }
    if (kioskAction) {
      kioskAction.style.display = "none";
      kioskAction.disabled = st.resetting || !st.leased || !backend || !MqttSync.connected();
    }

    const physicalSession = (st.snapshot?.sessions || []).find(
      (x) => x.state === "ReturningOldBattery" || x.state === "AwaitingOldBattery" || (x.charged && ["Dispensing", "NeedsAssistance"].includes(x.state))
    );

    if (physicalSession) {
      if (physicalSession.state === "ReturningOldBattery") {
        const t = st.slots.find((x) => x.id === physicalSession.returnSlot);
        if (t?.isDoorOpen && t.batteryId === physicalSession.oldBatteryId && !t.isLocked && !BmsModel.locked(t) && t.temperature <= 45) {
          const txt = `[MÔ PHỎNG] Nhận lại pin ${t.batteryId} và đóng ngăn #${t.id}`;
          if (action) {
            action.hidden = false;
            action.textContent = txt;
            action.onclick = () => returnOld(st.id, physicalSession);
          }
          if (kioskAction) {
            kioskAction.style.display = "block";
            kioskAction.textContent = txt;
            kioskAction.onclick = () => returnOld(st.id, physicalSession);
          }
        }
      } else if (physicalSession.state === "AwaitingOldBattery") {
        const t = st.slots.find((x) => x.id === physicalSession.returnSlot);
        if (t?.isDoorOpen && !t.hasBattery && !t.isLocked && !BmsModel.locked(t)) {
          const txt = `👉 [MÔ PHỎNG] Cắm pin ${physicalSession.oldBatteryId} vào Hộc #${t.id} & Đóng hộc`;
          if (action) {
            action.hidden = false;
            action.textContent = txt;
            action.onclick = () => insertOld(st.id, physicalSession);
          }
          if (kioskAction) {
            kioskAction.style.display = "block";
            kioskAction.textContent = txt;
            kioskAction.onclick = () => insertOld(st.id, physicalSession);
          }
        }
      } else {
        const t = st.slots.find((x) => x.id === physicalSession.receiveSlot);
        if (t?.isEjected && !t.isLocked && !BmsModel.locked(t) && t.temperature <= 45) {
          const txt = `👉 [MÔ PHỎNG] Rút pin mới ${physicalSession.newBatteryId} từ Hộc #${t.id} & Đóng hộc`;
          if (action) {
            action.hidden = false;
            action.textContent = txt;
            action.onclick = () => takeNew(st.id, physicalSession);
          }
          if (kioskAction) {
            kioskAction.style.display = "block";
            kioskAction.textContent = txt;
            kioskAction.onclick = () => takeNew(st.id, physicalSession);
          }
        }
      }
    }

    const overheatBtn = $("overheat");
    if (overheatBtn) {
      const overheatLocked = BmsModel.locked(s);
      overheatBtn.disabled = st.resetting || !st.leased || !s.hasBattery || overheatLocked;
      overheatBtn.textContent = overheatLocked
        ? (s.permanentLock ? "⛔ Đã khóa vĩnh viễn" : BmsModel.hardFault(s) ? "🔒 Quá nhiệt / Chờ Admin" : "🔒 Đang cách ly 5 phút")
        : "⚠️ Mô phỏng quá nhiệt 65°C";
    }
    const coolBtn = $("cool");
    if (coolBtn) {
      coolBtn.disabled = st.resetting || !st.leased || !s.hasBattery;
      coolBtn.textContent = BmsModel.locked(s)
        ? "❄️ Đang làm mát (Khóa nhiệt)"
        : (s.thermalPreventiveHold || s.temperature >= 45)
        ? "❄️ Đang làm mát (Ngắt sạc <40°C)"
        : s.isCooling
        ? "❄️ Tắt làm mát"
        : "❄️ Bật làm mát";
    }
    const runawayBtn = $("runaway");
    const suppressBtn = $("suppress-emergency");
    if(suppressBtn)suppressBtn.disabled=st.resetting || !st.leased || !(s.isThermalRunaway || s.isSmokeDetected);
    if (runawayBtn) {
      const activeRunaway = !!(s.isThermalRunaway || s.isSmokeDetected);
      runawayBtn.disabled = st.resetting || !st.leased || !s.hasBattery || activeRunaway;
      runawayBtn.textContent = activeRunaway
        ? "🔥 Đang thoát nhiệt & khói (CUT_OFF)"
        : "🔥 Thoát nhiệt & Khói";
    }

    const simTimeEl = $("sim-time");
    if (simTimeEl) {
      simTimeEl.textContent = `Thời gian mô phỏng ${Math.floor(simSeconds / 60)}:${String(Math.floor(simSeconds % 60)).padStart(2, "0")}`;
    }
  }

  function visuals(stationId, s) {
    CabinetModel.setBatteryPresence(stationId, s.id, s.hasBattery, true);
    CabinetModel.setBatteryEjected(stationId, s.id, !!s.isEjected, true);

    // Xác định màu LED viền quanh hộp pin theo yêu cầu:
    // 1. ĐỎ: Lỗi khẩn cấp hoặc quá nhiệt (s.temperature >= 55, BmsModel.hardFault, s.requiresAdmin)
    // 2. VÀNG CAM: Đang trong quá trình khóa làm mát an toàn sau nhiệt (temperature < 55)
    // 3. XANH LÁ CÂY: Pin đầy sẵn sàng (s.soc >= 90 hoặc s.soc >= 80 khi không sạc)
    // 4. VÀNG: Pin đang sạc (s.isCharging hoặc s.soc < 90)
    // 5. TẮT / XÁM MỜ: Ngăn trống (không có pin)
    let ledColor = 0x334155;
    let ledIntensity = 0.6;

    const isEmergencyOrOverheated =
      s.temperature >= 55 || BmsModel.hardFault(s) || s.requiresAdmin || !!s.isThermalRunaway || !!s.isSmokeDetected || !!s.permanentLock;
    const isCoolingLocked = BmsModel.locked(s) && !isEmergencyOrOverheated;

    if (isEmergencyOrOverheated) {
      ledColor = 0xef4444; // ĐỎ: Lỗi khẩn cấp / quá nhiệt
      ledIntensity = 2.8;
    } else if (isCoolingLocked) {
      ledColor = 0xfbbf24; // VÀNG CAM: Làm mát an toàn
      ledIntensity = 2.0;
    } else if (s.hasBattery) {
      if (s.soc >= 90 || (!s.isCharging && s.soc >= 80)) {
        ledColor = 0x10b981; // XANH LÁ CÂY: Pin đầy sẵn sàng
        ledIntensity = 2.4;
      } else {
        ledColor = 0xf59e0b; // VÀNG: Đang sạc
        ledIntensity = 2.2;
      }
    }

    CabinetModel.setSlotLedColor(stationId, s.id, ledColor, ledIntensity);
    CabinetModel.updateBatteryDisplay(stationId, s.id, s.soc, s.isCharging);
    CabinetModel.setAlarmLight(stationId, s.id, isEmergencyOrOverheated || BmsModel.locked(s), isEmergencyOrOverheated ? 0xef4444 : 0xfbbf24);

    const emitterKey = `${stationId}_${s.id}`;
    const stObj = CabinetModel.getStation(stationId);
    const slotObj = stObj?.slots.find((x) => x.slotId === s.id);

    const shouldEmitSmoke = s.temperature >= 55 || !!s.isSmokeDetected || !!s.isThermalRunaway;
    if (shouldEmitSmoke && slotObj && !ParticleSystem.isOverheating(emitterKey)) {
      ParticleSystem.startOverheat(emitterKey, slotObj.smokeAnchor);
    }
    if (!shouldEmitSmoke) {
      ParticleSystem.stopOverheat(emitterKey);
    }
  }

  function sendEvent(stationId, event, s, slotId, battery) {
    const st = stationData[stationId];
    if (!st) return;
    st.slots.forEach(t=>BmsModel.protect(t));
    st.pending.push({ event, sessionId: s.id, slotNumber: slotId, batteryId: battery });
    persist(stationId);
    flush(stationId);
  }

  function insertOld(stationId, s) {
    const st = stationData[stationId];
    if (!st || st.resetting || st.pending.some((e) => e.sessionId === s.id && e.event === "OLD_INSERTED")) return;
    if (!backend || !MqttSync.connected() || !st.snapshot?.sessions.some(x=>x.id===s.id && x.state==="AwaitingOldBattery")) return;
    const t = st.slots.find((x) => x.id === s.returnSlot);
    if (!t?.isDoorOpen || t.hasBattery || t.isLocked || BmsModel.locked(t)) return;

    const old = st.snapshot?.batteries.find((p) => p.maPin === s.oldBatteryId);
    if (!old) {
      notice("Không đọc được BMS pin trả.");
      return;
    }
    Object.assign(t, {
      hasBattery: true,
      batteryId: s.oldBatteryId,
      designCapacityAh: old.dungLuongThietKe||30,
      soc: old.soC,
      soh: old.soH,
      temperature: old.nhietDo,
      voltage: old.dienAp,
      current: 0,
      isDoorOpen: false,
      isCharging: false,
    });
    syncSlotThermalFromSnapshot(t, st.snapshot);
    sendEvent(stationId, "OLD_INSERTED", s, t.id, t.batteryId);
    visuals(stationId, t);
    render();
  }

  function takeNew(stationId, s) {
    const st = stationData[stationId];
    if (!st || st.resetting || st.pending.some((e) => e.sessionId === s.id && e.event === "NEW_TAKEN")) return;
    if (!backend || !MqttSync.connected() || !st.snapshot?.sessions.some(x=>x.id===s.id && x.charged && ["Dispensing","NeedsAssistance"].includes(x.state))) return;
    const t = st.slots.find((x) => x.id === s.receiveSlot);
    if (!t?.isEjected || t.isLocked || BmsModel.locked(t) || t.temperature > 45) return;

    Object.assign(t, {
      hasBattery: false,
      batteryId: null,
      soc: 0,
      current: 0,
      voltage: 0,
      isDoorOpen: false,
      isCharging: false,
      isEjected: false,
      isCooling: false,
    });
    syncSlotThermalFromSnapshot(t, st.snapshot);
    sendEvent(stationId, "NEW_TAKEN", s, t.id, s.newBatteryId);
    visuals(stationId, t);
    render();
  }

  function returnOld(stationId, session) {
    const st = stationData[stationId];
    const slot = st?.slots.find(x => x.id === session.returnSlot);
    if (!st?.snapshot?.sessions.some(x => x.id === session.id && x.state === "ReturningOldBattery")) return;
    if (st?.resetting || !st?.leased || !backend || !MqttSync.connected() || !slot?.isDoorOpen || slot.isLocked || BmsModel.locked(slot) || slot.temperature > 45 || slot.batteryId !== session.oldBatteryId) return;
    if (st.pending.some(e => e.sessionId === session.id && e.event === "OLD_RETURNED")) return;
    Object.assign(slot, {hasBattery:false,batteryId:null,soc:0,current:0,voltage:0,isDoorOpen:false,isCharging:false,isEjected:false,isCooling:false});
    syncSlotThermalFromSnapshot(slot, st.snapshot);
    sendEvent(stationId, "OLD_RETURNED", session, slot.id, session.oldBatteryId);
    visuals(stationId, slot); render();
  }

  function handleCommand(c) {
    const targetStation = c.stationId || activeStationId;
    const st = stationData[targetStation];
    if (!st || !st.leased || st.resetting) return;

    if (c.command === "REPLACE_BATTERY" || c.command === "RECALL_BATTERY") {
      const existing = st.commands[c.commandId];
      if (!existing) {
        st.commands[c.commandId] = {
          recall: c.command === "RECALL_BATTERY",
          preserveStationLock: !!c.preserveStationLock,
          slotNumber: c.slotNumber, batteryId: c.batteryId, waitingReplacement: true, pending: true,
        };
        persist(targetStation);
      }
      if (st.commands[c.commandId].waitingReplacement) runBatteryMaintenance(st, c.commandId);
      else if (st.commands[c.commandId].pending) ack(targetStation, c.commandId);
      return;
    }

    if (st.commands[c.commandId]) {
      if(st.commands[c.commandId].waitingForCooling){const slot=st.slots.find(x=>x.id===c.slotNumber);if(slot)slot.isCooling=true;}
      ack(targetStation, c.commandId);
      return;
    }

    let success = true;
    let waitingForCooling = false;
    const s = st.slots.find((t) => t.id === c.slotNumber);

    if (c.command === "RESTORE_STATION" ? st.slots.some(t=>BmsModel.locked(t)) :
        ["UNLOCK_SLOT","EJECT_BATTERY","RETURN_OLD_BATTERY","UNLOCK_MAINTENANCE"].includes(c.command) && BmsModel.locked(s)) {
      st.commands[c.commandId]={success:false,pending:true,slotNumber:c.slotNumber,batteryId:c.batteryId,sessionId:c.sessionId};persist(targetStation);ack(targetStation,c.commandId);return;
    }
    switch (c.command) {
      case "UNLOCK_SLOT":
        success = !!s && !s.isLocked && s.temperature < 55;
        if (success) {
          s.isDoorOpen = true;
          s.current = 0;
          s.isCharging = false;
        }
        break;
      case "CLOSE_SLOT":
        if (s) s.isDoorOpen = false;
        else success = false;
        break;
      case "LOCK_SLOT":
        if (s) {
          s.isLocked = true;
          s.isDoorOpen = false;
          s.current = 0;
        } else success = false;
        break;
      case "UNLOCK_MAINTENANCE":
        success = !!s && !BmsModel.locked(s) && s.temperature < 55 && !st.cutOffLatched;
        if (success) {
          s.isLocked = false;
          s.isOverheated = false;
        }
        break;
      case "EJECT_BATTERY":
        success =
          !!s &&
          s.batteryId === c.batteryId &&
          !s.isLocked &&
          s.temperature <= 45 &&
          s.soc >= 90 &&
          s.soh >= 80;
        if (success) {
          s.isEjected = true;
          s.isDoorOpen = true;
          s.current = 0;
          s.isCharging = false;
        }
        break;
      case "CUT_OFF":
        st.cutOffLatched=true;
        st.slots.forEach((t) =>
          Object.assign(t, {
            isLocked: true,
            isDoorOpen: false,
            isEjected: false,
            current: 0,
            isCharging: false,
          })
        );
        break;
      case "RESTORE_STATION":
        success = st.slots.every((t) => t.temperature < 35 && !t.isThermalRunaway && !t.isSmokeDetected && !t.permanentLock);
        if (success) {
          st.cutOffLatched=false;
          st.slots.forEach((t) =>
            Object.assign(t, {
              isLocked: false,
              isDoorOpen: false,
              isOverheated: false,
              emergencyCutoff: false,
            })
          );
        }
        break;
      case "TRIGGER_OVERHEAT":
        if (s) {
          s.temperature = 65;
          BmsModel.step(s, 0);
        } else success = false;
        break;
      case "AUTO_RESET_ALARM":
      case "RESET_ALARM":
        success = !!s && s.hasBattery && !s.permanentLock && (!c.batteryId || c.batteryId === s.batteryId) && (c.command !== "AUTO_RESET_ALARM" || !BmsModel.hardFault(s));
        if (success) {
          s.isCooling = true; s.isLocked = true; s.isDoorOpen = false; s.isEjected = false; s.current = 0;
          waitingForCooling = true;
        }
        break;
      case "RETURN_OLD_BATTERY":
        success = !!s && s.hasBattery && s.batteryId === c.batteryId && s.temperature <= 45;
        if (success) Object.assign(s,{isLocked:false,isDoorOpen:true,isCharging:false,current:0,isEjected:false});
        break;
      case "QUERY_STATUS":
        if (st.commands[c.batteryId]) ack(targetStation, c.batteryId);
        break;
      default:
        success = false;
    }

    st.commands[c.commandId] = {
      success,
      waitingForCooling,
      automatic: c.command === "AUTO_RESET_ALARM",
      preserveStationLock: !!c.preserveStationLock,
      sessionId: c.sessionId,
      slotNumber: c.slotNumber,
      batteryId: c.batteryId,
      pending: true,
    };
    persist(targetStation);
    st.slots.forEach((slot) => visuals(targetStation, slot));
    ack(targetStation, c.commandId);
    render();
  }

  function ack(stationId, id) {
    const st = stationData[stationId];
    const c = st?.commands[id];
    if (c && !c.waitingForCooling && !c.waitingReplacement) {
      MqttSync.publish(stationId, "acks", st.slots, {
        event: "ACK",
        commandId: id,
        sessionId: c.sessionId,
        slotNumber: c.slotNumber,
        batteryId: c.batteryId,
        success: c.success,
      });
    }
  }

  function flush(stationId) {
    const ids = stationId ? [stationId] : STATION_IDS;
    for (const id of ids) {
      const st = stationData[id];
      if (!st || !st.leased || st.resetting) continue;

      MqttSync.publish(id, "telemetry", st.slots);
      for (const [cmdId, c] of Object.entries(st.commands)) {
        if (c.pending) ack(id, cmdId);
      }
      for (const event of st.pending) {
        MqttSync.publish(id, "events", st.slots, event);
      }
    }
  }

  async function snapshotRefresh(stationId) {
    const st = stationData[stationId];
    if (!st) return;

    if(st.resetting)return;
    const epoch=st.resetEpoch||0;
    const next = await MqttSync.json(`device/${stationId}/snapshot`);
    if(st.resetting || epoch!==(st.resetEpoch||0))return;
    st.snapshot = next;

    if (MqttSync.leaseId(stationId) && next.status?.ownerId && next.status.ownerId !== MqttSync.clientId()) {
      st.leased = false;
      notice(`Trạm ${stationId} đã được một simulator khác tiếp quản.`);
    }

    const hadSlots = st.slots.length > 0;
    if (!hadSlots) {
      st.slots = next.slots.map((n) => ({
        id: n.soThuTu,
        batteryId: n.maPinHienTai,
        hasBattery: !!n.maPinHienTai,
        designCapacityAh: next.batteries.find(p=>p.maPin===n.maPinHienTai)?.dungLuongThietKe || 30,
        soc: n.soC,
        soh: n.soH,
        temperature: n.nhietDo,
        voltage: n.dienAp,
        current: n.dongDien,
        isCharging: n.dongDien > 0,
        isDoorOpen: n.cuaDangMo,
        isLocked: n.khoaBaoTri,
        isOverheated: n.nhietDo >= 55 || n.trangThaiPin === "LoiQuaNhiet",
        isEjected: false,
      }));

      for (const c of next.commands) {
        const local = st.commands[c.commandId];
        if (!["Sent","Unconfirmed"].includes(c.status) || !local?.success || !local.pending || local.waitingReplacement) continue;
        const slot = st.slots.find(t => t.id === c.slotNumber);
        if (!slot) continue;
        const keepLocked = !!c.preserveStationLock || next.operatingState === "TamDung";
        if (c.command === "RECALL_BATTERY" && slot.batteryId === c.batteryId) emptyRecalledSlot(slot, keepLocked);
        if (c.command === "REPLACE_BATTERY" && slot.batteryId !== c.batteryId) {
          const battery = next.batteries.find(p => p.maPin === c.batteryId);
          if (battery) installReplacement(st, slot, battery, keepLocked);
        }
      }

      for (const e of st.pending) {
        const t = st.slots.find((x) => x.id === e.slotNumber);
        if (!t) continue;
        if (e.event === "OLD_INSERTED") {
          const old = next.batteries.find((p) => p.maPin === e.batteryId);
          if (old) {
            Object.assign(t, {
              hasBattery: true,
              batteryId: e.batteryId,
              designCapacityAh: old.dungLuongThietKe||30,
              soc: old.soC,
              soh: old.soH,
              temperature: old.nhietDo,
              isDoorOpen: false,
            });
          }
        }
        if (e.event === "NEW_TAKEN" || e.event === "OLD_RETURNED") {
          Object.assign(t, { hasBattery: false, batteryId: null, soc: 0, current: 0, isEjected: false });
        }
      }

      for (const s of next.sessions) {
        if (s.charged) {
          const t = st.slots.find((x) => x.id === s.receiveSlot);
          if (
            t &&
            next.commands.some(
              (c) => c.sessionId === s.id && c.command === "EJECT_BATTERY" && c.status === "Completed"
            )
          ) {
            t.isEjected = true;
            t.isDoorOpen = true;
            t.current = 0;
          }
        }
      }
      st.slots.forEach((slot) => visuals(stationId, slot));
    }
    syncCooldowns(st,next.cooldowns||[]);

    st.pending = st.pending.filter((e) => {
      const s = next.sessions.find((x) => x.id === e.sessionId);
      return !!s && (e.event === "OLD_INSERTED" ? !s.oldInserted : !["Completed", "Returned"].includes(s.state));
    });

    for (const c of next.commands) {
      if (st.commands[c.commandId] && ["Completed", "Failed", "Cancelled"].includes(c.status)) {
        st.commands[c.commandId].pending = false;
        st.commands[c.commandId].waitingForCooling = false;
        st.commands[c.commandId].waitingReplacement = false;
      }
    }

    // Resume maintenance after reload or if MQTT delivery preceded a usable snapshot.
    for (const c of next.commands) {
      if (["RECALL_BATTERY","REPLACE_BATTERY"].includes(c.command) && ["Sent","Unconfirmed"].includes(c.status) &&
          (!st.commands[c.commandId] || st.commands[c.commandId].waitingReplacement)) handleCommand(c);
    }

    for(const command of Object.values(st.commands)){
      if(command.waitingForCooling){const slot=st.slots.find(x=>x.id===command.slotNumber);if(slot)slot.isCooling=true;}
    }

    if (hadSlots) {
      const hasStationWidePending = Object.values(st.commands).some(
        (c) => c.pending && !c.slotNumber
      );
      const activeCooldownSlots = new Set(
        (next.cooldowns || []).filter((cd) => !cd.clearedAt).map((cd) => cd.slotNumber)
      );
      const activeSessionSlots = new Set();
      for (const sess of next.sessions || []) {
        if (!["Completed", "Cancelled", "Expired", "Returned"].includes(sess.state)) {
          if (sess.returnSlot) activeSessionSlots.add(sess.returnSlot);
          if (sess.receiveSlot) activeSessionSlots.add(sess.receiveSlot);
        }
      }
      for (const n of next.slots || []) {
        const slot = st.slots.find((x) => x.id === n.soThuTu);
        if (!slot) continue;
        const hasPendingEvent = st.pending.some((e) => e.slotNumber === slot.id);
        const hasPendingCmd = Object.values(st.commands).some(
          (c) =>
            c.slotNumber === slot.id &&
            (c.pending || c.waitingForCooling || c.waitingReplacement)
        );
        const isIdle =
          !hasPendingEvent &&
          !hasPendingCmd &&
          !activeSessionSlots.has(slot.id) &&
          !slot.isDoorOpen &&
          !slot.isEjected &&
          !BmsModel.locked(slot);
        if (!isIdle) continue;

        let changed = false;
        const nextBatId = n.maPinHienTai || null;
        if (nextBatId !== (slot.batteryId || null)) {
          const bat = next.batteries?.find((p) => p.maPin === nextBatId);
          Object.assign(slot, {
            batteryId: nextBatId,
            hasBattery: !!nextBatId,
            designCapacityAh: bat?.dungLuongThietKe || 30,
            soc: nextBatId ? n.soC : 0,
            soh: nextBatId ? n.soH : 0,
            temperature: nextBatId ? n.nhietDo : 28,
            voltage: nextBatId ? n.dienAp : 0,
            current: nextBatId ? n.dongDien : 0,
            isCharging: !!nextBatId && n.dongDien > 0,
            isDoorOpen: !!n.cuaDangMo,
            isLocked: !!n.khoaBaoTri,
            isOverheated: !!nextBatId && (n.nhietDo >= 55 || n.trangThaiPin === "LoiQuaNhiet"),
            isEjected: false,
            isCooling: false,
          });
          syncSlotThermalFromSnapshot(slot, next);
          changed = true;
        } else if (
          !hasStationWidePending &&
          !st.cutOffLatched &&
          !activeCooldownSlots.has(slot.id) &&
          typeof n.khoaBaoTri === "boolean" &&
          slot.isLocked !== n.khoaBaoTri
        ) {
          slot.isLocked = n.khoaBaoTri;
          if (slot.isLocked) {
            slot.current = 0;
            slot.isCharging = false;
          }
          changed = true;
        }
        if (changed) visuals(stationId, slot);
      }
    }

    persist(stationId);
    return next;
  }

  function updateConnectionBadge(text, isOnline) {
    const connEl = $("connection");
    if (!connEl) return;
    connEl.textContent = text;
    if (isOnline === true || text.includes("trực tuyến") || text.includes("đã kết nối") || text.includes("ONLINE")) {
      connEl.className = "status-pill";
    } else if (text.includes("Mất kết nối") || text.includes("không kết nối") || text.includes("lỗi") || text.includes("hết hạn") || text.includes("OFFLINE")) {
      connEl.className = "status-pill offline";
    } else {
      connEl.className = "status-pill warning";
    }
  }

  function notifyConnectionState() {
    if (typeof ConnectionNotice === "undefined") return;
    if (!backend) {
      ConnectionNotice.report("backend", "Không kết nối được backend. Kiểm tra server đang chạy, chỉ giữ một tab mô phỏng và tải lại trang.");
      return;
    }
    if (Date.now() < connectionMonitoringAt) return;
    if (!STATION_IDS.every(id => stationData[id].leased)) {
      ConnectionNotice.report("lease", "Tab này không có quyền điều khiển một hoặc nhiều trạm. Có thể một tab mô phỏng khác đang hoạt động. Đóng các tab khác rồi tải lại trang này.");
    } else if (!MqttSync.connected()) {
      ConnectionNotice.report("mqtt", "Mất kết nối MQTT với thiết bị mô phỏng. Kiểm tra broker cục bộ. Nếu chưa kết nối lại, chỉ giữ một tab và tải lại trang.");
    } else if (STATION_IDS.some(id => !stationData[id].snapshot?.status?.online)) {
      ConnectionNotice.report("device", "Backend chưa nhận được dữ liệu từ tủ mô phỏng. Chỉ mở một tab Web3D; nếu trạng thái này kéo dài, tải lại trang để đồng bộ kết nối.");
    } else {
      ConnectionNotice.report(null);
    }
  }

  async function refresh() {
    if (updating) return;
    updating = true;

    try {
      for (const id of STATION_IDS) {
        await snapshotRefresh(id);
      }
      backend = true;
      if (user) { const price = await api("pricing"); currentFee = Number(price.fee); }

      // Active station commands check for dispensing
      const activeSt = stationData[activeStationId];
      if (activeSt?.snapshot) {
        for (const c of activeSt.snapshot.commands) {
          if (
            c.command === "EJECT_BATTERY" &&
            c.status === "Completed" &&
            activeSt.snapshot.sessions.some(
              (s) => s.id === c.sessionId && ["Dispensing", "NeedsAssistance"].includes(s.state)
            )
          ) {
            const t = activeSt.slots.find((x) => x.id === c.slotNumber);
            if (t?.hasBattery && !t.isLocked) t.isEjected = true;
          }
        }
      }

      if (user) {
        const all = await api("swaps");
        session =
          all.find((s) => !["Completed", "Cancelled", "Expired", "Returned"].includes(s.state)) ||
          all[0] ||
          null;

        if (session && ["Completed", "Cancelled", "Expired", "Returned"].includes(session.state)) {
          sessionStorage.removeItem("bss-request");
        }
        const wallet = await api("wallet");
        $("flow-info").dataset.balance = wallet?.SoDuVi ?? 0;
      }

      const bothLeased = STATION_IDS.every((id) => stationData[id].leased);
      if (bothLeased) {
        if (MqttSync.connected()) {
          updateConnectionBadge("● TELEMETRY ONLINE (2 TRẠM)", true);
        } else {
          updateConnectionBadge("● ĐANG CHỜ MQTT", false);
        }
      } else {
        updateConnectionBadge("● ĐANG KẾT NỐI SIMULATOR…", false);
      }
      render();
    } catch (e) {
      if (e.status === 401) {
        user = null;
        token = null;
        session = null;
        sessionStorage.removeItem("bss-token");
        backend = true;
        updateConnectionBadge("● CẦN ĐĂNG NHẬP LẠI", false);
        notice("Phiên đăng nhập hết hạn. Dữ liệu đổi pin vẫn được lưu tại server.");
      } else {
        backend = false;
        updateConnectionBadge("● MẤT KẾT NỐI BACKEND", false);
        notice(e.message);
      }
      render();
    } finally {
      updating = false;
      notifyConnectionState();
    }
  }

  async function acquire() {
    try {
      const leases = await MqttSync.connect(STATION_IDS, handleCommand, (ok, text) => {
        updateConnectionBadge(ok ? "● TELEMETRY ONLINE (2 TRẠM)" : "● " + text.toUpperCase(), ok);
        notifyConnectionState();
      });
      for (const id of STATION_IDS) {
        stationData[id].leased = !!leases[id]?.leaseId;
      }
    } catch (e) {
      notice(e.message);
      setTimeout(() => {
        if (!STATION_IDS.every((id) => stationData[id].leased)) acquire();
      }, 5000);
    }
  }

  // Camera helper functions at controller scope
  function zoomToKiosk(stId) {
    if (!view || !view.camera || !view.controls) return;
    const posX = stationData[stId]?.posX ?? (stId === "TRAM-BK01" ? -1.55 : 1.55);
    if (typeof TWEEN !== "undefined") {
      new TWEEN.Tween(view.camera.position)
        .to({ x: posX, y: 1.15, z: 2.2 }, 650)
        .easing(TWEEN.Easing.Cubic.Out)
        .start();
      new TWEEN.Tween(view.controls.target)
        .to({ x: posX, y: 0.95, z: 0.6 }, 650)
        .easing(TWEEN.Easing.Cubic.Out)
        .start();
    }
  }

  function zoomToOverview() {
    if (!view || !view.camera || !view.controls) return;
    if (typeof TWEEN !== "undefined") {
      new TWEEN.Tween(view.camera.position)
        .to({ x: 0, y: 1.6, z: 7.5 }, 650)
        .easing(TWEEN.Easing.Cubic.Out)
        .start();
      new TWEEN.Tween(view.controls.target)
        .to({ x: 0, y: 0.4, z: 0 }, 650)
        .easing(TWEEN.Easing.Cubic.Out)
        .start();
    }
  }

  function zoomToStationFront(stId) {
    if (!view || !view.camera || !view.controls) return;
    const posX = stationData[stId]?.posX ?? (stId === "TRAM-BK01" ? -1.55 : 1.55);
    if (typeof TWEEN !== "undefined") {
      new TWEEN.Tween(view.camera.position)
        .to({ x: posX, y: 0.25, z: 4.2 }, 650)
        .easing(TWEEN.Easing.Cubic.Out)
        .start();
      new TWEEN.Tween(view.controls.target)
        .to({ x: posX, y: 0.15, z: 0 }, 650)
        .easing(TWEEN.Easing.Cubic.Out)
        .start();
    }
  }

  function openKioskModal(stId) {
    const targetStation = stId || activeStationId;
    if (targetStation !== activeStationId) {
      setActiveStation(targetStation, false);
    }
    if (user) {
      // Đã đăng nhập: Chuyển thẳng sang Bảng định hướng Kiosk ở cột bên phải, không hiện pop-up che 3D
      isKioskMode = true;
      zoomToStationFront(activeStationId);
      render();
      return;
    }
    // Chưa đăng nhập: Mở pop-up xác thực Kiosk (QR / RFID / Tài khoản)
    zoomToKiosk(activeStationId);
    switchAuthTab("qr");
    const modal = $("kiosk-modal");
    if (modal) modal.style.display = "flex";
    render();
  }

  function closeKioskModal() {
    resetReaderState();
    const modal = $("kiosk-modal");
    if (modal) modal.style.display = "none";
    if (!isKioskMode) {
      zoomToOverview();
    }
  }

  if (typeof window !== "undefined") {
    window.openKioskModal = openKioskModal;
    window.closeKioskModal = closeKioskModal;
  }

  function setupScene() {
    view = SceneView.init($("canvas-container"));
    CabinetModel.buildCabinet(view.scene);
    ParticleSystem.init(view.scene);

    const resize = () => {
      let w = $("canvas-container").clientWidth;
      let h = $("canvas-container").clientHeight;
      view.camera.aspect = w / h;
      view.camera.updateProjectionMatrix();
      view.renderer.setSize(w, h);
    };
    window.addEventListener("resize", resize);
    resize();

    // 3D Pointer Hover: Change cursor to pointer when hovering over Kiosk Touchscreen or Slots
    view.renderer.domElement.addEventListener("pointermove", (e) => {
      let rect = e.currentTarget.getBoundingClientRect();
      let ray = new THREE.Raycaster();
      ray.setFromCamera(
        new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1),
        view.camera
      );
      let isHoverInteractive = false;
      for (const hit of ray.intersectObjects(view.scene.children, true)) {
        let obj = hit.object;
        while (obj) {
          if (obj.userData?.isKiosk || obj.userData?.slotId) {
            isHoverInteractive = true;
            break;
          }
          obj = obj.parent;
        }
        if (isHoverInteractive) break;
      }
      view.renderer.domElement.style.cursor = isHoverInteractive ? "pointer" : "default";
    });

    // 3D Pointer/Click Raycasting: Touch kiosk or select slot directly in 3D
    let down = null;
    view.renderer.domElement.addEventListener("pointerdown", (e) => (down = { x: e.clientX, y: e.clientY }));
    view.renderer.domElement.addEventListener("pointerup", (e) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
      let rect = e.currentTarget.getBoundingClientRect();
      let ray = new THREE.Raycaster();
      ray.setFromCamera(
        new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1),
        view.camera
      );

      for (const hit of ray.intersectObjects(view.scene.children, true)) {
        let obj = hit.object;
        let isKioskHit = false;
        let hitStation = null;
        let hitSlot = null;
        while (obj) {
          if (obj.userData?.isKiosk) {
            isKioskHit = true;
            hitStation = obj.userData.stationId;
            break;
          }
          if (obj.userData?.stationId) {
            hitStation = hitStation || obj.userData.stationId;
            hitSlot = hitSlot || obj.userData.slotId;
          }
          obj = obj.parent;
        }

        if (isKioskHit) {
          openKioskModal(hitStation || activeStationId);
          return;
        }

        if (hitStation) {
          if (hitStation !== activeStationId) {
            setActiveStation(hitStation, false);
          }
          if (hitSlot) {
            stationData[hitStation].selectedSlot = hitSlot;
          }
          render();
          return;
        }
      }
    });

    let clock = new THREE.Clock();
    function animate() {
      requestAnimationFrame(animate);
      const dt = clock.getDelta();
      if (typeof TWEEN !== "undefined") TWEEN.update();
      ParticleSystem.update(dt);
      view.controls.update();
      view.renderer.render(view.scene, view.camera);
    }
    animate();
  }

  function tick(elapsed) {
    for(const id of STATION_IDS){
      const st=stationData[id];
      if(!st.leased || st.resetting)continue;
      for(const slot of st.slots){
        if(elapsed>5 || !MqttSync.connected())slot.stableUnder35Since=null;
        BmsModel.step(slot,elapsed,scale);visuals(id,slot);
      }
      updateSafety(st);flush(id);
    }
    simSeconds+=elapsed*scale;
    render();
  }

  function setupKioskAuth() {
    if (typeof document === "undefined" || typeof document.querySelectorAll !== "function") return;

    // 1. Mode switch tabs
    for (const tabBtn of document.querySelectorAll("[data-auth-tab]")) {
      tabBtn.addEventListener("click", () => {
        if (!scanInFlight) switchAuthTab(tabBtn.dataset.authTab);
      });
    }
    switchAuthTab("qr");

    // 2. Quick scan / tap buttons
    for (const btn of document.querySelectorAll(".btn-quick-scan")) {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        performKioskScan(btn.dataset.method, btn.dataset.code);
      });
    }

    // 3. Manual code fallback forms
    const qrManualForm = $("qr-manual-form");
    if (qrManualForm) {
      qrManualForm.addEventListener("submit", (e) => {
        e.preventDefault();
        performKioskScan("QR", $("qr-manual-code")?.value || "");
      });
    }
    const rfidManualForm = $("rfid-manual-form");
    if (rfidManualForm) {
      rfidManualForm.addEventListener("submit", (e) => {
        e.preventDefault();
        performKioskScan("RFID", $("rfid-manual-code")?.value || "");
      });
    }

    // 4. Pointer Events smooth mouse dragging + snap-to-reader animation
    let activePointerDrag = false;
    for (const card of document.querySelectorAll(".kiosk-pass-card")) {
      card.addEventListener("mousedown", (e) => {
        if (e.button === 0 && !e.target?.closest?.("button, input, a")) {
          // Keep draggable="true" HTML5 fallback intact while letting Pointer Events drive mouse drags
          e.preventDefault();
        }
      });

      card.addEventListener("pointerdown", (e) => {
        if (scanInFlight) return;
        if (e.pointerType === "mouse" && e.button !== 0) return;
        if (e.target?.closest?.("button, input, a")) return;

        e.preventDefault();
        activePointerDrag = true;

        const method = card.dataset.method || "QR";
        const code = card.dataset.code || "";
        const readerZone = getReaderZone(method);
        const startX = e.clientX;
        const startY = e.clientY;
        const cardRect = card.getBoundingClientRect();
        const offsetX = e.clientX - cardRect.left;
        const offsetY = e.clientY - cardRect.top;

        let dragging = false;
        let ghost = null;
        let lastX = startX;

        function spawnGhost(clientX, clientY) {
          ghost = card.cloneNode(true);
          ghost.removeAttribute?.("id");
          ghost.classList.add("kiosk-drag-ghost");
          Object.assign(ghost.style, {
            position: "fixed",
            left: "0px",
            top: "0px",
            width: `${cardRect.width}px`,
            height: `${cardRect.height}px`,
            margin: "0",
            pointerEvents: "none",
            zIndex: "9999",
            transition: "none",
            transform: `translate3d(${clientX - offsetX}px, ${clientY - offsetY}px, 0) rotate(-2deg) scale(1.04)`,
          });
          document.body.appendChild(ghost);
          card.classList.add("is-dragging");
          document.body.classList.add("is-kiosk-dragging");
        }

        function cleanupDragListeners() {
          activePointerDrag = false;
          window.removeEventListener("pointermove", onPointerMove);
          window.removeEventListener("pointerup", onPointerUp);
          window.removeEventListener("pointercancel", onPointerCancel);
          card.classList.remove("is-dragging");
          document.body.classList.remove("is-kiosk-dragging");
          readerZone?.classList?.remove?.("is-drag-over");
        }

        function onPointerMove(ev) {
          const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
          if (!dragging && dist > 5) {
            dragging = true;
            spawnGhost(ev.clientX, ev.clientY);
          }
          if (!dragging || !ghost) return;

          const dx = ev.clientX - lastX;
          lastX = ev.clientX;
          const tilt = Math.max(-5, Math.min(5, dx * 0.35 - 1.5));
          const x = ev.clientX - offsetX;
          const y = ev.clientY - offsetY;
          ghost.style.transform = `translate3d(${x}px, ${y}px, 0) rotate(${tilt.toFixed(1)}deg) scale(1.04)`;

          const ghostRect = ghost.getBoundingClientRect();
          const over = isOverReaderZone(ev.clientX, ev.clientY, ghostRect, readerZone);
          readerZone?.classList?.toggle?.("is-drag-over", over);
          ghost.classList.toggle("is-over-target", over);
        }

        function onPointerUp(ev) {
          cleanupDragListeners();
          if (!dragging || !ghost) return;

          const activeGhost = ghost;
          ghost = null;
          const ghostRect = activeGhost.getBoundingClientRect();
          const over = isOverReaderZone(ev.clientX, ev.clientY, ghostRect, readerZone);

          if (over && readerZone) {
            const rRect = readerZone.getBoundingClientRect();
            const targetX = rRect.left + (rRect.width - cardRect.width) / 2;
            const targetY = rRect.top + (rRect.height - cardRect.height) / 2;
            activeGhost.style.transition =
              "transform 230ms cubic-bezier(0.22, 1, 0.36, 1), opacity 260ms ease";
            requestAnimationFrame(() => {
              activeGhost.style.transform = `translate3d(${targetX}px, ${targetY}px, 0) rotate(0deg) scale(0.76)`;
              activeGhost.style.opacity = "0";
            });
            setTimeout(() => activeGhost.remove(), 290);
            performKioskScan(method, code);
          } else {
            activeGhost.style.transition = "transform 180ms ease, opacity 180ms ease";
            requestAnimationFrame(() => {
              activeGhost.style.transform = `translate3d(${cardRect.left}px, ${cardRect.top}px, 0) scale(0.98)`;
              activeGhost.style.opacity = "0";
            });
            setTimeout(() => activeGhost.remove(), 200);
          }
        }

        function onPointerCancel() {
          cleanupDragListeners();
          if (ghost) {
            ghost.remove();
            ghost = null;
          }
        }

        window.addEventListener("pointermove", onPointerMove);
        window.addEventListener("pointerup", onPointerUp);
        window.addEventListener("pointercancel", onPointerCancel);
      });

      // Native HTML5 drag-and-drop fallback
      card.addEventListener("dragstart", (e) => {
        if (scanInFlight || activePointerDrag) {
          e.preventDefault();
          return;
        }
        const payload = JSON.stringify({
          method: card.dataset.method || "QR",
          code: card.dataset.code || "",
        });
        e.dataTransfer?.setData?.("text/plain", payload);
        if (e.dataTransfer) e.dataTransfer.effectAllowed = "copy";
        card.classList.add("is-dragging");
      });

      card.addEventListener("dragend", () => {
        card.classList.remove("is-dragging");
        getReaderZone("QR")?.classList?.remove?.("is-drag-over");
        getReaderZone("RFID")?.classList?.remove?.("is-drag-over");
      });
    }

    for (const readerEl of [getReaderZone("QR"), getReaderZone("RFID")]) {
      if (!readerEl) continue;
      const expectedMethod = readerEl.dataset.readerMethod || "QR";

      readerEl.addEventListener("dragover", (e) => {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
        readerEl.classList.add("is-drag-over");
      });

      readerEl.addEventListener("dragleave", (e) => {
        if (!readerEl.contains(e.relatedTarget)) {
          readerEl.classList.remove("is-drag-over");
        }
      });

      readerEl.addEventListener("drop", (e) => {
        e.preventDefault();
        readerEl.classList.remove("is-drag-over");
        if (scanInFlight) return;
        const raw = e.dataTransfer?.getData?.("text/plain") || "";
        let method = expectedMethod;
        let code = raw;
        try {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed.code === "string") {
            method = parsed.method || expectedMethod;
            code = parsed.code;
          }
        } catch {}
        performKioskScan(method, code);
      });
    }
  }

  async function init() {
    const demoTools = $("device-demo-tools");
    if (demoTools) demoTools.hidden = pageOptions.get("demo") !== "1";
    setupScene();
    setupKioskAuth();

    // Station Switcher Button listeners (Header & Aside)
    const btnBk = $("btn-station-bk");
    if (btnBk) btnBk.onclick = () => setActiveStation("TRAM-BK01", true);

    const btnCg = $("btn-station-cg");
    if (btnCg) btnCg.onclick = () => setActiveStation("TRAM-CG02", true);

    const asideBk = $("aside-btn-bk");
    if (asideBk) asideBk.onclick = () => setActiveStation("TRAM-BK01", true);

    const asideCg = $("aside-btn-cg");
    if (asideCg) asideCg.onclick = () => setActiveStation("TRAM-CG02", true);

    // Kiosk Modal Close & Open listeners
    const closeBtn = $("close-kiosk-modal");
    if (closeBtn) closeBtn.onclick = closeKioskModal;

    const modalOverlay = $("kiosk-modal");
    if (modalOverlay) {
      modalOverlay.onclick = (e) => {
        if (e.target === modalOverlay) closeKioskModal();
      };
    }

    const asideOpenKiosk = $("aside-open-kiosk");
    if (asideOpenKiosk) {
      asideOpenKiosk.onclick = () => openKioskModal(activeStationId);
    }

    const btnQuickLogin = $("btn-quick-login");
    const fillDemoCreds = () => {
      const u = $("username");
      const p = $("password");
      if (u) u.value = "driver01";
      if (p) p.value = "123456";
      notice("Đã điền tài khoản mẫu driver01 / 123456. Hãy bấm 'Đăng nhập'.");
    };
    if (btnQuickLogin) {
      btnQuickLogin.onclick = fillDemoCreds;
    }
    const btnQuickFillKiosk = $("btn-quick-fill-kiosk");
    if (btnQuickFillKiosk) {
      btnQuickFillKiosk.onclick = fillDemoCreds;
    }

    $("time-scale").onchange = (e) => (scale = Number(e.target.value));

    $("reset-form").onsubmit=async(e)=>{
      e.preventDefault();
      try {
        const login=await api("auth/login","POST",{username:$("reset-username").value,password:$("reset-password").value});
        if(login.user.role!=="Admin")throw Error("Reset Simulation yêu cầu tài khoản Admin.");
        $("reset-password").value="";
        await resetSimulation(login.token);
      } catch(error){notice(error.message);}
    };

    $("login-form").onsubmit = async (e) => {
      e.preventDefault();
      try {
        const r = await api("auth/login", "POST", {
          username: $("username").value,
          password: $("password").value,
        });
        if (r.user.role !== "KhachHang")
          throw Error("Kiosk yêu cầu tài khoản khách hàng. Quản trị dùng Desktop.");
        token = r.token;
        user = r.user;
        sessionStorage.setItem("bss-token", token);
        notice("Đăng nhập thành công vào Kiosk.");
        closeKioskModal();
        isKioskMode = true;
        zoomToStationFront(activeStationId);
        await refresh();
      } catch (err) {
        notice(err.message);
      }
    };

    const closeKioskAside = $("btn-close-kiosk-aside");
    if (closeKioskAside) {
      closeKioskAside.onclick = () => {
        isKioskMode = false;
        zoomToOverview();
        render();
      };
    }

    const toggleBmsBtn = $("btn-toggle-bms-view");
    if (toggleBmsBtn) {
      toggleBmsBtn.onclick = () => {
        isKioskMode = false;
        zoomToOverview();
        render();
      };
    }

    $("start-swap").onclick = async () => {
      const st = stationData[activeStationId];
      if (!st || st.resetting || !st.leased || !backend || currentFee === null) return;
      if (!confirm(`Đổi pin tại ${activeStationId} với phí ${currentFee.toLocaleString("vi-VN")} đ?`)) return;
      let key = sessionStorage.getItem("bss-request") || crypto.randomUUID();
      sessionStorage.setItem("bss-request", key);
      try {
        session = await api("swaps", "POST", { stationId: activeStationId, idempotencyKey: key });
        notice(`Đã giữ chỗ tại ${activeStationId}. Chờ ngăn nhận pin mở.`);
        await refresh();
      } catch (err) {
        notice(err.message);
      }
    };

    $("cancel-swap").onclick = async () => {
      try {
        if (session) session = await api(`swaps/${session.id}/cancel`, "POST", {});
        await refresh();
      } catch (err) {
        notice(err.message);
      }
    };

    $("logout").onclick = async () => {
      try {
        await fetch("/api/v1/auth/logout", {
          method: "POST",
          headers: { Authorization: "Bearer " + token },
        });
      } finally {
        token = null;
        user = null;
        session = null;
        isKioskMode = false;
        sessionStorage.removeItem("bss-token");
        sessionStorage.removeItem("bss-request");
        zoomToOverview();
        render();
      }
    };

    $("overheat").onclick = () => {
      const st = stationData[activeStationId];
      if (!st || !st.leased || st.resetting) return;
      let s = st.slots.find((t) => t.id === st.selectedSlot);
      if (!s?.hasBattery) return;
      if (BmsModel.locked(s)) {
        notice(
          BmsModel.hardFault(s)
            ? `Ngăn #${s.id} đã quá nhiệt lần ${s.incidentCount || 3}/3 và đang trong cách ly an toàn; sự cố hiện tại phải phục hồi hoàn toàn và được Admin xác nhận reset trước khi lần quá nhiệt tiếp theo được tính.`
            : `Ngăn #${s.id} đang trong cách ly 5 phút; sự cố hiện tại phải phục hồi hoàn toàn (đủ 5 phút và < 35°C) trước khi lần quá nhiệt tiếp theo được tính.`
        );
        render();
        return;
      }

      s.temperature = 65;
      BmsModel.step(s, 0);
      MqttSync.publish(activeStationId, "alerts", st.slots, {
        event: "OVERHEAT",
        slotNumber: s.id,
        batteryId: s.batteryId,
      });
      visuals(activeStationId, s);
      render();
    };

    $("cool").onclick = () => {
      const st = stationData[activeStationId];
      if (!st || !st.leased || st.resetting) return;
      let s = st.slots.find((t) => t.id === st.selectedSlot);
      if (!s || !s.hasBattery) return;

      if (BmsModel.locked(s) || s.thermalPreventiveHold || s.temperature >= 45) {
        s.isCooling = true;
        if (s.isThermalRunaway || s.isSmokeDetected) {
          notice(
            `Ngăn #${s.id} đang tự sinh nhiệt. Dùng nút giả lập xử lý nguồn sự cố, chờ nguội và đủ cách ly rồi thay thu hồi; không reset để dùng lại pin.`
          );
        } else if (BmsModel.hardFault(s)) {
          notice(
            `Ngăn #${s.id} đang khóa cứng (${s.permanentLock ? "khóa vĩnh viễn" : `quá nhiệt lần ${s.incidentCount || 3}/3`}); làm mát tự động đang bật. Cần Admin xử lý trên Desktop sau khi đủ 5 phút và < 35°C ổn định 10s.`
          );
        } else if (BmsModel.locked(s)) {
          notice(
            `Ngăn #${s.id} đang bật làm mát tự động và bị khóa an toàn cho đến khi đủ 5 phút, nhiệt độ < 35°C liên tục 10 giây và hoàn tất phục hồi.`
          );
        } else {
          notice(
            `Ngăn #${s.id} đang ở ngưỡng phòng ngừa (≥ 45°C): đã ngắt sạc 0A và khóa quạt làm mát đến khi nhiệt độ hạ dưới 40°C.`
          );
        }
      } else {
        s.manualCooling = !s.manualCooling;
        s.isCooling = s.manualCooling;
        if (s.isLocked) {
          notice(
            s.isCooling
              ? `Đã bật làm mát chủ động cho ngăn #${s.id} (ngăn đang khóa bảo trì/dừng trạm).`
              : `Đã tắt làm mát chủ động cho ngăn #${s.id} (ngăn vẫn đang khóa bảo trì/dừng trạm).`
          );
        } else {
          notice(
            s.isCooling
              ? `Đã bật quạt làm mát cho ngăn #${s.id}. Nhiệt độ pin đang giảm dần.`
              : `Đã tắt quạt làm mát cho ngăn #${s.id}.`
          );
        }
      }
      flush(activeStationId);
      render();
    };

    const runawayEl = $("runaway");
    if (runawayEl) {
      runawayEl.onclick = () => {
        const st = stationData[activeStationId];
        if (!st || !st.leased || st.resetting) return;
        let s = st.slots.find((t) => t.id === st.selectedSlot);
        if (!s?.hasBattery) return;

        s.isThermalRunaway = true;
        s.isSmokeDetected = true;
        s.requiresAdmin = true;
        s.emergencyCutoff = true;
        s.temperature = Math.max(s.temperature, 62);
        BmsModel.protect(s);
        updateSafety(st);
        MqttSync.publish(activeStationId, "alerts", st.slots, {
          event: "THERMAL_RUNAWAY",
          slotNumber: s.id,
          batteryId: s.batteryId,
        });
        flush(activeStationId);
        visuals(activeStationId, s);
        render();
        notice(
          `🔥 KHẨN CẤP: Ngăn #${s.id} (${s.batteryId}) xảy ra thoát nhiệt & khói! Đã khóa khẩn và kích hoạt ngắt toàn trạm CUT_OFF.`
        );
      };
    }

    const suppressEl = $("suppress-emergency");
    if (suppressEl) suppressEl.onclick = () => {
      const st=stationData[activeStationId];
      if(!st || !st.leased || st.resetting)return;
      const slot=st.slots.find(t=>t.id===st.selectedSlot);
      if(!BmsModel.suppressEmergency(slot))return;
      persist(activeStationId);flush(activeStationId);visuals(activeStationId,slot);render();
      notice("Đã dừng nguồn nhiệt và khói GIẢ LẬP. Nhiệt độ sẽ giảm theo mô hình; vẫn khóa cách ly và bắt buộc thay thu hồi pin. Trạm chưa được khôi phục.");
    };

    if (token) {
      try {
        user = await api("auth/me");
      } catch {
        token = null;
        sessionStorage.removeItem("bss-token");
      }
    }

    await refresh();
    await acquire();
    connectionMonitoringAt = Date.now() + 5000;
    for (const id of STATION_IDS) await initializeSimulation(id);

    // Use an unthrottled Web Worker timer so tick() and refresh() continue running
    // reliably every second even when the browser tab is in the background.
    let previousTick = performance.now();
    function onTimerTick() {
      const now = performance.now();
      const elapsed = Math.max(0, (now - previousTick) / 1000);
      previousTick = now;
      tick(elapsed);
      refresh();
      for (const id of STATION_IDS)
        if (localStorage.getItem("bss-startup:"+id)) initializeSimulation(id);
    }

    let timerWorker = null;
    if (typeof Worker !== "undefined" && typeof Blob !== "undefined" && typeof URL !== "undefined") {
      try {
        const workerBlob = new Blob([
          "setInterval(function(){ postMessage('tick'); }, 1000);"
        ], { type: "application/javascript" });
        const workerUrl = URL.createObjectURL(workerBlob);
        timerWorker = new Worker(workerUrl);
        timerWorker.onmessage = function() {
          onTimerTick();
        };
        if (typeof window !== "undefined") {
          window.addEventListener("beforeunload", () => {
            timerWorker?.terminate();
            URL.revokeObjectURL(workerUrl);
          });
        }
      } catch (e) {
        console.warn("Worker timer initialization failed, falling back to setInterval", e);
        timerWorker = null;
      }
    }

    if (!timerWorker) {
      setInterval(onTimerTick, 1000);
    }

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") {
          previousTick = performance.now();
          tick(0);
          refresh();
        }
      });
    }
  }

  return { init };
})();
