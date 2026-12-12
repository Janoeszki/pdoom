const rawBase = (typeof import.meta !== "undefined" && import.meta.env && import.meta.env.BASE_URL) || "/";
export const BASE_PATH = rawBase === "/" ? "" : rawBase.replace(/\/+$/, "");

/**
 * Prefix an internal logical route or API path with the configured Vite base path.
 */
export function withBase(path = "/") {
  const clean = path.startsWith("/") ? path : `/${path}`;
  if (BASE_PATH && (clean === BASE_PATH || clean.startsWith(`${BASE_PATH}/`))) {
    return clean;
  }
  return `${BASE_PATH}${clean}` || "/";
}

/**
 * Strip the configured base path from a browser pathname to recover the logical SPA route.
 */
export function stripBase(pathname = "/") {
  const raw = pathname || "/";
  if (BASE_PATH && (raw === BASE_PATH || raw.startsWith(`${BASE_PATH}/`))) {
    return raw.slice(BASE_PATH.length) || "/";
  }
  return raw;
}

/**
 * Build a full absolute URL including the configured subpath.
 */
export function fullUrl(path = "/") {
  const origin = typeof window !== "undefined" ? window.location.origin : "https://p-doom.be";
  return `${origin}${withBase(path)}`;
}
