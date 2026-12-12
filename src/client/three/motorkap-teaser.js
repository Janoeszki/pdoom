import { computeCox, CURRENT_DRIVERS } from "../../shared/risk-engine.js";
import { withBase } from "../base-path.js";
import { createMotorkapScene } from "./motorkap-scene.js";

function injectTeaserStyles() {
  if (typeof document === "undefined") return;
  if (document.getElementById("pdoom-motorkap-teaser-css")) return;

  const style = document.createElement("style");
  style.id = "pdoom-motorkap-teaser-css";
  style.textContent = `
    .motorkap-teaser-card {
      position: relative;
      height: 360px;
      border-radius: 36px;
      background: #1A1D22;
      border: 1px solid #22262D;
      overflow: hidden;
      box-shadow: 0 10px 32px rgba(0, 0, 0, 0.16);
      color: #FFFFFF;
      font-family: "Lato", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    .motorkap-teaser-canvas-wrap {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
    }
    .motorkap-teaser-scrim {
      position: absolute;
      inset: 0;
      pointer-events: none;
      z-index: 3;
      background: linear-gradient(
        180deg,
        rgba(18, 21, 27, 0.56) 0%,
        rgba(18, 21, 27, 0.06) 45%,
        rgba(18, 21, 27, 0.78) 100%
      );
    }
    .motorkap-teaser-top {
      position: absolute;
      top: 20px;
      left: 24px;
      right: 24px;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
      flex-wrap: wrap;
      pointer-events: none;
      z-index: 4;
    }
    .motorkap-teaser-eyebrow {
      font-family: "IBM Plex Mono", ui-monospace, monospace;
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #FBBA00;
      margin: 0 0 4px;
    }
    .motorkap-teaser-title {
      font-family: "Barlow Condensed", "Lato", sans-serif;
      font-size: 28px;
      font-weight: 700;
      line-height: 1.05;
      letter-spacing: 0.02em;
      text-transform: uppercase;
      margin: 0;
      color: #FFFFFF;
    }
    .motorkap-teaser-hud {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      background: rgba(26, 29, 34, 0.86);
      backdrop-filter: blur(10px);
      border: 1px solid rgba(255, 255, 255, 0.14);
      border-radius: 999px;
      padding: 7px 14px;
      font-family: "IBM Plex Mono", ui-monospace, monospace;
      font-variant-numeric: tabular-nums;
      font-size: 12px;
      color: #FFFFFF;
    }
    .motorkap-teaser-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #009B48;
      display: inline-block;
      box-shadow: 0 0 8px #009B48;
    }
    .motorkap-teaser-dot.is-bayes {
      background: #FBBA00;
      box-shadow: 0 0 8px #FBBA00;
    }
    .motorkap-teaser-sep {
      color: #4E5460;
    }
    .motorkap-teaser-bottom {
      position: absolute;
      left: 24px;
      right: 24px;
      bottom: 20px;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 16px;
      flex-wrap: wrap;
      pointer-events: none;
      z-index: 4;
    }
    .motorkap-teaser-sub {
      max-width: 520px;
      font-size: 13.5px;
      line-height: 1.4;
      color: #D0D3D8;
      margin: 0;
    }
    .motorkap-teaser-hint {
      display: inline-block;
      margin-top: 4px;
      font-family: "IBM Plex Mono", ui-monospace, monospace;
      font-size: 11px;
      color: #8C95A6;
    }
    .motorkap-teaser-btn {
      pointer-events: auto;
      appearance: none;
      border: 0;
      border-radius: 999px;
      background: #FF3521;
      color: #FFFFFF;
      font-family: "Lato", sans-serif;
      font-size: 14px;
      font-weight: 900;
      letter-spacing: 0.02em;
      padding: 12px 22px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      box-shadow: 0 6px 20px rgba(255, 53, 33, 0.35);
      transition: background 0.16s ease, transform 0.16s ease;
    }
    .motorkap-teaser-btn:hover {
      background: #FF6253;
      transform: translateY(-1px);
    }
    .motorkap-teaser-btn:active {
      transform: translateY(0);
    }
    .motorkap-teaser-tooltip {
      position: absolute;
      pointer-events: none;
      z-index: 5;
      background: rgba(18, 21, 27, 0.94);
      border: 1px solid rgba(255, 255, 255, 0.18);
      border-radius: 12px;
      padding: 8px 12px;
      max-width: 240px;
      font-size: 12px;
      line-height: 1.35;
      color: #FFFFFF;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
      transform: translate(-50%, -115%);
      display: none;
    }
    @media (max-width: 640px) {
      .motorkap-teaser-card {
        border-radius: 26px;
        height: 340px;
      }
      .motorkap-teaser-top,
      .motorkap-teaser-bottom {
        left: 16px;
        right: 16px;
      }
      .motorkap-teaser-title {
        font-size: 22px;
      }
      .motorkap-teaser-hud {
        font-size: 11px;
        padding: 5px 10px;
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

/**
 * Mount the interactive 320px 3D Motorkap teaser card inside containerEl.
 */
export function mountMotorkapTeaser(containerEl, { onOpenFull, mode = "news", group = "algemeen" } = {}) {
  if (!containerEl) {
    throw new Error("mountMotorkapTeaser requires a container element.");
  }

  injectTeaserStyles();

  let currentMode = mode === "bayes" ? "bayes" : "news";
  let currentGroup = group || "algemeen";
  let destroyed = false;
  let abortController = null;

  const fallbackCox = computeCox(CURRENT_DRIVERS);

  containerEl.innerHTML = "";
  const card = document.createElement("div");
  card.className = "motorkap-teaser-card";
  card.innerHTML = `
    <div class="motorkap-teaser-canvas-wrap"></div>
    <div class="motorkap-teaser-scrim"></div>
    <div class="motorkap-teaser-top">
      <div>
        <p class="motorkap-teaser-eyebrow">3D Modelinzicht · Piep onder de motorkap</p>
        <h3 class="motorkap-teaser-title">Neuraal RSI- &amp; Artikelterrein</h3>
      </div>
      <div class="motorkap-teaser-hud" data-role="hud">
        <span class="motorkap-teaser-dot ${currentMode === "bayes" ? "is-bayes" : ""}" data-role="mode-dot"></span>
        <span data-role="mode-label">${currentMode === "bayes" ? "+ Stem" : "Nieuwsmodel"}</span>
        <span class="motorkap-teaser-sep">·</span>
        <span data-role="t50">T50 ${fallbackCox.t50.toFixed(2)}j</span>
        <span class="motorkap-teaser-sep">·</span>
        <span data-role="lambda">Lambda ${fallbackCox.lambdaTotal.toFixed(4)}/j</span>
        <span class="motorkap-teaser-sep">·</span>
        <span data-role="events">9 gebeurtenissen</span>
      </div>
    </div>
    <div class="motorkap-teaser-bottom">
      <div>
        <p class="motorkap-teaser-sub">
          Volg hoe RSI, nieuwe artikels en 9 pulserende ankerpunten elkaar aansturen op het risicoterrein.
        </p>
        <span class="motorkap-teaser-hint">Sleep om te draaien · Klik op RSI, een ankerpunt of een nieuw artikel</span>
      </div>
      <button type="button" class="motorkap-teaser-btn" data-role="open-full">
        <span>Open 3D Motorkap</span>
        <span aria-hidden="true">-&gt;</span>
      </button>
    </div>
    <div class="motorkap-teaser-tooltip" data-role="tooltip"></div>
  `;
  containerEl.appendChild(card);

  const canvasWrap = card.querySelector(".motorkap-teaser-canvas-wrap");
  const modeDotEl = card.querySelector('[data-role="mode-dot"]');
  const modeLabelEl = card.querySelector('[data-role="mode-label"]');
  const t50El = card.querySelector('[data-role="t50"]');
  const lambdaEl = card.querySelector('[data-role="lambda"]');
  const eventsEl = card.querySelector('[data-role="events"]');
  const tooltipEl = card.querySelector('[data-role="tooltip"]');
  const openBtn = card.querySelector('[data-role="open-full"]');

  if (openBtn) {
    openBtn.addEventListener("click", () => {
      if (typeof onOpenFull === "function") {
        onOpenFull();
      }
    });
  }

  const sceneCtrl = createMotorkapScene(canvasWrap, {
    variant: "teaser",
    mode: currentMode,
    initialAutopilot: true,
    onHoverBeacon(beacon, pos) {
      if (!tooltipEl) return;
      if (!beacon || !pos) {
        tooltipEl.style.display = "none";
        return;
      }
      tooltipEl.innerHTML = `
        <strong style="display:block;color:${escapeHtml(beacon.colorHex || "#FBBA00")};font-size:11px;text-transform:uppercase;margin-bottom:2px;">
          ${escapeHtml(beacon.themeName || beacon.themeSlug)}
        </strong>
        <span>${escapeHtml(beacon.title_nl || beacon.slug)}</span>
      `;
      tooltipEl.style.left = Math.max(120, Math.min(card.clientWidth - 120, pos.x)) + "px";
      tooltipEl.style.top = Math.max(70, pos.y) + "px";
      tooltipEl.style.display = "block";
    },
    onSelectBeacon(beacon) {
      if (typeof onOpenFull === "function") {
        onOpenFull({ focusSlug: beacon && beacon.slug ? beacon.slug : "" });
      }
    },
    onSelectHill(hill) {
      if (typeof onOpenFull === "function") {
        onOpenFull({ hillSlug: (hill && (hill.slug || hill.id)) || "" });
      }
    }
  });

  function updateHud(payload) {
    const active = (payload && payload.activeResult) || (currentMode === "bayes" && payload && payload.bayes) || (payload && payload.cox) || fallbackCox;
    const t50Val = Number.isFinite(active.t50) ? active.t50 : fallbackCox.t50;
    const lamVal = Number.isFinite(active.lambdaTotal) ? active.lambdaTotal : fallbackCox.lambdaTotal;
    const evtCount = payload && payload.stats && Number.isFinite(payload.stats.eventsCount)
      ? payload.stats.eventsCount
      : (Array.isArray(payload && payload.beacons) ? payload.beacons.length : 9);

    if (modeDotEl) {
      modeDotEl.className = "motorkap-teaser-dot" + (currentMode === "bayes" ? " is-bayes" : "");
    }
    if (modeLabelEl) {
      modeLabelEl.textContent = currentMode === "bayes" ? "+ Stem" : "Nieuwsmodel";
    }
    if (t50El) {
      t50El.textContent = `T50 ${t50Val.toFixed(2)}j`;
    }
    if (lambdaEl) {
      lambdaEl.textContent = `Lambda ${lamVal.toFixed(4)}/j`;
    }
    if (eventsEl) {
      eventsEl.textContent = `${evtCount} gebeurtenissen`;
    }
  }

  async function fetchData() {
    if (destroyed) return;
    if (abortController) {
      abortController.abort();
    }
    abortController = typeof AbortController !== "undefined" ? new AbortController() : null;
    const url = withBase(`/api/v1/motorkap?group=${encodeURIComponent(currentGroup)}&mode=${encodeURIComponent(currentMode)}`);

    try {
      const res = await fetch(url, abortController ? { signal: abortController.signal } : undefined);
      if (!res.ok) return;
      const payload = await res.json();
      if (destroyed) return;
      sceneCtrl.setMode(currentMode);
      sceneCtrl.setData(payload);
      updateHud(payload);
    } catch (_err) {
      // Keep fallback render smoothly without throwing
    }
  }

  // Pause GPU loop automatically when scrolled offscreen
  let observer = null;
  if (typeof IntersectionObserver !== "undefined") {
    observer = new IntersectionObserver(
      (entries) => {
        for (let i = 0; i < entries.length; i++) {
          sceneCtrl.setPaused(!entries[i].isIntersecting);
        }
      },
      { threshold: 0.05 }
    );
    observer.observe(card);
  }

  fetchData();

  return {
    update({ mode: nextMode, group: nextGroup } = {}) {
      if (destroyed) return;
      const normalizedMode = nextMode ? (nextMode === "bayes" ? "bayes" : "news") : currentMode;
      const normalizedGroup = nextGroup || currentGroup;
      const changed = normalizedMode !== currentMode || normalizedGroup !== currentGroup;
      currentMode = normalizedMode;
      currentGroup = normalizedGroup;
      sceneCtrl.setMode(currentMode);
      updateHud(null);
      if (changed) {
        fetchData();
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (abortController) {
        abortController.abort();
      }
      if (observer) {
        observer.disconnect();
      }
      sceneCtrl.destroy();
      containerEl.innerHTML = "";
    }
  };
}
