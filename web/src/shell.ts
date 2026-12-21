import { $, esc } from "./dom.ts";
import { teamLabel } from "./names.ts";
import { BEST_OF, futureGames, score } from "./scenario.ts";
import { SIGIL_DEFS } from "./sigils.ts";
import { ICON, MARK } from "./svg.ts";
import type { DeskActions, DeskView } from "./view.ts";

export function mountShell(app: HTMLElement, actions: DeskActions, askNewSeries: () => void) {
  app.innerHTML = `${SIGIL_DEFS}
  <header class="topbar">
    <a class="brand" href="/" aria-label="WARGRAPH home">${MARK}<span class="brand-word">WARGRAPH</span></a>
    <button type="button" class="series-btn" data-testid="series-switcher" popovertarget="series-menu" aria-haspopup="menu"><span class="series-now"></span>${ICON.chevron}</button>
    <div class="series-menu" id="series-menu" popover role="menu" aria-label="Series">
      <button type="button" role="menuitem" data-series="current"><small>Current matchup</small><b class="menu-teams"></b><span class="menu-state"></span></button>
      <button type="button" role="menuitem" data-series="new">New series</button>
      <button type="button" role="menuitem" data-series="starter">Starter series</button>
      <button type="button" role="menuitem" data-series="copy">Copy link</button>
      <p class="menu-note">Saved in this tab · use Copy link to open elsewhere.</p>
    </div>
    <ol class="pips" aria-label="Series games"></ol>
  </header>
  <div class="banner" data-testid="banner" role="status" hidden></div>
  <main class="desk">
    <section class="table" aria-label="Draft board">
      <div class="table-scroll">
        <div class="stephead"></div>
        <div class="board" data-testid="board"></div>
        <section class="cost" data-testid="cost" aria-label="Next-game cost"></section>
      </div>
      <div class="actions" data-testid="actions"></div>
    </section>
    <aside class="pool-dock"></aside>
  </main>
  <footer class="provenance"><p>Synthetic League of Legends draft desk. Teams, champions and games are invented.</p><nav aria-label="About"><a href="/results">Backtest</a><a href="/verified">Judges</a></nav></footer>`;

  const button = $<HTMLButtonElement>(".series-btn");
  const menu = $<HTMLElement>(".series-menu");
  menu.addEventListener("toggle", () => {
    const open = menu.matches(":popover-open");
    button.setAttribute("aria-expanded", String(open));
    if (!open) return;
    const at = button.getBoundingClientRect();
    menu.style.top = `${at.bottom + 6}px`;
    menu.style.left = `${Math.max(8, Math.min(at.left, window.innerWidth - menu.offsetWidth - 8))}px`;
  });
  menu.addEventListener("click", (ev) => {
    const choice = (ev.target as HTMLElement).closest<HTMLElement>("[data-series]")?.dataset.series;
    if (!choice) return;
    menu.hidePopover();
    if (choice === "current") actions.openGame(null);
    if (choice === "new") askNewSeries();
    if (choice === "starter") actions.starter();
    if (choice === "copy") actions.copyLink();
  });
  $(".pips").addEventListener("click", (ev) => {
    const game = (ev.target as HTMLElement).closest<HTMLElement>("[data-game]")?.dataset.game;
    if (game) actions.openGame(Number(game));
  });
  $(".banner").addEventListener("click", (ev) => {
    const action = (ev.target as HTMLElement).closest<HTMLElement>("[data-action]")?.dataset.action;
    if (action === "adopt-shared") actions.adoptShared();
    if (action === "leave-shared") actions.leaveShared();
  });
}

function pips(view: DeskView): string {
  const { series, room } = view;
  const shown = room.game.number;
  const current = (n: number) => (n === shown ? ' aria-current="true"' : "");
  const done = series.finishedGames.map((g) => {
    const winner = teamLabel(series, g.winner === "blue" ? g.blueTeam : g.redTeam);
    return `<li><button type="button" class="pip done ${g.winner}" data-game="${g.number}"${current(g.number)} aria-label="Game ${g.number}, ${esc(winner.name)} won"><b>G${g.number}</b><span><i class="dot"></i>${esc(winner.tag)}</span></button></li>`;
  });
  const live = series.game
    ? [`<li><button type="button" class="pip live" data-game="${series.game.number}"${current(series.game.number)} aria-label="Game ${series.game.number}, drafting now"><b>G${series.game.number}</b><span>Now</span></button></li>`]
    : [];
  const future = futureGames(series).map((g) => `<li><span class="pip future${g.conditional ? " maybe" : ""}"><b>G${g.number}</b><span>${g.conditional ? "If needed" : "Next"}</span></span></li>`);
  const unplayed = [];
  for (let n = done.length + live.length + future.length + 1; n <= BEST_OF; n++) unplayed.push(`<li><span class="pip future off"><b>G${n}</b><span>Not played</span></span></li>`);
  return [...done, ...live, ...future, ...unplayed].join("");
}

export function renderShell(view: DeskView) {
  const { series } = view;
  const a = teamLabel(series, series.teamA);
  const b = teamLabel(series, series.teamB);
  const tally = score(series).join("–");
  $(".series-now").innerHTML = `<span class="long">${esc(a.name)} vs ${esc(b.name)}</span><span class="short">${esc(a.tag)} vs ${esc(b.tag)}</span>`;
  $(".menu-teams").textContent = `${a.name} vs ${b.name}`;
  $(".menu-state").textContent = series.game ? `Game ${series.game.number} · ${tally}` : `Series complete · ${tally}`;
  $(".pips").innerHTML = pips(view);
  const banner = $<HTMLElement>(".banner");
  banner.hidden = !view.shared && view.unsaved === null;
  banner.innerHTML = view.shared
    ? `<span>Viewing a shared draft</span><button type="button" class="btn small" data-action="adopt-shared">Edit this draft</button><button type="button" class="btn small quiet" data-action="leave-shared" data-testid="leave-shared">Back to yours</button>`
    : `<span data-testid="unsaved">${esc(view.unsaved ?? "")}</span>`;
}
