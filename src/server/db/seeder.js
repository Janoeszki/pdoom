import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { THEMES, normalizeSourceCategory } from "../../shared/schema.js";
import { loadConfig } from "../config.js";
import { openDatabase, syncEventFts } from "./database.js";
import {
  DEFAULT_GROUPS,
  EXTERNAL_BENCHMARKS,
  SEED_DAILY_SNAPSHOTS,
  SEED_EVENTS,
  SEED_MILESTONES,
  SEED_SOURCES
} from "./seed-data.js";

function canonicalizeUrlBasic(rawUrl) {
  try {
    const u = new URL(String(rawUrl || "").trim());
    u.hash = "";
    for (const key of Array.from(u.searchParams.keys())) {
      const low = key.toLowerCase();
      if (low.startsWith("utm_") || low === "ref" || low === "fbclid" || low === "gclid") {
        u.searchParams.delete(key);
      }
    }
    u.searchParams.sort();
    const p = u.pathname.replace(/\/+$/, "");
    const q = u.searchParams.toString();
    return `${u.protocol.toLowerCase()}//${u.host.toLowerCase()}${p}${q ? `?${q}` : ""}`;
  } catch {
    return String(rawUrl || "").trim().toLowerCase();
  }
}

function sha256(val) {
  return crypto.createHash("sha256").update(String(val)).digest("hex");
}

function resolveSourceId(sourceIdsBySlug, category) {
  if (category === "official_policy") return sourceIdsBySlug.get("eu_ai_act") || null;
  if (category === "research") return sourceIdsBySlug.get("arxiv") || null;
  if (category === "quality_press") return sourceIdsBySlug.get("google_news") || null;
  if (category === "social_media") return sourceIdsBySlug.get("hn_algolia") || null;
  return sourceIdsBySlug.get("zvi_substack") || null;
}

/**
 * Idempotently seed themes, sources, events, articles, 3-run assessments, FTS5,
 * milestones, daily_snapshots, vote_groups, and external_benchmarks.
 */
export function seedDatabase(db) {
  db.exec("BEGIN;");
  try {
    // 1. Themes
    const upsertTheme = db.prepare(`
      INSERT INTO themes (slug, name, description_nl, primary_drivers, accent_hex, sort_order)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(slug) DO UPDATE SET
        name = excluded.name,
        description_nl = excluded.description_nl,
        primary_drivers = excluded.primary_drivers,
        accent_hex = excluded.accent_hex,
        sort_order = excluded.sort_order
    `);
    THEMES.forEach((t, idx) => {
      upsertTheme.run(
        t.id,
        t.name,
        t.description_nl,
        JSON.stringify(t.primary_drivers),
        t.accent_hex,
        idx + 1
      );
    });

    const themeRows = db.prepare("SELECT id, slug FROM themes").all();
    const themeIdsBySlug = new Map(themeRows.map((r) => [r.slug, r.id]));

    // 2. Curated sources
    const upsertSource = db.prepare(`
      INSERT INTO sources (slug, name, type, tier, weight, endpoint_url, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(slug) DO UPDATE SET
        name = excluded.name,
        type = excluded.type,
        tier = excluded.tier,
        weight = excluded.weight,
        endpoint_url = excluded.endpoint_url,
        is_active = excluded.is_active
    `);
    for (const src of SEED_SOURCES) {
      upsertSource.run(
        src.slug,
        src.name,
        src.type,
        src.tier,
        src.weight,
        src.endpoint_url,
        src.is_active ? 1 : 0
      );
    }

    const sourceRows = db.prepare("SELECT id, slug FROM sources").all();
    const sourceIdsBySlug = new Map(sourceRows.map((r) => [r.slug, r.id]));

    // 3. Seed events, articles, 3 LLM runs, and FTS5
    const upsertEvent = db.prepare(`
      INSERT INTO events (
        slug, primary_theme_id, title_nl, summary_nl, occurred_at, fetched_at, is_live,
        max_source_weight, source_tier, gov_score, zoo_score, mier_score, doom_score,
        confidence, rationale_nl, prompt_version, model_id, status
      )
      VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, 'v1.0', 'seed-simulator', 'scored')
      ON CONFLICT(slug) DO UPDATE SET
        primary_theme_id = excluded.primary_theme_id,
        title_nl = excluded.title_nl,
        summary_nl = excluded.summary_nl,
        occurred_at = excluded.occurred_at,
        max_source_weight = excluded.max_source_weight,
        source_tier = excluded.source_tier,
        gov_score = excluded.gov_score,
        zoo_score = excluded.zoo_score,
        mier_score = excluded.mier_score,
        doom_score = excluded.doom_score,
        confidence = excluded.confidence,
        rationale_nl = excluded.rationale_nl
    `);

    const getEventBySlug = db.prepare("SELECT id FROM events WHERE slug = ?");
    const upsertArticle = db.prepare(`
      INSERT INTO articles (
        source_id, event_id, url_hash, canonical_url, title, publisher, source_category,
        summary, filter_status, published_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'clustered', ?)
      ON CONFLICT(url_hash) DO UPDATE SET
        source_id = excluded.source_id,
        event_id = excluded.event_id,
        title = excluded.title,
        publisher = excluded.publisher,
        source_category = excluded.source_category,
        summary = excluded.summary,
        published_at = excluded.published_at
    `);

    const upsertAssessment = db.prepare(`
      INSERT INTO assessments (
        event_id, run_index, model_id, prompt_version, raw_json,
        gov_score, zoo_score, mier_score, doom_score, cost_usd
      )
      VALUES (?, ?, 'seed-simulator', 'v1.0', ?, ?, ?, ?, ?, 0.0)
      ON CONFLICT(event_id, run_index) DO UPDATE SET
        raw_json = excluded.raw_json,
        gov_score = excluded.gov_score,
        zoo_score = excluded.zoo_score,
        mier_score = excluded.mier_score,
        doom_score = excluded.doom_score
    `);

    for (const ev of SEED_EVENTS) {
      const themeId = themeIdsBySlug.get(ev.theme);
      if (!themeId) throw new Error(`Unknown seed theme: ${ev.theme}`);
      const tier = normalizeSourceCategory(ev.source?.category);
      upsertEvent.run(
        ev.id,
        themeId,
        ev.title,
        ev.summary_nl || ev.rationale || "",
        ev.published_at,
        ev.published_at,
        ev.source?.weight ?? 0.5,
        tier,
        ev.scores.gov,
        ev.scores.zoo,
        ev.scores.mier,
        ev.scores.doom,
        ev.confidence?.score ?? 1.0,
        ev.rationale || ""
      );

      const { id: eventId } = getEventBySlug.get(ev.id);

      for (const art of ev.articles || []) {
        const canonical = canonicalizeUrlBasic(art.url);
        const urlHash = sha256(canonical);
        const artCat = normalizeSourceCategory(art.source_category || tier);
        const sourceId = resolveSourceId(sourceIdsBySlug, artCat);
        upsertArticle.run(
          sourceId,
          eventId,
          urlHash,
          canonical,
          art.title,
          art.publisher || "",
          artCat,
          art.summary || "",
          art.published_at || ev.published_at
        );
      }

      (ev.runs || []).forEach((run, idx) => {
        upsertAssessment.run(
          eventId,
          idx + 1,
          JSON.stringify(run),
          run.scores.gov,
          run.scores.zoo,
          run.scores.mier,
          run.scores.doom
        );
      });

      syncEventFts(db, eventId);
    }

    // 4. Milestones (Layer 1)
    const upsertMilestone = db.prepare(`
      INSERT INTO milestones (
        slug, theme_id, title_nl, description_nl, occurred_on,
        d_gov, d_zoo, d_mier, d_doom, source_url, confirmed_by, is_active
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(slug) DO UPDATE SET
        theme_id = excluded.theme_id,
        title_nl = excluded.title_nl,
        description_nl = excluded.description_nl,
        occurred_on = excluded.occurred_on,
        d_gov = excluded.d_gov,
        d_zoo = excluded.d_zoo,
        d_mier = excluded.d_mier,
        d_doom = excluded.d_doom,
        source_url = excluded.source_url,
        confirmed_by = excluded.confirmed_by,
        is_active = excluded.is_active
    `);
    for (const m of SEED_MILESTONES) {
      upsertMilestone.run(
        m.slug,
        themeIdsBySlug.get(m.theme_slug) || null,
        m.title_nl,
        m.description_nl,
        m.occurred_on,
        m.d_gov,
        m.d_zoo,
        m.d_mier,
        m.d_doom,
        m.source_url || null,
        m.confirmed_by || "Redactie p-doom.be",
        m.is_active ? 1 : 0
      );
    }

    // 5. Daily snapshots (2023-2026)
    const upsertSnapshot = db.prepare(`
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
    `);
    for (const s of SEED_DAILY_SNAPSHOTS) {
      upsertSnapshot.run(
        s.snapshot_date,
        s.z_gov,
        s.z_zoo,
        s.z_mier,
        s.z_doom,
        s.lambda_total,
        s.t50_years,
        s.t05_years,
        s.t95_years,
        s.p_regie,
        s.p_zoo,
        s.p_mier,
        s.p_doom,
        s.p5_zoo,
        s.p5_doom,
        s.governance_level,
        s.public_votes_count,
        s.public_votes_ja,
        s.public_votes_nee,
        s.post_p_regie,
        s.post_p_zoo,
        s.post_p_mier,
        s.post_p_doom,
        s.post_t50_years
      );
    }

    // 6. Vote groups
    const upsertGroup = db.prepare(`
      INSERT INTO vote_groups (slug, title, prior_n0_override, seed_votes_json, seed_themes_json)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(slug) DO UPDATE SET
        title = excluded.title,
        prior_n0_override = excluded.prior_n0_override,
        seed_votes_json = excluded.seed_votes_json,
        seed_themes_json = excluded.seed_themes_json
    `);
    for (const g of DEFAULT_GROUPS) {
      upsertGroup.run(
        g.slug,
        g.title,
        g.priorN0Override ?? null,
        JSON.stringify(g.seedVotes || {}),
        JSON.stringify(g.seedThemes || {})
      );
    }

    // 7. External benchmarks
    const upsertBenchmark = db.prepare(`
      INSERT INTO external_benchmarks (
        slug, name, source_url, metric_label, p_doom_pct, median_year, horizon_note, updated_on
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(slug) DO UPDATE SET
        name = excluded.name,
        source_url = excluded.source_url,
        metric_label = excluded.metric_label,
        p_doom_pct = excluded.p_doom_pct,
        median_year = excluded.median_year,
        horizon_note = excluded.horizon_note,
        updated_on = excluded.updated_on
    `);
    for (const b of EXTERNAL_BENCHMARKS) {
      upsertBenchmark.run(
        b.slug,
        b.name,
        b.source_url,
        b.metric_label,
        b.p_doom_pct ?? null,
        b.median_year ?? null,
        b.horizon_note,
        b.updated_on
      );
    }

    db.exec("COMMIT;");
  } catch (err) {
    db.exec("ROLLBACK;");
    throw err;
  }

  return {
    themes: db.prepare("SELECT COUNT(*) AS count FROM themes").get().count,
    sources: db.prepare("SELECT COUNT(*) AS count FROM sources").get().count,
    events: db.prepare("SELECT COUNT(*) AS count FROM events").get().count,
    articles: db.prepare("SELECT COUNT(*) AS count FROM articles").get().count,
    assessments: db.prepare("SELECT COUNT(*) AS count FROM assessments").get().count,
    events_fts: db.prepare("SELECT COUNT(*) AS count FROM events_fts").get().count,
    milestones: db.prepare("SELECT COUNT(*) AS count FROM milestones").get().count,
    daily_snapshots: db.prepare("SELECT COUNT(*) AS count FROM daily_snapshots").get().count,
    vote_groups: db.prepare("SELECT COUNT(*) AS count FROM vote_groups").get().count,
    external_benchmarks: db.prepare("SELECT COUNT(*) AS count FROM external_benchmarks").get().count
  };
}

function isDirectCliRun() {
  if (!process.argv[1]) return false;
  try {
    const entry = fs.realpathSync(path.resolve(process.argv[1]));
    const self = fs.realpathSync(fileURLToPath(import.meta.url));
    return entry === self;
  } catch {
    return false;
  }
}

if (isDirectCliRun()) {
  const cfg = loadConfig();
  const db = openDatabase(cfg.dbPath);
  try {
    const counts = seedDatabase(db);
    console.log(`[p-doom.be] Seeded ${cfg.dbPath}:`, JSON.stringify(counts));
  } finally {
    db.close();
  }
}
