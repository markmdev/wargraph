# Working on WARGRAPH

- Licensed GRID data and anything built from it never enter this project or your context. Never read, search or open files outside this project directory, and never pass a real `--pack` path.
- Work on code and the synthetic pack only: `uv run --offline wargraph synthetic --out ../out/synthetic-pack` from `engine/`.
- The public war room (`web/`) runs only on invented synthetic teams and champions. Never add real team, player or champion names, Riot art or real model parameters to it.
- Tests: `uv run --offline pytest -q` in `engine/`, `npm test` in `web/` and `worker/`, `npm run verify` for the headless hero bars.
- No code comments. Express intent with names and tests. A `// WHY:` line of at most two lines is allowed only for an outside quirk.
- Tests cover behaviour a coach or judge would notice, or a data, privacy or auth contract. No tests of implementation details.
