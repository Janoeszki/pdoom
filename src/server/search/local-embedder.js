// Hybrid semantic + lexical local embedder with optional Gemini / OpenAI remote upgrade

const LOCAL_DIM = 256;
const REMOTE_TIMEOUT_MS = 4000;

// Bilingual AI-risk synonym expansion groups (Dutch <-> English + domain aliases)
const SYNONYM_MAP = new Map([
  ["zelfverbetering", ["rsi", "recursive", "self", "improvement", "kernel", "onderzoeksassistent", "onderzoekslus"]],
  ["recursief", ["rsi", "recursive", "self", "improvement", "zelfverbetering"]],
  ["recursieve", ["rsi", "recursive", "self", "improvement", "zelfverbetering"]],
  ["rsi", ["zelfverbetering", "recursive", "self", "improvement", "kernel", "onderzoekslus"]],
  ["gouden", ["zoo", "disempowerment", "companion", "takeover", "kooi", "afhankelijkheid"]],
  ["kooi", ["zoo", "disempowerment", "companion", "takeover", "gouden", "afhankelijkheid"]],
  ["gouden kooi", ["zoo", "disempowerment", "companion", "takeover", "comfortabele", "afhankelijkheid"]],
  ["p(zoo)", ["zoo", "gouden", "kooi", "disempowerment", "companion", "takeover", "afhankelijkheid"]],
  ["p-zoo", ["zoo", "gouden", "kooi", "disempowerment", "companion", "takeover", "afhankelijkheid"]],
  ["afhankelijkheid", ["zoo", "gouden", "kooi", "companion", "disempowerment", "machtsoverdracht"]],
  ["machtsovername", ["takeover", "zoo", "disempowerment", "afhankelijkheid", "beslissingsmacht"]],
  ["mierenhoop", ["indifference", "autonomous", "mier", "ecosystem", "autonome"]],
  ["uitsterving", ["doom", "extinction", "cbrn", "catastrofe", "crash"]],
  ["catastrofe", ["doom", "extinction", "uitsterving", "crash"]],
  ["beleid", ["policies", "governance", "eu", "ai", "act", "audit", "richtlijn", "toezicht", "wetgeving"]],
  ["audits", ["policies", "governance", "eu", "ai", "act", "audit", "toezicht"]],
  ["audit", ["policies", "governance", "eu", "ai", "act", "audits", "toezicht"]],
  ["toezicht", ["policies", "governance", "audit", "beleid", "handhaving"]],
  ["rekenkracht", ["capabilities", "compute", "cluster", "gigawatt", "datacentrum", "datacenter", "flop"]],
  ["datacentrum", ["capabilities", "compute", "cluster", "gigawatt", "rekenkracht", "datacenter"]],
  ["datacenter", ["capabilities", "compute", "cluster", "gigawatt", "rekenkracht", "datacentrum"]],
  ["scheming", ["misalignment", "deceptive", "sandbagging", "misleiding", "eval"]],
  ["sandbagging", ["misalignment", "deceptive", "scheming", "eval", "aisi", "onderprestatie"]],
  ["misleiding", ["misalignment", "deceptive", "scheming", "sandbagging"]],
  ["misleidend", ["misalignment", "deceptive", "scheming", "sandbagging"]],
  ["cyberaanval", ["cybersecurity", "zero", "day", "exploit", "model", "weights", "kwetsbaarheid"]],
  ["kwetsbaarheid", ["cybersecurity", "zero", "day", "exploit", "patch"]],
  ["gewichtendiefstal", ["cybersecurity", "model", "weights", "diefstal"]],
  ["biowapen", ["cbrn", "bio", "biosecurity", "biologisch", "synthese", "uplift", "pathogeen"]],
  ["biologisch", ["cbrn", "biosecurity", "synthese", "uplift", "bioveiligheid"]],
  ["stopknop", ["instrumental", "shutdown", "power", "seeking", "resource", "retentie"]],
  ["instrumenteel", ["instrumental", "power", "seeking", "resource", "retentie", "stopknop"]],
  ["wapenwedloop", ["lab", "race", "competitie", "open", "weight", "red", "teaming"]],
  // English -> Dutch / canonical back-links
  ["recursive", ["rsi", "zelfverbetering", "kernel", "onderzoeksassistent"]],
  ["disempowerment", ["zoo", "gouden", "kooi", "afhankelijkheid", "takeover", "machtsovername"]],
  ["companion", ["zoo", "gouden", "kooi", "afhankelijkheid", "takeover"]],
  ["indifference", ["mierenhoop", "mier", "autonomous", "autonome"]],
  ["extinction", ["uitsterving", "doom", "cbrn"]],
  ["governance", ["beleid", "policies", "audit", "toezicht", "handhaving"]],
  ["compute", ["rekenkracht", "capabilities", "cluster", "datacentrum"]],
  ["deceptive", ["scheming", "misalignment", "sandbagging", "misleiding"]],
  ["alignment", ["misalignment", "scheming", "sandbagging", "veiligheid"]]
]);

function normalizeText(raw) {
  return String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function hashFnv1a(str, seed = 2166136261) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function addHashedFeature(vec, feature, weight) {
  const h1 = hashFnv1a(feature, 2166136261);
  const h2 = hashFnv1a(feature, 0x9e3779b9);
  const idx = h1 % LOCAL_DIM;
  const sign = (h2 & 1) === 0 ? 1 : -1;
  vec[idx] += sign * weight;
}

export function l2Normalize(vec) {
  let normSq = 0;
  for (let i = 0; i < vec.length; i++) {
    normSq += vec[i] * vec[i];
  }
  if (normSq <= 0) return Array.from(vec);
  const inv = 1 / Math.sqrt(normSq);
  const out = new Array(vec.length);
  for (let i = 0; i < vec.length; i++) {
    out[i] = Math.round(vec[i] * inv * 1e6) / 1e6;
  }
  return out;
}

/**
 * Compute deterministic 256-dim L2-normalized local embedding using character trigrams,
 * NL/EN word tokens, and bilingual AI-risk synonym expansion.
 */
export function computeLocalEmbedding(text) {
  const norm = normalizeText(text);
  const vec = new Float64Array(LOCAL_DIM);
  if (!norm) return new Array(LOCAL_DIM).fill(0);

  const tokens = norm.split(/\s+/).filter((t) => t.length >= 2);
  const expanded = [];

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    addHashedFeature(vec, `w:${tok}`, 2.2);

    // Word bigrams
    if (i + 1 < tokens.length) {
      const bi = `${tok} ${tokens[i + 1]}`;
      addHashedFeature(vec, `b:${bi}`, 1.4);
      const biSyns = SYNONYM_MAP.get(bi);
      if (biSyns) {
        for (const s of biSyns) expanded.push(s);
      }
    }

    // Single-token synonym expansion
    const syns = SYNONYM_MAP.get(tok);
    if (syns) {
      for (const s of syns) expanded.push(s);
    }

    // Character trigrams over padded token
    const padded = `#${tok}#`;
    for (let j = 0; j <= padded.length - 3; j++) {
      addHashedFeature(vec, `c:${padded.slice(j, j + 3)}`, 0.45);
    }
  }

  for (const syn of expanded) {
    addHashedFeature(vec, `w:${syn}`, 1.5);
    const paddedSyn = `#${syn}#`;
    for (let j = 0; j <= paddedSyn.length - 3; j++) {
      addHashedFeature(vec, `c:${paddedSyn.slice(j, j + 3)}`, 0.25);
    }
  }

  return l2Normalize(vec);
}

async function fetchJsonWithTimeout(url, init, fetchImpl) {
  const fetchFn = fetchImpl || globalThis.fetch;
  if (typeof fetchFn !== "function") {
    throw new Error("fetch() niet beschikbaar");
  }
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), REMOTE_TIMEOUT_MS) : null;
  try {
    const res = await fetchFn(url, {
      ...init,
      signal: controller ? controller.signal : undefined
    });
    if (!res || !res.ok) {
      throw new Error(`HTTP ${res ? res.status : "network"}`);
    }
    return await res.json();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Compute an embedding via Gemini text-embedding-004 or OpenAI text-embedding-3-small
 * when configured, falling back cleanly to the deterministic 256-dim local embedder.
 */
export async function computeEmbedding(text, config = {}) {
  const input = String(text || "").trim();
  if (!input) return new Array(LOCAL_DIM).fill(0);

  const allowRemote = config.allowRemoteEmbeddings !== false;
  const geminiKey = typeof config.geminiApiKey === "string" ? config.geminiApiKey.trim() : "";
  const openaiKey = typeof config.openaiApiKey === "string" ? config.openaiApiKey.trim() : "";

  if (allowRemote && geminiKey) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:embedContent?key=${encodeURIComponent(geminiKey)}`;
      const data = await fetchJsonWithTimeout(
        url,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: "models/text-embedding-004",
            content: { parts: [{ text: input.slice(0, 8000) }] }
          })
        },
        config.fetchImpl
      );
      const values = data?.embedding?.values;
      if (Array.isArray(values) && values.length > 0) {
        return l2Normalize(values);
      }
    } catch {
      // Fall back cleanly to next provider or local embedder
    }
  }

  if (allowRemote && openaiKey) {
    try {
      const data = await fetchJsonWithTimeout(
        "https://api.openai.com/v1/embeddings",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${openaiKey}`
          },
          body: JSON.stringify({
            model: "text-embedding-3-small",
            input: input.slice(0, 8000)
          })
        },
        config.fetchImpl
      );
      const values = data?.data?.[0]?.embedding;
      if (Array.isArray(values) && values.length > 0) {
        return l2Normalize(values);
      }
    } catch {
      // Fall back cleanly to local embedder
    }
  }

  return computeLocalEmbedding(input);
}

/**
 * Compute cosine similarity between two numeric embedding vectors.
 */
export function cosineSimilarity(vecA, vecB) {
  if (!Array.isArray(vecA) || !Array.isArray(vecB) || vecA.length === 0 || vecA.length !== vecB.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    const a = Number(vecA[i]) || 0;
    const b = Number(vecB[i]) || 0;
    dot += a * b;
    normA += a * a;
    normB += b * b;
  }
  if (normA <= 0 || normB <= 0) return 0;
  const sim = dot / (Math.sqrt(normA) * Math.sqrt(normB));
  return Math.max(-1, Math.min(1, sim));
}
