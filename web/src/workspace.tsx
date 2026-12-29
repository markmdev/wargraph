import { render } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import {
  Users,
  Plus,
  ChevronRight,
  Link2,
  Copy,
  Pencil,
  Trash2,
  Play,
  ArrowLeft,
  Check,
  Upload,
} from "lucide-preact";
import { library, replay, scout, type Library } from "./library.ts";
import {
  current,
  done,
  finish,
  newSeries,
  score,
  type Edit,
  type Series,
  type View,
  type Team,
} from "./series.ts";
import { decode, encode } from "./links.ts";
import {
  item,
  remove,
  restore,
  write,
  remember,
  forget,
  saveTeam,
  type Membership,
  type Remote,
  type Saved,
} from "./storage.ts";
import { Brand, Failure, Footer, LinkBox, Modal, root } from "./ui.tsx";
import { Setup, Teams } from "./teams.tsx";
import { Plan, Brief } from "./plan.tsx";
import { Draft } from "./draft.tsx";
import { Conflict, Removed, connect, publish, loadShared, SpaceDialog } from "./spaces.tsx";
import "./workspace.css";

const label = (s: Series) => s.title || s.teams.map((t) => t.name).join(" vs ");
const summary = (s: Series) =>
  "Best of " + s.best + " · " + (done(s) ? "Final" : "Game " + current(s).number) + " · " + score(s).join("–");
const params = new URLSearchParams(location.search);
function start(lib: Library) {
  const loaded = restore();
  const data = scout(lib);
  const fresh = (team: Team = loaded.team ?? data.team(lib.featured.names[0])) => {
    const opponent = lib.featured.names.find((n) => n.toLowerCase() !== team.name.toLowerCase())!;
    return newSeries(team, data.team(opponent), 5);
  };
  const n = Number(params.get("replay"));
  if (location.hash.startsWith("#series=")) {
    try {
      return { ...loaded, fresh, mode: "link", s: decode(location.hash) };
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      return { ...loaded, fresh, mode: "bad", s: fresh() };
    }
  }
  if (Number.isInteger(n) && n >= 1 && n <= 5)
    return { ...loaded, fresh, mode: "replay", s: replay(lib, n, n === 5 ? 2 : 0) };
  return { ...loaded, fresh, mode: loaded.list.length ? "list" : "new", s: fresh() };
}
function Workspace({ lib }: { lib: Library }) {
  const [initial] = useState(() => start(lib));
  const [mode, show] = useState(initial.mode),
    [s, set] = useState(initial.s);
  const [view, viewAs] = useState<View>(
    mode === "replay" || (mode === "link" && !new URLSearchParams(location.hash.slice(1)).has("game"))
      ? "Draft"
      : "Plan",
  );
  const [saved, save] = useState(initial.list),
    [id, useId] = useState("");
  const [warning, warn] = useState(initial.warning),
    [share, link] = useState<Series | null>(null);
  const [last, deleted] = useState<Saved | null>(null);
  const [roster, setRoster] = useState(initial.team);
  const [rooms, join] = useState<Membership[]>(initial.rooms);
  const [spaces, dialog] = useState(params.get("space") === "new");
  const [sync, status] = useState("");
  const space = rooms[0];
  const shared = saved.find((entry) => entry.id === id)?.remote;
  const destination = shared ? rooms.find((r) => r.id === shared.space) : space;
  const [conflict, stale] = useState(false);
  const [busy, wait] = useState(false),
    [lost, failed] = useState(false);
  const data = useMemo(() => scout(lib, s.before), [lib, s.before]);
  const setup = mode === "new";
  const inside = ["saved", "replay", "link"].includes(mode);
  const scoutView = view === "My team" || view === "Opponents";
  function clean() {
    if (location.hash || location.search) history.replaceState(null, "", "/draft");
  }
  function selectSpace(room: Membership) {
    if (!remember(room)) warn("Your browser couldn’t remember this space. Copy its link before you leave.");
    join((prev) => [room, ...prev.filter((r) => r.id !== room.id)]);
  }
  function leaveSpace(room: Membership) {
    if (!forget(room.id)) {
      warn("Couldn’t remove the team link from this device.");
      return;
    }
    join((prev) => prev.filter((r) => r.id !== room.id));
    dialog(false);
    clean();
  }
  useEffect(() => {
    const invite = location.hash.startsWith("#space=") ? location.hash.slice(7) : "";
    async function joinSpaces() {
      const previous = initial.legacySpace;
      if (previous && previous !== invite) {
        try {
          selectSpace(await connect(previous));
        } catch (error) {
          warn((error as Error).message);
        }
      }
      if (invite) {
        try {
          selectSpace(await connect(invite));
          clean();
          dialog(true);
        } catch (error) {
          warn((error as Error).message);
        }
      }
    }
    void joinSpaces();
    const changed = () => location.reload();
    addEventListener("hashchange", changed);
    return () => removeEventListener("hashchange", changed);
  }, []);
  function nav(next: View) {
    viewAs(next);
    if (!inside && next !== "Plan" && !setup) {
      show("new");
      set(initial.fresh(roster));
    }
    scrollTo({ top: 0, behavior: "instant" });
  }
  function leave(where: string) {
    if (lost && !confirm("Changes haven’t been saved. Leave this series?")) return;
    clean();
    show(where);
    viewAs("Plan");
    set(initial.fresh(roster));
    useId("");
    status("");
    stale(false);
    failed(false);
    scrollTo({ top: 0, behavior: "instant" });
  }
  function open(entry: Saved, next: View = "Plan") {
    clean();
    useId(entry.id);
    set(entry.series);
    show("saved");
    viewAs(next);
    status(entry.remote?.dirty ? "Changes on this device" : "");
    stale(false);
    dialog(false);
    scrollTo({ top: 0, behavior: "instant" });
  }
  function persist(entry: Saved) {
    const ok = write(entry);
    failed(!ok);
    if (!ok) warn("Your browser isn’t saving changes. Copy a link before leaving.");
    else if (lost) warn("");
    save((prev) => [entry, ...prev.filter((v) => v.id !== entry.id)]);
  }
  function create(series: Series, next: View = "Plan") {
    const entry = item(series);
    open(entry, next);
    persist(entry);
  }
  function openShared(series: Series, remote: Remote) {
    if (lost && !confirm("Leave unsaved changes?")) return;
    const existing = saved.find((v) => v.remote?.space === remote.space && v.remote.id === remote.id);
    if (existing?.remote) {
      if (existing.remote.version === remote.version) {
        open(existing);
        return;
      }
      if (
        existing.remote.dirty !== false &&
        !confirm(
          "Replace your unpublished edits with the team’s latest version? Cancel to keep editing your local version.",
        )
      ) {
        open(existing);
        return;
      }
    }
    const entry = { id: existing?.id ?? crypto.randomUUID(), series, remote, updated: Date.now() };
    open(entry);
    persist(entry);
  }
  const edit: Edit = (change) => {
    const next = structuredClone(s);
    change(next);
    if (view === "My team" || (setup && next.teams[0].name !== s.teams[0].name)) {
      setRoster(next.teams[0]);
      if (!saveTeam(next.teams[0]))
        warn("Your team changes are only available in this tab. Create a series and copy its link to keep them.");
    }
    if (setup) {
      set(next);
      return;
    }
    if (mode !== "saved") {
      create(next, view);
      return;
    }
    set(next);
    persist({
      id,
      series: next,
      updated: Date.now(),
      remote: shared ? { ...shared, dirty: true } : undefined,
    });
    if (shared && !conflict) status("Changes on this device");
  };
  function rowMenu(entry: Saved) {
    return (
      <div class="row">
        <button
          class="icon"
          aria-label="Rename"
          onClick={() => {
            const title = prompt("Series name", label(entry.series))?.trim();
            if (title)
              persist({
                ...entry,
                remote: entry.remote ? { ...entry.remote, dirty: true } : undefined,
                series: { ...entry.series, title: title.slice(0, 60) },
                updated: Date.now(),
              });
          }}
        >
          <Pencil />
        </button>
        <button
          class="icon"
          aria-label="Duplicate"
          onClick={() => persist(item({ ...entry.series, title: (label(entry.series) + " copy").slice(0, 60) }))}
        >
          <Copy />
        </button>
        <button class="icon" aria-label="Share" onClick={() => link(entry.series)}>
          <Link2 />
        </button>
        <button
          class="icon"
          data-op="delete"
          aria-label="Delete"
          onClick={() => {
            if (!remove(entry.id)) {
              warn("Couldn’t remove that series from your browser.");
              return;
            }
            save(saved.filter((v) => v.id !== entry.id));
            deleted(entry);
          }}
        >
          <Trash2 />
        </button>
      </div>
    );
  }
  function keepLocal() {
    persist({ id, series: s, updated: Date.now() });
    stale(false);
    status("");
  }
  async function push() {
    if (!destination) return;
    wait(true);
    try {
      const row = await publish(destination, s, shared);
      persist({
        id,
        series: s,
        updated: Date.now(),
        remote: { id: row.id, version: row.version, space: destination.id, dirty: false },
      });
      stale(false);
      status("Published to " + destination.name);
    } catch (error) {
      if (error instanceof Removed) keepLocal();
      stale(error instanceof Conflict);
      status(
        error instanceof Removed ? error.message + " You still have your local copy." : (error as Error).message,
      );
    } finally {
      wait(false);
    }
  }
  async function loadLatest() {
    if (!destination || !shared) return;
    wait(true);
    try {
      const latest = await loadShared(destination, shared.id);
      openShared(latest.series, latest.remote);
    } catch (error) {
      if (error instanceof Removed) keepLocal();
      status((error as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <div class="workspace">
      <header inert={busy}>
        <div class="wrap between">
          <Brand />
          <nav>
            {(["Series", "Opponents", "My team"] as const).map((n) => (
              <button
                data-nav={n}
                class={n === (scoutView ? view : "Series") ? "active" : ""}
                onClick={() => (n === "Series" ? leave("list") : nav(n))}
              >
                {n}
              </button>
            ))}
          </nav>
          <div class="row">
            <button
              class="plain"
              data-op="space"
              title={space?.name ?? "Team space"}
              aria-label="Team space"
              onClick={() => dialog(true)}
            >
              <Users />
              <span>{space?.name ?? "Team space"}</span>
            </button>
            <button class="primary" data-op="new" onClick={() => leave("new")}>
              <Plus />
              New series
            </button>
          </div>
        </div>
      </header>
      <main class="wrap stack" inert={busy}>
        {warning && (
          <div class="warning between wrapRow" role="alert">
            {warning}
            {inside && <button onClick={() => link(s)}>Copy link</button>}
          </div>
        )}
        {mode === "bad" && (
          <div class="stack">
            <h2>This link doesn’t open a series.</h2>
            <button onClick={() => leave("list")}>Go to your series</button>
          </div>
        )}
        {mode === "list" && (
          <>
            <h1>Series</h1>
            {!saved.length && (
              <div class="empty stack">
                <h2>Plan your first series.</h2>
                <p>Choose an opponent and see their champion pools.</p>
                <button class="primary" onClick={() => leave("new")}>
                  New series
                </button>
              </div>
            )}
            {last && (
              <div class="between">
                <span>Series deleted</span>
                <button
                  data-op="restore"
                  onClick={() => {
                    persist(last);
                    deleted(null);
                  }}
                >
                  Undo
                </button>
              </div>
            )}
            <div class="saved">
              {saved.map((entry) => (
                <article key={entry.id}>
                  <button data-op="open" onClick={() => open(entry)}>
                    <div>
                      <h3>{label(entry.series)}</h3>
                      <p>{summary(entry.series)}</p>
                    </div>
                    <ChevronRight />
                  </button>
                  {rowMenu(entry)}
                </article>
              ))}
            </div>
          </>
        )}
        {setup && (
          <div hidden={scoutView}>
            <Setup s={s} edit={edit} data={data} start={create} scout={(i) => nav(i ? "Opponents" : "My team")} />
          </div>
        )}
        {!inside && !scoutView && mode !== "bad" && (
          <a class="played between" href="/draft?replay=5">
            <div>
              <div class="eyebrow">LCS Spring Playoffs · 23 May 2026</div>
              <h2>
                Cloud9 <span>3 – 2</span> FlyQuest
              </h2>
            </div>
            <span class="btn">
              <Play />
              Replay Game 5
            </span>
          </a>
        )}
        {inside && (
          <div class="seriesHead stack">
            <div class="between wrapRow">
              <div>
                <button class="back" onClick={() => leave("list")}>
                  <ArrowLeft /> Series
                </button>
                <h1>{label(s)}</h1>
                <p>
                  {summary(s)}
                  {s.before ? " · " + (mode === "replay" ? "23 May 2026 replay" : "Pools before " + s.before) : ""}
                </p>
              </div>
              <div class="row wrapRow">
                {mode !== "saved" && (
                  <button data-op="save-copy" onClick={() => create(s, view)}>
                    <Copy />
                    Save a copy
                  </button>
                )}
                {mode === "saved" && !lost && (
                  <small class="row">
                    <Check />
                    Saved on device
                  </small>
                )}
                {destination && mode === "saved" && (
                  <button disabled={busy} data-op="publish" onClick={push}>
                    <Upload />
                    {shared ? "Update " + destination.name : "Publish to team"}
                  </button>
                )}
                <button data-op="share" onClick={() => link(s)}>
                  <Link2 />
                  Share
                </button>
              </div>
            </div>
            {sync && (
              <div class="between wrapRow" role="status">
                {sync}
                {conflict && (
                  <div class="row">
                    {destination && (
                      <button data-op="load-latest" onClick={loadLatest}>
                        Load team series
                      </button>
                    )}
                    <button data-op="keep-local" onClick={keepLocal}>
                      Keep mine as a copy
                    </button>
                  </div>
                )}
              </div>
            )}
            {mode === "link" && <p>Shared by link. Edits save as a separate copy.</p>}
            <nav class="tabs">
              {(["Plan", "Draft", "Match brief"] as const).map((n) => (
                <button data-tab={n} class={view === n ? "active" : ""} onClick={() => nav(n)}>
                  {n}
                </button>
              ))}
            </nav>
          </div>
        )}
        {scoutView && (
          <Teams
            key={view}
            s={s}
            index={view === "Opponents" ? 1 : 0}
            data={data}
            edit={edit}
            back={() => nav("Plan")}
            action={setup ? "Set up series" : "Back to plan"}
          />
        )}
        {inside && view === "Plan" && <Plan s={s} edit={edit} draft={() => nav("Draft")} />}
        {inside && view === "Draft" && (
          <Draft
            s={s}
            edit={edit}
            plan={() => nav("Plan")}
            data={data}
            lib={lib}
            modalOpen={Boolean(share || spaces || busy)}
            replaying={mode === "replay"}
            showResult={() => {
              const result = structuredClone(s);
              finish(result, lib.featured.replay[current(s).number - 1].winner!);
              set(result);
            }}
            advance={(n, step) => set(replay(lib, n, step))}
          />
        )}
        {inside && view === "Match brief" && <Brief s={s} share={() => link(s)} />}
      </main>
      <Footer />
      {share && (
        <Modal title="Share this series" close={() => link(null)}>
          <p>Anyone with the link can open a copy, including your notes. Your version won’t change.</p>
          <LinkBox url={location.origin + "/draft" + encode(share)} />
        </Modal>
      )}
      {spaces && (
        <SpaceDialog
          close={() => {
            dialog(false);
            clean();
          }}
          rooms={rooms}
          creating={params.get("space") === "new" && location.search !== ""}
          select={selectSpace}
          leave={leaveSpace}
          load={openShared}
        />
      )}
    </div>
  );
}
library()
  .then((lib) => render(<Workspace lib={lib} />, root))
  .catch((error) => {
    console.error("Workspace unavailable", error.name);
    render(<Failure />, root);
  });
