import { THEMES, SOURCE_LABELS } from "../../shared/schema.js";
import { computeCox, CURRENT_DRIVERS } from "../../shared/risk-engine.js";
import { withBase } from "../base-path.js";
import { createMotorkapScene } from "../three/motorkap-scene.js";

function injectMotorkapPageStyles() {
  if (typeof document === "undefined") return;
  if (document.getElementById("pdoom-motorkap-page-css")) return;

  const style = document.createElement("style");
  style.id = "pdoom-motorkap-page-css";
  style.textContent = `
    .mk-page {
      position: relative;
      width: 100%;
      height: 100vh;
      min-height: 620px;
      background: #12151B;
      color: #FFFFFF;
      overflow: hidden;
      font-family: "Lato", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    .mk-canvas-layer {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      z-index: 1;
    }
    .mk-hud-top {
      position: absolute;
      top: 16px;
      left: 16px;
      right: 16px;
      z-index: 10;
      display: flex;
      flex-direction: column;
      gap: 10px;
      pointer-events: none;
    }
    .mk-hud-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
    }
    .mk-hud-group {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      pointer-events: auto;
    }
    .mk-pill-btn {
      appearance: none;
      border: 1px solid rgba(255, 255, 255, 0.16);
      background: rgba(26, 29, 34, 0.86);
      backdrop-filter: blur(14px);
      color: #FFFFFF;
      border-radius: 999px;
      padding: 8px 15px;
      font-family: "Lato", sans-serif;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 7px;
      transition: background 0.15s ease, border-color 0.15s ease, transform 0.15s ease;
    }
    .mk-pill-btn:hover {
      background: rgba(34, 38, 45, 0.96);
      border-color: rgba(255, 255, 255, 0.34);
    }
    .mk-pill-btn.is-primary {
      background: #FF3521;
      border-color: #FF3521;
      color: #FFFFFF;
    }
    .mk-pill-btn.is-primary:hover {
      background: #FF6253;
      border-color: #FF6253;
    }
    .mk-segmented {
      display: inline-flex;
      background: rgba(26, 29, 34, 0.88);
      backdrop-filter: blur(14px);
      border: 1px solid rgba(255, 255, 255, 0.14);
      border-radius: 999px;
      padding: 3px;
      gap: 2px;
      pointer-events: auto;
    }
    .mk-seg-btn {
      appearance: none;
      border: 0;
      background: transparent;
      color: #8C95A6;
      border-radius: 999px;
      padding: 6px 13px;
      font-family: "Lato", sans-serif;
      font-size: 12.5px;
      font-weight: 700;
      cursor: pointer;
      transition: background 0.15s ease, color 0.15s ease;
    }
    .mk-seg-btn:hover {
      color: #FFFFFF;
    }
    .mk-seg-btn.is-active {
      background: #FF3521;
      color: #FFFFFF;
    }
    .mk-seg-btn.is-active-amber {
      background: #FBBA00;
      color: #12151B;
    }
    .mk-seg-btn.is-active-green {
      background: #009B48;
      color: #FFFFFF;
    }
    .mk-brand-badge {
      background: rgba(26, 29, 34, 0.86);
      backdrop-filter: blur(14px);
      border: 1px solid rgba(255, 255, 255, 0.14);
      border-radius: 999px;
      padding: 7px 14px;
      font-family: "IBM Plex Mono", ui-monospace, monospace;
      font-size: 12px;
      color: #D0D3D8;
      display: inline-flex;
      align-items: center;
      gap: 8px;
    }
    .mk-hills-strip {
      display: flex;
      align-items: center;
      gap: 6px;
      overflow-x: auto;
      padding-bottom: 2px;
      pointer-events: auto;
      scrollbar-width: none;
    }
    .mk-hills-strip::-webkit-scrollbar {
      display: none;
    }
    .mk-hill-pill {
      appearance: none;
      flex: 0 0 auto;
      border: 1px solid rgba(255, 255, 255, 0.12);
      background: rgba(26, 29, 34, 0.78);
      backdrop-filter: blur(12px);
      color: #D0D3D8;
      border-radius: 999px;
      padding: 5px 11px;
      font-family: "Lato", sans-serif;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      transition: all 0.15s ease;
    }
    .mk-hill-pill:hover {
      border-color: rgba(255, 255, 255, 0.35);
      color: #FFFFFF;
    }
    .mk-hill-pill.is-active {
      background: rgba(34, 38, 45, 0.96);
      border-color: #FBBA00;
      color: #FFFFFF;
      box-shadow: 0 0 12px rgba(251, 186, 0, 0.25);
    }
    .mk-hill-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      flex-shrink: 0;
    }
    .mk-hill-count {
      font-family: "IBM Plex Mono", ui-monospace, monospace;
      font-size: 11px;
      color: #8C95A6;
    }

    /* Bottom-left Flight Instrument HUD */
    .mk-instrument-hud {
      position: absolute;
      left: 16px;
      bottom: 16px;
      z-index: 10;
      width: 340px;
      max-width: calc(100vw - 32px);
      background: rgba(26, 29, 34, 0.88);
      backdrop-filter: blur(18px);
      border: 1px solid rgba(255, 255, 255, 0.14);
      border-radius: 24px;
      padding: 16px 18px;
      box-shadow: 0 12px 36px rgba(0, 0, 0, 0.45);
      pointer-events: auto;
    }
    .mk-inst-top {
      display: flex;
      align-items: center;
      gap: 14px;
      margin-bottom: 12px;
    }
    .mk-compass-wrap {
      width: 66px;
      height: 66px;
      flex-shrink: 0;
      position: relative;
    }
    .mk-inst-metrics {
      flex: 1;
      min-width: 0;
    }
    .mk-gov-badge {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 3px 9px;
      border-radius: 999px;
      font-family: "IBM Plex Mono", ui-monospace, monospace;
      font-size: 10.5px;
      font-weight: 600;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      margin-bottom: 5px;
    }
    .mk-gov-badge.is-green { background: rgba(0, 155, 72, 0.22); color: #009B48; border: 1px solid rgba(0, 155, 72, 0.45); }
    .mk-gov-badge.is-orange { background: rgba(251, 186, 0, 0.2); color: #FBBA00; border: 1px solid rgba(251, 186, 0, 0.45); }
    .mk-gov-badge.is-red { background: rgba(255, 53, 33, 0.22); color: #FF3521; border: 1px solid rgba(255, 53, 33, 0.45); }
    .mk-t50-line {
      font-family: "Barlow Condensed", "Lato", sans-serif;
      font-size: 26px;
      font-weight: 700;
      line-height: 1.05;
      color: #FFFFFF;
      letter-spacing: 0.02em;
    }
    .mk-lambda-line {
      font-family: "IBM Plex Mono", ui-monospace, monospace;
      font-variant-numeric: tabular-nums;
      font-size: 11.5px;
      color: #8C95A6;
      margin-top: 2px;
    }
    .mk-drivers-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 6px;
      margin-bottom: 10px;
    }
    .mk-driver-cell {
      background: rgba(18, 21, 27, 0.72);
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 12px;
      padding: 6px 8px;
      text-align: center;
    }
    .mk-driver-lbl {
      display: block;
      font-family: "IBM Plex Mono", ui-monospace, monospace;
      font-size: 10px;
      color: #8C95A6;
      letter-spacing: 0.06em;
    }
    .mk-driver-val {
      display: block;
      font-family: "IBM Plex Mono", ui-monospace, monospace;
      font-variant-numeric: tabular-nums;
      font-size: 13px;
      font-weight: 600;
      color: #FFFFFF;
      margin-top: 1px;
    }
    .mk-inst-foot {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      padding-top: 9px;
      border-top: 1px solid rgba(255, 255, 255, 0.1);
      font-size: 12px;
      color: #D0D3D8;
    }
    .mk-inst-hill {
      font-weight: 700;
      color: #FBBA00;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .mk-inst-counts {
      font-family: "IBM Plex Mono", ui-monospace, monospace;
      font-size: 11px;
      color: #8C95A6;
      flex-shrink: 0;
    }
    .mk-flight-hint {
      margin-top: 7px;
      font-family: "IBM Plex Mono", ui-monospace, monospace;
      font-size: 10.5px;
      color: #8C95A6;
    }

    /* Hover Reticle Tooltip */
    .mk-hover-tip {
      position: absolute;
      z-index: 15;
      pointer-events: none;
      background: rgba(18, 21, 27, 0.94);
      border: 1px solid rgba(255, 255, 255, 0.22);
      border-radius: 14px;
      padding: 9px 13px;
      max-width: 270px;
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.5);
      transform: translate(-50%, -118%);
      display: none;
    }

    /* Right Slide-in Glass Drawer */
    .mk-drawer {
      position: absolute;
      top: 108px;
      right: 16px;
      bottom: 16px;
      width: 420px;
      max-width: calc(100vw - 32px);
      z-index: 20;
      background: rgba(26, 29, 34, 0.92);
      backdrop-filter: blur(22px);
      border: 1px solid rgba(255, 255, 255, 0.16);
      border-radius: 26px;
      box-shadow: 0 18px 48px rgba(0, 0, 0, 0.55);
      display: flex;
      flex-direction: column;
      transform: translateX(calc(100% + 28px));
      opacity: 0;
      pointer-events: none;
      transition: transform 0.26s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease;
    }
    .mk-drawer.is-open {
      transform: translateX(0);
      opacity: 1;
      pointer-events: auto;
    }
    .mk-drawer-head {
      padding: 18px 20px 14px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.1);
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 10px;
    }
    .mk-drawer-badges {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-bottom: 8px;
    }
    .mk-badge {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 3px 9px;
      border-radius: 999px;
      font-family: "IBM Plex Mono", ui-monospace, monospace;
      font-size: 11px;
      font-weight: 600;
      background: rgba(255, 255, 255, 0.08);
      color: #D0D3D8;
    }
    .mk-badge-override {
      background: rgba(251, 186, 0, 0.2);
      border: 1px solid rgba(251, 186, 0, 0.5);
      color: #FBBA00;
    }
    .mk-drawer-close {
      appearance: none;
      border: 1px solid rgba(255, 255, 255, 0.18);
      background: rgba(18, 21, 27, 0.7);
      color: #FFFFFF;
      width: 32px;
      height: 32px;
      border-radius: 50%;
      font-size: 16px;
      line-height: 1;
      cursor: pointer;
      flex-shrink: 0;
    }
    .mk-drawer-close:hover {
      background: #FF3521;
      border-color: #FF3521;
    }
    .mk-drawer-title {
      font-family: "Barlow Condensed", "Lato", sans-serif;
      font-size: 24px;
      font-weight: 700;
      line-height: 1.12;
      margin: 0;
      color: #FFFFFF;
    }
    .mk-drawer-body {
      padding: 16px 20px;
      overflow-y: auto;
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .mk-drawer-summary {
      font-size: 14px;
      line-height: 1.5;
      color: #D0D3D8;
      margin: 0;
    }
    .mk-override-note {
      background: rgba(251, 186, 0, 0.12);
      border: 1px solid rgba(251, 186, 0, 0.35);
      border-radius: 14px;
      padding: 10px 12px;
      font-size: 12.5px;
      color: #FBBA00;
    }
    .mk-score-strip {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 8px;
    }
    .mk-score-chip {
      background: rgba(18, 21, 27, 0.75);
      border: 1px solid rgba(255, 255, 255, 0.09);
      border-radius: 12px;
      padding: 7px 6px;
      text-align: center;
      font-family: "IBM Plex Mono", ui-monospace, monospace;
    }
    .mk-score-chip span {
      display: block;
      font-size: 10px;
      color: #8C95A6;
    }
    .mk-score-chip strong {
      font-size: 14px;
      color: #FFFFFF;
    }
    .mk-agreement-box {
      background: rgba(18, 21, 27, 0.7);
      border: 1px solid rgba(255, 255, 255, 0.09);
      border-radius: 14px;
      padding: 10px 12px;
    }
    .mk-agreement-head {
      display: flex;
      justify-content: space-between;
      font-family: "IBM Plex Mono", ui-monospace, monospace;
      font-size: 11.5px;
      margin-bottom: 6px;
    }
    .mk-agreement-bar {
      height: 7px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.1);
      overflow: hidden;
    }
    .mk-agreement-fill {
      height: 100%;
      border-radius: 999px;
      transition: width 0.25s ease;
    }
    .mk-runs-title {
      font-family: "IBM Plex Mono", ui-monospace, monospace;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #8C95A6;
      margin: 0;
    }
    .mk-run-card {
      background: rgba(18, 21, 27, 0.76);
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 16px;
      padding: 11px 13px;
    }
    .mk-run-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      margin-bottom: 6px;
      font-family: "IBM Plex Mono", ui-monospace, monospace;
      font-size: 11.5px;
    }
    .mk-run-scores {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
      font-family: "IBM Plex Mono", ui-monospace, monospace;
      font-size: 11px;
      color: #FBBA00;
      margin-bottom: 6px;
    }
    .mk-run-rationale {
      font-size: 12.5px;
      line-height: 1.45;
      color: #D0D3D8;
      margin: 0;
    }
    .mk-drawer-foot {
      padding: 14px 20px 18px;
      border-top: 1px solid rgba(255, 255, 255, 0.1);
      display: flex;
      gap: 10px;
    }
    .mk-dossier-btn {
      width: 100%;
      appearance: none;
      border: 0;
      border-radius: 999px;
      background: #FF3521;
      color: #FFFFFF;
      font-family: "Lato", sans-serif;
      font-size: 14px;
      font-weight: 900;
      padding: 12px 18px;
      cursor: pointer;
      transition: background 0.16s ease;
    }
    .mk-dossier-btn:hover {
      background: #FF6253;
    }
    @media (max-width: 720px) {
      .mk-instrument-hud {
        width: calc(100vw - 32px);
        padding: 12px 14px;
      }
      .mk-drawer {
        top: 16px;
        width: calc(100vw - 32px);
      }
    }
  `;
  document.head.appendChild(style);
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmtSigned(num, decimals = 2) {
  const n = Number.isFinite(num) ? num : 0;
  return (n >= 0 ? "+" : "") + n.toFixed(decimals);
}

function fmtIntSigned(num) {
  const n = Number.isFinite(num) ? Math.round(num) : 0;
  return (n > 0 ? "+" : "") + String(n);
}

function normalizeBeaconRun(run, idx, fallbackBeacon) {
  let parsedRaw = null;
  if (run && typeof run.raw_json === "string") {
    try {
      parsedRaw = JSON.parse(run.raw_json);
    } catch (_e) {
      parsedRaw = null;
    }
  } else if (run && typeof run.raw_json === "object" && run.raw_json !== null) {
    parsedRaw = run.raw_json;
  }

  const scores = (run && run.scores)
    || (parsedRaw && parsedRaw.scores)
    || {
      gov: run && Number.isFinite(run.gov_score) ? run.gov_score : (fallbackBeacon.scores ? fallbackBeacon.scores.gov : 0),
      zoo: run && Number.isFinite(run.zoo_score) ? run.zoo_score : (fallbackBeacon.scores ? fallbackBeacon.scores.zoo : 0),
      mier: run && Number.isFinite(run.mier_score) ? run.mier_score : (fallbackBeacon.scores ? fallbackBeacon.scores.mier : 0),
      doom: run && Number.isFinite(run.doom_score) ? run.doom_score : (fallbackBeacon.scores ? fallbackBeacon.scores.doom : 0)
    };

  const rationale = (run && (run.rationale || run.rationale_nl))
    || (parsedRaw && parsedRaw.rationale)
    || fallbackBeacon.rationale_nl
    || "Geen afzonderlijke run-toelichting beschikbaar.";

  return {
    runIndex: (run && run.run_index) || (idx + 1),
    modelId: (run && run.model_id) || "llm-classificatie",
    scores,
    rationale
  };
}

function buildCompassSvg(headingDeg) {
  return `
    <svg viewBox="0 0 80 80" width="66" height="66" aria-hidden="true">
      <circle cx="40" cy="40" r="36" fill="#12151B" stroke="#4E5460" stroke-width="1.5" />
      <circle cx="40" cy="40" r="28" fill="none" stroke="rgba(255,255,255,0.12)" stroke-dasharray="2 4" />
      <text x="40" y="13" text-anchor="middle" fill="#FF3521" font-family="IBM Plex Mono, monospace" font-size="8" font-weight="700">N</text>
      <text x="68" y="43" text-anchor="middle" fill="#8C95A6" font-family="IBM Plex Mono, monospace" font-size="7">O</text>
      <text x="40" y="72" text-anchor="middle" fill="#8C95A6" font-family="IBM Plex Mono, monospace" font-size="7">Z</text>
      <text x="12" y="43" text-anchor="middle" fill="#8C95A6" font-family="IBM Plex Mono, monospace" font-size="7">W</text>
      <g data-role="compass-needle" transform="rotate(${headingDeg} 40 40)">
        <polygon points="40,16 44,40 40,36 36,40" fill="#FF3521" />
        <polygon points="40,64 44,40 40,44 36,40" fill="#8C95A6" />
        <circle cx="40" cy="40" r="3.2" fill="#FBBA00" />
      </g>
    </svg>
  `;
}

/**
 * Render the fullscreen 3D Motorkap HUD experience inside containerEl.
 */
export function renderMotorkapPage(containerEl, { navigate, initialMode = "news", initialGroup = "algemeen" } = {}) {
  if (!containerEl) {
    throw new Error("renderMotorkapPage requires a container element.");
  }

  injectMotorkapPageStyles();

  let currentMode = initialMode === "bayes" ? "bayes" : "news";
  const currentGroup = initialGroup || "algemeen";
  let autopilot = true;
  let activeHillId = THEMES[0].id;
  let selectedBeacon = null;
  let currentPayload = null;
  let destroyed = false;
  let abortController = null;

  const fallbackCox = computeCox(CURRENT_DRIVERS);

  function go(path) {
    if (typeof navigate === "function") {
      navigate(path);
      return;
    }
    window.history.pushState({}, "", path);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }

  containerEl.innerHTML = "";
  const page = document.createElement("div");
  page.className = "mk-page";
  page.innerHTML = `
    <div class="mk-canvas-layer" data-role="canvas-layer"></div>

    <div class="mk-hud-top">
      <div class="mk-hud-row">
        <div class="mk-hud-group">
          <button type="button" class="mk-pill-btn" data-role="back-btn">
            <span aria-hidden="true">&lt;-</span>
            <span>Terug naar Nu</span>
          </button>
          <div class="mk-brand-badge">
            <span style="color:#FBBA00;font-weight:700;">p-doom.be</span>
            <span>·</span>
            <span>Piep onder de motorkap</span>
          </div>
        </div>

        <div class="mk-hud-group">
          <div class="mk-segmented" role="group" aria-label="Modelmodus">
            <button type="button" class="mk-seg-btn ${currentMode === "news" ? "is-active" : ""}" data-mode="news">Nieuwsmodel</button>
            <button type="button" class="mk-seg-btn ${currentMode === "bayes" ? "is-active-amber" : ""}" data-mode="bayes">+ Stem van het Volk</button>
          </div>

          <div class="mk-segmented" role="group" aria-label="Cameramodus">
            <button type="button" class="mk-seg-btn is-active-green" data-flight="auto">Autopiloot</button>
            <button type="button" class="mk-seg-btn" data-flight="free">Vrije vlucht</button>
          </div>
        </div>
      </div>

      <div class="mk-hills-strip" data-role="hills-strip"></div>
    </div>

    <div class="mk-instrument-hud" data-role="instrument-hud">
      <div class="mk-inst-top">
        <div class="mk-compass-wrap" data-role="compass-wrap">
          ${buildCompassSvg(0)}
        </div>
        <div class="mk-inst-metrics">
          <span class="mk-gov-badge is-orange" data-role="gov-badge">${escapeHtml(fallbackCox.govLevel.shortLabel)}</span>
          <div class="mk-t50-line" data-role="t50-line">T50 ${fallbackCox.t50.toFixed(2)}j · ca. ${Math.round(2026 + fallbackCox.t50)}</div>
          <div class="mk-lambda-line" data-role="lambda-line">Lambda(t) = ${fallbackCox.lambdaTotal.toFixed(4)} / jaar</div>
        </div>
      </div>

      <div class="mk-drivers-grid" data-role="drivers-grid">
        <div class="mk-driver-cell"><span class="mk-driver-lbl">GOV</span><span class="mk-driver-val">${fmtSigned(CURRENT_DRIVERS.gov)}</span></div>
        <div class="mk-driver-cell"><span class="mk-driver-lbl">ZOO</span><span class="mk-driver-val">${fmtSigned(CURRENT_DRIVERS.zoo)}</span></div>
        <div class="mk-driver-cell"><span class="mk-driver-lbl">MIER</span><span class="mk-driver-val">${fmtSigned(CURRENT_DRIVERS.mier)}</span></div>
        <div class="mk-driver-cell"><span class="mk-driver-lbl">DOOM</span><span class="mk-driver-val">${fmtSigned(CURRENT_DRIVERS.doom)}</span></div>
      </div>

      <div class="mk-inst-foot">
        <span class="mk-inst-hill" data-role="active-hill-name">${escapeHtml(THEMES[0].name)}</span>
        <span class="mk-inst-counts" data-role="counts-line">9 gebeurtenissen</span>
      </div>
      <div class="mk-flight-hint" data-role="flight-hint">
        Autopiloot actief · Sleep of druk WASD/Pijltjes om zelf te vliegen
      </div>
    </div>

    <div class="mk-hover-tip" data-role="hover-tip"></div>

    <aside class="mk-drawer" data-role="drawer" aria-hidden="true">
      <div class="mk-drawer-head">
        <div>
          <div class="mk-drawer-badges" data-role="drawer-badges"></div>
          <h2 class="mk-drawer-title" data-role="drawer-title">Selecteer een baken</h2>
        </div>
        <button type="button" class="mk-drawer-close" data-role="drawer-close" aria-label="Sluit paneel">x</button>
      </div>
      <div class="mk-drawer-body" data-role="drawer-body"></div>
      <div class="mk-drawer-foot">
        <button type="button" class="mk-dossier-btn" data-role="dossier-btn">Open volledig dossier -&gt;</button>
      </div>
    </aside>
  `;
  containerEl.appendChild(page);

  const canvasLayer = page.querySelector('[data-role="canvas-layer"]');
  const hillsStrip = page.querySelector('[data-role="hills-strip"]');
  const compassWrap = page.querySelector('[data-role="compass-wrap"]');
  const govBadge = page.querySelector('[data-role="gov-badge"]');
  const t50Line = page.querySelector('[data-role="t50-line"]');
  const lambdaLine = page.querySelector('[data-role="lambda-line"]');
  const driversGrid = page.querySelector('[data-role="drivers-grid"]');
  const activeHillNameEl = page.querySelector('[data-role="active-hill-name"]');
  const countsLine = page.querySelector('[data-role="counts-line"]');
  const flightHintEl = page.querySelector('[data-role="flight-hint"]');
  const hoverTip = page.querySelector('[data-role="hover-tip"]');
  const drawer = page.querySelector('[data-role="drawer"]');
  const drawerBadges = page.querySelector('[data-role="drawer-badges"]');
  const drawerTitle = page.querySelector('[data-role="drawer-title"]');
  const drawerBody = page.querySelector('[data-role="drawer-body"]');
  const drawerClose = page.querySelector('[data-role="drawer-close"]');
  const dossierBtn = page.querySelector('[data-role="dossier-btn"]');
  const backBtn = page.querySelector('[data-role="back-btn"]');

  const modeBtns = Array.from(page.querySelectorAll("[data-mode]"));
  const flightBtns = Array.from(page.querySelectorAll("[data-flight]"));

  function updateModeButtons() {
    modeBtns.forEach((btn) => {
      const m = btn.getAttribute("data-mode");
      btn.classList.remove("is-active", "is-active-amber");
      if (m === currentMode) {
        btn.classList.add(m === "bayes" ? "is-active-amber" : "is-active");
      }
    });
  }

  function updateFlightButtons() {
    flightBtns.forEach((btn) => {
      const f = btn.getAttribute("data-flight");
      btn.classList.toggle("is-active-green", (f === "auto" && autopilot) || (f === "free" && !autopilot));
    });
    if (flightHintEl) {
      flightHintEl.textContent = autopilot
        ? "Autopiloot actief · Sleep of druk WASD/Pijltjes om zelf te vliegen"
        : "Vrije vlucht · Sleep om te kijken · WASD/Pijltjes · Scroll voor zoom";
    }
  }

  function renderHillsStrip() {
    const hills = (currentPayload && Array.isArray(currentPayload.hills) && currentPayload.hills.length > 0)
      ? currentPayload.hills
      : THEMES.map((t) => ({ id: t.id, slug: t.id, name: t.name, accentHex: t.accent_hex, eventCount: 0 }));

    hillsStrip.innerHTML = hills.map((h) => {
      const safeHex = (h.accentHex || "#8C95A6").toUpperCase() === "#22262D" ? "#8C95A6" : (h.accentHex || "#8C95A6");
      const isActive = h.id === activeHillId || h.slug === activeHillId;
      const shortName = h.name.split("&")[0].split("(")[0].trim();
      const countText = Number.isFinite(h.eventCount) ? h.eventCount : 0;
      return `
        <button type="button" class="mk-hill-pill ${isActive ? "is-active" : ""}" data-hill-id="${escapeHtml(h.id)}">
          <span class="mk-hill-dot" style="background:${escapeHtml(safeHex)};"></span>
          <span>${escapeHtml(shortName)}</span>
          <span class="mk-hill-count">${countText}</span>
        </button>
      `;
    }).join("");
  }

  function updateInstrumentHud(payload) {
    if (!payload) return;
    const active = payload.activeResult || (currentMode === "bayes" ? payload.bayes : payload.cox) || fallbackCox;
    const drivers = payload.drivers || CURRENT_DRIVERS;
    const gov = active.govLevel || fallbackCox.govLevel;
    const t50 = Number.isFinite(active.t50) ? active.t50 : fallbackCox.t50;
    const lam = Number.isFinite(active.lambdaTotal) ? active.lambdaTotal : fallbackCox.lambdaTotal;

    if (govBadge) {
      const code = gov && gov.code ? gov.code : "orange";
      govBadge.className = `mk-gov-badge is-${code}`;
      govBadge.textContent = (gov && gov.label) ? gov.label : "STATUS: ORANJE";
    }
    if (t50Line) {
      t50Line.textContent = `T50 ${t50.toFixed(2)}j · ca. ${Math.round(2026 + t50)}`;
    }
    if (lambdaLine) {
      lambdaLine.textContent = `Lambda(t) = ${lam.toFixed(4)} / jaar`;
    }
    if (driversGrid) {
      driversGrid.innerHTML = `
        <div class="mk-driver-cell"><span class="mk-driver-lbl">GOV</span><span class="mk-driver-val">${fmtSigned(drivers.gov)}</span></div>
        <div class="mk-driver-cell"><span class="mk-driver-lbl">ZOO</span><span class="mk-driver-val">${fmtSigned(drivers.zoo)}</span></div>
        <div class="mk-driver-cell"><span class="mk-driver-lbl">MIER</span><span class="mk-driver-val">${fmtSigned(drivers.mier)}</span></div>
        <div class="mk-driver-cell"><span class="mk-driver-lbl">DOOM</span><span class="mk-driver-val">${fmtSigned(drivers.doom)}</span></div>
      `;
    }
    if (countsLine) {
      const evtCount = payload.stats && Number.isFinite(payload.stats.eventsCount)
        ? payload.stats.eventsCount
        : (Array.isArray(payload.beacons) ? payload.beacons.length : 0);
      const artCount = payload.stats && Number.isFinite(payload.stats.articlesCount)
        ? payload.stats.articlesCount
        : 0;
      countsLine.textContent = artCount > 0 ? `${evtCount} gebeurtenissen · ${artCount} art.` : `${evtCount} gebeurtenissen`;
    }
  }

  function updateActiveHillDisplay() {
    const hills = (currentPayload && currentPayload.hills) || THEMES;
    const found = hills.find((h) => h.id === activeHillId || h.slug === activeHillId);
    if (activeHillNameEl && found) {
      activeHillNameEl.textContent = found.name;
    }
    const pills = hillsStrip.querySelectorAll("[data-hill-id]");
    pills.forEach((pill) => {
      const hid = pill.getAttribute("data-hill-id");
      pill.classList.toggle("is-active", hid === activeHillId);
    });
  }

  function openDrawer(beacon) {
    if (!beacon) return;
    selectedBeacon = beacon;
    const tierLabel = SOURCE_LABELS[beacon.source_tier] || beacon.source_tier || "Bron";
    const weight = Number.isFinite(beacon.max_source_weight) ? beacon.max_source_weight.toFixed(2) : "0.80";
    const dateLabel = beacon.occurred_at ? String(beacon.occurred_at).slice(0, 10) : "";
    const isOverride = beacon.status === "manual_override";
    const confidence = Number.isFinite(beacon.confidence) ? beacon.confidence : 1.0;
    const confPct = Math.round(confidence * 100);
    const agreeCount = confidence >= 0.9 ? "3/3" : (confidence >= 0.6 ? "2/3" : "1/3");
    const confColor = confidence >= 0.9 ? "#009B48" : (confidence >= 0.6 ? "#FBBA00" : "#FF3521");

    const scores = beacon.scores || { gov: 0, zoo: 0, mier: 0, doom: 0 };

    const rawRuns = Array.isArray(beacon.runs) && beacon.runs.length > 0
      ? beacon.runs
      : [
          { run_index: 1, model_id: "run-1", scores, rationale: beacon.rationale_nl },
          { run_index: 2, model_id: "run-2", scores, rationale: beacon.rationale_nl },
          { run_index: 3, model_id: "run-3", scores, rationale: beacon.rationale_nl }
        ];
    const runs = rawRuns.slice(0, 3).map((r, idx) => normalizeBeaconRun(r, idx, beacon));

    drawerBadges.innerHTML = `
      <span class="mk-badge" style="border:1px solid ${escapeHtml(beacon.colorHex || "#FBBA00")};color:${escapeHtml(beacon.colorHex || "#FBBA00")};">
        ${escapeHtml(beacon.themeName || beacon.themeSlug || "Thema")}
      </span>
      <span class="mk-badge">${escapeHtml(tierLabel)} · w=${weight}</span>
      ${dateLabel ? `<span class="mk-badge">${escapeHtml(dateLabel)}</span>` : ""}
      ${isOverride ? `<span class="mk-badge mk-badge-override">Handmatig gecorrigeerd</span>` : ""}
    `;

    drawerTitle.textContent = beacon.title_nl || beacon.slug || "Gebeurtenis";

    drawerBody.innerHTML = `
      <p class="mk-drawer-summary">${escapeHtml(beacon.summary_nl || beacon.rationale_nl || "")}</p>

      ${isOverride && beacon.override_note ? `
        <div class="mk-override-note">
          <strong>Redactie-audit:</strong> ${escapeHtml(beacon.override_note)}
        </div>
      ` : ""}

      <div class="mk-score-strip">
        <div class="mk-score-chip"><span>GOV</span><strong>${fmtIntSigned(scores.gov)}</strong></div>
        <div class="mk-score-chip"><span>ZOO</span><strong>${fmtIntSigned(scores.zoo)}</strong></div>
        <div class="mk-score-chip"><span>MIER</span><strong>${fmtIntSigned(scores.mier)}</strong></div>
        <div class="mk-score-chip"><span>DOOM</span><strong>${fmtIntSigned(scores.doom)}</strong></div>
      </div>

      <div class="mk-agreement-box">
        <div class="mk-agreement-head">
          <span>LLM-overeenstemming</span>
          <span style="color:${confColor};font-weight:700;">${confPct}% (${agreeCount} runs)</span>
        </div>
        <div class="mk-agreement-bar">
          <div class="mk-agreement-fill" style="width:${confPct}%;background:${confColor};"></div>
        </div>
      </div>

      <p class="mk-runs-title">3 Onafhankelijke LLM-beoordelingen</p>
      ${runs.map((r) => `
        <div class="mk-run-card">
          <div class="mk-run-top">
            <strong style="color:#FFFFFF;">Run ${r.runIndex}</strong>
            <span style="color:#8C95A6;">${escapeHtml(r.modelId)}</span>
          </div>
          <div class="mk-run-scores">
            <span>gov ${fmtIntSigned(r.scores.gov)}</span>
            <span>·</span>
            <span>zoo ${fmtIntSigned(r.scores.zoo)}</span>
            <span>·</span>
            <span>mier ${fmtIntSigned(r.scores.mier)}</span>
            <span>·</span>
            <span>doom ${fmtIntSigned(r.scores.doom)}</span>
          </div>
          <p class="mk-run-rationale">${escapeHtml(r.rationale)}</p>
        </div>
      `).join("")}
    `;

    drawer.classList.add("is-open");
    drawer.setAttribute("aria-hidden", "false");
  }

  function closeDrawer() {
    selectedBeacon = null;
    drawer.classList.remove("is-open");
    drawer.setAttribute("aria-hidden", "true");
    sceneCtrl.setSelectedSlug(null);
  }

  const sceneCtrl = createMotorkapScene(canvasLayer, {
    variant: "full",
    mode: currentMode,
    initialAutopilot: true,
    onHoverBeacon(beacon, pos) {
      if (!hoverTip) return;
      if (!beacon || !pos) {
        hoverTip.style.display = "none";
        return;
      }
      hoverTip.innerHTML = `
        <div style="font-family:'IBM Plex Mono',monospace;font-size:10.5px;color:${escapeHtml(beacon.colorHex || "#FBBA00")};text-transform:uppercase;margin-bottom:2px;">
          ${escapeHtml(beacon.themeName || beacon.themeSlug)}
        </div>
        <div style="font-size:12.5px;font-weight:700;color:#FFFFFF;line-height:1.3;">
          ${escapeHtml(beacon.title_nl || beacon.slug)}
        </div>
        <div style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:#8C95A6;margin-top:3px;">
          Klik voor 3 LLM-runs
        </div>
      `;
      hoverTip.style.left = Math.max(140, Math.min(page.clientWidth - 140, pos.x)) + "px";
      hoverTip.style.top = Math.max(90, pos.y) + "px";
      hoverTip.style.display = "block";
    },
    onSelectBeacon(beacon) {
      openDrawer(beacon);
    },
    onCameraStateChange(camState) {
      if (typeof camState.autopilot === "boolean" && camState.autopilot !== autopilot) {
        autopilot = camState.autopilot;
        updateFlightButtons();
      }
      if (camState.activeHillId && camState.activeHillId !== activeHillId) {
        activeHillId = camState.activeHillId;
        updateActiveHillDisplay();
      }
      if (Number.isFinite(camState.headingDeg) && compassWrap) {
        const needle = compassWrap.querySelector('[data-role="compass-needle"]');
        if (needle) {
          needle.setAttribute("transform", `rotate(${camState.headingDeg} 40 40)`);
        }
      }
    }
  });

  async function loadMotorkapData() {
    if (destroyed) return;
    if (abortController) abortController.abort();
    abortController = typeof AbortController !== "undefined" ? new AbortController() : null;

    const url = withBase(`/api/v1/motorkap?group=${encodeURIComponent(currentGroup)}&mode=${encodeURIComponent(currentMode)}`);
    try {
      const res = await fetch(url, abortController ? { signal: abortController.signal } : undefined);
      if (!res.ok) return;
      const payload = await res.json();
      if (destroyed) return;
      currentPayload = payload;
      sceneCtrl.setMode(currentMode);
      sceneCtrl.setData(payload);
      renderHillsStrip();
      updateInstrumentHud(payload);
      updateActiveHillDisplay();
    } catch (_err) {
      // Remain cleanly operational with default fallback hills
    }
  }

  // Event wiring
  backBtn.addEventListener("click", () => go("/"));
  drawerClose.addEventListener("click", closeDrawer);
  dossierBtn.addEventListener("click", () => {
    if (selectedBeacon && selectedBeacon.slug) {
      go("/gebeurtenis/" + encodeURIComponent(selectedBeacon.slug));
    }
  });

  modeBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const nextMode = btn.getAttribute("data-mode") === "bayes" ? "bayes" : "news";
      if (nextMode === currentMode) return;
      currentMode = nextMode;
      updateModeButtons();
      sceneCtrl.setMode(currentMode);
      loadMotorkapData();
    });
  });

  flightBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const nextAuto = btn.getAttribute("data-flight") === "auto";
      autopilot = nextAuto;
      updateFlightButtons();
      sceneCtrl.setAutopilot(nextAuto);
    });
  });

  hillsStrip.addEventListener("click", (ev) => {
    const pill = ev.target && ev.target.closest ? ev.target.closest("[data-hill-id]") : null;
    if (!pill) return;
    const hillId = pill.getAttribute("data-hill-id");
    if (!hillId) return;
    activeHillId = hillId;
    autopilot = false;
    updateFlightButtons();
    updateActiveHillDisplay();
    sceneCtrl.flyToHill(hillId);
  });

  function onEscKey(ev) {
    if (ev.key === "Escape" && selectedBeacon) {
      closeDrawer();
    }
  }
  window.addEventListener("keydown", onEscKey);

  renderHillsStrip();
  updateModeButtons();
  updateFlightButtons();
  loadMotorkapData();

  return {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (abortController) {
        abortController.abort();
      }
      window.removeEventListener("keydown", onEscKey);
      sceneCtrl.destroy();
      containerEl.innerHTML = "";
    }
  };
}
