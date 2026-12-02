# How AI built WARGRAPH

Draft. Sections marked **To capture** need real screen recordings from the JetBrains tools before submission. Nothing below claims a capture that does not exist yet.

## The short version

WARGRAPH is a Fearless draft war room for League of Legends coaches. It was built with AI coding agents. The agents wrote most of the code. The human set the gates, held the data fence and made the kill calls.

Three things are worth showing:

1. **The agents killed our first idea.** We planned a different flagship first. It failed its own real-data gate on Day 1, so we dropped it and pivoted to WARGRAPH the same day.
2. **AI found three parser bugs that only real data exposed.** It then proved each one with a synthetic fixture that fails on the old code.
3. **We report our own misses.** The judge scorecard leads with any gate we failed and keeps slices where the model got worse in plain view.

## 1. Pivot: WARBOOK → WARGRAPH

The first flagship was WARBOOK, a tactical scouting tool built on round-level event data. Before any product work, an AI reviewer wrote a falsifiable gate: exact numeric bars for ingest, joins, sample size and model lift. It also wrote a kill rule: if the real data misses the gate, pivot instead of shipping a weaker product.

WARBOOK's real run came back NO-GO on Day 1. We killed it the same day and moved to WARGRAPH, which had its own gate written before any code:

- ≥5 pp held-out Top-5 opponent-pick lift over the best frequency baseline, with a series-bootstrap lower bound above zero
- ≥0.010 multiclass Brier gain for first dragon by 14:00
- ≥12 held-out Bo5 series that reach Game 4, ≥4 that reach Game 5
- a 10/10 headless hero run on desktop and phone

**To capture:** Junie or AI Assistant chat in the IDE turning the gate table into `engine/wargraph/release.py` and its tests.

## 2. Three parser bugs only real data could find

The first real run crashed before it scored anything. The AI never saw the licensed data. It worked only from aggregate counters the runner was allowed to print: picks, bans, game starts, dragons and events left outside any game. From those counts it inferred three bugs:

| Bug | What went wrong | Fix |
| --- | --- | --- |
| `includesFullState` prefilter | A fast substring filter kept only lines with event markers like `-game`. Full-state snapshots without those markers were silently dropped. | Keep every full-state line. |
| Session increment order | On a new feed session, the new full state was stored before the session counter moved, so it overwrote the previous session's final state. | Move the counter first, then store. |
| Game 2–5 draft routing | In a Bo5, draft events for Games 2–5 can arrive before `series-started-game`, inside states that list several games. They were attached to no game. | Resolve each event to the target game, the only listed game, or the last unfinished listed game. |

Each bug got a synthetic regression fixture first. All three fail on the old parser (checked on a worktree of the earlier commit) and pass on the new one. The synthetic pack now mixes these layouts in, so the full end-to-end test covers them too.

**To capture:** PyCharm's test runner showing the three fixtures red on the old commit and green on the fix.

## 3. Honest results, shown to the right audience

The real backtest ran once, offline, against gates written before any code. The judge-only `/verified` scorecard leads with the gate count and any missed gate, states the pre-registered verdict right below it, and keeps out-of-distribution slices separate even where the model got worse. The licence lets us show results from the licensed data to judges and organizers, not publish them, so the public `/results` page runs the same pipeline on the invented synthetic pack and explains the method instead.

## 4. How the work was split

- **Engine** (Python, `engine/`): parser, Fearless legality, opponent pick policy, macro model, release floor, the gate runner, and the `wargraph` CLI.
- **War room** (TypeScript, `web/`): a deterministic synthetic world, three strategist agents that search the same legal tree, a referee, and the series prep dossier.
- **Judge access** (Cloudflare Worker, `worker/`): `/verified` receipt cards behind a secret, never cached.
- **Proof** (`web/scripts/verify-hero.mjs`): a headless harness that drives the real app ten times on desktop and phone and fails on any missed bar.

## 5. Guardrails we gave the agents

- Licensed match data never enters the repo or any AI context. Agents build and test on an invented synthetic pack with the same schema. The real run happens offline, and it prints only an allowlisted aggregate summary that is scanned for canaries: IDs, names, timestamps and their hashes.
- The public site runs only on synthetic teams, champions and parameters.
- Every UI claim is checked in a real browser, at both viewport sizes, with timing bars.

## Run configurations

`.idea/runConfigurations` ships ready-made PyCharm and WebStorm configurations: engine tests, synthetic pack, local workstation, synthetic demo scorecard, private judge payload, war room dev server, web tests and build, hero harness, Worker tests and Worker dev.

**To capture:**
- [ ] Junie session building a feature from the gate table
- [ ] PyCharm test runner on the parser fixtures
- [ ] WebStorm running the hero harness with the contact sheet
- [ ] AI Assistant explaining a Fearless legality failure
