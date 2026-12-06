/* Educational 72 V model; design capacity comes from the registered battery. */
const BmsModel = (() => {
  const minimumLockMs = 5 * 60 * 1000;
  const stableUnder35Ms = 10 * 1000;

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

  function step(slot, seconds, scale = 1) {
    const now = Date.now();
    protect(slot, now);
    if (!slot.hasBattery) {
      slot.current = 0;
      slot.voltage = 0;
      slot.isCharging = false;
      if (!locked(slot, now) && !slot.thermalPreventiveHold) {
        slot.isCooling = !!slot.manualCooling;
      }
      return;
    }
    if (slot.temperature >= 55 || slot.isThermalRunaway || slot.isSmokeDetected) {
      slot.isOverheated = true;
      slot.isLocked = true;
      slot.isEjected = false;
      slot.isDoorOpen = false;
    }
    // Integrate at current-stage boundaries: background delays never discard charge time.
    let remaining = Number.isFinite(seconds) && Number.isFinite(scale) ? Math.max(0, seconds) * Math.max(0, scale) : 0;
    const capacity = (slot.designCapacityAh > 0 ? slot.designCapacityAh : 30) * Math.max(0.5, slot.soh / 100);
    do {
      const chargeBlocked =
        slot.isLocked ||
        slot.isOverheated ||
        slot.thermalPreventiveHold ||
        slot.temperature >= 45 ||
        slot.isThermalRunaway ||
        slot.isSmokeDetected ||
        slot.soc >= 100 ||
        slot.isDoorOpen;
      slot.current = chargeBlocked ? 0 : slot.soc < 80 ? 15 : slot.soc < 98 ? 8 : 2;
      const boundary = slot.soc < 80 ? 80 : slot.soc < 98 ? 98 : 100;
      const toBoundary = slot.current > 0 ? (boundary - slot.soc) * capacity * 36 / slot.current : Infinity;
      const dt = Math.min(remaining, toBoundary);
      slot.soc = Math.min(100, Math.max(0, slot.soc + slot.current * dt / 3600 / capacity * 100));
      if (slot.isThermalRunaway || slot.isSmokeDetected) {
        slot.temperature = Math.min(130, slot.temperature + 0.8 * dt);
      } else {
        const heat = slot.current * slot.current * 0.08;
        const cooling = slot.isCooling ? 250 : 2.5;
        const equilibrium = 28 + heat / cooling;
        slot.temperature = equilibrium + (slot.temperature - equilibrium) * Math.exp(-cooling * dt / 9000);
      }
      remaining = Math.max(0, remaining - dt);
      if (dt === toBoundary) slot.soc = boundary;
      protect(slot, now);
    } while (remaining > 0);
    const chargeBlockedAfter =
      slot.isLocked ||
      slot.isOverheated ||
      slot.thermalPreventiveHold ||
      slot.temperature >= 45 ||
      slot.isThermalRunaway ||
      slot.isSmokeDetected ||
      slot.soc >= 100 ||
      slot.isDoorOpen;
    slot.current = chargeBlockedAfter ? 0 : slot.soc < 80 ? 15 : slot.soc < 98 ? 8 : 2;
    slot.isCharging = slot.current > 0;
    slot.voltage = 67.2 + 12.8 * (slot.soc / 100) + slot.current * 0.04;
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
  return { step, protect, locked, hardFault, ready, clear, suppressEmergency, minimumLockMs, stableUnder35Ms };
})();
if (typeof module !== "undefined") module.exports = BmsModel;
