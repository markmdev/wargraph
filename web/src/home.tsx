import { Popover as PopoverPrimitive } from "radix-ui";
import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowRight,
  ArrowUpRight,
  Ban,
  Check,
  ChevronDown,
  Crosshair,
  LockKeyhole,
  Menu,
  Play,
  Swords,
  UsersRound,
} from "lucide-react";
import { Brand, Face, Footer, Lane, mount, Tip } from "./ui.tsx";
import { Button } from "./components/ui/button.tsx";
import { Popover, PopoverTrigger, PopoverContent } from "./components/ui/popover.tsx";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "./components/ui/tabs.tsx";
import { cn } from "./lib/utils.ts";
import { ROLES, ROLE_LABEL } from "./champions.ts";
import { library, replay, scout, type Library } from "./library.ts";
import { counts, current, excludedFor, options, regulars, remaining, score, seatOf } from "./series.ts";

const container = "mx-auto w-full max-w-[1272px] px-5 sm:px-10";
const sectionTitle = "text-balance text-4xl leading-[1.05] font-semibold tracking-[-.05em] sm:text-[52px]";
function CTA({ small = false }: { small?: boolean }) {
  return (
    <Button
      asChild
      size={small ? "default" : "lg"}
      className={small ? "" : "h-12 px-6 text-base has-[>svg]:px-5"}
    >
      <a href="/draft">
        Plan a series <ArrowRight />
      </a>
    </Button>
  );
}

function Header() {
  const links = ["Game 5", "Features", "Pricing", "FAQ"].map((item, i) => (
    <a
      key={item}
      className="block rounded-lg px-4 py-2 font-medium text-muted-foreground transition-colors hover:text-white"
      href={["#replay", "#features", "#pricing", "#questions"][i]}
    >
      {item}
    </a>
  ));
  return (
    <header className={cn(container, "relative z-10 flex h-17 items-center gap-2 sm:h-21")}>
      <Brand />
      <nav className="mx-auto hidden text-sm md:flex">{links}</nav>
      <div className="ml-auto md:ml-0">
        <CTA small />
      </div>
      <Popover>
        <PopoverTrigger asChild>
          <Button aria-label="Menu" className="md:hidden" size="icon-sm" variant="ghost">
            <Menu />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-48 p-2">
          {links.map((link) => (
            <PopoverPrimitive.Close key={link.key} asChild>
              {link}
            </PopoverPrimitive.Close>
          ))}
        </PopoverContent>
      </Popover>
    </header>
  );
}

function Hero({ lib }: { lib: Library | null }) {
  const [index, show] = useState(0);
  const game = lib?.featured.replay[4];
  const action = game?.actions[index ? 6 : 2];
  const name = action?.champion ?? (index ? "Gnar" : "Anivia");
  const s = lib ? replay(lib, 5, index ? 6 : 2) : null;
  const top = s && regulars(s.teams[1].players[0]);
  const open = s && remaining(s, excludedFor(s))[1][0];
  const after = open?.filter((c) => c !== name);
  const team = s && action ? s.teams[seatOf(current(s), action.side)].name : "Cloud9";
  return (
    <div className="relative isolate overflow-clip">
      <div className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_68%_45%,#221e43,transparent_63%)]" />
      <AnimatePresence initial={false}>
        <motion.div
          key={index}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.48 }}
          className="absolute inset-x-0 bottom-[142px] -z-10 h-96 mask-[linear-gradient(to_bottom,transparent,black_35%,black_60%,transparent)] sm:bottom-[212px] sm:h-[500px] lg:inset-y-0 lg:top-0 lg:left-[29%] lg:h-full lg:mask-[linear-gradient(to_right,transparent,black_40%)]"
        >
          <img
            alt=""
            fetchPriority="high"
            src={index ? "/Gnar.jpg" : "/Anivia.jpg"}
            className={cn(
              "size-full object-cover mask-[linear-gradient(to_bottom,transparent_0%,black_28%,black_59%,transparent_100%)]",
              index ? "-translate-y-[16%] object-[77%_center] lg:-translate-y-[20%]" : "object-[43%_center]",
            )}
          />
        </motion.div>
      </AnimatePresence>
      <Header />
      <section
        className={cn(
          container,
          "grid items-start gap-6 pt-10 pb-12 sm:pt-14 sm:pb-20 lg:min-h-[655px] lg:grid-cols-[.94fr_1.06fr] lg:gap-10 lg:pt-20 lg:pb-24 xl:min-h-[720px] xl:pt-26",
        )}
      >
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.42 }}
          className="max-lg:mx-auto max-lg:text-center"
        >
          <div className="mb-5 inline-flex items-center gap-2 text-sm font-medium text-[#d3c7ff] sm:mb-6">
            <Swords size={16} />
            Fearless Draft for League of Legends
          </div>
          <h1 className="text-[clamp(2.25rem,10.6vw,4.7rem)] lg:text-[clamp(4rem,7vw,5.6rem)] leading-[.99] font-semibold tracking-[-.068em]">
            Draft Game 1<br className="hidden lg:block" /> with <br className="lg:hidden" />
            <span className="text-primary">Game 5</span>
            <br className="hidden lg:block" /> in mind.
          </h1>
          <p className="mt-5 max-w-[445px] text-[17px] leading-[1.48] text-[#c2c2d0] max-lg:mx-auto sm:mt-7 sm:text-xl">
            Every pick is gone for the rest of the series. See what each one leaves your players and what it
            takes from theirs before you lock it in.
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-2 max-lg:justify-center sm:mt-9 sm:gap-4">
            <CTA />
            <Button asChild variant="ghost" className="h-12 has-[>svg]:px-2 sm:text-base">
              <a href="/draft?replay=5">
                <Play className="size-3.5 fill-current" /> Replay Game 5
              </a>
            </Button>
          </div>
          <p className="mt-4 text-sm text-slate-300">Free during early access. No account needed.</p>
        </motion.div>
        <div className="relative mx-auto w-full max-w-[535px] self-end pt-37 sm:pt-55 lg:mr-0 lg:pt-0">
          {s && top && open && after && (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4 }}
              className="rounded-2xl border border-white/18 bg-[#0f1019]/82 shadow-[0_24px_70px_#0008,inset_0_1px_0_#ffffff12] backdrop-blur-xl"
            >
              <div className="flex items-center justify-between gap-2 border-b px-4 py-3.5 sm:px-6 sm:py-4">
                <div className="flex items-center gap-2.5 font-semibold tracking-tight sm:gap-4 sm:text-lg">
                  {s.teams[0].name}{" "}
                  <span className="font-mono text-sm text-white/75">{score(s).join("–")}</span>{" "}
                  {s.teams[1].name}
                </div>
                <span className="text-sm text-white/75">Game 5</span>
              </div>
              <div className="p-4 sm:p-6">
                <div className="grid grid-cols-2 gap-2.5">
                  {[2, 6].map((step, i) => {
                    const event = game!.actions[step];
                    return (
                      <button
                        key={event.champion}
                        data-highlight={event.champion}
                        aria-pressed={i === index}
                        onClick={() => show(i)}
                        className="relative flex items-center gap-2 rounded-xl border border-transparent bg-white/5 p-2.5 text-left hover:bg-white/10 sm:gap-3 sm:p-3"
                      >
                        {i === index && (
                          <motion.span
                            layoutId="event"
                            className="absolute inset-0 rounded-xl bg-primary/10 ring-1 ring-primary"
                          />
                        )}
                        <Face name={event.champion} size={44} className="size-8 sm:size-11" />
                        <span className="relative">
                          <span className="flex items-center gap-1 text-[11px] text-white/75 sm:text-xs">
                            {i ? <Crosshair size={12} /> : <Ban size={12} />}
                            {team} {event.kind}
                          </span>
                          <b className="sm:text-lg">{event.champion}</b>
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className="mt-4 flex items-center justify-between sm:mt-5">
                  <span className="flex items-center gap-2 text-sm text-white/85">
                    <Lane role="TOP" icon />
                    {s.teams[1].name} top regulars
                  </span>
                  <span
                    aria-live="polite"
                    className="flex items-center gap-2 text-xl font-semibold tabular-nums"
                  >
                    {open.length} <ArrowRight size={16} className="text-muted-foreground" />
                    <motion.span
                      key={index}
                      initial={{ opacity: 0, y: 5 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="text-primary"
                      data-left={after.length}
                    >
                      {after.length}
                    </motion.span>
                  </span>
                </div>
                <div className="mt-3 flex justify-between gap-1.5">
                  {top
                    .slice()
                    .sort((a, b) => Number(open.includes(a)) - Number(open.includes(b)))
                    .map((c) => (
                      <Tip
                        text={c + " · " + (c === name ? action?.kind : open.includes(c) ? "Open" : "Used")}
                        key={c}
                      >
                        <span
                          className={cn(
                            "relative flex-1 rounded-lg",
                            c === name ? "ring-2 ring-primary" : "",
                          )}
                        >
                          <Face
                            name={c}
                            size={48}
                            className={cn(
                              "w-full transition duration-300",
                              !open.includes(c) && "opacity-40 grayscale",
                            )}
                          />
                          {!after.includes(c) && (
                            <span
                              className={cn(
                                "absolute inset-0 flex -rotate-45 items-center",
                                c === name ? "text-primary" : "text-white/40",
                              )}
                            >
                              <span className="w-full border-t-2 border-current shadow" />
                            </span>
                          )}
                        </span>
                      </Tip>
                    ))}
                </div>
              </div>
            </motion.div>
          )}
        </div>
      </section>
    </div>
  );
}

function SeriesStory({ lib }: { lib: Library }) {
  const games = lib.featured.replay.map((g) => {
    const s = replay(lib, g.number);
    return counts(s, excludedFor(s)).map((team) => team.reduce<number>((n, v) => n + (v ?? 0), 0));
  });
  const max = Math.max(1, ...games.flat());
  return (
    <section
      id="replay"
      className={cn(container, "grid items-center gap-10 border-t py-16 sm:py-24 lg:grid-cols-2 lg:gap-20")}
    >
      <div>
        <p className="mb-5 font-medium text-primary">LCS Spring Playoffs / 23 May 2026</p>
        <h2 className={sectionTitle}>Two regulars left. Cloud9 took both off the board.</h2>
        <p className="mt-6 max-w-lg text-lg leading-relaxed text-muted-foreground">
          FlyQuest’s top laner had played eight champions more than once that season. Six were gone by Game 5.
          Cloud9 banned Anivia, then first-picked Gnar.
        </p>
        <a
          className="mt-6 inline-flex items-center gap-2 font-semibold text-primary hover:underline"
          href="/draft?replay=1"
        >
          Step through the series <ArrowRight size={17} />
        </a>
      </div>
      <div>
        <h3 className="text-lg font-semibold">Regulars still open before each game</h3>
        <div className="mt-4 flex gap-5 text-sm">
          {lib.featured.names.map((n, i) => (
            <span key={n} className="flex items-center gap-2">
              <i className={cn("size-2 rounded-full", i ? "bg-primary" : "bg-ally")} />
              {n}
            </span>
          ))}
        </div>
        <div className="mt-6 flex justify-between gap-1 border-b">
          {games.map((totals, i) => (
            <a
              key={i}
              href={"/draft?replay=" + (i + 1)}
              className="group flex flex-1 flex-col items-center rounded-t-lg pt-3 hover:bg-white/5"
            >
              <div className="flex h-40 items-end justify-center gap-1">
                {totals.map((v, t) => (
                  <motion.span
                    initial={{ height: 0 }}
                    whileInView={{ height: (v / max) * 100 + "%" }}
                    viewport={{ once: true }}
                    transition={{ duration: 0.4, delay: i * 0.04 }}
                    key={t}
                    className={cn(
                      "relative w-5 rounded-t sm:w-8",
                      t ? "bg-primary/70 group-hover:bg-primary" : "bg-ally/70 group-hover:bg-ally",
                    )}
                  >
                    <span className="absolute -top-6 w-full text-center font-mono text-xs">{v}</span>
                  </motion.span>
                ))}
              </div>
              <span className="my-3 text-xs text-muted-foreground group-hover:text-white sm:text-sm">
                Game {i + 1}
              </span>
            </a>
          ))}
        </div>
        <p className="mt-3 text-sm text-muted-foreground">
          Champions each starter had picked at least twice before this series, added up across all five roles.
        </p>
      </div>
    </section>
  );
}

const features = [
  [
    "Scouting",
    "Your next opponent, already filled in.",
    "See each starter’s champion pool and how the team’s picks and bans change by game. Add the picks you’ve seen in scrims or paste in your own roster.",
  ],
  [
    "Planning",
    "Decide what you’re keeping, and for when.",
    "Lay out a best of 3 or 5. Keep Rakan for Game 4 and you’ll get a warning if either team takes it early.",
  ],
  [
    "Drafting",
    "Know the price before you lock.",
    "Rank open champions by what they cost each team. Compare two drafts side by side, then print a one-page brief or send your players a link.",
  ],
];
function Features({ lib }: { lib: Library }) {
  const team = scout(lib).team(lib.featured.names[1]);
  const s = replay(lib, 5, 2);
  const [active, set] = useState("Scouting");
  return (
    <div id="features" className="border-y bg-white/[.02]">
      <Tabs
        value={active}
        onValueChange={set}
        className={cn(container, "grid items-center gap-8 py-16 sm:py-24 lg:grid-cols-2 lg:gap-20")}
      >
        <div>
          <TabsList aria-label="Features">
            {features.map(([name]) => (
              <TabsTrigger key={name} value={name} className="px-4">
                {name}
              </TabsTrigger>
            ))}
          </TabsList>
          {features.map(([name, title, copy]) => (
            <TabsContent key={name} value={name}>
              <h2 className={cn(sectionTitle, "mt-7")}>{title}</h2>
              <p className="mt-5 max-w-lg text-lg leading-relaxed text-muted-foreground">{copy}</p>
              <div className="mt-7">
                <CTA />
              </div>
            </TabsContent>
          ))}
        </div>
        <motion.div
          key={active}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-2xl border bg-card p-5 text-sm shadow-2xl sm:p-8"
        >
          {active === "Scouting" ? (
            <>
              <h3 className="mb-4 text-xl font-semibold">
                {team.name} <span className="ml-1 text-sm font-normal text-muted-foreground">LCS 2026</span>
              </h3>
              {team.players.map((p, i) => (
                <div key={i} className="flex items-center gap-3 border-t py-2.5">
                  <span className="text-muted-foreground">
                    <Lane role={ROLES[i]} icon />
                  </span>
                  <b>{ROLE_LABEL[ROLES[i]]}</b>
                  <span className="ml-auto flex -space-x-1 sm:space-x-1">
                    {p.regulars.slice(0, 5).map((c) => (
                      <Face key={c} size={30} name={c} />
                    ))}
                  </span>
                  <span className="w-6 text-right text-muted-foreground">
                    {p.regulars.length > 5 ? "+" + (p.regulars.length - 5) : ""}
                  </span>
                </div>
              ))}
            </>
          ) : active === "Planning" ? (
            <>
              <h3 className="mb-4 text-xl font-semibold">
                Series plan <span className="ml-1 text-sm font-normal text-muted-foreground">Best of 5</span>
              </h3>
              {["Bard", "Leona", "Nautilus", "Rakan", "Alistar"].map((n, i) => (
                <div key={n} className="flex items-center gap-3 border-t py-2.5">
                  <span className="text-muted-foreground">Game {i + 1}</span>
                  <Lane role="SUP" icon />
                  <Face name={n} size={30} />
                  {n}
                  <LockKeyhole size={15} className="ml-auto text-primary" />
                </div>
              ))}
            </>
          ) : (
            <>
              <h3 className="mb-4 text-xl font-semibold">
                Open champions <span className="ml-1 text-sm font-normal text-muted-foreground">Game 5</span>
              </h3>
              <div className="mb-2 grid grid-cols-[1.25fr_1fr_1fr] text-xs text-muted-foreground">
                <span>Champion</span>
                <span>Costs them</span>
                <span>Costs you</span>
              </div>
              {options(s)
                .slice(0, 5)
                .map((c) => (
                  <div key={c.name} className="grid grid-cols-[1.25fr_1fr_1fr] items-center border-t py-2.5">
                    <span className="flex items-center gap-2">
                      <Face name={c.name} size={30} />
                      {c.name}
                    </span>
                    {[1, 0].map((t) => (
                      <span className={t ? "text-rival" : "text-ally"} key={t}>
                        {c.losses[t].map((l) => (
                          <span key={l.role} className="block">
                            {ROLE_LABEL[l.role]} {l.left} → {l.left - 1}
                          </span>
                        ))}
                        {!c.losses[t].length && "—"}
                      </span>
                    ))}
                  </div>
                ))}
            </>
          )}
        </motion.div>
      </Tabs>
    </div>
  );
}

const questions = [
  [
    "Does WARGRAPH choose the pick?",
    "It ranks open champions by what each costs both teams. You make the call.",
  ],
  [
    "Which teams can I scout?",
    "The 2026 LCS library covers 12 teams, including promotion matches. Paste in champion pools for any other team.",
  ],
  [
    "Which formats can I plan?",
    "Best of 3 and best of 5 with Fearless Draft. Set map side and first pick separately.",
  ],
  [
    "What if a player picks something new?",
    "Add it to their champion pool. Their remaining options update across the series.",
  ],
  [
    "Who can see my plans?",
    "Your series stay in your browser until you share a copy or publish to a team space. Anyone with the team space link can view, edit or remove published series. A series link alone opens a separate copy.",
  ],
];
function Pricing() {
  return (
    <section id="pricing" className={cn(container, "py-16 sm:py-24")}>
      <h2 className={cn(sectionTitle, "text-center")}>Free during early access.</h2>
      <div className="mx-auto mt-10 grid max-w-4xl gap-5 md:grid-cols-2">
        {["Solo", "Team"].map((plan, i) => (
          <div
            key={plan}
            className={cn(
              "flex flex-col items-start rounded-2xl border p-7 sm:p-9",
              i ? "border-primary/20 bg-linear-to-br from-primary/12 to-card" : "bg-card",
            )}
          >
            <h3 className="flex items-center gap-2 text-xl font-semibold">
              {i ? <UsersRound /> : <Swords />}
              {plan}
            </h3>
            <p className="my-4 text-3xl font-semibold tracking-tight">
              Free
              {i === 1 && (
                <>
                  <span className="text-base font-medium tracking-normal"> during early access</span>
                  <span className="mt-1 block text-base font-normal tracking-normal text-muted-foreground">
                    $49 per team per month afterwards
                  </span>
                </>
              )}
            </p>
            <ul className="mb-7 space-y-3 text-muted-foreground">
              {(i
                ? [
                    "Everything in Solo",
                    "One space for coaches, analysts and players",
                    "Publish plans and updated pools to your team",
                  ]
                : [
                    "Unlimited best of 3 and best of 5 series",
                    "Scouting, series plans and ranked options",
                    "Printable match briefs and share links",
                  ]
              ).map((v) => (
                <li key={v} className="flex items-start gap-2">
                  <Check className="mt-1 size-4 shrink-0 text-primary" />
                  {v}
                </li>
              ))}
            </ul>
            <Button asChild size="lg" className="mt-auto" variant={i ? "default" : "outline"}>
              <a href={i ? "/draft?space=new" : "/draft"}>
                {i ? "Create a team space" : "Plan a series"} <ArrowRight />
              </a>
            </Button>
          </div>
        ))}
      </div>
      <div id="questions" className="mx-auto max-w-3xl pt-18 sm:pt-28">
        <h2 className="mb-7 text-3xl font-semibold tracking-tight">Common questions</h2>
        {questions.map(([question, answer]) => (
          <details key={question} className="group border-t py-5">
            <summary className="flex list-none items-center justify-between gap-5 text-lg font-medium">
              {question}
              <ChevronDown className="size-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
            </summary>
            <p className="mt-3 pr-7 leading-relaxed text-muted-foreground">{answer}</p>
          </details>
        ))}
        <a
          className="mt-12 flex items-center justify-between gap-4 rounded-2xl bg-primary p-6 text-2xl font-semibold tracking-tight text-primary-foreground transition hover:bg-[#d2c7ff] sm:p-9 sm:text-4xl"
          href="/draft"
        >
          Who do you play next? <ArrowUpRight />
        </a>
      </div>
    </section>
  );
}

function Home({ lib = null, failed = false }: { lib?: Library | null; failed?: boolean }) {
  return (
    <>
      <main>
        <Hero lib={lib} />
        {lib && (
          <>
            <SeriesStory lib={lib} />
            <Features lib={lib} />
          </>
        )}
        {failed && (
          <p role="alert" className="p-6 text-center">
            Couldn’t load the series. <Button onClick={() => location.reload()}>Retry</Button>
          </p>
        )}
        <Pricing />
      </main>
      <Footer />
    </>
  );
}
if (location.hash.startsWith("#series=")) location.replace("/draft" + location.hash);
else {
  mount(<Home />);
  library().then(
    (lib) => mount(<Home lib={lib} />),
    () => mount(<Home failed />),
  );
}
