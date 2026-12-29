import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import worker from "../index.js";
import { CARD_IDS, CARDS_KEY, COOKIE, USERNAME } from "../schema.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.resolve(here, "../../web");
const SECRET = "7f3a91c2".repeat(8);
const HASH = "0123456789abcdef";
const synthetic = JSON.parse(fs.readFileSync(path.join(here, "fixture.json"), "utf8"));
const CANARIES = CARD_IDS.flatMap((id, i) => [`CANARY-TITLE-${i}`, `CANARY-VALUE-${i}`, `CANARY-LIMIT-${i}`]);
const card = (id, i) => ({
  id,
  kicker: `Kicker ${i}`,
  title: `CANARY-TITLE-${i}`,
  headline: { value: `CANARY-VALUE-${i}`, label: "Headline" },
  figures: [{ label: "Figure", value: `${40 + i}–${45 + i}%` }],
  limits: [`CANARY-LIMIT-${i}`],
});
const PAYLOAD = {
  schema: 2,
  provenance: "real_pack",
  cohort: "CANARY-COHORT",
  freeze_hash: HASH,
  scorecard: {
    ...synthetic,
    provenance: "real_pack",
    freeze_hash: HASH,
    split: { ...synthetic.split, holdout: "CANARY-HOLDOUT" },
  },
  cards: CARD_IDS.map(card),
};
const PRIVATE = [...CANARIES, "CANARY-COHORT", "CANARY-HOLDOUT", HASH];

function env(overrides = {}, payload = PAYLOAD) {
  return {
    JUDGE_AUTH: SECRET,
    CARDS: {
      get: async (key) =>
        key === CARDS_KEY ? (typeof payload === "string" ? payload : JSON.stringify(payload)) : null,
    },
    ASSETS: {
      fetch: async (r) =>
        new Response(`public asset ${new URL(r.url).pathname}`, {
          headers: { "Cache-Control": "public, max-age=60" },
        }),
    },
    ...overrides,
  };
}

const ORIGIN = "https://wargraph.test";

async function call(p, { method = "GET", headers = {}, form, body, e = env() } = {}) {
  const init = { method, headers };
  if (form) init.body = new URLSearchParams(form);
  if (body !== undefined) init.body = body;
  const res = await worker.fetch(new Request(`${ORIGIN}${p}`, init), e);
  return { status: res.status, headers: res.headers, body: await res.text() };
}

const basic = (user, pass) => ({ Authorization: `Basic ${btoa(`${user}:${pass}`)}` });
const judge = basic(USERNAME, SECRET);
const leaks = (text) => PRIVATE.filter((s) => text.includes(s));
const isPrivate = (r, what) => {
  assert.equal(r.headers.get("Cache-Control"), "private, no-store", what);
  assert.match(r.headers.get("Vary") ?? "", /Cookie/, what);
  assert.match(r.headers.get("Vary") ?? "", /Authorization/, what);
};

async function signIn() {
  const ok = await call("/verified/login", {
    method: "POST",
    form: { code: SECRET },
    headers: { Origin: ORIGIN },
  });
  assert.equal(ok.status, 303);
  return ok.headers.get("Set-Cookie").split(";")[0];
}

const PROTECTED_GETS = [
  "/verified",
  "/verified/",
  "/api/verified",
  "/api/verified/cards",
  "/api/verified/scorecard",
  ...CARD_IDS.map((id) => `/api/verified/cards/${id}`),
];

test("signed-out requests to every protected route get 401 with zero private bytes", async () => {
  for (const p of PROTECTED_GETS) {
    const r = await call(p);
    assert.equal(r.status, 401, p);
    assert.deepEqual(leaks(r.body), [], p);
    isPrivate(r, p);
  }
  const api = await call("/api/verified/cards");
  assert.match(api.headers.get("WWW-Authenticate"), /^Basic realm="WARGRAPH judges"/);
  assert.match(api.headers.get("Content-Type"), /application\/json/);
});

test("wrong credentials, forged cookies and malformed cookie shapes stay signed out", async () => {
  const valid = (await signIn()).slice(COOKIE.length + 1);
  const attempts = [
    basic(USERNAME, "wrong-code-000000"),
    basic("admin", SECRET),
    { Authorization: "Basic !!!not-base64!!!" },
    { Authorization: `Bearer ${SECRET}` },
    { Cookie: `${COOKIE}=9999999999.forged-signature` },
    { Cookie: `${COOKIE}=1.${"x".repeat(43)}` },
    { Cookie: `${COOKIE}=` },
    { Cookie: `${COOKIE}=${valid}.extra` },
    { Cookie: `${COOKIE}=extra.${valid}` },
    { Cookie: `${COOKIE}=${valid.split(".")[0]}` },
    { Cookie: `${COOKIE}=${valid.replace(/.$/, (c) => (c === "A" ? "B" : "A"))}` },
  ];
  for (const headers of attempts) {
    const r = await call("/api/verified/cards", { headers });
    assert.equal(r.status, 401, JSON.stringify(headers));
    assert.deepEqual(leaks(r.body), []);
  }
  assert.equal((await call("/api/verified/cards", { headers: { Cookie: `${COOKIE}=${valid}` } })).status, 200);
});

test("an unset or low-entropy JUDGE_AUTH lets nobody in", async () => {
  for (const JUDGE_AUTH of [undefined, "", "short", "x".repeat(31)]) {
    const e = env({ JUDGE_AUTH });
    const r = await call("/verified", { headers: basic(USERNAME, JUDGE_AUTH ?? ""), e });
    assert.equal(r.status, 401);
    const login = await call("/verified/login", {
      method: "POST",
      form: { code: JUDGE_AUTH ?? "" },
      headers: { Origin: ORIGIN },
      e,
    });
    assert.equal(login.status, 401);
  }
});

test("a signed-in judge sees the real scorecard led by the gate line, then the six cards", async () => {
  const form = await call("/verified");
  assert.equal(
    form.headers.get("Referrer-Policy"),
    "same-origin",
    "no-referrer makes browsers post Origin: null, which the same-origin check refuses",
  );
  const bad = await call("/verified/login", {
    method: "POST",
    form: { code: "nope-nope-nope" },
    headers: { Origin: ORIGIN },
  });
  assert.equal(bad.status, 401);
  assert.deepEqual(leaks(bad.body), []);
  const cookie = await signIn();
  const page = await call("/verified", { headers: { Cookie: cookie } });
  assert.equal(page.status, 200);
  isPrivate(page, "/verified");
  assert.match(page.headers.get("Content-Security-Policy"), /default-src 'none'/);
  const gateLine = page.body.indexOf('data-testid="gate-line"');
  const verdict = page.body.indexOf('data-testid="verdict"');
  assert.ok(gateLine > 0 && verdict > 0);
  assert.ok(page.body.indexOf('data-card="coach-fork"') > 0);
  for (const id of CARD_IDS) assert.ok(page.body.includes(`data-card="${id}"`), id);
  assert.ok(CANARIES.every((c) => page.body.includes(c)));
  assert.ok(page.body.includes("CANARY-HOLDOUT") && page.body.includes('data-testid="promotion-row"'));
  assert.ok(
    !/undefined|NaN/.test(page.body),
    "every scorecard field the renderer reads survives the KV projection",
  );
  assert.ok(page.body.includes(`${synthetic.split.train_season}`));
  assert.ok(page.body.includes('method="post" action="/verified/logout"'));
  const api = await call("/api/verified/cards", { headers: judge });
  assert.deepEqual(
    JSON.parse(api.body).cards.map((c) => c.id),
    CARD_IDS,
  );
  const one = await call("/api/verified/cards/coach-fork", { headers: judge });
  assert.equal(JSON.parse(one.body).title, "CANARY-TITLE-0");
  const sc = await call("/api/verified/scorecard", { headers: judge });
  assert.equal(JSON.parse(sc.body).provenance, "real_pack");
});

test("malformed sign-in bodies get a private 400 and cross-site posts a 403", async () => {
  const cases = [
    { body: JSON.stringify({ code: SECRET }), headers: { "Content-Type": "application/json", Origin: ORIGIN } },
    { body: "", headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: ORIGIN } },
    { body: "other=1", headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: ORIGIN } },
    {
      body: `code=${"a".repeat(5000)}`,
      headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: ORIGIN },
    },
    { body: "code=%E0%A4%A", headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: ORIGIN } },
    { body: "--x\r\nbroken", headers: { "Content-Type": "multipart/form-data; boundary=x", Origin: ORIGIN } },
  ];
  for (const c of cases) {
    const r = await call("/verified/login", { method: "POST", ...c });
    assert.equal(r.status, 400, c.body.slice(0, 40));
    isPrivate(r, "login 400");
    assert.equal(r.headers.get("Set-Cookie"), null);
  }
  const cross = await call("/verified/login", {
    method: "POST",
    form: { code: SECRET },
    headers: { Origin: "https://evil.example" },
  });
  assert.equal(cross.status, 403);
  assert.equal(cross.headers.get("Set-Cookie"), null);
  isPrivate(cross, "login 403");
});

test("sign-out is a same-origin POST; GET and cross-site posts change nothing", async () => {
  const cookie = await signIn();
  const get = await call("/verified/logout", { headers: { Cookie: cookie } });
  assert.equal(get.status, 405);
  assert.equal(get.headers.get("Set-Cookie"), null);
  const cross = await call("/verified/logout", {
    method: "POST",
    headers: { Cookie: cookie, Origin: "https://evil.example" },
  });
  assert.equal(cross.status, 403);
  assert.equal(cross.headers.get("Set-Cookie"), null);
  const out = await call("/verified/logout", { method: "POST", headers: { Cookie: cookie, Origin: ORIGIN } });
  assert.equal(out.status, 303);
  assert.match(out.headers.get("Set-Cookie"), /Max-Age=0/);
  for (const r of [get, cross, out]) isPrivate(r, "logout");
});

test("arbitrary slices, IDs and queries return 404 even when signed in", async () => {
  const probes = [
    "/api/verified/cards/player-123",
    "/api/verified/cards/series-2710037",
    "/api/verified/cards/coach-fork?team=lyon",
    "/api/verified/cards?slice=lcs",
    "/api/verified/scorecard?slice=lcs",
    "/verified?series=1",
    "/api/verified/series/2710037",
    "/api/verified/slice/lec",
    "/verified/receipts.json",
    "/api/verified/cards/%2e%2e%2fdata",
    "/api/verified/cards/COACH-FORK",
  ];
  for (const p of probes) {
    const r = await call(p, { headers: judge });
    assert.equal(r.status, 404, p);
    assert.deepEqual(leaks(r.body), [], p);
    isPrivate(r, p);
  }
  const post = await call("/api/verified/cards", { method: "POST", headers: judge });
  assert.equal(post.status, 405);
  isPrivate(post, "405");
});

test("absent, malformed or incomplete receipts give a private 503, never a partial page", async () => {
  const drop = (obj, key) => Object.fromEntries(Object.entries(obj).filter(([k]) => k !== key));
  const bad = [
    null,
    "{not json",
    "[]",
    JSON.stringify({ ...PAYLOAD, cards: [] }),
    JSON.stringify({ ...PAYLOAD, cards: PAYLOAD.cards.slice(0, 5) }),
    JSON.stringify({ ...PAYLOAD, cards: [...PAYLOAD.cards.slice(1), PAYLOAD.cards[0]] }),
    JSON.stringify({ ...PAYLOAD, cards: PAYLOAD.cards.map((c, i) => (i === 2 ? drop(c, "limits") : c)) }),
    JSON.stringify({
      ...PAYLOAD,
      cards: PAYLOAD.cards.map((c, i) => (i === 3 ? { ...c, figures: [{ label: "x", value: 7 }] } : c)),
    }),
    JSON.stringify(drop(PAYLOAD, "scorecard")),
    JSON.stringify({ ...PAYLOAD, scorecard: drop(PAYLOAD.scorecard, "gates") }),
    JSON.stringify({
      ...PAYLOAD,
      scorecard: { ...PAYLOAD.scorecard, bo5_depth: { ...PAYLOAD.scorecard.bo5_depth, reaching: [1, 2] } },
    }),
    JSON.stringify({ ...PAYLOAD, schema: 1 }),
    JSON.stringify({ ...PAYLOAD, provenance: "pack" }),
  ];
  for (const payload of bad) {
    for (const p of [
      "/verified",
      "/api/verified/cards",
      "/api/verified/scorecard",
      "/api/verified/cards/coach-fork",
    ]) {
      const r = await call(p, { headers: judge, e: env({}, payload) });
      assert.equal(r.status, 503, `${p} ${String(payload).slice(0, 60)}`);
      isPrivate(r, p);
      assert.match(r.headers.get("Content-Type"), /^application\/json/, p);
      assert.deepEqual(JSON.parse(r.body), { error: "receipts_unavailable" }, p);
      const inBrowser = await call(p, {
        headers: { ...judge, Accept: "text/html,application/xhtml+xml,*/*;q=0.8" },
        e: env({}, payload),
      });
      assert.equal(inBrowser.status, 503, p);
      isPrivate(inBrowser, p);
      assert.deepEqual(leaks(inBrowser.body), [], p);
      if (p !== "/verified") {
        assert.deepEqual(
          JSON.parse(inBrowser.body),
          { error: "receipts_unavailable" },
          `${p} stays JSON for a browser`,
        );
        continue;
      }
      assert.match(inBrowser.headers.get("Content-Type"), /^text\/html/);
      assert.ok(!inBrowser.body.includes("receipts_unavailable"), "a judge in a browser never sees the raw error");
    }
  }
});

test("only allowed fields are served, whatever else sits in KV", async () => {
  const extra = {
    ...PAYLOAD,
    secret_note: "CANARY-EXTRA-TOP",
    scorecard: {
      ...PAYLOAD.scorecard,
      raw_rows: "CANARY-EXTRA-SCORECARD",
      gates: PAYLOAD.scorecard.gates.map((g) => ({ ...g, series_ids: "CANARY-EXTRA-GATE" })),
    },
    cards: PAYLOAD.cards.map((c) => ({
      ...c,
      player: "CANARY-EXTRA-CARD",
      headline: { ...c.headline, team: "CANARY-EXTRA-HEAD" },
    })),
  };
  const e = env({}, extra);
  for (const p of [
    "/verified",
    "/api/verified/cards",
    "/api/verified/scorecard",
    "/api/verified/cards/opponent-pick",
  ]) {
    const r = await call(p, { headers: judge, e });
    assert.equal(r.status, 200, p);
    assert.ok(!r.body.includes("CANARY-EXTRA"), p);
  }
});

test("public pages pass straight through to static assets and refuse writes", async () => {
  const home = await call("/");
  assert.equal(home.status, 200);
  assert.equal(home.body, "public asset /");
  assert.equal((await call("/draft")).body, "public asset /draft");
  assert.equal((await call("/", { method: "POST" })).status, 405);
});

test("unknown public URLs return 404 with a way home", async () => {
  const e = env({ ASSETS: { fetch: async () => new Response(null, { status: 404 }) } });
  for (const p of ["/no-such-page", "/results/extra", "/assets/missing.js"]) {
    const r = await call(p, { e });
    assert.equal(r.status, 404, p);
    assert.match(r.headers.get("Content-Type"), /^text\/html/, p);
    assert.match(r.headers.get("Content-Security-Policy"), /default-src 'none'/, p);
    assert.match(r.body, /href="\/"/);
    assert.deepEqual(leaks(r.body), [], p);
  }
  const head = await call("/no-such-page", { method: "HEAD", e });
  assert.equal(head.status, 404);
  assert.equal(head.body, "");
  assert.equal((await call("/no-such-page", { method: "POST", e })).status, 405);
});

test("unauthorized judge responses retain the restrictive CSP and password field", async () => {
  for (const r of [
    await call("/verified"),
    await call("/verified/login", {
      method: "POST",
      form: { code: "nope-nope-nope" },
      headers: { Origin: ORIGIN },
    }),
  ]) {
    assert.equal(r.status, 401);
    assert.match(r.headers.get("Content-Type"), /^text\/html/);
    const csp = r.headers.get("Content-Security-Policy");
    for (const rule of ["default-src 'none'", "font-src 'self'", "img-src 'self'", "style-src 'self'"])
      assert.ok(csp.includes(rule), rule);
    assert.match(r.body, /<input name="code" type="password"/);
  }
});

test("judge totals and missed thresholds reflect the actual projected gates", async () => {
  const payload = structuredClone(PAYLOAD);
  const score = payload.scorecard;
  const gate = score.gates.find((g) => g.id === "bo5_reach_game_4");
  Object.assign(gate, { value: 3, threshold: 8, pass: false });
  score.verdict = "NO-GO";
  score.failed_gates = [gate.id];
  const r = await call("/verified", { headers: judge, e: env({}, payload) });
  assert.equal(r.status, 200);
  const html = r.body.match(/data-testid="gate-line">([^<]+)</)?.[1] ?? "";
  const counts = html.match(/\d+/g).map(Number);
  assert.deepEqual(counts.slice(0, 2), [score.gates.filter((g) => g.pass).length, score.gates.length]);
  assert.deepEqual(counts.slice(-2), [gate.value, gate.threshold]);
  assert.match(r.body, /data-testid="verdict">[^<]*NO-GO/);
});

test("team storage requires a same-origin JSON request and a space capability", async () => {
  const e = env({ SPACES: {} });
  for (const method of ["POST", "GET"]) assert.equal((await call("/api/space", { method, e })).status, 403);
  assert.equal(
    (
      await call("/api/space", {
        method: "POST",
        headers: {
          Origin: "https://bad.test",
          "content-type": "application/json",
          "x-team-space": "a".repeat(64),
        },
        body: "{}",
        e,
      })
    ).status,
    403,
  );
});
test("no scorecard, licensed input, canary or judge module reaches any public asset", () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "wargraph-dist-"));
  try {
    execFileSync("npx", ["vite", "build", "--outDir", out, "--emptyOutDir"], { cwd: web, stdio: "ignore" });
    const files = fs.readdirSync(out, { recursive: true }).filter((f) => fs.statSync(path.join(out, f)).isFile());
    assert(files.includes("index.html") && files.includes("draft.html") && files.includes("library.json"));
    for (const f of files) {
      assert.doesNotMatch(
        f,
        /verified|scorecard|results|\.map$|\.zst$|\.jsonl|\.csv$|\.sqlite|\.parquet|\.ndjson|\.zip$|\.gz$/i,
      );
      if (f.endsWith(".json")) assert.equal(f, "library.json");
      const bytes = fs.readFileSync(path.join(out, f));
      for (const marker of [
        ...PRIVATE,
        "real_pack",
        "freeze_hash",
        "selection_hash",
        "synthetic",
        "scorecard",
        "verified_cards",
        "/verified",
        "k_league_patch",
        "k_team_patch",
        "frozen_l2",
        "universe_size",
        "evidence.json",
        "gap_ci95",
        "rate_band",
        "n_band",
        "includesFullState",
        "series-started-game",
        "GRID",
      ]) {
        assert(!bytes.includes(marker), f + " contains a private data marker");
      }
    }
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});
