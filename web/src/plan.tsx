import { useState } from "react";
import { ArrowRight, Plus, LockKeyhole, SlidersHorizontal, RotateCcw } from "lucide-react";
import { ROLES, ROLE_LABEL, type Role } from "./champions.ts";
import { locksBefore } from "./fearless.ts";
import {
  conflicts,
  counts,
  current,
  done,
  excludedFor,
  regulars,
  reopen,
  score,
  setKeep,
  sideOf,
  type Edit,
  type Game,
  type Series,
} from "./series.ts";
import { Face, Lane } from "./ui.tsx";
import { ChampionPicker, Modal, useDecision } from "./forms.tsx";
import { Assignment } from "./teams.tsx";

import { Button } from "./components/ui/button.tsx";
import { cn } from "./lib/utils.ts";
import { motion } from "motion/react";
export function Plan({ s, edit, draft }: { s: Series; edit: Edit; draft: () => void }) {
  const g = current(s);
  const [slot, choose] = useState<{ game: number; role: Role } | null>(null);
  const [error, warn] = useState("");
  const [settings, set] = useState(false);
  const keeps = s.keeps.filter((k) => k.game === slot?.game && k.role === slot.role);
  const ended = done(s);
  const games = ended ? s.games.length : s.best;

  const [decide, prompt] = useDecision();
  function removeKeep(name: string) {
    edit((t) => {
      t.keeps = t.keeps.filter((k) => k.champion !== name);
    });
  }
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">
            {ended
              ? s.teams[seatWinner(g)].name +
                " won " +
                score(s)
                  .sort((a, b) => b - a)
                  .join("–")
              : "Series plan"}
          </h2>
          <p className="mt-1 text-muted-foreground">
            {ended ? "Review the draft for each game." : "Choose a slot to keep a champion for that game."}
          </p>
        </div>
        {!ended && (
          <div className="flex flex-wrap gap-2">
            {!g.actions.length && !g.drafts.length && (
              <Button size="sm" variant="outline" onClick={() => set(true)}>
                <SlidersHorizontal />
                Side &amp; pick order
              </Button>
            )}
            <Button size="sm" data-op="draft" onClick={draft}>
              Draft Game {g.number}
              <ArrowRight />
            </Button>
          </div>
        )}
      </div>
      {s.keeps.map((k) => {
        if (s.games[k.game - 1]?.winner) return null;
        const conflict = conflicts(s, k);
        return (
          conflict && (
            <div
              key={k.champion}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-orange-300/10 px-4 py-3 text-orange-200"
              role="alert"
            >
              {conflict.team} {conflict.kind === "pick" ? "picked" : "banned"} {k.champion} in Game{" "}
              {conflict.game}. You planned it for Game {k.game}.
              <Button variant="outline" size="sm" onClick={() => removeKeep(k.champion)}>
                Remove from plan
              </Button>
            </div>
          )
        );
      })}
      <div
        className={cn(
          "grid gap-3 sm:grid-cols-2 md:grid-cols-3",
          games === 5 && "lg:grid-cols-5",
          games === 4 && "lg:grid-cols-4",
          games === 2 && "md:grid-cols-2",
        )}
      >
        {Array.from({ length: games }, (_, i) => {
          const n = i + 1,
            game = s.games[i];
          const locked = locksBefore(s.games, n);
          for (const kept of s.keeps)
            if (kept.game < n && !s.games[kept.game - 1]?.winner && !conflicts(s, kept))
              locked.add(kept.champion);
          const totals = counts(s, locked).map((t) =>
            t.some((n) => n === null) ? "?" : t.reduce<number>((a, v) => a + (v ?? 0), 0),
          );
          const closed = Boolean(game?.winner),
            active = n === g.number && !ended;
          return (
            <article
              key={n}
              className={cn(
                "min-w-0 rounded-xl border bg-card p-3 xl:p-4",
                active && "border-primary/50 bg-linear-to-b from-primary/8 to-card shadow-lg",
              )}
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-1">
                <h3 className="text-lg font-semibold tracking-tight">Game {n}</h3>
                <span
                  className={cn(
                    "text-xs text-muted-foreground",
                    active && "text-primary",
                    closed && "text-success",
                  )}
                >
                  {closed
                    ? s.teams[seatWinner(game)].name + " won"
                    : active
                      ? "Up next"
                      : n > Math.ceil(s.best / 2)
                        ? "If needed"
                        : "Planned"}
                </span>
              </div>
              <div className="space-y-1.5">
                {ROLES.map((role) => {
                  const picked = game?.actions.find((a) => a.side === sideOf(game, 0) && a.role === role);
                  const k = closed ? undefined : s.keeps.find((k) => k.game === n && k.role === role);
                  const name = picked?.champion ?? k?.champion;
                  const conflict = k && conflicts(s, k);
                  return (
                    <button
                      key={role}
                      data-slot={n + "-" + role}
                      disabled={closed || (!!picked && !k)}
                      aria-label={[ROLE_LABEL[role], "Game " + n, name ?? "Add champion"].join(", ")}
                      onClick={() => {
                        choose({ game: n, role });
                        warn("");
                      }}
                      className={cn(
                        "flex min-h-11 w-full items-center gap-2 rounded-lg border border-dashed bg-background/30 px-2.5 py-1 text-left text-[13px] text-muted-foreground transition enabled:hover:border-primary/60 enabled:hover:bg-primary/10 enabled:hover:text-white",
                        name && "border-solid bg-white/5 text-white",
                        conflict && "border-rival/40 text-rival",
                      )}
                    >
                      <span className="flex text-muted-foreground">
                        <Lane role={role} icon />
                      </span>
                      {name ? (
                        <motion.span
                          key={name}
                          initial={{ opacity: 0, y: 3 }}
                          animate={{ opacity: 1, y: 0 }}
                          className="flex min-w-0 flex-1 items-center gap-2"
                        >
                          <Face name={name} size={26} />
                          <b>{name}</b>
                          {conflict ? (
                            <span className="ml-auto">Used</span>
                          ) : (
                            !picked && <LockKeyhole className="ml-auto size-3.5 shrink-0 text-primary" />
                          )}
                        </motion.span>
                      ) : (
                        <>
                          {ROLE_LABEL[role]}
                          <Plus className="ml-auto size-4" />
                        </>
                      )}
                    </button>
                  );
                })}
              </div>
              <div className="my-3 flex justify-between text-xs tabular-nums">
                <span className="text-ally">You {totals[0]}</span>
                <span className="text-rival">Them {totals[1]}</span>
              </div>
              <textarea
                rows={2}
                placeholder="Game notes"
                aria-label={"Notes for Game " + n}
                maxLength={160}
                value={s.notes[i]}
                className="block min-h-16 w-full resize-y rounded-lg border bg-background/40 p-2 text-[13px] placeholder:text-muted-foreground/80"
                onChange={(e) => {
                  const note = e.currentTarget.value;
                  edit((next) => {
                    next.notes[i] = note;
                  });
                }}
              />
              {closed && (
                <Button
                  variant="outline"
                  className="mt-2 w-full"
                  size="sm"
                  data-reopen={n}
                  onClick={async () => {
                    if (
                      (i === s.games.length - 1 && !game.picksOnly) ||
                      (await decide(
                        "Reopen Game " + n + "?",
                        "Reopening clears later games and any picks-only entry for this game.",
                        "Reopen",
                      ))
                    ) {
                      edit((t) => reopen(t, i));
                      draft();
                    }
                  }}
                >
                  <RotateCcw />
                  Reopen
                </Button>
              )}
            </article>
          );
        })}
      </div>
      <p className="text-[13px] text-muted-foreground">
        Totals count regulars left across all five roles going into each game. Earlier keeps count as picks
        until you finish that game.
      </p>
      {slot && (
        <Modal
          title={"Keep for Game " + slot.game + " / " + ROLE_LABEL[slot.role]}
          close={() => choose(null)}
        >
          {keeps.map((k) => (
            <Button
              key={k.champion}
              variant="outline"
              onClick={() => {
                removeKeep(k.champion);
                choose(null);
              }}
            >
              Remove {k.champion}
            </Button>
          ))}
          {error && (
            <p role="alert" className="text-rival">
              {error}
            </p>
          )}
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
        <Modal title={"Side & pick order / Game " + g.number} close={() => set(false)}>
          <Assignment
            teams={s.teams}
            game={g}
            change={(game) =>
              edit((t) => {
                t.games[g.number - 1] = game;
              })
            }
          />
          <Button onClick={() => set(false)}>Done</Button>
        </Modal>
      )}
      {prompt}
    </div>
  );
}

export function seatWinner(g: Game) {
  return Number(g.winner === "blue" ? g.blueTeam : g.redTeam);
}
export function Totals({
  s,
  g = current(s),
  includeBans = true,
}: {
  s: Series;
  g?: Game;
  includeBans?: boolean;
}) {
  const total = counts(s, excludedFor(s, g, includeBans));
  return (
    <div className="@container">
      <table className="w-full table-fixed text-center text-xs tabular-nums sm:text-[13px] [&_th]:font-medium [&_td]:py-1">
        <thead className="text-muted-foreground">
          <tr>
            <th className="w-[28%] text-left">Regulars left</th>
            {ROLES.map((r) => (
              <th key={r} aria-label={ROLE_LABEL[r]}>
                <span className="@[340px]:hidden">{r}</span>
                <span className="hidden @[340px]:inline">{ROLE_LABEL[r]}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {total.map((row, t) => (
            <tr key={t}>
              <th className="text-left">{s.teams[t].name}</th>
              {row.map((n, i) => (
                <td key={i} className={n === 0 ? "text-rival" : ""}>
                  {n ?? "?"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
