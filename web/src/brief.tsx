import { Printer, Link2 } from "lucide-react";
import { Button } from "./components/ui/button.tsx";
import { ROLES, ROLE_LABEL } from "./champions.ts";
import { picksOf } from "./fearless.ts";
import {
  conflicts,
  current,
  done,
  excludedFor,
  remaining,
  score,
  sideOf,
  type Game,
  type Series,
} from "./series.ts";
import { seatWinner } from "./plan.tsx";
import { cn } from "./lib/utils.ts";

function BriefPools({ s }: { s: Series }) {
  const pools = remaining(s, excludedFor(s));
  return (
    <table className="my-5 w-full table-fixed text-left align-top print:my-2 [&_th]:py-1 [&_td]:py-2 print:[&_td]:py-[.25em] [&_tr]:border-b [&_td]:pr-1 [&_td]:align-top">
      <thead className="text-muted-foreground">
        <tr>
          <th className="w-[5em] sm:w-[8em] print:w-[7em]">Regulars left</th>
          {s.teams.map((t, i) => (
            <th key={i} scope="col">
              {t.name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {ROLES.map((role, r) => (
          <tr key={role}>
            <th scope="row" className="align-top">
              {ROLE_LABEL[role]}
            </th>
            {pools.map((team, i) => {
              const names = team[r];
              return (
                <td key={i}>
                  {names === null ? (
                    "Unknown"
                  ) : (
                    <>
                      <b className="mr-2 text-primary tabular-nums">{names.length}</b>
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
  return s.teams.map((team, t) => {
    const picks = picksOf(actions, sideOf(game, t));
    return (
      <div key={t} className="my-1 grid grid-cols-2 sm:block print:my-0 print:block">
        <b className="col-span-full mr-2 inline-block min-w-[5.5em]">{team.name}</b>
        {picks.length
          ? ROLES.map((role) => {
              const pick = picks.find((a) => a.role === role);
              return (
                pick && (
                  <span key={role} className="mr-2 inline-block">
                    <small className="text-[.9em] text-muted-foreground">{ROLE_LABEL[role]}</small>{" "}
                    {pick.champion}
                  </span>
                )
              );
            })
          : "—"}
      </div>
    );
  });
}
const line =
  "grid gap-1 border-t py-3 sm:grid-cols-[100px_1fr] print:break-inside-avoid print:grid-cols-[55pt_1fr] print:py-[.32em]";
const heading = "mt-4 mb-2 text-lg font-semibold print:my-1 print:text-[11pt]";
export function Brief({ s, share }: { s: Series; share: () => void }) {
  const g = current(s);
  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <h2 className="text-xl font-semibold tracking-tight">Match brief</h2>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={share}>
            <Link2 />
            Copy link
          </Button>
          <Button size="sm" onClick={() => window.print()}>
            <Printer />
            Print / PDF
          </Button>
        </div>
      </div>
      <article
        className={cn(
          "mx-auto max-w-5xl rounded-2xl border bg-card p-4 wrap-anywhere sm:p-8 print:rounded-none print:border-0 print:bg-white print:p-0 print:leading-[1.2]",
          g.drafts.length >= 3 ? "print:text-[8.5pt]" : "print:text-[10pt]",
        )}
      >
        <div className="flex items-center justify-between text-muted-foreground">
          <b>WARGRAPH</b>
          <span>
            Best of {s.best} · {score(s).join("–")}
          </span>
        </div>
        <h2 className="mt-3 text-2xl font-semibold tracking-tight print:mt-1 print:text-[16pt]">
          {s.teams[0].name} vs {s.teams[1].name}
        </h2>
        <BriefPools s={s} />
        <h3 className={heading}>Series plan</h3>
        {s.notes.map((note, i) => {
          const game = s.games[i];
          if (done(s) && !game) return null;
          const kept = s.keeps
            .filter((k) => !game?.winner && k.game === i + 1)
            .map((k) => ROLE_LABEL[k.role] + " " + k.champion + (conflicts(s, k) ? " (used)" : ""))
            .join(", ");
          return (
            <div className={line} key={i}>
              <b>
                Game {i + 1}
                {game?.winner ? " · " + (seatWinner(game) === 0 ? "W" : "L") : ""}
              </b>
              <div>
                {kept && <strong className="text-primary">Keep {kept}</strong>}
                {game && game.actions.length > 0 && <BriefPicks s={s} game={game} actions={game.actions} />}
                {note && (
                  <p className="whitespace-pre-line text-muted-foreground print:whitespace-normal">{note}</p>
                )}
              </div>
            </div>
          );
        })}
        {g.drafts.length > 0 && (
          <>
            <h3 className={heading}>Game {g.number} drafts</h3>
            {g.drafts.map((d, i) => (
              <div className={line} key={i}>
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
