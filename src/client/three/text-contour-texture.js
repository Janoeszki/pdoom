import * as THREE from "three";

const CONTOUR_COLORS = [
  "#FBBA00",
  "#FF3521",
  "#009B48",
  "#8C95A6",
  "#FF6253"
];

function paintContourCanvas(canvas, options = {}) {
  const width = canvas.width;
  const height = canvas.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const drivers = options.drivers || {};
  const lambdaTotal = Number.isFinite(options.lambdaTotal) ? options.lambdaTotal : 0.105;
  const intensity = Math.max(
    0.45,
    Math.min(
      1.6,
      0.65 +
        lambdaTotal * 2.2 +
        Math.abs(Number(drivers.mier || 0)) * 0.14 +
        Math.abs(Number(drivers.doom || 0)) * 0.12
    )
  );

  ctx.clearRect(0, 0, width, height);

  // Deep midnight base matching #12151B
  ctx.fillStyle = "#12151B";
  ctx.fillRect(0, 0, width, height);

  // Subtle precision coordinate grid (64px)
  ctx.strokeStyle = "rgba(140, 149, 166, 0.08)";
  ctx.lineWidth = 1;
  for (let x = 0; x < width; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = 0; y < height; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  // Crisp '+' intersection crosshairs every 128px
  ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
  ctx.lineWidth = 1.25;
  for (let x = 64; x < width; x += 128) {
    for (let y = 64; y < height; y += 128) {
      ctx.beginPath();
      ctx.moveTo(x - 4, y);
      ctx.lineTo(x + 4, y);
      ctx.moveTo(x, y - 4);
      ctx.lineTo(x, y + 4);
      ctx.stroke();
    }
  }

  // Subtle radial interference shimmer accents centered cleanly for RepeatWrapping
  const cx = width * 0.5;
  const cy = height * 0.5;
  const ringCount = 6;
  for (let r = 1; r <= ringCount; r++) {
    const radius = r * 110;
    const accent = CONTOUR_COLORS[(r - 1) % CONTOUR_COLORS.length];
    ctx.save();
    ctx.strokeStyle = accent;
    ctx.globalAlpha = Math.min(0.24, (0.07 + (ringCount - r) * 0.022) * intensity);
    ctx.lineWidth = r % 2 === 0 ? 1.5 : 0.9;
    ctx.setLineDash(r % 2 === 0 ? [12, 16] : [4, 12]);
    ctx.beginPath();
    ctx.ellipse(cx, cy, radius * 1.35, radius * 0.72, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Clean multi-harmonic wave contour isolines (no smeared floor text)
  const bandCount = 38;
  for (let i = 0; i < bandCount; i++) {
    const baseY = (i / bandCount) * height;
    const amp = 11 + (i % 5) * 4.5;
    const freq1 = (Math.PI * 2 * ((i % 3) + 1)) / width;
    const freq2 = (Math.PI * 2 * ((i % 4) + 2)) / width;
    const phase = i * 0.58;
    const color = CONTOUR_COLORS[i % CONTOUR_COLORS.length];
    const isMajor = i % 4 === 0;

    ctx.save();
    ctx.strokeStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = isMajor ? 10 : 4;
    ctx.globalAlpha = Math.min(0.56, (isMajor ? 0.34 : 0.14) * intensity);
    ctx.lineWidth = isMajor ? 1.9 : 0.95;
    ctx.beginPath();
    for (let x = 0; x <= width; x += 16) {
      const y =
        baseY +
        Math.sin(x * freq1 + phase) * amp +
        Math.cos(x * freq2 - phase * 0.7) * (amp * 0.38);
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }
}

/**
 * Create a 2048x1024 dynamic CanvasTexture with topographic wave isolines and precision coordinate grid.
 */
export function createTextContourTexture(options = {}) {
  if (typeof document === "undefined") {
    return null;
  }

  const canvas = document.createElement("canvas");
  canvas.width = 2048;
  canvas.height = 1024;
  paintContourCanvas(canvas, options);

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  texture.userData = { canvas };
  return texture;
}

/**
 * Redraw an existing CanvasTexture created by createTextContourTexture in place.
 */
export function updateTextContourTexture(texture, options = {}) {
  if (!texture || !texture.userData || !texture.userData.canvas) return;
  paintContourCanvas(texture.userData.canvas, options);
  texture.needsUpdate = true;
}
