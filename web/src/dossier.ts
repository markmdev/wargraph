import { ROLES, ROLE_LABEL } from "./champions.ts";
import { FLOOR } from "./cohort.ts";
import { other, picksOf } from "./fearless.ts";
import { THEM, US } from "./history.ts";
import { DRAGON_CLASSES, goldText } from "./macro.ts";
import { lineText, type Judged } from "./planners.ts";
import { PATCH, type Scenario } from "./scenario.ts";
import { alternativeTo, bandOf, COMFORT_GAMES, costSentences, lineCost, nextGameLabel, replyBand, type BranchEval, type CostSide, type PoolColumn, type Room } from "./warroom.ts";

export const SOURCE_LABEL = "Simulated series";

export interface Dossier {
  body: string;
  document: string;
  filename: string;
  refusals: string[];
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function dragonLabels(s: Scenario): Record<string, string> {
  const usSide = s.game.us;
  const label = (side: "blue" | "red") => `${side === usSide ? US : THEM} (${side})`;
  return { blue: label("blue"), red: label("red"), neither: "Neither by 14:00" };
}

export const columnTitle = (c: PoolColumn) => (c.current ? `Game ${c.game} · now` : c.conditional ? `Game ${c.game} if it happens` : `Game ${c.game}`);

function poolTable(e: BranchEval): string {
  const future = e.pools.filter((c) => !c.current);
  const head = `<tr><th>Role</th>${future.map((c) => `<th>${esc(columnTitle(c))} · ${esc(US)}</th><th>${esc(columnTitle(c))} · ${esc(THEM)}</th>`).join("")}</tr>`;
  const list = (xs: string[]) => (xs.length ? xs.map(esc).join(", ") : "<em>none left</em>");
  const rows = ROLES.map((r) => `<tr><th>${ROLE_LABEL[r]}</th>${future.map((c) => `<td>${list(c.cells[r].us)}</td><td>${list(c.cells[r].them)}</td>`).join("")}</tr>`).join("");
  return `<div class="wide"><table class="pools-t">${head}${rows}</table></div>`;
}

function goldBlock(e: BranchEval, room: Room): string {
  const g = e.macro.gold;
  const b = room.baseline.gold;
  if (!g || !b) return "";
  const cells = [6, 10, 14].map((m) => `<td>${goldText(g.median[m])} <small>(${goldText(g.lo[m])} to ${goldText(g.hi[m])})</small></td>`).join("");
  const base = [6, 10, 14].map((m) => `<td>${goldText(b.median[m])}</td>`).join("");
  return `<p>14-minute earned gold difference for ${esc(US)} (cumulative earned gold, not wallet gold), median and middle half, rounded to 50 gold:</p>
    <table><tr><th></th><th>6:00</th><th>10:00</th><th>14:00</th></tr><tr><th>This cohort</th>${cells}</tr><tr><th>All ${room.scenario.game.us}-side games</th>${base}</tr></table>`;
}

function macroBlock(e: BranchEval, room: Room): string {
  if (!e.supported || !e.macro.bands) {
    return `<p class="refused"><strong>Needs a scrim · off support.</strong> The macro band and gold curve are withheld for this line. The opponent answer above is a separate synthetic policy output and is still shown.</p><ul>${e.refusals.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>`;
  }
  const labels = dragonLabels(room.scenario);
  const rows = DRAGON_CLASSES.map((k) => {
    const [lo, hi] = e.macro.bands![k];
    const [blo, bhi] = room.baseline.bands![k];
    return `<tr><th>${esc(labels[k])}</th><td>${lo}–${hi}%</td><td>${blo}–${bhi}%</td></tr>`;
  }).join("");
  return `<p>First Dragon by 14:00 in similar simulated drafts: <strong>${esc(e.macro.label)}</strong>, ${e.macro.nBand} games, at least ${FLOOR.series} series and ${FLOOR.opponents} opponents, no series above 10%.</p>
    <table><tr><th>Outcome</th><th>This cohort</th><th>All ${room.scenario.game.us}-side games</th></tr>${rows}</table>
    ${goldBlock(e, room)}
    <p class="note">Descriptive, simulated cohort, not a causal effect. Prepare the 6:00, 10:00 and 14:00 checkpoints for this pattern; it does not predict the series.</p>`;
}

function costBlock(room: Room, chosen: BranchEval, others: BranchEval[], locked: BranchEval | null): string {
  const cost = lineCost(room, chosen, alternativeTo([chosen, ...others], chosen, locked?.branch.id ?? null));
  const sides = [cost.selected, cost.alternative];
  const title = (c: CostSide) => `Branch ${c.eval.branch.letter} · ${esc(c.eval.branch.name)}`;
  const row = (label: string, cell: (c: CostSide) => string) => `<tr><th>${label}</th>${sides.map((c) => `<td>${cell(c)}</td>`).join("")}</tr>`;
  const left = (names: string[], verb: string, gone: string[]) => `${names.length} left${gone.length ? ` · ${verb} ${gone.map(esc).join(", ")}` : ""}`;
  const next = nextGameLabel(cost);
  const poolRows = cost.game === null ? "" : row(`${esc(next)} · ${esc(US)} comfort picks`, (c) => left(c.usLeft, "spends", c.usSpent)) + row(`${esc(next)} · ${esc(THEM)} comfort picks`, (c) => left(c.themLeft, "loses", c.themLost));
  const dragon = (c: CostSide) => (c.dragon ? bandOf(c.dragon) : `Withheld · needs a scrim${c.eval.refusals.length ? `: ${c.eval.refusals.map(esc).join("; ")}` : ""}`);
  return `<section data-field="cost"><h3>What Branch ${chosen.branch.letter} costs · against Branch ${cost.alternative.eval.branch.letter}${locked && locked.branch.id === cost.alternative.eval.branch.id ? ", your locked line" : ""}</h3>
    <p>${costSentences(cost, US, THEM).map(esc).join(". ")}.</p>
    <table><tr><th></th>${sides.map((c) => `<th>${title(c)}</th>`).join("")}</tr>
      ${row(`${esc(THEM)} answer`, (c) => c.reply.map((r) => `${esc(r.champion)} ${replyBand(r)}`).join(", "))}
      ${poolRows}
      ${row(`${esc(US)} first dragon by 14:00`, dragon)}
    </table>
    <p class="note">A comfort pick has ${COMFORT_GAMES}+ games in its role. A line spends the comfort picks it locks that the other line would leave legal. Dragon bands describe similar simulated drafts, not a causal effect.</p></section>`;
}

export function buildDossier(room: Room, chosen: BranchEval, others: BranchEval[], judged: Judged[], locked: BranchEval | null): Dossier {
  const s = room.scenario;
  const prep = judged.find((j) => j.call === "prep");
  const refusals = [
    ...(chosen.supported ? [] : chosen.refusals.map((r) => `Your line (${chosen.branch.letter} · ${chosen.branch.name}): ${r}`)),
    ...others.filter((o) => !o.supported).flatMap((o) => o.refusals.map((r) => `Branch ${o.branch.letter} · ${o.branch.name}: ${r}`)),
    ...judged.filter((j) => j.status !== "scored").flatMap((j) => j.reasons.map((r) => `${j.spec.name}: ${r}`)),
  ];
  const line = chosen.projection.line;
  const isLocked = locked?.branch.id === chosen.branch.id;
  const lockedOther = locked && !isLocked
    ? `<section><h3>Locked Game ${s.game.number} line</h3><p class="line" data-field="locked">Branch ${locked.branch.letter} · ${esc(locked.branch.name)}: ${esc(lineText(locked.projection.line))}</p><p class="note">This is the line you locked. The rest of this dossier preps the line you are previewing.</p></section>`
    : "";
  const carried = s.basis ? `<p class="note" data-field="basis">Continuing from locked Game ${s.prior[s.prior.length - 1].number} · ${esc(s.basis)}</p>` : "";
  const their = picksOf(chosen.projection.actions, other(s.game.us)).map((a) => `${a.champion} (${ROLE_LABEL[a.role!]})`);
  const vault = s.prior.flatMap((g) => picksOf(g.actions).map((a) => a.champion));
  const usSide = s.game.us;
  const alternatives = [
    ...others.map((o) => `<li><strong>Branch ${o.branch.letter} · ${esc(o.branch.name)}</strong>: ${esc(lineText(o.projection.line))} — ${o.supported ? `supported, ${usSide} first dragon ${o.macro.bands![usSide][0]}–${o.macro.bands![usSide][1]}%` : "needs a scrim · off support"}</li>`),
    ...judged.map((j) => `<li><strong>${esc(j.spec.name)}</strong>: ${esc(lineText(j.line))} — ${j.status === "scored" ? `scored ${j.band}${j.call === "prep" ? " · prep call" : ""}` : "refused · needs a scrim"} · ${j.nodes} nodes searched</li>`),
  ].join("");
  const next = chosen.pools.find((c) => !c.current);
  const later = chosen.pools.filter((c) => !c.current && c.conditional);
  const nextText = next ? `Bans do not carry: ${esc(s.ban)} was banned in Game ${s.game.number} and is legal again in Game ${next.game}.` : "";
  const g5 = later.length ? `Game 5 happens only if the series is 2–2 after Game 4 (${room.world.g5.band} of similar Bo5 series that reached Game 4, ${room.world.g5.nBand} series).` : "";
  const g4 = next && !next.conditional ? `Game ${next.game} will be played.` : "";
  const body = `
<article class="dossier-doc" data-source="${esc(SOURCE_LABEL)}">
  <header>
    <div class="kicker">WARGRAPH · Series prep dossier</div>
    <h2>${esc(US)} vs ${esc(THEM)} · Bo5 Full Fearless · Game ${s.game.number}, series ${s.score[0]}–${s.score[1]}</h2>
    <div class="meta">Patch ${esc(PATCH)} · ${esc(s.seat)} (${esc(s.selection)}) · Evidence source: <strong>${esc(SOURCE_LABEL)}</strong></div>
  </header>
  ${carried}
  ${lockedOther}
  <section><h3>Your selected line · ${isLocked ? "locked" : "preview, not locked"}</h3>
    <p class="line" data-field="line">Branch ${chosen.branch.letter} · ${esc(chosen.branch.name)}: ${esc(lineText(line))}</p>
    <p>${line.map(([n, r], i) => `${i < 2 ? "Now" : "Later"} · ${ROLE_LABEL[r]} ${esc(n)}`).join(" · ")}</p>
    ${chosen.projection.fallbacks.length ? `<p>Fallbacks already applied: ${chosen.projection.fallbacks.map(esc).join("; ")}</p>` : ""}
    <p>Status: <strong>${chosen.supported ? "Supported · within the release floor" : "Needs a scrim · off support"}</strong></p>
    ${prep ? `<p data-field="referee">Referee alternative: ${esc(prep.spec.name)}, ${esc(lineText(prep.line))} (${prep.band})${lineText(prep.line) === lineText(line) ? " · same as your line" : ""}</p>` : ""}
  </section>
  <section><h3>Opponent answer · synthetic policy</h3>
    <p>${chosen.projection.response.map((c) => `${esc(c.champion)} ${replyBand(c)}`).join(" · ")}</p>
    <p>Projected ${esc(THEM)} Game ${s.game.number} picks: ${their.map(esc).join(", ")}</p>
  </section>
  ${costBlock(room, chosen, others, locked)}
  <section><h3>Alternatives</h3><ul data-field="alternatives">${alternatives}</ul></section>
  <section><h3>Remaining legal role pools</h3>
    <p>Fearless locks every pick from Games 1–${s.game.number} for both teams. ${nextText} ${g4} ${g5}</p>
    ${poolTable(chosen)}
  </section>
  <section><h3>Macro consequence · First Dragon &amp; 14m Gold</h3>${macroBlock(chosen, room)}</section>
  <section><h3>Refusals</h3><ul data-field="refusals">${refusals.length ? refusals.map((r) => `<li>${esc(r)}</li>`).join("") : "<li>None</li>"}</ul></section>
  <section><h3>Fearless vault · ${vault.length} picks</h3><p>${vault.map(esc).join(", ")}</p></section>
  <footer>Invented teams, champions and games. No match data, no Riot assets.</footer>
</article>`;
  const document = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>WARGRAPH series prep · Game ${s.game.number}</title><style>${PRINT_CSS}</style></head><body>${body}</body></html>`;
  return { body, document, filename: `wargraph-series-prep-g${s.game.number}-branch-${chosen.branch.id}.html`, refusals };
}

const PRINT_CSS = `
body{margin:0;background:#f4f2ee;color:#121417;font:14px/1.5 -apple-system,system-ui,"Segoe UI",sans-serif}
.dossier-doc{max-width:860px;margin:32px auto;background:#fff;padding:40px 48px;border:1px solid #d9d5cd}
.kicker{font:600 11px/1 ui-monospace,Menlo,monospace;letter-spacing:.14em;text-transform:uppercase;color:#7a756b}
h2{font-size:22px;margin:10px 0 6px}
h3{font:600 11px/1 ui-monospace,Menlo,monospace;letter-spacing:.12em;text-transform:uppercase;color:#7a756b;margin:24px 0 8px}
.meta strong{border:1px solid #c98a12;color:#8a5a00;padding:1px 6px;white-space:nowrap}
.line{font-size:18px;font-weight:600}
.wide{overflow-x:auto}
table{border-collapse:collapse;width:100%;font-size:13px;margin:6px 0}th,td{text-align:left;padding:5px 8px;border-bottom:1px solid #ebe7e0;vertical-align:top}
small{color:#6b665d}
ul{padding-left:18px;margin:0}.note,footer{color:#6b665d;font-size:12.5px}footer{margin-top:28px}
.refused strong{color:#9a4a00}
@media (max-width:600px){.dossier-doc{margin:0;padding:20px 16px}table{font-size:12px}th,td{padding:4px 5px}}
@media print{body{background:#fff}.dossier-doc{border:0;margin:0}.wide{overflow:visible}}
`;
