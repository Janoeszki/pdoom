import test from "node:test";
import assert from "node:assert/strict";
import {
  MODEL,
  betaCDF,
  betaInterval90,
  betaQuantile,
  computeBayes,
  computeCox,
  computeCurrentDriversFromEvents,
  getGovernanceLevel,
  hashToken
} from "../src/shared/risk-engine.js";

function createPrng(seed = 20261212) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

test("computeCox baseline z=(0,0,0,0) returns exact 35/22/18/25%, T50=6.60j, and orange governance", () => {
  const res = computeCox({ gov: 0, zoo: 0, mier: 0, doom: 0 });

  assert.ok(Math.abs(res.probs.regie - 0.35) < 1e-12);
  assert.ok(Math.abs(res.probs.zoo - 0.22) < 1e-12);
  assert.ok(Math.abs(res.probs.mier - 0.18) < 1e-12);
  assert.ok(Math.abs(res.probs.doom - 0.25) < 1e-12);

  assert.ok(Math.abs(res.t50 - 6.60) <= 0.01, `expected T50 ~ 6.60, got ${res.t50}`);
  assert.equal(res.govLevel.code, "orange");
  assert.equal(res.govLevel.shortLabel, "ORANJE");
});

test("computeCox preserves Kolmogorov sum === 1.0 across 1,000 random vectors in [-3.5, +3.5]^4", () => {
  const rand = createPrng(424242);
  for (let i = 0; i < 1000; i++) {
    const z = {
      gov: rand() * 7 - 3.5,
      zoo: rand() * 7 - 3.5,
      mier: rand() * 7 - 3.5,
      doom: rand() * 7 - 3.5
    };
    const res = computeCox(z);
    const sum = res.probs.regie + res.probs.zoo + res.probs.mier + res.probs.doom;
    assert.ok(Math.abs(sum - 1.0) <= 1e-9, `Kolmogorov sum failed at i=${i}: ${sum}`);
    for (const key of ["regie", "zoo", "mier", "doom"]) {
      assert.ok(res.probs[key] >= 0 && res.probs[key] <= 1, `Probability out of range for ${key}`);
    }
    assert.ok(res.t05 > 0 && res.t05 < res.t50 && res.t50 < res.t95);
  }
});

test("betaInterval90 and computeBayes satisfy prior identity, JA-vote shift, and Kolmogorov sum", () => {
  assert.equal(betaCDF(0, 5, 10), 0);
  assert.equal(betaCDF(1, 5, 10), 1);

  const [q05, q95] = betaInterval90(12.5, 37.5);
  assert.ok(q05 > 0 && q05 < 0.25 && q95 > 0.25 && q95 < 1);
  assert.ok(Math.abs(betaCDF(q05, 12.5, 37.5) - 0.05) < 1e-5);
  assert.ok(Math.abs(betaCDF(q95, 12.5, 37.5) - 0.95) < 1e-5);
  assert.ok(Math.abs(betaQuantile(0.5, 10, 10) - 0.5) < 1e-5);

  const cox = computeCox({ gov: 0.2, zoo: 0.5, mier: 0.1, doom: 0.4 });

  // n_ja = n_nee = 0 => posterior equals cox.probs
  const zeroVotes = computeBayes(cox, { ja: 0, nee: 0, m_regie: 0, m_zoo: 0, m_mier: 0 });
  assert.equal(zeroVotes.n0, MODEL.priorN0);
  assert.ok(Math.abs(zeroVotes.probs.regie - cox.probs.regie) < 1e-12);
  assert.ok(Math.abs(zeroVotes.probs.zoo - cox.probs.zoo) < 1e-12);
  assert.ok(Math.abs(zeroVotes.probs.mier - cox.probs.mier) < 1e-12);
  assert.ok(Math.abs(zeroVotes.probs.doom - cox.probs.doom) < 1e-12);
  assert.ok(Math.abs(zeroVotes.kolmogorovSum - 1.0) <= 1e-9);

  // Adding JA votes raises p(doom), lowers T50, and preserves Kolmogorov sum === 1.0
  const withJa = computeBayes(cox, { ja: 40, nee: 5, m_regie: 2, m_zoo: 2, m_mier: 1 });
  assert.ok(withJa.probs.doom > cox.probs.doom);
  assert.ok(withJa.t50 < cox.t50);
  assert.ok(Math.abs(withJa.kolmogorovSum - 1.0) <= 1e-9);
  assert.ok(withJa.intervals.doom[0] < withJa.probs.doom && withJa.probs.doom < withJa.intervals.doom[1]);

  // Adding strong NEE votes with zoo nuance raises conditional zoo share among survival scenarios
  const withNeeZoo = computeBayes(cox, { ja: 0, nee: 60, m_regie: 5, m_zoo: 50, m_mier: 5 });
  assert.ok(withNeeZoo.probs.doom < cox.probs.doom);
  assert.ok(withNeeZoo.probs.zoo > cox.probs.zoo);
  assert.ok(Math.abs(withNeeZoo.kolmogorovSum - 1.0) <= 1e-9);
});

test("getGovernanceLevel resolves green, orange, and red thresholds accurately", () => {
  assert.equal(getGovernanceLevel(0.05, 0.08, 9.0).code, "green");
  assert.equal(getGovernanceLevel(0.12, 0.08, 7.0).code, "orange");
  assert.equal(getGovernanceLevel(0.05, 0.14, 7.0).code, "orange");
  assert.equal(getGovernanceLevel(0.22, 0.10, 6.0).code, "red");
  assert.equal(getGovernanceLevel(0.08, 0.08, 4.9).code, "red");
});

test("computeCurrentDriversFromEvents applies Layer 1 milestones and 90-day / 30d half-life decay", () => {
  const refIso = "2026-12-12T00:00:00Z";
  const base = { gov: 0, zoo: 0, mier: 0, doom: 0 };

  const milestones = [
    { occurred_on: "2026-06-01", is_active: 1, d_gov: 0.3, d_zoo: -0.1, d_mier: 0, d_doom: 0.1 },
    { occurred_on: "2026-07-01", is_active: 0, d_gov: 0.9, d_zoo: 0.9, d_mier: 0.9, d_doom: 0.9 }, // inactive ignored
    { occurred_on: "2027-02-01", is_active: 1, d_gov: 1.0, d_zoo: 1.0, d_mier: 1.0, d_doom: 1.0 }  // future ignored
  ];

  const events = [
    // Exact 30 days before refIso -> decay = 0.5; weight = 1.0, confidence = 1.0, doom = 3.0 -> delta/1.5 = 1.0
    {
      id: "ev_30d",
      published_at: "2026-11-12T00:00:00Z",
      confidence: 1.0,
      max_source_weight: 1.0,
      scores: { gov: 0, zoo: 0, mier: 0, doom: 3 }
    },
    // 95 days old (non-live) -> outside 90-day window, ignored
    {
      id: "ev_95d",
      published_at: "2026-09-08T00:00:00Z",
      confidence: 1.0,
      max_source_weight: 1.0,
      scores: { gov: 2, zoo: 2, mier: 2, doom: 2 }
    },
    // Seed event skipped unless updatedFromSeed === true
    {
      id: "seed_ignored",
      published_at: "2026-12-10T00:00:00Z",
      confidence: 1.0,
      max_source_weight: 1.0,
      scores: { gov: 2, zoo: 2, mier: 2, doom: 2 }
    }
  ];

  const drivers = computeCurrentDriversFromEvents(
    events,
    base,
    refIso,
    new Set(["seed_ignored"]),
    milestones
  );

  // gov = 0.30, zoo = -0.10, mier = 0, doom = 0.10 + (3 * 1 * 1 * 0.5) / 1.5 = 1.10
  assert.equal(drivers.gov, 0.3);
  assert.equal(drivers.zoo, -0.1);
  assert.equal(drivers.mier, 0);
  assert.equal(drivers.doom, 1.1);

  // Clamping check to [-3.5, +3.5]
  const extreme = computeCurrentDriversFromEvents(
    [{ id: "ext", published_at: refIso, confidence: 1, max_source_weight: 1, scores: { gov: -10, zoo: 10, mier: 0, doom: 10 } }],
    { gov: -2, zoo: 2, mier: 0, doom: 2 },
    refIso,
    [],
    []
  );
  assert.equal(extreme.gov, -3.5);
  assert.equal(extreme.zoo, 3.5);
  assert.equal(extreme.doom, 3.5);
});

test("hashToken produces deterministic non-PII vt_ tokens", () => {
  const a = hashToken("syntrapxl-voter-1");
  const b = hashToken("syntrapxl-voter-1");
  const c = hashToken("syntrapxl-voter-2");
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.match(a, /^vt_[0-9a-f]{16}$/);
});
