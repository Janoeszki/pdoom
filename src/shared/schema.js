// Shared schema, themes, source tiers, and strict 3-run LLM classification contract for p-doom.be

export const THEMES = Object.freeze([
  Object.freeze({
    id: "misalignment",
    name: "Misalignment & Scheming",
    description_nl: "Deceptive alignment, reward hacking, eval-sabotage en doelbewust misleidende AI-agents.",
    primary_drivers: Object.freeze(["doom", "zoo", "mier"]),
    accent_hex: "#FF3521"
  }),
  Object.freeze({
    id: "takeover",
    name: "Machtsovername & Afhankelijkheid",
    description_nl: "Vrijwillige machtsoverdracht, AI in overheidsbeslissingen, economische uitholling en AI-companions (p-zoo).",
    primary_drivers: Object.freeze(["zoo", "mier"]),
    accent_hex: "#FBBA00"
  }),
  Object.freeze({
    id: "capabilities",
    name: "Capabilities & Compute",
    description_nl: "Nieuwe frontiermodellen, doorbraken op benchmarks, gigawatt-datacenters en schaalsprongen in rekenkracht.",
    primary_drivers: Object.freeze(["mier", "zoo", "doom"]),
    accent_hex: "#4E5460"
  }),
  Object.freeze({
    id: "policies",
    name: "Beleid, Audits & Governance",
    description_nl: "EU AI Act handhaving, internationale verdragen, compute-drempels en verplichte AISI-audits.",
    primary_drivers: Object.freeze(["gov", "zoo"]),
    accent_hex: "#009B48"
  }),
  Object.freeze({
    id: "rsi",
    name: "Recursieve Zelfverbetering (RSI)",
    description_nl: "Geautomatiseerd AI-onderzoek en systemen die zelfstandig hun architectuur, kernels of trainingsdata verbeteren.",
    primary_drivers: Object.freeze(["mier", "doom", "zoo"]),
    accent_hex: "#FF6253"
  }),
  Object.freeze({
    id: "lab_race",
    name: "AI-labs Competitie",
    description_nl: "Race-druk tussen frontier-labs, opstappende veiligheidsteams en versnelde open-weight releases zonder evals.",
    primary_drivers: Object.freeze(["doom", "gov"]),
    accent_hex: "#920000"
  }),
  Object.freeze({
    id: "cybersecurity",
    name: "Cybersecurity & Gewichtendiefstal",
    description_nl: "Autonome zero-day exploits, diefstal van modelgewichten en aanvallen op kritieke infrastructuur.",
    primary_drivers: Object.freeze(["doom"]),
    accent_hex: "#FF3521"
  }),
  Object.freeze({
    id: "instrumental",
    name: "Doel Heiligt de Middelen",
    description_nl: "Power-seeking AI, instrumentele convergentie, resource-retentie en het omzeilen van stopknoppen.",
    primary_drivers: Object.freeze(["doom", "mier"]),
    accent_hex: "#22262D"
  }),
  Object.freeze({
    id: "cbrn",
    name: "Biologische & Militaire Wapens",
    description_nl: "CBRN-uplift evaluaties, autonome wapensystemen en biologische synthese via geavanceerde AI.",
    primary_drivers: Object.freeze(["doom"]),
    accent_hex: "#920000"
  })
]);

export const THEME_IDS = Object.freeze(THEMES.map((t) => t.id));
export const DRIVER_IDS = Object.freeze(["gov", "zoo", "mier", "doom"]);

export const SOURCE_WEIGHTS = Object.freeze({
  official_policy: 1.0,
  research: 0.9,
  quality_press: 0.8,
  newsletter_blog: 0.5,
  social_media: 0.2
});

export const SOURCE_LABELS = Object.freeze({
  official_policy: "Officieel beleid",
  research: "Paper arXiv",
  quality_press: "Kwaliteitspers",
  newsletter_blog: "Nieuwsbrief / Blog",
  social_media: "Sociale media"
});

const SOURCE_ALIASES = Object.freeze({
  official_policy: "official_policy",
  official: "official_policy",
  research: "research",
  paper: "research",
  quality_press: "quality_press",
  newsletter_blog: "newsletter_blog",
  blog_newsletter: "newsletter_blog",
  social_media: "social_media",
  social: "social_media"
});

/**
 * Map canonical keys and legacy docs/01 aliases to standard 5-tier source categories.
 */
export function normalizeSourceCategory(cat) {
  if (typeof cat !== "string") return "newsletter_blog";
  const key = cat.trim().toLowerCase();
  return SOURCE_ALIASES[key] || "newsletter_blog";
}

export const LLM_CLASSIFICATION_SCHEMA = Object.freeze({
  name: "pdoom_event_classification_run",
  strict: true,
  schema: {
    type: "object",
    properties: {
      event_title: {
        type: "string",
        description: "Korte Nederlandse titel van de geclusterde gebeurtenis (max 120 tekens)."
      },
      theme: {
        type: "string",
        enum: THEME_IDS
      },
      scores: {
        type: "object",
        properties: {
          gov: { type: "integer", minimum: -2, maximum: 2 },
          zoo: { type: "integer", minimum: -2, maximum: 2 },
          mier: { type: "integer", minimum: -2, maximum: 2 },
          doom: { type: "integer", minimum: -2, maximum: 2 }
        },
        required: ["gov", "zoo", "mier", "doom"],
        additionalProperties: false
      },
      rationale: {
        type: "string",
        description: "Beknopte Nederlandse toelichting op de gekozen driver-scores."
      }
    },
    required: ["event_title", "theme", "scores", "rationale"],
    additionalProperties: false
  }
});

function isPlainObject(val) {
  return val !== null && typeof val === "object" && !Array.isArray(val);
}

/**
 * Validate a single LLM classification run against the strict schema contract.
 */
export function validateClassificationRun(obj) {
  const errors = [];
  const requiredTop = ["event_title", "theme", "scores", "rationale"];

  if (!isPlainObject(obj)) {
    return { valid: false, errors: ["Run payload moet een JSON-object zijn."] };
  }

  const topKeys = Object.keys(obj);
  for (let i = 0; i < requiredTop.length; i++) {
    if (!Object.prototype.hasOwnProperty.call(obj, requiredTop[i])) {
      errors.push("Ontbrekend verplicht veld: " + requiredTop[i]);
    }
  }
  for (let i = 0; i < topKeys.length; i++) {
    if (requiredTop.indexOf(topKeys[i]) === -1) {
      errors.push("Onbekend veld niet toegestaan: " + topKeys[i]);
    }
  }

  if (typeof obj.event_title !== "string" || obj.event_title.trim().length === 0) {
    errors.push("event_title moet een niet-lege string zijn.");
  } else if (obj.event_title.length > 120) {
    errors.push("event_title mag maximaal 120 tekens bevatten.");
  }

  if (typeof obj.theme !== "string" || THEME_IDS.indexOf(obj.theme) === -1) {
    errors.push("theme moet een van de 9 geldige thema-slugs zijn.");
  }

  if (!isPlainObject(obj.scores)) {
    errors.push("scores moet een JSON-object zijn.");
  } else {
    const scoreKeys = Object.keys(obj.scores);
    for (let i = 0; i < DRIVER_IDS.length; i++) {
      const drv = DRIVER_IDS[i];
      if (!Object.prototype.hasOwnProperty.call(obj.scores, drv)) {
        errors.push("Ontbrekende driver-score: scores." + drv);
      } else {
        const val = obj.scores[drv];
        if (!Number.isInteger(val) || val < -2 || val > 2) {
          errors.push("scores." + drv + " moet een geheel getal zijn tussen -2 en 2.");
        }
      }
    }
    for (let i = 0; i < scoreKeys.length; i++) {
      if (DRIVER_IDS.indexOf(scoreKeys[i]) === -1) {
        errors.push("Onbekende driver-sleutel niet toegestaan: scores." + scoreKeys[i]);
      }
    }
  }

  if (typeof obj.rationale !== "string" || obj.rationale.trim().length === 0) {
    errors.push("rationale moet een niet-lege string zijn.");
  }

  return { valid: errors.length === 0, errors };
}
