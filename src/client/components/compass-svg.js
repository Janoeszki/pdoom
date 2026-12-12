/**
 * Render the editorial live divergence strip ("Nieuwsmodel vs. Publiek") shown inside .hero-main after voting.
 */
export function renderCompassCard({
  newsDoomProb = 0.25,
  userJaPct = 0,
  hasVoted = false,
  n0 = 50,
  totalVotes = 0
} = {}) {
  const modelPct = Math.max(0, Math.min(100, Number(newsDoomProb || 0) * 100));
  const volkPct = Math.max(0, Math.min(100, Number(userJaPct || 0)));
  const modelPctStr = `${modelPct.toFixed(1)}%`;
  const volkPctStr = `${volkPct.toFixed(1)}%`;

  const delta = volkPct - modelPct;
  const deltaStr = `${delta >= 0 ? "+" : ""}${delta.toFixed(1)} pt`;

  const xMin = 8;
  const xMax = 452;
  const toX = (pct) => (xMin + (Math.max(0, Math.min(100, pct)) / 100) * (xMax - xMin)).toFixed(1);
  const modelX = Number(toX(modelPct));
  const volkX = Number(toX(volkPct));
  const spanLeft = Math.min(modelX, volkX).toFixed(1);
  const spanWidth = Math.max(2, Math.abs(volkX - modelX)).toFixed(1);

  return `
    <div class="vote-purpose-card ${hasVoted ? "" : "hidden"}" id="votePurposeCard">
      <div class="purpose-head">
        <span class="purpose-kicker">Nieuwsmodel vs. publiek</span>
        <span class="purpose-status ${hasVoted ? "voted" : ""}">
          <span class="purpose-status-dot" style="background:${hasVoted ? "#009B48" : "#FBBA00"};"></span>
          <span>${hasVoted ? "Stem meegeteld" : "Live Bayes-weging"}</span>
          <span style="opacity:0.45;">·</span>
          <span class="mono" style="color:#FFFFFF;">Delta ${deltaStr}</span>
        </span>
      </div>

      <div class="compass-readout">
        <div class="compass-readout-left">
          <span class="compass-readout-item">
            <span class="compass-swatch-line" aria-hidden="true"></span>
            <span class="compass-readout-lbl">Nieuwsmodel</span>
            <strong class="mono">${modelPctStr}</strong>
          </span>
          <span class="compass-readout-item">
            <span class="compass-swatch-dot" aria-hidden="true"></span>
            <span class="compass-readout-lbl">Publiek (JA)</span>
            <strong class="mono">${volkPctStr}</strong>
          </span>
        </div>
        <span class="compass-scale-unit mono">0 - 100% p(doom)${totalVotes > 0 ? ` · n=${totalVotes}` : ""}</span>
      </div>

      <svg class="compass-svg" viewBox="0 0 460 36" role="img" aria-label="Lineaire vergelijking tussen nieuwsmodel ${modelPctStr} en publiek ${volkPctStr}">
        <line x1="8" y1="16" x2="452" y2="16" stroke="rgba(255,255,255,0.16)" stroke-width="2" />
        <line x1="8" y1="12" x2="8" y2="20" stroke="rgba(255,255,255,0.28)" stroke-width="1" />
        <line x1="119" y1="13" x2="119" y2="19" stroke="rgba(255,255,255,0.2)" stroke-width="1" />
        <line x1="230" y1="12" x2="230" y2="20" stroke="rgba(255,255,255,0.28)" stroke-width="1" />
        <line x1="341" y1="13" x2="341" y2="19" stroke="rgba(255,255,255,0.2)" stroke-width="1" />
        <line x1="452" y1="12" x2="452" y2="20" stroke="rgba(255,255,255,0.28)" stroke-width="1" />

        <rect x="${spanLeft}" y="14.5" width="${spanWidth}" height="3" fill="#FBBA00" opacity="0.9" rx="1" />

        <g class="compass-model-marker">
          <line x1="${modelX}" y1="5" x2="${modelX}" y2="24" stroke="#FFFFFF" stroke-width="2" />
          <polygon points="${modelX},2 ${(modelX + 3.2).toFixed(1)},5.2 ${modelX},8.4 ${(modelX - 3.2).toFixed(1)},5.2" fill="#FFFFFF" />
        </g>

        <circle class="compass-volk-marker" cx="${volkX}" cy="16" r="5" fill="#FF3521" stroke="#1A1D22" stroke-width="2" />

        <text x="8" y="33" text-anchor="start" fill="#8C95A6" font-family="IBM Plex Mono, monospace" font-size="9">0%</text>
        <text x="230" y="33" text-anchor="middle" fill="#8C95A6" font-family="IBM Plex Mono, monospace" font-size="9">50%</text>
        <text x="452" y="33" text-anchor="end" fill="#8C95A6" font-family="IBM Plex Mono, monospace" font-size="9">100%</text>
      </svg>

      <p class="purpose-body">
        Het nieuwsmodel meet wat labs, pers en beleid publiceren. Jouw stem legt het publieke draagvlak ernaast en stuurt via Bayes-weging (<span class="mono">N0 = ${Number(n0) || 50}</span>) live de publieksklok bij.
      </p>
    </div>
  `;
}
