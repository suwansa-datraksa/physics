const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

const FONT_SANS = '"Noto Sans Thai", "Segoe UI", Tahoma, sans-serif';
const FONT_MONO = 'ui-monospace, "Cascadia Mono", Consolas, monospace';

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const cleanZero = (value, eps = 1e-9) => {
  const num = Number(value);
  if (!Number.isFinite(num) || Math.abs(num) < eps) return 0;
  return num;
};
const fmt = (value, digits = 2) => {
  const num = cleanZero(value);
  const safe = Math.abs(num) < 0.5 * Math.pow(10, -digits) ? 0 : num;
  return safe.toFixed(digits);
};
const fmtSigned = (value, digits = 2) => {
  const num = cleanZero(value);
  const safe = Math.abs(num) < 0.5 * Math.pow(10, -digits) ? 0 : num;
  if (safe === 0) return (0).toFixed(digits);
  return `${safe > 0 ? "+" : "\u2212"}${Math.abs(safe).toFixed(digits)}`;
};

const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const menuButton = $(".menu-button");
const siteNav = $("#site-nav");
menuButton.addEventListener("click", () => {
  const isOpen = siteNav.classList.toggle("open");
  menuButton.setAttribute("aria-expanded", String(isOpen));
});

siteNav.addEventListener("click", (event) => {
  if (event.target.tagName === "A") {
    siteNav.classList.remove("open");
    menuButton.setAttribute("aria-expanded", "false");
  }
});

// ===================================================
// Shared Canvas & Physics Drawing Primitives
// ===================================================

function setupHiDPICanvas(canvas, renderFn) {
  if (!canvas) return () => { };
  const ctx = canvas.getContext("2d");

  function redraw() {
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderFn(ctx, rect.width, rect.height);
  }

  if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(redraw).observe(canvas);
  } else {
    window.addEventListener("resize", redraw);
  }
  redraw();
  return redraw;
}

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x, y, w, h, radius);
  } else {
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }
}

function niceScale(minVal, maxVal, targetTicks = 6) {
  let lo = Number(minVal);
  let hi = Number(maxVal);
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
    lo = -1;
    hi = 1;
  }
  if (lo > hi) [lo, hi] = [hi, lo];
  let span = hi - lo;
  if (span < 1e-6) {
    const pad = Math.max(1, Math.abs(lo) * 0.2);
    lo -= pad;
    hi += pad;
    span = hi - lo;
  }
  const rawStep = span / Math.max(2, targetTicks);
  const exp = Math.floor(Math.log10(rawStep));
  const pow = Math.pow(10, exp);
  const frac = rawStep / pow;
  let niceFrac = 1;
  if (frac <= 1) niceFrac = 1;
  else if (frac <= 2) niceFrac = 2;
  else if (frac <= 2.5) niceFrac = 2.5;
  else if (frac <= 5) niceFrac = 5;
  else niceFrac = 10;
  const step = niceFrac * pow;
  const niceMin = Math.floor(lo / step) * step;
  const niceMax = Math.ceil(hi / step) * step;
  return {
    min: cleanZero(niceMin),
    max: cleanZero(niceMax),
    step: cleanZero(step),
  };
}

function formatTickValue(val, step) {
  const v = cleanZero(val);
  if (step >= 1 && Math.abs(v - Math.round(v)) < 1e-6) return String(Math.round(v));
  const decimals = Math.max(0, Math.min(2, Math.ceil(-Math.log10(step)) + (step * 10 % 5 === 0 ? 0 : 1)));
  return Number(v.toFixed(decimals)).toString();
}

function drawBadge(ctx, x, y, text, opts = {}) {
  const {
    bg = "#eaf3ff",
    fg = "#0f274f",
    border = "rgba(34, 103, 199, 0.25)",
    align = "center",
    baseline = "middle",
    fontSize = 11.5,
    bold = true,
    padX = 8,
    padY = 4,
    radius = 6,
  } = opts;
  ctx.save();
  ctx.font = `${bold ? "700 " : ""}${fontSize}px ${FONT_SANS}`;
  const metrics = ctx.measureText(text);
  const bw = metrics.width + padX * 2;
  const bh = fontSize + padY * 2;
  let rx = x;
  if (align === "center") rx -= bw / 2;
  else if (align === "right") rx -= bw;
  let ry = y;
  if (baseline === "middle") ry -= bh / 2;
  else if (baseline === "bottom") ry -= bh;

  roundRectPath(ctx, rx, ry, bw, bh, radius);
  ctx.fillStyle = bg;
  ctx.fill();
  if (border) {
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.fillStyle = fg;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, rx + bw / 2, ry + bh / 2 + 0.5);
  ctx.restore();
}

function drawVectorArrow(ctx, x1, y1, x2, y2, color, opts = {}) {
  const {
    lineWidth = 3,
    headLen = 10,
    label = "",
    labelOffset = -14,
    dashed = false,
    badgeBg = null,
  } = opts;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = "round";

  if (len < 3) {
    ctx.beginPath();
    ctx.arc(x1, y1, Math.max(3.5, lineWidth + 0.8), 0, Math.PI * 2);
    ctx.fill();
  } else {
    const angle = Math.atan2(dy, dx);
    const hl = Math.min(headLen, len * 0.45);
    const shaftEndX = x2 - hl * 0.72 * Math.cos(angle);
    const shaftEndY = y2 - hl * 0.72 * Math.sin(angle);

    if (dashed) ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(shaftEndX, shaftEndY);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - hl * Math.cos(angle - Math.PI / 6.5), y2 - hl * Math.sin(angle - Math.PI / 6.5));
    ctx.lineTo(x2 - hl * Math.cos(angle + Math.PI / 6.5), y2 - hl * Math.sin(angle + Math.PI / 6.5));
    ctx.closePath();
    ctx.fill();
  }

  if (label) {
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2 + labelOffset;
    if (badgeBg) {
      drawBadge(ctx, mx, my, label, { bg: badgeBg, fg: color, border: color, fontSize: 11 });
    } else {
      ctx.font = `700 11.5px ${FONT_SANS}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, mx, my);
    }
  }
  ctx.restore();
}

function drawRulerAxis(ctx, left, right, y, minVal, maxVal, step, opts = {}) {
  const {
    unit = "m",
    originVal = 0,
    reverseSign = false,
    tickLabelOffset = 18,
    showOriginBadge = true,
  } = opts;
  const span = maxVal - minVal || 1;
  const mapX = (val) => {
    const t = (val - minVal) / span;
    return reverseSign ? right - t * (right - left) : left + t * (right - left);
  };

  ctx.save();
  // Main axis line
  ctx.strokeStyle = "#8aa2bc";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(left - 8, y);
  ctx.lineTo(right + 8, y);
  ctx.stroke();

  // +x directional arrow at positive end
  const posEndX = reverseSign ? left - 12 : right + 12;
  const dir = reverseSign ? -1 : 1;
  ctx.fillStyle = "#526a85";
  ctx.beginPath();
  ctx.moveTo(posEndX, y);
  ctx.lineTo(posEndX - dir * 8, y - 4.5);
  ctx.lineTo(posEndX - dir * 8, y + 4.5);
  ctx.closePath();
  ctx.fill();

  ctx.font = `700 11px ${FONT_SANS}`;
  ctx.textBaseline = "middle";
  ctx.textAlign = reverseSign ? "right" : "left";
  ctx.fillText(`+x (${unit})`, reverseSign ? left - 16 : right + 16, y);

  // Ticks
  const startTick = Math.ceil(minVal / step - 1e-6) * step;
  const count = Math.round((maxVal - startTick) / step);
  for (let i = 0; i <= count + 1; i++) {
    const v = cleanZero(startTick + i * step);
    if (v < minVal - 1e-6 || v > maxVal + 1e-6) continue;
    const px = mapX(v);
    const isOrigin = Math.abs(v - originVal) < 1e-6;
    ctx.strokeStyle = isOrigin ? "#2267c7" : "#9cb2c9";
    ctx.lineWidth = isOrigin ? 2.2 : 1.2;
    ctx.beginPath();
    ctx.moveTo(px, y - (isOrigin ? 8 : 5));
    ctx.lineTo(px, y + (isOrigin ? 8 : 5));
    ctx.stroke();

    ctx.fillStyle = isOrigin ? "#174b94" : "#5d6a7c";
    ctx.font = `${isOrigin ? "800" : "600"} 11px ${FONT_MONO}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const lbl = formatTickValue(v, step);
    ctx.fillText(v > 0 && minVal < 0 ? `+${lbl}` : lbl.replace("-", "\u2212"), px, y + tickLabelOffset - 8);
  }

  if (showOriginBadge && originVal >= minVal - 1e-6 && originVal <= maxVal + 1e-6) {
    const ox = mapX(originVal);
    ctx.fillStyle = "#2267c7";
    ctx.beginPath();
    ctx.arc(ox, y, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  return mapX;
}

function drawCarVector(ctx, cx, roadY, opts = {}) {
  const {
    scale = 1,
    color = "#f4b942",
    facing = 1,
    wheelAngle = 0,
    alpha = 1,
    showCenterDot = true,
  } = opts;
  const w = 68 * scale;
  const h = 28 * scale;
  const wheelR = 7.2 * scale;
  const bodyBottom = roadY - wheelR * 0.72;
  const bodyTop = bodyBottom - h;

  ctx.save();
  ctx.globalAlpha = alpha;

  // Ground shadow
  ctx.fillStyle = "rgba(15, 39, 79, 0.14)";
  ctx.beginPath();
  ctx.ellipse(cx, roadY + 1, w * 0.48, 3.5 * scale, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.translate(cx, 0);
  if (facing < 0) ctx.scale(-1, 1);

  // Lower body with gradient
  const grad = ctx.createLinearGradient(0, bodyTop, 0, bodyBottom);
  grad.addColorStop(0, color);
  grad.addColorStop(1, "#d9981e");
  ctx.fillStyle = color === "#f4b942" ? grad : color;
  roundRectPath(ctx, -w / 2, bodyTop + h * 0.32, w, h * 0.68, 7 * scale);
  ctx.fill();
  ctx.strokeStyle = "rgba(15, 39, 79, 0.25)";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Cabin
  ctx.fillStyle = "#ffffff";
  roundRectPath(ctx, -w * 0.28, bodyTop, w * 0.52, h * 0.44, 6 * scale);
  ctx.fill();
  ctx.strokeStyle = "rgba(15, 39, 79, 0.22)";
  ctx.stroke();

  // Windshield tint
  ctx.fillStyle = "#dcebfb";
  roundRectPath(ctx, -w * 0.22, bodyTop + h * 0.07, w * 0.40, h * 0.28, 3.5 * scale);
  ctx.fill();

  // Headlight & taillight
  ctx.fillStyle = "#fff5b8";
  roundRectPath(ctx, w * 0.42, bodyTop + h * 0.48, w * 0.08, h * 0.22, 2 * scale);
  ctx.fill();
  ctx.fillStyle = "#e05a47";
  roundRectPath(ctx, -w * 0.50, bodyTop + h * 0.48, w * 0.06, h * 0.22, 2 * scale);
  ctx.fill();

  // Rotating wheels
  const wheelY = roadY - wheelR;
  [-w * 0.28, w * 0.28].forEach((wx) => {
    ctx.fillStyle = "#1d2b44";
    ctx.beginPath();
    ctx.arc(wx, wheelY, wheelR, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#e8f0f8";
    ctx.beginPath();
    ctx.arc(wx, wheelY, wheelR * 0.48, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "#48607e";
    ctx.lineWidth = 1.4 * scale;
    const spokeAngle = facing < 0 ? -wheelAngle : wheelAngle;
    ctx.beginPath();
    ctx.moveTo(wx - Math.cos(spokeAngle) * wheelR * 0.42, wheelY - Math.sin(spokeAngle) * wheelR * 0.42);
    ctx.lineTo(wx + Math.cos(spokeAngle) * wheelR * 0.42, wheelY + Math.sin(spokeAngle) * wheelR * 0.42);
    ctx.stroke();
  });

  ctx.restore();

  if (showCenterDot) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = "#2267c7";
    ctx.beginPath();
    ctx.arc(cx, roadY, 3.5 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

// ===================================================
// Hero Simulation (Multi-Mode Real-Time Kinematics)
// ===================================================

function setupHero() {
  const canvas = $("#heroCanvas");
  const modeBtns = $$("[data-hero-mode]");
  const playBtn = $("#heroPlayBtn");
  const resetBtn = $("#heroResetBtn");
  const tOut = $("#heroT");
  const xOut = $("#heroX");
  const vOut = $("#heroV");
  const aOut = $("#heroA");

  const state = {
    mode: "shm",
    playing: !prefersReducedMotion(),
    t: prefersReducedMotion() ? 1.2 : 0,
    wheelAngle: 0,
    prevX: 0,
    lastTs: null,
  };

  function sampleHero(mode, t) {
    if (mode === "constV") {
      const period = 4.0;
      const tau = t % period;
      return { x: -8 + 4 * tau, v: 4, a: 0, wrapped: tau < 0.06 };
    }
    if (mode === "constA") {
      const period = 4.0;
      const tau = t % period;
      return { x: -8 + 0.5 * 2 * tau * tau, v: 2 * tau, a: 2, wrapped: tau < 0.06 };
    }
    const w = 0.95;
    const amp = 7.5;
    return {
      x: amp * Math.sin(w * t),
      v: amp * w * Math.cos(w * t),
      a: -amp * w * w * Math.sin(w * t),
      wrapped: false,
    };
  }

  function updateReadout(kin) {
    tOut.textContent = `${fmt(state.t, 1)} s`;
    xOut.textContent = `${fmtSigned(kin.x, 1)} m`;
    vOut.textContent = `${fmtSigned(kin.v, 1)} m/s`;
    aOut.textContent = `${fmtSigned(kin.a, 1)} m/s²`;
  }

  const redraw = setupHiDPICanvas(canvas, (ctx, w, h) => {
    const kin = sampleHero(state.mode, state.t);
    updateReadout(kin);

    // Sky & road background
    const skyGrad = ctx.createLinearGradient(0, 0, 0, h * 0.72);
    skyGrad.addColorStop(0, "#f4f9ff");
    skyGrad.addColorStop(1, "#ffffff");
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, h);

    const left = Math.max(46, w * 0.09);
    const right = w - Math.max(46, w * 0.09);
    const roadY = h * 0.66;

    // Road strip
    ctx.fillStyle = "#eef4fa";
    ctx.fillRect(left - 20, roadY, right - left + 40, 26);

    // Vertical light grid
    ctx.strokeStyle = "#e6eef6";
    ctx.lineWidth = 1;
    for (let gx = -10; gx <= 10; gx += 2) {
      const px = left + ((gx + 10) / 20) * (right - left);
      ctx.beginPath();
      ctx.moveTo(px, 34);
      ctx.lineTo(px, roadY);
      ctx.stroke();
    }

    const mapX = drawRulerAxis(ctx, left, right, roadY + 14, -10, 10, 2, {
      unit: "m",
      originVal: 0,
      tickLabelOffset: 16,
    });

    // Origin flagpole at x=0
    const ox = mapX(0);
    ctx.strokeStyle = "#2267c7";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(ox, roadY);
    ctx.lineTo(ox, roadY - 62);
    ctx.stroke();
    drawBadge(ctx, ox, roadY - 72, "จุดอ้างอิง O (x=0)", {
      bg: "#eaf3ff",
      fg: "#174b94",
      fontSize: 10.5,
    });

    // Strobe breadcrumb trail
    for (let k = 6; k >= 1; k--) {
      const tk = state.t - k * 0.25;
      if (tk < 0) continue;
      if (state.mode !== "shm" && Math.floor(tk / 4) !== Math.floor(state.t / 4)) continue;
      const pk = sampleHero(state.mode, tk);
      ctx.fillStyle = `rgba(34, 103, 199, ${0.08 + (6 - k) * 0.04})`;
      ctx.beginPath();
      ctx.arc(mapX(pk.x), roadY - 12, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    const carX = mapX(kin.x);

    // Displacement dashed guide from O to car
    if (Math.abs(carX - ox) > 6) {
      drawVectorArrow(ctx, ox, roadY - 46, carX, roadY - 46, "#2267c7", {
        lineWidth: 2,
        headLen: 8,
        dashed: true,
        label: `x = ${fmtSigned(kin.x, 1)} m`,
        labelOffset: -12,
        badgeBg: "#ffffff",
      });
    }

    const facing = Math.abs(kin.v) > 0.05 ? (kin.v >= 0 ? 1 : -1) : 1;
    drawCarVector(ctx, carX, roadY, {
      scale: w < 440 ? 0.88 : 1.05,
      facing,
      wheelAngle: state.wheelAngle,
    });

    // Velocity & acceleration arrows above car
    const pxPerUnit = (right - left) / 20;
    const vLen = clamp(kin.v * pxPerUnit * 0.35, -105, 105);
    const aLen = clamp(kin.a * pxPerUnit * 0.45, -95, 95);
    drawVectorArrow(ctx, carX, roadY - 64, carX + vLen, roadY - 64, "#0f8c8d", {
      lineWidth: 3.2,
      label: `v = ${fmtSigned(kin.v, 1)} m/s`,
      labelOffset: -13,
      badgeBg: "#e9f8f8",
    });
    drawVectorArrow(ctx, carX, roadY - 94, carX + aLen, roadY - 94, "#d94a38", {
      lineWidth: 3.2,
      label: `a = ${fmtSigned(kin.a, 1)} m/s²`,
      labelOffset: -13,
      badgeBg: "#fff1ef",
    });
  });

  function tick(ts) {
    if (state.lastTs !== null && state.playing) {
      const dt = Math.min((ts - state.lastTs) / 1000, 0.05);
      state.t += dt;
      const kin = sampleHero(state.mode, state.t);
      if (!kin.wrapped) {
        state.wheelAngle += (kin.x - state.prevX) * 0.9;
      }
      state.prevX = kin.x;
      redraw();
    }
    state.lastTs = ts;
    requestAnimationFrame(tick);
  }

  modeBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      modeBtns.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.mode = btn.dataset.heroMode;
      state.t = 0;
      state.wheelAngle = 0;
      state.prevX = sampleHero(state.mode, 0).x;
      redraw();
    });
  });

  playBtn.addEventListener("click", () => {
    state.playing = !state.playing;
    playBtn.textContent = state.playing ? "⏸ หยุด" : "▶ เล่น";
  });

  resetBtn.addEventListener("click", () => {
    state.t = 0;
    state.wheelAngle = 0;
    state.prevX = sampleHero(state.mode, 0).x;
    redraw();
  });

  playBtn.textContent = state.playing ? "⏸ หยุด" : "▶ เล่น";
  requestAnimationFrame(tick);
}

// ===================================================
// 2.1 Position & Reference Frame Lab
// ===================================================

function setupPosition() {
  const slider = $("#positionSlider");
  const output = $("#positionValue");
  const worldReadout = $("#positionWorldReadout");
  const insight = $("#positionInsight");
  const flipChk = $("#posFlipAxis");
  const personChk = $("#posShowPerson");
  const refBtns = $$("[data-ref]");
  const canvas = $("#positionCanvas");

  const state = {
    worldCar: Number(slider.value),
    worldRef: 0,
    flipAxis: false,
    showPerson: personChk.checked,
    dragging: false,
  };

  const landmarks = [
    { world: -4, name: "ป้ายรถเมล์", kind: "bus" },
    { world: 0, name: "เสาไฟ", kind: "lamp" },
    { world: 4, name: "ต้นไม้", kind: "tree" },
  ];

  function drawLandmark(ctx, x, roadY, kind, isActive) {
    ctx.save();
    if (kind === "bus") {
      ctx.fillStyle = isActive ? "#2267c7" : "#6b7e96";
      ctx.fillRect(x - 2, roadY - 46, 4, 46);
      roundRectPath(ctx, x - 16, roadY - 62, 32, 18, 4);
      ctx.fillStyle = isActive ? "#2267c7" : "#7e92ab";
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.font = `700 9.5px ${FONT_SANS}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("BUS", x, roadY - 53);
    } else if (kind === "lamp") {
      ctx.strokeStyle = isActive ? "#2267c7" : "#64768d";
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(x, roadY);
      ctx.lineTo(x, roadY - 58);
      ctx.lineTo(x + 12, roadY - 58);
      ctx.stroke();
      ctx.fillStyle = isActive ? "#f4b942" : "#cfd9e6";
      ctx.beginPath();
      ctx.arc(x + 12, roadY - 55, 5, 0, Math.PI * 2);
      ctx.fill();
    } else if (kind === "tree") {
      ctx.fillStyle = "#8a5a36";
      ctx.fillRect(x - 3, roadY - 26, 6, 26);
      ctx.fillStyle = isActive ? "#2f9e66" : "#68a885";
      ctx.beginPath();
      ctx.arc(x, roadY - 38, 17, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawPerson(ctx, x, roadY) {
    ctx.save();
    ctx.strokeStyle = "#0f8c8d";
    ctx.fillStyle = "#0f8c8d";
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    // head
    ctx.beginPath();
    ctx.arc(x, roadY - 34, 5.5, 0, Math.PI * 2);
    ctx.fill();
    // torso & legs
    ctx.beginPath();
    ctx.moveTo(x, roadY - 28);
    ctx.lineTo(x, roadY - 12);
    ctx.moveTo(x, roadY - 23);
    ctx.lineTo(x - 7, roadY - 17);
    ctx.moveTo(x, roadY - 23);
    ctx.lineTo(x + 7, roadY - 17);
    ctx.moveTo(x, roadY - 12);
    ctx.lineTo(x - 5, roadY);
    ctx.moveTo(x, roadY - 12);
    ctx.lineTo(x + 5, roadY);
    ctx.stroke();
    ctx.restore();
  }

  const redraw = setupHiDPICanvas(canvas, (ctx, w, h) => {
    const sign = state.flipAxis ? -1 : 1;
    const xCar = sign * (state.worldCar - state.worldRef);
    const xPerson = sign * (-2 - state.worldRef);

    output.textContent = `x = ${fmtSigned(xCar, 1)} m`;
    worldReadout.textContent = `พิกัดโลก ${fmtSigned(state.worldCar, 1)} m`;

    const activeRefName = landmarks.find((l) => l.world === state.worldRef)?.name || "จุดอ้างอิง";
    const dirLabel = state.flipAxis ? "ซ้าย (+x ไปซ้าย)" : "ขวา (+x ไปขวา)";
    const sideWord = xCar === 0 ? "อยู่ตรงจุดอ้างอิงพอดี" : (xCar > 0 ? "ทางด้านบวก" : "ทางด้านลบ");
    insight.innerHTML =
      `เมื่อใช้ <strong>${activeRefName}</strong> เป็นจุดอ้างอิง O และกำหนดทิศบวกไปทาง<strong>${dirLabel}</strong>: ` +
      `รถยนต์อยู่ที่ตำแหน่ง <strong>x = ${fmtSigned(xCar, 1)} m</strong> (${sideWord})` +
      (state.showPerson ? ` และคนอยู่ที่ <strong>x = ${fmtSigned(xPerson, 1)} m</strong>` : "") +
      ` — สังเกตว่าตัวรถไม่ได้ขยับเมื่อเปลี่ยนจุดอ้างอิง แต่ค่าตำแหน่ง x เปลี่ยนตามกรอบอ้างอิง!`;

    ctx.fillStyle = "#f9fcff";
    ctx.fillRect(0, 0, w, h);

    const left = Math.max(46, w * 0.08);
    const right = w - Math.max(46, w * 0.08);
    const roadY = h * 0.65;
    const mapWorldX = (wx) => left + ((wx + 10) / 20) * (right - left);

    // Road band
    ctx.fillStyle = "#edf3f9";
    ctx.fillRect(left - 20, roadY, right - left + 40, 22);

    // Landmarks at fixed physical world positions
    landmarks.forEach((lm) => {
      const lx = mapWorldX(lm.world);
      const isRef = lm.world === state.worldRef;
      drawLandmark(ctx, lx, roadY, lm.kind, isRef);
      drawBadge(ctx, lx, roadY - 78, isRef ? `O: ${lm.name}` : lm.name, {
        bg: isRef ? "#2267c7" : "#f1f5fa",
        fg: isRef ? "#ffffff" : "#5d6a7c",
        border: isRef ? "#2267c7" : "#d7e2ee",
        fontSize: 10.5,
      });
    });

    // Dynamic relative ruler axis
    const relMin = state.flipAxis ? -(10 - state.worldRef) : -10 - state.worldRef;
    const relMax = state.flipAxis ? -(-10 - state.worldRef) : 10 - state.worldRef;
    drawRulerAxis(ctx, left, right, roadY + 12, Math.min(relMin, relMax), Math.max(relMin, relMax), 2, {
      unit: "m",
      originVal: 0,
      reverseSign: state.flipAxis,
      tickLabelOffset: 16,
    });

    const ox = mapWorldX(state.worldRef);
    const carPx = mapWorldX(state.worldCar);

    // Person at world = -2 m
    if (state.showPerson) {
      const personPx = mapWorldX(-2);
      drawPerson(ctx, personPx, roadY);
      drawVectorArrow(ctx, ox, roadY - 38, personPx, roadY - 38, "#0f8c8d", {
        lineWidth: 2.2,
        headLen: 8,
        dashed: true,
        label: `คน ${fmtSigned(xPerson, 1)} m`,
        labelOffset: 14,
        badgeBg: "#e9f8f8",
      });
    }

    // Car & position vector arrow
    drawCarVector(ctx, carPx, roadY, {
      scale: w < 420 ? 0.85 : 0.96,
      facing: state.flipAxis ? -1 : 1,
    });
    drawVectorArrow(ctx, ox, roadY - 48, carPx, roadY - 48, "#2267c7", {
      lineWidth: 2.8,
      headLen: 9,
      label: `รถ x = ${fmtSigned(xCar, 1)} m`,
      labelOffset: -13,
      badgeBg: "#eaf3ff",
    });
  });

  function pointerToWorld(clientX) {
    const rect = canvas.getBoundingClientRect();
    const left = Math.max(46, rect.width * 0.08);
    const right = rect.width - Math.max(46, rect.width * 0.08);
    const t = clamp((clientX - rect.left - left) / (right - left), 0, 1);
    return Math.round((-10 + t * 20) * 2) / 2;
  }

  canvas.style.cursor = "grab";
  canvas.addEventListener("pointerdown", (e) => {
    state.dragging = true;
    canvas.style.cursor = "grabbing";
    canvas.setPointerCapture(e.pointerId);
    state.worldCar = pointerToWorld(e.clientX);
    slider.value = String(state.worldCar);
    redraw();
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!state.dragging) return;
    state.worldCar = pointerToWorld(e.clientX);
    slider.value = String(state.worldCar);
    redraw();
  });
  const endDrag = () => {
    state.dragging = false;
    canvas.style.cursor = "grab";
  };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);

  slider.addEventListener("input", () => {
    state.worldCar = Number(slider.value);
    redraw();
  });

  refBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      refBtns.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.worldRef = Number(btn.dataset.ref);
      redraw();
    });
  });

  flipChk.addEventListener("change", () => {
    state.flipAxis = flipChk.checked;
    redraw();
  });

  personChk.addEventListener("change", () => {
    state.showPerson = personChk.checked;
    redraw();
  });
}

// ===================================================
// 2.2 Distance vs. Displacement Animated Lab
// ===================================================

function setupWalk() {
  const startSlider = $("#walkStart");
  const seg1Slider = $("#walkSeg1");
  const seg2Slider = $("#walkSeg2");
  const startReadout = $("#walkStartReadout");
  const seg1Readout = $("#walkSeg1Readout");
  const seg2Readout = $("#walkSeg2Readout");
  const output = $("#walkOutput");
  const xiVal = $("#walkXiVal");
  const xfVal = $("#walkXfVal");
  const distVal = $("#walkDistVal");
  const dispVal = $("#walkDispVal");
  const relVal = $("#walkRelVal");
  const playBtn = $("#walkPlayBtn");
  const resetBtn = $("#walkResetBtn");
  const presetBtns = $$("[data-walk-preset]");
  const canvas = $("#walkCanvas");

  const presets = {
    textbook: { xi: 4, d1: 4, d2: -16 },
    default: { xi: 0, d1: 6, d2: -4 },
    roundtrip: { xi: 0, d1: 8, d2: -8 },
    oneway: { xi: -4, d1: 6, d2: 4 },
  };

  const state = {
    playing: false,
    progress: 1,
    lastTs: null,
    wheelAngle: 0,
    prevX: 0,
  };

  function getWalkMetrics() {
    const xi = Number(startSlider.value);
    const d1 = Number(seg1Slider.value);
    const d2 = Number(seg2Slider.value);
    const xMid = xi + d1;
    const xf = xMid + d2;
    const totalDist = Math.abs(d1) + Math.abs(d2);
    const disp = xf - xi;
    return { xi, d1, d2, xMid, xf, totalDist, disp };
  }

  const redraw = setupHiDPICanvas(canvas, (ctx, w, h) => {
    const { xi, d1, d2, xMid, xf, totalDist, disp } = getWalkMetrics();

    startReadout.textContent = `${fmtSigned(xi, 0)} m`;
    seg1Readout.textContent = `${fmtSigned(d1, 0)} m`;
    seg2Readout.textContent = `${fmtSigned(d2, 0)} m`;

    const sNow = totalDist * state.progress;
    let currX = xi;
    let currD1 = 0;
    let currD2 = 0;
    if (totalDist > 0) {
      if (sNow <= Math.abs(d1)) {
        currD1 = (d1 >= 0 ? 1 : -1) * sNow;
        currX = xi + currD1;
      } else {
        currD1 = d1;
        currD2 = (d2 >= 0 ? 1 : -1) * (sNow - Math.abs(d1));
        currX = xMid + currD2;
      }
    }
    const currDisp = currX - xi;

    output.textContent = `ระยะทาง ${totalDist} m | การกระจัด ${fmtSigned(disp, 0)} m`;
    xiVal.textContent = `${fmtSigned(xi, 0)} m`;
    xfVal.textContent = `${fmtSigned(xf, 0)} m`;
    distVal.textContent = `${fmt(sNow, state.progress < 1 ? 1 : 0)} m`;
    dispVal.textContent = `${fmtSigned(currDisp, state.progress < 1 ? 1 : 0)} m`;
    relVal.textContent = totalDist > Math.abs(disp) ? "s > |Δx|" : "s = |Δx|";

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);

    // Top comparison bar strip: Distance vs |Displacement|
    const barLeft = 24;
    const barRight = w - 24;
    const barMaxW = Math.max(80, barRight - barLeft - 140);
    const maxScaleVal = Math.max(1, totalDist, Math.abs(disp));
    ctx.fillStyle = "#f7fbff";
    roundRectPath(ctx, 14, 10, w - 28, 56, 8);
    ctx.fill();
    ctx.strokeStyle = "#dce5ef";
    ctx.lineWidth = 1;
    ctx.stroke();

    // Distance bar (Amber)
    ctx.fillStyle = "#5d6a7c";
    ctx.font = `700 11.5px ${FONT_SANS}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("ระยะทาง s", barLeft, 26);
    const sBarW = Math.max(4, (sNow / maxScaleVal) * barMaxW);
    ctx.fillStyle = "#e89b24";
    roundRectPath(ctx, barLeft + 88, 19, sBarW, 13, 6);
    ctx.fill();
    ctx.fillStyle = "#8a5200";
    ctx.fillText(`${fmt(sNow, state.progress < 1 ? 1 : 0)} m`, barLeft + 96 + sBarW, 26);

    // |Displacement| bar (Teal)
    ctx.fillStyle = "#5d6a7c";
    ctx.fillText("|การกระจัด|", barLeft, 48);
    const dBarW = Math.max(4, (Math.abs(currDisp) / maxScaleVal) * barMaxW);
    ctx.fillStyle = "#0f8c8d";
    roundRectPath(ctx, barLeft + 88, 41, dBarW, 13, 6);
    ctx.fill();
    ctx.fillStyle = "#095e5f";
    ctx.fillText(`${fmt(Math.abs(currDisp), state.progress < 1 ? 1 : 0)} m`, barLeft + 96 + dBarW, 48);

    // Coordinate Axis
    const scaleBounds = niceScale(Math.min(0, xi, xMid, xf) - 1, Math.max(0, xi, xMid, xf) + 1, 8);
    const left = Math.max(44, w * 0.08);
    const right = w - Math.max(44, w * 0.08);
    const roadY = h * 0.68;
    const mapX = drawRulerAxis(ctx, left, right, roadY + 10, scaleBounds.min, scaleBounds.max, scaleBounds.step, {
      unit: "m",
      originVal: 0,
      tickLabelOffset: 16,
    });

    const pXi = mapX(xi);
    const pMid = mapX(xMid);
    const pCurr = mapX(currX);

    // Start marker
    ctx.fillStyle = "#0f274f";
    ctx.beginPath();
    ctx.arc(pXi, roadY + 10, 5, 0, Math.PI * 2);
    ctx.fill();
    drawBadge(ctx, pXi, roadY + 42, `เริ่ม xᵢ=${fmtSigned(xi, 0)}`, {
      bg: "#f2f6fb",
      fg: "#0f274f",
      border: "#c5d6ea",
      fontSize: 10.5,
    });

    // Segment 1 arrow (Blue)
    if (sNow > 0 || d1 !== 0) {
      const seg1End = mapX(xi + currD1);
      drawVectorArrow(ctx, pXi, roadY - 46, seg1End, roadY - 46, "#2267c7", {
        lineWidth: 3.2,
        label: `ช่วง 1: ${fmtSigned(d1, 0)} m`,
        labelOffset: -13,
        badgeBg: "#eaf3ff",
      });
    }

    // Segment 2 arrow (Red)
    if (sNow > Math.abs(d1) || (state.progress >= 1 && d2 !== 0)) {
      const seg2End = mapX(xMid + currD2);
      drawVectorArrow(ctx, pMid, roadY - 78, seg2End, roadY - 78, "#d94a38", {
        lineWidth: 3.2,
        label: `ช่วง 2: ${fmtSigned(d2, 0)} m`,
        labelOffset: -13,
        badgeBg: "#fff1ef",
      });
    }

    // Resultant Displacement arrow (Teal) below axis
    drawVectorArrow(ctx, pXi, roadY + 28, pCurr, roadY + 28, "#0f8c8d", {
      lineWidth: 3.6,
      label: `Δx = ${fmtSigned(currDisp, state.progress < 1 ? 1 : 0)} m`,
      labelOffset: 17,
      badgeBg: "#e6f8f8",
    });

    // Car at current position
    const facing = sNow <= Math.abs(d1) ? (d1 >= 0 ? 1 : -1) : (d2 >= 0 ? 1 : -1);
    drawCarVector(ctx, pCurr, roadY, { scale: 0.88, facing, wheelAngle: state.wheelAngle });
  });

  function tick(ts) {
    if (state.lastTs !== null && state.playing) {
      const dt = Math.min((ts - state.lastTs) / 1000, 0.05);
      const { totalDist, d1, d2, xi, xMid } = getWalkMetrics();
      const duration = Math.max(1.2, totalDist * 0.22);
      state.progress = Math.min(1, state.progress + dt / duration);

      const sNow = totalDist * state.progress;
      const currX = totalDist === 0 ? xi : sNow <= Math.abs(d1)
        ? xi + Math.sign(d1) * sNow
        : xMid + Math.sign(d2) * (sNow - Math.abs(d1));
      state.wheelAngle += (currX - state.prevX) * 0.9;
      state.prevX = currX;

      if (state.progress >= 1) {
        state.playing = false;
        playBtn.textContent = "▶ จำลองการเดิน";
      }
      redraw();
    }
    state.lastTs = ts;
    requestAnimationFrame(tick);
  }

  function onSliderInput() {
    presetBtns.forEach((b) => b.classList.remove("active"));
    state.playing = false;
    state.progress = 1;
    playBtn.textContent = "▶ จำลองการเดิน";
    redraw();
  }

  [startSlider, seg1Slider, seg2Slider].forEach((el) => el.addEventListener("input", onSliderInput));

  presetBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      presetBtns.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const p = presets[btn.dataset.walkPreset];
      startSlider.value = String(p.xi);
      seg1Slider.value = String(p.d1);
      seg2Slider.value = String(p.d2);
      state.playing = false;
      state.progress = 1;
      playBtn.textContent = "▶ จำลองการเดิน";
      redraw();
    });
  });

  playBtn.addEventListener("click", () => {
    if (state.playing) {
      state.playing = false;
      playBtn.textContent = "▶ จำลองต่อ";
    } else {
      if (state.progress >= 1) {
        state.progress = 0;
        state.prevX = Number(startSlider.value);
      }
      state.playing = true;
      playBtn.textContent = "⏸ หยุด";
    }
    redraw();
  });

  resetBtn.addEventListener("click", () => {
    state.playing = false;
    state.progress = 1;
    playBtn.textContent = "▶ จำลองการเดิน";
    redraw();
  });

  requestAnimationFrame(tick);
}

// ===================================================
// 2.3 Average Speed/Velocity + 50 Hz Ticker Tape Lab
// ===================================================

function setupSpeed() {
  const distanceIn = $("#distanceInput");
  const dispIn = $("#dispInput");
  const timeIn = $("#timeInput");
  const output = $("#speedOutput");
  const warning = $("#speedWarning");
  const fixBtn = $("#fixSpeedBtn");
  const presetBtns = $$("[data-speed-preset]");
  const canvas = $("#speedCanvas");

  const presets = {
    default: { s: 20, dx: 4, t: 8 },
    ex21: { s: 20, dx: -12, t: 3 },
    loop: { s: 12, dx: 0, t: 4 },
    straight: { s: 16, dx: 16, t: 4 },
  };

  const redraw = setupHiDPICanvas(canvas, (ctx, w, h) => {
    const s = Math.max(0, Number(distanceIn.value) || 0);
    const dx = Number(dispIn.value) || 0;
    const t = Math.max(0.1, Number(timeIn.value) || 0.1);
    const invalid = s + 1e-9 < Math.abs(dx);

    warning.hidden = !invalid;
    const speed = s / t;
    const velocity = dx / t;
    output.textContent = invalid
      ? `ค่าไม่สอดคล้อง: s (${fmt(s, 1)}) < |Δx| (${fmt(Math.abs(dx), 1)})`
      : `อัตราเร็วเฉลี่ย ${fmt(speed)} m/s | ความเร็วเฉลี่ย ${fmtSigned(velocity)} m/s`;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);

    if (invalid) {
      ctx.fillStyle = "#fff8eb";
      roundRectPath(ctx, 18, 18, w - 36, h - 36, 10);
      ctx.fill();
      ctx.strokeStyle = "#f3c88b";
      ctx.stroke();
      ctx.fillStyle = "#704206";
      ctx.font = `700 13.5px ${FONT_SANS}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("ระยะทาง (s) ต้องไม่น้อยกว่าขนาดของการกระจัด (|Δx|)", w / 2, h / 2 - 12);
      ctx.font = `600 12px ${FONT_SANS}`;
      ctx.fillText("กดปุ่ม 'ปรับ s = |Δx|' ด้านบน หรือเพิ่มค่าระยะทาง", w / 2, h / 2 + 14);
      return;
    }

    // Top half: 1D path schematic
    const leg1 = (s + dx) / 2;
    const leg2 = -(s - dx) / 2; // leg1 + leg2 = dx, |leg1| + |leg2| = s
    const minPos = Math.min(0, leg1, dx);
    const maxPos = Math.max(0, leg1, dx);
    const bounds = niceScale(minPos - 1, maxPos + 1, 6);
    const left = Math.max(46, w * 0.1);
    const right = w - Math.max(46, w * 0.1);
    const axisY = h * 0.42;
    const mapX = drawRulerAxis(ctx, left, right, axisY, bounds.min, bounds.max, bounds.step, {
      unit: "m",
      originVal: 0,
      tickLabelOffset: 15,
    });

    const p0 = mapX(0);
    const pMid = mapX(leg1);
    const pEnd = mapX(dx);
    if (Math.abs(leg1) > 1e-6) {
      drawVectorArrow(ctx, p0, axisY - 26, pMid, axisY - 26, "#2267c7", {
        lineWidth: 2.8,
        label: `ไป ${fmtSigned(leg1, 1)} m`,
        labelOffset: -12,
        badgeBg: "#eaf3ff",
      });
    }
    if (Math.abs(leg2) > 1e-6) {
      drawVectorArrow(ctx, pMid, axisY - 52, pEnd, axisY - 52, "#d94a38", {
        lineWidth: 2.8,
        label: `กลับ ${fmtSigned(leg2, 1)} m`,
        labelOffset: -12,
        badgeBg: "#fff1ef",
      });
    }
    drawVectorArrow(ctx, p0, axisY + 26, pEnd, axisY + 26, "#0f8c8d", {
      lineWidth: 3.2,
      label: `Δx = ${fmtSigned(dx, 1)} m`,
      labelOffset: 16,
      badgeBg: "#e6f8f8",
    });

    // Bottom half: Scalar speed vs Vector velocity comparison
    const barAreaTop = h * 0.68;
    const maxRate = Math.max(0.5, speed, Math.abs(velocity));
    const halfW = Math.max(60, (w - 220) * 0.45);
    const centerX = w * 0.56;

    // Scalar speed bar (always positive, grows right from left anchor)
    ctx.fillStyle = "#5d6a7c";
    ctx.font = `700 12px ${FONT_SANS}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("อัตราเร็วเฉลี่ย (สเกลาร์)", 20, barAreaTop + 10);
    const spW = Math.max(4, (speed / maxRate) * halfW * 1.4);
    ctx.fillStyle = "#e89b24";
    roundRectPath(ctx, centerX - halfW * 0.4, barAreaTop + 3, spW, 13, 6);
    ctx.fill();
    ctx.fillStyle = "#8a5200";
    ctx.fillText(`${fmt(speed)} m/s`, centerX - halfW * 0.4 + spW + 8, barAreaTop + 10);

    // Vector velocity arrow (signed around centerX)
    ctx.fillStyle = "#5d6a7c";
    ctx.fillText("ความเร็วเฉลี่ย (เวกเตอร์)", 20, barAreaTop + 36);
    const vPx = (velocity / maxRate) * halfW * 0.85;
    drawVectorArrow(ctx, centerX, barAreaTop + 36, centerX + vPx, barAreaTop + 36, "#0f8c8d", {
      lineWidth: 3.4,
      headLen: 9,
    });
    drawBadge(ctx, w - 20, barAreaTop + 36, `${fmtSigned(velocity)} m/s`, {
      align: "right",
      bg: "#e6f8f8",
      fg: "#095e5f",
      border: "#9ed8d8",
      fontSize: 11.5,
    });
  });

  [distanceIn, dispIn, timeIn].forEach((input) =>
    input.addEventListener("input", () => {
      presetBtns.forEach((b) => b.classList.remove("active"));
      redraw();
    })
  );

  fixBtn.addEventListener("click", () => {
    const absDx = Math.abs(Number(dispIn.value) || 0);
    distanceIn.value = String(absDx);
    redraw();
  });

  presetBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      presetBtns.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const p = presets[btn.dataset.speedPreset];
      distanceIn.value = String(p.s);
      dispIn.value = String(p.dx);
      timeIn.value = String(p.t);
      redraw();
    });
  });

  return redraw;
}

function computeTickerTapeState(u, a, dots, tNow) {
  const tTotal = dots[dots.length - 1].t;
  const t = clamp(tNow, 0, tTotal);
  const sNow = Math.max(0, u * t + 0.5 * a * t * t);
  const visibleDots = dots
    .filter((d) => d.t <= t + 1e-9)
    .map((d) => ({
      ...d,
      xPos: Math.max(0, sNow - d.x),
    }));
  return { t, tTotal, sNow, visibleDots };
}

function setupTicker() {
  const uSlider = $("#tickerU");
  const aSlider = $("#tickerA");
  const dotSlider = $("#tickerDot");
  const uReadout = $("#tickerUReadout");
  const aReadout = $("#tickerAReadout");
  const dotReadout = $("#tickerDotReadout");
  const output = $("#tickerOutput");
  const avgVal = $("#tickerAvgVal");
  const dxAcVal = $("#tickerDxAcVal");
  const vbVal = $("#tickerVbVal");
  const exactVal = $("#tickerExactVal");
  const insight = $("#tickerInsight");
  const playBtn = $("#tickerPlayBtn");
  const resetBtn = $("#tickerResetBtn");
  const presetBtns = $$("[data-ticker-preset]");
  const canvas = $("#tickerCanvas");

  const presets = {
    ex23: { u: 62.5, a: 0, dot: 4 },
    accel: { u: 20, a: 180, dot: 5 },
    decel: { u: 100, a: -300, dot: 7 },
  };

  const state = {
    playing: false,
    progress: 1,
    lastTs: null,
    dotPixels: [],
  };

  function generateDots() {
    const u = Number(uSlider.value); // cm/s
    const a = Number(aSlider.value); // cm/s^2
    const dots = [{ idx: 0, t: 0, x: 0, v: u }];
    for (let i = 1; i <= 18; i++) {
      const t = i * 0.02;
      const v = u + a * t;
      const x = u * t + 0.5 * a * t * t;
      if (v <= 0.5) break;
      if (i >= 3 && x > 22) break;
      dots.push({ idx: i, t, x, v });
      if (dots.length >= 16) break;
    }
    return { u, a, dots };
  }

  const redraw = setupHiDPICanvas(canvas, (ctx, w, h) => {
    const { u, a, dots } = generateDots();
    const hasInteriorDots = dots.length >= 3;
    const maxB = Math.max(1, dots.length - 2);
    dotSlider.max = String(maxB);
    dotSlider.disabled = !hasInteriorDots;
    const bIdx = hasInteriorDots ? clamp(Math.round(Number(dotSlider.value)), 1, maxB) : 1;
    dotSlider.value = String(bIdx);

    uReadout.textContent = `${fmt(u, 1)} cm/s`;
    aReadout.textContent = `${fmtSigned(a, 0)} cm/s²`;
    dotReadout.textContent = hasInteriorDots ? `จุด ${bIdx} (a=${bIdx - 1}, c=${bIdx + 1})` : "ไม่พอวัด 2 ช่วง";

    const first = dots[0];
    const last = dots[dots.length - 1];
    const vAvgTape = dots.length >= 2
      ? (last.x - first.x) / Math.max(0.02, last.t - first.t)
      : u;

    output.textContent = `50 Hz (1 ช่วง = 0.02 s) | รวม ${dots.length - 1} ช่วงจุด`;
    avgVal.textContent = `${fmt(vAvgTape, 1)} cm/s (${fmt(vAvgTape / 100, 3)} m/s)`;

    let dotA = null;
    let dotB = null;
    let dotC = null;
    let dxAc = 0;
    let vb = 0;
    let vbExact = 0;

    if (hasInteriorDots) {
      dotA = dots[bIdx - 1];
      dotB = dots[bIdx];
      dotC = dots[bIdx + 1];
      dxAc = dotC.x - dotA.x;
      vb = dxAc / 0.04;
      vbExact = dotB.v;
      dxAcVal.textContent = `${fmt(dxAc, 2)} cm`;
      vbVal.textContent = `${fmt(vb, 1)} cm/s (${fmt(vb / 100, 3)} m/s)`;
      exactVal.textContent = `${fmt(vbExact, 1)} cm/s`;

      const spacingTrend = Math.abs(a) < 1e-6
        ? "รถดึงแถบกระดาษไปทางขวา: ระยะห่างระหว่างจุดสม่ำเสมอตลอดแถบ แสดงว่า<strong>ความเร็วคงตัว (a = 0)</strong>"
        : a > 0
          ? "รถดึงแถบกระดาษไปทางขวา: จุดที่เคาะก่อน (ด้านขวา ใกล้รถ) อยู่ชิดกัน ส่วนจุดที่เคาะทีหลัง (ด้านซ้าย ใกล้เครื่องเคาะ) ห่างขึ้น แสดงว่า<strong>รถเคลื่อนที่เร็วขึ้น (+a)</strong>"
          : "รถดึงแถบกระดาษไปทางขวา: จุดที่เคาะก่อน (ด้านขวา ใกล้รถ) อยู่ห่างกัน ส่วนจุดที่เคาะทีหลัง (ด้านซ้าย ใกล้เครื่องเคาะ) ชิดกันลง แสดงว่า<strong>รถเคลื่อนที่ช้าลง (−a)</strong>";
      insight.innerHTML =
        `${spacingTrend} — ความเร็วขณะหนึ่ง ณ จุด b (${bIdx}) หาจากระยะคร่อมจุด a→c (2 ช่วง = 0.04 s): ` +
        `<strong>v<sub>b</sub> = ${fmt(dxAc, 2)} ÷ 0.04 = ${fmt(vb, 1)} cm/s</strong> (ตรงกับค่าทฤษฎี ${fmt(vbExact, 1)} cm/s)`;
    } else {
      dxAcVal.textContent = "—";
      vbVal.textContent = "—";
      exactVal.textContent = "—";
      insight.innerHTML = "รถหยุดก่อนครบ 2 ช่วงจุด (น้อยกว่า 0.04 s) — ลองเพิ่มความเร็วต้น u หรือลดขนาดความหน่วง −a";
    }

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);

    // Physical state at current animation time tNow:
    // Stationary 50 Hz timer at strikerX = tapeLeft (0 cm); trolley pulls tape & existing dots to the right.
    const tTotal = last.t;
    const tNow = state.playing || state.progress < 1 ? state.progress * tTotal : tTotal;
    const tapeState = computeTickerTapeState(u, a, dots, tNow);
    const { sNow, visibleDots } = tapeState;

    const tapeLeft = 92;
    const tapeRight = Math.max(tapeLeft + 180, w - 78);
    const maxCm = Math.max(10, Math.ceil(last.x + 1));
    const mapCmX = (cm) => tapeLeft + (cm / maxCm) * (tapeRight - tapeLeft);

    const tapeY = Math.round(h * 0.37);
    const tapeH = 38;
    const tapeCenterY = tapeY + tapeH / 2;

    // Top-right telemetry status pill
    const statusText = state.playing
      ? `t = ${fmt(tNow, 2)} s | ดึงไปแล้ว ${fmt(sNow, 2)} cm (สโลว์โมชัน)`
      : `t = ${fmt(tNow, 2)} s | ดึงไปแล้ว ${fmt(sNow, 2)} cm`;
    drawBadge(ctx, w - 16, 18, statusText, {
      align: "right",
      bg: "#f4f8fd",
      fg: "#253854",
      border: "#d4e0ee",
      fontSize: 10.5,
    });

    // Paper tape strip: enters from left supply tail through stationary timer (x = 0 cm) up to trolley clip
    const tapeStartX = 12;
    const tapeLeadX = mapCmX(sNow) + 8;
    ctx.fillStyle = "#fffdf3";
    ctx.strokeStyle = "#d8d1b5";
    ctx.lineWidth = 1.5;
    roundRectPath(ctx, tapeStartX, tapeY, Math.max(24, tapeLeadX - tapeStartX), tapeH, 3);
    ctx.fill();
    ctx.stroke();

    // Subtle carbon-paper disc mark at stationary striker position (x = 0 cm)
    ctx.fillStyle = "rgba(33, 48, 71, 0.14)";
    ctx.beginPath();
    ctx.arc(tapeLeft, tapeCenterY, 9, 0, Math.PI * 2);
    ctx.fill();

    // Stationary 50 Hz Timer housing on the left (above incoming tape so strip passes cleanly beneath)
    ctx.fillStyle = "#2b3e5c";
    roundRectPath(ctx, 16, tapeY - 36, 54, 34, 6);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 10px ${FONT_SANS}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("50 Hz", 43, tapeY - 24);
    ctx.fillText("Timer", 43, tapeY - 12);

    // Striker arm vibrating at 50 Hz & striking straight down at fixed x = tapeLeft (0 cm)
    const cyclePhase = (tNow / 0.02) % 1;
    const isStriking = state.playing && (cyclePhase < 0.25 || cyclePhase > 0.88);
    const strikerTipY = state.playing
      ? tapeCenterY - (isStriking ? 0 : 7 * Math.sin(cyclePhase * Math.PI))
      : tapeCenterY - 6;

    ctx.strokeStyle = "#d94a38";
    ctx.lineWidth = 2.8;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(70, tapeY - 22);
    ctx.lineTo(tapeLeft, strikerTipY);
    ctx.stroke();

    ctx.fillStyle = "#d94a38";
    ctx.beginPath();
    ctx.arc(tapeLeft, strikerTipY, 3.2, 0, Math.PI * 2);
    ctx.fill();

    if (isStriking) {
      ctx.strokeStyle = "rgba(217, 74, 56, 0.65)";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(tapeLeft, tapeCenterY, 7, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Clip connecting leading edge of tape to pulling trolley on the right
    ctx.fillStyle = "#48607e";
    roundRectPath(ctx, tapeLeadX - 4, tapeCenterY - 6, 11, 12, 2);
    ctx.fill();

    const trolleyX = tapeLeadX + 27;
    drawCarVector(ctx, trolleyX, tapeY + tapeH - 2, {
      scale: 0.62,
      facing: 1,
      wheelAngle: sNow * 0.9,
      showCenterDot: false,
    });
    ctx.fillStyle = "#5d6a7c";
    ctx.font = `700 10px ${FONT_SANS}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText("รถดึงแถบ →", trolleyX, tapeY - 10);

    // Centimeter ruler below tape (0 cm anchored directly under stationary striker!)
    const rulerY = tapeY + tapeH + 22;
    const stepCm = maxCm > 16 ? 2 : 1;
    drawRulerAxis(ctx, tapeLeft, tapeRight, rulerY, 0, maxCm, stepCm, {
      unit: "cm",
      originVal: 0,
      tickLabelOffset: 15,
      showOriginBadge: false,
    });

    // Moving a-b-c measurement caliper (appears once c has been stamped; glides rightward with the tape)
    const stampedA = hasInteriorDots ? visibleDots.find((d) => d.idx === bIdx - 1) : null;
    const stampedB = hasInteriorDots ? visibleDots.find((d) => d.idx === bIdx) : null;
    const stampedC = hasInteriorDots ? visibleDots.find((d) => d.idx === bIdx + 1) : null;
    if (stampedA && stampedB && stampedC) {
      const xa = mapCmX(stampedA.xPos); // right dot (earlier)
      const xb = mapCmX(stampedB.xPos);
      const xc = mapCmX(stampedC.xPos); // left dot (later)
      ctx.fillStyle = "rgba(15, 140, 141, 0.14)";
      ctx.fillRect(xc, tapeY, xa - xc, tapeH);
      ctx.strokeStyle = "#0f8c8d";
      ctx.lineWidth = 1.8;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(xc, tapeY - 24);
      ctx.lineTo(xc, tapeY + tapeH);
      ctx.moveTo(xa, tapeY - 24);
      ctx.lineTo(xa, tapeY + tapeH);
      ctx.stroke();
      ctx.setLineDash([]);

      // Horizontal caliper span line between xc and xa
      ctx.beginPath();
      ctx.moveTo(xc, tapeY - 18);
      ctx.lineTo(xa, tapeY - 18);
      ctx.stroke();

      const midX = (xc + xa) / 2;
      const topBadgeX = clamp(midX, tapeLeft + 62, tapeRight - 62);
      drawBadge(ctx, topBadgeX, tapeY - 31, `Δx_ac = ${fmt(dxAc, 2)} cm (0.04 s)`, {
        bg: "#e6f8f8",
        fg: "#0f8c8d",
        border: "#0f8c8d",
        fontSize: 10.5,
      });

      const botBadgeX = clamp(xb, tapeLeft + 68, tapeRight - 68);
      drawBadge(ctx, botBadgeX, rulerY + 38, `จุด b = ${bIdx} (v_b = ${fmt(vb, 1)} cm/s)`, {
        bg: "#0f8c8d",
        fg: "#ffffff",
        border: "#0f8c8d",
        fontSize: 10.5,
      });
    }

    // Draw all stamped dots moving smoothly rightward
    state.dotPixels = [];
    visibleDots.forEach((d) => {
      const px = mapCmX(d.xPos);
      const py = tapeCenterY;
      const isA = hasInteriorDots && d.idx === bIdx - 1;
      const isB = hasInteriorDots && d.idx === bIdx;
      const isC = hasInteriorDots && d.idx === bIdx + 1;
      ctx.fillStyle = isB ? "#d94a38" : isA || isC ? "#0f8c8d" : "#172033";
      ctx.beginPath();
      ctx.arc(px, py, isB ? 5.2 : isA || isC ? 4.4 : 3.2, 0, Math.PI * 2);
      ctx.fill();

      if (isA || isB || isC) {
        const tag = isA ? "a" : isB ? "b" : "c";
        ctx.fillStyle = isB ? "#d94a38" : "#0f8c8d";
        ctx.font = `800 10.5px ${FONT_SANS}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        ctx.fillText(tag, px, tapeY - 2);
      } else if (d.idx === 0 && sNow > 0.4) {
        ctx.fillStyle = "#5d6a7c";
        ctx.font = `700 9.5px ${FONT_SANS}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        ctx.fillText("0", px, tapeY - 2);
      }

      if (d.idx >= 1 && d.idx <= dots.length - 2) {
        state.dotPixels.push({ idx: d.idx, px, py });
      }
    });
  });

  canvas.addEventListener("click", (e) => {
    const rect = canvas.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    let best = null;
    let bestDist = 18;
    state.dotPixels.forEach((p) => {
      const d = Math.abs(cx - p.px);
      if (d < bestDist) {
        bestDist = d;
        best = p.idx;
      }
    });
    if (best !== null) {
      dotSlider.value = String(best);
      redraw();
    }
  });

  function tick(ts) {
    if (state.lastTs !== null && state.playing) {
      const dt = Math.min((ts - state.lastTs) / 1000, 0.05);
      const { dots } = generateDots();
      const animDuration = Math.max(1.8, (dots.length - 1) * 0.16);
      state.progress = Math.min(1, state.progress + dt / animDuration);
      if (state.progress >= 1) {
        state.playing = false;
        playBtn.textContent = "▶ ปล่อยรถดึงแถบกระดาษ";
      }
      redraw();
    }
    state.lastTs = ts;
    requestAnimationFrame(tick);
  }

  [uSlider, aSlider, dotSlider].forEach((el) =>
    el.addEventListener("input", () => {
      if (el !== dotSlider) presetBtns.forEach((b) => b.classList.remove("active"));
      if (el !== dotSlider || state.playing) {
        state.playing = false;
        state.progress = 1;
        playBtn.textContent = "▶ ปล่อยรถดึงแถบกระดาษ";
      }
      redraw();
    })
  );

  presetBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      presetBtns.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const p = presets[btn.dataset.tickerPreset];
      uSlider.value = String(p.u);
      aSlider.value = String(p.a);
      dotSlider.value = String(p.dot);
      state.playing = true;
      state.progress = 0;
      playBtn.textContent = "⏸ หยุด";
      redraw();
    });
  });

  playBtn.addEventListener("click", () => {
    if (state.playing) {
      state.playing = false;
      playBtn.textContent = "▶ จำลองต่อ";
    } else {
      if (state.progress >= 1 - 1e-4) {
        state.progress = 0;
      }
      state.playing = true;
      playBtn.textContent = "⏸ หยุด";
    }
    redraw();
  });

  resetBtn.addEventListener("click", () => {
    state.playing = false;
    state.progress = 1;
    playBtn.textContent = "▶ ปล่อยรถดึงแถบกระดาษ";
    redraw();
  });

  requestAnimationFrame(tick);
  return redraw;
}

function setupVelocityTabs(speedRedraw, tickerRedraw) {
  const tabs = $$("[data-vel-tab]");
  const calcPane = $("#velPaneCalc");
  const tickerPane = $("#velPaneTicker");

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      tabs.forEach((t) => t.classList.remove("active"));
      tab.classList.add("active");
      const isCalc = tab.dataset.velTab === "calc";
      calcPane.hidden = !isCalc;
      tickerPane.hidden = isCalc;
      if (isCalc) speedRedraw();
      else tickerRedraw();
    });
  });
}

// ===================================================
// 2.4 Acceleration & Direction Lab
// ===================================================

function diagnoseAcceleration(vi, vf, dt) {
  const safeDt = Math.max(0.1, dt);
  const a = cleanZero((vf - vi) / safeDt);

  if (Math.abs(a) < 1e-6) {
    return {
      a: 0,
      tStop: null,
      tone: "info",
      shortLabel: "ความเร็วคงตัว (a = 0)",
      detail: `ความเร็วคงเดิมตลอดช่วง (${fmtSigned(vi)} m/s) ไม่มีความเร่ง`,
    };
  }
  if (Math.abs(vi) < 1e-6) {
    const dir = a > 0 ? "+x (ขวา)" : "−x (ซ้าย)";
    return {
      a,
      tStop: null,
      tone: "success",
      shortLabel: `เริ่มจากหยุดนิ่ง → เร่งไปทาง ${dir}`,
      detail: `วัตถุเริ่มจากหยุดนิ่งแล้วเร็วขึ้นในทิศ ${dir} จนมีความเร็วปลาย ${fmtSigned(vf)} m/s`,
    };
  }
  if (vi * vf < 0) {
    const tStop = -vi / a;
    const toDir = vf > 0 ? "+x (ขวา)" : "−x (ซ้าย)";
    return {
      a,
      tStop,
      tone: "warn",
      shortLabel: `ช้าลงแล้วกลับทิศ (ที่ t = ${fmt(tStop)} s)`,
      detail: `ช่วงแรก v กับ a ทิศตรงข้ามกัน (ช้าลงจน v = 0 ที่ t = ${fmt(tStop)} s) จากนั้นเร่งกลับทิศไปทาง ${toDir}`,
    };
  }
  if (vi * a > 0) {
    const dir = a > 0 ? "บวก (+x)" : "ลบ (−x)";
    return {
      a,
      tStop: null,
      tone: "success",
      shortLabel: `เร็วขึ้น! (v และ a ทิศ${dir}เดียวกัน)`,
      detail: `ความเร็วและอัตราเร่งมีเครื่องหมายเดียวกัน (${dir}) ขนาดความเร็วจึงเพิ่มขึ้นจาก ${fmt(Math.abs(vi))} เป็น ${fmt(Math.abs(vf))} m/s`,
    };
  }
  const vDir = vi > 0 ? "+x" : "−x";
  const aDir = a > 0 ? "+x" : "−x";
  return {
    a,
    tStop: Math.abs(vf) < 1e-6 ? safeDt : null,
    tone: "warn",
    shortLabel: `ช้าลง! (v ทิศ ${vDir} ตรงข้ามกับ a ทิศ ${aDir})`,
    detail: `ความเร็วทิศ ${vDir} สวนทางกับความเร่งทิศ ${aDir} ขนาดความเร็วจึงลดลงจาก ${fmt(Math.abs(vi))} เหลือ ${fmt(Math.abs(vf))} m/s`,
  };
}

function setupAcceleration() {
  const viIn = $("#viInput");
  const vfIn = $("#vfInput");
  const dtIn = $("#dtInput");
  const output = $("#accelOutput");
  const insight = $("#accelInsight");
  const playBtn = $("#accelPlayBtn");
  const resetBtn = $("#accelResetBtn");
  const strobeChk = $("#accelStrobe");
  const presetBtns = $$("[data-accel-preset]");
  const canvas = $("#accelCanvas");

  const presets = {
    pos_fast: { vi: 2, vf: 14, dt: 6 },
    pos_slow: { vi: 12, vf: 2, dt: 5 },
    neg_fast: { vi: -2, vf: -14, dt: 6 },
    neg_slow: { vi: -12, vf: -2, dt: 5 },
    turn: { vi: 8, vf: -8, dt: 4 },
  };

  const state = {
    playing: false,
    t: 0,
    lastTs: null,
    wheelAngle: 0,
    prevX: 0,
  };

  const redraw = setupHiDPICanvas(canvas, (ctx, w, h) => {
    const vi = Number(viIn.value) || 0;
    const vf = Number(vfIn.value) || 0;
    const dt = Math.max(0.1, Number(dtIn.value) || 0.1);
    const diag = diagnoseAcceleration(vi, vf, dt);
    const a = diag.a;

    const tNow = clamp(state.t, 0, dt);
    const xEnd = vi * dt + 0.5 * a * dt * dt;
    const xTurn = diag.tStop !== null && diag.tStop > 0 && diag.tStop < dt
      ? vi * diag.tStop + 0.5 * a * diag.tStop * diag.tStop
      : null;

    const xNow = vi * tNow + 0.5 * a * tNow * tNow;
    const vNow = vi + a * tNow;

    output.textContent = `a = ${fmtSigned(a)} m/s²  |  ${diag.shortLabel}`;
    insight.className = `sim-callout ${diag.tone}`;
    insight.innerHTML = `<strong>${diag.shortLabel}</strong> — ${diag.detail} (Δx รวม = ${fmtSigned(xEnd)} m)`;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);

    // Speed magnitude bar HUD at top
    const maxSpd = Math.max(1, Math.abs(vi), Math.abs(vf));
    ctx.fillStyle = "#f7fbff";
    roundRectPath(ctx, 14, 10, w - 28, 36, 8);
    ctx.fill();
    ctx.strokeStyle = "#dce5ef";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = "#5d6a7c";
    ctx.font = `700 11.5px ${FONT_SANS}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(`เวลา ${fmt(tNow)} / ${fmt(dt, 1)} s`, 24, 28);

    const hudBarX = 148;
    const hudBarMax = Math.max(60, w - 310);
    const spdW = Math.max(4, (Math.abs(vNow) / maxSpd) * hudBarMax);
    ctx.fillStyle = "#0f8c8d";
    roundRectPath(ctx, hudBarX, 22, spdW, 12, 6);
    ctx.fill();
    ctx.fillStyle = "#095e5f";
    ctx.textAlign = "right";
    ctx.fillText(`อัตราเร็ว |v| = ${fmt(Math.abs(vNow))} m/s`, w - 24, 28);

    // Axis bounds
    const minX = Math.min(0, xEnd, xTurn ?? 0);
    const maxX = Math.max(0, xEnd, xTurn ?? 0);
    const bounds = niceScale(minX - 1, maxX + 1, 7);
    const left = Math.max(46, w * 0.08);
    const right = w - Math.max(46, w * 0.08);
    const roadY = h * 0.72;

    const mapX = drawRulerAxis(ctx, left, right, roadY + 10, bounds.min, bounds.max, bounds.step, {
      unit: "m",
      originVal: 0,
      tickLabelOffset: 16,
    });

    // Turnaround flag
    if (xTurn !== null) {
      const tx = mapX(xTurn);
      ctx.strokeStyle = "#d99018";
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(tx, roadY - 50);
      ctx.lineTo(tx, roadY + 10);
      ctx.stroke();
      ctx.setLineDash([]);
      drawBadge(ctx, tx, roadY + 42, `จุดกลับทิศ (t=${fmt(diag.tStop, 1)} s)`, {
        bg: "#fff6e5",
        fg: "#8a5200",
        border: "#f0c987",
        fontSize: 10.5,
      });
    }

    // Strobe ghosts
    if (strobeChk.checked) {
      const steps = 6;
      for (let i = 0; i <= steps; i++) {
        const ti = (i / steps) * dt;
        if (ti > tNow + 1e-6 && state.playing) continue;
        if (state.t === 0 && !state.playing) {
          // When stopped at t=0, show full strobe preview across [0, dt]
        } else if (ti > tNow + 1e-6) {
          continue;
        }
        const xi = vi * ti + 0.5 * a * ti * ti;
        const px = mapX(xi);
        ctx.fillStyle = "rgba(34, 103, 199, 0.18)";
        ctx.beginPath();
        ctx.arc(px, roadY - 12, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(34, 103, 199, 0.45)";
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }

    const carX = mapX(xNow);
    const facing = Math.abs(vNow) > 0.05 ? (vNow >= 0 ? 1 : -1) : (a >= 0 ? 1 : -1);
    drawCarVector(ctx, carX, roadY, { scale: 0.92, facing, wheelAngle: state.wheelAngle });

    // Live v & a vectors above car
    const maxA = Math.max(1, Math.abs(a));
    const vArrowPx = (vNow / maxSpd) * 95;
    const aArrowPx = (a / maxA) * 60 * (Math.abs(a) < 1e-6 ? 0 : 1);

    drawVectorArrow(ctx, carX, roadY - 50, carX + vArrowPx, roadY - 50, "#0f8c8d", {
      lineWidth: 3.2,
      label: `v = ${fmtSigned(vNow, 1)} m/s`,
      labelOffset: -13,
      badgeBg: "#e6f8f8",
    });
    drawVectorArrow(ctx, carX, roadY - 82, carX + aArrowPx, roadY - 82, "#d94a38", {
      lineWidth: 3.2,
      label: `a = ${fmtSigned(a, 1)} m/s²`,
      labelOffset: -13,
      badgeBg: "#fff1ef",
    });
  });

  function tick(ts) {
    if (state.lastTs !== null && state.playing) {
      const frameDt = Math.min((ts - state.lastTs) / 1000, 0.05);
      const vi = Number(viIn.value) || 0;
      const vf = Number(vfIn.value) || 0;
      const dt = Math.max(0.1, Number(dtIn.value) || 0.1);
      const a = (vf - vi) / dt;
      state.t = Math.min(dt, state.t + frameDt);
      const xNow = vi * state.t + 0.5 * a * state.t * state.t;
      state.wheelAngle += (xNow - state.prevX) * 0.6;
      state.prevX = xNow;
      if (state.t >= dt) {
        state.playing = false;
        playBtn.textContent = "▶ เล่น";
      }
      redraw();
    }
    state.lastTs = ts;
    requestAnimationFrame(tick);
  }

  [viIn, vfIn, dtIn].forEach((input) =>
    input.addEventListener("input", () => {
      presetBtns.forEach((b) => b.classList.remove("active"));
      state.playing = false;
      state.t = 0;
      playBtn.textContent = "▶ เล่น";
      redraw();
    })
  );

  presetBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      presetBtns.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const p = presets[btn.dataset.accelPreset];
      viIn.value = String(p.vi);
      vfIn.value = String(p.vf);
      dtIn.value = String(p.dt);
      state.playing = true;
      state.t = 0;
      state.prevX = 0;
      playBtn.textContent = "⏸ หยุด";
      redraw();
    });
  });

  playBtn.addEventListener("click", () => {
    const dt = Math.max(0.1, Number(dtIn.value) || 0.1);
    if (state.playing) {
      state.playing = false;
      playBtn.textContent = "▶ เล่นต่อ";
    } else {
      if (state.t >= dt) {
        state.t = 0;
        state.prevX = 0;
      }
      state.playing = true;
      playBtn.textContent = "⏸ หยุด";
    }
    redraw();
  });

  resetBtn.addEventListener("click", () => {
    state.playing = false;
    state.t = 0;
    state.prevX = 0;
    state.wheelAngle = 0;
    playBtn.textContent = "▶ เล่น";
    redraw();
  });

  strobeChk.addEventListener("change", redraw);
  requestAnimationFrame(tick);
}

// ===================================================
// 2.5 Synchronized 3-Graph & Track Lab
// ===================================================

function calcMotionDistance(u, a, t) {
  const x0Disp = u * t + 0.5 * a * t * t;
  if (Math.abs(a) < 1e-9) return Math.abs(x0Disp);
  const tTurn = -u / a;
  if (tTurn > 1e-9 && tTurn < t - 1e-9) {
    const xTurn = u * tTurn + 0.5 * a * tTurn * tTurn;
    return Math.abs(xTurn) + Math.abs(x0Disp - xTurn);
  }
  return Math.abs(x0Disp);
}

function setupGraphs() {
  const x0Slider = $("#x0Slider");
  const uSlider = $("#uSlider");
  const aSlider = $("#aSlider");
  const tMaxSelect = $("#tMaxSelect");
  const timeSlider = $("#graphTimeSlider");
  const timeReadout = $("#graphTimeReadout");
  const playBtn = $("#graphPlayBtn");
  const resetBtn = $("#graphResetBtn");
  const speedBtns = $$("[data-graph-speed]");
  const presetBtns = $$("[data-graph-preset]");
  const tabBtns = $$(".tabs .tab");
  const tangentChk = $("#graphShowTangent");
  const areaChk = $("#graphShowArea");
  const vecChk = $("#graphShowVectors");
  const trackCanvas = $("#graphTrackCanvas");
  const graphCanvas = $("#graphCanvas");
  const hint = $("#graphHint");

  const telT = $("#gTelT");
  const telX = $("#gTelX");
  const telDx = $("#gTelDx");
  const telDist = $("#gTelDist");
  const telV = $("#gTelV");
  const telA = $("#gTelA");

  const presets = {
    constV: { x0: -6, u: 2, a: 0, tMax: 8 },
    accel: { x0: -8, u: 0, a: 1, tMax: 8 },
    turn: { x0: -2, u: 6, a: -2, tMax: 8 },
    revAccel: { x0: 8, u: -1, a: -1, tMax: 6 },
    freefall: { x0: 0, u: 12, a: -9.8, tMax: 4 },
  };

  const state = {
    graphType: "all",
    t: Number(timeSlider.value),
    playing: false,
    speed: 1,
    lastTs: null,
    scrubbing: false,
    plotBounds: { left: 54, right: 400 },
  };

  function getParams() {
    return {
      x0: Number(x0Slider.value),
      u: Number(uSlider.value),
      a: Number(aSlider.value),
      tMax: Number(tMaxSelect.value) || 8,
    };
  }

  function updateTelemetry(p, t) {
    const x = p.x0 + p.u * t + 0.5 * p.a * t * t;
    const dx = x - p.x0;
    const dist = calcMotionDistance(p.u, p.a, t);
    const v = p.u + p.a * t;

    $("#x0Readout").textContent = fmtSigned(p.x0, 1);
    $("#uReadout").textContent = fmtSigned(p.u, 1);
    $("#aReadout").textContent = fmtSigned(p.a, 2);
    timeReadout.textContent = `${fmt(t)} s`;

    telT.textContent = `${fmt(t)} s`;
    telX.textContent = `${fmtSigned(x)} m`;
    telDx.textContent = `${fmtSigned(dx)} m`;
    telDist.textContent = `${fmt(dist)} m`;
    telV.textContent = `${fmtSigned(v)} m/s`;
    telA.textContent = `${fmtSigned(p.a)} m/s²`;

    const tTurn = Math.abs(p.a) > 1e-9 ? -p.u / p.a : null;
    if (tTurn !== null && tTurn > 0.02 && tTurn < p.tMax - 0.02) {
      hint.innerHTML =
        `วัตถุ<strong>กลับทิศที่ t = ${fmt(tTurn)} s</strong> (กราฟ v-t ตัดแกนเวลา และกราฟ x-t มีความชันเป็น 0 ชั่วขณะ) ` +
        `| พื้นที่ใต้กราฟ v-t ช่วง 0–${fmt(t)} s = <strong>${fmtSigned(dx)} m</strong> = การกระจัด Δx`;
    } else if (Math.abs(p.a) < 1e-6) {
      hint.innerHTML =
        `ความเร่ง a = 0 → กราฟ x-t เป็น<strong>เส้นตรง</strong>, กราฟ v-t <strong>ขนานแกนเวลา</strong> (v = ${fmtSigned(p.u, 1)} m/s คงตัว)`;
    } else {
      const sameDir = p.u * p.a >= 0;
      hint.innerHTML =
        `${sameDir ? "ความเร็วและความเร่งทิศเดียวกัน → เร็วขึ้น" : "ความเร็วและความเร่งทิศตรงข้าม → ช้าลง"} ` +
        `| พื้นที่ใต้กราฟ v-t = Δx (${fmtSigned(dx)} m) และพื้นที่ใต้กราฟ a-t = Δv (${fmtSigned(v - p.u)} m/s)`;
    }
  }

  const redrawTrack = setupHiDPICanvas(trackCanvas, (ctx, w, h) => {
    const p = getParams();
    const t = clamp(state.t, 0, p.tMax);
    const xNow = p.x0 + p.u * t + 0.5 * p.a * t * t;
    const vNow = p.u + p.a * t;
    const xEnd = p.x0 + p.u * p.tMax + 0.5 * p.a * p.tMax * p.tMax;
    const tTurn = Math.abs(p.a) > 1e-9 ? -p.u / p.a : null;
    const xTurn = tTurn !== null && tTurn > 0 && tTurn < p.tMax
      ? p.x0 + p.u * tTurn + 0.5 * p.a * tTurn * tTurn
      : null;

    const minX = Math.min(0, p.x0, xEnd, xTurn ?? p.x0);
    const maxX = Math.max(0, p.x0, xEnd, xTurn ?? p.x0);
    const bounds = niceScale(minX - 1, maxX + 1, 7);

    ctx.fillStyle = "#f9fcff";
    ctx.fillRect(0, 0, w, h);

    const left = Math.max(44, w * 0.08);
    const right = w - Math.max(44, w * 0.08);
    const roadY = h * 0.72;
    const mapX = drawRulerAxis(ctx, left, right, roadY + 8, bounds.min, bounds.max, bounds.step, {
      unit: "m",
      originVal: 0,
      tickLabelOffset: 14,
    });

    // Strobe dots up to t
    const nDots = Math.min(10, Math.floor(t / Math.max(0.4, p.tMax / 10)));
    for (let i = 0; i <= nDots; i++) {
      const ti = i * Math.max(0.4, p.tMax / 10);
      const xi = p.x0 + p.u * ti + 0.5 * p.a * ti * ti;
      ctx.fillStyle = "rgba(34, 103, 199, 0.28)";
      ctx.beginPath();
      ctx.arc(mapX(xi), roadY - 10, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Start marker
    const x0Px = mapX(p.x0);
    ctx.strokeStyle = "#8aa2bc";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(x0Px, roadY - 26);
    ctx.lineTo(x0Px, roadY + 8);
    ctx.stroke();
    ctx.setLineDash([]);

    const carPx = mapX(xNow);
    const facing = Math.abs(vNow) > 0.05 ? (vNow >= 0 ? 1 : -1) : (p.u >= 0 ? 1 : -1);
    drawCarVector(ctx, carPx, roadY, { scale: 0.78, facing });

    if (vecChk.checked) {
      const maxSpd = Math.max(2, Math.abs(p.u), Math.abs(p.u + p.a * p.tMax));
      const vPx = (vNow / maxSpd) * 75;
      drawVectorArrow(ctx, carPx, roadY - 38, carPx + vPx, roadY - 38, "#0f8c8d", {
        lineWidth: 2.6,
        headLen: 8,
        label: `v = ${fmtSigned(vNow, 1)}`,
        labelOffset: -11,
        badgeBg: "#e6f8f8",
      });
      if (Math.abs(p.a) > 1e-6) {
        const aPx = (p.a / Math.max(2, Math.abs(p.a))) * 46;
        drawVectorArrow(ctx, carPx, roadY - 62, carPx + aPx, roadY - 62, "#d94a38", {
          lineWidth: 2.6,
          headLen: 8,
          label: `a = ${fmtSigned(p.a, 1)}`,
          labelOffset: -11,
          badgeBg: "#fff1ef",
        });
      }
    }
  });

  function drawSubPlot(ctx, box, type, p, tNow) {
    const { x: bx, y: by, w: bw, h: bh } = box;
    const valFn = (t) => {
      if (type === "x") return p.x0 + p.u * t + 0.5 * p.a * t * t;
      if (type === "v") return p.u + p.a * t;
      return p.a;
    };

    const samples = [];
    let minY = 0;
    let maxY = 0;
    for (let i = 0; i <= 120; i++) {
      const ti = (i / 120) * p.tMax;
      const yi = valFn(ti);
      samples.push({ t: ti, y: yi });
      if (yi < minY) minY = yi;
      if (yi > maxY) maxY = yi;
    }
    const yScale = niceScale(minY, maxY, state.graphType === "all" ? 4 : 6);
    const pL = bx + 54;
    const pR = bx + bw - 18;
    const pT = by + 22;
    const pB = by + bh - 24;
    state.plotBounds = { left: pL, right: pR };

    const xMap = (t) => pL + (t / p.tMax) * (pR - pL);
    const yMap = (y) => pB - ((y - yScale.min) / (yScale.max - yScale.min)) * (pB - pT);

    // Horizontal grid & ticks
    ctx.font = `600 10.5px ${FONT_MONO}`;
    ctx.textBaseline = "middle";
    const yTicks = Math.round((yScale.max - yScale.min) / yScale.step);
    for (let i = 0; i <= yTicks; i++) {
      const yv = cleanZero(yScale.min + i * yScale.step);
      const py = yMap(yv);
      const isZero = Math.abs(yv) < 1e-6;
      ctx.strokeStyle = isZero ? "#9eb3c9" : "#ebf1f7";
      ctx.lineWidth = isZero ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(pL, py);
      ctx.lineTo(pR, py);
      ctx.stroke();

      ctx.fillStyle = isZero ? "#172033" : "#5d6a7c";
      ctx.textAlign = "right";
      ctx.fillText(formatTickValue(yv, yScale.step).replace("-", "\u2212"), pL - 6, py);
    }

    // Vertical time grid
    const tStep = p.tMax >= 10 ? 2 : 1;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (let ti = 0; ti <= p.tMax + 1e-6; ti += tStep) {
      const px = xMap(ti);
      ctx.strokeStyle = "#ebf1f7";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px, pT);
      ctx.lineTo(px, pB);
      ctx.stroke();
      ctx.fillStyle = "#5d6a7c";
      ctx.fillText(String(ti), px, pB + 4);
    }

    // Shaded signed area under v-t or a-t up to tNow
    if (areaChk.checked && (type === "v" || type === "a") && tNow > 0.01) {
      const zeroY = yMap(0);
      const nFill = 60;
      for (let i = 0; i < nFill; i++) {
        const t0 = (i / nFill) * tNow;
        const t1 = ((i + 1) / nFill) * tNow;
        const y0 = valFn(t0);
        const y1 = valFn(t1);
        const mid = (y0 + y1) / 2;
        ctx.fillStyle = mid >= 0 ? "rgba(34, 103, 199, 0.16)" : "rgba(217, 74, 56, 0.15)";
        ctx.beginPath();
        ctx.moveTo(xMap(t0), zeroY);
        ctx.lineTo(xMap(t0), yMap(y0));
        ctx.lineTo(xMap(t1), yMap(y1));
        ctx.lineTo(xMap(t1), zeroY);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Axes border lines
    ctx.strokeStyle = "#172033";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(pL, pT);
    ctx.lineTo(pL, pB);
    ctx.lineTo(pR, pB);
    ctx.stroke();

    // Curve
    const color = type === "x" ? "#2267c7" : type === "v" ? "#0f8c8d" : "#d94a38";
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.8;
    ctx.lineJoin = "round";
    ctx.beginPath();
    samples.forEach((pt, idx) => {
      const px = xMap(pt.t);
      const py = yMap(pt.y);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();

    // Tangent line on x-t
    if (type === "x" && tangentChk.checked) {
      const xNow = valFn(tNow);
      const slope = p.u + p.a * tNow;
      const dtTan = p.tMax * 0.14;
      const tA = Math.max(0, tNow - dtTan);
      const tB = Math.min(p.tMax, tNow + dtTan);
      const yA = xNow + slope * (tA - tNow);
      const yB = xNow + slope * (tB - tNow);
      ctx.strokeStyle = "#0f8c8d";
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(xMap(tA), clamp(yMap(yA), pT, pB));
      ctx.lineTo(xMap(tB), clamp(yMap(yB), pT, pB));
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Turnaround / zero-crossing dot on x-t and v-t
    if (Math.abs(p.a) > 1e-9) {
      const tTurn = -p.u / p.a;
      if (tTurn > 0.02 && tTurn < p.tMax - 0.02 && (type === "x" || type === "v")) {
        const yTurn = valFn(tTurn);
        ctx.fillStyle = "#e89b24";
        ctx.beginPath();
        ctx.arc(xMap(tTurn), yMap(yTurn), 4.5, 0, Math.PI * 2);
        ctx.fill();
        if (state.graphType !== "all") {
          drawBadge(ctx, xMap(tTurn), yMap(yTurn) - 16, `กลับทิศ t=${fmt(tTurn, 2)} s`, {
            bg: "#fff6e5",
            fg: "#8a5200",
            border: "#f0c987",
            fontSize: 10.5,
          });
        }
      }
    }

    // Playhead vertical line + current point dot
    const curX = xMap(tNow);
    const curVal = valFn(tNow);
    const curY = yMap(curVal);
    ctx.strokeStyle = "rgba(15, 39, 79, 0.35)";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(curX, pT);
    ctx.lineTo(curX, pB);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(curX, curY, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Title & live badge
    const title = type === "x" ? "x (m)" : type === "v" ? "v (m/s)" : "a (m/s²)";
    const unit = type === "x" ? "m" : type === "v" ? "m/s" : "m/s²";
    ctx.fillStyle = color;
    ctx.font = `800 12px ${FONT_SANS}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(title, pL + 6, by + 4);

    let badgeText = `${fmtSigned(curVal)} ${unit}`;
    if (areaChk.checked && type === "v" && tNow > 0.01) {
      const areaDx = p.u * tNow + 0.5 * p.a * tNow * tNow;
      badgeText += ` | พื้นที่ Δx = ${fmtSigned(areaDx)} m`;
    } else if (areaChk.checked && type === "a" && tNow > 0.01) {
      badgeText += ` | พื้นที่ Δv = ${fmtSigned(p.a * tNow)} m/s`;
    } else if (tangentChk.checked && type === "x") {
      badgeText += ` | ความชัน v = ${fmtSigned(p.u + p.a * tNow)} m/s`;
    }
    drawBadge(ctx, pR, by + 11, badgeText, {
      align: "right",
      bg: "#f7fbff",
      fg: color,
      border: "rgba(15, 39, 79, 0.16)",
      fontSize: 10.5,
    });
  }

  const redrawGraph = setupHiDPICanvas(graphCanvas, (ctx, w, h) => {
    const p = getParams();
    const tNow = clamp(state.t, 0, p.tMax);
    updateTelemetry(p, tNow);

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);

    if (state.graphType === "all") {
      const gap = 8;
      const rowH = (h - gap * 2 - 8) / 3;
      drawSubPlot(ctx, { x: 0, y: 4, w, h: rowH }, "x", p, tNow);
      drawSubPlot(ctx, { x: 0, y: 4 + rowH + gap, w, h: rowH }, "v", p, tNow);
      drawSubPlot(ctx, { x: 0, y: 4 + (rowH + gap) * 2, w, h: rowH }, "a", p, tNow);
    } else {
      drawSubPlot(ctx, { x: 0, y: 6, w, h: h - 12 }, state.graphType, p, tNow);
    }
  });

  function redrawAll() {
    redrawTrack();
    redrawGraph();
  }

  function scrubFromPointer(clientX) {
    const rect = graphCanvas.getBoundingClientRect();
    const px = clientX - rect.left;
    const { left, right } = state.plotBounds;
    const tMax = Number(tMaxSelect.value) || 8;
    const frac = clamp((px - left) / Math.max(10, right - left), 0, 1);
    state.t = Math.round(frac * tMax * 20) / 20;
    timeSlider.value = String(state.t);
    redrawAll();
  }

  graphCanvas.style.cursor = "ew-resize";
  graphCanvas.addEventListener("pointerdown", (e) => {
    state.scrubbing = true;
    state.playing = false;
    playBtn.textContent = "▶ เล่น";
    graphCanvas.setPointerCapture(e.pointerId);
    scrubFromPointer(e.clientX);
  });
  graphCanvas.addEventListener("pointermove", (e) => {
    if (!state.scrubbing) return;
    scrubFromPointer(e.clientX);
  });
  const endScrub = () => {
    state.scrubbing = false;
  };
  graphCanvas.addEventListener("pointerup", endScrub);
  graphCanvas.addEventListener("pointercancel", endScrub);

  function tick(ts) {
    if (state.lastTs !== null && state.playing) {
      const dt = Math.min((ts - state.lastTs) / 1000, 0.05) * state.speed;
      const tMax = Number(tMaxSelect.value) || 8;
      state.t = Math.min(tMax, state.t + dt);
      timeSlider.value = String(state.t);
      if (state.t >= tMax) {
        state.playing = false;
        playBtn.textContent = "▶ เล่น";
      }
      redrawAll();
    }
    state.lastTs = ts;
    requestAnimationFrame(tick);
  }

  tabBtns.forEach((tab) => {
    tab.addEventListener("click", () => {
      tabBtns.forEach((b) => b.classList.remove("active"));
      tab.classList.add("active");
      state.graphType = tab.dataset.graph;
      redrawAll();
    });
  });

  [x0Slider, uSlider, aSlider].forEach((input) =>
    input.addEventListener("input", () => {
      presetBtns.forEach((b) => b.classList.remove("active"));
      redrawAll();
    })
  );

  tMaxSelect.addEventListener("change", () => {
    const tMax = Number(tMaxSelect.value) || 8;
    timeSlider.max = String(tMax);
    state.t = clamp(state.t, 0, tMax);
    timeSlider.value = String(state.t);
    redrawAll();
  });

  timeSlider.addEventListener("input", () => {
    state.playing = false;
    playBtn.textContent = "▶ เล่น";
    state.t = Number(timeSlider.value);
    redrawAll();
  });

  [tangentChk, areaChk, vecChk].forEach((chk) => chk.addEventListener("change", redrawAll));

  speedBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      speedBtns.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.speed = Number(btn.dataset.graphSpeed) || 1;
    });
  });

  presetBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      presetBtns.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const p = presets[btn.dataset.graphPreset];
      x0Slider.value = String(p.x0);
      uSlider.value = String(p.u);
      aSlider.value = String(p.a);
      tMaxSelect.value = String(p.tMax);
      timeSlider.max = String(p.tMax);
      state.t = p.tMax * 0.4;
      timeSlider.value = String(state.t);
      redrawAll();
    });
  });

  playBtn.addEventListener("click", () => {
    const tMax = Number(tMaxSelect.value) || 8;
    if (state.playing) {
      state.playing = false;
      playBtn.textContent = "▶ เล่นต่อ";
    } else {
      if (state.t >= tMax) state.t = 0;
      state.playing = true;
      playBtn.textContent = "⏸ หยุด";
    }
    redrawAll();
  });

  resetBtn.addEventListener("click", () => {
    state.playing = false;
    state.t = 0;
    timeSlider.value = "0";
    playBtn.textContent = "▶ เล่น";
    redrawAll();
  });

  requestAnimationFrame(tick);
}

// ===================================================
// 2.6 Equations of Motion Solver (All 10 3-of-5 Cases)
// ===================================================

function solveKinematics(knownMap) {
  const keys = Object.keys(knownMap);
  if (keys.length !== 3) {
    return { ok: false, error: "กรุณาเลือกตัวแปรที่ทราบค่าให้ครบ 3 ตัวแปร" };
  }
  const has = (k) => Object.prototype.hasOwnProperty.call(knownMap, k);
  const { u, v, a, t, dx } = knownMap;

  for (const k of keys) {
    if (!Number.isFinite(knownMap[k])) {
      return { ok: false, error: `กรุณากรอกค่าตัวเลขที่ถูกต้องสำหรับ ${k}` };
    }
  }
  if (has("t") && t < 0) {
    return { ok: false, error: "เวลา t ต้องไม่ติดลบ (t ≥ 0 s)" };
  }

  const eps = 1e-9;

  // Case 1: {u, a, t}
  if (has("u") && has("a") && has("t")) {
    const resV = cleanZero(u + a * t);
    const resDx = cleanZero(u * t + 0.5 * a * t * t);
    return {
      ok: true,
      solutions: [{ u, v: resV, a, t, dx: resDx }],
      steps: [
        `จาก \\(v = u + at = (${fmt(u)}) + (${fmt(a)})(${fmt(t)}) = ${fmtSigned(resV)}\\,\\text{m/s}\\)`,
        `จาก \\(\\Delta x = ut + \\tfrac{1}{2}at^2 = (${fmt(u)})(${fmt(t)}) + \\tfrac{1}{2}(${fmt(a)})(${fmt(t)})^2 = ${fmtSigned(resDx)}\\,\\text{m}\\)`,
      ],
    };
  }

  // Case 2: {v, a, t}
  if (has("v") && has("a") && has("t")) {
    const resU = cleanZero(v - a * t);
    const resDx = cleanZero(v * t - 0.5 * a * t * t);
    return {
      ok: true,
      solutions: [{ u: resU, v, a, t, dx: resDx }],
      steps: [
        `จาก \\(v = u + at \\Rightarrow u = v - at = (${fmt(v)}) - (${fmt(a)})(${fmt(t)}) = ${fmtSigned(resU)}\\,\\text{m/s}\\)`,
        `จาก \\(\\Delta x = vt - \\tfrac{1}{2}at^2 = ${fmtSigned(resDx)}\\,\\text{m}\\)`,
      ],
    };
  }

  // Case 3: {u, v, t}
  if (has("u") && has("v") && has("t")) {
    if (Math.abs(t) < eps) {
      if (Math.abs(v - u) > eps) {
        return { ok: false, error: "เมื่อ t = 0 s ความเร็วต้นและปลายต้องเท่ากัน (u = v)" };
      }
      return { ok: false, error: "เมื่อ t = 0 s ไม่สามารถหาค่าความเร่ง a ได้ (Δv/0)" };
    }
    const resA = cleanZero((v - u) / t);
    const resDx = cleanZero(0.5 * (u + v) * t);
    return {
      ok: true,
      solutions: [{ u, v, a: resA, t, dx: resDx }],
      steps: [
        `จาก \\(a = \\dfrac{v - u}{t} = \\dfrac{(${fmt(v)}) - (${fmt(u)})}{${fmt(t)}} = ${fmtSigned(resA)}\\,\\text{m/s}^2\\)`,
        `จาก \\(\\Delta x = \\left(\\dfrac{u + v}{2}\\right)t = \\left(\\dfrac{${fmt(u)} + ${fmt(v)}}{2}\\right)(${fmt(t)}) = ${fmtSigned(resDx)}\\,\\text{m}\\)`,
      ],
    };
  }

  // Case 4: {u, t, dx}
  if (has("u") && has("t") && has("dx")) {
    if (Math.abs(t) < eps) {
      return { ok: false, error: "เมื่อ t = 0 s ไม่สามารถแก้หาความเร่ง a จาก Δx ได้" };
    }
    const resA = cleanZero((2 * (dx - u * t)) / (t * t));
    const resV = cleanZero(u + resA * t);
    return {
      ok: true,
      solutions: [{ u, v: resV, a: resA, t, dx }],
      steps: [
        `จาก \\(\\Delta x = ut + \\tfrac{1}{2}at^2 \\Rightarrow a = \\dfrac{2(\\Delta x - ut)}{t^2} = ${fmtSigned(resA)}\\,\\text{m/s}^2\\)`,
        `จาก \\(v = u + at = ${fmtSigned(resV)}\\,\\text{m/s}\\)`,
      ],
    };
  }

  // Case 5: {v, t, dx}
  if (has("v") && has("t") && has("dx")) {
    if (Math.abs(t) < eps) {
      return { ok: false, error: "เมื่อ t = 0 s ไม่สามารถแก้หาความเร่ง a จาก Δx ได้" };
    }
    const resA = cleanZero((2 * (v * t - dx)) / (t * t));
    const resU = cleanZero(v - resA * t);
    return {
      ok: true,
      solutions: [{ u: resU, v, a: resA, t, dx }],
      steps: [
        `จาก \\(\\Delta x = \\left(\\dfrac{u+v}{2}\\right)t \\Rightarrow u = \\dfrac{2\\Delta x}{t} - v = ${fmtSigned(resU)}\\,\\text{m/s}\\)`,
        `จาก \\(a = \\dfrac{v - u}{t} = ${fmtSigned(resA)}\\,\\text{m/s}^2\\)`,
      ],
    };
  }

  // Case 6: {a, t, dx}
  if (has("a") && has("t") && has("dx")) {
    if (Math.abs(t) < eps) {
      return { ok: false, error: "เมื่อ t = 0 s ไม่สามารถหา u และ v ได้จาก Δx เพียงอย่างเดียว" };
    }
    const resU = cleanZero((dx - 0.5 * a * t * t) / t);
    const resV = cleanZero(resU + a * t);
    return {
      ok: true,
      solutions: [{ u: resU, v: resV, a, t, dx }],
      steps: [
        `จาก \\(\\Delta x = ut + \\tfrac{1}{2}at^2 \\Rightarrow u = \\dfrac{\\Delta x - \\tfrac{1}{2}at^2}{t} = ${fmtSigned(resU)}\\,\\text{m/s}\\)`,
        `จาก \\(v = u + at = ${fmtSigned(resV)}\\,\\text{m/s}\\)`,
      ],
    };
  }

  // Case 7: {u, v, a}
  if (has("u") && has("v") && has("a")) {
    if (Math.abs(a) < eps) {
      if (Math.abs(v - u) > eps) {
        return { ok: false, error: "เมื่อ a = 0 ความเร็วต้องคงตัว (u ต้องเท่ากับ v)" };
      }
      return { ok: false, error: "เมื่อ a = 0 และ u = v ความเร็วคงที่ตลอดเวลา จึงกำหนดค่า t และ Δx ตายตัวไม่ได้" };
    }
    const resT = cleanZero((v - u) / a);
    if (resT < -eps) {
      return { ok: false, error: `ได้เวลา t = ${fmt(resT)} s (ติดลบ) ซึ่งไม่สามารถเกิดขึ้นได้หลังเวลาเริ่มต้น` };
    }
    const safeT = Math.max(0, resT);
    const resDx = cleanZero((v * v - u * u) / (2 * a));
    return {
      ok: true,
      solutions: [{ u, v, a, t: safeT, dx: resDx }],
      steps: [
        `จาก \\(v = u + at \\Rightarrow t = \\dfrac{v - u}{a} = \\dfrac{(${fmt(v)}) - (${fmt(u)})}{${fmt(a)}} = ${fmt(safeT)}\\,\\text{s}\\)`,
        `จาก \\(v^2 = u^2 + 2a\\Delta x \\Rightarrow \\Delta x = \\dfrac{v^2 - u^2}{2a} = ${fmtSigned(resDx)}\\,\\text{m}\\)`,
      ],
    };
  }

  // Case 8: {u, v, dx}
  if (has("u") && has("v") && has("dx")) {
    if (Math.abs(u + v) < eps) {
      if (Math.abs(dx) > eps) {
        return { ok: false, error: "เมื่อความเร็วเฉลี่ย (u+v)/2 = 0 การกระจัด Δx ต้องเป็น 0 m เท่านั้น" };
      }
      return { ok: false, error: "เมื่อ u = −v และ Δx = 0 ความเร่งและเวลาจะแปรผกผันกัน (กำหนดค่าตายตัวไม่ได้)" };
    }
    const resT = cleanZero((2 * dx) / (u + v));
    if (resT < -eps) {
      return { ok: false, error: `ได้เวลา t = ${fmt(resT)} s (ติดลบ) — ทิศของการกระจัดสวนทางกับความเร็วเฉลี่ย` };
    }
    const safeT = Math.max(0, resT);
    if (safeT < eps) {
      return { ok: false, error: "เวลาที่ได้เป็น 0 s (Δx = 0) จึงไม่สามารถหาค่า a เพียงค่าเดียวได้" };
    }
    const resA = cleanZero((v - u) / safeT);
    return {
      ok: true,
      solutions: [{ u, v, a: resA, t: safeT, dx }],
      steps: [
        `จาก \\(\\Delta x = \\left(\\dfrac{u + v}{2}\\right)t \\Rightarrow t = \\dfrac{2\\Delta x}{u + v} = ${fmt(safeT)}\\,\\text{s}\\)`,
        `จาก \\(a = \\dfrac{v - u}{t} = ${fmtSigned(resA)}\\,\\text{m/s}^2\\)`,
      ],
    };
  }

  // Case 9: {u, a, dx} -> v^2 = u^2 + 2*a*dx
  if (has("u") && has("a") && has("dx")) {
    if (Math.abs(a) < eps) {
      if (Math.abs(u) < eps) {
        return Math.abs(dx) < eps
          ? { ok: false, error: "เมื่อ u = 0, a = 0, Δx = 0 วัตถุอยู่นิ่งทุกเวลา t" }
          : { ok: false, error: "เมื่อ u = 0 และ a = 0 วัตถุไม่สามารถเคลื่อนที่ไปได้ (Δx ต้องเป็น 0)" };
      }
      const resT = cleanZero(dx / u);
      if (resT < -eps) {
        return { ok: false, error: `ได้เวลา t = ${fmt(resT)} s (ติดลบ) — วัตถุเคลื่อนที่ในทิศตรงข้ามกับ Δx` };
      }
      return {
        ok: true,
        solutions: [{ u, v: u, a: 0, t: Math.max(0, resT), dx }],
        steps: [
          `เมื่อ a = 0 ความเร็วคงตัว \\(v = u = ${fmtSigned(u)}\\,\\text{m/s}\\)`,
          `จาก \\(\\Delta x = ut \\Rightarrow t = \\dfrac{\\Delta x}{u} = ${fmt(Math.max(0, resT))}\\,\\text{s}\\)`,
        ],
      };
    }

    const v2 = u * u + 2 * a * dx;
    if (v2 < -eps) {
      return { ok: false, error: "ไม่มีคำตอบจริง (u² + 2aΔx < 0): วัตถุกลับทิศก่อนที่จะไปถึงระยะ Δx นี้" };
    }
    const magV = Math.sqrt(Math.max(0, v2));
    const candidates = magV < eps ? [0] : [magV, -magV];
    const valid = [];
    for (const candV of candidates) {
      const candT = cleanZero((candV - u) / a);
      if (candT >= -eps) {
        valid.push({ u, v: cleanZero(candV), a, t: Math.max(0, candT), dx });
      }
    }
    if (valid.length === 0) {
      return { ok: false, error: "ไม่พบคำตอบที่เวลา t ≥ 0 s" };
    }
    valid.sort((p, q) => p.t - q.t);
    const steps = [
      `จาก \\(v^2 = u^2 + 2a\\Delta x = (${fmt(u)})^2 + 2(${fmt(a)})(${fmt(dx)}) = ${fmt(Math.max(0, v2))}\\,\\text{m}^2/\\text{s}^2\\)`,
    ];
    if (valid.length === 2) {
      steps.push(
        `ได้ 2 กรณีที่มี t ≥ 0 (วัตถุผ่านตำแหน่ง Δx สองครั้ง คือขาไปและขากลับ):`,
        `กรณี 1: \\(v = ${fmtSigned(valid[0].v)}\\,\\text{m/s},\\; t = ${fmt(valid[0].t)}\\,\\text{s}\\)`,
        `กรณี 2: \\(v = ${fmtSigned(valid[1].v)}\\,\\text{m/s},\\; t = ${fmt(valid[1].t)}\\,\\text{s}\\)`
      );
    } else {
      steps.push(`เลือกคำตอบที่ t ≥ 0: \\(v = ${fmtSigned(valid[0].v)}\\,\\text{m/s},\\; t = \\dfrac{v-u}{a} = ${fmt(valid[0].t)}\\,\\text{s}\\)`);
    }
    return { ok: true, solutions: valid, steps };
  }

  // Case 10: {v, a, dx} -> u^2 = v^2 - 2*a*dx
  if (has("v") && has("a") && has("dx")) {
    if (Math.abs(a) < eps) {
      if (Math.abs(v) < eps) {
        return Math.abs(dx) < eps
          ? { ok: false, error: "เมื่อ v = 0, a = 0, Δx = 0 วัตถุอยู่นิ่งทุกเวลา t" }
          : { ok: false, error: "เมื่อ v = 0 และ a = 0 วัตถุไม่สามารถเคลื่อนที่ไปได้ (Δx ต้องเป็น 0)" };
      }
      const resT = cleanZero(dx / v);
      if (resT < -eps) {
        return { ok: false, error: `ได้เวลา t = ${fmt(resT)} s (ติดลบ)` };
      }
      return {
        ok: true,
        solutions: [{ u: v, v, a: 0, t: Math.max(0, resT), dx }],
        steps: [
          `เมื่อ a = 0 ความเร็วคงตัว \\(u = v = ${fmtSigned(v)}\\,\\text{m/s}\\)`,
          `จาก \\(\\Delta x = vt \\Rightarrow t = \\dfrac{\\Delta x}{v} = ${fmt(Math.max(0, resT))}\\,\\text{s}\\)`,
        ],
      };
    }

    const u2 = v * v - 2 * a * dx;
    if (u2 < -eps) {
      return { ok: false, error: "ไม่มีคำตอบจริง (v² − 2aΔx < 0): เงื่อนไขการเคลื่อนที่นี้เป็นไปไม่ได้" };
    }
    const magU = Math.sqrt(Math.max(0, u2));
    const candidates = magU < eps ? [0] : [magU, -magU];
    const valid = [];
    for (const candU of candidates) {
      const candT = cleanZero((v - candU) / a);
      if (candT >= -eps) {
        valid.push({ u: cleanZero(candU), v, a, t: Math.max(0, candT), dx });
      }
    }
    if (valid.length === 0) {
      return { ok: false, error: "ไม่พบคำตอบที่เวลา t ≥ 0 s" };
    }
    valid.sort((p, q) => p.t - q.t);
    const steps = [
      `จาก \\(v^2 = u^2 + 2a\\Delta x \\Rightarrow u^2 = v^2 - 2a\\Delta x = ${fmt(Math.max(0, u2))}\\,\\text{m}^2/\\text{s}^2\\)`,
    ];
    if (valid.length === 2) {
      steps.push(
        `ได้ 2 กรณีที่มี t ≥ 0:`,
        `กรณี 1: \\(u = ${fmtSigned(valid[0].u)}\\,\\text{m/s},\\; t = ${fmt(valid[0].t)}\\,\\text{s}\\)`,
        `กรณี 2: \\(u = ${fmtSigned(valid[1].u)}\\,\\text{m/s},\\; t = ${fmt(valid[1].t)}\\,\\text{s}\\)`
      );
    } else {
      steps.push(`เลือกคำตอบที่ t ≥ 0: \\(u = ${fmtSigned(valid[0].u)}\\,\\text{m/s},\\; t = \\dfrac{v-u}{a} = ${fmt(valid[0].t)}\\,\\text{s}\\)`);
    }
    return { ok: true, solutions: valid, steps };
  }

  return { ok: false, error: "ไม่รองรับชุดตัวแปรนี้" };
}

function setupEquations() {
  // Constant velocity calculator
  const constX0 = $("#constX0");
  const constV = $("#constV");
  const constT = $("#constT");
  const constOutput = $("#constOutput");
  const constSteps = $("#constSteps");

  function updateConst() {
    const x0 = Number(constX0.value) || 0;
    const v = Number(constV.value) || 0;
    const t = Number(constT.value);
    if (!Number.isFinite(t) || t < 0) {
      constOutput.textContent = "เวลา t ต้องไม่ติดลบ (t ≥ 0)";
      constSteps.className = "solver-steps is-error";
      constSteps.innerHTML = "กรุณากรอกค่าเวลา t ≥ 0 วินาที";
      return;
    }
    const dx = v * t;
    const x = x0 + dx;
    constOutput.textContent = `x = ${fmtSigned(x)} m  |  Δx = ${fmtSigned(dx)} m`;
    constSteps.className = "solver-steps";
    constSteps.innerHTML =
      `<strong>วิธีคิด:</strong> ระยะเปลี่ยนตำแหน่ง Δx = v·t = (${fmtSigned(v)})(${fmt(t)}) = ${fmtSigned(dx)} m → ตำแหน่งสุดท้าย x = x₀ + Δx = ${fmtSigned(x0)} + (${fmtSigned(dx)}) = <strong>${fmtSigned(x)} m</strong>`;
  }

  [constX0, constV, constT].forEach((input) => input.addEventListener("input", updateConst));
  updateConst();

  // 5-Variable Kinematics Solver
  const inputs = {
    u: $("#kinU"),
    v: $("#kinV"),
    a: $("#kinA"),
    t: $("#kinT"),
    dx: $("#kinDx"),
  };
  const cards = {};
  const toggles = {};
  $$(".solver-var-card").forEach((card) => {
    const key = card.dataset.var;
    cards[key] = card;
    toggles[key] = card.querySelector("[data-toggle-var]");
  });

  const kinOutput = $("#kinOutput");
  const kinSteps = $("#kinSteps");
  const presetBtns = $$("[data-kin-preset]");

  const presets = {
    uat: { known: ["u", "a", "t"], vals: { u: 2, a: 1.5, t: 4 } },
    uvt: { known: ["u", "v", "t"], vals: { u: 2, v: 10, t: 4 } },
    uadx: { known: ["u", "a", "dx"], vals: { u: 10, a: -2, dx: 21 } },
    brake: { known: ["u", "v", "a"], vals: { u: 30, v: 0, a: -5 } },
    uvdx: { known: ["u", "v", "dx"], vals: { u: 4, v: 12, dx: 32 } },
  };

  let knownOrder = ["u", "a", "t"];
  const allVars = ["u", "v", "a", "t", "dx"];
  const varLabels = { u: "u", v: "v", a: "a", t: "t", dx: "Δx" };
  const varUnits = { u: "m/s", v: "m/s", a: "m/s²", t: "s", dx: "m" };

  function syncCardStates(errorMode = false) {
    allVars.forEach((key) => {
      const isKnown = knownOrder.includes(key);
      const card = cards[key];
      const inp = inputs[key];
      const btn = toggles[key];
      card.classList.remove("is-known", "is-solved", "is-error");
      if (isKnown) {
        card.classList.add("is-known");
        inp.readOnly = false;
        btn.textContent = "ทราบค่า";
      } else {
        card.classList.add(errorMode ? "is-error" : "is-solved");
        inp.readOnly = true;
        btn.textContent = "คำนวณหา";
      }
    });
  }

  function updateSolver() {
    const knownMap = {};
    knownOrder.forEach((k) => {
      knownMap[k] = Number(inputs[k].value);
    });

    const result = solveKinematics(knownMap);
    syncCardStates(!result.ok);

    if (!result.ok) {
      kinOutput.textContent = result.error;
      kinSteps.className = "solver-steps is-error";
      kinSteps.innerHTML = `<strong>ไม่สามารถคำนวณได้:</strong> ${result.error}`;
      return;
    }

    const unknowns = allVars.filter((k) => !knownOrder.includes(k));
    const primary = result.solutions[0];
    unknowns.forEach((k) => {
      inputs[k].value = Number(cleanZero(primary[k]).toFixed(4)).toString();
    });

    if (result.solutions.length === 2) {
      const s1 = result.solutions[0];
      const s2 = result.solutions[1];
      const u1 = unknowns[0];
      const u2 = unknowns[1];
      kinOutput.textContent =
        `คำตอบ 1: ${varLabels[u1]} = ${fmtSigned(s1[u1])} ${varUnits[u1]}, ${varLabels[u2]} = ${fmtSigned(s1[u2])} ${varUnits[u2]}  |  ` +
        `คำตอบ 2: ${varLabels[u1]} = ${fmtSigned(s2[u1])} ${varUnits[u1]}, ${varLabels[u2]} = ${fmtSigned(s2[u2])} ${varUnits[u2]}`;
    } else {
      kinOutput.textContent = unknowns
        .map((k) => `${varLabels[k]} = ${k === "t" ? fmt(primary[k]) : fmtSigned(primary[k])} ${varUnits[k]}`)
        .join("  |  ");
    }

    kinSteps.className = "solver-steps";
    kinSteps.innerHTML = `<strong>ขั้นตอนการคำนวณ:</strong><ul>${result.steps.map((s) => `<li>${s}</li>`).join("")}</ul>`;
    if (window.MathJax && MathJax.typesetPromise) {
      MathJax.typesetPromise([kinSteps]).catch(() => { });
    }
  }

  allVars.forEach((key) => {
    toggles[key].addEventListener("click", () => {
      presetBtns.forEach((b) => b.classList.remove("active"));
      if (knownOrder.includes(key)) return; // Already one of the 3 known variables
      knownOrder = [...knownOrder.slice(1), key];
      updateSolver();
    });

    inputs[key].addEventListener("input", () => {
      if (!knownOrder.includes(key)) return;
      presetBtns.forEach((b) => b.classList.remove("active"));
      updateSolver();
    });
  });

  presetBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      presetBtns.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const p = presets[btn.dataset.kinPreset];
      knownOrder = [...p.known];
      Object.entries(p.vals).forEach(([k, val]) => {
        inputs[k].value = String(val);
      });
      updateSolver();
    });
  });

  updateSolver();
}

// ===================================================
// 2.7 Vertical Motion & Free Fall Lab (Vacuum + Air Drag)
// ===================================================

const PLANETS = {
  earth: { name: "โลก", g: 9.8, atm: 1.0, skyTop: "#dceeff", skyBot: "#f6fbff", ground: "#3b7a57" },
  moon: { name: "ดวงจันทร์", g: 1.62, atm: 0.0, skyTop: "#1c263b", skyBot: "#374664", ground: "#7b8290", dark: true },
  mars: { name: "ดาวอังคาร", g: 3.72, atm: 0.15, skyTop: "#f7d6c4", skyBot: "#fdf1ea", ground: "#b55a3b" },
  jupiter: { name: "ดาวพฤหัส", g: 24.79, atm: 1.4, skyTop: "#f2dfca", skyBot: "#fbf4ec", ground: "#a87954" },
};

function simulateVerticalObject(h0, u0, g, kDrag) {
  if (h0 <= 0 && u0 <= 0) {
    return {
      tGround: 0,
      tApex: 0,
      hMax: 0,
      sample: () => ({ t: 0, y: 0, v: 0, a: 0, landed: true }),
      samples: [{ t: 0, y: 0, v: 0, a: 0 }],
    };
  }

  // Pure vacuum (exact analytical)
  if (kDrag < 1e-9) {
    const tGround = (u0 + Math.sqrt(u0 * u0 + 2 * g * h0)) / g;
    const tApex = u0 > 0 ? u0 / g : 0;
    const hMax = u0 > 0 ? h0 + (u0 * u0) / (2 * g) : h0;
    const sample = (tQuery) => {
      const t = clamp(tQuery, 0, tGround);
      const y = Math.max(0, h0 + u0 * t - 0.5 * g * t * t);
      const v = u0 - g * t;
      return { t, y, v, a: -g, landed: tQuery >= tGround - 1e-6 };
    };
    const samples = [];
    for (let i = 0; i <= 100; i++) {
      samples.push(sample((i / 100) * tGround));
    }
    return { tGround, tApex, hMax, sample, samples };
  }

  // Numerical RK4 integration with quadratic air resistance: a = -g - k*v*|v|
  const dt = 0.005;
  const maxTime = 35;
  const traj = [{ t: 0, y: h0, v: u0, a: -g - kDrag * u0 * Math.abs(u0) }];
  let t = 0;
  let y = h0;
  let v = u0;
  let hMax = h0;
  let tApex = 0;
  let tGround = maxTime;

  const accel = (vel) => -g - kDrag * vel * Math.abs(vel);

  for (let step = 0; step < Math.round(maxTime / dt); step++) {
    const k1y = v;
    const k1v = accel(v);
    const k2y = v + 0.5 * dt * k1v;
    const k2v = accel(v + 0.5 * dt * k1v);
    const k3y = v + 0.5 * dt * k2v;
    const k3v = accel(v + 0.5 * dt * k2v);
    const k4y = v + dt * k3v;
    const k4v = accel(v + dt * k3v);

    const nextY = y + (dt / 6) * (k1y + 2 * k2y + 2 * k3y + k4y);
    const nextV = v + (dt / 6) * (k1v + 2 * k2v + 2 * k3v + k4v);
    const nextT = t + dt;

    if (v > 0 && nextV <= 0) {
      tApex = t + (v / (v - nextV)) * dt;
      hMax = Math.max(hMax, (y + nextY) / 2);
    }
    if (nextY > hMax) hMax = nextY;

    if (nextY <= 0 && step > 0) {
      const frac = y / Math.max(1e-9, y - nextY);
      tGround = t + frac * dt;
      const vImpact = v + frac * (nextV - v);
      traj.push({ t: tGround, y: 0, v: vImpact, a: accel(vImpact) });
      break;
    }

    t = nextT;
    y = nextY;
    v = nextV;
    traj.push({ t, y, v, a: accel(v) });
  }

  const sample = (tQuery) => {
    if (tQuery >= tGround) {
      const last = traj[traj.length - 1];
      return { ...last, landed: true };
    }
    const clamped = clamp(tQuery, 0, tGround);
    const idx = Math.min(traj.length - 2, Math.floor(clamped / dt));
    const p0 = traj[idx];
    const p1 = traj[idx + 1] || p0;
    const span = p1.t - p0.t || 1;
    const f = clamp((clamped - p0.t) / span, 0, 1);
    return {
      t: clamped,
      y: p0.y + f * (p1.y - p0.y),
      v: p0.v + f * (p1.v - p0.v),
      a: p0.a + f * (p1.a - p0.a),
      landed: false,
    };
  };

  return { tGround, tApex, hMax, sample, samples: traj };
}

function setupFreeFall() {
  const modeBtns = $$("[data-fall-mode]");
  const planetBtns = $$("[data-gravity]");
  const speedBtns = $$("[data-fall-speed]");
  const playBtn = $("#fallPlayBtn");
  const resetBtn = $("#fallResetBtn");
  const strobeChk = $("#fallStrobe");
  const airChk = $("#fallAir");
  const hSlider = $("#fallHeight");
  const uSlider = $("#fallU");
  const tSlider = $("#fallTime");
  const hVal = $("#fallHeightVal");
  const uVal = $("#fallUVal");
  const tVal = $("#fallTimeVal");
  const output = $("#fallOutput");
  const insight = $("#fallInsight");
  const canvas = $("#fallCanvas");

  const telT = $("#fallTelT");
  const telY = $("#fallTelY");
  const telV = $("#fallTelV");
  const telA = $("#fallTelA");
  const telHmax = $("#fallTelHmax");
  const telTground = $("#fallTelTground");

  const state = {
    mode: "drop",
    planet: "earth",
    speed: 1,
    playing: false,
    t: 0,
    lastTs: null,
  };

  function buildTrajectories() {
    const planet = PLANETS[state.planet];
    const h0 = Number(hSlider.value);
    const u0 = Number(uSlider.value);
    const useAir = airChk.checked && planet.atm > 0;
    const kHeavy = useAir ? 0.002 * planet.atm : 0;
    const kLight = useAir ? 0.18 * planet.atm : 0;

    const main = simulateVerticalObject(h0, u0, planet.g, kHeavy);
    const light = state.mode === "galileo" ? simulateVerticalObject(h0, u0, planet.g, kLight) : null;
    const maxTime = Math.max(0.1, main.tGround, light ? light.tGround : 0);
    return { planet, h0, u0, useAir, main, light, maxTime };
  }

  const redraw = setupHiDPICanvas(canvas, (ctx, w, h) => {
    const sim = buildTrajectories();
    tSlider.max = fmt(sim.maxTime, 2);
    state.t = clamp(state.t, 0, sim.maxTime);
    tSlider.value = fmt(state.t, 2);

    hVal.textContent = `${sim.h0} m`;
    uVal.textContent = `${fmtSigned(sim.u0, 0)} m/s`;
    tVal.textContent = `${fmt(state.t)} s`;

    const curMain = sim.main.sample(state.t);
    const curLight = sim.light ? sim.light.sample(state.t) : null;

    output.textContent = `t = ${fmt(state.t)} s  |  y = ${fmt(curMain.y)} m  |  v_y = ${fmtSigned(curMain.v)} m/s`;
    telT.textContent = `${fmt(state.t)} s`;
    telY.textContent = `${fmt(curMain.y)} m`;
    telV.textContent = `${fmtSigned(curMain.v)} m/s`;
    telA.textContent = `${fmtSigned(curMain.a)} m/s²`;
    telHmax.textContent = `${fmt(sim.main.hMax)} m`;
    telTground.textContent = sim.light && sim.useAir
      ? `${fmt(sim.main.tGround)} / ${fmt(sim.light.tGround)} s`
      : `${fmt(sim.main.tGround)} s`;

    // Insight callout
    if (airChk.checked && sim.planet.atm === 0) {
      insight.className = "sim-callout success";
      insight.innerHTML = `<strong>ดวงจันทร์ไม่มีชั้นบรรยากาศ!</strong> จึงไม่มีแรงต้านอากาศ — วัตถุทุกชนิดตกด้วยความเร่ง ${sim.planet.g} m/s² เท่ากันและถึงพื้นพร้อมกัน (${fmt(sim.main.tGround)} s)`;
    } else if (state.mode === "galileo") {
      insight.className = sim.useAir ? "sim-callout warn" : "sim-callout success";
      insight.innerHTML = sim.useAir
        ? `<strong>เปิดแรงต้านอากาศบน${sim.planet.name}:</strong> ลูกเหล็ก (10 kg) ตกถึงพื้นใน ${fmt(sim.main.tGround)} s ส่วนขนนก/ลูกโฟม (0.05 kg) ถูกแรงต้านอากาศหน่วงจนถึงพื้นใน ${fmt(sim.light.tGround)} s`
        : `<strong>ในสุญญากาศบน${sim.planet.name}:</strong> วัตถุหนัก (10 kg) และวัตถุเบา (0.05 kg) ตกถึงพื้น<strong>พร้อมกันพอดี</strong>ที่ t = ${fmt(sim.main.tGround)} s เพราะความเร่งโน้มถ่วง g ไม่ขึ้นกับมวล!`;
    } else if (sim.u0 > 0 && Math.abs(state.t - sim.main.tApex) < 0.08 && sim.main.tApex > 0.05) {
      insight.className = "sim-callout warn";
      insight.innerHTML = `<strong>ณ จุดสูงสุด (t = ${fmt(sim.main.tApex)} s):</strong> ความเร็วเป็นศูนย์ชั่วขณะ (v<sub>y</sub> = 0) <strong>แต่ความเร่งโน้มถ่วงยังเป็น −${sim.planet.g} m/s² ทิศลงตลอดเวลา!</strong>`;
    } else {
      insight.className = "sim-callout info";
      insight.innerHTML = `การเคลื่อนที่แนวดิ่งบน<strong>${sim.planet.name}</strong> (g = ${sim.planet.g} m/s²) กำหนดให้ทิศขึ้นเป็น +y และพื้นดินอยู่ที่ y = 0 m`;
    }

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);

    const split = w >= 540;
    const sceneW = split ? w * 0.52 : w;
    const sceneH = split ? h : h * 0.56;

    // Left scene backdrop
    const skyGrad = ctx.createLinearGradient(0, 0, 0, sceneH);
    skyGrad.addColorStop(0, sim.planet.skyTop);
    skyGrad.addColorStop(1, sim.planet.skyBot);
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, sceneW, sceneH);

    // Moon stars
    if (sim.planet.dark) {
      ctx.fillStyle = "rgba(255,255,255,0.65)";
      [[0.18, 0.14], [0.42, 0.09], [0.76, 0.18], [0.85, 0.32], [0.3, 0.28]].forEach(([sx, sy]) => {
        ctx.beginPath();
        ctx.arc(sceneW * sx, sceneH * sy, 1.6, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // Ground strip
    const groundY = sceneH - 34;
    ctx.fillStyle = sim.planet.ground;
    ctx.fillRect(0, groundY, sceneW, 34);
    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ctx.font = `700 11px ${FONT_SANS}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(`พื้น (y = 0 m) — ${sim.planet.name}`, 14, groundY + 17);

    // Vertical meter scale
    const maxDisplayH = Math.max(10, Math.ceil(sim.main.hMax / 10) * 10);
    const topY = 28;
    const mapY = (yMeters) => groundY - (yMeters / maxDisplayH) * (groundY - topY);
    const yTickStep = maxDisplayH <= 20 ? 5 : maxDisplayH <= 60 ? 10 : 20;

    const rulerX = 48;
    ctx.strokeStyle = sim.planet.dark ? "rgba(255,255,255,0.35)" : "#9eb3c9";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(rulerX, topY);
    ctx.lineTo(rulerX, groundY);
    ctx.stroke();

    ctx.font = `600 10.5px ${FONT_MONO}`;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let ym = 0; ym <= maxDisplayH; ym += yTickStep) {
      const py = mapY(ym);
      ctx.beginPath();
      ctx.moveTo(rulerX - 5, py);
      ctx.lineTo(rulerX + 4, py);
      ctx.stroke();
      ctx.fillStyle = sim.planet.dark ? "#dbe6f5" : "#495d75";
      ctx.fillText(`${ym}m`, rulerX - 8, py);
    }

    // Initial height platform & Apex dashed line
    const col1X = state.mode === "galileo" ? sceneW * 0.44 : sceneW * 0.52;
    const col2X = sceneW * 0.72;
    const h0Py = mapY(sim.h0);

    ctx.strokeStyle = "#8aa2bc";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(rulerX + 6, h0Py);
    ctx.lineTo(col1X - 18, h0Py);
    ctx.stroke();

    if (sim.u0 > 0) {
      const apexPy = mapY(sim.main.hMax);
      ctx.strokeStyle = "#e89b24";
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(rulerX + 6, apexPy);
      ctx.lineTo(sceneW - 14, apexPy);
      ctx.stroke();
      ctx.setLineDash([]);
      drawBadge(ctx, sceneW - 14, apexPy - 12, `H_max = ${fmt(sim.main.hMax, 1)} m`, {
        align: "right",
        bg: "#fff6e5",
        fg: "#8a5200",
        border: "#f0c987",
        fontSize: 10.5,
      });
    }

    // Strobe ghosts every 0.5 s
    if (strobeChk.checked) {
      for (let ts = 0; ts <= state.t + 1e-6; ts += 0.5) {
        const sMain = sim.main.sample(ts);
        ctx.fillStyle = "rgba(34, 103, 199, 0.28)";
        ctx.beginPath();
        ctx.arc(col1X, mapY(sMain.y), 7, 0, Math.PI * 2);
        ctx.fill();
        if (sim.light) {
          const sLight = sim.light.sample(ts);
          ctx.fillStyle = "rgba(232, 155, 36, 0.35)";
          ctx.beginPath();
          ctx.arc(col2X, mapY(sLight.y), 6, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Helper to draw sphere + vectors
    function drawBallWithVectors(bx, sampleData, radius, fill1, fill2, label) {
      const by = mapY(sampleData.y) - radius;
      // Velocity vector (teal)
      const vMaxScale = Math.max(15, sim.planet.g * 3);
      const vLenPx = clamp((-sampleData.v / vMaxScale) * 75, -75, 75);
      if (!sampleData.landed) {
        drawVectorArrow(ctx, bx + radius + 12, by, bx + radius + 12, by + vLenPx, "#0f8c8d", {
          lineWidth: 2.8,
          headLen: 8,
        });
        ctx.fillStyle = sim.planet.dark ? "#74e8e8" : "#0b6e6f";
        ctx.font = `700 10.5px ${FONT_SANS}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(`v=${fmtSigned(sampleData.v, 1)}`, bx + radius + 20, by + vLenPx * 0.5);

        // Gravity / net acceleration vector (red)
        const aLenPx = clamp((-sampleData.a / Math.max(9.8, sim.planet.g)) * 34, 10, 48);
        drawVectorArrow(ctx, bx - radius - 12, by, bx - radius - 12, by + aLenPx, "#d94a38", {
          lineWidth: 2.6,
          headLen: 7,
        });
      }

      const grad = ctx.createRadialGradient(bx - radius * 0.3, by - radius * 0.3, radius * 0.15, bx, by, radius);
      grad.addColorStop(0, fill1);
      grad.addColorStop(1, fill2);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(bx, by, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(15, 39, 79, 0.25)";
      ctx.lineWidth = 1.2;
      ctx.stroke();

      if (label) {
        drawBadge(ctx, bx, by - radius - 14, label, {
          bg: "rgba(255,255,255,0.92)",
          fg: "#0f274f",
          fontSize: 10,
        });
      }
    }

    drawBallWithVectors(
      col1X,
      curMain,
      14,
      "#66a3ff",
      "#1b56b3",
      state.mode === "galileo" ? "หนัก (10 kg)" : ""
    );

    if (curLight) {
      drawBallWithVectors(col2X, curLight, 10, "#ffe08a", "#d98c16", "เบา (0.05 kg)");
    }

    // Right / Bottom mini live graphs (y-t and v-t)
    const gAreaX = split ? sceneW + 8 : 6;
    const gAreaY = split ? 6 : sceneH + 8;
    const gAreaW = split ? w - sceneW - 14 : w - 12;
    const gAreaH = split ? h - 12 : h - sceneH - 14;
    const miniH = (gAreaH - 10) / 2;

    function drawMiniGraph(boxY, kind) {
      const pL = gAreaX + 46;
      const pR = gAreaX + gAreaW - 14;
      const pT = boxY + 20;
      const pB = boxY + miniH - 22;

      let yMin = 0;
      let yMax = maxDisplayH;
      if (kind === "v") {
        const allV = sim.main.samples.map((s) => s.v);
        if (sim.light) allV.push(...sim.light.samples.map((s) => s.v));
        const sc = niceScale(Math.min(0, ...allV), Math.max(0, ...allV), 4);
        yMin = sc.min;
        yMax = sc.max;
      }

      const xMap = (ti) => pL + (ti / sim.maxTime) * (pR - pL);
      const yMap = (yv) => pB - ((yv - yMin) / (yMax - yMin || 1)) * (pB - pT);

      // Frame & zero line
      ctx.strokeStyle = "#dce5ef";
      ctx.lineWidth = 1;
      ctx.strokeRect(pL, pT, pR - pL, pB - pT);

      const zeroY = yMap(0);
      if (zeroY >= pT && zeroY <= pB) {
        ctx.strokeStyle = "#a9bed4";
        ctx.beginPath();
        ctx.moveTo(pL, zeroY);
        ctx.lineTo(pR, zeroY);
        ctx.stroke();
      }

      // Labels
      ctx.fillStyle = "#5d6a7c";
      ctx.font = `600 10px ${FONT_MONO}`;
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText(fmt(yMax, 0), pL - 5, pT + 4);
      ctx.fillText(fmt(yMin, 0).replace("-", "\u2212"), pL - 5, pB - 4);
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillText(`t (${fmt(sim.maxTime, 1)}s)`, (pL + pR) / 2, pB + 4);

      ctx.fillStyle = kind === "y" ? "#2267c7" : "#0f8c8d";
      ctx.font = `800 11px ${FONT_SANS}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(kind === "y" ? "กราฟความสูง y-t (m)" : "กราฟความเร็ว v_y-t (m/s)", pL, boxY + 2);

      // Curves
      function plotSamples(samples, color, dashed = false) {
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.2;
        if (dashed) ctx.setLineDash([5, 4]);
        ctx.beginPath();
        samples.forEach((s, idx) => {
          const px = xMap(s.t);
          const py = yMap(kind === "y" ? s.y : s.v);
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.stroke();
        ctx.restore();
      }

      plotSamples(sim.main.samples, kind === "y" ? "#2267c7" : "#0f8c8d", false);
      if (sim.light) plotSamples(sim.light.samples, "#d98c16", true);

      // Playhead dots
      const curPx = xMap(state.t);
      ctx.strokeStyle = "rgba(15, 39, 79, 0.3)";
      ctx.lineWidth = 1.2;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(curPx, pT);
      ctx.lineTo(curPx, pB);
      ctx.stroke();
      ctx.setLineDash([]);

      const mainPy = yMap(kind === "y" ? curMain.y : curMain.v);
      ctx.fillStyle = kind === "y" ? "#2267c7" : "#0f8c8d";
      ctx.beginPath();
      ctx.arc(curPx, mainPy, 4.5, 0, Math.PI * 2);
      ctx.fill();

      if (curLight) {
        const lightPy = yMap(kind === "y" ? curLight.y : curLight.v);
        ctx.fillStyle = "#d98c16";
        ctx.beginPath();
        ctx.arc(curPx, lightPy, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    drawMiniGraph(gAreaY, "y");
    drawMiniGraph(gAreaY + miniH + 10, "v");
  });

  function tick(ts) {
    if (state.lastTs !== null && state.playing) {
      const dt = Math.min((ts - state.lastTs) / 1000, 0.05) * state.speed;
      const sim = buildTrajectories();
      state.t = Math.min(sim.maxTime, state.t + dt);
      if (state.t >= sim.maxTime) {
        state.playing = false;
        playBtn.textContent = "▶ ปล่อย / โยน";
      }
      redraw();
    }
    state.lastTs = ts;
    requestAnimationFrame(tick);
  }

  modeBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      modeBtns.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.mode = btn.dataset.fallMode;
      if (state.mode === "drop") {
        hSlider.value = "50";
        uSlider.value = "0";
      } else if (state.mode === "throwUp") {
        hSlider.value = "0";
        uSlider.value = "20";
      } else if (state.mode === "throwDown") {
        hSlider.value = "60";
        uSlider.value = "-10";
      } else if (state.mode === "galileo") {
        hSlider.value = "60";
        uSlider.value = "0";
      }
      state.playing = true;
      state.t = 0;
      playBtn.textContent = "⏸ หยุด";
      redraw();
    });
  });

  planetBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      planetBtns.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.planet = btn.dataset.gravity;
      state.playing = false;
      state.t = 0;
      playBtn.textContent = "▶ ปล่อย / โยน";
      redraw();
    });
  });

  speedBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      speedBtns.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.speed = Number(btn.dataset.fallSpeed) || 1;
    });
  });

  [hSlider, uSlider].forEach((sl) =>
    sl.addEventListener("input", () => {
      state.playing = false;
      state.t = 0;
      playBtn.textContent = "▶ ปล่อย / โยน";
      redraw();
    })
  );

  tSlider.addEventListener("input", () => {
    state.playing = false;
    playBtn.textContent = "▶ ปล่อย / โยน";
    state.t = Number(tSlider.value);
    redraw();
  });

  [strobeChk, airChk].forEach((chk) => chk.addEventListener("change", redraw));

  playBtn.addEventListener("click", () => {
    const sim = buildTrajectories();
    if (state.playing) {
      state.playing = false;
      playBtn.textContent = "▶ เล่นต่อ";
    } else {
      if (state.t >= sim.maxTime - 1e-4) state.t = 0;
      state.playing = true;
      playBtn.textContent = "⏸ หยุด";
    }
    redraw();
  });

  resetBtn.addEventListener("click", () => {
    state.playing = false;
    state.t = 0;
    playBtn.textContent = "▶ ปล่อย / โยน";
    redraw();
  });

  requestAnimationFrame(tick);
}

// ===================================================
// Quiz Data — อ้างอิงจากหนังสือเรียน สสวท. บทที่ 2
// ===================================================
const quizSets = [
  // ชุดที่ 1 — ความรู้พื้นฐาน
  [
    {
      q: "ในการระบุตำแหน่งของวัตถุในการเคลื่อนที่แนวตรง สิ่งใดจำเป็นที่สุด",
      c: ["จุดอ้างอิงและแกนพิกัดที่มีทิศกำหนด", "มวลของวัตถุ", "สีของวัตถุ", "อุณหภูมิแวดล้อม"],
      a: 0,
      e: "ต้องระบุจุดอ้างอิง (origin) และกำหนดแกนพิกัดพร้อมทิศบวก เพื่อบอกทั้งระยะห่างและทิศทางของวัตถุ (ตำแหน่งเป็นปริมาณเวกเตอร์)",
    },
    {
      q: "รถยนต์อยู่ที่ตำแหน่ง x = +4 m ต่อมาเคลื่อนที่ไปอยู่ที่ x = −8 m การกระจัดมีค่าเท่าใด",
      c: ["−12 m", "+12 m", "−4 m", "+4 m"],
      a: 0,
      e: "Δx = x_f − x_i = (−8) − (+4) = −12 m เครื่องหมายลบบอกว่าเคลื่อนที่ไปทางซ้ายของแกน x (จากตัวอย่าง 2.1 ตำรา สสวท.)",
    },
    {
      q: "เดินไปทาง +x ระยะ 6 m แล้วกลับมาทาง −x ระยะ 4 m ระยะทางรวมและขนาดการกระจัดเป็นเท่าใด",
      c: ["ระยะทาง 10 m, การกระจัด 2 m", "ระยะทาง 2 m, การกระจัด 10 m", "ระยะทาง 10 m, การกระจัด 10 m", "ระยะทาง 2 m, การกระจัด 2 m"],
      a: 0,
      e: "ระยะทาง = 6 + 4 = 10 m (ความยาวตามเส้นทางจริง), |Δx| = |6 − 4| = 2 m (การกระจัดเป็นระยะห่างจากจุดเริ่มถึงจุดสุดท้าย)",
    },
    {
      q: "ปริมาณใดต่อไปนี้เป็นปริมาณเวกเตอร์",
      c: ["ระยะทาง", "อัตราเร็ว", "การกระจัด", "มวล"],
      a: 2,
      e: "การกระจัด (displacement) เป็นปริมาณเวกเตอร์ มีทั้งขนาดและทิศทาง ส่วนระยะทาง อัตราเร็ว และมวลเป็นปริมาณสเกลาร์",
    },
    {
      q: "อัตราเร็วเฉลี่ยคำนวณจากสิ่งใด",
      c: ["การกระจัด ÷ เวลา", "ระยะทาง ÷ เวลา", "เวลา ÷ ระยะทาง", "ความเร่ง × เวลา"],
      a: 1,
      e: "อัตราเร็วเฉลี่ย = ระยะทาง/เวลา (สเกลาร์) ส่วนความเร็วเฉลี่ย = การกระจัด/เวลา (เวกเตอร์) ทั้งสองมีหน่วย m/s",
    },
    {
      q: "ความเร็วเฉลี่ยในแนวแกน x คือ v̄ = Δx/Δt เมื่อวัตถุเคลื่อนที่กลับทิศ ความสัมพันธ์ใดถูกต้อง",
      c: [
        "ขนาดความเร็วเฉลี่ย ≤ อัตราเร็วเฉลี่ย เสมอ",
        "ขนาดความเร็วเฉลี่ย > อัตราเร็วเฉลี่ย เสมอ",
        "ขนาดความเร็วเฉลี่ย = อัตราเร็วเฉลี่ย เสมอ",
        "ไม่มีความสัมพันธ์กัน",
      ],
      a: 0,
      e: "เมื่อวัตถุกลับทิศ ระยะทาง > |Δx| จึงทำให้อัตราเร็วเฉลี่ย ≥ |ความเร็วเฉลี่ย| (สมการ 2.2 และ 2.3 จากตำรา สสวท.)",
    },
    {
      q: "ความเร่งเฉลี่ย a = Δv/Δt ถ้า v เปลี่ยนจาก +5 m/s เป็น +3 m/s ใน 2 s ความเร่งเฉลี่ยมีค่าเท่าใด",
      c: ["−1 m/s²", "+1 m/s²", "+4 m/s²", "−4 m/s²"],
      a: 0,
      e: "a = (v_f − v_i)/Δt = (3 − 5)/2 = −1 m/s² ค่าลบแสดงว่าความเร่งมีทิศตรงข้ามกับความเร็ว (วัตถุช้าลง)",
    },
    {
      q: "ความชันของกราฟตำแหน่ง (x) กับเวลา (t) บอกถึงปริมาณใด",
      c: ["ความเร็ว", "ความเร่ง", "แรง", "การกระจัด"],
      a: 0,
      e: "slope ของ x-t = Δx/Δt = ความเร็วเฉลี่ย และ slope ของเส้นสัมผัส ณ จุดใด ๆ = ความเร็วขณะหนึ่ง ณ จุดนั้น",
    },
    {
      q: "พื้นที่ใต้กราฟความเร็ว (v) กับเวลา (t) บอกถึงปริมาณใด",
      c: ["การกระจัด Δx", "ความเร่ง", "ระยะทาง", "แรง"],
      a: 0,
      e: "พื้นที่ใต้กราฟ v-t = ∫v dt = Δx (การกระจัด) ซึ่งได้ทั้งขนาดและเครื่องหมาย (ทิศทาง)",
    },
    {
      q: "การตกแบบเสรีใกล้ผิวโลก (ไม่คิดแรงต้านอากาศ) มีความเร่งประมาณเท่าใด",
      c: ["1.0 m/s²", "4.9 m/s²", "9.8 m/s²", "98 m/s²"],
      a: 2,
      e: "ความเร่งโน้มถ่วง g ≈ 9.8 m/s² ลงด้านล่าง วัตถุทุกชนิดมีค่านี้เท่ากัน ไม่ขึ้นกับมวล (กาลิเลโอ)",
    },
  ],
  // ชุดที่ 2 — การคิดวิเคราะห์
  [
    {
      q: "วัตถุมีตำแหน่ง x(0) = +4 m, x(1) = +8 m, x(3) = −8 m การกระจัดในช่วง t = 0 ถึง t = 3 s คือเท่าใด",
      c: ["−12 m", "+12 m", "−4 m", "+20 m"],
      a: 0,
      e: "Δx = x_f − x_i = (−8) − (+4) = −12 m ส่วนระยะทางรวมคือ 4 + 16 = 20 m ≠ |Δx| เพราะมีการกลับทิศ (ตัวอย่าง 2.1 ข. ตำรา)",
    },
    {
      q: "วัตถุเคลื่อนที่กลับมาที่จุดเริ่มต้น การกระจัดและระยะทางเป็นอย่างไร",
      c: ["การกระจัด = 0, ระยะทาง > 0", "การกระจัด = 0, ระยะทาง = 0", "การกระจัด > 0, ระยะทาง > 0", "การกระจัด < 0, ระยะทาง > 0"],
      a: 0,
      e: "เมื่อ x_f = x_i → Δx = 0 แต่วัตถุยังเดินทางผ่านเส้นทาง ระยะทาง d > 0 เสมอ",
    },
    {
      q: "ถ้าความเร็วเฉลี่ยในช่วงเวลาหนึ่งเป็นศูนย์ หมายความว่าอะไร",
      c: [
        "วัตถุอาจเคลื่อนที่แล้วกลับมาจุดเดิมได้",
        "วัตถุหยุดนิ่งตลอด",
        "ความเร็วทุกขณะเป็นศูนย์",
        "ระยะทางรวมเป็นศูนย์",
      ],
      a: 0,
      e: "ความเร็วเฉลี่ย = Δx/Δt = 0 หมายถึง Δx = 0 คือ x_f = x_i วัตถุอาจเคลื่อนที่ไปแล้วกลับมาจุดเริ่ม (ชวนคิด 2.5 ตำรา)",
    },
    {
      q: "ความเร่งเป็น +1 m/s² และความเร็วเริ่มต้นเป็น −5 m/s วัตถุจะเป็นอย่างไร",
      c: [
        "วัตถุช้าลง (เพราะความเร่งและความเร็วทิศตรงข้าม)",
        "วัตถุเร็วขึ้น (เพราะความเร่งเป็นบวก)",
        "วัตถุหยุดทันที",
        "ความเร็วไม่เปลี่ยน",
      ],
      a: 0,
      e: "ความเร็ว −5 m/s (ทิศลบ) และความเร่ง +1 m/s² (ทิศบวก) — ทิศตรงข้ามกัน → วัตถุเคลื่อนที่ช้าลง (ข้อสังเกต 2.4 ตำรา)",
    },
    {
      q: "กราฟ v-t เป็นเส้นตรงเอียงลาดลง ความเร่งและการเคลื่อนที่เป็นอย่างไร",
      c: [
        "ความเร่งคงตัวและเป็นลบ",
        "ความเร่งคงตัวและเป็นบวก",
        "ความเร่งเป็นศูนย์",
        "ความเร่งเปลี่ยนตลอด",
      ],
      a: 0,
      e: "slope ของ v-t = Δv/Δt = ความเร่ง ถ้ากราฟเส้นตรงเอียงลง → slope < 0 → ความเร่งเป็นลบและคงตัว",
    },
    {
      q: "สมการ v_x = u_x + a_x·t ใช้ได้ในกรณีใด",
      c: [
        "ความเร่งมีค่าคงตัว",
        "ความเร็วต้องเป็นศูนย์เท่านั้น",
        "มวลคงตัวเท่านั้น",
        "ใช้ได้ทุกกรณี",
      ],
      a: 0,
      e: "สมการ 2.16 จากตำรา สสวท. ใช้ได้เฉพาะกรณีที่ a มีค่าคงตัวตลอดช่วงเวลาเท่านั้น",
    },
    {
      q: "รถยนต์ u = +30 m/s มีความเร่ง a = −5 m/s² ก่อนหยุด รถเคลื่อนที่ได้ระยะทางเท่าใดก่อนหยุด",
      c: ["90 m", "150 m", "30 m", "60 m"],
      a: 0,
      e: "v² = u² + 2aΔx → 0 = 30² + 2(−5)Δx → Δx = 900/10 = 90 m (ตัวอย่าง 2.14 ค. จากตำรา สสวท.)",
    },
    {
      q: "พื้นที่ใต้กราฟ a-t บอกถึงปริมาณใด",
      c: ["การเปลี่ยนความเร็ว Δv", "การกระจัด Δx", "ตำแหน่งเริ่มต้น", "มวล"],
      a: 0,
      e: "พื้นที่ใต้กราฟ a-t = ∫a dt = Δv (การเปลี่ยนความเร็ว) จากนั้นหาความเร็ว ณ เวลาใด ๆ ได้จาก v_f = v_i + Δv",
    },
    {
      q: "โยนวัตถุขึ้นในแนวดิ่ง ณ จุดสูงสุดข้อใดถูกต้อง",
      c: [
        "ความเร็วเป็นศูนย์ชั่วขณะ แต่ยังมีความเร่ง g ลงอยู่",
        "ทั้งความเร็วและความเร่งเป็นศูนย์",
        "ความเร็วเป็นศูนย์ และไม่มีความเร่ง",
        "ความเร็วมีค่าสูงสุด",
      ],
      a: 0,
      e: "ที่จุดสูงสุด v_y = 0 แต่ความเร่ง g = 9.8 m/s² ยังคงมีอยู่ตลอดเวลา (แรงโน้มถ่วงไม่หยุดทำงาน)",
    },
    {
      q: "สมการ v² = u² + 2aΔx มีประโยชน์อย่างไร",
      c: [
        "หาความเร็วหรือการกระจัดโดยไม่ต้องรู้เวลา t",
        "ใช้ได้เฉพาะเมื่อวัตถุหยุดนิ่ง",
        "หาแรงที่กระทำกับวัตถุ",
        "คำนวณพลังงาน",
      ],
      a: 0,
      e: "สมการ 2.19 จากตำรา สสวท. ใช้เมื่อทราบ u, a, Δx แต่ไม่ทราบ t เช่น หาระยะเบรกของรถก่อนหยุด",
    },
  ],
];

let activeQuizSet = 0;
let currentQuestion = 0;
let quizScore = 0;
let answered = false;

const LETTERS = ['ก', 'ข', 'ค', 'ง'];

function renderQuestion() {
  const questions = quizSets[activeQuizSet];
  const total = questions.length;
  const item = questions[currentQuestion];

  // Progress
  const pct = Math.round(((currentQuestion + 1) / total) * 100);
  $('#quizProgressFill').style.width = pct + '%';
  $('#quizProgressLabel').textContent = `ข้อ ${currentQuestion + 1} / ${total}`;

  // Hide result box, show card
  $('#quizResult').classList.remove('show');
  $('#quizNextBtn').classList.remove('show');

  answered = false;

  const card = document.createElement('div');
  card.className = 'question-card';
  card.innerHTML = `
    <h3>${currentQuestion + 1}. ${item.q}</h3>
    <div class="choices" id="choicesContainer">
      ${item.c.map((choice, i) => `
        <button class="choice-btn" type="button" data-index="${i}">
          <span class="choice-letter">${LETTERS[i]}</span>
          <span class="choice-text">${choice}</span>
        </button>
      `).join('')}
    </div>
    <div class="feedback" id="feedbackBox"></div>
  `;

  $('#quizCard').innerHTML = '';
  $('#quizCard').appendChild(card);

  // Attach click handlers to choices
  card.querySelectorAll('.choice-btn').forEach(btn => {
    btn.addEventListener('click', () => handleAnswer(btn, item));
  });

  // Re-typeset MathJax if available
  if (window.MathJax && MathJax.typesetPromise) {
    MathJax.typesetPromise([card]).catch(() => { });
  }
}

function handleAnswer(clickedBtn, item) {
  if (answered) return;
  answered = true;

  const chosen = Number(clickedBtn.dataset.index);
  const correct = item.a;
  const isCorrect = chosen === correct;

  if (isCorrect) quizScore++;

  // Disable all buttons
  const allBtns = $$('.choice-btn');
  allBtns.forEach(btn => {
    btn.disabled = true;
    const idx = Number(btn.dataset.index);
    if (idx === correct) {
      btn.classList.add('correct-answer');
    } else if (idx === chosen && !isCorrect) {
      btn.classList.add('wrong-answer');
    }
  });

  // Show feedback
  const fb = $('#feedbackBox');
  fb.classList.remove('correct', 'wrong');
  if (isCorrect) {
    fb.classList.add('show', 'correct');
    fb.innerHTML = `<strong>✓ ถูกต้อง!</strong><br>${item.e}`;
  } else {
    fb.classList.add('show', 'wrong');
    fb.innerHTML = `<strong>✗ ไม่ถูกต้อง</strong> — คำตอบที่ถูกคือ <strong>${item.c[correct]}</strong><br><br>${item.e}`;
  }

  // Show Next button
  const questions = quizSets[activeQuizSet];
  const isLast = currentQuestion >= questions.length - 1;
  const nextBtn = $('#quizNextBtn');
  nextBtn.classList.add('show');
  nextBtn.textContent = isLast ? 'ดูผลคะแนน →' : 'ถัดไป →';
}

function showResult() {
  $('#quizCard').innerHTML = '';
  $('#quizNextBtn').classList.remove('show');

  const total = quizSets[activeQuizSet].length;
  const pct = Math.round((quizScore / total) * 100);

  let emoji = '📚';
  let label = 'ทบทวนเนื้อหาแล้วลองใหม่นะคะ';
  if (quizScore === total) { emoji = '🎉'; label = 'เยี่ยมมาก! ทำได้ถูกทุกข้อ!'; }
  else if (pct >= 80) { emoji = '👍'; label = 'ดีมาก! ผ่านเกณฑ์แล้ว'; }
  else if (pct >= 60) { emoji = '🙂'; label = 'พอใช้ได้ ทบทวนเพิ่มได้อีก'; }

  $('#resultEmoji').textContent = emoji;
  $('#resultScore').textContent = `${quizScore}/${total}`;
  $('#resultLabel').textContent = label;
  $('#quizResult').classList.add('show');

  // Update progress to 100%
  $('#quizProgressFill').style.width = '100%';
  $('#quizProgressLabel').textContent = `เสร็จสิ้น ${total}/${total} ข้อ`;
}

function startQuiz() {
  currentQuestion = 0;
  quizScore = 0;
  answered = false;
  $('#quizResult').classList.remove('show');
  renderQuestion();
}

function setupQuiz() {
  $$('.quiz-set').forEach(button => {
    button.addEventListener('click', () => {
      $$('.quiz-set').forEach(item => item.classList.remove('active'));
      button.classList.add('active');
      activeQuizSet = Number(button.dataset.set);
      startQuiz();
    });
  });

  $('#quizNextBtn').addEventListener('click', () => {
    const questions = quizSets[activeQuizSet];
    if (currentQuestion < questions.length - 1) {
      currentQuestion++;
      renderQuestion();
    } else {
      showResult();
    }
  });

  $('#quizRestartBtn').addEventListener('click', startQuiz);
  $('#quizRetryBtn').addEventListener('click', startQuiz);

  startQuiz();
}

setupHero();
setupPosition();
setupWalk();
const speedRedraw = setupSpeed();
const tickerRedraw = setupTicker();
setupVelocityTabs(speedRedraw, tickerRedraw);
setupAcceleration();
setupGraphs();
setupEquations();
setupFreeFall();
setupQuiz();

// ===================================================
// Static Demo Graphs (from textbook figures 2.13-2.15)
// ===================================================

function drawStaticGraph(canvasId, drawFn) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;
  setupHiDPICanvas(canvas, (ctx, w, h) => {
    drawFn(ctx, w, h);
  });
}

function drawDemoAxes(ctx, w, h, { yMin, yMax, yStep, tMax, yLabel, tLabel }) {
  const pL = 48;
  const pR = w - 24;
  const pT = 30;
  const pB = h - 40;
  const yRange = yMax - yMin;

  const xMap = (t) => pL + (t / tMax) * (pR - pL);
  const yMap = (y) => pB - ((y - yMin) / yRange) * (pB - pT);

  ctx.fillStyle = "#fafcff";
  ctx.fillRect(0, 0, w, h);

  // Horizontal grid lines at clean integer yStep
  ctx.font = `600 11px ${FONT_MONO}`;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (let yv = yMin; yv <= yMax + 1e-6; yv += yStep) {
    const val = cleanZero(yv);
    const py = yMap(val);
    const isZero = Math.abs(val) < 1e-6;
    ctx.strokeStyle = isZero ? "#9fb4ca" : "#e5edf5";
    ctx.lineWidth = isZero ? 1.6 : 1;
    ctx.beginPath();
    ctx.moveTo(pL, py);
    ctx.lineTo(pR, py);
    ctx.stroke();

    ctx.fillStyle = isZero ? "#172033" : "#5d6a7c";
    ctx.fillText(String(val).replace("-", "\u2212"), pL - 6, py);
  }

  // Vertical time grid
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  for (let t = 0; t <= tMax; t++) {
    const px = xMap(t);
    ctx.strokeStyle = "#e5edf5";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px, pT);
    ctx.lineTo(px, pB);
    ctx.stroke();
    ctx.fillStyle = "#5d6a7c";
    ctx.fillText(String(t), px, pB + 6);
  }

  // Axes
  ctx.strokeStyle = "#172033";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(pL, pT);
  ctx.lineTo(pL, pB);
  ctx.lineTo(pR, pB);
  ctx.stroke();

  // Axis titles
  ctx.fillStyle = "#172033";
  ctx.font = `800 12px ${FONT_SANS}`;
  ctx.textAlign = "right";
  ctx.textBaseline = "bottom";
  ctx.fillText(tLabel, pR, pB - 4);
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText(yLabel, 6, 8);

  return { xMap, yMap, pL, pR, pT, pB };
}

// x-t graph (textbook fig 2.13): x(0)=+4, x(1)=+8, x(2)=0, x(3)=-8
function drawXtDemoGraph(ctx, w, h) {
  const pts = [[0, 4], [1, 8], [2, 0], [3, -8]];
  const { xMap, yMap } = drawDemoAxes(ctx, w, h, {
    yMin: -10,
    yMax: 10,
    yStep: 2,
    tMax: 3,
    yLabel: "x (m)",
    tLabel: "t (s)",
  });

  // Slope triangle 1: t=0..1 (rise +4, run 1)
  ctx.strokeStyle = "rgba(34, 103, 199, 0.5)";
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(xMap(0), yMap(4));
  ctx.lineTo(xMap(1), yMap(4));
  ctx.lineTo(xMap(1), yMap(8));
  ctx.stroke();

  // Slope triangle 2: t=1..2 (rise -8, run 1)
  ctx.strokeStyle = "rgba(217, 74, 56, 0.45)";
  ctx.beginPath();
  ctx.moveTo(xMap(1), yMap(8));
  ctx.lineTo(xMap(2), yMap(8));
  ctx.lineTo(xMap(2), yMap(0));
  ctx.stroke();
  ctx.setLineDash([]);

  // Piecewise linear x-t curve
  ctx.strokeStyle = "#2267c7";
  ctx.lineWidth = 3;
  ctx.lineJoin = "round";
  ctx.beginPath();
  pts.forEach(([t, x], i) => {
    const px = xMap(t);
    const py = yMap(x);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.stroke();

  // Dots & clean labels
  pts.forEach(([t, x]) => {
    ctx.fillStyle = t === 1 ? "#e89b24" : "#2267c7";
    ctx.beginPath();
    ctx.arc(xMap(t), yMap(x), 5, 0, Math.PI * 2);
    ctx.fill();

    const lbl = `(${t}, ${x > 0 ? "+" : x < 0 ? "\u2212" : ""}${Math.abs(x)})`;
    ctx.fillStyle = "#0f274f";
    ctx.font = `700 10.5px ${FONT_SANS}`;
    ctx.textAlign = t === 3 ? "right" : "left";
    ctx.textBaseline = t === 1 ? "bottom" : "middle";
    ctx.fillText(lbl, xMap(t) + (t === 3 ? -8 : 8), yMap(x) + (t === 1 ? -6 : 0));
  });

  drawBadge(ctx, xMap(0.55), yMap(2.5), "slope = +4 m/s", {
    bg: "#eaf3ff",
    fg: "#174b94",
    fontSize: 10.5,
  });
  drawBadge(ctx, xMap(2.25), yMap(5.4), "slope = −8 m/s", {
    bg: "#fff1ef",
    fg: "#9e2517",
    border: "rgba(217, 74, 56, 0.3)",
    fontSize: 10.5,
  });
}

// v-t graph (textbook fig 2.14): v(0–1s)=+4, v(1–3s)=−8
function drawVtDemoGraph(ctx, w, h) {
  const { xMap, yMap } = drawDemoAxes(ctx, w, h, {
    yMin: -10,
    yMax: 6,
    yStep: 2,
    tMax: 3,
    yLabel: "v (m/s)",
    tLabel: "t (s)",
  });

  // Positive area (0-1s): +4.0 m
  ctx.fillStyle = "rgba(34, 103, 199, 0.14)";
  ctx.fillRect(xMap(0), yMap(4), xMap(1) - xMap(0), yMap(0) - yMap(4));

  // Negative area (1-3s): -16.0 m total (-8 each second)
  ctx.fillStyle = "rgba(217, 74, 56, 0.12)";
  ctx.fillRect(xMap(1), yMap(0), xMap(3) - xMap(1), yMap(-8) - yMap(0));

  // Dashed divider at t=2s inside negative area
  ctx.strokeStyle = "rgba(217, 74, 56, 0.35)";
  ctx.lineWidth = 1.2;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(xMap(2), yMap(0));
  ctx.lineTo(xMap(2), yMap(-8));
  ctx.stroke();

  // Discontinuity dashed connector at t=1s
  ctx.strokeStyle = "rgba(15, 140, 141, 0.55)";
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(xMap(1), yMap(4));
  ctx.lineTo(xMap(1), yMap(-8));
  ctx.stroke();
  ctx.setLineDash([]);

  // Horizontal velocity segments
  ctx.strokeStyle = "#0f8c8d";
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(xMap(0), yMap(4));
  ctx.lineTo(xMap(1), yMap(4));
  ctx.moveTo(xMap(1), yMap(-8));
  ctx.lineTo(xMap(3), yMap(-8));
  ctx.stroke();

  // Area labels (exact 2s total = -16.0 m)
  drawBadge(ctx, xMap(0.5), yMap(2), "พื้นที่ = +4.0 m", {
    bg: "#eaf3ff",
    fg: "#174b94",
    fontSize: 10.5,
  });
  drawBadge(ctx, xMap(2), yMap(-4), "พื้นที่ (1–3 s) = −16.0 m", {
    bg: "#fff1ef",
    fg: "#9e2517",
    border: "rgba(217, 74, 56, 0.3)",
    fontSize: 10.5,
  });
  drawBadge(ctx, xMap(2.92), yMap(5), "Δx รวม = +4 − 16 = −12.0 m", {
    align: "right",
    bg: "#e6f8f8",
    fg: "#095e5f",
    border: "#9ed8d8",
    fontSize: 10.5,
  });

  // Endpoint circles
  [[0, 4, true], [1, 4, false], [1, -8, true], [3, -8, true]].forEach(([t, v, filled]) => {
    ctx.beginPath();
    ctx.arc(xMap(t), yMap(v), 4.5, 0, Math.PI * 2);
    ctx.fillStyle = filled ? "#0f8c8d" : "#ffffff";
    ctx.fill();
    ctx.strokeStyle = "#0f8c8d";
    ctx.lineWidth = 2;
    ctx.stroke();
  });
}

// a-t graph (textbook example 2.9): constant a = +8.0 m/s^2
function drawAtDemoGraph(ctx, w, h) {
  const { xMap, yMap } = drawDemoAxes(ctx, w, h, {
    yMin: -4,
    yMax: 12,
    yStep: 4,
    tMax: 3,
    yLabel: "a (m/s²)",
    tLabel: "t (s)",
  });

  // Shaded area 0..0.8s (blue) & 0.8..2.3s (red)
  ctx.fillStyle = "rgba(34, 103, 199, 0.14)";
  ctx.fillRect(xMap(0), yMap(8), xMap(0.8) - xMap(0), yMap(0) - yMap(8));
  ctx.fillStyle = "rgba(217, 74, 56, 0.13)";
  ctx.fillRect(xMap(0.8), yMap(8), xMap(2.3) - xMap(0.8), yMap(0) - yMap(8));

  // Constant acceleration line
  ctx.strokeStyle = "#d94a38";
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(xMap(0), yMap(8));
  ctx.lineTo(xMap(3), yMap(8));
  ctx.stroke();

  // Key time dashed markers
  ctx.strokeStyle = "rgba(15, 39, 79, 0.35)";
  ctx.lineWidth = 1.4;
  ctx.setLineDash([4, 3]);
  [0.8, 2.3].forEach((t) => {
    ctx.beginPath();
    ctx.moveTo(xMap(t), yMap(0));
    ctx.lineTo(xMap(t), yMap(8));
    ctx.stroke();
  });
  ctx.setLineDash([]);

  drawBadge(ctx, xMap(1.5), yMap(10.2), "a = +8.0 m/s² (คงตัว)", {
    bg: "#fff1ef",
    fg: "#9e2517",
    border: "rgba(217, 74, 56, 0.3)",
    fontSize: 11,
  });
  drawBadge(ctx, xMap(0.4), yMap(4), "+6.4 m/s", {
    bg: "#eaf3ff",
    fg: "#174b94",
    fontSize: 10,
  });
  drawBadge(ctx, xMap(1.55), yMap(4), "รวม 0–2.3s: Δv = +18.4 m/s", {
    bg: "#ffffff",
    fg: "#9e2517",
    border: "rgba(217, 74, 56, 0.3)",
    fontSize: 10,
  });
  drawBadge(ctx, xMap(0.8), yMap(-2), "t=0.8s", { bg: "#f2f6fb", fg: "#0f274f", fontSize: 10 });
  drawBadge(ctx, xMap(2.3), yMap(-2), "t=2.3s", { bg: "#f2f6fb", fg: "#0f274f", fontSize: 10 });
}

function initStaticDemoGraphs() {
  drawStaticGraph("graphXtDemo", drawXtDemoGraph);
  drawStaticGraph("graphVtDemo", drawVtDemoGraph);
  drawStaticGraph("graphAtDemo", drawAtDemoGraph);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initStaticDemoGraphs);
} else {
  initStaticDemoGraphs();
}
