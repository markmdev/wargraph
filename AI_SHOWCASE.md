# How AI built WARGRAPH

WARGRAPH is a Fearless draft war room for League of Legends coaches. AI coding agents wrote most of the code. A human set the gates, held the data fence, reviewed every diff and made the kill calls.

This page separates two things:

1. **One JetBrains Junie session**, run on 2 December 2026, with its prompt, transcript, diff, review and tests in the repo. This is the only WARGRAPH code a JetBrains AI tool wrote.
2. **The project's earlier history**, built by Claude Code agents before Junie was involved. It is here for context. Junie did not write any of it.

## 1. Junie adds "Carry into the next game" to the local sparring board

### The problem

`wargraph local` lets a coach redraft a held-out Game 3+ against the frozen opponent pick policy, with the Fearless vault enforced. When the 10th pick landed, the board showed First Dragon odds and stopped. In a Bo5, the coach's next question is: *if we draft this, what is left for Game 4?*

### The fence Junie worked inside

- [`.junie/guidelines.md`](.junie/guidelines.md) tells Junie that licensed GRID data never enters the project or its context. It may not read outside the project or pass a real `--pack`. It works on the invented synthetic pack only, and writes no code comments.
- [`.aiignore`](.aiignore) keeps pack files, private outputs and judge payloads out of JetBrains AI context.
- Junie ran in a fresh worktree branched from `public-clean`, with no pack on disk apart from the synthetic one the tests generate.
- It ran headless with anonymous statistics off:

```
junie --project <repo> --skip-update-check --share-anonymous-statistics=false \
      --output-format=text --task "$(cat docs/jetbrains/junie-task.txt)"
```

### The prompt

[`docs/jetbrains/junie-task.txt`](docs/jetbrains/junie-task.txt) is the whole task, verbatim. In short:

- A "Carry into Game N+1" POST on a finished Game 3 or 4 board. It returns 303 to a new board whose vault gains the 10 sparred picks, with no fixed bans. Bad drafts return 422.
- An "Export brief" download: standalone, no-store HTML with the picks, the policy's top 5 at every pick, First Dragon odds, the carried locks and the pack's provenance label.
- Tests first, in `engine/tests/test_local_sparring_carry.py`, synthetic pack only.

### What Junie did

The run took 13 minutes (19:25–19:37 UTC). Full terminal output: [`docs/jetbrains/junie-session-2026-12-02.txt`](docs/jetbrains/junie-session-2026-12-02.txt). Only ANSI codes and the worktree path were changed.

- It read `local.py`, `spar.py` and the existing sparring tests, then ran the suite: **119 passed**.
- It wrote `test_local_sparring_carry.py` first and ran it: **3 failed**.
- It added the carried-game model to `spar.py`, plus the carry route, the brief and the POST handler to `local.py`. Then it iterated: 2 failed, 1 failed, and finally **3 passed**.
- It ran the full engine suite (**122 passed**) and the web and Worker tests.
- It started the headless hero harness twice. Both runs hit Junie's 60-second command limit before the final summary. The trials they reached passed, and the review reran the harness in full.
- One slip: its first test command ran from the wrong folder and left a stray `engine/engine` directory. Junie noticed and removed it.

Junie's work is commit **`3363f7b`**, committed exactly as Junie left the tree (`git show 3363f7b`).

### What human review caught

Every line of Junie's diff was read, and its claims were rerun. Each gap below got a failing test before the fix. All three new tests fail on Junie's commit and pass on the review commit, **`9fbb1cc`**.

| Gap in Junie's version | Why it matters | Fix |
| --- | --- | --- |
| A hand-edited `?carried=` link only checked for unknown, duplicate or already-vaulted champions | A Game 3 *banned* champion could be "carried" into Game 4, so the vault could hold a draft that was never legal | Each carried draft replays through the same referee as a live board. A forged link returns 400 |
| The Game 5 brief listed "Fearless locks carried into Game 6" | A Bo5 ends at Game 5 | The Game 5 brief shows that game's vault and says the series ends there |
| POST trusted `Content-Length` | A non-numeric value dropped the connection with a traceback, and a huge value hung the reader | 400 for a bad length, 413 above 4 KB. The loopback Host guard on POST now has a test |
| The "bans come back" test passed if any one Game 3 ban was legal again | The test was weaker than the rule | It now asserts all ten Game 3 bans are legal in Game 4 |

The review also folded Junie's two copy-pasted URL builders into one, dropped an unused `route()` wrapper, and reused the board's ranks in the brief instead of recomputing them. The carried board's subtitle now says where it came from.

### Red → green

| Run | Result |
| --- | --- |
| Junie's 3 tests on `5e276f1` (before Junie) | 3 failed |
| Junie's 3 tests on `3363f7b` (Junie's commit) | 3 passed |
| The 3 review tests on `3363f7b` | 3 failed |
| All 6 tests on `9fbb1cc` | 6 passed |
| Full engine suite on `9fbb1cc` | 125 passed |

![Junie session and red-green proof](docs/jetbrains/junie-session-proof.png)

### The feature, live on the synthetic pack

`wargraph local --pack <synthetic pack> --no-open`, driven in headless Chromium: Game 3 drafted to completion, then "Carry into Game 4".

- The vault went from **20 to 30**.
- **0 of 10** Game 3 picks were offered in Game 4.
- **10 of 10** Game 3 bans were legal again.
- POSTing a vaulted champion returned **422**.
- The brief came back `Cache-Control: no-store` as an attachment. The browser logged no page errors.

![Carried Game 4 board on the synthetic pack](docs/jetbrains/sparring-carry-g4.png)

The exported brief, opened from the downloaded file after the Game 4 draft:

![Exported sparring brief](docs/jetbrains/sparring-brief.png)

## 2. Project history before Junie (Claude Code agents)

### Pivot: WARBOOK → WARGRAPH

The first flagship was WARBOOK, a tactical scouting tool built on round-level event data. Before any product work, an AI reviewer wrote a falsifiable gate: exact bars for ingest, joins, sample size and model lift. It also wrote a kill rule: if real data misses the gate, pivot rather than ship a weaker product.

WARBOOK's real run came back NO-GO on Day 1. We killed it the same day and moved to WARGRAPH, whose gate was also written before any code:

- ≥5 pp held-out Top-5 opponent-pick lift over the best frequency baseline, with a series-bootstrap lower bound above zero
- ≥0.010 multiclass Brier gain for first dragon by 14:00
- ≥12 held-out Bo5 series that reach Game 4, ≥4 that reach Game 5
- a 10/10 headless hero run on desktop and phone

### Three parser bugs only real data could find

The first real run crashed before it scored anything. The agents never saw the licensed data. They worked only from aggregate counters the runner was allowed to print, and inferred three bugs from them:

| Bug | What went wrong | Fix |
| --- | --- | --- |
| `includesFullState` prefilter | A fast substring filter kept only lines with event markers like `-game`. Full-state snapshots without those markers were silently dropped. | Keep every full-state line. |
| Session increment order | On a new feed session, the new full state was stored before the session counter moved, so it overwrote the previous session's final state. | Move the counter first, then store. |
| Game 2–5 draft routing | In a Bo5, draft events for Games 2–5 can arrive before `series-started-game`, inside states that list several games. They were attached to no game. | Resolve each event to the target game, the only listed game, or the last unfinished listed game. |

Each bug got a synthetic regression fixture first. All three fail on the old parser and pass on the fix. The synthetic pack now mixes these layouts in, so the end-to-end test covers them too.

### Honest results, shown to the right audience

The real backtest ran once, offline, against gates written before any code. The judge-only `/verified` scorecard leads with the gate count and any missed gate. The pre-registered verdict sits right below it. Out-of-distribution slices stay separate, even where the model got worse. The licence lets us show results from licensed data to judges and organizers, not publish them. So the public `/results` page runs the same pipeline on the invented synthetic pack and explains the method instead.

## 3. Guardrails every agent worked under

- Licensed match data never enters the repo or any AI context. Agents build and test on an invented synthetic pack with the same schema. The real run happens offline. It prints only an allowlisted aggregate summary, which is scanned for canaries: IDs, names, timestamps and their hashes.
- The public site never holds real match data, players or model parameters. The synthetic example is invented. The opening example and a coach's own series use Riot's public champion list with made-up or coach-entered pools and results, so they show no odds.
- Every UI claim is checked in a real browser.

## 4. JetBrains IDE setup

`.idea/runConfigurations` ships 12 ready-made PyCharm and WebStorm run configurations:

- Engine tests, and Engine tests (uv, offline)
- Synthetic pack
- Local workstation (synthetic pack)
- Synthetic demo scorecard
- Judge payload (private, outside repo)
- War room dev server
- Web tests
- Web build
- Hero harness 10/10
- Worker tests
- Worker dev (loopback)
