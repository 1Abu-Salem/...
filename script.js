const canvas = document.getElementById("portraitCanvas");
const ctx = canvas.getContext("2d", { willReadFrequently: true });
const replayBtn = document.getElementById("replayBtn");
const letterOverlay = document.getElementById("letterOverlay");
const letterText = document.getElementById("letterText");

const PORTRAIT_SRC = "./assets/portrait.jpg";

// نص الرسالة العربية (يدعم الأسطر الجديدة باستخدام \n)
const LETTER_MESSAGE = "احبك";

const BOUQUET_FORMATIONS = ["double-helix-rise", "twin-orbit-bloom"];
let formationIndex = 0;

let portraitParticles = [];
let envelopeParticles = [];
let bouquetParticles = [];
let ambientParticles = [];
let animationId = null;
let startTime = 0;
let sourceImage = null;

// مخزن مؤقت (Offscreen) لرسم الباقة بسلاسة
const bouquetBuffer = document.createElement("canvas");
const bouquetBufferCtx = bouquetBuffer.getContext("2d");

const CONFIG = {
  step: 3,
  duration: 4600,
  zoomStart: 1.0,
  zoomEnd: 3.6,
  zoomDuration: 21500,
  fadeStartOffset: 14500,
  portraitFadeDuration: 2200,
  envelopeAssemble: 2400,
  sealHold: 1200,
  flapOpenDuration: 1600,
  typewriterSpeed: 135,
  letterHoldAfterType: 4800,
  envelopeExitDuration: 1800,
  bouquetBuildDuration: 9600,
  bouquetSettleDuration: 2600,
  maxParticles: 28000,
  warmTint: { r: 242, g: 212, b: 178 }
};

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function resizeCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const viewW = canvas.clientWidth || window.innerWidth;
  const viewH = canvas.clientHeight || window.innerHeight;
  canvas.width = Math.max(1, Math.floor(viewW * dpr));
  canvas.height = Math.max(1, Math.floor(viewH * dpr));
  bouquetBuffer.width = Math.max(1, Math.floor(viewW));
  bouquetBuffer.height = Math.max(1, Math.floor(viewH));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

// 1) بناء جزيئات البورتريه من assets/portrait.jpg
function buildPortraitParticles(img) {
  const viewW = canvas.clientWidth || window.innerWidth;
  const viewH = canvas.clientHeight || window.innerHeight;

  const imgRatio = img.width / img.height;
  const viewRatio = viewW / viewH;

  let drawW, drawH, offsetX, offsetY;
  if (viewRatio > imgRatio) {
    drawH = viewH * 0.94;
    drawW = drawH * imgRatio;
  } else {
    drawW = viewW * 0.88;
    drawH = drawW / imgRatio;
  }

  if (drawW > viewW * 0.96) {
    drawW = viewW * 0.96;
    drawH = drawW / imgRatio;
  }

  offsetX = (viewW - drawW) / 2;
  offsetY = (viewH - drawH) / 2;

  const off = document.createElement("canvas");
  off.width = Math.max(1, Math.floor(drawW));
  off.height = Math.max(1, Math.floor(drawH));
  const offCtx = off.getContext("2d");
  offCtx.drawImage(img, 0, 0, off.width, off.height);

  const data = offCtx.getImageData(0, 0, off.width, off.height).data;
  const candidates = [];
  const step = viewW < 600 ? CONFIG.step + 1 : CONFIG.step;

  for (let y = 0; y < off.height; y += step) {
    for (let x = 0; x < off.width; x += step) {
      const idx = (y * off.width + x) * 4;
      const alpha = data[idx + 3];
      if (alpha < 40) continue;

      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];

      const nx = (x / off.width - 0.5) * 2;
      const ny = (y / off.height - 0.46) * 2;
      const ellipse = (nx * nx) / 0.72 + (ny * ny) / 0.92;
      const mask = Math.max(0, Math.min(1, 1 - Math.pow(ellipse, 1.55)));

      const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const hairLift = luma < 0.34 ? (0.34 - luma) * 0.65 : 0;
      const lifted = Math.pow(Math.min(1, luma * 1.24 + hairLift + 0.06), 0.78);
      const weight = lifted * mask;

      if (mask < 0.08 || weight < 0.04) continue;

      const maxCh = Math.max(r, g, b);
      const satBoost = 1.28;
      const sr = Math.min(255, Math.round(maxCh + (r - maxCh) * satBoost));
      const sg = Math.min(255, Math.round(maxCh + (g - maxCh) * satBoost));
      const sb = Math.min(255, Math.round(maxCh + (b - maxCh) * satBoost));

      const tintMix = 0.38;
      const cr = Math.min(255, Math.round((lifted * CONFIG.warmTint.r) * (1 - tintMix) + sr * tintMix + 10 * mask));
      const cg = Math.min(255, Math.round((lifted * CONFIG.warmTint.g) * (1 - tintMix) + sg * tintMix + 7 * mask));
      const cb = Math.min(255, Math.round((lifted * CONFIG.warmTint.b) * (1 - tintMix) + sb * tintMix + 4 * mask));

      candidates.push({
        tx: offsetX + x,
        ty: offsetY + y,
        nx: x / off.width,
        brightness: weight,
        isHair: luma < 0.34,
        r: cr,
        g: cg,
        b: cb,
        radius: 0.72 + weight * 0.98,
        detailTier: Math.random()
      });
    }
  }

  if (candidates.length > CONFIG.maxParticles) {
    candidates.sort((a, b) => b.brightness - a.brightness);
    candidates.length = CONFIG.maxParticles;
  }

  portraitParticles = candidates.map((c) => ({
    tx: c.tx,
    ty: c.ty,
    x: c.tx - viewW * (0.12 + Math.random() * 0.2),
    y: c.ty + (Math.random() - 0.5) * viewH * 0.12,
    radius: c.radius,
    detailTier: c.detailTier,
    brightness: c.brightness,
    isHair: c.isHair,
    r: c.r,
    g: c.g,
    b: c.b,
    delay: c.nx * 0.3 + Math.random() * 0.2
  }));
}

function pointInHeartSeal(px, py, cx, cy, size) {
  const x = (px - cx) / size;
  const y = -(py - cy) / size;
  const a = x * x + y * y - 1;
  return a * a * a - x * x * y * y * y <= 0.08;
}

// 2) بناء جزيئات الظرف الأبيض والختم القلبي
function buildEnvelopeParticles() {
  const viewW = canvas.clientWidth || window.innerWidth;
  const viewH = canvas.clientHeight || window.innerHeight;
  const cx = viewW / 2;
  const cy = viewH / 2;

  const envW = Math.min(440, viewW * 0.84);
  const envH = envW * 0.64;
  const left = cx - envW / 2;
  const right = cx + envW / 2;
  const top = cy - envH / 2;
  const bottom = cy + envH / 2;
  const flapTipY = cy + envH * 0.08;

  const list = [];
  const gap = 5.5;

  for (let y = top; y <= bottom; y += gap) {
    for (let x = left; x <= right; x += gap) {
      const isBorder = x - left < gap * 1.4 || right - x < gap * 1.4 || y - top < gap * 1.4 || bottom - y < gap * 1.4;
      const onLeftFold = Math.abs((y - bottom) - ((x - left) * (envH * 0.52)) / (envW * 0.5)) < gap * 1.1;
      const onRightFold = Math.abs((y - bottom) - ((right - x) * (envH * 0.52)) / (envW * 0.5)) < gap * 1.1;

      const shade = isBorder ? 255 : (onLeftFold || onRightFold ? 228 : 246);
      list.push({
        tx: x,
        ty: y,
        x: cx + (Math.random() - 0.5) * viewW * 0.6,
        y: cy + (Math.random() - 0.5) * viewH * 0.6,
        radius: isBorder ? 2.6 : 2.35,
        r: shade,
        g: shade,
        b: Math.min(255, shade + 2),
        part: "body",
        delay: Math.random() * 0.25
      });
    }
  }

  for (let y = top; y <= flapTipY; y += gap) {
    const progress = (y - top) / (flapTipY - top);
    const halfSpan = (envW * 0.5) * (1 - progress);
    for (let x = cx - halfSpan; x <= cx + halfSpan; x += gap) {
      const isEdge = Math.abs(Math.abs(x - cx) - halfSpan) < gap * 1.2 || y - top < gap * 1.2;
      const shade = isEdge ? 255 : 238;
      list.push({
        tx: x,
        ty: y,
        x: cx + (Math.random() - 0.5) * viewW * 0.5,
        y: cy + (Math.random() - 0.5) * viewH * 0.5,
        radius: 2.45,
        r: shade,
        g: shade,
        b: Math.min(255, shade + 2),
        part: "flap",
        pivotX: cx,
        pivotY: top,
        delay: Math.random() * 0.25
      });
    }
  }

  const sealR = Math.min(36, envW * 0.09);
  const sealCenterY = cy + 4;
  for (let y = sealCenterY - sealR * 1.3; y <= sealCenterY + sealR * 1.3; y += 3.2) {
    for (let x = cx - sealR * 1.3; x <= cx + sealR * 1.3; x += 3.2) {
      if (pointInHeartSeal(x, y, cx, sealCenterY, sealR * 0.74)) {
        const edge = !pointInHeartSeal(x, y, cx, sealCenterY, sealR * 0.56);
        list.push({
          tx: x,
          ty: y,
          x: cx + (Math.random() - 0.5) * 120,
          y: cy + (Math.random() - 0.5) * 120,
          radius: edge ? 2.25 : 2.05,
          r: edge ? 140 : 210,
          g: edge ? 16 : 30,
          b: edge ? 24 : 42,
          part: "seal",
          pivotX: cx,
          pivotY: top,
          delay: 0.18 + Math.random() * 0.2
        });
      }
    }
  }

  envelopeParticles = list;
}

// 3) بناء الباقة 2D بتفاصيل أدق وواقعية أعلى (تدرج بتلات، عروق، طيات ورق كرافت، شريط قماشي)
function buildBouquetParticles() {
  const viewW = canvas.clientWidth || window.innerWidth;
  const viewH = canvas.clientHeight || window.innerHeight;
  const cx = viewW / 2;
  const s = Math.min(viewW * 0.86, viewH * 0.78);
  const cy = viewH * 0.48;
  const knotY = cy + s * 0.23;
  const rng = mulberry32(409);

  const off = document.createElement("canvas");
  off.width = Math.max(1, Math.floor(viewW));
  off.height = Math.max(1, Math.floor(viewH));
  const octx = off.getContext("2d");

  const drawWrapBack = () => {
    const grad = octx.createLinearGradient(cx - s * 0.37, cy - s * 0.45, cx + s * 0.37, knotY);
    grad.addColorStop(0, "#f5e6cf");
    grad.addColorStop(0.45, "#c4a27b");
    grad.addColorStop(1, "#5d432e");
    octx.fillStyle = grad;
    octx.beginPath();
    octx.moveTo(cx - s * 0.08, knotY + s * 0.02);
    octx.lineTo(cx - s * 0.37, cy - s * 0.21);
    octx.quadraticCurveTo(cx - s * 0.27, cy - s * 0.42, cx - s * 0.04, cy - s * 0.45);
    octx.lineTo(cx + s * 0.15, cy - s * 0.44);
    octx.quadraticCurveTo(cx + s * 0.34, cy - s * 0.37, cx + s * 0.36, cy - s * 0.17);
    octx.lineTo(cx + s * 0.08, knotY + s * 0.02);
    octx.closePath();
    octx.fill();

    // طبقات ورق متداخلة بإضاءة مختلفة
    const subFolds = [
      { x1: -0.06, x2: -0.34, y2: -0.22, col: "rgba(255, 240, 214, 0.18)" },
      { x1: 0.04, x2: 0.33, y2: -0.20, col: "rgba(58, 36, 22, 0.22)" }
    ];
    subFolds.forEach((f) => {
      octx.fillStyle = f.col;
      octx.beginPath();
      octx.moveTo(cx, knotY);
      octx.lineTo(cx + f.x1 * s, cy - s * 0.36);
      octx.lineTo(cx + f.x2 * s, cy + f.y2 * s);
      octx.closePath();
      octx.fill();
    });

    // ثنايا وألياف دقيقة للورق
    octx.strokeStyle = "rgba(68, 46, 30, 0.28)";
    octx.lineWidth = s * 0.0065;
    [-0.25, -0.12, 0.03, 0.17, 0.29].forEach((dx) => {
      octx.beginPath();
      octx.moveTo(cx + dx * s * 0.22, knotY);
      octx.quadraticCurveTo(cx + dx * s * 0.85, cy - s * 0.12, cx + dx * s * 1.28, cy - s * 0.34);
      octx.stroke();
    });

    // حافة مضيئة خفيفة للورق
    octx.strokeStyle = "rgba(255, 246, 228, 0.42)";
    octx.lineWidth = s * 0.006;
    octx.beginPath();
    octx.moveTo(cx - s * 0.36, cy - s * 0.20);
    octx.quadraticCurveTo(cx - s * 0.26, cy - s * 0.41, cx - s * 0.04, cy - s * 0.45);
    octx.lineTo(cx + s * 0.15, cy - s * 0.44);
    octx.quadraticCurveTo(cx + s * 0.33, cy - s * 0.36, cx + s * 0.35, cy - s * 0.17);
    octx.stroke();
  };

  const drawStemsAndLeaves = () => {
    octx.lineCap = "round";
    const stems = [-0.22, -0.14, -0.07, 0.0, 0.07, 0.14, 0.21];
    stems.forEach((dx, i) => {
      const sg = octx.createLinearGradient(cx, knotY, cx + dx * s, cy - s * 0.18);
      sg.addColorStop(0, "#274419");
      sg.addColorStop(0.55, i % 2 === 0 ? "#4d7c30" : "#5d8d3b");
      sg.addColorStop(1, "#355822");
      octx.strokeStyle = sg;
      octx.lineWidth = s * 0.017;
      octx.beginPath();
      octx.moveTo(cx + dx * s * 0.22, knotY);
      octx.quadraticCurveTo(cx + dx * s * 0.6, cy + s * 0.04, cx + dx * s * 0.95, cy - s * 0.18);
      octx.stroke();
    });

    const leaves = [
      [-0.20, -0.02, -0.33, -0.23],
      [-0.10, 0.04, -0.25, -0.19],
      [0.10, 0.04, 0.26, -0.18],
      [0.20, -0.01, 0.32, -0.23],
      [-0.04, 0.02, -0.07, -0.28],
      [0.05, 0.02, 0.09, -0.27]
    ];
    leaves.forEach(([sx, sy, ex, ey]) => {
      const lg = octx.createLinearGradient(cx + sx * s * 0.3, knotY, cx + ex * s, cy + ey * s);
      lg.addColorStop(0, "#213f16");
      lg.addColorStop(0.55, "#4b772c");
      lg.addColorStop(1, "#86b352");
      octx.fillStyle = lg;
      octx.beginPath();
      octx.moveTo(cx + sx * s * 0.3, knotY + sy * s * 0.2);
      octx.quadraticCurveTo(cx + ex * s * 0.85, cy + ey * s * 0.45, cx + ex * s, cy + ey * s);
      octx.quadraticCurveTo(cx + (sx + ex) * 0.35 * s, cy + (sy + ey) * 0.55 * s, cx + sx * s * 0.3, knotY + sy * s * 0.2);
      octx.fill();

      // عرق وسطي للورقة
      octx.strokeStyle = "rgba(218, 240, 180, 0.25)";
      octx.lineWidth = Math.max(0.6, s * 0.004);
      octx.beginPath();
      octx.moveTo(cx + sx * s * 0.3, knotY + sy * s * 0.2);
      octx.lineTo(cx + ex * s * 0.92, cy + ey * s * 0.92);
      octx.stroke();
    });

    // عناقيد صغيرة كريمية بين الرؤوس لامتلاء طبيعي
    const filler = [
      [-0.16, -0.34], [-0.02, -0.38], [0.15, -0.35],
      [-0.26, -0.26], [0.26, -0.25], [-0.05, -0.14], [0.06, -0.15]
    ];
    filler.forEach(([fx, fy]) => {
      for (let k = 0; k < 6; k++) {
        const ang = (k / 6) * Math.PI * 2 + rng() * 0.5;
        const rad = 0.012 + rng() * 0.014;
        octx.fillStyle = k % 2 === 0 ? "rgba(255, 248, 236, 0.88)" : "rgba(222, 232, 185, 0.72)";
        octx.beginPath();
        octx.arc(cx + (fx + Math.cos(ang) * rad) * s, cy + (fy + Math.sin(ang) * rad) * s, s * 0.0075, 0, Math.PI * 2);
        octx.fill();
      }
    });
  };

  const drawTulip = (tx, ty, scale, rot, hueVariant) => {
    octx.save();
    octx.translate(cx + tx * s, cy + ty * s);
    octx.rotate(rot);
    const rw = s * 0.095 * scale;
    const rh = s * 0.132 * scale;

    const palette = hueVariant === 0
      ? ["#ffe6ed", "#ea5b87", "#961440", "#4d081f"]
      : hueVariant === 1
        ? ["#fff0f4", "#ef7ca2", "#ad1d4e", "#610d29"]
        : ["#fff2e4", "#d94b78", "#850f37", "#46071c"];

    const drawPetal = (ox, oy, rx, ry, angle, shadeShift) => {
      octx.save();
      octx.translate(ox, oy);
      octx.rotate(angle);
      const pg = octx.createLinearGradient(0, -ry, 0, ry);
      pg.addColorStop(0, shadeShift ? palette[1] : palette[0]);
      pg.addColorStop(0.42, palette[1]);
      pg.addColorStop(0.84, palette[2]);
      pg.addColorStop(1, shadeShift ? palette[3] : palette[2]);
      octx.fillStyle = pg;
      octx.beginPath();
      octx.moveTo(0, -ry);
      octx.bezierCurveTo(rx * 1.18, -ry * 0.56, rx * 1.06, ry * 0.66, 0, ry);
      octx.bezierCurveTo(-rx * 1.06, ry * 0.66, -rx * 1.18, -ry * 0.56, 0, -ry);
      octx.fill();

      // لهب/عروق دقيقة داخل البتلة
      octx.strokeStyle = "rgba(255, 245, 248, 0.20)";
      octx.lineWidth = Math.max(0.6, rx * 0.055);
      [-0.25, 0, 0.25].forEach((shift) => {
        octx.beginPath();
        octx.moveTo(rx * shift * 0.5, ry * 0.62);
        octx.quadraticCurveTo(rx * shift * 1.25, 0, rx * shift * 0.35, -ry * 0.72);
        octx.stroke();
      });

      // ظل حافة ناعم يفصل البتلات
      octx.strokeStyle = "rgba(48, 6, 20, 0.30)";
      octx.lineWidth = Math.max(0.75, rx * 0.085);
      octx.beginPath();
      octx.moveTo(0, -ry);
      octx.bezierCurveTo(rx * 1.18, -ry * 0.56, rx * 1.06, ry * 0.66, 0, ry);
      octx.bezierCurveTo(-rx * 1.06, ry * 0.66, -rx * 1.18, -ry * 0.56, 0, -ry);
      octx.stroke();
      octx.restore();
    };

    // ظل خفيف أسفل الزهرة
    octx.fillStyle = "rgba(24, 4, 12, 0.22)";
    octx.beginPath();
    octx.ellipse(0, rh * 0.85, rw * 0.75, rh * 0.22, 0, 0, Math.PI * 2);
    octx.fill();

    drawPetal(-rw * 0.38, rh * 0.06, rw * 0.56, rh * 0.84, -0.28, true);
    drawPetal(rw * 0.38, rh * 0.06, rw * 0.56, rh * 0.84, 0.28, true);
    drawPetal(0, 0, rw * 0.68, rh * 0.94, 0, false);
    drawPetal(-rw * 0.23, rh * 0.14, rw * 0.44, rh * 0.70, -0.15, false);
    drawPetal(rw * 0.23, rh * 0.14, rw * 0.44, rh * 0.70, 0.15, false);

    octx.restore();
  };

  const drawWrapFrontSides = () => {
    const gL = octx.createLinearGradient(cx - s * 0.36, cy - s * 0.1, cx, knotY);
    gL.addColorStop(0, "#f1dcc0");
    gL.addColorStop(0.55, "#b18e67");
    gL.addColorStop(1, "#5c422d");
    octx.fillStyle = gL;
    octx.beginPath();
    octx.moveTo(cx - s * 0.02, knotY + s * 0.01);
    octx.lineTo(cx - s * 0.36, cy - s * 0.10);
    octx.lineTo(cx - s * 0.25, cy - s * 0.16);
    octx.lineTo(cx - s * 0.06, knotY - s * 0.02);
    octx.closePath();
    octx.fill();

    const gR = octx.createLinearGradient(cx + s * 0.36, cy - s * 0.1, cx, knotY);
    gR.addColorStop(0, "#dfc39e");
    gR.addColorStop(0.55, "#937250");
    gR.addColorStop(1, "#4a3323");
    octx.fillStyle = gR;
    octx.beginPath();
    octx.moveTo(cx + s * 0.02, knotY + s * 0.01);
    octx.lineTo(cx + s * 0.36, cy - s * 0.11);
    octx.lineTo(cx + s * 0.24, cy - s * 0.16);
    octx.lineTo(cx + s * 0.05, knotY - s * 0.02);
    octx.closePath();
    octx.fill();

    const gB = octx.createLinearGradient(cx - s * 0.16, knotY, cx + s * 0.16, knotY + s * 0.24);
    gB.addColorStop(0, "#b9966f");
    gB.addColorStop(0.5, "#7d5f42");
    gB.addColorStop(1, "#4a3323");
    octx.fillStyle = gB;
    octx.beginPath();
    octx.moveTo(cx - s * 0.06, knotY + s * 0.01);
    octx.lineTo(cx + s * 0.06, knotY + s * 0.01);
    octx.lineTo(cx + s * 0.15, knotY + s * 0.22);
    octx.lineTo(cx + s * 0.02, knotY + s * 0.18);
    octx.lineTo(cx - s * 0.14, knotY + s * 0.23);
    octx.closePath();
    octx.fill();
  };

  const drawRibbonAndBow = () => {
    // ظل ناعم تحت الفيونكة والأطراف
    octx.fillStyle = "rgba(0, 0, 0, 0.32)";
    octx.beginPath();
    octx.ellipse(cx, knotY + s * 0.05, s * 0.21, s * 0.06, 0, 0, Math.PI * 2);
    octx.fill();

    const gRib = octx.createLinearGradient(cx - s * 0.2, knotY, cx + s * 0.2, knotY + s * 0.1);
    gRib.addColorStop(0, "#fbb7c2");
    gRib.addColorStop(0.5, "#d86b7e");
    gRib.addColorStop(1, "#7f2c3d");
    octx.fillStyle = gRib;

    octx.beginPath();
    octx.ellipse(cx - s * 0.13, knotY + s * 0.01, s * 0.088, s * 0.044, -0.35, 0, Math.PI * 2);
    octx.ellipse(cx + s * 0.13, knotY + s * 0.01, s * 0.088, s * 0.044, 0.35, 0, Math.PI * 2);
    octx.fill();

    // لمعان طولي على حلقات الفيونكة
    octx.strokeStyle = "rgba(255, 232, 236, 0.35)";
    octx.lineWidth = s * 0.008;
    octx.beginPath();
    octx.ellipse(cx - s * 0.13, knotY + s * 0.005, s * 0.058, s * 0.018, -0.35, 0, Math.PI * 2);
    octx.stroke();

    octx.lineWidth = s * 0.036;
    octx.strokeStyle = "#d86b7e";
    octx.lineCap = "round";
    octx.beginPath();
    octx.moveTo(cx - s * 0.02, knotY + s * 0.02);
    octx.quadraticCurveTo(cx - s * 0.09, knotY + s * 0.14, cx - s * 0.16, knotY + s * 0.24);
    octx.moveTo(cx + s * 0.02, knotY + s * 0.02);
    octx.quadraticCurveTo(cx + s * 0.07, knotY + s * 0.15, cx + s * 0.05, knotY + s * 0.26);
    octx.stroke();

    // عقدة وسطية بثلاث درجات
    const gKnot = octx.createLinearGradient(cx - s * 0.045, knotY - s * 0.028, cx + s * 0.045, knotY + s * 0.034);
    gKnot.addColorStop(0, "#eb8b9c");
    gKnot.addColorStop(0.5, "#b84b60");
    gKnot.addColorStop(1, "#6d2232");
    octx.fillStyle = gKnot;
    octx.beginPath();
    octx.roundRect(cx - s * 0.045, knotY - s * 0.028, s * 0.09, s * 0.062, s * 0.02);
    octx.fill();
  };

  drawWrapBack();
  drawStemsAndLeaves();
  drawTulip(-0.08, -0.32, 0.92, -0.15, 1);
  drawTulip(0.08, -0.31, 0.95, 0.18, 0);
  drawTulip(-0.20, -0.22, 0.96, -0.45, 2);
  drawTulip(0.20, -0.21, 0.96, 0.42, 1);
  drawTulip(0.00, -0.22, 1.02, 0.04, 0);
  drawTulip(-0.12, -0.10, 1.06, -0.22, 0);
  drawTulip(0.11, -0.09, 1.06, 0.22, 2);
  drawTulip(-0.22, -0.07, 0.88, -0.58, 1);
  drawTulip(0.22, -0.06, 0.88, 0.56, 0);
  drawWrapFrontSides();
  drawRibbonAndBow();

  // ملمس خفيف جداً لكامل اللوحة قبل تحويلها للجزيئات
  const texData = octx.getImageData(0, 0, off.width, off.height);
  const d = texData.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 40) continue;
    const grain = (Math.sin(i * 0.37) * 0.5 + Math.cos(i * 0.13) * 0.5) * 9;
    d[i] = clamp(d[i] + grain, 0, 255);
    d[i + 1] = clamp(d[i + 1] + grain, 0, 255);
    d[i + 2] = clamp(d[i + 2] + grain, 0, 255);
  }
  octx.putImageData(texData, 0, 0);

  const gridStep = viewW < 600 ? 2.8 : 2.5;
  const list = [];

  for (let y = 0; y < off.height; y += gridStep) {
    const py = Math.floor(y);
    for (let x = 0; x < off.width; x += gridStep) {
      const px = Math.floor(x);
      const idx = (py * off.width + px) * 4;
      if (d[idx + 3] < 80) continue;

      const rq = Math.round(d[idx] / 8) * 8;
      const gq = Math.round(d[idx + 1] / 8) * 8;
      const bq = Math.round(d[idx + 2] / 8) * 8;
      const heightNorm = clamp(((knotY + s * 0.26) - py) / (s * 0.82), 0, 1);

      list.push({
        tx: px,
        ty: py,
        colorKey: `${rq},${gq},${bq}`,
        heightNorm,
        strand: px < cx ? -1 : 1,
        detailTier: Math.random(),
        delay: clamp((1 - heightNorm) * 0.58 + Math.random() * 0.16, 0, 0.80),
        phase: Math.random() * Math.PI * 2
      });
    }
  }

  bouquetParticles = list;
}

function renderBouquetToBuffer(viewW, viewH, now, bElapsed) {
  const mode = BOUQUET_FORMATIONS[formationIndex % BOUQUET_FORMATIONS.length];
  const cx = viewW / 2;
  const sway = Math.sin(now * 0.001) * 5.0;
  const pivotY = viewH * 0.78;

  // تبدأ بجزيئات أقل (22%) ثم تزيد تدريجياً حتى تكتمل 100%
  const progressAll = clamp(bElapsed / (CONFIG.bouquetBuildDuration + CONFIG.bouquetSettleDuration), 0, 1);
  const detailThreshold = Math.min(1, 0.22 + progressAll * 1.05);

  bouquetBufferCtx.clearRect(0, 0, viewW, viewH);
  const buckets = new Map();

  for (let i = 0; i < bouquetParticles.length; i++) {
    const p = bouquetParticles[i];
    if (p.detailTier > detailThreshold) continue;

    const localStart = p.delay * CONFIG.bouquetBuildDuration;
    if (bElapsed < localStart) continue; // مخفية تماماً قبل موعد تكوّنها

    const localT = clamp((bElapsed - localStart) / CONFIG.bouquetSettleDuration, 0, 1);
    const eased = easeInOutCubic(localT);

    // حركة لفّ مزدوج من تحت لفوق من اتجاهين
    const helixAngle = (1 - eased) * Math.PI * (mode === "twin-orbit-bloom" ? 2.8 : 2.1) * p.strand + p.heightNorm * 3.8;
    const helixRadius = (1 - eased) * (viewW * 0.22 * (0.4 + 0.6 * p.heightNorm));
    const startX = cx + Math.cos(helixAngle) * helixRadius;
    const startY = viewH * 0.94 - eased * (viewH * 0.45) + (1 - eased) * 50;

    const swayFactor = Math.max(0, (pivotY - p.ty) / (viewH * 0.55));
    const x = startX + (p.tx - startX) * eased + sway * swayFactor * eased;
    const y = startY + (p.ty - startY) * eased;
    const r = viewW < 600 ? 1.75 : 1.55;

    let coords = buckets.get(p.colorKey);
    if (!coords) {
      coords = [];
      buckets.set(p.colorKey, coords);
    }
    coords.push(x, y, r);
  }

  for (const [colorKey, coords] of buckets.entries()) {
    bouquetBufferCtx.fillStyle = `rgb(${colorKey})`;
    bouquetBufferCtx.beginPath();
    for (let j = 0; j < coords.length; j += 3) {
      const x = coords[j];
      const y = coords[j + 1];
      const r = coords[j + 2];
      bouquetBufferCtx.moveTo(x + r, y);
      bouquetBufferCtx.arc(x, y, r, 0, Math.PI * 2);
    }
    bouquetBufferCtx.fill();
  }
}

function buildAmbientParticles() {
  const viewW = canvas.clientWidth || window.innerWidth;
  const viewH = canvas.clientHeight || window.innerHeight;
  ambientParticles = Array.from({ length: 80 }, () => ({
    x: Math.random() * viewW,
    y: Math.random() * viewH,
    radius: 3.5 + Math.random() * 4.2,
    vx: (Math.random() - 0.5) * 0.35,
    vy: -0.22 - Math.random() * 0.45,
    phase: Math.random() * Math.PI * 2,
    isPetal: Math.random() < 0.65
  }));
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function render(now) {
  if (!startTime) startTime = now;
  const elapsed = now - startTime;

  const viewW = canvas.clientWidth || window.innerWidth;
  const viewH = canvas.clientHeight || window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  const targetW = Math.max(1, Math.floor(viewW * dpr));
  const targetH = Math.max(1, Math.floor(viewH * dpr));
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "#050505";
  ctx.fillRect(0, 0, viewW, viewH);

  const zoomStartAt = CONFIG.duration * 0.78;
  const fadeStartAt = zoomStartAt + CONFIG.fadeStartOffset;
  const fadeEndAt = fadeStartAt + CONFIG.portraitFadeDuration;

  const envStartAt = fadeEndAt + 350;
  const envAssembleEnd = envStartAt + CONFIG.envelopeAssemble;
  const openStartAt = envAssembleEnd + CONFIG.sealHold;
  const openEndAt = openStartAt + CONFIG.flapOpenDuration;

  const typeStartAt = openEndAt + 120;
  const typeDuration = LETTER_MESSAGE.length * CONFIG.typewriterSpeed;
  const typeEndAt = typeStartAt + typeDuration;

  const envExitStartAt = typeEndAt + CONFIG.letterHoldAfterType;
  const envExitEndAt = envExitStartAt + CONFIG.envelopeExitDuration;

  const bouquetStartAt = envExitEndAt + 450;

  // أشعة إضاءة ناعمة + بتلات متحركة تبدأ مع الظرف وتستمر
  if (elapsed >= envStartAt) {
    const rayAlpha = Math.min(0.28, (elapsed - envStartAt) / 2400 * 0.28);
    const rayGrad = ctx.createRadialGradient(viewW * 0.2, viewH * 0.12, 20, viewW * 0.5, viewH * 0.55, Math.max(viewW, viewH) * 0.9);
    rayGrad.addColorStop(0, `rgba(255, 196, 128, ${rayAlpha.toFixed(3)})`);
    rayGrad.addColorStop(0.55, `rgba(255, 176, 104, ${(rayAlpha * 0.22).toFixed(3)})`);
    rayGrad.addColorStop(1, "rgba(5, 5, 5, 0)");
    ctx.fillStyle = rayGrad;
    ctx.fillRect(0, 0, viewW, viewH);

    for (let i = 0; i < ambientParticles.length; i++) {
      const a = ambientParticles[i];
      a.x += a.vx + Math.sin(now * 0.0007 + a.phase) * 0.22;
      a.y += a.vy;
      if (a.y < -20) {
        a.y = viewH + 20;
        a.x = Math.random() * viewW;
      }
      if (a.x < -20) a.x = viewW + 20;
      if (a.x > viewW + 20) a.x = -20;

      const pulse = 0.26 + 0.22 * Math.sin(now * 0.0018 + a.phase);
      ctx.fillStyle = a.isPetal
        ? `rgba(246, 112, 146, ${pulse.toFixed(2)})`
        : `rgba(255, 206, 130, ${(pulse * 0.65).toFixed(2)})`;
      ctx.beginPath();
      if (a.isPetal) {
        ctx.ellipse(a.x, a.y, a.radius * 1.5, a.radius * 0.85, a.phase + now * 0.0006, 0, Math.PI * 2);
      } else {
        ctx.arc(a.x, a.y, a.radius, 0, Math.PI * 2);
      }
      ctx.fill();
    }
  }

  // 1) طبقة البورتريه
  const portraitAlpha = elapsed <= fadeStartAt
    ? 1
    : Math.max(0, 1 - (elapsed - fadeStartAt) / CONFIG.portraitFadeDuration);

  if (portraitAlpha > 0.01) {
    const zoomT = Math.max(0, (elapsed - zoomStartAt) / CONFIG.zoomDuration);
    const scale = CONFIG.zoomStart + (CONFIG.zoomEnd - CONFIG.zoomStart) * zoomT;
    const focusY = viewH * 0.34;

    ctx.save();
    ctx.translate(viewW / 2, focusY);
    ctx.scale(scale, scale);
    ctx.translate(-viewW / 2, -focusY);

    const radiusComp = 1 / Math.pow(scale, 0.72);
    const detailThreshold = Math.min(1, 0.42 + Math.min(1, zoomT) * 2.15);

    for (let i = 0; i < portraitParticles.length; i++) {
      const p = portraitParticles[i];
      if (p.detailTier > detailThreshold) continue;

      const delayMs = p.delay * 950;
      const localT = Math.max(0, Math.min(1, (elapsed - delayMs) / CONFIG.duration));
      const eased = easeInOutCubic(localT);

      const x = p.x + (p.tx - p.x) * eased;
      const y = p.y + (p.ty - p.y) * eased;

      const drawRadius = Math.max(0.45, p.radius * radiusComp);
      const hairBoost = p.isHair ? 0.52 : 1.0;
      const alpha = Math.min(0.98, (0.22 + eased * 0.65 * p.brightness + p.brightness * 0.2) * hairBoost) * portraitAlpha;

      ctx.fillStyle = `rgba(${p.r}, ${p.g}, ${p.b}, ${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(x, y, drawRadius, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  // 2) طبقة الظرف والختم القلبي
  const envExitAlpha = elapsed <= envExitStartAt
    ? 1
    : Math.max(0, 1 - (elapsed - envExitStartAt) / CONFIG.envelopeExitDuration);

  if (elapsed >= envStartAt && envExitAlpha > 0.01) {
    const openT = easeInOutCubic(Math.max(0, Math.min(1, (elapsed - openStartAt) / CONFIG.flapOpenDuration)));
    const flipAngle = openT * Math.PI;
    const cosFlip = Math.cos(flipAngle);

    for (let i = 0; i < envelopeParticles.length; i++) {
      const p = envelopeParticles[i];
      const localT = Math.max(0, Math.min(1, (elapsed - envStartAt - p.delay * 850) / CONFIG.envelopeAssemble));
      const eased = easeInOutCubic(localT);

      let x = p.x + (p.tx - p.x) * eased;
      let y = p.y + (p.ty - p.y) * eased;
      let radius = p.radius;
      let r = p.r;
      let g = p.g;
      let b = p.b;
      let alpha = Math.min(0.99, (0.2 + eased * 0.8) * envExitAlpha);

      if ((p.part === "flap" || p.part === "seal") && openT > 0) {
        const dy = y - p.pivotY;
        y = p.pivotY + dy * cosFlip;

        const backMix = Math.max(0, -cosFlip);
        if (p.part === "seal") {
          r = Math.round(r * (1 - backMix * 0.45));
          g = Math.round(g * (1 - backMix * 0.45));
          b = Math.round(b * (1 - backMix * 0.45));
          radius *= 1 - backMix * 0.22;
          alpha *= 1 - backMix * 0.25;
        } else {
          r = Math.round(r * (1 - backMix * 0.14));
          g = Math.round(g * (1 - backMix * 0.14));
          b = Math.round(b * (1 - backMix * 0.14));
        }
      }

      if (alpha <= 0.02) continue;

      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 3) خروج الورقة والكتابة حرفاً بحرف
  if (elapsed >= openEndAt && elapsed < envExitEndAt) {
    letterOverlay.classList.add("emerging");
    if (elapsed >= openEndAt + 600) {
      letterOverlay.classList.add("visible");
    }
    const charsCount = Math.min(
      LETTER_MESSAGE.length,
      Math.floor((elapsed - typeStartAt) / CONFIG.typewriterSpeed) + 1
    );
    letterText.textContent = LETTER_MESSAGE.slice(0, Math.max(0, charsCount));
    letterOverlay.style.opacity = String(envExitAlpha);
  } else {
    letterOverlay.style.opacity = "0";
    letterOverlay.classList.remove("emerging", "visible");
  }

  // 4) باقة التوليب 2D بتفاصيل أرقى وتكوّن مخفي أبطأ
  if (elapsed >= bouquetStartAt) {
    const bElapsed = elapsed - bouquetStartAt;
    renderBouquetToBuffer(viewW, viewH, now, bElapsed);
    ctx.drawImage(bouquetBuffer, 0, 0, viewW, viewH);
  }

  animationId = requestAnimationFrame(render);
}

function restartAnimation(advanceFormation = false) {
  if (advanceFormation) {
    formationIndex = (formationIndex + 1) % BOUQUET_FORMATIONS.length;
  }
  cancelAnimationFrame(animationId);
  letterText.textContent = "";
  letterOverlay.style.opacity = "0";
  letterOverlay.classList.remove("emerging", "visible");
  resizeCanvas();
  if (!sourceImage) return;
  buildPortraitParticles(sourceImage);
  buildEnvelopeParticles();
  buildBouquetParticles();
  buildAmbientParticles();
  startTime = 0;
  ctx.clearRect(0, 0, canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight);
  animationId = requestAnimationFrame(render);
}

window.addEventListener("resize", () => {
  clearTimeout(window.__resizeTimer);
  window.__resizeTimer = setTimeout(() => restartAnimation(false), 180);
});

replayBtn.addEventListener("click", () => restartAnimation(true));

const img = new Image();
img.onload = () => {
  sourceImage = img;
  restartAnimation(false);
};
img.onerror = (e) => {
  console.error("فشل تحميل الصورة من:", PORTRAIT_SRC, e);
  resizeCanvas();
  ctx.fillStyle = "#ff6b6b";
  ctx.font = "20px sans-serif";
  ctx.fillText("تعذر تحميل الصورة من assets/portrait.jpg", 24, 48);
};
img.src = PORTRAIT_SRC;