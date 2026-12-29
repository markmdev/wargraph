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
import { current, done, newSeries, score, type Edit, type Series, type View } from "./series.ts";
import { decode, encode } from "./links.ts";
import { item, remove, restore, write, type Saved } from "./storage.ts";
import { Brand, Failure, Footer, LinkBox, Modal, root } from "./ui.tsx";
import { Setup, Teams } from "./teams.tsx";
import { Plan, Brief } from "./plan.tsx";
import { Draft } from "./draft.tsx";
import { Conflict, connect, publish, SpaceDialog, type Space, type Shared } from "./spaces.tsx";
import "./workspace.css";

const label = (s: Series) => s.title || s.teams.map((t) => t.name).join(" vs ");
const summary = (s: Series) =>
  "Best of " + s.best + " · " + (done(s) ? "Final" : "Game " + current(s).number) + " · " + score(s).join("–");
const params = new URLSearchParams(location.search);
function start(lib: Library) {
  const loaded = restore();
  const data = scout(lib);
  const fresh = () => newSeries(data.team(lib.featured.names[0]), data.team(lib.featured.names[1]), 5);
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
const spaceKey = "wargraph.space";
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
  const [space, join] = useState<Space | null>(null),
    [spaces, dialog] = useState(params.get("space") === "new");
  const [shared, revision] = useState<Shared | undefined>(undefined),
    [sync, status] = useState("");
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
  function useSpace(space: Space | null) {
    join(space);
    if (!space || !shared) {
      revision(undefined);
      status("");
      stale(false);
    }
    try {
      if (space) localStorage.setItem(spaceKey, space.secret);
      else localStorage.removeItem(spaceKey);
    } catch (error) {
      if (!(error instanceof DOMException)) throw error;
      warn("Save the team link before you leave this page.");
    }
  }
  useEffect(() => {
    const open = location.hash.startsWith("#space=");
    let secret = location.hash.slice(7);
    if (!open)
      try {
        secret = localStorage.getItem(spaceKey) ?? "";
      } catch (error) {
        if (!(error instanceof DOMException)) throw error;
        return;
      }
    if (secret)
      connect(secret)
        .then((space) => {
          useSpace(space);
          if (open) {
            clean();
            dialog(true);
          }
        })
        .catch((error) => warn(error.message));
    const changed = () => location.reload();
    addEventListener("hashchange", changed);
    return () => removeEventListener("hashchange", changed);
  }, []);
  function nav(next: View) {
    viewAs(next);
    if (!inside && next !== "Plan" && !setup) {
      show("new");
      set(initial.fresh());
    }
    scrollTo({ top: 0, behavior: "instant" });
  }
  function leave(where: string) {
    if (lost && !confirm("Changes haven’t been saved. Leave this series?")) return;
    clean();
    show(where);
    viewAs("Plan");
    set(initial.fresh());
    useId("");
    revision(undefined);
    status("");
    stale(false);
    failed(false);
    scrollTo({ top: 0, behavior: "instant" });
  }
  function open(entry: Saved, next: View = "Plan", remote?: Shared) {
    clean();
    useId(entry.id);
    set(entry.series);
    show("saved");
    viewAs(next);
    revision(remote ?? (space && entry.remote?.space === space.id ? entry.remote : undefined));
    status("");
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
  function create(series: Series, next: View = "Plan", remote?: Shared) {
    const entry = item(series);
    if (remote && space) entry.remote = { ...remote, space: space.id };
    open(entry, next, remote);
    persist(entry);
  }
  const edit: Edit = (change) => {
    const next = structuredClone(s);
    change(next);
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
      remote: shared && space ? { ...shared, space: space.id } : undefined,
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
              persist({ ...entry, series: { ...entry.series, title: title.slice(0, 60) }, updated: Date.now() });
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
  async function push() {
    if (!space) return;
    wait(true);
    try {
      const row = await publish(space, s, shared);
      const meta = { id: row.id, version: row.version, space: space.id };
      revision(meta);
      persist({ id, series: s, updated: Date.now(), remote: meta });
      join({ ...space, rows: [row, ...space.rows.filter((r) => r.id !== row.id)] });
      stale(false);
      status("Published to " + space.name);
    } catch (e) {
      stale(e instanceof Conflict);
      status((e as Error).message);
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
              onClick={() => {
                dialog(true);
                if (space)
                  connect(space.secret)
                    .then(join)
                    .catch((error) => warn(error.message));
              }}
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
                {space && mode === "saved" && (
                  <button disabled={busy} data-op="publish" onClick={push}>
                    <Upload />
                    {shared ? "Update team" : "Publish to team"}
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
                    <button onClick={() => dialog(true)}>Load team series</button>
                    <button
                      onClick={() => {
                        revision(undefined);
                        status("");
                        stale(false);
                        persist({ id, series: s, updated: Date.now() });
                      }}
                    >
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
            replaying={mode === "replay"}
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
          space={space}
          set={useSpace}
          load={(series, row) => {
            if (!lost || confirm("Leave unsaved changes?")) create(series, "Plan", row);
          }}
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
