import { generateVoterToken, hashToken } from "../shared/risk-engine.js";
import { withBase } from "./base-path.js";

const VOTER_TOKEN_KEY = "pdoom_voter_token_v1";

/**
 * Retrieve or initialize a persistent non-PII client voter token in localStorage.
 */
export function getVoterToken() {
  try {
    let tok = localStorage.getItem(VOTER_TOKEN_KEY);
    if (!tok) {
      tok = generateVoterToken();
      localStorage.setItem(VOTER_TOKEN_KEY, tok);
    }
    return tok;
  } catch {
    return generateVoterToken();
  }
}

/**
 * Rotate the client voter token for live classroom demonstrations.
 */
export function rotateVoterToken() {
  const tok = generateVoterToken();
  try {
    localStorage.setItem(VOTER_TOKEN_KEY, tok);
  } catch {
    // Ignore storage errors in restricted contexts
  }
  return tok;
}

/**
 * Return the deterministic SHA-like hash of the current client voter token.
 */
export function getVoterHash() {
  return hashToken(getVoterToken());
}

async function apiFetch(url, options = {}) {
  const headers = {
    "Accept": "application/json",
    ...(options.headers || {})
  };

  if (options.includeVoterHash !== false) {
    headers["X-Pdoom-Voter-Hash"] = getVoterHash();
  }

  if (options.body !== undefined && !(options.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }

  const res = await fetch(withBase(url), {
    credentials: "same-origin",
    ...options,
    headers,
    body:
      options.body !== undefined && typeof options.body !== "string" && !(options.body instanceof FormData)
        ? JSON.stringify(options.body)
        : options.body
  });

  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { message: text };
    }
  }

  if (!res.ok) {
    const err = new Error((data && (data.error || data.message)) || `HTTP ${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }

  return data;
}

export function fetchDashboard(group = "algemeen") {
  return apiFetch(`/api/v1/dashboard?group=${encodeURIComponent(group)}`);
}

export function fetchEvents({ q = "", theme = "", driver = "", period = "all", tier = "", limit = 100 } = {}) {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (theme && theme !== "all") params.set("theme", theme);
  if (driver && driver !== "all") params.set("driver", driver);
  if (period && period !== "all") params.set("period", period);
  if (tier && tier !== "all") params.set("tier", tier);
  if (limit) params.set("limit", String(limit));
  return apiFetch(`/api/v1/events?${params.toString()}`);
}

export function fetchEventDetail(slug) {
  return apiFetch(`/api/v1/events/${encodeURIComponent(slug)}`);
}

export function fetchTimeline(range = "all") {
  return apiFetch(`/api/v1/timeline?range=${encodeURIComponent(range)}`);
}

export function fetchBenchmarks() {
  return apiFetch("/api/v1/benchmarks");
}

export function fetchVoteGroups() {
  return apiFetch("/api/v1/votes/groups");
}

export function fetchVoteGroup(slug) {
  return apiFetch(`/api/v1/votes/groups/${encodeURIComponent(slug)}`);
}

export function createVoteGroup({ title, slug = "", priorN0Override = null }) {
  return apiFetch("/api/v1/votes/groups", {
    method: "POST",
    body: {
      title,
      slug: slug || undefined,
      priorN0Override: priorN0Override ? Number(priorN0Override) : null
    }
  });
}

export function castPublicVote({ groupSlug = "algemeen", vote, survivalScenario = null, topThemeId = null, honeypot = "" }) {
  return apiFetch("/api/v1/votes", {
    method: "POST",
    body: {
      groupSlug,
      vote,
      survivalScenario,
      topThemeId: topThemeId || null,
      honeypot
    }
  });
}

export function simulateGroupVotes(slug, count = 12) {
  return apiFetch(`/api/v1/votes/groups/${encodeURIComponent(slug)}/simulate`, {
    method: "POST",
    body: { count }
  });
}

/**
 * Subscribe to live SSE vote updates for a given group slug.
 * Returns an unsubscribe cleanup function.
 */
export function subscribeVoteStream(slug, onUpdate, onError) {
  if (typeof EventSource === "undefined") {
    return () => {};
  }
  const source = new EventSource(withBase("/api/v1/stream/votes/" + encodeURIComponent(slug)));
  const handlePayload = (ev) => {
    try {
      const payload = JSON.parse(ev.data);
      onUpdate(payload);
    } catch {
      // Ignore malformed keepalive or non-JSON frames
    }
  };
  source.onmessage = handlePayload;
  source.addEventListener("vote_update", handlePayload);
  source.onerror = (err) => {
    if (typeof onError === "function") onError(err);
  };
  return () => {
    source.close();
  };
}

// ---------- Admin API ----------

export function fetchAdminSession() {
  return apiFetch("/api/v1/admin/session", { includeVoterHash: false });
}

export function loginAdmin(password) {
  return apiFetch("/api/v1/admin/login", {
    method: "POST",
    includeVoterHash: false,
    body: { password }
  });
}

export function logoutAdmin() {
  return apiFetch("/api/v1/admin/logout", {
    method: "POST",
    includeVoterHash: false
  });
}

export function fetchAdminOverview() {
  return apiFetch("/api/v1/admin/overview", { includeVoterHash: false });
}

export function runAdminPipeline(options = {}) {
  return apiFetch("/api/v1/admin/pipeline/run", {
    method: "POST",
    includeVoterHash: false,
    body: options
  });
}

export function createAdminMilestone(payload) {
  return apiFetch("/api/v1/admin/milestones", {
    method: "POST",
    includeVoterHash: false,
    body: payload
  });
}

export function updateAdminMilestone(id, payload) {
  return apiFetch(`/api/v1/admin/milestones/${encodeURIComponent(id)}`, {
    method: "PUT",
    includeVoterHash: false,
    body: payload
  });
}

export function deleteAdminMilestone(id) {
  return apiFetch(`/api/v1/admin/milestones/${encodeURIComponent(id)}`, {
    method: "DELETE",
    includeVoterHash: false
  });
}

export function overrideAdminEvent(id, payload) {
  return apiFetch(`/api/v1/admin/events/${encodeURIComponent(id)}/override`, {
    method: "PATCH",
    includeVoterHash: false,
    body: payload
  });
}

export function createAdminGroup(payload) {
  return apiFetch("/api/v1/admin/groups", {
    method: "POST",
    includeVoterHash: false,
    body: payload
  });
}

export function deleteAdminGroup(idOrSlug) {
  return apiFetch(`/api/v1/admin/groups/${encodeURIComponent(idOrSlug)}`, {
    method: "DELETE",
    includeVoterHash: false
  });
}
