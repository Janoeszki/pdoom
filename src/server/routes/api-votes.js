import crypto from "node:crypto";
import express from "express";
import { generateVoterToken, hashToken } from "../../shared/risk-engine.js";
import { parseCookies } from "../services/admin-auth.js";
import { computeLiveState } from "../services/snapshot-service.js";
import {
  castVote,
  createGroup,
  getGroupWithStats,
  getVoterStatus,
  listGroups,
  simulateClassroomBatch,
  subscribeGroupStream
} from "../services/voting-service.js";

const VOTER_COOKIE_NAME = "pdoom_voter_token";

function resolveVoterTokenHash(req, res, { issueCookieIfMissing = false } = {}) {
  const headerHash = req.headers["x-pdoom-voter-hash"];
  if (typeof headerHash === "string" && headerHash.trim()) {
    return headerHash.trim();
  }
  const bodyHash = req.body?.voter_token_hash || req.body?.voterTokenHash;
  if (typeof bodyHash === "string" && bodyHash.trim()) {
    return bodyHash.trim();
  }

  const cookies = parseCookies(req.headers?.cookie);
  let token = cookies[VOTER_COOKIE_NAME];
  if (!token && issueCookieIfMissing) {
    token = generateVoterToken();
    res.append(
      "Set-Cookie",
      `${VOTER_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000`
    );
  }
  return token ? hashToken(token) : null;
}

function resolveIpPrefixHash(req) {
  const forwarded = req.headers["x-forwarded-for"];
  const rawIp = typeof forwarded === "string" && forwarded.trim()
    ? forwarded.split(",")[0].trim()
    : (req.ip || req.socket?.remoteAddress || "");

  if (!rawIp) return null;
  const cleaned = rawIp.replace(/^::ffff:/i, "");
  let prefix = cleaned;
  if (cleaned.includes(".")) {
    const parts = cleaned.split(".");
    if (parts.length === 4) {
      prefix = `${parts[0]}.${parts[1]}.${parts[2]}.0/24`;
    }
  } else if (cleaned.includes(":")) {
    const segments = cleaned.split(":").slice(0, 3);
    prefix = `${segments.join(":")}::/48`;
  }

  return crypto.createHash("sha256").update(prefix, "utf8").digest("hex").slice(0, 24);
}

/**
 * Create Express router for public voting, vote groups, classroom simulation, and SSE streams.
 */
export function createVotesRouter({ db }) {
  const router = express.Router();

  router.get("/api/v1/votes/groups", (_req, res) => {
    res.json({ groups: listGroups(db) });
  });

  router.post("/api/v1/votes/groups", (req, res) => {
    const body = req.body || {};
    const group = createGroup(db, {
      title: body.title,
      slug: body.slug,
      priorN0Override: body.priorN0Override ?? body.prior_n0_override
    });
    res.status(201).json({ ok: true, group });
  });

  router.get("/api/v1/votes/groups/:slug", (req, res) => {
    const slug = String(req.params.slug || "").trim();
    const group = getGroupWithStats(db, slug);
    if (!group) {
      return res.status(404).json({ error: "Stemgroep niet gevonden." });
    }
    const voterHash = resolveVoterTokenHash(req, res, { issueCookieIfMissing: false });
    const voterStatus = getVoterStatus(db, slug, voterHash);
    return res.json({ ...group, voterStatus });
  });

  router.post("/api/v1/votes", (req, res) => {
    const body = req.body || {};
    const groupSlug = body.groupSlug || body.vote_group_slug || body.group || "algemeen";
    const vote = body.vote;
    const survivalScenario = body.survivalScenario ?? body.survival_scenario ?? null;
    const topThemeId = body.topThemeId ?? body.top_theme_id ?? null;
    const honeypot = body.honeypot ?? "";

    const voterTokenHash = resolveVoterTokenHash(req, res, { issueCookieIfMissing: true });
    const ipPrefixHash = resolveIpPrefixHash(req);

    const result = castVote(db, {
      groupSlug,
      vote,
      survivalScenario,
      topThemeId,
      voterTokenHash,
      ipPrefixHash,
      honeypot
    });

    res.status(result.edited ? 200 : 201).json(result);
  });

  router.post("/api/v1/votes/groups/:slug/simulate", (req, res) => {
    const slug = String(req.params.slug || "algemeen").trim();
    const rawCount = Number(req.body?.count);
    const count = Number.isFinite(rawCount) && rawCount > 0 ? rawCount : 18;
    const result = simulateClassroomBatch(db, slug, count);
    res.json(result);
  });

  router.get("/api/v1/stream/votes/:slug", (req, res) => {
    const slug = String(req.params.slug || "algemeen").trim() || "algemeen";
    const existing = db.prepare("SELECT slug FROM vote_groups WHERE slug = ?").get(slug);
    if (!existing) {
      return res.status(404).json({ error: "Stemgroep niet gevonden." });
    }

    subscribeGroupStream(slug, res);
    const initialState = computeLiveState(db, slug);
    res.write(`data: ${JSON.stringify(initialState)}\n\n`);
    return undefined;
  });

  return router;
}
