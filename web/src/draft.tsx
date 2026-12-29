import { useWindowKey } from "./shared-hooks/use-window-key.ts";
import { useState, useRef, useMemo } from "react";
import {
  ChevronRight,
  Play,
  Ban,
  Plus,
  Check,
  Trash2,
  Keyboard,
  ChevronDown,
  Undo2,
  Redo2,
  ArrowLeftRight,
  GitCompareArrows,
  AlertTriangle,
} from "lucide-react";
import { ROLES, ROLE_LABEL, type Role } from "./champions.ts";
import { LEAGUE } from "./league.ts";
import { DRAFT_ORDER, picksOf, type Action } from "./fearless.ts";
import { type Library, type Scout } from "./library.ts";
import {
  current,
  done,
  finish,
  options,
  play,
  regulars,
  score,
  seatOf,
  sideOf,
  turn,
  type Edit,
  type Game,
  type Loss,
  type Series,
} from "./series.ts";
import { Face, Lane, Tip, RegularsNote } from "./ui.tsx";
import { Modal, SearchBox, IconButton, Choice } from "./forms.tsx";
import { Totals } from "./plan.tsx";
import { matches } from "./search.ts";

import { Button } from "./components/ui/button.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "./components/ui/popover.tsx";
import { motion } from "motion/react";
import { cn } from "./lib/utils.ts";

function Losses({ losses }: { losses: Loss[] }) {
  return (
    <span className="flex flex-wrap gap-x-2 tabular-nums">
      {losses.length ? (
        losses.map((l) => (
          <span
            className="whitespace-nowrap"
            key={l.role}
            data-loss={l.role}
            data-before={l.left}
            data-after={l.left - 1}
          >
            {ROLE_LABEL[l.role]} {l.left}→{l.left - 1}
          </span>
        ))
      ) : (
        <span className="text-muted-foreground/60">—</span>
      )}
    </span>
  );
}

const savedName = (i: number) => "Draft " + String.fromCharCode(i + 65);
function Compare({
  s,
  edit,
  close,
  resetRedo,
}: {
  s: Series;
  edit: Edit;
  close: () => void;
  resetRedo: () => void;
}) {
  const g = current(s);
  return (
    <Modal
      title={"Compare drafts / Game " + g.number}
      close={close}
      className={cn("sm:max-w-4xl", g.drafts.length >= 2 && "xl:max-w-[1216px]")}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-muted-foreground">
          {g.number === s.best ? "Regulars left in this draft" : "Regulars left for the next game"}
        </p>
        {g.drafts.length < 6 && (
          <Button
            size="sm"
            data-op="save-draft"
            onClick={() =>
              edit((t) => {
                const game = current(t);
                game.drafts.push(structuredClone(game.actions));
              })
            }
          >
            <Plus />
            Save as {savedName(g.drafts.length)}
          </Button>
        )}
      </div>
      <div className={cn("grid items-start gap-3 md:grid-cols-2", g.drafts.length >= 2 && "xl:grid-cols-3")}>
        {[g.actions, ...g.drafts].map((actions, i) => (
          <motion.article
            key={i}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            className={cn(
              "min-w-0 space-y-3 rounded-xl border bg-background/40 p-3 sm:p-4",
              !i && "border-primary/50",
            )}
            data-comparison={i}
          >
            <h3 className="flex items-center justify-between border-b pb-3 text-base font-semibold">
              {i ? savedName(i - 1) : "Current"}
              <span className="text-xs font-medium text-muted-foreground">
                {actions.length} / {DRAFT_ORDER.length}
              </span>
            </h3>
            {s.teams.map((team, t) => (
              <div key={t} className="space-y-1.5">
                <b>{team.name}</b>
                <div className="flex flex-wrap items-center gap-1">
                  {picksOf(actions, sideOf(g, t)).map((a) => (
                    <Tip text={a.champion} key={a.champion}>
                      <span>
                        <Face name={a.champion} size={30} />
                      </span>
                    </Tip>
                  ))}
                  {!picksOf(actions, sideOf(g, t)).length && (
                    <span className="text-muted-foreground">No picks yet</span>
                  )}
                </div>
                <div className="text-xs text-muted-foreground">
                  Bans /{" "}
                  {actions
                    .filter((a) => a.kind === "ban" && a.side === sideOf(g, t))
                    .map((a) => a.champion)
                    .join(", ") || "—"}
                </div>
              </div>
            ))}
            <div className="border-t pt-3">
              <Totals s={s} g={{ ...g, actions }} includeBans={g.number === s.best} />
            </div>
            {i > 0 && (
              <div className="flex items-center justify-between">
                <Button
                  variant="outline"
                  size="sm"
                  data-op="swap-draft"
                  onClick={() => {
                    edit((t) => {
                      const game = current(t);
                      [game.drafts[i - 1], game.actions] = [game.actions, game.drafts[i - 1]];
                    });
                    resetRedo();
                    close();
                  }}
                >
                  <ArrowLeftRight />
                  Swap with current
                </Button>
                <IconButton
                  label="Delete draft"
                  onClick={() => edit((t) => current(t).drafts.splice(i - 1, 1))}
                >
                  <Trash2 />
                </IconButton>
              </div>
            )}
          </motion.article>
        ))}
        {!g.drafts.length && (
          <p className="self-stretch rounded-xl border border-dashed p-6 text-muted-foreground">
            Save this draft, then try a different pick to compare what each team has left.
          </p>
        )}
      </div>
    </Modal>
  );
}

function Board({ s, swap }: { s: Series; swap: (a: Action) => void }) {
  const g = current(s);
  return (
    <div className="grid grid-cols-2 gap-2 sm:gap-3">
      {s.teams.map((team, i) => {
        const side = sideOf(g, i);
        const list = g.actions.filter((a) => a.side === side);
        const bans = list.filter((a) => a.kind === "ban");
        const active = turn(g)?.side === side;
        return (
          <div
            key={i}
            className={cn(
              "min-w-0 overflow-hidden rounded-xl border bg-card",
              active && (side === "blue" ? "border-ally/45" : "border-rival/45"),
            )}
          >
            <div
              className={cn(
                "flex items-center justify-between gap-1 border-b bg-linear-to-r px-2.5 py-3 sm:px-4",
                side === "blue" ? "from-ally/10" : "from-rival/10",
              )}
            >
              <strong className="text-base tracking-tight">{team.name}</strong>
              <span
                className={cn("text-xs font-medium capitalize", side === "blue" ? "text-ally" : "text-rival")}
              >
                {side}
              </span>
            </div>
            <div className="divide-y px-2.5 sm:px-3">
              {ROLES.map((role, r) => {
                const pick = list.find((a) => a.role === role);
                return (
                  <button
                    key={role}
                    data-role={i + "-" + role}
                    disabled={!pick || done(s)}
                    onClick={() => pick && swap(pick)}
                    className="flex min-h-[50px] w-full items-center gap-2 py-1 text-left enabled:hover:bg-white/5 sm:gap-3"
                  >
                    {pick ? (
                      <motion.span initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>
                        <Face name={pick.champion} size={34} />
                      </motion.span>
                    ) : (
                      <span className="grid size-[34px] shrink-0 place-items-center rounded-lg border border-dashed bg-white/[.02] text-muted-foreground">
                        <Lane role={role} icon />
                      </span>
                    )}
                    <span className="flex min-w-0 flex-col">
                      <b className="text-[13px] font-semibold sm:text-sm">
                        {pick?.champion || team.players[r].name || ROLE_LABEL[role]}
                      </b>
                      <span className="text-xs text-muted-foreground">
                        {pick && team.players[r].name ? team.players[r].name + " / " : ""}
                        {ROLE_LABEL[role]}
                      </span>
                    </span>
                    {pick && (
                      <ArrowLeftRight className="ml-auto hidden size-3.5 text-muted-foreground sm:block" />
                    )}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-1.5 border-t bg-black/10 p-2.5 sm:gap-2 sm:px-3">
              <Ban size={14} className="mr-auto hidden shrink-0 text-muted-foreground sm:block" />
              {ROLES.map((_, r) => {
                const ban = bans[r];
                return (
                  <span
                    key={r}
                    className="relative aspect-square max-w-8 min-w-0 flex-1 overflow-hidden rounded-md border bg-white/[.03]"
                  >
                    {ban && (
                      <Tip text={ban.champion}>
                        <span>
                          <Face name={ban.champion} size={30} className="w-full opacity-75" />
                        </span>
                      </Tip>
                    )}
                    <span
                      className={cn(
                        "pointer-events-none absolute inset-x-0 top-1/2 -rotate-45 border-t",
                        ban && "border-rival",
                      )}
                    />
                  </span>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
function Shortcuts() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button aria-label="Draft shortcuts" variant="ghost" size="icon-sm" className="hidden sm:inline-flex">
          <Keyboard />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="space-y-3 text-sm">
        <h3 className="font-semibold">Draft shortcuts</h3>
        {[
          ["Search", "/"],
          ["Preview", "↑ ↓"],
          ["Confirm", "Enter"],
          ["Clear", "Esc"],
          ["Undo", "⌘ / Ctrl Z"],
          ["Redo", "⌘ / Ctrl ⇧ Z"],
        ].map(([name, key]) => (
          <div key={name} className="flex justify-between">
            <span>{name}</span>
            <kbd className="text-xs text-muted-foreground">{key}</kbd>
          </div>
        ))}
      </PopoverContent>
    </Popover>
  );
}
function who(s: Series, g: Game, a: Pick<Action, "side" | "kind">) {
  return s.teams[seatOf(g, a.side)].name;
}
export function Draft({
  s,
  edit,
  plan,
  data,
  lib,
  replaying,
  showResult,
  advance,
  modalOpen = false,
}: {
  s: Series;
  edit: Edit;
  plan: () => void;
  data: Scout;
  lib: Library;
  replaying: boolean;
  showResult: () => void;
  advance: (game: number, step: number) => void;
  modalOpen?: boolean;
}) {
  const g = current(s),
    step = turn(g);
  const searchRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const [redo, setRedo] = useState<Action[]>([]);

  const [q, set] = useState(""),
    [selected, select] = useState(""),
    [hover, preview] = useState("");

  const [filter, show] = useState("All"),
    [sort, order] = useState("them"),
    [compare, open] = useState(() =>
      Boolean(g.drafts.length && new URLSearchParams(location.hash.slice(1)).get("line")),
    ),
    [swap, target] = useState<Action | null>(null),
    [confirm, ask] = useState(false);
  const [stolen, alert] = useState("");
  const locked = s.games.flatMap((game) =>
    game.actions.filter((a) => game === g || a.kind === "pick").map((a) => ({ ...a, game })),
  );
  const all = useMemo(() => options(s), [s]);
  const frequency = new Map<string, number>();
  for (const team of s.teams)
    for (const p of team.players)
      for (const c of data.history(p.name))
        frequency.set(c.champion, (frequency.get(c.champion) ?? 0) + c.games);
  const played = (name: string) => frequency.get(name) ?? 0;
  const hits = matches(LEAGUE, q);
  const filtered = all.filter((c) => {
    if (q) return hits.some((h) => h.champion.name === c.name);
    if (filter === "All") return true;
    if (filter === "Regulars") return c.losses.some((r) => r.length);
    const r = filter as Role;
    return (
      c.role === r ||
      c.flex.includes(r) ||
      s.teams.some((t) => regulars(t.players[ROLES.indexOf(r)]).includes(c.name))
    );
  });
  const rank = (name: string) => hits.find((h) => h.champion.name === name)!.rank;
  filtered.sort((a, b) =>
    q
      ? rank(a.name) - rank(b.name)
      : sort === "us"
        ? a.cost[0] - b.cost[0]
        : sort === "played"
          ? played(b.name) - played(a.name)
          : 0,
  );
  const record = lib.featured.replay[g.number - 1];
  const next = record?.actions[g.actions.length];
  const focus =
    filtered.find((c) => c.name === (selected || hover || (!q && replaying ? next?.champion : ""))) ??
    filtered[0];
  const unavailable = q ? locked.filter((a) => hits.some((h) => h.champion.name === a.champion)) : [];
  const blocked =
    !selected && unavailable.some((a) => hits.some((h) => h.rank === 0 && h.champion.name === a.champion));
  const last = g.number === s.best;
  const keep = s.keeps.find((k) => k.champion === focus?.name && k.game > g.number && step?.kind === "pick");
  const actor = step ? who(s, g, step) : "";
  function clear() {
    set("");
    select("");
    preview("");
    ask(false);
    alert("");
  }
  function commit() {
    if (!focus || !step || blocked || modalOpen) return;
    if (keep && !confirm) {
      select(focus.name);
      ask(true);
      return;
    }
    edit((copy) => play(copy, focus.name));
    setRedo([]);
    clear();
    if (keep) alert(actor + " took " + keep.champion + ". Update Game " + keep.game + " in the plan.");
  }
  function undo() {
    if (!g.actions.length) return;
    clear();
    if (replaying) {
      advance(g.number, g.actions.length - 1);
    } else {
      const lastAction = g.actions[g.actions.length - 1];
      if (lastAction) setRedo((stack) => [...stack, lastAction]);
      edit((t) => current(t).actions.pop());
    }
  }
  function redoAction() {
    clear();
    if (replaying) {
      if (record && g.actions.length < record.actions.length) {
        advance(g.number, g.actions.length + 1);
      }
    } else {
      const nextAction = redo[redo.length - 1];
      if (!nextAction) return;
      setRedo((stack) => stack.slice(0, -1));
      edit((t) => play(t, nextAction.champion, nextAction.role));
    }
  }
  function move(game: number, n: number) {
    clear();
    setRedo([]);
    show("All");
    advance(game, n);
  }

  useWindowKey((e: KeyboardEvent) => {
    if (e.key === "Enter" && e.repeat) {
      e.preventDefault();
      return;
    }
    if (e.defaultPrevented || e.isComposing || done(s) || confirm || compare || swap || modalOpen) return;
    const el = e.target;
    if (
      !(el instanceof HTMLElement) ||
      el.closest('textarea,select,[role="dialog"],[role="combobox"],[role="listbox"],[contenteditable]')
    )
      return;
    const input = el instanceof HTMLInputElement;
    const key = e.key.toLowerCase();
    if (e.metaKey || e.ctrlKey) {
      if (input && el.value) return;
      if (key === "z" || (key === "y" && e.ctrlKey && !e.metaKey && !e.shiftKey)) {
        e.preventDefault();
        if (e.shiftKey || key === "y") redoAction();
        else undo();
      }
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      clear();
      return;
    }
    if (e.key === "/" && !input) {
      e.preventDefault();
      searchRef.current?.focus();
      return;
    }
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && focus) {
      e.preventDefault();
      const i = filtered.indexOf(focus);
      const name =
        filtered[Math.max(0, Math.min(filtered.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))].name;
      searchRef.current?.focus({ preventScroll: true });
      select(name);
      preview("");
      optionRefs.current.get(name)?.scrollIntoView({ block: "nearest" });
      return;
    }
    if (
      e.key === "Enter" &&
      (el === searchRef.current || el === document.body || el.matches('[data-option][aria-pressed="true"]'))
    ) {
      e.preventDefault();
      commit();
    }
  });
  const grid =
    "grid w-full grid-cols-[1.12fr_1fr_1fr_40px] items-center gap-1 px-2 text-left text-xs sm:grid-cols-[1.2fr_1fr_1fr_46px] sm:gap-3 sm:px-3 sm:text-[13px]";
  return (
    <div className="space-y-3">
      {replaying && !done(s) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/25 bg-primary/8 px-3 py-2">
          <div className="flex items-center gap-1">
            <span className="mr-2 flex items-center gap-2 font-semibold text-primary">
              <Play size={14} /> Replay
            </span>
            {lib.featured.replay.map((game) => (
              <Button
                variant={game.number === g.number ? "secondary" : "ghost"}
                className="px-2"
                size="sm"
                key={game.number}
                aria-pressed={g.number === game.number}
                onClick={() => move(game.number, 0)}
              >
                G{game.number}
              </Button>
            ))}
          </div>
          {next && (
            <div className="hidden items-center gap-4 text-xs xl:flex">
              {all
                .find((c) => c.name === next.champion)
                ?.losses.map((losses, t) =>
                  losses.length ? (
                    <div key={t} className="flex items-center gap-2">
                      <span className="text-muted-foreground">{s.teams[t].name}</span>
                      <Losses losses={losses} />
                    </div>
                  ) : null,
                )}
            </div>
          )}
          <Button
            size="sm"
            className="max-w-full max-sm:w-full"
            data-op="next"
            onClick={() =>
              next
                ? move(g.number, g.actions.length + 1)
                : g.number < s.best
                  ? move(g.number + 1, 0)
                  : showResult()
            }
          >
            {next ? (
              <>
                <Face name={next.champion} size={22} />
                {actor} · {next.kind} {next.champion}
              </>
            ) : g.number < s.best ? (
              "Next game"
            ) : (
              "Show result"
            )}
            <ChevronRight />
          </Button>
        </div>
      )}
      <div className="grid gap-x-5 gap-y-3 lg:grid-cols-[minmax(0,.88fr)_minmax(0,1.12fr)] lg:grid-rows-[auto_1fr]">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold tracking-tight">Game {g.number}</h2>
          {!done(s) && (
            <div className="flex items-center gap-1">
              <Button
                variant="outline"
                size="sm"
                className="mr-1"
                data-op="compare"
                onClick={() => open(true)}
              >
                <GitCompareArrows /> Compare drafts
              </Button>
              <Shortcuts />
              <IconButton data-op="undo" label="Undo" disabled={!g.actions.length} onClick={undo}>
                <Undo2 />
              </IconButton>
              <IconButton
                data-op="redo"
                label="Redo"
                disabled={replaying ? !record || g.actions.length >= record.actions.length : !redo.length}
                onClick={redoAction}
              >
                <Redo2 />
              </IconButton>
            </div>
          )}
        </div>
        <div className="min-w-0 space-y-3 max-lg:order-last lg:col-start-1 lg:row-start-2">
          <Board s={s} swap={target} />
          <div className="rounded-xl border bg-card px-3 py-2.5">
            <Totals s={s} />
            <RegularsNote />
          </div>
          {g.actions.length > 0 && (
            <details data-history className="group">
              <summary className="flex items-center justify-between gap-2 rounded-lg py-1.5 text-muted-foreground hover:text-white">
                Draft history{" "}
                <span className="ml-auto font-mono text-xs">
                  {g.actions.length} / {DRAFT_ORDER.length}
                </span>
                <ChevronDown size={16} className="group-open:rotate-180" />
              </summary>
              <div className="divide-y">
                {g.actions.map((a, i) => (
                  <div key={i} className="flex items-center gap-2 py-1.5 text-[13px]">
                    <span className="w-6 font-mono text-xs text-muted-foreground">{i + 1}</span>
                    {who(s, g, a)} {a.kind}
                    <Face name={a.champion} size={22} />
                    {a.champion}
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
        {!step ? (
          <section className="flex flex-col items-center justify-center gap-4 rounded-xl border bg-card p-6 lg:col-start-2 lg:row-span-2 lg:row-start-1">
            <span className="rounded-full bg-success/10 p-3 text-success">
              <Check />
            </span>
            <h2 className="text-xl font-semibold">
              {done(s)
                ? s.teams[seatOf(g, g.winner!)].name +
                  " won " +
                  score(s)
                    .sort((a, b) => b - a)
                    .join("–")
                : "Finish game"}
            </h2>
            {done(s) ? (
              <Button onClick={plan}>Review series</Button>
            ) : (
              <>
                <p className="text-muted-foreground">Who won Game {g.number}?</p>
                <div className="flex flex-wrap justify-center gap-3">
                  {s.teams.map((team, i) => (
                    <Button
                      variant="outline"
                      key={i}
                      data-winner={i}
                      onClick={() => {
                        edit((t) => finish(t, sideOf(g, i)));
                        setRedo([]);
                        clear();
                        plan();
                      }}
                    >
                      {team.name}
                    </Button>
                  ))}
                </div>
              </>
            )}
          </section>
        ) : (
          <section className="min-w-0 space-y-2.5 lg:col-start-2 lg:row-span-2 lg:row-start-1">
            <div className="flex items-center gap-2">
              <SearchBox
                ref={searchRef}
                value={q}
                aria-keyshortcuts="/"
                onChange={(e) => {
                  set(e.currentTarget.value);
                  select("");
                  preview("");
                }}
              />
              <div className="w-[163px] sm:w-43">
                <Choice
                  label="Rank by"
                  choices={[
                    ["them", "Costs them most"],
                    ["us", "Costs you least"],
                    ["played", "Most played"],
                  ]}
                  value={sort}
                  onChange={order}
                />
              </div>
            </div>
            <div className="flex gap-0.5 rounded-lg border bg-card p-1">
              {["All", ...ROLES, "Regulars"].map((f) => (
                <button
                  className="relative min-h-7 grow rounded-md px-1 text-[12px] font-medium text-muted-foreground transition-colors hover:text-white aria-pressed:text-white sm:text-[13px]"
                  key={f}
                  aria-pressed={filter === f}
                  onClick={() => {
                    clear();
                    show(f);
                  }}
                >
                  {filter === f && (
                    <motion.span layoutId="filter" className="absolute inset-0 rounded-md bg-accent" />
                  )}
                  <span className="relative">{ROLE_LABEL[f as Role] ?? f}</span>
                </button>
              ))}
            </div>
            {stolen && (
              <button
                role="alert"
                className="block rounded-lg bg-orange-300/10 p-2 text-left text-orange-200"
                onClick={plan}
              >
                {stolen}
              </button>
            )}
            {unavailable.length > 0 && (
              <div className="max-h-20 overflow-y-auto">
                {unavailable.map((a) => (
                  <div key={a.champion} className="text-xs text-muted-foreground" role="status">
                    {a.champion} ·{" "}
                    {a.kind === "ban"
                      ? "Banned this game"
                      : "Used in Game " + a.game.number + " by " + who(s, a.game, a)}
                  </div>
                ))}
              </div>
            )}
            {focus && (
              <div
                className="space-y-2 rounded-xl border border-primary/25 bg-linear-to-br from-primary/12 to-card p-3 sm:px-4"
                data-preview={focus.name}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <motion.span key={focus.name} initial={{ opacity: 0.65 }} animate={{ opacity: 1 }}>
                      <Face name={focus.name} size={42} />
                    </motion.span>
                    <div>
                      <p className="text-xs text-muted-foreground">
                        {actor} · {step.kind}{" "}
                        {1 + g.actions.filter((a) => a.kind === step.kind && a.side === step.side).length}
                      </p>
                      <h3 className="text-lg font-semibold tracking-tight">{focus.name}</h3>
                    </div>
                  </div>
                  <Button
                    variant={replaying ? "outline" : "default"}
                    data-op="commit"
                    disabled={blocked}
                    onClick={commit}
                  >
                    {step.kind === "ban" ? "Ban" : "Pick"} {focus.name}
                    <span className="hidden opacity-60 sm:inline">↵</span>
                  </Button>
                </div>
                <div className="border-t pt-2 text-[13px]">
                  <div className="mb-1 text-xs text-muted-foreground">
                    {last || step.kind === "ban" ? "Left for this draft" : "After this pick"}
                  </div>
                  {s.teams.map((t, i) => {
                    const losses =
                      step.kind === "ban" && !last
                        ? t.players.flatMap((p, r) => {
                            const left = regulars(p).filter((c) => !locked.some((a) => a.champion === c));
                            return left.includes(focus.name) ? [{ left: left.length, role: ROLES[r] }] : [];
                          })
                        : focus.losses[i];
                    return (
                      <div key={i} className="flex items-center justify-between gap-3">
                        <span>{t.name}</span>
                        <span className={i ? "text-rival" : "text-ally"}>
                          <Losses losses={losses} />
                        </span>
                      </div>
                    );
                  })}
                </div>
                {keep && <div className="text-xs text-orange-200">Kept for Game {keep.game}</div>}
              </div>
            )}
            <div className="overflow-hidden rounded-xl border bg-card">
              <div className={cn(grid, "border-b bg-white/[.025] py-2 text-muted-foreground sm:text-xs")}>
                <span>Champion</span>
                <span>Costs them</span>
                <span>Costs you</span>
                <span className="text-right">Games</span>
              </div>
              <div
                key={q + filter + sort}
                className="h-[clamp(230px,36dvh,410px)] divide-y overflow-auto lg:h-[clamp(234px,calc(100dvh-550px),520px)]"
              >
                {filtered.map((c) => (
                  <button
                    key={c.name}
                    ref={(el) => {
                      if (el) optionRefs.current.set(c.name, el);
                      else optionRefs.current.delete(c.name);
                    }}
                    className={cn(
                      grid,
                      "min-h-11 py-1.5 transition-colors hover:bg-white/5 focus-visible:-outline-offset-2",
                      c === focus && "bg-primary/10",
                    )}
                    data-option={c.name}
                    aria-pressed={selected === c.name}
                    onPointerEnter={(e) => {
                      if (e.pointerType === "mouse") preview(c.name);
                    }}
                    onPointerLeave={() => preview("")}
                    onClick={() => select(c.name)}
                  >
                    <span className="flex items-center gap-1.5 font-semibold sm:gap-2">
                      <Face name={c.name} size={28} className="size-6 sm:size-7" />
                      {c.name}
                    </span>
                    <span className="text-rival">
                      <Losses losses={c.losses[1]} />
                    </span>
                    <span className="text-ally">
                      <Losses losses={c.losses[0]} />
                    </span>
                    <span className="text-right text-muted-foreground tabular-nums">
                      {played(c.name) || "—"}
                    </span>
                  </button>
                ))}
                {!filtered.length && (
                  <p className="p-6 text-center text-muted-foreground">No open champions match.</p>
                )}
              </div>
            </div>
          </section>
        )}
      </div>
      {confirm && keep && (
        <Modal title={"Keep " + keep.champion + " for Game " + keep.game + "?"} close={() => ask(false)}>
          <div
            className="flex items-start gap-3 rounded-xl bg-orange-300/10 p-4 text-orange-200"
            role="alert"
          >
            <AlertTriangle className="size-5 shrink-0" />
            <span>
              {actor} {seatOf(g, step!.side) === 1 ? "is taking" : "will use"} {keep.champion}. It won’t be
              available for Game {keep.game}.
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button data-op="override" onClick={commit}>
              {seatOf(g, step!.side) === 1 ? "Record pick" : "Use it now"}
            </Button>
            <Button variant="outline" data-op="cancel" onClick={() => ask(false)}>
              Choose another
            </Button>
          </div>
        </Modal>
      )}
      {compare && <Compare s={s} edit={edit} close={() => open(false)} resetRedo={() => setRedo([])} />}
      {swap && (
        <Modal title={"Swap roles / " + swap.champion} close={() => target(null)}>
          {ROLES.map((role) => (
            <Button
              variant="outline"
              className="justify-between"
              key={role}
              disabled={role === swap.role}
              data-swap={role}
              onClick={() => {
                edit((t) => {
                  const actions = current(t).actions;
                  const original = actions.find((a) => a.champion === swap.champion)!;
                  const previous = actions.find((a) => a.side === swap.side && a.role === role);
                  if (previous) previous.role = swap.role;
                  original.role = role;
                });
                setRedo([]);
                target(null);
              }}
            >
              <Lane role={role} />
              {g.actions.find((a) => a.side === swap.side && a.role === role)?.champion}
            </Button>
          ))}
        </Modal>
      )}
    </div>
  );
}
