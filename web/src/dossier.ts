import { ROLES, ROLE_LABEL, type Role } from "./champions.ts";
import { FLOOR } from "./cohort.ts";
import { DRAFT_ORDER, other, picksOf } from "./fearless.ts";
import { DRAGON_CLASSES, goldText } from "./macro.ts";
import { teamLabel } from "./names.ts";
import { RIOT_NOTICE } from "./notice.ts";
import { BEST_OF, seriesTeamName, sideTeam } from "./scenario.ts";
import { isShowcase } from "./showcase.ts";
import { lineLabel, bandOf, comfortMeaning, leftLabel, stepGap, comfortToday, gameLabel, hasPool, isEntered, offComfort, lineCost, lineText, replyBand, type LineEval, type CostSide, type PoolColumn, type Room } from "./warroom.ts";

export interface Dossier {
  body: string;
  document: string;
  filename: string;
  refusals: string[];
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const THIN = "Not enough games to compare";

const names = ({ series }: Room) => ({ us: esc(seriesTeamName(series, series.teamA)), them: esc(seriesTeamName(series, series.teamB)) });

export function dragonLabels({ game, series }: Room): Record<string, string> {
  const label = (side: "blue" | "red") => `${seriesTeamName(series, sideTeam(game, side).id)} (${side})`;
  return { blue: label("blue"), red: label("red"), neither: "Neither by 14:00" };
}

function poolTable(next: PoolColumn, room: Room): string {
  const title = esc(`${gameLabel(next.game, next.conditional)} · ${leftLabel(next)}`);
  const { us, them } = names(room);
  const list = (r: Role, seat: "us" | "them") => next.cells[r][seat].map(esc).join(", ") || `<em>${isEntered(room, seat, r) ? "none left" : "not entered"}</em>`;
  const rows = ROLES.map((r) => `<tr><th>${ROLE_LABEL[r]}</th><td>${list(r, "us")}</td><td>${list(r, "them")}</td></tr>`).join("");
  return `<div class="wide"><table class="pools-t"><tr><th>Role</th><th>${title} · ${us}</th><th>${title} · ${them}</th></tr>${rows}</table></div>`;
}

function goldBlock(e: LineEval, room: Room): string {
  const g = e.macro?.gold;
  const b = room.record?.baseline.gold;
  if (!g || !b) return "";
  const cells = [6, 10, 14].map((m) => `<td>${goldText(g.median[m])} <small>(${goldText(g.lo[m])} to ${goldText(g.hi[m])})</small></td>`).join("");
  const base = [6, 10, 14].map((m) => `<td>${goldText(b.median[m])}</td>`).join("");
  return `<p>Gold difference for ${names(room).us} (gold earned, not gold held). The typical game, with the middle half of games in brackets:</p>
    <table><tr><th></th><th>6:00</th><th>10:00</th><th>14:00</th></tr><tr><th>Similar drafts</th>${cells}</tr><tr><th>All ${room.us}-side games</th>${base}</tr></table>`;
}

function macroBlock(e: LineEval, room: Room): string {
  const { record } = room;
  const bands = e.macro?.bands;
  if (!record || !e.macro) return "";
  if (!bands) return `<p class="refused"><strong>${THIN}.</strong> First dragon and gold are left out for this line.</p>`;
  const labels = dragonLabels(room);
  const rows = DRAGON_CLASSES.map((k) => {
    const [lo, hi] = bands[k];
    const [blo, bhi] = record.baseline.bands![k];
    return `<tr><th>${esc(labels[k])}</th><td>${lo}–${hi}%</td><td>${blo}–${bhi}%</td></tr>`;
  }).join("");
  return `<p>Who takes the first dragon by 14:00 in similar simulated drafts: <strong>${esc(e.macro.label)}</strong>, ${e.macro.nBand} games from at least ${FLOOR.series} series and ${FLOOR.opponents} opponents.</p>
    <table><tr><th>Outcome</th><th>Similar drafts</th><th>All ${room.us}-side games</th></tr>${rows}</table>
    ${goldBlock(e, room)}`;
}

function todayText(room: Room, line: LineEval, seat: "us" | "them"): string {
  if (!hasPool(room, seat)) return "Not entered";
  const { comfort, picks } = comfortToday(room, line, seat);
  if (!picks) return "No picks yet";
  const side = seat === "us" ? room.us : other(room.us);
  const off = picksOf(line.projection.actions, side).filter((a) => offComfort(room, a) !== null).map((a) => esc(a.champion));
  return `${comfort} of ${picks}${off.length ? `, outside it: ${off.join(", ")}` : ""}`;
}

function costBlock(room: Room, chosen: LineEval, other: LineEval): string {
  const cost = lineCost(room, chosen, other);
  const sides = [cost.selected, cost.alternative];
  const { us, them } = names(room);
  const row = (label: string, cell: (c: CostSide) => string) => `<tr><th>${label}</th>${sides.map((c) => `<td>${cell(c)}</td>`).join("")}</tr>`;
  const todayRow = (team: string, seat: "us" | "them") => row(`Game ${room.game.number} · ${team} comfort picks`, (c) => todayText(room, c.eval, seat));
  const known = (seat: "us" | "them", text: string) => (hasPool(room, seat) ? text : "Not entered");
  const left = (line: LineEval, kept: string[], verb: string, gone: string[]) => `${kept.length} ${leftLabel(line.pools.next!)}${gone.length ? `, ${verb} ${gone.map(esc).join(", ")}` : ""}`;
  const next = cost.game === null ? "" : esc(gameLabel(cost.game, cost.conditional));
  const poolRows = cost.game === null ? "" : row(`${next} · ${us} comfort picks`, (c) => known("us", left(c.eval, c.usLeft, "spends", c.usSpent))) + row(`${next} · ${them} comfort picks`, (c) => known("them", left(c.eval, c.themLeft, "loses", c.themLost)));
  const gap = stepGap(other, chosen);
  return `<section data-field="cost"><h3>${cost.game === null ? "Comfort today" : "Next-game cost"}</h3>
    <table><tr><th></th>${sides.map((c) => `<th>${lineLabel(c.eval)}${c.eval === other && gap ? ` · ${gap}` : ""}</th>`).join("")}</tr>
      ${room.record ? row(`${them} answer`, (c) => c.reply.map((r) => `${esc(r.champion)} ${replyBand(r)}`).join(", ")) : ""}
      ${todayRow(us, "us")}${cost.game === null ? todayRow(them, "them") : ""}
      ${poolRows}
      ${room.record ? row(`${us} first dragon by 14:00 in similar drafts`, (c) => (c.dragon ? bandOf(c.dragon) : esc(c.eval.refusals[0]))) : ""}
    </table>
    <p class="note">${comfortMeaning(room)}${cost.game === null || gap ? "" : " A line spends the comfort picks it locks that the other line would leave legal."}</p></section>`;
}

export const laterGameNote = (game: number) => `Game ${game + 2} depends on the Game ${game + 1} draft.`;

export function buildDossier(room: Room, chosen: LineEval, others: LineEval[] = []): Dossier {
  const { series, game, us } = room;
  const team = names(room);
  const causes = new Map<string, string[]>();
  for (const line of [chosen, ...others]) for (const cause of line.refusals) causes.set(cause, [...(causes.get(cause) ?? []), lineLabel(line)]);
  const refusals = [...causes.keys()];
  const seats = [series.teamA, series.teamB].map((id) => teamLabel(series, id));
  const renamed = seats.some((seat) => seat.roster);
  const rosters = renamed
    ? `<p class="rosters" data-field="rosters">${seats.map((seat) => esc(seat.roster ? `${seat.name} (${seat.roster} roster)` : seat.name)).join(" vs ")}. The names are labels. Picks and numbers come from the invented rosters.</p>`
    : "";
  const { record } = room;
  const line = chosen.projection.line;
  const set = chosen.actions.length;
  const their = picksOf(chosen.projection.actions, other(us)).map((a) => `${a.champion} (${ROLE_LABEL[a.role!]})`);
  const alternatives = others
    .map((o) => {
      const bands = o.macro?.bands;
      const gap = stepGap(o, chosen);
      const read = !record ? "" : ` — ${bands ? `${team.us} took first dragon in ${bandOf(bands[us])} of similar drafts` : esc(o.refusals[0])}`;
      return `<li><strong>${lineLabel(o)}</strong>${gap ? ` · ${gap}` : ""} · ${esc(lineText(o.projection.line)) || "No picks yet"}${read}</li>`;
    })
    .join("");
  const next = chosen.pools.next;
  const after = !next ? "" : next.game === BEST_OF && record
    ? `Game ${next.game} happens only if the series is tied after Game ${game.number} (${record.world.g5.band} of the ${record.world.g5.nBand} simulated series that reached Game ${game.number}).`
    : next.conditional ? `Game ${next.game} happens only if neither team has three wins after Game ${game.number}.`
    : `Game ${next.game} will be played. ${laterGameNote(game.number)}`;
  const known = hasPool(room, "us") || hasPool(room, "them");
  const today = comfortToday(room, chosen, "us").picks ? `<p>${team.us} comfort picks: ${todayText(room, chosen, "us")}.</p>` : "";
  const progress = room.picksOnly ? "Entered as picks. Bans weren’t recorded." : set === DRAFT_ORDER.length ? `All ${set} steps set.` : `${set} of ${DRAFT_ORDER.length} steps set${record ? ", the rest projected" : ""}.`;
  const opponent = record
    ? `<section><h3>Opponent answer</h3>
    <p>${chosen.projection.response.map((c) => `${esc(c.champion)} ${replyBand(c)}`).join(" · ") || "All opponent picks are in."}</p>
    <p>Projected ${team.them} Game ${game.number} picks: ${their.map(esc).join(", ")}</p>
  </section>`
    : their.length ? `<section><h3>${team.them} picks</h3><p>${their.map(esc).join(", ")}</p></section>` : "";
  const side = room.picksOnly ? "" : ` ${game.firstPick === "blue" ? "Blue" : "Red"} side picks first.`;
  const body = `
<article class="dossier-doc">
  <header>
    <div class="kicker">WARGRAPH prep dossier</div>
    <h2>${team.us} vs ${team.them}</h2>
    ${rosters}
    <div class="meta">Game ${game.number} of a Fearless best-of-five, series ${room.tally.join("–")}. ${team.us} on ${us} side.${side}</div>
  </header>
  <section><h3>${lineLabel(chosen)}</h3>
    ${line.length ? `<p class="line" data-field="line">${esc(lineText(line))}</p>
    <p>${line.map(([n, r]) => `${ROLE_LABEL[r]} ${esc(n)}`).join(" · ")}</p>` : ""}
    ${today}
    <p class="note">${progress}</p>
  </section>
  ${opponent}
  ${others.length ? costBlock(room, chosen, others[0]) : ""}
  ${alternatives ? `<section><h3>Alternatives</h3><ul data-field="alternatives">${alternatives}</ul></section>` : ""}
  <section data-field="pools"><h3>${known ? "Comfort picks left by role" : "Next game"}</h3>
    <p>Fearless locks every pick for both teams. Bans expire after each game. ${after}</p>
    ${next && known ? poolTable(next, room) : ""}
  </section>
  ${record ? `<section><h3>First dragon and gold at 14:00</h3>${macroBlock(chosen, room)}</section>` : ""}
  ${refusals.length ? `<section><h3>${THIN}</h3><ul data-field="refusals">${refusals.map((r) => `<li>${esc(r)}. <small>${causes.get(r)!.join(", ")}</small></li>`).join("")}</ul></section>` : ""}
  ${room.locks.size ? `<section><h3>Fearless vault · ${room.locks.size} picks</h3><p>${[...room.locks].map(esc).join(", ")}</p></section>` : ""}
  <footer>${record ? `Invented ${renamed ? "rosters" : "teams"}, champions and games. The figures describe similar simulated drafts; they are not a prediction or a causal effect.` : `${isShowcase(series) ? "Example series. The pools, picks and results are made up." : "Teams, pools and results as entered by the coach."} ${RIOT_NOTICE}`}</footer>
</article>`;
  const document = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>WARGRAPH series prep · Game ${game.number}</title><style>${PRINT_CSS}</style></head><body>${body}</body></html>`;
  return { body, document, filename: `wargraph-series-prep-g${game.number}-${chosen.letter ?? "draft"}.html`, refusals };
}

const PRINT_CSS = `
body{margin:0;background:#fff;color:#141414;font:14px/1.5 -apple-system,system-ui,"Segoe UI",sans-serif}
.dossier-doc{max-width:820px;margin:0 auto;padding:40px 32px}
.kicker{font-size:12px;font-weight:600;color:#666}
h2{font-size:24px;line-height:1.2;margin:6px 0}
h3{font-size:16px;font-weight:650;margin:28px 0 8px;padding-top:14px;border-top:1px solid #e4e4e4}
.meta,.rosters{color:#555}
.line{font-size:20px;font-weight:650}
.wide{overflow-x:auto}
table{border-collapse:collapse;width:100%;font-size:13px;margin:6px 0}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #e9e9e9;vertical-align:top}
small{color:#666}
ul{padding-left:18px;margin:0}.note,footer{color:#666;font-size:12px}footer{margin-top:28px}
@media (max-width:600px){.dossier-doc{padding:20px 16px}table{font-size:12px}th,td{padding:4px 5px}}
@media print{.dossier-doc{padding:0}.wide{overflow:visible}}
`;
