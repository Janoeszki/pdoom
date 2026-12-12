import { DRIVER_IDS, SOURCE_WEIGHTS } from "../../shared/schema.js";
import { syncEventFts } from "../db/database.js";
import { computeEmbedding, computeLocalEmbedding, cosineSimilarity } from "./local-embedder.js";

const FTS_STOPWORDS = new Set(["and", "or", "not", "near"]);
const RRF_K = 60;
const WEIGHT_FTS = 0.55;
const WEIGHT_VEC = 0.45;
const SEMANTIC_MIN_SIM = 0.12;

function sanitizeFtsQuery(rawQuery) {
  const norm = String(rawQuery || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]+/g, " ")
    .trim();

  if (!norm) return "";
  const tokens = norm
    .split(/\s+/)
    .filter((tok) => tok.length >= 2 && !FTS_STOPWORDS.has(tok))
    .slice(0, 12);

  if (tokens.length === 0) return "";
  return tokens.map((tok) => `"${tok}"*`).join(" OR ");
}

function buildEventDocumentText(eventRow, articles = []) {
  const parts = [
    eventRow.title_nl || "",
    eventRow.summary_nl || "",
    eventRow.rationale_nl || "",
    eventRow.theme_name || "",
    eventRow.theme_slug || ""
  ];
  for (const a of articles) {
    if (a.title) parts.push(a.title);
    if (a.summary) parts.push(a.summary);
    if (a.publisher) parts.push(a.publisher);
  }
  return parts.filter(Boolean).join(" ");
}

function parseEmbeddingJson(raw) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) && arr.length > 0 ? arr : null;
  } catch {
    return null;
  }
}

function formatEventItem(row, relevancePct, matchType) {
  return {
    id: row.id,
    slug: row.slug,
    primary_theme_id: row.primary_theme_id,
    theme_slug: row.theme_slug,
    theme_name: row.theme_name,
    accent_hex: row.accent_hex,
    title_nl: row.title_nl,
    summary_nl: row.summary_nl,
    occurred_at: row.occurred_at,
    fetched_at: row.fetched_at,
    is_live: Boolean(row.is_live),
    max_source_weight: row.max_source_weight,
    source_tier: row.source_tier,
    gov_score: row.gov_score,
    zoo_score: row.zoo_score,
    mier_score: row.mier_score,
    doom_score: row.doom_score,
    confidence: row.confidence,
    rationale_nl: row.rationale_nl,
    status: row.status,
    override_note: row.override_note ?? null,
    relevance_pct: relevancePct,
    match_type: matchType,
    articles_count: Number(row.articles_count) || 0
  };
}

/**
 * Hybrid SQLite FTS5 (BM25) + vector cosine similarity search service fused via Reciprocal Rank Fusion.
 */
export class HybridSqlSearchService {
  constructor(db, config = {}) {
    this.db = db;
    this.config = config;
    this._backfillPromise = null;
  }

  getMode() {
    return "hybrid-sqlite";
  }

  async _ensureBackfilled() {
    if (!this._backfillPromise) {
      this._backfillPromise = this._backfillMissingEmbeddings().finally(() => {
        this._backfillPromise = null;
      });
    }
    await this._backfillPromise;
  }

  async _backfillMissingEmbeddings() {
    const missing = this.db.prepare(`
      SELECT e.id, e.title_nl, e.summary_nl, e.rationale_nl, t.name AS theme_name, t.slug AS theme_slug
      FROM events e
      JOIN themes t ON t.id = e.primary_theme_id
      WHERE e.embedding_json IS NULL OR e.embedding_json = ''
    `).all();

    if (missing.length === 0) return 0;

    const getArticles = this.db.prepare(`
      SELECT title, publisher, summary FROM articles WHERE event_id = ?
    `);
    const updateEmbedding = this.db.prepare(`
      UPDATE events SET embedding_json = ? WHERE id = ?
    `);

    for (const row of missing) {
      const arts = getArticles.all(row.id);
      const docText = buildEventDocumentText(row, arts);
      const vec = await computeEmbedding(docText, this.config);
      updateEmbedding.run(JSON.stringify(vec), row.id);
    }

    return missing.length;
  }

  /**
   * Recompute an event's embedding vector and refresh its FTS5 index row.
   */
  async reindexEvent(eventId) {
    const row = this.db.prepare(`
      SELECT e.id, e.title_nl, e.summary_nl, e.rationale_nl, t.name AS theme_name, t.slug AS theme_slug
      FROM events e
      JOIN themes t ON t.id = e.primary_theme_id
      WHERE e.id = ?
    `).get(eventId);

    if (!row) {
      syncEventFts(this.db, eventId);
      return false;
    }

    const arts = this.db.prepare(`
      SELECT title, publisher, summary FROM articles WHERE event_id = ?
    `).all(eventId);

    const docText = buildEventDocumentText(row, arts);
    const vec = await computeEmbedding(docText, this.config);
    this.db.prepare("UPDATE events SET embedding_json = ? WHERE id = ?").run(JSON.stringify(vec), eventId);
    syncEventFts(this.db, eventId);
    return true;
  }

  /**
   * Search events using FTS5 BM25 + semantic vector cosine similarity fused via RRF.
   */
  async search({ q = "", theme = "", driver = "", period = "all", tier = "", limit = 60 } = {}) {
    await this._ensureBackfilled();

    const parsedLimit = Number.isFinite(Number(limit)) && Number(limit) > 0
      ? Math.min(200, Math.floor(Number(limit)))
      : 60;

    const conditions = [];
    const params = [];

    const cleanTheme = String(theme || "").trim();
    if (cleanTheme && cleanTheme !== "all") {
      conditions.push("t.slug = ?");
      params.push(cleanTheme);
    }

    const cleanDriver = String(driver || "").trim().toLowerCase();
    if (cleanDriver && cleanDriver !== "all" && DRIVER_IDS.includes(cleanDriver)) {
      conditions.push(`(ABS(e.${cleanDriver}_score) > 0 OR t.primary_drivers LIKE ?)`);
      params.push(`%"${cleanDriver}"%`);
    }

    const cleanPeriod = String(period || "all").trim().toLowerCase();
    if (cleanPeriod === "7d") {
      conditions.push("datetime(e.occurred_at) >= datetime('now', '-7 days')");
    } else if (cleanPeriod === "30d") {
      conditions.push("datetime(e.occurred_at) >= datetime('now', '-30 days')");
    } else if (cleanPeriod === "90d") {
      conditions.push("datetime(e.occurred_at) >= datetime('now', '-90 days')");
    }

    const cleanTier = String(tier || "").trim().toLowerCase();
    if (cleanTier && cleanTier !== "all" && Object.prototype.hasOwnProperty.call(SOURCE_WEIGHTS, cleanTier)) {
      conditions.push("e.source_tier = ?");
      params.push(cleanTier);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const candidates = this.db.prepare(`
      SELECT e.*, t.slug AS theme_slug, t.name AS theme_name, t.accent_hex, t.primary_drivers,
             (SELECT COUNT(*) FROM articles a WHERE a.event_id = e.id) AS articles_count
      FROM events e
      JOIN themes t ON t.id = e.primary_theme_id
      ${whereClause}
      ORDER BY e.occurred_at DESC
    `).all(...params);

    const queryText = String(q || "").trim();
    if (!queryText) {
      const sliced = candidates.slice(0, parsedLimit);
      return {
        mode: "hybrid-sqlite",
        total: candidates.length,
        items: sliced.map((row) => formatEventItem(row, 100, "filter"))
      };
    }

    if (candidates.length === 0) {
      return { mode: "hybrid-sqlite", total: 0, items: [] };
    }

    // 1. SQLite FTS5 lexical match + BM25 rank
    const ftsRankMap = new Map();
    const ftsQuery = sanitizeFtsQuery(queryText);
    if (ftsQuery) {
      try {
        const ftsRows = this.db.prepare(`
          SELECT event_id, bm25(events_fts) AS bm25_score
          FROM events_fts
          WHERE events_fts MATCH ?
          ORDER BY bm25_score ASC
        `).all(ftsQuery);

        ftsRows.forEach((r, idx) => {
          ftsRankMap.set(Number(r.event_id), idx + 1);
        });
      } catch {
        // Degrade safely to semantic search if FTS query cannot be parsed
      }
    }

    // 2. Semantic vector cosine similarity
    const qVec = await computeEmbedding(queryText, this.config);
    let localQVec = null;

    const vecScored = [];
    for (const row of candidates) {
      const evVec = parseEmbeddingJson(row.embedding_json);
      let sim = 0;
      if (evVec) {
        if (evVec.length === qVec.length) {
          sim = cosineSimilarity(qVec, evVec);
        } else {
          if (!localQVec) localQVec = computeLocalEmbedding(queryText);
          if (evVec.length === localQVec.length) {
            sim = cosineSimilarity(localQVec, evVec);
          } else {
            const docVec = computeLocalEmbedding(buildEventDocumentText(row));
            sim = cosineSimilarity(localQVec, docVec);
          }
        }
      }
      if (sim >= SEMANTIC_MIN_SIM) {
        vecScored.push({ id: row.id, sim });
      }
    }

    vecScored.sort((a, b) => b.sim - a.sim);
    const vecRankMap = new Map();
    const vecSimMap = new Map();
    vecScored.forEach((entry, idx) => {
      vecRankMap.set(entry.id, idx + 1);
      vecSimMap.set(entry.id, entry.sim);
    });

    // 3. Reciprocal Rank Fusion
    const maxTheoreticalRrf = WEIGHT_FTS / (RRF_K + 1) + WEIGHT_VEC / (RRF_K + 1);
    const fused = [];

    for (const row of candidates) {
      const rFts = ftsRankMap.get(row.id) || null;
      const rVec = vecRankMap.get(row.id) || null;
      if (!rFts && !rVec) continue;

      const rrfScore =
        (rFts ? WEIGHT_FTS / (RRF_K + rFts) : 0) +
        (rVec ? WEIGHT_VEC / (RRF_K + rVec) : 0);

      let matchType = "trefwoord";
      if (rFts && rVec) matchType = "hybride";
      else if (rVec) matchType = "semantisch";

      const sim = vecSimMap.get(row.id) || 0;
      const rawPct = Math.round(((rrfScore / maxTheoreticalRrf) * 0.8 + sim * 0.2) * 100);
      const relevancePct = Math.max(1, Math.min(100, rawPct));

      fused.push({
        row,
        rrfScore,
        sim,
        relevancePct,
        matchType
      });
    }

    fused.sort((a, b) => {
      if (Math.abs(b.rrfScore - a.rrfScore) > 1e-9) return b.rrfScore - a.rrfScore;
      if (Math.abs(b.sim - a.sim) > 1e-9) return b.sim - a.sim;
      return String(b.row.occurred_at).localeCompare(String(a.row.occurred_at));
    });

    const sliced = fused.slice(0, parsedLimit);
    return {
      mode: "hybrid-sqlite",
      total: fused.length,
      items: sliced.map((entry) => formatEventItem(entry.row, entry.relevancePct, entry.matchType))
    };
  }
}
