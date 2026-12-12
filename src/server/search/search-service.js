import { HybridSqlSearchService } from "./hybrid-sql-search.js";
import { MeilisearchAdapter } from "./meilisearch-adapter.js";

/**
 * Create the active search service: MeilisearchAdapter (with SQLite hybrid fallback) when
 * MEILISEARCH_URL is configured, otherwise HybridSqlSearchService directly.
 */
export function createSearchService(db, config = {}) {
  const hybrid = new HybridSqlSearchService(db, config);
  if (config && typeof config.meilisearchUrl === "string" && config.meilisearchUrl.trim()) {
    return new MeilisearchAdapter(db, config, hybrid);
  }
  return hybrid;
}
