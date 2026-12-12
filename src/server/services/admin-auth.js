import crypto from "node:crypto";

export const ADMIN_COOKIE_NAME = "pdoom_admin_session";
export const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000;

function sha256Buffer(value) {
  return crypto.createHash("sha256").update(String(value), "utf8").digest();
}

function signPayload(payloadB64, secret) {
  return crypto
    .createHmac("sha256", String(secret || ""))
    .update(payloadB64)
    .digest("base64url");
}

/**
 * Parse an HTTP Cookie header string into a plain key-value map.
 */
export function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader || typeof cookieHeader !== "string") return out;

  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const eqIdx = part.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const rawVal = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  }
  return out;
}

/**
 * Constant-time password verification using SHA-256 digests and crypto.timingSafeEqual.
 */
export function verifyAdminPassword(input, expectedPassword) {
  if (typeof input !== "string" || typeof expectedPassword !== "string") {
    return false;
  }
  if (!expectedPassword || !input) {
    return false;
  }
  const inputDigest = sha256Buffer(input);
  const expectedDigest = sha256Buffer(expectedPassword);
  return crypto.timingSafeEqual(inputDigest, expectedDigest);
}

/**
 * Create a 12-hour HMAC-SHA256 signed admin session token.
 */
export function createAdminSessionToken(config, nowMs = Date.now()) {
  const payload = {
    role: "admin",
    iat: nowMs,
    exp: nowMs + ADMIN_SESSION_TTL_MS
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sigB64 = signPayload(payloadB64, config.sessionSecret);
  return `${payloadB64}.${sigB64}`;
}

/**
 * Verify an HMAC-SHA256 signed admin session token and return its payload if valid and unexpired.
 */
export function verifyAdminSessionToken(token, config, nowMs = Date.now()) {
  if (!token || typeof token !== "string") return null;
  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0) return null;

  const payloadB64 = token.slice(0, dotIdx);
  const sigB64 = token.slice(dotIdx + 1);
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = signPayload(payloadB64, config.sessionSecret);
  const sigBuf = Buffer.from(sigB64, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
    if (!payload || payload.role !== "admin" || typeof payload.exp !== "number") {
      return null;
    }
    if (payload.exp <= nowMs) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

/**
 * Read and verify the admin session cookie from an incoming Express request.
 */
export function readAdminSession(req, config) {
  const cookies = parseCookies(req.headers?.cookie);
  const token = cookies[ADMIN_COOKIE_NAME];
  return verifyAdminSessionToken(token, config);
}

/**
 * Attach an HttpOnly SameSite=Lax admin session cookie to the response.
 */
export function setAdminSessionCookie(res, token) {
  const maxAgeSec = Math.floor(ADMIN_SESSION_TTL_MS / 1000);
  res.append(
    "Set-Cookie",
    `${ADMIN_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}`
  );
}

/**
 * Clear the admin session cookie on logout.
 */
export function clearAdminSessionCookie(res) {
  res.append(
    "Set-Cookie",
    `${ADMIN_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`
  );
}

/**
 * Express middleware enforcing a valid signed admin session cookie.
 */
export function requireAdmin(config) {
  return function adminMiddleware(req, res, next) {
    const session = readAdminSession(req, config);
    if (!session) {
      return res.status(401).json({ error: "Beheerderstoegang vereist." });
    }
    req.admin = session;
    return next();
  };
}
