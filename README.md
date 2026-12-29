# WARGRAPH

![Game 3, tied 1–1. Picking Ezreal or Taliyah leaves the same total so far for Game 4, but changes the Mid and Bot pools.](docs/screens/draft-desk.png)

**WARGRAPH shows a League of Legends coach what a pick costs in the next game.** It is built for Cloud9's League coaching staff as they prepare a Fearless best of five, where every champion either team picks is gone for the rest of the series.

A pick can win today's lane and leave your mid player with nothing for Game 4. The desk puts both sides of that trade in one row: comfort picks in this draft, and comfort picks left for each team afterwards.

**[Open the live desk](https://wargraph.markmorgan-dev.workers.dev)** · [Backtest](https://wargraph.markmorgan-dev.workers.dev/results) · [How JetBrains tools built this](#how-jetbrains-tools-built-this)

The desk opens on an example series with real champions, one pick away from your first decision. Its pools, picks and results are made up. They are not Cloud9 data.

Made for the Cloud9 × JetBrains Hackathon.

## Draft your own series

![Setting up a series: two earlier games with their picks and winners, then a comfort pool for each role](docs/screens/setup.png)

1. **Start your draft.** Name both teams, then choose your side and who picks first. If the series is under way, start at Game 2, 3, 4 or 5 and enter the earlier games' picks and winners. Those champions are locked and the score carries over.
2. **Add comfort pools.** For each role, tap champions or paste a list such as `Ahri, Azir, Orianna`. Comfort picks are the champions in each player's pool.
3. **Draft.** Hover a champion or press `/` and type a name to preview its cost. Arrow keys move between matches. Press Enter to commit. On a touchscreen, tap once to preview the next-game cost and again to confirm the pick. Select a filled slot on the current draft to move or swap roles without changing pick order.
4. **Compare.** Pin a line, undo, and try another. Each row shows comfort today and what is left so far for the next game. The desk compares gains and losses only at the same draft step. **Pools by game** lists the champions by role, and **Prep dossier** prints or downloads the comparison.
5. **Lock the game** and choose the winner. All ten picks leave both pools, bans expire, and the next draft opens. First to three wins.

<img src="docs/screens/draft-phone.png" alt="The opening draft on a phone, with the result line in the bottom bar" width="280">

**Your series contains only what you enter.** It uses the real champion list, and it never shows odds, a First Dragon estimate or a predicted reply, because the desk has no real match data to support one. A pool you leave empty reads "Not entered", never zero.

The **synthetic backtest example** on the Backtest page and in the matchup menu has invented teams, champions and match histories. That is where to see projected drafts, First Dragon ranges and gold curves. When a draft there has too few similar games, the desk names the reason instead of showing a number.

Your latest series reopens in this browser. **Copy link** shares the whole series, and whoever opens it sees a read-only copy they can choose to edit. In the matchup menu you can edit teams and pools, or swap sides and first pick before a game's first step. Select a finished game to review it, or **Reopen** the latest one.

## How JetBrains tools built this

**JetBrains Junie wrote "Carry into the next game" for the local sparring board**: after a finished Game 3 or 4, the coach carries all ten picks into the next draft and can export a brief. It is the one feature a JetBrains AI tool wrote here, and all of it is on record:

- [The prompt](docs/jetbrains/junie-task.txt) and [the full session transcript](docs/jetbrains/junie-session-2026-12-02.txt), from 2 December 2026
- [`3363f7b`](https://github.com/markmdev/wargraph/commit/3363f7b), exactly as Junie left it: tests first, 3 failing, then 3 passing
- [`9fbb1cc`](https://github.com/markmdev/wargraph/commit/9fbb1cc), the human review: four gaps found, each fixed

![The Junie session and its tests going from red to green](docs/jetbrains/junie-session-proof.png)

[`.junie/guidelines.md`](.junie/guidelines.md) and [`.aiignore`](.aiignore) keep licensed match data out of the assistant's context. [`.idea/runConfigurations`](.idea/runConfigurations) has 12 ready-made PyCharm and WebStorm run configurations for the engine, web app and Worker.

[`AI_SHOWCASE.md`](AI_SHOWCASE.md) has the full account, including which parts Claude Code agents wrote instead.

## What runs where

| Surface | Data | Access |
| --- | --- | --- |
| `/` Draft desk | Your own series or a made-up example on the real champion list, and a synthetic example with invented champions. Everything is computed in the browser. | Public |
| `/results` Backtest | A self-test of the offline pipeline on 600 invented series with a planted signal, and the commands to reproduce it. | Public |
| `/verified` | The scorecard for the licensed starter pack. | Judges, with a code |
| `wargraph local` | Offline sparring on the synthetic pack, or on a real pack you hold on your own machine. | Your machine only |

The desk and the offline pipeline use separate models. No public page shows a result from real matches.

## Develop

All commands run from the repository root.

```sh
npm --prefix web ci
npm --prefix web run setup:browsers
npm --prefix web test
npm --prefix web run verify
```

Run `npm --prefix web run dev` to try the desk locally. `npm --prefix web run verify` builds the site and checks the desk and Backtest page in headless Chromium at 1440×900, 1280×800 and 390×844. It checks touch picks at 1180×820 as well as layout, click feedback, reduced motion and loading errors. It drafts the opening example through all 20 steps, the synthetic example through a Game 5 finish, and a coach's own series from setup with two earlier games through a locked Game 3. The board and champion pool must stay in place from step to step. Champion portraits are stubbed, and blocked on the phone run to check the lettered fallback. Use `npm --prefix web run verify -- --no-build` to check an existing `web/dist`. Set `PLAYWRIGHT_PATH` to a Playwright module entry point to use an external installation.

Run `npm --prefix worker test` for the worker tests.

## Local workstation

```sh
uv --directory engine sync
uv --directory engine run --offline pytest -q
uv --directory engine run --offline wargraph synthetic --out ../out/synthetic-pack
uv --directory engine run --offline wargraph local --pack ../out/synthetic-pack
```

`/spar` opens a held-out Game 3+ draft with its Fearless vault and recorded bans fixed. The frozen conditional-logit policy ranks every pick, the Fearless referee refuses illegal ones, and a finished draft gets the First Dragon model's odds. Pages say "Synthetic pack — invented series" or "Local pack".

For real teams and champions, set `PACK_ROOT` to the absolute path of your own pack (the folder holding `lol/` and `meta/`) and run the following locally.

```sh
uv --directory engine run --offline wargraph local --pack "$PACK_ROOT"
```

The server binds `127.0.0.1`, accepts only its exact loopback host and port, sends `no-store`, and keeps receipts in memory. Ctrl-C or SIGTERM stops it.

## Scorecards

```sh
uv --directory engine run --offline wargraph demo --out ../web/src/data/results.json
uv --directory engine run --offline wargraph cards --summary <gate_summary.json> --provenance real_pack --out <private dir>/verified_payload.json
```

`demo` regenerates the public synthetic scorecard. `cards` builds the judge-only payload and refuses to write anywhere inside this repository.

## Deploy (Cloudflare)

```sh
npx wrangler kv namespace create CARDS
npx wrangler kv key put verified_cards.json --path <private dir>/verified_payload.json --binding CARDS --remote
npx wrangler secret put JUDGE_AUTH
npm --prefix web run build
npx wrangler deploy
```

Put the namespace id in `kv_namespaces` in `wrangler.jsonc`. Use a random 32-byte hex string for `JUDGE_AUTH` (minimum 32 characters). Judges sign in at `/verified` with that code, or use HTTP Basic auth as user `judges`. Access instructions go to judges privately.

## Riot Games

Champion names and portraits come from Riot's [Data Dragon](https://developer.riotgames.com/docs/lol#data-dragon). Portraits load from Riot's CDN and are not stored in this repository, apart from the screenshots above. The lane listed for each champion is ours.

WARGRAPH is not endorsed by Riot Games and does not reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games and all associated properties are trademarks or registered trademarks of Riot Games, Inc.

## License

MIT
