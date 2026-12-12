import { encode as encodeQr, toSvg as qrToSvg } from "../../shared/qr.js";
import { showToast } from "./layout.js";

/**
 * Render an offline crisp ISO-18004 SVG QR code for a URL.
 */
export function renderQrSvg(url, opts = {}) {
  return qrToSvg(url, {
    margin: 3,
    fg: "#1A1D22",
    bg: "#FFFFFF",
    ...opts
  });
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/**
 * Generate and download a printable 1200x1600 PNG QR-poster for classrooms or newspapers.
 */
export function downloadQrPosterPng({ url, title = "Algemeen Publiek", slug = "algemeen" }) {
  const qr = encodeQr(url);
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 1600;
  const ctx = canvas.getContext("2d");

  // White poster background with SyntraPXL signal red top & bottom accents
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, 1200, 1600);

  ctx.fillStyle = "#FF3521";
  ctx.fillRect(0, 0, 1200, 34);

  ctx.fillStyle = "#22262D";
  ctx.fillRect(0, 1520, 1200, 80);

  // Header
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#22262D";
  ctx.font = '700 54px "Barlow Condensed", "Lato", sans-serif';
  ctx.fillText("P-DOOM.BE · DE STEM VAN HET VOLK", 600, 132);

  ctx.fillStyle = "#FF3521";
  ctx.font = '700 74px "Barlow Condensed", "Lato", sans-serif';
  ctx.fillText("WORDT AI HET EINDE VAN DE MENSHEID?", 600, 224);

  ctx.fillStyle = "#4E5460";
  ctx.font = '700 32px "Lato", sans-serif';
  ctx.fillText(title, 600, 286, 1080);

  // Subtle framed QR card
  drawRoundedRect(ctx, 180, 336, 840, 840, 40);
  ctx.fillStyle = "#F6F6F6";
  ctx.fill();
  ctx.strokeStyle = "#D0D3D8";
  ctx.lineWidth = 4;
  ctx.stroke();

  const qrPx = 740;
  const margin = 4;
  const modSize = qrPx / (qr.size + margin * 2);
  const ox = (1200 - qrPx) / 2;
  const oy = 386;

  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(ox, oy, qrPx, qrPx);

  ctx.fillStyle = "#1A1D22";
  for (let r = 0; r < qr.size; r++) {
    for (let c = 0; c < qr.size; c++) {
      if (qr.modules[r][c] === 1) {
        ctx.fillRect(
          Math.floor(ox + (c + margin) * modSize),
          Math.floor(oy + (r + margin) * modSize),
          Math.ceil(modSize),
          Math.ceil(modSize)
        );
      }
    }
  }

  // URL under QR
  ctx.fillStyle = "#22262D";
  ctx.font = '700 28px "IBM Plex Mono", monospace';
  ctx.fillText(url, 600, 1244, 1080);

  // Callout strip
  drawRoundedRect(ctx, 120, 1296, 960, 174, 32);
  ctx.fillStyle = "#22262D";
  ctx.fill();

  ctx.fillStyle = "#FFFFFF";
  ctx.font = '900 34px "Lato", sans-serif';
  ctx.fillText("Scan met je gsm · 1 klik JA of NEE", 600, 1366);

  ctx.fillStyle = "#FF6253";
  ctx.font = '700 26px "Lato", sans-serif';
  ctx.fillText("Volg live de aftelklok T50 en deel je 'I VOTED' kaart", 600, 1418);

  // Footer
  ctx.fillStyle = "#FFFFFF";
  ctx.font = '700 24px "Lato", sans-serif';
  ctx.fillText("Initiatief van cursisten Full stack & AI automation developer · SyntraPXL", 600, 1568);

  const a = document.createElement("a");
  a.href = canvas.toDataURL("image/png");
  a.download = `pdoom-qr-poster-${slug}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  showToast("Printbare QR-poster (1200x1600 PNG) gedownload!");
}
