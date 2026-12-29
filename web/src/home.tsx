import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { ArrowRight, Ban, Crosshair, Play, Plus, ChevronRight, Menu } from "lucide-preact";
import { ROLES } from "./champions.ts";
import { Brand, Face, Footer, root, Lane } from "./ui.tsx";
import { library, replay, type Library } from "./library.ts";
import { counts, excludedFor, options } from "./series.ts";
import "./home.css";

function CTA() {
  return (
    <a class="btn primary" href="/draft">
      Plan a series <ArrowRight />
    </a>
  );
}
function Hero() {
  const [first, select] = useState(true),
    [menu, toggle] = useState(false);
  return (
    <>
      <header class="wrap between">
        <Brand />
        <nav class={menu ? "open" : ""} onClick={() => toggle(false)}>
          {["Scouting", "Planning", "Drafting", "Pricing"].map((n) => (
            <a href={"#" + n.toLowerCase()}>{n}</a>
          ))}
        </nav>
        <div class="row">
          <CTA />
          <button class="icon mobileNav" aria-label="Menu" aria-expanded={menu} onClick={() => toggle(!menu)}>
            <Menu />
          </button>
        </div>
      </header>
      <section class={"hero " + (first ? "ice" : "fire")}>
        <div class="heroArt" aria-hidden="true" />
        <div class="wrap">
          <div class="pitch">
            <div class="eyebrow">
              <span /> League of Legends &nbsp; / &nbsp; Fearless Draft
            </div>
            <h1>
              Draft Game 1<br />
              with <em>Game 5</em>
              <br />
              in mind.
            </h1>
            <p>
              Every pick is gone for the rest of the series. See what each one leaves your players and what it
              takes from theirs, before you lock it in.
            </p>
            <div class="row">
              <CTA />
              <a class="watch" href="/draft?replay=5">
                <Play /> Step through Game 5
              </a>
            </div>
            <small>Free during early access. No account needed.</small>
          </div>
          <div class="match">
            <div>
              <div class="eyebrow">LCS Spring Playoffs / 23 May 2026</div>
              <strong>
                Cloud9 <span>vs</span> FlyQuest
              </strong>
            </div>
            <div class="moves">
              {["Anivia", "Gnar"].map((c, i) => (
                <button onClick={() => select(!i)} aria-pressed={first === !i}>
                  <Face name={c} size={46} />
                  <div>
                    <small>
                      {i ? <Crosshair /> : <Ban />} Cloud9 {i ? "pick" : "ban"}
                    </small>
                    <b>{c}</b>
                  </div>
                </button>
              ))}
            </div>
            <div class="impact">
              <div class="eyebrow">FlyQuest · Top regulars</div>
              <b>
                {first ? "2" : "1"} <ArrowRight /> {first ? "1" : "0"}
              </b>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
function Story({ lib }: { lib: Library }) {
  const series = [1, 2, 3, 4, 5].map((n) => replay(lib, n));
  const stats = series.map((s) =>
    counts(s, excludedFor(s)).map((t) => t.reduce<number>((v, c) => v + (c ?? 0), 0)),
  );
  const s = series[4];
  return (
    <>
      <section class="story wrap">
        <div>
          <p class="eyebrow">The deciding game</p>
          <h2>
            Two regulars left.
            <br />
            Cloud9 took both off the board.
          </h2>
          <p>
            FlyQuest’s top laner had picked eight champions more than once that season. Six were used in the first
            four games. Cloud9 banned Anivia, then first-picked Gnar.
          </p>
          <a href="/draft?replay=1">
            Step through the series <ArrowRight />
          </a>
        </div>
        <div class="plot">
          <h3>Regulars still open before each game</h3>
          <div class="row">
            <span>Cloud9</span>
            <span>FlyQuest</span>
          </div>
          <div class="columns">
            {stats.map((pair, i) => (
              <a href={"/draft?replay=" + (i + 1)}>
                {pair.map((n) => (
                  <div style={{ height: n * 3.1 + "px" }}>
                    <b>{n}</b>
                  </div>
                ))}
                <small>Game {i + 1}</small>
              </a>
            ))}
          </div>
          <small>
            Champions each starter had picked more than once that season, added up across the five roles.
          </small>
        </div>
      </section>
      <section class="wrap features">
        <article id="scouting">
          <div class="eyebrow">Scouting</div>
          <h2>Your next opponent, already filled in.</h2>
          <p>
            See who they pick, who they ban and what changes by Game 3. Add picks you’ve seen in scrims or paste a
            whole team from your spreadsheet.
          </p>
          <div class="mini">
            <b>FlyQuest</b>
            {s.teams[1].players.map((p, i) => (
              <div class="between">
                <Lane role={ROLES[i]} />
                <div class="row">
                  {p.regulars.slice(0, 5).map((c) => (
                    <Face name={c} size={28} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </article>
        <article id="planning">
          <div class="eyebrow">Planning</div>
          <h2>Decide what to keep for later.</h2>
          <p>
            Lay out every game in a best of 3 or 5. Keep Rakan for Game 4 and you’ll get a warning if either team
            takes it early.
          </p>
          <div class="mini">
            <b>Series plan</b>
            {[1, 2, 3, 4, 5].map((n) => (
              <div class="between">
                <span>Game {n}</span>
                {n === 4 ? (
                  <div class="row">
                    <Face name="Rakan" size={28} />
                    Keep Rakan
                  </div>
                ) : (
                  <span class="dash" />
                )}
              </div>
            ))}
          </div>
        </article>
        <article id="drafting">
          <div class="eyebrow">Drafting</div>
          <h2>Know the cost before you lock.</h2>
          <p>
            Rank the options for both teams. Compare drafts side by side, then print a one-page brief or send a
            copy to your players.
          </p>
          <div class="mini">
            <b>Costs FlyQuest · Game 5</b>
            {options(s)
              .filter((c) => c.losses[1].length)
              .slice(0, 5)
              .map((c) => (
                <div class="between">
                  <div class="row">
                    <Face name={c.name} size={28} />
                    {c.name}
                  </div>
                  <div class="row">
                    <Lane role={c.losses[1][0].role} />
                    {c.losses[1][0].left} → {c.losses[1][0].left - 1}
                  </div>
                </div>
              ))}
          </div>
        </article>
      </section>
    </>
  );
}
const faq = [
  ["Does WARGRAPH choose the pick?", "It ranks open champions by what each costs both teams. You make the call."],
  [
    "Which teams can I scout?",
    "The 2026 LCS library includes 12 teams, including promotion matches. You can paste champion pools for any other team.",
  ],
  [
    "Which formats work?",
    "Best of 3 and best of 5 with Fearless Draft. Set side and pick order independently for each game.",
  ],
  [
    "What if someone picks a new champion?",
    "Add the champion to their pool and the rest of your series updates. You can always draft a champion outside a player’s pool.",
  ],
  [
    "Who can see my plans?",
    "Your series stay in your browser until you share a copy or publish to a team space. Anyone with the team space link can view and edit its series. A series link alone opens a separate copy.",
  ],
];
function Pricing() {
  return (
    <section class="wrap lower">
      <div id="pricing">
        <h2>Free during early access.</h2>
        <div class="plans">
          <article>
            <h3>Solo</h3>
            <b>Free</b>
            <p>Every team in the library, unlimited series, ranked options, match briefs and share links.</p>
            <CTA />
          </article>
          <article>
            <h3>Team</h3>
            <b>$49/team/mo · Free during early access</b>
            <p>
              Everything in Solo plus one shared space for your coaches, analysts and players to update series and
              champion pools.
            </p>
            <a class="btn" href="/draft?space=new">
              Create a team space <ChevronRight />
            </a>
          </article>
        </div>
      </div>
      <div>
        {faq.map(([q, a]) => (
          <details>
            <summary>
              {q}
              <Plus />
            </summary>
            <p>{a}</p>
          </details>
        ))}
      </div>
      <div class="between">
        <h2>Who do you play next?</h2>
        <CTA />
      </div>
    </section>
  );
}
function Home() {
  const [lib, set] = useState<Library | null>(null);
  useEffect(() => {
    library()
      .then(set)
      .catch((error) => console.error("Team library unavailable", error.name));
  }, []);
  return (
    <div class="home">
      <Hero />
      {lib && <Story lib={lib} />}
      <Pricing />
      <Footer />
    </div>
  );
}
if (location.hash.startsWith("#series=")) location.replace("/draft" + location.hash);
else render(<Home />, root);
