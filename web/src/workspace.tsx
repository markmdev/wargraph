import { useWindowKey } from "./shared-hooks/use-window-key.ts";
import { useState, useMemo } from "react";
import {
  Users,
  Plus,
  ChevronRight,
  Link2,
  Copy,
  Pencil,
  Trash2,
  Play,
  Check,
  Upload,
  Layers,
  Radar,
  UsersRound,
  Command as CommandIcon,
  ClipboardList,
  Swords,
  FileText,
  Search,
  Cloud,
  LoaderCircle,
} from "lucide-react";
import { motion } from "motion/react";
import { Button } from "./components/ui/button.tsx";
import { Input } from "./components/ui/input.tsx";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "./components/ui/tabs.tsx";
import {
  Command,
  CommandInput,
  CommandList,
  CommandItem,
  CommandGroup,
  CommandEmpty,
} from "./components/ui/command.tsx";
import { cn } from "./lib/utils.ts";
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
import { Brand, Footer, mount } from "./ui.tsx";
import { Failure, LinkBox, Modal, useDecision, IconButton } from "./forms.tsx";
import { Setup, Teams } from "./teams.tsx";
import { Brief } from "./brief.tsx";
import { Plan } from "./plan.tsx";
import { Draft } from "./draft.tsx";
import { Conflict, Removed, publish, loadShared } from "./space-api.ts";
import { SpaceDialog } from "./spaces.tsx";
import { useSpaceInvite } from "./shared-hooks/use-team-spaces.ts";

const label = (s: Series) => s.title || s.teams.map((t) => t.name).join(" vs ");
const summary = (s: Series) =>
  "Best of " +
  s.best +
  " · " +
  (done(s) ? "Final" : "Game " + current(s).number) +
  " · " +
  score(s).join("–");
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
  const [decide, prompt] = useDecision();
  const [palette, command] = useState(false);
  const [rename, renaming] = useState<Saved | null>(null);
  const [initial] = useState(() => start(lib));
  const [mode, show] = useState(initial.mode),
    [s, set] = useState(initial.s);
  const [view, viewAs] = useState<View>(
    mode === "replay" || (mode === "link" && !new URLSearchParams(location.hash.slice(1)).has("game"))
      ? "Draft"
      : "Plan",
  );
  const [saved, save] = useState(initial.list),
    [id, setId] = useState("");
  const [problem, warn] = useState(initial.warning),
    [share, link] = useState<Series | null>(null);
  const [last, deleted] = useState<Saved | null>(null);
  const [setupKey, resetSetup] = useState(0);
  const [roster, setRoster] = useState(initial.team);
  const [rooms, join] = useState<Membership[]>(initial.rooms);
  const [spaces, dialog] = useState(params.get("space") === "new");
  const [sync, status] = useState("");
  const space = rooms[0];
  const active = saved.find((entry) => entry.id === id);
  const shared = active?.remote;
  const independentRoster = mode === "link" || mode === "replay" || active?.independentRoster;
  const destination = shared ? rooms.find((r) => r.id === shared.space) : space;
  const [conflict, stale] = useState(false);
  const [busy, wait] = useState(false);
  const [unsaved, mark] = useState<ReadonlySet<string>>(() => new Set());
  const lost = unsaved.has(id);
  const warning = lost ? "Your browser isn’t saving changes. Copy a link before leaving." : problem;
  function flag(key: string, failed: boolean) {
    mark((previous) => {
      if (previous.has(key) === failed) return previous;
      const next = new Set(previous);
      if (failed) next.add(key);
      else next.delete(key);
      return next;
    });
  }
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
  useSpaceInvite(initial.legacySpace, selectSpace, warn, () => {
    clean();
    dialog(true);
  });
  function nav(next: View) {
    viewAs(next);
    if (!inside && next !== "Plan" && !setup) {
      show("new");
      set(initial.fresh(roster));
    }
    scrollTo({ top: 0, behavior: "instant" });
  }
  function canLeave() {
    return (
      !lost || decide("Leave this series?", "Changes haven’t been saved. Copy a link to keep them.", "Leave")
    );
  }
  async function openSaved(entry: Saved) {
    if (entry.id === id) {
      nav("Plan");
      return;
    }
    if (await canLeave()) open(entry);
  }
  async function leave(where: string) {
    if (!(await canLeave())) return;
    clean();
    show(where);
    if (where === "new") resetSetup((k) => k + 1);
    viewAs("Plan");
    set(initial.fresh(roster));
    setId("");
    status("");
    stale(false);
    scrollTo({ top: 0, behavior: "instant" });
  }
  function open(entry: Saved, next: View = "Plan") {
    clean();
    setId(entry.id);
    set(entry.series);
    show("saved");
    viewAs(next);
    status(entry.remote?.dirty ? "Changes on this device" : "");
    stale(false);
    dialog(false);
    scrollTo({ top: 0, behavior: "instant" });
  }
  function persist(entry: Saved) {
    flag(entry.id, !write(entry));
    save((prev) => [entry, ...prev.filter((v) => v.id !== entry.id)]);
  }
  function create(series: Series, next: View = "Plan") {
    const entry = item(series, independentRoster);
    open(entry, next);
    persist(entry);
  }
  async function openShared(series: Series, remote: Remote) {
    if (!(await canLeave())) return;
    const existing = saved.find((v) => v.remote?.space === remote.space && v.remote.id === remote.id);
    if (existing?.remote) {
      if (existing.remote.version === remote.version) {
        open(existing);
        return;
      }
      if (
        existing.remote.dirty !== false &&
        !(await decide(
          "Replace unpublished edits?",
          "Loading the team’s latest version will replace your local changes.",
          "Replace",
        ))
      ) {
        open(existing);
        return;
      }
    }
    const entry = {
      ...existing,
      id: existing?.id ?? crypto.randomUUID(),
      series,
      remote,
      updated: Date.now(),
    };
    open(entry);
    persist(entry);
  }
  const edit: Edit = (change) => {
    const next = structuredClone(s);
    change(next);
    if ((!independentRoster && view === "My team") || (setup && next.teams[0].name !== s.teams[0].name)) {
      setRoster(next.teams[0]);
      if (!saveTeam(next.teams[0]))
        warn(
          "Your team changes are only available in this tab. Create a series and copy its link to keep them.",
        );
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
      ...active,
      id,
      series: next,
      updated: Date.now(),
      remote: shared ? { ...shared, dirty: true } : undefined,
    });
    if (shared && !conflict) status("Changes on this device");
  };
  function keepLocal() {
    persist({ id, series: s, updated: Date.now(), independentRoster });
    stale(false);
    status("");
  }
  async function push() {
    if (!destination) return;
    wait(true);
    try {
      const row = await publish(destination, s, shared);
      persist({
        ...active,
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
        error instanceof Removed
          ? error.message + " You still have your local copy."
          : (error as Error).message,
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
      await openShared(latest.series, latest.remote);
    } catch (error) {
      if (error instanceof Removed) keepLocal();
      status((error as Error).message);
    } finally {
      wait(false);
    }
  }

  const sections = [
    ["Series", Layers],
    ["Opponents", Radar],
    ["My team", UsersRound],
  ] as const;
  const tabs = [
    ["Plan", ClipboardList],
    ["Draft", Swords],
    ["Match brief", FileText],
  ] as const;
  useWindowKey((event: KeyboardEvent) => {
    if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k" || event.repeat) return;
    if (
      busy ||
      share ||
      spaces ||
      prompt ||
      rename ||
      (event.target instanceof Element && event.target.closest('[role="dialog"], [role="listbox"]'))
    )
      return;
    event.preventDefault();
    command(true);
  });
  const goto = (n: View | "Series") => (n === "Series" ? leave("list") : nav(n));
  const commands = [
    ...sections.map(([n, Icon]) => ({ name: n, Icon, run: () => goto(n) })),
    ...(inside ? tabs.map(([n, Icon]) => ({ name: n, Icon, run: () => nav(n) })) : []),
    { name: "New series", Icon: Plus, run: () => leave("new") },
    { name: "Team space", Icon: Users, run: () => dialog(true) },
    ...(inside ? [{ name: "Share series", Icon: Link2, run: () => link(s) }] : []),
  ];
  return (
    <div className="flex min-h-dvh flex-col text-sm print:block print:min-h-0">
      <header inert={busy} className="border-b bg-card/60 print:hidden">
        <div className="mx-auto flex max-w-[1336px] flex-wrap items-center gap-x-2 px-4 py-2.5 md:flex-nowrap md:px-8 md:py-3">
          <Brand />
          <nav className="order-last mt-2 flex w-full gap-1 md:order-none md:mt-0 md:ml-4 md:w-auto lg:ml-8">
            {sections.map(([name, Icon]) => {
              const active = name === (scoutView ? view : "Series");
              return (
                <Button
                  key={name}
                  data-nav={name}
                  variant="ghost"
                  size="sm"
                  className={cn(
                    "relative flex-1 text-muted-foreground hover:text-white",
                    active && "text-white",
                  )}
                  aria-current={active ? "page" : undefined}
                  onClick={() => goto(name)}
                >
                  {active && (
                    <motion.span layoutId="nav" className="absolute inset-0 rounded-lg bg-white/[.075]" />
                  )}
                  <Icon />
                  {name}
                </Button>
              );
            })}
          </nav>
          <div className="ml-auto flex items-center gap-1 sm:gap-2">
            <Button
              data-op="commands"
              aria-label="Commands"
              variant="ghost"
              size="sm"
              className="text-muted-foreground max-lg:size-8 max-lg:p-0 lg:mr-2 lg:border"
              onClick={() => command(true)}
            >
              <Search />
              <span className="hidden items-center gap-2 lg:inline-flex">
                Quick find{" "}
                <kbd className="flex items-center gap-0.5 font-sans text-xs">
                  <CommandIcon className="size-3" />K
                </kbd>
              </span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              data-op="space"
              aria-label="Team space"
              className="max-w-42 max-sm:size-8 max-sm:p-0"
              onClick={() => dialog(true)}
            >
              <Users />
              <span className="hidden truncate sm:inline">{space?.name ?? "Team space"}</span>
            </Button>
            <Button size="sm" data-op="new" onClick={() => leave("new")}>
              <Plus />
              New series
            </Button>
          </div>
        </div>
      </header>
      <main
        className={cn(
          "mx-auto w-full max-w-[1336px] flex-1 space-y-4 px-4 pt-5 pb-12 wrap-anywhere md:px-8 md:pt-6 print:m-0 print:space-y-0 print:p-0",
          !inside && "max-w-[1190px] md:pt-9",
        )}
        inert={busy}
      >
        {warning && (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 rounded-lg bg-orange-300/10 px-4 py-3 text-orange-200 print:hidden"
          >
            {warning}
            {inside && (
              <Button size="sm" variant="outline" onClick={() => link(s)}>
                Copy link
              </Button>
            )}
          </div>
        )}
        {mode === "bad" && (
          <div className="space-y-4">
            <h1 className="text-2xl">This link doesn’t open a series.</h1>
            <Button onClick={() => leave("list")}>Go to your series</Button>
          </div>
        )}
        {mode === "list" && (
          <>
            <h1 className="text-3xl font-semibold tracking-tight">Series</h1>
            {last && (
              <div className="flex items-center justify-between rounded-lg bg-primary/10 px-4 py-2">
                Series deleted
                <Button
                  variant="ghost"
                  size="sm"
                  data-op="restore"
                  onClick={() => {
                    persist(last);
                    deleted(null);
                  }}
                >
                  Undo
                </Button>
              </div>
            )}
            {!saved.length ? (
              <div className="space-y-3 rounded-xl border bg-card px-4 py-14 text-center">
                <Layers className="mx-auto size-8 text-primary" />
                <h2 className="text-xl font-semibold">Plan your first series</h2>
                <p className="text-muted-foreground">Choose an opponent to see their champion pools.</p>
                <Button onClick={() => leave("new")}>
                  <Plus />
                  New series
                </Button>
              </div>
            ) : (
              <div className="divide-y overflow-hidden rounded-xl border bg-card">
                {saved.map((entry) => (
                  <article
                    key={entry.id}
                    className="flex flex-wrap items-center gap-2 px-4 py-3 hover:bg-white/[.025] sm:px-5"
                  >
                    <button
                      data-op="open"
                      className="flex min-w-0 grow items-center gap-3 text-left max-sm:w-full"
                      onClick={() => openSaved(entry)}
                    >
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                        {entry.remote ? <Cloud size={18} /> : <Swords size={18} />}
                      </span>
                      <span className="flex-1">
                        <b className="block text-base">{label(entry.series)}</b>
                        <span className="text-muted-foreground">
                          {summary(entry.series)}
                          {unsaved.has(entry.id) && <strong className="ml-2 text-orange-200">Unsaved</strong>}
                        </span>
                      </span>
                      <ChevronRight className="size-4 text-muted-foreground" />
                    </button>
                    <div className="ml-auto flex gap-1 text-muted-foreground sm:ml-4 sm:border-l sm:pl-3">
                      <IconButton label="Rename" onClick={() => renaming(entry)}>
                        <Pencil />
                      </IconButton>
                      <IconButton
                        label="Duplicate"
                        onClick={() =>
                          persist(
                            item(
                              { ...entry.series, title: (label(entry.series) + " copy").slice(0, 60) },
                              entry.independentRoster,
                            ),
                          )
                        }
                      >
                        <Copy />
                      </IconButton>
                      <IconButton label="Share" onClick={() => link(entry.series)}>
                        <Link2 />
                      </IconButton>
                      <IconButton
                        label="Delete"
                        data-op="delete"
                        onClick={() => {
                          if (!remove(entry.id)) {
                            warn("Couldn’t remove that series from your browser.");
                            return;
                          }
                          save(saved.filter((v) => v.id !== entry.id));
                          flag(entry.id, false);
                          deleted(entry);
                        }}
                      >
                        <Trash2 />
                      </IconButton>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </>
        )}
        {setup && (
          <div hidden={scoutView}>
            <Setup
              key={setupKey}
              s={s}
              edit={edit}
              data={data}
              start={create}
              scout={(i) => nav(i ? "Opponents" : "My team")}
            />
          </div>
        )}
        {!inside && !scoutView && mode !== "bad" && (
          <a
            href="/draft?replay=5"
            className="group relative isolate mt-6 flex items-center justify-between gap-3 overflow-hidden rounded-2xl border bg-card p-4 sm:px-6 sm:py-5"
          >
            <img
              alt=""
              src="/Anivia.jpg"
              className="absolute inset-y-0 right-0 -z-10 h-full w-[75%] mask-l-from-35% object-cover opacity-65 transition duration-500 group-hover:scale-105"
            />
            <span>
              <span className="text-xs text-muted-foreground">LCS Spring Playoffs / 23 May 2026</span>
              <strong className="mt-1 block text-base tracking-tight sm:text-xl">
                Cloud9 <span className="mx-1 text-primary">3–2</span> FlyQuest
              </strong>
            </span>
            <span className="flex shrink-0 items-center gap-2 rounded-lg border border-white/25 bg-black/55 px-3 py-2 text-xs font-semibold backdrop-blur-md sm:text-sm">
              <Play size={13} className="fill-current" />
              Replay Game 5
            </span>
          </a>
        )}
        {inside && (
          <div className="space-y-3 print:hidden">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-2xl font-semibold tracking-[-.035em]">{label(s)}</h1>
                <p className="mt-0.5 text-[13px] text-muted-foreground">
                  {summary(s)}
                  {s.before
                    ? " · " + (mode === "replay" ? "23 May 2026 replay" : "Pools before " + s.before)
                    : ""}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {mode !== "saved" && (
                  <Button size="sm" variant="outline" data-op="save-copy" onClick={() => create(s, view)}>
                    <Copy />
                    Save a copy
                  </Button>
                )}
                {mode === "saved" && !lost && (
                  <small className="mr-2 hidden items-center gap-1 text-muted-foreground sm:flex">
                    <Check size={14} className="text-success" />
                    Saved on device
                  </small>
                )}
                {destination && mode === "saved" && (
                  <Button size="sm" disabled={busy} data-op="publish" className="max-w-52" onClick={push}>
                    {busy ? <LoaderCircle className="animate-spin" /> : <Upload />}
                    <span className="truncate">
                      {shared ? "Update " + destination.name : "Publish to team"}
                    </span>
                  </Button>
                )}
                <Button size="sm" variant="outline" data-op="share" onClick={() => link(s)}>
                  <Link2 />
                  Share
                </Button>
              </div>
            </div>
            {sync && (
              <div
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted px-4 py-3"
                role="status"
              >
                {sync}
                {conflict && (
                  <div className="flex flex-wrap gap-2">
                    {destination && (
                      <Button size="sm" data-op="load-latest" onClick={loadLatest}>
                        Load team series
                      </Button>
                    )}
                    <Button size="sm" variant="outline" data-op="keep-local" onClick={keepLocal}>
                      Keep mine as a copy
                    </Button>
                  </div>
                )}
              </div>
            )}
            {mode === "link" && (
              <p className="text-primary">Shared by link. Edits save as a separate copy.</p>
            )}
          </div>
        )}
        {inside && (
          <Tabs
            value={scoutView ? "" : view}
            onValueChange={(v) => nav(v as View)}
            className="gap-4 print:block"
          >
            <div className="border-b print:hidden">
              <TabsList variant="line" aria-label="Series" className="gap-3 px-0 sm:gap-5">
                {tabs.map(([name, Icon]) => (
                  <TabsTrigger key={name} value={name} data-tab={name} className="px-1 after:bg-primary">
                    <Icon />
                    {name}
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>
            <TabsContent value="Plan">
              <Plan s={s} edit={edit} draft={() => nav("Draft")} />
            </TabsContent>
            <TabsContent value="Draft">
              <Draft
                key={current(s).number}
                s={s}
                edit={edit}
                plan={() => nav("Plan")}
                data={data}
                lib={lib}
                modalOpen={Boolean(share || spaces || busy || palette || prompt)}
                replaying={mode === "replay"}
                showResult={() => {
                  const result = structuredClone(s);
                  finish(result, lib.featured.replay[current(s).number - 1].winner!);
                  set(result);
                }}
                advance={(n, step) => set(replay(lib, n, step))}
              />
            </TabsContent>
            <TabsContent value="Match brief">
              <Brief s={s} share={() => link(s)} />
            </TabsContent>
          </Tabs>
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
      </main>
      <Footer />
      {rename && (
        <Modal title="Rename series" close={() => renaming(null)}>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const title = String(new FormData(e.currentTarget).get("title") ?? "").trim();
              if (!title) return;
              persist({
                ...rename,
                remote: rename.remote ? { ...rename.remote, dirty: true } : undefined,
                series: { ...rename.series, title },
                updated: Date.now(),
              });
              renaming(null);
            }}
          >
            <Input
              name="title"
              aria-label="Series name"
              required
              maxLength={60}
              defaultValue={label(rename.series).slice(0, 60)}
            />
            <Button>Save</Button>
          </form>
        </Modal>
      )}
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
      {palette && (
        <Modal title="Quick find" close={() => command(false)} className="sm:max-w-xl">
          <Command className="[&_[cmdk-item]]:p-2.5">
            <CommandInput aria-label="Find a command or series" placeholder="Find a command or series…" />
            <CommandList className="max-h-[45dvh]">
              <CommandEmpty>No commands or series found.</CommandEmpty>
              <CommandGroup heading="Go to">
                {commands.map(({ name, Icon, run }) => (
                  <CommandItem
                    key={name}
                    value={name}
                    data-command={name}
                    onSelect={() => {
                      command(false);
                      run();
                    }}
                  >
                    <Icon />
                    {name}
                  </CommandItem>
                ))}
              </CommandGroup>
              {saved.length > 0 && (
                <CommandGroup heading="Saved series">
                  {saved.map((entry) => (
                    <CommandItem
                      key={entry.id}
                      value={entry.id}
                      keywords={[label(entry.series)]}
                      onSelect={() => {
                        command(false);
                        void openSaved(entry);
                      }}
                    >
                      <Swords />
                      {label(entry.series)}
                      <span className="ml-auto text-xs text-muted-foreground">
                        {summary(entry.series)}
                        {unsaved.has(entry.id) && <strong className="ml-2 text-orange-200">Unsaved</strong>}
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
            </CommandList>
            <div className="border-t pt-3 text-xs text-muted-foreground">
              ↑ ↓ Navigate　 ↵ Open　 Esc Close
            </div>
          </Command>
        </Modal>
      )}
      {prompt}
    </div>
  );
}
library().then(
  (lib) => mount(<Workspace lib={lib} />),
  () => mount(<Failure />),
);
