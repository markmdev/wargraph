import { useState } from "preact/hooks";
import {
  ChevronDown,
  ChevronRight,
  ArrowRight,
  Plus,
  Users,
  Check,
  X,
  ClipboardPaste,
  ArrowLeftRight,
} from "lucide-preact";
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
import { ChampionPicker, dateText, Face, Lane, Modal, SearchBox } from "./ui.tsx";

export function Assignment({ game: g, teams, change }: { game: Game; teams: Team[]; change: (g: Game) => void }) {
  function set(patch: Partial<Game>) {
    change({ ...g, ...patch });
  }
  return (
    <div class="assign">
      <label>
        First Selection
        <select
          value={g.selection ?? ""}
          onChange={(e) =>
            set({ selection: e.currentTarget.value === "" ? null : Number(e.currentTarget.value) === 0 ? 0 : 1 })
          }
        >
          <option value="">Decide later</option>
          {teams.map((t, i) => (
            <option value={i}>{t.name}</option>
          ))}
        </select>
      </label>
      {g.selection !== null && (
        <label>
          First choice
          <select
            value={g.choice}
            onChange={(e) => set({ choice: e.currentTarget.value === "side" ? "side" : "order" })}
          >
            <option value="order">Pick order</option>
            <option value="side">Map side</option>
          </select>
        </label>
      )}
      <label>
        Blue side
        <select
          value={g.blueTeam}
          onChange={(e) => {
            const a = e.currentTarget.value === "0";
            set({
              blueTeam: a ? "0" : "1",
              redTeam: a ? "1" : "0",
              firstPick: g.firstPick === "blue" ? "red" : "blue",
            });
          }}
        >
          {teams.map((t, i) => (
            <option value={i}>{t.name}</option>
          ))}
        </select>
      </label>
      <label>
        First pick
        <select
          value={g.firstPick}
          onChange={(e) => set({ firstPick: e.currentTarget.value === "blue" ? "blue" : "red" })}
        >
          {teams.map((t, i) => (
            <option value={sideOf(g, i)}>{t.name}</option>
          ))}
        </select>
      </label>
    </div>
  );
}
function TeamPicker({ data, close, pick }: { data: Scout; close: () => void; pick: (name: string) => void }) {
  const [q, set] = useState("");
  const key = q.trim().toLowerCase();
  const teams = data.teams.filter((t) =>
    [t, data.tag(t), ...data.team(t).players.map((p) => p.name)].some((n) => n.toLowerCase().includes(key)),
  );
  const exact = key && teams.find((t) => t.toLowerCase() === key || data.tag(t).toLowerCase() === key);
  return (
    <Modal title="Choose a team" close={close}>
      <SearchBox value={q} set={(v) => set(v.slice(0, 48))} placeholder="Search teams or players" />
      <div class="stack choose">
        {key && !exact && (
          <button onClick={() => pick(q.trim())}>
            <Plus />
            Add {q}
          </button>
        )}
        {(exact ? [exact, ...teams.filter((name) => name !== exact)] : teams).map((t) => (
          <button data-team={t} key={t} onClick={() => pick(t)}>
            <b class="row">
              {t} {data.tag(t) && data.tag(t) !== t && <small>{data.tag(t)}</small>}
            </b>
            <small>
              {data
                .team(t)
                .players.map((p) => p.name)
                .join(" · ")}
            </small>
          </button>
        ))}
      </div>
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
    <div class="setup stack">
      <div class="between">
        <h1>New series</h1>
        <div class="segment">
          {([3, 5] as const).map((best) => (
            <button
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
              Best of {best}
            </button>
          ))}
        </div>
      </div>
      <div class="versus">
        {s.teams.map((t, i) => (
          <section class="teamPanel" key={i}>
            <div class="eyebrow">{i ? "Opponent" : "Your team"}</div>
            <button data-select-team={i} class="teamName" onClick={() => set(i)}>
              {t.name}
              <ChevronDown />
            </button>
            <div class="squad">
              {t.players.map((p, r) => (
                <button onClick={() => scout(i)}>
                  <Lane role={ROLES[r]} />
                  <strong>{p.name || "Add player"}</strong>
                  <div class="row">
                    {regulars(p)
                      .slice(0, 4)
                      .map((n) => (
                        <Face name={n} size={29} />
                      ))}
                    {regulars(p).length > 4 && <small>+{regulars(p).length - 4}</small>}
                  </div>
                </button>
              ))}
            </div>
            <button class="plain" data-scout={i} onClick={() => scout(i)}>
              {i ? "Scout opponent" : "Edit champion pools"}
              <ArrowRight />
            </button>
          </section>
        ))}
      </div>
      <div class="between setupActions">
        <details>
          <summary>
            Side, pick order &amp; earlier games <ChevronDown />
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
            <div class="past stack">
              <div class="between">
                <b>Game {n + 1}</b>
                <button onClick={() => add(earlier.filter((_, i) => i !== n))}>Remove game</button>
              </div>
              <small>Enter picks from Top to Support, separated by commas.</small>
              {rows.map((row, i) => (
                <label>
                  {s.teams[i].name}
                  <input
                    value={row}
                    onInput={(e) => {
                      rows[i] = e.currentTarget.value;
                      add([...earlier]);
                    }}
                  />
                </label>
              ))}
              <label>
                Winner
                <select
                  value={winner}
                  onChange={(e) => {
                    earlier[n].winner = Number(e.currentTarget.value);
                    add([...earlier]);
                  }}
                >
                  {s.teams.map((team, i) => (
                    <option value={i}>{team.name}</option>
                  ))}
                </select>
              </label>
            </div>
          ))}
          {earlier.length < s.best - 1 && (
            <button data-op="earlier" onClick={() => add([...earlier, { rows: ["", ""], winner: 0 }])}>
              <Plus />
              Add earlier game
            </button>
          )}
        </details>
        <button class="primary" data-op="create" onClick={submit}>
          Create series <ArrowRight />
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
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
  const all = data.tendencies(name);
  if (!all.games) return <p>No official match record for this team.</p>;
  return (
    <section class="stack tendencies">
      <h2>Draft tendencies</h2>
      <div class="trendGrid">
        {[0, 1, 2, 3, 4, 5].map((n) => {
          const group = n ? data.tendencies(name, n) : all;
          if (!group.games) return null;
          return (
            <article key={n} data-game={n}>
              <div class="between">
                <h3>{n ? "Game " + n : "All games"}</h3>
                <small>
                  {group.games} {group.games === 1 ? "game" : "games"}
                </small>
              </div>
              {(["bans", "picks"] as const).map((key) => (
                <details open>
                  <summary class="eyebrow">{key === "bans" ? "Most banned" : "Most picked"}</summary>
                  <div>
                    {group[key].map((c) => (
                      <div class="between" data-pool-stat={c.name} data-stat-kind={key}>
                        <div class="row">
                          <Face name={c.name} size={24} />
                          {c.name}
                        </div>
                        <span>
                          {c.count} of {group.games}
                        </span>
                      </div>
                    ))}
                  </div>
                </details>
              ))}
            </article>
          );
        })}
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
  return (
    <div class="stack scouting">
      <div class="between wrapRow">
        <div>
          <div class="eyebrow">{index ? "Opponent" : "My team"}</div>
          <button class="teamName" onClick={() => pick(true)}>
            {t.name} <ChevronDown />
          </button>
        </div>
        <button class="primary" data-op="back" onClick={back}>
          {action}
          <ArrowRight />
        </button>
      </div>
      <div class="between wrapRow">
        <p>
          {data.teams.includes(t.name)
            ? "LCS 2026" +
              (s.before ? " before " + dateText(s.before) : "") +
              " · " +
              data.tendencies(t.name).games +
              " games"
            : "Your champion pools"}
        </p>
        <button data-op="paste-pools" onClick={() => open(true)}>
          <ClipboardPaste />
          Paste champions
        </button>
      </div>
      {message && <p role="status">{message}</p>}
      <div class="poolList">
        {t.players.map((p, i) => (
          <button
            data-player={i}
            onClick={() => {
              select(i);
              add(false);
            }}
          >
            <Lane role={ROLES[i]} />
            <div>
              <b>{p.name || "Add player"}</b>
              <small>{data.history(p.name).reduce((a, c) => a + c.games, 0) || "No"} games</small>
            </div>
            <div class="row wrapRow">
              {regulars(p).map((n) => (
                <Face name={n} size={32} />
              ))}
            </div>
            <span>{regulars(p).length ? regulars(p).length + " regulars" : "Unknown"}</span>
            <ChevronRight />
          </button>
        ))}
      </div>
      {index === 1 && <Tendencies data={data} name={t.name} />}
      {team && (
        <TeamPicker
          data={data}
          close={() => pick(false)}
          pick={(name) => {
            if (name.toLowerCase() === s.teams[1 - index].name.toLowerCase()) {
              set("Choose a different opponent.");
              pick(false);
              return;
            }
            if (
              !s.games.some((g) => g.actions.length) ||
              confirm("Replace this roster and its champion pools throughout the series?")
            )
              edit((c) => {
                c.teams[index] = data.team(name);
              });
            pick(false);
          }}
        />
      )}
      {paste && (
        <Modal title="Paste champions" close={() => open(false)}>
          <p>
            One row per role in order. Separate champions with commas or tabs. Leave a blank line to skip a role.
          </p>
          <textarea
            value={text}
            rows={6}
            onInput={(e) => input(e.currentTarget.value)}
            placeholder={"Top\nJungle\nMid\nBot\nSupport"}
          />
          <button class="primary" data-op="paste" onClick={pastePools}>
            Add champions
          </button>
        </Modal>
      )}
      {selected !== null && (
        <Modal title={ROLE_LABEL[ROLES[row]] + " · " + (player.name || "Player")} close={() => select(null)}>
          <label>
            <span class="row">
              <Users />
              Swap player
            </span>
            <select
              value={player.name}
              onChange={(e) => {
                const name = e.currentTarget.value;
                change((t) => {
                  t.players[row] = data.player(name);
                });
              }}
            >
              <option value="">Custom player</option>
              {data.players.map((n) => (
                <option value={n}>{n}</option>
              ))}
            </select>
          </label>
          {!data.players.includes(player.name) && (
            <label>
              Player name
              <input
                maxLength={48}
                value={player.name}
                onInput={(e) => {
                  const name = e.currentTarget.value;
                  change((t) => {
                    t.players[row].name = name;
                  });
                }}
              />
            </label>
          )}
          <button data-op="add-champ" onClick={() => add(!adding)}>
            {adding ? <ArrowLeftRight /> : <Plus />}
            {adding ? "Back to pool" : "Add champion"}
          </button>
          {adding ? (
            <ChampionPicker
              select={(n) => {
                if (!regulars(player).includes(n)) toggle(n);
                add(false);
              }}
            />
          ) : (
            <div class="history">
              {[...new Set([...player.added, ...stats.map((h) => h.champion), ...player.regulars])].map((n) => {
                const record = stats.find((h) => h.champion === n);
                const on = regulars(player).includes(n);
                return (
                  <button aria-pressed={on} data-toggle={n} onClick={() => toggle(n)}>
                    <Face name={n} />
                    <div>
                      {n}
                      <small>
                        {player.added.includes(n) ? "Added by you · " : ""}
                        {record
                          ? record.games +
                            (record.games === 1 ? " game" : " games") +
                            " · last " +
                            dateText(record.last)
                          : "Coach pool"}
                      </small>
                    </div>
                    {on ? (
                      <>
                        <Check />
                        <span>Remove</span>
                        <X />
                      </>
                    ) : (
                      <>
                        <span>Add</span>
                        <Plus />
                      </>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
