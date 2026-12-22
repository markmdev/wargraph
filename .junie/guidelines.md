# Working on WARGRAPH

- Licensed GRID data and anything built from it never enter this project or your context. Never read, search or open files outside this project directory, and never pass a real `--pack` path.
- Work on code and the synthetic pack only: `uv run --offline wargraph synthetic --out ../out/synthetic-pack` from `engine/`.
- The public desk (`web/`) has three kinds of series. The synthetic example uses invented teams, champions and histories. The opening example and a coach's own series use the real champion list and portraits from Riot's Data Dragon. The opening example's pools, picks and results are made up and labelled so. A coach's own series holds only what the coach types in. Never add real players, match data or real model parameters to `web/`, and never show odds or percentages beside real champions.
- Tests: `uv run --offline pytest -q` in `engine/`, `npm test` in `web/` and `worker/`, `npm run verify` for the headless hero bars.
- No code comments. Express intent with names and tests. A `// WHY:` line of at most two lines is allowed only for an outside quirk.
- Tests cover behaviour a coach or judge would notice, or a data, privacy or auth contract. No tests of implementation details.
