import * as THREE from "three";

const CONTOUR_COLORS = [
  "#FBBA00",
  "#FF3521",
  "#009B48",
  "#8C95A6",
  "#FF6253",
  "#FFFFFF"
];

function formatSigned(val) {
  const num = Number.isFinite(val) ? val : 0;
  return (num >= 0 ? "+" : "") + num.toFixed(2);
}

function buildStreamLines({ events = [], drivers = {}, t50 = 6.6, lambdaTotal = 0.105 }) {
  const safeT50 = Number.isFinite(t50) ? t50.toFixed(2) : "6.60";
  const safeLam = Number.isFinite(lambdaTotal) ? lambdaTotal.toFixed(4) : "0.1050";

  const formulaTokens = [
    `T50 = ${safeT50}j`,
    `Lambda = ${safeLam}/j`,
    "lambda_k(t) = lambda0_k * exp(0.25*z_k - 0.20*z_g)",
    "P(regie) = exp(-Lambda * 10)",
    `z_gov=${formatSigned(drivers.gov)}`,
    `z_zoo=${formatSigned(drivers.zoo)}`,
    `z_mier=${formatSigned(drivers.mier)}`,
    `z_doom=${formatSigned(drivers.doom)}`,
    "Beta-Binomial + Dirichlet(n0=50)",
    "H=10j · 2026..2036 · sum(P)=1.000"
  ];

  const eventTokens = Array.isArray(events) && events.length > 0
    ? events.map((evt) => {
        const themeCode = String(evt.themeSlug || evt.theme || "MODEL").toUpperCase();
        const weight = Number.isFinite(evt.max_source_weight)
          ? evt.max_source_weight
          : (evt.source && Number.isFinite(evt.source.weight) ? evt.source.weight : 0.8);
        const rawTitle = String(evt.title_nl || evt.title || evt.slug || "Gebeurtenis")
          .replace(/\u2014/g, "-")
          .slice(0, 62);
        return `[${themeCode}] ${rawTitle} · w=${weight.toFixed(2)}`;
      })
    : [
        "[TAKEOVER] Vrijwillige machtsoverdracht & p(zoo) · w=0.80",
        "[MISALIGNMENT] AISI-benchmark detecteert sandbagging · w=0.90",
        "[POLICIES] EU AI Act compute-drempels & audits · w=1.00",
        "[RSI] Geautomatiseerd AI-onderzoek versnelt · w=0.90",
        "[LAB_RACE] Frontier-race onder tijdsdruk · w=0.80",
        "[CAPABILITIES] Nieuwe gigawatt-clusters online · w=0.80",
        "[CYBERSECURITY] Autonome exploit-verificatie · w=0.90",
        "[INSTRUMENTAL] Agentische resource-retentie · w=0.90",
        "[CBRN] Biologische uplift-evaluaties · w=1.00"
      ];

  const lines = [];
  const totalRows = 28;
  for (let row = 0; row < totalRows; row++) {
    const f1 = formulaTokens[row % formulaTokens.length];
    const f2 = formulaTokens[(row + 3) % formulaTokens.length];
    const e1 = eventTokens[row % eventTokens.length];
    const e2 = eventTokens[(row + 5) % eventTokens.length];
    const segments = row % 2 === 0
      ? [f1, e1, f2, e2]
      : [e1, f1, e2, f2];
    lines.push(segments.join("  ::  "));
  }
  return lines;
}

function paintContourCanvas(canvas, options = {}) {
  const width = canvas.width;
  const height = canvas.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.clearRect(0, 0, width, height);

  // Deep midnight base matching #12151B
  ctx.fillStyle = "#12151B";
  ctx.fillRect(0, 0, width, height);

  // Subtle horizontal & vertical coordinate grid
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

  // Fine undulating topographic contour bands
  const bandCount = 34;
  for (let i = 0; i < bandCount; i++) {
    const baseY = (i / bandCount) * height;
    const amp = 10 + (i % 5) * 4;
    const freq = (Math.PI * 2 * ((i % 3) + 1)) / width;
    const phase = i * 0.65;
    const color = CONTOUR_COLORS[i % CONTOUR_COLORS.length];

    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = i % 4 === 0 ? 0.38 : 0.16;
    ctx.lineWidth = i % 4 === 0 ? 1.8 : 0.9;
    ctx.beginPath();
    for (let x = 0; x <= width; x += 16) {
      const y = baseY + Math.sin(x * freq + phase) * amp + Math.cos(x * freq * 2.0 - phase) * (amp * 0.35);
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  // Glowing monospace data streams flowing along undulating paths
  const streamLines = buildStreamLines(options);
  ctx.font = '600 18px "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textBaseline = "middle";

  const rowSpacing = height / streamLines.length;
  for (let r = 0; r < streamLines.length; r++) {
    const lineText = streamLines[r];
    const baseY = (r + 0.5) * rowSpacing;
    const accent = CONTOUR_COLORS[r % CONTOUR_COLORS.length];
    const freq = (Math.PI * 2 * ((r % 2) + 1)) / width;
    const phase = r * 0.42;
    const amp = 7 + (r % 4) * 2.5;

    ctx.save();
    ctx.fillStyle = accent;
    ctx.shadowColor = accent;
    ctx.shadowBlur = r % 3 === 0 ? 12 : 6;
    ctx.globalAlpha = r % 3 === 0 ? 0.92 : 0.66;

    // Tile across horizontal width smoothly for seamless RepeatWrapping
    const charStep = 10.6;
    const loopLen = lineText.length;
    let cursorX = (r * 73) % 240;
    let charIdx = 0;
    while (cursorX < width + 40) {
      const ch = lineText[charIdx % loopLen];
      const y = baseY + Math.sin(cursorX * freq + phase) * amp;
      ctx.fillText(ch, cursorX, y);
      cursorX += charStep;
      charIdx++;
    }
    ctx.restore();
  }
}

/**
 * Create a 2048x1024 dynamic CanvasTexture with undulating model formulas, event titles, and contour lines.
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
