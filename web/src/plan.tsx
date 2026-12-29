import { useState } from "preact/hooks";
import { ArrowRight, Plus, LockKeyhole, Printer, RotateCcw } from "lucide-preact";
import { ROLES, ROLE_LABEL, type Role } from "./champions.ts";
import { picksOf, locksBefore } from "./fearless.ts";
import {
  conflicts,
  counts,
  current,
  done,
  excludedFor,
  regulars,
  remaining,
  reopen,
  score,
  setKeep,
  sideOf,
  type Edit,
  type Game,
  type Series,
} from "./series.ts";
import { ChampionPicker, Face, Lane, Modal } from "./ui.tsx";
import { Assignment } from "./teams.tsx";

export function Plan({ s, edit, draft }: { s: Series; edit: Edit; draft: () => void }) {
  const g = current(s);
  const [slot, choose] = useState<{ game: number; role: Role } | null>(null);
  const [error, warn] = useState("");
  const [settings, set] = useState(false);
  const keeps = s.keeps.filter((k) => k.game === slot?.game && k.role === slot.role);
  const ended = done(s);
  const games = ended ? s.games.length : s.best;
  return (
    <div class="stack">
      <div class="between wrapRow">
        <div>
          <h2>
            {ended
              ? s.teams[seatWinner(g)].name +
                " won " +
                score(s)
                  .sort((a, b) => b - a)
                  .join("–")
              : "Series plan"}
          </h2>
          <p>{ended ? "Review the draft for each game." : "Choose a slot to keep a champion for that game."}</p>
        </div>
        {!ended && (
          <div class="row">
            {!g.actions.length && !g.drafts.length && (
              <button onClick={() => set(true)}>Side &amp; pick order</button>
            )}
            <button class="primary" data-op="draft" onClick={draft}>
              Draft Game {g.number}
              <ArrowRight />
            </button>
          </div>
        )}
      </div>
      <div class="planGrid" style={{ "--games": games }}>
        {Array.from({ length: games }, (_, i) => {
          const n = i + 1,
            game = s.games[i];
          const locked = locksBefore(s.games, n);
          for (const kept of s.keeps)
            if (kept.game < n && !s.games[kept.game - 1]?.winner && !conflicts(s, kept)) locked.add(kept.champion);
          const c = counts(s, locked).map((t) =>
            t.some((n) => n === null) ? "?" : t.reduce<number>((a, v) => a + (v ?? 0), 0),
          );
          const closed = Boolean(game?.winner);
          return (
            <article class={n === g.number && !ended ? "now" : ""}>
              <div class="eyebrow">
                {closed
                  ? s.teams[seatWinner(game)].name + " won"
                  : n === g.number
                    ? "Up next"
                    : n > Math.ceil(s.best / 2)
                      ? "If needed"
                      : "Planned"}
              </div>
              <h3>Game {n}</h3>
              {ROLES.map((role) => {
                const picked = game?.actions.find((a) => a.side === sideOf(game, 0) && a.role === role);
                const k = closed ? undefined : s.keeps.find((k) => k.game === n && k.role === role);
                const name = picked?.champion ?? k?.champion;
                const conflict = k && conflicts(s, k);
                return (
                  <button
                    class={conflict ? "collision" : ""}
                    data-slot={n + "-" + role}
                    disabled={closed || (!!picked && !k)}
                    onClick={() => {
                      choose({ game: n, role });
                      warn("");
                    }}
                  >
                    <Lane icon role={role} />
                    {name ? (
                      <>
                        <Face name={name} size={26} />
                        <b>{name}</b>
                        {conflict ? <span>Used</span> : !picked && <LockKeyhole />}
                      </>
                    ) : (
                      <>
                        <span>{ROLE_LABEL[role]}</span>
                        <Plus />
                      </>
                    )}
                  </button>
                );
              })}
              <small>
                Left · You {c[0]} / Them {c[1]}
              </small>
              <textarea
                rows={2}
                placeholder="Game notes"
                aria-label={"Notes for Game " + n}
                maxLength={160}
                value={s.notes[i]}
                onInput={(e) => {
                  const note = e.currentTarget.value;
                  edit((next) => {
                    next.notes[i] = note;
                  });
                }}
              />
              {closed && (
                <button
                  data-reopen={n}
                  onClick={() => {
                    if (
                      (i === s.games.length - 1 && !game.picksOnly) ||
                      confirm("Reopening clears later games and any picks-only entry for this game. Continue?")
                    ) {
                      edit((t) => reopen(t, i));
                      draft();
                    }
                  }}
                >
                  <RotateCcw />
                  Reopen
                </button>
              )}
            </article>
          );
        })}
      </div>
      {s.keeps.map((k) => {
        if (s.games[k.game - 1]?.winner) return null;
        const conflict = conflicts(s, k);
        return conflict ? (
          <div class="warning between wrapRow" role="alert">
            {conflict.team} {conflict.kind === "pick" ? "picked" : "banned"} {k.champion} in Game {conflict.game}.
            You planned it for Game {k.game}.
            <button
              onClick={() =>
                edit((t) => {
                  t.keeps = t.keeps.filter((v) => v.champion !== k.champion);
                })
              }
            >
              Remove from plan
            </button>
          </div>
        ) : null;
      })}
      {slot && (
        <Modal title={ROLE_LABEL[slot.role] + " · Game " + slot.game} close={() => choose(null)}>
          {keeps.map((k) => (
            <button
              onClick={() => {
                edit((t) => {
                  t.keeps = t.keeps.filter((v) => v.champion !== k.champion);
                });
                choose(null);
              }}
            >
              Remove {k.champion}
            </button>
          ))}
          <p>Keep for Game {slot.game}</p>
          {error && <p role="alert">{error}</p>}
          <ChampionPicker
            recommended={regulars(s.teams[0].players[ROLES.indexOf(slot.role)])}
            select={(champion) => {
              try {
                edit((t) => setKeep(t, { ...slot, champion }));
                choose(null);
              } catch (e) {
                warn((e as Error).message);
              }
            }}
          />
        </Modal>
      )}
      {settings && (
        <Modal title={"Game " + g.number} close={() => set(false)}>
          <Assignment
            teams={s.teams}
            game={g}
            change={(game) =>
              edit((t) => {
                t.games[g.number - 1] = game;
              })
            }
          />
          <button class="primary" onClick={() => set(false)}>
            Done
          </button>
        </Modal>
      )}
    </div>
  );
}
function seatWinner(g: Game) {
  return Number(g.winner === "blue" ? g.blueTeam : g.redTeam);
}
const fmt = (n: number | null) => n ?? "?";
export function Totals({ s, g = current(s), includeBans = true }: { s: Series; g?: Game; includeBans?: boolean }) {
  const total = counts(s, excludedFor(s, g, includeBans));
  return (
    <table class="totals">
      <thead>
        <tr>
          <th>Regulars left</th>
          {ROLES.map((r) => (
            <th>{ROLE_LABEL[r]}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {total.map((row, t) => (
          <tr>
            <th>{s.teams[t].name}</th>
            {row.map((n) => (
              <td class={n === 0 ? "zero" : ""}>{fmt(n)}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
function BriefPools({ s }: { s: Series }) {
  const pools = remaining(s, excludedFor(s));
  return (
    <table class="briefPools">
      <thead>
        <tr>
          <th>Regulars left</th>
          {s.teams.map((t) => (
            <th scope="col">{t.name}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {ROLES.map((role, r) => (
          <tr key={role}>
            <th scope="row">{ROLE_LABEL[role]}</th>
            {pools.map((team) => {
              const names = team[r];
              return (
                <td>
                  {names === null ? (
                    "Unknown"
                  ) : (
                    <>
                      <b>{names.length}</b>
                      {names.join(", ")}
                    </>
                  )}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
function BriefPicks({ s, game, actions }: { s: Series; game: Game; actions: Game["actions"] }) {
  return (
    <>
      {s.teams.map((team, t) => {
        const picks = picksOf(actions, sideOf(game, t));
        return (
          <div class="briefPicks" key={t}>
            <b>{team.name}</b>
            {picks.length
              ? ROLES.map((role) => {
                  const pick = picks.find((a) => a.role === role);
                  return (
                    pick && (
                      <span key={role}>
                        <small>{ROLE_LABEL[role]}</small> {pick.champion}
                      </span>
                    )
                  );
                })
              : "—"}
          </div>
        );
      })}
    </>
  );
}
export function Brief({ s, share }: { s: Series; share: () => void }) {
  const g = current(s);
  return (
    <div class="stack">
      <div class="between noPrint">
        <h2>Match brief</h2>
        <div class="row">
          <button onClick={share}>Copy link</button>
          <button class="primary" onClick={() => window.print()}>
            <Printer />
            Print / PDF
          </button>
        </div>
      </div>
      <article class={"brief" + (g.drafts.length >= 3 ? " dense" : "")}>
        <div class="between">
          <b>WARGRAPH</b>
          <span>
            Best of {s.best} · {score(s).join("–")}
          </span>
        </div>
        <h2>
          {s.teams[0].name} vs {s.teams[1].name}
        </h2>
        <BriefPools s={s} />
        <h3>Series plan</h3>
        {s.notes.map((note, i) => {
          const game = s.games[i];
          if (done(s) && !game) return null;
          const kept = s.keeps
            .filter((k) => !game?.winner && k.game === i + 1)
            .map((k) => ROLE_LABEL[k.role] + " " + k.champion + (conflicts(s, k) ? " (used)" : ""))
            .join(", ");
          return (
            <div class="briefLine">
              <b>
                Game {i + 1}
                {game?.winner ? " · " + (seatWinner(game) === 0 ? "W" : "L") : ""}
              </b>
              <div>
                {kept && <strong>Keep {kept}</strong>}
                {game && game.actions.length > 0 && <BriefPicks s={s} game={game} actions={game.actions} />}
                {note && <p>{note}</p>}
              </div>
            </div>
          );
        })}
        {g.drafts.length > 0 && (
          <>
            <h3>Game {g.number} drafts</h3>
            {g.drafts.map((d, i) => (
              <div class="briefLine">
                <b>Draft {String.fromCharCode(65 + i)}</b>
                <div>
                  <BriefPicks s={s} game={g} actions={d} />
                </div>
              </div>
            ))}
          </>
        )}
      </article>
    </div>
  );
}
