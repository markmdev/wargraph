# WARGRAPH

**Plan a Fearless Draft series for your League of Legends team.** See what every pick leaves your players and what it takes from theirs, from the first ban through the deciding game.

![Cloud9 can take Gnar from FlyQuest at the cost of one of its own top-lane regulars](docs/screens/draft-cost.png)

[Website](https://wargraph.markmorgan-dev.workers.dev/) · [JetBrains case study](AI_SHOWCASE.md) · [Run this revision locally](#run-it)

The screenshots and walkthrough below use this branch. The hosted version changes separately at release.

## Try it in a minute

1. Open `/draft?replay=5`. It’s 23 May 2026 in the LCS Spring Playoffs. Cloud9 and FlyQuest are tied 2–2. The board opens just before Cloud9’s second ban.
2. Follow the highlighted moves. Watch FlyQuest’s top lane go from two regulars to one with the Anivia ban. Four steps later Cloud9 takes Gnar. FlyQuest has zero regulars left for Top, so it plays Akali, a champion its top laner hadn’t shown that season.
3. Choose **New series**. Pick a team, choose best of 3 or 5, and open the plan. Both lineups are ready to edit.
4. Keep Rakan for Game 3 in the Support slot. Open Game 1, enter six other bans, then try to pick Rakan. You’ll get a chance to change the pick before giving up that plan.

## What a coach can do

| | |
|---|---|
| [![Player pools](docs/screens/pools.png)](docs/screens/pools.png) | **Scout the opponent.** Search by team tag, team or player. Inspect picks, bans, player histories and last-played dates. Swap a player or paste scrim knowledge, one row per role. |
| [![Five games of picks and remaining options](docs/screens/plan.png)](docs/screens/plan.png) | **Plan the series.** Keep champions for later games, enter an ongoing series or reopen an earlier draft. Both teams’ picks carry forward. |
| [![Preview a pick](docs/screens/draft-cost.png)](docs/screens/draft-cost.png) | **Compare open champions.** Sort by cost to them, cost to you or appearances. Preview on hover or tap, then confirm. |
| [![Saved drafts alongside the current draft](docs/screens/compare.png)](docs/screens/compare.png) | **Test alternatives.** Save a draft, undo a move and compare the resulting pools. Swapping a saved draft with the current one preserves both. |
| [![Printable match brief](docs/screens/brief.png)](docs/screens/brief.png) | **Hand off a match brief.** Print one A4 page with each pick’s role, the names of the regulars still open for both teams, keeps, current draft alternatives and notes. |
| [![Copy a series link](docs/screens/sharing.png)](docs/screens/sharing.png) | **Share a copy or work together.** Keep multiple series on one device, send a snapshot or publish to a link-accessible Team Space. Anyone holding the space link can view, update and remove shared series. |

### Two coaching questions

The [Cloud9 category brief](https://cloud9.devpost.com/details/submission-specifics) asks about repetition and changes deep in a series. Choose **Opponents → FlyQuest** from a new series for the whole season.

**What repeats?** In 70 games FlyQuest banned Jarvan IV and Varus 18 times each. Its most frequent picks were Ezreal and Rumble, 14 games apiece. The **All games** panel counts games with each champion on FlyQuest’s own side of the draft.

**What changes in Games 3–5?** Rumble led FlyQuest’s Game 1 picks with 8 of 25, Jayce led Game 2 with 7 of 25 and Rumble returned to the top with 4 of 15 in Game 3. Pantheon joined Jarvan IV and Varus at 5 bans in 15 Game 3s. Orianna drew two bans in three Game 4s. Only two series reached Game 5, too few to infer a reliable pattern.

![FlyQuest bans and picks across all games and by game number](docs/screens/opponent.png)

### How the planner counts

- **Pools follow the player.** A regular is a champion the player picked at least twice in the library window. A coach can add or remove any champion. An empty pool is unknown. A known pool can shrink to zero. Neither prevents a legal pick.
- **Draft rules.** The 20 steps are six bans, six picks, four bans and four picks. All ten picks leave both teams’ options for the rest of the series. Bans expire after the game. Map side and first pick are independent under [First Selection](https://www.leagueoflegends.com/en-gb/news/dev/tldw-for-demacia-dev-update/). A best of 3 ends at two wins and a best of 5 at three.
- **Cost.** For a champion in a role with three open regulars, show 3 → 2. A flex can affect multiple roles on either team. The default order sums `1 / open regulars` over affected opposing roles, then breaks ties by lower cost to your roles and champion name. The list prices a pick in later games, excluding temporary bans from the future pool. A ban preview shows this draft. In the last possible game every preview concerns this draft alone.
- **Counts.** Tendencies count appearances in a team’s games, including games before a roster change. The draft’s Games column adds champion appearances across the selected players’ histories. Neither number is a predicted probability.
- **Plans.** Future columns reflect earlier picks and planned keeps. Only actual picks become unavailable. A conflicting keep stays visible until the coach changes the plan.

### Worked series

The [build script](web/scripts/library.mjs) matches every team’s five player picks to the draft table by game ID. The replay uses the starters in that series and histories from dates **before 23 May**. It follows the team with first pick independently of which side won. The winner field is relative to map side.

| Regulars open across five roles | Game 1 | Game 2 | Game 3 | Game 4 | Game 5 |
|---|---:|---:|---:|---:|---:|
| Cloud9 | 39 | 33 | 28 | 22 | 14 |
| FlyQuest | 44 | 36 | 29 | 22 | 14 |
| FlyQuest Top | 8 | 6 | 5 | 3 | 2 |

Both teams entered Game 5 with 14 role options. Their distributions differed. FlyQuest had six in Jungle and one in Support. Cloud9 had five in Jungle and one each in Bot and Support. Cloud9’s Gnar pick cost its own Top one option out of three and took FlyQuest Top’s last regular. Cloud9 won 3–2. This observation does not establish why they won.

Run `node scripts/series-report.mjs` from `web` after building to [reproduce the counts, draft costs and scores](web/scripts/series-report.mjs).

## Cloud9 × JetBrains

The [event rules](https://cloud9.devpost.com/rules) weight these five criteria equally. Technological Implementation breaks the first tie.

| Criterion | Evidence |
|---|---|
| Technological Implementation | Two JetBrains Junie CLI sessions ([case study](AI_SHOWCASE.md)): offline sparring carry (2 Dec) and live `/draft` keyboard drafting & Redo (29 Dec), each followed by independent red→green review fixes. [IDE run configurations](.idea/runConfigurations) cover the web app, Worker and engine tests. |
| Design | Follow a coach from the [phone setup](docs/screens/draft-390.png) through a [deciding game](docs/screens/replay-390.png), comparison and one-page brief. |
| Potential Impact | A coach has to prepare for longer series before knowing how far they’ll go. In the snapshot, 16 of 33 best-of-fives reached Game 4 and 26 of 68 best-of-threes reached Game 3. The build groups whole matches and reports both counts. |
| Quality of the Idea | A single shared list of unavailable champions misses which team and which roles lose the most. The planner makes that trade visible before a pick and preserves later-game intentions. |
| Presentation | The walkthrough above and annotated game sequence in the app show the end-to-end flow. The submission film is pending. |

### Built with JetBrains

Two headless **JetBrains Junie CLI (`26.9.7`)** sessions contributed production features, each committed untouched and followed by an independent red→green review commit:

1. **2 December 2026 — Offline sparring carry (`wargraph local`):** Junie implemented **Carry into the next game** and standalone brief export in a 13-minute session (`3363f7b`). Claude Code independently reviewed the change and fixed four gaps in replay legality, the final game, request handling and the ban-reset test ([`9fbb1cc`](https://github.com/markmdev/wargraph/commit/9fbb1cc70e6e49b5e36fdc672105797da1a92509)).
2. **29 December 2026 — Live `/draft` keyboard drafting & Redo:** Junie implemented `/`, arrow navigation, `Enter`/`Escape`, `Cmd/Ctrl+Z`, `Cmd/Ctrl+Shift+Z`/`Ctrl+Y` and per-game Redo directly in the live Preact planner (`747c31b`, including a `--resume` pass after the pre-commit hook flagged `document.querySelector`). Cross-family review reproduced five keyboard edge-case bugs in Chromium (publish race, modal `Enter` on Cancel/Close, held `Enter`, stale button focus, `<summary>` `Enter`). A browser regression test caught all five before [`420462c`](https://github.com/markmdev/wargraph/commit/420462c11f6337251f5d74375bbb5284821932ac) fixed them in [PR #7](https://github.com/markmdev/wargraph/pull/7).

After the Junie session, the planner moved from Preact to React 19, Tailwind v4 and shadcn/ui.

[Offline task](docs/jetbrains/junie-task.txt) · [Offline transcript](docs/jetbrains/junie-session-2026-12-02.txt) · [Web task](docs/jetbrains/junie-task-2026-12-29.txt) · [Web transcript](docs/jetbrains/junie-session-2026-12-29.txt) · [Case study](AI_SHOWCASE.md)

### How AI helped

The first concept, WARBOOK, depended on round-level event data that failed the project’s initial feasibility checks. We dropped it. During WARGRAPH’s offline work, real input exposed three assumptions that generated fixtures had missed. A filter discarded full-state snapshots, a session transition overwrote the previous state, and later draft events could arrive before game start. Each failure informed a regression fixture. The [case study](AI_SHOWCASE.md) separates earlier Claude Code work, the Junie session and the later Codex rebuild.

### Offline GRID experiment

The separate Python research pipeline splits time by **whole series**. It trains on 2025, tunes on early 2026 and holds later series back. A conditional-logit next-pick model competes with the stronger of team-by-patch and league-by-patch frequency baselines. A three-class model estimates the first dragon by 14 minutes. Uncertainty comes from resampling whole series. Release criteria were specified before scoring the holdout.

Results are restricted to the [judges’ page](https://wargraph.markmorgan-dev.workers.dev/verified). The access code is supplied separately through the submission. The public planner uses neither model, no GRID data and no output from this experiment.

## Architecture

```mermaid
flowchart LR
  L[Leaguepedia snapshots] --> B[Build and join]
  B --> C[Static team library]
  C --> W[Browser workspace]
  R[TypeScript draft rules] --> W
  W --> S[Device storage]
  W --> F[Snapshot in URL fragment]
  W -->|Explicit publish| T[Worker and SQLite Durable Object]
  J[Judge-only KV] --> V[Authenticated verified route]
```

| Boundary | Ownership |
|---|---|
| [Library](web/src/library.ts) | The build reads three attributed snapshots. Browsers request a static file from this origin and never query Leaguepedia. |
| [Draft and series](web/src/series.ts) | The same legality rules validate interactive play, previous games and imported drafts. The browser computes previews and scores. |
| [Snapshots](web/src/links.ts) | A compressed series travels in the URL fragment. Browsers omit that fragment from server requests. A checksum catches accidental damage. A link is readable by its holder and is not encrypted. Original coach-created series links still import. |
| [Team Spaces](worker/space.js) | The separate space link contains an edit capability. The app supplies it in a same-origin request header. Each space has its own SQLite-backed Durable Object. Publish and refresh are explicit. A stale revision gets HTTP 409, leaving the local copy intact. HTTP 410 means a teammate removed that series. The local plan becomes an independent copy. |
| [Judge Worker](worker/index.js) | Auth precedes reads of private KV. Responses are private and non-cacheable. The renderer belongs to the Worker. Public assets have no scorecard. |

### Scope and limits

The library covers 283 official games, 12 teams and 69 player labels from the 2026 LCS calendar, including promotion. New series use the latest recorded lineups unless you’ve saved changes to My team on this device. Existing series keep their own rosters. Rosters change. The data omits scrims and solo queue. Among Game 3–5 picks by players with at least 15 prior games, 111 of 547 were champions they hadn’t played earlier in the snapshot, counting by player across roles before that date. Small samples and fresh picks matter. WARGRAPH does not predict winners. No professional team has validated it.

Solo series use browser storage subject to available space. Save a snapshot before clearing browser data. The device remembers joined spaces. A shared series stays linked to its original space when you switch teams. Team links confer edit access to everyone holding them. There are no individual accounts, live co-edit cursors or automatic merges. Early access takes no payments.

## Run it

Use Node.js 24 or newer, npm and, for the offline tests, uv. No game API key or licensed pack is needed.

```sh
cd web
npm ci
npm run build
npm start
```

Open [the local site](http://127.0.0.1:8787/) or [Game 5](http://127.0.0.1:8787/draft?replay=5). Wrangler runs locally with simulated bindings. `npm run dev` is the frontend-only Vite loop. Use the Worker for Team Spaces.

From another terminal at the repo root, after building:

```sh
npm --prefix web run setup:browsers
npm --prefix web test
npm --prefix worker test
npm --prefix web run verify
uv --directory engine run --frozen pytest -q
```

[CI](.github/workflows/test.yml) runs the same suites. The local run passed 14 web unit tests, 15 Worker tests, 36 browser scenarios and 124 offline tests. Browser scenarios substitute generated teams and matches, run a real local Worker, exchange a plan in two browser contexts and extract the printed PDF’s contents. Worker tests exercise private route controls and scan the public build for private markers.

## Data and licenses

| Material | Terms and use |
|---|---|
| Code | [MIT](LICENSE) |
| Leaguepedia contributors | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). The [snapshot notice](web/data/NOTICE.md) covers the original tables, adaptations and derived library. |
| Riot Games | Champion names, portraits and base splash art from [Data Dragon](https://developer.riotgames.com/docs/lol#data-dragon), under [Riot’s policies](https://developer.riotgames.com/policies/general). Role suggestions are maintained here. |
| Fonts | [Hanken Grotesk](web/public/fonts/OFL-hanken-grotesk.txt), [Barlow Condensed](web/public/fonts/OFL-barlow-condensed.txt) and [JetBrains Mono](web/public/fonts/OFL-jetbrains-mono.txt), SIL Open Font License. |
| GRID | Hackathon terms cover the offline experiment. Licensed inputs and results are excluded from this repository and the public build. |

WARGRAPH isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
