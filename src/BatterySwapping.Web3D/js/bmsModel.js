/* Educational 23S LFP model. See docs/BMS-MODEL.md for parameters and limits. */
const BmsModel = (() => {
  const minimumLockMs = 5 * 60 * 1000;
  const stableUnder35Ms = 10 * 1000;

  const profile = Object.freeze({
    seriesCells:23, cellChargeVoltage:3.65, maxCurrent:15, maxChargeRate:0.5,
    terminationRate:0.05, efficiency:0.98, resistanceOhm:0.08, chargeSpeed:1.5,
    ambientC:28, heatCapacityJPerK:9000, passiveCoolingWPerK:2.5,
    activeCoolingWPerK:250, minimumChargeC:0, maximumStepSeconds:1,
  });
  // Illustrative charge-equivalent OCV curve, not a measured cell characterization.
  const cellCurve = [
    [0,2.5], [5,3.1], [10,3.2], [20,3.25], [50,3.3],
    [80,3.35], [90,3.4], [95,3.45], [98,3.52], [99,3.58], [100,3.65],
  ];

  function openCircuitVoltage(soc) {
    const bounded = Math.min(100, Math.max(0, soc));
    for (let i=1; i<cellCurve.length; i++) {
      const [lowSoc,lowV] = cellCurve[i-1], [highSoc,highV] = cellCurve[i];
      if (bounded <= highSoc)
        return profile.seriesCells * (lowV + (highV-lowV)*(bounded-lowSoc)/(highSoc-lowSoc));
    }
    return profile.seriesCells * cellCurve.at(-1)[1];
  }

  function protect(slot, now = Date.now()) {
    if (!slot) return;
    const isActivelyHot = slot.temperature >= 55 || !!slot.isThermalRunaway || !!slot.isSmokeDetected;
    if (isActivelyHot) {
      if (slot.isThermalRunaway || slot.isSmokeDetected) {
        slot.permanentLock = true;
        slot.emergencyCutoff = true;
        slot.requiresAdmin = true;
      }
      slot.cooldownStartedAt ||= now;
      slot.lastHotAt = now;
      slot.cooldownUntil = Math.max(slot.cooldownUntil || 0, now + minimumLockMs);
      slot.stableUnder35Since = null;
    } else if (slot.isOverheated && !slot.cooldownUntil) {
      slot.cooldownStartedAt ||= now;
      slot.lastHotAt ||= now;
      slot.cooldownUntil = now + minimumLockMs;
    }

    if (isActivelyHot || slot.isOverheated || slot.cooldownUntil) {
      slot.isOverheated = true;
      slot.isCooling = true;
      slot.isLocked = true;
      slot.current = 0;
      slot.isCharging = false;
      slot.isEjected = false;
      slot.isDoorOpen = false;
    }

    if (slot.permanentLock || slot.emergencyCutoff) {
      slot.isLocked = true;
      slot.current = 0;
      slot.isCharging = false;
      slot.isEjected = false;
      slot.isDoorOpen = false;
    }

    if (slot.temperature >= 45) {
      slot.thermalPreventiveHold = true;
      slot.isCooling = true;
      slot.current = 0;
      slot.isCharging = false;
    } else if (slot.temperature < 40) {
      if (slot.thermalPreventiveHold) {
        slot.thermalPreventiveHold = false;
        if (!locked(slot, now)) {
          slot.isCooling = !!slot.manualCooling;
        }
      }
    } else if (slot.thermalPreventiveHold) {
      slot.isCooling = true;
      slot.current = 0;
      slot.isCharging = false;
    }

    if (locked(slot, now) && slot.temperature < 35 && !slot.isThermalRunaway && !slot.isSmokeDetected) {
      slot.stableUnder35Since ||= now;
    } else {
      slot.stableUnder35Since = null;
    }
  }

  function locked(slot, now = Date.now()) {
    return !!slot && (
      !!slot.isOverheated ||
      slot.temperature >= 55 ||
      !!slot.isThermalRunaway ||
      !!slot.isSmokeDetected ||
      !!slot.permanentLock ||
      !!slot.emergencyCutoff ||
      now < (slot.cooldownUntil || 0)
    );
  }

  function hardFault(slot) {
    return !!slot && (
      !!slot.requiresAdmin ||
      (slot.incidentCount || 0) >= 3 ||
      !!slot.permanentLock ||
      !!slot.emergencyCutoff ||
      !!slot.isThermalRunaway ||
      !!slot.isSmokeDetected
    );
  }

  function ready(slot, now = Date.now()) {
    return !!slot &&
      !slot.isThermalRunaway &&
      !slot.isSmokeDetected &&
      !slot.permanentLock &&
      slot.temperature < 35 &&
      now >= (slot.cooldownUntil || 0) &&
      !!slot.stableUnder35Since &&
      (now - slot.stableUnder35Since) >= stableUnder35Ms;
  }

  function clear(slot) {
    slot.cooldownUntil = null;
    slot.cooldownStartedAt = null;
    slot.lastHotAt = null;
    slot.stableUnder35Since = null;
    slot.isOverheated = false;
    slot.isCooling = false;
    slot.manualCooling = false;
    slot.isLocked = false;
    slot.requiresAdmin = false;
    slot.thermalPreventiveHold = false;
    slot.isThermalRunaway = false;
    slot.isSmokeDetected = false;
    slot.emergencyCutoff = false;
  }

  function updateCharging(slot) {
    const design = Number.isFinite(slot.designCapacityAh) && slot.designCapacityAh > 0
      ? slot.designCapacityAh : 30;
    const health = Number.isFinite(slot.soh) ? Math.max(0, Math.min(100,slot.soh))/100 : 0;
    slot.effectiveCapacityAh = design * health;
    const resistance = profile.resistanceOhm / Math.max(0.5,health);
    const limitVoltage = profile.seriesCells * profile.cellChargeVoltage;
    const restVoltage = openCircuitVoltage(slot.soc);
    const maxCurrent = Math.min(profile.maxCurrent,profile.maxChargeRate*design);
    const cvCurrent = Math.max(0,(limitVoltage-restVoltage)/resistance);
    if (slot.soc < 99) slot.chargeComplete = false;
    const blocked = slot.isLocked || slot.isOverheated || slot.thermalPreventiveHold ||
      slot.temperature >= 45 || slot.temperature < profile.minimumChargeC ||
      slot.isThermalRunaway || slot.isSmokeDetected || slot.isDoorOpen ||
      slot.effectiveCapacityAh <= 0;
    if (blocked) {
      slot.current = 0;
      slot.chargeStage = "Blocked";
    } else if (slot.chargeComplete || slot.soc >= 100 ||
        (cvCurrent < maxCurrent && cvCurrent <= profile.terminationRate*design)) {
      // Coulomb counter calibration when CV taper reaches the configured cutoff.
      slot.soc = 100;
      slot.chargeComplete = true;
      slot.current = 0;
      slot.chargeStage = "Full";
    } else {
      slot.current = Math.min(maxCurrent,cvCurrent);
      slot.chargeStage = cvCurrent < maxCurrent ? "CV" : "CC";
    }
    slot.isCharging = slot.current > 0;
    slot.voltage = Math.min(limitVoltage,openCircuitVoltage(slot.soc)+slot.current*resistance);
    return resistance;
  }

  function step(slot, seconds, scale = 1) {
    const now = Date.now();
    protect(slot,now);
    if (!slot.hasBattery) {
      slot.current = 0;
      slot.voltage = 0;
      slot.isCharging = false;
      slot.chargeStage = "Empty";
      slot.effectiveCapacityAh = 0;
      slot.chargeComplete = false;
      if (!locked(slot,now) && !slot.thermalPreventiveHold) slot.isCooling = !!slot.manualCooling;
      return;
    }
    slot.soc = Number.isFinite(slot.soc) ? Math.min(100,Math.max(0,slot.soc)) : 0;
    let remaining = Number.isFinite(seconds) && Number.isFinite(scale)
      ? Math.max(0,seconds)*Math.max(0,scale) : 0;
    if (!Number.isFinite(remaining)) remaining = 0;
    while (remaining > 0) {
      const dt = Math.min(profile.maximumStepSeconds,remaining);
      const resistance = updateCharging(slot);
      if (slot.effectiveCapacityAh > 0)
        slot.soc = Math.min(100,slot.soc +
          profile.chargeSpeed*profile.efficiency*slot.current*dt/3600/slot.effectiveCapacityAh*100);
      if (slot.isThermalRunaway || slot.isSmokeDetected) {
        slot.temperature = Math.min(130,slot.temperature+0.8*dt);
      } else {
        const heat = slot.current*slot.current*resistance;
        const cooling = slot.isCooling ? profile.activeCoolingWPerK : profile.passiveCoolingWPerK;
        const equilibrium = profile.ambientC+heat/cooling;
        slot.temperature = equilibrium+(slot.temperature-equilibrium)*
          Math.exp(-cooling*dt/profile.heatCapacityJPerK);
      }
      remaining = Math.max(0,remaining-dt);
      // Simulated time never advances the real safety deadline or stability clock.
      protect(slot,now);
    }
    updateCharging(slot);
  }

  function suppressEmergency(slot) {
    if (!slot || !(slot.isThermalRunaway || slot.isSmokeDetected)) return false;
    protect(slot);
    slot.isThermalRunaway = false;
    slot.isSmokeDetected = false;
    slot.stableUnder35Since = null;
    // Only remove the simulated heat source. Keep temperature, isolation and recall.
    slot.isCooling = true;
    return true;
  }
  return { step, protect, locked, hardFault, ready, clear, suppressEmergency, minimumLockMs, stableUnder35Ms, profile };
})();
if (typeof module !== "undefined") module.exports = BmsModel;
