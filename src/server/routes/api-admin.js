import express from "express";
import { syncEventFts } from "../db/database.js";
import { runAndPersistPipeline } from "../pipeline/pipeline.js";
import { getSchedulerStatus } from "../pipeline/scheduler.js";
import {
  clearAdminSessionCookie,
  createAdminSessionToken,
  readAdminSession,
  requireAdmin,
  setAdminSessionCookie,
  verifyAdminPassword
} from "../services/admin-auth.js";
import { computeLiveState, refreshTodaySnapshot } from "../services/snapshot-service.js";
import { createGroup, listGroups } from "../services/voting-service.js";

function slugifyMilestone(text) {
  const cleaned = String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return cleaned || `m-${Date.now().toString(36)}`;
}

function clampDelta(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return 0;
  return Math.round(Math.max(-0.5, Math.min(0.5, num)) * 100) / 100;
}

function resolveThemeId(db, themeIdOrSlug) {
  if (themeIdOrSlug === null || themeIdOrSlug === undefined || themeIdOrSlug === "") {
    return null;
  }
  if (typeof themeIdOrSlug === "number" || /^\d+$/.test(String(themeIdOrSlug))) {
    const row = db.prepare("SELECT id FROM themes WHERE id = ?").get(Number(themeIdOrSlug));
    return row ? row.id : null;
  }
  const row = db.prepare("SELECT id FROM themes WHERE slug = ?").get(String(themeIdOrSlug).trim());
  return row ? row.id : null;
}

function parseJsonSafe(raw, fallback) {
  if (!raw || typeof raw !== "string") return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/**
 * Create Express router for admin authentication, overview, pipeline runs, milestones, overrides, and groups.
 */
export function createAdminRouter({ db, config, searchService }) {
  const router = express.Router();

  router.post("/api/v1/admin/login", (req, res) => {
    const password = req.body?.password;
    if (!verifyAdminPassword(password, config.adminPassword)) {
      return res.status(401).json({ error: "Ongeldig beheerderswachtwoord." });
    }
    const token = createAdminSessionToken(config);
    setAdminSessionCookie(res, token);
    return res.json({ ok: true, authenticated: true });
  });

  router.post("/api/v1/admin/logout", (_req, res) => {
    clearAdminSessionCookie(res);
    res.json({ ok: true, authenticated: false });
  });

  router.get("/api/v1/admin/session", (req, res) => {
    const session = readAdminSession(req, config);
    res.json({
      authenticated: Boolean(session),
      expiresAt: session ? session.exp : null
    });
  });

  router.use("/api/v1/admin", requireAdmin(config));

  router.get("/api/v1/admin/overview", (_req, res) => {
    const counts = {
      events: db.prepare("SELECT COUNT(*) AS count FROM events").get().count,
      articles: db.prepare("SELECT COUNT(*) AS count FROM articles").get().count,
      assessments: db.prepare("SELECT COUNT(*) AS count FROM assessments").get().count,
      milestones: db.prepare("SELECT COUNT(*) AS count FROM milestones").get().count,
      groups: db.prepare("SELECT COUNT(*) AS count FROM vote_groups").get().count,
      sources: db.prepare("SELECT COUNT(*) AS count FROM sources").get().count,
      pipeline_runs: db.prepare("SELECT COUNT(*) AS count FROM pipeline_runs").get().count
    };

    const runCost = db.prepare("SELECT COALESCE(SUM(total_cost_usd), 0) AS total FROM pipeline_runs").get().total;
    const assessmentCost = db.prepare("SELECT COALESCE(SUM(cost_usd), 0) AS total FROM assessments").get().total;
    const totalLlmCostUsd = Math.round(Math.max(runCost, assessmentCost) * 10000) / 10000;

    const pipeline_runs = db.prepare(`
      SELECT * FROM pipeline_runs
      ORDER BY id DESC
      LIMIT 20
    `).all().map((row) => ({
      ...row,
      details: parseJsonSafe(row.details_json, null)
    }));

    const sources = db.prepare(`
      SELECT * FROM sources
      ORDER BY weight DESC, id ASC
    `).all();

    const events = db.prepare(`
      SELECT
        e.id, e.slug, e.primary_theme_id, e.title_nl, e.summary_nl, e.occurred_at,
        e.fetched_at, e.is_live, e.max_source_weight, e.source_tier,
        e.gov_score, e.zoo_score, e.mier_score, e.doom_score,
        e.confidence, e.rationale_nl, e.prompt_version, e.model_id,
        e.status, e.override_note,
        t.slug AS theme_slug, t.name AS theme_name, t.accent_hex
      FROM events e
      JOIN themes t ON t.id = e.primary_theme_id
      ORDER BY e.occurred_at DESC
    `).all();

    const milestones = db.prepare(`
      SELECT m.*, t.slug AS theme_slug, t.name AS theme_name
      FROM milestones m
      LEFT JOIN themes t ON t.id = m.theme_id
      ORDER BY m.occurred_on DESC, m.id DESC
    `).all();

    const articles = db.prepare(`
      SELECT
        a.id, a.event_id, a.canonical_url, a.title, a.publisher,
        a.source_category, a.summary, a.filter_status, a.published_at,
        e.slug AS event_slug, e.title_nl AS event_title_nl,
        e.fetched_at AS fetched_at, e.model_id AS event_model_id, e.is_live AS event_is_live
      FROM articles a
      LEFT JOIN events e ON e.id = a.event_id
      ORDER BY COALESCE(e.fetched_at, a.published_at) DESC, a.id DESC
      LIMIT 150
    `).all();

    res.json({
      counts,
      totalLlmCostUsd,
      pipeline_runs,
      sources,
      schedulerStatus: getSchedulerStatus(),
      events,
      articles,
      milestones,
      groups: listGroups(db),
      liveState: computeLiveState(db, "algemeen"),
      providers: {
        openrouter: Boolean(config.openrouterApiKey),
        gemini: Boolean(config.geminiApiKey),
        openai: Boolean(config.openaiApiKey),
        anthropic: Boolean(config.anthropicApiKey)
      }
    });
  });

  router.post("/api/v1/admin/pipeline/run", async (req, res) => {
    const body = req.body || {};
    const runResult = await runAndPersistPipeline(db, config, {
      articles: Array.isArray(body.articles) ? body.articles : undefined,
      themeQuery: typeof body.themeQuery === "string" ? body.themeQuery : undefined,
      provider: typeof body.provider === "string" && body.provider !== "auto" ? body.provider : undefined,
      model: typeof body.model === "string" && body.model.trim() ? body.model.trim() : undefined,
      trigger: "manual",
      limit: Number.isFinite(Number(body.limit)) && Number(body.limit) > 0 ? Number(body.limit) : 6,
      usePresetFallback: body.usePresetFallback === true
    });
    const snapshot = refreshTodaySnapshot(db);
    res.json({ ok: true, run: runResult, snapshot });
  });

  router.get("/api/v1/admin/milestones", (_req, res) => {
    const milestones = db.prepare(`
      SELECT m.*, t.slug AS theme_slug, t.name AS theme_name
      FROM milestones m
      LEFT JOIN themes t ON t.id = m.theme_id
      ORDER BY m.occurred_on DESC, m.id DESC
    `).all();
    res.json({ milestones });
  });

  router.post("/api/v1/admin/milestones", (req, res) => {
    const body = req.body || {};
    const titleNl = String(body.title_nl || "").trim();
    const occurredOn = String(body.occurred_on || "").trim();
    if (!titleNl || !occurredOn) {
      return res.status(400).json({ error: "title_nl en occurred_on zijn verplicht." });
    }

    const baseSlug = slugifyMilestone(body.slug || `${occurredOn}-${titleNl}`);
    let slug = baseSlug;
    let suffix = 1;
    while (db.prepare("SELECT id FROM milestones WHERE slug = ?").get(slug)) {
      slug = `${baseSlug}-${++suffix}`;
    }

    const themeId = resolveThemeId(db, body.theme_id ?? body.theme_slug);
    const info = db.prepare(`
      INSERT INTO milestones (
        slug, theme_id, title_nl, description_nl, occurred_on,
        d_gov, d_zoo, d_mier, d_doom, source_url, confirmed_by, is_active
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      slug,
      themeId,
      titleNl,
      String(body.description_nl || "").trim(),
      occurredOn,
      clampDelta(body.d_gov),
      clampDelta(body.d_zoo),
      clampDelta(body.d_mier),
      clampDelta(body.d_doom),
      body.source_url ? String(body.source_url).trim() : null,
      String(body.confirmed_by || "Redactie p-doom.be").trim(),
      body.is_active === false || body.is_active === 0 ? 0 : 1
    );

    const milestone = db.prepare(`
      SELECT m.*, t.slug AS theme_slug, t.name AS theme_name
      FROM milestones m
      LEFT JOIN themes t ON t.id = m.theme_id
      WHERE m.id = ?
    `).get(info.lastInsertRowid);

    const snapshot = refreshTodaySnapshot(db);
    return res.status(201).json({ ok: true, milestone, snapshot });
  });

  router.put("/api/v1/admin/milestones/:id", (req, res) => {
    const id = Number(req.params.id);
    const existing = Number.isInteger(id)
      ? db.prepare("SELECT * FROM milestones WHERE id = ?").get(id)
      : db.prepare("SELECT * FROM milestones WHERE slug = ?").get(String(req.params.id));

    if (!existing) {
      return res.status(404).json({ error: "Mijlpaal niet gevonden." });
    }

    const body = req.body || {};
    const themeId = body.theme_id !== undefined || body.theme_slug !== undefined
      ? resolveThemeId(db, body.theme_id ?? body.theme_slug)
      : existing.theme_id;

    db.prepare(`
      UPDATE milestones
      SET
        theme_id = ?,
        title_nl = ?,
        description_nl = ?,
        occurred_on = ?,
        d_gov = ?,
        d_zoo = ?,
        d_mier = ?,
        d_doom = ?,
        source_url = ?,
        confirmed_by = ?,
        is_active = ?
      WHERE id = ?
    `).run(
      themeId,
      body.title_nl !== undefined ? String(body.title_nl).trim() : existing.title_nl,
      body.description_nl !== undefined ? String(body.description_nl).trim() : existing.description_nl,
      body.occurred_on !== undefined ? String(body.occurred_on).trim() : existing.occurred_on,
      body.d_gov !== undefined ? clampDelta(body.d_gov) : existing.d_gov,
      body.d_zoo !== undefined ? clampDelta(body.d_zoo) : existing.d_zoo,
      body.d_mier !== undefined ? clampDelta(body.d_mier) : existing.d_mier,
      body.d_doom !== undefined ? clampDelta(body.d_doom) : existing.d_doom,
      body.source_url !== undefined ? (body.source_url ? String(body.source_url).trim() : null) : existing.source_url,
      body.confirmed_by !== undefined ? String(body.confirmed_by).trim() : existing.confirmed_by,
      body.is_active !== undefined ? (body.is_active ? 1 : 0) : existing.is_active,
      existing.id
    );

    const milestone = db.prepare(`
      SELECT m.*, t.slug AS theme_slug, t.name AS theme_name
      FROM milestones m
      LEFT JOIN themes t ON t.id = m.theme_id
      WHERE m.id = ?
    `).get(existing.id);

    const snapshot = refreshTodaySnapshot(db);
    return res.json({ ok: true, milestone, snapshot });
  });

  router.delete("/api/v1/admin/milestones/:id", (req, res) => {
    const id = Number(req.params.id);
    const existing = Number.isInteger(id)
      ? db.prepare("SELECT id FROM milestones WHERE id = ?").get(id)
      : db.prepare("SELECT id FROM milestones WHERE slug = ?").get(String(req.params.id));

    if (!existing) {
      return res.status(404).json({ error: "Mijlpaal niet gevonden." });
    }

    db.prepare("DELETE FROM milestones WHERE id = ?").run(existing.id);
    const snapshot = refreshTodaySnapshot(db);
    return res.json({ ok: true, snapshot });
  });

  router.patch("/api/v1/admin/events/:id/override", async (req, res) => {
    const param = String(req.params.id || "").trim();
    const existing = /^\d+$/.test(param)
      ? db.prepare("SELECT * FROM events WHERE id = ?").get(Number(param))
      : db.prepare("SELECT * FROM events WHERE slug = ?").get(param);

    if (!existing) {
      return res.status(404).json({ error: "Gebeurtenis niet gevonden." });
    }

    const body = req.body || {};
    const scoreFields = ["gov_score", "zoo_score", "mier_score", "doom_score"];
    const nextScores = {};
    for (const field of scoreFields) {
      const shortKey = field.replace("_score", "");
      const raw = body[field] !== undefined ? body[field] : body[shortKey];
      if (raw !== undefined) {
        const val = Number(raw);
        if (!Number.isInteger(val) || val < -2 || val > 2) {
          return res.status(400).json({ error: `${field} moet een geheel getal zijn tussen -2 en 2.` });
        }
        nextScores[field] = val;
      } else {
        nextScores[field] = existing[field];
      }
    }

    const nextThemeId = body.primary_theme_id !== undefined || body.theme_slug !== undefined
      ? (resolveThemeId(db, body.primary_theme_id ?? body.theme_slug) || existing.primary_theme_id)
      : existing.primary_theme_id;

    const overrideNote = String(body.override_note || "").trim() || "Handmatige redactionele correctie";

    db.prepare(`
      UPDATE events
      SET
        primary_theme_id = ?,
        gov_score = ?,
        zoo_score = ?,
        mier_score = ?,
        doom_score = ?,
        override_note = ?,
        status = 'manual_override'
      WHERE id = ?
    `).run(
      nextThemeId,
      nextScores.gov_score,
      nextScores.zoo_score,
      nextScores.mier_score,
      nextScores.doom_score,
      overrideNote,
      existing.id
    );

    if (searchService && typeof searchService.reindexEvent === "function") {
      await searchService.reindexEvent(existing.id);
    } else {
      syncEventFts(db, existing.id);
    }

    const updatedEvent = db.prepare(`
      SELECT e.*, t.slug AS theme_slug, t.name AS theme_name, t.accent_hex
      FROM events e
      JOIN themes t ON t.id = e.primary_theme_id
      WHERE e.id = ?
    `).get(existing.id);

    const snapshot = refreshTodaySnapshot(db);
    return res.json({ ok: true, event: updatedEvent, snapshot });
  });

  router.post("/api/v1/admin/groups", (req, res) => {
    const body = req.body || {};
    const group = createGroup(db, {
      title: body.title,
      slug: body.slug,
      priorN0Override: body.priorN0Override ?? body.prior_n0_override
    });
    res.status(201).json({ ok: true, group });
  });

  router.delete("/api/v1/admin/groups/:slug", (req, res) => {
    const param = String(req.params.slug || "").trim();
    const existing = /^\d+$/.test(param)
      ? db.prepare("SELECT id, slug FROM vote_groups WHERE id = ?").get(Number(param))
      : db.prepare("SELECT id, slug FROM vote_groups WHERE slug = ?").get(param);

    if (!existing) {
      return res.status(404).json({ error: "Stemgroep niet gevonden." });
    }
    if (existing.slug === "algemeen") {
      return res.status(400).json({ error: "De standaardgroep 'algemeen' kan niet verwijderd worden." });
    }

    db.prepare("DELETE FROM vote_groups WHERE id = ?").run(existing.id);
    return res.json({ ok: true });
  });

  return router;
}
