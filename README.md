# WARGRAPH

The **Broadcast Draft Desk** helps League of Legends coaches answer a Fearless draft question. If we take this champion now, what can each team still play next game?

[Open the public demo](https://wargraph.markmorgan-dev.workers.dev) · [Backtest](https://wargraph.markmorgan-dev.workers.dev/results)

## Draft a best of five

1. Start in Game 3 of a tied series, or open the matchup menu and choose **New series**. Pick two rosters, your side and who drafts first. You can give each team a name of up to 32 characters. The selected rosters still supply the simulated histories.
2. Search the pool or filter by role. Choose a champion to ban or pick at the current step. On a phone, tap **Choose champion** to open the pool. The desk projects the remaining steps and shows likely replies on the opponent's turn.
3. Pin a line, undo a choice and try another. Compare how many comfort picks each team would have left. A comfort pick is a legal champion the team has played at least ten times in that role.
4. Open **Evidence** for first dragon, gold and role pools. When the sample is too thin, the desk withholds the estimate. **Prep dossier** lets you print or download the comparison.
5. Set all 20 steps yourself or use **Auto-draft** to fill the rest. Then lock the game and choose the winner. All ten picks leave both teams' pools for the rest of the series. Bans expire after each game. The first team to three wins takes the series.

Select a completed game to review its board. **Reopen** on the latest completed game restores its draft and pins, replacing any work on the following game. From an empty draft you can also reopen the previous game directly. Selecting an empty pin never lets Undo reopen another game.

Reloading the desk in the same tab restores your draft. **Copy link** shares the entire series, including team names, pins and the game under review. Opening a link or reloading an Evidence URL shows a read-only snapshot. **Back to my draft** restores your selection. **Edit this draft** replaces your tab's saved series and returns to the active game if one is in progress.

## Surfaces

| Surface | Data | Access |
| --- | --- | --- |
| `/` Draft desk | Synthetic public demo with invented teams, champions and match histories. The browser computes projections from those histories. | Public |
| `/results` Backtest | A separate self-test of the offline pipeline on 600 invented series with a planted signal. Includes the method and reproduction commands. | Public |
| `/verified` Judges | Access-controlled scorecard. | Judges only |
| `wargraph local` | Offline draft practice using the synthetic pack or a real pack you supply on your own machine. | Loopback only |

The public desk and the offline pipeline use separate models. Neither measures performance on real matches in the public demo. To work with real teams, use the local workstation below.

## Develop

All commands run from the repository root.

```sh
npm --prefix web ci
npm --prefix web run setup:browsers
npm --prefix web test
npm --prefix web run verify
```

Run `npm --prefix web run dev` to try the desk locally. `npm --prefix web run verify` builds the site and checks the desk and Backtest page in headless Chromium at 1440×900, 1280×800 and 390×844. It checks layout, click feedback, reduced motion and loading errors. The draft walkthrough covers keyboard play, side and first-pick changes, read-only sharing, Evidence reloads, downloaded dossiers, and locking and reopening games through a Game 5 finish. Use `npm --prefix web run verify -- --no-build` to check an existing `web/dist`. Set `PLAYWRIGHT_PATH` to a Playwright module entry point to use an external installation.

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

## License

MIT
