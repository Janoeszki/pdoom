/**
 * Render the live inline Kompas-SVG ("Nieuwsmodel vs. Stem van het Volk") shown in .hero-main after voting.
 */
export function renderCompassCard({ newsDoomProb = 0.25, userJaPct = 0, hasVoted = false } = {}) {
  const toDeg = (p) => (-90 + Math.max(0, Math.min(1, p)) * 180).toFixed(1);
  const modelDeg = toDeg(newsDoomProb);
  const volkDeg = toDeg(userJaPct / 100);
  const modelPctStr = `${(newsDoomProb * 100).toFixed(1)}%`;
  const volkPctStr = `${Number(userJaPct).toFixed(1)}%`;

  return `
    <div class="vote-purpose-card ${hasVoted ? "" : "hidden"}" id="votePurposeCard">
      <div class="compass-wrap">
        <svg class="compass-svg" viewBox="0 0 180 112" role="img" aria-label="Live kompas: Nieuwsmodel versus Stem van het Volk">
          <path d="M 24 92 A 66 66 0 0 1 156 92" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="10" stroke-linecap="round" />
          <path d="M 24 92 A 66 66 0 0 1 60.04 33.19" fill="none" stroke="#009B48" stroke-width="10" stroke-linecap="round" />
          <path d="M 60.04 33.19 A 66 66 0 0 1 119.96 33.19" fill="none" stroke="#FBBA00" stroke-width="10" />
          <path d="M 119.96 33.19 A 66 66 0 0 1 156 92" fill="none" stroke="#FF3521" stroke-width="10" stroke-linecap="round" />
          <path d="M 38 92 A 52 52 0 0 1 142 92" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="1" stroke-dasharray="3,4" />
          <text x="18" y="108" text-anchor="middle" fill="#6EE7B7" font-family="IBM Plex Mono, monospace" font-size="9.5" font-weight="700">NEE</text>
          <text x="162" y="108" text-anchor="middle" fill="#FCA5A5" font-family="IBM Plex Mono, monospace" font-size="9.5" font-weight="700">JA</text>
          <text x="90" y="76" text-anchor="middle" fill="#FFFFFF" font-family="Barlow Condensed, Lato, sans-serif" font-size="23" font-weight="700">${volkPctStr}</text>
          <text x="90" y="91" text-anchor="middle" fill="#BFBFBF" font-family="IBM Plex Mono, monospace" font-size="8.5" font-weight="700" letter-spacing="0.06em">VOLK JA</text>
          <g class="compass-model-group" style="transform: rotate(${modelDeg}deg);">
            <circle cx="90" cy="26" r="5.5" fill="#22262D" stroke="#FFFFFF" stroke-width="2.5" />
          </g>
          <g class="compass-needle-group" style="transform: rotate(${volkDeg}deg);">
            <line x1="90" y1="48" x2="90" y2="33" stroke="#FF3521" stroke-width="2.5" stroke-linecap="round" />
            <circle cx="90" cy="26" r="5.5" fill="#FF3521" stroke="#FFFFFF" stroke-width="2" />
          </g>
        </svg>
        <div class="compass-legend">
          <span class="compass-legend-item">
            <span style="width:8px; height:8px; border-radius:50%; border:2px solid #FFFFFF; display:inline-block;"></span>
            <span>Nieuws <strong style="color:#FFFFFF;">${modelPctStr}</strong></span>
          </span>
          <span class="compass-legend-item">
            <span style="width:8px; height:8px; border-radius:50%; background:#FF3521; border:1.5px solid #FFFFFF; display:inline-block;"></span>
            <span>Volk <strong style="color:#FFFFFF;">${volkPctStr}</strong></span>
          </span>
        </div>
      </div>
      <div>
        <div class="purpose-head">
          <span class="purpose-kicker">Waarom jouw stem telt</span>
          <span class="purpose-status ${hasVoted ? "voted" : ""}">${hasVoted ? "Jouw stem telt mee" : "Live Bayes-weging"}</span>
        </div>
        <h2 class="purpose-title">Data alleen is niet genoeg: jouw kompas maakt het verschil.</h2>
        <p class="purpose-body">
          Ons nieuwsmodel meet wat labs, pers en beleid publiceren. Jouw stem legt het maatschappelijk draagvlak ernaast, stuurt via Bayes-weging (<span class="mono">N0 = 50</span>) live de publieksklok bij en brengt het gesprek over AI-governance op gang.
        </p>
      </div>
    </div>
  `;
}
