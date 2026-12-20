# WARGRAPH

A Fearless draft war room for League of Legends coaches. Compare legal lines mid-series, see what each one costs against the alternative in the opponent's answer and the next game's Fearless pools, lock a Game 3 line and see Game 4 inherit it, then print a series prep dossier. A locked line survives a reload in the same tab; the draft board, vault, cohort evidence and next-game pools sit one click away under "Why this line?". Each evidence section has a link that names the game, the line, the earlier lock it was built on and the line locked in that game; opening one shows exactly that view and comparison as a preview and never changes your own locks.

**Live:** https://wargraph.markmorgan-dev.workers.dev

![War room on the invented demo series: Game 3, Branch B selected](docs/warroom-synthetic.png)

## Surfaces

| Surface | Data | Access |
| --- | --- | --- |
| `/` War room | Interactive synthetic implementation: invented teams, champions and separately fitted parameters. Shares the Fearless legality rules and prep workflow with the engine. Always labelled "Simulated series". | Public |
| `/results` Backtest | A self-test of the offline pipeline on an invented 600-series pack (invented leagues, dates and split sizes), plus method and copyable reproduction commands. | Public |
| `/verified` Judge receipts | Scorecard and six release-floor cards from one offline run on the licensed starter pack, served from Cloudflare KV. | Judges only |
| `wargraph local` | Fearless draft sparring against the frozen offline models, plus late-series receipts, on your own pack or the invented one. Held in memory. | Loopback only |

No licensed match data, licensed results, Riot art or trademarks ship in this repo or on any public page.

## Develop

All commands run from the repository root.

```sh
uv --directory engine sync
uv --directory engine run --offline pytest -q
npm --prefix web ci
npm --prefix web run setup:browsers
npm --prefix web test
npm --prefix web run build
npm --prefix worker test
npm --prefix web run verify
```

`npm --prefix web run verify` drives the built app in headless Chromium, five trials each at 1440×900 and 390×844, and fails on any missed bar.

## Local workstation

```sh
uv --directory engine run --offline wargraph synthetic --out ../out/synthetic-pack
uv --directory engine run --offline wargraph local --pack ../out/synthetic-pack
```

`/spar` opens a held-out Game 3+ draft with its Fearless vault and recorded bans fixed. The frozen conditional-logit policy ranks every pick, the Fearless referee refuses illegal ones, and a finished draft gets the First Dragon model's odds. Pages say "Synthetic pack — invented series" or "Local pack".

Point `--pack` at your own starter pack root (the folder holding `lol/` and `meta/`) to spar on real teams and champions. The server binds `127.0.0.1`, accepts only its exact loopback host and port, sends `no-store`, and keeps receipts in memory. Ctrl-C or SIGTERM stops it cleanly.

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

Put the namespace id in `kv_namespaces` in `wrangler.jsonc`. `JUDGE_AUTH` must be at least 32 characters; use a random 32-byte hex string. Judges sign in at `/verified` with that code, or use HTTP Basic auth as user `judges`. Access instructions go to judges privately.

## License

MIT
