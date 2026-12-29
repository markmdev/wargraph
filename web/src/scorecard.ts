import { MARK } from "./svg.ts";

export interface Gate {
  id: string;
  label: string;
  value: number | boolean;
  threshold: number | boolean;
  pass: boolean;
}

interface PolicySlice {
  pick_steps: number;
  series: number;
  top5: { model: number; opponent_patch: number; league_patch: number };
  better_baseline: string;
  lift: number;
  ci95: number[];
  draws: number;
  seed: number;
}

interface MacroSlice {
  games: number;
  series: number;
  brier_baseline: number;
  brier_model: number;
  delta: number;
  ci95: number[];
  class_share: { blue: number; red: number; neither: number };
}

export interface Scorecard {
  provenance: "synthetic" | "real_pack";
  verdict: "GO" | "NO-GO";
  failed_gates: string[];
  freeze_hash: string;
  selection_hash: string;
  split: {
    cutoff: string;
    train_season: number;
    series: { train: number; dev: number; holdout: number; promotion: number };
    holdout: string;
    promotion: string;
    promotion_name: string;
  };
  ingest: {
    series_attempted: number;
    candidate_finished_games: number;
    canonical_drafts: number;
    canonical_draft_rate: number;
    dragon_label_rate: number;
    draft_rejections: Record<string, number>;
    label_resolution: Record<string, number>;
    roster_verified_drafts: number;
    accepted_illegal: number;
    wall_seconds: number;
    peak_rss_gib: number;
    disk_gib: number;
    workers: number;
  };
  gates: Gate[];
  first_selection_unknown: number;
  policy: { holdout: PolicySlice; promotion: PolicySlice };
  macro: { holdout: MacroSlice; promotion: MacroSlice };
  gold_14m: { eligible: number; fresh: number; fresh_same_clock_rate: number; threshold: number; field: string; status: string };
  bo5_depth: { reaching: number[]; ending: number[]; bar_g4: number; bar_g5: number };
  fixtures: { total: number; passed: number; cases: string[] };
  release_floor: { min_games: number; min_series: number; min_opponents: number; max_series_share: number; min_each_outcome: number; n_bucket: number; rate_band_pp: number };
  coach_fork: { status: string; mutually_exclusive: boolean; arms: Record<string, Record<string, boolean>> };
}

const LATE_SERIES_GATES = new Set(["bo5_reach_game_4", "bo5_reach_game_5", "late_series_examples_local"]);
const RUN_BUDGET_GATES = new Set(["disk_gib", "peak_rss_gib", "wall_minutes"]);
const SHORT_MISS: Record<string, string> = { bo5_reach_game_4: "Game 4 sample floor", bo5_reach_game_5: "Game 5 sample floor" };

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const pct = (x: number, digits = 1) => `${(x * 100).toFixed(digits)}%`;
const pp = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(2)} pp`;
const num = (x: number, digits: number) => `${x < 0 ? "−" : ""}${Math.abs(x).toFixed(digits)}`;
const int = (n: number) => n.toLocaleString("en-US");
const outward = (x: number, digits: number, round: (v: number) => number) => {
  const f = 10 ** digits;
  return round(Number((x * f).toPrecision(12))) / f;
};
const ci = (c: number[], digits = 4) => `${num(outward(c[0], digits, Math.floor), digits)} to ${num(outward(c[1], digits, Math.ceil), digits)}`;
const ppci = (c: number[]) => `${pp(outward(c[0], 4, Math.floor))} to ${pp(outward(c[1], 4, Math.ceil))}`;

const FIXTURES: Record<string, string> = {
  clean_series_accepted: "Clean series accepted",
  abandoned_draft_rejected: "Abandoned draft rejected",
  remade_lobby_with_reversals_accepted: "Remade lobby with reversals accepted",
  discarded_lobby_kept_rejected: "Discarded lobby kept in the draft rejected",
  swapped_bans_rejected: "Swapped bans rejected",
  missing_action_rejected: "19-action draft rejected",
  draft_order_versioned_by_season: "Draft order versioned by season",
  fearless_locks_opponent_picks: "Fearless locks the opponent's earlier picks",
  fearless_locks_own_picks: "Fearless locks your own earlier picks",
  current_game_ban_does_not_carry: "A current-game ban does not carry",
  series_stops_at_three_wins: "Series stops at three wins",
  first_selection_versioned: "First Selection versioned, exceptions honoured",
  sequence_reset_rejects_game: "Sequence reset rejects the game",
  duplicate_replay_skipped: "Duplicate replay skipped",
  cross_session_merge_rejected: "Cross-session merge rejected",
  rolled_back_game_dropped: "Rolled-back game dropped",
  roster_mismatch_rejected: "Draft vs played-champion mismatch rejected",
  dragon_labels: "Dragon labels at 13:59 / 14:00 / 14:01, none, reversed",
  dragon_clock_anchor_and_reversal_in_feed: "Dragon clock anchored and reversed in a feed",
  wallet_is_not_earned_gold: "Wallet gold is not earned gold",
  locks_unknown_after_rejected_game: "Locks become unknown after a rejected game",
  final_state_without_event_markers_is_captured: "Full state without event markers is captured",
  new_session_does_not_overwrite_previous_final_state: "A new session keeps the previous final state",
  bo5_drafts_before_game_start_with_multi_game_states: "Game 2–5 drafts before game start are routed",
  dragon_team_resolved_from_final_roster: "Dragon team resolved from the final roster",
};

const FLOOR_LABEL: Record<string, string> = {
  games: "≥ 50 distinct games",
  series: "≥ 12 distinct series",
  opponents: "≥ 4 distinct opponents",
  dominance: "No series above 10% of the arm",
  outcome: "≥ 5 games with the outcome",
  complement: "≥ 5 games without it",
  unique_units: "One row per game",
};

function gateValue(id: string, v: number | boolean): string {
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (id.endsWith("_rate")) return pct(v, 2);
  if (id.startsWith("policy_")) return pp(v);
  if (id.startsWith("macro_")) return num(v, 4);
  if (id === "wall_minutes") return `${Math.round(v * 60)} s`;
  if (id.endsWith("_gib")) return `${v} GiB`;
  return int(v);
}

function gateBar(id: string, t: number | boolean): string {
  if (typeof t === "boolean") return "fitted";
  if (id === "zero_accepted_illegal_drafts") return "= 0";
  if (id === "wall_minutes") return `≤ ${int(t * 60)} s`;
  if (id.endsWith("_gib")) return `≤ ${t} GiB`;
  if (id.endsWith("_above_zero")) return "> 0";
  return `≥ ${gateValue(id, t)}`;
}

function bars(rows: { label: string; value: number; hot?: boolean; note?: string }[], max: number, fmt: (x: number) => string): string {
  return `<ul class="hbars">${rows
    .map((r) => `<li class="${r.hot ? "hot" : ""}"><span class="hl">${esc(r.label)}</span><span class="ht"><i style="width:${Math.max(1.5, (r.value / max) * 100).toFixed(1)}%"></i></span><b>${fmt(r.value)}</b>${r.note ? `<em>${esc(r.note)}</em>` : ""}</li>`)
    .join("")}</ul>`;
}

export function missText(g: Gate): string {
  const name = SHORT_MISS[g.id];
  if (name) return `${name} missed (${gateValue(g.id, g.value)} of ${gateValue(g.id, g.threshold)} required)`;
  return `${g.label} missed (${gateValue(g.id, g.value)} against ${gateBar(g.id, g.threshold)})`;
}

export function checksLine(gates: readonly Gate[], what = "checks"): string {
  const passed = gates.filter((g) => g.pass).length;
  return passed === gates.length ? `All ${passed} ${what} passed` : `${passed} of ${gates.length} ${what} passed`;
}

export function gateLine(gates: readonly Gate[], what?: string): string {
  const missed = gates.filter((g) => !g.pass);
  return [checksLine(gates, what), ...missed.map(missText)].join(" · ");
}

export function verdictLine(d: Scorecard): string {
  if (d.verdict === "GO") return "Pre-registered verdict: GO.";
  const late = d.failed_gates.length > 0 && d.failed_gates.every((id) => LATE_SERIES_GATES.has(id));
  return `Pre-registered verdict: NO-GO${late ? " for late-series validation" : ""}.`;
}

const ENGINE_NOTE =
  "The judged engine is the offline Python pipeline: a frozen Fearless legality referee, a six-feature conditional-logit opponent policy and a three-class First Dragon model, fitted before the holdout was scored. The draft desk on the home page is a separate interactive synthetic implementation. It shares the Fearless legality rules and the prep workflow, but its pick and dragon numbers come from separately fitted synthetic parameters, not from these models.";

export function topbar(current: "results" | null): string {
  const link = (href: string, text: string, on: boolean) => `<a href="${href}"${on ? ' aria-current="page"' : ""}>${text}</a>`;
  return `<header class="rtop"><a class="brand" href="/" aria-label="WARGRAPH draft desk">${MARK}<span>WARGRAPH</span></a><nav aria-label="Pages">${link("/", "Draft desk", false)}${link("/results", "Backtest", current === "results")}</nav></header>`;
}

const SUBTITLE = "This page tests the draft pipeline on synthetic Fearless best-of-five series it never trained on. The scorecard for the licensed starter pack is behind the judges’ sign-in.";

function floorCheck(d: Scorecard): string {
  const arms = Object.entries(d.coach_fork.arms);
  const checks = Object.keys(FLOOR_LABEL);
  const armName = (name: string) => name.replace(/_/g, " ");
  const failed = arms.flatMap(([name, arm]) => checks.filter((k) => !arm[k]).map((k) => `${armName(name)}: ${FLOOR_LABEL[k]}`));
  if (!d.coach_fork.mutually_exclusive) failed.push("The two arms overlap");
  const result = failed.length
    ? `<ul class="misses">${failed.map((f) => `<li><span class="pill no">Failed</span>${esc(f)}</li>`).join("")}</ul>`
    : `<p class="summary">Both arms clear all ${checks.length} checks and share no games.</p>`;
  return `${result}<ul class="plain">${checks.map((k) => `<li>${esc(FLOOR_LABEL[k])}</li>`).join("")}</ul>`;
}

function section(id: string, title: string, result: string, open: boolean, body: string): string {
  return `
    <details class="card" id="${id}"${open ? " open" : ""}>
      <summary><h2>${title}</h2><span>${result}</span></summary>${body}
    </details>`;
}

export function scorecardHtml(d: Scorecard, reproduce = ""): string {
  const real = d.provenance === "real_pack";
  const pol = d.policy.holdout;
  const pro = d.policy.promotion;
  const mac = d.macro.holdout;
  const mpro = d.macro.promotion;
  const split = d.split.series;
  const totalSplit = split.train + split.dev + split.holdout + split.promotion;
  const depth = d.bo5_depth.reaching;
  const better = pol.better_baseline === "opponent_patch" ? "Opponent / patch" : "League / patch";
  const gates = real ? d.gates : d.gates.filter((g) => !g.pass || !RUN_BUDGET_GATES.has(g.id));
  const promoMiss = mpro.delta < 0
    ? `<p class="miss-note"><b>Reported miss.</b> On the ${mpro.series} ${esc(d.split.promotion_name)} series (out of distribution) the draft model is worse than the baseline by ${num(-mpro.delta, 4)}, interval ${ci(mpro.ci95)} on ${mpro.games} games. It neither confirms nor rules out a real loss out of distribution.</p>`
    : "";
  const neither = mac.class_share.neither === 0
    ? "no held-out game reached 14:00 without a dragon, so the neither class is untested on the holdout."
    : "scored as its own class, like blue and red.";
  const kpis = `
        <div><b>${pp(pol.lift)}</b><span>Opponent Top-5 pick lift</span><small>95% CI ${ppci(pol.ci95)}</small></div>
        <div><b>${num(mac.delta, 4)}</b><span>First Dragon by 14:00 Brier reduction</span><small>95% CI ${ci(mac.ci95)}</small></div>
        <div><b>${pct(d.gold_14m.fresh_same_clock_rate, 0)}</b><span>Games with 14-minute earned gold</span><small>${int(d.gold_14m.fresh)} / ${int(d.gold_14m.eligible)} held-out games</small></div>
        <div><b>${d.fixtures.passed}/${d.fixtures.total}</b><span>Corruption fixtures</span><small>${d.ingest.accepted_illegal} illegal drafts accepted</small></div>`;
  const hero = real
    ? `
    <section class="hero">
      <p class="kicker">Pre-registered temporal backtest</p>
      <h1 data-testid="gate-line">${esc(gateLine(d.gates))}</h1>
      <p class="verdict ${d.verdict === "GO" ? "go" : "nogo"}" data-testid="verdict">${esc(verdictLine(d))}</p>
      <div class="kpis">${kpis}</div>
      <p class="lede">${esc(`${ENGINE_NOTE} Results below come from the ${int(d.ingest.series_attempted)}-series LoL starter pack, run once, offline, in ${d.ingest.wall_seconds} seconds. Only aggregate scores leave that machine.`)}</p>
    </section>`
    : `
    <section class="hero">
      <h1>Backtest</h1>
      <p class="lede">${esc(SUBTITLE)}</p>
      <p class="engine">${esc(`Every number on this page comes from an invented ${int(d.ingest.series_attempted)}-series pack (invented leagues, teams, champions and dates) with a signal planted on purpose. None is a result on real games.`)}</p>
      <p class="summary" data-testid="verdict"><b>${esc(gateLine(gates, "model and data checks"))}</b>${d.gates.every((g) => g.pass) ? " The pipeline recovered the planted signal and refused every planted corruption." : ""}</p>
      <div class="kpis">${kpis}</div>
      <a class="cta" href="/#synthetic">Open synthetic draft example</a>
    </section>`;
  const missedGates = gates.some((g) => !g.pass);
  const floorMissed = !d.coach_fork.mutually_exclusive || Object.values(d.coach_fork.arms).some((arm) => Object.values(arm).some((ok) => !ok));
  const fold = (id: string, title: string, result: string, body: string, missed = false) => section(id, title, result, real || missed, body);
  return `${hero}${reproduce}

${fold("split", "Temporal holdout", `${split.holdout} series held out`, `
      <div class="splitbar" role="img" aria-label="Series split">
        <span class="s-train" style="flex:${split.train}"><b>${split.train}</b> train · ${d.split.train_season}</span>
        <span class="s-dev" style="flex:${Math.max(split.dev, 80)}"><b>${split.dev}</b> dev</span>
        <span class="s-hold" style="flex:${Math.max(split.holdout, 90)}"><b>${split.holdout}</b> holdout</span>
        <span class="s-pro" style="flex:${Math.max(split.promotion, 80)}"><b>${split.promotion}</b> promo</span>
      </div>
      <dl class="facts">
        <div><dt>Series</dt><dd>${int(totalSplit)} indexed before any outcome was read</dd></div>
        <div><dt>Cutoff</dt><dd>${esc(d.split.cutoff)} UTC, by whole series</dd></div>
        <div><dt>Holdout</dt><dd>${esc(d.split.holdout)}</dd></div>
        <div><dt>Promotion</dt><dd>${esc(d.split.promotion)}</dd></div>${real ? `
        <div><dt>Freeze hash</dt><dd><code>${esc(d.freeze_hash)}</code> · held-out labels cannot move it</dd></div>
        <div><dt>Selection hash</dt><dd><code>${esc(d.selection_hash)}</code></dd></div>` : ""}
      </dl>`)}${fold("policy", "Opponent's next pick, Top-5 accuracy", `${pct(pol.top5.model)} against ${pct(pol.top5[pol.better_baseline as "opponent_patch"])}`, `
      ${bars(
        [
          { label: "Offline policy model", value: pol.top5.model, hot: true },
          { label: "Opponent / patch", value: pol.top5.opponent_patch },
          { label: "League / patch", value: pol.top5.league_patch },
        ],
        Math.max(0.4, pol.top5.model, pol.top5.opponent_patch, pol.top5.league_patch),
        (x) => pct(x, 1),
      )}
      <table>
        <thead><tr><th>Slice</th><th>Steps · series</th><th>Model</th><th>Better baseline</th><th>Lift · 95% CI</th></tr></thead>
        <tbody>
          <tr><td>Holdout</td><td>${int(pol.pick_steps)} · ${pol.series}</td><td>${pct(pol.top5.model)}</td><td>${pct(pol.top5[pol.better_baseline as "opponent_patch"])} <small>${better}</small></td><td><b>${pp(pol.lift)}</b> <small>${ppci(pol.ci95)}</small></td></tr>
          <tr class="ood"><td>Promotion · OOD</td><td>${int(pro.pick_steps)} · ${pro.series}</td><td>${pct(pro.top5.model)}</td><td>${pct(pro.top5[pro.better_baseline as "opponent_patch"])}</td><td>${pp(pro.lift)} <small>${ppci(pro.ci95)}</small></td></tr>
        </tbody>
      </table>
      <p class="note">Every method chooses from the same legal champions at every step: the full roster minus Fearless locks and everything already picked or banned. Each series weighs the same after averaging its pick steps. Intervals come from ${int(pol.draws)} paired series-bootstrap draws.</p>`)}${fold("macro", "First Dragon by 14:00, multiclass Brier", `${num(mac.brier_model, 4)} against ${num(mac.brier_baseline, 4)}`, `
      <table>
        <thead><tr><th>Slice</th><th>Games · series</th><th>Baseline</th><th>Draft model</th><th>Reduction · 95% CI</th></tr></thead>
        <tbody>
          <tr><td>Holdout</td><td>${mac.games} · ${mac.series}</td><td>${num(mac.brier_baseline, 4)}</td><td>${num(mac.brier_model, 4)}</td><td><b>${num(mac.delta, 4)}</b> <small>${ci(mac.ci95)}</small></td></tr>
          <tr class="ood${mpro.delta < 0 ? " miss" : ""}" data-testid="promotion-row"><td>Promotion · OOD</td><td>${mpro.games} · ${mpro.series}</td><td>${num(mpro.brier_baseline, 4)}</td><td>${num(mpro.brier_model, 4)}</td><td><b>${num(mpro.delta, 4)}</b> <small>${ci(mpro.ci95)}</small></td></tr>
        </tbody>
      </table>
      ${promoMiss}
      <p class="note">Brier is the sum of squared errors over blue, red and neither, averaged over games. Baseline: league/patch class prior, Elo frozen at the cutoff and each team's out-of-fold take and neither rates. The model adds three completed-draft features. Holdout class share: blue ${pct(mac.class_share.blue, 1)}, red ${pct(mac.class_share.red, 1)}, neither ${pct(mac.class_share.neither, 1)} — ${neither}</p>`, mpro.delta < 0)}${fold("depth", "Series depth on the holdout", `${depth[3]} reached Game 4, ${depth[4]} reached Game 5`, `
      ${bars(
        depth.map((n, i) => ({ label: `Reached Game ${i + 1}`, value: n, hot: (i === 3 && n < d.bo5_depth.bar_g4) || (i === 4 && n < d.bo5_depth.bar_g5), note: i === 3 ? `bar ${d.bo5_depth.bar_g4}` : i === 4 ? `bar ${d.bo5_depth.bar_g5}` : undefined })),
        depth[0],
        (x) => int(x),
      )}
      <p class="note">${depth[3]} held-out contiguous scored series reached Game 4 (bar: ${d.bo5_depth.bar_g4}); ${depth[4]} reached Game 5 (bar: ${d.bo5_depth.bar_g5}). These are counted from ${real ? "observed" : "generated"} game records, not extrapolated: actual game numbers on clean, scored holdout games, and not a count of every deep series in the pack. Late-series prep on the home page is a modeled scenario on invented teams, never a claim about these series.</p>`)}${fold("gold", "14-minute earned gold", `${pct(d.gold_14m.fresh_same_clock_rate, 0)} of held-out games`, `
      <div class="bigstat"><b>${pct(d.gold_14m.fresh_same_clock_rate, 0)}</b><span>${int(d.gold_14m.fresh)} of ${int(d.gold_14m.eligible)} held-out games have a fresh (≤ 30 s), same-clock observation for both teams at 14:00</span></div>
      <dl class="facts">
        <div><dt>Measure</dt><dd>${real ? `<code>${esc(d.gold_14m.field)}</code> · ` : ""}Cumulative earned gold, checked to only ever rise. Never wallet gold.</dd></div>
        <div><dt>Bar</dt><dd>≥ ${pct(d.gold_14m.threshold, 0)} or the curve is omitted · ${esc(d.gold_14m.status)}</dd></div>
        <div><dt>Scope</dt><dd>Coverage only. The pipeline computes no gold differential; the home page's gold curve is synthetic.</dd></div>
      </dl>`)}${fold("gates", "Pre-registered checks", checksLine(gates), `
      <table class="gates">
        <thead><tr><th>Check</th><th>Result</th><th>Bar</th><th></th></tr></thead>
        <tbody>${gates.map((g) => `<tr class="${g.pass ? "" : "fail"}"><td>${esc(g.label)}</td><td>${gateValue(g.id, g.value)}</td><td>${gateBar(g.id, g.threshold)}</td><td>${g.pass ? "" : `<span class="pill no">Missed</span>`}</td></tr>`).join("")}</tbody>
      </table>`, missedGates)}${fold("ingest", "Ingest and corruption refusals", `${d.fixtures.passed} of ${d.fixtures.total} corruption checks passed`, `
      <dl class="facts">
        <div><dt>Finished games</dt><dd>${int(d.ingest.candidate_finished_games)} · ${int(d.ingest.canonical_drafts)} canonical drafts (${pct(d.ingest.canonical_draft_rate, 2)}) · ${int(d.ingest.roster_verified_drafts)} roster-verified</dd></div>
        <div><dt>Rejected drafts</dt><dd>${Object.entries(d.ingest.draft_rejections).map(([k, v]) => `${esc(k.replace(/_/g, " "))} ${v}`).join(" · ")}</dd></div>
        <div><dt>Dragon labels</dt><dd>${pct(d.ingest.dragon_label_rate, 0)} · by 14:00 ${int(d.ingest.label_resolution.dragon_by_cut)} · after 14:00 ${int(d.ingest.label_resolution.first_dragon_after_cut)}</dd></div>${real ? `
        <div><dt>Run</dt><dd>${d.ingest.wall_seconds} s · ${d.ingest.peak_rss_gib} GiB peak memory · ${d.ingest.disk_gib} GiB added disk</dd></div>` : ""}
      </dl>
      <p class="summary">${d.fixtures.passed} of ${d.fixtures.total} corruption fixtures behaved as required.</p>
      <ul class="plain two-up">${d.fixtures.cases.map((c) => `<li>${esc(FIXTURES[c] ?? c)}</li>`).join("")}</ul>`, d.fixtures.passed < d.fixtures.total)}${fold("floor", `${real ? "Licensed data release floor" : "Release floor"}`, floorMissed ? "A check failed" : "All checks clear", `
      <p class="note">Every number here is an aggregate over the whole holdout. The one coach-facing comparison (blue tempo edge vs red tempo edge, First Dragon by 14:00) is shown to judges only, as 25-wide game bands and 5-point rate bands, and only if both arms clear every check below.</p>
      ${floorCheck(d)}
      <ul class="rules">
        <li>Counts bucketed ${d.release_floor.n_bucket} wide, rates in ${d.release_floor.rate_band_pp}-point bands, intervals rounded outwards.</li>
        <li>No exact numerators, overlapping cuts, per-match rows, team or player names, trained weights or shrinkage values on any surface.</li>
        <li>The backtest example uses invented teams and separately fitted synthetic parameters. No model weights trained on licensed games ship to the browser.</li>
        <li>Exact late-series receipts exist only on your own machine: <code>uv --directory engine run --offline wargraph local --pack &lt;path&gt;</code>, loopback only.</li>
        <li>Rounding is not differential privacy. These are engineering floors, not licence terms.</li>
      </ul>`, floorMissed)}${fold("method", "Method and limits", "How each model works and what it can’t say", `${real ? "" : `
      <p class="note">${esc(ENGINE_NOTE)}</p>`}
      <div class="cols">
        <div><h3>Opponent policy</h3><p>A six-feature conditional logit fitted on dev picks with tables from ${d.split.train_season}: both baseline log-probabilities, roster need from each player's champion pool, same-team pairing and counter-pairing against picks already shown. No roles assumed, no future bans or picks. Compared against the better of two shrunk frequency baselines tuned on dev.</p></div>
        <div><h3>First Dragon model</h3><p>Three-class multinomial logistic. Champion and team effects are out-of-fold on pre-cutoff data and frozen for the holdout. The label is the side of the first unreversed dragon at game clock ≤ 14:00, with neither as its own class. Atakhan is never assumed.</p></div>
        <div><h3>Limits</h3><p>A draft does not cause a dragon or a gold swing because an estimate moved. Cohorts are descriptive. Promotion is out of distribution and reported, not gated. First Selection holder is unknown for ${d.first_selection_unknown} held-out games — a Game 1 has no earlier loser to hand it to — and those stay unknown.</p></div>
      </div>`)}
  `;
}
