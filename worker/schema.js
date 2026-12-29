export const CARD_IDS = ["coach-fork", "opponent-pick", "first-dragon", "gold-14m", "bo5-depth", "integrity"];
export const CARDS_KEY = "verified_cards.json";
export const COOKIE = "wg_judge";
export const USERNAME = "judges";
export const INVALID = Symbol("invalid");

const MAX_TEXT = 4000;

export const str = (v) => (typeof v === "string" && v.length <= MAX_TEXT ? v : INVALID);
export const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : INVALID);
export const int = (v) => (Number.isInteger(v) ? v : INVALID);
export const bool = (v) => (typeof v === "boolean" ? v : INVALID);
export const numOrBool = (v) => (typeof v === "boolean" ? v : num(v));
export const hash = (v) => (typeof v === "string" && /^[0-9a-f]{16}$/.test(v) ? v : INVALID);
export const oneOf = (...allowed) => (v) => (allowed.includes(v) ? v : INVALID);

export const arr = (item, length) => (v) => {
  if (!Array.isArray(v) || (length !== undefined && v.length !== length) || v.length > 200) return INVALID;
  const out = v.map(item);
  return out.includes(INVALID) ? INVALID : out;
};

export const obj = (fields) => (v) => {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return INVALID;
  const out = {};
  for (const [key, spec] of Object.entries(fields)) {
    if (!Object.hasOwn(v, key)) return INVALID;
    const value = spec(v[key]);
    if (value === INVALID) return INVALID;
    out[key] = value;
  }
  return out;
};

export const rec = (item) => (v) => {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return INVALID;
  const entries = Object.entries(v);
  if (entries.length > 60 || entries.some(([k]) => !/^[a-z0-9_]{1,60}$/.test(k))) return INVALID;
  const out = {};
  for (const [k, value] of entries) {
    out[k] = item(value);
    if (out[k] === INVALID) return INVALID;
  }
  return out;
};

const policySlice = obj({
  pick_steps: int,
  series: int,
  top5: obj({ model: num, opponent_patch: num, league_patch: num }),
  better_baseline: oneOf("opponent_patch", "league_patch"),
  lift: num,
  ci95: arr(num, 2),
  draws: int,
  seed: int,
});

const macroSlice = obj({
  games: int,
  series: int,
  brier_baseline: num,
  brier_model: num,
  delta: num,
  ci95: arr(num, 2),
  class_share: obj({ blue: num, red: num, neither: num }),
});

export const scorecard = obj({
  provenance: oneOf("real_pack", "synthetic"),
  verdict: oneOf("GO", "NO-GO"),
  failed_gates: arr(str),
  freeze_hash: hash,
  selection_hash: hash,
  split: obj({
    cutoff: str,
    train_season: int,
    series: obj({ train: int, dev: int, holdout: int, promotion: int }),
    holdout: str,
    promotion: str,
    promotion_name: str,
  }),
  ingest: obj({
    series_attempted: int,
    candidate_finished_games: int,
    canonical_drafts: int,
    canonical_draft_rate: num,
    dragon_label_rate: num,
    draft_rejections: rec(int),
    label_resolution: rec(int),
    roster_verified_drafts: int,
    accepted_illegal: int,
    wall_seconds: int,
    peak_rss_gib: num,
    disk_gib: num,
    workers: int,
  }),
  gates: arr(obj({ id: str, label: str, value: numOrBool, threshold: numOrBool, pass: bool })),
  first_selection_unknown: int,
  policy: obj({ holdout: policySlice, promotion: policySlice }),
  macro: obj({ holdout: macroSlice, promotion: macroSlice }),
  gold_14m: obj({ eligible: int, fresh: int, fresh_same_clock_rate: num, threshold: num, field: str, status: str }),
  bo5_depth: obj({ reaching: arr(int, 5), ending: arr(int, 5), bar_g4: int, bar_g5: int }),
  fixtures: obj({ total: int, passed: int, cases: arr(str) }),
  release_floor: obj({ min_games: int, min_series: int, min_opponents: int, max_series_share: num, min_each_outcome: int, n_bucket: int, rate_band_pp: int }),
  coach_fork: obj({ status: str, mutually_exclusive: bool, arms: rec(rec(bool)) }),
});

const pair = obj({ label: str, value: str });

export const card = obj({ id: str, kicker: str, title: str, headline: pair, figures: arr(pair), limits: arr(str) });

export function payload(ids) {
  const shape = obj({ schema: oneOf(2), provenance: oneOf("real_pack", "synthetic"), cohort: str, freeze_hash: hash, scorecard, cards: arr(card, ids.length) });
  return (v) => {
    const out = shape(v);
    if (out === INVALID) return INVALID;
    if (out.cards.some((c, i) => c.id !== ids[i]) || out.scorecard.provenance !== out.provenance || out.scorecard.freeze_hash !== out.freeze_hash) return INVALID;
    return out;
  };
}
