import { DRIVER_IDS, SOURCE_WEIGHTS } from "../../shared/schema.js";
import { HybridSqlSearchService } from "./hybrid-sql-search.js";

const INDEX_UID = "pdoom_events";
const MEILI_TIMEOUT_MS = 3000;

function buildMeiliFilter({ theme, period, tier }) {
  const filters = [];
  const cleanTheme = String(theme || "").trim();
  if (cleanTheme && cleanTheme !== "all") {
    filters.push(`theme_slug = "${cleanTheme.replace(/"/g, "")}"`);
  }
  const cleanTier = String(tier || "").trim().toLowerCase();
  if (cleanTier && cleanTier !== "all" && Object.prototype.hasOwnProperty.call(SOURCE_WEIGHTS, cleanTier)) {
    filters.push(`source_tier = "${cleanTier}"`);
  }
  const cleanPeriod = String(period || "all").trim().toLowerCase();
  if (cleanPeriod === "7d" || cleanPeriod === "30d" || cleanPeriod === "90d") {
    const days = cleanPeriod === "7d" ? 7 : (cleanPeriod === "30d" ? 30 : 90);
    const cutoffMs = Date.now() - days * 24 * 3600 * 1000;
    filters.push(`occurred_at_ts >= ${Math.floor(cutoffMs)}`);
  }
  return filters.join(" AND ");
}

/**
 * Optional Meilisearch REST adapter that falls back automatically to HybridSqlSearchService
 * when the external Meilisearch instance is unreachable or unconfigured.
 */
export class MeilisearchAdapter {
  constructor(db, config = {}, fallbackService = null) {
    this.db = db;
    this.config = config;
    this.baseUrl = String(config.meilisearchUrl || "").replace(/\/+$/, "");
    this.apiKey = String(config.meilisearchApiKey || "").trim();
    this.fallback = fallbackService || new HybridSqlSearchService(db, config);
    this._lastHealthy = null;
  }

  getMode() {
    if (this._lastHealthy === false) return "hybrid-sqlite";
    return this.baseUrl ? "meilisearch" : "hybrid-sqlite";
  }

  async _fetchMeili(path, options = {}) {
    const fetchFn = this.config.fetchImpl || globalThis.fetch;
    if (typeof fetchFn !== "function" || !this.baseUrl) {
      throw new Error("Meilisearch niet geconfigureerd");
    }
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), MEILI_TIMEOUT_MS) : null;
    const headers = {
      "Content-Type": "application/json",
      ...(options.headers || {})
    };
    if (this.apiKey) {
      headers.Authorization = `Bearer ${this.apiKey}`;
    }

    try {
      const res = await fetchFn(`${this.baseUrl}${path}`, {
        method: options.method || "GET",
        headers,
        body: options.body ? JSON.stringify(options.body) : undefined,
        signal: controller ? controller.signal : undefined
      });
      if (!res || !res.ok) {
        throw new Error(`Meilisearch HTTP ${res ? res.status : "network"}`);
      }
      return await res.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async search(params = {}) {
    const { q = "", theme = "", driver = "", period = "all", tier = "", limit = 60 } = params;
    const queryText = String(q || "").trim();
    const parsedLimit = Number.isFinite(Number(limit)) && Number(limit) > 0
      ? Math.min(200, Math.floor(Number(limit)))
      : 60;

    if (!this.baseUrl) {
      return this.fallback.search(params);
    }

    try {
      const filter = buildMeiliFilter({ theme, period, tier });
      const body = {
        q: queryText,
        limit: parsedLimit,
        showRankingScore: true
      };
      if (filter) body.filter = filter;

      const res = await this._fetchMeili(`/indexes/${INDEX_UID}/search`, {
        method: "POST",
        body
      });
      this._lastHealthy = true;

      const hits = Array.isArray(res?.hits) ? res.hits : [];
      if (hits.length === 0 && !queryText) {
        return { mode: "meilisearch", total: 0, items: [] };
      }

      const ids = hits.map((h) => Number(h.id)).filter((id) => Number.isInteger(id) && id > 0);
      if (ids.length === 0) {
        return { mode: "meilisearch", total: 0, items: [] };
      }

      const placeholders = ids.map(() => "?").join(", ");
      const rows = this.db.prepare(`
        SELECT e.*, t.slug AS theme_slug, t.name AS theme_name, t.accent_hex, t.primary_drivers,
               (SELECT COUNT(*) FROM articles a WHERE a.event_id = e.id) AS articles_count
        FROM events e
        JOIN themes t ON t.id = e.primary_theme_id
        WHERE e.id IN (${placeholders})
      `).all(...ids);

      const rowMap = new Map(rows.map((r) => [r.id, r]));
      const cleanDriver = String(driver || "").trim().toLowerCase();
      const filterByDriver = cleanDriver && cleanDriver !== "all" && DRIVER_IDS.includes(cleanDriver);

      const items = [];
      for (const hit of hits) {
        const row = rowMap.get(Number(hit.id));
        if (!row) continue;

        if (filterByDriver) {
          const scoreVal = Math.abs(Number(row[`${cleanDriver}_score`]) || 0);
          const primaryMatch = String(row.primary_drivers || "").includes(`"${cleanDriver}"`);
          if (scoreVal === 0 && !primaryMatch) continue;
        }

        const rankScore = typeof hit._rankingScore === "number" ? hit._rankingScore : 0.85;
        const relevancePct = queryText
          ? Math.max(1, Math.min(100, Math.round(rankScore * 100)))
          : 100;

        items.push({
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
          match_type: queryText ? "hybride" : "filter",
          articles_count: Number(row.articles_count) || 0
        });
      }

      return {
        mode: "meilisearch",
        total: items.length,
        items
      };
    } catch {
      this._lastHealthy = false;
      return this.fallback.search(params);
    }
  }

  async reindexEvent(eventId) {
    const ok = await this.fallback.reindexEvent(eventId);
    if (!ok || !this.baseUrl) return ok;

    try {
      const row = this.db.prepare(`
        SELECT e.*, t.slug AS theme_slug, t.name AS theme_name
        FROM events e
        JOIN themes t ON t.id = e.primary_theme_id
        WHERE e.id = ?
      `).get(eventId);
      if (row) {
        const ts = new Date(row.occurred_at).getTime();
        await this._fetchMeili(`/indexes/${INDEX_UID}/documents`, {
          method: "POST",
          body: [
            {
              id: row.id,
              slug: row.slug,
              theme_slug: row.theme_slug,
              theme_name: row.theme_name,
              title_nl: row.title_nl,
              summary_nl: row.summary_nl,
              rationale_nl: row.rationale_nl,
              source_tier: row.source_tier,
              occurred_at: row.occurred_at,
              occurred_at_ts: Number.isNaN(ts) ? 0 : ts
            }
          ]
        });
        this._lastHealthy = true;
      }
    } catch {
      this._lastHealthy = false;
    }

    return ok;
  }
}
