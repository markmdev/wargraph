import { useState, useEffect, useRef } from "preact/hooks";
import { ChevronRight, Play, Undo2, Redo2, ArrowLeftRight, GitCompareArrows, AlertTriangle } from "lucide-preact";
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
import { Face, Lane, Modal, SearchBox } from "./ui.tsx";
import { Totals } from "./plan.tsx";
import { matches } from "./search.ts";

function Losses({ losses }: { losses: Loss[] }) {
  return (
    <span>
      {losses.length
        ? losses.map((l) => (
            <span class="loss" data-loss={l.role} data-before={l.left} data-after={l.left - 1}>
              {ROLE_LABEL[l.role]} {l.left} → {l.left - 1}
            </span>
          ))
        : "—"}
    </span>
  );
}
function savedName(i: number) {
  return "Draft " + String.fromCharCode(i + 65);
}
function Compare({ s, edit, close, resetRedo }: { s: Series; edit: Edit; close: () => void; resetRedo: () => void }) {
  const g = current(s);
  return (
    <Modal title="Compare drafts" close={close}>
      <div class="compare">
        {[g.actions, ...g.drafts].map((actions, i) => (
          <div class="stack">
            <h3>
              {i ? savedName(i - 1) : "Current"} · {actions.length} steps
            </h3>
            {s.teams.map((team, t) => (
              <div>
                <b>{team.name}</b>
                <div class="row wrapRow">
                  {picksOf(actions, sideOf(g, t)).map((a) => (
                    <Face name={a.champion} size={28} />
                  ))}
                </div>
                <small>
                  Bans ·{" "}
                  {actions
                    .filter((a) => a.kind === "ban" && a.side === sideOf(g, t))
                    .map((a) => a.champion)
                    .join(", ") || "—"}
                </small>
              </div>
            ))}
            <Totals s={s} g={{ ...g, actions }} includeBans={g.number === s.best} />
            {i > 0 && (
              <div class="row">
                <button
                  onClick={() => {
                    edit((t) => {
                      const game = current(t);
                      [game.drafts[i - 1], game.actions] = [game.actions, game.drafts[i - 1]];
                    });
                    resetRedo();
                    close();
                  }}
                >
                  Swap with current
                </button>
                <button onClick={() => edit((t) => current(t).drafts.splice(i - 1, 1))}>Delete</button>
              </div>
            )}
          </div>
        ))}
      </div>
      {g.drafts.length < 6 && (
        <button
          data-op="save-draft"
          class="primary"
          onClick={() =>
            edit((t) => {
              const game = current(t);
              game.drafts.push(structuredClone(game.actions));
            })
          }
        >
          Save as {savedName(g.drafts.length)}
        </button>
      )}
    </Modal>
  );
}
function Board({ s, swap }: { s: Series; swap: (a: Action) => void }) {
  const g = current(s);
  return (
    <div class="board">
      {s.teams.map((team, i) => {
        const side = sideOf(g, i);
        const list = g.actions.filter((a) => a.side === side);
        const bans = list.filter((a) => a.kind === "ban");
        return (
          <div>
            <div class="between">
              <strong>{team.name}</strong>
              <small class={side}>{side}</small>
            </div>
            {ROLES.map((role, r) => {
              const pick = list.find((a) => a.role === role);
              return (
                <button data-role={i + "-" + role} disabled={!pick || done(s)} onClick={() => pick && swap(pick)}>
                  {pick ? <Face name={pick.champion} size={34} /> : <Lane role={role} icon />}
                  <span>
                    <small>{team.players[r].name || ROLE_LABEL[role]}</small>
                    <b>{pick?.champion || ROLE_LABEL[role]}</b>
                  </span>
                  {pick && <ArrowLeftRight />}
                </button>
              );
            })}
            <div class="bans">
              {ROLES.map((_, r) => (bans[r] ? <Face name={bans[r].champion} size={28} /> : <span />))}
            </div>
          </div>
        );
      })}
    </div>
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
  const [gameNumber, setGameNumber] = useState(g.number);
  if (gameNumber !== g.number) {
    setGameNumber(g.number);
    setRedo([]);
  }
  const [q, set] = useState(""),
    [selected, select] = useState(""),
    [hover, preview] = useState("");
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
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
  const all = options(s);
  const frequency = new Map<string, number>();
  for (const team of s.teams)
    for (const p of team.players)
      for (const c of data.history(p.name)) frequency.set(c.champion, (frequency.get(c.champion) ?? 0) + c.games);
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
    filtered.find((c) => c.name === (selected || hover || (!q && replaying ? next?.champion : ""))) ?? filtered[0];
  const unavailable = q ? locked.filter((a) => hits.some((h) => h.champion.name === a.champion)) : [];
  const last = g.number === s.best;
  const keep = s.keeps.find((k) => k.champion === focus?.name && k.game > g.number && step?.kind === "pick");
  const actor = step ? who(s, g, step) : "";
  function clear() {
    selectedRef.current = "";
    set("");
    select("");
    preview("");
    ask(false);
    alert("");
  }
  function commit() {
    const active =
      filtered.find((c) => c.name === (selectedRef.current || hover || (!q && replaying ? next?.champion : ""))) ??
      filtered[0];
    if (!active || !step) return;
    if (
      unavailable.some((a) => hits.some((h) => h.rank === 0 && h.champion.name === a.champion)) &&
      !selectedRef.current
    )
      return;
    const currentKeep = s.keeps.find(
      (k) => k.champion === active.name && k.game > g.number && step?.kind === "pick",
    );
    if (currentKeep && !confirm) {
      ask(true);
      return;
    }
    edit((copy) => play(copy, active.name));
    setRedo([]);
    clear();
    if (currentKeep)
      alert(actor + " took " + currentKeep.champion + ". Update Game " + currentKeep.game + " in the plan.");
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
  const stateRef = useRef({
    s,
    g,
    q,
    filtered,
    step,
    confirm,
    keep,
    unavailable,
    hits,
    redo,
    replaying,
    record,
    compare,
    swap,
    hover,
    selected,
    modalOpen,
    undo,
    redoAction,
    commit,
    clear,
    ask,
    select,
    preview,
  });
  stateRef.current = {
    s,
    g,
    q,
    filtered,
    step,
    confirm,
    keep,
    unavailable,
    hits,
    redo,
    replaying,
    record,
    compare,
    swap,
    hover,
    selected,
    modalOpen,
    undo,
    redoAction,
    commit,
    clear,
    ask,
    select,
    preview,
  };
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const cur = stateRef.current;
      if (done(cur.s) || cur.compare || cur.swap || cur.modalOpen) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === "textarea" || tag === "select") return;
      const isInput = tag === "input";
      const inputHasText = isInput && ((target as HTMLInputElement).value?.length ?? 0) > 0;

      const isUndo = (e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "z";
      const isRedo =
        ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "z") ||
        (e.ctrlKey && !e.metaKey && !e.shiftKey && e.key.toLowerCase() === "y");

      if (isUndo) {
        if (inputHasText) return;
        e.preventDefault();
        cur.undo();
        return;
      }

      if (isRedo) {
        if (inputHasText) return;
        e.preventDefault();
        cur.redoAction();
        return;
      }

      if (cur.confirm) {
        if (e.key === "Escape") {
          e.preventDefault();
          cur.ask(false);
        } else if (e.key === "Enter") {
          e.preventDefault();
          cur.commit();
        }
        return;
      }

      if (e.key === "Escape") {
        e.preventDefault();
        cur.clear();
        return;
      }

      if (e.key === "/") {
        if (!isInput) {
          e.preventDefault();
          searchRef.current?.focus();
        }
        return;
      }

      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (!cur.filtered.length) return;
        e.preventDefault();
        const active =
          cur.filtered.find(
            (c) =>
              c.name ===
              (selectedRef.current ||
                cur.hover ||
                (!cur.q && cur.replaying ? cur.record?.actions[cur.g.actions.length]?.champion : "")),
          ) ?? cur.filtered[0];
        const currentIndex = active ? cur.filtered.findIndex((c) => c.name === active.name) : -1;
        const nextIndex =
          e.key === "ArrowDown"
            ? currentIndex < 0
              ? 0
              : Math.min(cur.filtered.length - 1, currentIndex + 1)
            : currentIndex < 0
              ? 0
              : Math.max(0, currentIndex - 1);
        const nextName = cur.filtered[nextIndex]?.name;
        if (nextName) {
          selectedRef.current = nextName;
          cur.select(nextName);
          cur.preview("");
          const el = optionRefs.current.get(nextName);
          el?.scrollIntoView({ block: "nearest" });
        }
        return;
      }

      if (e.key === "Enter") {
        if (target === searchRef.current || (tag !== "button" && tag !== "a")) {
          e.preventDefault();
          cur.commit();
        }
        return;
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  return (
    <div class="stack">
      {replaying && !done(s) && (
        <div class="replayBar between wrapRow">
          <div class="row">
            <Play />
            <b>23 May 2026</b>
            <div class="segment">
              {lib.featured.replay.map((game) => (
                <button aria-pressed={g.number === game.number} onClick={() => move(game.number, 0)}>
                  G{game.number}
                </button>
              ))}
            </div>
          </div>
          {next && (
            <div class="replayCost row">
              <Face name={next.champion} />
              {all
                .find((c) => c.name === next.champion)
                ?.losses.map((losses, t) =>
                  losses.length ? (
                    <div>
                      <small>{s.teams[t].name}</small>
                      <Losses losses={losses} />
                    </div>
                  ) : null,
                )}
            </div>
          )}
          {next ? (
            <button class="primary" data-op="next" onClick={() => move(g.number, g.actions.length + 1)}>
              {actor} · {next.kind} {next.champion}
              <ChevronRight />
            </button>
          ) : (
            <button
              class="primary"
              data-op="next"
              onClick={() => (g.number < s.best ? move(g.number + 1, 0) : showResult())}
            >
              {g.number < s.best ? "Next game" : "Show result"}
              <ChevronRight />
            </button>
          )}
        </div>
      )}
      <div class="draftColumns">
        <section class="stack">
          <div class="between">
            <h2>Game {g.number}</h2>
            <div class="row">
              {!done(s) && (
                <>
                  <button data-op="compare" onClick={() => open(true)}>
                    <GitCompareArrows /> Compare drafts
                  </button>
                  <button
                    data-op="undo"
                    class="icon"
                    aria-label="Undo"
                    disabled={!g.actions.length}
                    onClick={undo}
                  >
                    <Undo2 />
                  </button>
                  <button
                    data-op="redo"
                    class="icon"
                    aria-label="Redo"
                    disabled={replaying ? !record || g.actions.length >= record.actions.length : !redo.length}
                    onClick={redoAction}
                  >
                    <Redo2 />
                  </button>
                </>
              )}
            </div>
          </div>
          <Board s={s} swap={target} />
          <Totals s={s} />
          {g.actions.length > 0 && (
            <details class="actionLog">
              <summary>
                Draft history · {g.actions.length} / {DRAFT_ORDER.length}
              </summary>
              {g.actions.map((a, i) => (
                <div class="row">
                  {i + 1}. {who(s, g, a)} · {a.kind} <Face name={a.champion} size={22} />
                  {a.champion}
                </div>
              ))}
            </details>
          )}
        </section>
        {!step ? (
          <section class="finish stack">
            <h2>
              {done(s)
                ? s.teams[seatOf(g, g.winner!)].name +
                  " won " +
                  score(s)
                    .sort((a, b) => b - a)
                    .join("–")
                : "Finish game"}
            </h2>
            {done(s) ? (
              <button onClick={plan}>Review series</button>
            ) : (
              <>
                <p>Who won Game {g.number}?</p>
                {s.teams.map((team, i) => (
                  <button
                    data-winner={i}
                    onClick={() => {
                      edit((t) => finish(t, sideOf(g, i)));
                      setRedo([]);
                      clear();
                      plan();
                    }}
                  >
                    {team.name}
                  </button>
                ))}
              </>
            )}
          </section>
        ) : (
          <section class="options stack">
            <div class="between">
              <h2>Open champions</h2>
              <select aria-label="Rank by" value={sort} onChange={(e) => order(e.currentTarget.value)}>
                <option value="them">Costs them most</option>
                <option value="us">Costs you least</option>
                <option value="played">Most played</option>
              </select>
            </div>
            <SearchBox
              inputRef={searchRef}
              value={q}
              set={(v) => {
                set(v);
                select("");
                preview("");
              }}
            />
            <div class="filters">
              {["All", ...ROLES, "Regulars"].map((f) => (
                <button
                  aria-pressed={filter === f}
                  onClick={() => {
                    clear();
                    show(f);
                  }}
                >
                  {ROLE_LABEL[f as Role] ?? f}
                </button>
              ))}
            </div>
            {stolen && (
              <div role="alert">
                <button class="warning" onClick={plan}>
                  {stolen}
                </button>
              </div>
            )}
            {unavailable.map((a) => (
              <small role="status">
                {a.champion} ·{" "}
                {a.kind === "ban"
                  ? "Banned this game"
                  : "Used in Game " + a.game.number + " by " + who(s, a.game, a)}
              </small>
            ))}
            {focus && (
              <div class="focus stack">
                <div class="between">
                  <div class="row">
                    <Face name={focus.name} size={42} />
                    <div>
                      <small>
                        {actor} · {step.kind}{" "}
                        {1 + g.actions.filter((a) => a.kind === step.kind && a.side === step.side).length}
                      </small>
                      <h3>{focus.name}</h3>
                    </div>
                  </div>
                  <button
                    class={replaying ? "" : "primary"}
                    data-op="commit"
                    disabled={
                      unavailable.some((a) => hits.some((h) => h.rank === 0 && h.champion.name === a.champion)) &&
                      !selected
                    }
                    onClick={commit}
                  >
                    {step.kind === "ban" ? "Ban" : "Pick"} {focus.name}
                  </button>
                </div>
                <div>
                  <small>{last || step.kind === "ban" ? "Left for this draft" : "After this pick"}</small>
                  {s.teams.map((t, i) => {
                    const losses =
                      step.kind === "ban" && !last
                        ? t.players.flatMap((p, r) => {
                            const left = regulars(p).filter((c) => !locked.some((a) => a.champion === c));
                            return left.includes(focus.name) ? [{ left: left.length, role: ROLES[r] }] : [];
                          })
                        : focus.losses[i];
                    return (
                      <div class="between">
                        <span>{t.name}</span>
                        <Losses losses={losses} />
                      </div>
                    );
                  })}
                </div>
                {keep && <small>Kept for Game {keep.game}</small>}
              </div>
            )}
            <div class="choices" key={q + filter + sort}>
              <div class="optionRow eyebrow">
                <span>Champion</span>
                <span>Costs them</span>
                <span>Costs you</span>
                <span>Games</span>
              </div>
              {filtered.map((c) => (
                <button
                  ref={(el) => {
                    if (el) optionRefs.current.set(c.name, el);
                    else optionRefs.current.delete(c.name);
                  }}
                  class="optionRow"
                  key={c.name}
                  data-option={c.name}
                  onPointerEnter={(e) => {
                    if (e.pointerType === "mouse") preview(c.name);
                  }}
                  onPointerLeave={() => preview("")}
                  aria-pressed={selected === c.name}
                  onClick={() => select(c.name)}
                >
                  <span>
                    <Face name={c.name} size={30} />
                    {c.name}
                  </span>
                  <Losses losses={c.losses[1]} />
                  <Losses losses={c.losses[0]} />
                  <span>{played(c.name) || "—"}</span>
                </button>
              ))}
              {!filtered.length && <p>No open champions match.</p>}
            </div>
          </section>
        )}
      </div>
      {confirm && keep && (
        <Modal title={"Keep " + keep.champion + " for Game " + keep.game + "?"} close={() => ask(false)}>
          <div class="warning" role="alert">
            <AlertTriangle /> {actor} {seatOf(g, step!.side) === 1 ? "is taking" : "will use"} {keep.champion}. It
            won’t be available for Game {keep.game}.
          </div>
          <div class="row">
            <button data-op="override" class="primary" onClick={commit}>
              {seatOf(g, step!.side) === 1 ? "Record pick" : "Use it now"}
            </button>
            <button onClick={() => ask(false)}>Choose another</button>
          </div>
        </Modal>
      )}
      {compare && <Compare s={s} edit={edit} close={() => open(false)} resetRedo={() => setRedo([])} />}
      {swap && (
        <Modal title={"Swap roles · " + swap.champion} close={() => target(null)}>
          {ROLES.map((role) => (
            <button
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
            </button>
          ))}
        </Modal>
      )}
    </div>
  );
}
