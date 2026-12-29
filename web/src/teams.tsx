import { useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  ArrowRight,
  Plus,
  Check,
  ClipboardPaste,
  ArrowLeftRight,
} from "lucide-react";
import { ROLES, ROLE_LABEL } from "./champions.ts";
import { LEAGUE } from "./league.ts";
import { type Scout } from "./library.ts";
import { readNames } from "./search.ts";
import {
  addEarlier,
  current,
  done,
  newSeries,
  regulars,
  sideOf,
  type Edit,
  type Game,
  type Series,
  type Team,
} from "./series.ts";
import { Face, Lane, RegularsNote } from "./ui.tsx";
import { ChampionPicker, dateText, Modal, Choice, useDecision } from "./forms.tsx";

import { motion } from "motion/react";
import { Button } from "./components/ui/button.tsx";
import { Input } from "./components/ui/input.tsx";
import { Command, CommandInput, CommandList, CommandItem } from "./components/ui/command.tsx";
import { cn } from "./lib/utils.ts";
export function Assignment({
  game: g,
  teams,
  change,
}: {
  game: Game;
  teams: Team[];
  change: (g: Game) => void;
}) {
  function set(patch: Partial<Game>) {
    change({ ...g, ...patch });
  }

  const choices = teams.map((team, i): [string, string] => [String(i), team.name]);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid min-w-0 gap-1.5">
        First Selection
        <Choice
          label="First Selection"
          value={String(g.selection ?? "later")}
          choices={[["later", "Decide later"], ...choices]}
          onChange={(v) => set({ selection: v === "later" ? null : v === "0" ? 0 : 1 })}
        />
      </label>
      {g.selection !== null && (
        <label className="grid min-w-0 gap-1.5">
          First choice
          <Choice
            label="First choice"
            value={g.choice}
            choices={[
              ["order", "Pick order"],
              ["side", "Map side"],
            ]}
            onChange={(v) => set({ choice: v === "side" ? "side" : "order" })}
          />
        </label>
      )}
      <label className="grid min-w-0 gap-1.5">
        Blue side
        <Choice
          label="Blue side"
          value={g.blueTeam}
          choices={choices}
          onChange={(v) => {
            const a = v === "0";
            set({
              blueTeam: a ? "0" : "1",
              redTeam: a ? "1" : "0",
              firstPick: g.firstPick === "blue" ? "red" : "blue",
            });
          }}
        />
      </label>
      <label className="grid min-w-0 gap-1.5">
        First pick
        <Choice
          label="First pick"
          value={g.firstPick}
          choices={teams.map((t, i) => [sideOf(g, i), t.name])}
          onChange={(v) => set({ firstPick: v === "blue" ? "blue" : "red" })}
        />
      </label>
    </div>
  );
}

function TeamPicker({ data, close, pick }: { data: Scout; close: () => void; pick: (name: string) => void }) {
  const [q, set] = useState("");
  const key = q.trim().toLowerCase();
  const teams = data.teams.filter((t) =>
    [t, data.tag(t), ...data.team(t).players.map((p) => p.name)].some((v) => v.toLowerCase().includes(key)),
  );
  const exact = key && teams.find((t) => t.toLowerCase() === key || data.tag(t).toLowerCase() === key);
  return (
    <Modal title="Choose a team" close={close}>
      <Command shouldFilter={false}>
        <CommandInput
          value={q}
          onValueChange={set}
          maxLength={48}
          aria-label="Search teams or players"
          placeholder="Search teams or players"
        />
        <CommandList className="max-h-[55dvh] pt-1">
          {(exact ? [exact, ...teams.filter((n) => n !== exact)] : teams).map((t) => (
            <CommandItem
              key={t}
              value={t}
              data-team={t}
              onSelect={() => pick(t)}
              className="gap-3 px-2 py-2.5"
            >
              <span className="w-11 shrink-0 rounded-md bg-primary/10 py-2 text-center font-mono text-xs font-medium text-primary">
                {data.tag(t)}
              </span>
              <span>
                <b className="block">{t}</b>
                <span className="text-xs text-muted-foreground">
                  {data
                    .team(t)
                    .players.map((p) => p.name)
                    .join(" / ")}
                </span>
              </span>
            </CommandItem>
          ))}
          {key && !exact && (
            <CommandItem value={"add " + q} onSelect={() => pick(q.trim())}>
              <Plus /> Add {q.trim()}
            </CommandItem>
          )}
        </CommandList>
      </Command>
      <p className="text-xs">For a custom team, enter its name and choose Add.</p>
    </Modal>
  );
}
export function Setup({
  s,
  data,
  edit,
  scout,
  start,
}: {
  s: Series;
  data: Scout;
  edit: Edit;
  scout: (i: number) => void;
  start: (s: Series) => void;
}) {
  const [pick, set] = useState<number | null>(null);
  const [error, warn] = useState("");
  const [earlier, add] = useState<{ rows: string[]; winner: number }[]>([]);
  function submit() {
    try {
      if (s.teams[0].name.toLowerCase() === s.teams[1].name.toLowerCase())
        throw Error("Choose two different teams.");
      const series = newSeries(s.teams[0], s.teams[1], s.best);
      for (const { rows, winner } of earlier) {
        const picks = rows.map((row, i) => {
          const { names, unknown } = readNames(LEAGUE, row);
          if (unknown.length) throw Error("Couldn’t match " + unknown.join(", "));
          if (names.length !== 5)
            throw Error(
              "Game " +
                current(series).number +
                " needs five picks for " +
                s.teams[i].name +
                ". You’ve added " +
                names.length +
                ".",
            );
          return names;
        });
        addEarlier(series, picks, winner);
      }
      if (done(series)) throw Error("The earlier wins already decide this series.");
      Object.assign(current(series), { ...current(s), number: current(series).number });
      start(series);
    } catch (e) {
      warn((e as Error).message);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-[-.04em] sm:text-[32px]">New series</h1>
        <div className="flex shrink-0 rounded-xl border bg-card p-1">
          {([3, 5] as const).map((best) => (
            <button
              key={best}
              className="relative rounded-lg px-3 py-1.5 text-[13px] font-semibold text-muted-foreground hover:text-white aria-pressed:text-white"
              data-format={best}
              aria-pressed={s.best === best}
              onClick={() => {
                edit((t) => {
                  t.best = best;
                  t.notes = Array(best).fill("");
                });
                warn("");
              }}
            >
              {s.best === best && (
                <motion.span
                  layoutId="format"
                  className="absolute inset-0 rounded-lg bg-accent ring-1 ring-white/10"
                />
              )}
              <span className="relative">Best of {best}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:gap-5">
        {s.teams.map((t, i) => (
          <section className="min-w-0 overflow-hidden rounded-2xl border bg-card shadow-sm" key={i}>
            <div
              className={cn(
                "flex items-center justify-between gap-2 border-b bg-linear-to-br px-3 py-3 lg:px-6 lg:py-5",
                i ? "from-rival/10" : "from-ally/10",
              )}
            >
              <div className="min-w-0">
                <div className={cn("mb-1 text-[13px] font-medium", i ? "text-rival" : "text-ally")}>
                  {i ? "Opponent" : "Your team"}
                </div>
                <button
                  data-select-team={i}
                  className="flex max-w-full items-center gap-2 text-left text-lg leading-tight font-semibold tracking-[-.03em] hover:text-primary md:text-[27px]"
                  onClick={() => set(i)}
                >
                  {t.name}
                  <ChevronDown className="size-5 shrink-0 text-muted-foreground" />
                </button>
              </div>
              <span
                className={cn(
                  "hidden md:inline font-mono text-[26px] font-bold tracking-tighter opacity-70 sm:text-[32px]",
                  i ? "text-rival" : "text-ally",
                )}
              >
                {data.tag(t.name)}
              </span>
            </div>
            <div className="divide-y px-2.5 lg:px-6">
              {t.players.map((p, r) => {
                const pool = regulars(p);
                return (
                  <button
                    key={r}
                    className="group grid w-full grid-cols-[18px_1fr] items-center gap-1 py-2 text-left sm:grid-cols-[18px_1fr_auto] sm:py-3 lg:grid-cols-[94px_1fr_auto]"
                    onClick={() => scout(i)}
                  >
                    <span className="flex text-muted-foreground">
                      <Lane role={ROLES[r]} compact />
                    </span>
                    <strong className="min-w-0 pr-1 font-semibold group-hover:text-primary">
                      {p.name || "Add player"}
                    </strong>
                    <span className="col-span-full flex items-center -space-x-1 sm:col-auto lg:space-x-1">
                      {pool.slice(0, 4).map((n) => (
                        <Face key={n} name={n} size={29} className="size-6 lg:size-7" />
                      ))}
                      <span className="ml-1 inline-block w-6 text-right text-xs text-muted-foreground tabular-nums">
                        {pool.length > 4 ? "+" + (pool.length - 4) : ""}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
            <button
              className="flex w-full items-center justify-between gap-1 border-t px-3 py-3 text-xs font-medium text-primary hover:bg-white/5 sm:text-sm lg:px-6"
              data-scout={i}
              onClick={() => scout(i)}
            >
              {i ? "Scout opponent" : "Edit champion pools"}
              <ArrowRight size={16} />
            </button>
          </section>
        ))}
      </div>
      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row">
        <details className="group w-full flex-1 space-y-4 sm:max-w-2xl">
          <summary className="flex min-h-10 items-center gap-2 text-muted-foreground hover:text-white">
            Side, pick order &amp; earlier games <ChevronDown size={16} className="group-open:rotate-180" />
          </summary>
          <Assignment
            teams={s.teams}
            game={current(s)}
            change={(g) =>
              edit((t) => {
                t.games[0] = g;
              })
            }
          />
          {earlier.map(({ rows, winner }, n) => (
            <div key={n} className="space-y-3 rounded-xl border bg-card p-4">
              <div className="flex items-center justify-between">
                <b>Game {n + 1}</b>
                <Button variant="ghost" size="sm" onClick={() => add(earlier.filter((_, i) => i !== n))}>
                  Remove game
                </Button>
              </div>
              <p className="text-muted-foreground">Enter picks from Top to Support, separated by commas.</p>
              {rows.map((row, i) => (
                <label key={i} className="grid gap-1.5">
                  {s.teams[i].name}
                  <Input
                    value={row}
                    onChange={(e) => {
                      rows[i] = e.currentTarget.value;
                      add([...earlier]);
                    }}
                  />
                </label>
              ))}
              <label className="grid gap-1.5">
                Winner
                <Choice
                  label="Winner"
                  value={String(winner)}
                  choices={s.teams.map((t, i) => [String(i), t.name])}
                  onChange={(v) => {
                    earlier[n].winner = Number(v);
                    add([...earlier]);
                  }}
                />
              </label>
            </div>
          ))}
          {earlier.length < s.best - 1 && (
            <Button
              variant="outline"
              data-op="earlier"
              onClick={() => add([...earlier, { rows: ["", ""], winner: 0 }])}
            >
              <Plus />
              Add earlier game
            </Button>
          )}
        </details>
        <Button size="lg" className="max-sm:w-full" data-op="create" onClick={submit}>
          Create series <ArrowRight />
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-rival">
          {error}
        </p>
      )}
      {pick !== null && (
        <TeamPicker
          data={data}
          close={() => set(null)}
          pick={(name) => {
            edit((t) => {
              t.teams[pick] = data.team(name);
            });
            set(null);
            warn("");
          }}
        />
      )}
    </div>
  );
}

function Tendencies({ data, name }: { data: Scout; name: string }) {
  const groups = [0, 1, 2, 3, 4, 5].map((n) => ({ n, ...data.tendencies(name, n) })).filter((g) => g.games);
  if (!groups.length) return <p>No official match record for this team.</p>;
  return (
    <section className="mt-8 space-y-4">
      <h2 className="text-xl font-semibold tracking-tight">Draft tendencies</h2>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {groups.map((group) => (
          <article key={group.n} data-game={group.n} className="min-w-0 rounded-xl border bg-card p-4">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="text-base font-semibold">{group.n ? "Game " + group.n : "All games"}</h3>
              <span className="text-xs text-muted-foreground">
                {group.games} {group.games === 1 ? "game" : "games"}
              </span>
            </div>
            {(["bans", "picks"] as const).map((kind) => (
              <details key={kind} open className="group mt-3">
                <summary className="flex items-center justify-between py-1 text-[13px] font-medium text-muted-foreground">
                  {kind === "bans" ? "Most banned" : "Most picked"}
                  <ChevronDown className="size-4 group-open:rotate-180" />
                </summary>
                <div className="max-h-40 overflow-auto pr-2">
                  {group[kind].map((c) => (
                    <div
                      key={c.name}
                      className="flex items-center gap-2 py-1"
                      data-pool-stat={c.name}
                      data-stat-kind={kind}
                    >
                      <Face name={c.name} size={24} />
                      {c.name}
                      <div className="ml-auto w-1/4 rounded-full bg-white/5">
                        <div
                          className={cn("h-1 rounded-full", kind === "bans" ? "bg-rival" : "bg-ally")}
                          style={{ width: (100 * c.count) / group.games + "%" }}
                        />
                      </div>
                      <span className="w-14 text-right text-xs text-muted-foreground tabular-nums">
                        {c.count} of {group.games}
                      </span>
                    </div>
                  ))}
                </div>
              </details>
            ))}
          </article>
        ))}
      </div>
    </section>
  );
}
export function Teams({
  s,
  index,
  data,
  edit,
  back,
  action,
}: {
  s: Series;
  index: number;
  data: Scout;
  edit: Edit;
  back: () => void;
  action: string;
}) {
  const t = s.teams[index];
  const [team, pick] = useState(false),
    [selected, select] = useState<number | null>(null),
    [paste, open] = useState(false),
    [adding, add] = useState(false);
  const [message, set] = useState(""),
    [text, input] = useState("");
  const change = (fn: (t: Team) => void) => edit((copy) => fn(copy.teams[index]));
  const row = selected ?? 0,
    player = t.players[row];
  function toggle(name: string) {
    change((team) => {
      const p = team.players[row];
      if (regulars(p).includes(name)) {
        p.added = p.added.filter((c) => c !== name);
        if (p.regulars.includes(name)) p.removed.push(name);
      } else {
        p.removed = p.removed.filter((c) => c !== name);
        if (!p.regulars.includes(name)) p.added.push(name);
      }
    });
  }
  function pastePools() {
    const rows = text
      .split(/\r?\n/)
      .map((line) => readNames(LEAGUE, line.replace(/^(top|jungle|mid|bot|support)[:\t]\s*/i, "")));
    if (rows.slice(5).some((r) => r.names.length || r.unknown.length)) {
      set("Use up to five rows.");
      open(false);
      return;
    }
    const unknown = rows.flatMap((r) => r.unknown);
    let count = 0;
    change((t) =>
      rows.slice(0, 5).forEach(({ names }, i) => {
        const p = t.players[i];
        for (const name of names)
          if (!regulars(p).includes(name)) {
            p.removed = p.removed.filter((c) => c !== name);
            if (!p.regulars.includes(name)) p.added.push(name);
            count++;
          }
      }),
    );
    set("Added " + count + " champions." + (unknown.length ? " Couldn’t match " + unknown.join(", ") : ""));
    open(false);
    input("");
  }
  const stats = data.history(player.name);

  const [decide, prompt] = useDecision();
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <button
            className="flex items-center gap-2 text-left text-3xl font-semibold tracking-tight hover:text-primary"
            onClick={() => pick(true)}
          >
            {t.name}
            <ChevronDown size={20} />
          </button>
          <p className="mt-1 text-muted-foreground">
            {data.teams.includes(t.name)
              ? "LCS 2026" +
                (s.before ? " before " + dateText(s.before) : "") +
                " / " +
                data.tendencies(t.name).games +
                " games"
              : "Your champion pools"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" data-op="paste-pools" onClick={() => open(true)}>
            <ClipboardPaste />
            Paste champions
          </Button>
          <Button size="sm" data-op="back" onClick={back}>
            {action}
            <ArrowRight />
          </Button>
        </div>
      </div>
      <RegularsNote />
      {message && (
        <p role="status" className="text-primary">
          {message}
        </p>
      )}
      <div className="divide-y overflow-hidden rounded-xl border bg-card">
        {t.players.map((p, i) => {
          const pool = regulars(p);
          return (
            <button
              key={i}
              data-player={i}
              onClick={() => {
                select(i);
                add(false);
              }}
              className="grid w-full grid-cols-[78px_1fr_auto_14px] items-center gap-x-3 gap-y-2 px-4 py-3.5 text-left hover:bg-white/5 sm:grid-cols-[90px_120px_1fr_auto_16px] sm:px-5"
            >
              <span className="text-muted-foreground">
                <Lane role={ROLES[i]} />
              </span>
              <span>
                <b className="block">{p.name || "Add player"}</b>
                <span className="text-xs text-muted-foreground">
                  {data.history(p.name).reduce((a, c) => a + c.games, 0) || "No"} games
                </span>
              </span>
              <span className="flex flex-wrap gap-1.5 max-sm:order-last max-sm:col-span-full">
                {pool.map((n) => (
                  <Face key={n} name={n} size={32} className="size-6 sm:size-8" />
                ))}
              </span>
              <span className="text-xs text-muted-foreground">
                {pool.length ? pool.length + " regulars" : "Unknown"}
              </span>
              <ChevronRight size={16} />
            </button>
          );
        })}
      </div>
      {index === 1 && <Tendencies data={data} name={t.name} />}
      {team && (
        <TeamPicker
          data={data}
          close={() => pick(false)}
          pick={async (name) => {
            if (name.toLowerCase() === s.teams[1 - index].name.toLowerCase()) {
              set("Choose a different opponent.");
              pick(false);
              return;
            }
            if (
              !s.games.some((g) => g.actions.length) ||
              (await decide(
                "Replace this roster?",
                "This changes the champion pools throughout the series.",
                "Replace",
              ))
            )
              edit((c) => {
                c.teams[index] = data.team(name);
              });
            pick(false);
          }}
        />
      )}
      {prompt}
      {paste && (
        <Modal title="Paste champions" close={() => open(false)}>
          <p>
            One row per role in order. Separate champions with commas or tabs. Leave a blank line to skip a
            role.
          </p>
          <textarea
            className="rounded-lg border bg-background/50 p-3"
            aria-label="Champion rows"
            value={text}
            rows={6}
            onChange={(e) => input(e.currentTarget.value)}
            placeholder={"Top\nJungle\nMid\nBot\nSupport"}
          />
          <Button data-op="paste" onClick={pastePools}>
            Add champions
          </Button>
        </Modal>
      )}
      {selected !== null && (
        <Modal title={ROLE_LABEL[ROLES[row]] + " / " + (player.name || "Player")} close={() => select(null)}>
          <label className="grid gap-1.5">
            Swap player
            <Choice
              label="Swap player"
              value={data.players.includes(player.name) ? player.name : "custom"}
              choices={[["custom", "Custom player"], ...data.players.map((n): [string, string] => [n, n])]}
              onChange={(v) =>
                change((t) => {
                  t.players[row] = data.player(v === "custom" ? "" : v);
                })
              }
            />
          </label>
          {!data.players.includes(player.name) && (
            <label className="grid gap-1.5">
              Player name
              <Input
                maxLength={48}
                value={player.name}
                onChange={(e) => {
                  const name = e.currentTarget.value;
                  change((t) => {
                    t.players[row].name = name;
                  });
                }}
              />
            </label>
          )}
          <Button variant="outline" data-op="add-champ" onClick={() => add(!adding)}>
            {adding ? <ArrowLeftRight /> : <Plus />}
            {adding ? "Back to pool" : "Add champion"}
          </Button>
          {adding ? (
            <ChampionPicker
              select={(n) => {
                if (!regulars(player).includes(n)) toggle(n);
                add(false);
              }}
            />
          ) : (
            <div className="max-h-[45dvh] divide-y overflow-auto">
              {[...new Set([...player.added, ...stats.map((h) => h.champion), ...player.regulars])].map(
                (n) => {
                  const record = stats.find((h) => h.champion === n);
                  const on = regulars(player).includes(n);
                  return (
                    <button
                      key={n}
                      className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-accent"
                      aria-pressed={on}
                      data-toggle={n}
                      onClick={() => toggle(n)}
                    >
                      <Face name={n} />
                      <span>
                        {n}
                        <span className="block text-xs text-muted-foreground">
                          {player.added.includes(n) ? "Added by you · " : ""}
                          {record
                            ? record.games +
                              (record.games === 1 ? " game" : " games") +
                              " · last " +
                              dateText(record.last)
                            : "Coach pool"}
                        </span>
                      </span>
                      <span className="ml-auto flex items-center gap-1 text-xs">
                        {on ? (
                          <>
                            <Check size={16} className="text-success" /> Remove
                          </>
                        ) : (
                          <>
                            <Plus size={16} /> Add
                          </>
                        )}
                      </span>
                    </button>
                  );
                },
              )}
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
