/**
 * particleSystem.js
 * 3D Particle Smoke & Fire Emitter for BSS Thermal Overheat & Thermal Runaway Simulation
 * Built with Three.js (r128)
 */

const ParticleSystem = (function () {
  const MAX_PARTICLES = 600;
  let particleGeo;
  let particleMat;
  let particlePoints;

  // Active emitters mapped by slotKey -> { origin, active, severity }
  const activeEmitters = {};

  // Arrays to hold particle attributes
  const positions = new Float32Array(MAX_PARTICLES * 3);
  const colors = new Float32Array(MAX_PARTICLES * 3);

  // Internal state per particle
  const particleState = [];

  function createSmokeTexture() {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");

    const grad = ctx.createRadialGradient(32, 32, 3, 32, 32, 30);
    grad.addColorStop(0, "rgba(255, 255, 255, 1.0)");
    grad.addColorStop(0.35, "rgba(245, 245, 245, 0.85)");
    grad.addColorStop(0.7, "rgba(180, 180, 180, 0.4)");
    grad.addColorStop(1, "rgba(0, 0, 0, 0)");

    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);

    const texture = new THREE.CanvasTexture(canvas);
    texture.needsUpdate = true;
    return texture;
  }

  function init(scene) {
    particleGeo = new THREE.BufferGeometry();

    for (let i = 0; i < MAX_PARTICLES; i++) {
      positions[i * 3 + 0] = 0;
      positions[i * 3 + 1] = -999; // Hide off-screen initially
      positions[i * 3 + 2] = 0;

      colors[i * 3 + 0] = 0.85;
      colors[i * 3 + 1] = 0.85;
      colors[i * 3 + 2] = 0.85;

      particleState.push({
        alive: false,
        slotKey: null,
        life: 0,
        maxLife: 1.5,
        vx: 0,
        vy: 0,
        vz: 0,
        type: "smoke", // 'smoke' or 'spark'
        severity: "overheat", // 'overheat' or 'emergency'
      });
    }

    particleGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    particleGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));

    const texture = createSmokeTexture();

    particleMat = new THREE.PointsMaterial({
      size: 0.48,
      map: texture,
      transparent: true,
      opacity: 0.9,
      vertexColors: true,
      blending: THREE.NormalBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });

    particlePoints = new THREE.Points(particleGeo, particleMat);
    // Particles initialize at y = -999; disable frustum culling so active emitters near the cabinet always render.
    particlePoints.frustumCulled = false;
    particlePoints.renderOrder = 10;
    scene.add(particlePoints);
  }

  function startOverheat(slotKey, origin, severity = "overheat") {
    activeEmitters[slotKey] = {
      origin: origin.clone(),
      active: true,
      severity: severity === "emergency" ? "emergency" : "overheat",
    };
  }

  function stopOverheat(slotKey) {
    if (activeEmitters[slotKey]) {
      activeEmitters[slotKey].active = false;
    }
  }

  function isOverheating(slotKey) {
    return !!(activeEmitters[slotKey] && activeEmitters[slotKey].active);
  }

  function getSeverity(slotKey) {
    return activeEmitters[slotKey]?.active ? activeEmitters[slotKey].severity : null;
  }

  function spawnParticle(emitter, slotKey) {
    const isEmergency = emitter.severity === "emergency";
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = particleState[i];
      if (!p.alive) {
        p.alive = true;
        p.slotKey = slotKey;
        p.life = 0;
        p.severity = emitter.severity;
        p.maxLife = isEmergency
          ? 1.5 + Math.random() * 1.1
          : 1.1 + Math.random() * 0.7;

        const isSpark = Math.random() < (isEmergency ? 0.28 : 0.06);
        p.type = isSpark ? "spark" : "smoke";

        // Spawn around slot origin (slightly in front of cabinet slot face)
        const spreadX = isEmergency ? 0.42 : 0.28;
        const spreadY = isEmergency ? 0.22 : 0.14;
        positions[i * 3 + 0] = emitter.origin.x + (Math.random() - 0.5) * spreadX;
        positions[i * 3 + 1] = emitter.origin.y + (Math.random() - 0.5) * spreadY;
        positions[i * 3 + 2] = emitter.origin.z + 0.08 + Math.random() * 0.14;

        if (isSpark) {
          p.vx = (Math.random() - 0.5) * (isEmergency ? 1.1 : 0.55);
          p.vy = (isEmergency ? 1.0 : 0.65) + Math.random() * 1.1;
          p.vz = 0.45 + Math.random() * 0.85;
          colors[i * 3 + 0] = 1.0;
          colors[i * 3 + 1] = isEmergency ? 0.82 : 0.92;
          colors[i * 3 + 2] = 0.18;
        } else if (isEmergency) {
          // Dense fire-tinted smoke transitioning to visible light/mid gray on dark sky
          p.vx = (Math.random() - 0.5) * 0.36;
          p.vy = 0.65 + Math.random() * 0.75;
          p.vz = 0.2 + Math.random() * 0.32;
          colors[i * 3 + 0] = 1.0;
          colors[i * 3 + 1] = 0.36 + Math.random() * 0.22;
          colors[i * 3 + 2] = 0.08;
        } else {
          // Mild warm vapor/smoke for standard overheat (>= 55°C)
          p.vx = (Math.random() - 0.5) * 0.22;
          p.vy = 0.42 + Math.random() * 0.45;
          p.vz = 0.14 + Math.random() * 0.2;
          colors[i * 3 + 0] = 0.92;
          colors[i * 3 + 1] = 0.78;
          colors[i * 3 + 2] = 0.68;
        }
        break;
      }
    }
  }

  function update(delta) {
    if (!particlePoints) return;

    const dt = Math.min(Math.max(delta || 0, 0), 0.1);

    // Spawn new particles from active emitters
    for (const slotKey in activeEmitters) {
      const em = activeEmitters[slotKey];
      if (em.active) {
        const count =
          em.severity === "emergency"
            ? 5 + Math.floor(Math.random() * 3)
            : 1 + Math.floor(Math.random() * 2);
        for (let k = 0; k < count; k++) {
          spawnParticle(em, slotKey);
        }
      }
    }

    // Update existing particles
    let posNeedsUpdate = false;
    let colNeedsUpdate = false;

    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = particleState[i];
      if (p.alive) {
        p.life += dt;

        if (p.life >= p.maxLife) {
          p.alive = false;
          positions[i * 3 + 1] = -999; // Hide
          posNeedsUpdate = true;
          continue;
        }

        const progress = p.life / p.maxLife;

        // Position movement
        positions[i * 3 + 0] += p.vx * dt;
        positions[i * 3 + 1] += p.vy * dt;
        positions[i * 3 + 2] += p.vz * dt;

        // Smoke color evolution: keep bright enough to contrast clearly against #070c18 background
        if (p.type === "smoke") {
          if (progress > 0.18) {
            const t = (progress - 0.18) / 0.82;
            const targetGray =
              p.severity === "emergency"
                ? THREE.MathUtils.lerp(0.75, 0.42, t)
                : THREE.MathUtils.lerp(0.82, 0.5, t);
            colors[i * 3 + 0] = THREE.MathUtils.lerp(colors[i * 3 + 0], targetGray, 0.14);
            colors[i * 3 + 1] = THREE.MathUtils.lerp(colors[i * 3 + 1], targetGray, 0.14);
            colors[i * 3 + 2] = THREE.MathUtils.lerp(colors[i * 3 + 2], targetGray, 0.14);
            colNeedsUpdate = true;
          }
        } else {
          // Sparks cool from yellow-white to orange-red
          colors[i * 3 + 1] = THREE.MathUtils.lerp(colors[i * 3 + 1], 0.25, 0.12);
          colNeedsUpdate = true;
        }

        posNeedsUpdate = true;
      }
    }

    if (posNeedsUpdate) {
      particleGeo.attributes.position.needsUpdate = true;
    }
    if (colNeedsUpdate) {
      particleGeo.attributes.color.needsUpdate = true;
    }
  }

  return {
    init,
    startOverheat,
    stopOverheat,
    isOverheating,
    getSeverity,
    update,
  };
})();
if (typeof module !== "undefined") module.exports = ParticleSystem;
