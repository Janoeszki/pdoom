import * as THREE from "three";
import { THEMES } from "../../shared/schema.js";
import { computeCox, CURRENT_DRIVERS } from "../../shared/risk-engine.js";
import { createTextContourTexture, updateTextContourTexture } from "./text-contour-texture.js";

const DEFAULT_HILL_COORDS = [
  { x: -34, z: -26 }, // misalignment
  { x: 0, z: -34 },   // takeover
  { x: 34, z: -24 },  // capabilities
  { x: -36, z: 4 },   // policies
  { x: 0, z: 0 },     // rsi
  { x: 36, z: 6 },    // lab_race
  { x: -30, z: 32 },  // cybersecurity
  { x: 4, z: 34 },    // instrumental
  { x: 32, z: 30 }    // cbrn
];

const SYNTRA_SAFE_COLORS = [
  "#FF3521",
  "#FBBA00",
  "#009B48",
  "#8C95A6",
  "#FF6253",
  "#920000"
];

/**
 * Ensure any color used in 3D shaders/beacons stays strictly within the SyntraPXL palette (no purple, visible on dark #12151B).
 */
function sanitizeAccentHex(hex, fallbackIndex = 0) {
  if (typeof hex !== "string" || !/^#[0-9a-fA-F]{6}$/.test(hex)) {
    return SYNTRA_SAFE_COLORS[fallbackIndex % SYNTRA_SAFE_COLORS.length];
  }
  const upper = hex.toUpperCase();
  if (upper === "#22262D" || upper === "#1A1D22" || upper === "#12151B") {
    return "#8C95A6";
  }
  if (upper === "#4E5460") {
    return "#8C95A6";
  }
  const r = parseInt(upper.slice(1, 3), 16);
  const g = parseInt(upper.slice(3, 5), 16);
  const b = parseInt(upper.slice(5, 7), 16);
  // Reject purple hues (high blue + red, low green)
  if (b > 95 && r > 70 && g < Math.min(r, b) * 0.75) {
    return SYNTRA_SAFE_COLORS[fallbackIndex % SYNTRA_SAFE_COLORS.length];
  }
  return upper;
}

function buildDefaultHills(drivers = CURRENT_DRIVERS) {
  return THEMES.map((theme, idx) => {
    const pos = DEFAULT_HILL_COORDS[idx] || { x: 0, z: 0 };
    const dom = theme.primary_drivers[0] || "doom";
    const drvVal = Number.isFinite(drivers[dom]) ? drivers[dom] : 0.2;
    const baseHeight = 7.5 + Math.max(0, drvVal) * 4.5 + (idx % 3) * 1.4;
    return {
      id: theme.id,
      slug: theme.id,
      name: theme.name,
      accentHex: sanitizeAccentHex(theme.accent_hex, idx),
      x: pos.x,
      z: pos.z,
      height: baseHeight,
      impact: drvVal,
      dominantDriver: dom,
      eventCount: 1
    };
  });
}

function normalizeData(rawData, forcedMode) {
  const data = rawData && typeof rawData === "object" ? rawData : {};
  const mode = forcedMode || data.mode || "news";
  const drivers = data.drivers || CURRENT_DRIVERS;
  const cox = data.cox || computeCox(drivers);
  const bayes = data.bayes || cox;
  const activeResult = data.activeResult || (mode === "bayes" ? bayes : cox);

  let hills = Array.isArray(data.hills) && data.hills.length > 0
    ? data.hills.map((h, idx) => ({
        id: h.id || h.slug || THEMES[idx % THEMES.length].id,
        slug: h.slug || h.id || THEMES[idx % THEMES.length].id,
        name: h.name || THEMES[idx % THEMES.length].name,
        accentHex: sanitizeAccentHex(h.accentHex || h.accent_hex, idx),
        x: Number.isFinite(h.x) ? h.x : DEFAULT_HILL_COORDS[idx % 9].x,
        z: Number.isFinite(h.z) ? h.z : DEFAULT_HILL_COORDS[idx % 9].z,
        height: Number.isFinite(h.height) ? h.height : 8.5,
        impact: Number.isFinite(h.impact) ? h.impact : 0.3,
        dominantDriver: h.dominantDriver || "doom",
        eventCount: Number.isFinite(h.eventCount) ? h.eventCount : 0
      }))
    : buildDefaultHills(drivers);

  // Normalize coordinate scale if backend supplies compact [-1..1] or [-10..10] coordinates
  let maxAbsCoord = 0;
  for (let i = 0; i < hills.length; i++) {
    maxAbsCoord = Math.max(maxAbsCoord, Math.abs(hills[i].x), Math.abs(hills[i].z));
  }
  if (maxAbsCoord > 0 && maxAbsCoord <= 2.2) {
    hills = hills.map((h) => ({ ...h, x: h.x * 34, z: h.z * 34 }));
  } else if (maxAbsCoord > 2.2 && maxAbsCoord <= 14) {
    hills = hills.map((h) => ({ ...h, x: h.x * 3.0, z: h.z * 3.0 }));
  }

  // Apply gentle mode shift so toggling news vs bayes visibly reshapes hill heights
  const modeFactor = mode === "bayes"
    ? (bayes && cox && cox.probs && bayes.probs
        ? {
            zoo: (bayes.probs.zoo + 0.05) / (cox.probs.zoo + 0.05),
            mier: (bayes.probs.mier + 0.05) / (cox.probs.mier + 0.05),
            doom: (bayes.probs.doom + 0.05) / (cox.probs.doom + 0.05),
            gov: (bayes.probs.regie + 0.05) / (cox.probs.regie + 0.05)
          }
        : { zoo: 1.05, mier: 0.95, doom: 1.08, gov: 0.98 })
    : { zoo: 1, mier: 1, doom: 1, gov: 1 };

  hills = hills.map((h) => {
    const scale = Math.max(0.72, Math.min(1.42, modeFactor[h.dominantDriver] || 1));
    return {
      ...h,
      targetHeight: Math.max(4.5, Math.min(19.5, h.height * scale))
    };
  });

  const hillById = new Map();
  for (let i = 0; i < hills.length; i++) {
    hillById.set(hills[i].id, hills[i]);
    hillById.set(hills[i].slug, hills[i]);
  }

  const rawBeacons = Array.isArray(data.beacons) ? data.beacons : [];
  const beacons = rawBeacons.map((b, idx) => {
    const hill = hillById.get(b.hillId) || hillById.get(b.themeSlug) || hills[idx % hills.length];
    const angle = idx * 2.39996; // Golden angle spread when offset missing
    const offsetX = Number.isFinite(b.offsetX) ? b.offsetX : Math.cos(angle) * 3.2;
    const offsetZ = Number.isFinite(b.offsetZ) ? b.offsetZ : Math.sin(angle) * 3.2;
    return {
      ...b,
      hillId: hill ? hill.id : b.hillId,
      themeSlug: b.themeSlug || (hill ? hill.slug : "misalignment"),
      themeName: b.themeName || (hill ? hill.name : "Thema"),
      worldX: (hill ? hill.x : 0) + offsetX,
      worldZ: (hill ? hill.z : 0) + offsetZ,
      colorHex: sanitizeAccentHex(b.colorHex || (hill && hill.accentHex), idx)
    };
  });

  return {
    mode,
    group: data.group || "algemeen",
    drivers,
    cox,
    bayes,
    activeResult,
    stats: data.stats || {
      eventsCount: beacons.length,
      articlesCount: beacons.reduce((acc, item) => acc + (Array.isArray(item.articles) ? item.articles.length : 1), 0),
      milestonesCount: 18
    },
    hills,
    beacons
  };
}

/**
 * Deterministic rolling ridge + 9 Gaussian theme peaks height function.
 */
function evaluateTerrainHeight(x, z, hills) {
  let y =
    0.72 * Math.sin(x * 0.085 + 0.4) * Math.cos(z * 0.075 - 0.3) +
    0.48 * Math.sin(x * 0.16 - z * 0.13) +
    0.26 * Math.cos(x * 0.29 + z * 0.24) +
    1.15;

  const sigma2 = 2 * 9.6 * 9.6;
  for (let i = 0; i < hills.length; i++) {
    const h = hills[i];
    const dx = x - h.x;
    const dz = z - h.z;
    const d2 = dx * dx + dz * dz;
    const peak = Number.isFinite(h.currentHeight) ? h.currentHeight : h.targetHeight;
    y += peak * Math.exp(-d2 / sigma2);
  }
  return y;
}

function getDominantColorAt(x, z, hills, colorOut) {
  let totalWeight = 0.001;
  let r = 0;
  let g = 0;
  let b = 0;
  const tmp = new THREE.Color();
  const sigma2 = 2 * 13.5 * 13.5;

  for (let i = 0; i < hills.length; i++) {
    const h = hills[i];
    const dx = x - h.x;
    const dz = z - h.z;
    const w = Math.exp(-(dx * dx + dz * dz) / sigma2) * (0.6 + 0.05 * (h.targetHeight || 8));
    tmp.set(h.accentHex);
    r += tmp.r * w;
    g += tmp.g * w;
    b += tmp.b * w;
    totalWeight += w;
  }

  colorOut.setRGB(r / totalWeight, g / totalWeight, b / totalWeight);
}

// ---------- Custom GLSL Shaders ----------

const TERRAIN_VERTEX_SHADER = `
  uniform float uTime;
  attribute vec3 aHillColor;
  attribute float aRidge;

  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying vec3 vHillColor;
  varying float vElevation;
  varying float vRidge;

  void main() {
    vUv = uv;
    vHillColor = aHillColor;
    vRidge = aRidge;

    vec3 pos = position;
    float elevFactor = clamp(pos.y / 15.0, 0.0, 1.0);
    float wave = sin(pos.x * 0.12 + uTime * 0.78) * cos(pos.z * 0.12 - uTime * 0.62);
    pos.y += wave * (0.10 + 0.24 * elevFactor);

    vec4 worldPosition = modelMatrix * vec4(pos, 1.0);
    vWorldPos = worldPosition.xyz;
    vElevation = pos.y;
    vNormal = normalize(normalMatrix * normal);

    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const TERRAIN_FRAGMENT_SHADER = `
  uniform float uTime;
  uniform sampler2D uTex;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform float uModeMix;
  uniform vec3 uHorizonWarm;
  uniform vec3 uHorizonRed;

  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying vec3 vHillColor;
  varying float vElevation;
  varying float vRidge;

  void main() {
    // Scroll flowing text-contour texture across terrain
    vec2 flowUv = vUv * vec2(2.6, 2.2) + vec2(uTime * 0.0085, -uTime * 0.0045);
    vec4 texSample = texture2D(uTex, flowUv);
    float textLuminance = dot(texSample.rgb, vec3(0.299, 0.587, 0.114));

    // Crisp topographic elevation contours
    float bands = abs(fract(vElevation * 1.18) - 0.5);
    float contourLine = 1.0 - smoothstep(0.0, 0.055, bands);

    // Subtle secondary finer contours
    float fineBands = abs(fract(vElevation * 3.54) - 0.5);
    float fineLine = (1.0 - smoothstep(0.0, 0.045, fineBands)) * 0.35;

    // Fresnel edge highlight along ridge silhouettes
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    vec3 norm = normalize(vNormal);
    float fresnel = pow(1.0 - clamp(abs(dot(norm, viewDir)), 0.0, 1.0), 2.3);

    float elevNorm = smoothstep(0.8, 15.5, vElevation);
    vec3 baseDark = mix(vec3(0.071, 0.082, 0.106), vec3(0.133, 0.149, 0.176), elevNorm);

    // Blend SyntraPXL theme color with warm amber/red horizon glow
    vec3 accentTint = mix(vHillColor, mix(uHorizonWarm, uHorizonRed, uModeMix * 0.55), 0.25);

    // Illuminate text streams & contour lines stronger on ridges
    float ridgeBoost = 0.45 + 1.15 * elevNorm + 0.55 * fresnel;
    vec3 textGlow = texSample.rgb * smoothstep(0.12, 0.72, textLuminance) * ridgeBoost * 1.18;
    vec3 contourGlow = accentTint * (contourLine * (0.48 + 0.75 * elevNorm) + fineLine * 0.45);
    vec3 rimGlow = mix(uHorizonWarm, uHorizonRed, 0.45) * fresnel * (0.35 + 0.55 * elevNorm);

    // Subtle horizon glow near far perimeter
    float dist = length(cameraPosition - vWorldPos);
    float horizonFactor = smoothstep(32.0, 92.0, dist) * (0.25 + 0.75 * elevNorm);
    vec3 horizonGlow = mix(uHorizonWarm, uHorizonRed, 0.45) * horizonFactor * 0.28;

    vec3 color = baseDark + textGlow + contourGlow + rimGlow + horizonGlow;

    // Exponential night-sky fog (#12151B)
    float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
    color = mix(color, uFogColor, clamp(fogFactor, 0.0, 1.0));

    gl_FragColor = vec4(color, 1.0);
  }
`;

const PARTICLE_VERTEX_SHADER = `
  uniform float uTime;
  uniform float uPixelRatio;

  attribute float aSize;
  attribute float aPhase;
  attribute float aSpeed;
  attribute vec3 aColor;

  varying vec3 vColor;
  varying float vTwinkle;
  varying float vDist;

  void main() {
    vColor = aColor;
    vec3 pos = position;
    pos.x += sin(uTime * aSpeed * 0.35 + aPhase) * 0.42;
    pos.y += cos(uTime * aSpeed * 0.55 + aPhase * 1.3) * 0.28;
    pos.z += cos(uTime * aSpeed * 0.30 + aPhase * 0.7) * 0.42;

    vTwinkle = 0.42 + 0.58 * (0.5 + 0.5 * sin(uTime * (1.1 + aSpeed) + aPhase));

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    vDist = -mvPosition.z;
    gl_PointSize = clamp((aSize * uPixelRatio * 95.0) / max(1.0, -mvPosition.z), 1.2, 16.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const PARTICLE_FRAGMENT_SHADER = `
  uniform vec3 uFogColor;
  uniform float uFogDensity;

  varying vec3 vColor;
  varying float vTwinkle;
  varying float vDist;

  void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    if (d > 0.5) discard;
    float alpha = smoothstep(0.5, 0.06, d) * vTwinkle * 0.86;
    float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vDist * vDist);
    vec3 col = mix(vColor, uFogColor, clamp(fogFactor, 0.0, 0.92));
    gl_FragColor = vec4(col, alpha * (1.0 - clamp(fogFactor, 0.0, 0.9)));
  }
`;

// ---------- Graceful SVG Topographic Fallback (when WebGL is unavailable) ----------

function createFallbackSvgScene(container, initialState, callbacks) {
  let state = initialState;
  let activeHillId = state.hills[0] ? state.hills[0].id : "misalignment";
  let autopilot = true;
  let paused = false;

  const wrapper = document.createElement("div");
  wrapper.style.cssText = [
    "position: relative",
    "width: 100%",
    "height: 100%",
    "background: radial-gradient(circle at 50% 35%, #22262D 0%, #1A1D22 52%, #12151B 100%)",
    "overflow: hidden",
    "user-select: none"
  ].join(";");

  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("viewBox", "0 0 1000 560");
  svg.setAttribute("preserveAspectRatio", "xMidYMid slice");
  svg.style.cssText = "width:100%;height:100%;display:block;";
  wrapper.appendChild(svg);

  function mapCoord(x, z) {
    const px = 500 + x * 7.8;
    const py = 285 + z * 4.8;
    return { px, py };
  }

  function renderSvg() {
    while (svg.firstChild) svg.removeChild(svg.firstChild);

    // Subtle horizon grid lines
    for (let y = 60; y <= 500; y += 55) {
      const line = document.createElementNS(svgNS, "line");
      line.setAttribute("x1", "0");
      line.setAttribute("y1", String(y));
      line.setAttribute("x2", "1000");
      line.setAttribute("y2", String(y));
      line.setAttribute("stroke", "rgba(140,149,166,0.09)");
      line.setAttribute("stroke-width", "1");
      svg.appendChild(line);
    }

    // Concentric hill contour rings
    state.hills.forEach((hill) => {
      const { px, py } = mapCoord(hill.x, hill.z);
      const isSelected = hill.id === activeHillId;
      for (let ring = 4; ring >= 1; ring--) {
        const el = document.createElementNS(svgNS, "ellipse");
        el.setAttribute("cx", String(px));
        el.setAttribute("cy", String(py));
        el.setAttribute("rx", String(ring * 24 + (hill.targetHeight || 8) * 1.4));
        el.setAttribute("ry", String(ring * 13 + (hill.targetHeight || 8) * 0.8));
        el.setAttribute("fill", "none");
        el.setAttribute("stroke", hill.accentHex);
        el.setAttribute("stroke-opacity", isSelected ? String(0.22 + (5 - ring) * 0.14) : String(0.12 + (5 - ring) * 0.08));
        el.setAttribute("stroke-width", isSelected && ring === 1 ? "2.2" : "1.2");
        svg.appendChild(el);
      }

      const label = document.createElementNS(svgNS, "text");
      label.setAttribute("x", String(px));
      label.setAttribute("y", String(py + 34));
      label.setAttribute("text-anchor", "middle");
      label.setAttribute("fill", "#8C95A6");
      label.setAttribute("font-family", "IBM Plex Mono, monospace");
      label.setAttribute("font-size", "11");
      label.textContent = hill.name.slice(0, 22);
      svg.appendChild(label);
    });

    // Clickable event beacons
    state.beacons.forEach((beacon) => {
      const { px, py } = mapCoord(beacon.worldX, beacon.worldZ);
      const g = document.createElementNS(svgNS, "g");
      g.style.cursor = "pointer";

      const halo = document.createElementNS(svgNS, "circle");
      halo.setAttribute("cx", String(px));
      halo.setAttribute("cy", String(py));
      halo.setAttribute("r", "13");
      halo.setAttribute("fill", beacon.colorHex);
      halo.setAttribute("fill-opacity", "0.22");

      const stem = document.createElementNS(svgNS, "line");
      stem.setAttribute("x1", String(px));
      stem.setAttribute("y1", String(py));
      stem.setAttribute("x2", String(px));
      stem.setAttribute("y2", String(py - 26));
      stem.setAttribute("stroke", beacon.colorHex);
      stem.setAttribute("stroke-width", "2.5");

      const dot = document.createElementNS(svgNS, "circle");
      dot.setAttribute("cx", String(px));
      dot.setAttribute("cy", String(py - 26));
      dot.setAttribute("r", "6.5");
      dot.setAttribute("fill", beacon.colorHex);
      dot.setAttribute("stroke", "#FFFFFF");
      dot.setAttribute("stroke-width", "1.5");

      g.appendChild(halo);
      g.appendChild(stem);
      g.appendChild(dot);

      g.addEventListener("mouseenter", (ev) => {
        if (callbacks.onHoverBeacon) {
          const rect = wrapper.getBoundingClientRect();
          callbacks.onHoverBeacon(beacon, {
            x: ev.clientX - rect.left,
            y: ev.clientY - rect.top
          });
        }
      });
      g.addEventListener("mouseleave", () => {
        if (callbacks.onHoverBeacon) callbacks.onHoverBeacon(null, null);
      });
      g.addEventListener("click", () => {
        activeHillId = beacon.hillId;
        if (callbacks.onSelectBeacon) callbacks.onSelectBeacon(beacon);
        renderSvg();
      });
      svg.appendChild(g);
    });
  }

  renderSvg();
  container.appendChild(wrapper);

  return {
    isFallback: true,
    setData(newRawData) {
      state = normalizeData(newRawData, state.mode);
      renderSvg();
    },
    setMode(mode) {
      state = normalizeData(state, mode);
      renderSvg();
    },
    setAutopilot(enabled) {
      autopilot = !!enabled;
      if (callbacks.onCameraStateChange) {
        callbacks.onCameraStateChange({ autopilot, activeHillId, headingDeg: 0, altitude: 18 });
      }
    },
    flyToHill(hillId) {
      activeHillId = hillId;
      renderSvg();
      if (callbacks.onCameraStateChange) {
        callbacks.onCameraStateChange({ autopilot, activeHillId, headingDeg: 0, altitude: 16 });
      }
    },
    flyToBeacon(slug) {
      const b = state.beacons.find((item) => item.slug === slug);
      if (b) {
        activeHillId = b.hillId;
        renderSvg();
      }
    },
    setPaused(nextPaused) {
      paused = !!nextPaused;
    },
    resize() {},
    destroy() {
      if (wrapper.parentNode) wrapper.parentNode.removeChild(wrapper);
      void paused;
    }
  };
}

// ---------- Main Three.js 3D Motorkap Scene ----------

/**
 * Create the interactive Three.js 3D terrain, shader, particle cloud, clickable beacons, and camera flyby scene.
 */
export function createMotorkapScene(canvasOrContainer, options = {}) {
  const variant = options.variant === "teaser" ? "teaser" : "full";
  const callbacks = {
    onSelectBeacon: typeof options.onSelectBeacon === "function" ? options.onSelectBeacon : null,
    onHoverBeacon: typeof options.onHoverBeacon === "function" ? options.onHoverBeacon : null,
    onCameraStateChange: typeof options.onCameraStateChange === "function" ? options.onCameraStateChange : null
  };

  let state = normalizeData(options.data, options.mode);
  state.hills.forEach((h) => {
    h.currentHeight = h.targetHeight;
  });

  const isCanvas = typeof HTMLCanvasElement !== "undefined" && canvasOrContainer instanceof HTMLCanvasElement;
  const container = isCanvas ? (canvasOrContainer.parentElement || document.body) : canvasOrContainer;

  if (!container) {
    throw new Error("createMotorkapScene requires a valid DOM canvas or container element.");
  }

  let renderer;
  let canvas;
  let createdCanvas = false;

  try {
    if (isCanvas) {
      canvas = canvasOrContainer;
    } else {
      canvas = document.createElement("canvas");
      canvas.style.cssText = "width:100%;height:100%;display:block;outline:none;touch-action:none;";
      container.appendChild(canvas);
      createdCanvas = true;
    }

    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: "high-performance"
    });
    const gl = renderer.getContext();
    if (!gl) {
      throw new Error("WebGL context is null.");
    }
  } catch (_err) {
    if (createdCanvas && canvas && canvas.parentNode) {
      canvas.parentNode.removeChild(canvas);
    }
    return createFallbackSvgScene(container, state, callbacks);
  }

  const width = Math.max(container.clientWidth || 800, 120);
  const height = Math.max(container.clientHeight || 480, 120);
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(width, height, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor("#12151B", 1);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#12151B");
  scene.fog = new THREE.FogExp2("#12151B", 0.0112);

  const camera = new THREE.PerspectiveCamera(54, width / height, 0.25, 280);

  // Build dynamic contour-text texture
  const contourTexture = createTextContourTexture({
    events: state.beacons,
    drivers: state.drivers,
    t50: state.activeResult ? state.activeResult.t50 : 6.6,
    lambdaTotal: state.activeResult ? state.activeResult.lambdaTotal : 0.105
  });
  if (contourTexture && renderer.capabilities) {
    contourTexture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 4);
  }

  // ---------- 1. Sculpted 9-Hill Terrain Mesh ----------
  const segments = variant === "teaser" ? 96 : 160;
  const terrainSize = 130;
  const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, segments, segments);
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.attributes.position;
  const vertexCount = posAttr.count;
  const targetYs = new Float32Array(vertexCount);
  const hillColors = new Float32Array(vertexCount * 3);
  const ridgeValues = new Float32Array(vertexCount);
  const tmpColor = new THREE.Color();

  function populateTerrainTargets(isInitial = false) {
    for (let i = 0; i < vertexCount; i++) {
      const vx = posAttr.getX(i);
      const vz = posAttr.getZ(i);
      const ty = evaluateTerrainHeight(vx, vz, state.hills);
      targetYs[i] = ty;
      if (isInitial) {
        posAttr.setY(i, ty);
      }
      getDominantColorAt(vx, vz, state.hills, tmpColor);
      hillColors[i * 3] = tmpColor.r;
      hillColors[i * 3 + 1] = tmpColor.g;
      hillColors[i * 3 + 2] = tmpColor.b;
      ridgeValues[i] = Math.min(1, Math.max(0, ty / 16));
    }
    if (isInitial) {
      posAttr.needsUpdate = true;
      terrainGeo.computeVertexNormals();
    }
  }

  populateTerrainTargets(true);
  terrainGeo.setAttribute("aHillColor", new THREE.BufferAttribute(hillColors, 3));
  terrainGeo.setAttribute("aRidge", new THREE.BufferAttribute(ridgeValues, 1));

  const terrainMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uTex: { value: contourTexture },
      uFogColor: { value: new THREE.Color("#12151B") },
      uFogDensity: { value: 0.0112 },
      uModeMix: { value: state.mode === "bayes" ? 1 : 0 },
      uHorizonWarm: { value: new THREE.Color("#FBBA00") },
      uHorizonRed: { value: new THREE.Color("#FF3521") }
    },
    vertexShader: TERRAIN_VERTEX_SHADER,
    fragmentShader: TERRAIN_FRAGMENT_SHADER
  });

  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  scene.add(terrainMesh);

  // ---------- 2. Glowing Data Particle Cloud ----------
  const particleCount = variant === "teaser" ? 6000 : 18000;
  const particleGeo = new THREE.BufferGeometry();
  const pPos = new Float32Array(particleCount * 3);
  const pOffsets = new Float32Array(particleCount);
  const pSizes = new Float32Array(particleCount);
  const pPhases = new Float32Array(particleCount);
  const pSpeeds = new Float32Array(particleCount);
  const pColors = new Float32Array(particleCount * 3);

  const paletteColors = [
    new THREE.Color("#FBBA00"),
    new THREE.Color("#FF3521"),
    new THREE.Color("#009B48"),
    new THREE.Color("#8C95A6"),
    new THREE.Color("#FFFFFF")
  ];

  // Deterministic pseudo-random generator for stable visual distribution
  let seed = 133742;
  function rand() {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  for (let i = 0; i < particleCount; i++) {
    const px = (rand() - 0.5) * 124;
    const pz = (rand() - 0.5) * 124;
    const baseTerrainY = evaluateTerrainHeight(px, pz, state.hills);
    const heightAbove = 0.35 + Math.pow(rand(), 1.7) * 11.5;

    pOffsets[i] = heightAbove;
    pPos[i * 3] = px;
    pPos[i * 3 + 1] = baseTerrainY + heightAbove;
    pPos[i * 3 + 2] = pz;

    pSizes[i] = 0.7 + rand() * 2.1;
    pPhases[i] = rand() * Math.PI * 2;
    pSpeeds[i] = 0.5 + rand() * 1.4;

    if (rand() < 0.65) {
      getDominantColorAt(px, pz, state.hills, tmpColor);
    } else {
      tmpColor.copy(paletteColors[Math.floor(rand() * paletteColors.length)]);
    }
    pColors[i * 3] = tmpColor.r;
    pColors[i * 3 + 1] = tmpColor.g;
    pColors[i * 3 + 2] = tmpColor.b;
  }

  particleGeo.setAttribute("position", new THREE.BufferAttribute(pPos, 3));
  particleGeo.setAttribute("aSize", new THREE.BufferAttribute(pSizes, 1));
  particleGeo.setAttribute("aPhase", new THREE.BufferAttribute(pPhases, 1));
  particleGeo.setAttribute("aSpeed", new THREE.BufferAttribute(pSpeeds, 1));
  particleGeo.setAttribute("aColor", new THREE.BufferAttribute(pColors, 3));

  const particleMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: pixelRatio },
      uFogColor: { value: new THREE.Color("#12151B") },
      uFogDensity: { value: 0.0112 }
    },
    vertexShader: PARTICLE_VERTEX_SHADER,
    fragmentShader: PARTICLE_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });

  const particleCloud = new THREE.Points(particleGeo, particleMat);
  scene.add(particleCloud);

  // ---------- 3. Clickable Event Beacons + Hover Reticle ----------
  const beaconsGroup = new THREE.Group();
  scene.add(beaconsGroup);

  const beaconEntries = [];
  const hitTargets = [];

  // Shared geometries for beacons (cleanly disposed in destroy)
  const sharedBeamGeo = new THREE.CylinderGeometry(0.05, 0.14, 5.2, 12, 1, true);
  sharedBeamGeo.translate(0, 2.6, 0);
  const sharedOrbGeo = new THREE.SphereGeometry(0.42, 16, 16);
  const sharedRingGeo = new THREE.RingGeometry(0.65, 0.98, 32);
  sharedRingGeo.rotateX(-Math.PI / 2);
  const sharedHitGeo = new THREE.SphereGeometry(1.75, 10, 10);

  // Hover reticle mesh
  const reticleGeo = new THREE.RingGeometry(1.05, 1.32, 32);
  reticleGeo.rotateX(-Math.PI / 2);
  const reticleMat = new THREE.MeshBasicMaterial({
    color: "#FFFFFF",
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.92
  });
  const hoverReticle = new THREE.Mesh(reticleGeo, reticleMat);
  hoverReticle.visible = false;
  scene.add(hoverReticle);

  function rebuildBeacons() {
    for (let i = 0; i < beaconEntries.length; i++) {
      const entry = beaconEntries[i];
      entry.beamMat.dispose();
      entry.orbMat.dispose();
      entry.ringMat.dispose();
      entry.hitMat.dispose();
      beaconsGroup.remove(entry.group);
    }
    beaconEntries.length = 0;
    hitTargets.length = 0;

    for (let i = 0; i < state.beacons.length; i++) {
      const beacon = state.beacons[i];
      const group = new THREE.Group();
      const groundY = evaluateTerrainHeight(beacon.worldX, beacon.worldZ, state.hills);
      group.position.set(beacon.worldX, groundY + 0.15, beacon.worldZ);

      const beamMat = new THREE.MeshBasicMaterial({
        color: beacon.colorHex,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const beam = new THREE.Mesh(sharedBeamGeo, beamMat);

      const orbMat = new THREE.MeshBasicMaterial({
        color: beacon.colorHex
      });
      const orb = new THREE.Mesh(sharedOrbGeo, orbMat);
      orb.position.set(0, 5.2, 0);

      const ringMat = new THREE.MeshBasicMaterial({
        color: beacon.colorHex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.75,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const ring = new THREE.Mesh(sharedRingGeo, ringMat);
      ring.position.set(0, 0.2, 0);

      const hitMat = new THREE.MeshBasicMaterial({ visible: false });
      const hitMesh = new THREE.Mesh(sharedHitGeo, hitMat);
      hitMesh.position.set(0, 3.2, 0);
      hitMesh.userData = { beacon, entryIndex: i };

      group.add(beam);
      group.add(orb);
      group.add(ring);
      group.add(hitMesh);

      beaconsGroup.add(group);
      hitTargets.push(hitMesh);
      beaconEntries.push({
        beacon,
        group,
        beam,
        orb,
        ring,
        hitMesh,
        beamMat,
        orbMat,
        ringMat,
        hitMat
      });
    }
  }

  rebuildBeacons();

  // ---------- 4. Camera Controller (CatmullRomCurve3 Autopilot + Free Flight + Glide) ----------
  const valleyWaypoints = [
    new THREE.Vector3(-48, 13, -12),
    new THREE.Vector3(-18, 12, -32),
    new THREE.Vector3(18, 13, -30),
    new THREE.Vector3(46, 13, -8),
    new THREE.Vector3(24, 11, 16),
    new THREE.Vector3(44, 13, 38),
    new THREE.Vector3(8, 12, 46),
    new THREE.Vector3(-22, 12, 18),
    new THREE.Vector3(-44, 13, 28)
  ];
  const flybyCurve = new THREE.CatmullRomCurve3(valleyWaypoints, true, "catmullrom", 0.5);

  let autopilot = options.initialAutopilot !== false;
  let curveProgress = 0.06;
  let yaw = 0.3;
  let pitch = -0.22;
  let activeHillId = state.hills[0] ? state.hills[0].id : "misalignment";
  let selectedSlug = null;

  // Smooth camera glide state (for flyToHill / flyToBeacon)
  let glide = null; // { startPos, endPos, startLook, endLook, t, duration }

  function syncAnglesFromCamera() {
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    yaw = Math.atan2(-dir.x, -dir.z);
    pitch = Math.asin(Math.max(-0.98, Math.min(0.98, dir.y)));
  }

  function applyAnglesToCamera() {
    const euler = new THREE.Euler(pitch, yaw, 0, "YXZ");
    camera.quaternion.setFromEuler(euler);
  }

  // Initialize camera at first autopilot sample
  {
    const p0 = flybyCurve.getPointAt(curveProgress);
    const p1 = flybyCurve.getPointAt((curveProgress + 0.05) % 1);
    camera.position.set(p0.x, Math.max(p0.y, evaluateTerrainHeight(p0.x, p0.z, state.hills) + 5.5), p0.z);
    camera.lookAt(p1.x, Math.max(4, p1.y - 2.5), p1.z);
    syncAnglesFromCamera();
  }

  function startGlideTo(targetX, targetY, targetZ, lookX, lookY, lookZ, duration = 1.1) {
    const currentLook = new THREE.Vector3();
    camera.getWorldDirection(currentLook);
    currentLook.multiplyScalar(18).add(camera.position);

    glide = {
      startPos: camera.position.clone(),
      endPos: new THREE.Vector3(targetX, targetY, targetZ),
      startLook: currentLook,
      endLook: new THREE.Vector3(lookX, lookY, lookZ),
      t: 0,
      duration
    };
  }

  function flyToHill(hillId) {
    const hill = state.hills.find((h) => h.id === hillId || h.slug === hillId);
    if (!hill) return;
    activeHillId = hill.id;
    autopilot = false;
    const peakY = evaluateTerrainHeight(hill.x, hill.z, state.hills);
    const offsetAngle = Math.atan2(hill.z, hill.x) + 0.45;
    const dist = 23;
    const camX = hill.x + Math.cos(offsetAngle) * dist;
    const camZ = hill.z + Math.sin(offsetAngle) * dist;
    const camY = Math.max(peakY + 7.5, evaluateTerrainHeight(camX, camZ, state.hills) + 6.5);
    startGlideTo(camX, camY, camZ, hill.x, peakY + 1.5, hill.z, 1.05);
    emitCameraState();
  }

  function flyToBeacon(slug) {
    const entry = beaconEntries.find((e) => e.beacon.slug === slug);
    if (!entry) return;
    selectedSlug = slug;
    activeHillId = entry.beacon.hillId;
    autopilot = false;
    const bx = entry.beacon.worldX;
    const bz = entry.beacon.worldZ;
    const by = evaluateTerrainHeight(bx, bz, state.hills);
    const camX = bx + (bx >= 0 ? -13 : 13);
    const camZ = bz + (bz >= 0 ? -13 : 13);
    const camY = Math.max(by + 7.0, evaluateTerrainHeight(camX, camZ, state.hills) + 5.5);
    startGlideTo(camX, camY, camZ, bx, by + 3.2, bz, 0.95);
    emitCameraState();
  }

  function findNearestHillId(x, z) {
    let bestId = activeHillId;
    let bestD2 = Infinity;
    for (let i = 0; i < state.hills.length; i++) {
      const h = state.hills[i];
      const dx = x - h.x;
      const dz = z - h.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestId = h.id;
      }
    }
    return bestId;
  }

  function emitCameraState() {
    if (!callbacks.onCameraStateChange) return;
    const headingDeg = ((Math.round((-yaw * 180) / Math.PI) % 360) + 360) % 360;
    const terrainFloor = evaluateTerrainHeight(camera.position.x, camera.position.z, state.hills);
    callbacks.onCameraStateChange({
      autopilot,
      activeHillId,
      headingDeg,
      altitude: Math.max(0, camera.position.y - terrainFloor)
    });
  }

  // ---------- 5. Pointer, Wheel, Keyboard & Raycasting Interactions ----------
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const keysDown = new Set();

  let dragging = false;
  let pointerDownX = 0;
  let pointerDownY = 0;
  let lastPointerX = 0;
  let lastPointerY = 0;
  let movedDistance = 0;
  let hoveredBeaconSlug = null;

  function updateRaycaster(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    pointerNdc.x = (localX / rect.width) * 2 - 1;
    pointerNdc.y = -(localY / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObjects(hitTargets, false);
    if (hits.length > 0) {
      return {
        beacon: hits[0].object.userData.beacon,
        entryIndex: hits[0].object.userData.entryIndex,
        localX,
        localY
      };
    }
    return null;
  }

  function onPointerDown(ev) {
    dragging = true;
    movedDistance = 0;
    pointerDownX = ev.clientX;
    pointerDownY = ev.clientY;
    lastPointerX = ev.clientX;
    lastPointerY = ev.clientY;
    if (canvas.setPointerCapture) {
      try { canvas.setPointerCapture(ev.pointerId); } catch (_e) {}
    }
  }

  function onPointerMove(ev) {
    if (dragging) {
      const dx = ev.clientX - lastPointerX;
      const dy = ev.clientY - lastPointerY;
      lastPointerX = ev.clientX;
      lastPointerY = ev.clientY;
      movedDistance += Math.hypot(ev.clientX - pointerDownX, ev.clientY - pointerDownY);

      if (movedDistance > 6) {
        if (autopilot) {
          autopilot = false;
          emitCameraState();
        }
        glide = null;
        yaw -= dx * 0.0042;
        pitch = Math.max(-1.25, Math.min(0.65, pitch - dy * 0.0042));
        applyAnglesToCamera();
      }
      return;
    }

    const hit = updateRaycaster(ev.clientX, ev.clientY);
    if (hit) {
      const entry = beaconEntries[hit.entryIndex];
      hoverReticle.visible = true;
      hoverReticle.position.set(
        entry.group.position.x,
        entry.group.position.y + 0.25,
        entry.group.position.z
      );
      canvas.style.cursor = "pointer";
      hoveredBeaconSlug = hit.beacon.slug;
      if (callbacks.onHoverBeacon) {
        callbacks.onHoverBeacon(hit.beacon, { x: hit.localX, y: hit.localY });
      }
    } else {
      hoverReticle.visible = false;
      canvas.style.cursor = dragging ? "grabbing" : "grab";
      if (hoveredBeaconSlug !== null) {
        hoveredBeaconSlug = null;
        if (callbacks.onHoverBeacon) callbacks.onHoverBeacon(null, null);
      }
    }
  }

  function onPointerUp(ev) {
    const wasClick = dragging && movedDistance < 6;
    dragging = false;
    canvas.style.cursor = hoveredBeaconSlug ? "pointer" : "grab";
    if (canvas.releasePointerCapture) {
      try { canvas.releasePointerCapture(ev.pointerId); } catch (_e) {}
    }
    if (wasClick) {
      const hit = updateRaycaster(ev.clientX, ev.clientY);
      if (hit) {
        selectedSlug = hit.beacon.slug;
        flyToBeacon(hit.beacon.slug);
        if (callbacks.onSelectBeacon) {
          callbacks.onSelectBeacon(hit.beacon);
        }
      }
    }
  }

  function onPointerLeave() {
    hoverReticle.visible = false;
    if (hoveredBeaconSlug !== null) {
      hoveredBeaconSlug = null;
      if (callbacks.onHoverBeacon) callbacks.onHoverBeacon(null, null);
    }
  }

  function onWheel(ev) {
    if (variant === "teaser") return; // Let homepage scroll smoothly over teaser
    ev.preventDefault();
    if (autopilot) {
      autopilot = false;
      emitCameraState();
    }
    glide = null;
    const forward = new THREE.Vector3();
    camera.getWorldDirection(forward);
    const step = -Math.sign(ev.deltaY) * Math.min(8, Math.abs(ev.deltaY) * 0.045);
    camera.position.addScaledVector(forward, step);
    clampCamera();
  }

  function onKeyDown(ev) {
    if (variant === "teaser") return;
    const tag = ev.target && ev.target.tagName ? ev.target.tagName.toLowerCase() : "";
    if (tag === "input" || tag === "textarea" || tag === "select") return;
    const code = ev.code;
    if (["KeyW", "KeyA", "KeyS", "KeyD", "KeyQ", "KeyE", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(code)) {
      keysDown.add(code);
      if (autopilot) {
        autopilot = false;
        emitCameraState();
      }
      glide = null;
    }
  }

  function onKeyUp(ev) {
    keysDown.delete(ev.code);
  }

  function clampCamera() {
    camera.position.x = Math.max(-58, Math.min(58, camera.position.x));
    camera.position.z = Math.max(-58, Math.min(58, camera.position.z));
    const floor = evaluateTerrainHeight(camera.position.x, camera.position.z, state.hills) + 2.4;
    camera.position.y = Math.max(floor, Math.min(48, camera.position.y));
  }

  canvas.style.cursor = "grab";
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointerleave", onPointerLeave);
  canvas.addEventListener("wheel", onWheel, { passive: variant === "teaser" });
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);

  // ---------- 6. Resize & Animation Loop ----------
  let paused = false;
  let destroyed = false;
  let rafId = null;
  let lastFrameMs = performance.now();
  let terrainNeedsMorph = false;
  let hudEmitTimer = 0;

  function resize() {
    if (destroyed) return;
    const w = Math.max(container.clientWidth || 800, 120);
    const h = Math.max(container.clientHeight || 480, 120);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const pr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h, false);
    particleMat.uniforms.uPixelRatio.value = pr;
  }

  let resizeObserver = null;
  if (typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver(() => resize());
    resizeObserver.observe(container);
  }
  window.addEventListener("resize", resize);

  const forwardVec = new THREE.Vector3();
  const rightVec = new THREE.Vector3();

  function animate(nowMs) {
    if (destroyed) return;
    if (paused) {
      rafId = null;
      return;
    }

    rafId = requestAnimationFrame(animate);

    const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
    lastFrameMs = nowMs;

    terrainMat.uniforms.uTime.value += dt;
    particleMat.uniforms.uTime.value += dt;
    const targetModeMix = state.mode === "bayes" ? 1 : 0;
    terrainMat.uniforms.uModeMix.value += (targetModeMix - terrainMat.uniforms.uModeMix.value) * Math.min(1, dt * 4.5);

    // Smoothly morph terrain heights when mode or live data updates
    if (terrainNeedsMorph) {
      let maxDelta = 0;
      const lerpAlpha = Math.min(1, dt * 4.5);
      for (let i = 0; i < state.hills.length; i++) {
        const h = state.hills[i];
        h.currentHeight += (h.targetHeight - h.currentHeight) * lerpAlpha;
      }
      for (let i = 0; i < vertexCount; i++) {
        const cur = posAttr.getY(i);
        const nxt = cur + (targetYs[i] - cur) * lerpAlpha;
        posAttr.setY(i, nxt);
        maxDelta = Math.max(maxDelta, Math.abs(targetYs[i] - nxt));
      }
      posAttr.needsUpdate = true;
      terrainGeo.computeVertexNormals();

      // Keep particles and beacons aligned with terrain
      const pAttr = particleGeo.attributes.position;
      for (let i = 0; i < particleCount; i++) {
        const px = pAttr.getX(i);
        const pz = pAttr.getZ(i);
        pAttr.setY(i, evaluateTerrainHeight(px, pz, state.hills) + pOffsets[i]);
      }
      pAttr.needsUpdate = true;

      for (let i = 0; i < beaconEntries.length; i++) {
        const entry = beaconEntries[i];
        const by = evaluateTerrainHeight(entry.beacon.worldX, entry.beacon.worldZ, state.hills);
        entry.group.position.y = by + 0.15;
      }

      if (maxDelta < 0.015) {
        terrainNeedsMorph = false;
      }
    }

    // Animate beacons & hover reticle
    const t = terrainMat.uniforms.uTime.value;
    for (let i = 0; i < beaconEntries.length; i++) {
      const entry = beaconEntries[i];
      const isSelected = entry.beacon.slug === selectedSlug;
      const isHovered = entry.beacon.slug === hoveredBeaconSlug;
      const pulse = 1 + 0.16 * Math.sin(t * 2.8 + i * 0.9);
      entry.ring.scale.set(pulse * (isSelected ? 1.45 : 1), pulse * (isSelected ? 1.45 : 1), 1);
      entry.orb.scale.setScalar(isSelected ? 1.55 : (isHovered ? 1.32 : 1.0));
      entry.beamMat.opacity = isSelected ? 0.95 : (isHovered ? 0.88 : 0.65);
    }
    if (hoverReticle.visible) {
      hoverReticle.rotation.z += dt * 1.4;
      hoverReticle.scale.setScalar(1 + 0.09 * Math.sin(t * 4.0));
    }

    // Camera motion: glide > free flight > autopilot
    if (glide) {
      glide.t += dt / glide.duration;
      const rawT = Math.min(1, glide.t);
      const ease = 1 - Math.pow(1 - rawT, 3);
      camera.position.lerpVectors(glide.startPos, glide.endPos, ease);
      const look = new THREE.Vector3().lerpVectors(glide.startLook, glide.endLook, ease);
      camera.lookAt(look);
      syncAnglesFromCamera();
      if (rawT >= 1) {
        glide = null;
      }
    } else if (autopilot) {
      curveProgress = (curveProgress + dt * (variant === "teaser" ? 0.016 : 0.013)) % 1;
      const posPt = flybyCurve.getPointAt(curveProgress);
      const lookPt = flybyCurve.getPointAt((curveProgress + 0.065) % 1);
      const safeY = Math.max(posPt.y, evaluateTerrainHeight(posPt.x, posPt.z, state.hills) + 5.8);
      camera.position.lerp(new THREE.Vector3(posPt.x, safeY, posPt.z), Math.min(1, dt * 2.5));
      camera.lookAt(lookPt.x, Math.max(3.5, lookPt.y - 2.2), lookPt.z);
      syncAnglesFromCamera();
    } else if (keysDown.size > 0) {
      const speed = 18 * dt;
      camera.getWorldDirection(forwardVec);
      forwardVec.y = 0;
      if (forwardVec.lengthSq() > 0.0001) forwardVec.normalize();
      rightVec.crossVectors(forwardVec, new THREE.Vector3(0, 1, 0)).normalize();

      if (keysDown.has("KeyW") || keysDown.has("ArrowUp")) camera.position.addScaledVector(forwardVec, speed);
      if (keysDown.has("KeyS") || keysDown.has("ArrowDown")) camera.position.addScaledVector(forwardVec, -speed);
      if (keysDown.has("KeyD") || keysDown.has("ArrowRight")) camera.position.addScaledVector(rightVec, speed);
      if (keysDown.has("KeyA") || keysDown.has("ArrowLeft")) camera.position.addScaledVector(rightVec, -speed);
      if (keysDown.has("KeyE")) camera.position.y += speed * 0.7;
      if (keysDown.has("KeyQ")) camera.position.y -= speed * 0.7;
      clampCamera();
    }

    hudEmitTimer += dt;
    if (hudEmitTimer > 0.14) {
      hudEmitTimer = 0;
      activeHillId = findNearestHillId(camera.position.x, camera.position.z);
      emitCameraState();
    }

    renderer.render(scene, camera);
  }

  rafId = requestAnimationFrame(animate);

  return {
    isFallback: false,
    setData(newRawData) {
      const prevHeights = new Map(state.hills.map((h) => [h.id, h.currentHeight]));
      state = normalizeData(newRawData, state.mode);
      state.hills.forEach((h) => {
        h.currentHeight = prevHeights.get(h.id) ?? h.targetHeight;
      });
      populateTerrainTargets(false);
      terrainGeo.attributes.aHillColor.needsUpdate = true;
      terrainGeo.attributes.aRidge.needsUpdate = true;
      terrainNeedsMorph = true;
      rebuildBeacons();
      updateTextContourTexture(contourTexture, {
        events: state.beacons,
        drivers: state.drivers,
        t50: state.activeResult ? state.activeResult.t50 : 6.6,
        lambdaTotal: state.activeResult ? state.activeResult.lambdaTotal : 0.105
      });
    },
    setMode(nextMode) {
      const mode = nextMode === "bayes" ? "bayes" : "news";
      if (state.mode === mode) return;
      const prevHeights = new Map(state.hills.map((h) => [h.id, h.currentHeight]));
      state = normalizeData(state, mode);
      state.hills.forEach((h) => {
        h.currentHeight = prevHeights.get(h.id) ?? h.targetHeight;
      });
      populateTerrainTargets(false);
      terrainNeedsMorph = true;
    },
    setAutopilot(enabled) {
      autopilot = !!enabled;
      glide = null;
      emitCameraState();
    },
    flyToHill,
    flyToBeacon,
    setSelectedSlug(slug) {
      selectedSlug = slug || null;
    },
    setPaused(nextPaused) {
      const shouldPause = !!nextPaused;
      if (paused === shouldPause) return;
      paused = shouldPause;
      if (!paused && !destroyed && rafId === null) {
        lastFrameMs = performance.now();
        rafId = requestAnimationFrame(animate);
      }
    },
    resize,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (resizeObserver) resizeObserver.disconnect();
      window.removeEventListener("resize", resize);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      canvas.removeEventListener("wheel", onWheel);

      for (let i = 0; i < beaconEntries.length; i++) {
        const entry = beaconEntries[i];
        entry.beamMat.dispose();
        entry.orbMat.dispose();
        entry.ringMat.dispose();
        entry.hitMat.dispose();
      }
      sharedBeamGeo.dispose();
      sharedOrbGeo.dispose();
      sharedRingGeo.dispose();
      sharedHitGeo.dispose();
      reticleGeo.dispose();
      reticleMat.dispose();

      terrainGeo.dispose();
      terrainMat.dispose();
      particleGeo.dispose();
      particleMat.dispose();
      if (contourTexture) contourTexture.dispose();

      renderer.dispose();
      if (createdCanvas && canvas.parentNode) {
        canvas.parentNode.removeChild(canvas);
      }
    }
  };
}
