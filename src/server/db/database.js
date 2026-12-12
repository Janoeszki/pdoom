import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS themes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description_nl TEXT NOT NULL DEFAULT '',
  primary_drivers TEXT NOT NULL DEFAULT '[]',
  accent_hex TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  tier TEXT NOT NULL,
  weight REAL NOT NULL,
  endpoint_url TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  fetch_cursor TEXT,
  last_fetched_at TEXT
);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  primary_theme_id INTEGER NOT NULL REFERENCES themes(id),
  title_nl TEXT NOT NULL,
  summary_nl TEXT NOT NULL DEFAULT '',
  occurred_at TEXT NOT NULL,
  fetched_at TEXT,
  is_live INTEGER NOT NULL DEFAULT 0,
  max_source_weight REAL NOT NULL DEFAULT 0.5,
  source_tier TEXT NOT NULL DEFAULT 'newsletter_blog',
  gov_score INTEGER NOT NULL DEFAULT 0,
  zoo_score INTEGER NOT NULL DEFAULT 0,
  mier_score INTEGER NOT NULL DEFAULT 0,
  doom_score INTEGER NOT NULL DEFAULT 0,
  confidence REAL NOT NULL DEFAULT 1.0,
  rationale_nl TEXT NOT NULL DEFAULT '',
  prompt_version TEXT NOT NULL DEFAULT 'v1.0',
  model_id TEXT NOT NULL DEFAULT 'seed-simulator',
  status TEXT NOT NULL DEFAULT 'scored',
  override_note TEXT,
  embedding_json TEXT
);

CREATE TABLE IF NOT EXISTS articles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_id INTEGER REFERENCES sources(id) ON DELETE SET NULL,
  event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
  url_hash TEXT NOT NULL UNIQUE,
  canonical_url TEXT NOT NULL,
  title TEXT NOT NULL,
  publisher TEXT,
  source_category TEXT NOT NULL DEFAULT 'newsletter_blog',
  summary TEXT,
  embedding_json TEXT,
  filter_status TEXT NOT NULL DEFAULT 'accepted',
  published_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS assessments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  run_index INTEGER NOT NULL,
  model_id TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  raw_json TEXT NOT NULL,
  gov_score INTEGER NOT NULL,
  zoo_score INTEGER NOT NULL,
  mier_score INTEGER NOT NULL,
  doom_score INTEGER NOT NULL,
  cost_usd REAL NOT NULL DEFAULT 0.0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(event_id, run_index)
);

CREATE VIRTUAL TABLE IF NOT EXISTS events_fts USING fts5(
  event_id UNINDEXED,
  title_nl,
  summary_nl,
  rationale_nl,
  theme_name,
  articles_text
);

CREATE TABLE IF NOT EXISTS milestones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  theme_id INTEGER REFERENCES themes(id) ON DELETE SET NULL,
  title_nl TEXT NOT NULL,
  description_nl TEXT NOT NULL DEFAULT '',
  occurred_on TEXT NOT NULL,
  d_gov REAL NOT NULL DEFAULT 0.0,
  d_zoo REAL NOT NULL DEFAULT 0.0,
  d_mier REAL NOT NULL DEFAULT 0.0,
  d_doom REAL NOT NULL DEFAULT 0.0,
  source_url TEXT,
  confirmed_by TEXT NOT NULL DEFAULT 'Redactie p-doom.be',
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS daily_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  snapshot_date TEXT NOT NULL UNIQUE,
  z_gov REAL NOT NULL,
  z_zoo REAL NOT NULL,
  z_mier REAL NOT NULL,
  z_doom REAL NOT NULL,
  lambda_total REAL NOT NULL,
  t50_years REAL NOT NULL,
  t05_years REAL NOT NULL,
  t95_years REAL NOT NULL,
  p_regie REAL NOT NULL,
  p_zoo REAL NOT NULL,
  p_mier REAL NOT NULL,
  p_doom REAL NOT NULL,
  p5_zoo REAL NOT NULL,
  p5_doom REAL NOT NULL,
  governance_level TEXT NOT NULL,
  public_votes_count INTEGER NOT NULL DEFAULT 0,
  public_votes_ja INTEGER NOT NULL DEFAULT 0,
  public_votes_nee INTEGER NOT NULL DEFAULT 0,
  post_p_regie REAL,
  post_p_zoo REAL,
  post_p_mier REAL,
  post_p_doom REAL,
  post_t50_years REAL
);

CREATE TABLE IF NOT EXISTS vote_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  prior_n0_override INTEGER,
  seed_votes_json TEXT NOT NULL DEFAULT '{}',
  seed_themes_json TEXT NOT NULL DEFAULT '{}',
  active_from TEXT,
  active_until TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS public_votes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vote_group_id INTEGER NOT NULL REFERENCES vote_groups(id) ON DELETE CASCADE,
  top_theme_id INTEGER REFERENCES themes(id) ON DELETE SET NULL,
  vote TEXT NOT NULL CHECK(vote IN ('ja', 'nee')),
  survival_scenario TEXT CHECK(survival_scenario IN ('regie', 'zoo', 'mier') OR survival_scenario IS NULL),
  voter_token_hash TEXT NOT NULL,
  ip_prefix_hash TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS external_benchmarks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  source_url TEXT NOT NULL,
  metric_label TEXT NOT NULL,
  p_doom_pct REAL,
  median_year INTEGER,
  horizon_note TEXT NOT NULL,
  updated_on TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS pipeline_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_type TEXT NOT NULL,
  status TEXT NOT NULL,
  articles_fetched INTEGER NOT NULL DEFAULT 0,
  articles_deduped INTEGER NOT NULL DEFAULT 0,
  events_created INTEGER NOT NULL DEFAULT 0,
  events_scored INTEGER NOT NULL DEFAULT 0,
  total_cost_usd REAL NOT NULL DEFAULT 0.0,
  details_json TEXT,
  started_at TEXT NOT NULL,
  finished_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_events_theme ON events(primary_theme_id);
CREATE INDEX IF NOT EXISTS idx_events_occurred ON events(occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_articles_event ON articles(event_id);
CREATE INDEX IF NOT EXISTS idx_public_votes_group_token ON public_votes(vote_group_id, voter_token_hash);
CREATE INDEX IF NOT EXISTS idx_milestones_date ON milestones(occurred_on);
`;

/**
 * Open a Node 24 node:sqlite database with WAL mode, foreign keys, and full p-doom.be schema.
 */
export function openDatabase(dbPath = "./data/pdoom.sqlite") {
  if (dbPath !== ":memory:") {
    const dir = path.dirname(path.resolve(dbPath));
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  if (dbPath !== ":memory:") {
    db.exec("PRAGMA journal_mode = WAL;");
  }
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(SCHEMA_SQL);
  return db;
}

/**
 * Synchronize a single event and its linked articles into the FTS5 index.
 */
export function syncEventFts(db, eventId) {
  const ev = db.prepare(`
    SELECT e.id, e.title_nl, e.summary_nl, e.rationale_nl, t.name AS theme_name
    FROM events e
    JOIN themes t ON t.id = e.primary_theme_id
    WHERE e.id = ?
  `).get(eventId);

  db.prepare("DELETE FROM events_fts WHERE event_id = ?").run(eventId);
  if (!ev) return false;

  const articles = db.prepare(`
    SELECT title, publisher, summary
    FROM articles
    WHERE event_id = ?
    ORDER BY published_at DESC
  `).all(eventId);

  const articlesText = articles
    .map((a) => [a.title, a.publisher, a.summary].filter(Boolean).join(" "))
    .join(" | ");

  db.prepare(`
    INSERT INTO events_fts (event_id, title_nl, summary_nl, rationale_nl, theme_name, articles_text)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    ev.id,
    ev.title_nl || "",
    ev.summary_nl || "",
    ev.rationale_nl || "",
    ev.theme_name || "",
    articlesText
  );

  return true;
}
