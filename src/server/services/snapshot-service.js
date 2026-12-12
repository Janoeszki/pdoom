import {
  BASELINE_DRIVERS,
  SEED_EVENTS,
  SEED_MILESTONES
} from "../db/seed-data.js";
import {
  MODEL,
  computeBayes,
  computeCox,
  computeCurrentDriversFromEvents
} from "../../shared/risk-engine.js";

const SEED_EVENT_MAP = new Map(SEED_EVENTS.map((ev) => [ev.id, ev]));
const SEED_EVENT_IDS = new Set(SEED_EVENTS.map((ev) => ev.id));
const SEED_MILESTONE_MAP = new Map(SEED_MILESTONES.map((m) => [m.slug, m]));

const HILL_COORDS = Object.freeze({
  rsi: { x: 0, z: 0 },
  misalignment: { x: -10, z: -32 },
  cbrn: { x: 20, z: -32 },
  lab_race: { x: 34, z: -8 },
  policies: { x: 28, z: 22 },
  instrumental: { x: 4, z: 34 },
  takeover: { x: -24, z: 26 },
  capabilities: { x: -34, z: 2 },
  cybersecurity: { x: -36, z: -24 }
});

const DRIVER_COLOR_HEX = Object.freeze({
  gov: "#009B48",
  zoo: "#FBBA00",
  mier: "#8C95A6",
  doom: "#FF3521"
});

function parseJsonSafe(raw, fallback) {
  if (!raw || typeof raw !== "string") return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function getEffectiveReferenceIso(events) {
  let maxMs = Date.now();
  const refSeedMs = Date.parse("2026-12-12T09:00:00Z");
  if (!Number.isNaN(refSeedMs) && refSeedMs > maxMs) {
    maxMs = refSeedMs;
  }
  for (const ev of events) {
    const t = Date.parse(ev.occurred_at);
    if (!Number.isNaN(t) && t > maxMs) {
      maxMs = t;
    }
  }
  return new Date(maxMs).toISOString();
}

function buildDriverEvents(dbEvents) {
  const out = [];
  for (const ev of dbEvents) {
    const seed = SEED_EVENT_MAP.get(ev.slug);
    if (seed) {
      if (ev.status !== "manual_override" && ev.is_live !== 1) {
        out.push({
          id: ev.slug,
          slug: ev.slug,
          published_at: ev.occurred_at,
          fetched_at: ev.fetched_at,
          is_live: ev.is_live === 1,
          confidence: ev.confidence,
          max_source_weight: ev.max_source_weight,
          scores: {
            gov: ev.gov_score,
            zoo: ev.zoo_score,
            mier: ev.mier_score,
            doom: ev.doom_score
          },
          updatedFromSeed: false
        });
      } else {
        out.push({
          id: ev.slug,
          slug: ev.slug,
          published_at: ev.occurred_at,
          fetched_at: ev.fetched_at,
          is_live: ev.is_live === 1,
          confidence: ev.confidence,
          max_source_weight: ev.max_source_weight,
          scores: {
            gov: ev.gov_score - seed.scores.gov,
            zoo: ev.zoo_score - seed.scores.zoo,
            mier: ev.mier_score - seed.scores.mier,
            doom: ev.doom_score - seed.scores.doom
          },
          updatedFromSeed: true
        });
      }
    } else {
      out.push({
        id: ev.slug,
        slug: ev.slug,
        published_at: ev.occurred_at,
        fetched_at: ev.fetched_at,
        is_live: ev.is_live === 1,
        confidence: ev.confidence,
        max_source_weight: ev.max_source_weight,
        scores: {
          gov: ev.gov_score,
          zoo: ev.zoo_score,
          mier: ev.mier_score,
          doom: ev.doom_score
        },
        updatedFromSeed: false
      });
    }
  }
  return out;
}

function buildDeltaMilestones(dbMilestones) {
  const seenSlugs = new Set();
  const deltaList = [];

  for (const m of dbMilestones) {
    seenSlugs.add(m.slug);
    const seed = SEED_MILESTONE_MAP.get(m.slug);
    if (seed) {
      if (m.is_active) {
        const dGov = m.d_gov - seed.d_gov;
        const dZoo = m.d_zoo - seed.d_zoo;
        const dMier = m.d_mier - seed.d_mier;
        const dDoom = m.d_doom - seed.d_doom;
        if (dGov !== 0 || dZoo !== 0 || dMier !== 0 || dDoom !== 0) {
          deltaList.push({
            occurred_on: m.occurred_on,
            is_active: true,
            d_gov: dGov,
            d_zoo: dZoo,
            d_mier: dMier,
            d_doom: dDoom
          });
        }
      } else {
        deltaList.push({
          occurred_on: seed.occurred_on,
          is_active: true,
          d_gov: -seed.d_gov,
          d_zoo: -seed.d_zoo,
          d_mier: -seed.d_mier,
          d_doom: -seed.d_doom
        });
      }
    } else if (m.is_active) {
      deltaList.push(m);
    }
  }

  for (const seed of SEED_MILESTONES) {
    if (!seenSlugs.has(seed.slug)) {
      deltaList.push({
        occurred_on: seed.occurred_on,
        is_active: true,
        d_gov: -seed.d_gov,
        d_zoo: -seed.d_zoo,
        d_mier: -seed.d_mier,
        d_doom: -seed.d_doom
      });
    }
  }

  return deltaList;
}

function aggregateVotesForGroup(db, groupRow) {
  const seedVotes = parseJsonSafe(groupRow.seed_votes_json, {});
  const seedThemes = parseJsonSafe(groupRow.seed_themes_json, {});

  const isAlgemeen = groupRow.slug === "algemeen";
  const voteWhere = isAlgemeen ? "" : "WHERE vote_group_id = ?";
  const params = isAlgemeen ? [] : [groupRow.id];

  const counts = db.prepare(`
    SELECT
      SUM(CASE WHEN vote = 'ja' THEN 1 ELSE 0 END) AS ja,
      SUM(CASE WHEN vote = 'nee' THEN 1 ELSE 0 END) AS nee,
      SUM(CASE WHEN vote = 'nee' AND survival_scenario = 'regie' THEN 1 ELSE 0 END) AS m_regie,
      SUM(CASE WHEN vote = 'nee' AND survival_scenario = 'zoo' THEN 1 ELSE 0 END) AS m_zoo,
      SUM(CASE WHEN vote = 'nee' AND survival_scenario = 'mier' THEN 1 ELSE 0 END) AS m_mier
    FROM public_votes
    ${voteWhere}
  `).get(...params);

  const votes = {
    ja: Number(seedVotes.ja || 0) + Number(counts?.ja || 0),
    nee: Number(seedVotes.nee || 0) + Number(counts?.nee || 0),
    m_regie: Number(seedVotes.m_regie || 0) + Number(counts?.m_regie || 0),
    m_zoo: Number(seedVotes.m_zoo || 0) + Number(counts?.m_zoo || 0),
    m_mier: Number(seedVotes.m_mier || 0) + Number(counts?.m_mier || 0)
  };
  votes.total = votes.ja + votes.nee;
  votes.ja_pct = votes.total > 0 ? Math.round((votes.ja / votes.total) * 1000) / 10 : 0;
  votes.nee_pct = votes.total > 0 ? Math.round((votes.nee / votes.total) * 1000) / 10 : 0;

  const themeVotes = {};
  for (const [slug, val] of Object.entries(seedThemes)) {
    themeVotes[slug] = Number(val || 0);
  }

  const themeVoteRows = db.prepare(`
    SELECT t.slug AS theme_slug, COUNT(*) AS cnt
    FROM public_votes pv
    JOIN themes t ON t.id = pv.top_theme_id
    ${voteWhere ? `${voteWhere} AND pv.top_theme_id IS NOT NULL` : "WHERE pv.top_theme_id IS NOT NULL"}
    GROUP BY t.slug
  `).all(...params);

  for (const row of themeVoteRows) {
    themeVotes[row.theme_slug] = (themeVotes[row.theme_slug] || 0) + Number(row.cnt || 0);
  }

  return { votes, themeVotes };
}

/**
 * Compute live model state (drivers, Cox, Bayes, vote counts, and theme statistics) for a vote group.
 */
export function computeLiveState(db, groupSlug = "algemeen") {
  let groupRow = db.prepare("SELECT * FROM vote_groups WHERE slug = ?").get(groupSlug);
  if (!groupRow && groupSlug !== "algemeen") {
    groupRow = db.prepare("SELECT * FROM vote_groups WHERE slug = 'algemeen'").get();
  }
  if (!groupRow) {
    groupRow = {
      id: 0,
      slug: "algemeen",
      title: "Algemeen Publiek (p-doom.be)",
      prior_n0_override: null,
      seed_votes_json: "{}",
      seed_themes_json: "{}",
      active_from: null,
      active_until: null
    };
  }

  const dbEvents = db.prepare(`
    SELECT e.*, t.slug AS theme_slug, t.name AS theme_name, t.accent_hex
    FROM events e
    JOIN themes t ON t.id = e.primary_theme_id
    WHERE e.status != 'archived'
    ORDER BY e.occurred_at DESC
  `).all();

  const dbMilestones = db.prepare(`
    SELECT * FROM milestones
    ORDER BY occurred_on ASC
  `).all();

  const driverEvents = buildDriverEvents(dbEvents);
  const deltaMilestones = buildDeltaMilestones(dbMilestones);
  const refIso = getEffectiveReferenceIso(dbEvents);
  const drivers = computeCurrentDriversFromEvents(
    driverEvents,
    BASELINE_DRIVERS,
    refIso,
    SEED_EVENT_IDS,
    deltaMilestones
  );

  const { votes, themeVotes } = groupRow.id
    ? aggregateVotesForGroup(db, groupRow)
    : { votes: { ja: 0, nee: 0, m_regie: 0, m_zoo: 0, m_mier: 0, total: 0, ja_pct: 0, nee_pct: 0 }, themeVotes: {} };

  const priorN0 = groupRow.prior_n0_override ?? MODEL.priorN0;
  const cox = computeCox(drivers);
  const bayes = computeBayes(cox, votes, priorN0);

  const themeRows = db.prepare("SELECT * FROM themes ORDER BY sort_order ASC, id ASC").all();
  const eventCountByThemeId = new Map();
  for (const ev of dbEvents) {
    eventCountByThemeId.set(
      ev.primary_theme_id,
      (eventCountByThemeId.get(ev.primary_theme_id) || 0) + 1
    );
  }

  const themes = themeRows.map((t) => ({
    id: t.id,
    slug: t.slug,
    name: t.name,
    description_nl: t.description_nl,
    primary_drivers: parseJsonSafe(t.primary_drivers, []),
    accent_hex: t.accent_hex,
    sort_order: t.sort_order,
    event_count: eventCountByThemeId.get(t.id) || 0,
    vote_count: themeVotes[t.slug] || 0
  }));

  const articlesCount = db.prepare("SELECT COUNT(*) AS count FROM articles").get().count;
  const activeMilestonesCount = dbMilestones.filter((m) => Boolean(m.is_active)).length;
  const groupsCount = db.prepare("SELECT COUNT(*) AS count FROM vote_groups").get().count;

  return {
    group: {
      id: groupRow.id,
      slug: groupRow.slug,
      title: groupRow.title,
      prior_n0_override: groupRow.prior_n0_override,
      prior_n0: priorN0,
      active_from: groupRow.active_from,
      active_until: groupRow.active_until,
      vote_count: votes.total
    },
    drivers,
    cox,
    bayes,
    votes,
    counts: {
      events: dbEvents.length,
      articles: articlesCount,
      milestones: activeMilestonesCount,
      groups: groupsCount
    },
    themes
  };
}

/**
 * Recompute today's live state for 'algemeen' and upsert into daily_snapshots.
 */
export function refreshTodaySnapshot(db) {
  const state = computeLiveState(db, "algemeen");
  const snapshotDate = new Date().toISOString().slice(0, 10);

  db.prepare(`
    INSERT INTO daily_snapshots (
      snapshot_date, z_gov, z_zoo, z_mier, z_doom,
      lambda_total, t50_years, t05_years, t95_years,
      p_regie, p_zoo, p_mier, p_doom, p5_zoo, p5_doom, governance_level,
      public_votes_count, public_votes_ja, public_votes_nee,
      post_p_regie, post_p_zoo, post_p_mier, post_p_doom, post_t50_years
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(snapshot_date) DO UPDATE SET
      z_gov = excluded.z_gov,
      z_zoo = excluded.z_zoo,
      z_mier = excluded.z_mier,
      z_doom = excluded.z_doom,
      lambda_total = excluded.lambda_total,
      t50_years = excluded.t50_years,
      t05_years = excluded.t05_years,
      t95_years = excluded.t95_years,
      p_regie = excluded.p_regie,
      p_zoo = excluded.p_zoo,
      p_mier = excluded.p_mier,
      p_doom = excluded.p_doom,
      p5_zoo = excluded.p5_zoo,
      p5_doom = excluded.p5_doom,
      governance_level = excluded.governance_level,
      public_votes_count = excluded.public_votes_count,
      public_votes_ja = excluded.public_votes_ja,
      public_votes_nee = excluded.public_votes_nee,
      post_p_regie = excluded.post_p_regie,
      post_p_zoo = excluded.post_p_zoo,
      post_p_mier = excluded.post_p_mier,
      post_p_doom = excluded.post_p_doom,
      post_t50_years = excluded.post_t50_years
  `).run(
    snapshotDate,
    state.drivers.gov,
    state.drivers.zoo,
    state.drivers.mier,
    state.drivers.doom,
    state.cox.lambdaTotal,
    state.cox.t50,
    state.cox.t05,
    state.cox.t95,
    state.cox.probs.regie,
    state.cox.probs.zoo,
    state.cox.probs.mier,
    state.cox.probs.doom,
    state.cox.p5Zoo,
    state.cox.p5Doom,
    state.cox.govLevel.code,
    state.votes.total,
    state.votes.ja,
    state.votes.nee,
    state.bayes.probs.regie,
    state.bayes.probs.zoo,
    state.bayes.probs.mier,
    state.bayes.probs.doom,
    state.bayes.t50
  );

  return db.prepare("SELECT * FROM daily_snapshots WHERE snapshot_date = ?").get(snapshotDate);
}

function resolveDominantDriver(scores, fallbackDrivers = []) {
  const keys = ["doom", "zoo", "mier", "gov"];
  let best = fallbackDrivers[0] || "doom";
  let bestMag = -1;
  for (const key of keys) {
    const mag = Math.abs(Number(scores?.[key] || 0));
    if (mag > bestMag) {
      bestMag = mag;
      best = key;
    }
  }
  return best;
}

/**
 * Build payload for the 3D Motorkap visualization (9 theme hills + event beacons with 3 LLM runs).
 */
export function buildMotorkapPayload(db, { group = "algemeen", mode = "news" } = {}) {
  const safeMode = mode === "bayes" ? "bayes" : "news";
  const state = computeLiveState(db, group);
  const activeResult = safeMode === "bayes" ? state.bayes : state.cox;

  const dbEvents = db.prepare(`
    SELECT e.*, t.slug AS theme_slug, t.name AS theme_name, t.accent_hex AS theme_accent_hex
    FROM events e
    JOIN themes t ON t.id = e.primary_theme_id
    WHERE e.status != 'archived'
    ORDER BY e.occurred_at DESC
  `).all();

  const assessmentsByEvent = new Map();
  const allAssessments = db.prepare(`
    SELECT * FROM assessments
    ORDER BY event_id ASC, run_index ASC
  `).all();
  for (const row of allAssessments) {
    const raw = parseJsonSafe(row.raw_json, {});
    const item = {
      run_index: row.run_index,
      model_id: row.model_id,
      prompt_version: row.prompt_version,
      event_title: raw.event_title || "",
      theme: raw.theme || "",
      scores: {
        gov: row.gov_score,
        zoo: row.zoo_score,
        mier: row.mier_score,
        doom: row.doom_score
      },
      rationale: raw.rationale || raw.rationale_nl || "",
      cost_usd: row.cost_usd,
      created_at: row.created_at
    };
    if (!assessmentsByEvent.has(row.event_id)) {
      assessmentsByEvent.set(row.event_id, []);
    }
    assessmentsByEvent.get(row.event_id).push(item);
  }

  const articlesByEvent = new Map();
  const allArticles = db.prepare(`
    SELECT id, event_id, canonical_url, title, publisher, source_category, summary, published_at
    FROM articles
    WHERE event_id IS NOT NULL
    ORDER BY published_at DESC
  `).all();
  for (const art of allArticles) {
    if (!articlesByEvent.has(art.event_id)) {
      articlesByEvent.set(art.event_id, []);
    }
    articlesByEvent.get(art.event_id).push(art);
  }

  const eventsByThemeId = new Map();
  for (const ev of dbEvents) {
    if (!eventsByThemeId.has(ev.primary_theme_id)) {
      eventsByThemeId.set(ev.primary_theme_id, []);
    }
    eventsByThemeId.get(ev.primary_theme_id).push(ev);
  }

  const totalThemeVotes = state.themes.reduce((acc, t) => acc + (t.vote_count || 0), 0) || 1;

  const hills = state.themes.map((t, idx) => {
    const coords = HILL_COORDS[t.slug] || {
      x: Math.cos((idx / 9) * Math.PI * 2) * 32,
      z: Math.sin((idx / 9) * Math.PI * 2) * 32
    };
    const themeEvents = eventsByThemeId.get(t.id) || [];
    const primaryDriver = t.primary_drivers[0] || "doom";

    let eventImpact = 0;
    for (const ev of themeEvents) {
      const mag = Math.abs(ev.gov_score) + Math.abs(ev.zoo_score) + Math.abs(ev.mier_score) + Math.abs(ev.doom_score);
      eventImpact += mag * (ev.max_source_weight || 0.5) * (ev.confidence || 1.0);
    }

    const driverBoost = Math.abs(state.drivers[primaryDriver] || 0) * 4.5;
    const voteShare = (t.vote_count || 0) / totalThemeVotes;
    const bayesShift = safeMode === "bayes"
      ? (voteShare * 18) + ((state.bayes.probs.doom - state.cox.probs.doom) * 16)
      : 0;

    const rawHeight = 5.5 + eventImpact * 1.35 + driverBoost + bayesShift;
    const height = Math.round(Math.max(4.5, Math.min(20.0, rawHeight)) * 100) / 100;
    const impact = Math.round((eventImpact + (safeMode === "bayes" ? voteShare * 10 : 0)) * 100) / 100;

    return {
      id: t.id,
      slug: t.slug,
      name: t.name,
      description_nl: t.description_nl,
      accentHex: t.accent_hex,
      x: coords.x,
      z: coords.z,
      height,
      impact,
      dominantDriver: primaryDriver,
      eventCount: themeEvents.length,
      voteCount: t.vote_count || 0
    };
  });

  const beacons = [];
  const hillCounters = new Map();

  for (const ev of dbEvents) {
    const idxInHill = hillCounters.get(ev.primary_theme_id) || 0;
    hillCounters.set(ev.primary_theme_id, idxInHill + 1);

    const radius = 5.6 + idxInHill * 2.3;
    const angle = idxInHill * 2.39996 + (ev.primary_theme_id * 0.7);
    const offsetX = Math.round(Math.cos(angle) * radius * 100) / 100;
    const offsetZ = Math.round(Math.sin(angle) * radius * 100) / 100;

    const scores = {
      gov: ev.gov_score,
      zoo: ev.zoo_score,
      mier: ev.mier_score,
      doom: ev.doom_score
    };
    const dominantDriver = resolveDominantDriver(scores);
    const colorHex = DRIVER_COLOR_HEX[dominantDriver] || "#FF3521";

    beacons.push({
      id: ev.id,
      slug: ev.slug,
      title_nl: ev.title_nl,
      summary_nl: ev.summary_nl,
      rationale_nl: ev.rationale_nl,
      occurred_at: ev.occurred_at,
      is_live: ev.is_live === 1,
      themeSlug: ev.theme_slug,
      themeName: ev.theme_name,
      hillId: ev.primary_theme_id,
      offsetX,
      offsetZ,
      scores,
      confidence: ev.confidence,
      max_source_weight: ev.max_source_weight,
      source_tier: ev.source_tier,
      status: ev.status,
      override_note: ev.override_note,
      dominantDriver,
      colorHex,
      runs: assessmentsByEvent.get(ev.id) || [],
      articles: articlesByEvent.get(ev.id) || []
    });
  }

  return {
    mode: safeMode,
    group: state.group,
    drivers: state.drivers,
    cox: state.cox,
    bayes: state.bayes,
    activeResult,
    stats: {
      eventsCount: state.counts.events,
      articlesCount: state.counts.articles,
      milestonesCount: state.counts.milestones
    },
    hills,
    beacons
  };
}
