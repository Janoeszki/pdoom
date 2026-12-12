import express from "express";
import { CALIBRATION_SUMMARY } from "../db/seed-data.js";
import { hashToken } from "../../shared/risk-engine.js";
import { getSchedulerStatus } from "../pipeline/scheduler.js";
import { parseCookies } from "../services/admin-auth.js";
import { buildMotorkapPayload, computeLiveState } from "../services/snapshot-service.js";
import { getVoterStatus } from "../services/voting-service.js";

function parseJsonSafe(raw, fallback) {
  if (!raw || typeof raw !== "string") return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function resolveVoterTokenHashFromRequest(req) {
  const headerHash = req.headers["x-pdoom-voter-hash"];
  if (typeof headerHash === "string" && headerHash.trim()) {
    return headerHash.trim();
  }
  const cookies = parseCookies(req.headers?.cookie);
  if (cookies.pdoom_voter_token) {
    return hashToken(cookies.pdoom_voter_token);
  }
  return null;
}

/**
 * Create Express router for all public read endpoints of p-doom.be.
 */
export function createPublicRouter({ db, searchService }) {
  const router = express.Router();

  router.get("/api/v1/health", (_req, res) => {
    res.json({
      ok: true,
      status: "healthy",
      searchMode: searchService.getMode(),
      scheduler: getSchedulerStatus(),
      timestamp: new Date().toISOString()
    });
  });

  router.get("/api/v1/dashboard", (req, res) => {
    const groupSlug = typeof req.query.group === "string" && req.query.group.trim()
      ? req.query.group.trim()
      : "algemeen";
    const state = computeLiveState(db, groupSlug);
    const voterHash = resolveVoterTokenHashFromRequest(req);
    const voterStatus = getVoterStatus(db, state.group.slug, voterHash);

    res.json({
      ...state,
      voterStatus,
      searchMode: searchService.getMode(),
      calibration: CALIBRATION_SUMMARY
    });
  });

  router.get("/api/v1/events", async (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q : "";
    const theme = typeof req.query.theme === "string" ? req.query.theme : "";
    const driver = typeof req.query.driver === "string" ? req.query.driver : "";
    const period = typeof req.query.period === "string" ? req.query.period : "all";
    const tier = typeof req.query.tier === "string" ? req.query.tier : "";
    const rawLimit = Number(req.query.limit);
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(200, rawLimit) : 60;

    const result = await searchService.search({ q, theme, driver, period, tier, limit });
    res.json(result);
  });

  router.get("/api/v1/events/:slug", (req, res) => {
    const param = String(req.params.slug || "").trim();
    const ev = db.prepare(`
      SELECT e.*, t.slug AS theme_slug, t.name AS theme_name, t.accent_hex
      FROM events e
      JOIN themes t ON t.id = e.primary_theme_id
      WHERE e.slug = ? OR (? GLOB '[0-9]*' AND e.id = CAST(? AS INTEGER))
    `).get(param, param, param);

    if (!ev) {
      return res.status(404).json({ error: "Gebeurtenis niet gevonden." });
    }

    const articles = db.prepare(`
      SELECT a.*, s.name AS source_name, s.tier AS source_tier, s.weight AS source_weight
      FROM articles a
      LEFT JOIN sources s ON s.id = a.source_id
      WHERE a.event_id = ?
      ORDER BY a.published_at DESC
    `).all(ev.id);

    const assessments = db.prepare(`
      SELECT * FROM assessments
      WHERE event_id = ?
      ORDER BY run_index ASC
    `).all(ev.id).map((row) => {
      const raw = parseJsonSafe(row.raw_json, {});
      return {
        id: row.id,
        event_id: row.event_id,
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
    });

    const { embedding_json: _ignoredEmbedding, ...cleanEvent } = ev;
    return res.json({
      event: {
        ...cleanEvent,
        scores: {
          gov: ev.gov_score,
          zoo: ev.zoo_score,
          mier: ev.mier_score,
          doom: ev.doom_score
        }
      },
      articles,
      assessments
    });
  });

  router.get("/api/v1/timeline", (req, res) => {
    const range = req.query.range === "1y" ? "1y" : "all";
    let snapshots = db.prepare(`
      SELECT * FROM daily_snapshots
      ORDER BY snapshot_date ASC
    `).all();

    let milestones = db.prepare(`
      SELECT m.*, t.slug AS theme_slug, t.name AS theme_name, t.accent_hex
      FROM milestones m
      LEFT JOIN themes t ON t.id = m.theme_id
      WHERE m.is_active = 1
      ORDER BY m.occurred_on ASC
    `).all();

    if (range === "1y" && snapshots.length > 0) {
      const latestDate = snapshots[snapshots.length - 1].snapshot_date;
      const latestMs = Date.parse(`${latestDate}T00:00:00Z`);
      const cutoffIso = new Date(latestMs - 366 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      snapshots = snapshots.filter((s) => s.snapshot_date >= cutoffIso);
      milestones = milestones.filter((m) => m.occurred_on >= cutoffIso);
    }

    res.json({ range, snapshots, milestones });
  });

  router.get("/api/v1/benchmarks", (_req, res) => {
    const benchmarks = db.prepare(`
      SELECT * FROM external_benchmarks
      ORDER BY id ASC
    `).all();

    res.json({
      benchmarks,
      calibration: CALIBRATION_SUMMARY
    });
  });

  router.get("/api/v1/motorkap", (req, res) => {
    const group = typeof req.query.group === "string" && req.query.group.trim()
      ? req.query.group.trim()
      : "algemeen";
    const mode = req.query.mode === "bayes" ? "bayes" : "news";
    const payload = buildMotorkapPayload(db, { group, mode });
    res.json(payload);
  });

  return router;
}
