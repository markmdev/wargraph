# Working on WARGRAPH

- Licensed GRID data and anything built from it never enter this project or your context. Never read, search or open files outside this project directory, and never pass a real `--pack` path.
- Work on code and the synthetic pack only: `uv run --offline wargraph synthetic --out ../out/synthetic-pack` from `engine/`.
- Tests: `uv run --offline pytest -q` in `engine/`, `npm test` in `web/` and `worker/`, `npm run build && npm run verify` in `web/` for the local Worker and browser scenarios.
- No code comments. Express intent with names and tests. A `// WHY:` line of at most two lines is allowed only for an outside quirk.
- Tests cover behaviour a coach or judge would notice, or a data, privacy or auth contract. No tests of implementation details.
