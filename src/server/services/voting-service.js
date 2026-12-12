import { THEMES } from "../../shared/schema.js";
import { MODEL, hashToken } from "../../shared/risk-engine.js";
import { computeLiveState, refreshTodaySnapshot } from "./snapshot-service.js";

const VALID_THEME_IDS = new Set(THEMES.map((t) => t.id));
const ALLOWED_SURVIVAL = new Set(["regie", "zoo", "mier"]);

const groupSubscribers = new Map();

function slugifyGroup(text) {
  const cleaned = String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36);
  return cleaned || `groep-${Date.now().toString(36)}`;
}

function createServiceError(status, code, message) {
  const err = new Error(message);
  err.status = status;
  err.statusCode = status;
  err.code = code;
  return err;
}

function resolveThemeRow(db, topThemeId) {
  if (topThemeId === null || topThemeId === undefined || topThemeId === "") {
    return null;
  }
  if (typeof topThemeId === "number" || /^\d+$/.test(String(topThemeId))) {
    const row = db.prepare("SELECT id, slug FROM themes WHERE id = ?").get(Number(topThemeId));
    return row || null;
  }
  const slug = String(topThemeId).trim();
  if (!VALID_THEME_IDS.has(slug)) return null;
  return db.prepare("SELECT id, slug FROM themes WHERE slug = ?").get(slug) || null;
}

/**
 * List all vote groups with live counts, theme votes, and Cox/Bayes summaries.
 */
export function listGroups(db) {
  const rows = db.prepare(`
    SELECT slug FROM vote_groups
    ORDER BY (slug = 'algemeen') DESC, id ASC
  `).all();

  return rows.map((row) => getGroupWithStats(db, row.slug)).filter(Boolean);
}

/**
 * Return a single vote group with live votes, themes, drivers, Cox, and Bayes results.
 */
export function getGroupWithStats(db, slug) {
  const existing = db.prepare("SELECT * FROM vote_groups WHERE slug = ?").get(slug);
  if (!existing) return null;

  const state = computeLiveState(db, slug);
  return {
    ...state.group,
    votes: state.votes,
    themes: state.themes,
    drivers: state.drivers,
    cox: state.cox,
    bayes: state.bayes
  };
}

/**
 * Create a new vote group for a classroom or campaign.
 */
export function createGroup(db, { title, slug, priorN0Override } = {}) {
  const cleanTitle = String(title || "").trim();
  if (!cleanTitle) {
    throw createServiceError(400, "INVALID_TITLE", "Geef een groepsnaam in.");
  }

  const resolvedSlug = slugifyGroup(slug || cleanTitle);
  const dup = db.prepare("SELECT id FROM vote_groups WHERE slug = ?").get(resolvedSlug);
  if (dup) {
    throw createServiceError(409, "GROUP_EXISTS", `Groep '${resolvedSlug}' bestaat al.`);
  }

  let n0Val = null;
  if (priorN0Override !== undefined && priorN0Override !== null && priorN0Override !== "") {
    const num = Number(priorN0Override);
    if (!Number.isFinite(num)) {
      throw createServiceError(400, "INVALID_PRIOR", "Ongeldig prior-gewicht N0.");
    }
    n0Val = Math.round(Math.max(5, Math.min(500, num)));
  }

  const emptyVotes = JSON.stringify({ ja: 0, nee: 0, m_regie: 0, m_zoo: 0, m_mier: 0 });
  db.prepare(`
    INSERT INTO vote_groups (slug, title, prior_n0_override, seed_votes_json, seed_themes_json)
    VALUES (?, ?, ?, ?, '{}')
  `).run(resolvedSlug, cleanTitle, n0Val, emptyVotes);

  return getGroupWithStats(db, resolvedSlug);
}

/**
 * Inspect whether a voter token has voted in a group and whether the 10-minute edit window is still open.
 */
export function getVoterStatus(db, groupSlug, voterTokenHash, nowMs = Date.now()) {
  const group = db.prepare("SELECT id, slug FROM vote_groups WHERE slug = ?").get(groupSlug)
    || db.prepare("SELECT id, slug FROM vote_groups WHERE slug = 'algemeen'").get();

  if (!group || !voterTokenHash) {
    return {
      hasVoted: false,
      canEdit: true,
      isCoolingDown: false,
      remainingEditMs: 0,
      record: null
    };
  }

  const row = db.prepare(`
    SELECT pv.*, t.slug AS top_theme_slug
    FROM public_votes pv
    LEFT JOIN themes t ON t.id = pv.top_theme_id
    WHERE pv.vote_group_id = ? AND pv.voter_token_hash = ?
    ORDER BY pv.created_at DESC
    LIMIT 1
  `).get(group.id, voterTokenHash);

  if (!row) {
    return {
      hasVoted: false,
      canEdit: true,
      isCoolingDown: false,
      remainingEditMs: 0,
      record: null
    };
  }

  const ageMs = nowMs - Number(row.created_at);
  const inEditWindow = ageMs <= MODEL.editWindowMs;
  const isCoolingDown = ageMs > MODEL.editWindowMs && ageMs < MODEL.cooldownMs;
  const pastCooldown = ageMs >= MODEL.cooldownMs;

  return {
    hasVoted: !pastCooldown,
    canEdit: inEditWindow || pastCooldown,
    isCoolingDown,
    remainingEditMs: inEditWindow ? Math.max(0, MODEL.editWindowMs - ageMs) : 0,
    record: {
      vote: row.vote,
      survivalScenario: row.survival_scenario || null,
      topThemeId: row.top_theme_slug || null,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    }
  };
}

/**
 * Cast or update a public vote with honeypot, /24 IP prefix burst limit, 10-min edit window, and 24h cooldown.
 */
export function castVote(
  db,
  {
    groupSlug = "algemeen",
    vote,
    survivalScenario = null,
    topThemeId = null,
    voterTokenHash,
    ipPrefixHash = null,
    honeypot = "",
    nowMs = Date.now(),
    bypassBurst = false,
    skipBroadcast = false
  } = {}
) {
  if (honeypot && String(honeypot).trim().length > 0) {
    throw createServiceError(422, "HONEYPOT", "Geautomatiseerde inzending geblokkeerd (honeypot).");
  }

  if (vote !== "ja" && vote !== "nee") {
    throw createServiceError(400, "INVALID_VOTE", "Kies 'ja' of 'nee'.");
  }

  const cleanSlug = String(groupSlug || "algemeen").trim() || "algemeen";
  const group = db.prepare("SELECT * FROM vote_groups WHERE slug = ?").get(cleanSlug);
  if (!group) {
    throw createServiceError(404, "GROUP_NOT_FOUND", `Stemgroep '${cleanSlug}' bestaat niet.`);
  }

  const cleanScenario = vote === "nee" && ALLOWED_SURVIVAL.has(survivalScenario)
    ? survivalScenario
    : null;
  const themeRow = resolveThemeRow(db, topThemeId);
  const tokenHash = voterTokenHash || hashToken("anon");
  const ts = Math.floor(typeof nowMs === "number" ? nowMs : Date.now());

  const existing = db.prepare(`
    SELECT * FROM public_votes
    WHERE vote_group_id = ? AND voter_token_hash = ?
    ORDER BY created_at DESC
    LIMIT 1
  `).get(group.id, tokenHash);

  let edited = false;
  let remainingEditMs = MODEL.editWindowMs;
  let savedRow = null;

  if (existing) {
    const ageMs = ts - Number(existing.created_at);
    if (ageMs > MODEL.editWindowMs && ageMs < MODEL.cooldownMs) {
      const hoursLeft = Math.ceil((MODEL.cooldownMs - ageMs) / (60 * 60 * 1000));
      throw createServiceError(
        429,
        "COOLDOWN",
        `Je hebt al gestemd in '${group.title}'. Over ${hoursLeft}u kan je opnieuw stemmen.`
      );
    }

    if (ageMs <= MODEL.editWindowMs) {
      const nextThemeId = themeRow ? themeRow.id : existing.top_theme_id;
      db.prepare(`
        UPDATE public_votes
        SET vote = ?, survival_scenario = ?, top_theme_id = ?, updated_at = ?
        WHERE id = ?
      `).run(vote, cleanScenario, nextThemeId, ts, existing.id);

      edited = true;
      remainingEditMs = Math.max(0, MODEL.editWindowMs - ageMs);
      savedRow = db.prepare(`
        SELECT pv.*, t.slug AS top_theme_slug
        FROM public_votes pv
        LEFT JOIN themes t ON t.id = pv.top_theme_id
        WHERE pv.id = ?
      `).get(existing.id);
    }
  }

  if (!edited) {
    if (!bypassBurst && ipPrefixHash) {
      const oneHourAgo = ts - 60 * 60 * 1000;
      const burst = db.prepare(`
        SELECT COUNT(*) AS cnt FROM public_votes
        WHERE ip_prefix_hash = ? AND created_at >= ?
      `).get(ipPrefixHash, oneHourAgo);

      if (Number(burst?.cnt || 0) >= MODEL.burstMaxPerHour) {
        throw createServiceError(
          429,
          "BURST_LIMIT",
          `Zachte burst-limiet bereikt (${MODEL.burstMaxPerHour} stemmen/uur). Probeer straks opnieuw.`
        );
      }
    }

    const insertRes = db.prepare(`
      INSERT INTO public_votes (
        vote_group_id, top_theme_id, vote, survival_scenario,
        voter_token_hash, ip_prefix_hash, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      group.id,
      themeRow ? themeRow.id : null,
      vote,
      cleanScenario,
      tokenHash,
      ipPrefixHash || null,
      ts,
      ts
    );

    savedRow = db.prepare(`
      SELECT pv.*, t.slug AS top_theme_slug
      FROM public_votes pv
      LEFT JOIN themes t ON t.id = pv.top_theme_id
      WHERE pv.id = ?
    `).get(insertRes.lastInsertRowid);
  }

  if (skipBroadcast) {
    return {
      ok: true,
      edited,
      mode: edited ? "updated" : "created",
      remainingEditMs,
      record: {
        id: savedRow.id,
        vote: savedRow.vote,
        survivalScenario: savedRow.survival_scenario || null,
        topThemeId: savedRow.top_theme_slug || null,
        createdAt: savedRow.created_at,
        updatedAt: savedRow.updated_at
      }
    };
  }

  const groupState = computeLiveState(db, group.slug);
  broadcastGroupUpdate(group.slug, groupState);
  if (group.slug !== "algemeen") {
    const algemeenState = computeLiveState(db, "algemeen");
    broadcastGroupUpdate("algemeen", algemeenState);
  }
  refreshTodaySnapshot(db);

  return {
    ok: true,
    edited,
    mode: edited ? "updated" : "created",
    remainingEditMs,
    voterTokenHash: tokenHash,
    record: {
      id: savedRow.id,
      vote: savedRow.vote,
      survivalScenario: savedRow.survival_scenario || null,
      topThemeId: savedRow.top_theme_slug || null,
      createdAt: savedRow.created_at,
      updatedAt: savedRow.updated_at
    },
    group: groupState.group,
    votes: groupState.votes,
    cox: groupState.cox,
    bayes: groupState.bayes,
    drivers: groupState.drivers,
    themes: groupState.themes
  };
}

/**
 * Simulate a classroom batch of votes in SQLite for Klasbord live demos and broadcast SSE updates.
 */
export function simulateClassroomBatch(db, groupSlug = "algemeen", count = 18) {
  const group = db.prepare("SELECT * FROM vote_groups WHERE slug = ?").get(groupSlug);
  if (!group) {
    throw createServiceError(404, "GROUP_NOT_FOUND", `Stemgroep '${groupSlug}' bestaat niet.`);
  }

  const n = Math.max(1, Math.min(100, Number(count) || 18));
  const ts = Date.now();
  let addedJa = 0;
  let addedNee = 0;

  db.exec("BEGIN;");
  try {
    for (let i = 0; i < n; i++) {
      const isJa = Math.random() < 0.30;
      let nuance = null;
      if (!isJa) {
        const r = Math.random();
        nuance = r < 0.40 ? "regie" : r < 0.78 ? "zoo" : "mier";
      }
      const themeSlug = THEMES[Math.floor(Math.random() * THEMES.length)].id;
      const syntheticHash = hashToken(`sim_${ts}_${i}_${Math.random().toString(36).slice(2, 8)}`);

      castVote(db, {
        groupSlug: group.slug,
        vote: isJa ? "ja" : "nee",
        survivalScenario: nuance,
        topThemeId: themeSlug,
        voterTokenHash: syntheticHash,
        ipPrefixHash: null,
        honeypot: "",
        nowMs: ts,
        bypassBurst: true,
        skipBroadcast: true
      });

      if (isJa) addedJa += 1;
      else addedNee += 1;
    }
    db.exec("COMMIT;");
  } catch (err) {
    db.exec("ROLLBACK;");
    throw err;
  }

  const groupState = computeLiveState(db, group.slug);
  broadcastGroupUpdate(group.slug, groupState);
  if (group.slug !== "algemeen") {
    const algemeenState = computeLiveState(db, "algemeen");
    broadcastGroupUpdate("algemeen", algemeenState);
  }
  refreshTodaySnapshot(db);

  return {
    ok: true,
    addedJa,
    addedNee,
    total: addedJa + addedNee,
    group: groupState.group,
    votes: groupState.votes,
    cox: groupState.cox,
    bayes: groupState.bayes,
    themes: groupState.themes
  };
}

/**
 * Subscribe an HTTP response as an SSE listener for a vote group slug with 25s keepalive.
 */
export function subscribeGroupStream(slug, res) {
  const cleanSlug = String(slug || "algemeen");
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  if (typeof res.flushHeaders === "function") {
    res.flushHeaders();
  }

  if (!groupSubscribers.has(cleanSlug)) {
    groupSubscribers.set(cleanSlug, new Set());
  }
  const set = groupSubscribers.get(cleanSlug);
  set.add(res);

  const keepalive = setInterval(() => {
    try {
      res.write(": keepalive\n\n");
    } catch {
      cleanup();
    }
  }, 25000);
  if (typeof keepalive.unref === "function") {
    keepalive.unref();
  }

  function cleanup() {
    clearInterval(keepalive);
    const current = groupSubscribers.get(cleanSlug);
    if (current) {
      current.delete(res);
      if (current.size === 0) {
        groupSubscribers.delete(cleanSlug);
      }
    }
  }

  res.on("close", cleanup);
  res.on("error", cleanup);

  return cleanup;
}

/**
 * Broadcast an updated vote payload to all SSE clients subscribed to a vote group slug.
 */
export function broadcastGroupUpdate(slug, payload) {
  const cleanSlug = String(slug || "algemeen");
  const set = groupSubscribers.get(cleanSlug);
  if (!set || set.size === 0) return 0;

  const frame = `data: ${JSON.stringify(payload)}\n\n`;
  let sent = 0;
  for (const res of Array.from(set)) {
    try {
      res.write(frame);
      sent += 1;
    } catch {
      set.delete(res);
    }
  }
  return sent;
}
