(function (global) {
  "use strict";

  const G_EARTH = 9.8;
  const G_CONST = 6.67e-11;

  const PLANETS = {
    earth: { name: "โลก (Earth)", M: 5.972e24, R_m: 6.371e6, color: "#2563eb", rim: "#93c5fd", land: "#10b981" },
    moon: { name: "ดวงจันทร์ (Moon)", M: 7.348e22, R_m: 1.7374e6, color: "#64748b", rim: "#cbd5e1", land: "#94a3b8" },
    mars: { name: "ดาวอังคาร (Mars)", M: 6.417e23, R_m: 3.3895e6, color: "#c2410c", rim: "#fdba74", land: "#ea580c" },
    jupiter: { name: "ดาวพฤหัสบดี (Jupiter)", M: 1.898e27, R_m: 6.9911e7, color: "#b45309", rim: "#fde68a", land: "#d97706" }
  };

  /* =========================================================
     PURE PHYSICS SOLVERS (Testable in Node.js without DOM)
     ========================================================= */
  function computeResultant(forces) {
    let fx = 0;
    let fy = 0;
    const active = [];
    for (let i = 0; i < forces.length; i++) {
      const f = Math.max(0, Number(forces[i].f) || 0);
      const deg = Number(forces[i].deg) || 0;
      const rad = (deg * Math.PI) / 180;
      const cx = f * Math.cos(rad);
      const cy = f * Math.sin(rad);
      fx += cx;
      fy += cy;
      if (f > 0.05) active.push({ f, deg, cx, cy });
    }
    const fr = Math.hypot(fx, fy);
    const isEquilibrium = fr < 0.05;
    let alphaDeg = null;
    if (!isEquilibrium) {
      alphaDeg = ((Math.atan2(fy, fx) * 180) / Math.PI) % 360;
      if (alphaDeg < 0) alphaDeg += 360;
    }

    let cosineCheck = null;
    if (active.length === 2) {
      let diff = Math.abs((((active[1].deg - active[0].deg) % 360) + 360) % 360);
      if (diff > 180) diff = 360 - diff;
      const frCos = Math.sqrt(
        Math.max(0, active[0].f * active[0].f + active[1].f * active[1].f + 2 * active[0].f * active[1].f * Math.cos((diff * Math.PI) / 180))
      );
      cosineCheck = {
        f1: active[0].f,
        f2: active[1].f,
        thetaDeg: diff,
        frCos
      };
    }

    return { fx, fy, fr, isEquilibrium, alphaDeg, cosineCheck };
  }

  function evalNewtonAtRest(fApp, muN, mass) {
    if (Math.abs(fApp) <= muN + 1e-9) {
      return { fFriction: -fApp, fNet: 0, a: 0 };
    }
    const fFriction = -Math.sign(fApp) * muN;
    const fNet = fApp + fFriction;
    return { fFriction, fNet, a: fNet / mass };
  }

  function stepNewtonCart(state, params, dt) {
    const mass = Math.max(0.1, Number(params.mass) || 1);
    const mu = Math.max(0, Number(params.mu) || 0);
    const fApp = Number(params.fApplied) || 0;
    const muN = mu * mass * G_EARTH;

    let x = Number(state.x) || 0;
    let v = Number(state.v) || 0;
    let t = Number(state.t) || 0;
    let wheelAngle = Number(state.wheelAngle) || 0;

    const totalDt = Math.max(0, Number(dt) || 0);
    if (totalDt > 0) {
      const steps = Math.max(1, Math.ceil(totalDt / 0.005));
      const h = totalDt / steps;
      for (let i = 0; i < steps; i++) {
        if (Math.abs(v) <= 1e-6) {
          v = 0;
          const ev = evalNewtonAtRest(fApp, muN, mass);
          const dx = 0.5 * ev.a * h * h;
          x += dx;
          v += ev.a * h;
          t += h;
          wheelAngle += dx / 0.25;
        } else {
          const fFr = -Math.sign(v) * muN;
          const a = (fApp + fFr) / mass;
          const vNext = v + a * h;
          if ((v > 0 && vNext < 0) || (v < 0 && vNext > 0)) {
            const tStop = -v / a;
            const dx1 = v * tStop + 0.5 * a * tStop * tStop;
            x += dx1;
            v = 0;
            t += tStop;
            wheelAngle += dx1 / 0.25;

            const rem = Math.max(0, h - tStop);
            const ev = evalNewtonAtRest(fApp, muN, mass);
            const dx2 = 0.5 * ev.a * rem * rem;
            x += dx2;
            v += ev.a * rem;
            t += rem;
            wheelAngle += dx2 / 0.25;
          } else {
            const dx = v * h + 0.5 * a * h * h;
            x += dx;
            v = vNext;
            t += h;
            wheelAngle += dx / 0.25;
          }
        }
      }
    }

    let inst;
    if (Math.abs(v) <= 1e-6) {
      v = 0;
      inst = evalNewtonAtRest(fApp, muN, mass);
    } else {
      const fFriction = -Math.sign(v) * muN;
      const fNet = fApp + fFriction;
      inst = { fFriction, fNet, a: fNet / mass };
    }

    return {
      x,
      v,
      a: inst.a,
      t,
      fApplied: fApp,
      fFriction: inst.fFriction,
      fNet: inst.fNet,
      wheelAngle
    };
  }

  function computeFrictionSnapshot(params) {
    const mode = params.mode === "incline" ? "incline" : "flat";
    const mass = Math.max(0.1, Number(params.mass) || 1);
    const muS = Math.max(0.01, Number(params.muS) || 0.01);
    const muK = Math.min(muS, Math.max(0, Number(params.muK) || 0));
    const pull = Number(params.pull) || 0;
    const pullAngle = Number(params.pullAngle) || 0;
    const slopeAngle = Number(params.slopeAngle) || 0;
    const v = Number(params.v) || 0;

    const weight = mass * G_EARTH;
    let normal = weight;
    let lifted = false;
    let fDrive = 0;
    let wParallel = 0;
    let wPerp = weight;

    if (mode === "flat") {
      const rad = (pullAngle * Math.PI) / 180;
      const rawN = weight - pull * Math.sin(rad);
      lifted = rawN <= 1e-9;
      normal = Math.max(0, rawN);
      fDrive = pull * Math.cos(rad);
    } else {
      const rad = (slopeAngle * Math.PI) / 180;
      wPerp = weight * Math.cos(rad);
      normal = wPerp;
      wParallel = weight * Math.sin(rad);
      fDrive = wParallel - pull;
    }

    const fsMax = muS * normal;
    const fk = muK * normal;
    const criticalAngleDeg = (Math.atan(muS) * 180) / Math.PI;

    let fActual = 0;
    let fNet = 0;
    let a = 0;
    let regime = "static";

    if (lifted) {
      fActual = 0;
      fNet = fDrive;
      a = fNet / mass;
      regime = "lifted";
    } else if (Math.abs(v) <= 1e-5) {
      if (Math.abs(fDrive) <= fsMax + 1e-9) {
        fActual = -fDrive;
        fNet = 0;
        a = 0;
        regime = fsMax > 0.01 && Math.abs(fDrive) >= 0.97 * fsMax ? "threshold" : "static";
      } else {
        fActual = -Math.sign(fDrive) * fk;
        fNet = fDrive + fActual;
        a = fNet / mass;
        regime = "kinetic";
      }
    } else {
      fActual = -Math.sign(v) * fk;
      fNet = fDrive + fActual;
      a = fNet / mass;
      regime = "kinetic";
    }

    return {
      mode,
      mass,
      muS,
      muK,
      weight,
      normal,
      lifted,
      fDrive,
      wParallel,
      wPerp,
      fsMax,
      fk,
      fActual,
      fNet,
      a,
      regime,
      criticalAngleDeg
    };
  }

  function stepFrictionBlock(state, params, dt) {
    let x = Number(state.x) || 0;
    let v = Number(state.v) || 0;
    let t = Number(state.t) || 0;

    const totalDt = Math.max(0, Number(dt) || 0);
    const snapBase = computeFrictionSnapshot({ ...params, v: 0 });
    const { mass, lifted, fDrive, fsMax, fk } = snapBase;

    if (totalDt > 0) {
      const steps = Math.max(1, Math.ceil(totalDt / 0.005));
      const h = totalDt / steps;
      for (let i = 0; i < steps; i++) {
        if (lifted) {
          const a = fDrive / mass;
          x += v * h + 0.5 * a * h * h;
          v += a * h;
          t += h;
          continue;
        }
        if (Math.abs(v) <= 1e-5) {
          v = 0;
          if (Math.abs(fDrive) <= fsMax + 1e-9) {
            t += h;
          } else {
            const a = (fDrive - Math.sign(fDrive) * fk) / mass;
            const dx = 0.5 * a * h * h;
            x += dx;
            v += a * h;
            t += h;
          }
        } else {
          const a = (fDrive - Math.sign(v) * fk) / mass;
          const vNext = v + a * h;
          if ((v > 0 && vNext < 0) || (v < 0 && vNext > 0)) {
            const tStop = -v / a;
            x += v * tStop + 0.5 * a * tStop * tStop;
            v = 0;
            t += tStop;
            const rem = Math.max(0, h - tStop);
            if (Math.abs(fDrive) > fsMax + 1e-9) {
              const aRem = (fDrive - Math.sign(fDrive) * fk) / mass;
              x += 0.5 * aRem * rem * rem;
              v += aRem * rem;
            }
            t += rem;
          } else {
            x += v * h + 0.5 * a * h * h;
            v = vNext;
            t += h;
          }
        }
      }
    }

    const finalSnap = computeFrictionSnapshot({ ...params, v });
    if (Math.abs(v) <= 1e-5) v = 0;

    return {
      x,
      v,
      t,
      ...finalSnap
    };
  }

  function computeGravityTwoBody(m1, m2, r) {
    const safeM1 = Math.max(1e-6, Number(m1) || 1);
    const safeM2 = Math.max(1e-6, Number(m2) || 1);
    const safeR = Math.max(1e-6, Number(r) || 1);
    const f = (G_CONST * safeM1 * safeM2) / (safeR * safeR);
    return {
      f,
      f12: f,
      f21: f,
      a1: f / safeM1,
      a2: f / safeM2
    };
  }

  function computeGravityField(planetKey, objMass, hOverR) {
    const planet = PLANETS[planetKey] || PLANETS.earth;
    const m = Math.max(0.1, Number(objMass) || 1);
    const hr = Math.max(0, Number(hOverR) || 0);
    const g0 = (G_CONST * planet.M) / (planet.R_m * planet.R_m);
    const g = g0 / Math.pow(1 + hr, 2);
    const weight = m * g;
    const earthG0 = (G_CONST * PLANETS.earth.M) / (PLANETS.earth.R_m * PLANETS.earth.R_m);
    return {
      planet,
      g0,
      g,
      weight,
      altitudeKm: (planet.R_m * hr) / 1000,
      distanceR: 1 + hr,
      earthWeightRatio: weight / (m * earthG0)
    };
  }

  function computePulleyPhysics(m1, m2, thetaDeg, mu) {
    const safeM1 = Math.max(0.1, Number(m1) || 1);
    const safeM2 = Math.max(0.1, Number(m2) || 1);
    const deg = Math.min(90, Math.max(0, Number(thetaDeg) || 0));
    const rad = (deg * Math.PI) / 180;
    const isVertical = Math.abs(deg - 90) < 1e-6;
    const cosT = isVertical ? 0 : Math.cos(rad);
    const sinT = isVertical ? 1 : Math.sin(rad);
    const effMu = isVertical ? 0 : Math.max(0, Number(mu) || 0);

    const w1 = safeM1 * G_EARTH;
    const w2 = safeM2 * G_EARTH;
    const n1 = w1 * cosT;
    const w1Parallel = w1 * sinT;
    const fMax = effMu * n1;
    const drive = w2 - w1Parallel;

    let state = "rest";
    let a = 0;
    let fFriction = drive;
    let tension = w2;

    if (Math.abs(drive) > fMax + 1e-9) {
      if (drive > fMax) {
        state = "m2-down";
        a = (drive - fMax) / (safeM1 + safeM2);
        fFriction = fMax;
      } else {
        state = "m1-down";
        a = (drive + fMax) / (safeM1 + safeM2);
        fFriction = -fMax;
      }
      tension = safeM2 * (G_EARTH - a);
    }

    return {
      m1: safeM1,
      m2: safeM2,
      thetaDeg: deg,
      mu: effMu,
      w1,
      w2,
      n1,
      w1Parallel,
      fMax,
      fFriction,
      tension,
      a,
      state
    };
  }

  function computeElevatorPhysics(mass, acc) {
    const m = Math.max(1, Number(mass) || 1);
    const a = Number(acc) || 0;
    const weight = m * G_EARTH;
    const rawN = m * (G_EARTH + a);
    const normal = Math.max(0, rawN);
    const apparentMass = normal / G_EARTH;
    const freeFall = rawN <= 1e-6;
    return { mass: m, a, weight, normal, apparentMass, freeFall };
  }

  function computeTwoBlockPhysics(force, m1, m2, mu) {
    const f = Math.max(0, Number(force) || 0);
    const safeM1 = Math.max(0.1, Number(m1) || 1);
    const safeM2 = Math.max(0.1, Number(m2) || 1);
    const effMu = Math.max(0, Number(mu) || 0);

    const n1 = safeM1 * G_EARTH;
    const n2 = safeM2 * G_EARTH;
    const f1Max = effMu * n1;
    const f2Max = effMu * n2;
    const fTotal = f1Max + f2Max;

    if (f <= fTotal + 1e-9) {
      const f1 = Math.min(f, f1Max);
      const n12 = Math.max(0, f - f1Max);
      return {
        moving: false,
        force: f,
        m1: safeM1,
        m2: safeM2,
        mu: effMu,
        a: 0,
        f1,
        f2: n12,
        f1Max,
        f2Max,
        fTotal,
        n12,
        n21: n12
      };
    }

    const a = (f - fTotal) / (safeM1 + safeM2);
    const n12 = safeM2 * (a + effMu * G_EARTH);
    return {
      moving: true,
      force: f,
      m1: safeM1,
      m2: safeM2,
      mu: effMu,
      a,
      f1: f1Max,
      f2: f2Max,
      f1Max,
      f2Max,
      fTotal,
      n12,
      n21: n12
    };
  }

  const physics = {
    G_EARTH,
    G_CONST,
    PLANETS,
    computeResultant,
    stepNewtonCart,
    computeFrictionSnapshot,
    stepFrictionBlock,
    computeGravityTwoBody,
    computeGravityField,
    computePulleyPhysics,
    computeElevatorPhysics,
    computeTwoBlockPhysics
  };

  /* =========================================================
     SHARED DOM, FORMATTING, SVG & CANVAS HELPERS
     ========================================================= */
  const byId = (id) => (typeof document !== "undefined" ? document.getElementById(id) : null);

  function setValBadge(targetId, text) {
    if (typeof document === "undefined") return;
    const el = document.querySelector(`[data-val-for="${targetId}"]`);
    if (el) el.textContent = text;
  }

  function formatSciHtml(val, digits = 2) {
    if (!Number.isFinite(val)) return "0";
    if (val === 0) return "0";
    const abs = Math.abs(val);
    if (abs >= 0.01 && abs < 10000) return val.toFixed(digits);
    const expStr = val.toExponential(digits);
    const parts = expStr.split("e");
    const mantissa = parts[0];
    const exponent = parseInt(parts[1], 10);
    return `${mantissa} × 10<sup>${exponent}</sup>`;
  }

  function formatSciPlain(val, digits = 2) {
    if (!Number.isFinite(val) || val === 0) return "0";
    const abs = Math.abs(val);
    if (abs >= 0.01 && abs < 10000) return val.toFixed(digits);
    const parts = val.toExponential(digits).split("e");
    return `${parts[0]}×10^${parseInt(parts[1], 10)}`;
  }

  function metricCard(label, value, accent = "blue", sub = "") {
    return `<div class="metric-card accent-${accent}">
      <span class="metric-label">${label}</span>
      <span class="metric-value">${value}</span>
      ${sub ? `<span class="metric-sub">${sub}</span>` : ""}
    </div>`;
  }

  function setupHiDPICanvas(canvas, fallbackW = 600, logicalH = 260) {
    const h = Number(canvas.dataset?.logicalH) || logicalH;
    if (canvas.dataset && !canvas.dataset.logicalH) {
      canvas.dataset.logicalH = String(h);
    }
    if (canvas.style && canvas.style.height !== `${h}px`) {
      canvas.style.height = `${h}px`;
    }
    const measuredW = canvas.clientWidth || (canvas.getBoundingClientRect ? canvas.getBoundingClientRect().width : 0) || fallbackW;
    const w = Math.max(260, Math.round(measuredW));
    const dpr = Math.min(typeof window !== "undefined" && window.devicePixelRatio ? window.devicePixelRatio : 1, 2);
    const targetW = Math.round(w * dpr);
    const targetH = Math.round(h * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx, w, h };
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  function drawCanvasArrow(ctx, x1, y1, x2, y2, opts = {}) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 3) return;
    const color = opts.color || "#2563eb";
    const width = opts.width || 3;
    const headLen = Math.min(opts.headLen || 11, len * 0.45);
    const angle = Math.atan2(dy, dx);

    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = "round";
    if (opts.dashed) ctx.setLineDash([6, 4]);

    const lineEndX = x2 - Math.cos(angle) * (headLen * 0.65);
    const lineEndY = y2 - Math.sin(angle) * (headLen * 0.65);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(lineEndX, lineEndY);
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
    ctx.closePath();
    ctx.fill();

    if (opts.label) {
      let lx = opts.lx !== undefined ? opts.lx : (x1 + x2) / 2 + (opts.offsetX || 0);
      let ly = opts.ly !== undefined ? opts.ly : (y1 + y2) / 2 + (opts.offsetY || -12);
      ctx.font = opts.font || "700 13px 'Noto Sans Thai', 'Segoe UI', sans-serif";
      const metrics = ctx.measureText(opts.label);
      const pw = metrics.width + 14;
      const ph = 24;
      if (opts.clampW) {
        lx = Math.max(pw / 2 + 6, Math.min(opts.clampW - pw / 2 - 6, lx));
        ly = Math.max(ph / 2 + 4, Math.min((opts.clampH || 999) - ph / 2 - 4, ly));
      }
      if (opts.halo !== false) {
        ctx.fillStyle = "rgba(255, 255, 255, 0.94)";
        drawRoundedRect(ctx, lx - pw / 2, ly - ph / 2, pw, ph, 6);
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.fillStyle = color;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(opts.label, lx, ly + 0.5);
    }
    ctx.restore();
  }

  function svgMarkerDef(id, color) {
    return `<marker id="${id}" markerWidth="10" markerHeight="10" refX="8.5" refY="5" orient="auto">
      <path d="M1,1.2 L9.2,5 L1,8.8 Z" fill="${color}"></path>
    </marker>`;
  }

  function svgLabelPill(x, y, text, color, anchor = "middle") {
    const charW = 8.4;
    const padX = 12;
    const width = Math.max(30, text.length * charW + padX);
    let rx = x - width / 2;
    if (anchor === "start") rx = x - 6;
    if (anchor === "end") rx = x - width + 6;
    const textX = rx + width / 2;
    return `
      <rect x="${rx.toFixed(1)}" y="${(y - 14).toFixed(1)}" width="${width.toFixed(1)}" height="22" rx="6" fill="rgba(255,255,255,0.93)" stroke="${color}" stroke-width="1" opacity="0.96"></rect>
      <text x="${textX.toFixed(1)}" y="${(y + 1).toFixed(1)}" text-anchor="middle" fill="${color}" font-size="13" font-weight="800">${text}</text>
    `;
  }

  function svgArrow(x1, y1, x2, y2, opts = {}) {
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (len < 2) return "";
    const color = opts.color || "#2563eb";
    const width = opts.width || 3.5;
    const markerId = opts.markerId || `mk-${color.replace("#", "")}`;
    const dash = opts.dashed ? `stroke-dasharray="6 4"` : "";
    const labelHtml = opts.label
      ? svgLabelPill(
          opts.lx !== undefined ? opts.lx : (x1 + x2) / 2,
          opts.ly !== undefined ? opts.ly : (y1 + y2) / 2 - 10,
          opts.label,
          color,
          opts.anchor || "middle"
        )
      : "";
    return `
      <line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"
        stroke="${color}" stroke-width="${width}" stroke-linecap="round" ${dash} marker-end="url(#${markerId})"></line>
      ${labelHtml}
    `;
  }

  function getSvgPoint(svgEl, clientX, clientY, vbW, vbH) {
    const ctm = svgEl.getScreenCTM && svgEl.getScreenCTM();
    if (ctm && typeof DOMPoint !== "undefined") {
      const pt = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
      return { x: pt.x, y: pt.y };
    }
    const rect = svgEl.getBoundingClientRect();
    const w = rect.width || vbW;
    const h = rect.height || vbH;
    return {
      x: ((clientX - rect.left) / w) * vbW,
      y: ((clientY - rect.top) / h) * vbH
    };
  }

  /* =========================================================
     CENTRAL ANIMATION HUB (with hidden-tab & dt safety)
     ========================================================= */
  const AnimationHub = {
    runners: new Set(),
    rafId: null,
    lastTime: 0,
    register(fn) {
      this.runners.add(fn);
    },
    start() {
      if (this.rafId !== null) return;
      this.lastTime = performance.now();
      const tick = (now) => {
        if (typeof document !== "undefined" && document.hidden) {
          this.lastTime = now;
          this.rafId = requestAnimationFrame(tick);
          return;
        }
        const dt = Math.min(0.05, Math.max(0, (now - this.lastTime) / 1000));
        this.lastTime = now;
        let anyActive = false;
        this.runners.forEach((fn) => {
          if (fn(dt)) anyActive = true;
        });
        if (anyActive) {
          this.rafId = requestAnimationFrame(tick);
        } else {
          this.rafId = null;
        }
      };
      this.rafId = requestAnimationFrame(tick);
    },
    kick() {
      this.start();
    }
  };

  /* =========================================================
     LAB 01: FREE-BODY DIAGRAM LAB
     ========================================================= */
  function initFbdLab() {
    const selectEl = byId("fbdSelect");
    const canvasEl = byId("fbdCanvas");
    if (!selectEl || !canvasEl) return;

    const btnPhys = byId("fbdViewPhysical");
    const btnPoint = byId("fbdViewPoint");
    const chkComp = byId("fbdShowComponents");
    const btnQuiz = byId("fbdQuizToggle");
    const dynControls = byId("fbdDynamicControls");
    const notesEl = byId("fbdNotes");
    const tableEl = byId("fbdForceTable");
    const quizPanel = byId("fbdQuizPanel");

    const state = {
      scenario: selectEl.value || "table",
      viewMode: "physical", // "physical" | "point"
      showComponents: false,
      quizMode: false,
      quizChecked: false,
      quizSelections: new Set(),
      params: {
        mass: 5,
        pullForce: 40,
        pullAngle: 25,
        slopeAngle: 30,
        slopeRough: true,
        hangAcc: 0,
        airDrag: false,
        pulleyFocus: "m1"
      }
    };

    const quizBank = {
      table: {
        prompt: "เลือกเฉพาะแรงที่กระทำต่อ 'กล่อง' เมื่อวางนิ่งบนโต๊ะ",
        options: [
          { id: "N", label: "แรงแนวฉาก N (โต๊ะดันกล่องขึ้น)", correct: true, reason: "โต๊ะสัมผัสและพยุงกล่องขึ้น" },
          { id: "W", label: "น้ำหนัก W = mg (โลกดึงกล่องลง)", correct: true, reason: "โลกดึงดูดมวลของกล่องลงเสมอ" },
          { id: "press", label: "แรงที่กล่องกดโต๊ะลง", correct: false, reason: "แรงนี้กระทำต่อ 'โต๊ะ' ไม่ใช่กระทำต่อ 'กล่อง'" },
          { id: "inertia", label: "แรงเฉื่อยต้านการขยับ", correct: false, reason: "ความเฉื่อยเป็นสมบัติของมวล ไม่ใช่แรงใน FBD" }
        ]
      },
      pull: {
        prompt: "เลือกแรงทั้งหมดที่กระทำต่อ 'กล่อง' ขณะถูกเชือกดึงทำมุมบนพื้นฝืด",
        options: [
          { id: "N", label: "แรงแนวฉาก N (พื้นดันกล่องขึ้น)", correct: true, reason: "พื้นรองรับกล่องอยู่จึงมีแรง N ตั้งฉากพื้น" },
          { id: "W", label: "น้ำหนัก W = mg (โลกดึงลง)", correct: true, reason: "แรงโน้มถ่วงกระทำต่อกล่องตลอดเวลา" },
          { id: "F", label: "แรงดึงจากเชือก F (เอียงทำมุม)", correct: true, reason: "เชือกดึงกล่องไปตามแนวเชือก" },
          { id: "f", label: "แรงเสียดทาน f (ต้านไปทางซ้าย)", correct: true, reason: "ผิวพื้นฝืดต้านการไถล/แนวโน้มเคลื่อนที่" },
          { id: "ma", label: "แรง ma ไปทางขวา", correct: false, reason: "ma คือผลลัพธ์ของแรงทั้งหมด ไม่ใช่แรงอีกตัวหนึ่ง" }
        ]
      },
      slope: {
        prompt: "เลือกแรงจริงที่กระทำต่อ 'กล่องบนพื้นเอียง'",
        options: [
          { id: "N", label: "แรงแนวฉาก N (ตั้งฉากกับพื้นเอียง)", correct: true, reason: "N ตั้งฉากกับผิวสัมผัสของพื้นเอียงเสมอ" },
          { id: "W", label: "น้ำหนัก W = mg (ชี้ลงแนวดิ่งเสมอ)", correct: true, reason: "น้ำหนักชี้เข้าหาศูนย์กลางโลก (แนวดิ่ง)" },
          { id: "f", label: "แรงเสียดทาน f (ขนานขึ้นตามพื้นเอียง)", correct: true, reason: "ถ้าพื้นฝืด แรงเสียดทานสถิตต้านการไถลลง" },
          { id: "cent", label: "แรงเหวี่ยงหนีศูนย์กลาง", correct: false, reason: "ไม่มีการเคลื่อนที่วงกลมและไม่มีแรงนี้กระทำ" }
        ]
      },
      hanging: {
        prompt: "เลือกแรงที่กระทำต่อ 'มวล m' ที่แขวนด้วยเชือก",
        options: [
          { id: "T", label: "แรงตึงเชือก T (ดึงขึ้นตามแนวเชือก)", correct: true, reason: "เชือกดึงออกจากวัตถุขึ้นด้านบน" },
          { id: "W", label: "น้ำหนัก W = mg (ลงแนวดิ่ง)", correct: true, reason: "แรงโน้มถ่วงของโลกดึงลง" },
          { id: "lift", label: "แรงมอเตอร์ลิฟต์กระทำต่อกล่องโดยตรง", correct: false, reason: "มอเตอร์ดึงเชือก ส่วนสิ่งที่สัมผัสกล่องโดยตรงคือเชือก (T)" }
        ]
      },
      air: {
        prompt: "ลูกบอลลอยในอากาศหลังหลุดจากเท้า (ไม่คิดแรงต้านอากาศ) มีแรงใดกระทำ",
        options: [
          { id: "W", label: "น้ำหนัก W = mg (ชี้ลงแนวดิ่ง)", correct: true, reason: "โลกยังคงดึงดูดลูกบอลตลอดเวลาที่ลอยในอากาศ" },
          { id: "kick", label: "แรงเตะที่ติดไปกับลูกบอล", correct: false, reason: "เมื่อเท้าไม่สัมผัสแล้ว แรงเตะหายไปทันที เหลือเพียงความเร็ว" },
          { id: "vel", label: "แรงความเร็วไปข้างหน้า", correct: false, reason: "ความเร็ว (v) ไม่ใช่แรง" }
        ]
      },
      pulley: {
        prompt: "เลือกแรงที่กระทำต่อมวลเป้าหมายที่กำลังพิจารณาอยู่",
        options: [
          { id: "T", label: "แรงตึงเชือก T (ดึงออกจากมวล)", correct: true, reason: "เชือกดึงมวลที่ผูกอยู่" },
          { id: "W", label: "น้ำหนัก W (โลกดึงลง)", correct: true, reason: "มวลทุกก้อนมีน้ำหนักจากแรงโน้มถ่วง" },
          { id: "otherW", label: "น้ำหนักของมวลอีกก้อนโดยตรง", correct: false, reason: "มวลอีกก้อนส่งผลผ่านแรงตึงเชือก T ไม่ได้ใส่น้ำหนักข้ามก้อนใน FBD" }
        ]
      }
    };

    function renderDynamicControls() {
      const s = state.scenario;
      const p = state.params;
      let html = "";
      if (s === "table") {
        html = `
          <div class="sim-slider-block">
            <div class="sim-slider-row">
              <label>มวลกล่อง m</label>
              <span class="sim-val">${p.mass} kg (W = N = ${(p.mass * G_EARTH).toFixed(1)} N)</span>
            </div>
            <input type="range" data-fbd-ctrl="mass" min="1" max="15" step="1" value="${p.mass}" />
          </div>
        `;
      } else if (s === "pull") {
        const rad = (p.pullAngle * Math.PI) / 180;
        const nVal = Math.max(0, p.mass * G_EARTH - p.pullForce * Math.sin(rad));
        html = `
          <div class="sim-slider-block">
            <div class="sim-slider-row">
              <label>แรงดึง F</label>
              <span class="sim-val">${p.pullForce} N</span>
            </div>
            <input type="range" data-fbd-ctrl="pullForce" min="10" max="80" step="2" value="${p.pullForce}" />
          </div>
          <div class="sim-slider-block">
            <div class="sim-slider-row">
              <label>มุมดึงทำกับแนวระดับ φ (สังเกต N ลดลงเมื่อมุมเพิ่ม)</label>
              <span class="sim-val">${p.pullAngle}° (N = ${nVal.toFixed(1)} N)</span>
            </div>
            <input type="range" data-fbd-ctrl="pullAngle" min="0" max="60" step="1" value="${p.pullAngle}" />
          </div>
        `;
      } else if (s === "slope") {
        html = `
          <div class="sim-slider-block">
            <div class="sim-slider-row">
              <label>มุมพื้นเอียง θ</label>
              <span class="sim-val">${p.slopeAngle}°</span>
            </div>
            <input type="range" data-fbd-ctrl="slopeAngle" min="10" max="55" step="1" value="${p.slopeAngle}" />
          </div>
          <div class="sim-toggles">
            <label class="sim-toggle-pill">
              <input type="checkbox" data-fbd-ctrl="slopeRough" ${p.slopeRough ? "checked" : ""} />
              พื้นฝืด (มีแรงเสียดทาน f ต้านขึ้นตามพื้นเอียง)
            </label>
          </div>
        `;
      } else if (s === "hanging") {
        const tVal = Math.max(0, p.mass * (G_EARTH + p.hangAcc));
        html = `
          <div class="sim-slider-block">
            <div class="sim-slider-row">
              <label>ความเร่งในแนวดิ่ง a (+ขึ้น / −ลง)</label>
              <span class="sim-val">${p.hangAcc >= 0 ? "+" : ""}${p.hangAcc.toFixed(1)} m/s² (T = ${tVal.toFixed(1)} N)</span>
            </div>
            <input type="range" data-fbd-ctrl="hangAcc" min="-5" max="5" step="0.5" value="${p.hangAcc}" />
          </div>
        `;
      } else if (s === "air") {
        html = `
          <div class="sim-toggles">
            <label class="sim-toggle-pill">
              <input type="checkbox" data-fbd-ctrl="airDrag" ${p.airDrag ? "checked" : ""} />
              คิดแรงต้านอากาศ (F<sub>air</sub> ทิศตรงข้ามความเร็ว v)
            </label>
          </div>
        `;
      } else if (s === "pulley") {
        html = `
          <div class="sim-tabs" role="group" aria-label="เลือกมวลที่สนใจในระบบรอก">
            <button type="button" class="sim-tab ${p.pulleyFocus === "m1" ? "active" : ""}" data-fbd-focus="m1">โฟกัสมวล m₁ (บนโต๊ะ)</button>
            <button type="button" class="sim-tab ${p.pulleyFocus === "m2" ? "active" : ""}" data-fbd-focus="m2">โฟกัสมวล m₂ (ห้อยลง)</button>
          </div>
        `;
      }
      dynControls.innerHTML = html;
    }

    function buildScenarioData() {
      const s = state.scenario;
      const p = state.params;
      const w = p.mass * G_EARTH;
      const scale = 2.0; // px per N capped sensibly
      const lenFromN = (newton) => Math.min(130, Math.max(24, newton * scale));

      if (s === "table") {
        const len = lenFromN(w);
        return {
          note: "วัตถุที่พิจารณาคือกล่อง แรงที่มีคือแรงแนวฉาก N จากโต๊ะดันขึ้น และน้ำหนัก W = mg จากโลกดึงลง (ไม่เขียนแรงที่กล่องกดโต๊ะลงใน FBD ของกล่อง)",
          objCenter: { x: 280, y: 192 },
          forces: [
            { sym: "N", name: "แรงแนวฉาก", actor: "โต๊ะ → กล่อง", color: "#059669", dirText: "ตั้งฉากขึ้น (+y)", magText: `${w.toFixed(1)} N`, dx: 0, dy: -len, tail: { x: 280, y: 152 } },
            { sym: "W", name: "น้ำหนัก", actor: "โลก → กล่อง", color: "#dc2626", dirText: "ดิ่งลง (−y)", magText: `${w.toFixed(1)} N`, dx: 0, dy: len, tail: { x: 280, y: 232 } }
          ],
          drawScene: (pointMode) => pointMode ? "" : `
            <rect x="65" y="232" width="430" height="16" rx="4" fill="url(#fbdHatch)" stroke="#94a3b8" stroke-width="1"></rect>
            <line x1="65" y1="232" x2="495" y2="232" stroke="#475569" stroke-width="3"></line>
            <rect x="220" y="152" width="120" height="80" rx="10" fill="#ffffff" stroke="#0f172a" stroke-width="3"></rect>
            <text x="280" y="198" text-anchor="middle" fill="#334155" font-size="16" font-weight="800">m = ${p.mass} kg</text>
          `
        };
      }

      if (s === "pull") {
        const rad = (p.pullAngle * Math.PI) / 180;
        const fx = p.pullForce * Math.cos(rad);
        const fy = p.pullForce * Math.sin(rad);
        const nVal = Math.max(0, w - fy);
        const fsGuess = Math.min(fx, 0.35 * nVal);
        const wLen = lenFromN(w);
        const nLen = nVal > 0.5 ? lenFromN(nVal) : 0;
        const fLen = lenFromN(p.pullForce);
        const frLen = fsGuess > 1 ? Math.max(24, fsGuess * scale) : 0;
        const forces = [
          ...(nLen > 0 ? [{ sym: "N", name: "แรงแนวฉาก", actor: "พื้น → กล่อง", color: "#059669", dirText: "ขึ้น (+y)", magText: `${nVal.toFixed(1)} N`, dx: 0, dy: -nLen, tail: { x: 260, y: 168 } }] : []),
          { sym: "W", name: "น้ำหนัก", actor: "โลก → กล่อง", color: "#dc2626", dirText: "ลง (−y)", magText: `${w.toFixed(1)} N`, dx: 0, dy: wLen, tail: { x: 260, y: 244 } },
          { sym: "F", name: "แรงดึงจากเชือก", actor: "เชือก → กล่อง", color: "#2563eb", dirText: `ทำมุม ${p.pullAngle}°`, magText: `${p.pullForce.toFixed(1)} N`, dx: fLen * Math.cos(rad), dy: -fLen * Math.sin(rad), tail: { x: 316, y: 204 }, comp: state.showComponents ? { cx: fLen * Math.cos(rad), cy: -fLen * Math.sin(rad), lx: `Fₓ=${fx.toFixed(1)}`, ly: `Fᵧ=${fy.toFixed(1)}` } : null },
          ...(frLen > 0 ? [{ sym: "f", name: "แรงเสียดทาน", actor: "พื้น → กล่อง", color: "#d97706", dirText: "ต้านซ้าย (−x)", magText: `${fsGuess.toFixed(1)} N`, dx: -frLen, dy: 0, tail: { x: 204, y: 240 } }] : [])
        ];
        return {
          note: `แรงดึงทำมุม ${p.pullAngle}° มีองค์ประกอบขึ้นบน Fᵧ = F sin φ = ${fy.toFixed(1)} N ช่วยพยุงกล่อง จึงทำให้แรงแนวฉาก N = mg − F sin φ ลดลงเหลือ ${nVal.toFixed(1)} N`,
          objCenter: { x: 260, y: 206 },
          forces,
          drawScene: (pointMode) => pointMode ? "" : `
            <rect x="45" y="244" width="470" height="16" rx="4" fill="url(#fbdHatch)" stroke="#94a3b8" stroke-width="1"></rect>
            <line x1="45" y1="244" x2="515" y2="244" stroke="#475569" stroke-width="3"></line>
            <rect x="204" y="168" width="112" height="76" rx="8" fill="#ffffff" stroke="#0f172a" stroke-width="3"></rect>
            <text x="260" y="211" text-anchor="middle" fill="#334155" font-size="15" font-weight="800">m = ${p.mass} kg</text>
            <line x1="316" y1="204" x2="365" y2="204" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="4 3"></line>
            <text x="368" y="209" fill="#64748b" font-size="12" font-weight="700">φ=${p.pullAngle}°</text>
          `
        };
      }

      if (s === "slope") {
        const deg = p.slopeAngle;
        const rad = (deg * Math.PI) / 180;
        const bx = 280;
        const by = 225;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        // Unit vectors: up-slope = (cos, -sin), normal-out = (-sin, -cos)
        const wMag = w;
        const nMag = w * cos;
        const fMag = p.slopeRough ? w * sin : 0;
        const wLen = lenFromN(wMag);
        const nLen = lenFromN(nMag);
        const fLen = fMag > 0.5 ? Math.max(24, fMag * scale) : 0;

        // Ramp geometry passing through (bx, by) with slope rising to the right
        const rLen = 220;
        const xLeft = bx - rLen * cos;
        const yLeft = by + rLen * sin;
        const xRight = bx + rLen * cos;
        const yRight = by - rLen * sin;

        const boxH = 58;
        const boxCenterX = bx - (boxH / 2) * sin;
        const boxCenterY = by - (boxH / 2) * cos;
        const topMidX = bx - boxH * sin;
        const topMidY = by - boxH * cos;

        const forces = [
          {
            sym: "N",
            name: "แรงแนวฉาก",
            actor: "พื้นเอียง → กล่อง",
            color: "#059669",
            dirText: `ตั้งฉากพื้นเอียง`,
            magText: `${nMag.toFixed(1)} N`,
            dx: -nLen * sin,
            dy: -nLen * cos,
            tail: { x: topMidX, y: topMidY }
          },
          {
            sym: "W",
            name: "น้ำหนัก",
            actor: "โลก → กล่อง",
            color: "#dc2626",
            dirText: "ชี้ลงแนวดิ่งเสมอ",
            magText: `${wMag.toFixed(1)} N`,
            dx: 0,
            dy: wLen,
            tail: { x: boxCenterX, y: boxCenterY }
          }
        ];

        if (p.slopeRough) {
          forces.push({
            sym: "f",
            name: "แรงเสียดทาน",
            actor: "พื้นเอียง → กล่อง",
            color: "#d97706",
            dirText: "ขนานขึ้นตามพื้นเอียง",
            magText: `${fMag.toFixed(1)} N`,
            dx: fLen * cos,
            dy: -fLen * sin,
            tail: { x: bx, y: by }
          });
        }

        const extraComp = state.showComponents ? (() => {
          const wpLen = wLen * cos;
          const wtLen = wLen * sin;
          const ox = boxCenterX;
          const oy = boxCenterY;
          const perpEndX = ox + wpLen * sin;
          const perpEndY = oy + wpLen * cos;
          const parEndX = ox - wtLen * cos;
          const parEndY = oy + wtLen * sin;
          return `
            <line x1="${ox - 120 * cos}" y1="${oy + 120 * sin}" x2="${ox + 120 * cos}" y2="${oy - 120 * sin}" stroke="#94a3b8" stroke-width="1.2" stroke-dasharray="4 4"></line>
            <line x1="${ox - 110 * sin}" y1="${oy - 110 * cos}" x2="${ox + 110 * sin}" y2="${oy + 110 * cos}" stroke="#94a3b8" stroke-width="1.2" stroke-dasharray="4 4"></line>
            ${svgArrow(ox, oy, perpEndX, perpEndY, { color: "#7c3aed", width: 2.5, dashed: true, markerId: "mk-7c3aed", label: `mg cos ${deg}°`, lx: perpEndX + 52, ly: perpEndY })}
            ${svgArrow(ox, oy, parEndX, parEndY, { color: "#7c3aed", width: 2.5, dashed: true, markerId: "mk-7c3aed", label: `mg sin ${deg}°`, lx: parEndX - 54, ly: parEndY - 8 })}
          `;
        })() : "";

        return {
          note: `บนพื้นเอียงมุม ${deg}° แรงแนวฉาก N ตั้งฉากกับพื้นเอียง ส่วนน้ำหนัก W ชี้ลงแนวดิ่งเสมอ เมื่อเลือกแกนขนานและตั้งฉากพื้นเอียง จะแตก W เป็น mg sin ${deg}° = ${(w * sin).toFixed(1)} N และ mg cos ${deg}° = ${nMag.toFixed(1)} N`,
          objCenter: { x: boxCenterX, y: boxCenterY },
          forces,
          extraSvg: extraComp,
          drawScene: (pointMode) => pointMode ? "" : `
            <polygon points="${xLeft.toFixed(1)},${yLeft.toFixed(1)} ${xRight.toFixed(1)},${yRight.toFixed(1)} ${xRight.toFixed(1)},${yLeft.toFixed(1)}"
              fill="#e2edf9" stroke="#64748b" stroke-width="2.5" stroke-linejoin="round"></polygon>
            <text x="${(xLeft + 52).toFixed(1)}" y="${(yLeft - 8).toFixed(1)}" fill="#334155" font-size="13" font-weight="800">θ = ${deg}°</text>
            <g transform="rotate(${-deg} ${bx} ${by})">
              <rect x="${bx - 48}" y="${by - boxH}" width="96" height="${boxH}" rx="8" fill="#ffffff" stroke="#0f172a" stroke-width="3"></rect>
            </g>
          `
        };
      }

      if (s === "hanging") {
        const a = p.hangAcc;
        const tVal = Math.max(0, p.mass * (G_EARTH + a));
        const wLen = lenFromN(w);
        const tLen = tVal > 0.5 ? Math.min(136, Math.max(24, tVal * scale)) : 0;
        const statusTxt = a > 0 ? "เร่งขึ้น (T > W)" : a < 0 ? "เร่งลง (T < W)" : "หยุดนิ่ง / ความเร็วคงตัว (T = W)";
        return {
          note: `สถานะ: ${statusTxt} จาก ∑F = T − mg = ma จะได้ T = m(g + a) = ${tVal.toFixed(1)} N เทียบกับน้ำหนัก W = ${w.toFixed(1)} N`,
          objCenter: { x: 280, y: 202 },
          forces: [
            ...(tLen > 0 ? [{ sym: "T", name: "แรงตึงเชือก", actor: "เชือก → กล่อง", color: "#2563eb", dirText: "ขึ้น (+y)", magText: `${tVal.toFixed(1)} N`, dx: 0, dy: -tLen, tail: { x: 280, y: 164 } }] : []),
            { sym: "W", name: "น้ำหนัก", actor: "โลก → กล่อง", color: "#dc2626", dirText: "ลง (−y)", magText: `${w.toFixed(1)} N`, dx: 0, dy: wLen, tail: { x: 280, y: 240 } }
          ],
          drawScene: (pointMode) => pointMode ? "" : `
            <rect x="170" y="22" width="220" height="14" rx="4" fill="#cbd5e1"></rect>
            <line x1="280" y1="36" x2="280" y2="164" stroke="#64748b" stroke-width="3"></line>
            <rect x="226" y="164" width="108" height="76" rx="10" fill="#ffffff" stroke="#0f172a" stroke-width="3"></rect>
            <text x="280" y="207" text-anchor="middle" fill="#334155" font-size="15" font-weight="800">m = ${p.mass} kg</text>
          `
        };
      }

      if (s === "air") {
        const wLen = lenFromN(w);
        const vx = 78;
        const vy = -54;
        const vNorm = Math.hypot(vx, vy);
        const dragLen = 58;
        const forces = [
          { sym: "W", name: "น้ำหนัก", actor: "โลก → ลูกบอล", color: "#dc2626", dirText: "ดิ่งลงเสมอ", magText: `${w.toFixed(1)} N`, dx: 0, dy: wLen, tail: { x: 270, y: 176 } }
        ];
        if (p.airDrag) {
          forces.push({
            sym: "F_air",
            name: "แรงต้านอากาศ",
            actor: "อากาศ → ลูกบอล",
            color: "#d97706",
            dirText: "ตรงข้ามความเร็ว v",
            magText: "ขึ้นกับอัตราเร็ว",
            dx: (-vx / vNorm) * dragLen,
            dy: (-vy / vNorm) * dragLen,
            tail: { x: 270, y: 176 }
          });
        }
        return {
          note: p.airDrag
            ? "เมื่อคิดแรงต้านอากาศ จะมีแรง F_air เพิ่มขึ้นในทิศตรงข้ามกับทิศการเคลื่อนที่ (ความเร็ว v) ส่วนลูกศรประสีเทาคือเวกเตอร์ความเร็ว ไม่ใช่แรง"
            : "หลังลูกบอลหลุดจากเท้า (ไม่คิดแรงต้านอากาศ) ไม่มีแรงเตะติดมากับลูกบอล! มีเพียงน้ำหนัก W เท่านั้นที่กระทำต่อลูกบอล เส้นประ v คือทิศความเร็ว ไม่ใช่แรง",
          objCenter: { x: 270, y: 176 },
          forces,
          drawScene: (pointMode) => pointMode ? "" : `
            <path d="M 70 285 Q 230 95 470 235" fill="none" stroke="#94a3b8" stroke-width="2.5" stroke-dasharray="7 6"></path>
            ${svgArrow(270, 176, 270 + vx, 176 + vy, { color: "#64748b", width: 2.5, dashed: true, markerId: "mk-64748b", label: "ความเร็ว v (ไม่ใช่แรง)", lx: 382, ly: 108 })}
            <circle cx="270" cy="176" r="34" fill="#ffffff" stroke="#0f172a" stroke-width="3"></circle>
            <path d="M250,162 Q270,176 290,162 M245,186 Q270,176 295,186" fill="none" stroke="#cbd5e1" stroke-width="2"></path>
          `
        };
      }

      // pulley scenario
      const focusM1 = p.pulleyFocus === "m1";
      const forces = focusM1
        ? [
            { sym: "N", name: "แรงแนวฉาก", actor: "โต๊ะ → m₁", color: "#059669", dirText: "ขึ้น (+y)", magText: "m₁g", dx: 0, dy: -82, tail: { x: 185, y: 132 } },
            { sym: "W₁", name: "น้ำหนัก m₁", actor: "โลก → m₁", color: "#dc2626", dirText: "ลง (−y)", magText: "m₁g", dx: 0, dy: 82, tail: { x: 185, y: 204 } },
            { sym: "T", name: "แรงตึงเชือก", actor: "เชือก → m₁", color: "#2563eb", dirText: "ขวา (+x)", magText: "T", dx: 92, dy: 0, tail: { x: 235, y: 168 } },
            { sym: "f₁", name: "แรงเสียดทาน", actor: "โต๊ะ → m₁", color: "#d97706", dirText: "ซ้าย (−x)", magText: "f₁", dx: -64, dy: 0, tail: { x: 135, y: 202 } }
          ]
        : [
            { sym: "T", name: "แรงตึงเชือก", actor: "เชือก → m₂", color: "#2563eb", dirText: "ขึ้น (+y)", magText: "T", dx: 0, dy: -84, tail: { x: 432, y: 214 } },
            { sym: "W₂", name: "น้ำหนัก m₂", actor: "โลก → m₂", color: "#dc2626", dirText: "ลง (−y)", magText: "m₂g", dx: 0, dy: 96, tail: { x: 432, y: 274 } }
          ];
      return {
        note: focusM1
          ? "เมื่อพิจารณาเฉพาะ m₁ (กรอบประ) ให้ใส่เฉพาะแรงที่กระทำต่อ m₁ ได้แก่ N, W₁, T และ f₁ ห้ามใส่น้ำหนัก W₂ ของก้อนที่ห้อยลงโดยตรง"
          : "เมื่อพิจารณาเฉพาะ m₂ (กรอบประ) จะมีเพียง 2 แรงคือ แรงตึงเชือก T ดึงขึ้น และน้ำหนัก W₂ ดึงลง",
        objCenter: focusM1 ? { x: 185, y: 168 } : { x: 432, y: 244 },
        forces,
        drawScene: (pointMode) => pointMode ? "" : `
          <rect x="45" y="204" width="355" height="145" rx="6" fill="#e2edf9" stroke="#94a3b8" stroke-width="2"></rect>
          <circle cx="408" cy="196" r="22" fill="#f8fafc" stroke="#334155" stroke-width="3"></circle>
          <circle cx="408" cy="196" r="5" fill="#334155"></circle>
          <line x1="235" y1="168" x2="408" y2="174" stroke="#475569" stroke-width="3"></line>
          <line x1="430" y1="196" x2="432" y2="214" stroke="#475569" stroke-width="3"></line>
          <g opacity="${focusM1 ? "1" : "0.38"}">
            <rect x="135" y="132" width="100" height="72" rx="8" fill="#ffffff" stroke="${focusM1 ? "#2563eb" : "#0f172a"}" stroke-width="3"></rect>
            <text x="185" y="173" text-anchor="middle" fill="#0f172a" font-size="16" font-weight="800">m₁</text>
            ${focusM1 ? `<rect x="121" y="118" width="128" height="100" rx="12" fill="none" stroke="#2563eb" stroke-width="2" stroke-dasharray="6 4"></rect>` : ""}
          </g>
          <g opacity="${!focusM1 ? "1" : "0.38"}">
            <rect x="396" y="214" width="72" height="60" rx="8" fill="#ffffff" stroke="${!focusM1 ? "#2563eb" : "#0f172a"}" stroke-width="3"></rect>
            <text x="432" y="249" text-anchor="middle" fill="#0f172a" font-size="16" font-weight="800">m₂</text>
            ${!focusM1 ? `<rect x="382" y="200" width="100" height="88" rx="12" fill="none" stroke="#2563eb" stroke-width="2" stroke-dasharray="6 4"></rect>` : ""}
          </g>
        `
      };
    }

    function renderQuizPanel() {
      if (!state.quizMode) {
        quizPanel.hidden = true;
        quizPanel.innerHTML = "";
        return;
      }
      quizPanel.hidden = false;
      const q = quizBank[state.scenario];
      let scoreOk = true;
      if (state.quizChecked) {
        for (const opt of q.options) {
          const picked = state.quizSelections.has(opt.id);
          if (picked !== opt.correct) scoreOk = false;
        }
      }
      const itemsHtml = q.options.map((opt) => {
        const picked = state.quizSelections.has(opt.id);
        let cls = "";
        let note = "";
        if (state.quizChecked) {
          const right = picked === opt.correct;
          cls = right ? "is-correct" : "is-wrong";
          note = `<small style="display:block;color:${right ? "#047857" : "#b91c1c"};font-weight:700;">${opt.correct ? "✓ ควรมี: " : "✗ ไม่ควรใส่: "}${opt.reason}</small>`;
        }
        return `
          <div class="fbd-check-item ${cls}">
            <label>
              <input type="checkbox" data-fbd-qopt="${opt.id}" ${picked ? "checked" : ""} />
              <span>${opt.label}${note}</span>
            </label>
          </div>
        `;
      }).join("");

      quizPanel.innerHTML = `
        <div class="fbd-quiz-box">
          <h4>ทดสอบเลือกแรงลง FBD: ${q.prompt}</h4>
          <div class="fbd-check-grid">${itemsHtml}</div>
          <div class="sim-transport">
            <button type="button" class="sim-btn-play" id="fbdCheckQuizBtn">ตรวจคำตอบ &amp; เฉลยลูกศร</button>
          </div>
          ${state.quizChecked ? `<div class="fbd-quiz-result" style="color:${scoreOk ? "#047857" : "#b45309"};">
            ${scoreOk ? "เยี่ยมมาก! เลือกแรงได้ถูกต้องครบถ้วนทุกตัว" : "ยังมีจุดคลาดเคลื่อน ลองอ่านเหตุผลในแต่ละข้อแล้วสังเกตลูกศรเฉลยในภาพ"}
          </div>` : ""}
        </div>
      `;
    }

    function render() {
      btnPhys?.classList.toggle("active", state.viewMode === "physical");
      btnPoint?.classList.toggle("active", state.viewMode === "point");
      btnQuiz?.classList.toggle("active", state.quizMode);
      if (btnQuiz) btnQuiz.textContent = state.quizMode ? "ปิดโหมดฝึกเลือกแรง" : "โหมดฝึกเลือกแรง";

      const data = buildScenarioData();
      notesEl.textContent = data.note;

      const isPoint = state.viewMode === "point";
      const hideArrows = state.quizMode && !state.quizChecked;
      const ox = isPoint ? 280 : data.objCenter.x;
      const oy = isPoint ? 190 : data.objCenter.y;

      let arrowsHtml = "";
      if (!hideArrows) {
        if (isPoint) {
          arrowsHtml += `
            <line x1="80" y1="190" x2="480" y2="190" stroke="#cbd5e1" stroke-width="1.5" stroke-dasharray="5 5"></line>
            <line x1="280" y1="40" x2="280" y2="340" stroke="#cbd5e1" stroke-width="1.5" stroke-dasharray="5 5"></line>
          `;
        }
        data.forces.forEach((f, idx) => {
          const sx = isPoint ? ox : f.tail.x;
          const sy = isPoint ? oy : f.tail.y;
          const ex = sx + f.dx;
          const ey = sy + f.dy;
          let lx = ex + (f.dx === 0 ? 34 : Math.sign(f.dx) * 20);
          let ly = ey + (f.dy === 0 ? (idx % 2 === 0 ? -18 : 20) : Math.sign(f.dy) * 14);
          if (f.dx !== 0 && f.dy !== 0) {
            lx = ex + Math.sign(f.dx) * 18;
            ly = ey + Math.sign(f.dy) * 14;
          }
          arrowsHtml += svgArrow(sx, sy, ex, ey, {
            color: f.color,
            width: 4,
            markerId: `mk-${f.color.slice(1)}`,
            label: `${f.sym}`,
            lx,
            ly
          });
          if (f.comp && !isPoint) {
            arrowsHtml += svgArrow(sx, sy, sx + f.comp.cx, sy, {
              color: "#60a5fa",
              width: 2.2,
              dashed: true,
              markerId: "mk-60a5fa",
              label: f.comp.lx,
              lx: sx + f.comp.cx / 2,
              ly: sy + 20
            });
            arrowsHtml += svgArrow(sx + f.comp.cx, sy, sx + f.comp.cx, sy + f.comp.cy, {
              color: "#60a5fa",
              width: 2.2,
              dashed: true,
              markerId: "mk-60a5fa",
              label: f.comp.ly,
              lx: sx + f.comp.cx + 38,
              ly: sy + f.comp.cy / 2
            });
          }
        });
        if (!isPoint && data.extraSvg) {
          arrowsHtml += data.extraSvg;
        }
        if (isPoint) {
          arrowsHtml += `<circle cx="${ox}" cy="${oy}" r="7.5" fill="#0f172a" stroke="#ffffff" stroke-width="2"></circle>`;
        }
      } else {
        arrowsHtml = `
          <rect x="135" y="16" width="290" height="32" rx="8" fill="#fffbeb" stroke="#fde68a"></rect>
          <text x="280" y="37" text-anchor="middle" fill="#b45309" font-size="13" font-weight="800">ซ่อนลูกศรแรงไว้ชั่วคราว — เลือกแรงด้านซ้ายแล้วกดตรวจ</text>
        `;
      }

      canvasEl.innerHTML = `
        <defs>
          <pattern id="fbdGrid" width="28" height="28" patternUnits="userSpaceOnUse">
            <path d="M 28 0 L 0 0 0 28" fill="none" stroke="#e4eef9" stroke-width="1"></path>
          </pattern>
          <pattern id="fbdHatch" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
            <line x1="0" y1="0" x2="0" y2="12" stroke="#94a3b8" stroke-width="2"></line>
          </pattern>
          ${svgMarkerDef("mk-2563eb", "#2563eb")}
          ${svgMarkerDef("mk-059669", "#059669")}
          ${svgMarkerDef("mk-dc2626", "#dc2626")}
          ${svgMarkerDef("mk-d97706", "#d97706")}
          ${svgMarkerDef("mk-7c3aed", "#7c3aed")}
          ${svgMarkerDef("mk-64748b", "#64748b")}
          ${svgMarkerDef("mk-60a5fa", "#60a5fa")}
        </defs>
        <rect x="0" y="0" width="560" height="380" fill="url(#fbdGrid)"></rect>
        ${data.drawScene(isPoint)}
        ${arrowsHtml}
      `;

      tableEl.innerHTML = `
        <table class="force-table">
          <thead>
            <tr>
              <th>สัญลักษณ์</th>
              <th>ชื่อแรง</th>
              <th>ผู้กระทำ → ผู้ถูกกระทำ</th>
              <th>ทิศทาง / ขนาด</th>
            </tr>
          </thead>
          <tbody>
            ${data.forces.map((f) => `
              <tr>
                <td><span class="force-sym-pill" style="background:${f.color};">${f.sym}</span></td>
                <td><strong>${f.name}</strong></td>
                <td>${f.actor}</td>
                <td>${f.dirText} (${f.magText})</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      `;

      renderQuizPanel();
    }

    selectEl.addEventListener("change", () => {
      state.scenario = selectEl.value;
      state.quizChecked = false;
      state.quizSelections.clear();
      renderDynamicControls();
      render();
    });

    btnPhys?.addEventListener("click", () => {
      state.viewMode = "physical";
      render();
    });
    btnPoint?.addEventListener("click", () => {
      state.viewMode = "point";
      render();
    });
    chkComp?.addEventListener("change", () => {
      state.showComponents = chkComp.checked;
      render();
    });
    btnQuiz?.addEventListener("click", () => {
      state.quizMode = !state.quizMode;
      state.quizChecked = false;
      state.quizSelections.clear();
      render();
    });

    dynControls.addEventListener("input", (e) => {
      const ctrl = e.target.dataset.fbdCtrl;
      if (!ctrl) return;
      if (ctrl === "slopeRough" || ctrl === "airDrag") {
        state.params[ctrl] = e.target.checked;
      } else {
        state.params[ctrl] = Number(e.target.value);
      }
      renderDynamicControls();
      render();
    });

    dynControls.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-fbd-focus]");
      if (!btn) return;
      state.params.pulleyFocus = btn.dataset.fbdFocus;
      renderDynamicControls();
      render();
    });

    quizPanel.addEventListener("change", (e) => {
      const optId = e.target.dataset.fbdQopt;
      if (!optId) return;
      if (e.target.checked) state.quizSelections.add(optId);
      else state.quizSelections.delete(optId);
      state.quizChecked = false;
      render();
    });

    quizPanel.addEventListener("click", (e) => {
      if (e.target.id === "fbdCheckQuizBtn") {
        state.quizChecked = true;
        render();
      }
    });

    renderDynamicControls();
    render();
  }

  /* =========================================================
     LAB 02: RESULTANT FORCE VECTOR LAB
     ========================================================= */
  function initResultantLab() {
    const svg = byId("vectorCanvas");
    const listEl = byId("vecForceList");
    if (!svg || !listEl) return;

    const modeTabs = byId("vecModeTabs");
    const presetsEl = byId("vecPresets");
    const btnAdd = byId("vecAddForce");
    const btnReset = byId("vecResetForces");
    const metricsEl = byId("resultantMetrics");
    const outputEl = byId("resultantOutput");
    const stageEl = byId("vecStage");

    const COLORS = ["#2563eb", "#059669", "#7c3aed", "#d97706"];
    const SUBS = ["₁", "₂", "₃", "₄"];

    const state = {
      mode: "parallelogram",
      forces: [
        { f: 50, deg: 0 },
        { f: 40, deg: 60 }
      ],
      dragIndex: null,
      scalePxPerN: 2,
      ox: 280,
      oy: 190
    };

    function renderForceRows() {
      listEl.innerHTML = state.forces.map((item, idx) => `
        <div class="vec-force-row" style="border-left-color:${COLORS[idx]};">
          <div class="vec-force-head">
            <span class="vec-force-title">
              <span class="vec-color-dot" style="background:${COLORS[idx]};"></span>
              แรง F${SUBS[idx]}
            </span>
            ${state.forces.length > 2 ? `<button type="button" class="vec-remove-btn" data-vec-remove="${idx}">ลบแรงนี้</button>` : ""}
          </div>
          <div class="vec-slider-pair">
            <label class="vec-mini-field">
              <span>ขนาด F${SUBS[idx]} <strong data-vec-fval="${idx}">${item.f} N</strong></span>
              <input type="range" min="0" max="100" step="1" value="${item.f}" data-vec-idx="${idx}" data-vec-prop="f" />
            </label>
            <label class="vec-mini-field">
              <span>มุม θ${SUBS[idx]} <strong data-vec-dval="${idx}">${item.deg}°</strong></span>
              <input type="range" min="0" max="360" step="1" value="${item.deg}" data-vec-idx="${idx}" data-vec-prop="deg" />
            </label>
          </div>
        </div>
      `).join("");
      if (btnAdd) btnAdd.disabled = state.forces.length >= 4;
    }

    function updateRowBadges() {
      state.forces.forEach((item, idx) => {
        const fEl = listEl.querySelector(`[data-vec-fval="${idx}"]`);
        const dEl = listEl.querySelector(`[data-vec-dval="${idx}"]`);
        const fIn = listEl.querySelector(`input[data-vec-idx="${idx}"][data-vec-prop="f"]`);
        const dIn = listEl.querySelector(`input[data-vec-idx="${idx}"][data-vec-prop="deg"]`);
        if (fEl) fEl.textContent = `${Math.round(item.f)} N`;
        if (dEl) dEl.textContent = `${Math.round(item.deg)}°`;
        if (fIn && Number(fIn.value) !== Math.round(item.f)) fIn.value = Math.round(item.f);
        if (dIn && Number(dIn.value) !== Math.round(item.deg)) dIn.value = Math.round(item.deg);
      });
    }

    function buildAngleArc(cx, cy, r, startDeg, endDeg, color) {
      let sweep = ((endDeg - startDeg) % 360 + 360) % 360;
      if (sweep < 1 || sweep > 359) return "";
      const sRad = (startDeg * Math.PI) / 180;
      const eRad = (endDeg * Math.PI) / 180;
      const x1 = cx + r * Math.cos(sRad);
      const y1 = cy - r * Math.sin(sRad);
      const x2 = cx + r * Math.cos(eRad);
      const y2 = cy - r * Math.sin(eRad);
      const largeArc = sweep > 180 ? 1 : 0;
      return `<path d="M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 ${largeArc} 0 ${x2.toFixed(1)} ${y2.toFixed(1)}"
        fill="none" stroke="${color}" stroke-width="2" opacity="0.85"></path>`;
    }

    function renderVisual() {
      const res = computeResultant(state.forces);
      const vecs = state.forces.map((item, idx) => {
        const rad = (item.deg * Math.PI) / 180;
        return {
          idx,
          f: item.f,
          deg: item.deg,
          vx: item.f * Math.cos(rad),
          vy: item.f * Math.sin(rad),
          color: COLORS[idx],
          label: `F${SUBS[idx]}`
        };
      });

      // Collect world coordinates (in Newtons, +y up) to auto-scale cleanly
      const pts = [{ x: 0, y: 0 }, { x: res.fx, y: res.fy }];
      if (state.mode === "tip-to-tail") {
        let cx = 0;
        let cy = 0;
        vecs.forEach((v) => {
          cx += v.vx;
          cy += v.vy;
          pts.push({ x: cx, y: cy });
        });
      } else {
        vecs.forEach((v) => pts.push({ x: v.vx, y: v.vy }));
      }

      let minX = 0, maxX = 0, minY = 0, maxY = 0;
      pts.forEach((p) => {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      });
      const spanX = Math.max(40, maxX - minX);
      const spanY = Math.max(40, maxY - minY);
      const vbW = 560;
      const vbH = 380;
      const pad = 54;
      const scale = Math.min((vbW - pad * 2) / spanX, (vbH - pad * 2) / spanY, 3.6);
      const midWorldX = (minX + maxX) / 2;
      const midWorldY = (minY + maxY) / 2;
      const ox = vbW / 2 - midWorldX * scale;
      const oy = vbH / 2 + midWorldY * scale;

      state.scalePxPerN = scale;
      state.ox = ox;
      state.oy = oy;

      const toPx = (wx, wy) => ({ x: ox + wx * scale, y: oy - wy * scale });

      // Choose clean grid step in Newtons
      const rawStep = 65 / scale;
      const steps = [10, 20, 25, 50, 100];
      const gridStep = steps.find((s) => s >= rawStep) || 100;

      let gridSvg = "";
      const worldLeft = -ox / scale;
      const worldRight = (vbW - ox) / scale;
      const worldTop = oy / scale;
      const worldBottom = (oy - vbH) / scale;

      for (let gx = Math.ceil(worldLeft / gridStep) * gridStep; gx <= worldRight; gx += gridStep) {
        const px = ox + gx * scale;
        gridSvg += `<line x1="${px.toFixed(1)}" y1="0" x2="${px.toFixed(1)}" y2="${vbH}" stroke="#e3edf9" stroke-width="1"></line>`;
        if (Math.abs(gx) > 0.1) {
          gridSvg += `<text x="${px.toFixed(1)}" y="${Math.min(vbH - 8, Math.max(16, oy + 16)).toFixed(1)}" text-anchor="middle" fill="#94a3b8" font-size="11" font-weight="700">${gx}</text>`;
        }
      }
      for (let gy = Math.ceil(worldBottom / gridStep) * gridStep; gy <= worldTop; gy += gridStep) {
        const py = oy - gy * scale;
        gridSvg += `<line x1="0" y1="${py.toFixed(1)}" x2="${vbW}" y2="${py.toFixed(1)}" stroke="#e3edf9" stroke-width="1"></line>`;
        if (Math.abs(gy) > 0.1) {
          gridSvg += `<text x="${Math.max(22, Math.min(vbW - 22, ox - 8)).toFixed(1)}" y="${(py + 4).toFixed(1)}" text-anchor="end" fill="#94a3b8" font-size="11" font-weight="700">${gy}</text>`;
        }
      }

      // Main X/Y axes
      gridSvg += `
        <line x1="0" y1="${oy.toFixed(1)}" x2="${vbW}" y2="${oy.toFixed(1)}" stroke="#94a3b8" stroke-width="1.6"></line>
        <line x1="${ox.toFixed(1)}" y1="0" x2="${ox.toFixed(1)}" y2="${vbH}" stroke="#94a3b8" stroke-width="1.6"></line>
        <text x="${vbW - 14}" y="${Math.max(18, Math.min(vbH - 10, oy - 8)).toFixed(1)}" text-anchor="end" fill="#475569" font-size="12" font-weight="800">+x (N)</text>
        <text x="${Math.max(36, Math.min(vbW - 36, ox + 10)).toFixed(1)}" y="18" fill="#475569" font-size="12" font-weight="800">+y (N)</text>
      `;

      let vectorsSvg = "";
      let handlesSvg = "";

      if (state.mode === "parallelogram") {
        // Draw parallelogram construction lines when 2 vectors active
        if (vecs.length === 2 && vecs[0].f > 0.05 && vecs[1].f > 0.05) {
          const p1 = toPx(vecs[0].vx, vecs[0].vy);
          const p2 = toPx(vecs[1].vx, vecs[1].vy);
          const pr = toPx(res.fx, res.fy);
          vectorsSvg += `
            <line x1="${p1.x.toFixed(1)}" y1="${p1.y.toFixed(1)}" x2="${pr.x.toFixed(1)}" y2="${pr.y.toFixed(1)}" stroke="${vecs[1].color}" stroke-width="1.8" stroke-dasharray="6 4" opacity="0.7"></line>
            <line x1="${p2.x.toFixed(1)}" y1="${p2.y.toFixed(1)}" x2="${pr.x.toFixed(1)}" y2="${pr.y.toFixed(1)}" stroke="${vecs[0].color}" stroke-width="1.8" stroke-dasharray="6 4" opacity="0.7"></line>
          `;
        }
        vecs.forEach((v) => {
          const pEnd = toPx(v.vx, v.vy);
          if (v.f > 0.05) {
            vectorsSvg += svgArrow(ox, oy, pEnd.x, pEnd.y, {
              color: v.color,
              width: 3.5,
              markerId: `mk-${v.color.slice(1)}`,
              label: `${v.label} (${Math.round(v.f)})`,
              lx: (ox + pEnd.x) / 2 + (v.vy >= 0 ? -16 : 16),
              ly: (oy + pEnd.y) / 2 + (v.vx >= 0 ? 18 : -18)
            });
          }
          handlesSvg += `<circle cx="${pEnd.x.toFixed(1)}" cy="${pEnd.y.toFixed(1)}" r="8" fill="${v.color}" fill-opacity="0.22" stroke="${v.color}" stroke-width="2.5" data-drag-idx="${v.idx}" style="cursor:grab;"></circle>`;
        });
      } else if (state.mode === "tip-to-tail") {
        let curX = 0;
        let curY = 0;
        vecs.forEach((v) => {
          const pStart = toPx(curX, curY);
          curX += v.vx;
          curY += v.vy;
          const pEnd = toPx(curX, curY);
          if (v.f > 0.05) {
            vectorsSvg += svgArrow(pStart.x, pStart.y, pEnd.x, pEnd.y, {
              color: v.color,
              width: 3.5,
              markerId: `mk-${v.color.slice(1)}`,
              label: `${v.label} (${Math.round(v.f)})`,
              lx: (pStart.x + pEnd.x) / 2,
              ly: (pStart.y + pEnd.y) / 2 - 14
            });
            vectorsSvg += `<circle cx="${pEnd.x.toFixed(1)}" cy="${pEnd.y.toFixed(1)}" r="3.5" fill="#0f172a"></circle>`;
          }
          // In tip-to-tail, keep drag handle at origin-based tip? Better: drag handle for tip relative to chain start
          handlesSvg += `<circle cx="${pEnd.x.toFixed(1)}" cy="${pEnd.y.toFixed(1)}" r="8" fill="${v.color}" fill-opacity="0.2" stroke="${v.color}" stroke-width="2" data-drag-idx="${v.idx}" data-chain-x="${(curX - v.vx).toFixed(3)}" data-chain-y="${(curY - v.vy).toFixed(3)}" style="cursor:grab;"></circle>`;
        });
      } else {
        // components mode
        vecs.forEach((v) => {
          const pEnd = toPx(v.vx, v.vy);
          if (v.f > 0.05) {
            vectorsSvg += `
              <line x1="${pEnd.x.toFixed(1)}" y1="${oy.toFixed(1)}" x2="${pEnd.x.toFixed(1)}" y2="${pEnd.y.toFixed(1)}" stroke="${v.color}" stroke-width="1.2" stroke-dasharray="4 4" opacity="0.5"></line>
              <line x1="${ox.toFixed(1)}" y1="${pEnd.y.toFixed(1)}" x2="${pEnd.x.toFixed(1)}" y2="${pEnd.y.toFixed(1)}" stroke="${v.color}" stroke-width="1.2" stroke-dasharray="4 4" opacity="0.5"></line>
            `;
            vectorsSvg += svgArrow(ox, oy, pEnd.x, pEnd.y, {
              color: v.color,
              width: 3,
              markerId: `mk-${v.color.slice(1)}`,
              label: v.label,
              lx: pEnd.x,
              ly: pEnd.y - 16
            });
          }
          handlesSvg += `<circle cx="${pEnd.x.toFixed(1)}" cy="${pEnd.y.toFixed(1)}" r="8" fill="${v.color}" fill-opacity="0.22" stroke="${v.color}" stroke-width="2.5" data-drag-idx="${v.idx}" style="cursor:grab;"></circle>`;
        });
        const pxResX = toPx(res.fx, 0);
        const pxRes = toPx(res.fx, res.fy);
        if (Math.abs(res.fx) > 0.05) {
          vectorsSvg += svgArrow(ox, oy, pxResX.x, pxResX.y, {
            color: "#dc2626",
            width: 2.5,
            dashed: true,
            markerId: "mk-dc2626",
            label: `∑Fx=${res.fx.toFixed(1)}`,
            lx: (ox + pxResX.x) / 2,
            ly: oy + 20
          });
        }
        if (Math.abs(res.fy) > 0.05) {
          vectorsSvg += svgArrow(pxResX.x, pxResX.y, pxRes.x, pxRes.y, {
            color: "#dc2626",
            width: 2.5,
            dashed: true,
            markerId: "mk-dc2626",
            label: `∑Fy=${res.fy.toFixed(1)}`,
            lx: pxResX.x + (res.fx >= 0 ? 48 : -48),
            ly: (pxResX.y + pxRes.y) / 2
          });
        }
      }

      // Resultant vector & equilibrium badge
      let resSvg = "";
      if (res.isEquilibrium) {
        resSvg = `
          <circle cx="${ox.toFixed(1)}" cy="${oy.toFixed(1)}" r="15" fill="none" stroke="#059669" stroke-width="3"></circle>
          ${svgLabelPill(ox, oy - 24, "∑F = 0 (สมดุล)", "#047857")}
        `;
      } else {
        const pRes = toPx(res.fx, res.fy);
        resSvg += buildAngleArc(ox, oy, 30, 0, res.alphaDeg, "#dc2626");
        resSvg += svgArrow(ox, oy, pRes.x, pRes.y, {
          color: "#dc2626",
          width: 4.5,
          markerId: "mk-dc2626",
          label: `Fᵣ = ${res.fr.toFixed(1)} N`,
          lx: (ox + pRes.x) / 2,
          ly: (oy + pRes.y) / 2 - 18
        });
      }

      svg.innerHTML = `
        <defs>
          ${svgMarkerDef("mk-2563eb", "#2563eb")}
          ${svgMarkerDef("mk-059669", "#059669")}
          ${svgMarkerDef("mk-7c3aed", "#7c3aed")}
          ${svgMarkerDef("mk-d97706", "#d97706")}
          ${svgMarkerDef("mk-dc2626", "#dc2626")}
        </defs>
        ${gridSvg}
        ${vectorsSvg}
        ${resSvg}
        <circle cx="${ox.toFixed(1)}" cy="${oy.toFixed(1)}" r="4.5" fill="#0f172a"></circle>
        ${handlesSvg}
      `;

      // Metrics & Formula Box
      metricsEl.innerHTML = [
        metricCard("ขนาดแรงลัพธ์ F<sub>R</sub>", res.isEquilibrium ? "0.00 N" : `${res.fr.toFixed(2)} N`, res.isEquilibrium ? "green" : "red", res.isEquilibrium ? "ระบบอยู่ในสมดุล" : ""),
        metricCard("มุมทิศทาง α (ทวนเข็มจาก +x)", res.alphaDeg === null ? "— (ไม่มีทิศ)" : `${res.alphaDeg.toFixed(1)}°`, "blue"),
        metricCard("ผลรวมแนวแกน x (∑F<sub>x</sub>)", `${res.fx.toFixed(2)} N`, "slate"),
        metricCard("ผลรวมแนวแกน y (∑F<sub>y</sub>)", `${res.fy.toFixed(2)} N`, "slate")
      ].join("");

      const cosHtml = res.cosineCheck
        ? `<div class="eq-line"><span class="eq-var">กฎโคไซน์ (มุมระหว่างแรง θ = ${res.cosineCheck.thetaDeg.toFixed(1)}°):</span>
            F<sub>R</sub> = √(${res.cosineCheck.f1.toFixed(0)}² + ${res.cosineCheck.f2.toFixed(0)}² + 2·${res.cosineCheck.f1.toFixed(0)}·${res.cosineCheck.f2.toFixed(0)}·cos ${res.cosineCheck.thetaDeg.toFixed(0)}°) = <strong>${res.cosineCheck.frCos.toFixed(2)} N</strong></div>`
        : "";

      const modeNote = state.mode === "parallelogram" && state.forces.length > 2
        ? `<div class="eq-line" style="color:#b45309;">หมายเหตุ: รูปสี่เหลี่ยมด้านขนานใช้สร้างกับแรง 2 แรง สำหรับ ${state.forces.length} แรง ใช้การแยกองค์ประกอบ x-y หรือต่อหัวต่อหาง</div>`
        : "";

      outputEl.innerHTML = `
        <div class="eq-line"><span class="eq-var">รวมองค์ประกอบ:</span>
          ∑F<sub>x</sub> = ${res.fx.toFixed(2)} N, ∑F<sub>y</sub> = ${res.fy.toFixed(2)} N</div>
        <div class="eq-line"><span class="eq-var">ขนาดแรงลัพธ์:</span>
          F<sub>R</sub> = √(F<sub>x</sub>² + F<sub>y</sub>²) = √((${res.fx.toFixed(1)})² + (${res.fy.toFixed(1)})²) = <strong>${res.fr.toFixed(2)} N</strong></div>
        ${cosHtml}
        ${modeNote}
      `;
    }

    modeTabs?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-mode]");
      if (!btn) return;
      state.mode = btn.dataset.mode;
      modeTabs.querySelectorAll(".sim-tab").forEach((t) => t.classList.toggle("active", t === btn));
      renderVisual();
    });

    presetsEl?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-preset]");
      if (!btn) return;
      const p = btn.dataset.preset;
      if (p === "right345") state.forces = [{ f: 30, deg: 0 }, { f: 40, deg: 90 }];
      else if (p === "same") state.forces = [{ f: 45, deg: 0 }, { f: 35, deg: 0 }];
      else if (p === "opposite") state.forces = [{ f: 50, deg: 0 }, { f: 50, deg: 180 }];
      else if (p === "eq3") state.forces = [{ f: 50, deg: 0 }, { f: 50, deg: 120 }, { f: 50, deg: 240 }];
      renderForceRows();
      renderVisual();
    });

    listEl.addEventListener("input", (e) => {
      const idx = Number(e.target.dataset.vecIdx);
      const prop = e.target.dataset.vecProp;
      if (Number.isNaN(idx) || !prop) return;
      state.forces[idx][prop] = Number(e.target.value);
      updateRowBadges();
      renderVisual();
    });

    listEl.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-vec-remove]");
      if (!btn) return;
      const idx = Number(btn.dataset.vecRemove);
      if (state.forces.length > 2) {
        state.forces.splice(idx, 1);
        renderForceRows();
        renderVisual();
      }
    });

    btnAdd?.addEventListener("click", () => {
      if (state.forces.length >= 4) return;
      const defaults = [
        { f: 35, deg: 150 },
        { f: 40, deg: 270 }
      ];
      state.forces.push({ ...defaults[state.forces.length - 2] });
      renderForceRows();
      renderVisual();
    });

    btnReset?.addEventListener("click", () => {
      state.forces = [{ f: 50, deg: 0 }, { f: 40, deg: 60 }];
      renderForceRows();
      renderVisual();
    });

    let dragBase = { x: 0, y: 0 };
    svg.addEventListener("pointerdown", (e) => {
      const handle = e.target.closest("[data-drag-idx]");
      if (!handle) return;
      state.dragIndex = Number(handle.dataset.dragIdx);
      dragBase = {
        x: Number(handle.dataset.chainX) || 0,
        y: Number(handle.dataset.chainY) || 0
      };
      stageEl?.classList.add("is-dragging");
      svg.setPointerCapture?.(e.pointerId);
      e.preventDefault();
    });

    svg.addEventListener("pointermove", (e) => {
      if (state.dragIndex === null) return;
      const pt = getSvgPoint(svg, e.clientX, e.clientY, 560, 380);
      const wx = (pt.x - state.ox) / state.scalePxPerN - dragBase.x;
      const wy = (state.oy - pt.y) / state.scalePxPerN - dragBase.y;
      const f = Math.min(100, Math.max(0, Math.round(Math.hypot(wx, wy))));
      let deg = Math.round(((Math.atan2(wy, wx) * 180) / Math.PI + 360) % 360);
      if (deg === 360) deg = 0;
      state.forces[state.dragIndex].f = f;
      state.forces[state.dragIndex].deg = deg;
      updateRowBadges();
      renderVisual();
    });

    const endDrag = () => {
      if (state.dragIndex !== null) {
        state.dragIndex = null;
        stageEl?.classList.remove("is-dragging");
      }
    };
    svg.addEventListener("pointerup", endDrag);
    svg.addEventListener("pointercancel", endDrag);

    renderForceRows();
    renderVisual();
  }

  /* =========================================================
     LAB 03: NEWTON'S LAWS MOTION SIMULATOR
     ========================================================= */
  function initNewtonLab() {
    const canvas = byId("newtonCanvas");
    const chartCanvas = byId("newtonChartCanvas");
    if (!canvas || !chartCanvas) return;

    const modeTabs = byId("newtonModeTabs");
    const presetsEl = byId("newtonPresets");
    const playBtn = byId("newtonPlayBtn");
    const resetBtn = byId("newtonResetBtn");
    const speedBtn = byId("newtonSpeedBtn");
    const ctrlSingle = byId("newtonControlsSingle");
    const ctrlCompare = byId("newtonControlsCompare");

    const fIn = byId("netForce");
    const mIn = byId("mass");
    const v0In = byId("newtonV0");
    const muIn = byId("newtonMu");
    const faIn = byId("newtonFa");
    const maIn = byId("newtonMa");
    const fbIn = byId("newtonFb");
    const mbIn = byId("newtonMb");

    const chkVectors = byId("newtonShowVectors");
    const chkStrobe = byId("newtonShowStrobe");
    const graphSelect = byId("newtonGraphSelect");
    const metricsEl = byId("newtonMetrics");
    const outputEl = byId("newtonOutput");

    const state = {
      mode: "single",
      playing: false,
      speedMult: 1,
      graphType: "vt",
      cart: { x: 0, v: 0, a: 0, t: 0, fApplied: 48, fFriction: 0, fNet: 48, wheelAngle: 0 },
      cartA: { x: 0, v: 0, a: 0, t: 0, fApplied: 40, fFriction: 0, fNet: 40, wheelAngle: 0 },
      cartB: { x: 0, v: 0, a: 0, t: 0, fApplied: 40, fFriction: 0, fNet: 40, wheelAngle: 0 },
      strobes: [],
      nextStrobeT: 0.5,
      history: []
    };

    function getSingleParams() {
      return {
        fApplied: Number(fIn.value),
        mass: Number(mIn.value),
        v0: Number(v0In.value),
        mu: Number(muIn.value)
      };
    }

    function getCompareParams() {
      return {
        fa: Number(faIn.value),
        ma: Number(maIn.value),
        fb: Number(fbIn.value),
        mb: Number(mbIn.value)
      };
    }

    function updateControlBadges() {
      const sp = getSingleParams();
      setValBadge("netForce", `${sp.fApplied >= 0 ? "+" : ""}${sp.fApplied} N`);
      setValBadge("mass", `${sp.mass} kg`);
      setValBadge("newtonV0", `${sp.v0.toFixed(1)} m/s`);
      setValBadge("newtonMu", sp.mu.toFixed(2));
      const cp = getCompareParams();
      setValBadge("newtonFa", `${cp.fa} N`);
      setValBadge("newtonMa", `${cp.ma} kg`);
      setValBadge("newtonFb", `${cp.fb} N`);
      setValBadge("newtonMb", `${cp.mb} kg`);
    }

    function renderPresets() {
      if (!presetsEl) return;
      if (state.mode === "single") {
        presetsEl.innerHTML = `
          <span class="sim-presets-label">สถานการณ์ตัวอย่าง:</span>
          <button type="button" class="sim-preset-btn" data-np="law1">กฎข้อ 1 (v คงตัว)</button>
          <button type="button" class="sim-preset-btn" data-np="law2">กฎข้อ 2 (เร่งจากนิ่ง)</button>
          <button type="button" class="sim-preset-btn" data-np="brake">เบรกจนถอยหลัง</button>
          <button type="button" class="sim-preset-btn" data-np="ex39">ตย. 3.9 ไถลหยุดด้วยแรงเสียดทาน</button>
        `;
      } else {
        presetsEl.innerHTML = `
          <span class="sim-presets-label">เปรียบเทียบ 2 คัน:</span>
          <button type="button" class="sim-preset-btn" data-np="diffMass">มวลต่าง 2 เท่า (F เท่ากัน)</button>
          <button type="button" class="sim-preset-btn" data-np="diffForce">แรงต่าง 2 เท่า (m เท่ากัน)</button>
          <button type="button" class="sim-preset-btn" data-np="sameAcc">ความเร่งเท่ากัน (อัตราส่วน F/m เท่ากัน)</button>
        `;
      }
    }

    function resetSimulation() {
      state.playing = false;
      updatePlayButton();
      const sp = getSingleParams();
      const cp = getCompareParams();

      state.cart = stepNewtonCart({ x: 0, v: sp.v0, t: 0, wheelAngle: 0 }, sp, 0);
      state.cartA = stepNewtonCart({ x: 0, v: 0, t: 0, wheelAngle: 0 }, { fApplied: cp.fa, mass: cp.ma, mu: 0 }, 0);
      state.cartB = stepNewtonCart({ x: 0, v: 0, t: 0, wheelAngle: 0 }, { fApplied: cp.fb, mass: cp.mb, mu: 0 }, 0);

      state.strobes = [{ x: 0, t: 0 }];
      state.nextStrobeT = 0.5;
      state.history = [{
        t: 0,
        x: state.cart.x, v: state.cart.v, a: state.cart.a,
        xA: state.cartA.x, vA: state.cartA.v, aA: state.cartA.a,
        xB: state.cartB.x, vB: state.cartB.v, aB: state.cartB.a
      }];
      renderVisuals();
    }

    function updatePlayButton() {
      if (!playBtn) return;
      playBtn.classList.toggle("is-playing", state.playing);
      playBtn.textContent = state.playing ? "⏸ หยุดชั่วคราว" : "▶ เริ่มจำลอง";
    }

    function drawCart(ctx, cx, groundY, massVal, wheelAngle, color, labelText) {
      const boxW = 66 + Math.min(34, massVal * 1.1);
      const boxH = 38 + Math.min(18, massVal * 0.55);
      const wheelR = 11;
      const bodyY = groundY - wheelR * 2 - boxH + 4;

      // Wheels with spokes
      [cx - boxW * 0.3, cx + boxW * 0.3].forEach((wx) => {
        const wy = groundY - wheelR;
        ctx.fillStyle = "#1e293b";
        ctx.beginPath();
        ctx.arc(wx, wy, wheelR, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#cbd5e1";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(wx - Math.cos(wheelAngle) * (wheelR - 3), wy - Math.sin(wheelAngle) * (wheelR - 3));
        ctx.lineTo(wx + Math.cos(wheelAngle) * (wheelR - 3), wy + Math.sin(wheelAngle) * (wheelR - 3));
        ctx.moveTo(wx - Math.cos(wheelAngle + Math.PI / 2) * (wheelR - 3), wy - Math.sin(wheelAngle + Math.PI / 2) * (wheelR - 3));
        ctx.lineTo(wx + Math.cos(wheelAngle + Math.PI / 2) * (wheelR - 3), wy + Math.sin(wheelAngle + Math.PI / 2) * (wheelR - 3));
        ctx.stroke();
      });

      // Body
      ctx.fillStyle = color;
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 2.5;
      drawRoundedRect(ctx, cx - boxW / 2, bodyY, boxW, boxH, 8);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#ffffff";
      ctx.font = "800 13px 'Noto Sans Thai', 'Segoe UI', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(labelText, cx, bodyY + boxH / 2);

      return { boxW, boxH, bodyY, centerY: bodyY + boxH / 2 };
    }

    function renderTrackCanvas() {
      const { ctx, w, h } = setupHiDPICanvas(canvas, 600, 250);
      const pxPerMeter = 18;
      const sp = getSingleParams();
      const cp = getCompareParams();

      // Background sky & ruler
      const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
      bgGrad.addColorStop(0, "#ffffff");
      bgGrad.addColorStop(1, "#eef6ff");
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      if (state.mode === "single") {
        // Refresh instant readout when paused
        if (!state.playing) {
          state.cart = stepNewtonCart(state.cart, sp, 0);
        }
        const worldToPx = (wx) => w * 0.45 + (wx - state.cart.x) * pxPerMeter;
        const groundY = h - 52;

        // Solid full-width laboratory roadbed
        ctx.fillStyle = sp.mu > 0 ? "#cbd5e1" : "#bfdbfe";
        ctx.fillRect(0, groundY, w, 12);
        ctx.fillStyle = "#e2ecf8";
        ctx.fillRect(0, groundY + 12, w, h - groundY - 12);
        ctx.strokeStyle = "#334155";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(0, groundY);
        ctx.lineTo(w, groundY);
        ctx.stroke();

        // Diagonal scrolling surface marks tied to cart displacement
        const surfOffset = (((state.cart.x * pxPerMeter) % 36) + 36) % 36;
        ctx.strokeStyle = sp.mu > 0 ? "#64748b" : "#93c5fd";
        ctx.lineWidth = 1.5;
        for (let sx = -36 + (36 - surfOffset); sx < w + 36; sx += 36) {
          ctx.beginPath();
          ctx.moveTo(sx, groundY + 2);
          ctx.lineTo(sx - 8, groundY + 11);
          ctx.stroke();
        }

        // Meter ruler ticks (skip labels too close to edges to prevent clipping)
        const leftM = Math.floor(state.cart.x - (w * 0.45) / pxPerMeter);
        const rightM = Math.ceil(state.cart.x + (w * 0.55) / pxPerMeter);
        ctx.strokeStyle = "#94a3b8";
        ctx.fillStyle = "#475569";
        ctx.font = "700 11px 'Noto Sans Thai', sans-serif";
        ctx.textAlign = "center";
        for (let mTick = leftM; mTick <= rightM; mTick++) {
          const tx = worldToPx(mTick);
          const major = mTick % 5 === 0;
          ctx.beginPath();
          ctx.moveTo(tx, groundY);
          ctx.lineTo(tx, groundY + (major ? 14 : 6));
          ctx.stroke();
          if (major && tx >= 22 && tx <= w - 22) {
            ctx.fillText(`${mTick} m`, tx, groundY + 28);
          }
        }

        // Strobe ghost dots every 0.5 s
        if (chkStrobe?.checked) {
          state.strobes.forEach((st, idx) => {
            const sx = worldToPx(st.x);
            if (sx < -20 || sx > w + 20) return;
            ctx.fillStyle = idx === state.strobes.length - 1 ? "rgba(37,99,235,0.65)" : "rgba(37,99,235,0.28)";
            ctx.beginPath();
            ctx.arc(sx, groundY - 6, 4.5, 0, Math.PI * 2);
            ctx.fill();
          });
        }

        const cartPx = worldToPx(state.cart.x);
        const geom = drawCart(ctx, cartPx, groundY, sp.mass, state.cart.wheelAngle, "#2563eb", `${sp.mass} kg`);

        // Vectors
        if (chkVectors?.checked) {
          if (Math.abs(state.cart.fApplied) > 0.2) {
            const fLen = Math.min(115, Math.max(24, Math.abs(state.cart.fApplied) * 1.1)) * Math.sign(state.cart.fApplied);
            const sx = cartPx + (fLen > 0 ? geom.boxW / 2 : -geom.boxW / 2);
            drawCanvasArrow(ctx, sx, geom.centerY, sx + fLen, geom.centerY, {
              color: "#2563eb",
              label: `F = ${state.cart.fApplied.toFixed(0)} N`,
              offsetY: -18,
              clampW: w,
              clampH: h
            });
          }
          if (Math.abs(state.cart.fFriction) > 0.2) {
            const frLen = Math.min(95, Math.max(22, Math.abs(state.cart.fFriction) * 1.1)) * Math.sign(state.cart.fFriction);
            drawCanvasArrow(ctx, cartPx, groundY - 4, cartPx + frLen, groundY - 4, {
              color: "#d97706",
              label: `f = ${Math.abs(state.cart.fFriction).toFixed(1)} N`,
              offsetY: 20,
              clampW: w,
              clampH: h
            });
          }
          if (Math.abs(state.cart.v) > 0.1) {
            const vLen = Math.min(100, Math.max(24, Math.abs(state.cart.v) * 6)) * Math.sign(state.cart.v);
            drawCanvasArrow(ctx, cartPx, geom.bodyY - 26, cartPx + vLen, geom.bodyY - 26, {
              color: "#059669",
              label: `v = ${state.cart.v.toFixed(1)} m/s`,
              offsetY: -16,
              clampW: w,
              clampH: h
            });
          }
          if (Math.abs(state.cart.a) > 0.05) {
            const aLen = Math.min(90, Math.max(22, Math.abs(state.cart.a) * 10)) * Math.sign(state.cart.a);
            drawCanvasArrow(ctx, cartPx, geom.bodyY - 58, cartPx + aLen, geom.bodyY - 58, {
              color: "#dc2626",
              label: `a = ${state.cart.a.toFixed(2)} m/s²`,
              offsetY: -16,
              clampW: w,
              clampH: h
            });
          }
        }
      } else {
        // Compare mode: 2 lanes
        if (!state.playing) {
          state.cartA = stepNewtonCart(state.cartA, { fApplied: cp.fa, mass: cp.ma, mu: 0 }, 0);
          state.cartB = stepNewtonCart(state.cartB, { fApplied: cp.fb, mass: cp.mb, mu: 0 }, 0);
        }
        const leadX = Math.max(state.cartA.x, state.cartB.x, 4);
        const worldSpan = Math.max(26, leadX + 6);
        const scale = (w - 110) / worldSpan;
        const x0Px = 64;
        const toPx = (wx) => x0Px + wx * scale;

        const yA = 104;
        const yB = 204;

        // Tick marks
        const tickStep = worldSpan > 80 ? 20 : worldSpan > 35 ? 10 : 5;
        ctx.strokeStyle = "#cbd5e1";
        ctx.fillStyle = "#64748b";
        ctx.font = "700 11px 'Noto Sans Thai', sans-serif";
        ctx.textAlign = "center";
        for (let m = 0; m <= worldSpan; m += tickStep) {
          const tx = toPx(m);
          ctx.beginPath();
          ctx.moveTo(tx, 18);
          ctx.lineTo(tx, h - 22);
          ctx.stroke();
          if (tx >= 20 && tx <= w - 20) ctx.fillText(`${m} m`, tx, h - 7);
        }

        [
          { gy: yA, name: "เลน A", color: "#1d4ed8", deck: "#dbeafe" },
          { gy: yB, name: "เลน B", color: "#047857", deck: "#d1fae5" }
        ].forEach((lane) => {
          ctx.fillStyle = lane.deck;
          ctx.fillRect(0, lane.gy, w, 14);
          ctx.strokeStyle = "#334155";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(0, lane.gy);
          ctx.lineTo(w, lane.gy);
          ctx.stroke();
          ctx.fillStyle = lane.color;
          ctx.font = "800 11px 'Noto Sans Thai', sans-serif";
          ctx.textAlign = "left";
          ctx.fillText(lane.name, 10, lane.gy - 46);
        });

        const gA = drawCart(ctx, toPx(state.cartA.x), yA, cp.ma, state.cartA.wheelAngle, "#2563eb", `A: ${cp.ma} kg`);
        const gB = drawCart(ctx, toPx(state.cartB.x), yB, cp.mb, state.cartB.wheelAngle, "#059669", `B: ${cp.mb} kg`);
        if (chkVectors?.checked) {
          if (cp.fa > 0) {
            drawCanvasArrow(ctx, toPx(state.cartA.x) + gA.boxW / 2, gA.centerY, toPx(state.cartA.x) + gA.boxW / 2 + Math.min(75, cp.fa * 0.75), gA.centerY, {
              color: "#2563eb",
              label: `F=${cp.fa} N`,
              offsetY: -18,
              clampW: w,
              clampH: h
            });
          }
          if (cp.fb > 0) {
            drawCanvasArrow(ctx, toPx(state.cartB.x) + gB.boxW / 2, gB.centerY, toPx(state.cartB.x) + gB.boxW / 2 + Math.min(75, cp.fb * 0.75), gB.centerY, {
              color: "#059669",
              label: `F=${cp.fb} N`,
              offsetY: -18,
              clampW: w,
              clampH: h
            });
          }
        }
      }
    }

    function renderChart() {
      const { ctx, w, h } = setupHiDPICanvas(chartCanvas, 600, 175);
      const padL = 52;
      const padR = 20;
      const padT = 18;
      const padB = 28;
      const plotW = w - padL - padR;
      const plotH = h - padT - padB;

      const hist = state.history;
      const maxT = Math.max(6, hist.length ? hist[hist.length - 1].t * 1.15 : 6);
      const kind = state.graphType;

      let vals = [0];
      if (state.mode === "single") {
        vals = hist.map((p) => (kind === "vt" ? p.v : kind === "xt" ? p.x : p.a));
      } else {
        hist.forEach((p) => {
          vals.push(kind === "vt" ? p.vA : kind === "xt" ? p.xA : p.aA);
          vals.push(kind === "vt" ? p.vB : kind === "xt" ? p.xB : p.aB);
        });
      }
      let minV = Math.min(0, ...vals);
      let maxV = Math.max(0, ...vals);
      if (maxV - minV < 2) {
        maxV += 2;
        minV -= minV < 0 ? 1 : 0;
      }
      const padV = (maxV - minV) * 0.15;
      minV -= minV < 0 ? padV : 0;
      maxV += padV;

      const xPx = (t) => padL + (t / maxT) * plotW;
      const yPx = (val) => padT + ((maxV - val) / (maxV - minV)) * plotH;

      // Grid
      ctx.strokeStyle = "#e8effa";
      ctx.lineWidth = 1;
      for (let i = 0; i <= 4; i++) {
        const y = padT + (plotH * i) / 4;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();
        const labelVal = maxV - ((maxV - minV) * i) / 4;
        ctx.fillStyle = "#64748b";
        ctx.font = "700 11px 'Noto Sans Thai', sans-serif";
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        ctx.fillText(labelVal.toFixed(1), padL - 8, y);
      }

      // Zero line
      const y0 = yPx(0);
      ctx.strokeStyle = "#94a3b8";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(padL, y0);
      ctx.lineTo(padL + plotW, y0);
      ctx.stroke();

      // Axes
      ctx.strokeStyle = "#334155";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(padL, padT);
      ctx.lineTo(padL, padT + plotH);
      ctx.lineTo(padL + plotW, padT + plotH);
      ctx.stroke();

      const unit = kind === "vt" ? "v (m/s)" : kind === "xt" ? "x (m)" : "a (m/s²)";
      ctx.fillStyle = "#334155";
      ctx.font = "700 11px 'Noto Sans Thai', sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(unit, padL + 6, padT + 8);
      ctx.textAlign = "right";
      ctx.fillText(`t (s)`, padL + plotW, padT + plotH + 16);

      function plotSeries(getter, color) {
        if (!hist.length) return;
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        hist.forEach((p, idx) => {
          const px = xPx(p.t);
          const py = yPx(getter(p));
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.stroke();
        const last = hist[hist.length - 1];
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(xPx(last.t), yPx(getter(last)), 4.5, 0, Math.PI * 2);
        ctx.fill();
      }

      if (state.mode === "single") {
        plotSeries((p) => (kind === "vt" ? p.v : kind === "xt" ? p.x : p.a), "#2563eb");
      } else {
        plotSeries((p) => (kind === "vt" ? p.vA : kind === "xt" ? p.xA : p.aA), "#2563eb");
        plotSeries((p) => (kind === "vt" ? p.vB : kind === "xt" ? p.xB : p.aB), "#059669");
      }
    }

    function renderReadout() {
      if (state.mode === "single") {
        const sp = getSingleParams();
        const c = state.cart;
        metricsEl.innerHTML = [
          metricCard("แรงลัพธ์ ∑F", `${c.fNet >= 0 ? "+" : ""}${c.fNet.toFixed(1)} N`, "blue"),
          metricCard("ความเร่ง a", `${c.a >= 0 ? "+" : ""}${c.a.toFixed(2)} m/s²`, "red"),
          metricCard("ความเร็ว v", `${c.v.toFixed(2)} m/s`, "green"),
          metricCard("ตำแหน่ง x / เวลา t", `${c.x.toFixed(1)} m (${c.t.toFixed(1)} s)`, "slate")
        ].join("");

        outputEl.innerHTML = `
          <div class="eq-line"><span class="eq-var">กฎข้อที่ 2:</span>
            a = <span class="eq-frac"><span>∑F</span><span>m</span></span> =
            <span class="eq-frac"><span>${c.fNet.toFixed(1)}</span><span>${sp.mass}</span></span> =
            <strong>${c.a.toFixed(2)} m/s²</strong>
          </div>
          <div class="eq-line"><span class="eq-var">รายละเอียดแรง:</span>
            แรงภายนอก = ${sp.fApplied} N, แรงเสียดทาน = ${c.fFriction.toFixed(1)} N
            ${Math.abs(c.fNet) < 0.01 ? " — <strong>∑F = 0 (กฎข้อที่ 1: รักษาสภาพการเคลื่อนที่เดิม)</strong>" : ""}
          </div>
        `;
      } else {
        const cp = getCompareParams();
        const aA = state.cartA.a;
        const aB = state.cartB.a;
        const ratio = aB > 1e-6 ? `${(aA / aB).toFixed(2)}×` : "—";
        metricsEl.innerHTML = [
          metricCard("ความเร่งรถ A (น้ำเงิน)", `${aA.toFixed(2)} m/s²`, "blue", `x = ${state.cartA.x.toFixed(1)} m`),
          metricCard("ความเร่งรถ B (เขียว)", `${aB.toFixed(2)} m/s²`, "green", `x = ${state.cartB.x.toFixed(1)} m`),
          metricCard("อัตราส่วน a<sub>A</sub> / a<sub>B</sub>", ratio, "purple"),
          metricCard("เวลา t", `${state.cartA.t.toFixed(1)} s`, "slate")
        ].join("");

        outputEl.innerHTML = `
          <div class="eq-line"><span class="eq-var">รถ A:</span> a<sub>A</sub> = ${cp.fa} / ${cp.ma} = <strong>${aA.toFixed(2)} m/s²</strong>
            &nbsp;|&nbsp; <span class="eq-var">รถ B:</span> a<sub>B</sub> = ${cp.fb} / ${cp.mb} = <strong>${aB.toFixed(2)} m/s²</strong></div>
        `;
      }
    }

    function renderVisuals() {
      renderTrackCanvas();
      renderChart();
      renderReadout();
    }

    AnimationHub.register((dt) => {
      if (!state.playing) return false;
      const stepDt = dt * state.speedMult;
      const sp = getSingleParams();
      const cp = getCompareParams();

      if (state.mode === "single") {
        state.cart = stepNewtonCart(state.cart, sp, stepDt);
        if (state.cart.t >= state.nextStrobeT) {
          state.strobes.push({ x: state.cart.x, t: state.cart.t });
          if (state.strobes.length > 60) state.strobes.shift();
          state.nextStrobeT += 0.5;
        }
      } else {
        state.cartA = stepNewtonCart(state.cartA, { fApplied: cp.fa, mass: cp.ma, mu: 0 }, stepDt);
        state.cartB = stepNewtonCart(state.cartB, { fApplied: cp.fb, mass: cp.mb, mu: 0 }, stepDt);
      }

      const tNow = state.mode === "single" ? state.cart.t : state.cartA.t;
      const lastH = state.history[state.history.length - 1];
      if (!lastH || tNow - lastH.t >= 0.04) {
        state.history.push({
          t: tNow,
          x: state.cart.x, v: state.cart.v, a: state.cart.a,
          xA: state.cartA.x, vA: state.cartA.v, aA: state.cartA.a,
          xB: state.cartB.x, vB: state.cartB.v, aB: state.cartB.a
        });
        if (state.history.length > 1500) state.history.shift();
      }
      renderVisuals();
      return true;
    });

    modeTabs?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-mode]");
      if (!btn) return;
      state.mode = btn.dataset.mode;
      modeTabs.querySelectorAll(".sim-tab").forEach((t) => t.classList.toggle("active", t === btn));
      ctrlSingle.hidden = state.mode !== "single";
      ctrlCompare.hidden = state.mode !== "compare";
      renderPresets();
      resetSimulation();
    });

    presetsEl?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-np]");
      if (!btn) return;
      const p = btn.dataset.np;
      if (p === "law1") { fIn.value = 0; mIn.value = 8; v0In.value = 8; muIn.value = 0; }
      else if (p === "law2") { fIn.value = 48; mIn.value = 8; v0In.value = 0; muIn.value = 0; }
      else if (p === "brake") { fIn.value = -30; mIn.value = 6; v0In.value = 12; muIn.value = 0; }
      else if (p === "ex39") { fIn.value = 0; mIn.value = 2; v0In.value = 4; muIn.value = 0.20; }
      else if (p === "diffMass") { faIn.value = 40; maIn.value = 5; fbIn.value = 40; mbIn.value = 10; }
      else if (p === "diffForce") { faIn.value = 64; maIn.value = 8; fbIn.value = 32; mbIn.value = 8; }
      else if (p === "sameAcc") { faIn.value = 20; maIn.value = 4; fbIn.value = 50; mbIn.value = 10; }
      updateControlBadges();
      resetSimulation();
      state.playing = true;
      updatePlayButton();
      AnimationHub.kick();
    });

    [fIn, mIn, v0In, muIn, faIn, maIn, fbIn, mbIn].forEach((input) => {
      input?.addEventListener("input", () => {
        updateControlBadges();
        if (input === v0In && !state.playing && state.cart.t === 0) {
          state.cart.v = Number(v0In.value);
          state.history[0].v = state.cart.v;
        }
        renderVisuals();
      });
    });

    playBtn?.addEventListener("click", () => {
      state.playing = !state.playing;
      updatePlayButton();
      if (state.playing) AnimationHub.kick();
    });

    resetBtn?.addEventListener("click", resetSimulation);

    speedBtn?.addEventListener("click", () => {
      state.speedMult = state.speedMult === 1 ? 0.5 : 1;
      speedBtn.textContent = `ความเร็ว ${state.speedMult === 1 ? "1×" : "0.5×"}`;
    });

    chkVectors?.addEventListener("change", renderVisuals);
    chkStrobe?.addEventListener("change", renderVisuals);
    graphSelect?.addEventListener("change", () => {
      state.graphType = graphSelect.value;
      renderChart();
    });

    renderPresets();
    updateControlBadges();
    resetSimulation();
    return { refresh: renderVisuals };
  }

  /* =========================================================
     LAB 04: STATIC & KINETIC FRICTION LAB
     ========================================================= */
  function initFrictionLab() {
    const canvas = byId("frictionCanvas");
    const graphCanvas = byId("frictionGraphCanvas");
    if (!canvas || !graphCanvas) return;

    const modeTabs = byId("frModeTabs");
    const presetsEl = byId("frPresets");
    const playBtn = byId("frPlayBtn");
    const resetBtn = byId("frResetBtn");
    const autoRampBtn = byId("frAutoRampBtn");

    const massIn = byId("frMass");
    const muSIn = byId("muS");
    const muKIn = byId("muK");
    const pullIn = byId("pullForce");
    const pullAngleIn = byId("frPullAngle");
    const slopeAngleIn = byId("frSlopeAngle");
    const pullAngleRow = byId("frPullAngleRow");
    const slopeAngleRow = byId("frSlopeAngleRow");
    const pullForceLabel = byId("pullForceLabel");
    const statusPill = byId("frictionStatusPill");
    const metricsEl = byId("frictionMetrics");
    const outputEl = byId("frictionOutput");

    const state = {
      mode: "flat",
      playing: false,
      autoRamp: false,
      block: { x: 0, v: 0, t: 0 }
    };

    function enforceMuOrder(changed) {
      let s = Number(muSIn.value);
      let k = Number(muKIn.value);
      if (changed === "muS" && s < k) {
        k = s;
        muKIn.value = k.toFixed(2);
      } else if (changed === "muK" && k > s) {
        s = k;
        muSIn.value = s.toFixed(2);
      }
    }

    function getParams() {
      return {
        mode: state.mode,
        mass: Number(massIn.value),
        muS: Number(muSIn.value),
        muK: Number(muKIn.value),
        pull: Number(pullIn.value),
        pullAngle: Number(pullAngleIn.value),
        slopeAngle: Number(slopeAngleIn.value),
        v: state.block.v
      };
    }

    function updateBadges() {
      const p = getParams();
      setValBadge("frMass", `${p.mass} kg`);
      setValBadge("muS", p.muS.toFixed(2));
      setValBadge("muK", p.muK.toFixed(2));
      setValBadge("pullForce", `${p.pull.toFixed(1)} N`);
      setValBadge("frPullAngle", `${p.pullAngle}°`);
      setValBadge("frSlopeAngle", `${p.slopeAngle}°`);
      if (pullForceLabel) {
        pullForceLabel.textContent = state.mode === "flat" ? "แรงดึง F" : "แรงดึงรั้งขึ้นตามพื้นเอียง F_up (0 = ปล่อยอิสระ)";
      }
    }

    function updateStatusUI(snap) {
      if (!statusPill) return;
      statusPill.className = "sim-status-pill";
      if (snap.lifted) {
        statusPill.classList.add("status-alert");
        statusPill.textContent = "ลอยพ้นพื้น (N = 0)";
      } else if (snap.regime === "kinetic") {
        statusPill.classList.add("status-moving");
        statusPill.textContent = "กำลังไถล — ใช้แรงเสียดทานจลน์ fₖ";
      } else if (snap.regime === "threshold") {
        statusPill.classList.add("status-threshold");
        statusPill.textContent = "จวนเจียนจะเริ่มเคลื่อนที่ (fₛ ≈ fₛ,max)";
      } else {
        statusPill.classList.add("status-rest");
        statusPill.textContent = "หยุดนิ่ง — แรงเสียดทานสถิต fₛ ปรับตามแรงขับ";
      }
    }

    function renderSceneCanvas(snap) {
      const { ctx, w, h } = setupHiDPICanvas(canvas, 600, 270);
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, "#ffffff");
      bg.addColorStop(1, "#f0f7ff");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      const vecScale = 1.15;
      const lenPx = (val) => Math.min(110, Math.max(22, Math.abs(val) * vecScale));

      if (state.mode === "flat") {
        const groundY = h - 66;
        // Full-width solid ground slab with dynamic roughness shading
        const rC = Math.round(218 - snap.muS * 68);
        const gC = Math.round(229 - snap.muS * 66);
        const bC = Math.round(244 - snap.muS * 54);
        ctx.fillStyle = `rgb(${rC}, ${gC}, ${bC})`;
        ctx.fillRect(0, groundY, w, 18);
        ctx.fillStyle = "#e5eef8";
        ctx.fillRect(0, groundY + 18, w, h - groundY - 18);
        ctx.strokeStyle = "#334155";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(0, groundY);
        ctx.lineTo(w, groundY);
        ctx.stroke();

        // Full-width scrolling surface marks
        const offsetPx = ((state.block.x * 28) % 36 + 36) % 36;
        ctx.strokeStyle = "#64748b";
        ctx.lineWidth = 1.6;
        for (let tx = -36 + (36 - offsetPx); tx < w + 36; tx += 36) {
          ctx.beginPath();
          ctx.moveTo(tx, groundY + 2);
          ctx.lineTo(tx - 9, groundY + 16);
          ctx.stroke();
        }

        const liftPx = snap.lifted ? 24 : 0;
        const cx = Math.round(w * 0.44);
        const boxW = 96;
        const boxH = 66;
        const bx = cx - boxW / 2;
        const by = groundY - boxH - liftPx;

        // Crate
        const crateGrad = ctx.createLinearGradient(bx, by, bx, by + boxH);
        crateGrad.addColorStop(0, "#fbbf24");
        crateGrad.addColorStop(1, "#d97706");
        ctx.fillStyle = crateGrad;
        ctx.strokeStyle = "#78350f";
        ctx.lineWidth = 2.5;
        drawRoundedRect(ctx, bx, by, boxW, boxH, 8);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = "#ffffff";
        ctx.font = "800 15px 'Noto Sans Thai', sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(`${snap.mass} kg`, cx, by + boxH / 2);

        // Pull vector from right face
        const pullRad = (Number(pullAngleIn.value) * Math.PI) / 180;
        const attachX = cx + boxW / 2;
        const attachY = by + boxH / 2;
        if (Number(pullIn.value) > 0.2) {
          const pLen = lenPx(Number(pullIn.value));
          const tipX = attachX + pLen * Math.cos(pullRad);
          const tipY = attachY - pLen * Math.sin(pullRad);
          drawCanvasArrow(ctx, attachX, attachY, tipX, tipY, {
            color: "#2563eb",
            width: 4,
            label: `F = ${Number(pullIn.value).toFixed(1)} N`,
            lx: tipX + 44,
            ly: tipY - 12,
            clampW: w,
            clampH: h
          });
        }

        // Normal & Weight (keep arrows bounded inside canvas)
        const wLen = Math.min(54, lenPx(snap.weight) * 0.72);
        drawCanvasArrow(ctx, cx, by + boxH, cx, by + boxH + wLen, {
          color: "#dc2626",
          width: 3.5,
          label: `W = ${snap.weight.toFixed(1)} N`,
          lx: cx + 56,
          ly: by + boxH + Math.min(34, wLen * 0.7),
          clampW: w,
          clampH: h
        });
        if (snap.normal > 0.5) {
          const nLen = Math.min(92, lenPx(snap.normal));
          drawCanvasArrow(ctx, cx, by, cx, by - nLen, {
            color: "#059669",
            width: 3.5,
            label: `N = ${snap.normal.toFixed(1)} N`,
            lx: cx - 58,
            ly: by - Math.max(28, nLen * 0.6),
            clampW: w,
            clampH: h
          });
        }

        // Friction arrow starting cleanly from crate bottom edge
        if (Math.abs(snap.fActual) > 0.2) {
          const dir = Math.sign(snap.fActual);
          const fLen = lenPx(snap.fActual);
          const fSym = snap.regime === "kinetic" ? "fₖ" : "fₛ";
          const startFX = dir < 0 ? bx : bx + boxW;
          drawCanvasArrow(ctx, startFX, groundY - 4, startFX + dir * fLen, groundY - 4, {
            color: "#b45309",
            width: 4,
            label: `${fSym} = ${Math.abs(snap.fActual).toFixed(1)} N`,
            lx: startFX + dir * (fLen / 2 + 16),
            ly: groundY - 26,
            clampW: w,
            clampH: h
          });
        }
      } else {
        // Incline mode
        const deg = Number(slopeAngleIn.value);
        const rad = (deg * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        const baseY = h - 26;

        // Solid full-width floor beneath wedge
        ctx.fillStyle = "#e5eef8";
        ctx.fillRect(0, baseY, w, h - baseY);
        ctx.strokeStyle = "#475569";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, baseY);
        ctx.lineTo(w, baseY);
        ctx.stroke();

        const maxRise = baseY - 68;
        const maxRun = w - 130;
        const rampLen = Math.min(340, sin > 0.05 ? maxRise / sin : 340, cos > 0.05 ? maxRun / cos : 340);
        const x0 = Math.max(46, Math.round((w - rampLen * cos) / 2));
        const topX = x0 + rampLen * cos;
        const topY = baseY - rampLen * sin;

        // Ramp triangle
        ctx.fillStyle = "#dbeafe";
        ctx.strokeStyle = "#334155";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(x0, baseY);
        ctx.lineTo(topX, topY);
        ctx.lineTo(topX, baseY);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = "#1e293b";
        ctx.font = "800 12.5px 'Noto Sans Thai', sans-serif";
        ctx.textAlign = "left";
        ctx.fillText(`θ = ${deg}° (มุมวิกฤต ≈ ${snap.criticalAngleDeg.toFixed(1)}°)`, 16, h - 8);

        // Crate position along ramp (proportional to rampLen)
        const travelSpan = Math.max(60, rampLen * 0.56);
        const sOffset = (((state.block.x * 34 + travelSpan * 0.45) % travelSpan) + travelSpan) % travelSpan;
        const sPx = Math.min(rampLen - 42, rampLen * 0.22 + sOffset);
        const rx = topX - sPx * cos;
        const ry = topY + sPx * sin;

        const boxW = 66;
        const boxH = 44;
        ctx.save();
        ctx.translate(rx, ry);
        ctx.rotate(-rad);
        ctx.fillStyle = "#f59e0b";
        ctx.strokeStyle = "#78350f";
        ctx.lineWidth = 2.5;
        drawRoundedRect(ctx, -boxW / 2, -boxH, boxW, boxH, 7);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#ffffff";
        ctx.font = "800 14px 'Noto Sans Thai', sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(`${snap.mass} kg`, 0, -boxH / 2);
        ctx.restore();

        // Global coordinates of crate center & top
        const boxCx = rx - (boxH / 2) * sin;
        const boxCy = ry - (boxH / 2) * cos;
        const topMidX = rx - boxH * sin;
        const topMidY = ry - boxH * cos;

        // W straight down
        const wLen = Math.min(68, lenPx(snap.weight) * 0.8);
        drawCanvasArrow(ctx, boxCx, boxCy, boxCx, boxCy + wLen, {
          color: "#dc2626",
          width: 3.5,
          label: `W = ${snap.weight.toFixed(1)} N`,
          lx: boxCx + 52,
          ly: boxCy + wLen - 8,
          clampW: w,
          clampH: h
        });
        // N perpendicular to incline
        const nL = Math.min(78, lenPx(snap.normal));
        drawCanvasArrow(ctx, topMidX, topMidY, topMidX - nL * sin, topMidY - nL * cos, {
          color: "#059669",
          width: 3.5,
          label: `N = ${snap.normal.toFixed(1)} N`,
          lx: topMidX - nL * sin - 46,
          ly: topMidY - nL * cos,
          clampW: w,
          clampH: h
        });
        // Friction along ramp
        if (Math.abs(snap.fActual) > 0.2) {
          const upSign = snap.fActual < 0 ? 1 : -1;
          const fL = Math.min(78, lenPx(snap.fActual));
          const fSym = snap.regime === "kinetic" ? "fₖ" : "fₛ";
          drawCanvasArrow(ctx, rx, ry, rx + upSign * fL * cos, ry - upSign * fL * sin, {
            color: "#b45309",
            width: 4,
            label: `${fSym} = ${Math.abs(snap.fActual).toFixed(1)} N`,
            lx: rx + upSign * (fL * cos + 42),
            ly: ry - upSign * fL * sin - 16,
            clampW: w,
            clampH: h
          });
        }
        // Optional upslope pull
        if (Number(pullIn.value) > 0.2) {
          const pL = Math.min(82, lenPx(Number(pullIn.value)));
          drawCanvasArrow(ctx, boxCx, boxCy, boxCx + pL * cos, boxCy - pL * sin, {
            color: "#2563eb",
            width: 3.5,
            label: `F_up = ${Number(pullIn.value).toFixed(0)} N`,
            lx: boxCx + pL * cos + 44,
            ly: boxCy - pL * sin - 14,
            clampW: w,
            clampH: h
          });
        }
      }

      // Live velocity badge on canvas
      ctx.fillStyle = "rgba(255,255,255,0.92)";
      drawRoundedRect(ctx, 14, 12, 175, 32, 8);
      ctx.fill();
      ctx.strokeStyle = "#cfe2fb";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = "#1e3a8a";
      ctx.font = "800 13px 'Noto Sans Thai', sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(`v = ${state.block.v.toFixed(2)} m/s   t = ${state.block.t.toFixed(1)} s`, 24, 28);
    }

    function renderGraphCanvas(snap) {
      const { ctx, w, h } = setupHiDPICanvas(graphCanvas, 600, 190);
      const padL = 76;
      const padR = 24;
      const padT = 20;
      const padB = 30;
      const plotW = w - padL - padR;
      const plotH = h - padT - padB;

      const fDriveAbs = Math.abs(snap.fDrive);
      const maxX = Math.max(snap.fsMax * 1.45, fDriveAbs * 1.15, 25);
      const maxY = Math.max(snap.fsMax * 1.25, 20);

      const xPx = (val) => padL + (val / maxX) * plotW;
      const yPx = (val) => padT + plotH - (val / maxY) * plotH;

      // Shaded static vs kinetic zones
      const breakX = Math.min(padL + plotW, Math.max(padL, xPx(snap.fsMax)));
      ctx.fillStyle = "rgba(37, 99, 235, 0.05)";
      ctx.fillRect(padL, padT, Math.max(0, breakX - padL), plotH);
      ctx.fillStyle = "rgba(5, 150, 105, 0.05)";
      ctx.fillRect(breakX, padT, Math.max(0, padL + plotW - breakX), plotH);

      // Faint horizontal reference lines
      ctx.strokeStyle = "#e8effa";
      ctx.lineWidth = 1;
      [snap.fsMax, snap.fk].forEach((val) => {
        const ry = yPx(val);
        ctx.beginPath();
        ctx.moveTo(padL, ry);
        ctx.lineTo(padL + plotW, ry);
        ctx.stroke();
      });

      // Axes
      ctx.strokeStyle = "#334155";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(padL, padT);
      ctx.lineTo(padL, padT + plotH);
      ctx.lineTo(padL + plotW, padT + plotH);
      ctx.stroke();

      // Textbook piecewise curve clipped cleanly inside plot box
      ctx.save();
      ctx.beginPath();
      ctx.rect(padL, padT, plotW, plotH);
      ctx.clip();

      ctx.strokeStyle = "#2563eb";
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(xPx(0), yPx(0));
      ctx.lineTo(xPx(snap.fsMax), yPx(snap.fsMax));
      ctx.stroke();

      ctx.strokeStyle = "#cbd5e1";
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(xPx(snap.fsMax), yPx(snap.fsMax));
      ctx.lineTo(xPx(snap.fsMax), yPx(snap.fk));
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = "#059669";
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(xPx(0), yPx(snap.fk));
      ctx.setLineDash([5, 5]);
      ctx.lineTo(xPx(snap.fsMax), yPx(snap.fk));
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(xPx(snap.fsMax), yPx(snap.fk));
      ctx.lineTo(xPx(maxX), yPx(snap.fk));
      ctx.stroke();

      ctx.restore();

      // Labels
      ctx.fillStyle = "#1d4ed8";
      ctx.font = "700 11px 'Noto Sans Thai', sans-serif";
      ctx.textAlign = "right";
      ctx.fillText(`fₛ,max=${snap.fsMax.toFixed(1)}`, padL - 6, yPx(snap.fsMax) + 3);
      ctx.fillStyle = "#047857";
      ctx.fillText(`fₖ=${snap.fk.toFixed(1)}`, padL - 6, yPx(snap.fk) + 3);

      ctx.fillStyle = "#334155";
      ctx.textAlign = "left";
      ctx.fillText("f (N)", padL + 6, padT + 6);
      ctx.textAlign = "right";
      ctx.fillText("แรงขับ |F_drive| (N)", padL + plotW, padT + plotH + 20);

      // Current operating dot (shows hysteresis!)
      const curX = Math.min(padL + plotW, Math.max(padL, xPx(fDriveAbs)));
      const curY = Math.min(padT + plotH, Math.max(padT, yPx(Math.abs(snap.fActual))));
      ctx.fillStyle = snap.regime === "kinetic" ? "#059669" : "#dc2626";
      ctx.beginPath();
      ctx.arc(curX, curY, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    function renderAll() {
      const snap = computeFrictionSnapshot(getParams());
      updateStatusUI(snap);
      renderSceneCanvas(snap);
      renderGraphCanvas(snap);

      metricsEl.innerHTML = [
        metricCard("แรงแนวฉาก N", `${snap.normal.toFixed(1)} N`, "green"),
        metricCard("fₛ,max (จุดเริ่มไถล)", `${snap.fsMax.toFixed(1)} N`, "amber"),
        metricCard("แรงเสียดทานจริง f", `${Math.abs(snap.fActual).toFixed(1)} N`, snap.regime === "kinetic" ? "green" : "blue"),
        metricCard("ความเร่ง a", `${snap.a.toFixed(2)} m/s²`, "red")
      ].join("");

      const driveLabel = state.mode === "flat" ? `F cos φ = ${snap.fDrive.toFixed(1)} N` : `mg sin θ − F_up = ${snap.fDrive.toFixed(1)} N`;
      outputEl.innerHTML = `
        <div class="eq-line"><span class="eq-var">แนวขับเคลื่อน:</span> ${driveLabel}, f<sub>s,max</sub> = μ<sub>s</sub>N = ${snap.fsMax.toFixed(1)} N, f<sub>k</sub> = μ<sub>k</sub>N = ${snap.fk.toFixed(1)} N</div>
        <div class="eq-line"><span class="eq-var">สมการการเคลื่อนที่:</span> ∑F = ${snap.fNet.toFixed(1)} N ⇒ a = <strong>${snap.a.toFixed(2)} m/s²</strong>
          ${state.mode === "incline" ? ` | มุมวิกฤตเริ่มไถล (F<sub>up</sub>=0): <strong>${snap.criticalAngleDeg.toFixed(1)}°</strong>` : ""}</div>
      `;
    }

    function resetBlock() {
      state.playing = false;
      state.autoRamp = false;
      state.block = { x: 0, v: 0, t: 0 };
      if (playBtn) {
        playBtn.classList.remove("is-playing");
        playBtn.textContent = "▶ เริ่มจำลอง";
      }
      autoRampBtn?.classList.remove("active");
      renderAll();
    }

    AnimationHub.register((dt) => {
      if (!state.playing) return false;
      if (state.autoRamp) {
        if (state.mode === "flat") {
          const snapNow = computeFrictionSnapshot(getParams());
          const target = Math.min(160, Math.max(40, snapNow.fsMax * 1.45));
          const nextPull = Math.min(target, Number(pullIn.value) + dt * 16);
          pullIn.value = nextPull.toFixed(1);
          if (nextPull >= target - 0.1) {
            state.autoRamp = false;
            autoRampBtn?.classList.remove("active");
          }
        } else {
          const nextDeg = Math.min(55, Number(slopeAngleIn.value) + dt * 5);
          slopeAngleIn.value = nextDeg.toFixed(0);
          if (nextDeg >= 55) {
            state.autoRamp = false;
            autoRampBtn?.classList.remove("active");
          }
        }
        updateBadges();
      }

      state.block = stepFrictionBlock(state.block, getParams(), dt);
      renderAll();
      return true;
    });

    modeTabs?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-mode]");
      if (!btn) return;
      state.mode = btn.dataset.mode;
      modeTabs.querySelectorAll(".sim-tab").forEach((t) => t.classList.toggle("active", t === btn));
      pullAngleRow.hidden = state.mode !== "flat";
      slopeAngleRow.hidden = state.mode !== "incline";
      if (state.mode === "incline" && Number(pullIn.value) > 0 && state.block.t === 0) {
        pullIn.value = 0;
      }
      updateBadges();
      resetBlock();
    });

    presetsEl?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-preset]");
      if (!btn) return;
      const p = btn.dataset.preset;
      if (p === "ice") { state.mode = "flat"; massIn.value = 5; muSIn.value = 0.10; muKIn.value = 0.03; pullIn.value = 10; pullAngleIn.value = 0; }
      else if (p === "wood") { state.mode = "flat"; massIn.value = 5; muSIn.value = 0.50; muKIn.value = 0.30; pullIn.value = 20; pullAngleIn.value = 0; }
      else if (p === "steel") { state.mode = "flat"; massIn.value = 6; muSIn.value = 0.74; muKIn.value = 0.57; pullIn.value = 35; pullAngleIn.value = 0; }
      else if (p === "rubber") { state.mode = "flat"; massIn.value = 5; muSIn.value = 0.95; muKIn.value = 0.75; pullIn.value = 40; pullAngleIn.value = 0; }
      else if (p === "ex33") { state.mode = "flat"; massIn.value = 2; muSIn.value = 0.30; muKIn.value = 0.25; pullIn.value = 4; pullAngleIn.value = 0; }
      else if (p === "ex34") { state.mode = "incline"; massIn.value = 2; muSIn.value = 0.70; muKIn.value = 0.50; pullIn.value = 0; slopeAngleIn.value = 30; }

      modeTabs.querySelectorAll(".sim-tab").forEach((t) => t.classList.toggle("active", t.dataset.mode === state.mode));
      pullAngleRow.hidden = state.mode !== "flat";
      slopeAngleRow.hidden = state.mode !== "incline";
      updateBadges();
      resetBlock();
    });

    [massIn, muSIn, muKIn, pullIn, pullAngleIn, slopeAngleIn].forEach((input) => {
      input?.addEventListener("input", () => {
        if (input === muSIn) enforceMuOrder("muS");
        if (input === muKIn) enforceMuOrder("muK");
        updateBadges();
        renderAll();
      });
    });

    playBtn?.addEventListener("click", () => {
      state.playing = !state.playing;
      playBtn.classList.toggle("is-playing", state.playing);
      playBtn.textContent = state.playing ? "⏸ หยุดชั่วคราว" : "▶ เริ่มจำลอง";
      if (state.playing) AnimationHub.kick();
    });

    resetBtn?.addEventListener("click", resetBlock);

    autoRampBtn?.addEventListener("click", () => {
      resetBlock();
      pullIn.value = 0;
      if (state.mode === "incline") slopeAngleIn.value = 5;
      updateBadges();
      state.autoRamp = true;
      state.playing = true;
      autoRampBtn.classList.add("active");
      if (playBtn) {
        playBtn.classList.add("is-playing");
        playBtn.textContent = "⏸ หยุดชั่วคราว";
      }
      AnimationHub.kick();
    });

    updateBadges();
    renderAll();
    return { refresh: renderAll };
  }

  /* =========================================================
     LAB 05: UNIVERSAL GRAVITATION & FIELD LAB
     ========================================================= */
  function initGravityLab() {
    const svg = byId("gravityCanvas");
    const curveCanvas = byId("gravityCurveCanvas");
    if (!svg || !curveCanvas) return;

    const modeTabs = byId("gravModeTabs");
    const scaleTabs = byId("gravScaleTabs");
    const presetsEl = byId("gravPresets");
    const ctrlTwoBody = byId("gravControlsTwoBody");
    const ctrlField = byId("gravControlsField");
    const btnSetRef = byId("gravSetRefBtn");

    const m1In = byId("gM1");
    const m2In = byId("gM2");
    const rIn = byId("gR");
    const m1Lbl = byId("gM1Label");
    const m2Lbl = byId("gM2Label");
    const rLbl = byId("gRLabel");

    const planetSelect = byId("gravPlanetSelect");
    const objMassIn = byId("gravObjMass");
    const altRIn = byId("gravAltR");
    const altPresetsEl = byId("gravAltPresets");

    const gravHint = byId("gravStageHint");
    const curveTitle = byId("gravCurveTitle");
    const metricsEl = byId("gravityMetrics");
    const outputEl = byId("gravityOutput");
    const stageEl = byId("gravStage");

    const ASTRO_PAIRS = {
      "earth-moon": { name1: "โลก", m1: 5.972e24, name2: "ดวงจันทร์", m2: 7.348e22, r: 3.844e8, color1: "#3b82f6", color2: "#cbd5e1" },
      "sun-earth": { name1: "ดวงอาทิตย์", m1: 1.989e30, name2: "โลก", m2: 5.972e24, r: 1.496e11, color1: "#f59e0b", color2: "#3b82f6" },
      "earth-iss": { name1: "โลก", m1: 5.972e24, name2: "สถานี ISS", m2: 4.2e5, r: 6.779e6, color1: "#3b82f6", color2: "#a855f7" }
    };

    const state = {
      mode: "two-body",
      scale: "lab",
      astroKey: "earth-moon",
      ref: null, // { f, r, m1, m2 }
      dragBody: null,
      layout: { cx: 280, minGap: 140, maxGap: 420, rMin: 2, rMax: 20 }
    };

    function configureScaleSliders() {
      if (state.scale === "lab") {
        m1In.min = 10; m1In.max = 1000; m1In.step = 10; m1In.value = 500;
        m2In.min = 10; m2In.max = 1000; m2In.step = 10; m2In.value = 300;
        rIn.min = 2; rIn.max = 20; rIn.step = 0.5; rIn.value = 5;
        if (m1Lbl) m1Lbl.textContent = "มวล m₁ (kg)";
        if (m2Lbl) m2Lbl.textContent = "มวล m₂ (kg)";
        if (rLbl) rLbl.textContent = "ระยะห่างศูนย์กลางมวล r (m)";
      } else {
        m1In.min = 0.5; m1In.max = 3.0; m1In.step = 0.1; m1In.value = 1.0;
        m2In.min = 0.5; m2In.max = 3.0; m2In.step = 0.1; m2In.value = 1.0;
        rIn.min = 0.5; rIn.max = 3.0; rIn.step = 0.1; rIn.value = 1.0;
        const pair = ASTRO_PAIRS[state.astroKey];
        if (m1Lbl) m1Lbl.textContent = `ตัวคูณมวล ${pair.name1}`;
        if (m2Lbl) m2Lbl.textContent = `ตัวคูณมวล ${pair.name2}`;
        if (rLbl) rLbl.textContent = "ตัวคูณระยะห่าง r";
      }
      state.ref = null;
    }

    function getTwoBodyValues() {
      if (state.scale === "lab") {
        return {
          name1: "m₁",
          name2: "m₂",
          m1: Number(m1In.value),
          m2: Number(m2In.value),
          r: Number(rIn.value),
          m1Display: `${Number(m1In.value)} kg`,
          m2Display: `${Number(m2In.value)} kg`,
          rDisplay: `${Number(rIn.value).toFixed(1)} m`,
          color1: "#3b82f6",
          color2: "#10b981",
          ratio1: Number(m1In.value) / 1000,
          ratio2: Number(m2In.value) / 1000
        };
      }
      const pair = ASTRO_PAIRS[state.astroKey];
      const k1 = Number(m1In.value);
      const k2 = Number(m2In.value);
      const kr = Number(rIn.value);
      const m1 = pair.m1 * k1;
      const m2 = pair.m2 * k2;
      const r = pair.r * kr;
      return {
        name1: pair.name1,
        name2: pair.name2,
        m1,
        m2,
        r,
        m1Display: `${k1.toFixed(1)}× (${formatSciPlain(m1, 2)} kg)`,
        m2Display: `${k2.toFixed(1)}× (${formatSciPlain(m2, 2)} kg)`,
        rDisplay: `${kr.toFixed(1)}× (${formatSciPlain(r / 1000, 2)} km)`,
        color1: pair.color1,
        color2: pair.color2,
        ratio1: Math.min(1, k1 / 2.2),
        ratio2: Math.min(1, k2 / 2.2)
      };
    }

    function renderTwoBody() {
      const vals = getTwoBodyValues();
      setValBadge("gM1", vals.m1Display);
      setValBadge("gM2", vals.m2Display);
      setValBadge("gR", vals.rDisplay);

      const res = computeGravityTwoBody(vals.m1, vals.m2, vals.r);
      const rad1 = 18 + 20 * Math.cbrt(vals.ratio1);
      const rad2 = 18 + 20 * Math.cbrt(vals.ratio2);

      const rMin = Number(rIn.min);
      const rMax = Number(rIn.max);
      const rVal = Number(rIn.value);
      const fracR = Math.max(0, Math.min(1, (rVal - rMin) / (rMax - rMin || 1)));
      const minGap = rad1 + rad2 + 78;
      const maxGap = 430;
      const gap = minGap + fracR * (maxGap - minGap);
      state.layout = { cx: 280, minGap, maxGap, rMin, rMax };

      const x1 = 280 - gap / 2;
      const x2 = 280 + gap / 2;
      const cy = 136;

      // Monotonic arrow length strictly fitting inside inner clearance!
      const innerClearance = Math.max(40, gap - rad1 - rad2 - 14);
      const maxArrow = Math.min(110, innerClearance * 0.45);
      const logMin = state.scale === "lab" ? -9 : 15;
      const logMax = state.scale === "lab" ? -4 : 23;
      const logF = Math.log10(Math.max(1e-30, res.f));
      const normF = Math.max(0, Math.min(1, (logF - logMin) / (logMax - logMin)));
      const arrowLen = Math.max(18, Math.min(maxArrow, 18 + normF * (maxArrow - 18)));

      // Equal & opposite Newton's 3rd law arrows pointing INWARD toward each other
      const f12Start = x1 + rad1 + 4;
      const f12End = f12Start + arrowLen;
      const f21Start = x2 - rad2 - 4;
      const f21End = f21Start - arrowLen;

      svg.innerHTML = `
        <defs>
          <linearGradient id="spaceBg" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#0b152b"></stop>
            <stop offset="100%" stop-color="#14264a"></stop>
          </linearGradient>
          ${svgMarkerDef("mk-grav", "#fbbf24")}
        </defs>
        <rect x="0" y="0" width="560" height="300" fill="url(#spaceBg)"></rect>
        <circle cx="52" cy="42" r="1.4" fill="#ffffff" opacity="0.6"></circle>
        <circle cx="148" cy="28" r="1.2" fill="#ffffff" opacity="0.5"></circle>
        <circle cx="330" cy="36" r="1.5" fill="#ffffff" opacity="0.7"></circle>
        <circle cx="480" cy="54" r="1.3" fill="#ffffff" opacity="0.5"></circle>
        <circle cx="420" cy="240" r="1.2" fill="#ffffff" opacity="0.5"></circle>
        <circle cx="95" cy="220" r="1.4" fill="#ffffff" opacity="0.6"></circle>

        <!-- Center-to-center dimension line -->
        <line x1="${x1.toFixed(1)}" y1="${cy}" x2="${x1.toFixed(1)}" y2="246" stroke="#64748b" stroke-width="1.2" stroke-dasharray="4 4"></line>
        <line x1="${x2.toFixed(1)}" y1="${cy}" x2="${x2.toFixed(1)}" y2="246" stroke="#64748b" stroke-width="1.2" stroke-dasharray="4 4"></line>
        <line x1="${x1.toFixed(1)}" y1="246" x2="${x2.toFixed(1)}" y2="246" stroke="#93c5fd" stroke-width="2"></line>
        <rect x="200" y="254" width="160" height="24" rx="6" fill="rgba(15,23,42,0.75)" stroke="#3b82f6"></rect>
        <text x="280" y="270" text-anchor="middle" fill="#e0f2fe" font-size="13" font-weight="800">r = ${state.scale === "lab" ? `${vals.r.toFixed(1)} m` : `${formatSciPlain(vals.r, 2)} m`}</text>

        <!-- Mass spheres -->
        <circle cx="${x1.toFixed(1)}" cy="${cy}" r="${rad1.toFixed(1)}" fill="${vals.color1}" stroke="#ffffff" stroke-width="2.5" data-grav-drag="1" style="cursor:grab;"></circle>
        <text x="${x1.toFixed(1)}" y="${(cy - rad1 - 12).toFixed(1)}" text-anchor="middle" fill="#e2e8f0" font-size="13" font-weight="800">${vals.name1}</text>

        <circle cx="${x2.toFixed(1)}" cy="${cy}" r="${rad2.toFixed(1)}" fill="${vals.color2}" stroke="#ffffff" stroke-width="2.5" data-grav-drag="2" style="cursor:grab;"></circle>
        <text x="${x2.toFixed(1)}" y="${(cy - rad2 - 12).toFixed(1)}" text-anchor="middle" fill="#e2e8f0" font-size="13" font-weight="800">${vals.name2}</text>

        <!-- Equal and opposite attraction arrows -->
        <line x1="${f12Start.toFixed(1)}" y1="${cy - 10}" x2="${f12End.toFixed(1)}" y2="${cy - 10}" stroke="#fbbf24" stroke-width="3.5" marker-end="url(#mk-grav)"></line>
        <text x="${((f12Start + f12End) / 2).toFixed(1)}" y="${cy - 22}" text-anchor="middle" fill="#fde68a" font-size="12" font-weight="800">F₁₂</text>

        <line x1="${f21Start.toFixed(1)}" y1="${cy + 14}" x2="${f21End.toFixed(1)}" y2="${cy + 14}" stroke="#fbbf24" stroke-width="3.5" marker-end="url(#mk-grav)"></line>
        <text x="${((f21Start + f21End) / 2).toFixed(1)}" y="${cy + 34}" text-anchor="middle" fill="#fde68a" font-size="12" font-weight="800">F₂₁</text>
      `;

      // Reference ratio
      const refRatio = state.ref ? res.f / state.ref.f : null;
      metricsEl.innerHTML = [
        metricCard("แรงดึงดูด F₁₂ = F₂₁", `${formatSciHtml(res.f, 2)} N`, "amber"),
        metricCard("ความเร่งของ m₁ (a₁ = F/m₁)", `${formatSciHtml(res.a1, 2)} m/s²`, "blue"),
        metricCard("ความเร่งของ m₂ (a₂ = F/m₂)", `${formatSciHtml(res.a2, 2)} m/s²`, "green"),
        metricCard("เทียบค่าอ้างอิง F / F₀", refRatio !== null ? `${refRatio.toFixed(2)}×` : "ยังไม่ได้ตั้ง F₀", "purple")
      ].join("");

      outputEl.innerHTML = `
        <div class="eq-line"><span class="eq-var">กฎความโน้มถ่วงสากล:</span>
          F = G <span class="eq-frac"><span>m₁ m₂</span><span>r²</span></span> =
          <strong>${formatSciHtml(res.f, 3)} N</strong> (เท่ากันทั้งสองก้อนตามกฎข้อที่ 3)
        </div>
        <div class="eq-line"><span class="eq-var">ข้อสังเกต:</span>
          แรงมีขนาดเท่ากันเสมอ แต่ความเร่ง a = F/m ต่างกัน — มวลน้อยกว่าจะมีความเร่งมากกว่า
        </div>
      `;

      renderTwoBodyCurve(vals, res.f);
    }

    function renderTwoBodyCurve(vals, curF) {
      if (curveTitle) curveTitle.textContent = "กราฟความสัมพันธ์กฎกำลังสองผกผัน F(r) ∝ 1/r²";
      const { ctx, w, h } = setupHiDPICanvas(curveCanvas, 600, 175);
      const padL = 68;
      const padR = 24;
      const padT = 20;
      const padB = 30;
      const plotW = w - padL - padR;
      const plotH = h - padT - padB;

      const rMin = Number(rIn.min);
      const rMax = Number(rIn.max);
      const fAtMin = computeGravityTwoBody(vals.m1, vals.m2, state.scale === "lab" ? rMin : ASTRO_PAIRS[state.astroKey].r * rMin).f;
      const maxY = fAtMin * 1.08;

      const xPx = (rNorm) => padL + ((rNorm - rMin) / (rMax - rMin || 1)) * plotW;
      const yPx = (fVal) => padT + plotH - Math.min(1, fVal / (maxY || 1)) * plotH;

      // Gridlines & Y-ticks
      ctx.font = "700 10.5px 'Noto Sans Thai', sans-serif";
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      [0, 0.25, 0.5, 1.0].forEach((frac) => {
        const gy = padT + plotH - frac * plotH;
        ctx.strokeStyle = "#e8effa";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padL, gy);
        ctx.lineTo(padL + plotW, gy);
        ctx.stroke();
        ctx.fillStyle = "#64748b";
        ctx.fillText(frac === 0 ? "0" : formatSciPlain(maxY * frac, 1), padL - 6, gy);
      });

      // Axes
      ctx.strokeStyle = "#334155";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(padL, padT);
      ctx.lineTo(padL, padT + plotH);
      ctx.lineTo(padL + plotW, padT + plotH);
      ctx.stroke();

      // Clipped Curve
      ctx.save();
      ctx.beginPath();
      ctx.rect(padL, padT, plotW, plotH);
      ctx.clip();

      ctx.strokeStyle = "#2563eb";
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      const samples = 60;
      for (let i = 0; i <= samples; i++) {
        const rn = rMin + ((rMax - rMin) * i) / samples;
        const rReal = state.scale === "lab" ? rn : ASTRO_PAIRS[state.astroKey].r * rn;
        const fv = computeGravityTwoBody(vals.m1, vals.m2, rReal).f;
        const px = xPx(rn);
        const py = yPx(fv);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();

      // Reference point F0 if within bounds
      if (state.ref) {
        const refRNorm = state.scale === "lab" ? state.ref.r : state.ref.r / ASTRO_PAIRS[state.astroKey].r;
        if (refRNorm >= rMin && refRNorm <= rMax) {
          const rpx = xPx(refRNorm);
          const rpy = yPx(state.ref.f);
          ctx.fillStyle = "#7c3aed";
          ctx.beginPath();
          ctx.arc(rpx, rpy, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }

      // Current point
      const curPx = Math.min(padL + plotW, Math.max(padL, xPx(Number(rIn.value))));
      const curPy = Math.min(padT + plotH, Math.max(padT, yPx(curF)));
      ctx.strokeStyle = "#94a3b8";
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(curPx, padT + plotH);
      ctx.lineTo(curPx, curPy);
      ctx.lineTo(padL, curPy);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = "#d97706";
      ctx.beginPath();
      ctx.arc(curPx, curPy, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = "#334155";
      ctx.font = "700 11px 'Noto Sans Thai', sans-serif";
      ctx.textAlign = "left";
      ctx.fillText("F (N)", padL + 8, padT + 8);
      ctx.textAlign = "right";
      ctx.fillText(state.scale === "lab" ? `r (${rMin}–${rMax} m)` : "ตัวคูณระยะ r", padL + plotW, padT + plotH + 20);
    }

    function renderFieldMode() {
      const pKey = planetSelect.value;
      const m = Number(objMassIn.value);
      const hr = Number(altRIn.value);
      setValBadge("gravObjMass", `${m} kg`);
      setValBadge("gravAltR", `${hr.toFixed(2)} R`);

      const res = computeGravityField(pKey, m, hr);
      const cx = 195;
      const cy = 152;
      const pRad = 54;
      const satDist = pRad + hr * 56;
      const satX = cx + satDist;
      const satY = cy;

      // Radial field lines
      let fieldSvg = "";
      for (let ang = 0; ang < 360; ang += 45) {
        const rad = (ang * Math.PI) / 180;
        const sx = cx + (pRad + 44) * Math.cos(rad);
        const sy = cy + (pRad + 44) * Math.sin(rad);
        const ex = cx + (pRad + 10) * Math.cos(rad);
        const ey = cy + (pRad + 10) * Math.sin(rad);
        fieldSvg += `<line x1="${sx.toFixed(1)}" y1="${sy.toFixed(1)}" x2="${ex.toFixed(1)}" y2="${ey.toFixed(1)}" stroke="#60a5fa" stroke-width="1.5" opacity="0.55" marker-end="url(#mk-field)"></line>`;
      }

      const arrStart = satX - 13;
      const arrEnd = Math.max(cx + 12, satX - 46);

      svg.innerHTML = `
        <defs>
          <linearGradient id="spaceBg2" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#0b152b"></stop>
            <stop offset="100%" stop-color="#14264a"></stop>
          </linearGradient>
          ${svgMarkerDef("mk-field", "#60a5fa")}
          ${svgMarkerDef("mk-w", "#fbbf24")}
        </defs>
        <rect x="0" y="0" width="560" height="300" fill="url(#spaceBg2)"></rect>
        <circle cx="${cx}" cy="${cy}" r="${satDist.toFixed(1)}" fill="none" stroke="#475569" stroke-width="1.5" stroke-dasharray="5 5"></circle>
        ${fieldSvg}
        <circle cx="${cx}" cy="${cy}" r="${pRad}" fill="${res.planet.color}" stroke="${res.planet.rim}" stroke-width="3"></circle>
        <text x="${cx}" y="${cy + pRad + 24}" text-anchor="middle" fill="#e2e8f0" font-size="14" font-weight="800">${res.planet.name}</text>
        <line x1="${cx}" y1="${cy}" x2="${cx + pRad}" y2="${cy}" stroke="#ffffff" stroke-width="2"></line>
        <text x="${cx + pRad / 2}" y="${cy - 8}" text-anchor="middle" fill="#ffffff" font-size="12" font-weight="800">R</text>
        ${hr > 0.02 ? `
          <line x1="${cx + pRad}" y1="${cy}" x2="${satX.toFixed(1)}" y2="${satY}" stroke="#93c5fd" stroke-width="2" stroke-dasharray="4 3"></line>
          <text x="${((cx + pRad + satX) / 2).toFixed(1)}" y="${cy - 8}" text-anchor="middle" fill="#93c5fd" font-size="12" font-weight="800">h = ${hr.toFixed(2)}R</text>
        ` : ""}
        <circle cx="${satX.toFixed(1)}" cy="${satY}" r="11" fill="#fbbf24" stroke="#ffffff" stroke-width="2"></circle>
        <line x1="${arrStart.toFixed(1)}" y1="${satY + 22}" x2="${arrEnd.toFixed(1)}" y2="${satY + 22}" stroke="#fbbf24" stroke-width="3" marker-end="url(#mk-w)"></line>
        <text x="${(satX + 16).toFixed(1)}" y="${satY - 14}" fill="#fde68a" font-size="12" font-weight="800">m = ${m} kg</text>
      `;

      metricsEl.innerHTML = [
        metricCard("สนามโน้มถ่วง g ณ ความสูงนี้", `${res.g.toFixed(2)} m/s²`, "blue", `ที่ผิว g₀ = ${res.g0.toFixed(2)} m/s²`),
        metricCard("น้ำหนัก W = mg", `${res.weight.toFixed(1)} N`, "amber"),
        metricCard("เทียบน้ำหนักบนผิวโลก", `${res.earthWeightRatio.toFixed(2)}×`, "green"),
        metricCard("ระยะจากศูนย์กลาง (R+h)", `${res.distanceR.toFixed(2)} R`, "purple", `h ≈ ${Math.round(res.altitudeKm).toLocaleString()} km`)
      ].join("");

      outputEl.innerHTML = `
        <div class="eq-line"><span class="eq-var">สนามโน้มถ่วงที่ความสูง h:</span>
          g(h) = <span class="eq-frac"><span>GM</span><span>(R + h)²</span></span> =
          <span class="eq-frac"><span>g₀</span><span>(1 + h/R)²</span></span> = <strong>${res.g.toFixed(2)} m/s²</strong>
        </div>
        <div class="eq-line"><span class="eq-var">น้ำหนักของวัตถุ:</span>
          W = m g(h) = ${m} × ${res.g.toFixed(2)} = <strong>${res.weight.toFixed(1)} N</strong>
        </div>
      `;

      // Field curve g vs h/R
      if (curveTitle) curveTitle.textContent = "กราฟความเข้มสนามโน้มถ่วง g(h) เมื่อเพิ่มความสูงเหนือผิวดาว (h/R)";
      const { ctx, w, h } = setupHiDPICanvas(curveCanvas, 600, 175);
      const padL = 56;
      const padR = 24;
      const padT = 20;
      const padB = 30;
      const plotW = w - padL - padR;
      const plotH = h - padT - padB;
      const maxY = res.g0 * 1.1;

      const xPx = (v) => padL + (v / 3.0) * plotW;
      const yPx = (gv) => padT + plotH - (gv / maxY) * plotH;

      // Gridlines
      ctx.font = "700 10.5px 'Noto Sans Thai', sans-serif";
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      [0, 0.25, 0.5, 1.0].forEach((frac) => {
        const gv = res.g0 * frac;
        const gy = yPx(gv);
        ctx.strokeStyle = "#e8effa";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padL, gy);
        ctx.lineTo(padL + plotW, gy);
        ctx.stroke();
        ctx.fillStyle = "#64748b";
        ctx.fillText(gv.toFixed(1), padL - 6, gy);
      });

      ctx.strokeStyle = "#334155";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(padL, padT);
      ctx.lineTo(padL, padT + plotH);
      ctx.lineTo(padL + plotW, padT + plotH);
      ctx.stroke();

      ctx.save();
      ctx.beginPath();
      ctx.rect(padL, padT, plotW, plotH);
      ctx.clip();

      ctx.strokeStyle = "#2563eb";
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      for (let i = 0; i <= 60; i++) {
        const hv = (3.0 * i) / 60;
        const gv = res.g0 / Math.pow(1 + hv, 2);
        const px = xPx(hv);
        const py = yPx(gv);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();

      const cxDot = Math.min(padL + plotW, Math.max(padL, xPx(hr)));
      const cyDot = Math.min(padT + plotH, Math.max(padT, yPx(res.g)));
      ctx.fillStyle = "#d97706";
      ctx.beginPath();
      ctx.arc(cxDot, cyDot, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = "#334155";
      ctx.font = "700 11px 'Noto Sans Thai', sans-serif";
      ctx.textAlign = "left";
      ctx.fillText("g (m/s²)", padL + 8, padT + 8);
      ctx.textAlign = "right";
      ctx.fillText("ความสูง h/R (0 ถึง 3R)", padL + plotW, padT + plotH + 20);
    }

    function renderAll() {
      if (state.mode === "two-body") {
        renderTwoBody();
      } else {
        renderFieldMode();
      }
    }

    modeTabs?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-mode]");
      if (!btn) return;
      state.mode = btn.dataset.mode;
      modeTabs.querySelectorAll(".sim-tab").forEach((t) => t.classList.toggle("active", t === btn));
      ctrlTwoBody.hidden = state.mode !== "two-body";
      ctrlField.hidden = state.mode !== "field";
      if (presetsEl) presetsEl.style.display = state.mode === "two-body" ? "flex" : "none";
      if (gravHint) {
        gravHint.textContent = state.mode === "two-body"
          ? "ลากก้อนมวลซ้ายหรือขวาเพื่อเปลี่ยนระยะห่าง r ได้ทันที (สังเกตลูกศร F₁₂ = F₂₁ เท่ากันเสมอ)"
          : "ปรับความสูงเหนือผิวดาว h/R แล้วสังเกตว่าที่ h = 1R สนาม g จะลดลงเหลือ 1/4 ของที่ผิวดาว";
      }
      renderAll();
    });

    scaleTabs?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-scale]");
      if (!btn) return;
      state.scale = btn.dataset.scale;
      scaleTabs.querySelectorAll(".sim-tab").forEach((t) => t.classList.toggle("active", t === btn));
      configureScaleSliders();
      renderAll();
    });

    presetsEl?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-preset]");
      if (!btn) return;
      state.mode = "two-body";
      state.scale = "astro";
      state.astroKey = btn.dataset.preset;
      modeTabs.querySelectorAll(".sim-tab").forEach((t) => t.classList.toggle("active", t.dataset.mode === "two-body"));
      scaleTabs.querySelectorAll(".sim-tab").forEach((t) => t.classList.toggle("active", t.dataset.scale === "astro"));
      ctrlTwoBody.hidden = false;
      ctrlField.hidden = true;
      configureScaleSliders();
      renderAll();
    });

    btnSetRef?.addEventListener("click", () => {
      const vals = getTwoBodyValues();
      const res = computeGravityTwoBody(vals.m1, vals.m2, vals.r);
      state.ref = { f: res.f, r: vals.r, m1: vals.m1, m2: vals.m2 };
      renderAll();
    });

    [m1In, m2In, rIn, planetSelect, objMassIn, altRIn].forEach((input) => {
      input?.addEventListener("input", renderAll);
      input?.addEventListener("change", renderAll);
    });

    altPresetsEl?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-hr]");
      if (!btn) return;
      altRIn.value = btn.dataset.hr;
      renderAll();
    });

    svg.addEventListener("pointerdown", (e) => {
      if (state.mode !== "two-body") return;
      const target = e.target.closest("[data-grav-drag]");
      if (!target) return;
      state.dragBody = target.dataset.gravDrag;
      stageEl?.classList.add("is-dragging");
      svg.setPointerCapture?.(e.pointerId);
      e.preventDefault();
    });

    svg.addEventListener("pointermove", (e) => {
      if (!state.dragBody || state.mode !== "two-body") return;
      const pt = getSvgPoint(svg, e.clientX, e.clientY, 560, 300);
      const halfGap = Math.abs(pt.x - state.layout.cx);
      const gap = Math.max(state.layout.minGap, Math.min(state.layout.maxGap, halfGap * 2));
      const frac = (gap - state.layout.minGap) / (state.layout.maxGap - state.layout.minGap || 1);
      const rawR = state.layout.rMin + frac * (state.layout.rMax - state.layout.rMin);
      const step = Number(rIn.step) || 0.5;
      const snapped = Math.round(rawR / step) * step;
      rIn.value = Math.min(state.layout.rMax, Math.max(state.layout.rMin, snapped)).toFixed(2);
      renderAll();
    });

    const endGravDrag = () => {
      if (state.dragBody) {
        state.dragBody = null;
        stageEl?.classList.remove("is-dragging");
      }
    };
    svg.addEventListener("pointerup", endGravDrag);
    svg.addEventListener("pointercancel", endGravDrag);

    configureScaleSliders();
    renderAll();
    return { refresh: renderAll };
  }

  /* =========================================================
     LAB 06: NEWTON'S LAWS APPLICATIONS LAB
     ========================================================= */
  function initApplicationsLab() {
    const canvas = byId("appCanvas");
    if (!canvas) return;

    const modeTabs = byId("appModeTabs");
    const presetsEl = byId("appPresets");
    const playBtn = byId("appPlayBtn");
    const resetBtn = byId("appResetBtn");
    const showFbdChk = byId("appShowFbd");
    const controlsEl = byId("appControls");
    const metricsEl = byId("appMetrics");
    const eqEl = byId("appEquations");

    const state = {
      mode: "pulley",
      playing: false,
      t: 0,
      s: 0, // displacement (m)
      v: 0,
      pulley: { m1: 2, m2: 4, theta: 30, mu: 0 },
      elevator: { mass: 60, acc: 2.0 },
      twoblock: { force: 30, m1: 2, m2: 1, mu: 0.45 }
    };

    function renderControlsAndPresets() {
      if (state.mode === "pulley") {
        const p = state.pulley;
        presetsEl.innerHTML = `
          <span class="sim-presets-label">โจทย์มาตรฐาน:</span>
          <button type="button" class="sim-preset-btn" data-ap="ex311">ตย. 3.11 พื้นเอียง 30° ลื่น</button>
          <button type="button" class="sim-preset-btn" data-ap="tablePulley">รอกขอบโต๊ะราบ (θ = 0°)</button>
          <button type="button" class="sim-preset-btn" data-ap="atwood">เครื่องแอตวูด (θ = 90°)</button>
        `;
        controlsEl.innerHTML = `
          <div class="sim-slider-block">
            <div class="sim-slider-row"><label>มวล m₁ (บนพื้น/ฝั่งซ้าย)</label><span class="sim-val" data-app-val="m1">${p.m1} kg</span></div>
            <input type="range" min="1" max="20" step="0.5" value="${p.m1}" data-app-ctrl="m1" />
          </div>
          <div class="sim-slider-block">
            <div class="sim-slider-row"><label>มวล m₂ (ห้อย/ฝั่งขวา)</label><span class="sim-val" data-app-val="m2">${p.m2} kg</span></div>
            <input type="range" min="1" max="20" step="0.5" value="${p.m2}" data-app-ctrl="m2" />
          </div>
          <div class="sim-slider-block">
            <div class="sim-slider-row"><label>มุมพื้นเอียง θ (0°=โต๊ะ, 90°=แอตวูด)</label><span class="sim-val" data-app-val="theta">${p.theta}°</span></div>
            <input type="range" min="0" max="90" step="5" value="${p.theta}" data-app-ctrl="theta" />
          </div>
          <div class="sim-slider-block">
            <div class="sim-slider-row"><label>สัมประสิทธิ์แรงเสียดทาน μ</label><span class="sim-val" data-app-val="mu">${p.mu.toFixed(2)}</span></div>
            <input type="range" min="0" max="0.60" step="0.05" value="${p.mu}" data-app-ctrl="mu" ${p.theta === 90 ? "disabled" : ""} />
          </div>
        `;
      } else if (state.mode === "elevator") {
        const e = state.elevator;
        presetsEl.innerHTML = `
          <span class="sim-presets-label">สถานการณ์ลิฟต์:</span>
          <button type="button" class="sim-preset-btn" data-ap="elevConst">ความเร็วคงตัว (a=0)</button>
          <button type="button" class="sim-preset-btn" data-ap="elevUp">เร่งขึ้น (+2.2 m/s²)</button>
          <button type="button" class="sim-preset-btn" data-ap="elevDown">เร่งลง (−3.0 m/s²)</button>
          <button type="button" class="sim-preset-btn" data-ap="elevFree">สายขาด ตกอิสระ (−9.8)</button>
        `;
        controlsEl.innerHTML = `
          <div class="sim-slider-block">
            <div class="sim-slider-row"><label>มวลผู้โดยสาร/กล่อง m</label><span class="sim-val" data-app-val="mass">${e.mass} kg</span></div>
            <input type="range" min="10" max="100" step="2" value="${e.mass}" data-app-ctrl="mass" />
          </div>
          <div class="sim-slider-block">
            <div class="sim-slider-row"><label>ความเร่งลิฟต์ a (+ขึ้น / −ลง)</label><span class="sim-val" data-app-val="acc">${e.acc >= 0 ? "+" : ""}${e.acc.toFixed(1)} m/s²</span></div>
            <input type="range" min="-9.8" max="6.0" step="0.2" value="${e.acc}" data-app-ctrl="acc" />
          </div>
        `;
      } else {
        const tb = state.twoblock;
        presetsEl.innerHTML = `
          <span class="sim-presets-label">โจทย์มาตรฐาน:</span>
          <button type="button" class="sim-preset-btn" data-ap="ex312">ตย. 3.12 (F=30, 2 &amp; 1 kg, μ=0.45)</button>
          <button type="button" class="sim-preset-btn" data-ap="tbSmooth">พื้นลื่น (μ=0)</button>
          <button type="button" class="sim-preset-btn" data-ap="tbStuck">ดันไม่ขยับ (แรงเสียดทานสูง)</button>
        `;
        controlsEl.innerHTML = `
          <div class="sim-slider-block">
            <div class="sim-slider-row"><label>แรงผลักด้านซ้าย F</label><span class="sim-val" data-app-val="force">${tb.force} N</span></div>
            <input type="range" min="0" max="100" step="1" value="${tb.force}" data-app-ctrl="force" />
          </div>
          <div class="sim-slider-block">
            <div class="sim-slider-row"><label>มวลก้อนที่ 1 (ซ้าย) m₁</label><span class="sim-val" data-app-val="m1">${tb.m1} kg</span></div>
            <input type="range" min="1" max="15" step="0.5" value="${tb.m1}" data-app-ctrl="m1" />
          </div>
          <div class="sim-slider-block">
            <div class="sim-slider-row"><label>มวลก้อนที่ 2 (ขวา) m₂</label><span class="sim-val" data-app-val="m2">${tb.m2} kg</span></div>
            <input type="range" min="1" max="15" step="0.5" value="${tb.m2}" data-app-ctrl="m2" />
          </div>
          <div class="sim-slider-block">
            <div class="sim-slider-row"><label>สัมประสิทธิ์แรงเสียดทานพื้น μ</label><span class="sim-val" data-app-val="mu">${tb.mu.toFixed(2)}</span></div>
            <input type="range" min="0" max="0.60" step="0.05" value="${tb.mu}" data-app-ctrl="mu" />
          </div>
        `;
      }
    }

    function updateControlValues() {
      const target = state[state.mode];
      Object.keys(target).forEach((k) => {
        const badge = controlsEl.querySelector(`[data-app-val="${k}"]`);
        if (!badge) return;
        const val = target[k];
        if (k === "theta") badge.textContent = `${val}°`;
        else if (k === "mu") badge.textContent = Number(val).toFixed(2);
        else if (k === "acc") badge.textContent = `${val >= 0 ? "+" : ""}${Number(val).toFixed(1)} m/s²`;
        else if (k === "force") badge.textContent = `${val} N`;
        else badge.textContent = `${val} kg`;
      });
    }

    function renderPulleyCanvas(res) {
      const { ctx, w, h } = setupHiDPICanvas(canvas, 600, 320);
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, "#ffffff");
      bg.addColorStop(1, "#f0f7ff");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      const showFbd = showFbdChk?.checked;
      const fScale = 0.72;
      const lenPx = (val) => Math.min(82, Math.max(20, Math.abs(val) * fScale));
      const dispPx = Math.max(-60, Math.min(60, (state.s / 3.1) * 60));
      const wheelRot = (state.s * 24) / 18;

      if (res.thetaDeg === 90) {
        // Atwood Machine
        const px = w / 2;
        const py = 62;
        const ropeR = 46;
        ctx.fillStyle = "#cbd5e1";
        ctx.fillRect(px - 60, 14, 120, 14);
        ctx.strokeStyle = "#475569";
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(px, 28);
        ctx.lineTo(px, py);
        ctx.stroke();

        const y1 = 178 + dispPx;
        const y2 = 178 - dispPx;

        // Rope
        ctx.strokeStyle = "#475569";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(px - ropeR, y1);
        ctx.lineTo(px - ropeR, py);
        ctx.arc(px, py, ropeR, Math.PI, 0, false);
        ctx.lineTo(px + ropeR, y2);
        ctx.stroke();

        // Pulley wheel
        ctx.fillStyle = "#f8fafc";
        ctx.strokeStyle = "#334155";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(px, py, ropeR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(px - Math.cos(wheelRot) * 34, py - Math.sin(wheelRot) * 34);
        ctx.lineTo(px + Math.cos(wheelRot) * 34, py + Math.sin(wheelRot) * 34);
        ctx.stroke();

        // Blocks
        const drawAtwoodBlock = (bx, by, label, color) => {
          ctx.fillStyle = color;
          ctx.strokeStyle = "#0f172a";
          ctx.lineWidth = 2.5;
          drawRoundedRect(ctx, bx - 30, by, 60, 52, 8);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = "#ffffff";
          ctx.font = "800 14px 'Noto Sans Thai', sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(label, bx, by + 26);
        };
        drawAtwoodBlock(px - ropeR, y1, `m₁=${res.m1}kg`, "#2563eb");
        drawAtwoodBlock(px + ropeR, y2, `m₂=${res.m2}kg`, "#059669");

        if (showFbd) {
          drawCanvasArrow(ctx, px - ropeR, y1, px - ropeR, y1 - lenPx(res.tension), { color: "#7c3aed", label: `T=${res.tension.toFixed(1)}`, offsetX: -48, offsetY: 0, clampW: w, clampH: h });
          drawCanvasArrow(ctx, px - ropeR, y1 + 52, px - ropeR, y1 + 52 + lenPx(res.w1), { color: "#dc2626", label: `W₁=${res.w1.toFixed(1)}`, offsetX: -48, offsetY: 0, clampW: w, clampH: h });
          drawCanvasArrow(ctx, px + ropeR, y2, px + ropeR, y2 - lenPx(res.tension), { color: "#7c3aed", label: `T=${res.tension.toFixed(1)}`, offsetX: 48, offsetY: 0, clampW: w, clampH: h });
          drawCanvasArrow(ctx, px + ropeR, y2 + 52, px + ropeR, y2 + 52 + lenPx(res.w2), { color: "#dc2626", label: `W₂=${res.w2.toFixed(1)}`, offsetX: 48, offsetY: 0, clampW: w, clampH: h });
        }
      } else {
        // Table or Inclined plane + hanging m2
        const deg = res.thetaDeg;
        const rad = (deg * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);

        const floorY = h - 24;
        ctx.fillStyle = "#e5eef8";
        ctx.fillRect(0, floorY, w, h - floorY);
        ctx.strokeStyle = "#475569";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, floorY);
        ctx.lineTo(w, floorY);
        ctx.stroke();

        const cornerX = Math.round(w * 0.66);
        const cornerY = deg === 0 ? 156 : 86;
        const pulleyR = 16;
        const boxW = 62;
        const boxH = 44;
        const normalShift = boxH / 2 - pulleyR;
        const pulleyX = cornerX + 14 * cos - normalShift * sin;
        const pulleyY = cornerY - 14 * sin - normalShift * cos;

        const maxRise = floorY - cornerY;
        const maxRun = cornerX - 36;
        const rampLen = Math.min(255, sin > 0.05 ? maxRise / sin : 255, cos > 0.05 ? maxRun / cos : 255);
        const baseX = cornerX - rampLen * cos;
        const baseY = cornerY + rampLen * sin;

        // Ramp / Table block
        ctx.fillStyle = "#dbeafe";
        ctx.strokeStyle = "#334155";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        if (deg === 0) {
          ctx.rect(Math.max(36, cornerX - rampLen), cornerY, Math.min(rampLen, cornerX - 36), floorY - cornerY);
        } else {
          ctx.moveTo(baseX, baseY);
          ctx.lineTo(cornerX, cornerY);
          ctx.lineTo(cornerX, baseY);
          ctx.closePath();
        }
        ctx.fill();
        ctx.stroke();

        // Pulley bracket
        ctx.strokeStyle = "#475569";
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(cornerX, cornerY);
        ctx.lineTo(pulleyX, pulleyY);
        ctx.stroke();

        // Block m1 & m2 safely bounded inside ramp & canvas
        const maxDisp = Math.min(58, Math.max(24, rampLen * 0.28));
        const clampedDisp = (state.s / 3.1) * maxDisp;
        const distFromPulley = rampLen * 0.52 - clampedDisp;
        const rx = cornerX - distFromPulley * cos;
        const ry = cornerY + distFromPulley * sin;

        const ropeStartX = rx - (boxH / 2) * sin + (boxW / 2) * cos;
        const ropeStartY = ry - (boxH / 2) * cos - (boxW / 2) * sin;
        const pTopX = pulleyX - pulleyR * sin;
        const pTopY = pulleyY - pulleyR * cos;

        const m2X = pulleyX + pulleyR;
        const m2MinY = pulleyY + pulleyR + 18;
        const m2MaxY = floorY - 54;
        const m2MidY = (m2MinY + m2MaxY) / 2;
        const m2Y = Math.max(m2MinY, Math.min(m2MaxY, m2MidY + clampedDisp));

        ctx.strokeStyle = "#475569";
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.moveTo(ropeStartX, ropeStartY);
        ctx.lineTo(pTopX, pTopY);
        ctx.arc(pulleyX, pulleyY, pulleyR, -Math.PI / 2 - rad, 0, false);
        ctx.lineTo(m2X, m2Y);
        ctx.stroke();

        // Pulley wheel
        ctx.fillStyle = "#ffffff";
        ctx.strokeStyle = "#334155";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(pulleyX, pulleyY, pulleyR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(pulleyX - Math.cos(wheelRot) * 11, pulleyY - Math.sin(wheelRot) * 11);
        ctx.lineTo(pulleyX + Math.cos(wheelRot) * 11, pulleyY + Math.sin(wheelRot) * 11);
        ctx.stroke();

        // Draw m1 rotated
        ctx.save();
        ctx.translate(rx, ry);
        ctx.rotate(-rad);
        ctx.fillStyle = "#2563eb";
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 2.5;
        drawRoundedRect(ctx, -boxW / 2, -boxH, boxW, boxH, 7);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#ffffff";
        ctx.font = "800 13px 'Noto Sans Thai', sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(`m₁=${res.m1}kg`, 0, -boxH / 2);
        ctx.restore();

        // Draw m2
        ctx.fillStyle = "#059669";
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 2.5;
        drawRoundedRect(ctx, m2X - 28, m2Y, 56, 48, 7);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#ffffff";
        ctx.font = "800 13px 'Noto Sans Thai', sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(`m₂=${res.m2}kg`, m2X, m2Y + 24);

        if (showFbd) {
          const cx1 = rx - (boxH / 2) * sin;
          const cy1 = ry - (boxH / 2) * cos;
          drawCanvasArrow(ctx, cx1, cy1, cx1, cy1 + Math.min(58, lenPx(res.w1)), { color: "#dc2626", label: `W₁`, offsetX: 22, offsetY: 14, clampW: w, clampH: h });
          if (res.n1 > 0.5) {
            const top1X = rx - boxH * sin;
            const top1Y = ry - boxH * cos;
            const nl = Math.min(64, lenPx(res.n1));
            drawCanvasArrow(ctx, top1X, top1Y, top1X - nl * sin, top1Y - nl * cos, { color: "#059669", label: "N₁", offsetX: -24, offsetY: 0, clampW: w, clampH: h });
          }
          const tl = Math.min(66, lenPx(res.tension));
          drawCanvasArrow(ctx, ropeStartX, ropeStartY, ropeStartX + tl * cos, ropeStartY - tl * sin, { color: "#7c3aed", label: "T", offsetY: -18, clampW: w, clampH: h });
          if (Math.abs(res.fFriction) > 0.2) {
            const fDir = res.fFriction > 0 ? -1 : 1;
            const fl = Math.min(62, lenPx(res.fFriction));
            drawCanvasArrow(ctx, rx, ry, rx + fDir * fl * cos, ry - fDir * fl * sin, { color: "#d97706", label: "f₁", offsetY: -14, clampW: w, clampH: h });
          }
          drawCanvasArrow(ctx, m2X, m2Y, m2X, m2Y - Math.min(54, tl), { color: "#7c3aed", label: "T", offsetX: 28, offsetY: 0, clampW: w, clampH: h });
          drawCanvasArrow(ctx, m2X, m2Y + 48, m2X, m2Y + 48 + Math.min(52, lenPx(res.w2)), { color: "#dc2626", label: "W₂", offsetX: 30, offsetY: 0, clampW: w, clampH: h });
        }
      }

      if (Math.abs(state.s) >= 3.09) {
        ctx.fillStyle = "rgba(255,251,235,0.94)";
        drawRoundedRect(ctx, 18, 14, 240, 28, 7);
        ctx.fill();
        ctx.strokeStyle = "#f59e0b";
        ctx.stroke();
        ctx.fillStyle = "#b45309";
        ctx.font = "800 12px 'Noto Sans Thai', sans-serif";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText("ถึงระยะสุดรางแล้ว — กดรีเซ็ตเพื่อปล่อยใหม่", 28, 28);
      }
    }

    function renderElevatorCanvas(res) {
      const { ctx, w, h } = setupHiDPICanvas(canvas, 600, 320);
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, "#ffffff");
      bg.addColorStop(1, "#f0f7ff");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Responsive Shaft & scrolling floor lines
      const shaftW = Math.min(220, Math.round(w * 0.42));
      const shaftX = Math.max(64, Math.round((w - shaftW) * 0.44));
      ctx.fillStyle = "#e2edf9";
      ctx.fillRect(shaftX, 0, shaftW, h);
      ctx.strokeStyle = "#94a3b8";
      ctx.lineWidth = 2;
      ctx.strokeRect(shaftX, 0, shaftW, h);

      const floorStep = 80;
      const baseFloor = Math.floor((state.s * 35) / floorStep);
      const scrollPx = ((state.s * 35) % floorStep + floorStep) % floorStep;
      ctx.strokeStyle = "#cbd5e1";
      ctx.fillStyle = "#64748b";
      ctx.font = "700 11px 'Noto Sans Thai', sans-serif";
      ctx.textAlign = "right";
      for (let i = -1; i <= 5; i++) {
        const fy = i * floorStep + scrollPx;
        const floorNum = 5 - i + baseFloor;
        ctx.beginPath();
        ctx.moveTo(shaftX, fy);
        ctx.lineTo(shaftX + shaftW, fy);
        ctx.stroke();
        ctx.fillText(`ชั้น ${floorNum}`, shaftX - 10, fy + 4);
      }

      // Cabin
      const cabW = shaftW - 36;
      const cabH = 196;
      const cabX = shaftX + (shaftW - cabW) / 2;
      const cabY = 66;
      ctx.strokeStyle = "#334155";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(shaftX + shaftW / 2, 0);
      ctx.lineTo(shaftX + shaftW / 2, cabY);
      ctx.stroke();

      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#1e293b";
      ctx.lineWidth = 3;
      drawRoundedRect(ctx, cabX, cabY, cabW, cabH, 10);
      ctx.fill();
      ctx.stroke();

      // Scale platform inside cabin
      const scaleY = cabY + cabH - 36;
      ctx.fillStyle = res.freeFall ? "#fef2f2" : "#dbeafe";
      ctx.strokeStyle = "#2563eb";
      ctx.lineWidth = 2;
      drawRoundedRect(ctx, cabX + 14, scaleY, cabW - 28, 26, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#0f172a";
      ctx.font = "800 11.5px 'Noto Sans Thai', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`ตาชั่ง: ${res.normal.toFixed(0)} N (${res.apparentMass.toFixed(1)} kg)`, cabX + cabW / 2, scaleY + 13);

      // Mass block on scale
      const bx = cabX + cabW / 2;
      const by = scaleY - 56;
      ctx.fillStyle = "#2563eb";
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 2.5;
      drawRoundedRect(ctx, bx - 30, by, 60, 56, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.font = "800 14px 'Noto Sans Thai', sans-serif";
      ctx.fillText(`${res.mass} kg`, bx, by + 28);

      if (showFbdChk?.checked) {
        const fScale = 0.085;
        const wLen = Math.min(84, Math.max(24, res.weight * fScale));
        const nLen = res.normal > 0.5 ? Math.min(104, Math.max(20, res.normal * fScale)) : 0;
        drawCanvasArrow(ctx, bx + 10, by + 28, bx + 10, by + 28 + wLen, {
          color: "#dc2626",
          label: `W=${res.weight.toFixed(0)}N`,
          offsetX: 48,
          offsetY: 16,
          clampW: w,
          clampH: h
        });
        if (nLen > 0) {
          drawCanvasArrow(ctx, bx - 10, by + 28, bx - 10, by + 28 - nLen, {
            color: "#059669",
            label: `N=${res.normal.toFixed(0)}N`,
            offsetX: -48,
            offsetY: -12,
            clampW: w,
            clampH: h
          });
        }
      }

      // Direction callout safely positioned
      const infoX = Math.min(w - 130, shaftX + shaftW + 16);
      ctx.fillStyle = "#1e3a8a";
      ctx.font = "800 13px 'Noto Sans Thai', sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(`a = ${res.a >= 0 ? "+" : ""}${res.a.toFixed(1)} m/s²`, infoX, 120);
      ctx.fillText(`v = ${state.v >= 0 ? "+" : ""}${state.v.toFixed(1)} m/s`, infoX, 144);
    }

    function renderTwoBlockCanvas(res) {
      const { ctx, w, h } = setupHiDPICanvas(canvas, 600, 320);
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, "#ffffff");
      bg.addColorStop(1, "#f0f7ff");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      const groundY = h - 70;
      ctx.fillStyle = "#cbd5e1";
      ctx.fillRect(0, groundY, w, 16);
      ctx.fillStyle = "#e5eef8";
      ctx.fillRect(0, groundY + 16, w, h - groundY - 16);
      ctx.strokeStyle = "#334155";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(0, groundY);
      ctx.lineTo(w, groundY);
      ctx.stroke();

      const offsetPx = ((state.s * 32) % 36 + 36) % 36;
      ctx.strokeStyle = "#64748b";
      ctx.lineWidth = 1.6;
      for (let tx = -36 + (36 - offsetPx); tx < w + 36; tx += 36) {
        ctx.beginPath();
        ctx.moveTo(tx, groundY + 2);
        ctx.lineTo(tx - 8, groundY + 14);
        ctx.stroke();
      }

      const w1 = 62 + res.m1 * 3.5;
      const h1 = 54 + res.m1 * 1.8;
      const w2 = 56 + res.m2 * 3.5;
      const h2 = 46 + res.m2 * 1.8;
      const startX = Math.round(w / 2 - (w1 + w2) / 2 + 12);

      // Block 1
      ctx.fillStyle = "#2563eb";
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 2.5;
      drawRoundedRect(ctx, startX, groundY - h1, w1, h1, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.font = "800 14px 'Noto Sans Thai', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`m₁=${res.m1}kg`, startX + w1 / 2, groundY - h1 / 2);

      // Block 2
      const b2X = startX + w1;
      ctx.fillStyle = "#059669";
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 2.5;
      drawRoundedRect(ctx, b2X, groundY - h2, w2, h2, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.fillText(`m₂=${res.m2}kg`, b2X + w2 / 2, groundY - h2 / 2);

      if (showFbdChk?.checked) {
        const sc = 1.25;
        if (res.force > 0.2) {
          const fl = Math.min(100, Math.max(24, res.force * sc));
          drawCanvasArrow(ctx, startX - fl, groundY - h1 / 2, startX, groundY - h1 / 2, {
            color: "#2563eb",
            width: 4,
            label: `F=${res.force.toFixed(0)} N`,
            offsetY: -18,
            clampW: w,
            clampH: h
          });
        }
        if (res.n12 > 0.1) {
          const nl = Math.min(72, Math.max(22, res.n12 * sc));
          // Action-Reaction pair staggered cleanly above interface
          drawCanvasArrow(ctx, b2X, groundY - Math.max(h1, h2) - 48, b2X + nl, groundY - Math.max(h1, h2) - 48, {
            color: "#7c3aed",
            width: 3.5,
            label: `N₂₁=${res.n21.toFixed(1)} N (กระทำต่อ m₂)`,
            offsetX: 42,
            offsetY: -18,
            clampW: w,
            clampH: h
          });
          drawCanvasArrow(ctx, b2X, groundY - Math.max(h1, h2) - 18, b2X - nl, groundY - Math.max(h1, h2) - 18, {
            color: "#db2777",
            width: 3.5,
            label: `N₁₂=${res.n12.toFixed(1)} N (กระทำต่อ m₁)`,
            offsetX: -42,
            offsetY: -18,
            clampW: w,
            clampH: h
          });
        }
        if (res.f1 > 0.2) {
          drawCanvasArrow(ctx, startX + w1 / 2, groundY - 4, startX + w1 / 2 - Math.min(72, Math.max(22, res.f1 * sc)), groundY - 4, {
            color: "#d97706",
            label: `f₁=${res.f1.toFixed(1)}`,
            offsetY: 24,
            clampW: w,
            clampH: h
          });
        }
        if (res.f2 > 0.2) {
          drawCanvasArrow(ctx, b2X + w2 / 2, groundY - 4, b2X + w2 / 2 - Math.min(72, Math.max(22, res.f2 * sc)), groundY - 4, {
            color: "#d97706",
            label: `f₂=${res.f2.toFixed(1)}`,
            offsetY: 46,
            clampW: w,
            clampH: h
          });
        }
      }
    }

    function renderAll() {
      if (state.mode === "pulley") {
        const p = state.pulley;
        const res = computePulleyPhysics(p.m1, p.m2, p.theta, p.mu);
        renderPulleyCanvas(res);
        metricsEl.innerHTML = [
          metricCard("ความเร่งระบบ a", `${Math.abs(res.a).toFixed(2)} m/s²`, "red", res.state === "rest" ? "ระบบหยุดนิ่ง" : res.state === "m2-down" ? "m₂ ดึงลง" : "m₁ ไถลลง"),
          metricCard("แรงตึงเชือก T", `${res.tension.toFixed(2)} N`, "purple"),
          metricCard("แรงเสียดทาน f₁", `${Math.abs(res.fFriction).toFixed(2)} N`, "amber"),
          metricCard("ระยะเคลื่อนที่ |s|", `${Math.abs(state.s).toFixed(2)} m`, "slate")
        ].join("");
        eqEl.innerHTML = `
          <div class="eq-line"><span class="eq-var">มวล m₁:</span> T − m₁g sin ${res.thetaDeg}° ${res.fFriction >= 0 ? "−" : "+"} ${Math.abs(res.fFriction).toFixed(1)} = m₁a</div>
          <div class="eq-line"><span class="eq-var">มวล m₂:</span> m₂g − T = m₂a ⇒ a = <strong>${res.a.toFixed(2)} m/s²</strong>, T = <strong>${res.tension.toFixed(2)} N</strong></div>
        `;
      } else if (state.mode === "elevator") {
        const e = state.elevator;
        const res = computeElevatorPhysics(e.mass, e.acc);
        renderElevatorCanvas(res);
        metricsEl.innerHTML = [
          metricCard("น้ำหนักจริง W = mg", `${res.weight.toFixed(1)} N`, "red"),
          metricCard("น้ำหนักปรากฏ N (บนตาชั่ง)", `${res.normal.toFixed(1)} N`, res.freeFall ? "red" : "green"),
          metricCard("มวลที่ตาชั่งอ่านได้", `${res.apparentMass.toFixed(1)} kg`, "blue"),
          metricCard("เปรียบเทียบ N / W", `${(res.normal / res.weight).toFixed(2)}×`, "purple")
        ].join("");
        eqEl.innerHTML = `
          <div class="eq-line"><span class="eq-var">สมการแนวดิ่ง (+ขึ้น):</span> ∑F<sub>y</sub> = N − mg = ma</div>
          <div class="eq-line"><span class="eq-var">แก้สมการ:</span> N = m(g + a) = ${res.mass}(9.8 ${res.a >= 0 ? "+" : "−"} ${Math.abs(res.a).toFixed(1)}) = <strong>${res.normal.toFixed(1)} N</strong>
            ${res.freeFall ? " — <strong>สภาพไร้น้ำหนักปรากฏ!</strong>" : ""}</div>
        `;
      } else {
        const tb = state.twoblock;
        const res = computeTwoBlockPhysics(tb.force, tb.m1, tb.m2, tb.mu);
        renderTwoBlockCanvas(res);
        metricsEl.innerHTML = [
          metricCard("ความเร่งร่วม a", `${res.a.toFixed(2)} m/s²`, "red", res.moving ? "เคลื่อนที่ไปด้วยกัน" : "หยุดนิ่ง"),
          metricCard("แรงดันระหว่างมวล N₁₂ = N₂₁", `${res.n12.toFixed(2)} N`, "purple"),
          metricCard("แรงเสียดทานรวม f₁ + f₂", `${(res.f1 + res.f2).toFixed(2)} N`, "amber"),
          metricCard("ระยะทาง s", `${state.s.toFixed(2)} m`, "slate")
        ].join("");
        eqEl.innerHTML = `
          <div class="eq-line"><span class="eq-var">ทั้งระบบ:</span> a = <span class="eq-frac"><span>F − (f₁+f₂)</span><span>m₁+m₂</span></span> = <strong>${res.a.toFixed(2)} m/s²</strong></div>
          <div class="eq-line"><span class="eq-var">กฎข้อที่ 3 ที่รอยต่อ:</span> แรงที่ m₁ ดัน m₂ (N₂₁) = แรงที่ m₂ ดันต้าน m₁ (N₁₂) = <strong>${res.n12.toFixed(2)} N</strong></div>
        `;
      }
    }

    function resetApp() {
      state.playing = false;
      state.t = 0;
      state.s = 0;
      state.v = 0;
      if (playBtn) {
        playBtn.classList.remove("is-playing");
        playBtn.textContent = "▶ ปล่อยระบบเคลื่อนที่";
      }
      renderAll();
    }

    AnimationHub.register((dt) => {
      if (!state.playing) return false;
      let a = 0;
      if (state.mode === "pulley") {
        a = computePulleyPhysics(state.pulley.m1, state.pulley.m2, state.pulley.theta, state.pulley.mu).a;
        state.s += state.v * dt + 0.5 * a * dt * dt;
        state.v += a * dt;
        if (Math.abs(state.s) >= 3.1) {
          state.s = Math.sign(state.s) * 3.1;
          state.v = 0;
          state.playing = false;
          if (playBtn) {
            playBtn.classList.remove("is-playing");
            playBtn.textContent = "▶ ปล่อยระบบเคลื่อนที่";
          }
        }
      } else if (state.mode === "elevator") {
        a = state.elevator.acc;
        state.s += state.v * dt + 0.5 * a * dt * dt;
        state.v += a * dt;
      } else {
        a = computeTwoBlockPhysics(state.twoblock.force, state.twoblock.m1, state.twoblock.m2, state.twoblock.mu).a;
        state.s += state.v * dt + 0.5 * a * dt * dt;
        state.v += a * dt;
      }
      state.t += dt;
      renderAll();
      return state.playing;
    });

    modeTabs?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-mode]");
      if (!btn) return;
      state.mode = btn.dataset.mode;
      modeTabs.querySelectorAll(".sim-tab").forEach((t) => t.classList.toggle("active", t === btn));
      renderControlsAndPresets();
      resetApp();
    });

    presetsEl?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-ap]");
      if (!btn) return;
      const p = btn.dataset.ap;
      if (p === "ex311") state.pulley = { m1: 2, m2: 4, theta: 30, mu: 0 };
      else if (p === "tablePulley") state.pulley = { m1: 4, m2: 2, theta: 0, mu: 0.2 };
      else if (p === "atwood") state.pulley = { m1: 4, m2: 6, theta: 90, mu: 0 };
      else if (p === "elevConst") state.elevator = { mass: 60, acc: 0 };
      else if (p === "elevUp") state.elevator = { mass: 60, acc: 2.2 };
      else if (p === "elevDown") state.elevator = { mass: 60, acc: -3.0 };
      else if (p === "elevFree") state.elevator = { mass: 60, acc: -9.8 };
      else if (p === "ex312") state.twoblock = { force: 30, m1: 2, m2: 1, mu: 0.45 };
      else if (p === "tbSmooth") state.twoblock = { force: 30, m1: 2, m2: 1, mu: 0 };
      else if (p === "tbStuck") state.twoblock = { force: 10, m1: 4, m2: 4, mu: 0.50 };
      renderControlsAndPresets();
      resetApp();
    });

    controlsEl.addEventListener("input", (e) => {
      const ctrl = e.target.dataset.appCtrl;
      if (!ctrl) return;
      state[state.mode][ctrl] = Number(e.target.value);
      if (state.mode === "pulley" && ctrl === "theta") {
        const muSlider = controlsEl.querySelector('[data-app-ctrl="mu"]');
        if (muSlider) muSlider.disabled = Number(e.target.value) === 90;
      }
      updateControlValues();
      renderAll();
    });

    showFbdChk?.addEventListener("change", renderAll);

    playBtn?.addEventListener("click", () => {
      if (state.mode === "pulley" && Math.abs(state.s) >= 3.1) {
        state.s = 0;
        state.v = 0;
      }
      state.playing = !state.playing;
      playBtn.classList.toggle("is-playing", state.playing);
      playBtn.textContent = state.playing ? "⏸ หยุดชั่วคราว" : "▶ ปล่อยระบบเคลื่อนที่";
      if (state.playing) AnimationHub.kick();
    });

    resetBtn?.addEventListener("click", resetApp);

    renderControlsAndPresets();
    resetApp();
    return { refresh: renderAll };
  }

  /* =========================================================
     MASTER INITIALIZATION
     ========================================================= */
  function initAll() {
    initFbdLab();
    initResultantLab();
    const newtonRef = initNewtonLab();
    const frictionRef = initFrictionLab();
    const gravityRef = initGravityLab();
    const appRef = initApplicationsLab();

    if (typeof window !== "undefined") {
      let resizeTimer = null;
      window.addEventListener("resize", () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
          newtonRef?.refresh?.();
          frictionRef?.refresh?.();
          gravityRef?.refresh?.();
          appRef?.refresh?.();
        }, 120);
      });
    }
  }

  global.PhysicsSims = {
    initAll,
    physics,
    setupHiDPICanvas
  };
})(typeof window !== "undefined" ? window : globalThis);
